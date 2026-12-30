// Overspray's engine: the livery document, painting it, and its spec map.

import { parseRegionMap } from './regions.js';
import { SHAPES, BAND_ENDS, placed, flatten, contains } from './shapes.js';
import { cleanBlend, keepsFinish } from './blend.js';
import { weaveIn, weaveOver, carbonSpec, carbonTone } from './carbon.js';
import { holoTile } from './holo.js';
import { lineReach, SHARPEST, OUTLINE_MAX } from './outline.js';
import { cleanBorder } from './border.js';
import { cleanCover } from './cover.js';
import { cleanPattern, cleanAlong, fadesAlong, loadPattern, drawPattern, patternKind } from './patterns.js';

export const SIZE = 2048; // iRacing paints are 2048 px square

// Finishes as iRacing's spec map stores them: red says how metallic, green how
// rough, blue the clearcoat. The numbers are Gabir Motors' spec map presets
// (gabirmotors.com/tools/specmapping, its percentages × 2.55): clearcoat 0 in
// every one, as a high blue made every finish look flat in the sim (2026-11).
// These are where each finish starts; a layer's
// matParams can change any of its numbers. A finish with tex has a sparkle
// pattern in it (see sparklePattern), with knobs of its own.
export const MATERIALS = {
  gloss:    { label: 'Gloss',    met: 0,   rough: 0,   clear: 0 },
  satin:    { label: 'Satin',    met: 0,   rough: 51,  clear: 0 },
  matte:    { label: 'Matte',    met: 0,   rough: 128, clear: 0 },
  flat:     { label: 'Flat',     met: 0,   rough: 204, clear: 0 },
  metallic: { label: 'Metallic', met: 230, rough: 102, clear: 0 },
  pearl:    { label: 'Pearl',    met: 153, rough: 51,  clear: 0 },
  candy:    { label: 'Candy',    met: 128, rough: 26,  clear: 0 },
  chrome:   { label: 'Chrome',   met: 255, rough: 0,   clear: 0 },
  velvet:   { label: 'Velvet',   met: 204, rough: 255, clear: 0 },
  flake:    { label: 'Flake',    met: 160, rough: 45,  clear: 0, tex: 'flake', density: 18, contrast: 100 },
  glitter:  { label: 'Glitter',  met: 170, rough: 60,  clear: 0, tex: 'glitter', density: 30, scale: 4, contrast: 100 },
  // a weave over the finish (see carbon.js): weave 0 twill, 1 forged; scale how wide a strand is; show how much of it is in the paint too; across 1: twill runs on from panel to panel
  carbon:   { label: 'Carbon',   met: 0,   rough: 0,   clear: 0, tex: 'carbon', weave: 0, scale: 2, contrast: 45, show: 0, across: 0 },
  // its own colours and shine in place of the layer's (see holo.js); the three numbers wait for it to be turned off
  holo:     { label: 'Holographic', met: 0, rough: 0, clear: 0, tex: 'holo', style: 1, level: 7 },
};
const SPARKLE_KNOBS = ['density', 'scale', 'contrast', 'weave', 'show', 'across', 'style', 'level'];

// a finish's numbers, as a new object a layer can change
export function defaultParams(key) {
  const finish = MATERIALS[key] ?? MATERIALS.gloss;
  const own = { met: finish.met, rough: finish.rough, clear: finish.clear };
  SPARKLE_KNOBS.filter(k => k in finish).forEach(k => { own[k] = finish[k]; });
  return own;
}

// a finish's numbers with a layer's own changes over them
export const CARBON_SIZE = [1, 5]; // the finest and the widest weave there is
export const resolveParams = (key, own) => {
  const p = { ...defaultParams(key), ...own };
  if (key === 'carbon') p.scale = Math.max(CARBON_SIZE[0], Math.min(CARBON_SIZE[1], p.scale)); // one from when it went up to 14 comes down
  return p;
};

// ---------- sparkle ----------

// Mulberry32, a small public-domain random number generator: from the same
// seed it gives the same numbers every time, so a sparkle comes out the same
// in every export.
const SEED = 0xC0FFEE;
function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp255 = (v) => Math.min(255, Math.max(0, v));
// Sparkle is one pattern for the whole livery (finish.js oneSparkle): each
// pixel says how far a fleck there pushes the finish under it toward full
// metal (a), how much it cuts the roughness (b) and adds back (n). Kept apart
// from the finish's own three numbers, the one pattern serves every finish it
// lies over: 12 MB, made again only when the sparkle itself changes.
let sparkle = null; // { key, a, b, n, light }
// Glitter: square chips a few pixels wide, laid at random. Each flashes metal
// by an amount of its own and adds roughness of its own, so the chips catch
// the light at different angles, as tumbling glitter does.
// each(x, y, side, flash, roughness added), in the order they are laid
function glitterChips(p, each) {
  const rand = mulberry32(SEED);
  const strength = (p.contrast ?? 100) / 100;
  const side = Math.max(2, Math.round(p.scale ?? 4));
  const cover = Math.max(1, Math.min(80, p.density ?? 30)) / 100; // of the sheet, were the chips laid edge to edge
  const count = Math.round(SIZE * SIZE * cover / (side * side));
  for (let c = 0; c < count; c++) {
    const x = Math.floor(rand() * SIZE), y = Math.floor(rand() * SIZE);
    const flash = rand() * strength;
    const n = Math.round(rand() * 30);
    each(x, y, Math.max(1, Math.round(side * (0.7 + rand() * 0.6))), flash, n);
  }
}
function sparklePattern(kind, p) {
  const key = `${kind}|${p.scale || 0}|${p.density || 0}|${p.contrast ?? 100}`;
  if (sparkle && sparkle.key === key) return sparkle;
  sparkle = null; // the old one goes before the new one is made
  const N = SIZE * SIZE, a = new Uint8Array(N), b = new Uint8Array(N).fill(255), n = new Uint8Array(N);
  if (kind === 'flake') {
    // Flake: single pixels at random, pushed toward full metal and smoothed
    const rand = mulberry32(SEED), strength = (p.contrast ?? 100) / 100;
    const share = Math.max(0.01, (p.density ?? 18) / 100), cut = 1 - share; // of the pixels
    for (let i = 0; i < N; i++) {
      const r = rand();
      const s = r > cut ? (r - cut) / share * strength : 0;
      a[i] = Math.round(255 * s);
      b[i] = Math.round(255 * (1 - 0.85 * s));
    }
  } else {
    glitterChips(p, (x, y, s, flash, cn) => {
      const ca = Math.round(255 * (0.4 + 0.6 * flash)), cb = Math.round(255 * (1 - 0.9 * flash));
      for (let yy = y; yy < Math.min(SIZE, y + s); yy++) for (let xx = x; xx < Math.min(SIZE, x + s); xx++) {
        const i = yy * SIZE + xx; a[i] = ca; b[i] = cb; n[i] = cn;
      }
    });
  }
  sparkle = { key, a, b, n, light: null };
  return sparkle;
}
// The sparkle over a finish of these three numbers, written into the pixels of
// ctx's box (x, y, w, h: sheet coordinates from ctx's own 0, 0) that are not
// see-through; those keep their alpha. The same for carbon's weave; map: the
// car's, for the weave to follow its panels (none: straight across).
export function paintSparkle(ctx, kind, p, x, y, w, h, map = null) {
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
  w = Math.min(SIZE, Math.ceil(x + w), ctx.canvas.width) - x; h = Math.min(SIZE, Math.ceil(y + h), ctx.canvas.height) - y;
  if (w <= 0 || h <= 0) return;
  if (kind === 'holo') {
    const img = ctx.getImageData(x, y, w, h), d = img.data, { N, rough } = holoTile(p);
    for (let j = 0, o = 0; j < h; j++) for (let i = 0; i < w; i++, o += 4) if (d[o + 3]) { d[o] = 255; d[o + 1] = rough[(y + j) % N * N + (x + i) % N]; d[o + 2] = 0; }
    ctx.putImageData(img, x, y);
    return;
  }
  if (kind === 'carbon') {
    const img = ctx.getImageData(x, y, w, h), d = img.data, spec = carbonSpec(p);
    const { v, e } = map ? weaveOver(p, map) : weaveIn(p, x, y, w, h);
    let o = 0;
    const set = (met, rough) => { d[o] = met; d[o + 1] = rough; d[o + 2] = p.clear; };
    for (let j = 0; j < h; j++) for (let i = 0, q = map ? (y + j) * SIZE + x : j * w; i < w; i++, o += 4, q++) if (d[o + 3]) spec(v[q], e[q], set);
    ctx.putImageData(img, x, y);
    return;
  }
  const { a, b, n } = sparklePattern(kind, p), img = ctx.getImageData(x, y, w, h), d = img.data;
  for (let j = 0; j < h; j++) for (let i = 0, o = (j * w) * 4, q = (y + j) * SIZE + x; i < w; i++, o += 4, q++) {
    if (!d[o + 3]) continue;
    d[o] = p.met + (255 - p.met) * a[q] / 255;
    d[o + 1] = clamp255(p.rough * b[q] / 255 + n[q]);
    d[o + 2] = p.clear;
  }
  ctx.putImageData(img, x, y);
}
// How much each fleck lightens the paint under it at full Brightness (0 to
// 255 a pixel): a fleck reads bright even with nothing to mirror. A fleck of
// full mirror metal with nothing bright to reflect is otherwise a dark speck.
// Flake's are its metal amounts; glitter's chips add up where they overlap.
// Made only for a sparkle with Brightness.
export function sparkleLights(kind, p) {
  const pat = sparklePattern(kind, p);
  if (kind !== 'glitter') return pat.a;
  if (!pat.light) {
    const l = new Uint8Array(SIZE * SIZE);
    glitterChips(p, (x, y, s, flash) => {
      const t = 1 - Math.round(255 * (0.4 + 0.6 * flash)) / 255;
      for (let yy = y; yy < Math.min(SIZE, y + s); yy++) for (let xx = x; xx < Math.min(SIZE, x + s); xx++) {
        const i = yy * SIZE + xx; l[i] = Math.round(255 - (255 - l[i]) * t);
      }
    });
    pat.light = l;
  }
  return pat.light;
}

// ---------- the document ----------

let idCount = 0;
// a layer id no other has: L<count>-<the time in base 36>
export const newId = () => `L${++idCount}-${Date.now().toString(36)}`;

export function createDoc() {
  return {
    name: 'untitled livery',
    target: 'car',              // what it paints: 'car', 'helmet' or 'suit'
    customNumber: false,        // a Custom Number paint: exported as car_num_<id>.tga
    car: null,                  // the car's folder inside the iRacing paints folder
    baseColor: '#1a6cff',       // the base coat, and its finish
    baseMaterial: 'gloss',
    baseMatParams: null,
    clear: false,               // a sticker's page (?stickers): no base coat, so what is not painted is see-through
    layers: [],                 // bottom → top: shapes (fills), text and pictures
    groups: [],                 // flat layer groups: { id, name, collapsed, turn, and its look: blend, opacity, mask (group.js) }; members carry layer.groupId; turn: the angle its box stands at, in degrees
    template: null,             // { img, src }: the car's template, shown on screen, never painted
    kit: null,                  // the template's own decals and boxes to look at: { sets: [{ name, src, x, y, w, h }], boxes: { src, x, y, w, h } | null } (see template.js kitOf)
    customFonts: [],            // fonts the user added, { name, data (base64) }, saved with the livery
    googleFonts: [],            // names of Google fonts added by name, beyond the built-in list
    finishRules: [],            // { color, material, params? }: every shape or text of that colour gets that finish (see finish.js)
    regionMap: null,            // parsed overspray-regions/1 map (see regions.js)
    palette: [],                // the livery's saved colours { id, name, color }; a layer's colorRef (or baseRef) points at one
    baseRef: null,              // palette id the base coat follows, if any
    swatches: [],               // the car's extra colours (pit box, cockpit, roll bar…) as squares from the template, and areas (pitboard, name plate) with points: { name, x, y, w, h, color, ref } (ref: palette id it follows)
  };
}

// what every new layer starts with
const layerBase = (type, name) => ({ id: newId(), type, name, visible: true, opacity: 1, material: 'gloss' });

// a picture layer in the middle of the sheet, made small enough to fit half of it
export function createImageLayer(img, src, name) {
  return {
    ...layerBase('image', name || 'image'),
    fx: null,          // a shadow, when it has one: { shadow, shadowDX, shadowDY, shadowColor }
    img, src,
    curve: 0,          // bent along an arc of this many degrees, see bendPicture
    x: SIZE / 2, y: SIZE / 2,
    scale: Math.min(1, SIZE / 2 / Math.max(img.width, img.height)),
    scaleY: null,      // a height scale of its own; null: the same as scale
    rotation: 0,       // in degrees
    flipH: false, flipV: false,
  };
}

// A sticker from the library, on the car: one picture of its paint (src) and one of
// its finishes (specSrc, its colours the spec map's three numbers), the same size.
// Both are in the livery, so it stays as it is when the library's changes or goes.
// It keeps its own colours and finish. from: { id, at, box } the library's id for it,
// the time of the version this is, and where on its page the picture was cut from.
export function createSticker(img, src, specImg, specSrc, name, from) {
  return {
    ...createImageLayer(img, src, name || 'Sticker'), specImg, specSrc, sticker: from,
    keepColour: true, finishOwn: true,
    linearMix: true, // its soft edges go on mixing the way its parts' did
  };
}
const cleanSticker = (s) => (s && typeof s.id === 'string' && Number.isFinite(s.at) && s.box && ['x', 'y', 'w', 'h'].every(k => Number.isFinite(s.box[k]))
  ? { id: s.id.slice(0, 60), at: s.at, box: { x: s.box.x, y: s.box.y, w: s.box.w, h: s.box.h } } : null);

// ---------- a picture bent into an arc ----------
// layer.curve: how many degrees of arc it is bent along, as for text: 0
// straight, above 0 the middle bows up, below 0 down. src stays the straight
// picture; img is the bent one, made from it.

// the most a picture this size can bend, in degrees: a tall one stops before
// its inner edge would close up to a point
export const mostBend = (w, h) => Math.min(180, Math.floor(w / Math.max(1, h * 0.55) * 180 / Math.PI));
// The arc for a length bent along `deg` degrees: its radius, and how far its
// middle stands off the straight line across its ends.
const arcOf = (length, deg) => { const t = Math.abs(deg) * Math.PI / 180, R = Math.max(length, 1) / t; return { t, R, bow: R * (1 - Math.cos(t / 2)) }; };
// the degrees that make a length bow by this much (below 0: down), up to `most`
export function bendFor(length, bow, most = 180) {
  let lo = 0, hi = most;
  if (Math.abs(bow) >= arcOf(length, most).bow) lo = most;
  else for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (arcOf(length, m).bow < Math.abs(bow)) lo = m; else hi = m; }
  return Math.round(lo) * Math.sign(bow) || 0;
}
// px: a w × h picture's pixels (RGBA). k: pixels made per pixel of it.
// → { data, w, h, arc } — arc (in the picture's own pixels, from the middle of
// the new box): where the middle and the ends of its centre line now are, the
// foot of its middle, and its straight length
export function bendPixels(px, w, h, deg, k = 1) {
  const { t, R, bow } = arcOf(w, deg), dir = Math.sign(deg);
  // worked out bowing up, its centre line's middle at 0,0; the other way is that turned over
  const top = -h / 2, foot = R - (R - h / 2) * Math.cos(t / 2), half = (R + h / 2) * Math.sin(t / 2), cy = (top + foot) / 2;
  const W = Math.max(1, Math.ceil(half * 2 * k)), H = Math.max(1, Math.ceil((foot - top) * k)), data = new Uint8ClampedArray(W * H * 4);
  for (let j = 0; j < H; j++) {
    const dy = R - (dir * (j + 0.5 - H / 2) / k + cy);
    for (let i = 0; i < W; i++) {
      const dx = (i + 0.5 - W / 2) / k, r = Math.sqrt(dx * dx + dy * dy);
      // the spot of the straight picture that lands here: along the arc, and out from it
      const v = dir * (R - r) + h / 2 - 0.5;
      if (v <= -1 || v >= h) continue;
      const u = Math.atan2(dx, dy) * R + w / 2 - 0.5;
      if (u <= -1 || u >= w) continue;
      // the four pixels round it, mixed by their cover so see-through ones lend no colour
      const u0 = Math.floor(u), v0 = Math.floor(v), fu = u - u0, fv = v - v0;
      let a = 0, red = 0, green = 0, blue = 0;
      for (let n = 0; n < 4; n++) {
        const x = u0 + (n & 1), y = v0 + (n >> 1);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const q = (y * w + x) * 4, c = (n & 1 ? fu : 1 - fu) * (n >> 1 ? fv : 1 - fv) * px[q + 3];
        a += c; red += px[q] * c; green += px[q + 1] * c; blue += px[q + 2] * c;
      }
      if (!a) continue;
      const o = (j * W + i) * 4;
      data[o] = red / a; data[o + 1] = green / a; data[o + 2] = blue / a; data[o + 3] = a;
    }
  }
  const mid = -dir * cy;
  return { data, w: W, h: H, arc: { mid, end: mid + dir * bow, foot: mid + h / 2, span: w } };
}
// For every canvas that is drawn onto the sheet: kept in main memory, where the
// sheet is. One on the graphics card is fetched across for each piece of a
// Continues layer, which made a drag crawl on a computer with such a card.
export const NEAR = { willReadFrequently: true };
const flatPixels = new WeakMap(); // a straight picture → its pixels, kept while it is bent
const bentPics = new WeakMap(); // a straight picture → { curve, canvas }: the last one made, for undo and copies
// A picture layer's img made again after its curve (or its picture) changes.
// rough: a small, quick one for while it is being dragged (img.rough says so)
export function bendPicture(layer, rough = false) {
  if (layer.specImg) { // a sticker's finishes bend with it
    const own = { img: layer.specImg, flat: layer.specFlat, curve: layer.curve };
    bendPicture(own, rough);
    layer.specImg = own.img; layer.specFlat = own.flat;
  }
  if (!layer.curve) { if (layer.flat) layer.img = layer.flat; layer.flat = null; return; }
  const flat = layer.flat ||= layer.img, w = flat.naturalWidth || flat.width, h = flat.naturalHeight || flat.height;
  const most = mostBend(w, h), curve = Math.max(-most, Math.min(most, layer.curve)), had = bentPics.get(flat);
  if (!curve) { layer.img = flat; return; }
  if (had && had.curve === curve) { layer.img = had.canvas; return; }
  if (!flatPixels.has(flat)) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(flat, 0, 0, w, h);
    flatPixels.set(flat, g.getImageData(0, 0, w, h).data);
  }
  const k = rough ? Math.min(1, 500 / Math.max(w, h)) : 1, made = bendPixels(flatPixels.get(flat), w, h, curve, k);
  const canvas = document.createElement('canvas');
  canvas.width = made.w; canvas.height = made.h;
  canvas.getContext('2d', NEAR).putImageData(new ImageData(made.data, made.w, made.h), 0, 0);
  Object.assign(canvas, { res: k, arc: made.arc, rough: k < 1 });
  if (k === 1) bentPics.set(flat, { curve, canvas });
  layer.img = canvas;
}
// where the bend of a picture or text layer stands (see bendPixels' arc)
export function arcNow(layer) {
  const { img } = layer;
  return img.arc || { mid: 0, end: 0, foot: (img.naturalHeight || img.height) / 2, span: img.naturalWidth || img.width };
}

// full local→doc transform for a picture or text layer; scaleY = null means
// "follow scale"
export const layerMatrix = (l) => new DOMMatrix()
  .translate(l.x, l.y)
  .rotate(l.rotation)
  .scale(l.scale * (l.flipH ? -1 : 1), (l.scaleY ?? l.scale) * (l.flipV ? -1 : 1))
  .scale(1 / (l.img?.res || 1)); // text drawn at more pixels than its size, to stay sharp scaled up; a picture at fewer while it is being bent

// fonts every computer has, offered for text
export const TEXT_FONTS = ['Arial Black', 'Impact', 'Georgia', 'Courier New', 'Verdana', 'Trebuchet MS'];

// Google fonts offered for liveries, fetched the first time one is used
export const GOOGLE_FONTS = ['Anton', 'Archivo Black', 'Bebas Neue', 'Black Ops One', 'Bungee', 'Faster One',
  'Monoton', 'Orbitron', 'Oswald', 'Permanent Marker', 'Racing Sans One', 'Russo One'];

// Make a font saved with the livery (base64) usable on the page. Throws when
// the data is not a font.
export async function registerCustomFont(name, base64) {
  const bytes = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0));
  document.fonts.add(await new FontFace(name, bytes.buffer).load());
}

// A text layer. Its letters are drawn into a picture (img, src), so moving,
// picking, finishes and thumbnails treat it just as they treat a picture.
export function createTextLayer() {
  const layer = {
    ...layerBase('text', 'text'),
    img: null, src: null,
    text: 'TEXT', font: 'Arial Black', fontSize: 160, italic: false, letterSpacing: 0,
    textColor: '#ffffff', outlineColor: '#000000', outlineWidth: 0,
    curve: 0,          // bent along an arc of this many degrees: 0 straight, above 0 arching up, below 0 down
    fx: null,          // a shadow, when it has one: { shadow, shadowDX, shadowDY, shadowColor }
    x: SIZE / 2, y: SIZE / 2, scale: 1, scaleY: null, rotation: 0, flipH: false, flipV: false,
  };
  regenerateText(layer);
  return layer;
}

// the font a text layer is drawn in, as the canvas wants it said. A weight is
// only named when the layer has one: a font drawn in its ordinary weight
// needs none.
export const textFont = (layer, size = 160) => `${layer.italic ? 'italic ' : ''}${layer.fontWeight ? layer.fontWeight + ' ' : ''}${size}px "${layer.font || 'Arial Black'}"`;

// how many pixels a text layer is drawn at per unit of its size: as many as
// it is scaled up by, so its letters stay sharp, within MAX_TEXT_PX a side
const MAX_TEXT_PX = 4096;
export const textRes = (layer, w, h) => Math.max(1, Math.min(Math.max(Math.abs(layer.scale || 1), Math.abs(layer.scaleY ?? layer.scale ?? 1)), MAX_TEXT_PX / Math.max(w, h, 1)));

// How wide a line of letters bent round an arc of radius R is, evenly about its
// middle: each letter's own corners, turned as it is
export function arcWidth(widths, gap, R, size) {
  let along = -(widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, widths.length - 1)) / 2, half = 0;
  for (const w of widths) {
    const a = (along + w / 2) / R;
    half = Math.max(half, Math.abs(R * Math.sin(a)) + w / 2 * Math.abs(Math.cos(a)) + size * 0.6 * Math.abs(Math.sin(a)));
    along += w + gap;
  }
  return half * 2;
}

// re-rasterize after any text property change, or after it is scaled; the
// canvas is sized to the text so the layer's center (x, y) stays put
export function regenerateText(layer) {
  layer.img = textPicture(layer);
  layer.src = layer.img.toDataURL('image/png');
}
// Text with an outline is painted as two layers, so each has a finish of its own
// (outline.js): the line, which runs under the letters too, and the letters. ring: the
// line with the letters cut out, for where what is under them would show. All the same
// size, and made once for each picture of the text.
const splits = new WeakMap(); // its picture → { line, letters, ring }
export function splitText(layer, part) {
  if (!splits.has(layer.img)) splits.set(layer.img, {});
  const parts = splits.get(layer.img);
  return (parts[part] ||= textPicture(part === 'letters' ? layer : { ...layer, textColor: layer.outlineColor || '#000000' }, part, layer.img.res));
}
// part: only that much of it (see splitText); res: the pixels it is drawn at, when another picture of it is to match
function textPicture(layer, part = null, res = null) {
  const within = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lines = String(layer.text ?? '').split('\n');
  const size = within(layer.fontSize || 160, 40, 400);
  const outline = within(layer.outlineWidth || 0, 0, 30);
  const gap = within(layer.letterSpacing || 0, -40, 40);
  const fontStr = textFont(layer, size);
  const lineH = size * within(layer.lineSpacing || 120, 60, 300) / 100;
  const align = layer.align === 'left' || layer.align === 'right' ? layer.align : 'center'; // lines of different lengths: which side they share
  const curve = within(Number(layer.curve) || 0, -180, 180);
  const margin = Math.ceil(outline) + Math.ceil(size * 0.15); // room for the outline and for slanted letters
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d', NEAR);
  let W, k; // the text's width, and the pixels it is drawn at per unit of its size
  let span, bowed = 0; // its longest line, and how far that bows
  const size2 = (w, h) => { W = w; k = res || textRes(layer, w, h); c.width = Math.ceil(w * k); c.height = Math.ceil(h * k); ctx.scale(k, k); };
  const measuring = (spacing) => {
    ctx.font = fontStr;
    if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = spacing;
  };
  // the drawing settings, set once the canvas is sized (sizing clears them)
  const pen = (spacing, textAlign) => {
    measuring(spacing);
    Object.assign(ctx, {
      textAlign, textBaseline: 'middle', lineJoin: 'round',
      fillStyle: layer.textColor || '#ffffff', strokeStyle: layer.outlineColor || '#000000',
      lineWidth: outline * 2, // the stroke is centred on the letters' edge: half of it shows
    });
  };
  const ink = (str, x, y) => {
    if (outline > 0 && part !== 'letters') ctx.strokeText(str, x, y);
    ctx.fillText(str, x, y);
  };
  if (part === 'line' || part === 'ring') layer = { ...layer, outlineColor: layer.textColor }; // all one colour
  if (!curve) {
    measuring(`${gap}px`);
    const widest = Math.max(1, ...lines.map(t => ctx.measureText(t).width));
    span = widest;
    size2(Math.ceil(widest) + margin * 2, Math.ceil(lineH * lines.length) + margin * 2);
    pen(`${gap}px`, align);
    const x = align === 'left' ? margin : align === 'right' ? W - margin : W / 2;
    lines.forEach((line, i) => ink(line, x, margin + lineH * (i + 0.5)));
  } else {
    // Each letter is placed by itself along an arc spanning `curve` degrees,
    // bowing up for a curve above 0 and down below it. The letter spacing is
    // added by hand between letters, so each letter's measured width holds.
    const arc = Math.abs(curve) * Math.PI / 180, dir = Math.sign(curve);
    measuring(null);
    const rows = lines.map((text) => {
      const chars = [...text];
      const widths = chars.map(ch => ctx.measureText(ch).width);
      const length = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, chars.length - 1);
      return { chars, widths, length, R: Math.max(length, 1) / arc };
    });
    // how far an arc of radius R bows from the straight line across its ends
    const bow = (R) => R * (1 - Math.cos(Math.min(arc / 2, Math.PI)));
    let widest = 1, deepest = 0;
    for (const { widths, R } of rows) {
      widest = Math.max(widest, arcWidth(widths, gap, R, size));
      deepest = Math.max(deepest, bow(R));
    }
    size2(Math.ceil(widest) + margin * 2, Math.ceil(lineH * lines.length + deepest) + margin * 2);
    span = Math.max(1, ...rows.map(r => r.length)); bowed = dir * deepest;
    pen('0px', 'center');
    rows.forEach(({ chars, widths, length, R }, i) => {
      if (!chars.length) return;
      const y0 = margin + deepest / 2 + lineH * (i + 0.5) - dir * bow(R) / 2; // each arc centred on its line
      let along = -length / 2; // distance along the arc, from its middle
      chars.forEach((ch, j) => {
        const a = (along + widths[j] / 2) / R; // the letter's angle from the arc's middle
        ctx.save();
        ctx.translate(W / 2 + R * Math.sin(a), y0 + dir * R * (1 - Math.cos(a)));
        ctx.rotate(dir * a);
        ink(ch, 0, 0);
        ctx.restore();
        along += widths[j] + gap;
      });
    });
  }
  c.res = k; // layerMatrix shrinks it back by this
  c.arc = { mid: -bowed / 2, end: bowed / 2, foot: -bowed / 2 + lineH * lines.length / 2, span }; // as bendPixels gives for a picture
  if (part === 'ring') {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(textPicture(layer, 'letters', k), 0, 0);
  }
  return c;
}

// A shape layer: an outline filled with a colour (or a fade) and a finish of
// its own, in the box rx, ry, rw, rh, so a finish can go down without a picture.
export function createFillLayer(color = '#e8e6e1') {
  return {
    ...layerBase('fill', 'fill'),
    color,
    shape: 'rect',         // rect | ellipse | triangle | path
    pts: null,             // shape 'path': the outline, [{ x, y, c? }] in doc space (see shapes.js)
    fillType: 'solid',     // or a fade: 'linear' (straight) or 'radial' (round)
    color2: '#101114',     // the colour a fade ends in
    colorMid: null,        // older saves: one colour on the way, at midPos (0–1) along
    midPos: 0.5,
    stops: [],             // colours it fades through on the way, [{ color, at: 0–1 }]; these replace colorMid
    gradAngle: 0,          // which way a straight fade runs, in degrees: 0 is left to right
    x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false,
    rx: SIZE / 2 - 300, ry: SIZE / 2 - 200, rw: 600, rh: 400, // its box, 600 × 400 in the middle
  };
}

// A shape's outline as a Path2D, made to fill the box rx, ry, rw, rh (the
// layer's own, or a thumbnail's). A 'path' shape is drawn from its own
// points instead (doc space; the rect is then just its bounding box): each
// point may carry `c`, the bend handle of the line leaving it.
export function fillShapePath(shape, rx, ry, rw, rh, pts) {
  const p = new Path2D();
  const corners = (...q) => { q.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); };
  const at = (u, v) => [rx + u * rw, ry + v * rh]; // u, v: 0–1 across and down the box
  if (shape === 'path' && Array.isArray(pts) && pts.length >= 3) {
    // a point marked `m` starts a separate piece of the same shape; each
    // piece closes on its own first point
    let start = 0;
    pts.forEach((a, i) => {
      if (i === 0 || a.m) { start = i; p.moveTo(a.x, a.y); }
      const last = i + 1 === pts.length || pts[i + 1].m, b = pts[last ? start : i + 1];
      if (a.c) p.quadraticCurveTo(a.c.x, a.c.y, b.x, b.y); else p.lineTo(b.x, b.y);
      if (last) p.closePath();
    });
    return p;
  }
  if (shape === 'ellipse') p.ellipse(rx + rw / 2, ry + rh / 2, rw / 2, rh / 2, 0, 0, Math.PI * 2);
  else if (shape === 'triangle') corners(at(0.5, 0), at(1, 1), at(0, 1)); // pointing up
  else if (shape === 'diamond') corners(at(0.5, 0), at(1, 0.5), at(0.5, 1), at(0, 0.5));
  else if (shape === 'stripe') { // leaning at 45°, kept inside the box
    const lean = Math.min(rw, rh);
    corners([rx + lean, ry], [rx + rw, ry], [rx + rw - lean, ry + rh], [rx, ry + rh]);
  } else p.rect(rx, ry, rw, rh);
  return p;
}

// What a shape is filled with: its colour, or a fade across its box (or
// between the two points it was placed with).
export function fillPaintStyle(ctx, layer, rx, ry, rw, rh) {
  const first = layer.color || '#ffffff';
  if (!layer.fillType || layer.fillType === 'solid') return first;
  const mx = rx + rw / 2, my = ry + rh / 2;
  let g;
  const A = layer.fadeFrom, B = layer.fadeTo;
  if (A && B) {
    // the fade runs between two points placed on the sheet: from the first to
    // the second, or (radial) out from the first as far as the second
    g = layer.fillType === 'radial'
      ? ctx.createRadialGradient(A.x, A.y, 0, A.x, A.y, Math.max(1, Math.hypot(B.x - A.x, B.y - A.y)))
      : ctx.createLinearGradient(A.x, A.y, B.x, B.y);
  } else if (layer.fillType === 'radial') {
    g = ctx.createRadialGradient(mx, my, 0, mx, my, Math.hypot(rw, rh) / 2); // from the middle out to the corners
  } else {
    // straight across the box at gradAngle, reaching its far corners
    const rad = (layer.gradAngle || 0) * Math.PI / 180, ux = Math.cos(rad), uy = Math.sin(rad);
    const reach = (Math.abs(ux) * rw + Math.abs(uy) * rh) / 2;
    g = ctx.createLinearGradient(mx - ux * reach, my - uy * reach, mx + ux * reach, my + uy * reach);
  }
  g.addColorStop(0, first);
  const mids = fadeStops(layer);
  for (const s of mids) g.addColorStop(Math.max(0.01, Math.min(0.99, s.at)), s.color);
  // fading to nothing ends in the last colour it passed through, see-through
  const end = layer.color2 || '#101114';
  g.addColorStop(1, mids.length && /^#[0-9a-f]{6}00$/i.test(end) ? mids[mids.length - 1].color + '00' : end);
  return g;
}

// the colours a fade passes through between its two ends, in order along it
export function fadeStops(layer) {
  const list = Array.isArray(layer.stops) && layer.stops.length ? layer.stops
    : layer.colorMid ? [{ color: layer.colorMid, at: layer.midPos ?? 0.5 }] : [];
  return list.filter(s => s && typeof s.color === 'string' && Number.isFinite(s.at)).sort((a, b) => a.at - b.at);
}

export const isClear = (color) => /^#[0-9a-f]{6}00$/i.test(color); // a see-through colour, as in a fade to nothing

// A car gradient's colour blocks [{ color, from, to }] (0-1 along the car, front
// to back) as gradient stops: each block is solid from its start to its end,
// the gap to the next fades, and blocks that touch meet at a sharp edge. Where
// two overlap, the one in front keeps its place until its end, and one wholly
// behind another does not show. A see-through block (#rrggbb00, as in a fade to
// nothing) takes the colour of the block on each side of it, at nothing, so what
// blends into it wears off in its own colour.
export function carStops(blocks) {
  const shown = [], out = [];
  let last = 0;
  for (const b of [...(blocks || [])].sort((x, y) => x.from - y.from)) {
    if (b.from < last && b.to <= last) continue;
    const from = Math.max(last, Math.min(1, b.from)), to = Math.max(from, Math.min(1, b.to));
    shown.push({ from, to, color: b.color });
    last = to;
  }
  const beside = (k, step) => { for (let i = k + step; shown[i]; i += step) if (!isClear(shown[i].color)) return shown[i].color.slice(0, 7) + '00'; return null; };
  shown.forEach(({ from, to, color }, k) => {
    const clear = isClear(color), a = (clear && (beside(k, -1) || beside(k, 1))) || color, z = (clear && (beside(k, 1) || beside(k, -1))) || color;
    out.push({ at: from, color: a });
    if (a !== z) out.push({ at: (from + to) / 2, color: a }, { at: (from + to) / 2, color: z }); // seen by nobody: both are nothing here
    out.push({ at: to, color: z });
  });
  return out;
}
// a colour from a file: only #rrggbb or #rrggbbaa, so it is safe to put in a style or markup
const hexc = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v) ? v : d);
export const cleanCar = (c) => {
  const blocks = c && Array.isArray(c.blocks) ? c.blocks.filter(b => b && hexc(b.color) && Number.isFinite(b.from) && Number.isFinite(b.to)).slice(0, 12) : [];
  return blocks.length ? { blocks: blocks.map(b => ({ color: b.color, from: b.from, to: b.to })) } : null;
};

// which way a layer's fade line runs: its fill's own style while that fades,
// else the one kept for it
export const fadeStyleOf = (layer) => (layer.fillType === 'radial' || layer.fillType === 'linear' ? layer.fillType : layer.fadeStyle === 'radial' ? 'radial' : 'linear');
const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d);
// Who drew what a layer (or a repeat's shape) was made from: an icon from an
// open set asks to be credited. [{ icon, name, set, author, licence, url }]
const CREDIT_KEYS = ['icon', 'name', 'set', 'author', 'licence', 'url'];
export function cleanCredits(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.filter(c => c && typeof c === 'object' && typeof c.icon === 'string' && c.icon && !seen.has(c.icon) && seen.add(c.icon)).slice(0, 40)
    .map(c => Object.fromEntries(CREDIT_KEYS.map(k => [k, typeof c[k] === 'string' && (k !== 'url' || /^https:\/\//i.test(c[k])) ? c[k].slice(0, 200) : '']))); // a link from a file: web addresses only, never javascript:
}
// what repeats: a ready-made shape by name, or an outline of its own
function cleanMotifShape(m) {
  if (!m || typeof m !== 'object') return null;
  if (m.kind !== 'own') return SHAPES[m.kind] ? { kind: m.kind } : null;
  const pts = shapePts(m.pts);
  if (!pts || !(m.w > 0) || !(m.h > 0)) return null;
  const credits = cleanCredits(m.credits);
  return { kind: 'own', pts, w: +m.w, h: +m.h, id: typeof m.id === 'string' ? m.id : undefined, name: typeof m.name === 'string' ? m.name : 'Shape', ...(credits.length ? { credits } : {}) };
}

export const isRegionLayer = (l) => l.type === 'fill';

// ---------- Repeat: copies of a layer in a line, a grid, or scattered ----------
// layer.repeat = { way: across | down | grid | scatter, count, rows, fill,
// gapX, gapY, angle, space, colors, shapes, mix, rSize, rTurn, seed, fadeOut, shrink, aim, mirrorX, mirrorY }.
// The layer itself is the first copy; the rest step on from it along its own
// axes (so a turned layer repeats the way it is turned), tilted by angle.
// A step is the item's own size, so copies sit snug, plus the gap. Scattered
// copies land anywhere on its trimmed panels (or the sheet), `space` apart.
// Copies are drawn from the layer each time, so they follow every change to it.
const REPEAT_WAYS = ['across', 'down', 'grid', 'scatter'];
const REPEAT_MAX = 4000; // copies drawn at most, however small the step
export function cleanRepeat(r) {
  if (!r || typeof r !== 'object') return null;
  const colors = (Array.isArray(r.colors) ? r.colors : []).filter(c => /^#[0-9a-f]{6}$/i.test(c || '')).slice(0, 6).map(c => c.toLowerCase());
  const shapes = (Array.isArray(r.shapes) ? r.shapes : []).map(cleanMotifShape).filter(Boolean).slice(0, 6);
  return {
    way: REPEAT_WAYS.includes(r.way) ? r.way : 'across',
    count: num(r.count, 1, 500, 5) | 0, rows: num(r.rows, 1, 200, 3) | 0, // copies across (or scattered), and down
    fill: !!r.fill, // as many as reach the edge of the sheet (Trim keeps them to a panel)
    gapX: num(r.gapX, -2048, 2048, 0), gapY: num(r.gapY, -2048, 2048, 0),
    angle: num(r.angle, -180, 180, 0), // tilt from the layer's own turn, in degrees
    space: num(r.space, -2048, 2048, 0), // scattered: room kept between copies' boxes; below 0 they may overlap by that much
    colors, shapes, // more colours, and (for a shape) more outlines, for the copies to take
    mix: r.mix === 'random' ? 'random' : 'turn', // in turn, or each by its roll
    rSize: num(r.rSize, 0, 100, 0), rTurn: num(r.rTurn, 0, 100, 0), // how much each copy's size and turn vary
    seed: Number.isFinite(+r.seed) ? +r.seed | 0 : 1,
    fadeOut: !!r.fadeOut, shrink: !!r.shrink, // the copies fade, or get smaller, the further they are from the layer
    aim: cleanAim(r.aim), // where that runs from and to, as offsets from the layer's middle; none: out from the layer to its furthest copy
    mirrorX: !!r.mirrorX, mirrorY: !!r.mirrorY, // a mirrored side's: its copies run back along its own across, or down (see mirror.js)
  };
}
const isPt = (q) => !!q && Number.isFinite(+q.x) && Number.isFinite(+q.y);
const cleanAim = (a) => (a && isPt(a.a) && isPt(a.b) ? { a: { x: +a.a.x, y: +a.a.y }, b: { x: +a.b.x, y: +a.b.y } } : null);
// → { a, b } on the sheet: copies fade (or shrink) to nothing as they get as far from a as b is
function aimOf(r, cx, cy, list) {
  if (r.aim) return { a: { x: cx + r.aim.a.x, y: cy + r.aim.a.y }, b: { x: cx + r.aim.b.x, y: cy + r.aim.b.y } };
  let b = { x: 1, y: 0 };
  for (const o of list) if (Math.hypot(o.x, o.y) > Math.hypot(b.x, b.y)) b = o;
  return { a: { x: cx, y: cy }, b: { x: cx + b.x, y: cy + b.y } };
}
export function repeatAim(layer) {
  const { cx, cy, list } = repeatOffsets(layer);
  return aimOf(layer.repeat, cx, cy, list);
}
// the item's own across and down on the sheet, as unit vectors: what its
// copies step along. A shape stands at the angle it was last turned to
// (layer.turn); text and pictures at their rotation.
export function repeatAxes(layer) {
  const t = (isRegionLayer(layer) ? layer.turn || 0 : layer.rotation || 0) * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  const fh = layer.flipH ? -1 : 1, fv = layer.flipV ? -1 : 1;
  return { ex: { x: c * fh, y: s * fh }, ey: { x: -s * fv, y: c * fv } };
}
// How solid a picture is, spot by spot: → { w, h, a } (a: 0 to 255 for each)
// ponytail: read at 256px at most, so it is a pixel or two generous on a big picture
const solids = new WeakMap();
function solidOf(img) {
  if (solids.has(img)) return solids.get(img);
  const k = Math.min(1, 256 / Math.max(img.width, img.height, 1));
  const w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const a = g.getImageData(0, 0, w, h).data.filter((_, i) => i % 4 === 3), solid = { w, h, a };
  solids.set(img, solid);
  return solid;
}
// Whether a text or picture layer, or its shadow, paints any of these spots on the sheet
export const paintsAny = (layer, spots) => paintsEach(layer, spots).includes(true);
// the same for each of the spots: → [true or false]
export function paintsEach(layer, spots) {
  const { w, h, a } = solidOf(layer.img), m = layerMatrix(layer), k = m.a * m.d - m.b * m.c, { width: W, height: H } = layer.img;
  if (!k) return spots.map(() => false);
  const on = (x, y) => {
    x -= m.e; y -= m.f;
    const i = Math.floor(((m.d * x - m.c * y) / k / W + 0.5) * w), j = Math.floor(((m.a * y - m.b * x) / k / H + 0.5) * h);
    return i >= 0 && j >= 0 && i < w && j < h && a[j * w + i] >= 16;
  };
  const from = [[0, 0]], { fx } = layer; // where what paints a spot may stand, seen from the spot
  if (fx && fx.shadow > 0) {
    const dx = fx.shadowDX ?? 8, dy = fx.shadowDY ?? 8, blur = Math.min(60, fx.shadow);
    from.push([-dx, -dy]);
    for (let t = 0; t < 8; t++) for (const r of [blur / 2, blur]) from.push([Math.cos(t * Math.PI / 4) * r - dx, Math.sin(t * Math.PI / 4) * r - dy]);
  }
  return spots.map(p => from.some(([x, y]) => on(p.x + x, p.y + y)));
}
// where a picture's own pixels are, as fractions of it: text and logos carry
// see-through margins that would leave gaps between copies
const inks = new WeakMap();
function inkBox(img) {
  if (inks.has(img)) return inks.get(img);
  const { w, h, a } = solidOf(img);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (a[y * w + x] < 16) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const box = x1 < 0 ? { x0: 0, y0: 0, x1: 1, y1: 1 } : { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h };
  inks.set(img, box);
  return box;
}
// The box round everything painted in a sheet's pixels (RGBA), however faint → { x, y, w, h }, or null for an empty one
export function paintedBox(d, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0, i = 3; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    if (!d[i]) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
// → { cx, cy, W, H, list }: the layer's middle and size, and where each copy
// goes as { x, y } offsets on the sheet; the first is the layer itself.
// One redraw asks this several times (drawing, its box, the spec map, the
// mirrored side, the fade's dots), and the layer is copied on the way, so the
// answer is kept by what it depends on. Shared: callers only read it.
const offsetsKept = new Map();
const imgKeys = new WeakMap();
let imgKeyCount = 0;
const imgKey = (img) => { if (!img) return 0; if (!imgKeys.has(img)) imgKeys.set(img, ++imgKeyCount); return imgKeys.get(img); };
export function repeatOffsets(layer) {
  const l = layer, r = layer.repeat;
  const key = JSON.stringify([r, isRegionLayer(l) ? [l.rx, l.ry, l.rw, l.rh, l.turn, l.flipH, l.flipV, l.pts]
    : [l.x, l.y, l.rotation, l.scale, l.scaleY, l.flipH, l.flipV, imgKey(l.img), l.img && l.img.width, l.img && l.img.height, l.img && l.img.res],
  r.way === 'scatter' && !r.at ? clipPolys(l) : 0]);
  let got = offsetsKept.get(key);
  if (!got) {
    if (offsetsKept.size >= 200) offsetsKept.clear(); // ponytail: dropped all at once, a busy livery has a few dozen at most
    got = workOutOffsets(layer);
    offsetsKept.set(key, got);
  }
  return got;
}
function workOutOffsets(layer) {
  const r = layer.repeat;
  // the item's own axes on the sheet, and its size along them
  let { ex, ey } = repeatAxes(layer), W, H, cx, cy;
  if (isRegionLayer(layer)) {
    // a shape's box is taken at the angle it stands at, as its frame on screen is
    const t = (layer.turn || 0) * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    if (t && Array.isArray(layer.pts) && layer.pts.length >= 3) {
      let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
      for (const q of flatten(layer.pts)) {
        const u = q.x * c + q.y * s, v = q.y * c - q.x * s;
        if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
      }
      W = u1 - u0; H = v1 - v0;
    } else { W = layer.rw; H = layer.rh; }
    cx = layer.rx + layer.rw / 2; cy = layer.ry + layer.rh / 2;
  } else {
    const m = layerMatrix(layer), o = m.transformPoint(new DOMPoint(0, 0));
    const a = m.transformPoint(new DOMPoint(1, 0)), b = m.transformPoint(new DOMPoint(0, 1));
    const la = Math.hypot(a.x - o.x, a.y - o.y) || 1, lb = Math.hypot(b.x - o.x, b.y - o.y) || 1;
    ex = { x: (a.x - o.x) / la, y: (a.y - o.y) / la }; ey = { x: (b.x - o.x) / lb, y: (b.y - o.y) / lb }; // skew and all
    const ink = inkBox(layer.img);
    W = (ink.x1 - ink.x0) * layer.img.width * la; H = (ink.y1 - ink.y0) * layer.img.height * lb;
    cx = layer.x; cy = layer.y;
  }
  if (r.mirrorX) ex = { x: -ex.x, y: -ex.y };
  if (r.mirrorY) ey = { x: -ey.x, y: -ey.y };
  // r.at: a Mirrored side's scatter, the original's spots carried across (mirror.js)
  if (r.way === 'scatter') return { cx, cy, W, H, list: r.at || scattered(layer, r, cx, cy, W, H, ex, ey) };
  const t = r.angle * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  // one step in the direction (dc, ds) of the item's axes: as far as the box reaches that way, plus the gap
  const step = (dc, ds, gap) => {
    const k = Math.max(2, Math.min(Math.abs(dc) > 1e-6 ? W / Math.abs(dc) : Infinity, Math.abs(ds) > 1e-6 ? H / Math.abs(ds) : Infinity) + gap);
    return { x: (ex.x * dc + ey.x * ds) * k, y: (ex.y * dc + ey.y * ds) * k };
  };
  const u = step(c, s, r.gapX), v = step(-s, c, r.gapY);
  const reach = SIZE * 1.5 + W + H; // from anywhere on the sheet, past its far edge
  const fit = (w) => Math.ceil(reach / Math.hypot(w.x, w.y));
  const n = r.way === 'down' ? 1 : r.fill ? fit(u) : r.count;
  const m = r.way === 'across' ? 1 : r.fill ? fit(v) : r.rows;
  const out = [];
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < n && out.length < REPEAT_MAX; i++) {
      const x = u.x * i + v.x * j, y = u.y * i + v.y * j;
      const px = cx + x, py = cy + y, edge = W + H; // copies wholly off the sheet are left out
      if (px < -edge || py < -edge || px > SIZE + edge || py > SIZE + edge) continue;
      out.push({ x, y });
    }
  }
  return { cx, cy, W, H, list: out, ex, ey, u, v };
}
// Which way a Repeat's copies go, for the arrow on the sheet: from the layer's
// middle, a unit vector, how far apart the copies are along it, and how many of
// them reach the sheet (`on`). Down goes its own way; a grid goes by its rows.
export function repeatLine(layer) {
  const { cx, cy, W, H, u, v, list } = repeatOffsets(layer), { x, y } = layer.repeat.way === 'down' ? v : u, step = Math.hypot(x, y);
  let on = 1;
  for (const o of list) on = Math.max(on, Math.round((o.x * x + o.y * y) / (step * step)) + 1);
  return { from: { x: cx, y: cy }, way: { x: x / step, y: y / step }, step, on, W, H };
}
// → the Angle that sends the copies toward p, in whole degrees unless `exact`
export function repeatAngleTo(layer, p, exact = false) {
  const { cx, cy, ex, ey } = repeatOffsets(layer), x = p.x - cx, y = p.y - cy, k = ex.x * ey.y - ex.y * ey.x || 1;
  const u = (x * ey.y - y * ey.x) / k, v = (ex.x * y - ex.y * x) / k;
  const deg = (layer.repeat.way === 'down' ? Math.atan2(-u, v) : Math.atan2(v, u)) * 180 / Math.PI;
  return (exact ? deg : Math.round(deg)) || 0;
}
// A layer about to be turned: its Repeat's Angle is measured from the layer, so
// turning it would swing the line of copies round too. Call what this gives after
// each turn: the line points where it did, or (swing) goes round with the layer.
export function holdLine(layer) {
  const r = layer.repeat;
  if (!r || r.way === 'scatter') return () => {};
  const { way } = repeatLine(layer);
  return (swing = false) => {
    const { from } = repeatLine(layer);
    layer.repeat = { ...layer.repeat, angle: swing ? r.angle : repeatAngleTo(layer, { x: from.x + way.x, y: from.y + way.y }, true) };
  };
}
// Scattered: the layer, then copies dropped at random (by the seed) on its
// trimmed panels, or anywhere on the sheet, each box at least `space` clear of
// the others. Darts that land too close are thrown again, up to a limit, so
// a crowded panel gets fewer than asked for.
function scattered(layer, r, cx, cy, W, H, ex, ey) {
  const wins = clipPolys(layer);
  let x0 = 0, y0 = 0, x1 = SIZE, y1 = SIZE;
  if (wins.length) {
    const all = wins.flat();
    x0 = Math.min(...all.map(q => q.x)); y0 = Math.min(...all.map(q => q.y));
    x1 = Math.max(...all.map(q => q.x)); y1 = Math.max(...all.map(q => q.y));
  }
  const rand = mulberry32(r.seed);
  // two copies clash when their boxes (along the item's own axes) come closer
  // than `space`; a space below minus the item's size lets them sit anywhere
  // ponytail: by the item's own box, so a randomly turned or sized copy is only roughly kept clear
  const aw = W + r.space, ah = H + r.space, apart = aw > 0 && ah > 0;
  const clash = (q, x, y) => { const dx = x - q.x, dy = y - q.y; return Math.abs(dx * ex.x + dy * ex.y) < aw && Math.abs(dx * ey.x + dy * ey.y) < ah; };
  // copies sorted into squares as wide as the furthest a clash can reach, so
  // a dart is checked only against the copies in the squares round it
  const cell = Math.max(1, Math.hypot(aw, ah)), grid = new Map();
  const at = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
  const put = (q) => { const k = at(q.x, q.y); grid.has(k) ? grid.get(k).push(q) : grid.set(k, [q]); };
  const near = (x, y) => {
    const i = Math.floor(x / cell), j = Math.floor(y / cell);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
      const list = grid.get(a + ',' + b);
      if (list && list.some(q => clash(q, x, y))) return true;
    }
    return false;
  };
  const pts = [{ x: cx, y: cy }];
  put(pts[0]);
  for (let tries = 0; pts.length < r.count && tries < r.count * 30; tries++) {
    const x = x0 + rand() * (x1 - x0), y = y0 + rand() * (y1 - y0);
    if (wins.length && !wins.some(w => contains(w, x, y))) continue;
    if (apart && near(x, y)) continue;
    pts.push({ x, y });
    put(pts[pts.length - 1]);
  }
  return pts.map(q => ({ x: q.x - cx, y: q.y - cy }));
}
// The layer as one copy draws it: in another of the colours, or (a shape)
// as another of the outlines, set on its middle at its size.
const recoloured = new WeakMap(); // a picture → Map(colour → it in that colour)
function lookOf(layer, colour, shape, cx, cy, size) {
  let v = layer;
  if (shape) v = { ...v, shape: 'path', pts: placed(shape, cx, cy, size, layer.turn || 0, { x: layer.repeat.mirrorX, y: layer.repeat.mirrorY }) };
  if (colour && layer.type === 'fill') v = { ...v, color: colour };
  else if (colour) {
    const byColour = recoloured.get(layer.img) || new Map();
    recoloured.set(layer.img, byColour);
    if (!byColour.has(colour)) {
      if (layer.type === 'text') byColour.set(colour, textPicture({ ...layer, textColor: colour }, layer.part, layer.img.res));
      else { // a picture: its outline filled with the colour
        const c = document.createElement('canvas');
        c.width = layer.img.width; c.height = layer.img.height;
        const g = c.getContext('2d', NEAR);
        g.drawImage(layer.img, 0, 0);
        g.globalCompositeOperation = 'source-in';
        g.fillStyle = colour;
        g.fillRect(0, 0, c.width, c.height);
        c.res = layer.img.res; // a picture being bent is drawn small
        byColour.set(colour, c);
      }
    }
    v = { ...v, img: byColour.get(colour) };
  }
  return v;
}
// copy k's colour and outline (0 the layer's own, n the nth extra), and its
// roll for what else varies; the layer itself (k 0) is as it is
export function copyLook(r, k, ns = 1) {
  const roll = mulberry32((r.seed ^ Math.imul(k + 1, 0x9E3779B1)) | 0);
  const pick = (n) => (!k ? 0 : r.mix === 'random' ? Math.floor(roll() * n) : k % n);
  const c = pick(1 + r.colors.length), s = pick(ns);
  return { c, s, roll };
}
// the layer and its copies, each varied as its settings say
// cull: { x0, y0, x1, y1 } on the sheet, or null; copies that land wholly
// outside it are not drawn (they would only be trimmed away)
function drawCopies(ctx, layer, cull = null) {
  const r = layer.repeat;
  if (!r) return drawLayerContent(ctx, layer);
  const { cx, cy, W, H, list } = repeatOffsets(layer);
  const aim = aimOf(r, cx, cy, list), far = Math.max(1, Math.hypot(aim.b.x - aim.a.x, aim.b.y - aim.a.y));
  const ns = isRegionLayer(layer) ? 1 + r.shapes.length : 1;
  const looks = new Map();
  const look = (c, s) => { // each look's outline and fill made once, for all the copies that wear it
    const key = c * 8 + s;
    if (!looks.has(key)) { const v = lookOf(layer, c ? r.colors[c - 1] : null, s ? r.shapes[s - 1] : null, cx, cy, Math.max(W, H)); looks.set(key, [v, (quickCopies && stampOf(v)) || regionPaint(ctx, v)]); }
    return looks.get(key);
  };
  const seen = cull && copySpots(layer);
  const alpha = ctx.globalAlpha, from = layer.carry && layer.carry.from; // carried from one panel: only the copies on it
  list.forEach((o, k) => {
    if (seen) { const q = seen.spots[k], R = seen.reach; if (q.x + R < cull.x0 || q.y + R < cull.y0 || q.x - R > cull.x1 || q.y - R > cull.y1) return; }
    if (from && !contains(from, cx + o.x, cy + o.y)) return;
    const { c, s, roll } = copyLook(r, k, ns);
    if (layer.only && !layer.only.has(c)) return; // the finish map stamps each colour's copies with that colour's finish
    let size = 1, turn = 0;
    if (k && r.rSize) size += (roll() * 2 - 1) * 0.75 * r.rSize / 100;
    if (k && r.rTurn) turn = (roll() * 2 - 1) * Math.PI * r.rTurn / 100 * (r.mirrorX !== r.mirrorY ? -1 : 1); // a mirror image turns each the other way
    const t = Math.min(1, Math.hypot(cx + o.x - aim.a.x, cy + o.y - aim.a.y) / far); // 0 at the aim's start, 1 at its end and beyond
    if (r.shrink) size *= 1 - t;
    const a = r.fadeOut ? 1 - t : 1;
    if (size <= 0.01 || a <= 0.01) return;
    const [v, pre] = look(c, s);
    if (pre && pre.stamp && !turn && size === 1) { // on whole pixels, which is a plain copy
      ctx.globalAlpha = alpha * a;
      ctx.drawImage(pre.stamp, Math.round(pre.x + o.x), Math.round(pre.y + o.y));
      return;
    }
    ctx.save();
    ctx.globalAlpha = alpha * a;
    ctx.translate(cx + o.x, cy + o.y);
    if (turn) ctx.rotate(turn);
    if (size !== 1) ctx.scale(size, size);
    ctx.translate(-cx, -cy);
    if (pre && pre.stamp) ctx.drawImage(pre.stamp, pre.x, pre.y);
    else drawLayerContent(ctx, v, pre);
    ctx.restore();
  });
  ctx.globalAlpha = alpha;
}
// While something is being changed, a repeated picture or text is brought to its
// size on the sheet once and that is laid down for every copy: shrinking the full
// picture again for each was most of a redraw. The picture made once an edit
// settles, the files and the spec map draw each copy from the original.
let quickCopies = false;
const quickly = (draw) => { quickCopies = true; try { return draw(); } finally { quickCopies = false; } };
const stamps = new WeakMap(); // a picture → the last stamp made of it
// → { stamp, x, y }: the layer as it stands on the sheet, cut to what it paints; null when there is none to make
function stampOf(layer) {
  if (isRegionLayer(layer) || !layer.img) return null;
  const { a, b, c, d, e, f } = layerMatrix(layer), { width: w, height: h } = layer.img, ink = inkBox(layer.img);
  const xs = [], ys = [];
  for (const u of [ink.x0, ink.x1]) for (const v of [ink.y0, ink.y1]) { const p = (u - 0.5) * w, q = (v - 0.5) * h; xs.push(a * p + c * q); ys.push(b * p + d * q); }
  const edge = 2 + Math.ceil(Math.hypot(a, b, c, d) * Math.max(w, h) / 256); // the ink is measured on a small copy: a spot of it either way
  const ox = Math.floor(e), oy = Math.floor(f), x = Math.floor(Math.min(...xs)) - edge, y = Math.floor(Math.min(...ys)) - edge;
  const W = Math.ceil(Math.max(...xs)) + edge + 1 - x, H = Math.ceil(Math.max(...ys)) + edge + 1 - y;
  if (!(W * H <= SIZE * SIZE)) return null; // as big as the sheet: nothing to gain
  const key = [a, b, c, d, e - ox, f - oy].join();
  let got = stamps.get(layer.img);
  if (!got || got.key !== key) {
    const stamp = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = stamp.getContext('2d', NEAR);
    g.translate(-x - ox, -y - oy);
    drawLayerContent(g, layer);
    stamps.set(layer.img, got = { key, stamp });
  }
  return { stamp: got.stamp, x: x + ox, y: y + oy };
}
// a shape's fill and outline, or null for anything else
function regionPaint(ctx, layer) {
  if (layer.carPaint || !isRegionLayer(layer)) return null;
  const [rx, ry, rw, rh] = [layer.rx ?? 0, layer.ry ?? 0, layer.rw ?? SIZE, layer.rh ?? SIZE];
  return { style: fillPaintStyle(ctx, layer, rx, ry, rw, rh), path: fillShapePath(layer.shape, rx, ry, rw, rh, layer.pts) };
}
// how far from its middle a copy can leave pixels: the layer (or another of
// its outlines) at any turn, grown by Random size
function copyReach(layer, W, H) {
  const r = layer.repeat;
  const cs = isRegionLayer(layer) ? null : layerCorners(layer), own = cs ? Math.hypot(cs[0].x - cs[2].x, cs[0].y - cs[2].y) : Math.hypot(layer.rw, layer.rh);
  // ponytail: another outline is set in a square of the item's longer side; 1.5 of it leaves room for bend handles past its corners
  const other = r.shapes && r.shapes.length ? Math.max(W, H) * 1.5 : 0;
  return (Math.max(own, Math.hypot(W, H), other) / 2 + lineReach(layer.line)) * (1 + 0.75 * (r.rSize || 0) / 100) + 3;
}
// → { spots, reach }: each copy's middle on the sheet (carried across a seam,
// where it lands), in the order of repeatOffsets' list, and how far it reaches
function copySpots(layer) {
  const { cx, cy, W, H, list } = repeatOffsets(layer), k = layer.carry;
  let reach = copyReach(layer, W, H);
  if (k) { // the most the carry stretches anything
    const T = k.a * k.a + k.b * k.b + k.c * k.c + k.d * k.d, D = k.a * k.d - k.b * k.c;
    reach *= Math.sqrt((T + Math.sqrt(Math.max(0, T * T - 4 * D * D))) / 2);
  }
  const spots = list.map(o => { const x = cx + o.x, y = cy + o.y; return k ? { x: k.a * x + k.c * y + k.e, y: k.b * x + k.d * y + k.f } : { x, y }; });
  return { spots, reach };
}
// the box round a list of outlines, or the sheet
function boxOf(polys) {
  if (!polys.length) return { x0: 0, y0: 0, x1: SIZE, y1: SIZE };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polys) for (const q of poly) { if (q.x < x0) x0 = q.x; if (q.y < y0) y0 = q.y; if (q.x > x1) x1 = q.x; if (q.y > y1) y1 = q.y; }
  return { x0: Math.max(0, x0), y0: Math.max(0, y0), x1: Math.min(SIZE, x1), y1: Math.min(SIZE, y1) };
}

// ---------- painting ----------

const sheet = () => Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
const paintCanvas = sheet(), specCanvas = sheet(), scratch = sheet();
// The paint sheet and the scratch are read back many times for one picture
// (the linear-light mix reads both for every layer). Told so up front, the
// browser keeps them where reading is cheap, instead of fetching each read
// from the graphics card. The first getContext call settles it for good.
paintCanvas.getContext('2d', { willReadFrequently: true });
scratch.getContext('2d', { willReadFrequently: true });
specCanvas.getContext('2d', { willReadFrequently: true });
// the shadow's own buffer: drawLayer is itself called with `scratch` as the target.
// Made when first needed: most liveries have no shadow
let fxScratch = null;

// the layer's own pixels, without opacity, trim or shadow
function drawLayerContent(ctx, layer, pre = null) {
  if (layer.carPaint) { // a car gradient: on each panel with a car line, the strip's colours along that line (mirror.js withCarLines)
    const stops = carStops(layer.car.blocks);
    for (const { clip, p0, p1 } of layer.carPaint) {
      ctx.save();
      ctx.beginPath();
      for (const poly of clip) poly.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.clip();
      const g = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
      for (const s of stops) g.addColorStop(s.at, s.color);
      ctx.fillStyle = stops.length ? g : 'transparent';
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.restore();
    }
    return;
  }
  if (isRegionLayer(layer)) {
    const [rx, ry, rw, rh] = [layer.rx ?? 0, layer.ry ?? 0, layer.rw ?? SIZE, layer.rh ?? SIZE];
    ctx.save();
    if (layer.flipH || layer.flipV) {
      // flip the shape and its gradient within the layer's own rect, so a
      // mirrored triangle or stripe really is a mirror image
      ctx.translate(rx + rw / 2, ry + rh / 2);
      ctx.scale(layer.flipH ? -1 : 1, layer.flipV ? -1 : 1);
      ctx.translate(-(rx + rw / 2), -(ry + rh / 2));
    }
    if (layer.pattern) {
      const ends = [...((layer.patternOn && layer.patternOn.fades) || [])]; // the panels its fade follows an arrow on
      // …and with no arrow on it yet, a panel is solid
      drawPattern(ctx, layer, fadesAlong(layer) ? layer.color : fillPaintStyle(ctx, layer, rx, ry, rw, rh), JSON.stringify([rx, ry, rw, rh, layer.color, layer.fillType, layer.color2, layer.gradAngle, layer.fadeFrom, layer.fadeTo, fadeStops(layer), fadesAlong(layer), ends]),
        new Map(ends.map(([id, { p0, p1 }]) => [id, fillPaintStyle(ctx, { ...layer, fillType: 'linear', fadeFrom: p0, fadeTo: p1 }, rx, ry, rw, rh)])));
    }
    else {
      const { style, path } = pre || regionPaint(ctx, layer);
      ctx.fillStyle = style;
      ctx.fill(path);
      if (layer.line) { // the line round a shape (outline.js): twice as wide as asked, as the shape covers its inner half
        ctx.strokeStyle = style; ctx.lineWidth = layer.line.w * 2;
        ctx.lineJoin = layer.line.sharp ? 'miter' : 'round'; ctx.miterLimit = SHARPEST;
        ctx.stroke(path);
      }
    }
    ctx.restore();
    return;
  }
  // a picture or text: placed by its matrix, about its middle
  const { a, b, c, d, e, f } = layerMatrix(layer), { img } = layer;
  ctx.save();
  ctx.transform(a, b, c, d, e, f);
  ctx.imageSmoothingQuality = 'high'; // the usual way is jagged on one drawn much smaller than it is
  ctx.drawImage(img, -img.width / 2, -img.height / 2, img.width, img.height); // (its size said: an SVG that gives none is drawn at another)
  ctx.restore();
}

// A layer's trim as a list of windows, each a list of { x, y }
export const clipPolys = (layer) => (Array.isArray(layer.clip) ? layer.clip.filter(p => Array.isArray(p) && p.length >= 3) : []);

// A Holographic layer: its outline filled with the holographic colours, then laid
// down as a picture, so its opacity, blend and shadow work as any other's.
// ponytail: one continued over a linked edge has no shadow
const isHolo = (l) => l.material === 'holo';
let holoSheet = null;
const holoPics = new WeakMap(); // tile → it as a canvas, to fill with
function holoFill(ctx, params) {
  const tile = holoTile(resolveParams('holo', params));
  if (!holoPics.has(tile)) {
    const c = Object.assign(document.createElement('canvas'), { width: tile.N, height: tile.N });
    c.getContext('2d').putImageData(new ImageData(tile.rgba, tile.N, tile.N), 0, 0);
    holoPics.set(tile, c);
  }
  return ctx.createPattern(holoPics.get(tile), 'repeat');
}
function drawHolo(ctx, layer) {
  const { x, y, w, h } = paintBox({ ...layer, fx: null });
  if (w <= 0 || h <= 0) return;
  holoSheet ??= document.createElement('canvas');
  holoSheet.width = w; holoSheet.height = h; // (which clears it)
  const c = holoSheet.getContext('2d', NEAR), shade = layer.carry || !layer.img ? null : layer.fx;
  c.translate(-x, -y);
  drawLayer(c, { ...layer, material: null, opacity: 1, blend: null, fx: null });
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = holoFill(c, layer.matParams);
  c.fillRect(x, y, w, h);
  drawLayer(ctx, { type: 'image', img: holoSheet, x: x + w / 2, y: y + h / 2, scale: 1, rotation: 0, opacity: layer.opacity ?? 1, blend: layer.blend, fx: shade, clip: shade && shade.shadow > 0 ? layer.clip : null });
}

// The line round a see-through shape: the shape itself is cut out of it first
let lineSheet = null;
function drawLine(ctx, layer, forSpec) {
  const { x, y, w, h } = paintBox(layer), { repeat: r } = layer;
  if (w <= 0 || h <= 0) return;
  lineSheet ??= document.createElement('canvas');
  lineSheet.width = w; lineSheet.height = h; // (which clears it)
  const c = lineSheet.getContext('2d', NEAR);
  c.translate(-x, -y);
  drawLayer(c, { ...layer, material: null, opacity: 1, blend: null, line: { ...layer.line, cut: false, cutSpec: false } }, true);
  drawLayer(c, { ...layer, material: null, opacity: 1, blend: 'destination-out', line: null, // (its trim left off, or half the shape's edge would stay along it)
    clip: r && r.way === 'scatter' ? layer.clip : null, carry: layer.carry && { ...layer.carry, clip: [], strip: null }, repeat: r && { ...r, fadeOut: false } });
  drawLayer(ctx, { type: 'image', img: lineSheet, x: x + w / 2, y: y + h / 2, scale: 1, rotation: 0, opacity: layer.opacity ?? 1, blend: layer.blend }, forSpec);
}

// A layer with its shadow as it lies on the sheet, for its carried pieces to be
// cut from: made once for all the pieces that share a carry.of (a shadow for
// each piece took seconds, and fell in the wrong place on a turned panel).
let kept = null, keptOf = null;
function shadowed(layer) {
  if (keptOf !== layer.carry.of) {
    if (!kept) { kept = sheet(); kept.getContext('2d', { willReadFrequently: true }); } // read by every piece
    const c = kept.getContext('2d');
    c.clearRect(0, 0, SIZE, SIZE);
    drawLayer(c, { ...layer, blend: null, carry: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, clip: [], from: layer.carry.from } });
    keptOf = layer.carry.of;
  }
  return kept;
}

// Layers clipped to the same one (clip.js), drawn by themselves: cut to where that one is.
// For the spec map and wherever the two are not painted one after the other;
// in the paint they are done together, see paintClipped.
let cutSheet = null, maskOfClip = null, maskFor = null;
function drawCut(ctx, cut, forSpec) {
  const [{ clipSet, blend }] = cut, { layers } = clipSet, box = boxRound(cut);
  if (!layers.length || box.w <= 0 || box.h <= 0) return;
  cutSheet ??= slab(); maskOfClip ??= slab();
  if (maskFor !== clipSet) { // one for all that share it
    maskFor = clipSet;
    const m = maskOfClip.getContext('2d');
    m.clearRect(0, 0, SIZE, SIZE);
    for (const b of layers) drawLayer(m, b, true);
  }
  const c = cutSheet.getContext('2d');
  c.save();
  c.beginPath(); c.rect(box.x, box.y, box.w, box.h); c.clip();
  c.clearRect(box.x, box.y, box.w, box.h);
  for (const l of cut) drawLayer(c, { ...l, clipSet: null, blend: null }, forSpec);
  c.globalCompositeOperation = 'destination-in';
  c.drawImage(maskOfClip, 0, 0);
  c.restore();
  ctx.save();
  if (blend && !forSpec) ctx.globalCompositeOperation = blend;
  ctx.drawImage(cutSheet, box.x, box.y, box.w, box.h, box.x, box.y, box.w, box.h);
  ctx.restore();
}

// One layer drawn onto ctx: trimmed, carried, at its opacity and blend, with
// its shadow. forSpec: for the spec map, where only its outline matters.
export function drawLayer(ctx, layer, forSpec = false) {
  if (layer.clipOn && layer.clipSet) return drawCut(ctx, [layer], forSpec);
  if (!forSpec && layer.copyFinishes && layer.copyFinishes.some(isHolo)) return byCopyFinish(layer).forEach(l => drawLayer(ctx, { ...l, copyFinishes: null }));
  if (!forSpec && isHolo(layer)) return drawHolo(ctx, layer);
  if (layer.line && (layer.line.cut || (forSpec && layer.line.cutSpec))) return drawLine(ctx, layer, forSpec);
  // a shadow is for text and pictures, and for the paint only: it is not part of the design's own outline
  const { fx } = layer;
  const doShadow = !forSpec && fx && fx.shadow > 0 && layer.img && (layer.type === 'image' || layer.type === 'text');
  ctx.save();
  // a copy carried across a seam is trimmed to the panel it is carried onto
  // (carry.clip); its own clip still lays out its scattered copies
  const k = layer.carry;
  const windows = k ? k.clip : clipPolys(layer);
  if (windows.length) {
    // trim: windows fixed on the sheet, one per piece. The layer keeps all of
    // its artwork and can still be moved or scaled underneath; only what
    // falls inside a window shows, in the paint and the spec map alike.
    ctx.beginPath();
    for (const poly of windows) {
      ctx.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
      ctx.closePath();
    }
    ctx.clip();
  }
  if (k && k.strip) { // and to the strip beside its own stretch of the edge
    ctx.beginPath();
    k.strip.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath();
    ctx.clip();
  }
  // carried across a seam onto another panel (mirror.js withSeams): the
  // trim above stays where it is on the sheet, the artwork goes through this
  if (k) ctx.transform(k.a, k.b, k.c, k.d, k.e, k.f);
  const whole = doShadow && k && k.of ? shadowed(layer) : null;
  ctx.globalAlpha = whole ? 1 : layer.opacity;
  if (layer.blend && !forSpec) ctx.globalCompositeOperation = layer.blend; // see blend.js
  if (whole) {
    ctx.drawImage(whole, 0, 0);
  } else if (doShadow) {
    // the layer is drawn once into a buffer; drawn fully off-canvas from
    // there, only its shadow lands in view, beneath the layer itself
    fxScratch ??= sheet();
    const buf = fxScratch.getContext('2d', NEAR);
    buf.clearRect(0, 0, SIZE, SIZE);
    drawCopies(buf, layer); // not culled: a copy just outside the trim can cast its shadow inside
    // drawn from the buffer a whole sheet off to the left, with the shadow
    // pushed a sheet back to the right: only the shadow lands on the sheet
    ctx.save();
    Object.assign(ctx, {
      shadowColor: fx.shadowColor || '#000000',
      shadowBlur: Math.max(0, Math.min(60, fx.shadow)),
      shadowOffsetX: SIZE + (fx.shadowDX ?? 8),
      shadowOffsetY: fx.shadowDY ?? 8,
    });
    ctx.drawImage(fxScratch, -SIZE, 0);
    ctx.restore();
    ctx.drawImage(fxScratch, 0, 0); // and the layer over it
  } else {
    // a Repeat's copies are kept to what shows: the strip it is carried onto, or its trim, or the sheet
    drawCopies(ctx, layer, layer.repeat ? boxOf(k && k.strip ? [k.strip] : windows) : null);
  }
  ctx.restore();
}

// shown in the paint: visible, and not an area that is only in the spec map. One on
// a part (under: true when it keeps the finish that is there, 'own' when it has its own)
// shades the paint too: its weave or flecks, and no colour. Holographic is colour, on any of them
const inPaintMap = (layer) => layer.visible && (!layer.specOnly || !!layer.under || isHolo(layer));

// the extra colours' squares go over everything, so iRacing reads the colours
// set for them; the pitboard's colour goes under the layers, as its background
function paintSwatches(ctx, doc, boards = false) {
  for (const p of doc.swatches || []) {
    if (!!p.points !== boards || p.clear) continue; // clear: "Transparent background", what is under it shows
    ctx.fillStyle = p.color;
    if (!boards) { ctx.fillRect(p.x, p.y, p.w, p.h); continue; }
    ctx.beginPath();
    p.points.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.fill();
  }
}

// The alpha of the paint file when a name plate is see-through: inside its
// outline only the layers over it are solid, as on a pitboard, and its colour
// and the base coat go. A car gradient goes too: it covers the whole sheet, so
// it would fill the glass. Solid everywhere else. null: no such plate.
// (Seen to work on the 992.2's windscreen: clear glass, with the driver's name on it.)
// The one canvas is used again each time: read it before asking for another.
let maskSheet = null, viewSheet = null;
export function seeThroughMask(doc) {
  const plates = (doc.swatches || []).filter(p => p.hole && p.points);
  if (!plates.length) return null;
  const c = (maskSheet ??= sheet()), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, SIZE, SIZE);
  paintStack(ctx, doc.layers.filter((l) => {
    if (!inPaintMap(l) || l.car || l.specOnly) return false;
    const box = paintBox(l); // most layers are nowhere near a plate, and this runs for every frame of a drag
    return plates.some(p => box.x < p.x + p.w && box.x + box.w > p.x && box.y < p.y + p.h && box.y + box.h > p.y);
  }));
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.rect(0, 0, SIZE, SIZE);
  for (const p of plates) { p.points.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); }
  ctx.fill('evenodd');
  return c;
}
// a grey checkerboard, as a fill: what stands for see-through on the screen
export function checkers(ctx, grey = '#c4c8cf') {
  const tile = Object.assign(document.createElement('canvas'), { width: 32, height: 32 }), t = tile.getContext('2d');
  t.fillStyle = '#ffffff'; t.fillRect(0, 0, 32, 32);
  t.fillStyle = grey; t.fillRect(0, 0, 16, 16); t.fillRect(16, 16, 16, 16);
  return ctx.createPattern(tile, 'repeat');
}
// The same for the screen: a grey checkerboard where the paint file is clear,
// to lay over the paint. null: nothing is.
export function seeThroughView(doc) {
  const mask = seeThroughMask(doc);
  if (!mask) return null;
  const c = (viewSheet ??= sheet()), ctx = c.getContext('2d');
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = checkers(ctx);
  for (const p of doc.swatches) if (p.hole && p.points) ctx.fillRect(p.x, p.y, p.w, p.h);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(mask, 0, 0);
  return c;
}

function paintBase(ctx, doc) {
  if (doc.clear) return;
  ctx.fillStyle = doc.baseMaterial === 'holo' ? holoFill(ctx, doc.baseMatParams) : doc.baseColor;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const light = sparkleLight(doc.baseMaterial, doc.baseMatParams);
  if (light) lightenFlecks(ctx, light, { x: 0, y: 0, w: SIZE, h: SIZE }, null);
}

// A sparkle finish whose flecks also lighten the paint (params.bright, 0 to
// 100): → { lights, amount } (see sparkleLights), or null. Carbon that shows
// in the paint too: → { weave, amount }.
let carMap = null; // the map of the livery being painted, which the weave follows
function sparkleLight(material, params) {
  const mat = MATERIALS[material];
  if (mat && mat.tex === 'carbon') {
    const p = resolveParams(material, params), amount = Math.max(0, Math.min(1, p.show / 100));
    return amount ? { weave: weaveOver(p, carMap), amount } : null;
  }
  if (!mat || (mat.tex !== 'flake' && mat.tex !== 'glitter')) return null;
  const p = resolveParams(material, params), amount = Math.max(0, Math.min(1, (p.bright || 0) / 100));
  return amount ? { lights: sparkleLights(mat.tex, p), amount } : null;
}
// White laid over the paint in box, as strong at each pixel as its fleck's
// light times amount times mask (the layer's own alpha there, box-sized; null:
// everywhere), mixed as drawing it would. A weave darkens as well: black, there.
function lightenFlecks(ctx, { lights, weave, amount }, box, mask) {
  if (box.w <= 0 || box.h <= 0) return;
  const img = ctx.getImageData(box.x, box.y, box.w, box.h), d = img.data;
  for (let j = 0, o = 0; j < box.h; j++) for (let i = 0, q = (box.y + j) * SIZE + box.x; i < box.w; i++, o += 4, q++) {
    const tone = weave ? carbonTone(weave.v[q], weave.e[q], amount) : lights[q] / 255 * amount, ink = tone > 0 ? 255 : 0;
    const al = Math.abs(tone) * (mask ? mask[o + 3] / 255 : 1);
    if (!al) continue;
    const da = d[o + 3] / 255, k = da * (1 - al), oa = al + k;
    d[o] = (ink * al + d[o] * k) / oa; d[o + 1] = (ink * al + d[o + 1] * k) / oa; d[o + 2] = (ink * al + d[o + 2] * k) / oa;
    d[o + 3] = oa * 255;
  }
  ctx.putImageData(img, box.x, box.y);
}

// ---------- soft edges mixed in linear light ----------
// A shape's edge is smoothed by mixing its colour with what is underneath in
// the pixels the edge cuts through. Mixing the stored (sRGB) numbers, as the
// canvas does, makes that in-between colour too dark — a grey fringe between
// opposite colours such as red on cyan. Mixing the light the numbers stand
// for, then storing the result, gives the in-between colour the eye expects.
const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
const SRGB = new Uint8Array(4097);
for (let i = 0; i <= 4096; i++) { const l = i / 4096; SRGB[i] = Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055)); }

let linearEdges = false; // on for the length of one renderPaint that asked for it

// Only shapes and text at full strength: their see-through pixels are edges.
// A picture's own transparency, and a layer faded with Opacity, keep the
// ordinary mix people expect from every other paint program.
// (A picture made by merging such layers says so with linearMix, so that it
// keeps the look its parts had.)
function edgesInLinear(layer) {
  return (layer.type === 'fill' || layer.type === 'text' || layer.linearMix) && (layer.opacity ?? 1) === 1 && !layer.blend;
}

// where a layer can leave pixels, as whole-pixel bounds inside the sheet
export function paintBox(layer) {
  let x0 = 0, y0 = 0, x1 = SIZE, y1 = SIZE;
  const fx = layer.fx;
  const k = layer.carry;
  if (!(fx && fx.shadow > 0) && !layer.repeat) { // a shadow, or copies, fall outside the layer's own box
    try {
      const cs = layerCorners(layer).map(q => (k ? { x: k.a * q.x + k.c * q.y + k.e, y: k.b * q.x + k.d * q.y + k.f } : q));
      const xs = cs.map(q => q.x), ys = cs.map(q => q.y), pad = 3 + Math.ceil(lineReach(layer.line) * (k ? Math.hypot(k.a, k.b, k.c, k.d) : 1));
      x0 = Math.max(0, Math.floor(Math.min(...xs)) - pad); y0 = Math.max(0, Math.floor(Math.min(...ys)) - pad);
      x1 = Math.min(SIZE, Math.ceil(Math.max(...xs)) + pad); y1 = Math.min(SIZE, Math.ceil(Math.max(...ys)) + pad);
    } catch { /* no box to be had: the whole sheet */ }
  } else if (!(fx && fx.shadow > 0)) {
    // copies: round each copy's middle (where it is carried to, across a
    // seam), as far as it can reach (copyReach). A whole-sheet box made every
    // accurate redraw of a Repeat read the whole sheet back twice
    try {
      const { spots, reach } = copySpots(layer);
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const q of spots) { a = Math.min(a, q.x); b = Math.min(b, q.y); c = Math.max(c, q.x); d = Math.max(d, q.y); }
      if (spots.length) { x0 = Math.max(0, Math.floor(a - reach)); y0 = Math.max(0, Math.floor(b - reach)); x1 = Math.min(SIZE, Math.ceil(c + reach)); y1 = Math.min(SIZE, Math.ceil(d + reach)); }
    } catch { /* no box to be had: the whole sheet */ }
  }
  // nothing shows outside its trim, shadow included; a carried copy only in its strip of the edge
  // (its panel's whole box made every strip of a Continues layer read back that panel)
  const windows = k ? (k.strip ? [k.strip] : k.clip) : clipPolys(layer);
  if (windows.length) {
    const all = windows.flat();
    x0 = Math.max(x0, Math.floor(Math.min(...all.map(q => q.x))) - 1); y0 = Math.max(y0, Math.floor(Math.min(...all.map(q => q.y))) - 1);
    x1 = Math.min(x1, Math.ceil(Math.max(...all.map(q => q.x))) + 1); y1 = Math.min(y1, Math.ceil(Math.max(...all.map(q => q.y))) + 1);
  }
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

// the box round them all
function boxRound(layers) {
  const bs = layers.map(paintBox).filter(b => b.w > 0 && b.h > 0);
  if (!bs.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y));
  return { x, y, w: Math.max(...bs.map(b => b.x + b.w)) - x, h: Math.max(...bs.map(b => b.y + b.h)) - y };
}

// src (the layer, alone on a clear canvas) laid over ctx within box. Solid
// pixels are copied as they are, so a chosen colour stays exact.
function mixLinearInto(ctx, src, box) {
  if (box.w <= 0 || box.h <= 0) return;
  const s = src.getContext('2d').getImageData(box.x, box.y, box.w, box.h).data;
  const img = ctx.getImageData(box.x, box.y, box.w, box.h), d = img.data;
  let touched = false;
  for (let i = 0; i < s.length; i += 4) {
    const a = s[i + 3];
    if (!a) continue;
    touched = true;
    if (a === 255) { d[i] = s[i]; d[i + 1] = s[i + 1]; d[i + 2] = s[i + 2]; d[i + 3] = 255; continue; }
    const da = d[i + 3], t = a / 255;
    if (da !== 255) {
      // onto a see-through sheet (Merge): the ordinary mix; there is no solid
      // colour underneath to mix light with
      const k = da / 255 * (1 - t), oa = t + k;
      d[i] = (s[i] * t + d[i] * k) / oa; d[i + 1] = (s[i + 1] * t + d[i + 1] * k) / oa; d[i + 2] = (s[i + 2] * t + d[i + 2] * k) / oa;
      d[i + 3] = Math.round(oa * 255);
      continue;
    }
    const u = 1 - t;
    d[i] = SRGB[(LIN[s[i]] * t + LIN[d[i]] * u) * 4096 + 0.5 | 0];
    d[i + 1] = SRGB[(LIN[s[i + 1]] * t + LIN[d[i + 1]] * u) * 4096 + 0.5 | 0];
    d[i + 2] = SRGB[(LIN[s[i + 2]] * t + LIN[d[i + 2]] * u) * 4096 + 0.5 | 0];
  }
  if (touched) ctx.putImageData(img, box.x, box.y);
}

// The same for Linear Dodge (Add): the two colours added, stopping at white, and then faded by
// the layer's own see-through. (The canvas's 'lighter' fades first, so over a light colour a
// faded or soft-edged layer came out too bright.)
export function addInto(ctx, src, box, opacity = 1) {
  if (box.w <= 0 || box.h <= 0 || opacity <= 0) return;
  const s = src.getContext('2d').getImageData(box.x, box.y, box.w, box.h).data;
  const img = ctx.getImageData(box.x, box.y, box.w, box.h), d = img.data;
  let touched = false;
  for (let i = 0; i < s.length; i += 4) {
    if (!s[i + 3]) continue;
    touched = true;
    if (d[i + 3] === 255) { // the usual case, and the same sum worked out shorter
      const k = s[i + 3] * opacity / 255, r = d[i], g = d[i + 1], b = d[i + 2];
      d[i] = r + k * Math.min(s[i], 255 - r); d[i + 1] = g + k * Math.min(s[i + 1], 255 - g); d[i + 2] = b + k * Math.min(s[i + 2], 255 - b);
      continue;
    }
    const a = s[i + 3] / 255 * opacity, under = d[i + 3] / 255, both = a * under, all = a + under - both;
    for (let c = i; c < i + 3; c++) d[c] = (a * (1 - under) * s[c] + both * Math.min(255, s[c] + d[c]) + (1 - a) * under * d[c]) / all; // (rounded as it is stored)
    d[i + 3] = all * 255;
  }
  if (touched) ctx.putImageData(img, box.x, box.y);
}
const adds = (layer) => layer.blend === 'lighter';

// a layer onto the sheet, with its sparkle's lighter flecks over it
function paintLayerInto(ctx, layer) {
  if (!layer.under || isHolo(layer)) paintLayerPaint(ctx, layer);
  const light = sparkleLight(layer.material, layer.matParams);
  if (!light) return;
  // the flecks, only where the layer is: its own pixels, drawn alone on the
  // scratch (free again once the layer is painted), say where
  const box = paintBox(layer), sctx = scratch.getContext('2d');
  sctx.clearRect(box.x, box.y, box.w, box.h);
  drawLayer(sctx, layer, false);
  if (box.w > 0 && box.h > 0) lightenFlecks(ctx, light, box, sctx.getImageData(box.x, box.y, box.w, box.h).data);
  sctx.clearRect(0, 0, SIZE, SIZE);
}
// Layers onto the sheet, back to front (only those shown in the paint). One with
// layers clipped to it right over it is painted together with them. one: how to
// paint any other
function paintStack(ctx, layers, one = paintLayerInto) {
  for (let i = 0; i < layers.length;) {
    const g = groupEnd(layers, i);
    if (g) { paintGroup(ctx, layers.slice(i, g)); i = g; continue; }
    const to = clipEnd(layers, i);
    if (to) { paintClipped(ctx, layers.slice(i, to)); i = to; } else one(ctx, layers[i++]);
  }
}
// where the run of a layer (and the pieces it became) with what is clipped to it ends, or 0: none starts at i
function clipEnd(layers, i) {
  const { clipSet: set, groupSet } = layers[i], mine = (l) => l && l.clipSet === set && l.groupSet === groupSet; // (one in another group is done with that group, see drawCut)
  if (!set || layers[i].clipOn) return 0;
  let j = i, k;
  while (mine(layers[j]) && !layers[j].clipOn) j++;
  for (k = j; mine(layers[k]) && layers[k].clipOn;) k++;
  return k > j ? k : 0;
}
// where the run of layers of one group with a look of its own (group.js) ends, or 0: none starts at i
function groupEnd(layers, i) {
  const set = layers[i].groupSet;
  if (!set) return 0;
  while (i < layers.length && layers[i].groupSet === set) i++;
  return i;
}
// They are made into one picture, cut by the group's mask, which goes down at its
// blend and opacity. Where the blends inside are to reach what is under the group
// (through), the picture is started from what is there.
let groupSheet = null;
function paintGroup(ctx, layers) {
  const { through, mask, blend, opacity } = layers[0].groupSet, { x, y, w, h } = boxRound(layers);
  if (w <= 0 || h <= 0 || opacity <= 0) return;
  groupSheet ??= slab();
  const c = groupSheet.getContext('2d'), own = layers.map(l => ({ ...l, groupSet: undefined }));
  c.clearRect(x, y, w, h);
  if (through) c.drawImage(ctx.canvas, x, y, w, h, x, y, w, h);
  paintStack(c, own);
  if (mask) cutByMask(c, mask, x, y, w, h);
  if (blend === 'lighter') return addInto(ctx, groupSheet, { x, y, w, h }, opacity);
  if (linearEdges && !through && !blend && opacity === 1 && own.every(edgesInLinear)) return mixLinearInto(ctx, groupSheet, { x, y, w, h });
  ctx.save();
  ctx.globalAlpha = opacity;
  if (blend) ctx.globalCompositeOperation = blend;
  ctx.drawImage(groupSheet, x, y, w, h, x, y, w, h);
  ctx.restore();
}
function cutByMask(c, mask, x, y, w, h) {
  c.save();
  c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.globalCompositeOperation = 'destination-in';
  c.transform(...mask.m);
  c.drawImage(mask.img, 0, 0, SIZE, SIZE);
  c.restore();
}
// They are made into one picture, which goes down as the bottom layer would. Laid
// down one by one, a line of the bottom layer's colour would show round the edge.
// (Read and written as pixels, only inside the bottom layer's box: drawing one of
// these sheets onto another copies all 16 MB of it first, which made a drag lag.)
let clipSheet = null, clipOut = null;
function paintClipped(ctx, layers) {
  const base = layers.filter(l => !l.clipOn), { opacity = 1, blend } = base[0];
  if (base.some(l => l.fx && l.fx.shadow > 0)) for (const l of base) paintLayerInto(ctx, l); // for its shadow, which nothing is clipped to
  const box = boxRound(base.map(l => ({ ...l, fx: null })));
  if (box.w <= 0 || box.h <= 0) return;
  clipSheet ??= slab();
  const c = clipSheet.getContext('2d');
  c.clearRect(0, 0, SIZE, SIZE);
  for (const l of base) paintLayerInto(c, { ...l, opacity: 1, blend: null, fx: null });
  // its colours with no soft edge or fade, the clipped layers over them, then its own edge and fade put back
  const img = c.getImageData(box.x, box.y, box.w, box.h), d = img.data, own = new Uint8Array(box.w * box.h);
  for (let i = 0, k = 3; i < own.length; i++, k += 4) if ((own[i] = d[k])) d[k] = 255;
  c.putImageData(img, box.x, box.y);
  for (const l of layers) if (l.clipOn) paintLayerInto(c, { ...l, clipSet: null });
  const out = c.getImageData(box.x, box.y, box.w, box.h), o = out.data;
  for (let i = 0, k = 3; i < own.length; i++, k += 4) o[k] = own[i];
  if (linearEdges && base.every(edgesInLinear)) { c.putImageData(out, box.x, box.y); return mixLinearInto(ctx, clipSheet, box); }
  clipOut ??= document.createElement('canvas');
  clipOut.width = box.w; clipOut.height = box.h;
  clipOut.getContext('2d', { willReadFrequently: true }).putImageData(out, 0, 0);
  if (adds(base[0])) { c.putImageData(out, box.x, box.y); return addInto(ctx, clipSheet, box, opacity); }
  ctx.save();
  ctx.globalAlpha = opacity;
  if (blend) ctx.globalCompositeOperation = blend;
  ctx.drawImage(clipOut, box.x, box.y);
  ctx.restore();
}
function paintLayerPaint(ctx, layer) {
  const add = adds(layer);
  if (!add && (!linearEdges || !edgesInLinear(layer))) return drawLayer(ctx, layer, false);
  // only its box is cleared and read: whatever an earlier layer left outside it is never looked at
  // (clearing the whole sheet for each was most of the time of a Continues layer's many strips)
  const s = scratch.getContext('2d'), box = paintBox(layer);
  s.clearRect(box.x, box.y, box.w, box.h);
  drawLayer(s, add ? { ...layer, blend: null } : layer, false);
  for (const area of mixAreas(layer, box)) (add ? addInto : mixLinearInto)(ctx, scratch, area);
}
// where in box to mix: copies spread thin (scattered, say) leave most of their
// box empty, so only the squares some copy reaches are read back. Each pixel
// is mixed on its own, so mixing a few pieces is the same as mixing the box.
const TILE = 128;
function mixAreas(layer, box) {
  if (!layer.repeat || (layer.fx && layer.fx.shadow > 0) || box.w * box.h < TILE * TILE * 8) return [box];
  let s;
  try { s = copySpots(layer); } catch { return [box]; }
  const nx = Math.ceil(box.w / TILE), ny = Math.ceil(box.h / TILE), hit = new Uint8Array(nx * ny);
  let n = 0;
  for (const q of s.spots) {
    const i0 = Math.max(0, Math.floor((q.x - s.reach - box.x) / TILE)), i1 = Math.min(nx - 1, Math.floor((q.x + s.reach - box.x) / TILE));
    const j0 = Math.max(0, Math.floor((q.y - s.reach - box.y) / TILE)), j1 = Math.min(ny - 1, Math.floor((q.y + s.reach - box.y) / TILE));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!hit[j * nx + i]) { hit[j * nx + i] = 1; n++; }
  }
  if (n > nx * ny * 0.7) return [box]; // nearly all of it: one read is quicker than many
  const out = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!hit[j * nx + i]) continue;
    let e = i; while (e + 1 < nx && hit[j * nx + e + 1]) e++; // a run along the row, read as one
    const x = box.x + i * TILE, y = box.y + j * TILE;
    out.push({ x, y, w: Math.min(box.x + box.w, box.x + (e + 1) * TILE) - x, h: Math.min(TILE, box.y + box.h - y) });
    i = e;
  }
  return out;
}

// The given layers painted in stack order over a transparent sheet, exactly
// as they appear in the paint (tint, opacity, effects and trim included) —
// what Merge bakes into one image. Material-only layers paint nothing.
export function paintLayers(layers, { linearEdges: lin = false } = {}) {
  const c = sheet(), ctx = c.getContext('2d');
  linearEdges = lin; // where one of them lies over another, as in renderPaint
  try {
    paintStack(ctx, layers.filter(inPaintMap));
  } finally { linearEdges = false; }
  return c;
}

// linearEdges: mix the soft edges of shapes and text in linear light (see
// mixLinearInto). Truer, and a good deal slower, so a caller asks for it —
// for what goes to the car, and for the screen once an edit has settled.
// quick: for the screen while something is being changed (see stampOf)
export function renderPaint(doc, { linearEdges: lin = false, quick = false } = {}) {
  if (quick && !quickCopies) return quickly(() => renderPaint(doc, { linearEdges: lin }));
  const ctx = paintCanvas.getContext('2d');
  linearEdges = lin;
  try {
    paintUnder(ctx, doc, doc.layers.filter(l => !l.onPiece));
    paintSwatches(ctx, doc);
    paintPieces(ctx, doc);
  } finally { linearEdges = false; }
  return paintCanvas;
}

// The loose pieces that match the car: each gets what the finished sheet shows
// at its spot (doc.copies, see withPieces in pieces.js). What is put on a piece
// itself (onPiece) goes over that, so it is painted last.
function paintPieces(ctx, doc) {
  copyPieces(ctx, doc.copies);
  for (const l of doc.layers) {
    if (!l.onPiece || !inPaintMap(l)) continue;
    paintStack(ctx, [l]); // (its group's look put on each by itself)
    if (l.after) layAfter(ctx, doc, l, (c, layers) => paintStack(c, layers.filter(inPaintMap)));
  }
}
// A placed part with a colour that paint goes over (l.after, see withPieces): the
// layers put on the car since, by themselves on a clear sheet, copied from its spot onto it.
// ponytail: a blended one lies on the part as plain paint, as there is nothing under it on that sheet
let later = null;
function layAfter(ctx, doc, { after }, draw) {
  later ??= slab();
  const c = later.getContext('2d');
  c.clearRect(0, 0, SIZE, SIZE);
  draw(c, doc.layers.filter(x => !x.onPiece && after.ids.has(String(x.id).replace(/~s\d+\.\d+$/, '')))); // (~s: its pieces carried over a linked edge)
  copyPieces(ctx, after.copies, later);
}
// from: the sheet they are copied off, this one unless told
function copyPieces(ctx, copies, off = ctx.canvas) {
  const s = scratch.getContext('2d');
  for (const { m, clip } of copies || []) {
    // the part of the sheet it takes, read off the box it fills
    const xs = clip[clip.length - 1].map(q => q.x), ys = clip[clip.length - 1].map(q => q.y), k = m.a * m.d - m.b * m.c;
    const from = [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)], [Math.min(...xs), Math.max(...ys)]]
      .map(([x, y]) => [(m.d * (x - m.e) - m.c * (y - m.f)) / k, (m.a * (y - m.f) - m.b * (x - m.e)) / k]);
    const x = Math.max(0, Math.floor(Math.min(...from.map(q => q[0]))) - 2), y = Math.max(0, Math.floor(Math.min(...from.map(q => q[1]))) - 2);
    const w = Math.min(SIZE, Math.ceil(Math.max(...from.map(q => q[0]))) + 2) - x, h = Math.min(SIZE, Math.ceil(Math.max(...from.map(q => q[1]))) + 2) - y;
    if (!(w > 0 && h > 0)) continue;
    s.clearRect(x, y, w, h);
    s.drawImage(off, x, y, w, h, x, y, w, h);
    ctx.save();
    for (const poly of clip) { ctx.beginPath(); poly.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); ctx.clip(); }
    ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(scratch, x, y, w, h, x, y, w, h);
    ctx.restore();
    s.clearRect(x, y, w, h); // left clean for whoever uses it next
  }
}

// a clear sheet, the base coat, the pitboard's colour, then those of `layers`
// shown in the paint
function paintUnder(ctx, doc, layers) {
  carMap = doc.regionMap;
  ctx.clearRect(0, 0, SIZE, SIZE);
  paintBase(ctx, doc);
  paintSwatches(ctx, doc, true);
  paintStack(ctx, layers.filter(inPaintMap));
}

// ---------- painting while layers are dragged ----------
// The layers under and over the ones being dragged stay put, so they are
// painted once into two sheets, kept for the drag only (32 MB). Each frame is
// then those two sheets with the moving layers between them.

const slab = () => {
  const c = sheet();
  c.getContext('2d', { willReadFrequently: true }); // (they are mixed into by the same reads)
  return c;
};

// → { movingIds, below, above, rest }, or null (paint the whole stack instead)
// when a layer that stays sits among the moving ones. A blended layer above them
// needs what is under it, so from the first of those on they are painted each
// frame (rest)
export const buildDragCache = (doc, movingIds) => quickly(() => dragCache(doc, movingIds));
function dragCache(doc, movingIds) {
  // a layer and those clipped to it are painted together, and so is a group with a look: when one moves they all count as moving
  const setsOf = (l) => [l.clipSet && 'c' + l.clipSet.toJSON(), l.groupSet && 'g' + l.groupSet.id].filter(Boolean), sets = new Set();
  const moves = (l) => movingIds.has(l.id) || setsOf(l).some(k => sets.has(k));
  for (let n = -1; n !== sets.size;) { n = sets.size; for (const l of doc.layers) if (moves(l)) setsOf(l).forEach(k => sets.add(k)); }
  const at = doc.layers.flatMap((l, i) => (moves(l) ? [i] : []));
  if (!at.length) return null;
  const lo = at[0], hi = at[at.length - 1];
  if (doc.layers.slice(lo, hi + 1).some(l => !moves(l) && inPaintMap(l))) return null;
  const below = slab(), above = slab();
  paintUnder(below.getContext('2d'), doc, doc.layers.slice(0, lo).filter(l => !l.onPiece));
  const actx = above.getContext('2d'), over = doc.layers.slice(hi + 1).filter(l => !l.onPiece); // (those are painted each frame, see paintPieces)
  const seen = over.filter(inPaintMap), first = seen.findIndex(l => (l.groupSet ? l.groupSet.blend || l.groupSet.through : l.blend)), rest = first === -1 ? [] : seen.slice(first);
  paintStack(actx, first === -1 ? seen : seen.slice(0, first));
  if (!rest.length) paintSwatches(actx, doc);
  return { movingIds, moves, below, above, rest };
}

// The moving layers, a Continues layer's many pieces on one panel under a
// single trim to it: trimming to the outline afresh for each was most of a
// frame. (Not with sparkle or Linear Dodge, which are written past any trim but
// the layer's own.)
function paintMoving(ctx, layers) {
  const trimOf = (l) => (l.carry && l.carry.strip && !adds(l) && !sparkleLight(l.material, l.matParams) ? l.carry.clip : null);
  for (let i = 0; i < layers.length;) {
    const g = groupEnd(layers, i), to = g || clipEnd(layers, i);
    if (to) { (g ? paintGroup : paintClipped)(ctx, layers.slice(i, to)); i = to; continue; }
    const trim = trimOf(layers[i]);
    if (!trim) { paintLayerInto(ctx, layers[i++]); continue; }
    ctx.save();
    ctx.beginPath();
    for (const poly of trim) { poly.forEach((q, n) => (n ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); }
    ctx.clip();
    for (; i < layers.length && trimOf(layers[i]) === trim; i++) paintLayerInto(ctx, { ...layers[i], carry: { ...layers[i].carry, clip: [] } });
    ctx.restore();
  }
}

export function renderPaintWithDrag(doc, { moves, below, above, rest }) {
  const ctx = paintCanvas.getContext('2d');
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.drawImage(below, 0, 0);
  carMap = doc.regionMap;
  quickly(() => {
    paintMoving(ctx, doc.layers.filter(l => moves(l) && !l.onPiece && inPaintMap(l)));
    ctx.drawImage(above, 0, 0);
    if (rest.length) { paintStack(ctx, rest); paintSwatches(ctx, doc); }
    paintPieces(ctx, doc);
  });
  return paintCanvas;
}

// a Repeat whose copies take other colours' finishes (finish.js): a stamp for
// each finish, of only the copies that have it
// ponytail: where copies of two finishes overlap, the later stamp wins, not the copy in front
function byCopyFinish(l) {
  if (!l.copyFinishes) return [l];
  const by = new Map();
  l.copyFinishes.forEach((f, c) => {
    const key = f.material + JSON.stringify(f.params);
    if (!by.has(key)) by.set(key, { ...l, material: f.material, matParams: f.params, only: new Set() });
    by.get(key).only.add(c);
  });
  return [...by.values()];
}
// The spec map: the base coat's finish over the whole sheet, then each
// visible layer's finish in its outline.
export function renderSpec(doc) {
  const ctx = specCanvas.getContext('2d');
  const { tex } = MATERIALS[doc.baseMaterial] || MATERIALS.gloss;
  const base = resolveParams(doc.baseMaterial, doc.baseMatParams);
  ctx.clearRect(0, 0, SIZE, SIZE); // the last map
  ctx.fillStyle = `rgb(${base.met},${base.rough},${base.clear})`;
  if (!doc.clear) ctx.fillRect(0, 0, SIZE, SIZE); // (a sticker has no base coat: see-through but for its own finishes)
  if (tex && !doc.clear) paintSparkle(ctx, tex, base, 0, 0, SIZE, SIZE, doc.regionMap);

  let copied = false; // the loose pieces that match the car take its finish too, before what is put on them
  stampFinishes(ctx, doc, doc.layers, new Set(doc.clear ? [] : [base.clear]), (l) => { if (l.onPiece && !copied) { copyPieces(ctx, doc.copies); copied = true; } });
  if (!copied) copyPieces(ctx, doc.copies);
  return specCanvas;
}
// Carbon or sparkle laid over the finish that is already there: each pixel keeps
// its own three numbers and takes the texture round those. sctx: where, by its alpha.
function textureOver(ctx, sctx, kind, p, x, y, w, h, map) {
  const img = ctx.getImageData(x, y, w, h), d = img.data, mask = sctx.getImageData(x, y, w, h).data;
  const weave = kind === 'carbon' ? weaveOver(p, map) : null, pat = weave ? null : sparklePattern(kind, p), specs = new Map();
  for (let j = 0, o = 0; j < h; j++) for (let i = 0, q = (y + j) * SIZE + x; i < w; i++, o += 4, q++) {
    const k = mask[o + 3] / 255;
    if (!k) continue;
    const met = d[o], rough = d[o + 1];
    const set = (m, r) => { d[o] = met + (m - met) * k; d[o + 1] = rough + (r - rough) * k; };
    if (weave) {
      const key = met << 8 | rough;
      let spec = specs.get(key);
      if (!spec) specs.set(key, spec = carbonSpec({ ...p, met, rough }));
      spec(weave.v[q], weave.e[q], set);
    } else set(met + (255 - met) * pat.a[q] / 255, clamp255(rough * pat.b[q] / 255 + pat.n[q]));
  }
  ctx.putImageData(img, x, y);
}
// layers in any colour, for their outlines alone: no shadow
function outlines(ctx, layers) {
  for (let a = 0, b; a < layers.length; a = b) {
    const { clipSet, clipOn } = layers[a];
    b = a + 1;
    if (!clipOn) { drawLayer(ctx, layers[a], true); continue; }
    while (b < layers.length && layers[b].clipOn && layers[b].clipSet === clipSet) b++; // clipped to the same layer: cut once
    drawCut(ctx, layers.slice(a, b), true);
  }
}
// Clearcoat is off at 0 but shiniest at 16, so a soft edge between none and a dull
// one passed through the shiniest on its way: a bright line round the shape in the
// sim. So an edge pixel's metallic and roughness are mixed, but its clearcoat is the
// one or the other's, whichever covers more of it.
// d: the finishes there, s: those laid over them (pixels, as getImageData gives), d is changed.
// clears: the only clearcoats s has, or empty when they are not known
// ponytail: a layer faded under half keeps the clearcoat that is under it
export function layFinish(d, s, clears = []) {
  const near = new Uint8Array(256).map((_, v) => (clears.length ? clears.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a)) : v));
  for (let i = 0; i < d.length; i += 4) {
    const k = s[i + 3] / 255;
    if (!k) continue;
    const under = d[i + 3] / 255 * (1 - k), all = k + under;
    d[i] = Math.round((s[i] * k + d[i] * under) / all);
    d[i + 1] = Math.round((s[i + 1] * k + d[i + 1] * under) / all);
    if (k >= under) d[i + 2] = near[s[i + 2]];
    d[i + 3] = Math.round(all * 255);
  }
}
// The clearcoats in a sticker's finishes: those with a solid spot somewhere. The others are
// from soft edges, its own or from being drawn at another size
export function solidClears(d, w, h) {
  const out = new Set();
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = (y * w + x) * 4, v = d[i + 2];
    if (out.has(v)) continue;
    let same = true;
    for (let b = -1; same && b < 2; b++) for (let a = -1; same && a < 2; a++) { const j = i + (b * w + a) * 4; same = d[j + 2] === v && d[j + 3] === 255; }
    if (same) out.add(v);
  }
  return [...out];
}
const clearsKept = new WeakMap(); // a sticker's picture of its finishes → its clearcoats
function clearsOf({ specImg, specFlat }) {
  const img = specFlat || specImg;
  if (!clearsKept.has(img)) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', NEAR);
    g.drawImage(img, 0, 0);
    clearsKept.set(img, solidClears(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height));
  }
  return clearsKept.get(img);
}
// each visible layer's finish stamped in its outline, back to front. clears: the clearcoats
// there so far, added to as it goes. before(layer): called ahead of each run
function stampFinishes(ctx, doc, layers, clears, before = () => {}) {
  // Layers are stamped in runs: neighbours in the stack that carry the very
  // same finish go down as one silhouette, filled once. A livery of many
  // shapes (every panel filled) is mostly one finish, so
  // it is a few stamps instead of one for each layer. Stamping the same
  // finish twice where shapes overlap gives the same result as stamping their
  // joined silhouette once, so nothing changes in what is made. Each stamp
  // touches only the box its layers lie in.
  const sctx = scratch.getContext('2d');
  sctx.clearRect(0, 0, SIZE, SIZE);
  // (one clipped to a blended layer is blended with it: see paintClipped)
  const keeps = (l) => !l.after && (keepsFinish(l) || (l.clipOn && !l.finishOwn && !!l.clipSet && l.clipSet.layers.some(b => b.blend))
    || (!!l.groupSet && !!l.groupSet.blend && !l.finishOwn && !l.car && !l.specOnly)); // and so is one in a blended group
  const stamped = layers.filter(l => l.visible && !keeps(l)).flatMap(byCopyFinish);
  const finishKey = (l) => (l.after || l.specImg ? l.id : '') + (l.specImg ? 'sticker|' : '') + (l.under === true ? 'under|' : '') + (l.onPiece ? 'on|' : '') + (l.material || 'gloss') + '|' + JSON.stringify(l.matParams || null);
  for (let i = 0; i < stamped.length;) {
    const layer = stamped[i], key = finishKey(layer);
    let j = i + 1;
    while (j < stamped.length && finishKey(stamped[j]) === key) j++;
    // a sticker's finishes are a picture of their own, laid where its paint is
    const run = stamped.slice(i, j).map(l => (l.specImg ? { ...l, img: l.specImg } : l.cutSpec ? { ...l, img: l.cutSpec, part: 'ring' } : l));
    i = j;
    before(layer);
    const mat = MATERIALS[layer.material] || MATERIALS.gloss;
    const p = resolveParams(layer.material, layer.matParams);
    // the box round the run
    let x0 = SIZE, y0 = SIZE, x1 = 0, y1 = 0;
    for (const l of run) { const bx = paintBox(l); x0 = Math.min(x0, bx.x); y0 = Math.min(y0, bx.y); x1 = Math.max(x1, bx.x + bx.w); y1 = Math.max(y1, bx.y + bx.h); }
    const w = x1 - x0, h = y1 - y0;
    if (w <= 0 || h <= 0) continue;
    // the run's shapes in any colour, then their insides set to the finish's
    // three numbers, with sparkle laid on top for flake and glitter
    for (let a = 0, b; a < run.length; a = b) {
      const g = groupEnd(run, a), set = g && run[a].groupSet;
      b = g || a + 1;
      if (!set || (!set.mask && set.opacity === 1)) { while (!g && b < run.length && !run[b].groupSet) b++; outlines(sctx, run.slice(a, b)); continue; }
      const bx = boxRound(run.slice(a, b)); // a masked or faded group's: cut and faded as in the paint
      if (bx.w <= 0 || bx.h <= 0) continue;
      groupSheet ??= slab();
      const c = groupSheet.getContext('2d');
      c.clearRect(bx.x, bx.y, bx.w, bx.h);
      outlines(c, run.slice(a, b));
      if (set.mask) cutByMask(c, set.mask, bx.x, bx.y, bx.w, bx.h);
      sctx.save();
      sctx.globalAlpha = set.opacity;
      sctx.drawImage(groupSheet, bx.x, bx.y, bx.w, bx.h, bx.x, bx.y, bx.w, bx.h);
      sctx.restore();
    }
    if (layer.under === true && !isHolo(layer)) {
      if (mat.tex) textureOver(ctx, sctx, mat.tex, p, x0, y0, w, h, doc.regionMap);
      sctx.clearRect(x0, y0, w, h);
      continue;
    }
    if (!layer.specImg) {
      sctx.save();
      sctx.globalCompositeOperation = 'source-in';
      // only inside the box: outside it there is nothing of this run to fill
      sctx.beginPath(); sctx.rect(x0, y0, w, h); sctx.clip();
      sctx.fillStyle = `rgb(${p.met},${p.rough},${p.clear})`;
      sctx.fillRect(x0, y0, w, h);
      sctx.restore();
      if (mat.tex) paintSparkle(sctx, mat.tex, p, x0, y0, w, h, doc.regionMap);
    }
    const own = layer.specImg ? clearsOf(layer) : [p.clear];
    for (const v of own) clears.add(v);
    if (clears.size > 1 || !own.length) {
      const img = ctx.getImageData(x0, y0, w, h);
      layFinish(img.data, sctx.getImageData(x0, y0, w, h).data, own);
      ctx.putImageData(img, x0, y0);
    } else ctx.drawImage(scratch, x0, y0, w, h, x0, y0, w, h); // one clearcoat all over: nothing to keep apart
    sctx.clearRect(x0, y0, w, h); // left clean for the next run
    if (layer.after) layAfter(ctx, doc, layer, (c, over) => stampFinishes(c, doc, over, clears));
  }
}

// ---------- picking ----------

// a sheet point in a picture or text layer's own pixels, from its middle
export function toLocal(layer, px, py) {
  const { x, y } = layerMatrix(layer).inverse().transformPoint(new DOMPoint(px, py));
  return { x, y };
}

// a layer's four corners on the sheet, clockwise from its top left (for the
// selection box and its handles)
export function layerCorners(layer) {
  if (isRegionLayer(layer)) {
    const { rx = 0, ry = 0, rw = SIZE, rh = SIZE } = layer;
    return [[rx, ry], [rx + rw, ry], [rx + rw, ry + rh], [rx, ry + rh]].map(([x, y]) => ({ x, y }));
  }
  const m = layerMatrix(layer), w = layer.img.width / 2, h = layer.img.height / 2;
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => {
    const q = m.transformPoint(new DOMPoint(x, y));
    return { x: q.x, y: q.y };
  });
}

// ---------- saving and loading ----------

// The livery as plain data, ready for JSON (format overspray/1). Pictures go
// as their data URLs, the template as its picture only.
export function serializeDoc(doc) {
  return {
    format: 'overspray/1',
    name: doc.name, target: doc.target, customNumber: !!doc.customNumber, car: doc.car || null,
    clear: doc.clear ? true : undefined, // a sticker's, see createDoc
    border: (doc.clear && cleanBorder(doc.border)) || undefined, // the line round a sticker, see border.js
    cover: (doc.clear && cleanCover(doc.cover)) || undefined, // Crystal or Sparkle over all of it, see cover.js
    baseColor: doc.baseColor, baseMaterial: doc.baseMaterial, baseMatParams: doc.baseMatParams || null,
    template: doc.template ? doc.template.src : null,
    kit: doc.kit || null,
    customFonts: (doc.customFonts || []).map(({ name, data }) => ({ name, data })),
    regionMap: doc.regionMap || null,
    mapFrom: doc.mapFrom || undefined, // where its map came from: { name, sha (its version) } a shared one, { file } a file, neither the template; and sum, to tell if it was changed here. See maplib.js
    mapNo: doc.mapNo || undefined, // the version of the shared map turned down, so it is not offered again
    mapBefore: doc.mapBefore || undefined, // the map a shared one took the place of, for Swap back: { map (as text, which undo steps share), from (its mapFrom) }
    palette: cleanPalette(doc.palette),
    baseRef: doc.baseRef || null,
    swatches: doc.swatches || [],
    googleFonts: (doc.googleFonts || []).filter(f => typeof f === 'string' && f).slice(0, 60),
    finishRules: cleanFinishRules(doc.finishRules),
    groups: (doc.groups || []).map(g => ({ id: g.id, name: g.name, collapsed: !!g.collapsed, ...(g.turn ? { turn: g.turn } : {}),
      ...(g.blend ? { blend: g.blend } : {}), ...((g.opacity ?? 1) < 1 ? { opacity: g.opacity } : {}), // its look, see group.js
      ...(g.mask ? { mask: { src: g.mask.src, m: g.mask.m, ...(g.mask.off ? { off: true } : {}) } } : {}) })),
    // every field for every kind of layer: what a kind does not use is left
    // undefined (and so out of the JSON) or saved as its empty default
    layers: doc.layers.map(l => ({
      id: l.id, type: l.type, name: l.name, groupId: l.groupId || null,
      visible: l.visible, locked: !!l.locked, opacity: l.opacity, blend: l.blend || null,
      clipTo: l.clipTo || undefined, // the id of the layer it is clipped to, see clip.js
      material: l.material, matParams: l.matParams || null, specOnly: !!l.specOnly,
      fx: l.fx || null,
      // a shape's fill
      color: l.color, shape: l.shape, fillType: l.fillType, color2: l.color2, gradAngle: l.gradAngle,
      colorRef: l.colorRef || undefined,
      // painted on its twin panel (or across its centreline) as well; the
      // mirror image is worked out when painting, see mirror.js withMirrors
      mirrored: l.mirrored ? true : undefined,
      // text and pictures keep reading the right way on the other side unless
      // this asks for a true mirror image
      mirrorFlip: l.mirrorFlip ? true : undefined,
      // what hangs over a linked edge of its panel is painted on the panel
      // that edge meets, see mirror.js withSeams
      continues: l.continues || undefined, // the id of the panel it belongs to
      // its finish was chosen for this layer itself, so it does not follow a
      // colour's finish rule (see finish.js)
      finishOwn: l.finishOwn ? true : undefined,
      under: (l.specOnly && l.under) || undefined, // an area on a part, over all its paint: true when it only adds carbon or sparkle to the finish that is there, 'own' with a finish of its own
      paintOver: l.paintOver ? true : undefined, // a part's colour that later paint goes over (see pieces.js)
      board: l.board || undefined, // the pitboard or name plate it is on, by name: it stays inside it and is listed under it, on the Parts tab (see pieces.js boardOf)
      keepColour: l.keepColour ? true : undefined, // a logo whose owner wants its colours left alone
      credits: Array.isArray(l.credits) && l.credits.length ? l.credits : undefined, // see cleanCredits
      repeat: l.repeat || undefined, // copies in a line or a grid, see repeatOffsets
      // a picture with parts turned off: the whole one, and a pixel inside each
      // part that is off, so they can be turned on again (see parts.js)
      whole: l.whole || undefined, off: l.whole ? l.off : undefined,
      linearMix: l.linearMix ? true : undefined, // a merged picture whose soft pixels mix as its parts' did
      pts: Array.isArray(l.pts) ? l.pts.map((q) => { const o = { x: q.x, y: q.y }; if (q.c) o.c = { x: q.c.x, y: q.c.y }; if (q.m) o.m = true; return o; }) : undefined,
      band: l.band ? { start: l.band.start, end: l.band.end } : undefined, // the ends it was drawn with, see bandOf in shapes.js
      turn: l.type === 'fill' && l.turn ? l.turn : undefined, // the angle a shape's frame stands at, in degrees
      fadeFrom: l.fadeFrom ? { x: l.fadeFrom.x, y: l.fadeFrom.y } : undefined,
      fadeTo: l.fadeTo ? { x: l.fadeTo.x, y: l.fadeTo.y } : undefined,
      fadeStyle: l.fadeStyle === 'radial' || l.fadeStyle === 'linear' ? l.fadeStyle : undefined,
      colorMid: l.colorMid ?? null, midPos: l.midPos ?? 0.5,
      stops: Array.isArray(l.stops) && l.stops.length ? l.stops.map(o => ({ color: o.color, at: o.at })) : undefined,
      car: l.car ? cleanCar(l.car) : undefined, // a car gradient, see carStops
      pattern: l.pattern ? cleanPattern(l.pattern) : undefined, // see patterns.js
      along: l.pattern ? cleanAlong(l.along) : undefined,
      src: l.src, // a picture's pixels, or text's as last drawn
      specSrc: l.specSrc || undefined, sticker: l.sticker || undefined, // a sticker: its finishes as a picture, and where it came from (see createSticker)
      // text
      text: l.text, font: l.font, fontSize: l.fontSize, italic: l.italic, letterSpacing: l.letterSpacing,
      textColor: l.textColor, outlineColor: l.outlineColor, outlineWidth: l.outlineWidth, outlineCorner: l.outlineCorner === 'sharp' ? 'sharp' : undefined, // (a shape's too, see outline.js)
      fontWeight: l.fontWeight || undefined, lineSpacing: l.lineSpacing || undefined, align: l.align || undefined,
      curve: l.curve || 0,
      // where it sits: a picture or text's middle, size, turn and flips; a shape's box
      x: l.x, y: l.y, scale: l.scale, scaleY: l.scaleY ?? null, rotation: l.rotation, flipH: l.flipH, flipV: l.flipV,
      rx: l.rx, ry: l.ry, rw: l.rw, rh: l.rh,
      // trim window (see drawLayer), absolute doc space
      clip: clipPolys(l).length ? clipPolys(l).map(p => p.map(q => ({ x: q.x, y: q.y }))) : null,
      // the spot picked in each window: says which region (and half) it is
      clipAt: [].concat(l.clipAt || []).map(q => ({ x: q.x, y: q.y })),
    })),
  };
}

// finish rules, cleaned: a 6-digit hex and a material the engine knows
export function cleanFinishRules(rules) {
  if (!Array.isArray(rules)) return [];
  const seen = new Set();
  return rules
    .filter(r => r && /^#[0-9a-f]{6}$/i.test(r.color || '') && MATERIALS[r.material])
    .map(r => {
      const out = { color: r.color.toLowerCase(), material: r.material };
      // the finish's own numbers, when it has been tweaked or carries sparkle
      const p = {};
      for (const k of ['met', 'rough', 'clear', 'density', 'scale', 'contrast', 'bright', 'weave', 'show', 'across', 'style', 'level']) if (r.params && Number.isFinite(r.params[k])) p[k] = r.params[k];
      if (Object.keys(p).length) out.params = p;
      return out;
    })
    .filter(r => !seen.has(r.color) && seen.add(r.color));
}

// the livery's saved colours, cleaned: { id, name, color } with a 6-digit hex
export function cleanPalette(palette) {
  if (!Array.isArray(palette)) return [];
  return palette
    .filter(c => c && typeof c.id === 'string' && /^#[0-9a-f]{6}$/i.test(c.color || ''))
    .map(c => ({ id: c.id, name: String(c.name || 'Colour').slice(0, 40), color: c.color.toLowerCase(), ...(typeof c.from === 'string' ? { from: c.from.slice(0, 40) } : {}) })); // from: the palette that added it
}

// A palette file, read: one palette { name, colors: [{ name, color }], fonts? },
// a list of them, or just a list of colours ('#ff0000' or { name, color }).
// fonts: { google: [names], custom: [{ name, data (base64) }] }, left out when none.
// → the palettes in it that have a colour or a font, each colour a 6-digit hex.
// `fallback`: the name for one that has none, such as the file's name.
// The black tape by the bonnet pins on some NASCARs, small squares on the bonnet
// itself: one can be left unpainted (clear), so the livery shows there
export const isTape = (s) => !s.points && /\btape\b/i.test(s.name);
// The car's extra colours whose square is the odd one out on its template layer: the
// rest share one size and this one is another. The Chevrolet SS's Hoodpin Tape
// is four 6 x 22 strips by the bonnet pins and one 39 x 26 block, and the
// Camry's Tape the same; what that block colours has not been found on the car.
// Squares within 2 px count as one size. Areas (pitboard, name plate) are left out.
// → a Set of indexes into swatches
export function strayExtras(swatches) {
  const out = new Set(), layers = new Map();
  (Array.isArray(swatches) ? swatches : []).forEach((s, i) => {
    if (!s || s.points || !Number.isFinite(s.w) || !Number.isFinite(s.h)) return;
    const key = String(s.name).replace(/\s+\d+$/, '');
    if (!layers.has(key)) layers.set(key, []);
    layers.get(key).push({ i, w: s.w, h: s.h });
  });
  const same = (a, b) => Math.abs(a.w - b.w) <= 2 && Math.abs(a.h - b.h) <= 2;
  for (const list of layers.values()) {
    if (list.length < 3) continue;
    const odd = list.filter((a) => list.filter((b) => same(a, b)).length === 1);
    const rest = list.filter((a) => !odd.includes(a));
    if (odd.length === 1 && rest.every((a) => same(a, rest[0]))) out.add(odd[0].i);
  }
  return out;
}

export function readPalettes(data, fallback = 'Palette') {
  const hex = (v) => (typeof v === 'string' && /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim()) ? '#' + v.trim().replace('#', '').replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3').toLowerCase() : null);
  const colours = (list) => (Array.isArray(list) ? list : [])
    .map((c, k) => ({ name: String((c && c.name) || 'Colour ' + (k + 1)).slice(0, 40), color: hex(typeof c === 'string' ? c : c && c.color) }))
    .filter((c) => c.color);
  const list2 = (v) => (Array.isArray(v) ? v : []);
  const fonts = (f) => ({
    google: [...new Set(list2(f && f.google).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 60)))],
    custom: list2(f && f.custom).filter((x) => x && typeof x.name === 'string' && x.name && typeof x.data === 'string' && x.data).map((x) => ({ name: x.name.slice(0, 60), data: x.data })),
  });
  const one = (p, k) => {
    const out = { name: String(p.name || (k ? fallback + ' ' + (k + 1) : fallback)).slice(0, 40), colors: colours(p.colors) }, f = fonts(p.fonts);
    return f.google.length || f.custom.length ? { ...out, fonts: f } : out;
  };
  const list = Array.isArray(data) ? (data.some((x) => x && Array.isArray(x.colors)) ? data : [{ colors: data }])
    : data && Array.isArray(data.palettes) ? data.palettes : data ? [data] : [];
  return list.filter((p) => p && typeof p === 'object').map(one).filter((p) => p.colors.length || p.fonts);
}

// a saved 'path' outline, cleaned: finite points only, and none if too few
function shapePts(pts) {
  if (!Array.isArray(pts)) return null;
  const ok = (q) => q && Number.isFinite(q.x) && Number.isFinite(q.y);
  const out = pts.filter(ok).map((q) => { const o = { x: q.x, y: q.y }; if (ok(q.c)) o.c = { x: q.c.x, y: q.c.y }; if (q.m) o.m = true; return o; });
  if (out.length) delete out[0].m;
  return out.length >= 3 ? out : null;
}

// A picture already loaded is handed back, not decoded again: every undo and
// redo reloads the whole livery, and its template alone is 16 MB decoded, with
// more made from it (the line overlays are kept by which picture they came
// from). Only pictures still in use are kept: one no layer holds any more (a
// deleted logo) is let go, and decoded again from its saved copy if an undo
// brings it back.
const imageCache = new Map(); // src → promise while it decodes, then a WeakRef to the image
// a picture stored in the livery itself, not fetched from an address
// a saved group's look (see group.js): its blend, opacity and mask, those it has
async function groupLook({ blend, opacity, mask }) {
  const out = {};
  if (blend === 'normal' || cleanBlend(blend)) out.blend = blend;
  if (Number.isFinite(opacity) && opacity < 1) out.opacity = Math.max(0, opacity);
  if (mask && typeof mask.src === 'string' && inFile(mask.src)) {
    const img = await loadImage(mask.src).catch(() => null), { m } = mask;
    if (img) out.mask = { img, src: mask.src, m: Array.isArray(m) && m.length === 6 && m.every(Number.isFinite) ? m : [1, 0, 0, 1, 0, 0], ...(mask.off ? { off: true } : {}) };
  }
  return out;
}
const inFile = (src) => /^data:/i.test(src);

export function loadImage(src) {
  for (const [k, v] of imageCache) if (v instanceof WeakRef && !v.deref()) imageCache.delete(k);
  const had = imageCache.get(src);
  if (had) return had instanceof WeakRef ? Promise.resolve(had.deref()) : had;
  const made = decodeImage(src);
  imageCache.set(src, made);
  made.then((img) => imageCache.set(src, new WeakRef(img)), () => imageCache.delete(src));
  return made;
}
function decodeImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    // a picture from another site must come with CORS, or drawing it taints
    // the paint canvas and every export fails; this site's own pictures, blob:
    // and data: URLs need nothing
    if (/^https?:/i.test(src) && !src.startsWith(location.origin)) img.crossOrigin = 'anonymous';
    img.src = src;
  });
}

// a saved shadow, its missing numbers filled in as the panel shows them
const normalizeFx = (fx) => (fx && typeof fx === 'object'
  ? { shadow: fx.shadow ?? 0, shadowDX: fx.shadowDX ?? 8, shadowDY: fx.shadowDY ?? 8, shadowColor: hexc(fx.shadowColor, '#000000') }
  : null);

// A saved livery (see serializeDoc) back as a document. Anything broken is
// left out rather than failing the whole load: a bad region map, a layer that
// will not load, a group with no layers left in it.
export async function deserializeDoc(data) {
  const doc = createDoc();
  Object.assign(doc, {
    name: data.name || doc.name,
    target: ['car', 'helmet', 'suit'].includes(data.target) ? data.target : 'car',
    customNumber: !!data.customNumber,
    car: typeof data.car === 'string' && data.car ? data.car : null,
    clear: !!data.clear,
    border: data.clear ? cleanBorder(data.border) : null,
    cover: data.clear ? cleanCover(data.cover) : null,
    baseColor: hexc(data.baseColor, doc.baseColor),
    baseMaterial: data.baseMaterial || doc.baseMaterial,
    baseMatParams: data.baseMatParams || null,
  });
  // decoded only when its lines are drawn, and let go again after (app.js templateLines)
  if (typeof data.template === 'string' && inFile(data.template)) doc.template = { img: null, src: data.template };
  // the kit's decals and boxes: pictures (PNG data URLs) and where they sit; a broken one is left out
  const kitPic = (p) => (p && typeof p.src === 'string' && p.src.startsWith('data:image/png') && [p.x, p.y, p.w, p.h].every(v => Number.isFinite(v))
    ? { src: p.src, x: p.x, y: p.y, w: p.w, h: p.h } : null);
  if (data.kit && typeof data.kit === 'object') {
    const sets = (Array.isArray(data.kit.sets) ? data.kit.sets : []).slice(0, 40)
      .map(p => { const k = kitPic(p); return k && { name: typeof p.name === 'string' && p.name ? p.name.slice(0, 60) : 'Decals', ...k }; }).filter(Boolean);
    const boxes = kitPic(data.kit.boxes);
    if (sets.length || boxes) doc.kit = { sets, boxes };
  }
  try {
    if (data.regionMap) doc.regionMap = parseRegionMap(data.regionMap);
  } catch { /* a broken map is dropped */ }
  const str = (v) => typeof v === 'string' && !!v;
  const from = (f) => (!f || !str(f.sum) ? null : str(f.name) && str(f.sha) ? { name: f.name, sha: f.sha, sum: f.sum } : str(f.file) ? { file: f.file.slice(0, 200), sum: f.sum } : { sum: f.sum });
  if (doc.regionMap) {
    doc.mapFrom = from(data.mapFrom);
    doc.mapNo = str(data.mapNo) ? data.mapNo : null;
    if (data.mapBefore && str(data.mapBefore.map)) doc.mapBefore = { map: data.mapBefore.map, from: from(data.mapBefore.from) };
  }
  doc.palette = cleanPalette(data.palette);
  doc.finishRules = cleanFinishRules(data.finishRules);
  doc.googleFonts = Array.isArray(data.googleFonts) ? data.googleFonts.filter(f => typeof f === 'string' && f).slice(0, 60) : [];
  doc.baseRef = doc.palette.some(c => c.id === data.baseRef) ? data.baseRef : null;
  const n = (v) => Math.max(0, Math.min(SIZE, Math.round(+v) || 0));
  const sw = data.swatches || data.pitbox; // (saved as pitbox before the cockpit colour came)
  doc.swatches = (Array.isArray(sw) ? sw : []).slice(0, 24)
    .filter(p => p && /^#[0-9a-f]{6}$/i.test(p.color))
    .map((p, i, all) => ({ name: typeof p.name === 'string' && p.name ? p.name.slice(0, 40) : all.length > 1 ? `Pit box ${i + 1}` : 'Pit box', x: n(p.x), y: n(p.y), w: n(p.w), h: n(p.h), color: p.color, ref: doc.palette.some(c => c.id === p.ref) ? p.ref : null,
      ...(Array.isArray(p.points) && p.points.length >= 3 ? { points: p.points.slice(0, 2000).map(q => ({ x: n(q && q.x), y: n(q && q.y) })), ...(p.clear ? { clear: true } : {}), ...(p.hole ? { hole: true } : {}) } : p.clear && isTape(p) ? { clear: true } : {}) }));
  // the livery's own fonts go live first, so its text is drawn in them
  doc.fontWarnings = []; // fonts that would not load: their text is drawn in a stand-in
  doc.missingPictures = []; // names of picture layers that would not load: kept blank, see below
  doc.webPictures = [];     // …and of those at a web address, which are never loaded
  for (const f of data.customFonts || []) {
    if (!f?.name || !f.data) continue;
    doc.customFonts.push({ name: f.name, data: f.data }); // kept even if it fails, so saving again does not lose it
    await registerCustomFont(f.name, f.data).catch(() => doc.fontWarnings.push(f.name));
  }
  // what every kind of layer reads the same way, and where a picture or text sits
  const common = (l, type, name) => ({
    id: l.id || newId(), type, name: l.name || name,
    visible: l.visible !== false, locked: !!l.locked, opacity: l.opacity ?? 1, blend: cleanBlend(l.blend),
    material: l.material || 'gloss', matParams: l.matParams || null, specOnly: !!l.specOnly,
  });
  const placing = (l) => ({
    x: l.x ?? SIZE / 2, y: l.y ?? SIZE / 2,
    scale: l.scale ?? 1, scaleY: Number.isFinite(l.scaleY) ? l.scaleY : null,
    rotation: l.rotation ?? 0, flipH: !!l.flipH, flipV: !!l.flipV,
  });
  for (const l of data.layers || []) {
    try {
      if (l.type === 'fill') {
        doc.layers.push({
          ...createFillLayer(hexc(l.color, '#e8e6e1')),
          ...common(l, 'fill', 'fill'),
          shape: l.shape || 'rect',
          pts: shapePts(l.pts),
          band: l.band && BAND_ENDS[l.band.start] && BAND_ENDS[l.band.end] ? { start: l.band.start, end: l.band.end } : undefined,
          turn: Number.isFinite(l.turn) ? l.turn : 0,
          colorRef: typeof l.colorRef === 'string' ? l.colorRef : null,
          fillType: l.fillType || 'solid', color2: hexc(l.color2, '#101114'),
          colorMid: hexc(l.colorMid, null), midPos: l.midPos ?? 0.5,
          stops: Array.isArray(l.stops) ? l.stops.filter(o => o && hexc(o.color) && Number.isFinite(o.at)).slice(0, 8).map(o => ({ color: o.color, at: o.at })) : [],
          gradAngle: l.gradAngle ?? 0,
          pattern: cleanPattern(l.pattern), along: l.pattern ? cleanAlong(l.along) : undefined,
          car: cleanCar(l.car),
          rx: l.rx ?? 0, ry: l.ry ?? 0, rw: l.rw ?? SIZE, rh: l.rh ?? SIZE,
          outlineWidth: Math.max(0, Math.min(OUTLINE_MAX, +l.outlineWidth || 0)), outlineColor: hexc(l.outlineColor, '#000000'), outlineCorner: l.outlineCorner === 'sharp' ? 'sharp' : 'round',
          flipH: !!l.flipH, flipV: !!l.flipV, // a ready-made shape separated from its mirror is flipped: it stays so
        });
        const { pattern } = doc.layers[doc.layers.length - 1];
        // one that will not load (offline, say) keeps its place, painted as nothing
        if (pattern) await loadPattern(pattern.id).catch(() => { doc.missingPictures.push(`${patternKind(pattern.id).name} pattern`); });
      } else if (l.type === 'text') {
        const layer = {
          ...common(l, 'text', 'text'),
          img: null, src: l.src || null,
          text: l.text ?? 'TEXT', font: l.font || 'Arial Black', fontSize: l.fontSize ?? 160,
          italic: !!l.italic, letterSpacing: l.letterSpacing ?? 0,
          textColor: hexc(l.textColor, '#ffffff'), outlineColor: hexc(l.outlineColor, '#000000'), outlineWidth: l.outlineWidth ?? 0,
          fontWeight: Number.isFinite(l.fontWeight) ? l.fontWeight : null, lineSpacing: Number.isFinite(l.lineSpacing) ? l.lineSpacing : null,
          align: l.align === 'left' || l.align === 'right' ? l.align : null,
          curve: l.curve ?? 0,
          fx: normalizeFx(l.fx),
          ...placing(l),
        };
        regenerateText(layer); // text that cannot be drawn is left out
        doc.layers.push(layer);
      } else if (l.type === 'image' && typeof l.src === 'string' && l.src) { // (any other kind, such as one from the original screen, is left out)
        // a picture that will not load (offline, or its site took it down) keeps its
        // place and its src, drawn as nothing, so the next autosave cannot delete it
        // only a picture stored in the file is loaded: an address elsewhere (put in by
        // hand; the app never saves one) would have the livery fetch from that site
        const img = await (inFile(l.src) ? loadImage(l.src) : Promise.reject()).catch(() => {
          (inFile(l.src) ? doc.missingPictures : doc.webPictures).push(l.name || 'image');
          return Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
        });
        const own = typeof l.specSrc === 'string' && inFile(l.specSrc) ? { specSrc: l.specSrc, specImg: await loadImage(l.specSrc).catch(() => null) } : {};
        const from = cleanSticker(l.sticker);
        if (from) own.sticker = from;
        const pic = { ...common(l, 'image', 'image'), ...own, fx: normalizeFx(l.fx), img, src: l.src, curve: Number.isFinite(l.curve) ? l.curve : 0, ...placing(l) };
        doc.layers.push(pic);
        if (pic.curve && inFile(pic.src)) bendPicture(pic);
      }
    } catch { /* a layer that will not load is left out */ }
  }
  // trim windows apply to every layer type, so they are restored in one place
  const loaded = new Map(doc.layers.map(l => [l.id, l]));
  for (const l of (data.layers || [])) {
    if (!l || !loaded.has(l.id)) continue;
    if (l.mirrored) loaded.get(l.id).mirrored = true; // any layer type, like the trim
    if (l.mirrorFlip) loaded.get(l.id).mirrorFlip = true;
    if (typeof l.clipTo === 'string') loaded.get(l.id).clipTo = l.clipTo;
    if (typeof l.continues === 'string') loaded.get(l.id).continues = l.continues;
    if (l.finishOwn) loaded.get(l.id).finishOwn = true;
    if (l.under && l.specOnly) loaded.get(l.id).under = l.under === 'own' ? 'own' : true;
    if (l.paintOver) loaded.get(l.id).paintOver = true;
    if (typeof l.board === 'string' && l.board) loaded.get(l.id).board = l.board.slice(0, 40);
    if (l.keepColour) loaded.get(l.id).keepColour = true;
    if (l.linearMix) loaded.get(l.id).linearMix = true;
    const at = (q) => (q && Number.isFinite(q.x) && Number.isFinite(q.y) ? { x: q.x, y: q.y } : null);
    if (at(l.fadeFrom) && at(l.fadeTo)) { loaded.get(l.id).fadeFrom = at(l.fadeFrom); loaded.get(l.id).fadeTo = at(l.fadeTo); }
    if (l.fadeStyle === 'radial' || l.fadeStyle === 'linear') loaded.get(l.id).fadeStyle = l.fadeStyle;
    if (typeof l.colorRef === 'string' && l.type !== 'fill') loaded.get(l.id).colorRef = l.colorRef; // text follows a saved colour too
    if (l.type === 'image' && /^#[0-9a-f]{6}$/i.test(l.color || '')) loaded.get(l.id).color = l.color; // a picture painted in one colour
    if (l.type === 'image' && typeof l.whole === 'string' && inFile(l.whole) && Array.isArray(l.off)) Object.assign(loaded.get(l.id), { whole: l.whole, off: l.off.filter(Number.isInteger) }); // parts turned off
    const credits = cleanCredits(l.credits);
    if (credits.length) loaded.get(l.id).credits = credits;
    const repeat = cleanRepeat(l.repeat);
    if (repeat) loaded.get(l.id).repeat = repeat;
    // (a pattern from before Repeat, l.motif, is left out: the shape loads plain)
    const own = loaded.get(l.id);
    if (own.pattern) Object.assign(own, { mirrored: false, continues: undefined, repeat: undefined, flipH: false, flipV: false }); // it lies on the panels it was given, and nowhere else
    const ok = (q) => q && Number.isFinite(q.x) && Number.isFinite(q.y);
    const clip = clipPolys(l).map(p => p.filter(ok).map(q => ({ x: q.x, y: q.y }))).filter(p => p.length >= 3);
    if (!clip.length) continue;
    loaded.get(l.id).clip = clip;
    loaded.get(l.id).clipAt = [].concat(l.clipAt || []).filter(ok).map(q => ({ x: q.x, y: q.y }));
  }
  // Groups come back after the layers, so none is left pointing at a layer
  // that did not load: each layer rejoins the group saved with it, by id,
  // and only groups with a layer in them are kept.
  const savedGroup = new Map((data.layers || []).filter(l => l && l.id && typeof l.groupId === 'string' && l.groupId).map(l => [l.id, l.groupId]));
  const groups = new Map();
  for (const g of Array.isArray(data.groups) ? data.groups : []) {
    if (!g || typeof g.id !== 'string' || !g.id || groups.has(g.id)) continue;
    groups.set(g.id, { id: g.id, name: typeof g.name === 'string' && g.name ? g.name : 'Group', collapsed: !!g.collapsed, ...(Number.isFinite(g.turn) && g.turn ? { turn: g.turn } : {}), ...await groupLook(g) });
  }
  const used = new Set();
  for (const l of doc.layers) {
    const gid = savedGroup.get(l.id);
    l.groupId = groups.has(gid) ? gid : null;
    if (l.groupId) used.add(gid);
  }
  doc.groups = [...groups.values()].filter(g => used.has(g.id));
  return doc;
}
