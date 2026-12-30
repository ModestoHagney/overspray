// Photoshop's layer effects ("Blending Options"), drawn as Photoshop draws them
// into the pictures an imported PSD comes in as: Colour, Gradient and Pattern
// Overlay, Outer Glow, Drop Shadow and Stroke, on a layer or on a whole group. How the
// overlays and the glow are worked out was measured on a livery's own flattened picture:
// within a step or two of 255. (No file with a shadow or a stroke was at hand to measure:
// the shadow is the glow's sums at half its strength, cast from the shape without its
// stroke; a stroke is every spot within its width of the shape's edge.)
// The first half has no canvas in it.

// ---------- the file itself ----------
// Two things the PSD reader (ag-psd) trips on are put right in the file's bytes
// before it reads them: a group's effects are in a block it does not know (lfxs,
// the same inside as a layer's lfx2), and a gradient set to the newer "Smooth"
// makes it drop all of that layer's effects. It also skips the patterns, so they
// are read here. → Map: pattern id → { w, h, rgba }
// ponytail: .psb files (over 30,000 px) are laid out differently and are left as they are
export function mendPsd(buf) {
  const b = new Uint8Array(buf), v = new DataView(buf), patterns = new Map();
  const key = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  const put = (o, s) => { for (let i = 0; i < 4; i++) b[o + i] = s.charCodeAt(i); };
  try {
    if (key(0) !== '8BPS' || v.getUint16(4) !== 1) return patterns;
    let o = 26;
    o += 4 + v.getUint32(o); // colour table
    o += 4 + v.getUint32(o); // resources
    const end = o + 4 + v.getUint32(o);
    o += 4;
    const layersEnd = o + 4 + v.getUint32(o);
    if (layersEnd > o + 4) {
      let n = Math.abs(v.getInt16(o + 4));
      for (o += 6; n--;) {
        o += 16;
        o += 2 + 6 * v.getUint16(o) + 12; // channels, then the blend
        const stop = o + 4 + v.getUint32(o);
        o += 4;
        o += 4 + v.getUint32(o); // mask
        o += 4 + v.getUint32(o); // blending ranges
        o += (b[o] + 4) & ~3;    // name
        while (o + 12 <= stop) {
          const k = key(o + 4), len = v.getUint32(o + 8);
          if (k === 'lfxs') put(o + 4, 'lfx2');
          if (k === 'lfxs' || k === 'lfx2' || k === 'lmfx') mendMethods(b, o + 12, o + 12 + len, key, put);
          o += 12 + len + (len & 1);
        }
        o = stop;
      }
    }
    o = layersEnd;
    o += 4 + v.getUint32(o); // the global mask
    while (o + 12 <= end) {
      const len = v.getUint32(o + 8);
      if (/^Pat[t23]$/.test(key(o + 4))) readPatterns(b, v, o + 12, o + 12 + len, patterns);
      o += 12 + ((len + 3) & ~3);
    }
  } catch { /* not laid out as expected: the reader makes of it what it can */ }
  return patterns;
}
const METHOD = [...'gradientInterpolationMethodType'].map(c => c.charCodeAt(0));
function mendMethods(b, from, to, key, put) {
  for (let i = from; i < to - METHOD.length - 8; i++) {
    if (b[i] !== METHOD[0] || !METHOD.every((c, k) => b[i + k] === c)) continue;
    const at = i + METHOD.length + 4; // its value: a length of 0, then four letters
    if (key(at) === 'Smoo') put(at, 'Perc');
  }
}
function readPatterns(b, v, o, to, out) {
  while (o + 4 < to) {
    const stop = o + 4 + v.getUint32(o);
    try {
      const mode = v.getUint32(o + 8);
      let p = o + 16;
      p += 4 + v.getUint32(p) * 2; // its name
      const id = String.fromCharCode(...b.subarray(p + 1, p + 1 + b[p]));
      p += 1 + b[p];
      if (mode === 1 || mode === 3) { // grey or RGB
        const top = v.getUint32(p + 8), left = v.getUint32(p + 12), h = v.getUint32(p + 16) - top, w = v.getUint32(p + 20) - left, most = v.getUint32(p + 24);
        p += 28;
        const planes = [];
        for (let i = 0; i < most + 2; i++) { // the colours, then its transparency
          if (!v.getUint32(p)) { p += 4; continue; }
          const len = v.getUint32(p + 4);
          if (len && v.getUint32(p + 8) === 8) planes.push({ alpha: i >= most, px: plane(b, v, p + 31, p + 8 + len, w, h, b[p + 30]) });
          p += 8 + len;
        }
        const col = planes.filter(q => !q.alpha), al = planes.find(q => q.alpha);
        if (w > 0 && h > 0 && col.length >= mode) {
          const rgba = new Uint8ClampedArray(w * h * 4);
          for (let i = 0; i < w * h; i++) {
            for (let c = 0; c < 3; c++) rgba[i * 4 + c] = col[mode === 3 ? c : 0].px[i];
            rgba[i * 4 + 3] = al ? al.px[i] : 255;
          }
          out.set(id, { w, h, rgba });
        }
      }
    } catch { /* that one is left out, and the import says so */ }
    o = stop + (-v.getUint32(o) & 3); // each is made up to a multiple of 4 bytes
  }
}
// one colour of a pattern: as it is, or packed (a count for each row, then runs)
function plane(b, v, o, to, w, h, packed) {
  if (!packed) return b.slice(o, o + w * h);
  const px = new Uint8Array(w * h);
  o += h * 2;
  for (let i = 0; i < px.length && o < to;) {
    const n = b[o++];
    if (n < 128) { for (let k = 0; k <= n; k++) px[i++] = b[o++]; } else if (n > 128) { px.fill(b[o++], i, i + 257 - n); i += 257 - n; }
  }
  return px;
}

// ---------- which effects ----------
const NAMES = { dropShadow: 'Drop Shadow', innerShadow: 'Inner Shadow', innerGlow: 'Inner Glow', bevel: 'Bevel', satin: 'Satin', stroke: 'Stroke', solidFill: 'Colour Overlay', gradientOverlay: 'Gradient Overlay', patternOverlay: 'Pattern Overlay', outerGlow: 'Outer Glow' };
// A layer's or a group's effects that are switched on. overlays: bottom first, as
// they are laid; glow; shadows and strokes, bottom first too; left: the names of those that
// cannot be drawn here; near: of those drawn without a curve they have (Contour).
// light: the file's own angle, for a shadow set to Use Global Light
export function effectsOn(fx, patterns, blendOf, light = null) {
  const out = { overlays: [], glow: null, shadows: [], strokes: [], left: [], near: [] };
  if (!fx || fx.disabled) return out;
  const on = (k) => [].concat(fx[k] || []).filter(e => e.enabled);
  for (const k of ['innerShadow', 'innerGlow', 'bevel', 'satin']) if (on(k).length) out.left.push(NAMES[k]);
  const paint = { // what a stroke or an overlay is filled with, or nothing when it cannot be drawn
    pattern: (e, id, phase = e.phase) => { const tile = patterns.get(id); return tile && { kind: 'pattern', tile, scale: e.scale ?? 1, angle: e.angle || 0, align: e.align !== false, phase: phase || { x: 0, y: 0 } }; },
    gradient: (e, g, type = 'linear') => { const ramp = SHAPES.has(type) && rampOf(g, e.reverse, e.interpolationMethod); return ramp && { kind: 'gradient', ramp, type, angle: e.angle || 0, scale: e.scale ?? 1, align: e.align !== false, offset: e.offset || { x: 0, y: 0 } }; },
    colour: (e) => { const c = rgbOf(e.color); return c && { kind: 'colour', css: css(c) }; },
  };
  const bent = (e) => !!(e.contour && (e.contour.curve || []).some(q => Math.abs(q.x - q.y) > 2)), near = (k, e) => { if (bent(e) && !out.near.includes(NAMES[k])) out.near.push(NAMES[k]); };
  const lay = (k, make) => { for (const e of on(k).reverse()) { const made = blendOf(e.blendMode) === undefined ? null : make(e); made ? out.overlays.push({ ...made, opacity: e.opacity ?? 1, blend: blendOf(e.blendMode) }) : out.left.push(NAMES[k]); } };
  lay('patternOverlay', (e) => e.pattern && paint.pattern(e, e.pattern.id));
  lay('gradientOverlay', (e) => paint.gradient(e, e.gradient, e.type));
  lay('solidFill', paint.colour);
  const g = on('outerGlow')[0];
  if (g) {
    const c = rgbOf(g.color) || (g.gradient && ((r) => r && r[0].c)(rampOf(g.gradient)));
    if (c) out.glow = { css: css(c), rgb: c, opacity: g.opacity ?? 1, size: g.size ? g.size.value : 0, spread: (g.choke ? g.choke.value : 0) / 100, range: g.range || 0.5, blend: blendOf(g.blendMode) || null };
    else out.left.push(NAMES.outerGlow);
    if (out.glow) near('outerGlow', g);
  }
  for (const e of on('dropShadow').reverse()) {
    const c = rgbOf(e.color), blend = blendOf(e.blendMode), size = e.size ? e.size.value : 0, far = e.distance ? e.distance.value : 0;
    const t = (e.useGlobalLight && light !== null ? light : e.angle || 0) * Math.PI / 180; // where the light comes from
    if (!c || blend === undefined) { out.left.push(NAMES.dropShadow); continue; }
    out.shadows.push({ rgb: c, opacity: e.opacity ?? 1, size, spread: (e.choke ? e.choke.value : 0) / 100, range: 1, dx: Math.round(-Math.cos(t) * far) + 0, dy: Math.round(Math.sin(t) * far) + 0, blend, ...(e.layerConceals === false ? { through: true } : {}) }); // through: it shows through a faded layer
    near('dropShadow', e);
  }
  for (const e of on('stroke').reverse()) {
    const blend = blendOf(e.blendMode), size = e.size ? e.size.value : 0, { gradient: g, pattern: p } = e;
    const made = e.fillType === 'gradient' ? g && paint.gradient(g, g, g.style) : e.fillType === 'pattern' ? p && paint.pattern(p, p.id) : paint.colour(e);
    if (!made || blend === undefined || !(size > 0)) { out.left.push(NAMES.stroke); continue; }
    out.strokes.push({ ...made, size, position: e.position || 'outside', opacity: e.opacity ?? 1, blend });
  }
  return out;
}
// what a Solid Colour, Gradient or Pattern fill layer is filled with, as an overlay is, or null: it cannot be drawn
export function fillOf(v, patterns) {
  const e = { ...v, enabled: true, blendMode: 'normal' };
  const fx = v.type === 'color' ? { solidFill: [e] } : v.type === 'pattern' ? { patternOverlay: [{ ...e, pattern: { id: v.id }, align: v.linked }] } : { gradientOverlay: [{ ...e, gradient: v, type: v.style }] };
  return effectsOn(fx, patterns, () => null).overlays[0] || null;
}
// A drawn path (a vector mask) as the steps that draw it, first to last: { op, paths }, each path
// [[x, y] where it starts, then [out, in, to] for each curve]. Neighbours that are simply added are
// one step: a hole is told by which way round it goes. all: it starts from the whole page.
export function pathSteps({ paths = [], fillStartsWithAllPixels = false }) {
  const steps = [];
  for (const { operation = 'combine', knots } of paths) {
    if (knots.length < 2) continue;
    const at = (k, i) => k.points.slice(i, i + 2), path = [at(knots[0], 2)];
    knots.forEach((k, i) => { const to = knots[(i + 1) % knots.length]; path.push([at(k, 4), at(to, 0), at(to, 2)]); });
    const last = steps[steps.length - 1];
    if (last && operation === 'combine' && last.op === 'combine') last.paths.push(path); else steps.push({ op: operation, paths: [path] });
  }
  return { steps, all: fillStartsWithAllPixels || (!!steps.length && steps[0].op === 'subtract') };
}
const SHAPES = new Set(['linear', 'radial', 'reflected', 'angle']);
const css = (c, a = 1) => `rgba(${c.map(v => Math.round(v)).join(',')},${a})`;
export function rgbOf(c) {
  if (!c) return null;
  if ('r' in c) return [c.r, c.g, c.b];
  if ('fr' in c) return [c.fr * 255, c.fg * 255, c.fb * 255];
  if ('h' in c) { // h from 0 to 1, and the rest (here and below) in per cent
    const f = (n) => { const k = (n + c.h * 6) % 6; return 2.55 * c.b * (1 - c.s / 100 * Math.max(0, Math.min(k, 4 - k, 1))); };
    return [f(5), f(3), f(1)];
  }
  if ('c' in c) return [c.c, c.m, c.y].map(v => 255 * (1 - v / 100) * (1 - c.k / 100));
  if ('k' in c) return Array(3).fill(255 - 2.55 * c.k);
  return null;
}

// ---------- gradients ----------
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const srgb = (l) => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
const lab = (c) => { // OKLab, which Photoshop's "Perceptual" mixes in
  const [r, g, b] = c.map(lin), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const unlab = ([L, A, B]) => {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(v => srgb(Math.max(0, Math.min(1, v))));
};
const same = (c) => c, WAYS = { classic: [same, same], linear: [(c) => c.map(lin), (c) => c.map(srgb)], perceptual: [lab, unlab] };
// → [{ at: 0..1, c: [r, g, b], a: 0..1 }], close enough together to be joined by straight lines, or null
export function rampOf(g, reverse = false, method = 'classic') {
  if (!g || g.type !== 'solid' || !(g.colorStops || []).length) return null;
  const cs = g.colorStops.map(s => ({ at: s.location, mid: s.midpoint ?? 0.5, v: rgbOf(s.color) })), as = (g.opacityStops || []).map(s => ({ at: s.location, mid: s.midpoint ?? 0.5, v: [s.opacity] }));
  if (cs.some(s => !s.v)) return null;
  const [to, from] = WAYS[method] || WAYS.classic, ease = 0.5 * (g.smoothness ?? 1);
  const mixed = (stops, t, into, back) => {
    if (t <= stops[0].at) return stops[0].v;
    const i = stops.findIndex(s => s.at >= t);
    if (i === -1) return stops[stops.length - 1].v;
    const p = stops[i - 1], q = stops[i], m = Math.max(0.01, Math.min(0.99, q.mid));
    let u = (t - p.at) / (q.at - p.at || 1);
    u = u < m ? u / m / 2 : 0.5 + (u - m) / (1 - m) / 2;
    u += ease * (u * u * (3 - 2 * u) - u); // its "Smoothness"
    const a = into(p.v), b = into(q.v);
    return back(a.map((x, k) => x + (b[k] - x) * u));
  };
  const at = new Set([...cs, ...as].map(s => s.at));
  for (let i = 0; i <= 96; i++) at.add(i / 96);
  const ramp = [...at].sort((a, b) => a - b).map(t => ({ at: t, c: mixed(cs, t, to, from), a: as.length ? mixed(as, t, same, same)[0] : 1 }));
  return reverse ? ramp.reverse().map(s => ({ ...s, at: 1 - s.at })) : ramp;
}
// where a gradient runs in a box: its middle, and from there to its end
export function runOf({ angle, scale, offset }, box) {
  const t = angle * Math.PI / 180, half = (Math.abs(box.w * Math.cos(t)) + Math.abs(box.h * Math.sin(t))) * scale / 2;
  return { x: box.x + box.w * (0.5 + offset.x), y: box.y + box.h * (0.5 + offset.y), dx: Math.cos(t) * half, dy: -Math.sin(t) * half, half };
}

// ---------- outer glow ----------
// How strong the glow is at each pixel, from how solid the shape is there (0..1 each):
// the shape grown by its spread, then faded out so it ends at its size, twice as
// strong as that at a Range of 50%. a: w × h, with room for the glow all round. (a is used up)
export function glowOf(a, w, h, { size, spread, range = 0.5 }) {
  const grow = size * spread, wide = size - grow;
  if (grow > 0) {
    const d = distances(a, w, h);
    for (let i = 0; i < a.length; i++) a[i] = Math.max(a[i], Math.min(1, Math.max(0, grow + 1 - d[i])));
  }
  if (wide > 0) for (let i = 0; i < 2; i++) { smear(a, w, h, 1, w, wide); smear(a, h, w, w, 1, wide); }
  const gain = wide > 0 ? 0.5 / Math.max(0.01, range) * 2 : 1;
  for (let i = 0; i < a.length; i++) a[i] = Math.min(1, a[i] * gain);
  return a;
}
// ---------- stroke ----------
// How much of each pixel a stroke covers: → { out: beside the shape, into: over it }, each
// 0..1, or null for none. a: how solid the shape is, with room for the stroke all round
export function strokeOf(a, w, h, { size, position }) {
  const wide = position === 'center' ? size / 2 : size, bit = (v) => Math.max(0, Math.min(1, v));
  const inner = distances(a.map(v => 1 - v), w, h); // how far in from the edge
  const into = position === 'outside' ? null : inner.map(d => bit(wide + 1 - d));
  // (under the shape's own soft edge too, but not under a see-through middle)
  const out = position === 'inside' ? null : distances(a, w, h).map((d, i) => (d ? bit(wide + 1 - d) : inner[i] <= 1.5 ? 1 : 0));
  return { out, into };
}
// each pixel's distance to the nearest that is at least half solid
function distances(a, w, h) {
  const FAR = 1e9, d = new Float32Array(a.length), n = Math.max(w, h), f = new Float64Array(n), z = new Float64Array(n + 1), at = new Int32Array(n);
  for (let i = 0; i < a.length; i++) d[i] = a[i] >= 0.5 ? 0 : FAR;
  const line = (from, step, len) => { // the lowest of the parabolas standing on each pixel
    let k = 0;
    for (let q = 0; q < len; q++) f[q] = d[from + q * step];
    at[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      let s;
      do { const p = at[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * (q - p)); } while (s <= z[k] && k-- > 0);
      k++; at[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    for (let q = 0, j = 0; q < len; q++) { while (z[j + 1] < q) j++; d[from + q * step] = (q - at[j]) ** 2 + f[at[j]]; }
  };
  for (let x = 0; x < w; x++) line(x, w, h);
  for (let y = 0; y < h; y++) line(y * w, 1, w);
  for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i]);
  return d;
}
// each row averaged over `wide` pixels round each one
function smear(a, len, rows, step, next, wide) {
  const r = Math.floor((wide - 1) / 2), edge = Math.max(0, (wide - 1) / 2 - r), row = new Float32Array(len), get = (i) => (i < 0 || i >= len ? 0 : row[i]);
  if (wide <= 1) return;
  for (let y = 0; y < rows; y++) {
    const o = y * next;
    let any = false, sum = 0;
    for (let x = 0; x < len; x++) if ((row[x] = a[o + x * step])) any = true;
    if (!any) continue;
    for (let x = 0; x <= r; x++) sum += get(x);
    for (let x = 0; x < len; x++) {
      a[o + x * step] = (sum + edge * (get(x - r - 1) + get(x + r + 1))) / wide;
      sum += get(x + r + 1) - get(x - r);
    }
  }
}

// ---------- drawn ----------
const blank = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, w), height: Math.max(1, h) });
// A picture with overlays laid over it, inside its own outline. at: where its top left
// is in the file; box: what gradients are lined up with; from: where patterns start; page: the file's size;
// fill: how strong the picture itself is, which leaves the overlays as they are
export function overlaid(c, at, overlays, box, page, from = { x: 0, y: 0 }, fill = 1) {
  if (!overlays.length && fill === 1) return c;
  const out = blank(c.width, c.height), g = out.getContext('2d');
  g.globalAlpha = fill;
  g.drawImage(c, 0, 0);
  for (const o of overlays) {
    const over = blank(c.width, c.height), q = over.getContext('2d');
    q.translate(-at.x, -at.y); // in the file's own coordinates
    q.fillStyle = styleOf(q, { from, ...o }, o.align === false ? { x: 0, y: 0, ...page } : box);
    q.fillRect(at.x, at.y, c.width, c.height);
    g.globalAlpha = o.opacity;
    if (fill < 1) { // cut to the picture's outline first: the faded picture is no outline to paint inside
      q.setTransform(1, 0, 0, 1, 0, 0);
      q.globalCompositeOperation = 'destination-in';
      q.drawImage(c, 0, 0);
      g.globalCompositeOperation = o.blend || 'source-over';
      g.drawImage(over, 0, 0);
      continue;
    }
    g.globalCompositeOperation = o.blend || 'source-atop';
    g.drawImage(over, 0, 0);
    if (!o.blend) continue;
    g.globalAlpha = 1; // a blend paints outside the outline too: cut back to it
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(c, 0, 0);
  }
  return out;
}
function styleOf(g, o, box) {
  if (o.kind === 'colour') return o.css;
  if (o.kind === 'pattern') {
    const t = blank(o.tile.w, o.tile.h);
    t.getContext('2d').putImageData(new ImageData(o.tile.rgba, o.tile.w, o.tile.h), 0, 0);
    const p = g.createPattern(t, 'repeat');
    p.setTransform(new DOMMatrix().translate(o.from.x + o.phase.x, o.from.y + o.phase.y).rotate(-o.angle).scale(o.scale));
    return p;
  }
  const { x, y, dx, dy, half } = runOf(o, box);
  const s = o.type === 'radial' ? g.createRadialGradient(x, y, 0, x, y, half) : o.type === 'angle' ? g.createConicGradient(-o.angle * Math.PI / 180, x, y) : g.createLinearGradient(x - dx, y - dy, x + dx, y + dy);
  const add = (at, r) => s.addColorStop(Math.max(0, Math.min(1, at)), css(r.c, r.a));
  if (o.type === 'reflected') { for (const r of [...o.ramp].reverse()) add(0.5 - r.at / 2, r); for (const r of o.ramp) add(0.5 + r.at / 2, r); }
  else if (o.type === 'angle') for (const r of [...o.ramp].reverse()) add(1 - r.at, r); // Photoshop goes round the other way
  else for (const r of o.ramp) add(r.at, r);
  return s;
}
// Where a mask shows anything → { x, y, w, h } in the file, or null when it hides everything.
// data: its pixels, grey in the first of each four; m: its { left, top }
export function maskBox(data, w, h, m) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4]) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    y1 = y;
  }
  return x1 < 0 ? null : { x: (m.left || 0) + x0, y: (m.top || 0) + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
// A fill layer's picture. shape: its vector mask, or null; page: the file's size; from: where patterns
// start; within: the box its other mask shows, which a gradient with no path fits, or null
// → { canvas, left, top }, or null: nothing of it is on the page
export function filled(o, shape, page, from, within = null) {
  const { steps, all } = shape ? pathSteps(shape) : { steps: [], all: true }, whole = !shape || all || shape.invert;
  const pts = steps.flatMap(s => s.paths.flat().flatMap(q => (Array.isArray(q[0]) ? q : [q])));
  if (!whole && !pts.length) return null;
  const ext = (k, max) => (whole ? [0, max] : [Math.max(0, Math.floor(Math.min(...pts.map(q => q[k])))), Math.min(max, Math.ceil(Math.max(...pts.map(q => q[k]))))]);
  const [x0, x1] = ext(0, page.w), [y0, y1] = ext(1, page.h), w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return null;
  const out = blank(w, h), g = out.getContext('2d');
  g.translate(-x0, -y0);
  if (all) g.fillRect(x0, y0, w, h);
  for (const { op, paths } of steps) {
    g.globalCompositeOperation = { subtract: 'destination-out', intersect: 'destination-in', exclude: 'xor' }[op] || 'source-over';
    g.beginPath();
    for (const [start, ...curves] of paths) { g.moveTo(...start); for (const [a, b, to] of curves) g.bezierCurveTo(...a, ...b, ...to); g.closePath(); }
    g.fill();
  }
  if (shape && shape.invert) { g.globalCompositeOperation = 'xor'; g.fillRect(x0, y0, w, h); }
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = styleOf(g, { from, ...o }, o.align === false ? { x: 0, y: 0, ...page } : (whole && within) || { x: x0, y: y0, w, h });
  g.fillRect(x0, y0, w, h);
  return { canvas: out, left: x0, top: y0 };
}
// The glow or the shadow (one with dx, dy) of some pictures together (each { canvas, x, y,
// opacity } in the file) as one picture to go under them: → { canvas, x, y }, or null when
// nothing of it shows
export function glowPicture(parts, glow, page) {
  const { dx = null, dy = 0 } = glow, room = Math.ceil(glow.size) + 2;
  if (!parts.length || (dx === null && !(glow.size > 0))) return null;
  parts = parts.map(p => ({ ...p, x: p.x + (dx || 0), y: p.y + dy }));
  const x = Math.max(-room, Math.min(...parts.map(p => p.x))) - room, y = Math.max(-room, Math.min(...parts.map(p => p.y))) - room;
  const w = Math.min(page.w + room, Math.max(...parts.map(p => p.x + p.canvas.width))) + room - x, h = Math.min(page.h + room, Math.max(...parts.map(p => p.y + p.canvas.height))) + room - y;
  if (!(w > 0 && h > 0)) return null;
  const c = blank(w, h), g = c.getContext('2d', { willReadFrequently: true });
  for (const p of parts) { g.globalAlpha = p.opacity ?? 1; g.drawImage(p.canvas, p.x - x, p.y - y); }
  const img = g.getImageData(0, 0, w, h), d = img.data, a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] / 255;
  glowOf(a, w, h, glow);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0; i < a.length; i++) {
    d[i * 4] = glow.rgb[0]; d[i * 4 + 1] = glow.rgb[1]; d[i * 4 + 2] = glow.rgb[2]; d[i * 4 + 3] = Math.round(a[i] * 255);
    if (d[i * 4 + 3]) { const px = i % w, py = (i - px) / w; if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
  }
  if (x1 < 0) return null;
  const out = blank(x1 - x0 + 1, y1 - y0 + 1);
  out.getContext('2d').putImageData(img, -x0, -y0);
  return { canvas: out, x: x + x0, y: y + y0 };
}
// The strokes of a picture (or, bare, on their own, to go over it): bottom first, each round
// the picture's outline as it was. → { canvas, x, y }, grown to hold them
export function stroked(c, at, strokes, page, from, bare = false) {
  const room = Math.max(...strokes.map(s => (s.position === 'inside' ? 0 : Math.ceil(s.position === 'center' ? s.size / 2 : s.size)))) + 2;
  const w = c.width + room * 2, h = c.height + room * 2, x = at.x - room, y = at.y - room;
  const out = blank(w, h), g = out.getContext('2d', { willReadFrequently: true });
  g.drawImage(c, room, room);
  const img = g.getImageData(0, 0, w, h), d = img.data, a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] / 255;
  const laid = strokes.map((s) => {
    const paint = blank(w, h), q = paint.getContext('2d', { willReadFrequently: true }), grown = s.position === 'inside' ? 0 : room - 2;
    q.translate(-x, -y); // in the file's own coordinates
    q.fillStyle = styleOf(q, { from, ...s }, s.align === false ? { x: 0, y: 0, ...page } : { x: at.x - grown, y: at.y - grown, w: c.width + grown * 2, h: c.height + grown * 2 });
    q.fillRect(x, y, w, h);
    return { ...strokeOf(a, w, h, s), px: q.getImageData(0, 0, w, h).data, opacity: s.opacity };
  });
  // Each pixel in two parts, the shape's and what is beside it (in a soft edge there is some of
  // both), so that of several strokes the ones lower down do not show along the shape's edge
  const over = new Float64Array(4), beside = new Float64Array(4); // red, green, blue, each times its strength, then the strength
  const lay = (to, k, f, strong) => { for (let j = 0; j < 4; j++) to[j] = to[j] * (1 - strong) + (j < 3 ? f[k + j] : 1) * strong; };
  for (let i = 0, k = 0; i < a.length; i++, k += 4) {
    if (!laid.some(s => (s.out && s.out[i]) || (s.into && s.into[i] && a[i]))) { if (bare) d[k + 3] = 0; continue; }
    beside.fill(0);
    for (let j = 0; j < 4; j++) over[j] = bare ? 0 : j < 3 ? d[k + j] : 1;
    for (const s of laid) {
      const strong = s.opacity * s.px[k + 3] / 255;
      if (s.into) lay(over, k, s.px, s.into[i] * strong);
      if (s.out) lay(beside, k, s.px, s.out[i] * strong);
    }
    const all = over[3] * a[i] + beside[3] * (1 - a[i]);
    for (let j = 0; j < 3; j++) d[k + j] = all ? (over[j] * a[i] + beside[j] * (1 - a[i])) / all : 0;
    d[k + 3] = all * 255;
  }
  g.putImageData(img, 0, 0);
  return { canvas: out, x, y };
}
