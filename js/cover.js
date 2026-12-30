// What lies over a whole sticker, its borders too (doc.cover): Crystal, or Sparkle.
// Either takes the place of the finishes under it (finish.js withFinishes), and leaves a second border
// alone. Sparkle is a finish put on every part. Crystal is worked
// out here, on the finished pictures: triangles locked together, in colours that
// drift, mixed into the paint, each with a shine of its own.
// No canvas here, so it runs under node --test.

const KINDS = ['off', 'crystal', 'sparkle'];
export const STRENGTH = [10, 100];
const START = { amount: 18, size: 1, strength: 100, bright: 50 };

// doc.cover put right, or null when there is none
export function cleanCover(c) {
  if (!c || !KINDS.includes(c.kind)) return null;
  const n = (v, lo, hi, or) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : or), s = c.sparkle || {};
  return { kind: c.kind, soft: !!c.soft, level: n(c.level, ...STRENGTH, 50),
    ...(c.kind === 'sparkle' ? { sparkle: { amount: n(s.amount, 1, 60, START.amount), size: n(s.size, 1, 12, START.size), strength: n(s.strength, 0, 100, START.strength), bright: n(s.bright, 0, 100, START.bright) } } : {}) };
}
export const coverKind = (doc) => (doc.clear && doc.cover && doc.cover.kind) || 'off';

const N = 300, SIDE = 6; // the square that repeats, and about how long a triangle's side is, in pixels
// one after another round the colours; a metal shows darker in the sim than it is painted, so they are light
const HUES = [[105, 150, 255], [95, 225, 255], [150, 245, 195], [255, 235, 130], [255, 145, 215], [170, 120, 255]];
const ROUGH = { sharp: [0, 13, 26, 51, 77], soft: [26, 38, 51, 64, 77] };
const REST = 51; // black is left as it is, on metal this rough: next to anything else it would show a bright line

let made = null;
// → { N, rgb, rough: which of the five each pixel's triangle has }
export function crystalTile() {
  if (made) return made;
  let seed = 77; // the same every time
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // points spread fairly evenly, over the side and in at the other
  const want = Math.round(N * N / (SIDE * SIDE * 0.866)), base = [];
  const C = 6, G = N / C, grid = Array.from({ length: G * G }, () => []); // (looked up by square, so not all are compared with all)
  const gap = (a, b) => { const d = Math.abs(a - b); return Math.min(d, N - d); };
  for (let far = 0.75 * SIDE; base.length < want; far *= 0.99995) {
    const x = rnd() * N, y = rnd() * N, gx = Math.floor(x / C), gy = Math.floor(y / C);
    let free = true;
    for (let j = -1; j <= 1 && free; j++) for (let i = -1; i <= 1 && free; i++) for (const q of grid[((gy + j + G) % G) * G + (gx + i + G) % G]) if (gap(q[0], x) ** 2 + gap(q[1], y) ** 2 < far * far) { free = false; break; }
    if (free) { const p = [x, y]; base.push(p); grid[gy * G + gx].push(p); }
  }
  // …and those near an edge again outside the opposite one, so the triangles there match up
  const M = 30, pts = [], of = [];
  base.forEach(([x, y], n) => { for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) if (x + dx > -M && x + dx < N + M && y + dy > -M && y + dy < N + M) { pts.push([x + dx, y + dy]); of.push(n); } });
  const rgb = new Uint8ClampedArray(N * N * 3), sum = new Float32Array(N * N * 3), rough = new Uint8Array(N * N), looks = new Map();
  for (const t of triangles(pts)) {
    const P = t.map((i) => pts[i]), key = t.map((i) => of[i]).sort((a, b) => a - b).join();
    if (!looks.has(key)) {
      const x = (P[0][0] + P[1][0] + P[2][0]) / 3, y = (P[0][1] + P[1][1] + P[2][1]) / 3;
      let f = (x + y) / 75 + 0.15 * Math.sin(2 * Math.PI * (3 * x + 2 * y) / N) + (rnd() - 0.5) * 0.22;
      if (rnd() < 0.15) f = rnd(); // a few stand out
      f = ((f % 1) + 1) % 1 * HUES.length;
      const i = Math.floor(f), z = f - i, light = 0.88 + rnd() * 0.24, a = HUES[i], b = HUES[(i + 1) % HUES.length];
      looks.set(key, { c: a.map((v, k) => Math.min(255, (v + (b[k] - v) * z) * light)), r: Math.floor(rnd() * 5) });
    }
    const { c, r } = looks.get(key);
    fill(P, 2, (x, y) => { const o = (y * N + x) * 3; for (let k = 0; k < 3; k++) sum[o + k] += c[k] / 4; });
    fill(P, 1, (x, y) => { rough[y * N + x] = r; });
  }
  for (let i = 0; i < sum.length; i++) rgb[i] = sum[i];
  return (made = { N, rgb, rough });
}
// each pixel of the square inside a triangle, by its middle; by: looked at in so many parts across and down.
// A middle exactly on a side is one triangle's only, so none is left out or counted twice.
function fill([A, B, C], by, put) {
  if ((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) < 0) [B, C] = [C, B];
  const side = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], own = dy < 0 || (dy === 0 && dx > 0); return (x, y) => { const v = dx * (y - p[1]) - dy * (x - p[0]); return v > 0 || (v === 0 && own); }; };
  const s = [side(A, B), side(B, C), side(C, A)], lo = (k) => Math.max(0, Math.floor(Math.min(A[k], B[k], C[k]) * by)), hi = (k) => Math.min(N * by - 1, Math.ceil(Math.max(A[k], B[k], C[k]) * by));
  for (let y = lo(1); y <= hi(1); y++) for (let x = lo(0); x <= hi(0); x++) {
    const u = (x + 0.5) / by, v = (y + 0.5) / by;
    if (s[0](u, v) && s[1](u, v) && s[2](u, v)) put(Math.floor(x / by), Math.floor(y / by));
  }
}
// Delaunay's triangles between points (Bowyer and Watson's way) → [[i, j, k], …]
function triangles(pts) {
  const n = pts.length, B = 1e4, all = [...pts, [-B, -B], [3 * B, -B], [-B, 3 * B]];
  const round = (a, b, c) => { // with the circle through its corners
    const [p, q, r] = [all[a], all[b], all[c]], d = 2 * (p[0] * (q[1] - r[1]) + q[0] * (r[1] - p[1]) + r[0] * (p[1] - q[1])), s = (z) => z[0] * z[0] + z[1] * z[1];
    const x = (s(p) * (q[1] - r[1]) + s(q) * (r[1] - p[1]) + s(r) * (p[1] - q[1])) / d, y = (s(p) * (r[0] - q[0]) + s(q) * (p[0] - r[0]) + s(r) * (q[0] - p[0])) / d;
    return { v: [a, b, c], x, y, r: (x - p[0]) ** 2 + (y - p[1]) ** 2 };
  };
  // taken from the top down: a triangle whose circle ends above the next point is finished with
  const order = pts.map((_, i) => i).sort((a, b) => pts[a][1] - pts[b][1]), done = [];
  let open = [round(n, n + 1, n + 2)];
  for (const i of order) {
    const [x, y] = pts[i], keep = [], edges = new Map();
    for (const t of open) {
      if ((x - t.x) ** 2 + (y - t.y) ** 2 < t.r) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const e = [t.v[a], t.v[b]].sort((p, q) => p - q), k = e.join(); edges.set(k, edges.has(k) ? null : e); }
      else if (y > t.y && (y - t.y) ** 2 > t.r) done.push(t);
      else keep.push(t);
    }
    for (const e of edges.values()) if (e) keep.push(round(e[0], e[1], i));
    open = keep;
  }
  return [...done, ...open].map((t) => t.v).filter((v) => v.every((i) => i < n));
}

// How much of the effect a colour gets, 0 to 1: none on black, so outlines go on holding the shape together
const share = (r, g, b) => { const z = Math.max(0, Math.min(1, (Math.max(r, g, b) - 20) / 130)); return z * z * (3 - 2 * z); };

// Crystal over a w × h picture: px, its paint (RGBA). Its corner is at (x0, y0) of the sticker's page,
// and each of its pixels is `step` of the page's. spec: its finishes, or null.
// only: a picture of the same size whose alpha says how much of each pixel gets it, or null for all of it.
// The rest is as black is: its own colour, on even metal.
// see: instead of changing px, it becomes what to lay over it, for the screen.
export function crystalOver(px, spec, w, h, cover, x0 = 0, y0 = 0, step = 1, see = false, only = null) {
  const { rgb, rough } = crystalTile(), R = ROUGH[cover.soft ? 'soft' : 'sharp'], level = cover.level / 100;
  const at = (v) => ((Math.floor(v) % N) + N) % N, X = Int32Array.from({ length: w }, (_, x) => at(x0 + (x + 0.5) * step));
  for (let y = 0, o = 0; y < h; y++) {
    const row = at(y0 + (y + 0.5) * step) * N;
    for (let x = 0; x < w; x++, o += 4) {
      if (!px[o + 3]) continue;
      const i = row + X[x], e = share(px[o], px[o + 1], px[o + 2]) * (only ? only[o + 3] / 255 : 1), m = level * e;
      if (see) { px[o] = rgb[i * 3]; px[o + 1] = rgb[i * 3 + 1]; px[o + 2] = rgb[i * 3 + 2]; px[o + 3] = Math.round(px[o + 3] * m); }
      else for (let k = 0; k < 3; k++) px[o + k] = Math.round(px[o + k] + (rgb[i * 3 + k] - px[o + k]) * m);
      if (spec) { spec[o] = 255; spec[o + 1] = Math.round(REST + (R[rough[i]] - REST) * e); spec[o + 2] = 0; }
    }
  }
}
