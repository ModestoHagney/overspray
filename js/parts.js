// The parts of a flat-colour picture (a flag, a logo): each connected area of
// one colour, so any of them can be turned off and the rest kept as a picture.
// No page in here: pixels in, pixels out.

const NEAR = 20; // how far apart two colours may be, on any of red, green and blue, and still be one area
const TINY = 12; // an area of fewer pixels than this is a speck of an edge, not a part

// px: RGBA pixels, w across and h down → { w, h, list, one, two, share }
//   list   each part: { seed (a pixel inside it), size (in flat pixels), color: [r, g, b] }
//   one    the part each pixel belongs to, -1 where the picture is clear
//   two    for a soft pixel on an edge, the part on the other side of it, or -1
//   share  how much of that pixel is the part in `two`, 0 to 255
export function findParts(px, w, h) {
  const n = w * h, one = new Int32Array(n).fill(-1), two = new Int32Array(n).fill(-1), share = new Uint8Array(n);
  const near = (i, j) => Math.abs(px[i * 4] - px[j * 4]) <= NEAR && Math.abs(px[i * 4 + 1] - px[j * 4 + 1]) <= NEAR && Math.abs(px[i * 4 + 2] - px[j * 4 + 2]) <= NEAR;
  const solid = (i) => px[i * 4 + 3] > 250;
  const list = [], stack = [];
  // a part starts only from a flat 2 × 2, so the blend along an edge makes none
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const s = y * w + x;
    if (one[s] >= 0 || !solid(s) || ![s + 1, s + w, s + w + 1].every((j) => one[j] < 0 && solid(j) && near(s, j))) continue;
    const id = list.length, got = [s], sum = [0, 0, 0];
    one[s] = id; stack.push(s);
    while (stack.length) {
      const i = stack.pop(), ix = i % w;
      for (let c = 0; c < 3; c++) sum[c] += px[i * 4 + c];
      const step = (j) => { if (one[j] < 0 && solid(j) && near(s, j)) { one[j] = id; got.push(j); stack.push(j); } }; // against the start, so a fade cannot creep on for ever
      if (ix > 0) step(i - 1); if (ix < w - 1) step(i + 1); if (i >= w) step(i - w); if (i < n - w) step(i + w);
    }
    if (got.length < TINY) { for (const i of got) one[i] = -1; continue; }
    list.push({ seed: s, size: got.length, color: sum.map((v) => Math.round(v / got.length)) });
  }
  // what is left is soft: a blend of two parts close by, or one part fading to clear
  const flat = one.slice(), left = [];
  for (let i = 0; i < n; i++) {
    if (flat[i] >= 0 || !px[i * 4 + 3]) continue;
    const x = i % w, y = (i - x) / w, by = [];
    for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) {
      const p = flat[yy * w + xx];
      if (p >= 0 && !by.includes(p)) by.push(p);
    }
    if (!by.length) { left.push(i); continue; }
    let best = Infinity;
    const c = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
    const consider = (a, b, t) => {
      const A = list[a].color, B = list[b].color;
      const e = c.reduce((m, v, k) => m + (v - A[k] - (B[k] - A[k]) * t) ** 2, 0);
      if (e < best - 1) { best = e; one[i] = a; two[i] = a === b ? -1 : b; share[i] = Math.round(t * 255); }
    };
    for (const a of by) consider(a, a, 0);
    for (let j = 0; j < by.length; j++) for (let k = j + 1; k < by.length; k++) {
      const A = list[by[j]].color, B = list[by[k]].color, d = A.map((v, m) => B[m] - v), len = d.reduce((m, v) => m + v * v, 0);
      if (len) consider(by[j], by[k], Math.max(0, Math.min(1, c.reduce((m, v, q) => m + (v - A[q]) * d[q], 0) / len)));
    }
  }
  // further from any part than that (specks, thin lines): with whichever is nearest
  for (let todo = left; todo.length;) {
    const set = [], rest = [];
    for (const i of todo) {
      const x = i % w, j = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w].find((q) => q >= 0 && q < n && one[q] >= 0);
      if (j === undefined) rest.push(i); else set.push([i, one[j]]);
    }
    if (!set.length) break; // on its own in the clear: it always stays
    for (const [i, p] of set) one[i] = p;
    todo = rest;
  }
  return { w, h, list, one, two, share };
}

// the part under a pixel, or -1
export const partAt = ({ w, h, one, two, share }, x, y) => {
  if (x < 0 || y < 0 || x >= w || y >= h) return -1;
  const i = Math.floor(y) * w + Math.floor(x);
  return two[i] >= 0 && share[i] > 127 ? two[i] : one[i];
};

// The parts a box is drawn round. Most of a part is enough: one that runs to
// the edge of the picture cannot be boxed whole, as the box starts inside it.
export function partsIn({ w, h, list, one }, x0, y0, x1, y1) {
  const got = new Map();
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, y1); y++) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(w, x1); x++) {
    const p = one[y * w + x];
    if (p >= 0) got.set(p, (got.get(p) || 0) + 1);
  }
  return [...got].filter(([p, n]) => n > list[p].size * 0.8).map(([p]) => p);
}

// The picture with some parts (a Set of their numbers) turned off. A soft pixel
// between one that is off and one that stays keeps the staying part's colour,
// see-through by as much as the other covered, so no rim of the old colour shows.
export function withoutParts(px, { list, one, two, share }, off) {
  const out = new Uint8ClampedArray(px);
  if (!off.size) return out;
  for (let i = 0; i < one.length; i++) {
    const a = one[i], b = two[i];
    if (a < 0) continue;
    const goA = off.has(a), goB = b >= 0 && off.has(b);
    if (b < 0 ? !goA : !goA && !goB) continue;
    if (b < 0 || (goA && goB)) { out[i * 4 + 3] = 0; continue; }
    out.set(list[goA ? b : a].color, i * 4);
    out[i * 4 + 3] = px[i * 4 + 3] * (goA ? share[i] : 255 - share[i]) / 255;
  }
  return out;
}
