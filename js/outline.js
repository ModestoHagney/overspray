// A line round the outside of a shape: outlineWidth (0: none), outlineColor and
// outlineCorner ('round' or 'sharp'), kept on the shape's own layer. When it is
// painted the line is a layer of its own right under the shape, made here from
// the shape as it is now, so it goes wherever that goes (its trim, its mirrored
// side, its group) and its colour can have a finish of its own.
// No canvas here, so it runs under node --test.

import { PARTS } from './pieces.js';
import { outlines, contains, boxOutline } from './shapes.js';

export const OUTLINE_MAX = 60;
// what can have one: a shape that paints a colour. Not a part's colour, which stops at the panel's edge
export const canOutline = (l) => !!l && l.type === 'fill' && !l.specOnly && !l.pattern && !l.car && l.groupId !== PARTS;
export const hasOutline = (l) => canOutline(l) && l.outlineWidth > 0;
export const outlineColour = (l) => (hasOutline(l) ? String(l.outlineColor || '#000000').toLowerCase() : null);

export function withOutlines(doc) {
  if (!doc.layers.some(hasOutline)) return doc;
  return { ...doc, layers: doc.layers.flatMap(l => (hasOutline(l) && !l.clipAway ? [lineOf(l, (doc.groups || []).some(g => g.id === l.groupId && (g.opacity ?? 1) < 1)), l] : [l])) };
}
function lineOf(l, faded) {
  const color = outlineColour(l), r = l.repeat, seen = (l.opacity ?? 1) < 1 || !!l.blend || !!(r && r.fadeOut);
  return { ...l, id: l.id + '~o', color, colorRef: null, fillType: 'solid', outlineWidth: 0,
    // cut: the shape over it is see-through, so nothing of the line is left behind it
    line: { w: Math.min(OUTLINE_MAX, l.outlineWidth), sharp: l.outlineCorner === 'sharp', ...(seen ? { cut: true } : faded ? { cutSpec: true } : {}) }, // cutSpec: in a faded group, whose finishes are put down one at a time
    material: 'gloss', matParams: null, finishOwn: false, // its colour says what finish it has
    ...(l.clipOn ? {} : { clipSet: undefined }), // what is clipped to the shape is clipped to the shape alone
    ...(r ? { repeat: { ...r, colors: (r.colors || []).map(() => color) } } : {}) }; // as many colours, so each copy comes out the same size and turn
}

// how far past the shape its line can reach: a sharp point's goes on until the two sides meet
export const SHARPEST = 8;
export const lineReach = (line) => (line ? line.w * (line.sharp ? SHARPEST : 1) + 1 : 0);

// is p on the line round the shape, outside the shape itself?
export function onOutline(l, p) {
  if (!hasOutline(l)) return false;
  const pts = l.shape === 'path' && Array.isArray(l.pts) ? l.pts : boxOutline(l.shape, l.rx, l.ry, l.rw, l.rh);
  if (!pts || contains(pts, p.x, p.y)) return false;
  return outlines(pts).some(all => all.some((a, i) => {
    const b = all[(i + 1) % all.length], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= l.outlineWidth;
  }));
}
