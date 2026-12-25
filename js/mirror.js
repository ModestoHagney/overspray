// Mirroring a layer to the other side of the car, with no page elements in
// here: onto the twin panel its panel is paired with, or across its panel's
// centreline.
//
// (It began as the original screen's mirrorLayerCopy, with free shapes added,
// which mirror point by point.)

import { isRegionLayer, clipPolys, paintsAny, paintsEach, newId, repeatAxes, repeatOffsets, layerCorners } from './engine.js';
import { contains, boxOutline } from './shapes.js';
import { withPatternPanels } from './patterns.js';
import { MIRROR_KINDS, regionAt, regionById, centerLine, mirrorAcross, mirrorPointKind, guessMirrorKind, trimShape, regionOutline, growOutline, carriedOnto, placeMatrix, carLineEnds, carLinesWithTwins } from './regions.js';

// the piece (not one of the kit's number / sponsor zones) at a point
export const pieceAt = (map, x, y) => (map ? regionAt({ regions: map.regions.filter(r => !r.kind) }, x, y) : null);

const isPath = (l) => l.type === 'fill' && l.shape === 'path' && Array.isArray(l.pts) && l.pts.length >= 3;

// The panel a layer is on: the one under its middle. A free shape whose
// middle is not on the shape itself (a C-shaped panel that has been filled,
// say: the middle of its box is a wheel arch, or another panel) is asked
// where most of it lies instead.
const homes = new WeakMap(); // such a shape's points → its panel's id (the points are replaced when it is edited)
function homeOf(map, sel, cx, cy) {
  if (!isPath(sel) || contains(sel.pts, cx, cy)) return pieceAt(map, cx, cy) || regionAt(map, cx, cy);
  const known = homes.has(sel.pts) && regionById(map, homes.get(sel.pts));
  if (known) return known;
  const votes = new Map(), N = 8;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = sel.rx + (i + 0.5) / N * sel.rw, y = sel.ry + (j + 0.5) / N * sel.rh;
      const r = contains(sel.pts, x, y) ? pieceAt(map, x, y) : null;
      if (r) votes.set(r, (votes.get(r) || 0) + 1);
    }
  }
  const best = [...votes].sort((a, b) => b[1] - a[1])[0];
  if (!best) return pieceAt(map, cx, cy) || regionAt(map, cx, cy);
  homes.set(sel.pts, best[0].id);
  return best[0];
}

// The doc as it is painted: every layer switched to Mirrored is followed by
// its mirror image. The images are made here, each time, from the layer as it
// is now, so editing a mirrored layer moves both sides. A layer whose panel
// has lost its twin or centreline simply paints one side.
export function withMirrors(doc) {
  if (!doc.regionMap || !doc.layers.some(l => l.mirrored)) return doc;
  const layers = [];
  for (const l of doc.layers) {
    layers.push(l);
    const copy = l.mirrored ? mirrorImage(doc.regionMap, l) : null;
    if (copy) layers.push(copy);
  }
  return { ...doc, layers };
}
// one Mirrored layer's other side, or null
export function mirrorImage(map, layer) {
  const { copy } = mirrorLayer(map, layer);
  if (!copy) return null;
  copy.id = layer.id + '~m'; // steady from one paint to the next
  copy.mirrored = false;
  return copy;
}

// ---------- continue across an edge ----------
// A layer switched to Continues has its panel's linked edges (Map › Link)
// carry it on: what hangs over such an edge is painted on the panel that edge
// meets, however far away that panel is on the sheet and however it is
// turned. Like Mirrored, it is worked out when painting, so both parts follow
// every edit.

// → { home, homes, links: [{ link, side, from }] } (the layer's panel, every
// panel it is on, and their linked edges) or { error }. Its panel is the one
// it was on when switched on (`continues` holds its id), so it can be slid
// mostly over the edge and still belong there; before that, the one under its
// middle. A layer with copies (Repeat) that is trimmed to several panels is on
// each of them, and carries on from the edges of every one.
export function seamsOf(map, layer) {
  if (!map) return { error: 'Load a template first.' };
  const cx = isRegionLayer(layer) ? layer.rx + layer.rw / 2 : layer.x;
  const cy = isRegionLayer(layer) ? layer.ry + layer.rh / 2 : layer.y;
  const home = (typeof layer.continues === 'string' && regionById(map, layer.continues)) || homeOf(map, layer, cx, cy);
  if (!home) return { error: `${layer.name} is not on a panel.` };
  const ats = layer.repeat && clipPolys(layer).length > 1 ? [].concat(layer.clipAt || []) : [];
  const homes = [...new Set([home, ...ats.map(q => pieceAt(map, q.x, q.y)).filter(Boolean)])];
  const links = [];
  for (const from of homes) for (const link of map.links || []) for (const side of ['a', 'b']) if (link[side].region === from.id) links.push({ link, side, from });
  // loose pieces placed over one of its panels (Map › Place a piece)
  const places = [];
  for (const from of homes) for (const place of map.places || []) if (place.at.region === from.id && regionById(map, place.piece.region)) places.push({ place, from });
  if (!links.length && !places.length) return { error: `${homes.map(r => r.name).join(', ')} ${homes.length > 1 ? 'have' : 'has'} no linked edges or placed pieces yet. Set them up in Map.` };
  return { home, homes, links, places };
}

// The box round all a layer paints, its copies and shadow too, off the sheet
// as well as on it.
function reachOf(l) {
  try {
    const cs = layerCorners(l), xs = cs.map(q => q.x), ys = cs.map(q => q.y);
    let x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys), pad = l.fx && l.fx.shadow > 0 ? 200 : 4;
    if (l.repeat) {
      const { cx, cy, list } = repeatOffsets(l);
      pad += Math.hypot(x1 - x0, y1 - y0) * 1.5; // a copy at any turn, Random size and all
      for (const o of list) { x0 = Math.min(x0, cx + o.x); y0 = Math.min(y0, cy + o.y); x1 = Math.max(x1, cx + o.x); y1 = Math.max(y1, cy + o.y); }
    }
    if (![x0, y0, x1, y1].every(Number.isFinite)) throw new Error('no box');
    return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
  } catch { return { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity }; }
}

// Which of these spots a layer lies over, for carriedOnto: → [true or false], or
// none for a Repeat, whose box tells
function liesOver(l, spots) {
  if (l.repeat) return [];
  if (!isRegionLayer(l)) return paintsEach(l, spots);
  const pts = isPath(l) ? l.pts : boxOutline(l.shape, l.rx, l.ry, l.rw, l.rh);
  return spots.map(q => contains(pts, q.x, q.y));
}

// which layer one painted by withSeams came from
export const seamBase = (id) => String(id).replace(/~[sp]\d+(\.\d+)?$/, '');

// The doc as it is painted: a Continues layer is trimmed to its own panel and
// followed by carried copies for the panels its edges lead to (many small
// flat pieces for each, see carriedOnto), each trimmed to that panel and to
// its own square of it. On several panels, each carried copy takes only the
// copies standing on the panel it comes from (carry.from), so one panel's
// copies are not carried over another panel's edge. rough: fewer, looser
// pieces, for a drag.
// A shadow is carried along with its layer (carry.of, see the engine's shadowed).
export function withSeams(doc, rough = false) {
  doc = withPatternPanels(withCarLines(doc), rough);
  if (!doc.regionMap || !doc.layers.some(l => l.continues)) return doc;
  const map = doc.regionMap, layers = [];
  const trims = new Map(), trimTo = (r) => { if (!trims.has(r)) trims.set(r, [growOutline(regionOutline(r), 3)]); return trims.get(r); };
  // a design made of several layers is turned as one: its group's layers on the same panel, the mirrored side apart
  const setOf = (l) => `${l.groupId}|${l.continues}|${String(l.id).endsWith('~m')}`, sets = new Map();
  for (const l of doc.layers) if (l.continues && l.groupId && l.visible !== false) sets.set(setOf(l), [...(sets.get(setOf(l)) || []), l]);
  for (const l of doc.layers) {
    const s = l.continues && seamsOf(map, l);
    if (!s || s.error || l.visible === false) { layers.push(l); continue; }
    const own = clipPolys(l).length ? l : { ...l, clip: trimTo(s.home), clipAt: null };
    layers.push(own);
    const box = reachOf(l);
    // Text and pictures only: a shape is one solid piece, and a Repeat is meant
    // to go on past the gaps between its copies.
    // ponytail: a gap between two letters lying just on that edge stops the ones
    // after it; telling a gap from an end would need the letters joined up first.
    const touches = isRegionLayer(l) || l.repeat ? null : (spots) => paintsAny(l, spots);
    const set = sets.get(setOf(l)) || [l];
    const meets = (spots) => { const each = set.map(o => liesOver(o, spots)); return spots.map((_, k) => each.some(e => e[k])); };
    s.homes.forEach((home, i) => {
      const only = s.homes.length > 1 ? trimTo(home)[0] : null, of = {}; // one for all of these pieces
      carriedOnto(map, home, box, rough, touches, meets).forEach(({ to, m, strip }, j) => {
        layers.push({ ...own, id: `${l.id}~s${i}.${j}`, continues: false, carry: { ...m, clip: trimTo(to), strip, from: only, of } });
      });
    });
    // a placed piece shows whatever is under its spot on the car, the whole of it
    s.places.forEach(({ place, from }, i) => {
      const m = placeMatrix(place);
      if (m) layers.push({ ...own, id: `${l.id}~p${i}`, continues: false, carry: { ...m, clip: trimTo(regionById(map, place.piece.region)), from: s.homes.length > 1 ? trimTo(from)[0] : null, of: {} } });
    });
  }
  return { ...doc, layers };
}

// A car gradient (layer.car) paints the panels that have a car line: each
// gets the gradient laid along its line, trimmed to the panel. Worked out
// when painting, so the gradient and the lines can both be changed.
function withCarLines(doc) {
  if (!doc.layers.some(l => l.car)) return doc;
  const map = doc.regionMap, carPaint = [];
  for (const cl of carLinesWithTwins(map)) {
    const ends = carLineEnds(cl), clip = cl.regions.map(id => regionById(map, id)).filter(Boolean).map(r => growOutline(regionOutline(r), 3));
    if (ends && clip.length) carPaint.push({ clip, ...ends });
  }
  return { ...doc, layers: doc.layers.map(l => (l.car ? { ...l, carPaint } : l)) };
}

// → { copy, dst } (the new layer, and the region it landed on) or { error }
export function mirrorLayer(map, sel) {
  if (!map) return { error: 'Load a template first.' };
  if (sel.pattern) return { error: 'A pattern goes on the other side by picking its panels there: Choose panels.' };
  // a trimmed layer belongs to the panel it is trimmed to, wherever its own
  // centre is
  const wins = clipPolys(sel), ats = wins.length ? [].concat(sel.clipAt || []) : [];
  const at = ats[0]; // a layer trimmed to several panels is mirrored by the first
  const cx = at ? at.x : isRegionLayer(sel) ? sel.rx + sel.rw / 2 : sel.x;
  const cy = at ? at.y : isRegionLayer(sel) ? sel.ry + sel.rh / 2 : sel.y;
  const src = at ? pieceAt(map, cx, cy) || regionAt(map, cx, cy) : homeOf(map, sel, cx, cy);
  if (!src) return { error: `${sel.name} is not on a panel.` };
  // a paired panel mirrors onto its twin; one with a centreline (bonnet,
  // roof, bumpers) mirrors onto itself across that line
  const mid = src.mirror ? null : centerLine(src);
  if (!src.mirror && !mid) return { error: `${src.name} has no twin or centreline yet. Set one in Map.` };
  const dst = mid ? src : regionById(map, src.mirror);
  if (!dst) return { error: `${src.name}'s twin is missing from the map.` };
  // how the twin lies on the sheet: a left/right or top/bottom reflection
  // (flip / flipV), the same panel turned 180° (rot180), or a plain copy
  const kind = mid ? null : MIRROR_KINDS.includes(src.mirrorKind) ? src.mirrorKind : guessMirrorKind(src, dst);
  const reflect = !!mid || kind === 'flip' || kind === 'flipV';
  // where a point of the layer lands on the copy's side
  const carry = mid ? (x, y) => mirrorAcross(src, x, y) : (x, y) => mirrorPointKind(src, dst, x, y, kind);
  const pt = (q) => { const r = carry(q.x, q.y); return { x: r.x, y: r.y }; };
  const copy = {
    ...sel,
    id: newId(),
    name: /\(mirrored\)$/.test(sel.name) ? sel.name : sel.name + ' (mirrored)',
    continues: sel.continues ? dst.id : undefined, // it carries on from the twin panel's edges
    locked: false,
    groupId: null,
    matParams: sel.matParams ? { ...sel.matParams } : null,
    fx: sel.fx ? { ...sel.fx } : null,
    // a trimmed layer's copy is trimmed to the matching place: the other half
    // across a centreline, or the whole twin panel
    // ponytail: with several windows every one is carried by the first
    // panel's mirror, which only suits panels that mirror the same way.
    clip: !wins.length ? null : !mid && wins.length === 1 ? [trimShape(dst, 0, 0)] : wins.map(w => w.map(pt)),
    clipAt: wins.length ? ats.map(pt) : null,
    flipH: mid || kind === 'flip' ? !sel.flipH : !!sel.flipH,
    flipV: kind === 'flipV' ? !sel.flipV : !!sel.flipV,
    // a true mirror image reflects the whole transform, not just the picture
    rotation: mid ? ((-(sel.rotation || 0) + 2 * mid.angle) % 360 + 360) % 360 - 180
      : reflect ? -(sel.rotation || 0) : kind === 'rot180' ? ((sel.rotation || 0) + 180) % 360 : (sel.rotation || 0),
  };
  // Words and logos have to read the right way round on both sides of the
  // car, so by default they are carried across but not reversed: the flip a
  // mirror gives them is taken back out, about their own upright. (On a twin
  // that lies upside-down on the sheet that leaves them turned to match it.)
  if ((sel.type === 'image' || sel.type === 'text') && !sel.mirrorFlip) copy.flipH = !copy.flipH;
  // a fade's two points go across with the shape
  if (sel.fadeFrom && sel.fadeTo) { copy.fadeFrom = pt(sel.fadeFrom); copy.fadeTo = pt(sel.fadeTo); }
  if (isPath(sel)) {
    // a free shape is its points: carry each across and it is the mirror
    // image, with nothing left to flip
    copy.pts = sel.pts.map((q) => { const o = pt(q); if (q.c) o.c = pt(q.c); if (q.m) o.m = true; return o; });
    // the bend handle belongs to the line *leaving* a point; a reflection
    // keeps that pairing, so the list order can stay as it is
    copy.flipH = !!sel.flipH; copy.flipV = !!sel.flipV; copy.rotation = sel.rotation || 0;
    copy.turn = mid ? 2 * mid.angle - (sel.turn || 0) : reflect ? -(sel.turn || 0) : sel.turn || 0; // its frame, mirrored too
    const xs = copy.pts.flatMap(q => (q.c ? [q.x, q.c.x] : [q.x])), ys = copy.pts.flatMap(q => (q.c ? [q.y, q.c.y] : [q.y]));
    copy.rx = Math.min(...xs); copy.ry = Math.min(...ys);
    copy.rw = Math.max(1, Math.max(...xs) - copy.rx); copy.rh = Math.max(1, Math.max(...ys) - copy.ry);
  } else if (isRegionLayer(sel)) {
    // carry the box's corners across and take the box around them
    const cs = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => carry(sel.rx + u * sel.rw, sel.ry + v * sel.rh));
    const xs = cs.map(q => q.x), ys = cs.map(q => q.y);
    copy.rx = Math.round(Math.min(...xs));
    copy.ry = Math.round(Math.min(...ys));
    copy.rw = Math.max(1, Math.round(Math.max(...xs) - Math.min(...xs)));
    copy.rh = Math.max(1, Math.round(Math.max(...ys) - Math.min(...ys)));
    if (sel.fadeFrom && sel.fadeTo && sel.rw && sel.rh) {
      // a box is mirrored by flipping it within its rect, fade and all, so its
      // fade points keep their place in the rect and the flip carries them
      const rel = (q) => ({ x: copy.rx + (q.x - sel.rx) / sel.rw * copy.rw, y: copy.ry + (q.y - sel.ry) / sel.rh * copy.rh });
      copy.fadeFrom = rel(sel.fadeFrom); copy.fadeTo = rel(sel.fadeTo);
    }
    if (mid) {
      // ponytail: a box cannot turn, so the nearer of an upright or a level
      // flip stands in for the centreline — exact when the line is one of
      // those, approximate when tilted.
      const level = Math.abs(mid.dir.x) > Math.abs(mid.dir.y);
      copy.flipH = level ? !!sel.flipH : !sel.flipH;
      copy.flipV = level ? !sel.flipV : !!sel.flipV;
      copy.rotation = -(sel.rotation || 0);
    }
  } else {
    const placed = carry(sel.x, sel.y);
    copy.x = Math.round(placed.x);
    copy.y = Math.round(placed.y);
  }
  if (sel.repeat) {
    // a Repeat's copies are carried across too: each of the copy's own axes
    // runs whichever way the original's lands, so the far side is its mirror image
    const r = sel.repeat, A = repeatAxes(sel), B = repeatAxes(copy);
    const m0 = isRegionLayer(sel) ? { x: sel.rx + sel.rw / 2, y: sel.ry + sel.rh / 2 } : { x: sel.x, y: sel.y };
    const back = (e, sign, f) => { const p = pt(m0), q = pt({ x: m0.x + e.x * sign * 50, y: m0.y + e.y * sign * 50 }); return (q.x - p.x) * f.x + (q.y - p.y) * f.y < 0; };
    copy.repeat = { ...r, mirrorX: back(A.ex, r.mirrorX ? -1 : 1, B.ex), mirrorY: back(A.ey, r.mirrorY ? -1 : 1, B.ey) };
    const c0 = isRegionLayer(copy) ? { x: copy.rx + copy.rw / 2, y: copy.ry + copy.rh / 2 } : { x: copy.x, y: copy.y };
    const across = (o) => { const q = pt({ x: m0.x + o.x, y: m0.y + o.y }); return { x: q.x - c0.x, y: q.y - c0.y }; };
    if (r.aim) copy.repeat.aim = { a: across(r.aim.a), b: across(r.aim.b) }; // the fade's dots, carried across too
    if (r.way === 'scatter') {
      // spots picked at random would not be the mirror image: the original's are carried across
      copy.repeat.at = repeatOffsets(sel).list.map(across);
    }
  }
  return { copy, dst };
}
