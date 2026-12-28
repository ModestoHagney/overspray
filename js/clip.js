// Clip to layer below: a layer whose clipTo names another one shows only where
// that one is painted, as a clipping mask does in other paint programs. The two
// stay two layers: move or change either and the cut follows.
// No canvas in here; the engine does the cutting (see paintClipped and drawLayer).

import { isArea } from './finish.js';
import { PARTS, boardOf } from './pieces.js';

// an area paints nothing, and a part's colour has a place of its own in the order
const fits = (l) => !isArea(l) && l.groupId !== PARTS;

// The layer this one is clipped to, or null: it must be there, and under it.
// One that is clipped itself passes it on to its own.
export function clipBase(layers, l) {
  let at = layers.indexOf(l), base = null;
  for (let id = l.clipTo; id && fits(l);) {
    const i = layers.findIndex(x => x.id === id);
    if (i === -1 || i >= at || !fits(layers[i])) break;
    base = layers[i]; at = i; id = base.clipTo;
  }
  return base;
}
// What these layers would be clipped to: the nearest under the lowest of them, on the same board
export function clipBelow(doc, ls) {
  if (!ls.length || !ls.every(fits)) return null;
  const { layers } = doc, board = boardOf(doc, ls[0]);
  for (let i = Math.min(...ls.map(l => layers.indexOf(l))) - 1; i >= 0; i--) {
    const l = layers[i];
    if (fits(l) && !l.locked && boardOf(doc, l) === board) return clipBase(layers, l) || l;
  }
  return null;
}
// copies made together: those clipped to one another go on being so. was: the old ids, in the same order
export function reclip(made, was) {
  for (const l of made) { const i = was.indexOf(l.clipTo); if (l.clipTo && i !== -1) l.clipTo = made[i].id; }
}

// ---------- painting ----------
// The first and the last step of working out what is painted. Mirrored, Continue
// across edges and the rest make many layers out of one, by copying it: so each
// layer in a clip carries the clip (clipSet, one object for them all) from the
// start, and at the end that is told every piece the bottom layer became.
// all: the livery's layers, when doc holds only some of them (Merge, an export).
export function startClips(doc, all = doc.layers) {
  const sets = new Map(), on = new Map();
  for (const l of doc.layers) {
    const base = l.clipTo && clipBase(all, l);
    if (!base) continue;
    if (!sets.has(base)) sets.set(base, { layers: [], toJSON: () => base.id }); // (a layer is told apart from its last self as JSON)
    on.set(l, base);
  }
  if (!on.size) return doc;
  const layers = doc.layers.map(l => {
    const base = on.get(l);
    if (base) return { ...l, clipSet: sets.get(base), clipOn: true, visible: l.visible && base.visible };
    return sets.has(l) ? { ...l, clipSet: sets.get(l) } : l;
  });
  const away = [...sets.keys()].filter(b => !doc.layers.includes(b)).map(b => ({ ...b, clipSet: sets.get(b), clipAway: true })); // only there to cut by
  return { ...doc, layers: [...away, ...layers] };
}
export function endClips(doc) {
  if (!doc.layers.some(l => l.clipSet)) return doc;
  for (const l of doc.layers) if (l.clipSet && !l.clipOn) l.clipSet.layers.push(l);
  return { ...doc, layers: doc.layers.filter(l => !l.clipAway) };
}
