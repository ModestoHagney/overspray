// Overspray: Map mode. The map is what the app knows about the
// sheet beyond pixels: which outline is which panel, which panel is the twin
// of which, and where a panel's centreline runs. Painting tools (fill a
// panel, trim, mirror) work from it; this mode is where it is looked at and
// corrected.

import { SIZE, createImageLayer, loadImage } from '../js/engine.js';
import { regionOutline, regionById, centerLine, snapToOutline, slideAlong, linkParts, alongLink, edgeSpan, labelPoint, panelLabel, linkPoints, linkLength, linkDir, nearestIsStretch, matchPoint, cornersAndEdges, twinLink, twinOf, otherSide, setApart, recentre, syncTwin, addTwins, setMirror, suggestPairs, pointInPolygon, edgeSide, edgeLink, swapLinkEnds, linkMids, midsFit, addMid, moveMid, removeMid, shiftMid, centreSpot, slideSide, alongEdge, MIRROR_KINDS } from '../js/regions.js';
import { pieceAt } from '../js/mirror.js';
import { placeOf, placeAt, laidOver, shifted, setPlace, linesNear, snapTo } from '../js/pieces.js';
import { hexToRgb } from './picker.js';

export const GUIDE = 'Panel guide'; // the layer that puts the panel colours on the car
export const pieces = (map) => (map ? map.regions.filter(r => !r.kind) : []);
const EDGE_REACH = 20; // Link edges: how near an edge the pointer must be to pick it, in screen px
// golden-angle steps keep neighbours in the list far apart in colour
export const hue = (i, alpha = 1) => `hsl(${(i * 137.5) % 360} 62% ${i % 2 ? 64 : 50}% / ${alpha})`;

// where each panel's name goes; worked out once per outline, not per frame
const labelCache = new WeakMap();
function labelOf(r, later) {
  const pts = regionOutline(r), c = labelCache.get(r); // regionOutline: a panel kept as a box has no points of its own
  if (c && c.n === pts.length && c.x0 === pts[0].x && c.y0 === pts[0].y) return c.p;
  const p = labelPoint(r, later);
  labelCache.set(r, { n: pts.length, x0: pts[0].x, y0: pts[0].y, p });
  return p;
}

// a panel's label at (x, y): as big as its room allows, a number bigger than a name.
// z: the zoom, least: it is made no smaller than this, skip: under this it is left out
function drawLabel(ctx, r, room, x, y, { z = 1, weight = 700, least = 0, skip = 0 }) {
  const { text, number, line } = panelLabel(r.name), font = (s) => { ctx.font = `${weight} ${s}px "IBM Plex Mono", monospace`; };
  let size = Math.max(14, number ? Math.min(96, room * 1.2) : Math.min(64, room * 0.7)) * z;
  if (size < skip) return;
  font(size);
  const fit = (room * 1.7 * z) / ctx.measureText(text).width;
  if (fit < 1) { size = Math.max(least, size * fit); if (size < skip) return; font(size); }
  const w = ctx.measureText(text).width, thick = Math.max(2 * z, size / 12);
  const bar = (by) => ctx.fillRect(x - w / 2 - by, y + size * 0.44 - by, w + by * 2, thick + by * 2);
  ctx.lineWidth = Math.max(2, size / 4); ctx.strokeStyle = ctx.fillStyle = '#101114';
  ctx.strokeText(text, x, y); if (line) bar(size / 8);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, x, y); if (line) bar(0);
}

// Linked edges get the same run of colour bands down both sides, so on the car
// the same colours should face each other across the join. Strong colours,
// unlike each other, in an order that reads differently backwards: a link made
// the wrong way round shows up.
// Each link shuffles them into its own order, and leaves out colours close to
// its panels' own fill, so ends of different links rarely share a colour and
// the blocks stand out from the panel. A link's twin gets the same blocks.
const BANDS = ['#ffffff', '#101114', '#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231',
  '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#469990', '#9a6324', '#808000'];
const hueOf = (hex) => {
  const [r, g, b] = hexToRgb(hex).map(v => v / 255), mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  if (d < 0.2) return null; // white, black: never close to a panel
  const h = mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return (h * 60 + 360) % 360;
};
const panelHue = (i) => (i * 137.5) % 360; // as hue() above
function bandsFor(key, avoid) {
  const out = BANDS.filter(c => { const h = hueOf(c); return h === null || avoid.every(a => Math.min(Math.abs(h - a), 360 - Math.abs(h - a)) > 35); });
  let s = Math.imul(key + 1, 2654435761);
  for (let k = out.length - 1; k > 0; k--) {
    s = Math.imul(s ^ (s >>> 15), 2246822507); s ^= s >>> 13;
    const j = (s >>> 0) % (k + 1);
    [out[k], out[j]] = [out[j], out[k]];
  }
  return out;
}
// The links with their colours put away for now (the eye in a panel's list), by the
// panels they join and which of those two's links it is: the map object is a new one after an undo
export const linkId = (m, l) => { const same = (o) => o.a.region === l.a.region && o.b.region === l.b.region; return `${l.a.region}|${l.b.region}|${m.links.filter(same).indexOf(l)}`; };
// a link and its twin share one number (the earlier one's place in the list),
// so they get the same colours; worked out again only when the map changes
let keyCache = { s: null, keys: [] };
function linkKeys(m) {
  const links = m.links || [], s = JSON.stringify([links, m.regions.map(r => [r.mirror, r.mirrorKind, r.center, r.points && r.points.length])]);
  if (s !== keyCache.s) keyCache = { s, keys: links.map((l, i) => { const t = otherSide(m, l); return t ? Math.min(i, links.indexOf(t)) : i; }) };
  return keyCache.keys;
}
// how many blocks of colour a link is cut in
const blockCount = (map, link) => Math.max(3, Math.min(16, Math.round(linkLength(map, link) / 48)));
// and their colours: the same for a link and its twin, none too close to the panels they lie on
function blockColours(map, i, keys, list) {
  const at = (id) => panelHue(list.findIndex(r => r.id === id));
  return bandsFor(keys[i], map.links.filter((l, j) => keys[j] === keys[i]).flatMap(l => [at(l.a.region), at(l.b.region)]));
}
let bandCache = new Map(); // a link side's trimmed bands on the car → { sc, x0, y0 }, see guideCanvas
export const linkColours = (m) => linkKeys(m).map((k) => linkHue(k)); // each link's colour on the sheet, for the list of a panel's links
const linkHue = (i) => `hsl(${(i * 137.5 + 40) % 360} 95% 62%)`;

// Pair panels: the twins the map could still have (see suggestPairs), worked
// out again only when the map changes, not on every redraw of the list
let pairCache = { s: null, list: null };
export function pairList(m) {
  const s = JSON.stringify(m.regions.map(r => [r.id, r.mirror, r.noPair, !!r.center, r.points && r.points.length, r.x, r.y]));
  if (s !== pairCache.s) pairCache = { s, list: suggestPairs(m) };
  return pairCache.list;
}
// While the pairing list is open the sheet is grey, and the panels being
// checked are pink (the first) and blue (the second), on the car too, so
// even a piece too small for its name shows which is which
export const GREY = '#d4d4d8', PAIR_COLOURS = ['#ff2bd6', '#00a3ff'];
const pairColour = (id, ...lists) => { for (const l of lists) if (l && l.includes(id)) return PAIR_COLOURS[l.indexOf(id)]; return GREY; };
let pink = null, pinkAll = false; // ids of the panels the guide on the car shows pink, or null for the usual guide; pinkAll: every one, not just the first
export const setGuidePink = (ids, all = false) => { pink = ids; pinkAll = all; };
const litColour = (id, ids) => (ids.includes(id) ? PAIR_COLOURS[0] : GREY);
// what the guide on the car shows (set on the Map tab, under Sim)
export const guideParts = { colours: true, links: true, centres: true };

// The panel colours, names, linked edges and centrelines as a full-sheet
// picture: what the guide layer on the car is made of (the parts in guideParts).
export function guideCanvas(map) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const ctx = c.getContext('2d');
  ctx.lineJoin = 'round'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const list = pieces(map);
  const trace = (pts) => { ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); };
  if (pink || guideParts.colours) list.forEach((r, i) => {
    trace(regionOutline(r));
    ctx.fillStyle = pink ? (pinkAll ? litColour : pairColour)(r.id, pink) : hue(i); ctx.fill();
    ctx.strokeStyle = '#101114'; ctx.lineWidth = 3; ctx.stroke();
  });
  if (pink) return c; // just the panels being checked, nothing else to look past
  const keys = linkKeys(map), used = new Map();
  if (guideParts.links) (map.links || []).forEach((link, i) => {
    const n = blockCount(map, link), bands = blockColours(map, i, keys, list);
    for (const side of ['a', 'b']) {
      const r = regionById(map, link[side].region);
      if (!r) continue;
      // drawn on a scrap of canvas round the stretch, then trimmed to the spots
      // this edge is nearest to before going on the sheet
      const all = linkPoints(map, link, side, 0, 1, 3);
      if (!all.length) continue;
      // the slow part: kept from the last guide, so a map edit redraws only the links it changed
      const key = JSON.stringify([all, regionOutline(r), bands.slice(0, n)]), kept = bandCache.get(key);
      if (kept) { ctx.drawImage(kept.sc, kept.x0, kept.y0); used.set(key, kept); continue; }
      const x0 = Math.floor(Math.min(...all.map(q => q.x)) - 23), y0 = Math.floor(Math.min(...all.map(q => q.y)) - 23);
      const sc = document.createElement('canvas');
      sc.width = Math.ceil(Math.max(...all.map(q => q.x)) + 23) - x0; sc.height = Math.ceil(Math.max(...all.map(q => q.y)) + 23) - y0;
      const g = sc.getContext('2d');
      g.translate(-x0, -y0);
      g.beginPath(); regionOutline(r).forEach((q, j) => (j ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.closePath();
      g.clip(); // the band stays inside its own panel
      g.lineCap = 'butt'; g.lineWidth = 44; // half falls outside the outline and is clipped away
      for (let k = 0; k < n; k++) {
        const pts = linkPoints(map, link, side, k / n, (k + 1) / n, 3);
        g.beginPath(); pts.forEach((q, j) => (j ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
        g.strokeStyle = bands[k % bands.length]; g.stroke();
      }
      const img = g.getImageData(0, 0, sc.width, sc.height), px = img.data, mine = nearestIsStretch(regionOutline(r), all, 22);
      for (let y = 0; y < sc.height; y++) for (let x = 0; x < sc.width; x++) {
        const o = (y * sc.width + x) * 4;
        if (px[o + 3] && !mine(x0 + x + 0.5, y0 + y + 0.5)) px[o + 3] = 0;
      }
      g.putImageData(img, 0, 0);
      ctx.drawImage(sc, x0, y0);
      used.set(key, { sc, x0, y0 });
    }
  });
  if (guideParts.links) bandCache = used; // the bands of links gone or changed are let go
  if (guideParts.centres) for (const r of list) {
    const cl = centerLine(r);
    if (!cl) continue;
    ctx.save();
    trace(regionOutline(r)); ctx.clip();
    ctx.beginPath(); ctx.moveTo(cl.p0.x, cl.p0.y); ctx.lineTo(cl.p1.x, cl.p1.y);
    ctx.strokeStyle = '#101114'; ctx.lineWidth = 14; ctx.stroke();
    ctx.setLineDash([28, 20]); ctx.strokeStyle = '#ffe119'; ctx.lineWidth = 8; ctx.stroke();
    ctx.restore();
  }
  if (guideParts.colours) list.forEach((r, i) => {
    const p = labelOf(r, list.slice(i + 1));
    drawLabel(ctx, r, p.room, p.x, p.y, { least: 11 });
  });
  return c;
}

export const guideLayer = (doc) => doc.layers.find(l => l.type === 'image' && l.name === GUIDE) || null;
// Puts the guide on the car (a locked layer on top of everything), refreshes
// it after a map edit, or takes it off again.
export async function syncGuide(doc, on) {
  const old = guideLayer(doc);
  if (!on) { if (old) doc.layers.splice(doc.layers.indexOf(old), 1); return; }
  if (!doc.regionMap) return;
  const src = guideCanvas(doc.regionMap).toDataURL('image/png');
  const img = await loadImage(src);
  // another press or edit may have put it on or taken it off while this one waited: never two of it
  const now = guideLayer(doc);
  if (now) { now.img = img; now.src = src; return; }
  if (old) return; // a refresh of one taken off meanwhile: it stays off
  const layer = createImageLayer(img, src, GUIDE);
  layer.scale = 1;
  layer.locked = true; // sheet-sized: it must never be grabbed by a click
  doc.layers.push(layer);
}

// a panel in a sentence: panel 33, or the name it was given
export const partName = (r) => { const l = panelLabel(r.name); return l.number ? `panel ${l.text}` : r.name; };

export function initMap(app, env) {
  const { screenToDoc, docToScreen, requestDraw } = env;
  let pending = null;   // centreline: the first corner clicked, { region, x, y }
  let snap = null;      // centreline and link: where a click would land right now
  // Link edges: which edges meet on the car. Two clicks make one: an edge
  // (the whole of it, corner to corner, lit up under the pointer), then the
  // edge it meets on the other panel; see edgeLink in regions.js for which
  // stretch and which ends that gives. With Ctrl held the ends are placed one
  // click at a time instead: the two ends of the shared stretch on one panel,
  // then the two spots they meet on the other, in the same order. The two
  // ways mix: an edge for one side, two ends for the other. Links live in the map.
  let ends = [];        // the ends set so far for the link being made: { region, x, y }
  let first = null;     // the first side, when it was picked as an edge: { click, side }
  let hover = null;     // what a click would pick right now, as a link with one side or both: { a, b? }
  let handle = null;    // the end of a link under the pointer: a click swaps that link's ends
  let seam = null;      // near a linked edge: that spot and the one it meets, { at, partner }
  let slide = null;     // a link's end being slid along its edge: { region, ends, start, moved }
  // A linked edge shows the blocks of colour the car does, with a handle where
  // each two meet. One that is dragged locks that spot of one panel to that spot
  // of the other (a middle point, see addMid in regions.js) and turns square; the
  // rest follow. Shift+drag on the edge slides the whole side.
  let pull = null;      // a press on a handle or a linked edge: { link, side, t, at, isMid (it is locked), grip (a handle), shift, from, twin, start, moved }
  const linksInView = (m) => { const ls = m.links || []; return app.hidLinks.size ? ls.filter(l => !app.hidLinks.has(linkId(m, l))) : ls; }; // the ones a press can take hold of
  let pickedEdge = null; // a whole side of a link, Shift+clicked for the arrow keys: { link, side, at, from (as it was), off (px moved), way }
  let pickedMid = null; // the handle last grabbed, for the arrow keys: { link, side, t, way, loose } (loose: not locked yet, the first arrow locks it)
  // The Centreline tool shows the two corners of each centreline: one is dragged along
  // its panel's edge, or clicked and moved with the arrow keys
  let centreDrag = null;   // { id, k ('a' or 'b'), start, moved, set (from recentre) }
  let centrePicked = null; // the one last grabbed: { id, k, way }
  // which of a link and its twin was worked on last, so that one stays put when the centreline moves
  const worked = new WeakMap(); let workedN = 0;
  const workOn = (link, t = 0) => { worked.set(link, { n: ++workedN, t }); };
  const lastDone = (link) => worked.get(link);
  let picked = null;    // the link end last grabbed, for the arrow keys to nudge: { region, ends }
  // Pair panels: click a panel, then its pair; again for the next pair. The
  // Centreline tool (from the toolbar) also keeps going, one panel after another.
  let pairFirst = null; // pair: the panel clicked first, waiting for its partner
  let undos = [];       // centreline and pair: how to take back each one made, newest last → what to say
  // Place a part, in three steps (layStep): pick a part (the one under the
  // pointer lights up); then a see-through copy of it goes with the pointer and
  // a click puts it down, whatever is under it; then the copy is dragged, sized
  // by its corners and turned by its round handle until Done. No click ever
  // means two things. Its twin is placed with it. Places live in the map (see
  // pieces.js).
  let lay = null;       // the copy being dragged: { place, kind: 'move' | 'size' | 'turn', at (its line as it was), mid, start, moved }

  let layAt = null;     // where the pointer is on the sheet, for the copy that goes with it
  let layOver = null;   // the part a click would pick, by its id

  const map = () => app.doc.regionMap;
  const sel = () => (map() && app.piece ? regionById(map(), app.piece) : null);

  // the nearest spot on a panel's edge, corners preferred (free: no corner pull)
  function edgeSnap(p, only, reach = 14 / app.view.zoom, free = false) {
    let best = null;
    for (const r of pieces(map())) {
      if (only && r.id !== only) continue;
      const q = snapToOutline(regionOutline(r), p.x, p.y, free ? 0 : 4 / app.view.zoom);
      if (q.d <= reach && (!best || q.d < best.d)) best = { region: r.id, x: q.x, y: q.y, d: q.d };
    }
    return best;
  }
  const centreTarget = () => (pending ? pending.region : app.centreFor);
  // the second end of a stretch stays on the first end's panel; an end of a link already on that edge is landed on exactly
  // (skip: ends not to land on, the ones being slid; free: no pull to corners or ends, Alt held while sliding)
  function linkSnap(p, only = ends.length % 2 ? ends[ends.length - 1].region : null, reach, skip = [], free = false) {
    const hit = edgeSnap(p, only, reach, free);
    if (!hit || free) return hit;
    for (const l of map().links || []) for (const sd of [l.a, l.b]) {
      if (sd.region !== hit.region) continue;
      for (const end of [sd.from, sd.to]) if (!skip.includes(end) && Math.hypot(end.x - hit.x, end.y - hit.y) <= 10 / app.view.zoom) return { region: hit.region, x: end.x, y: end.y };
    }
    return hit;
  }
  // the link a click on this edge spot would start (one side) or make (both), for showing it first
  function edgeHover(hit) {
    if (!hit) return null;
    if (ends.length) return edgeLink(map(), sideA(), hit);
    const side = edgeSide(map(), hit);
    return side && { a: side };
  }
  // The link end under the pointer, with every other end at that same spot on
  // the same panel: where two links butt up on one edge they move together.
  function linkEndAt(s) {
    const m = map(), links = m.links || [];
    for (const l of linksInView(m)) for (const sd of [l.a, l.b]) for (const end of [sd.from, sd.to]) {
      const q = docToScreen(end.x, end.y);
      if (Math.hypot(q.x - s.x, q.y - s.y) > 9) continue;
      const mates = [];
      for (const l2 of links) for (const side of ['a', 'b']) {
        const s2 = l2[side];
        if (s2.region !== sd.region) continue;
        const hit = [s2.from, s2.to].filter(e => Math.hypot(e.x - end.x, e.y - end.y) < 0.6);
        // which way round the stretch runs is pinned, or it would flip to the
        // short way the moment it is slid past half the outline
        if (hit.length) { s2.dir = linkDir(m, l2, side); mates.push(...hit); }
      }
      return { region: sd.region, ends: mates };
    }
    return null;
  }
  // the middle point whose square is nearest the pointer: { link, side, t, at }
  function midAt(s) {
    let best = null, near = 15;
    for (const link of linksInView(map())) for (const q of linkMids(map(), link)) for (const side of ['a', 'b']) {
      const a = docToScreen(q[side].x, q[side].y), d = Math.hypot(a.x - s.x, a.y - s.y);
      if (d < near) { near = d; best = { link, side, t: q.t, at: q[side] }; }
    }
    return best;
  }
  // The handles not locked yet: where two blocks of colour meet, leaving out any
  // beside a locked one, and all of them while zoomed out too far to tell apart
  // → [{ t, a, b }]
  function looseHandles(link) {
    const m = map(), n = blockCount(m, link), c = centreSpot(m, link), taken = [...linkMids(m, link).map(q => q.t), ...(c ? [c.t] : [])];
    if (linkLength(m, link) / n * app.view.zoom < 30) return [];
    const A = linkParts(m, link, 'a', n, Infinity), B = linkParts(m, link, 'b', n, Infinity);
    if (!A.length || !B.length) return [];
    return A.map((part, k) => ({ t: k / n, a: part[0], b: B[k][0] })).slice(1).filter(q => taken.every(t => Math.abs(t - q.t) > 0.4 / n));
  }
  // the handle nearest the pointer, locked or not
  function handleAt(s) {
    let best = midAt(s), near = best ? Math.hypot(docToScreen(best.at.x, best.at.y).x - s.x, docToScreen(best.at.x, best.at.y).y - s.y) : 12;
    if (best) best.isMid = true;
    for (const link of linksInView(map())) for (const q of looseHandles(link)) for (const side of ['a', 'b']) {
      const a = docToScreen(q[side].x, q[side].y), d = Math.hypot(a.x - s.x, a.y - s.y);
      if (d < near) { near = d; best = { link, side, t: q.t, at: q[side], isMid: false }; }
    }
    return best && { ...best, grip: true };
  }
  // the link an edge spot (from edgeSnap) already belongs to, newest first: { link, side, t, at }, or null
  function linkedAt(hit) {
    const links = linksInView(map());
    for (let i = links.length - 1; i >= 0; i--) for (const side of ['a', 'b']) {
      const t = links[i][side].region === hit.region ? alongLink(map(), links[i], side, hit.x, hit.y) : null;
      if (t !== null) return { link: links[i], side, t, at: { x: hit.x, y: hit.y } };
    }
    return null;
  }
  // what a press here is on: a handle, or a spot along a linked edge
  function pullAt(s) {
    const p = screenToDoc(s.x, s.y), hit = handleAt(s), edge = hit ? null : edgeSnap(p, null, EDGE_REACH / app.view.zoom, true);
    return hit || (edge && linkedAt(edge));
  }
  const syncMids = (link, twin) => { if (twin && map().links.includes(twin)) syncTwin(map(), link, twin); };
  // shows the square being moved and the spot it meets
  function seamAt(link, side, t) {
    const q = linkMids(map(), link).find(q => Math.abs(q.t - t) < 2e-4);
    seam = q ? { at: q[side], partner: q[side === 'a' ? 'b' : 'a'] } : null;
  }
  function pullMove(p) {
    const d = pull, m = map();
    if (d.grip && !d.isMid && !d.shift) { // the first move of a loose handle locks it
      const t = addMid(m, d.link, d.t);
      if (t === null) { pull = null; env.say('Too close to an end or another handle'); requestDraw(); return; }
      d.t = t; d.isMid = d.made = true;
    }
    if (d.isMid) {
      if (d.shift) d.t = shiftMid(m, d.link, d.side, d.t, p.x, p.y);
      else moveMid(m, d.link, d.side, d.t, p.x, p.y);
      seamAt(d.link, d.side, d.t);
    } else if (d.shift) slideSide(m, d.link, d.side, d.from, alongEdge(m, { a: d.from }, 'a', d.at, p));
    else return;
    workOn(d.link, d.t);
    syncMids(d.link, d.twin);
    requestDraw();
  }
  // said once, as a handle locks: a panel with nothing to copy it over by
  function bareNote(link, twin) {
    const m = map(), bare = !twin && !centreSpot(m, link) ? ['a', 'b'].map(k => regionById(m, link[k].region)).filter((r, k, all) => r && !r.mirror && !r.center && all.indexOf(r) === k).map(r => r.name) : [];
    return bare.length ? `Locked on this side only: ${bare.join(' and ')} ${bare.length > 1 ? 'have' : 'has'} no centreline or pair` : undefined;
  }
  function pullUp() {
    const d = pull;
    pull = null;
    if (d.isMid || (d.grip && !d.moved)) pickedMid = { link: d.link, side: d.side, t: d.t, loose: !d.isMid };
    else if (d.shift && !d.grip && !d.moved) { pickedEdge = { link: d.link, side: d.side, at: d.at, from: d.from, off: 0 }; }
    if (d.moved) {
      seam = null;
      if (d.isMid || d.shift) env.mapChanged(d.made ? bareNote(d.link, d.twin) : undefined);
      else env.say(looseHandles(d.link).length ? 'Drag one of the handles, where two colours meet' : 'Zoom in to see the handles, then drag one where two colours meet');
    } else requestDraw();
    env.refreshChrome();
  }
  // the corner of a centreline under the pointer: { id, k }, or null
  function centreAt(s) {
    let best = null, near = 11;
    for (const r of pieces(map())) if (r.center && !r.mirror && (!app.centreFor || app.centreFor === r.id)) for (const k of ['a', 'b']) {
      const q = docToScreen(r.center[k].x, r.center[k].y), d = Math.hypot(q.x - s.x, q.y - s.y);
      if (d < near) { near = d; best = { id: r.id, k }; }
    }
    return best;
  }
  // one corner of a centreline to a spot on the edge, its links with it; the two corners stay apart
  function moveCentre(r, k, to, set) {
    const c = { a: r.center.a, b: r.center.b, [k]: { x: Math.round(to.x * 10) / 10, y: Math.round(to.y * 10) / 10 } };
    if (Math.hypot(c.a.x - c.b.x, c.a.y - c.b.y) < 2) return;
    set(c);
    requestDraw();
  }
  function centreUp() {
    const d = centreDrag;
    centreDrag = null;
    centrePicked = { id: d.id, k: d.k };
    app.piece = d.id;
    undos = []; // Backspace takes back lines just made; Ctrl+Z takes back a move
    if (d.moved) { addTwins(map()); env.mapChanged(); } else requestDraw();
    env.refreshChrome();
  }
  // Left/Right on the corner last grabbed, as nudge does for a link's end
  function nudgeCentre(dir, step) {
    const m = map(), d = centrePicked, r = regionById(m, d.id);
    if (!r || !r.center) { centrePicked = null; requestDraw(); return; }
    const pts = regionOutline(r), at = r.center[d.k];
    if (!d.way) {
      const fwd = slideAlong(pts, at.x, at.y, 1), back = slideAlong(pts, at.x, at.y, -1), dx = fwd.x - back.x, dy = fwd.y - back.y;
      d.way = (Math.abs(dx) > 0.1 ? dx : dy) > 0 ? 1 : -1;
    }
    moveCentre(r, d.k, slideAlong(pts, at.x, at.y, dir * d.way * step), recentre(m, r, lastDone));
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => { addTwins(map()); env.mapChanged(); }, 400);
  }
  // Left/Right on the handle last grabbed, as nudge does for an end; a loose one locks first
  function nudgeMid(dir, step) {
    const m = map(), d = pickedMid;
    if (d.loose && (m.links || []).includes(d.link)) {
      const t = addMid(m, d.link, d.t);
      if (t === null) { env.say('Too close to an end or another handle'); return; }
      d.t = t; d.loose = false; d.made = true;
      env.refreshChrome(); // the hint can offer to unlock it now
    }
    const q = (m.links || []).includes(d.link) && linkMids(m, d.link).find(q => Math.abs(q.t - d.t) < 2e-4), r = q && regionById(m, d.link[d.side].region);
    if (!r) { pickedMid = null; requestDraw(); return; }
    const pts = regionOutline(r), at = q[d.side];
    if (!d.way) {
      const fwd = slideAlong(pts, at.x, at.y, 1), back = slideAlong(pts, at.x, at.y, -1), dx = fwd.x - back.x, dy = fwd.y - back.y;
      d.way = (Math.abs(dx) > 0.1 ? dx : dy) > 0 ? 1 : -1;
    }
    const to = slideAlong(pts, at.x, at.y, dir * d.way * step), twin = twinOf(m, d.link);
    moveMid(m, d.link, d.side, d.t, to.x, to.y);
    workOn(d.link, d.t);
    syncMids(d.link, twin);
    seam = null;
    requestDraw();
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => { env.mapChanged(d.made ? bareNote(d.link, twin) : undefined); d.made = false; }, 400);
  }
  // Left/Right on the whole edge last Shift+clicked, both ends and its handles together
  function nudgeEdge(dir, step) {
    const m = map(), d = pickedEdge;
    if (!(m.links || []).includes(d.link)) { pickedEdge = null; requestDraw(); env.refreshChrome(); return; }
    if (!d.way) { // which way along the edge is right (or down) on the sheet, where it was clicked
      const on = slideAlong(regionOutline(regionById(m, d.link[d.side].region)), d.at.x, d.at.y, 1), dx = on.x - d.at.x, dy = on.y - d.at.y;
      d.way = ((Math.abs(dx) > 0.1 ? dx : dy) > 0 ? 1 : -1) * Math.sign(alongEdge(m, { a: d.from }, 'a', d.at, on) || 1);
    }
    const twin = twinOf(m, d.link);
    d.off += dir * d.way * step; // from where it was, so many small steps do not add up their rounding
    slideSide(m, d.link, d.side, d.from, d.off);
    workOn(d.link);
    syncMids(d.link, twin);
    requestDraw();
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => env.mapChanged(), 400);
  }
  // would moving these ends to `to` land them on the other end of their own stretch?
  const clashes = (moving, to) => map().links.some(l => [l.a, l.b].some(sd =>
    (moving.includes(sd.from) ? [sd.to] : moving.includes(sd.to) ? [sd.from] : []).some(o => Math.hypot(o.x - to.x, o.y - to.y) < 2)));
  // moves the ends, unless that takes one past a middle point of its link → whether it did
  function placeEnds(moving, to) {
    const old = moving.map(e => ({ x: e.x, y: e.y })), mine = map().links.filter(l => [l.a, l.b].some(sd => moving.includes(sd.from) || moving.includes(sd.to))), fitted = mine.map(l => midsFit(map(), l));
    place(moving, to);
    if (mine.every((l, k) => midsFit(map(), l) || !fitted[k])) return true;
    moving.forEach((e, k) => Object.assign(e, old[k]));
    return false;
  }
  const place = (moving, to) => { for (const end of moving) { end.x = Math.round(to.x * 10) / 10; end.y = Math.round(to.y * 10) / 10; } };
  // Left/Right: the picked end `step` px along its panel's edge, Right whichever way
  // goes more right on screen at the first press (on an upright edge: down), never past a sharp corner
  function nudge(dir, step) {
    const m = map(), r = picked && regionById(m, picked.region);
    // gone if the link was removed or the map replaced (undo)
    if (!r || !(m.links || []).some(l => [l.a, l.b].some(sd => picked.ends.includes(sd.from) || picked.ends.includes(sd.to)))) { picked = null; requestDraw(); return; }
    const e0 = picked.ends[0], pts = regionOutline(r);
    // settled on the first press and kept: which way round the outline Right goes
    // (so a bend can't flip it), and the edge the end stays on (it stops at sharp corners)
    if (!picked.way) {
      const fwd = slideAlong(pts, e0.x, e0.y, 1), back = slideAlong(pts, e0.x, e0.y, -1);
      const dx = fwd.x - back.x, dy = fwd.y - back.y;
      picked.way = (Math.abs(dx) > 0.1 ? dx : dy) > 0 ? 1 : -1;
      picked.span = edgeSpan(pts, e0.x, e0.y, dir * picked.way);
    }
    const to = slideAlong(pts, e0.x, e0.y, dir * picked.way * step, picked.span);
    if (clashes(picked.ends, to)) { env.say('The two ends need to be apart'); return; }
    if (!placeEnds(picked.ends, to)) { env.say('A locked handle is in the way'); return; }
    syncTwins(picked.pairs);
    seam = null;
    requestDraw();
    // saved, sent live and one undo step once the presses stop, not on every one
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => env.mapChanged(), 400);
  }
  let nudgeTimer = null;
  // the twins of the links these ends belong to, found before they move: [link, twin] pairs
  function twinsOf(moving) {
    const m = map(), mine = (m.links || []).filter(l => [l.a, l.b].some(sd => moving.includes(sd.from) || moving.includes(sd.to)));
    return mine.map(l => [l, twinOf(m, l)]).filter(([, t]) => t && !mine.includes(t));
  }
  // once editing stops, the twins on the other side of the car follow
  const syncTwins = (pairs) => { for (const [l] of pairs) workOn(l); for (const [l, t] of pairs) if (map().links.includes(t)) syncTwin(map(), l, t); };
  const nameOf = (id) => (regionById(map(), id) || { name: id }).name;
  // a link goes with its twin on the other side of the car, as they were made: → the twin removed, or null
  function dropLink(m, link) {
    const twin = twinOf(m, link);
    if (app.linkOn === link || app.linkOn === twin) app.linkOn = null;
    for (const l of [link, twin]) if (l) m.links.splice(m.links.indexOf(l), 1);
    picked = pickedMid = pickedEdge = null;
    return twin;
  }
  function removeLink(link) {
    const twin = dropLink(map(), link);
    seam = null;
    env.mapChanged(twin ? 'Link removed, and its twin on the other side' : 'Link removed');
  }
  // a link's switch in Properties: the other side of the car follows it, or each is set by hand
  function matchSides(link, on) {
    const twin = setApart(map(), link, !on);
    workOn(link);
    picked = pickedMid = pickedEdge = seam = null;
    env.mapChanged(on ? (twin ? 'The other side matches this one again' : 'Both sides match from the next change') : 'Each side is adjusted by itself now');
  }
  function linkClick(p, remove, one) {
    const m = map();
    if (remove) {
      const q = docToScreen(p.x, p.y), mid = midAt(q);
      if (mid) {
        const twin = twinOf(m, mid.link);
        removeMid(m, mid.link, mid.t);
        pickedMid = null;
        if (twin) syncTwin(m, mid.link, twin);
        seam = null;
        env.mapChanged('Unlocked');
        return;
      }
      const hit = matchPoint(m, p.x, p.y, 12 / app.view.zoom);
      if (!hit || !linksInView(m).includes(m.links[hit.index])) { env.say('No link there to remove'); return; }
      removeLink(m.links[hit.index]);
      return;
    }
    const n = ends.length;
    if (!one) return edgeClick(edgeSnap(p, null, EDGE_REACH / app.view.zoom, true));
    const hit = linkSnap(p);
    if (!hit) { env.say(n % 2 ? 'Click the other end on the same panel\'s edge' : 'Click closer to a panel\'s edge'); return; }
    if (n % 2 && Math.hypot(hit.x - ends[n - 1].x, hit.y - ends[n - 1].y) < 2) { env.say('The two ends need to be apart'); return; }
    if (!n) first = null;
    ends.push(hit);
    if (ends.length < 4) { hover = null; requestDraw(); env.refreshChrome(); return; }
    const [a1, a2, b1, b2] = ends, pt = (c) => ({ x: Math.round(c.x * 10) / 10, y: Math.round(c.y * 10) / 10 });
    addLink({ a: first ? first.side : { region: a1.region, from: pt(a1), to: pt(a2) }, b: { region: b1.region, from: pt(b1), to: pt(b2) } });
  }
  // a click on an edge: the first side of a link, or the side it meets
  function edgeClick(hit) {
    const m = map();
    if (!hit) { env.say('Click closer to a panel\'s edge'); return; }
    if (!ends.length) {
      const side = edgeSide(m, hit);
      if (!side) { env.say('No corners on this panel to find an edge by. Ctrl+click places the ends one at a time'); return; }
      first = { click: hit, side };
      ends = [{ region: hit.region, ...side.from }, { region: hit.region, ...side.to }];
      hover = null;
      requestDraw(); env.refreshChrome();
      return;
    }
    const link = edgeLink(m, sideA(), hit);
    if (!link) { env.say(regionById(m, hit.region) && !edgeSide(m, hit) ? 'No corners on this panel to find an edge by. Ctrl+click places the ends one at a time' : 'Click the edge it meets: another edge, not the same one'); return; }
    addLink(link);
  }
  // the side already set, as edgeLink takes it: the edge clicked, or the two ends placed by hand
  const sideA = () => (first ? first.click : { region: ends[0].region, from: ends[0], to: ends[1] });
  function addLink(link) {
    const m = map();
    (m.links || (m.links = [])).push(link);
    const twin = twinLink(m, link); // the matching edges on the other side of the car get linked too
    if (twin) m.links.push(twin);
    ends = []; snap = first = hover = null;
    env.mapChanged(`Linked ${nameOf(link.a.region)} and ${nameOf(link.b.region)}` + (twin ? `, and ${nameOf(twin.a.region)} and ${nameOf(twin.b.region)}` : ''));
  }
  // The link with an end under the pointer, newest first: { link, at }
  function endAt(s) {
    const links = linksInView(map());
    for (let i = links.length - 1; i >= 0; i--) for (const sd of [links[i].a, links[i].b]) for (const end of [sd.from, sd.to]) {
      const q = docToScreen(end.x, end.y);
      if (Math.hypot(q.x - s.x, q.y - s.y) <= 9) return { link: links[i], at: end };
    }
    return null;
  }
  // a click on either end of a link: made the wrong way round, its ends swap over (its twin's too)
  function swapAt(s) {
    const m = map(), hit = endAt(s);
    if (!hit) return false;
    const twin = twinOf(m, hit.link);
    swapLinkEnds(m, hit.link);
    if (twin) syncTwin(m, hit.link, twin);
    seam = handle = picked = null;
    env.mapChanged(`Ends swapped on the link between ${nameOf(hit.link.a.region)} and ${nameOf(hit.link.b.region)}` + (twin ? ', and on its twin' : ''));
    return true;
  }

  const copied = (added) => (added.length ? `, and ${added.length} link${added.length > 1 ? 's' : ''} copied to the other side` : '');
  // by content, not by object: an undo then redo swaps in a fresh copy of the map
  const dropAdded = (added) => { const l = map().links || [], keys = added.map(t => JSON.stringify(t)); for (let i = l.length - 1; i >= 0; i--) { const k = keys.indexOf(JSON.stringify(l[i])); if (k >= 0) { l.splice(i, 1); keys.splice(k, 1); } } };

  // the panel whose edge is nearest, for a line started off every panel (a wing that sits above the side)
  function nearestPiece(p, not) {
    let best = null;
    for (const r of pieces(map())) {
      if (r.id === not) continue;
      const d = snapToOutline(regionOutline(r), p.x, p.y).d;
      if (!best || d < best.d) best = { r, d };
    }
    return best && best.r;
  }
  // the copy's handles on the screen: its four corners, and the round one that turns it, off the middle of its first side.
  // Round a copy that is small on the screen they stand further out, to leave its middle free to drag it by
  function layHandles(over) {
    const mid = docToScreen(over.mid.x, over.mid.y), corners = over.box.map(q => docToScreen(q.x, q.y));
    const half = Math.min(...[1, 2].map(i => Math.hypot(corners[i].x - corners[i - 1].x, corners[i].y - corners[i - 1].y) / 2)), out = Math.max(0, 20 - half);
    const box = corners.map(q => { const l = Math.hypot(q.x - mid.x, q.y - mid.y) || 1; return { x: q.x + (q.x - mid.x) / l * out, y: q.y + (q.y - mid.y) / l * out }; });
    const top = { x: (box[0].x + box[1].x) / 2, y: (box[0].y + box[1].y) / 2 }, l = Math.hypot(top.x - mid.x, top.y - mid.y) || 1;
    return { box, top, turn: { x: top.x + (top.x - mid.x) / l * 26, y: top.y + (top.y - mid.y) / l * 26 } };
  }
  const layStep = () => { const cur = app.tool === 'mplace' && map() ? sel() : null; return !cur ? 'pick' : placeOf(map(), cur.id) ? 'adjust' : 'place'; };
  // the part a click here picks: one that is placed, by its copy on the car, or the panel under the pointer
  function partAt(p) {
    const m = map(), on = [...(m.places || [])].reverse().find(pl => { const over = laidOver(m, pl); return over && pointInPolygon(over.pts, p.x, p.y); });
    return on ? regionById(m, on.piece.region) : pieceAt(m, p.x, p.y);
  }
  // where the part would go if it were put down here; null over the part itself
  function layHere(cur, p) {
    const m = map();
    if (pointInPolygon(regionOutline(cur), p.x, p.y)) return null;
    const r = pieceAt({ ...m, regions: m.regions.filter(o => o !== cur) }, p.x, p.y) || nearestPiece(p, cur.id);
    return r && placeAt(cur, r, p.x, p.y);
  }
  // which part of the adjusted copy is under the pointer
  function layGrip(over, p, s) {
    const h = layHandles(over), by = (q) => Math.hypot(q.x - s.x, q.y - s.y) <= 9;
    return by(h.turn) ? 'turn' : h.box.some(by) ? 'size' : pointInPolygon(over.pts, p.x, p.y) || pointInPolygon(over.box, p.x, p.y) ? 'move' : null;
  }
  function layDown(p, s) {
    const m = map(), cur = sel(), step = layStep();
    if (step === 'adjust') { // a press on the copy moves, sizes or turns it; anywhere else does nothing
      const place = placeOf(m, cur.id), over = laidOver(m, place), kind = over && layGrip(over, p, s);
      if (kind) lay = { place, kind, at: place.at, mid: over.mid, start: p, moved: false };
      return;
    }
    if (step === 'pick') {
      const r = partAt(p);
      if (r) { layAt = p; layOver = null; env.pickPiece(r.id); } else env.say('Click a part to place');
      return;
    }
    const made = layHere(cur, p);
    if (!made) { env.say(`Click where ${partName(cur)} sits on the car`); return; }
    const twin = setPlace(m, made);
    env.mapChanged(`${cur.name} placed over ${nameOf(made.at.region)}${twin ? `, and ${nameOf(twin.piece.region)} on the other side` : ''}. Drag it into position`);
  }
  // the pointer moves with no button down: the copy follows it, or what a click would do shows
  function layHover(p, s) {
    const step = layStep(), cur = sel();
    layAt = p;
    if (step === 'pick') {
      const r = partAt(p);
      if ((r && r.id) !== layOver) { layOver = r && r.id; requestDraw(); }
      env.pointer(r ? 'pointer' : 'default');
    } else if (step === 'place') { env.pointer('copy'); requestDraw(); }
    else {
      const over = laidOver(map(), placeOf(map(), cur.id));
      env.pointer({ move: 'move', size: 'nwse-resize', turn: 'grab' }[over && layGrip(over, p, s)] || 'default');
    }
  }
  function layMove(p) {
    const { mid, start } = lay, to = { x: p.x - mid.x, y: p.y - mid.y }, was = { x: start.x - mid.x, y: start.y - mid.y };
    lay.moved = true;
    lay.place.at = shifted(lay.at, mid, lay.kind === 'move' ? { dx: p.x - start.x, dy: p.y - start.y }
      : lay.kind === 'turn' ? { turn: Math.atan2(to.y, to.x) - Math.atan2(was.y, was.x) }
        : { size: Math.max(0.05, Math.hypot(to.x, to.y) / (Math.hypot(was.x, was.y) || 1)) });
    requestDraw();
  }
  // the piece's place changed: its twin's follows
  async function layDone(place, msg) { setPlace(map(), place); const saved = env.mapChanged(msg); env.refreshChrome(); await saved; }
  // Fit a piece's copy (the picked one's) to the lines drawn on the panel under it → whether any fitted
  async function snapPlace(id = app.piece) {
    const t = app.doc.template, img = t && await loadImage(t.src); // kept only as its lines (see templateLines)
    const place = img && t === app.doc.template && map() && placeOf(map(), id), over = place && laidOver(map(), place);
    if (!over) return false;
    const xs = over.pts.map(q => q.x), ys = over.pts.map(q => q.y), pad = 12 + 0.6 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - pad)), y0 = Math.max(0, Math.floor(Math.min(...ys) - pad));
    const w = Math.min(SIZE, Math.ceil(Math.max(...xs) + pad)) - x0, h = Math.min(SIZE, Math.ceil(Math.max(...ys) + pad)) - y0;
    if (w < 4 || h < 4) return false;
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.drawImage(img, -x0, -y0, SIZE, SIZE);
    const px = g.getImageData(0, 0, w, h).data, gray = Uint8Array.from({ length: w * h }, (_, i) => Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]));
    const to = snapTo(linesNear(gray, w, h, x0, y0), over.pts, over.mid);
    if (!to) { env.say('No lines near it that fit. Move it closer, or place it by hand'); return false; }
    place.at = shifted(place.at, over.mid, to);
    await layDone(place, 'Snapped to the lines');
    return true;
  }

  function down(e, s) {
    if (!map()) return;
    const p = screenToDoc(s.x, s.y);
    if (app.tool === 'mplace') {
      layDown(p, s);
      return;
    }
    if (app.tool === 'mlink') {
      // a press on a link's end: a drag slides it along the edge, a plain click still counts as a click there
      const one = e.ctrlKey || e.metaKey || ends.length % 2 === 1; // one end at a time: Ctrl held, or a stretch half placed
      pickedMid = pickedEdge = null;
      const grab = !e.altKey && !ends.length ? linkEndAt(s) : null;
      if (grab) grab.pairs = twinsOf(grab.ends);
      const on = !grab && !one && !e.altKey && !ends.length ? pullAt(s) : null;
      const mine = app.linkOn, held = mine && (grab ? grab.ends.some(q => [mine.a, mine.b].some(sd => sd.from === q || sd.to === q)) : on && on.link === mine);
      if (mine && !held) env.letLinkGo(); // a press anywhere else: every link shows in full again
      if (grab && e.shiftKey) { picked = grab; requestDraw(); env.refreshChrome(); return; } // fine-tune it with the arrow keys
      if (grab) { slide = { ...grab, start: s, moved: false, one }; picked = grab; return; }
      if (on) { picked = null; pull = { ...on, twin: twinOf(map(), on.link), shift: e.shiftKey, from: structuredClone({ ...on.link[on.side], dir: linkDir(map(), on.link, on.side) }), start: s, moved: false }; }
      else linkClick(p, e.altKey, one);
      return;
    }
    if (app.tool === 'mcentre') {
      const grab = pending ? null : centreAt(s);
      centrePicked = null;
      if (grab) { snap = null; centreDrag = { ...grab, start: s, moved: false, set: recentre(map(), regionById(map(), grab.id), lastDone) }; return; }
      const hit = edgeSnap(p, centreTarget());
      if (!hit) { env.say(pending ? 'Click the matching corner on the same panel' : 'Click closer to the panel\'s edge'); return; }
      if (!pending) { pending = hit; requestDraw(); env.refreshChrome(); return; }
      if (Math.hypot(hit.x - pending.x, hit.y - pending.y) < 2) { env.say('The two corners need to be apart'); return; }
      const r = regionById(map(), hit.region), pt = (c) => ({ x: Math.round(c.x * 10) / 10, y: Math.round(c.y * 10) / 10 });
      const before = r.center, first = pending, links = structuredClone(map().links);
      recentre(map(), r, lastDone)({ a: pt(pending), b: pt(hit) });
      pending = snap = null;
      app.piece = r.id;
      const added = addTwins(map()); // links made before the centreline get their twins now
      if (app.centreFor) { app.centreFor = null; app.tool = 'mpick'; } // from the panel's button: just that one
      else undos.push(() => { const x = regionById(map(), r.id); if (!x) return ''; if (before) { x.center = before; if (links) map().links = links; } else { delete x.center; dropAdded(added); } pending = first; return `Centreline taken off ${x.name}`; });
      env.mapChanged(`Centreline set on ${r.name}${copied(added)}`);
      return;
    }
    if (app.tool === 'mpair') {
      const r = pieceAt(map(), p.x, p.y);
      if (!r) { env.say('Click a panel'); return; }
      if (app.pairOpen) { env.pairPick(r.id); return; } // a row of the list is open: this is the panel to pair it with instead
      if (!pairFirst) { pairFirst = r.id; env.pickPiece(r.id); return; }
      if (r.id === pairFirst) { env.say('Now click its pair, a different panel'); return; }
      const a = regionById(map(), pairFirst), before = map().regions.map(x => [x.id, x.mirror, x.mirrorKind]);
      setMirror(map(), a, r.id);
      const added = addTwins(map());
      pairFirst = null;
      app.piece = a.id; // shows the pair just made
      undos.push(() => {
        for (const [id, m, k] of before) { const x = regionById(map(), id); if (!x) continue; if (m) x.mirror = m; else delete x.mirror; if (k) x.mirrorKind = k; else delete x.mirrorKind; }
        dropAdded(added);
        pairFirst = app.piece = a.id;
        return `${a.name} and ${r.name} unpaired`;
      });
      env.mapChanged(`${a.name} paired with ${r.name}${copied(added)}`);
      return;
    }
    const r = pieceAt(map(), p.x, p.y);
    env.pickPiece(r ? r.id : null);
  }

  function move(e, s) {
    if (!map()) return;
    if (lay) { layMove(screenToDoc(s.x, s.y)); return; }
    if (app.tool === 'mplace' && map()) { layHover(screenToDoc(s.x, s.y), s); return; }
    if (app.tool === 'mlink') {
      const p = screenToDoc(s.x, s.y);
      if (slide) {
        if (!slide.moved && Math.hypot(s.x - slide.start.x, s.y - slide.start.y) < 4) return;
        slide.moved = true;
        const to = linkSnap(p, slide.region, Infinity, slide.ends, e.altKey);
        // an end may not land on the other end of its own stretch
        if (to && !clashes(slide.ends, to)) placeEnds(slide.ends, to);
        snap = seam = null;
        requestDraw();
        return;
      }
      if (pull) {
        if (!pull.moved && Math.hypot(s.x - pull.start.x, s.y - pull.start.y) < 4) return;
        pull.moved = true;
        snap = hover = handle = null;
        pullMove(p);
        return;
      }
      // what a click here would do: place one end, swap a link's ends, or pick the edge lit up
      const one = e.ctrlKey || e.metaKey || ends.length % 2 === 1;
      snap = one ? linkSnap(p) : null;
      const end = !one && !ends.length && !e.altKey ? endAt(s) : null;
      const mid = !one && !end && !ends.length ? e.altKey ? midAt(s) : handleAt(s) : null;
      handle = (end || mid) && (end || mid).at;
      const edge = one || handle || e.altKey ? null : edgeSnap(p, null, EDGE_REACH / app.view.zoom, true);
      hover = edge && (ends.length || !linkedAt(edge)) ? edgeHover(edge) : null; // a part that is linked is for adjusting, not for starting another link
      const m = matchPoint(map(), p.x, p.y, 10 / app.view.zoom); // where this spot lands on the other panel
      seam = m ? { at: m.at, partner: m.partner } : null;
      requestDraw();
      return;
    }
    if (app.tool !== 'mcentre') return;
    if (centreDrag) {
      const d = centreDrag, r = regionById(map(), d.id);
      if (!d.moved && Math.hypot(s.x - d.start.x, s.y - d.start.y) < 4) return;
      d.moved = true;
      const p = screenToDoc(s.x, s.y), to = r && r.center && edgeSnap(p, d.id, Infinity, e.altKey);
      if (to) moveCentre(r, d.k, to, d.set);
      return;
    }
    const on = pending ? null : centreAt(s), hit = on ? { region: on.id, ...regionById(map(), on.id).center[on.k] } : edgeSnap(screenToDoc(s.x, s.y), centreTarget());
    if ((hit && hit.x) !== (snap && snap.x) || (hit && hit.y) !== (snap && snap.y)) { snap = hit; requestDraw(); }
  }

  function up() {
    if (lay) { const d = lay; lay = null; if (d.moved) layDone(d.place); return; }
    if (pull) return pullUp();
    if (centreDrag) return centreUp();
    if (!slide) return;
    const d = slide;
    slide = null;
    if (d.moved) { syncTwins(d.pairs); env.mapChanged(); env.refreshChrome(); }
    else { picked = null; if (d.one || !swapAt(d.start)) linkClick(screenToDoc(d.start.x, d.start.y), false, d.one); }
  }

  function key(e) {
    if (app.tool === 'mcentre' && centrePicked && !pending && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { nudgeCentre(e.key === 'ArrowRight' ? 1 : -1, e.shiftKey ? 10 : 1); return true; }
    if (app.tool === 'mlink' && pickedMid && !ends.length && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { nudgeMid(e.key === 'ArrowRight' ? 1 : -1, e.shiftKey ? 10 : 1); return true; }
    if (app.tool === 'mlink' && pickedEdge && !ends.length && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { nudgeEdge(e.key === 'ArrowRight' ? 1 : -1, e.shiftKey ? 10 : 1); return true; }
    if (app.tool === 'mlink' && picked && !ends.length && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { nudge(e.key === 'ArrowRight' ? 1 : -1, e.shiftKey ? 10 : 1); return true; }
    if (app.tool === 'mpair' && !pairFirst && (e.key === 'f' || e.key === 'F') && sel() && sel().mirror) { // the next flip for the pair just made
      env.mapFlip(MIRROR_KINDS[(MIRROR_KINDS.indexOf(sel().mirrorKind || 'flip') + 1) % MIRROR_KINDS.length]);
      return true;
    }
    const back = e.key === 'Backspace' || e.key === 'Delete';
    if (app.tool === 'mplace' && map() && app.piece) {
      const place = placeOf(map(), app.piece), way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], by = e.shiftKey ? 10 : 1;
      if (place && way) { place.at = shifted(place.at, { x: 0, y: 0 }, { dx: way[0] * by, dy: way[1] * by }); layDone(place); return true; }
      if (place && back) { env.unplace(); return true; }
      if (e.key === 'Escape') { env.layCancel(); return true; }
      if (place && e.key === 'Enter') { env.layDone(); return true; }
    }
    if (app.tool === 'mpick' && back && map() && !env.groupEditing() && placeOf(map(), app.piece)) { env.unplace(); return true; }
    if ((app.tool === 'mcentre' || app.tool === 'mpair') && back) { // takes back the last click
      if (pending || pairFirst) { pending = snap = pairFirst = null; if (app.tool === 'mpair') env.pickPiece(null); else { requestDraw(); env.refreshChrome(); } }
      else if (undos.length) env.mapChanged(undos.pop()());
      return true;
    }
    if (app.tool === 'mlink' && back) { // takes back the last click, or the last link made
      if (ends.length) { if (first && ends.length === 2) ends = []; else ends.pop(); if (ends.length < 2) first = null; hover = null; requestDraw(); env.refreshChrome(); }
      else if (app.linkOn && (map().links || []).includes(app.linkOn)) removeLink(app.linkOn); // the one picked in the list
      else if (map() && (map().links || []).length) { const m = map(), twin = dropLink(m, m.links[m.links.length - 1]); seam = null; env.mapChanged(twin ? 'Last link removed, and its twin' : 'Last link removed'); }
      return true;
    }
    if (app.tool === 'mpick' && e.key === 'Enter' && env.groupEditing()) { env.groupDone(); return true; }
    if (e.key !== 'Escape') return false;
    if (app.tool === 'mpick' && env.groupEditing()) env.groupCancel();
    else if (app.tool === 'mpair' && app.pairOpen) env.pairClose();
    else if (pending) { pending = null; requestDraw(); env.refreshChrome(); }
    else if (pairFirst) { pairFirst = null; env.pickPiece(null); }
    else if ((picked || pickedMid || pickedEdge) && app.tool === 'mlink') { picked = pickedMid = pickedEdge = null; requestDraw(); env.refreshChrome(); }
    else if (centrePicked && app.tool === 'mcentre') { centrePicked = null; requestDraw(); env.refreshChrome(); }
    else if (ends.length) { ends = []; first = hover = null; requestDraw(); env.refreshChrome(); }
    else if (app.tool === 'mcentre' || app.tool === 'mlink' || app.tool === 'mpair' || app.tool === 'mplace') env.setTool('mpick');
    else env.pickPiece(null);
    return true;
  }
  function cancel() { centreDrag = centrePicked = pending = snap = seam = slide = pull = pickedMid = pickedEdge = picked = pairFirst = lay = layAt = layOver = first = hover = handle = app.linkOn = null; env.pointer(null); ends = []; undos = []; }

  const hint = () => {
    if (app.tool === 'hand') return 'Drag to move the sheet · wheel zooms · H or Esc puts it down';
    if (!map()) return 'Open a blank template to get a map';
    const takeBack = ' · Delete or Backspace takes one back';
    if (app.tool === 'mcentre' && centrePicked) return '← → nudge this corner (Shift: 10 px) · Esc lets go';
    if (app.tool === 'mcentre') return (pending ? 'Click the matching corner on the other side' : 'Click a corner, then its match on the other side · drag a corner already set to move it (Alt: no snapping), or click it and use ← →') + (app.centreFor ? '' : takeBack);
    if (app.tool === 'mpair' && app.pairOpen) return `Click a panel to pair ${nameOf(app.pairOpen.ids[0])} with it instead · Esc lets go of it`;
    if (app.tool === 'mpair') return (pairFirst ? `Now click the pair of ${nameOf(pairFirst)}` : 'Click a panel, then its pair on the other side of the car') + (!pairFirst && sel() && sel().mirror ? ' · F tries the next flip' : '') + takeBack;
    if (app.tool === 'mplace') {
      const step = layStep();
      return step === 'pick' ? 'Click a part to place it, or one already placed to change it · Esc when done'
        : step === 'place' ? `Click where ${partName(sel())} sits on the car · Esc puts it back`
          : `Drag ${partName(sel())} into position · corners resize it · the round handle turns it · arrows nudge it (Shift: 10 px) · Delete takes it off · Enter when done`;
    }
    // something picked for the arrow keys: only what they do, as the full line is too long to show it as well
    if (app.tool === 'mlink' && !ends.length && pickedEdge && (map().links || []).includes(pickedEdge.link)) return '← → move this whole edge along its panel (Shift: 10 px) · Esc lets go';
    if (app.tool === 'mlink' && !ends.length && (pickedMid || picked)) return `← → ${pickedMid && pickedMid.loose ? 'lock and nudge this handle' : pickedMid ? 'nudge this handle' : 'nudge this end'} (Shift: 10 px)${pickedMid && !pickedMid.loose ? ' · Alt+click unlocks it' : ''} · Esc lets go`;
    if (app.tool === 'mlink') return ['Click an edge near one end, then the edge it meets on the other panel near the end that meets it · drag a handle on a link where its colours do not meet on the car, or click it and use ← →: a square one is locked (Shift+drag: both sides) · Ctrl+click places one end at a time · drag a link\'s end to move it (hold Alt to skip snapping), Shift+click it to nudge it with ← → · Shift+drag a linked edge to move all of it, or Shift+click it and use ← → · click a link\'s end to swap which ends meet · Alt+click removes a link, or unlocks a handle',
      'Click the other end, on the same panel', 'Now the edge it meets on the other panel, near the end that meets 1 · Ctrl+click places its two ends instead, the one that meets 1 first', 'And the spot that meets end 2'][ends.length] + (ends.length ? takeBack : '');
    if (env.groupEditing()) return 'Click panels to put them in the group · click again to take one out · Enter when done · Esc cancels';
    if (app.finding) return 'Click another panel to find that one · P or Esc stops finding';
    return sel() ? 'Name it, pair it or set its centreline on the right · P finds it on the car' : 'Click a panel';
  };

  // screen space
  function drawOverlay(ctx, accent) {
    const m = map();
    if (!m) return;
    const S = (q) => docToScreen(q.x, q.y);
    const trace = (pts) => { ctx.beginPath(); pts.forEach((q, i) => { const a = S(q); i ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); }); ctx.closePath(); };
    const list = pieces(m), z = app.view.zoom;
    ctx.lineJoin = 'round'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const pairing = app.tool === 'mpair';
    list.forEach((r, i) => {
      trace(regionOutline(r));
      if (pairing) { ctx.fillStyle = pairColour(r.id, app.pairOpen && app.pairOpen.ids, app.pairHover); ctx.fill(); }
      else if (app.lit) { ctx.fillStyle = litColour(r.id, app.lit); ctx.fill(); }
      else if (app.mapShow.colours) { ctx.fillStyle = hue(i, 0.82); ctx.fill(); }
      ctx.strokeStyle = '#101114'; ctx.lineWidth = 1.25; ctx.stroke();
    });
    for (const r of m.regions) { // the kit's own number and sponsor boxes
      if (!r.kind) continue;
      const a = S(r), b = S({ x: r.x + r.w, y: r.y + r.h });
      ctx.setLineDash([5, 4]); ctx.strokeStyle = '#101114'; ctx.lineWidth = 1;
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([]);
    }
    if (app.mapShow.centres || app.tool === 'mcentre') for (const r of list) {
      const cl = centerLine(r);
      if (!cl) continue;
      ctx.save();
      trace(regionOutline(r)); ctx.clip();
      const a = S(cl.p0), b = S(cl.p1);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = '#101114'; ctx.lineWidth = 4; ctx.stroke();
      ctx.setLineDash([9, 6]); ctx.strokeStyle = '#ffe119'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    }
    if (app.mapShow.colours) list.forEach((r, i) => {
      const p = labelOf(r, list.slice(i + 1)), a = S(p);
      drawLabel(ctx, r, p.room, a.x, a.y, { z, weight: 600, skip: 7 }); // smaller is not readable at this zoom
    });
    const cur = sel();
    if (app.lit) for (const r of app.lit.map(id => regionById(m, id)).filter(Boolean)) {
      trace(regionOutline(r));
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5; ctx.stroke();
      ctx.strokeStyle = accent; ctx.lineWidth = 3; ctx.stroke();
    }
    if (cur) {
      const twin = cur.mirror ? regionById(m, cur.mirror) : null;
      if (twin) { trace(regionOutline(twin)); ctx.setLineDash([7, 5]); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; ctx.stroke(); ctx.strokeStyle = accent; ctx.lineWidth = 2.5; ctx.stroke(); ctx.setLineDash([]); }
      trace(regionOutline(cur));
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5; ctx.stroke();
      ctx.strokeStyle = accent; ctx.lineWidth = 3; ctx.stroke();
    }
    const dot = (q, r, fill) => { const a = S(q); ctx.beginPath(); ctx.arc(a.x, a.y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke(); };
    // linked edges: the blocks of colour the car shows down both stretches, a big dot on the ends that meet each other
    ctx.lineCap = 'round';
    const keys = linkKeys(m);
    const open = (m.links || []).includes(app.linkOn) ? app.linkOn : null; // the one clicked in a panel's list: the others fade back
    if (app.mapShow.links || app.tool === 'mlink') (m.links || []).forEach((link, i) => {
      if (app.hidLinks.size && app.hidLinks.has(linkId(m, link))) return;
      ctx.globalAlpha = open && link !== open ? 0.2 : 1;
      for (const side of ['a', 'b']) {
        const pts = linkPoints(m, link, side);
        if (!pts.length) continue;
        const n = blockCount(m, link), cols = blockColours(m, i, keys, list), parts = linkParts(m, link, side, n);
        // only on the panel's own side of the edge, so a panel folding back close to itself isn't covered too
        ctx.save(); trace(regionOutline(regionById(m, link[side].region))); ctx.clip();
        ctx.beginPath(); pts.forEach((q, k) => { const a = S(q); k ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); });
        ctx.strokeStyle = '#101114'; ctx.lineWidth = 17; ctx.stroke(); // half of each width shows
        ctx.lineCap = 'butt'; ctx.lineWidth = 12.8;
        parts.forEach((part, k) => {
          ctx.beginPath(); part.forEach((q, j) => { const a = S(q); j ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); });
          ctx.strokeStyle = cols[k % cols.length]; ctx.stroke();
        });
        ctx.restore();
        if (app.tool === 'mlink') { // end 1 says so: 1 meets 1
          dot(pts[0], 7, linkHue(keys[i]));
          const a = S(pts[0]);
          ctx.font = '700 10px "IBM Plex Mono", monospace'; ctx.fillStyle = '#101114'; ctx.fillText('1', a.x, a.y + 0.5);
        } else dot(pts[0], 5, linkHue(keys[i]));
        dot(pts[pts.length - 1], 3, linkHue(keys[i]));
      }
      if (app.tool === 'mlink') { // the handles: round ones are loose, square ones locked, a yellow dot is where the centreline locks it by itself
        const c = centreSpot(m, link), loose = looseHandles(link);
        const isOn = (side, q) => pickedMid && pickedMid.link === link && pickedMid.side === side && Math.abs(pickedMid.t - q.t) < 2e-4;
        for (const side of ['a', 'b']) {
          if (c) { const a = S(c[side]); ctx.beginPath(); ctx.arc(a.x, a.y, 4, 0, Math.PI * 2); ctx.fillStyle = '#ffe119'; ctx.fill(); ctx.strokeStyle = '#101114'; ctx.lineWidth = 2; ctx.stroke(); }
          for (const q of loose) {
            const a = S(q[side]), on = isOn(side, q);
            ctx.beginPath(); ctx.arc(a.x, a.y, on ? 6 : 5, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
            if (on) { ctx.strokeStyle = '#101114'; ctx.lineWidth = 5; ctx.stroke(); }
            ctx.strokeStyle = on ? accent : '#101114'; ctx.lineWidth = on ? 3 : 2; ctx.stroke();
          }
          for (const q of linkMids(m, link)) {
            const a = S(q[side]), on = isOn(side, q);
            ctx.beginPath(); ctx.rect(a.x - 6, a.y - 6, 12, 12);
            ctx.fillStyle = '#101114'; ctx.fill(); ctx.strokeStyle = '#101114'; ctx.lineWidth = 4; ctx.stroke(); ctx.strokeStyle = on ? accent : '#ffffff'; ctx.lineWidth = on ? 3 : 2; ctx.stroke();
          }
        }
      }
    });
    ctx.lineCap = 'butt'; ctx.globalAlpha = 1;
    // both edges of a link, pink and blue, 1 on the ends that meet
    const twoEdges = (link) => ['a', 'b'].forEach((side, k) => {
      if (!link[side]) return;
      const pts = linkPoints(m, link, side);
      if (!pts.length) return;
      ctx.beginPath(); pts.forEach((q, j) => { const a = S(q); j ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); });
      ctx.lineCap = 'round'; ctx.strokeStyle = '#101114'; ctx.lineWidth = 10; ctx.stroke();
      ctx.strokeStyle = PAIR_COLOURS[k]; ctx.lineWidth = 6; ctx.stroke(); ctx.lineCap = 'butt';
      dot(pts[0], 8, PAIR_COLOURS[k]);
      const a = S(pts[0]);
      ctx.font = '700 11px "IBM Plex Mono", monospace'; ctx.fillStyle = '#ffffff'; ctx.fillText('1', a.x, a.y + 0.5);
    });
    if (app.linkHover && app.linkHover !== open && linksInView(m).includes(app.linkHover)) twoEdges(app.linkHover); // the row under the pointer in the panel's list of links
    if (app.tool === 'mlink') {
      const sug = hover || (first && { a: first.side }); // the link being made: the edge picked first, and the one a click would pick now
      if (sug) twoEdges(sug);
      if (seam) { // this spot, and where it meets the other panel
        const a = S(seam.at), b = S(seam.partner);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.setLineDash([3, 5]); ctx.strokeStyle = '#101114'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
        for (const q of [a, b]) { ctx.beginPath(); ctx.arc(q.x, q.y, 9, 0, Math.PI * 2); ctx.strokeStyle = '#101114'; ctx.lineWidth = 5; ctx.stroke(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke(); }
      }
      if (handle) { const a = S(handle); ctx.beginPath(); ctx.arc(a.x, a.y, 11, 0, Math.PI * 2); ctx.strokeStyle = '#101114'; ctx.lineWidth = 5; ctx.stroke(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5; ctx.stroke(); } // a click here swaps this link's ends
      if (picked && !ends.length) { const a = S(picked.ends[0]); ctx.beginPath(); ctx.arc(a.x, a.y, 11, 0, Math.PI * 2); ctx.strokeStyle = '#101114'; ctx.lineWidth = 5; ctx.stroke(); ctx.strokeStyle = accent; ctx.lineWidth = 2.5; ctx.stroke(); } // the end the arrow keys move
      if (pickedEdge && !ends.length && (m.links || []).includes(pickedEdge.link)) { // the whole edge the arrow keys move
        ctx.beginPath(); linkPoints(m, pickedEdge.link, pickedEdge.side).forEach((q, j) => { const a = S(q); j ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); });
        ctx.lineCap = 'round'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 8; ctx.stroke(); ctx.strokeStyle = accent; ctx.lineWidth = 4; ctx.stroke(); ctx.lineCap = 'butt';
      }
      if (snap) { const a = S(snap); ctx.beginPath(); ctx.arc(a.x, a.y, 8, 0, Math.PI * 2); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; ctx.stroke(); ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.font = '700 11px "IBM Plex Mono", monospace';
      ends.forEach((c, k) => { if (sug && k < 2) return; dot(c, 8, accent); const a = S(c); ctx.fillStyle = '#ffffff'; ctx.fillText(String(k % 2 + 1), a.x, a.y + 0.5); }); // 1 meets 1, 2 meets 2
    }
    // placed pieces: each one's outline where it sits on the car, and the picked one as a see-through copy
    // (Place a part: also the copy that goes with the pointer, and the part a click would pick)
    const step = app.tool === 'mplace' && layStep(), carried = step === 'place' && layAt && layHere(cur, layAt), over = step === 'pick' && layOver && regionById(m, layOver);
    if (over) {
      const on = placeOf(m, over.id), laid = on && laidOver(m, on);
      for (const pts of [regionOutline(over), ...(laid ? [laid.pts] : [])]) {
        trace(pts); ctx.fillStyle = accent; ctx.globalAlpha = 0.45; ctx.fill(); ctx.globalAlpha = 1;
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5; ctx.stroke(); ctx.strokeStyle = accent; ctx.lineWidth = 3; ctx.stroke();
      }
    }
    for (const pl of [...(m.places || []), ...(carried ? [carried] : [])]) {
      const on = !!cur && pl.piece.region === cur.id;
      if (app.tool !== 'mplace' && !on && !(cur && pl.at.region === cur.id)) continue;
      const over = laidOver(m, pl);
      if (!over) continue;
      const lines = on && app.doc.template ? env.lines() : [];
      if (on) {
        ctx.save();
        trace(over.pts); ctx.clip();
        ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.5; ctx.fill();
        ctx.scale(z, z); ctx.translate(app.view.x, app.view.y);
        ctx.transform(over.m.a, over.m.b, over.m.c, over.m.d, over.m.e, over.m.f);
        ctx.globalAlpha = 0.7;
        for (const c of lines) ctx.drawImage(c, 0, 0, SIZE, SIZE);
        ctx.restore();
      }
      trace(over.pts); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3.5; ctx.stroke(); ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.stroke();
      if (!on || step !== 'adjust') continue;
      const h = layHandles(over);
      ctx.beginPath(); h.box.forEach((a, i) => (i ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y))); ctx.closePath();
      ctx.moveTo(h.top.x, h.top.y); ctx.lineTo(h.turn.x, h.turn.y);
      ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#ffffff'; ctx.lineWidth = 2;
      for (const a of h.box) { ctx.beginPath(); ctx.rect(a.x - 5, a.y - 5, 10, 10); ctx.fill(); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(h.turn.x, h.turn.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // the numbers the map commands go by (corners(13), see mapcommands.js): dark on each corner, white on each edge
    const tags = [];
    for (const id of app.mapMark || []) {
      const r = regionById(m, id);
      if (!r) continue;
      const { corners, edges } = cornersAndEdges(r), mid = S(labelPoint(r));
      trace(regionOutline(r)); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; ctx.stroke(); ctx.strokeStyle = '#101114'; ctx.lineWidth = 2; ctx.stroke();
      const tag = (q, text, fill, ink, off) => { // the number stands a little off its spot, outside the panel, on a short line to it
        const a = S(q);
        let k = 22, x, y;
        do { x = a.x + off.x * k; y = a.y + off.y * k; k += 12; } while (k < 90 && tags.some(t => Math.hypot(t.x - x, t.y - y) < 21)); // further off when another stands there
        tags.push({ x, y });
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(x, y); ctx.strokeStyle = '#101114'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.font = '700 13px "IBM Plex Mono", monospace'; ctx.fillStyle = ink; ctx.fillText(text, x, y + 0.5);
      };
      edges.forEach((e, k) => { dot(e.mid, 3, '#ffffff'); tag(e.mid, String(k + 1), '#ffffff', '#101114', e.out); });
      corners.forEach((q, k) => { // between the ways off its two edges
        const a = S(q), l = Math.hypot(a.x - mid.x, a.y - mid.y) || 1;
        dot(q, 4, '#101114'); tag(q, String(k + 1), '#101114', '#ffffff', { x: (a.x - mid.x) / l, y: (a.y - mid.y) / l });
      });
    }
    if (pending) dot(pending, 6, accent);
    if (app.tool === 'mcentre') for (const r of list) if (r.center && !r.mirror) for (const k of ['a', 'b']) { // the corners it was set by
      const a = S(r.center[k]), on = centreDrag ? centreDrag.id === r.id && centreDrag.k === k : centrePicked && centrePicked.id === r.id && centrePicked.k === k;
      ctx.beginPath(); ctx.arc(a.x, a.y, on ? 7 : 6, 0, Math.PI * 2);
      ctx.fillStyle = '#ffe119'; ctx.fill(); ctx.strokeStyle = '#101114'; ctx.lineWidth = on ? 5 : 2; ctx.stroke();
      if (on) { ctx.strokeStyle = accent; ctx.lineWidth = 3; ctx.stroke(); }
    }
    if (app.tool === 'mcentre' && snap) {
      const a = S(snap);
      ctx.beginPath(); ctx.arc(a.x, a.y, 9, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; ctx.stroke();
      ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.stroke();
      if (pending) { // where the centreline would run
        const p0 = S(pending);
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(a.x, a.y);
        ctx.setLineDash([4, 4]); ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
      }
    }
  }

  return { down, move, up, key, cancel, hint, drawOverlay, snapPlace, layStep, removeLink, matchSides };
}
