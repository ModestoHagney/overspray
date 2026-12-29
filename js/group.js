// A group's own look: a blend, an opacity and a mask for all its layers as one
// picture, as other paint programs have them. The layers stay as they are and
// can still be changed one by one.
// g.blend: null (Pass Through: the layers mix with what is under the group, each
// by itself) | 'normal' (they mix only with one another) | a blend (see blend.js).
// g.mask: { img, src, m, off }: a sheet-sized picture whose see-through hides the
// group; m: how it was moved since, as a canvas takes it; off: turned off for now.
// No canvas in here; the engine does the painting (see paintGroup).

import { cleanBlend } from './blend.js';
import { layerMatrix } from './engine.js';
import { isArea } from './finish.js';
import { PARTS } from './pieces.js';

// whether it has any, so it means something with only one layer in it too
export const hasLook = (g) => !!g && g.id !== PARTS && (!!g.blend || (g.opacity ?? 1) < 1 || !!g.mask);
export const cleanGroupBlend = (b) => (b === 'normal' ? b : cleanBlend(b));

// ---------- painting ----------
// The first and the last step, as startClips and endClips are (clip.js): every
// layer of such a group carries what is to be done with it (groupSet, one object
// for them all), through all the steps that make many layers out of one.
export function startGroups(doc) {
  const sets = new Map();
  for (const g of doc.groups || []) {
    if (!hasLook(g)) continue;
    const mixes = doc.layers.some(l => l.groupId === g.id && l.visible !== false && l.blend);
    const { id, opacity = 1 } = g, blend = g.blend === 'normal' ? null : g.blend || null, mask = g.mask && g.mask.img && !g.mask.off ? g.mask : null;
    const through = !g.blend && mixes; // its blends reach what is under the group
    if (!mask && !blend && opacity === 1 && !(g.blend && mixes)) continue; // the same as no group
    const sum = [id, opacity, blend, through, mask ? [mask.src.length, mask.m] : 0]; // (a layer is told apart from its last self as JSON)
    sets.set(id, { id, opacity, blend, through, mask, toJSON: () => sum });
  }
  return sets.size ? { ...doc, layers: doc.layers.map(l => (sets.has(l.groupId) && !isArea(l) ? { ...l, groupSet: sets.get(l.groupId) } : l)) } : doc;
}
// A masked layer's mirrored copy is cut as the layer is, not by the mask where that
// lies: it gets the mask carried across with it. The copies are painted after the
// group's own layers, so that each side is one picture.
// ponytail: a piece carried over a linked edge (Continue across edges) is still cut by the mask as it lies on the sheet
export function endGroups(doc) {
  if (!doc.layers.some(l => l.groupSet && l.groupSet.mask && /~m/.test(l.id))) return doc;
  const own = new Map(doc.layers.map(l => [l.id, l])), sides = new Map(), layers = [];
  for (let i = 0; i < doc.layers.length;) {
    const set = doc.layers[i].groupSet;
    if (!set || !set.mask) { layers.push(doc.layers[i++]); continue; }
    const here = [], across = new Map();
    for (; i < doc.layers.length && doc.layers[i].groupSet === set; i++) {
      const l = doc.layers[i], from = /~m/.test(l.id) ? own.get(l.id.replace(/~m.*$/, '')) : null, by = from && isPic(from) ? movedBy(picAt(from), picAt(l)) : null;
      if (!by) { here.push(l); continue; }
      const key = set.id + by.map(v => v.toFixed(2)).join();
      if (!sides.has(key)) { const sum = [set, key]; sides.set(key, { ...set, mask: { ...set.mask, m: times(by, set.mask.m) }, toJSON: () => sum }); }
      const side = sides.get(key);
      across.set(side, [...(across.get(side) || []), { ...l, groupSet: side }]);
    }
    layers.push(...here, ...[...across.values()].flat());
  }
  return { ...doc, layers };
}

// ---------- the mask goes with its group ----------
const isPic = (l) => l.type === 'image' || l.type === 'text';
const picAt = (l) => { const m = layerMatrix(l); return [m.a, m.b, m.c, m.d, m.e, m.f]; };
// two moves as one, `second` done after `first`; each [a, b, c, d, e, f]
export const times = ([a, b, c, d, e, f], [p, q, r, s, t, u]) => [a * p + c * q, b * p + d * q, a * r + c * s, b * r + d * s, a * t + c * u + e, b * t + d * u + f];
// the move that takes one place to another, or null: there is none
export function movedBy(was, now) {
  const [a, b, c, d, e, f] = was, k = a * d - b * c;
  return Math.abs(k) < 1e-12 ? null : times(now, [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k]);
}
// Moving a whole group is moving each of its layers, in a dozen places (a drag,
// the arrows, Flip, Align…). So it is noticed rather than told: when all its
// pictures have gone the same way since the last look, the mask goes with them.
// One layer moved by itself leaves the mask where it is. Called at every change.
// ponytail: only pictures and text are watched; a masked group left with nothing but shapes has a mask that stays put
const places = new WeakMap(); // group → { ids, at }
export function maskFollows(doc, at = picAt) {
  for (const g of doc.groups || []) {
    if (!g.mask) continue;
    const ls = doc.layers.filter(l => l.groupId === g.id && l.visible && !l.locked && isPic(l) && l.img);
    const ids = ls.map(l => l.id).join(), now = ls.map(at), was = places.get(g);
    places.set(g, { ids, at: now });
    if (!ls.length || !was || was.ids !== ids || now.every((m, i) => m.every((v, k) => v === was.at[i][k]))) continue;
    const by = movedBy(was.at[0], now[0]);
    const same = (m, i) => { const to = times(by, was.at[i]); return m.every((v, k) => Math.abs(v - to[k]) < (k < 4 ? 1e-3 : 0.5)); };
    if (by && now.every(same)) g.mask = { ...g.mask, m: times(by, g.mask.m) };
  }
}
// its look, for a copy of the group that stands `by` from it
export function copyLook(g, by = null) {
  const { blend, opacity, mask } = g || {};
  return { ...(blend ? { blend } : {}), ...((opacity ?? 1) < 1 ? { opacity } : {}), ...(mask ? { mask: { ...mask, m: by ? times(by, mask.m) : mask.m } } : {}) };
}
export const placeOfPic = (l) => (isPic(l) && l.img ? picAt(l) : null);
