// Overspray: the car gradient window. A car gradient is one fade over the
// whole car: its colours sit on a strip that stands for the car, front to
// back, and each panel takes the stretch of the strip its car line covers
// (map.carLines, see regions.js carLineEnds and mirror.js withCarLines).
// Here the colours are dragged along the strip, and the car lines are made one
// group of panels at a time: Add group, click its panels on the sheet, Set
// direction, and two clicks place its arrow. Its bar under the strip, with the
// same arrow on it, says where the group sits on the car. The lines belong to
// the car's map, so every car gradient uses them.
// A pattern's fade along the car (patterns.js layer.along) uses the same window
// with no colours in it: the arrows are the pattern's own, and only its panels
// can be picked (Choose panels puts it on more).

import { carStops, SIZE } from '../js/engine.js';
import { regionById, carLinesWithTwins } from '../js/regions.js';
import { fadesAlong } from '../js/patterns.js';
import { pieceAt } from '../js/mirror.js';
import { pieces } from './map.js';
import { snapAngle } from '../js/shapes.js';
import { esc } from './picker.js';

const X = '<svg viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15"/></svg>';
// the blocks as a CSS gradient, for the strip and the swatches
export const carCss = (blocks) => {
  const s = carStops(blocks);
  return s.length ? `linear-gradient(90deg, ${s.map((o) => `${o.color} ${(o.at * 100).toFixed(2)}%`).join(', ')})` : 'var(--hover)';
};
const clamp = (v) => Math.max(0, Math.min(1, v));
// a bar's colour, the same as its panels' tint on the sheet: the least used one goes to a new line
const LINE_COLOURS = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#ffe119', '#469990', '#9a6324', '#808000'];
export const lineColour = (ls) => LINE_COLOURS.reduce((best, c) => {
  const n = ls.filter((cl) => cl.color === c).length;
  return n < best.n ? { c, n } : best;
}, { c: LINE_COLOURS[0], n: Infinity }).c;

export function initCarGradient(app, env) {
  const { screenToDoc, docToScreen, requestDraw } = env;
  let layerId = null;   // the car gradient, or the pattern, the window is open for
  let drag = null;      // in the window: a block, a block's end, a bar or a bar's end being dragged
  let picking = false;  // a group's panels are being picked on the sheet
  let picked = [];      // the panels picked, by id
  let editing = -1;     // the bar whose group is open to change, or -1: a new group
  let kept = null;      // the open group's colour, to find it again if choosing panels takes a group before it away
  let aim = null;       // Set direction: { from, to } of the arrow being placed, from null until its first click
  let sheet = null;     // on the sheet while the mouse is down: { kind: 'end' | 'pick' | 'aim', … }
  let hover = -1;       // the bar the mouse is over: its panels show on the sheet
  let fresh = -1;       // the bar just made: it pulses until it is dragged
  let shown = '';       // what the window last showed, so an undo redraws it
  let eatClick = false; // a drag just ended on a colour box: its click must not open the colour pop-up

  const el = document.createElement('div');
  el.className = 'cgwin';
  el.hidden = true;
  $stage().append(el);
  function $stage() { return document.getElementById('stage'); }

  const map = () => app.doc.regionMap;
  const layer = () => app.doc.layers.find((l) => l.id === layerId && (l.car || fadesAlong(l))) || null;
  const pattern = () => { const l = layer(); return l && !l.car ? l : null; };
  const lines = () => (pattern() ? pattern().along.lines : (map() && map().carLines) || []);
  // the panels that can be picked: the whole car's, or the pattern's
  const mine = () => { const l = pattern(), all = pieces(map()); return l ? all.filter((r) => l.pattern.panels.includes(r.id)) : all; };
  // Choose panels: the pattern is being put on panels, or taken off, by the sheet's own tools
  const choosing = () => !!app.picking && !!pattern();
  const names = (ids) => ids.map((id) => (regionById(map(), id) || { name: id }).name).join(', ');
  const state = () => JSON.stringify([layer().car, layer().along, layer().pattern && layer().pattern.panels, lines(), picking, picked, editing, aim && !!aim.from, fresh, choosing()]);
  // what to do next, in the window and in the bar at the bottom
  const step = () => (choosing() ? 'Click panels to put the pattern on, or take it off'
    : aim ? (aim.from ? 'Click where it points · Shift locks the angle' : 'Click where the arrow starts')
    : picking ? (editing < 0 ? 'Click the panels that fade together' : `Click panels to add them to ${editing + 1}, or to drop them`)
    : !map() ? 'Open a blank template first' : lines().length ? 'Drag a bar to fine-tune it. Click it to change its panels' : 'Add group, then click panels, to show it on the car');

  const button = (k, label, on, title, more = '') => `<button class="btn${more}" data-cg="${k}"${on ? '' : ' disabled'} title="${title}">${label}</button>`;
  function render() {
    const l = layer();
    if (!l) { close(); return; }
    const bl = l.car ? l.car.blocks : null, m = map();
    el.innerHTML = `<header><b>${bl ? 'Car gradient' : 'Fade along the car'}</b><button class="icon" data-cg="close" title="Close" aria-label="Close">${X}</button></header>` +
      (!bl ? '' :
      `<div class="cg-strip" data-cg="strip" style="background:${carCss(bl)}"></div>` +
      '<div class="cg-blocks">' + bl.map((b, k) => `<div class="cg-block" data-k="${k}" style="left:${b.from * 100}%;width:${(b.to - b.from) * 100}%">` +
        `<input type="color" id="cg-c${k}" data-cgc="${k}" value="${esc(b.color)}" aria-label="Colour ${k + 1}" title="Drag to move it, drag its ends to make it longer or shorter, click to change it. A gap fades, touching colours meet at a sharp edge.">` +
        `<i class="cg-h" data-end="from"></i><i class="cg-h" data-end="to"></i>` +
        (bl.length > 1 ? `<button class="mx" data-cgdrop="${k}" title="Take this colour out" aria-label="Take colour ${k + 1} out">${X}</button>` : '') + '</div>').join('') + '</div>') +
      '<div class="cg-lines">' + lines().map((cl, k) => {
        const lo = Math.min(cl.a, cl.b), hi = Math.max(cl.a, cl.b), on = k === editing, who = esc(names(cl.regions));
        return `<div class="cg-line${on ? ' on' : ''}${k === fresh ? ' cue' : ''}" data-line="${k}" style="--c:${esc(cl.color || 'var(--accent)')}"><b>${k + 1}</b>` +
          `<div class="cg-track" title="${who}. Drag to move it, drag an end to stretch it, or past the other end to turn it round. Click to change its panels."><span class="cg-bar${cl.a <= cl.b ? '' : ' rev'}" style="left:${lo * 100}%;width:${(hi - lo) * 100}%"><i data-lend="${cl.a <= cl.b ? 'a' : 'b'}"></i><i data-lend="${cl.a <= cl.b ? 'b' : 'a'}"></i></span></div>` +
          `<button class="icon" data-lineout="${k}" title="Take ${who} off" aria-label="Take ${who} off">${X}</button></div>`;
      }).join('') + '</div>' +
      `<div class="cg-step" role="status">${step()}</div>` +
      '<div class="cg-acts">' + (bl ? `<button class="btn" data-cg="add"${bl.length >= 12 ? ' disabled' : ''}>Add a colour</button>` : '') +
      // always the same buttons in the same places, greyed when they do nothing: none comes as a surprise
      (bl ? '' : button('choose', choosing() ? 'Done choosing' : 'Choose panels', !aim, choosing() ? 'Back to the fade' : 'Which panels the pattern is on', choosing() ? ' main' : '')) +
      button('pick', aim ? 'Back to panels' : 'Add group', !!m && !choosing() && (!picking || !!aim || editing >= 0), !m ? 'Open a blank template first' : aim ? 'Change which panels are picked' : 'Start the next group of panels', !lines().length && !picking ? ' cue' : '') +
      button('aim', aim ? 'Placing arrow…' : 'Set direction', picked.length > 0 && !choosing(), picked.length ? 'Two clicks on the sheet: where the arrow starts, and where it points' : 'Click a panel first', aim ? ' main' : '') +
      button('done', editing >= 0 && !aim ? 'Done' : 'Cancel', picking && !choosing(), editing >= 0 && !aim ? 'Finished with this group' : 'Leave it as it was', ' end') + '</div>';
    shown = state();
    // moved by hand and grown since: kept on screen
    if (el.style.top && el.style.top !== 'auto') el.style.top = Math.max(0, Math.min(parseFloat(el.style.top), $stage().clientHeight - el.offsetHeight)) + 'px';
  }

  function open(id) { close(); layerId = id; el.hidden = false; picking = !!map() && !lines().length; render(); requestDraw(); env.refreshChrome(); }
  // back to no group open
  function idle() { picking = false; picked = []; editing = -1; aim = sheet = null; render(); requestDraw(); env.refreshChrome(); }
  function close() { el.hidden = true; layerId = null; picking = false; picked = []; editing = -1; aim = null; sheet = drag = null; hover = fresh = -1; requestDraw(); env.refreshChrome(); }
  // after an undo, or a change made elsewhere: the window shows what is there now
  function sync() {
    if (el.hidden || drag) return;
    const l = layer(); // a pattern's goes with its panel, on either tab: another layer picked, or its fade changed, and it closes
    if (!l || app.mode === 'map' || (l.car ? app.mode !== 'paint' : app.sel !== layerId || (app.picking && app.picking.layer !== layerId) || app.trimming)) { close(); return; }
    picked = map() ? picked.filter((id) => regionById(map(), id) && (l.car || l.pattern.panels.includes(id))) : [];
    if (editing >= 0 && choosing()) { const at = lines().findIndex((cl) => cl.color === kept); editing = at < 0 ? lines().length : at; }
    if (editing >= lines().length) { editing = -1; picking = false; picked = []; aim = null; } // its group went with an undo
    if (editing >= 0) picked = [...lines()[editing].regions];
    if (!picked.length) aim = null;
    if (state() !== shown) render();
  }

  // ---- the colours ----
  const blocks = () => layer().car.blocks.map((b) => ({ ...b }));
  const setBlocks = (bl, live) => env.setBlocks(layerId, bl, live);
  function addColour() {
    const bl = blocks().sort((a, b) => a.from - b.from);
    // in the middle of the widest gap, a tenth of the car long (or as long as the gap allows)
    let best = { at: 0, w: bl.length ? bl[0].from : 1 };
    bl.forEach((b, i) => { const end = i + 1 < bl.length ? bl[i + 1].from : 1, w = end - b.to; if (w > best.w) best = { at: b.to, w }; });
    const len = Math.min(0.1, best.w * 0.5), mid = best.at + best.w / 2;
    bl.push({ color: env.nextColour(bl.map((b) => b.color)), from: clamp(mid - len / 2), to: clamp(mid + len / 2) });
    setBlocks(bl, false);
    render();
  }

  // ---- the lines ----
  const copy = () => lines().map((cl) => ({ ...cl, regions: [...cl.regions] }));
  const without = (ls, ids) => ls.map((cl) => ({ ...cl, regions: cl.regions.filter((id) => !ids.includes(id)) }));
  // the arrow placed: the open group's is turned, or the picked panels become a
  // group of their own, taken out of any they were in
  function placeArrow(from, to) {
    const ids = [...picked];
    if (editing >= 0) {
      const ls = copy();
      Object.assign(ls[editing], { from, to });
      env.setLines(ls, false);
    } else {
      const old = carLinesWithTwins(map(), lines()).filter((cl) => ids.some((id) => cl.regions.includes(id)));
      const rest = without(copy(), ids).filter((cl) => cl.regions.length);
      if (pattern()) env.addLine(layerId, rest, { regions: ids, from, to, a: 0, b: 1, color: lineColour(rest) });
      else {
        // all from one group: its stretch of the car is a good start, otherwise the whole car
        const { a, b } = old.length === 1 ? old[0] : { a: 0, b: 1 };
        env.setLines([...rest, { regions: ids, from, to, a, b, color: lineColour(rest) }], false, `Drag the new bar to where ${names(ids)} ${ids.length > 1 ? 'sit' : 'sits'} on the car`);
        fresh = lines().length - 1;
      }
    }
    idle();
  }
  // the panels picked; an open group takes them at once
  function setPicked(ids) {
    if (editing < 0) { picked = ids; render(); requestDraw(); env.refreshChrome(); return; }
    if (!ids.length) { takeOff(editing); return; }
    const ls = copy(), own = ls[editing], rest = without(ls, ids);
    const next = rest.map((cl, i) => (i === editing ? { ...own, regions: ids } : cl)).filter((cl) => cl.regions.length);
    editing = next.findIndex((cl) => cl.regions === ids);
    picked = [...ids];
    env.setLines(next, false);
    render();
  }
  function openGroup(k) {
    if (choosing()) return;
    if (k === editing) { idle(); return; } // clicked again: done with it
    picking = true; editing = k; picked = [...lines()[k].regions]; aim = null; fresh = -1;
    render(); requestDraw(); env.refreshChrome();
  }
  function takeOff(k) {
    const gone = lines()[k];
    fresh = -1; hover = -1;
    env.setLines(lines().filter((_, i) => i !== k), false, `Arrow taken off ${names(gone.regions)}`);
    idle();
  }

  // ---- dragging in the window ----
  const frac = (e) => { const r = el.querySelector('.cg-strip, .cg-track').getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width); };
  // an end lands on another colour's end when it comes within 6 px of it, so two can be made to touch
  function snapEnd(v, bl, skip) {
    const w = el.querySelector('.cg-strip').getBoundingClientRect().width || 1;
    for (const [i, b] of bl.entries()) for (const e of [b.from, b.to]) if (i !== skip && Math.abs(e - v) * w < 6) return e;
    return v;
  }
  function showBar(k, cl) {
    const lo = Math.min(cl.a, cl.b), hi = Math.max(cl.a, cl.b), bar = el.querySelector(`[data-line="${k}"] .cg-bar`);
    bar.style.left = lo * 100 + '%'; bar.style.width = (hi - lo) * 100 + '%';
    bar.classList.toggle('rev', cl.a > cl.b); // an end dragged past the other: the arrow turns round
  }
  el.addEventListener('pointerdown', (e) => {
    const t = e.target;
    if (e.button !== 0 || t.closest('button')) return;
    if (t.closest('header')) { // moved by its title bar, off whatever it covers
      e.preventDefault();
      const r = el.getBoundingClientRect(), box = $stage().getBoundingClientRect();
      drag = { kind: 'win', dx: e.clientX - r.left, dy: e.clientY - r.top, box };
      el.setPointerCapture(e.pointerId);
      return;
    }
    const track = t.closest('.cg-track');
    if (track) {
      e.preventDefault();
      const k = +track.closest('[data-line]').dataset.line, cl = lines()[k], end = t.closest('[data-lend]');
      if (fresh !== k) fresh = -1;
      drag = { kind: t.closest('.cg-bar') ? (end ? 'lend' : 'lmove') : 'lrow', k, end: end && end.dataset.lend, x0: frac(e), a: cl.a, b: cl.b, moved: false, px: e.clientX };
      el.setPointerCapture(e.pointerId);
      return;
    }
    const blk = t.closest('.cg-block');
    if (!blk) return;
    const k = +blk.dataset.k, b = layer().car.blocks[k], h = t.closest('.cg-h');
    // held from the first move, not the press: a plain click must still reach the colour box
    drag = { kind: h ? h.dataset.end : 'move', k, x0: frac(e), from: b.from, to: b.to, moved: false, px: e.clientX, id: e.pointerId };
  });
  el.addEventListener('pointermove', (e) => {
    const row = e.target.closest && e.target.closest('[data-line]'), h = row ? +row.dataset.line : -1;
    if (!drag && h !== hover) { hover = h; requestDraw(); }
    if (!drag) return;
    if (drag.kind === 'win') {
      const { box } = drag;
      el.style.left = Math.max(0, Math.min(box.width - el.offsetWidth, e.clientX - box.left - drag.dx)) + 'px';
      el.style.top = Math.max(0, Math.min(box.height - el.offsetHeight, e.clientY - box.top - drag.dy)) + 'px';
      el.style.bottom = 'auto'; el.style.transform = 'none';
      return;
    }
    if (drag.kind === 'lrow') return;
    if (drag.kind === 'lend' || drag.kind === 'lmove') {
      if (!drag.moved && Math.abs(e.clientX - drag.px) < 3) return;
      drag.moved = true;
      const ls = copy(), cl = ls[drag.k];
      if (drag.kind === 'lend') cl[drag.end] = frac(e);
      else { // the whole bar, kept on the strip
        const lo = Math.min(drag.a, drag.b), hi = Math.max(drag.a, drag.b), d = Math.max(-lo, Math.min(1 - hi, frac(e) - drag.x0));
        cl.a = drag.a + d; cl.b = drag.b + d;
      }
      env.setLines(ls, true, '', true);
      showBar(drag.k, cl);
      hover = drag.k;
      return;
    }
    if (!drag.moved && Math.abs(e.clientX - drag.px) < 3) return;
    if (!drag.moved) el.setPointerCapture(drag.id);
    drag.moved = true;
    const bl = blocks(), b = bl[drag.k], d = frac(e) - drag.x0, len = drag.to - drag.from;
    if (drag.kind === 'move') {
      let from = Math.max(0, Math.min(1 - len, drag.from + d));
      const sf = snapEnd(from, bl, drag.k), st = snapEnd(from + len, bl, drag.k);
      if (sf !== from) from = sf; else if (st !== from + len) from = st - len;
      b.from = from; b.to = from + len;
    } else if (drag.kind === 'from') b.from = Math.min(snapEnd(clamp(drag.from + d), bl, drag.k), b.to);
    else b.to = Math.max(snapEnd(clamp(drag.to + d), bl, drag.k), b.from);
    const blk = el.querySelector(`.cg-block[data-k="${drag.k}"]`);
    blk.style.left = b.from * 100 + '%'; blk.style.width = (b.to - b.from) * 100 + '%';
    el.querySelector('.cg-strip').style.background = carCss(bl);
    setBlocks(bl, true); // the sheet follows as it moves
  });
  el.addEventListener('pointerleave', () => { if (!drag && hover >= 0) { hover = -1; requestDraw(); } });
  const up = () => {
    const d = drag;
    if (!d) return;
    drag = null;
    if (d.kind === 'win') return;
    if (d.kind === 'lend' || d.kind === 'lmove' || d.kind === 'lrow') {
      if (!d.moved) { openGroup(d.k); return; }
      { if (fresh === d.k) fresh = -1; env.setLines(copy(), false); }
      render();
      return;
    }
    if (d.moved) { eatClick = true; setBlocks(blocks(), false); render(); }
  };
  window.addEventListener('pointerup', up); // let go anywhere
  window.addEventListener('pointercancel', up);
  // ahead of the colour pop-up's own listener: a drag that ends on a colour box is not a click on it
  window.addEventListener('click', (e) => { if (eatClick && el.contains(e.target)) { eatClick = false; e.stopPropagation(); e.preventDefault(); } else eatClick = false; }, true);
  el.addEventListener('input', (e) => {
    const k = e.target.dataset.cgc;
    if (k === undefined) return;
    e.stopPropagation();
    const bl = blocks();
    bl[+k].color = e.target.value;
    el.querySelector('.cg-strip').style.background = carCss(bl);
    setBlocks(bl, true);
  });
  el.addEventListener('change', (e) => { if (e.target.dataset.cgc !== undefined) { e.stopPropagation(); setBlocks(blocks(), false); } });
  el.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.cg === 'close') return close();
    if (t.dataset.cg === 'add') return addColour();
    if (t.dataset.cg === 'choose') { kept = editing >= 0 ? lines()[editing].color : null; env.choosePanels(); return; }
    if (t.dataset.cg === 'pick' && aim) { aim = null; render(); requestDraw(); env.refreshChrome(); return; } // back to picking, with the same panels
    if (t.dataset.cg === 'pick') { idle(); picking = true; fresh = -1; render(); requestDraw(); env.refreshChrome(); return; }
    if (t.dataset.cg === 'aim') { aim = { from: null, to: null }; // pressed again: its first click over again
      render(); requestDraw(); env.refreshChrome(); return; }
    if (t.dataset.cg === 'done') { if (aim && editing >= 0) { aim = null; render(); requestDraw(); env.refreshChrome(); } else idle(); return; } // an open group keeps its arrow, and stays open
    if (t.dataset.cgdrop !== undefined) { setBlocks(blocks().filter((_, i) => i !== +t.dataset.cgdrop), false); render(); return; }
    if (t.dataset.lineout !== undefined) takeOff(+t.dataset.lineout);
  });

  // ---- the sheet ----
  const round = (p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
  const at = (s) => round(screenToDoc(s.x, s.y));
  // the end of a line's arrow within reach of a screen point
  function endAt(s) {
    let best = null;
    lines().forEach((cl, k) => ['to', 'from'].forEach((end) => {
      const q = docToScreen(cl[end].x, cl[end].y), d = Math.hypot(q.x - s.x, q.y - s.y);
      if (d < 9 && (!best || d < best.d)) best = { k, end, d };
    }));
    return best;
  }
  function down(e, s) {
    const p = at(s);
    if (aim) { // a click for each end; pressed and dragged, it is placed in one go
      sheet = { kind: 'aim', first: !aim.from, s };
      if (!aim.from) aim = { from: p, to: { ...p } };
      render(); requestDraw(); env.refreshChrome();
      return;
    }
    const hit = endAt(s);
    if (hit) { sheet = { kind: 'end', k: hit.k, end: hit.end, moved: false }; return; }
    if (!picking) return;
    const on = pieceAt(map(), p.x, p.y);
    const ok = !!on && mine().some((x) => x.id === on.id);
    sheet = { kind: 'pick', from: p, to: { ...p }, id: ok ? on.id : null, off: !!on && !ok && !!pattern() }; // off: a panel, but not one of the pattern's
    requestDraw();
  }
  const aimed = (p, e) => (e.shiftKey ? round(snapAngle(aim.from, p, 15)) : p);
  function move(e, s) {
    const p = at(s);
    if (aim) { if (aim.from) { aim.to = aimed(p, e); requestDraw(); } return; }
    if (!sheet) return;
    if (sheet.kind === 'end') { // Shift keeps it to 15° steps, as turning does
      const ls = copy(), cl = ls[sheet.k], other = cl[sheet.end === 'to' ? 'from' : 'to'];
      cl[sheet.end] = round(e.shiftKey ? snapAngle(other, p, 15) : p);
      sheet.moved = true;
      env.setLines(ls, true);
      return;
    }
    sheet.to = p;
    requestDraw();
  }
  const apart = (p, q) => { const a = docToScreen(p.x, p.y), b = docToScreen(q.x, q.y); return Math.hypot(b.x - a.x, b.y - a.y); };
  function upSheet(e, s) {
    const L = sheet;
    sheet = null;
    if (!L) return;
    if (L.kind === 'aim') {
      if (!aim || !aim.from) return;
      const to = aimed(at(s), e);
      if (apart(aim.from, to) >= 6) placeArrow(aim.from, to); // too close to have a direction: still waiting for the second click
      return;
    }
    if (L.kind === 'end') { if (L.moved) env.setLines(copy(), false); return; }
    let ids;
    if (apart(L.from, L.to) < 6) { // a click puts a panel in, or takes it out again
      if (!L.id) { if (L.off) env.say('The pattern isn\'t on that panel. Choose panels puts it there'); requestDraw(); return; }
      ids = picked.includes(L.id) ? picked.filter((id) => id !== L.id) : [...picked, L.id];
    } else { // a box: the panels whose middle is inside it join
      const x0 = Math.min(L.from.x, L.to.x), x1 = Math.max(L.from.x, L.to.x), y0 = Math.min(L.from.y, L.to.y), y1 = Math.max(L.from.y, L.to.y);
      ids = [...new Set([...picked, ...mine().filter((r) => { const cx = r.x + r.w / 2, cy = r.y + r.h / 2; return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1; }).map((r) => r.id)])];
      if (ids.length === picked.length) { requestDraw(); return; }
    }
    setPicked(ids);
  }
  function key(e) {
    if (el.hidden || choosing()) return false;
    if (picking && picked.length && (e.key === 'Delete' || e.key === 'Backspace')) { if (editing >= 0) takeOff(editing); else setPicked([]); return true; }
    if (e.key === 'Enter' && picking && editing >= 0 && !aim) { idle(); return true; }
    if (e.key !== 'Escape' || !(picking || aim)) return false;
    if (aim) aim = aim.from ? { from: null, to: null } : null; // a step back at a time
    else if (editing < 0 && picked.length) picked = [];
    else { idle(); return true; }
    sheet = null;
    render(); requestDraw(); env.refreshChrome();
    return true;
  }

  // on the sheet: every arrow, numbered as its bar is. While panels are picked, each is in its bar's
  // colour, the picked ones lit and the ones with no bar hatched; otherwise only those of the bar the mouse is over
  function drawOverlay(ctx, accent) {
    if (el.hidden || !map()) return;
    const trace = (r) => { ctx.beginPath(); r.points.forEach((q, i) => { const s = docToScreen(q.x, q.y); ctx[i ? 'lineTo' : 'moveTo'](s.x, s.y); }); ctx.closePath(); };
    const tint = (r, col, alpha, w) => {
      if (!r || !r.points) return;
      trace(r); ctx.globalAlpha = alpha; ctx.fillStyle = col; ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
    };
    const arrow = (L, col, w) => {
      const A = docToScreen(L.from.x, L.from.y), B = docToScreen(L.to.x, L.to.y), t = Math.atan2(B.y - A.y, B.x - A.x);
      ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y);
      for (const k of [-1, 1]) { ctx.moveTo(B.x, B.y); ctx.lineTo(B.x - 12 * Math.cos(t + k * 0.45), B.y - 12 * Math.sin(t + k * 0.45)); }
      ctx.lineCap = 'round'; ctx.strokeStyle = col; ctx.lineWidth = w + 1; ctx.stroke(); ctx.lineCap = 'butt'; // one solid colour, like its bar
    };
    const l = pattern(), ls = lines(), m = map(), all = carLinesWithTwins(m, ls), twins = all.slice(ls.length).filter((cl) => !l || l.pattern.panels.includes(cl.regions[0]));
    // a paired panel following its twin's line: dashed, as it is set from the other side
    const twin = (cl) => {
      ctx.setLineDash([6, 4]);
      tint(regionById(m, cl.regions[0]), cl.color || accent, 0.18, 1.5);
      ctx.setLineDash([]);
    };
    ctx.save();
    const twinArrow = (cl) => { ctx.setLineDash([6, 4]); arrow(cl, cl.color || accent, 1.5); ctx.setLineDash([]); };
    const mineIs = (ls[editing] && ls[editing].color) || lineColour(ls); // the open group's colour, or the one the new group will have
    if (choosing()) { /* the arrows alone: the panels are the sheet's own to show */ } else if (picking) {
      for (const cl of ls) for (const id of cl.regions) tint(regionById(m, id), cl.color || accent, 0.3, 1.5);
      twins.forEach(twin);
      for (const r of mine()) {
        if (!r.points || all.some((cl) => cl.regions.includes(r.id))) continue;
        trace(r); ctx.save(); ctx.clip();
        const a = docToScreen(r.x, r.y), b = docToScreen(r.x + r.w, r.y + r.h);
        ctx.beginPath();
        for (let x = a.x - (b.y - a.y); x < b.x; x += 9) { ctx.moveTo(x, b.y); ctx.lineTo(x + (b.y - a.y), a.y); }
        ctx.strokeStyle = 'rgba(16, 17, 20, .45)'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
      }
      for (const id of picked) tint(regionById(m, id), mineIs, 0.35, 3);
    } else if (ls[hover]) {
      for (const id of ls[hover].regions) tint(regionById(m, id), ls[hover].color || accent, 0.3, 2);
      twins.filter((cl) => cl.of === hover).forEach(twin);
    }
    twins.forEach(twinArrow);
    ls.forEach((cl, k) => {
      arrow(cl, cl.color || accent, 2);
      for (const q of [cl.from, cl.to]) { // its ends can be dragged
        const s = docToScreen(q.x, q.y);
        ctx.beginPath(); ctx.arc(s.x, s.y, 5, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = cl.color || accent; ctx.lineWidth = 2.5; ctx.stroke();
      }
      { // its number, as on its bar
        const s = docToScreen((cl.from.x + cl.to.x) / 2, (cl.from.y + cl.to.y) / 2);
        ctx.beginPath(); ctx.arc(s.x, s.y, 10, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = cl.color || accent; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.fillStyle = '#101114'; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(k + 1, s.x, s.y + 0.5);
      }
    });
    if (aim && aim.from) {
      arrow(aim, '#ffffff', 6); // edged in white, to show over its own panels
      arrow(aim, mineIs, 3);
      const q = docToScreen(aim.from.x, aim.from.y);
      ctx.beginPath(); ctx.arc(q.x, q.y, 5, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = mineIs; ctx.lineWidth = 2.5; ctx.stroke();
    }
    if (sheet && sheet.kind === 'pick' && apart(sheet.from, sheet.to) >= 6) {
      const a = docToScreen(sheet.from.x, sheet.from.y), b = docToScreen(sheet.to.x, sheet.to.y);
      ctx.setLineDash([5, 4]); ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.setLineDash([]);
    }
    ctx.restore();
  }

  return {
    open, close, sync, key, drawOverlay, pattern,
    isOpen: () => !el.hidden,
    // the sheet is this window's while a group is open, and for a press on the end of an arrow (holds)
    drawing: () => !el.hidden && !choosing() && (picking || !!aim || !!sheet),
    holds: (s) => !el.hidden && !choosing() && !!endAt(s),
    step: () => (el.hidden ? '' : step()),
    down, move, up: upSheet,
  };
}
