// Reading iRacing's template PSDs (and GIMP files) without Photoshop: the
// wireframe, the panels it outlines, the sponsor and number boxes, the stock
// decals. The PSD reader (ag-psd, kept in js/vendor so nothing comes from a
// CDN) is big, so it is only fetched the first time a .psd is opened.

import { SIZE } from './engine.js';
import { detectPieces } from './regions.js';
import { alphaComponents } from './zones.js';
import { readXcf } from './xcf.js';
import { blendFrom } from './blend.js';
import { mendPsd, effectsOn, overlaid, fillOf, filled, maskBox, glowPicture, stroked } from './psdfx.js';

let reader = null; // a promise of the PSD reader, once it has been asked for
function psdReader() {
  if (window.agPsd) return Promise.resolve(window.agPsd);
  reader ??= new Promise((resolve, reject) => {
    const tag = Object.assign(document.createElement('script'), { src: 'js/vendor/ag-psd.min.js' });
    tag.onload = () => (window.agPsd ? resolve(window.agPsd) : reject(new Error('PSD reader failed to initialize')));
    tag.onerror = () => { reader = null; reject(new Error('Could not load the PSD reader')); }; // the next open tries again
    document.head.append(tag);
  });
  return reader;
}

const blank = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

// Names kits give their wireframe layers or groups, and names that are never
// linework, even inside a wireframe group.
const WIRE_RE = /wire|outline|line\s?art|contour|\blines?\b|(panel|template)\s?lines/i;
const SKIP_RE = /background|bkg|paint\s?here|fill|colou?r|sample|example/i;

// Every pixel layer under `children`, as a flat list of { layer, wire: its
// name or a group's says wireframe, hidden: it or a group it is in is turned
// off, kit: it is in the kit's "Turn Off Before Exporting TGA" group }. Kits
// ship the wireframe turned off, so hidden layers are listed too.
// With skipNamed, anything named as not linework (SKIP_RE) is left out, with
// all it holds.
function flatLayers(children, skipNamed, wire = false, hidden = false, kit = false, out = []) {
  for (const layer of children ?? []) {
    const name = layer.name || '';
    if (skipNamed && SKIP_RE.test(name)) continue;
    const w = wire || WIRE_RE.test(name), h = hidden || !!layer.hidden;
    if (layer.children) flatLayers(layer.children, skipNamed, w, h, kit || SKIP_GROUP_RE.test(name), out);
    else if (layer.canvas) out.push({ layer, wire: w, hidden: h, kit });
  }
  return out;
}

// layers drawn over each other on a clear canvas the file's size, each at its
// place and at full strength
function stack(layers, w, h) {
  const c = blank(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  for (const l of layers) g.drawImage(l.canvas, l.left || 0, l.top || 0);
  return c;
}

// Every wireframe layer at full strength on a clear canvas, colours as drawn.
// `src` above puts the same layers on white, where a kit's white mesh lines
// vanish; a caller that wants those too reads them from here.
const wireCanvas = (psd, wires) => stack(wires.map(e => e.layer), psd.width, psd.height);

// Outlines of the sheet's pieces, read from the wireframe layers and scaled to
// 2048-sheet space (see detectPieces). Empty when the wireframe does not split
// into separate pieces, e.g. linework flattened onto an opaque background.
function wirePieces(c, cut = LINE_CUT) { // c: wireCanvas, full strength whatever the layer's opacity: only the line shapes matter
  const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const mask = new Uint8Array(c.width * c.height);
  for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] > cut ? 1 : 0;
  const pieces = detectPieces(mask, c.width, c.height);
  if (pieces.length < 2) return [];
  const kx = SIZE / c.width, ky = SIZE / c.height;
  return pieces.map(pts => pts.map(q => ({ x: q.x * kx, y: q.y * ky })));
}

// Faint linework: the Camry (Gen 6) draws its wireframe in white and green at
// about a third strength, so almost none of it is over half strength, the cut
// its lines and pieces are read at. Such a wireframe is read at a lower cut.
export const LINE_CUT = 127, FAINT_CUT = 32;
function isFaint(px) {
  let any = 0, strong = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i]) { any++; if (px[i] > 127) strong++; }
  return any > 0 && strong < any * 0.15; // the Driver Suit: 10% strong, only where its lines cross
}
// ---------- template intelligence (zones / decals) ----------
// Kits also carry turned-off helper layers. "Sponsor Blocks" and "Number
// Blocks" (or "Sponsor", "Numbers") are filled boxes where decals officially
// go. "Car_decal", "Color Change Logos" or "IMSA LOGOS" hold the kit's stock
// decals, and which way up those read says which way up each panel is.
// ag-psd gives turned-off layers their pixels too.

// 'sponsor', 'number' or null for a layer name; "leaderboard" and "official"
// layers are the same number boxes for other series
// ("Sponser Blocks": two kits' spelling; the Falcon's "Number Color Blocks" are
// two small marker squares, not number boxes)
const zoneKind = (name) => (/spons[oe]r/i.test(name) ? 'sponsor'
  : /number/i.test(name) && !/leaderboard|official|colou?r/i.test(name) ? 'number' : null);
// "Car_decal", "Color Change Decals", "IMSA LOGOS", and layers that start
// "Color Change" ("Color Change bits", "colorchange"); not "Tire Rim Color
// Change", which is a part's colour
const DECAL_RE = /(decals?|logos?)\b|^colou?r\s*chang/i;

// the sponsor and number boxes: one per separate block on those layers,
// blocks under 300 px² dropped as crumbs
function extractZones(entries, w, h) {
  return ['sponsor', 'number'].flatMap((kind) => {
    const layers = entries.map(e => e.layer).filter(l => zoneKind(l.name || '') === kind);
    if (!layers.length) return [];
    const img = stack(layers, w, h).getContext('2d').getImageData(0, 0, w, h);
    return alphaComponents(img, 300).map(r => ({ kind, x: r.x, y: r.y, w: r.w, h: r.h }));
  });
}

// The car's extra colours: iRacing colours parts beyond the paint from small
// solid squares on the sheet, each on a layer named for the part: "Pitbox
// Colors", the MX5's "Cockpit Color", "Rollbar Color", the IndyCar's wraps.
// The pit box is found by name, as some kits turn it off; any other layer
// that is showing, outside the kit's "Turn Off" group, and holds nothing but
// such squares counts too. One per square, its colour from its middle pixel,
// in 2048-sheet space, named for its layer.
const SQUARE_MAX = 72; // longest side, in sheet px: pit box strips run to 66 x 24; the Mustang's 108 x 561 "Cockpit Banner" is a panel
const PITBOX_RE = /pit\s*box/i;
// where the sim writes the driver's name: "Windshield Name Plate", the 992.2's
// "Windshield Name Locations", the Clio's "Name Blocks", the SS's "Windshield
// to where name is stamped". Not the WRX's plain "Name": those are marks on
// panels that are painted anyway
export const NAME_PLATE_RE = /\bname\s*(plate|locations?|blocks?)\b|\bname is stamped\b/i;
// the crosses of tape on the headlights (the 992.2's "X tape")
export const HEADLIGHT_RE = /^\s*x\s*tape\b/i;
const NOT_SQUARES_RE = /pit\s*board|mandatory|licen[cs]e/i;
// areas iRacing shows in, by outline, under the livery: the pitboard (where the
// board's picture goes; the Mustang's is four blocks round the windscreen) and
// the name plates, and the headlight tape, which starts with no colour of its
// own (the kit's is bright pink). One per block; colour null: the kit's.
const AREA_KINDS = [[/pit\s*board/i, 'Pitboard', '#ffffff'], [NAME_PLATE_RE, 'Name plate', null], [HEADLIGHT_RE, 'Headlight', '#ffffff', true]];
// "Rollbar Color" → "Rollbar", "Wheel Rings (Garage Option)" → "Wheel Rings"
const partName = (name) => name.replace(/\(.*?\)|\bcolou?rs?\b/ig, '').replace(/[_\s]+/g, ' ').trim() || 'Colour';
const hex = (d, i) => '#' + [d[i], d[i + 1], d[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('');
function extractSwatches(entries, w, h) {
  const kx = SIZE / w, ky = SIZE / h;
  const out = [];
  const add = (img, found, name, dx = 0, dy = 0) => found.forEach((r, k) => out.push({
    name: found.length > 1 ? `${name} ${k + 1}` : name,
    x: Math.round((r.x + dx) * kx), y: Math.round((r.y + dy) * ky), w: Math.round(r.w * kx), h: Math.round(r.h * ky),
    color: hex(img.data, ((r.y + (r.h >> 1)) * img.width + r.x + (r.w >> 1)) * 4),
  }));
  const pit = entries.filter(e => PITBOX_RE.test(e.layer.name || '')).map(e => e.layer);
  if (pit.length) {
    const img = stack(pit, w, h).getContext('2d').getImageData(0, 0, w, h);
    add(img, alphaComponents(img, 4, 127), 'Pit box');
  }
  for (const e of entries) {
    const name = e.layer.name || '', c = e.layer.canvas;
    if (e.hidden || e.kit || e.wire || e.layer.text || !c.width || !c.height || PITBOX_RE.test(name) || NOT_SQUARES_RE.test(name) || NAME_PLATE_RE.test(name) || HEADLIGHT_RE.test(name) || zoneKind(name) || DECAL_RE.test(name)) continue;
    const img = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const found = alphaComponents(img, 4, 127);
    if (found.length && found.every(r => Math.max(r.w * kx, r.h * ky) <= SQUARE_MAX && r.area >= 0.8 * r.w * r.h)) add(img, found, partName(name), e.layer.left || 0, e.layer.top || 0);
  }
  for (const [re, name, color, clear] of AREA_KINDS) {
    const layers = entries.filter(e => re.test(e.layer.name || '')).map(e => e.layer);
    if (!layers.length) continue;
    const px = stack(layers, w, h).getContext('2d').getImageData(0, 0, w, h).data;
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] > 127 ? 1 : 0;
    const found = detectPieces(mask, w, h);
    found.forEach((pts, k) => {
      const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
      const mid = (Math.round((Math.min(...ys) + Math.max(...ys)) / 2) * w + Math.round((Math.min(...xs) + Math.max(...xs)) / 2)) * 4;
      const points = pts.map(q => ({ x: Math.round(q.x * kx), y: Math.round(q.y * ky) }));
      const x = Math.round(Math.min(...xs) * kx), y = Math.round(Math.min(...ys) * ky);
      out.push({ name: found.length > 1 ? `${name} ${k + 1}` : name, x, y, w: Math.round(Math.max(...xs) * kx) - x, h: Math.round(Math.max(...ys) * ky) - y, points, color: color || hex(px, mid), ...(clear ? { clear } : {}) });
    });
  }
  return out;
}

// the stock decals that are showing, in place; the turned-off ones are the
// same decals for other series and would count each decal twice
function extractDecals(entries, w, h) {
  const shown = entries.filter(e => !e.hidden && DECAL_RE.test(e.layer.name || '') && !zoneKind(e.layer.name || ''));
  return shown.length ? stack(shown.map(e => e.layer), w, h) : null;
}
// The kit's decals to look at (View › Kit decals): the ones showing as the
// base set, then each turned-off decal layer as a set of its own (another
// series' decals: "IMSA Car_decal", "Car_decal Dirtcar", "Official Ferrari
// Numberboards", "IMSA Leaderboard Blocks"); and the sponsor and number boxes
// as drawn. → { sets: [{ name, canvas }], boxes: canvas or null }
const SET_RE = /leaderboard|official/i;
function extractKit(entries, w, h, base) {
  const sets = base ? [{ name: 'Base decals', canvas: base }] : [];
  for (const e of entries) {
    const name = (e.layer.name || '').trim();
    if (!e.hidden || !(DECAL_RE.test(name) || SET_RE.test(name)) || zoneKind(name) || sets.some(s => s.name === name)) continue;
    sets.push({ name, canvas: stack([e.layer], w, h) });
  }
  const boxes = entries.filter(e => zoneKind(e.layer.name || '')).map(e => e.layer);
  return { sets, boxes: boxes.length ? stack(boxes, w, h) : null };
}

// A template file → {
//   src: the wireframe on white as a PNG data URL (the whole picture when no
//     layer is named as wireframe; usedWireframe says which),
//   pieces: outlines of the sheet's pieces, from the wireframe ([] without one),
//   wire: the wireframe layers on a clear canvas (only with a wireframe),
//   zones: [{ kind: 'sponsor' | 'number', x, y, w, h }] ([] without block layers),
//   decals: the stock decals on a canvas, to read which way panels face (or null),
//   swatches: [{ name, x, y, w, h, color, points? }]: the car's extra colour
//     squares, and the pitboard by its outline ([] when the kit has none),
//   kit: { sets, boxes }: the kit's decals and boxes to look at (see extractKit) }
export async function psdToTemplate(arrayBuffer) {
  return templateOf((await psdReader()).readPsd(arrayBuffer));
}
// The same from a GIMP file, reading the pixels of only the layers a template
// uses (or, with no wireframe, of what is shown, for the flattened picture)
export async function xcfToTemplate(buf) {
  const wire = hasWire((await readXcf(buf, { keep: () => false })).children);
  // a layer small enough to hold only colour squares is read too (see extractSwatches)
  const used = (x) => WIRE_RE.test(x.name) || zoneKind(x.name) || /pit\s*box|pit\s*board/i.test(x.name) || NAME_PLATE_RE.test(x.name) || HEADLIGHT_RE.test(x.name) || DECAL_RE.test(x.name) || SET_RE.test(x.name) || (!x.hidden && x.w * x.h <= 512 * 512);
  return templateOf(withCanvases(await readXcf(buf, { keep: (n, up) => {
    const all = [n, ...up];
    return !all.some(x => PATTERN_RE.test(x.name)) && (wire ? all.some(used) : !all.some(x => x.hidden));
  } })));
}
function templateOf(psd) {
  const { width: w, height: h } = psd;
  const sheet = blank(w, h);
  const g = sheet.getContext('2d');
  g.fillStyle = '#fff'; // white, so laid over the livery in multiply only the lines show
  g.fillRect(0, 0, w, h);
  const named = flatLayers(psd.children, true);
  const wires = named.filter(e => e.wire);
  // the helper layers are looked for without the name skip, which would drop "Color Change Logos"
  const every = flatLayers(psd.children, false);
  let extras = { zones: [], decals: null, swatches: [], kit: null };
  try {
    const decals = extractDecals(every, w, h);
    extras = { zones: extractZones(every, w, h), decals, swatches: extractSwatches(every, w, h), kit: extractKit(every, w, h, decals) };
  } catch { /* extras only: the template opens without them */ }
  const png = () => sheet.toDataURL('image/png');
  if (wires.length) {
    const wire = wireCanvas(psd, wires);
    paint(g, wires);
    const cut = isFaint(wire.getContext('2d').getImageData(0, 0, wire.width, wire.height).data) ? FAINT_CUT : LINE_CUT;
    return { src: png(), usedWireframe: true, pieces: wirePieces(wire, cut), wire, cut, ...extras };
  }
  // nothing named as wireframe: the whole picture, as it shows
  if (psd.canvas) g.drawImage(psd.canvas, 0, 0);
  else paint(g, named.filter(e => !e.hidden));
  return { src: png(), usedWireframe: false, pieces: [], ...extras };
}

// layers drawn at their place and opacity
function paint(g, entries) {
  for (const { layer } of entries) {
    g.globalAlpha = layer.opacity ?? 1;
    g.drawImage(layer.canvas, layer.left || 0, layer.top || 0);
  }
  g.globalAlpha = 1;
}

// ---------- a livery PSD as layers ----------
// Someone's finished livery in Photoshop, as picture layers: every pixel
// layer, in order (hidden ones come in hidden: a layer left on or off by
// mistake can then be put right here), with its opacity, its layer mask baked into its
// pixels, and clipped to the layer below where it was. The kit's own helper layers are left out (Overspray
// makes the pit box and pitboard itself). The spec map comes as one picture.
const SKIP_GROUP_RE = /turn\s*off/i;
const SPEC_RE = /spec\s*map/i; // the kit's "Custom Spec Map" group
const PATTERN_RE = /car[\s_]*patterns?/i; // iRacing's stock designs (a group of them, or one): never painted in, so left out
const SKIP_LAYER_RE = /pit\s*box|pit\s*board|^(wire|mask)$|(sponsor|number)\s*blocks|car[\s_]*mandatory/i;
// hidden kit extras, as a template import leaves them: alt-series decals
const KIT_HIDDEN_RE = /decal|logos?\b/i;
const FILLS = { color: 'Colour', pattern: 'Pattern' };
// Photoshop's blends that take Fill otherwise than Opacity
const ODD_FILL = new Set(['color burn', 'linear burn', 'color dodge', 'linear dodge', 'vivid light', 'linear light', 'hard mix', 'difference']);
const oddFill = (fill, mode) => `Fill of ${Math.round(fill * 100)}% is close, not exact, with ${mode.replace(/\b[a-z]/g, c => c.toUpperCase())}`;
// what the import leaves out: a layer, or a group with all in it (hidden: it, or a group it is in, is turned off)
const leftOut = (name, hidden, group) => (group ? SKIP_GROUP_RE : SKIP_LAYER_RE).test(name) || (hidden && KIT_HIDDEN_RE.test(name));

// a layer's pixels with its mask's grey as their alpha
function masked(c, l, m) {
  const out = blank(c.width, c.height);
  const g = out.getContext('2d');
  if (m.defaultColor) { g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); } // outside the mask's box: shown
  const mw = m.canvas.width, mh = m.canvas.height;
  if (mw && mh) {
    const id = m.canvas.getContext('2d').getImageData(0, 0, mw, mh), p = id.data;
    for (let i = 0; i < p.length; i += 4) p[i + 3] = p[i];
    const mx = (m.left || 0) - (m.positionRelativeToLayer ? 0 : l.left || 0), my = (m.top || 0) - (m.positionRelativeToLayer ? 0 : l.top || 0);
    g.clearRect(mx, my, mw, mh);
    g.putImageData(id, mx, my);
  }
  g.globalCompositeOperation = 'source-in';
  g.drawImage(c, 0, 0);
  return out;
}

// a clipped layer cut to the alpha of the layer it clips to
function clipped(c, l, base) {
  const out = blank(c.width, c.height);
  const g = out.getContext('2d');
  g.drawImage(c, 0, 0);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(base.canvas, base.left - (l.left || 0), base.top - (l.top || 0));
  return out;
}

// → { layers: [{ name, canvas, x, y, scale, scaleY, opacity, blend, group, clip, seen }]
//     bottom first, x/y the centre in 2048-sheet space, visible as in the PSD; group: the PSD group
//     it was in (not the kit's "Paintable Area"), one object for all in it, or null: { name, and its
//     look (see group.js): blend, opacity, mask (a canvas the sheet's size) or null };
//     clip: the one of these it is clipped to; seen: only what shows of a clipped or a group-masked one,
//     lost: { list: [{ name, why: [] }]: the shown layers and groups that look different here, and how;
//     text, hidden: how many came in as a picture of their text, or turned off;
//     patterns: a stock pattern that was showing was left out },
//     flat: the file's own finished picture, or null when it was saved without one,
//     pit(x, y): the colour the file's own pit box layer has at a spot on the sheet, or null,
//     kit: it has the kit's wireframe, so it can be the template too,
//     spec: the spec map group's shown layers as one canvas the file's size, or null }
export async function psdToLayers(arrayBuffer) {
  const reader = await psdReader(), patterns = mendPsd(arrayBuffer);
  return layersOf(reader.readPsd(arrayBuffer), patterns);
}
// The same from a GIMP file: only the layers that come in have their pixels read
export async function xcfToLayers(buf) {
  return layersOf(withCanvases(await readXcf(buf, { keep: (n, up) => {
    let off = false;
    for (const g of [...up, n]) {
      if (g !== n && SPEC_RE.test(g.name)) return !n.hidden; // the spec map is read, though its group is hidden
      off = off || g.hidden;
      if (PATTERN_RE.test(g.name) || leftOut(g.name, off, g !== n)) return false;
    }
    return true;
  } })));
}
// where a layer's patterns start from, in the file
const startOf = (l) => l.referencePoint || { x: 0, y: 0 };
// the box round everything in a group
function boxOf(children) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const go = (ls) => { for (const l of ls) if (l.hidden) continue; else if (l.children) go(l.children); else if (l.canvas) { const x = l.left || 0, y = l.top || 0; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + l.canvas.width); y1 = Math.max(y1, y + l.canvas.height); } };
  go(children);
  return x1 > x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 1, h: 1 };
}
function layersOf(psd, patterns = new Map()) {
  const kx = SIZE / psd.width, ky = SIZE / psd.height;
  const layers = [], lost = { list: [], text: 0, hidden: 0, patterns: false };
  const tell = (l, why) => { // a layer that comes in looking different
    let e = lost.list.find(x => x.l === l);
    if (!e) lost.list.push(e = { l, name: l.name || (l.children ? 'Group' : 'Layer'), why: [] });
    if (!e.why.includes(why)) e.why.push(why);
  };
  const titled = (s) => s.replace(/\b[a-z]/g, c => c.toUpperCase());
  const shownIn = (ls) => ls.some(c => !c.hidden && (c.children ? shownIn(c.children) : true));
  const showing = (ls) => ls.flatMap(c => c.hidden ? [] : c.children ? showing(c.children) : c.canvas ? [c] : []);
  const specs = [], pits = [], page = { w: psd.width, h: psd.height };
  const light = Number.isFinite(psd.imageResources?.globalAngle) ? psd.imageResources.globalAngle | 0 : null; // (the reader has a minus angle as a huge number)
  const effects = (l, shown) => {
    const fx = effectsOn(l.effects, patterns, blendFrom, light);
    if (shown) { for (const n of fx.left) tell(l, `${n} left out`); for (const n of fx.near) tell(l, `${n} drawn without its Contour`); }
    return fx;
  };
  // a group's mask over the whole sheet, its grey as see-through
  const maskSheet = (l) => {
    const all = blank(psd.width, psd.height), out = blank(SIZE, SIZE), a = all.getContext('2d'), g = out.getContext('2d');
    a.fillRect(0, 0, all.width, all.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(masked(all, {}, l.mask), 0, 0, SIZE, SIZE);
    return out;
  };
  // a picture at left, top in the file, as a layer; at: where in the list
  const add = (c, left, top, rest, at = layers.length) => {
    const x = (left + c.width / 2) * kx, y = (top + c.height / 2) * ky;
    let scale = kx, scaleY = ky === kx ? null : ky;
    if (kx < 1 || ky < 1) { // a bigger PSD's layers brought down to the sheet, as pictures are
      const s = blank(Math.max(1, Math.round(c.width * kx)), Math.max(1, Math.round(c.height * ky)));
      const g = s.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(c, 0, 0, s.width, s.height);
      c = s; scale = 1; scaleY = null;
    }
    const made = { ...rest, canvas: c, x, y, scale, scaleY };
    layers.splice(at, 0, made);
    return made;
  };
  // the shadows and the glow of `parts`, each a picture of its own under them. at: where in the list
  // knock: they are faded, by Fill or Opacity, and a shadow does not show through (unless it is set to), nor a glow
  const addUnder = (fx, parts, name, group, opacity, visible, knock = false, at = layers.length) => {
    for (const s of [...fx.shadows, fx.glow]) {
      const p = s && glowPicture(parts, s, page);
      if (p && knock && !s.through) {
        const g = p.canvas.getContext('2d');
        g.globalCompositeOperation = 'destination-out';
        for (const q of parts) g.drawImage(q.canvas, q.x - p.x, q.y - p.y);
      }
      if (p) add(p.canvas, p.x, p.y, { name: `${name} ${s === fx.glow ? 'glow' : 'shadow'}`, opacity: opacity * s.opacity, blend: s.blend, group, visible, under: true }, at++);
    }
  };
  // strokes that cannot be part of the picture they go round, each a picture of its own over it. → them, as `walk` gives its parts
  const addStrokes = (strokes, c, x, y, from, over, name, group, opacity, visible) => strokes.map((s) => {
    const p = stroked(c, { x, y }, [s], page, from, true);
    for (const o of over) p.canvas = overlaid(p.canvas, p, o.overlays, o.box, page, o.from);
    add(p.canvas, p.x, p.y, { name: `${name} stroke`, opacity, blend: s.blend, group, visible });
    return { canvas: p.canvas, x: p.x, y: p.y, opacity: 1 };
  });
  // The fill layers, which have no pixels in the file, given them: their colour, gradient or pattern, cut by their path and mask
  const drawFills = (ls, off = false) => {
    for (const l of ls || []) {
      const name = l.name || '', hidden = off || !!l.hidden;
      if (PATTERN_RE.test(name) || (!SPEC_RE.test(name) && leftOut(name, hidden, !!l.children))) continue;
      if (l.children) { drawFills(l.children, hidden); continue; }
      if (l.canvas || !l.vectorFill || l.adjustment || (l.vectorStroke && l.vectorStroke.fillEnabled === false)) continue;
      const mask = l.mask && !l.mask.disabled && l.mask.canvas ? l.mask : null, o = fillOf(l.vectorFill, patterns);
      const path = l.vectorMask && !l.vectorMask.disable && !(mask && mask.fromVectorData) ? l.vectorMask : null; // (that mask is the path, already drawn)
      // a mask that shows all outside its own box leaves the gradient the whole page
      const mc = mask && !mask.defaultColor && mask.canvas, within = mc && mc.width && mc.height ? maskBox(mc.getContext('2d').getImageData(0, 0, mc.width, mc.height).data, mc.width, mc.height, mask) : null;
      const made = o && filled(o, path, page, startOf(l), within);
      if (!made) continue;
      Object.assign(l, made, { drawnFill: true });
      if (mask) l.canvas = masked(l.canvas, l, mask);
      delete l.mask;
    }
  };
  // over: the overlays of the groups it is in, inner first: { overlays, box, from }.
  // → what was brought in that shows, for the glow, shadow or stroke of a group: [{ canvas, x, y, opacity }]
  const walk = (children, group, opacity, off, over = []) => {
    const parts = [];
    let base = null; // what a clipping layer clips to: { canvas, left, top, hidden, over (its overlays, which cover what is clipped to it too), made (the layer it became; none for a group) }, or 'off' when it was left out
    let later = null; // strokes to go over a layer and all that is clipped to it
    for (const [i, l] of (children || []).entries()) {
      const name = l.name || '';
      const hidden = off || !!l.hidden;
      if (!l.clipping) { if (later) later(); later = null; base = 'off'; }
      if (l.clipping && base === 'off') continue;
      if (PATTERN_RE.test(name)) { if (!hidden && shownIn([l])) lost.patterns = true; continue; }
      if (l.children && SPEC_RE.test(name)) { specs.push(...showing(l.children)); continue; } // ponytail: masks and blends in it are not applied
      if (l.children) {
        base = 'off';
        if (leftOut(name, hidden, true)) continue;
        const seen = !hidden && shownIn(l.children), fx = effects(l, seen), at = layers.length, paintable = /paintable/i.test(name);
        const mode = l.blendMode || 'pass through', mixed = mode === 'pass through' ? null : mode === 'normal' ? 'normal' : blendFrom(mode), blend = mixed === undefined ? 'normal' : mixed;
        const strong = opacity * (l.opacity ?? 1), mask = l.mask && !l.mask.disabled && l.mask.canvas ? l.mask : null;
        // Fill fades what is in the group, not its effects. An overlay is part of its layers' pictures here, so it would fade with them
        let fill = l.fillOpacity ?? 1;
        if (fill < 1 && fx.overlays.length) { if (seen) tell(l, `Fill of ${Math.round(fill * 100)}% came in as 100%`); fill = 1; }
        // A group here holds only layers, so one with groups inside it cannot have a look of its own: its opacity goes to what is in it
        const flat = !l.children.some(x => x.children), plain = !mask && strong * fill === 1 && (!blend || (blend === 'normal' && !l.children.some(x => blendFrom(x.blendMode) !== null)));
        const own = flat && !(paintable && plain) ? { name, blend: flat && !plain ? blend : null, opacity: strong * fill, mask: mask && maskSheet(l), cut: mask } : paintable ? group : { name, blend: null, opacity: 1, mask: null };
        const looks = own && flat && !plain;
        let inside = walk(l.children, own, looks ? 1 : strong * fill, hidden, fx.overlays.length ? [{ overlays: fx.overlays, box: boxOf(l.children), from: startOf(l) }, ...over] : over);
        if (seen) {
          if (mixed === undefined) tell(l, mode === 'other' ? 'its blend mode came in as Normal' : `its ${titled(mode)} blend came in as Normal`);
          else if (!flat && blend && blend !== 'normal') tell(l, `its ${titled(mode)} blend left out, as it has groups in it`);
          else if (!flat && blend && layers.slice(at).some(x => x.visible && (x.blend || (x.group && x.group.blend && x.group.blend !== 'normal')))) tell(l, 'blends inside it now reach the layers below the group');
          if (fill < 1 && ODD_FILL.has(mode)) tell(l, oddFill(fill, mode));
          if (!flat && mask) tell(l, 'its mask left out, as it has groups in it');
          if (flat && mask) inside = inside.map(p => ({ ...p, canvas: masked(p.canvas, { left: p.x, top: p.y }, mask) }));
        }
        // a layer here cannot be clipped to a group, so one that was is cut to what the group shows, for good
        const all = inside.length ? blank(psd.width, psd.height) : null;
        if (all) for (const p of inside) all.getContext('2d').drawImage(p.canvas, p.x, p.y);
        base = { canvas: all, left: 0, top: 0, hidden: !all };
        // In the group with its layers, so they move with them; not when there are groups inside it, nor when its blend, mask or Fill is not for them
        const into = flat && !(looks && (mask || fill < 1 || (blend && blend !== 'normal'))) ? own : null, by = looks && into ? 1 : strong;
        addUnder(fx, inside, name, into, by, !hidden, by * fill < 1, at);
        if (all && fx.strokes.length) inside.push(...addStrokes(fx.strokes, all, 0, 0, startOf(l), over, name, into, by, !hidden));
        for (const p of inside) parts.push({ ...p, opacity: p.opacity * (l.opacity ?? 1) * fill });
        continue;
      }
      if (l.canvas && !hidden && /pit\s*box/i.test(name)) pits.push(l);
      if (l.adjustment || (!l.canvas && l.vectorFill)) { // it has no pixels of its own (a fill layer that could be drawn has them by now, see drawFills)
        if (!hidden && !leftOut(name, hidden, false)) tell(l, l.adjustment ? `${titled(l.adjustment.type || '')} adjustment left out`.trim() : `${FILLS[l.vectorFill.type] || 'Gradient'} fill left out`);
        continue;
      }
      if (l.drawnFill && !hidden) {
        if (l.vectorFill.type === 'pattern') tell(l, 'Pattern fill drawn at 100% size'); // the reader does not say what size it has
        if (l.vectorStroke && l.vectorStroke.strokeEnabled) tell(l, 'its outline left out');
      }
      if (!l.canvas || leftOut(name, hidden, false)) continue;
      let c = l.canvas;
      if (l.mask && !l.mask.disabled && l.mask.canvas) c = masked(c, l, l.mask);
      let left = l.left || 0, top = l.top || 0;
      const fx = effects(l, !hidden), cutTo = l.clipping ? base : null, box = { x: left, y: top, w: c.width, h: c.height };
      // Fill fades the layer but not its effects: with any, it is faded in its picture; with none, it is the same as Opacity
      const mode = blendFrom(l.blendMode), spot = { x: left, y: top }, holds = !cutTo && !!children[i + 1]?.clipping, whole = c;
      const fill = holds ? 1 : l.fillOpacity ?? 1, inPicture = fill < 1 && (fx.overlays.length > 0 || fx.strokes.length > 0 || fx.shadows.length > 0 || !!fx.glow);
      c = overlaid(c, spot, fx.overlays, box, page, startOf(l), inPicture ? fill : 1);
      const bare = inPicture ? whole : c;
      if (cutTo && cutTo.over) c = overlaid(c, { x: left, y: top }, cutTo.over.overlays, cutTo.over.box, page, cutTo.over.from);
      if (!cutTo) base = { canvas: c, left, top, hidden, over: fx.overlays.length && !l.blendInteriorElements ? { overlays: fx.overlays, box, from: startOf(l) } : null };
      // a stroke is part of the layer's picture, but not where it has a blend of its own to keep, or where layers are clipped to this one: they are cut to its shape alone
      const apart = fx.strokes.length && (fx.strokes.some(s => s.blend) || mode || holds);
      if (fx.strokes.length && !apart) {
        const p = stroked(inPicture ? bare : c, spot, fx.strokes, page, startOf(l), inPicture);
        if (inPicture) { const g = p.canvas.getContext('2d'); g.globalCompositeOperation = 'destination-over'; g.drawImage(c, left - p.x, top - p.y); }
        c = p.canvas; left = p.x; top = p.y;
      }
      for (const o of over) c = overlaid(c, { x: left, y: top }, o.overlays, o.box, page, o.from);
      const live = cutTo && cutTo.made, shown = !hidden && !(cutTo && cutTo.hidden); // clipped to a hidden layer: hidden with it
      const seen = cutTo && cutTo.canvas ? clipped(c, { left, top }, cutTo) : c, cut = group && group.cut;
      if (cutTo && !live) c = seen;
      if (l.text) lost.text++;
      if (!shown) lost.hidden++;
      const blend = mode;
      if (blend === undefined && shown) tell(l, l.blendMode === 'other' ? 'its blend mode came in as Normal' : `${titled(l.blendMode)} came in as Normal`);
      const strength = (l.opacity ?? 1) * (inPicture ? 1 : fill);
      if (shown && holds && (l.fillOpacity ?? 1) < 1) tell(l, `Fill of ${Math.round(l.fillOpacity * 100)}% came in as 100%`); // (it would fade what is clipped to it too)
      if (shown && fill < 1 && ODD_FILL.has(l.blendMode)) tell(l, oddFill(fill, l.blendMode));
      if (!cutTo) addUnder(fx, [{ canvas: bare, ...spot }], name || 'Layer', group, opacity * strength, shown, opacity * strength * fill < 1);
      else if (shown) { // these would show only inside what the layer is clipped to
        if (fx.glow) tell(l, 'Outer Glow left out');
        if (fx.shadows.length) tell(l, 'Drop Shadow left out');
        if (apart) tell(l, 'Stroke left out');
      }
      // (clipped, it fades with the layer it is clipped to, so its group's fade is not put on twice)
      const made = add(c, left, top, { name: name || 'Layer', opacity: live ? strength : opacity * strength, blend: blend || null, group, visible: live ? !hidden : shown, ...(live ? { clip: live } : {}), ...(live || cut ? { seen: cut ? masked(seen, { left, top }, cut) : seen } : {}) });
      if (!cutTo) base.made = made;
      if (shown) parts.push({ canvas: seen, x: left, y: top, opacity: strength });
      if (apart && !cutTo) later = () => { const got = addStrokes(fx.strokes, bare, spot.x, spot.y, startOf(l), over, name || 'Layer', group, opacity * strength, shown); if (shown) parts.push(...got.map(p => ({ ...p, opacity: strength }))); };
    }
    if (later) later();
    return parts;
  };
  drawFills(psd.children);
  walk(psd.children, null, 1, false);
  let spec = null;
  if (specs.length) {
    spec = blank(psd.width, psd.height);
    const g = spec.getContext('2d');
    for (const l of specs) { g.globalAlpha = l.opacity ?? 1; g.drawImage(l.canvas, l.left || 0, l.top || 0); }
  }
  const pit = (x, y) => {
    for (const l of [...pits].reverse()) {
      const px = Math.floor(x / kx) - (l.left || 0), py = Math.floor(y / ky) - (l.top || 0);
      if (px < 0 || py < 0 || px >= l.canvas.width || py >= l.canvas.height) continue;
      const [r, g, b, a] = l.canvas.getContext('2d').getImageData(px, py, 1, 1).data;
      if (a > 200) return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
    }
    return null;
  };
  // (saved without "Maximize Compatibility", a PSD holds only a blank picture, and says so)
  const flat = psd.canvas && psd.imageResources?.versionInfo?.hasRealMergedData !== false ? psd.canvas : null;
  return { layers, lost: { ...lost, list: lost.list.map(({ name, why }) => ({ name, why })) }, pit, kit: hasWire(psd.children), spec, flat };
}

// what the import says once it is done. kept: colours saved, areas: Spec areas made, boxes: pit box squares coloured
export function importSaid(n, { kept, areas, boxes, lost }) {
  const some = (k, one, many = one + 's') => `${k} ${k === 1 ? one : many}`;
  const too = [kept && some(kept, 'colour'), areas && some(areas, 'spec area')].filter(Boolean);
  const pit = boxes ? "the pit boxes took the file's colours" : '';
  return [
    `${some(n, 'layer')} added at the bottom.`,
    too.length ? `${too.join(' and ')} came in too${pit && ', and ' + pit}.` : pit && pit[0].toUpperCase() + pit.slice(1) + '.',
    lost.hidden && `${some(lost.hidden, 'layer')} ${lost.hidden === 1 ? 'is' : 'are'} hidden, as in the file.`,
    lost.text && `Text came in as pictures (${lost.text}).`,
    lost.patterns && "iRacing's stock Car Patterns were left out.",
    lost.list.length && `${lost.list.length === 1 ? '1 looks' : lost.list.length + ' look'} different from the file.`,
  ].filter(Boolean).join(' ');
}

// made from a kit: it has the kit's wireframe layer (named as flatLayers finds it)
function hasWire(ls, under = false) {
  return (ls || []).some(l => !SKIP_RE.test(l.name || '') && (l.children ? hasWire(l.children, under || WIRE_RE.test(l.name || '')) : under || WIRE_RE.test(l.name || '')));
}

// readXcf's tree as ag-psd has its own: pixels and masks on canvases
function canvasOf(w, h, rgba) {
  const c = blank(w, h);
  c.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
  return c;
}
function withCanvases(n) {
  for (const l of n.children || []) {
    if (l.image) l.canvas = canvasOf(l.image.w, l.image.h, l.image.rgba);
    delete l.image; // its bytes are on the canvas now
    if (l.mask) {
      const { w, h, data } = l.mask, g = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) { g[i * 4] = g[i * 4 + 1] = g[i * 4 + 2] = data[i]; g[i * 4 + 3] = 255; }
      l.mask.canvas = canvasOf(w, h, g);
    }
    withCanvases(l);
  }
  return n;
}
