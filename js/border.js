// The border round a sticker (doc.border), with one finish for all of it: one line round everything on it,
// following its outer edge, and a second one outside that if it is wanted.
// Pure: how solid each pixel of the artwork is goes in, how solid each pixel of
// the borders is comes out. next/app.js makes the first and paints the second.

import { contours, simplify } from './trace.js';

export const BORDER_MAX = 60, GAP_MAX = 150;
const START = { on: false, width: 12, color: '#ffffff', sharp: false, fill: true, gap: 24, second: { on: false, width: 4, color: '#000000' } };

// doc.border with whatever is missing or broken put right, or null when there is none
export function cleanBorder(b) {
  if (!b || typeof b !== 'object') return null;
  const n = (v, most, or) => (Number.isFinite(v) ? Math.max(1, Math.min(most, Math.round(v))) : or);
  const c = (v, or) => (/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : or), s = b.second || {};
  return { on: !!b.on, width: n(b.width, BORDER_MAX, START.width), color: c(b.color, START.color), sharp: !!b.sharp,
    fill: b.fill !== false, gap: n(b.gap, GAP_MAX, START.gap),
    second: { on: !!s.on, width: n(s.width, BORDER_MAX, START.second.width), color: c(s.color, START.second.color) },
    material: typeof b.material === 'string' && b.material ? b.material : 'gloss', matParams: b.matParams && typeof b.matParams === 'object' ? { ...b.matParams } : null };
}
export const newBorder = () => cleanBorder(START);
// the colours it paints, the inner one first
export const borderColours = (doc) => { const b = doc.clear && doc.border; return !b || !b.on ? [] : b.second.on ? [b.color, b.second.color] : [b.color]; };

// a sharp corner's point goes on for up to this many widths
export const POINT = 4;
const narrow = (b) => (b.fill ? Math.max(b.gap / 2, b.second.on ? b.width + b.second.width : 0) : 0); // half the widest gap that is filled. With two borders, never less than both could not lie side by side in: the outer one would run together there
// how far from the artwork anything here reaches: the room to leave round it
export const borderRoom = (b) => Math.ceil(Math.max(narrow(b), (b.width + (b.second.on ? b.second.width : 0)) * (b.sharp ? POINT : 1))) + 3;

const FAINT = 0.1; // less solid than this is not there

// Everything solid made r pixels bigger all round: each pixel by how far it is
// from the nearest solid one (Felzenszwalb & Huttenlocher's way, nothing further
// than r looked at). One on a soft edge counts from only as far in as it is solid.
function grow(a, w, h, r) {
  const FAR = 1e9, reach = r + 2, up = new Float32Array(w * h).fill(FAR), from = new Int32Array(w * h), out = new Float32Array(w * h);
  // straight up and down first: how far the nearest one in the same column is
  for (const [y0, step] of [[0, 1], [h - 1, -1]]) for (let y = y0; y >= 0 && y < h; y += step) for (let x = 0, i = y * w; x < w; x++, i++) {
    if (step === 1 && a[i] > FAINT) { up[i] = 1 - a[i]; from[i] = i; }
    if (y === y0) continue;
    const j = i - step * w, d = up[j] + 1;
    if (d < up[i] && d <= reach) { up[i] = d; from[i] = from[j]; }
  }
  // then along each row, of those the nearest
  const f = new Float64Array(w), v = new Int32Array(w), z = new Float64Array(w + 1);
  for (let y = 0; y < h; y++) {
    const at = y * w;
    let k = -1;
    for (let q = 0; q < w; q++) {
      const d = up[at + q];
      if (d === FAR || (!d && q && q < w - 1 && !up[at + q - 1] && !up[at + q + 1])) continue; // (one between two solid ones is never the nearest)
      f[q] = d * d;
      let s = -Infinity;
      while (k >= 0 && (s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * (q - v[k]))) <= z[k]) k--;
      v[++k] = q; z[k] = k ? s : -Infinity;
    }
    if (k < 0) continue;
    z[k + 1] = Infinity;
    for (let q = 0, j = 0; q < w; q++) {
      while (z[j + 1] < q) j++;
      if (!up[at + q]) { out[at + q] = 1; continue; }
      const n = from[at + v[j]], s = 1 - a[n], dx = q - v[j], dy = y - (n / w | 0);
      out[at + q] = Math.max(0, Math.min(1, r + 1 - s - Math.sqrt(dx * dx + dy * dy)));
    }
  }
  return out;
}
// …with every gap up to 2r wide filled, and nothing else changed: grown, then taken back in
function close(a, w, h, r) {
  const g = grow(a, w, h, r);
  for (let i = 0; i < g.length; i++) g[i] = 1 - g[i];
  const back = grow(g, w, h, r);
  for (let i = 0; i < back.length; i++) back[i] = Math.max(a[i], 1 - 2 * back[i]); // (twice: the way out and back leaves a trace beside every corner, which would show as a bump on the line)
  return back;
}
// Whatever is shut in is filled, in place: all that cannot be reached from the edge of the picture.
export function fillHoles(a, w, h) {
  const out = new Uint8Array(w * h), todo = [];
  const seed = (i) => { if (!out[i] && a[i] < 0.5) { out[i] = 1; todo.push(i); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (todo.length) {
    const i = todo.pop(), x = i % w;
    if (x) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (i >= w) seed(i - w);
    if (i < (h - 1) * w) seed(i + w);
  }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    if (a[i] >= 1 || out[i]) continue;
    let edge = false; // the outer edge itself stays soft
    for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1) && !edge; v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) if (out[v * w + u]) { edge = true; break; }
    if (!edge) a[i] = 1;
  }
  return a;
}

// A line followed between pixels cuts each square corner half a pixel across,
// which a pointed line round it would make a wide flat of: the two sides are
// run on until they meet.
export function squareCorners(loop) {
  const q = simplify(loop, 0.3), n = q.length, out = [];
  if (n < 4) return q;
  const len = (i) => Math.hypot(q[(i + 1) % n].x - q[i % n].x, q[(i + 1) % n].y - q[i % n].y);
  for (let i = 0; i < n; i++) {
    const a = q[(i + n - 1) % n], b = q[i], c = q[(i + 1) % n], d = q[(i + 2) % n];
    if (len(i) < 1.6 && len(i + n - 1) > 3 && len(i + 1) > 3 && i < n - 1) {
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - d.x, vy = c.y - d.y, k = ux * vy - uy * vx;
      const t = k && ((c.x - b.x) * vy - (c.y - b.y) * vx) / k;
      if (t > 0 && Math.hypot(ux, uy) * t < 2.5) { out.push({ x: b.x + ux * t, y: b.y + uy * t }); i++; continue; }
    }
    out.push(b);
  }
  return out;
}

// a: how solid each pixel of the artwork is (0 to 1), w × h, with borderRoom left round it.
// k: how many of these pixels to one of the sticker's (under 1 for a quick look).
// stroke(loops, r): for sharp corners, the inside of these closed lines with a pointed line r wide outside it, as another such list.
// → [inner, outer or null], each as solid as it is, the outer one going on under the inner
export function borderMasks(a, w, h, b, k = 1, stroke = null) {
  let body = b.fill ? fillHoles(close(a, w, h, narrow(b) * k), w, h) : a;
  const lines = () => {
    const loops = b.sharp && stroke ? contours(body, w, h).map(squareCorners).filter((q) => q.length >= 3) : null;
    const out = (from, r, all) => {
      if (!loops) return grow(from, w, h, r * k);
      const m = stroke(loops, all * k);
      for (let i = 0; i < m.length; i++) if (from[i] > m[i]) m[i] = from[i];
      return m;
    };
    const inner = out(body, b.width, b.width);
    if (b.fill) fillHoles(inner, w, h);
    return [inner, b.second.on ? out(inner, b.second.width, b.width + b.second.width) : null];
  };
  let [inner, outer] = lines();
  // The outer line can close off a bay the inner one leaves open (between two
  // letters' feet), which would fill with the outer colour. It is made part of the backing instead.
  if (outer && b.fill) for (let n = 0; n < 4; n++) {
    const whole = fillHoles(outer.slice(), w, h);
    let any = false;
    for (let i = 0; i < whole.length; i++) { whole[i] = outer[i] < 0.5 && whole[i] > 0.5 ? 1 : 0; if (whole[i]) any = true; }
    if (!any) break;
    const bay = grow(whole, w, h, (b.width + b.second.width) * k + 1);
    for (let i = 0; i < bay.length; i++) if (body[i] > bay[i]) bay[i] = body[i];
    body = fillHoles(close(bay, w, h, narrow(b) * k), w, h);
    [inner, outer] = lines();
  }
  if (outer && b.fill) fillHoles(outer, w, h);
  return [inner, outer];
}
