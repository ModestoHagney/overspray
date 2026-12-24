// Patterns: a shape filled with a seamless tile in its own colour, instead of
// all over. A layer holds only what was chosen (see cleanPattern); where the
// pattern lies on each panel is worked out when painting, like Mirrored.
//
// On a layer of several panels the pattern runs on from one to the next. The
// first panel has it as it was placed. Each one after it is laid beside a panel
// before it that it shares an edge with in the map (the longest such edge), and
// takes the pattern as it comes over that edge.

import { regionById, regionOutline, growOutline, pointInPolygon, linkLength, seamField, carryPieces } from './regions.js';
import { pieces, contains } from './shapes.js';

// tile: how many pixels of the sheet the file covers at Size 100
export const PATTERNS = [
  { id: 'hex-camo', name: 'Hex camo', file: 'hex-camo.svg', tile: 5000 },
  { id: 'blobby', name: 'Blobby', file: 'blobby.svg', tile: 5000 },
];
export const PATTERN_LIMITS = { size: [10, 200], turn: [-180, 180], dx: [-1000, 1000], dy: [-1000, 1000] };
const START = { size: 100, turn: 0, dx: 0, dy: 0 };

// A layer's pattern, cleaned: { id, size, turn, dx, dy, reverse, flip, at,
// panels }, or null. at: the spot on the sheet the tile's middle sits on (moved
// by dx, dy); panels: the ids of the panels it is lined up over, first to last.
// Never changed in place, always replaced, as copies of a layer share it.
export function cleanPattern(p) {
  if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id) return null;
  const num = (k) => (Number.isFinite(p[k]) ? Math.max(PATTERN_LIMITS[k][0], Math.min(PATTERN_LIMITS[k][1], p[k])) : START[k]);
  const ok = p.at && Number.isFinite(p.at.x) && Number.isFinite(p.at.y);
  return {
    id: p.id, size: num('size'), turn: num('turn'), dx: num('dx'), dy: num('dy'), reverse: !!p.reverse, flip: !!p.flip,
    at: ok ? { x: p.at.x, y: p.at.y } : { x: 1024, y: 1024 },
    panels: Array.isArray(p.panels) ? [...new Set(p.panels.filter(id => typeof id === 'string' && id))] : [],
  };
}
const halfTurns = (deg) => ((deg % 360) + 540) % 360 - 180;

// The pattern after its shape is moved, resized, turned or flipped by f (which
// puts any spot of the sheet where it went). turn: by how many degrees; flipped:
// 'h' left to right, 'v' top to bottom. It is no longer where its panels are, so
// from then on it lies as one flat piece.
export function movedPattern(p, f, { turn = 0, flipped = null } = {}) {
  const q = f({ x: p.at.x + p.dx, y: p.at.y + p.dy });
  return {
    ...p, at: { x: q.x - p.dx, y: q.y - p.dy }, panels: [],
    turn: halfTurns(flipped ? (flipped === 'h' ? -p.turn : 180 - p.turn) : p.turn + turn), flip: flipped ? !p.flip : p.flip,
  };
}

// ---------- which panel each piece of the shape is on ----------
const mostly = (pts, inside) => { let n = 0; for (const q of pts) if (inside(q)) n++; return n * 2 > pts.length; };
const outlineOf = (map, id) => { const r = regionById(map, id); return r && r.points ? growOutline(regionOutline(r), 4) : null; };
// the panels a shape's pieces are on, in the order the pieces are in
export function panelsUnder(map, pts) {
  const outlines = map ? map.regions.filter(r => r.points && !r.kind).map(r => ({ r, poly: growOutline(regionOutline(r), 4) })) : [];
  const out = [];
  for (const [a, b] of pieces(pts)) {
    const piece = pts.slice(a, b), on = outlines.filter(({ r, poly }) => piece.some(q => q.x >= r.x - 5 && q.y >= r.y - 5 && q.x <= r.x + r.w + 5 && q.y <= r.y + r.h + 5) && mostly(piece, q => pointInPolygon(poly, q.x, q.y)));
    on.sort((u, v) => u.r.w * u.r.h - v.r.w * v.r.h); // one inside another: the smaller is the one meant
    if (on.length && !out.includes(on[0].r.id)) out.push(on[0].r.id);
  }
  return out;
}

// ---------- lining the panels up ----------
// whether the line a–b passes through the box
function crosses(a, b, x0, y0, x1, y1) {
  let from = 0, to = 1;
  for (const [p, d, lo, hi] of [[a.x, b.x - a.x, x0, x1], [a.y, b.y - a.y, y0, y1]]) {
    if (!d) { if (p < lo || p > hi) return false; continue; }
    const s = (lo - p) / d, t = (hi - p) / d;
    from = Math.max(from, Math.min(s, t)); to = Math.min(to, Math.max(s, t));
  }
  return from <= to;
}
const onPanel = (outline, [p, , q]) => pointInPolygon(outline, (p.x + q.x) / 2, (p.y + q.y) / 2) || outline.some((a, i) => crosses(a, outline[(i + 1) % outline.length], p.x, p.y, q.x, q.y));
// How the pattern comes onto one panel: → [{ m, strips }], m carrying it from
// where it was placed to those squares of the panel. Away from its edge nearly
// all of a panel is carried by the same matrix, and those squares are one part:
// filling each on its own took most of a frame.
function laid(to, back, outline, rough) {
  const by = new Map();
  for (const { m, strip } of carryPieces({ to, back, past: () => Infinity }, { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity }, rough)) {
    if (!onPanel(outline, strip)) continue;
    const key = [m.a, m.b, m.c, m.d].map(v => v.toFixed(5)).join() + [m.e, m.f].map(v => v.toFixed(1)).join();
    if (by.has(key)) by.get(key).strips.push(strip); else by.set(key, { m, strips: [strip] });
  }
  return [...by.values()];
}
// → Map(panel id → { outline, parts, rough }) for the panels that take the
// pattern over an edge (rough: fewer, looser parts, for a drag). Panels with no
// edge to an earlier one are not in it.
export function lineUp(map, ids) {
  const out = new Map(), backs = new Map(); // id → how a spot of that panel lies beside the first (null: the first itself, or one on its own)
  ids.forEach((id, i) => {
    const to = regionById(map, id);
    if (!to) return;
    let best = null;
    for (const link of map.links || []) for (const side of ['a', 'b']) {
      const from = link[side].region, other = link[side === 'a' ? 'b' : 'a'].region;
      if (other !== id || from === id || !backs.has(from) || ids.indexOf(from) >= i) continue;
      const len = linkLength(map, link);
      if (!best || len > best.len) best = { link, side, from, len };
    }
    const field = best && seamField(map, best.link, best.side);
    if (!field) { backs.set(id, null); return; }
    const before = backs.get(best.from), back = before ? (p) => before(field.back(p)) : field.back;
    backs.set(id, back);
    const outline = outlineOf(map, id);
    if (outline) out.set(id, { outline, parts: laid(to, back, outline, false), rough: laid(to, back, outline, true) });
  });
  return out;
}
// lineUp, kept until one of those panels or the links between them changes: the
// sliders and a drag ask for the same one every frame
const lined = new WeakMap(); // map → Map(ids → { key, made })
let count = 0;
function linedUp(map, ids) {
  if (!lined.has(map)) lined.set(map, new Map());
  const all = lined.get(map), name = ids.join('|'), has = new Set(ids);
  const key = JSON.stringify([ids.map(id => regionById(map, id)), (map.links || []).filter(l => has.has(l.a.region) && has.has(l.b.region))]);
  const had = all.get(name);
  if (had && had.key === key) return had.made;
  const n = ++count;
  const made = { panels: lineUp(map, ids), toJSON: () => n }; // the drawing asks whether a layer changed by its JSON: a number will do
  if (all.size > 40) all.clear();
  all.set(name, { key, made });
  return made;
}
// The doc as it is painted: each layer whose pattern runs over several panels
// gets how it lies on them (patternOn)
export function withPatternPanels(doc) {
  const map = doc.regionMap;
  if (!map || !doc.layers.some(l => l.pattern && l.pattern.panels.length > 1)) return doc;
  return { ...doc, layers: doc.layers.map(l => (l.pattern && l.pattern.panels.length > 1 ? { ...l, patternOn: linedUp(map, l.pattern.panels) } : l)) };
}

// ---------- the other side of the car ----------
// The pattern of a layer's mirror image. pt: where a spot lands; kind: as
// mirrorPointKind, or angle: the way of the centreline it is mirrored over.
export function mirroredPattern(map, p, pt, kind, angle) {
  const turn = angle !== null ? 2 * angle + 180 - p.turn : kind === 'flip' ? -p.turn : kind === 'flipV' ? 180 - p.turn : kind === 'rot180' ? p.turn + 180 : p.turn;
  return {
    ...p, at: pt({ x: p.at.x + p.dx, y: p.at.y + p.dy }), dx: 0, dy: 0, turn: halfTurns(turn),
    flip: angle !== null || kind === 'flip' || kind === 'flipV' ? !p.flip : p.flip,
    panels: p.panels.map(id => { const r = regionById(map, id); return r && r.mirror && regionById(map, r.mirror) ? r.mirror : id; }),
  };
}
// The pieces of a mirror image that do not lie over the shape itself: a bonnet
// filled from edge to edge has its other half already, and the pattern painted
// again the other way round would muddle it. → points, or null when none are left
export function clearOf(pts, own) {
  const N = 10, out = [];
  for (const [a, b] of pieces(pts)) {
    const piece = pts.slice(a, b).map((q, i) => (i ? q : { ...q, m: undefined }));
    const xs = piece.map(q => q.x), ys = piece.map(q => q.y), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
    let n = 0, over = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = x0 + (i + 0.5) / N * w, y = y0 + (j + 0.5) / N * h;
      if (!contains(piece, x, y)) continue;
      n++; if (contains(own, x, y)) over++;
    }
    if (over * 2 > n) continue;
    if (out.length) piece[0].m = true; else delete piece[0].m;
    out.push(...piece);
  }
  return out.length >= 3 ? out : null;
}

// ---------- the tiles ----------
const byId = (id) => PATTERNS.find(p => p.id === id) || null;
const pictures = new Map(); // id → the promise of its picture, or (once there) the picture
// fetched when first wanted, and kept. Painted before that, a pattern shows nothing.
export function loadPattern(id) {
  const had = pictures.get(id);
  if (had) return Promise.resolve(had);
  const p = byId(id);
  if (!p) return Promise.reject(new Error('no such pattern'));
  const made = new Promise((done, failed) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => failed(new Error(p.name + ' did not load'));
    img.src = new URL('../patterns/' + p.file, import.meta.url).href;
  });
  pictures.set(id, made);
  made.then((img) => pictures.set(id, img), () => pictures.delete(id));
  return made;
}

const canvas = (n) => { const c = document.createElement('canvas'); c.width = c.height = n; c.getContext('2d', { willReadFrequently: true }); return c; };
const tiles = new Map(); // which tile, how big and in what colour → canvas, the last used at the end
const ROOM = 64e6;       // pixels kept in all
function keep(key, make) {
  const c = tiles.get(key) || make();
  tiles.delete(key); tiles.set(key, c);
  let sum = 0;
  for (const t of tiles.values()) sum += t.width * t.width;
  for (const [k, t] of tiles) { if (sum <= ROOM || k === key) break; tiles.delete(k); sum -= t.width * t.width; }
  return c;
}
// a tile in one colour, n pixels across
function tileOf(id, n, color, reverse) {
  const img = pictures.get(id);
  if (!img || img instanceof Promise) return null;
  const plain = () => keep(`${id}|${n}`, () => { const c = canvas(n); c.getContext('2d').drawImage(img, 0, 0, n, n); return c; });
  return keep(`${id}|${n}|${color}|${reverse}`, () => {
    const shapes = plain(), c = canvas(n), g = c.getContext('2d');
    if (reverse) { g.fillStyle = color; g.fillRect(0, 0, n, n); g.globalCompositeOperation = 'destination-out'; g.drawImage(shapes, 0, 0); }
    else { g.drawImage(shapes, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, n, n); }
    return c;
  });
}

// Where the tile lies as it was placed: from its own square, k sheet pixels to
// one of its own and n across, to the sheet. → [a, b, c, d, e, f] as a canvas
// takes them
export function placedTile(p, k, n) {
  const t = p.turn * Math.PI / 180, cos = Math.cos(t) * k, sin = Math.sin(t) * k, s = p.flip ? -1 : 1;
  const a = cos * s, b = sin * s, c = -sin, d = cos, x = p.at.x + p.dx, y = p.at.y + p.dy;
  return [a, b, c, d, x - (a + c) * n / 2, y - (b + d) * n / 2];
}

// A layer's shape filled with its pattern. pathOf(pts): a list of points as an
// outline to fill; fine: as sharp as it gets, for the car and a settled screen
export function drawPattern(ctx, layer, pathOf, fine) {
  const p = layer.pattern, kind = byId(p.id);
  if (!kind) return;
  const wide = kind.tile * p.size / 100;
  // the tile is made at the next power of two up, so it is never shrunk by more than half
  // ponytail: 4096 at most, so past Size 80 or so edges are a little soft; a smaller tile that repeats is the cure
  const n = Math.max(256, Math.min(fine ? 4096 : 2048, 2 ** Math.ceil(Math.log2(wide))));
  const tile = tileOf(p.id, n, layer.color || '#ffffff', p.reverse);
  if (!tile) return;
  const fill = ctx.createPattern(tile, 'repeat'), home = new DOMMatrix(placedTile(p, wide / n, n));
  const lay = (m) => { fill.setTransform(m ? new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]).multiply(home) : home); ctx.fillStyle = fill; };
  // each piece of the shape goes with the panel it is on, and the rest as placed
  const on = layer.patternOn ? layer.patternOn.panels : new Map(), rest = [], per = new Map();
  for (const [a, b] of pieces(layer.pts)) {
    const piece = layer.pts.slice(a, b);
    let id = null;
    for (const [k, { outline }] of on) if (mostly(piece, q => pointInPolygon(outline, q.x, q.y))) { id = k; break; }
    if (id === null) rest.push(...piece); else per.set(id, [...(per.get(id) || []), ...piece]);
  }
  if (rest.length) { lay(null); ctx.fill(pathOf(rest)); }
  for (const [id, pts] of per) {
    ctx.save();
    ctx.clip(pathOf(pts));
    for (const { m, strips } of on.get(id)[fine ? 'parts' : 'rough']) {
      lay(m);
      ctx.beginPath();
      for (const strip of strips) strip.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.fill();
    }
    ctx.restore();
  }
}
