// Loose pieces: a part drawn on its own on the sheet (a tow hook's cover, a
// scoop, a wing) that sits somewhere on another panel of the car. Its place is
// kept in the region map: a line along the piece and the line that matches it
// on the panel (map.places, see placeMatrix). In a livery each one
// matches the car, showing whatever is painted at its spot, until it is filled:
// a layer on it goes over that.

import { createFillLayer, paintBox } from './engine.js';
import { asArea } from './finish.js';
import { homeOf } from './mirror.js';
import { bounds, contains, joined, pieces as partsOf } from './shapes.js';
import { MIRROR_KINDS, regionById, regionOutline, growOutline, centerLine, mirrorAcross, mirrorPointKind, guessMirrorKind, placeMatrix, carriedOnto, labelPoint, groupNames, inGroup } from './regions.js';

const round2 = (q) => ({ x: Math.round(q.x * 100) / 100, y: Math.round(q.y * 100) / 100 });
const inverse = ({ a, b, c, d, e, f }) => { const k = a * d - b * c; return { a: d / k, b: -b / k, c: -c / k, d: a / k, e: (c * f - d * e) / k, f: (b * e - a * f) / k }; };
const through = (m, q) => ({ x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f });

// ---------- placing ----------
export const placeOf = (map, id) => (map && map.places || []).find(pl => pl.piece.region === id) || null;

// A place for a piece with its middle at (x, y) of another panel, as it lies on the sheet: its own size, not turned
export function placeAt(piece, panel, x, y) {
  const cx = piece.x + piece.w / 2, cy = piece.y + piece.h / 2, long = piece.w >= piece.h;
  const line = (mx, my) => ({ from: round2({ x: mx - (long ? piece.w / 2 : 0), y: my - (long ? 0 : piece.h / 2) }), to: round2({ x: mx + (long ? piece.w / 2 : 0), y: my + (long ? 0 : piece.h / 2) }) });
  return { piece: { region: piece.id, ...line(cx, cy) }, at: { region: panel.id, ...line(x, y) } };
}

// How a placed piece lies over its panel: → { m (the matrix that lays it there),
// pts (its outline), box (the corners of the box round it), mid }, or null
export function laidOver(map, place) {
  const r = regionById(map, place.piece.region), k = r && placeMatrix(place);
  if (!k) return null;
  const m = inverse(k), to = (x, y) => through(m, { x, y });
  return { m, pts: regionOutline(r).map(q => through(m, q)), box: [to(r.x, r.y), to(r.x + r.w, r.y), to(r.x + r.w, r.y + r.h), to(r.x, r.y + r.h)], mid: to(r.x + r.w / 2, r.y + r.h / 2) };
}

// The line on the panel moved by (dx, dy), and turned (radians) and sized about `mid`
export function shifted(at, mid, { dx = 0, dy = 0, turn = 0, size = 1 }) {
  const c = Math.cos(turn) * size, s = Math.sin(turn) * size;
  const to = (q) => { const x = q.x - mid.x, y = q.y - mid.y; return round2({ x: mid.x + dx + c * x - s * y, y: mid.y + dy + s * x + c * y }); };
  return { ...at, from: to(at.from), to: to(at.to) };
}

// The same place on the other side of the car, or null: the piece's twin over
// the panel's twin, or over the panel's other half when it has a centreline
function twinPlace(map, place) {
  const across = (line) => {
    const src = regionById(map, line.region), dst = src && (src.mirror ? regionById(map, src.mirror) : centerLine(src) ? src : null);
    if (!dst) return null;
    const kind = src.mirror ? (MIRROR_KINDS.includes(src.mirrorKind) ? src.mirrorKind : guessMirrorKind(src, dst)) : 'flip';
    const to = (q) => round2(src.mirror ? mirrorPointKind(src, dst, q.x, q.y, kind) : mirrorAcross(src, q.x, q.y));
    return { line: { region: dst.id, from: to(line.from), to: to(line.to) }, over: kind === 'flip' || kind === 'flipV' };
  };
  const piece = across(place.piece), at = across(place.at);
  if (!piece || !at || piece.line.region === place.piece.region) return null;
  const flip = (piece.over !== at.over) !== !!place.flip; // one of the two is turned over on the sheet and the other is not
  return { piece: piece.line, at: at.line, ...(flip ? { flip: true } : {}) };
}
// Put a place in the map, over any the piece had, and its match on the other side → the match, or null
export function setPlace(map, place) {
  const twin = twinPlace(map, place), mine = [place, ...(twin ? [twin] : [])];
  map.places = [...(map.places || []).filter(pl => !mine.some(o => o.piece.region === pl.piece.region)), ...mine];
  return twin;
}
// Take a piece's place out of the map, and its twin's → how many went
export function dropPlace(map, id) {
  const twin = (regionById(map, id) || {}).mirror, had = (map.places || []).length;
  map.places = (map.places || []).filter(pl => pl.piece.region !== id && pl.piece.region !== twin);
  return had - map.places.length;
}

// ---------- in a livery ----------
// The Parts tab's car parts: the map's groups, then the placed pieces in none, a pair
// as one → [{ ids, name, placed (some of it sits over the car, so it can match it) }]
export function partSets(map) {
  if (!map) return [];
  const out = groupNames(map).map(name => { const ids = inGroup(map, name).map(r => r.id); return { ids, name, placed: ids.some(id => placeOf(map, id)) }; });
  const done = new Set(out.flatMap(s => s.ids));
  for (const pl of map.places || []) {
    const r = regionById(map, pl.piece.region);
    if (!r || done.has(r.id)) continue;
    const twin = r.mirror && !done.has(r.mirror) && placeOf(map, r.mirror) ? [r.mirror] : [], ids = [r.id, ...twin];
    ids.forEach(id => done.add(id));
    out.push({ ids, name: r.name, placed: true });
  }
  return out;
}
// A panel's outline as a fill: a hair over the edge, so no bare line shows where the sim blends across it
export const fillOutline = (r) => growOutline(regionOutline(r), 2).map(q => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }));
const middles = new WeakMap(); // a panel's points → a spot well inside it
function middleOf(r) {
  if (!r.points) return labelPoint(r);
  if (!middles.has(r.points)) middles.set(r.points, labelPoint(r));
  return middles.get(r.points);
}
// Which of a shape's pieces are a fill of this panel: about its size, and over its middle → their numbers
function fillsOf(l, r) {
  if (l.pattern || l.car || l.type !== 'fill' || !Array.isArray(l.pts)) return [];
  const px = r.w / 2, py = r.h / 2;
  return partsOf(l.pts).flatMap(([a, b], k) => {
    const pts = l.pts.slice(a, b), x = bounds(pts);
    if (!(x.x > r.x - px && x.y > r.y - py && x.x + x.w < r.x + r.w + px && x.y + x.h < r.y + r.h + py)) return [];
    const q = middleOf(r); // slow, so only for a piece about its size
    return contains(pts.map((p, i) => (i ? p : { ...p, m: undefined })), q.x, q.y) ? [k] : [];
  });
}
// does it fill any panel of the car?
export const fillsPanel = (map, l) => !!map && map.regions.some(r => !r.kind && fillsOf(l, r).length);
// ---- the pitboard and the name plates: logos and text can be put on them ----
// (headlight tape is an area of the sheet too, but far too small for any)
export const isBoard = (s) => !!s && !!s.points && !/^headlight/i.test(s.name);
export const onCar = (s) => !!s.points && !/pitboard/i.test(s.name); // on the car itself, not in the pits
// its name in the middle of a sentence
export const theBoard = (s) => (/\d$/.test(s.name) ? '' : 'the ') + s.name.toLowerCase();
// the one a layer is on, or null. By name: opening the template again makes them anew
export const boardOf = (doc, l) => (l && l.board && (doc.swatches || []).find(s => isBoard(s) && s.name === l.board)) || null;
// ---- a part's colour is an ordinary layer: the one that fills its panels ----
// They are kept in one group of the Layers list. The car's parts look fitted
// after it was painted: a colour there covers whatever runs across, unless the
// layer's paintOver is on.
export const PARTS = 'parts'; // that group's id
const exactly = (l, rs) => !!rs.length && rs.every(r => fillsOf(l, r).length) && numbers(l, rs).size === partsOf(l.pts).length;
// every layer that fills a part and nothing else goes in the group, in the order they are in; a new one on top
function gather(doc) {
  for (const { ids } of partSets(doc.regionMap)) {
    const rs = regionsOf(doc.regionMap, ids);
    for (const l of doc.layers) if (!l.specOnly && !l.groupId && exactly(l, [...rs, ...stripsFor(doc.regionMap, ids).filter(r => fillsOf(l, r).length)])) l.groupId = PARTS;
  }
  const mine = doc.layers.filter(l => l.groupId === PARTS);
  if (!mine.length) return;
  if (!(doc.groups || []).some(g => g.id === PARTS)) doc.groups = [...(doc.groups || []), { id: PARTS, name: 'Parts', collapsed: true }];
  const at = doc.layers.indexOf(mine[0]), rest = doc.layers.filter(l => l.groupId !== PARTS);
  rest.splice(at, 0, ...mine);
  doc.layers = rest;
}
const stripsFor = (map, ids) => ids.filter(id => placeOf(map, id)).flatMap(id => stripsOf(map, id));
// Carbon or sparkle on a part, over whatever paint and finish it has: an area → it, or null
export const partTexture = (doc, ids) => { const rs = regionsOf(doc.regionMap, ids); return doc.layers.findLast(l => l.under && numbers(l, rs).size) || null; };
// finish: { material, params } with that texture, or null to take it off
export function textPart(doc, { ids, name }, finish) {
  const had = partTexture(doc, ids);
  if (!finish) { doc.layers = doc.layers.filter(l => l !== had); return null; }
  const l = had || asArea(Object.assign(createFillLayer('#808080'), { shape: 'path', name, pts: [], under: true }));
  if (!had) {
    reshape(l, joined([...new Set([...regionsOf(doc.regionMap, ids), ...stripsFor(doc.regionMap, ids)])].map(fillOutline)));
    doc.layers.push(l);
  }
  return Object.assign(l, finish);
}
const regionsOf = (map, ids) => ids.map(id => regionById(map, id)).filter(Boolean);
const numbers = (l, rs) => new Set(rs.flatMap(r => fillsOf(l, r)));
// the shown layer on top of those that fill any of the part, or null
export const partLayer = (doc, ids) => { const rs = regionsOf(doc.regionMap, ids); return doc.layers.findLast(l => !l.specOnly && l.visible !== false && numbers(l, rs).size) || null; };
// the part's panels taken out of a layer, which goes when nothing is left of it
function takeOut(doc, l, rs, name) {
  const mine = numbers(l, rs);
  if (!mine.size) return;
  const left = partsOf(l.pts).filter((_, k) => !mine.has(k)).map(([a, b]) => l.pts.slice(a, b).map(({ m, ...p }) => p));
  if (!left.length) { doc.layers.splice(doc.layers.indexOf(l), 1); return; }
  reshape(l, joined(left));
  l.name = l.name.split(' + ').filter(n => n !== name).join(' + ') || l.name;
}
function reshape(l, pts) { const b = bounds(pts); Object.assign(l, { pts, rx: b.x, ry: b.y, rw: b.w, rh: b.h }); }
// Fill a part: its own layer takes the colour, or one is made, and any other that fills it lets go of it → the layer
export function paintPart(doc, { ids, name }, color) {
  const rs = regionsOf(doc.regionMap, ids), all = [...new Set([...rs, ...stripsFor(doc.regionMap, ids)])], own = doc.layers.findLast(l => !l.specOnly && numbers(l, rs).size && numbers(l, all).size === partsOf(l.pts).length);
  for (const l of [...doc.layers]) if (l !== own && !l.specOnly) takeOut(doc, l, all, name);
  let l = own;
  if (!l) { l = Object.assign(createFillLayer(color), { shape: 'path', name, pts: [] }); doc.layers.push(l); }
  const missing = all.filter(r => !l.pts.length || !fillsOf(l, r).length).map(fillOutline);
  if (missing.length) reshape(l, joined([...(l.pts.length ? [l.pts] : []), ...missing]));
  l.color = color; l.visible = true;
  gather(doc);
  return l;
}
// Not filled any more: it matches the car, or shows the base coat
export function unpaintPart(doc, { ids, name }) {
  const rs = [...regionsOf(doc.regionMap, ids), ...ids.flatMap(id => stripsOf(doc.regionMap, id))];
  for (const l of [...doc.layers]) if (!l.specOnly) takeOut(doc, l, rs, name);
}
// A group's panels or name changed (was, now: { ids, name }): its layers keep up
export function refillPart(doc, was, now) {
  const old = regionsOf(doc.regionMap, was.ids);
  // its colour, and the texture over it
  for (const l of [false, true].map(area => doc.layers.findLast(x => (area ? x.under : !x.specOnly) && exactly(x, old)))) {
    if (!l) continue;
    if (l.name === was.name) l.name = now.name;
    const more = regionsOf(doc.regionMap, now.ids).filter(r => !fillsOf(l, r).length).map(fillOutline);
    if (more.length) reshape(l, joined([l.pts, ...more]));
    takeOut(doc, l, old.filter(r => !now.ids.includes(r.id)), null);
  }
}
// Strips joined to a placed piece and to nothing else (the inside of a scoop): they go with it
export function stripsOf(map, id) {
  const joins = new Map(); // panel → the panels its links lead to
  for (const l of map.links || []) for (const [k, o] of [['a', 'b'], ['b', 'a']]) joins.set(l[k].region, (joins.get(l[k].region) || new Set()).add(l[o].region));
  return [...joins].filter(([r, to]) => to.size === 1 && to.has(id) && !placeOf(map, r)).map(([r]) => regionById(map, r)).filter(Boolean);
}

const grown = new WeakMap(); // a panel's points → its outline, a hair over the edge
function outlineOf(r) {
  const pts = regionOutline(r);
  if (!r.points) return growOutline(pts, 3);
  if (!grown.has(r.points)) grown.set(r.points, growOutline(pts, 3));
  return grown.get(r.points);
}
const ALL = { x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 };

// The doc as it is painted, with the car's parts seen to. A placed piece is left
// for the engine to copy once the car is painted: doc.copies = [{ m, clip, of }],
// the matrix from the spot on the car to the piece, the outlines it is kept to,
// and the piece. What is put on a piece itself goes over that (onPiece).
// Layers go in this order: the car's; the colours of parts drawn in their place
// (a mirror), with what is put on those; what goes on the placed pieces; and
// last the textures that lie over whatever paint and finish there is.
export function withPieces(doc) {
  const map = doc.regionMap;
  if (!map) return doc;
  const places = (map.places || []).filter(pl => regionById(map, pl.piece.region) && regionById(map, pl.at.region));
  const fills = new Map(); // a part's colour → the panels it fills
  for (const l of doc.layers) if (l.groupId === PARTS && !l.specOnly && l.visible !== false) { const rs = map.regions.filter(r => fillsOf(l, r).length); if (rs.length) fills.set(l, rs); }
  const fitted = [...fills].filter(([l]) => !l.paintOver);
  if (!places.length && !fitted.length && !doc.layers.some(l => l.under)) return doc;
  const copies = [], theirs = new Set();
  for (const pl of places) {
    const r = regionById(map, pl.piece.region), strips = stripsOf(map, r.id), m = placeMatrix(pl);
    for (const o of [r, ...strips]) theirs.add(o.id);
    if (!m) continue;
    copies.push({ m, clip: [outlineOf(r)], of: r.id });
    if (strips.length) for (const c of carriedOnto(map, r, ALL)) if (strips.includes(c.to)) copies.push({ m: c.m, clip: [outlineOf(c.to), c.strip], of: r.id });
  }
  const parts = new Set(fitted.flatMap(([, rs]) => rs.map(r => r.id)).filter(id => !theirs.has(id)));
  // The panel of these a layer is on, by its id, or null: a pattern only when
  // every panel it is on is one, and anything else trimmed to one or no bigger
  // than it. (A picture over the whole sheet has its middle on some panel too.)
  const onOne = (l, ids) => {
    if (l.pattern) return l.pattern.panels.every(id => ids.has(id)) ? l.pattern.panels[0] || null : null;
    if (l.car || !ids.size) return null;
    const at = [].concat(l.clipAt || [])[0], box = l.rw !== undefined && l.type === 'fill';
    const r = homeOf(map, l, at ? at.x : box ? l.rx + l.rw / 2 : l.x, at ? at.y : box ? l.ry + l.rh / 2 : l.y);
    if (!r || !ids.has(r.id)) return null;
    if (at) return r.id;
    const b = paintBox(l.line ? { ...l, line: null } : l), px = r.w / 2, py = r.h / 2;
    return b.x > r.x - px && b.y > r.y - py && b.x + b.w < r.x + r.w + px && b.y + b.h < r.y + r.h + py ? r.id : null;
  };
  // Several panels filled as one layer (a group, or clicked one by one), some of
  // them such pieces: that part of it goes over them too, trimmed to them
  const partly = (l) => {
    if (l.clip) return null;
    const on = [...theirs].map(id => regionById(map, id)).filter(r => fillsOf(l, r).length);
    return on.length ? { ...l, onPiece: true, clip: on.map(outlineOf) } : null;
  };
  const base = [], late = [], over = [];
  // a logo on a part shows whether it was put there before the part's colour or after: rank, just past that colour
  const rank = (l, i, id) => (l.pattern || fillsOf(l, regionById(map, id)).length ? i
    : Math.max(i, ...fitted.filter(([, rs]) => rs.some(r => r.id === id)).map(([f]) => doc.layers.indexOf(f) + 0.5)));
  doc.layers.forEach((l, i) => {
    if (l.under) return;
    const id = onOne(l, theirs), mine = id ? { ...l, onPiece: true } : partly(l);
    if (mine) {
      if (l.paintOver && fills.has(l)) {
        const on = new Set(fills.get(l).map(r => r.id)), ids = new Set(doc.layers.slice(i + 1).filter(x => !fills.has(x) && !x.under && !onOne(x, theirs)).map(x => x.id));
        if (ids.size) mine.after = { ids, copies: copies.filter(c => on.has(c.of)) };
      }
      over.push([mine, id ? rank(l, i, id) : i]);
    }
    if (id) return;
    const part = onOne(l, parts);
    if (part || (fills.has(l) && !l.paintOver)) late.push([l, part ? rank(l, i, part) : i]); else base.push(l);
  });
  const inOrder = (list) => list.sort((a, b) => a[1] - b[1]).map(([l]) => l);
  return { ...doc, layers: [...base, ...inOrder(late), ...inOrder(over), ...doc.layers.filter(l => l.under).map(l => ({ ...l, onPiece: true }))], copies };
}

// ---------- snap to the drawn lines ----------
// How far each spot is from the nearest line of the template, over a window of
// it: gray (0 black to 255 white), w by h, its corner at (x0, y0) of the sheet
// → at(x, y), in px. A faint line counts as 2 px off, so a strong one wins.
export function linesNear(gray, w, h, x0, y0) {
  const f = Float64Array.from(gray, v => (v < 90 ? 0 : v < 210 ? 4 : 1e6)); // squared
  // the exact distance, one way and then the other (Felzenszwalb and Huttenlocher)
  const n = Math.max(w, h), v = new Int32Array(n), z = new Float64Array(n + 1), g = new Float64Array(n);
  const run = (at, step, len) => {
    for (let q = 0; q < len; q++) g[q] = f[at + q * step];
    let k = 0;
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      const meet = () => ((g[q] + q * q) - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      let s = meet();
      while (s <= z[k]) { k--; s = meet(); }
      v[++k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; f[at + q * step] = (q - v[k]) ** 2 + g[v[k]]; }
  };
  for (let x = 0; x < w; x++) run(x, w, h);
  for (let y = 0; y < h; y++) run(y * w, 1, w);
  const d = f.map(Math.sqrt);
  return (x, y) => {
    x -= x0; y -= y0;
    if (!(x >= 0 && y >= 0 && x < w - 1 && y < h - 1)) return 99;
    const i = Math.floor(x), j = Math.floor(y), s = x - i, t = y - j, p = j * w + i;
    return (d[p] * (1 - s) + d[p + 1] * s) * (1 - t) + (d[p + w] * (1 - s) + d[p + w + 1] * s) * t;
  };
}

// The small move that lays an outline (a piece over its panel, laid roughly
// right) best along the drawn lines: → { dx, dy, turn, size, off (how far off
// the lines it is left, px) } about `mid`, or null when nothing near fits.
// Tried from many starts a little off, as it stops at the first good fit it meets.
// ponytail: it cannot tell a panel's mesh from the piece's own footprint, so
// where there is no footprint it may settle on the mesh; undo takes it back.
export function snapTo(near, pts, mid) {
  const spots = [], total = pts.reduce((n, p, i) => { const q = pts[(i + 1) % pts.length]; return n + Math.hypot(q.x - p.x, q.y - p.y); }, 0), gap = total / 96;
  let left = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length], l = Math.hypot(q.x - p.x, q.y - p.y);
    for (; left < l; left += gap) spots.push({ x: p.x + (q.x - p.x) * left / l - mid.x, y: p.y + (q.y - p.y) * left / l - mid.y });
    left -= l;
  });
  const R = Math.max(...spots.map(q => Math.hypot(q.x, q.y)));
  if (!(R > 2)) return null;
  const off = (p, most) => {
    const c = Math.cos(p.turn) * p.size, s = Math.sin(p.turn) * p.size;
    let n = 0;
    for (const q of spots) n += Math.min(most, near(mid.x + p.dx + c * q.x - s * q.y, mid.y + p.dy + s * q.x + c * q.y));
    return n / spots.length;
  };
  const settle = (p, most, step, end) => {
    let was = off(p, most);
    while (step > end) {
      let better = false;
      for (const [k, by] of [['dx', step], ['dy', step], ['turn', step / R], ['size', step / R]]) for (const d of [by, -by]) {
        const q = { ...p, [k]: p[k] + d }, now = off(q, most);
        if (now < was - 1e-9) { p = q; was = now; better = true; break; }
      }
      if (!better) step /= 2;
    }
    return { ...p, off: was };
  };
  const starts = [], three = [-1, 0, 1];
  for (const x of three) for (const y of three) for (const t of three) for (const z of three) starts.push({ dx: x * R * 0.15, dy: y * R * 0.15, turn: t * 0.14, size: 1 + z * 0.13 });
  const first = starts.map(p => settle(p, Math.max(6, R * 0.2), R * 0.08, 1)).sort((a, b) => a.off - b.off).slice(0, 8);
  // of the good fits, the one that asks the least change
  const cost = (p) => p.off + 2 * Math.abs(Math.log(p.size)) + Math.hypot(p.dx, p.dy) / R;
  const best = first.map(p => settle(p, 4, 1, 0.05)).filter(p => p.size > 0.5 && p.size < 2).sort((a, b) => cost(a) - cost(b))[0];
  return best && best.off < 2.5 ? best : null;
}
