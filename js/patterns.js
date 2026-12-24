// Patterns: a layer that paints a pattern over panels of the car, in one colour
// or fading. A layer holds only what was chosen (see cleanPattern); where the
// pattern lies on each panel is worked out when painting, from the map, so it
// follows a panel or a link that is changed. See patternfit.js for how.

import { regionById, regionOutline, growOutline, pointInPolygon } from './regions.js';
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
    return { ...l, patternOn: { laid, n, rough, toJSON: () => n } };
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
// Paints a pattern layer. style: what it is filled with (a colour or a fade),
// look: a word for that style, so the same is not made again.
export function drawPattern(ctx, layer, style, look) {
  const on = layer.patternOn, got = on && kept(on, layer.pattern, style, look);
  if (!got || !got.mask) return;
  if (got.look !== look) {
    const c = got.tint || Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }), g = c.getContext('2d', { willReadFrequently: true });
    g.globalCompositeOperation = 'copy'; g.drawImage(got.mask, 0, 0);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = style; g.fillRect(0, 0, SIZE, SIZE);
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
