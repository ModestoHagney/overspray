// Lining a pattern up over the panels of a car, with no page in here.
//
// The panels lie on the sheet every which way. First they are laid side by side
// on one flat plane, as they meet on the car (layPanels): the largest where it
// is, and each of the others beside one already there, by the longest edge the
// two are linked along. A pattern drawn on that plane runs on over those edges.
//
// A car is not flat, so the other linked edges do not meet on the plane. What
// is done about them depends on the pattern (see fitPattern):
// - cells and tiles are laid out on a grid of hexagons. The grid is bent a
//   little, panel by panel, until it meets itself over every linked edge: a
//   hexagon looks the same at six turns and at every step of the grid, so the
//   nearest of those is never far off. See bend.
// - loose shapes are not bent. One lying over an edge is drawn whole on both
//   sides of it, and one with no room on the other side is left out.

import { regionById, regionOutline, growOutline, pointInPolygon, linkLength, linkPoints } from './regions.js';

const SIZE = 2048, T60 = Math.PI / 3;
const hash = (a, b = 0) => { let h = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b + 0x3C6EF372, 0xC2B2AE35); h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D); h = Math.imul(h ^ h >>> 12, 0x297A2D39); return (h ^ h >>> 15) >>> 0; };
const hashText = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h | 0; };

// ---------- matrices: [a, b, c, d, e, f], as a canvas takes them ----------
const ap = (m, q) => ({ x: m[0] * q.x + m[2] * q.y + m[4], y: m[1] * q.x + m[3] * q.y + m[5] });
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const det = (m) => m[0] * m[3] - m[1] * m[2];
const inverse = (m) => { const k = det(m), a = m[3] / k, b = -m[1] / k, c = -m[2] / k, d = m[0] / k; return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])]; };
// the turn and move (a mirror image first when flip) that lands the points A on B best
export function rigid(A, B, flip) {
  const n = A.length, s = flip ? -1 : 1;
  let ax = 0, ay = 0, bx = 0, by = 0, c = 0, d = 0;
  for (let i = 0; i < n; i++) { ax += A[i].x / n; ay += s * A[i].y / n; bx += B[i].x / n; by += B[i].y / n; }
  for (let i = 0; i < n; i++) { const x = A[i].x - ax, y = s * A[i].y - ay, u = B[i].x - bx, v = B[i].y - by; d += x * u + y * v; c += x * v - y * u; }
  const t = Math.atan2(c, d), C = Math.cos(t), S = Math.sin(t);
  return [C, S, -S * s, C * s, bx - (C * ax - S * ay), by - (S * ax + C * ay)];
}

// ---------- the panels, side by side ----------
const areaOf = (pts) => { let s = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a.x * b.y - b.x * a.y; } return Math.abs(s) / 2; };
// which side of the way a link runs its panel lies on
function sideOf(outline, P) {
  let v = 0;
  const step = Math.max(1, Math.floor(P.length / 40));
  for (let i = step; i < P.length; i += step) {
    const a = P[i - step], b = P[i], l = Math.hypot(b.x - a.x, b.y - a.y);
    if (!l) continue;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, nx = -(b.y - a.y) / l * 1.5, ny = (b.x - a.x) / l * 1.5;
    v += pointInPolygon(outline, mx + nx, my + ny) - pointInPolygon(outline, mx - nx, my - ny);
  }
  return Math.sign(v) || 1;
}
// the pixels inside an outline, in rows: on(y, from, to)
function rowsOf(polys, y0, y1, step, on) {
  const xs = [];
  for (let y = y0; y < y1; y += step) {
    xs.length = 0;
    for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const a = p[j], b = p[i];
      if ((a.y > y) !== (b.y > y)) xs.push({ x: a.x + (y - a.y) / (b.y - a.y) * (b.x - a.x), w: b.y > a.y ? 1 : -1 });
    }
    xs.sort((a, b) => a.x - b.x);
    for (let i = 0, w = 0; i < xs.length - 1; i++) { w += xs[i].w; if (w) on(y, xs[i].x, xs[i + 1].x); }
  }
}

// The panels `ids` of a map as the fitting wants them: → { ids (in the order
// they are laid), panels: id → { outline, r, place }, links, over }. place puts
// a spot of the sheet on the plane; over: for every pixel of the sheet, which
// panel it is on (its number in ids, from 1).
export function layPanels(map, ids) {
  const panels = new Map(), order = [];
  for (const id of ids) {
    const r = regionById(map, id);
    if (!r || panels.has(id)) continue;
    const outline = regionOutline(r);
    panels.set(id, { outline, r, area: areaOf(outline), place: null });
  }
  const links = [];
  for (const k of map.links || []) {
    const a = panels.get(k.a.region), b = panels.get(k.b.region);
    if (!a || !b || a === b) continue;
    const len = linkLength(map, k), n = Math.max(2, Math.round(len / 3));
    const at = (side) => Array.from({ length: n + 1 }, (_, i) => linkPoints(map, k, side, i / n, i / n)[0]);
    const A = at('a'), B = at('b');
    if (!(len > 0) || !A.every(Boolean) || !B.every(Boolean)) continue;
    const round = (P) => [Math.min(...P.map(q => q.x)), Math.min(...P.map(q => q.y)), Math.max(...P.map(q => q.x)), Math.max(...P.map(q => q.y))];
    links.push({ a: k.a.region, b: k.b.region, A, B, boxA: round(A), boxB: round(B), len, flip: sideOf(a.outline, A) === sideOf(b.outline, B), tree: false, odd: false });
  }
  const left = [...panels.keys()].sort((a, b) => panels.get(b).area - panels.get(a).area);
  // the largest is as it lies on the sheet; so is the largest of any that no link reaches
  for (const root of left) {
    if (panels.get(root).place) continue;
    const c = panels.get(root).r, mid = { x: c.x + c.w / 2, y: c.y + c.h / 2 };
    panels.get(root).place = [1, 0, 0, 1, 0, 0]; panels.get(root).mid = mid; order.push(root);
    for (;;) {
      let best = null;
      for (const k of links) if (!panels.get(k.a).place !== !panels.get(k.b).place && (!best || k.len > best.len)) best = k;
      if (!best) break;
      const back = !!panels.get(best.a).place, from = panels.get(back ? best.a : best.b), id = back ? best.b : best.a, to = panels.get(id);
      best.tree = true;
      to.place = mul(from.place, rigid(back ? best.B : best.A, back ? best.A : best.B, best.flip)); to.mid = mid;
      order.push(id);
    }
  }
  // a link that would turn a panel over the other way round from how it was laid cannot be met
  for (const k of links) k.odd = det(panels.get(k.a).place) * det(panels.get(k.b).place) > 0 === k.flip;
  // one panel inside another: the smaller is the one on top
  const over = new Uint8Array(SIZE * SIZE);
  for (const id of [...order].sort((a, b) => panels.get(b).area - panels.get(a).area)) {
    const n = order.indexOf(id) + 1, { r, outline } = panels.get(id);
    rowsOf([outline], Math.max(0, Math.floor(r.y) - 1) + 0.5, Math.min(SIZE, r.y + r.h + 1), 1, (y, x0, x1) => over.fill(n, Math.floor(y) * SIZE + Math.max(0, Math.round(x0)), Math.floor(y) * SIZE + Math.min(SIZE, Math.max(0, Math.round(x1)))));
  }
  return { ids: order, panels, links, over };
}
// how each panel lies on the pattern's own plane, at a size, a turn and a slide
// (all about the middle of the panel the others were laid beside)
export function placedAt(laid, { size, turn, dx, dy }) {
  const k = 100 / size, t = -turn * Math.PI / 180, c = Math.cos(t) * k, s = Math.sin(t) * k;
  return new Map(laid.ids.map(id => {
    const { place, mid } = laid.panels.get(id), x = mid.x + dx, y = mid.y + dy;
    return [id, mul([c, s, -s, c, mid.x - (c * x - s * y), mid.y - (s * x + c * y)], place)];
  }));
}

// ---------- a grid of hexagons that meets itself over every edge ----------
// w: from one middle to the next, on the plane; rough: quicker and looser, for
// a slider being dragged. → { pos, back, cellAt, nodeOf } where pos(id) puts a
// spot of that panel on the plane, back(id) undoes it, and nodeOf says which
// cells of two panels are one and the same, being cut by an edge between them.
function bend(laid, P, w, rough) {
  const h = w * Math.sqrt(3) / 2, G = rough ? 64 : 32, info = new Map();
  const k0 = Math.hypot(P.get(laid.ids[0])[0], P.get(laid.ids[0])[1]); // plane units to a pixel
  let N = 0;
  for (const id of laid.ids) {
    const { r } = laid.panels.get(id), nx = Math.ceil((r.w + 8) / G) + 2, ny = Math.ceil((r.h + 8) / G) + 2;
    info.set(id, { x0: r.x - 4 - G / 2, y0: r.y - 4 - G / 2, nx, ny, o: N });
    N += nx * ny;
  }
  // the four grid points round a spot, and how much each counts
  const spot = (f, q) => {
    const u = Math.max(0, Math.min(f.nx - 1.001, (q.x - f.x0) / G)), v = Math.max(0, Math.min(f.ny - 1.001, (q.y - f.y0) / G));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, n = f.o + j * f.nx + i;
    return [n, (1 - a) * (1 - b), n + 1, a * (1 - b), n + f.nx, (1 - a) * b, n + f.nx + 1, a * b];
  };
  // what is wanted, as rows of a least-squares sum: neighbours move alike, and the two sides of a link land together
  const I = [], C = [], end = [0], want = [];
  const row = (cells, rhs) => { for (let i = 0; i < cells.length; i += 2) { I.push(cells[i]); C.push(cells[i + 1]); } end.push(I.length); want.push(rhs); };
  for (const id of laid.ids) {
    const f = info.get(id), big = growOutline(laid.panels.get(id).outline, 3), near = new Uint8Array(f.nx * f.ny);
    for (let j = 0; j < f.ny; j++) for (let i = 0; i < f.nx; i++) near[j * f.nx + i] = pointInPolygon(big, f.x0 + i * G, f.y0 + j * G) ? 1 : 0;
    for (let j = 0; j < f.ny; j++) for (let i = 0; i < f.nx; i++) {
      const n = j * f.nx + i;
      for (const m of [i + 1 < f.nx ? n + 1 : -1, j + 1 < f.ny ? n + f.nx : -1]) {
        if (m < 0) continue;
        const wt = near[n] && near[m] ? 1 : near[n] || near[m] ? 0.6 : 0.15;
        for (const c of [0, 1]) row([2 * (f.o + n) + c, wt, 2 * (f.o + m) + c, -wt], 0);
      }
      for (const c of [0, 1]) row([2 * (f.o + n) + c, 0.004 * G / 16], 0);
    }
  }
  const good = laid.links.filter(k => !k.odd), step = rough ? 8 : 2, L = 1.5 * Math.sqrt(step);
  for (const k of good) {
    const Xa = k.A.map(q => ap(P.get(k.a), q)), Xb = k.B.map(q => ap(P.get(k.b), q)), fa = info.get(k.a), fb = info.get(k.b);
    let turn = 0, tx = 0, ty = 0;
    if (!k.tree) { // the turn and the step of the grid that bring the two sides nearest
      const m = rigid(Xb, Xa, false);
      turn = Math.round(Math.atan2(m[1], m[0]) / T60);
      const c = Math.cos(turn * T60), s = Math.sin(turn * T60);
      let mx = 0, my = 0;
      Xa.forEach((p, i) => { mx += (p.x - c * Xb[i].x + s * Xb[i].y) / Xa.length; my += (p.y - s * Xb[i].x - c * Xb[i].y) / Xa.length; });
      const e = middle(w, h, mx, my);
      tx = e.cx; ty = e.cy;
    }
    const c = Math.cos(turn * T60), s = Math.sin(turn * T60);
    k.over = { turn: ((turn % 6) + 6) % 6, c, s, tx, ty };
    for (let i = 0; i < Xa.length; i += step) {
      const p = Xa[i], q = Xb[i], u = spot(fa, k.A[i]), v = spot(fb, k.B[i]), X = [], Y = [];
      for (let z = 0; z < 8; z += 2) {
        X.push(2 * u[z], u[z + 1] * L, 2 * v[z], -c * v[z + 1] * L, 2 * v[z] + 1, s * v[z + 1] * L);
        Y.push(2 * u[z] + 1, u[z + 1] * L, 2 * v[z], -s * v[z + 1] * L, 2 * v[z] + 1, -c * v[z + 1] * L);
      }
      row(X, (c * q.x - s * q.y + tx - p.x) * L);
      row(Y, (s * q.x + c * q.y + ty - p.y) * L);
    }
  }
  const x = solve(2 * N, Int32Array.from(I), Float64Array.from(C), Int32Array.from(end), Float64Array.from(want), rough ? 1e-4 : 1e-7, rough ? 150 : 600);

  const shift = (f, qx, qy, out) => {
    const u = Math.max(0, Math.min(f.nx - 1.001, (qx - f.x0) / G)), v = Math.max(0, Math.min(f.ny - 1.001, (qy - f.y0) / G));
    const i = u | 0, j = v | 0, a = u - i, b = v - j, n = 2 * (f.o + j * f.nx + i), m = n + 2 * f.nx, p = (1 - a) * (1 - b), q = a * (1 - b), r = (1 - a) * b, s = a * b;
    out.x = p * x[n] + q * x[n + 2] + r * x[m] + s * x[m + 2]; out.y = p * x[n + 1] + q * x[n + 3] + r * x[m + 1] + s * x[m + 3];
  };
  const pos = (id) => { const f = info.get(id), m = P.get(id), o = { x: 0, y: 0 }; return (qx, qy) => { shift(f, qx, qy, o); return { x: m[0] * qx + m[2] * qy + m[4] + o.x, y: m[1] * qx + m[3] * qy + m[5] + o.y }; }; };
  // the bend is slight, so guessing again a few times gets there
  const back = (id) => {
    const f = info.get(id), m = inverse(P.get(id)), o = { x: 0, y: 0 };
    return (px, py) => {
      let qx = m[0] * px + m[2] * py + m[4], qy = m[1] * px + m[3] * py + m[5];
      for (let z = 0; z < 12; z++) {
        shift(f, qx, qy, o);
        const u = px - o.x, v = py - o.y, X = m[0] * u + m[2] * v + m[4], Y = m[1] * u + m[3] * v + m[5], far = Math.abs(X - qx) + Math.abs(Y - qy);
        qx = X; qy = Y;
        if (far < (rough ? 0.3 : 0.03)) break;
      }
      return { x: qx, y: qy };
    };
  };
  // cells are numbered as they come up; those an edge cuts are joined, with the turn between them
  const cells = new Map(laid.ids.map(id => [id, new Map()])), up = [], off = [], rank = [];
  const nodeOf = (id, i, j) => {
    const m = cells.get(id), key = (i + 4096) * 8192 + j + 4096;
    let n = m.get(key);
    if (n === undefined) { n = up.length; up.push(n); off.push(0); rank.push(hash(hash(i, j), hashText(id))); m.set(key, n); }
    return n;
  };
  const rootOf = (n) => { let t = 0; while (up[n] !== n) { t += off[n]; n = up[n]; } return [n, t % 6]; }; // the cell's turn is its root's and t
  for (const k of good) {
    const { turn, c, s, tx, ty } = k.over, pa = k.a, pb = k.b, posB = pos(pb);
    for (let i = 0; i < k.A.length; i++) {
      const p = posB(k.B[i].x, k.B[i].y), b = middle(w, h, p.x, p.y), a = middle(w, h, c * b.cx - s * b.cy + tx, s * b.cx + c * b.cy + ty);
      const [ra, ta] = rootOf(nodeOf(pa, a.i, a.j)), [rb, tb] = rootOf(nodeOf(pb, b.i, b.j));
      if (ra === rb) continue;
      const t = ((tb + turn - ta) % 6 + 6) % 6; // ra's turn, from rb's
      if (rank[ra] > rank[rb]) { up[ra] = rb; off[ra] = t; } else { up[rb] = ra; off[rb] = (6 - t) % 6; }
    }
  }
  return { w, h, k0, pos, back, nodeOf, rootOf, rank };
}
// the hexagon a spot of the plane is in
function middle(w, h, x, y) {
  const j0 = Math.round(y / h);
  let best = null, bd = Infinity;
  for (let j = j0 - 1; j <= j0 + 1; j++) {
    const i = Math.round(x / w - j / 2), cx = (i + j / 2) * w, cy = j * h, d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
    if (d < bd) { bd = d; best = { i, j, cx, cy }; }
  }
  return best;
}
// least squares, by conjugate gradients
function solve(D, I, C, end, want, close, most) {
  const x = new Float64Array(D), r = new Float64Array(D), Ad = new Float64Array(D), pre = new Float64Array(D), n = want.length;
  for (let i = 0; i < I.length; i++) pre[I[i]] += C[i] * C[i];
  for (let k = 0; k < n; k++) if (want[k]) for (let i = end[k]; i < end[k + 1]; i++) r[I[i]] += C[i] * want[k];
  const d = new Float64Array(D);
  let rr = 0;
  for (let i = 0; i < D; i++) { d[i] = r[i] / pre[i]; rr += r[i] * d[i]; }
  const stop = rr * close;
  for (let it = 0; it < most && rr > stop; it++) {
    Ad.fill(0);
    for (let k = 0; k < n; k++) {
      let s = 0;
      for (let i = end[k]; i < end[k + 1]; i++) s += C[i] * d[I[i]];
      if (s) for (let i = end[k]; i < end[k + 1]; i++) Ad[I[i]] += C[i] * s;
    }
    let dA = 0;
    for (let i = 0; i < D; i++) dA += d[i] * Ad[i];
    const al = rr / dA;
    let nr = 0;
    for (let i = 0; i < D; i++) { x[i] += al * d[i]; r[i] -= al * Ad[i]; nr += r[i] * r[i] / pre[i]; }
    const be = nr / rr;
    rr = nr;
    for (let i = 0; i < D; i++) d[i] = r[i] / pre[i] + be * d[i];
  }
  return x;
}
// every cell showing on a panel: on(i, j, cx, cy), once each
function cellsOn(laid, B, id, on) {
  const { r, outline } = laid.panels.get(id), n = laid.ids.indexOf(id) + 1, pos = B.pos(id), seen = new Set();
  const step = Math.max(2, Math.min(24, B.w / B.k0 / 5));
  const at = (x, y) => {
    const p = pos(x, y), e = middle(B.w, B.h, p.x, p.y), key = (e.i + 4096) * 8192 + e.j + 4096;
    if (!seen.has(key)) { seen.add(key); on(e); }
  };
  for (let y = Math.max(0, r.y); y < Math.min(SIZE, r.y + r.h); y += step) for (let x = Math.max(0, r.x), o = (y | 0) * SIZE; x < Math.min(SIZE, r.x + r.w); x += step) if (laid.over[o + (x | 0)] === n) at(x, y);
  const rim = growOutline(outline, 2); // the slivers along the edge
  rim.forEach((a, i) => { const b = rim[(i + 1) % rim.length], l = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2)); for (let z = 0; z < l; z++) at(a.x + (b.x - a.x) * z / l, a.y + (b.y - a.y) * z / l); });
}

// ---------- the three sorts of pattern ----------
// Cells joined into small groups, with a line round each group.
// → id → { lines: [x0, y0, x1, y1, …], wide }
const NEAR = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
function fitCells(laid, P, kind, rough) {
  const B = bend(laid, P, kind.width, rough), next = new Map(), out = new Map();
  const cells = new Map(laid.ids.map(id => {
    const list = [];
    cellsOn(laid, B, id, (e) => {
      list.push(e);
      const n = B.rootOf(B.nodeOf(id, e.i, e.j))[0];
      if (!next.has(n)) next.set(n, new Set());
      for (const [a, b] of NEAR) next.get(n).add(B.rootOf(B.nodeOf(id, e.i + a, e.j + b))[0]);
    });
    return [id, list];
  }));
  // each cell asks a neighbour to join, in an order of their own: so a change at one end of the car leaves the other as it was
  const group = new Map(), size = new Map(), of = (n) => { while (group.has(n)) n = group.get(n); return n; };
  const asks = [];
  for (const [n, set] of next) {
    const list = [...set].filter(o => next.has(o));
    if (!list.length) continue;
    for (let z = 0; z < (hash(B.rank[n], 9) % 100 < 15 ? 2 : 1); z++) asks.push([hash(B.rank[n], z), n, list[hash(B.rank[n], 5 + z) % list.length]]);
  }
  for (const [, n, o] of asks.sort((a, b) => a[0] - b[0])) {
    const a = of(n), b = of(o), sum = (size.get(a) || 1) + (size.get(b) || 1);
    if (a === b || sum > 7) continue;
    group.set(b, a); size.set(a, sum);
  }
  const R = kind.width / Math.sqrt(3), corner = NEAR.map((_, d) => [R * Math.cos((d - 0.5) * T60), R * Math.sin((d - 0.5) * T60)]);
  for (const id of laid.ids) {
    const back = B.back(id), lines = [], have = new Set(cells.get(id).map(e => (e.i + 4096) * 8192 + e.j + 4096));
    for (const e of cells.get(id)) {
      const me = of(B.rootOf(B.nodeOf(id, e.i, e.j))[0]);
      for (let d = 0; d < 6; d++) {
        const i = e.i + NEAR[d][0], j = e.j + NEAR[d][1];
        if (d > 2 && have.has((i + 4096) * 8192 + j + 4096)) continue; // that one draws it
        if (of(B.rootOf(B.nodeOf(id, i, j))[0]) === me) continue;
        const a = corner[d], b = corner[(d + 1) % 6], p = back(e.cx + a[0], e.cy + a[1]), q = back(e.cx + b[0], e.cy + b[1]);
        lines.push(p.x, p.y, q.x, q.y);
      }
    }
    out.set(id, { lines, wide: kind.line / B.k0 });
  }
  return out;
}
// Six-sided tiles whose sides all fit each other, any of them at any turn.
// → id → { polys: [[x, y, x, y, …], …] }
function fitTiles(laid, P, kind, art, rough) {
  const B = bend(laid, P, art.width, rough), out = new Map();
  for (const id of laid.ids) {
    const back = B.back(id), polys = [];
    cellsOn(laid, B, id, (e) => {
      const [root, off] = B.rootOf(B.nodeOf(id, e.i, e.j)), z = hash(B.rank[root], 1), t = (hash(z, 2) + off) % 6 * T60, c = Math.cos(t), s = Math.sin(t);
      for (const poly of art.tiles[z % art.tiles.length]) {
        const o = new Array(poly.length);
        for (let i = 0; i < poly.length; i += 2) { const q = back(e.cx + c * poly[i] - s * poly[i + 1], e.cy + s * poly[i] + c * poly[i + 1]); o[i] = q.x; o[i + 1] = q.y; }
        polys.push(o);
      }
    });
    out.set(id, { polys });
  }
  return out;
}
// Whole shapes, never bent. → id → { shapes: [{ n (which shape of the art), m }] }
function fitLoose(laid, P, kind, art) {
  const out = new Map(laid.ids.map(id => [id, { shapes: [] }])), num = new Map(laid.ids.map((id, i) => [id, i + 1]));
  // which panel's own shapes are there, two pixels to a spot: with the room round
  // them, and without. PAD spots spare on every side, so nothing below has to ask where the sheet ends
  const { over } = laid, PAD = 16, WIDE = SIZE / 2 + 2 * PAD, full = new Uint8Array(WIDE * WIDE), solid = new Uint8Array(WIDE * WIDE);
  const k0 = Math.hypot(P.get(laid.ids[0])[0], P.get(laid.ids[0])[1]), gap = Math.max(1, Math.min(PAD, Math.round(kind.gap / k0 / 2))), near = Math.max(6.3, (2.6 / k0) ** 2);
  const round = [];
  for (let y = -gap; y <= gap; y++) for (let x = -gap; x <= gap; x++) if (x * x + y * y <= gap * gap) round.push(y * WIDE + x);
  const edges = new Map(laid.ids.map(id => [id, laid.links.flatMap(k => (k.a === id ? [{ to: k.b, S: k.A, D: k.B, box: k.boxA, flip: k.flip }] : k.b === id ? [{ to: k.a, S: k.B, D: k.A, box: k.boxB, flip: k.flip }] : []))]));
  const lie = (u, dots) => { // where a shape's dots fall, and which of them are on the panel
    const { m, id } = u, n = num.get(id), all = u.all = new Float64Array(dots.length), on = u.on = [];
    for (let i = 0; i < dots.length; i += 2) {
      const x = all[i] = m[0] * dots[i] + m[2] * dots[i + 1] + m[4], y = all[i + 1] = m[1] * dots[i] + m[3] * dots[i + 1] + m[5];
      if (x >= 0 && y >= 0 && x < SIZE && y < SIZE && over[(y | 0) * SIZE + (x | 0)] === n) on.push(((y >> 1) + PAD) * WIDE + (x >> 1) + PAD);
    }
  };
  laid.ids.forEach((id, own) => {
    const { r } = laid.panels.get(id), I = inverse(P.get(id)), T = art.size;
    const cs = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => ap(P.get(id), { x: r.x + u * r.w, y: r.y + v * r.h })), X = cs.map(q => q.x), Y = cs.map(q => q.y);
    for (let i = Math.floor(Math.min(...X) / T) - 1; i <= Math.max(...X) / T + 1; i++) for (let j = Math.floor(Math.min(...Y) / T) - 1; j <= Math.max(...Y) / T + 1; j++) art.shapes.forEach((s, n) => {
      const c = ap(I, { x: i * T + s.x, y: j * T + s.y }), R = s.r / k0;
      if (c.x < r.x - R || c.y < r.y - R || c.x > r.x + r.w + R || c.y > r.y + r.h + R) return;
      const where = [{ id, m: [I[0], I[1], I[2], I[3], c.x, c.y] }], hit = new Set([id]);
      for (let z = 0; z < where.length && z < 6; z++) { // the panel it is on, and each it reaches over an edge
        const u = where[z];
        lie(u, s.dots);
        if (!u.on.length) { if (!z) return; continue; }
        for (const o of u.on) if ((full[o] && full[o] !== own + 1) || (z && solid[o])) return; // no room: something from another panel is there, or something of this one's that came another way
        if (u.on.length * 2 === s.dots.length) continue;
        for (const k of edges.get(u.id)) {
          const [x0, y0, x1, y1] = k.box, reach = R + 4;
          if (hit.has(k.to) || u.m[4] < x0 - reach || u.m[5] < y0 - reach || u.m[4] > x1 + reach || u.m[5] > y1 + reach) continue;
          let from = -1, to = -1;
          for (let e = 0; e < k.S.length; e++) {
            const { x, y } = k.S[e], dx = x - u.m[4], dy = y - u.m[5];
            if (dx * dx + dy * dy > reach * reach) continue;
            for (let a = 0; a < u.all.length; a += 2) { const p = u.all[a] - x, q = u.all[a + 1] - y; if (p * p + q * q < near) { if (from < 0) from = e; to = e; break; } }
          }
          if (from < 0) continue;
          hit.add(k.to);
          const lo = Math.max(0, from - 5), hi = Math.min(k.S.length - 1, to + 5);
          where.push({ id: k.to, m: mul(rigid(k.S.slice(lo, hi + 1), k.D.slice(lo, hi + 1), k.flip), u.m) });
        }
      }
      for (const u of where) {
        if (!u.on || !u.on.length) continue;
        out.get(u.id).shapes.push({ n, m: u.m });
        for (const o of u.on) {
          for (let k = 0; k < round.length; k++) if (!full[o + round[k]]) full[o + round[k]] = own + 1;
          solid[o] = solid[o - 1] = solid[o + 1] = solid[o - WIDE] = solid[o + WIDE] = 1;
        }
      }
    });
  });
  return out;
}
export function fitPattern(laid, kind, art, at, rough = false) {
  if (!laid.ids.length) return new Map();
  const P = placedAt(laid, at);
  return kind.sort === 'cells' ? fitCells(laid, P, kind, rough) : kind.sort === 'tiles' ? fitTiles(laid, P, kind, art, rough) : fitLoose(laid, P, kind, art);
}

// ---------- reading the drawings ----------
// A drawing of loose shapes: an SVG that repeats every `size`, one <path> to a
// whole shape, each path straight lines only (M, l and z, as the files in
// patterns/ are written). → { size, shapes: [{ x, y, r, polys, dots }] }, polys
// and dots about the shape's own middle; dots: spots all over it, 3 apart.
export function readShapes(text) {
  const size = Number((/width="(\d+)"/.exec(text) || [])[1]), shapes = [];
  for (const [, d] of text.matchAll(/ d="([^"]*)"/g)) {
    const polys = [];
    for (const piece of d.match(/M[^Mz]*/g) || []) {
      const n = (piece.match(/-?\d*\.?\d+/g) || []).map(Number), pts = [{ x: n[0], y: n[1] }];
      for (let i = 2; i + 1 < n.length; i += 2) pts.push({ x: pts[pts.length - 1].x + n[i], y: pts[pts.length - 1].y + n[i + 1] });
      if (pts.length >= 3) polys.push(pts);
    }
    if (!polys.length) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of polys) for (const q of p) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
    const x = (x0 + x1) / 2, y = (y0 + y1) / 2, dots = [];
    rowsOf(polys, y0 + 0.5, y1, 3, (v, a, b) => { for (let u = Math.min(a + 0.5, (a + b) / 2); u < b; u += 3) dots.push(u - x, v - y); });
    if (!dots.length) dots.push(polys[0][0].x - x, polys[0][0].y - y);
    shapes.push({ x, y, r: Math.hypot(x1 - x0, y1 - y0) / 2, polys: polys.map(p => p.map(q => ({ x: q.x - x, y: q.y - y }))), dots });
  }
  if (!size || !shapes.length) throw new Error('no shapes in that drawing');
  return { size, shapes };
}
