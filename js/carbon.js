// Carbon: a weave laid over a finish, as Sparkle is. The strands that run one
// way get slightly different numbers in the spec map from those that run the
// other way, so they catch the light one after the other. iRacing has nothing
// in the spec map for which way a strand runs; this stands in for it.
// Every panel is a piece of its own: the weave follows how the panels meet on
// the car, turned a little by a different amount on each, and twins are mirror
// images. With Weave across panels on, it is not turned: it runs on over linked
// edges as well as it can without being bent.
// No canvas here, so it runs under node --test.

import { laidOut } from './patterns.js';
import { placedAt } from './patternfit.js';
import { guessMirrorKind, MIRROR_KINDS } from './regions.js';

const SIZE = 2048;
export const WEAVES = ['twill', 'forged']; // as they are saved: by their place here

// ---------- one tile of it ----------
// Whatever the weave, a square that repeats: v, which strand is on top there
// (0 or 255; a forged chip has one of four steps), and e, how near the strand
// is to where it dips under the next (255: at its very end).
// ponytail: strands go up in half pixels, so the tile repeats exactly
let last = {}; // weave → the last tile made: { size, tile }
function tileOf(weave, size) {
  if (last[weave] && last[weave].size === size) return last[weave].tile;
  const tile = weave === 1 ? forged(size) : twill(size);
  last[weave] = { size, tile };
  return tile;
}
// two over, two under, each strand one along from the last: the diagonal steps
function twill(s) {
  const fine = 4, N = 4 * s * fine, v = new Uint8Array(N * N), e = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const X = (x + 0.5) / fine / s, Y = (y + 0.5) / fine / s, i = Math.floor(X), j = Math.floor(Y), t = (i + j) % 4;
    const along = t < 2 ? (t + Y - j) / 2 : (t - 2 + X - i) / 2; // how far along the stretch on top
    v[y * N + x] = t < 2 ? 255 : 0;
    e[y * N + x] = Math.round(255 * (2 * along - 1) ** 2);
  }
  return { N, fine, v, e };
}
// forged carbon: short chips pressed flat, lying every way. The same every time.
function forged(s) {
  const fine = 2, N = 1024 * fine, v = new Uint8Array(N * N), S = s * fine;
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let n = Math.ceil(N * N / (S * S * 5)); n > 0; n--) {
    const cx = rand() * N, cy = rand() * N, a = rand() * Math.PI, L = S * (1.5 + rand() * 2.5), B = S * (0.6 + rand() * 0.9), step = Math.floor(rand() * 4) * 85;
    const c = Math.cos(a), q = Math.sin(a), w = Math.ceil(Math.abs(L * c) + Math.abs(B * q)), h = Math.ceil(Math.abs(L * q) + Math.abs(B * c));
    for (let y = Math.floor(cy) - h; y <= cy + h; y++) for (let x = Math.floor(cx) - w; x <= cx + w; x++) {
      const dx = x - cx, dy = y - cy;
      if (Math.abs(dx * c + dy * q) < L && Math.abs(dy * c - dx * q) < B) v[((y + N) % N) * N + (x + N) % N] = step; // over the side: in at the other
    }
  }
  return { N, fine, v, e: null };
}

// ---------- the tile over the sheet ----------
// The panel each pixel is on (its number, from 1), a few pixels past the
// outlines too, as paint goes a little over them
const spread = new WeakMap(); // laid → that
function nearest(laid) {
  if (spread.has(laid)) return spread.get(laid);
  const on = laid.over.slice(), REACH = 4;
  for (const [step, line] of [[1, SIZE], [SIZE, 1]]) for (let l = 0; l < SIZE; l++) for (const back of [false, true]) {
    let n = 0, left = 0;
    for (let i = 0; i < SIZE; i++) {
      const q = l * line + (back ? SIZE - 1 - i : i) * step;
      if (on[q]) { n = on[q]; left = REACH; } else if (left > 0) { on[q] = n; left--; }
    }
  }
  spread.set(laid, on);
  return on;
}
// How the weave lies on each panel: id → a matrix from the sheet to the weave.
// Each is turned 5 to 15 degrees one way or the other about its middle, by the
// amount least like its neighbours' (the same every time). A twin is the
// mirror image of the other side.
const TURNS = [-15, -11, -7, 7, 11, 15];
export function carbonPlaces(laid) {
  const at = placedAt(laid, { size: 100, turn: 0, dx: 0, dy: 0 }), turns = new Map(), out = new Map();
  for (const id of laid.ids) {
    if (out.has(id)) continue;
    const { r } = laid.panels.get(id), cx = r.x + r.w / 2, cy = r.y + r.h / 2, m = at.get(id);
    const near = laid.links.filter(k => k.a === id || k.b === id).map(k => turns.get(k.a === id ? k.b : k.a)).filter(t => t !== undefined);
    const apart = (t) => Math.min(99, ...near.map(n => Math.abs(n - t)));
    let first = 0; for (const c of id) first = (first * 31 + c.charCodeAt(0)) % 9973;
    const turn = TURNS.map((_, i) => TURNS[(first + i) % TURNS.length]).reduce((a, b) => (apart(b) > apart(a) ? b : a));
    const c = Math.cos(turn * Math.PI / 180), s = Math.sin(turn * Math.PI / 180);
    const own = after(m, [c, s, -s, c, cx - (c * cx - s * cy), cy - (s * cx + c * cy)]);
    turns.set(id, turn); out.set(id, own);
    const twin = r.mirror !== id && laid.panels.get(r.mirror);
    if (!twin || out.has(r.mirror)) continue;
    const t = twin.r, kind = MIRROR_KINDS.includes(r.mirrorKind) ? r.mirrorKind : guessMirrorKind(r, t);
    const fx = kind === 'flip' || kind === 'rot180' ? -1 : 1, fy = kind === 'flipV' || kind === 'rot180' ? -1 : 1;
    turns.set(r.mirror, fx * fy * turn);
    out.set(r.mirror, after(own, [fx, 0, 0, fy, cx - fx * (t.x + t.w / 2), cy - fy * (t.y + t.h / 2)]));
  }
  return out;
}
const after = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]; // n first, then m
const acrossPanels = (p) => p.across === 1 && p.weave !== 1; // forged lies every way as it is: it has no such choice
// The weave in a box of the sheet → { v, e }, a value a pixel. laid: the car's
// panels side by side (see patternfit.js layPanels), or null: straight across.
export function weaveIn(p, x0, y0, w, h, laid = null) {
  const { N, fine, v, e } = tileOf(p.weave === 1 ? 1 : 0, Math.max(1, Math.round(p.scale * 2) / 2)), V = new Uint8Array(w * h), E = new Uint8Array(w * h);
  const on = laid && nearest(laid), flat = [1, 0, 0, 1, 0, 0], at = laid && (acrossPanels(p) ? placedAt(laid, { size: 100, turn: 0, dx: 0, dy: 0 }) : carbonPlaces(laid)), ms = laid ? [flat, ...laid.ids.map(id => at.get(id))] : [flat];
  const wrap = (u) => { u %= N; return u < 0 ? u + N : u; };
  const a = new Uint16Array(w), b = new Uint16Array(w); // a row's four spots a pixel, added up: a turned strand has a soft edge
  for (let y = 0; y < h; y++) {
    a.fill(0); b.fill(0);
    for (let x = 0; x < w;) { // as far as the row stays on one panel, the tile is walked in even steps
      const q = (y0 + y) * SIZE + x0, n = on ? on[q + x] : 0, m = ms[n], from = x;
      if (on) while (x < w && on[q + x] === n) x++; else x = w;
      const du = m[0] * fine, dv = m[1] * fine;
      for (let k = 0; k < 4; k++) {
        const X = x0 + from + 0.25 + (k & 1) * 0.5, Y = y0 + y + 0.25 + (k >> 1) * 0.5;
        let u = wrap((m[0] * X + m[2] * Y + m[4]) * fine), t = wrap((m[1] * X + m[3] * Y + m[5]) * fine);
        for (let i = from; i < x; i++) {
          const o = (t | 0) * N + (u | 0);
          a[i] += v[o]; if (e) b[i] += e[o];
          u += du; if (u >= N) u -= N; else if (u < 0) u += N;
          t += dv; if (t >= N) t -= N; else if (t < 0) t += N;
        }
      }
    }
    for (let i = 0, o = y * w; i < w; i++, o++) { V[o] = a[i] >> 2; E[o] = b[i] >> 2; }
  }
  return { v: V, e: E };
}
// the whole sheet's, kept: a livery can have a few on it
const sheets = new Map(); // key → { v, e }
export function weaveOver(p, map) {
  const ids = map ? map.regions.filter(r => r.points && !r.kind).map(r => r.id).slice(0, 255) : [];
  const { laid, n } = ids.length ? laidOut(map, ids) : { laid: null, n: 0 }, key = `${p.weave}|${p.scale}|${acrossPanels(p)}|${n}`, had = sheets.get(key);
  if (had) { sheets.delete(key); sheets.set(key, had); return had; }
  if (sheets.size > 2) sheets.delete(sheets.keys().next().value); // 8 MB each
  const made = weaveIn(p, 0, 0, SIZE, SIZE, laid);
  sheets.set(key, made);
  return made;
}

// ---------- what it does ----------
// A finish's three numbers with the weave over them, for a pixel of strand v
// and dip d (0 to 255 both) → through set(metallic, roughness).
// The strands on top are pushed toward whichever end there is room for: a
// finish that is all metal or all rough already would show nothing otherwise.
export function carbonSpec(p) {
  const c = Math.max(0, Math.min(100, p.contrast)) / 100, met = (p.met > 128 ? -178 : 178) * c, rough = (p.rough > 128 ? -1 : 1) * c, dull = Math.min(1, c * 1.5) * 0.7;
  const clamp = (n) => Math.max(0, Math.min(255, n));
  return (v, d, set) => { v /= 255; d /= 255; set(clamp((p.met + met * v) * (1 - dull * d)), clamp(p.rough + rough * (107 * v + 153 * d))); };
}
// Show in paint: how much white (above 0) or black (below) goes over the paint
// there, 0 to 1. amount: 0 to 1.
export const carbonTone = (v, d, amount) => { const t = 0.12 - v / 255 * 0.3 - d / 255 * 0.35; return t * amount; };
