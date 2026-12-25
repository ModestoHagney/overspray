// Patterns: a layer that paints a pattern over panels of the car, in one colour
// or fading. A layer holds only what was chosen (see cleanPattern); where the
// pattern lies on each panel is worked out when painting, from the map, so it
// follows a panel or a link that is changed. See patternfit.js for how.

import { regionById, regionOutline, growOutline, pointInPolygon, carLinesWithTwins, carLineEnds } from './regions.js';
import { joined } from './shapes.js';
import { layPanels, fitPattern, readShapes } from './patternfit.js';

// sort: cells (small hexagons joined into groups: width from side to side, line
// how thick), tiles (six-sided tiles, in the file) or loose (whole shapes, in
// the file: gap is the room one from another panel must leave)
export const PATTERNS = [
  { id: 'hex-camo', name: 'Hex camo', sort: 'cells', width: 26, line: 3.8 },
  { id: 'blobby', name: 'Blobby', sort: 'tiles', file: 'blobby.json' },
  { id: 'confetti', name: 'Confetti', sort: 'loose', file: 'confetti.svg', gap: 6 },
  { id: 'blobby-small', name: 'Blobby small', sort: 'loose', file: 'blobby-small.svg', gap: 4 },
  { id: 'ringed-circles', name: 'Ringed circles', sort: 'loose', file: 'ringed-circles.svg', gap: 6 },
  { id: 'animals', name: 'Animals', sort: 'loose', file: 'animals.svg', gap: 6 },
  { id: 'amoeba', name: 'Amoeba', sort: 'loose', file: 'amoeba.svg', gap: 8 },
  { id: 'geometric', name: 'Geometric', sort: 'loose', file: 'geometric.svg', gap: 6 },
  { id: 'shards', name: 'Shards', sort: 'loose', file: 'shards.svg', gap: 7 },
  { id: 'bubbles', name: 'Bubbles', sort: 'loose', file: 'bubbles.svg', gap: 8 },
  { id: 'penrose', name: 'Diamonds', sort: 'loose', file: 'penrose.svg', gap: 8 },
  { id: 'nuts-and-washers', name: 'Nuts', sort: 'loose', file: 'nuts-and-washers.svg', gap: 6 },
  { id: 'capsules', name: 'Capsules', sort: 'loose', file: 'capsules.svg', gap: 8 },
  { id: 'leaves', name: 'Leaves', sort: 'loose', file: 'leaves.svg', gap: 6 },
  { id: 'beetles', name: 'Beetles', sort: 'loose', file: 'beetles.svg', gap: 6 },
];
export const patternKind = (id) => PATTERNS.find(p => p.id === id) || null;
export const PATTERN_LIMITS = { size: [40, 300], turn: [-180, 180], dx: [-500, 500], dy: [-500, 500] };
const START = { size: 100, turn: 0, dx: 0, dy: 0 };

// A layer's pattern, cleaned: { id, size, turn, dx, dy, reverse, panels, fit },
// or null. panels: the ids of the panels it is on. fit: the panels it is lined
// up over, which is those and any taken out since one was last added, so that
// taking one out leaves the others as they were.
// Never changed in place, always replaced, as copies of a layer share it.
export function cleanPattern(p) {
  if (!p || typeof p !== 'object' || !patternKind(p.id) || !Array.isArray(p.panels)) return null;
  const num = (k) => (Number.isFinite(p[k]) ? Math.max(PATTERN_LIMITS[k][0], Math.min(PATTERN_LIMITS[k][1], p[k])) : START[k]);
  const ids = (list) => [...new Set((list || []).filter(id => typeof id === 'string' && id))], panels = ids(p.panels);
  if (!panels.length) return null;
  return { id: p.id, size: num('size'), turn: num('turn'), dx: num('dx'), dy: num('dy'), reverse: !!p.reverse, panels, fit: ids([...(Array.isArray(p.fit) ? p.fit : []), ...panels]) };
}
// the pattern with more panels, or with some taken out (null when none are left)
export function withPanels(p, ids) {
  const fresh = ids.filter(id => !p.fit.includes(id));
  return ids.length ? { ...p, panels: ids, fit: fresh.length ? ids : p.fit } : null;
}
// the outline of a pattern layer: its panels', a hair over their edges as Fill panel does
export function patternOutline(map, ids) {
  const all = ids.map(id => regionById(map, id)).filter(r => r && r.points).map(r => growOutline(regionOutline(r), 2).map(q => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 })));
  return all.length ? joined(all) : null;
}

// ---------- a fade along the car ----------
// A pattern's fade can follow arrows drawn on its panels, as a car gradient
// does: layer.along = { on, set, lines }. A line is a car line (regions.js),
// { regions, from, to, a, b, color }, a and b being where in the fade its arrow
// starts and ends (0 to 1). They are the layer's own, not the map's: an arrow
// may run up or down, which is no use to a car gradient. on: off keeps the
// arrows for next time. set: a bar has been moved by hand, so they are no
// longer laid out one after another. Never changed in place, always replaced.
export function cleanAlong(v) {
  if (!v || typeof v !== 'object' || !Array.isArray(v.lines)) return undefined;
  const pt = (q) => !!q && Number.isFinite(q.x) && Number.isFinite(q.y), part = (n) => Math.max(0, Math.min(1, n));
  const lines = v.lines.filter(cl => cl && Array.isArray(cl.regions) && pt(cl.from) && pt(cl.to) && Number.isFinite(cl.a) && Number.isFinite(cl.b))
    .map(cl => ({ regions: cl.regions.filter(id => typeof id === 'string' && id), from: { x: cl.from.x, y: cl.from.y }, to: { x: cl.to.x, y: cl.to.y }, a: part(cl.a), b: part(cl.b), ...(/^#[0-9a-f]{6}$/i.test(cl.color) ? { color: cl.color } : {}) }))
    .filter(cl => cl.regions.length);
  return { on: !!v.on, set: !!v.set && lines.length > 0, lines };
}
const lengthOf = (cl) => Math.hypot(cl.to.x - cl.from.x, cl.to.y - cl.from.y);
// each arrow's part of the fade: one after another, from the first arrow's
// start to the last one's end, as much of it as the arrow is long
export function layBars(lines) {
  const all = lines.reduce((n, cl) => n + lengthOf(cl), 0) || 1;
  let at = 0;
  return lines.map((cl, i) => { const a = at; at += lengthOf(cl) / all; return { ...cl, a, b: i === lines.length - 1 ? 1 : at }; });
}
// where a new arrow goes once the bars are set by hand: on from the last one, to the same scale
export function nextBar(lines, line) {
  const last = lines[lines.length - 1], drawn = lines.reduce((n, cl) => n + lengthOf(cl), 0), span = lines.reduce((n, cl) => n + Math.abs(cl.b - cl.a), 0);
  const len = Math.max(0.02, Math.min(1, drawn ? lengthOf(line) * span / drawn : 1)), a = Math.min(last ? Math.max(last.a, last.b) : 0, 1 - len);
  return { ...line, a, b: a + len };
}
// the arrows that count for these panels: on one, or on the twin one follows
export function linesFor(map, lines, panels) {
  const has = new Set(panels), lined = new Set(lines.flatMap(cl => cl.regions));
  const counts = (id) => { const r = regionById(map, id); return has.has(id) || !!(r && r.mirror && has.has(r.mirror) && !lined.has(r.mirror)); };
  return lines.map(cl => ({ ...cl, regions: cl.regions.filter(counts) })).filter(cl => cl.regions.length);
}
export const fadesAlong = (l) => !!l && !!l.pattern && !!l.along && l.along.on && l.fillType !== 'solid';
// → Map(panel id → { p0, p1 }): where its fade starts and ends on the sheet. A panel with no arrow is not in it.
export function fadeEndsOn(map, l) {
  const out = new Map();
  if (fadesAlong(l) && map) for (const cl of carLinesWithTwins(map, l.along.lines)) { const ends = carLineEnds(cl); if (ends) for (const id of cl.regions) out.set(id, ends); }
  return out;
}

// ---------- the panels, laid side by side ----------
// kept until one of those panels or the links between them changes: the
// sliders ask for the same ones every frame
const known = new WeakMap(); // map → Map(ids → { key, n, laid })
let count = 0;
export function laidOut(map, ids) {
  if (!known.has(map)) known.set(map, new Map());
  const all = known.get(map), name = ids.join('|'), has = new Set(ids);
  const key = JSON.stringify([ids.map(id => regionById(map, id)), (map.links || []).filter(l => has.has(l.a.region) && has.has(l.b.region))]);
  const had = all.get(name);
  if (had && had.key === key) { all.delete(name); all.set(name, had); return had; }
  const made = { key, n: ++count, laid: layPanels(map, ids) };
  all.delete(name); all.set(name, made);
  if (all.size > 6) all.delete(all.keys().next().value); // each holds a sheet's worth of what is where
  return made;
}
// The doc as it is painted: each pattern layer gets its panels as they are laid
// (patternOn). rough: for a drag. To JSON it is a number, as the drawing asks
// whether a layer changed by its JSON.
export function withPatternPanels(doc, rough = false) {
  if (!doc.layers.some(l => l.pattern)) return doc;
  return { ...doc, layers: doc.layers.map(l => {
    if (!l.pattern || !doc.regionMap || l.visible === false) return l;
    const { laid, n } = laidOut(doc.regionMap, l.pattern.fit);
    return { ...l, patternOn: { laid, n, rough, fades: fadeEndsOn(doc.regionMap, l), toJSON: () => n } };
  }) };
}

// ---------- the drawings ----------
const arts = new Map(); // id → the promise of its drawing, or (once there) the drawing
// fetched when first wanted, and kept. Painted before that, a pattern shows nothing.
export function loadPattern(id) {
  const kind = patternKind(id), had = arts.get(id);
  if (!kind) return Promise.reject(new Error('no such pattern'));
  if (!kind.file) return Promise.resolve(null);
  if (had) return Promise.resolve(had);
  const made = fetch(new URL('../patterns/' + kind.file, import.meta.url)).then(async (res) => {
    if (!res.ok) throw new Error(kind.name + ' did not load');
    return kind.sort === 'tiles' ? res.json() : readShapes(await res.text());
  });
  arts.set(id, made);
  made.then((art) => arts.set(id, art), () => arts.delete(id));
  return made;
}

// ---------- painting ----------
const SIZE = 2048;
const outlinePath = (pts, path = new Path2D()) => { pts.forEach((q, i) => (i ? path.lineTo(q.x, q.y) : path.moveTo(q.x, q.y))); path.closePath(); return path; };
// one panel's part of the pattern, in whatever g is filling with
function paintOn(g, art, got) {
  if (got.lines) {
    g.beginPath();
    for (let i = 0; i < got.lines.length; i += 4) { g.moveTo(got.lines[i], got.lines[i + 1]); g.lineTo(got.lines[i + 2], got.lines[i + 3]); }
    g.lineWidth = got.wide; g.lineCap = 'round'; g.stroke();
  }
  if (got.polys) {
    g.beginPath();
    got.polys.forEach((p, k) => {
      if (k && k % 16 === 0) { g.fill(); g.beginPath(); } // a few at a time: one huge path takes half as long again
      for (let i = 0; i < p.length; i += 2) { if (i) g.lineTo(p[i], p[i + 1]); else g.moveTo(p[i], p[i + 1]); }
      g.closePath();
    });
    g.fill();
  }
  if (got.shapes) for (const { n, m } of got.shapes) {
    const s = art.shapes[n];
    if (!s.path) { s.path = new Path2D(); for (const p of s.polys) outlinePath(p, s.path); }
    g.save(); g.transform(...m); g.fill(s.path); g.restore();
  }
}
// The pattern in white on nothing, w by h, or null while its drawing is not here
// (color: in that instead)
function maskOf(laid, p, rough, { w = SIZE, h = SIZE, color = '#ffffff' } = {}) {
  const kind = patternKind(p.id), art = kind.file ? arts.get(p.id) : null;
  if (kind.file && (!art || art instanceof Promise)) return null;
  const got = fitPattern(laid, kind, art, p, rough), c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }), done = [];
  g.fillStyle = g.strokeStyle = color;
  for (const id of p.panels.filter(k => laid.panels.has(k)).sort((a, b) => laid.panels.get(b).area - laid.panels.get(a).area)) {
    const { outline } = laid.panels.get(id), path = outlinePath(growOutline(outline, 2));
    g.save();
    g.clip(path);
    // a panel inside another has the pattern its own way, not both
    if (done.some(o => outline.filter(q => pointInPolygon(o, q.x, q.y)).length * 2 > outline.length)) g.clearRect(0, 0, w, h);
    if (p.reverse) { g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'destination-out'; }
    paintOn(g, art, got.get(id));
    g.restore();
    done.push(outline);
  }
  return c;
}
// kept: the last few as they are painted for good, and the last rough one
const masks = new Map(); // key → { mask, look, tint }
let sketch = null;
function kept(on, p, style, look) {
  const key = JSON.stringify([on.n, p]), had = masks.get(key);
  if (had) { masks.delete(key); masks.set(key, had); return had; }
  if (on.rough) {
    if (sketch && sketch.key === key && (sketch.look === look || !sketch.plain)) return sketch;
    const plain = typeof style === 'string', mask = maskOf(on.laid, p, true, plain ? { color: style } : {}); // one colour: painted in it at once, a pass fewer
    sketch = plain ? { key, mask, plain, tint: mask, look } : { key, mask };
    return sketch;
  }
  const made = { mask: maskOf(on.laid, p, false) };
  if (!made.mask) return made; // its drawing may come yet
  masks.set(key, made);
  if (masks.size > 6) masks.delete(masks.keys().next().value);
  return made;
}
// each panel again in its own style, the largest first: one inside another keeps its own
function tintPanels(g, mask, laid, p, style, own) {
  for (const id of p.panels.filter(k => laid.panels.has(k)).sort((a, b) => laid.panels.get(b).area - laid.panels.get(a).area)) {
    g.save();
    g.clip(outlinePath(growOutline(laid.panels.get(id).outline, 3)));
    g.globalCompositeOperation = 'copy'; g.drawImage(mask, 0, 0);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = own.get(id) || style; g.fillRect(0, 0, SIZE, SIZE);
    g.restore();
  }
}
// Paints a pattern layer. style: what it is filled with (a colour or a fade),
// look: a word for that style, so the same is not made again. own: Map(panel id
// → its style), for the panels that fade their own way.
export function drawPattern(ctx, layer, style, look, own = null) {
  const on = layer.patternOn, got = on && kept(on, layer.pattern, own && own.size ? null : style, look); // (null: more than one style, so it cannot be drawn in it at once)
  if (!got || !got.mask) return;
  if (got.look !== look) {
    const c = got.tint || Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }), g = c.getContext('2d', { willReadFrequently: true });
    g.globalCompositeOperation = 'copy'; g.drawImage(got.mask, 0, 0);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = style; g.fillRect(0, 0, SIZE, SIZE);
    if (own && own.size) tintPanels(g, got.mask, on.laid, layer.pattern, style, own);
    got.tint = c; got.look = look;
  }
  ctx.drawImage(got.tint, 0, 0);
}
// A small picture of a pattern in a colour, for the Library: → a data URL
export async function patternPicture(id, color) {
  await loadPattern(id);
  const W = 480, H = 320, box = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
  const laid = layPanels({ regions: [{ id: 'p', name: 'p', x: 0, y: 0, w: W, h: H, points: box }], links: [] }, ['p']);
  const c = maskOf(laid, { ...START, id, reverse: false, panels: ['p'] }, false, { w: W, h: H, color });
  return c.toDataURL();
}
