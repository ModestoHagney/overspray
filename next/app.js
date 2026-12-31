// Overspray: the state, the canvas, and what the menus do.
// The refresh, built in stages on the existing plumbing (../js). Stage 1: load
// a template, show the pieces, an exact base colour, open projects from the
// original screen, save to iRacing. Stage 2: shapes you draw and keep editing
// (./tools.js), with exact colours. Stage 3: Map mode (./map.js) and the
// tools that work from the map: fill a panel, trim to panels, mirror.
// Stage 4: text and pictures (logos). Stage 5: Finish mode (../js/finish.js):
// finishes by colour, by layer, or by a drawn area.

import {
  SIZE, NEAR, GOOGLE_FONTS, createDoc, renderPaint, renderSpec, seeThroughMask, seeThroughView, checkers, paintedBox, buildDragCache, renderPaintWithDrag,
  serializeDoc, deserializeDoc, regenerateText, bendPicture, textFont, TEXT_FONTS, layerCorners, layerMatrix, newId,
  createTextLayer, createImageLayer, createSticker, createFillLayer, loadImage, registerCustomFont, paintLayers,
  MATERIALS, resolveParams, fadeStyleOf, cleanCredits, cleanRepeat, readPalettes,
  isClear, isTape, holdLine,
} from '../js/engine.js';
import { canvasToTGA, decodeTGA } from '../js/tga.js';
import * as persist from '../js/persist.js';
import { pack, unpack, tidy } from '../js/history.js';
import { readKit, kitLayers } from '../js/logos.js';
import { moveIn, leftBehind, withoutItems, textSum, libraryFile, readLibraryFile, stickerData, stickerFile, readStickerFile, stickerPlace } from '../js/library.js';
import { loadTemplate, templatesNamed } from '../js/template.js';
import { psdToLayers, xcfToLayers, importSaid } from '../js/psd.js';
import { saveToIracing, keepPaint, putPaintBack, paintStamps, nextLivePart, paintFilenames, validCustid, exportPaintCanvas, paintsDir, carFolders, isPaintsFolder, matchCar, templateTarget } from '../js/iracing.js';
import { initUI, ACCENTS } from './ui.js';
import * as maplib from './maplib.js';
import { hexToRgb } from './picker.js';
import { initTools, isShape, isBox, moveLayer, setShape, fadeEnds, hasFade, hasAim } from './tools.js';
import { moved, joined, bandOutline, bandOf, boxOutline, placed, pieces, SHAPES, hasInner, outerOnly, wrapped, bounds as shapeBounds, mapped as shapeMapped } from '../js/shapes.js';
import { searchIcons, iconShape, svgToShape } from './icons.js';
import { loadFlags, findFlags, flagPicture } from './flags.js';
import { findParts, withoutParts } from '../js/parts.js';
import { traceImage, paintColours, specAreas, solidOutlines } from '../js/trace.js';
import { keepsFinish } from '../js/blend.js';
import { finishSpec, finishList, withFinishes, setRule, clearRule, ruleFor, layerColour, layerColours, isArea, asArea, hasOwnFinish, readFinish, writeFinish, presetOf, FINISHES, SPARKLE, CARBON, HOLO, liverySparkle, oneSparkle } from '../js/finish.js';
import { cleanBorder, newBorder, borderColours, borderMasks, borderRoom, POINT } from '../js/border.js';
import { cleanCover, coverKind, crystalOver } from '../js/cover.js';
import { onLine, withOutlines, canOutline, hasOutline, OUTLINE_MAX } from '../js/outline.js';
import { initMapCommands } from './mapcommands.js';
import { initMap, linkId, syncGuide, guideLayer, guideParts, pairList, setGuidePink, GUIDE } from './map.js';
import { initCarGradient } from './cargrad.js';
import { startTour } from './tour.js';
import { cleanPattern, cleanAlong, layBars, nextBar, linesFor, withPanels, patternOutline, patternKind, loadPattern, patternPicture } from '../js/patterns.js';
import { clipBase, clipBelow, reclip, startClips, endClips } from '../js/clip.js';
import { hasLook, cleanGroupBlend, startGroups, endGroups, maskFollows, copyLook, placeOfPic, movedBy } from '../js/group.js';
import { withPieces, fillsPanel, partSets, partLayer, paintPart, unpaintPart, refillPart, partTexture, textPart, PARTS, isBoard, onCar, boardOf, dropPlace, placeOf } from '../js/pieces.js';
import { mirrorLayer, mirrorImage, withMirrors, withSeams, seamsOf, seamBase } from '../js/mirror.js';
import { pieceAt } from '../js/mirror.js';
import { pointInPolygon, regionOutline, parseRegionMap, mapFit, mapUntouched, linkPoints, regionById, renameRegion, setMirror, addTwins, setMirrorKind, setGroup, inGroup, editGroup, togglePick, MIRROR_NAMES } from '../js/regions.js';

// what needs the template's panels says so, greyed out, until one is loaded
const NEEDS_TEMPLATE = 'Open a blank template first';
const needTemplate = () => { if (app.doc.template) return false; ui.tip(NEEDS_TEMPLATE); return true; };
export const VERSION = (self.VERSION || 'unknown') + (location.pathname.includes('/_lab/') ? ` (build ${self.BUILD})` : ''); // from version.js, which the page loads first; the build only on the test copy

const $ = (id) => document.getElementById(id);
const cv = $('view');
const ctx = cv.getContext('2d');

export const app = {
  doc: null,
  view: { x: 0, y: 0, zoom: 0.3 },   // screen = (doc + offset) * zoom
  mode: 'paint',
  tool: 'select',
  sel: 'base',                        // a layer id, 'base', or null
  sels: [],                           // every selected layer's id when there are several (it includes sel)
  // the template's own linework already draws every piece's border, so the
  // computed piece outlines start off here; they are Map mode's to show
  show: { pane: true, outlines: false, lines: true, mesh: true, kitDecals: false, kitBoxes: false },
  kitSet: 0, // which of the kit's decal sets View › Kit decals shows (see kitSet())
  custid: '',
  live: false,
  liveBad: false,                     // the last live save failed
  liveOutside: null,                  // { names, at }: files something else changed while Live was on, which Live put back
  projectId: null,                    // browser project autosave writes through to
  canUndo: false,
  canRedo: false,
  theme: 'system',
  accent: 'slate',
  colour: '#111214',                  // what the next new shape is filled with
  clipboard: null,                    // a copied layer
  shapeKind: 'ellipse',               // which ready-made shape the Shape tool draws
  bandWidth: 60,                      // px on the sheet
  bandEnds: { start: 'square', end: 'square' }, // the shape of a new band's two ends (BAND_ENDS)
  stamp: { key: 'star', size: 120 },  // what the Stamp tool places: a shape's key (see motifOf) and its size on the sheet
  trimming: false,                    // clicks on the sheet choose the selected layer's panels
  picking: null,                      // …or a pattern's: { id: which pattern, layer: its layer's id, once it has one, was: how its layer was, for Cancel }
  board: null,                        // Parts tab: the pitboard or name plate picked, or the one with what is picked on it: { p (its swatch), had (layer ids then) }; what is added since goes on it
  partWas: null,                      // what was picked on the Parts tab when it was last left
  piece: null,                        // Map mode: the selected panel's id
  finding: false,                     // Find on car: the picked panel is the one lit (see relight)
  lit: null,                          // the panels shown pink, every other one grey, on the sheet and the car: their ids (see relight)
  groupEdit: null,                    // Map mode: the group being picked, { was (its name in the map, null for a new one), name, ids }
  centreFor: null,                    // Map mode: the panel a centreline is being set on, if fixed
  mapShow: { colours: true, links: true, centres: true, carColours: true, carLinks: true, carCentres: true }, // Map mode: what shows on the sheet, and on the car with the guide on
  pairOpen: null,                     // Pair panels: the list's open row, { key, ids (one panel, or the two being checked) }
  looseHover: null,                   // Parts tab: the row under the pointer, as app.sel would name it
  inPlace: false,                     // several layers selected: Rotate turns each about its own middle, not all about one; never saved
  hidLinks: new Set(),                // Map mode: links whose colours are put away for now, see linkId in map.js; never saved
  linkHover: null,                    // Map mode: the link whose row is under the pointer
  linkOn: null,                       // Link edges: the link clicked in a panel's list, until another tool or a press elsewhere
  pairHover: null,                    // Pair panels: ids of the row under the pointer
  font: 'Arial Black',                // what the next new text is set in
  // Finish mode: what the next finish applies to —
  // { kind: 'colour', colour, layerId? } | { kind: 'layer', id } | { kind: 'area', id }
  ftarget: null,
  fmore: [],                          // more targets picked with Ctrl or Shift: a change to ftarget's finish goes on them too
  finishKind: 'matte',                // the finish a newly drawn area starts with
  // the shared map library's admin, if signed in: { key, login }; asked for
  // only on the review page, so nobody else sees it
  admin: null,
  // opened with ?review (or ?admin, as it was): nothing but the shared maps waiting for review.
  // No livery is open there, and nothing on it is saved to this browser
  reviewPage: /[?&](review|admin)\b/.test(location.search),
  // opened with ?mapper: the ordinary screen for making maps only, with the map commands on the page
  // (see mapcommands.js). No livery is kept there; the map saves itself to the maps folder chosen there
  mapperPage: /[?&]mapper\b/.test(location.search) && !/[?&](review|admin)\b/.test(location.search),
  // the Lock switch on Export sticker, put away until a lock can say who made the sticker, which needs a
  // login. All that is behind it still works, and a locked sticker opens as before
  stickerLocks: false,
  // opened with ?stickers (or ?stickers=<id>, one from the library): the painter on a clear page with no
  // car. No livery is open there; what is made is kept in the library (see the sticker maker, below)
  stickerPage: /[?&]stickers\b/.test(location.search) && !/[?&](review|admin|mapper)\b/.test(location.search),
  sticker: { id: null, saved: '' },   // the one open there: its id in the library (null: not saved yet), and what it held when it was last saved
  mapping: null,                      // the car being mapped there: { car, file (its name once saved), saved (the map as last saved), warned }
  mapsDir: null,                      // the maps folder: { name, ok (it can be written to now) }
  mapMark: null,                      // panels whose corner and edge numbers show on the sheet: ids
  reviews: null,                      // the review page's list (see maplib.openReviews); null until GitHub answers
  reviewsErr: '',
  reviewBusy: false,                  // one of them is being opened
  reviewKept: null,                   // the driver's own paint, while a map under review (or being made, on ?mapper) is on the car in its place: { car, files (see keepPaint) }
  templatesDir: '',                   // the name of the folder their templates come from
  // making exclusion zones: only when the page is opened with ?zones, so nobody makes one by accident
  zonesAsk: /[?&]zones\b/.test(location.search),
  // the shared map being reviewed: { pr, old, next (the maps; old is null for a new car), text, side }, or { pr, zone: true }
  review: null,
};
let ui = null, tools = null, mapTools = null, carGrad = null;
// who the pointer talks to (a car line being drawn on the sheet: the car gradient window)
const onSheet = () => (app.mode === 'map' ? mapTools : carGrad && carGrad.drawing() ? carGrad : tools);

// ---------- the doc ----------

const luminance = (hex) => {
  const [r, g, b] = hexToRgb(hex).map(v => v / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
// template linework has to read against the base coat it sits on
// how strongly the template's inner linework shows; this screen sets it, not
// the doc (the original screen's per-project opacity suited its dark canvas)
// The template's lines for the screen, as two pictures in a tone that reads
// against the base coat: the panel lines (strong ink in the template picture,
// thickened a little) and the mesh (faint ink; see js/template.js). Each is
// made only while it is switched on, and the template picture is let go once
// they are made (16 MB decoded): it is decoded again only to make one that was
// off. A new tone recolours them in place.
let lineCache = { src: null, dark: null, borders: null, mesh: null };
let lineLoad = null; // the template being decoded for them
function templateLines(doc) {
  const t = doc.template, dark = luminance(doc.baseColor) > 0.5, tone = dark ? '#101114' : '#ffffff';
  if (lineCache.src !== t.src) lineCache = { src: t.src, dark, borders: null, mesh: null };
  if (!app.show.lines) lineCache.borders = null;
  if (!app.show.mesh) lineCache.mesh = null;
  if (lineCache.dark !== dark) {
    for (const c of [lineCache.borders, lineCache.mesh]) {
      if (!c) continue;
      const g = c.getContext('2d');
      g.globalCompositeOperation = 'source-in'; g.fillStyle = tone; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'source-over';
    }
    lineCache.dark = dark;
  }
  const want = { borders: app.show.lines && !lineCache.borders, mesh: app.show.mesh && !lineCache.mesh };
  if (!want.borders && !want.mesh) return lineCache;
  if (!t.img) {
    if (lineLoad !== t.src) {
      const src = lineLoad = t.src;
      loadImage(src).then((img) => { if (app.doc.template && app.doc.template.src === src) { app.doc.template.img = img; lineLoad = null; requestDraw(); } }, () => { /* left without lines; not tried again */ });
    }
    return lineCache;
  }
  const img = t.img, w = img.width, h = img.height;
  const read = document.createElement('canvas');
  read.width = w; read.height = h;
  const rctx = read.getContext('2d', { willReadFrequently: true });
  rctx.drawImage(img, 0, 0);
  const src = rctx.getImageData(0, 0, w, h).data;
  const B = want.borders ? new ImageData(w, h) : null, M = want.mesh ? new ImageData(w, h) : null, rgb = dark ? [16, 17, 20] : [255, 255, 255];
  for (let i = 0; i < src.length; i += 4) {
    const ink = (255 - Math.min(src[i], src[i + 1], src[i + 2])) * (src[i + 3] / 255); // how far from white
    const to = ink >= 200 ? B : ink >= 40 ? M : null;
    if (to) { to.data[i] = rgb[0]; to.data[i + 1] = rgb[1]; to.data[i + 2] = rgb[2]; to.data[i + 3] = 255; }
  }
  const canvas = (data, bold) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.putImageData(data, 0, 0);
    if (!bold) return c;
    const out = document.createElement('canvas'); // a hairline is too faint at fit-to-screen zoom
    out.width = w; out.height = h;
    const og = out.getContext('2d');
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) og.drawImage(c, dx, dy);
    return out;
  };
  if (B) lineCache.borders = canvas(B, true);
  if (M) lineCache.mesh = canvas(M, false);
  t.img = null;
  return lineCache;
}
function newDoc() {
  const doc = createDoc();
  doc.baseColor = '#ffffff';
  return doc;
}

// ---------- view ----------

const screenToDoc = (sx, sy) => ({ x: sx / app.view.zoom - app.view.x, y: sy / app.view.zoom - app.view.y });
const docToScreen = (dx, dy) => ({ x: (dx + app.view.x) * app.view.zoom, y: (dy + app.view.y) * app.view.zoom });

let fitted = null; // the view Fit left: while it is still that, the sheet keeps fitting as the window or the pane changes
const isFitted = () => !!fitted && ['zoom', 'x', 'y'].every(k => fitted[k] === app.view[k]);
function fit() {
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  // drawing a shape: room for its window's title bar above the sheet, and the frame is told where the sheet is
  const top = app.workshop ? 66 : 0;
  app.view.zoom = Math.min(w / SIZE, (h - top) / SIZE) * (app.workshop ? 0.84 : 0.9);
  app.view.x = (w / app.view.zoom - SIZE) / 2;
  app.view.y = (top + (h - top - SIZE * app.view.zoom) / 2) / app.view.zoom;
  fitted = { ...app.view };
  if (app.workshop) {
    const st = $('stage').style;
    st.setProperty('--sx', app.view.x * app.view.zoom + 'px');
    st.setProperty('--sy', app.view.y * app.view.zoom + 'px');
    st.setProperty('--ss', SIZE * app.view.zoom + 'px');
  }
  requestDraw();
}
// the sheet moved so these points show, zoomed out if they need it; left alone when they all do
function bringIntoView(pts) {
  const w = cv.clientWidth, h = cv.clientHeight, pad = 60, at = pts.map(p => docToScreen(p.x, p.y));
  if (!at.length || !w || !h || at.every(q => q.x >= 20 && q.y >= 20 && q.x <= w - 20 && q.y <= h - 20)) return;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const z = Math.max(0.05, Math.min(app.view.zoom, (w - pad * 2) / Math.max(1, x1 - x0), (h - pad * 2) / Math.max(1, y1 - y0)));
  Object.assign(app.view, { zoom: z, x: w / z / 2 - (x0 + x1) / 2, y: h / z / 2 - (y0 + y1) / 2 });
}
function setZoom(z, cx = cv.clientWidth / 2, cy = cv.clientHeight / 2) {
  const before = screenToDoc(cx, cy); // keep the doc point under (cx, cy) fixed
  app.view.zoom = Math.max(0.05, Math.min(8, z));
  const after = screenToDoc(cx, cy);
  app.view.x += after.x - before.x;
  app.view.y += after.y - before.y;
  requestDraw();
}

// the map's corner and edge numbers on these panels, and the view on them (none: numbers off, view as it is)
function showPanels(ids) {
  app.mapMark = ids.length ? ids : null;
  const rs = ids.map(id => regionById(app.doc.regionMap, id)).filter(Boolean), h = cv.clientHeight;
  const w = cv.clientWidth;
  if (rs.length && w && h) {
    const x0 = Math.min(...rs.map(r => r.x)), y0 = Math.min(...rs.map(r => r.y)), x1 = Math.max(...rs.map(r => r.x + r.w)), y1 = Math.max(...rs.map(r => r.y + r.h));
    const z = app.view.zoom = Math.max(0.05, Math.min(8, 0.75 * Math.min(w / Math.max(1, x1 - x0), h / Math.max(1, y1 - y0))));
    app.view.x = w / z / 2 - (x0 + x1) / 2;
    app.view.y = h / z / 2 - (y0 + y1) / 2;
  }
  requestDraw();
}

// ---------- drawing ----------

// the paint as it goes to the car: soft edges mixed the accurate way
const paint = () => renderPaint(shown(), { linearEdges: true });
// the livery with the other side of every Mirrored layer added: what is painted
// and with every layer carrying the finish it ends up with
// A picture given a colour is painted as its own outline filled with that
// colour. The picture itself is kept, so the colour can be taken off again.
const tinted = new WeakMap(); // picture → { colour, canvas }: the last one made
function tintedImage(img, colour) {
  const had = tinted.get(img);
  if (had && had.colour === colour) return had.canvas;
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width; canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d', NEAR);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  canvas.res = img.res; // a picture being bent is drawn small
  tinted.set(img, { colour, canvas });
  return canvas;
}
const withTints = (doc) => (doc.layers.some(l => l.type === 'image' && l.color && l.img)
  ? { ...doc, layers: doc.layers.map(l => (l.type === 'image' && l.color && l.img ? { ...l, img: tintedImage(l.img, l.color) } : l)) }
  : doc);
// rough: for a drag. What is being dragged goes without its shadow until it is
// let go: blurring one afresh takes longer than all the rest of a frame.
// With the map on the car, the loose pieces show their own part of it, not what is at their spot.
const starts = (doc, all) => startGroups(withOutlines(startClips(doc, all))), ends = (doc) => endClips(endGroups(doc)); // what layers painted together need, before and after the rest
const shown = (rough = false) => {
  const d = withMirrors(withTints(withFinishes(starts(rough ? sansShadows(app.doc) : app.doc))));
  return ends(withSeams(guideLayer(app.doc) ? d : withPieces(d), rough));
};
function sansShadows(doc) {
  const ids = tools ? tools.dragged() : new Set();
  const drop = (l) => ids.has(l.id) && l.fx && l.fx.shadow > 0;
  return doc.layers.some(drop) ? { ...doc, layers: doc.layers.map(l => (drop(l) ? { ...l, fx: null } : l)) } : doc;
}
// The livery without the "on car" layers (the map, the exclusion zone, the kit's
// decals and boxes): those go to the car only while Live is on, so a look in
// the sim never ends up in a save or an export, and nothing has to be switched off first
const carOnly = (l) => l.type === 'image' && (l.name === GUIDE || (l.locked && CAR_ONLY.includes(l.name)));
const realShown = () => {
  const d = app.doc;
  return ends(withSeams(withPieces(withMirrors(withTints(withFinishes(starts(d.layers.some(carOnly) ? { ...d, layers: d.layers.filter(l => !carOnly(l)) } : d)))))));
};
// some of the livery's layers by themselves on a clear sheet, as they are painted. groups: those whose look is put on them
const paintOnly = (ls, groups = app.doc.groups) => paintLayers(ends(withSeams(withMirrors(withTints(starts({ ...app.doc, layers: ls, groups }, app.doc.layers))))).layers, { linearEdges: true });
const realPaint = () => renderPaint(realShown(), { linearEdges: true });
// What Live makes the spec map from: the livery's own finishes, without the "on
// car" layers. On the Map tab it is Flat all over instead, or a chrome or matte
// panel would change how the colours of the map look
const liveSpec = () => (app.mode === 'map' ? { baseMaterial: 'flat', layers: [], regionMap: app.doc.regionMap } : realShown());
let quick = false, quickTimer = null; // an edit is in full flow: draw fast, tidy up when it pauses
let dirty = true;       // the paint composite needs re-rendering
let composite = null;
let areasShown = [];    // the Spec tab's areas as they reach the spec map, made with `composite`: trimmed, mirrored, carried over linked edges
let drawQueued = false;
function requestDraw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => { drawQueued = false; draw(); });
}

// ---------- the sheet's picture ----------
// Soft edges are mixed the accurate way except while something is being
// dragged or a slider pulled: that mix is too slow for every frame of a drag.
//
// A quick picture is quicker still when only one thing is changing, which is
// nearly always: everything behind it and everything in front of it is
// painted once and kept (the engine's drag cache), and each frame repaints
// only what moved. What is "moving" is found, not told: each layer is summed
// up as a string, and the layers whose string changed since the last picture
// are the moving ones. The kept parts are used only while every other
// layer's string is still what it was, so a kept picture can never be stale.
const imgIds = new WeakMap();
let imgCount = 0;
const imgId = (img) => { if (!imgIds.has(img)) imgIds.set(img, ++imgCount); return imgIds.get(img); };
// all of a layer that its paint depends on (its picture by which picture it is, not by its bytes)
const layerSig = (l) => JSON.stringify(l, (k, v) => (k === 'src' || k === 'specSrc' ? undefined : k === 'img' || k === 'specImg' || k === 'cutSpec' ? (v ? imgId(v) : 0) : v));
const baseSig = (doc) => `${doc.baseColor}|${doc.baseMaterial || ''}|${JSON.stringify(doc.baseMatParams || null)}`;
let seen = null; // { sigs, base } of the last picture made in full
let kept = null; // { cache, sigs, base }: the parts kept round what is moving
let clearView = null; // the checkerboard over see-through name plates, made with `composite`
let clearFill = null; // a fainter checkerboard, under a sticker: thin lettering has to read against it
let accurate = false; // whether `composite` was made the accurate way
let sansGuide = false; // whether `composite` was made without the guide layer
// on the Map tab the sheet draws the map itself, so the guide (a picture of it, for the car) stays off the sheet
const wantSansGuide = () => app.mode === 'map' && !!guideLayer(app.doc);
// A Continues layer's carried pieces are left out: how many there are changes
// as it moves, and they follow from the layer itself and the map.
function sumUp(doc) {
  const own = doc.layers.filter(l => !(l.carry && l.carry.strip)), map = own.length < doc.layers.length || doc.baseMaterial === 'carbon' || own.some(l => l.material === 'carbon') ? doc.regionMap : null; // a weave follows the panels too
  return { ids: own.map(l => l.id), sigs: own.map(layerSig), base: baseSig(doc) + (map ? JSON.stringify([map.regions, map.links]) : '') };
}
// ---- the border round a sticker (doc.border, js/border.js) ----
// It is painted by itself and drawn under the sheet: it can reach past the page's edge, and what
// is being dragged goes on being drawn the quick way over it.
// The artwork as the border follows it: how solid it is and no more. No shadows, which fall over the
// border; nothing see-through; and none of the areas, which are finish only.
const bare = (doc) => ({ ...doc, groups: (doc.groups || []).map(g => ({ ...g, blend: undefined, opacity: 1 })),
  layers: doc.layers.map(l => (isArea(l) ? { ...l, visible: false } : { ...l, opacity: 1, blend: null, fx: null })) });
let borderKept = null; // { sig, made }: the last one worked out, which a change of colour leaves as it is
// → { x, y, w, h (its box on the page, which can start before 0), k, masks: [inner, outer or null] }, or null: none
// rough: a quarter of the size, for while something is moving
function borderShapes(doc, rough = false) {
  const b = doc.clear && doc.border;
  if (!b || !b.on) return null;
  const k = rough ? 0.25 : 1, d = bare(doc), sig = JSON.stringify([k, b.width, b.sharp, b.fill, b.gap, b.second.on && b.second.width, d.groups]) + d.layers.map(layerSig).join();
  if (borderKept && borderKept.sig === sig) return borderKept.made;
  const S = SIZE * k, small = document.createElement('canvas');
  small.width = small.height = S;
  const g = small.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(paintLayers(ends(starts(d)).layers), 0, 0, S, S);
  const px = g.getImageData(0, 0, S, S).data, box = paintedBox(px, S, S);
  let made = null;
  if (box) {
    const room = Math.ceil(borderRoom(b) * k) + 2, w = box.w + 2 * room, h = box.h + 2 * room, a = new Float32Array(w * h);
    for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) a[(y + room) * w + x + room] = px[((y + box.y) * S + x + box.x) * 4 + 3] / 255;
    const paper = () => Object.assign(document.createElement('canvas'), { width: w, height: h });
    const pointed = (loops, r) => {
      const c = paper().getContext('2d', { willReadFrequently: true });
      c.beginPath();
      for (const q of loops) { q.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath(); }
      c.lineJoin = 'miter'; c.miterLimit = POINT; c.lineWidth = 2 * r;
      c.fill('evenodd'); c.stroke();
      const q = c.getImageData(0, 0, w, h).data, m = new Float32Array(w * h);
      for (let i = 0; i < m.length; i++) m[i] = q[i * 4 + 3] / 255;
      return m;
    };
    const masks = borderMasks(a, w, h, b, k, pointed).map((m) => {
      if (!m) return null;
      const c = paper(), t = c.getContext('2d', { willReadFrequently: true }), im = t.createImageData(w, h);
      for (let i = 0; i < m.length; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = Math.round(m[i] * 255); }
      t.putImageData(im, 0, 0);
      c.res = k;
      return c;
    });
    made = { x: (box.x - room) / k, y: (box.y - room) / k, w: w / k, h: h / k, k, masks };
  }
  borderKept = { sig, made };
  return made;
}
// …as pictures to paint, the outer one first, with the page's point (x, y) at the sheet's corner and everything `scale` times its size.
// They have one finish between them. Holographic covers the first; the second keeps its colour, as an outline does.
const borderFinish = (b, i) => { const f = { material: b.material || 'gloss', params: b.matParams || null }, r = i ? onLine(f) : f; return { material: r.material, matParams: r.params, finishSet: true, ownUnderSparkle: i === 1 }; };
// what Crystal goes over when there is a second border, which it leaves alone: the first border here, and the artwork
const insideOf = (doc, layers) => (coverKind(doc) === 'crystal' && layers.some(l => l.id === '~b1') ? paintLayers(withTints({ ...doc, groups: [], layers: layers.filter(l => l.id !== '~b1') }).layers, { linearEdges: true }) : null);
const borderLayers = (doc, s, x, y, scale) => s.masks.map((img, i) => img && Object.assign(createImageLayer(img, '', 'Border'), borderFinish(doc.border, i), {
  id: '~b' + i, color: i ? doc.border.second.color : doc.border.color, linearMix: true, scale, x: (s.x - x + s.w / 2) * scale, y: (s.y - y + s.h / 2) * scale })).filter(Boolean).reverse();
let borderView = null; // { shapes, sig, sheet, scale }: how the border looks on screen
function borderPicture(rough) {
  const doc = app.doc, shapes = borderShapes(doc, rough);
  if (!shapes) { borderView = null; return; }
  const sig = JSON.stringify([doc.border.color, doc.border.second.color, doc.border.material, doc.border.matParams, coverKind(doc) === 'sparkle' ? doc.cover : coverKind(doc)]);
  if (borderView && borderView.shapes === shapes && borderView.sig === sig) return;
  const scale = Math.min(1, SIZE / Math.max(shapes.w, shapes.h));
  const layers = borderLayers(doc, shapes, shapes.x, shapes.y, scale);
  borderView = { shapes, sig, scale, inside: insideOf(doc, layers), sheet: paintLayers(withTints(withFinishes({ ...doc, layers })).layers, { linearEdges: !rough }) };
}
// is a point of the page on the border?
function borderAt(p) {
  if (!borderView) return false;
  const { x, y, k, masks } = borderView.shapes, i = Math.floor((p.x - x) * k), j = Math.floor((p.y - y) * k);
  return masks.some(m => m && i >= 0 && j >= 0 && i < m.width && j < m.height && m.getContext('2d').getImageData(i, j, 1, 1).data[3] > 127);
}

// ---- Crystal over a whole sticker (doc.cover, js/cover.js) ----
// What is laid over the artwork and its border on screen, at a quarter of the size while something is moving.
let coverView = null; // { sheet, x, y, w, h }: where on the page it goes
function coverPicture(rough) {
  coverView = null;
  if (coverKind(app.doc) !== 'crystal') return;
  const { x, y, w, h } = borderView ? borderView.shapes : { x: 0, y: 0, w: SIZE, h: SIZE }, k = rough ? 0.25 : Math.min(1, SIZE / Math.max(w, h));
  const sheet = Object.assign(document.createElement('canvas'), { width: Math.ceil(w * k), height: Math.ceil(h * k) }), g = sheet.getContext('2d', { willReadFrequently: true });
  g.scale(k, k); g.translate(-x, -y);
  const take = (under) => {
    g.clearRect(x, y, w, h);
    if (under) g.drawImage(under, 0, 0, w * borderView.scale, h * borderView.scale, x, y, w, h);
    g.drawImage(composite, 0, 0);
    return g.getImageData(0, 0, sheet.width, sheet.height);
  };
  const only = borderView && borderView.inside && take(borderView.inside).data, im = take(borderView && borderView.sheet);
  crystalOver(im.data, null, sheet.width, sheet.height, app.doc.cover, x, y, 1 / k, true, only);
  g.putImageData(im, 0, 0);
  coverView = { sheet, x, y, w: sheet.width / k, h: sheet.height / k };
}

function picture(wantAccurate) {
  borderPicture(!wantAccurate);
  paintPicture(wantAccurate);
  coverPicture(!wantAccurate);
}
function paintPicture(wantAccurate) {
  maskFollows(app.doc);
  let doc = shown(!wantAccurate);
  sansGuide = wantSansGuide();
  if (sansGuide) { const g = guideLayer(doc); doc = { ...doc, layers: doc.layers.filter(l => l !== g) }; }
  dirty = false;
  areasShown = doc.layers.filter(l => isArea(l) && l.visible);
  clearView = seeThroughView(doc);
  accurate = wantAccurate;
  if (wantAccurate) {
    kept = null;
    seen = sumUp(doc);
    composite = renderPaint(doc, { linearEdges: true });
    return;
  }
  const { ids, sigs, base } = sumUp(doc);
  const still = (was) => was && was.base === base && was.sigs.length === sigs.length;
  if (still(kept) && !sigs.some((sig, i) => sig !== kept.sigs[i] && !kept.cache.movingIds.has(ids[i]))) {
    composite = renderPaintWithDrag(doc, kept.cache); // only what is moving has changed
    return;
  }
  const moving = new Set();
  if (still(seen)) sigs.forEach((sig, i) => { if (sig !== seen.sigs[i]) moving.add(ids[i]); });
  const cache = moving.size ? buildDragCache(doc, { has: (id) => moving.has(seamBase(id)) }) : null; // null: they are not next to each other in the stack
  kept = cache ? { cache, sigs, base } : null;
  seen = { sigs, base };
  composite = cache ? renderPaintWithDrag(doc, cache) : renderPaint(doc, { quick: true });
}

function draw() {
  if (!app.doc) return; // a resize can land before the first doc exists
  const doc = app.doc, dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (dirty || !composite || sansGuide !== wantSansGuide()) picture(!quick);

  ctx.save();
  ctx.scale(app.view.zoom, app.view.zoom);
  ctx.translate(app.view.x, app.view.y);
  ctx.save(); // the sheet lifts off the backdrop
  ctx.shadowColor = 'rgba(10, 16, 28, .3)';
  ctx.shadowBlur = 28 * dpr;
  ctx.shadowOffsetY = 6 * dpr;
  ctx.fillStyle = doc.clear ? (clearFill ??= checkers(ctx, '#e6e8ec')) : '#ffffff';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.restore();
  ctx.imageSmoothingQuality = 'high';
  if (borderView) { const { shapes: s, scale: k, sheet } = borderView; ctx.drawImage(sheet, 0, 0, s.w * k, s.h * k, s.x, s.y, s.w, s.h); }
  ctx.drawImage(composite, 0, 0);
  if (coverView) ctx.drawImage(coverView.sheet, coverView.x, coverView.y, coverView.w, coverView.h);
  if (clearView) ctx.drawImage(clearView, 0, 0); // over it, not in it: `composite` is also what Live sends
  if (doc.template) { // (called with both off too: that lets their pictures go)
    const L = templateLines(doc);
    if (app.show.mesh && L.mesh) { ctx.globalAlpha = 0.3; ctx.drawImage(L.mesh, 0, 0, SIZE, SIZE); }
    if (app.show.lines && L.borders) { ctx.globalAlpha = 0.85; ctx.drawImage(L.borders, 0, 0, SIZE, SIZE); }
    ctx.globalAlpha = 1;
  }
  if (app.zone && app.zone.on) { // a league's exclusion zone, see-through so the paint under it shows
    ctx.fillStyle = 'rgba(255, 0, 204, .45)'; // the broadcasters' own pink (#ff00cc)
    ctx.fill(app.zone.path, 'evenodd');
    ctx.strokeStyle = '#ff00cc';
    ctx.lineWidth = 1.5 / app.view.zoom;
    ctx.stroke(app.zone.path);
  }
  if (doc.kit) { // the kit's own decals and boxes, to look at only
    const k = doc.kit, set = app.show.kitDecals && kitSet();
    const boxes = app.show.kitBoxes && k.boxes && boxesPicture();
    if (boxes) ctx.drawImage(boxes, 0, 0);
    for (const [p, a] of [[app.show.kitBoxes && !boxes && k.boxes, 0.6], [set, 1]]) {
      const img = p && kitImg(p.src);
      if (img) { ctx.globalAlpha = a; ctx.drawImage(img, p.x, p.y, p.w, p.h); }
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // screen space from here: lines stay hairline at any zoom
  const trace = (pts) => {
    ctx.beginPath();
    pts.forEach((p, i) => { const q = docToScreen(p.x, p.y); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
    ctx.closePath();
  };
  if (app.mode === 'map') {
    if (mapTools && !(app.review && app.review.zone)) mapTools.drawOverlay(ctx, getComputedStyle(document.documentElement).getPropertyValue('--sheet-line').trim() || '#1f5fe0');
    $('zoom-readout').textContent = Math.round(app.view.zoom * 100) + '%';
    $('empty').hidden = !!(doc.template || doc.layers.length);
    return;
  }
  if (app.show.outlines && doc.regionMap) {
    const onLight = luminance(doc.baseColor) > 0.5;
    ctx.lineJoin = 'round';
    for (const r of doc.regionMap.regions) {
      if (!r.points || r.kind) continue; // pieces only; the kit's zones are Map mode's
      trace(regionOutline(r));
      // one solid line that contrasts with the base coat, over a soft halo of
      // the opposite tone so it still shows where paint of its own tone is
      ctx.strokeStyle = onLight ? 'rgba(255, 255, 255, .6)' : 'rgba(16, 17, 20, .6)'; ctx.lineWidth = 4; ctx.stroke();
      ctx.strokeStyle = onLight ? '#101114' : '#ffffff'; ctx.lineWidth = 1.5; ctx.stroke();
    }
  }
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--sheet-line').trim() || '#1f5fe0';
  const sel = doc.layers.find(l => l.id === app.sel);
  if (sel && sel.visible && !sel.car && !sel.pattern && !(isShape(sel) && app.tool === 'select')) { // a car gradient has no box of its own // a shape shows its own outline and points
    try {
      trace(layerCorners(sel));
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5; ctx.stroke();
    } catch { /* a layer with no picture yet has no box */ }
  }
  if (app.mode === 'parts') { // the pitboard being added to, and the square or area picked or pointed at (a part of the car: tools.js)
    for (const p of new Set([app.board && app.board.p, swatchAt(app.looseHover || app.sel)])) {
      if (!p || p.ids) continue;
      trace(p.points || [{ x: p.x, y: p.y }, { x: p.x + p.w, y: p.y }, { x: p.x + p.w, y: p.y + p.h }, { x: p.x, y: p.y + p.h }]);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; ctx.stroke();
      ctx.setLineDash([6, 4]); ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
    }
  }
  if (tools) tools.drawOverlay(ctx, accent);
  if (carGrad) { carGrad.drawOverlay(ctx, accent); carGrad.sync(); }
  $('zoom-readout').textContent = Math.round(app.view.zoom * 100) + '%';
  $('empty').hidden = !!(doc.template || doc.layers.length || doc.clear);
  showPos();
}
// the selection's top-left corner on the sheet, for the position boxes
function selCorner() {
  const ls = app.mode === 'map' ? [] : selectedLayers();
  try {
    const cs = ls.flatMap(l => layerCorners(l));
    return cs.length ? { x: Math.round(Math.min(...cs.map(q => q.x))), y: Math.round(Math.min(...cs.map(q => q.y))) } : null;
  } catch { return null; } // a layer with no picture yet has no box
}
// Two sets of boxes: in Properties' Place, and by the zoom for when
// Properties is not showing (Finish mode, drawing a shape, the panel hidden).
function showPos() {
  const at = selCorner(), inPlace = !!$('f-pos-x') && !$('f-pos-x').closest('[hidden]');
  $('pos').hidden = !at || inPlace;
  if (!at) return;
  for (const id of ['pos-x', 'pos-y', 'f-pos-x', 'f-pos-y']) {
    const box = $(id);
    if (box && document.activeElement !== box) box.value = at[id.slice(-1)]; // not under the user's typing
  }
}
document.addEventListener('change', (e) => {
  const k = /^(?:f-)?pos-([xy])$/.exec(e.target.id || '')?.[1];
  if (!k) return;
  const at = selCorner(), v = Math.round(+e.target.value);
  if (!at || !Number.isFinite(v) || !e.target.value.trim()) return showPos();
  actions.nudge(k === 'x' ? v - at.x : 0, k === 'y' ? v - at.y : 0);
});

// ---------- undo / redo ----------
// Snapshot-based, as in the original screen: one step per settled change,
// packed small (js/history.js).
const undoStack = [], redoStack = [];
let skipCapture = false; // the save that follows an undo must not re-record it
function capture(data) {
  if (skipCapture) { skipCapture = false; return; }
  const snap = pack(data || serializeDoc(app.doc));
  if (undoStack[undoStack.length - 1] === snap) return;
  undoStack.push(snap);
  if (undoStack.length > 40) undoStack.shift();
  redoStack.length = 0;
  tidy([undoStack, redoStack]);
  syncUndo();
}
function syncUndo() {
  app.canUndo = undoStack.length > 1;
  app.canRedo = redoStack.length > 0;
  $('btn-undo').disabled = !app.canUndo;
  $('btn-redo').disabled = !app.canRedo;
}
// iRacing reads no spec map for a helmet or a suit, so there is no Spec tab to stay on
// …and no Parts tab with no template
const leaveTab = () => { if (app.doc.target !== 'car' && app.mode === 'finish' || app.mode === 'parts' && !hasParts()) actions.setMode('paint'); };
const hasParts = () => !!app.doc.template;
// a car's own parts: a helmet's or a suit's tab has only its colour squares, such as the driver's gloves
const carParts = () => (app.doc.target === 'car' ? partSets(app.doc.regionMap) : []);
// what the tab open now lists: on Parts what is on a board, on the others everything else
const listed = (l) => !!boardOf(app.doc, l) === (app.mode === 'parts');
// The Parts tab after a change, a pick or an undo: only what it lists stays picked, what is added
// goes on the board that is picked, and the finish cards are about the part that is
function atParts() {
  if (app.mode !== 'parts') { app.board = null; return; }
  const l = actions.selected();
  if (!swatchAt(app.sel) && !(l && listed(l))) { app.sel = null; app.sels = []; }
  app.sels = app.sels.filter(id => app.doc.layers.some(x => x.id === id && listed(x)));
  const at = swatchAt(app.sel), p = isBoard(at) ? at : boardOf(app.doc, actions.selected());
  if (!p) app.board = null;
  else if (!app.board || app.board.p !== p) app.board = { p, had: new Set(app.doc.layers.map(x => x.id)) };
  if (!app.board && app.tool !== 'select' && app.tool !== 'hand') { app.tool = 'select'; toolChanged(); } // nothing to draw on
  aimPart(at);
}
// the finish of the part picked: that of the area over it, else its paint's when that has one of its own
function aimPart(p = swatchAt(app.sel)) {
  app.ftarget = null; app.fmore = [];
  if (!p || !p.ids) return;
  const over = partTexture(app.doc, p.ids);
  if (over) app.ftarget = { kind: 'area', id: over.id };
  else if (p.layer && hasOwnFinish(p.layer)) app.ftarget = { kind: 'layer', id: p.layer.id };
}
// …and one made to be set, on a part that shows what its paint has
function needFinish() {
  const p = app.mode === 'parts' && !app.ftarget && swatchAt(app.sel);
  if (!p || !p.ids) return;
  textPart(app.doc, p, { material: 'gloss', matParams: null }).under = 'own';
  aimPart(p);
}
// a layer taken off its board, for one put somewhere else
// what was clipped to a layer that is now part of another is clipped to that
function passClips(gone, to) { for (const l of app.doc.layers) if (l !== to && gone.some(x => x.id === l.clipTo)) l.clipTo = to.id; }
function offBoard(l) { if (l.board) { delete l.board; l.clip = null; l.clipAt = null; } return l; }
let snapSeq = 0; // undo steps load their pictures at their own pace; only the last one asked for is shown
async function applySnap(snap) {
  const seq = ++snapSeq;
  const doc = await deserializeDoc(unpack(snap));
  if (seq !== snapSeq) return;
  if (app.mapperPage) { // which car it is and the map on it are not steps there (see runSave): they stay as they are now
    doc.car = app.doc.car; doc.customNumber = app.doc.customNumber;
    if (guideLayer(app.doc)) await syncGuide(doc, true);
    if (seq !== snapSeq) return;
  } else if (pairGuide !== null) { // pink panels are no part of a step (see runSave): they stay on
    await syncGuide(doc, true);
    if (seq !== snapSeq) return;
  }
  // a shared map turned down stays turned down, and so does one just undone
  const was = app.doc.mapFrom && app.doc.mapFrom.sha ? app.doc.mapFrom : null;
  if (!app.mapperPage) doc.mapNo = was && was.sha !== (doc.mapFrom || {}).sha ? was.sha : app.doc.mapNo;
  if (app.doc.mapBefore && !doc.mapBefore) ui.closeOffer(); // the swap it was about is undone
  app.doc = doc;
  relight(); // the step can have changed a group
  leaveTab();
  if (app.mode === 'parts') atParts();
  else if (!fixedSel() && !app.doc.layers.some(l => l.id === app.sel)) app.sel = app.doc.clear ? null : 'base';
  syncUndo();
  change();
  skipCapture = true; // after change(), which clears it for real edits
}
function undo() {
  if (saveTimer) runSave(); // an edit made a moment ago is recorded first, so it is the step taken back
  if (undoStack.length < 2) return null;
  redoStack.push(undoStack.pop());
  return applySnap(undoStack[undoStack.length - 1]); // a promise: done once it is on the sheet
}
function redo() {
  if (saveTimer) runSave(); // likewise: an edit since the undo clears what redo would bring back
  if (!redoStack.length) return;
  const snap = redoStack.pop();
  undoStack.push(snap);
  applySnap(snap);
}
function resetHistory() {
  undoStack.length = redoStack.length = 0;
  skipCapture = false;
  capture();
}

// ---------- saving: history, autosave, live ----------

// Every edit ends here. panels: false when the edit came from a control in a
// panel that must not be rebuilt under the user's hand (a colour box, a slider).
// now: true for a finished, one-off action (paste, delete, a drag let go), so
// it is its own undo step instead of merging with whatever comes next.
// While a pointer is held down (a drag on the sheet, a slider being pulled)
// more of the same edit is coming. The accurate redraw, the save and Live all
// wait for it to be let go: on a livery of many layers each of those takes
// long enough that doing them between two moves of the pointer made the drag
// itself crawl.
let held = false;
window.addEventListener('pointerdown', () => { held = true; }, true);
for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, () => { held = false; }, true);
// a picture bent by a drag was made small to keep up: made again in full once it is let go
const sharpen = () => { for (const l of app.doc.layers) if (l.img && l.img.rough) bendPicture(l); };
function settle() {
  if (held) { quickTimer = setTimeout(settle, 160); return; }
  sharpen();
  quick = false; dirty = true; requestDraw();
}
// layers added on the Parts tab go on the board that is picked: trimmed to it, and nowhere else on the car
function onBoard() {
  const { p, had } = app.board;
  for (const l of app.doc.layers) {
    if (had.has(l.id)) continue;
    had.add(l.id);
    if (l.car || l.pattern) continue; // a car gradient is the whole car's, and a pattern its panels'
    // put on the sheet elsewhere (the middle of the view, say): it moves onto the board
    try {
      const cs = layerCorners(l), cx = cs.reduce((t, q) => t + q.x, 0) / cs.length, cy = cs.reduce((t, q) => t + q.y, 0) / cs.length;
      if (!pointInPolygon(p.points, cx, cy)) moveLayer(l, Math.round(p.x + p.w / 2 - cx), Math.round(p.y + p.h / 2 - cy));
    } catch { /* a layer with no picture yet stays where it is */ }
    l.clip = [p.points.map(q => ({ x: q.x, y: q.y }))];
    l.clipAt = [{ x: Math.round(p.x + p.w / 2), y: Math.round(p.y + p.h / 2) }];
    l.board = p.name;
    l.mirrored = false;
    delete l.continues; delete l.repeat;
  }
}
function change({ panels = true, now = false } = {}) {
  skipCapture = false; // a real edit after an undo is recorded
  maskFollows(app.doc);
  oneSparkle(app.doc); // a layer pasted or brought in with another sparkle takes the livery's
  clearTimeout(quickTimer);
  quick = !panels && !now; // a drag, a slider, a nudge: more of the same is coming
  if (quick) quickTimer = setTimeout(settle, 160); else sharpen();
  dirty = true;
  liveWantPaint(); // noted now: the save fires a moment later, perhaps from another tab
  if (app.board) onBoard();
  atParts();
  requestDraw();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(runSave, now || app.mode === 'finish' ? 0 : 450); // Spec tab: Live sends the spec map at once (a slider still waits for its let go, in runSave)
  if (ui) panels ? ui.refresh() : ui.refreshChrome();
}

let saveTimer = null, lastJson = null, saveWarned = false;
// Every livery with something in it is a project (File › Open…), saved as it changes, and each tab
// holds its own: a lock per livery (Web Locks), so one livery is never open in two tabs to wipe
// each other's work. The tab remembers its livery (sessionStorage), so a reload brings back that one.
const TAB_KEY = 'overspray-livery';
let heldId = null, letGo = null;
const NEW_LIVERY = 'new'; // in place of an id: this tab has a new livery, with nothing in it to save yet
function remember(id) { try { sessionStorage.setItem(TAB_KEY, id || NEW_LIVERY); } catch { /* storage blocked: a reload opens the last one saved */ } }
// → whether this tab now holds livery `id` (false: another tab has it). The one held before is let go.
function claim(id) {
  if (!id || id === heldId) return Promise.resolve(true);
  const drop = () => { if (letGo) letGo(); letGo = null; heldId = id; };
  if (!navigator.locks) { drop(); return Promise.resolve(true); }
  return new Promise((res) => navigator.locks.request(`${persist.DB_NAME}:livery:${id}`, { ifAvailable: true }, (lock) => {
    if (!lock) return res(false);
    return new Promise((r) => { drop(); letGo = r; res(true); }); // held until let go, or the tab closes
  }).catch(() => res(true)));
}
// Backup folder (Preferences, Chrome and Edge): every saved livery also kept there as its
// .overspray file. Checked once a minute; only liveries saved since their last backup are
// written (a whole livery can be tens of MB: not on every edit). The times live with the
// projects, so the tabs share them and a new folder starts them over.
// ponytail: named after the livery, so two liveries given the same name share one file
const backupState = {
  can: () => persist.fsSupported(),
  async now() {
    const dir = await persist.getBackupFolder().catch(() => null);
    if (!dir) return null;
    const ok = (await dir.queryPermission({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted';
    app.backupPaused = !ok;
    if (ok && ui) ui.fixed('backup');
    return { name: dir.name, paused: !ok };
  },
  async pick() { try { await persist.pickBackupFolder(); await persist.saveSetting('backedUp', {}); backup(); } catch { /* cancelled */ } return backupState.now(); },
  async allow() { const dir = await persist.getBackupFolder().catch(() => null); if (dir) await dir.requestPermission({ mode: 'readwrite' }).catch(() => {}); backup(); return backupState.now(); },
  async stop() { await persist.dropBackupFolder().catch(() => {}); ui.fixed('backup'); return backupState.now(); },
};
let backingUp = false;
async function backup() {
  if (backingUp) return; // the last round is still writing
  backingUp = true;
  try {
    const dir = await persist.getBackupFolder();
    if (!dir) return;
    app.backupPaused = (await dir.queryPermission({ mode: 'readwrite' })) !== 'granted';
    if (app.backupPaused) return; // after a reload the browser wants a click first: Preferences has it
    const done = (await persist.loadSetting('backedUp').catch(() => null)) || {};
    for (const p of await persist.listProjects()) {
      if (done[p.id] && done[p.id] >= (p.updatedAt || 0)) continue;
      let json = await persist.loadProject(p.id);
      if (!json) continue;
      if (typeof json !== 'string') json = JSON.stringify(json);
      await persist.writeFileToFolder(dir, fileName(p.name) + '.overspray', new Blob([json], { type: 'application/json' }));
      done[p.id] = p.updatedAt || Date.now();
      await persist.saveSetting('backedUp', done);
    }
  } catch { /* the folder moved or is full: tried again next minute */ } finally { backingUp = false; }
}
setInterval(backup, 60000);
const freshId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6); // a livery's id, never the same in two tabs
// the car's name, or "Toyota Camry 2" when another livery already has it
// (compared as backup file names: "GR86", "gr86" and "GR 86" would share one file)
const fileName = (name) => (name || 'livery').replace(/[^\w.-]+/g, '_');
async function freeName(base) {
  const key = (n) => fileName(n).toLowerCase();
  const taken = new Set((await persist.listProjects().catch(() => [])).filter(p => p.id !== app.projectId).map(p => key(p.name)));
  let name = base, n = 1;
  while (taken.has(key(name))) name = `${base} ${++n}`;
  return name;
}
// A map and a template "fit" when nearly all their traced panels line up
// (see mapFit); less, and the map was made for another car or for an older
// version of this car's template, so its links may land in the wrong places
const FIT_OK = 0.9;
const misfit = (fit, what) => `${what} doesn't match: only ${Math.round(fit * 100)}% of panels line up. It may be for another car, or the template has changed.`;
const MAP_FILE_MAX = 10 * 1024 * 1024; // a real map is well under 1 MB
const LIVERY_FILE_MAX = 300 * 1024 * 1024; // a big livery is tens of MB: its template and pictures
const SAVE_FAILED = 'Could not save in the browser: its storage may be full. Export TGA keeps a copy of the paint.';
function projectThumb() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(!dirty && composite ? composite : paint(), 0, 0, 128, 128); // the picture on screen, when it is up to date: painting it all again for 128 px doubled the work of every save
  return c.toDataURL('image/jpeg', 0.6);
}
async function runSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (held && quick) { saveTimer = setTimeout(runSave, 300); return; } // mid-drag: once it is let go
  // while the pairing list is open or several panels are selected, the guide on the car (pink panels) is only for looking: not saved, not an undo step
  // (one that was on before them is saved as it was)
  const data = serializeDoc(app.mapperPage ? { ...app.doc, car: null, customNumber: false, layers: app.doc.layers.filter(l => l !== guideLayer(app.doc)) } : pairGuide === null ? app.doc : { ...app.doc, layers: app.doc.layers.flatMap(l => (l !== guideLayer(app.doc) ? l : pairGuide || [])) });
  if (app.workshop || app.reviewPage) { capture(data); if (app.reviewPage) liveSoon(); return; } // a shape being drawn: it has undo steps, but it is never saved as the livery nor sent to the car
  if (app.mapperPage) { capture(data); liveSoon(); await saveMapFile(); return; } // only the map is kept, in its folder
  if (app.stickerPage) { capture(data); await keepDraft(data); return; } // the library keeps it once it is saved
  const json = JSON.stringify(data); // stringify before capture, which is free to intern
  capture(data);
  if (!app.projectId && (app.doc.layers.length || app.doc.template)) { // something in it: kept from now on
    app.projectId = freshId();
    claim(app.projectId); // a new id: no other tab can have it
    if (ui) ui.refreshChrome(); // its name shows at the top
    const d = app.doc;
    if (d.name === 'untitled livery') freeName('Untitled livery').then((n) => { if (app.doc === d && d.name === 'untitled livery') { d.name = n; change({ now: true }); } });
  }
  if (json !== lastJson && app.projectId) {
    lastJson = json;
    try {
      await persist.saveProject(app.projectId, { name: app.doc.name, thumb: projectThumb() }, json);
      await persist.saveSetting('next-project', app.projectId); // a new tab opens the last one saved
      remember(app.projectId);
      saveWarned = false;
      if (ui) ui.fixed('save');
    } catch { // quota or private mode: the livery is still on screen, so say so once and try again on the next save
      lastJson = null;
      if (!saveWarned) { saveWarned = true; ui.say(SAVE_FAILED, true, 'save'); }
      liveSoon();
      return false;
    }
  }
  liveSoon();
}

// ---- ?stickers: the sticker maker ----
// A sticker is a livery with no base coat and no car (doc.clear), kept in the library once it is
// saved. Until then what is on the page is kept as it changes, so a closed tab loses nothing. Each
// tab has its own place for that, held by a lock (as a livery is, see claim), so two never share one.
const NO_NAME = 'Untitled sticker', PLACE_KEY = 'overspray-sticker';
let place = null, placeHas = false; // the tab's place, and whether anything is kept in it
const draftKey = (n) => 'sticker-draft-' + n;
function newStickerDoc() {
  const doc = newDoc();
  doc.clear = true;
  doc.name = NO_NAME;
  return doc;
}
// what a sticker holds, to tell if it has changed. Text's picture is left out: it is drawn again when its font arrives
const stickerSum = (data) => JSON.stringify(data, function (k, v) { return k === 'src' && this.type === 'text' ? undefined : v; });
const stickerUnsaved = (data = serializeDoc(app.doc)) => app.stickerPage && !!(data.layers.length || app.sticker.id) && stickerSum(data) !== app.sticker.saved;
async function keepDraft(data) {
  const keep = stickerUnsaved(data);
  if (!place || (!keep && !placeHas)) return;
  try {
    await persist.saveSetting(draftKey(place), keep ? { id: app.sticker.id, doc: JSON.stringify(data) } : null);
    placeHas = keep;
    saveWarned = false;
  } catch { if (!saveWarned) { saveWarned = true; ui.say("Could not keep this sticker as you go: the browser's storage may be full. Save it before you close the page", true, 'save'); } }
}
// place n, if no other tab has it → a function that lets it go again, or null
const holdPlace = (n) => (!navigator.locks ? Promise.resolve(() => {}) : new Promise((res) => navigator.locks.request(`${persist.DB_NAME}:sticker:${n}`, { ifAvailable: true }, (lock) => (lock ? new Promise((letGo) => res(letGo)) : res(null))).catch(() => res(() => {}))));
// The place this tab takes: the one it had before a reload, else one with an unfinished sticker in it
// (want: only that sticker's), else an empty one. → what was kept there, or null
async function takePlace(want) {
  let had = 0;
  try { had = +sessionStorage.getItem(PLACE_KEY) || 0; } catch { /* storage blocked */ }
  const all = [...new Set([had, 1, 2, 3, 4, 5, 6, 7, 8, 9])].filter(Boolean), ok = (d) => !!d && (!want || d.id === want);
  for (const wanted of [ok, (d) => !d]) for (const n of all) {
    const letGo = await holdPlace(n);
    if (!letGo) continue;
    const d = await persist.loadSetting(draftKey(n)).catch(() => null) || null;
    if (!wanted(d)) { letGo(); continue; }
    place = n; placeHas = !!d;
    try { sessionStorage.setItem(PLACE_KEY, n); } catch { /* it takes the first one after a reload */ }
    return d;
  }
  return null; // ponytail: nine unfinished ones at once: a tenth is not kept until it is saved
}
// the page as it opens → what to say about it, or ''
async function startStickers() {
  const id = (/[?&]stickers=([\w-]+)/.exec(location.search) || [])[1] || null;
  document.body.classList.add('stickerpage');
  document.title = 'Stickers · Overspray';
  app.sel = null;
  app.doc = newStickerDoc();
  const draft = await takePlace(id).catch(() => null);
  let say = '';
  try {
    if (draft) {
      app.doc = await deserializeDoc(JSON.parse(draft.doc));
      app.sticker = { id: draft.id, saved: '' };
      say = 'Your unfinished sticker is back. New starts an empty one';
    } else if (id) {
      const body = await persist.loadLibraryItem(id);
      if (!body || !body.doc) throw new Error('gone');
      app.doc = await deserializeDoc(body.doc);
      app.sticker = { id, saved: stickerSum(serializeDoc(app.doc)) };
    }
  } catch { app.doc = newStickerDoc(); say = 'That sticker could not be opened, so this is an empty one'; }
  app.doc.clear = true;
  stickerAddress();
  return say;
}
// a reload opens the same one again
const stickerAddress = () => { try { history.replaceState(null, '', '?stickers' + (app.sticker.id ? '=' + app.sticker.id : '')); } catch { /* the address stays as it was */ } };
async function openSticker(doc, id) {
  await setDoc(doc, null);
  app.sticker = { id, saved: stickerSum(serializeDoc(doc)) };
  stickerAddress();
  ui.refresh();
}
// before another takes the page → false when it should stay
async function letStickerGo() {
  if (!stickerUnsaved()) return true;
  const what = await ui.saveFirst(app.doc.name);
  return what === 'drop' || (what === 'save' && await saveSticker());
}
// A sticker as it goes on a car: its paint and its finishes, each a picture of just the box it fills
// → { src, specSrc, box (on its page), paint (the canvas) }, or null when nothing is painted
function stickerPics(doc) {
  const art = cutOut(ends(withTints(withFinishes(starts(doc))))), s = art && borderShapes(doc);
  const kept = ({ paint, spec, box }) => ({ src: paint.toDataURL('image/png'), specSrc: spec.toDataURL('image/png'), box, paint });
  if (!s) return art && kept(crystalled(doc, art));
  // with its border: the artwork's two pictures laid over it, on a sheet that starts where the border does,
  // since that can be off the page. One too big for the sheet is made to fit.
  const { box } = art, x = Math.min(s.x, box.x), y = Math.min(s.y, box.y), k = Math.min(1, SIZE / Math.max(Math.max(s.x + s.w, box.x + box.w) - x, Math.max(s.y + s.h, box.y + box.h) - y));
  const over = Object.assign(createSticker(art.paint, '', art.spec, '', 'Artwork', { id: '', at: 0, box }), { scale: k, x: (box.x - x + box.w / 2) * k, y: (box.y - y + box.h / 2) * k });
  const layers = [...borderLayers(doc, s, x, y, k), over], all = cutOut(withTints(withFinishes({ ...doc, groups: [], layers }))), inside = insideOf(doc, layers);
  const only = inside && inside.getContext('2d').getImageData(all.box.x, all.box.y, all.box.w, all.box.h).data;
  return kept(crystalled(doc, { ...all, box: { x: x + all.box.x / k, y: y + all.box.y / k, w: all.box.w / k, h: all.box.h / k } }, only));
}
// …with Crystal over it, if the sticker has that
function crystalled(doc, pics, only = null) {
  if (coverKind(doc) !== 'crystal') return pics;
  const { paint, spec, box } = pics, [p, s] = [paint, spec].map(c => c.getContext('2d')), { width: w, height: h } = paint, a = p.getImageData(0, 0, w, h), b = s.getImageData(0, 0, w, h);
  crystalOver(a.data, b.data, w, h, doc.cover, box.x, box.y, box.w / w, false, only);
  p.putImageData(a, 0, 0); s.putImageData(b, 0, 0);
  return pics;
}
// what is painted, and its finishes, cut to its box → { paint, spec, box }, or null for nothing
function cutOut(d) {
  const cut = (sheet, b) => {
    const c = document.createElement('canvas');
    c.width = b.w; c.height = b.h;
    c.getContext('2d', { willReadFrequently: true }).drawImage(sheet, -b.x, -b.y);
    return c;
  };
  const sheet = paintLayers(d.layers, { linearEdges: true });
  const px = sheet.getContext('2d').getImageData(0, 0, SIZE, SIZE).data, box = paintedBox(px, SIZE, SIZE);
  if (!box) return null;
  const paint = cut(sheet, box), spec = cut(renderSpec(d), box), g = spec.getContext('2d');
  // a finish with no paint of its own over it (an area drawn past the edge) stops where the paint does, or it would show on the car
  const s = g.getImageData(0, 0, box.w, box.h), p = paint.getContext('2d').getImageData(0, 0, box.w, box.h).data;
  for (let i = 3; i < p.length; i += 4) if (s.data[i] > p[i]) s.data[i] = p[i];
  g.putImageData(s, 0, 0);
  return { paint, spec, box };
}
// a listed sticker's pictures, loaded → what createSticker takes: { img, src, specImg, specSrc, from }, or null.
// They are kept with it as it is saved; one that came without them (an older one, or a file's) has them made here.
async function stickerBody(item) {
  const body = await libBody(item);
  let pics = body && body.pics;
  if (!pics && body && body.doc) {
    pics = stickerPics(await stickerDoc(body.doc));
  }
  if (!pics) return null;
  const { src, specSrc, box } = pics, [img, specImg] = await Promise.all([loadImage(src), loadImage(specSrc)]);
  return { img, src, specImg, specSrc, from: { id: item.id, at: item.updatedAt || 0, box }, credits: body.doc ? creditsOf(body.doc.layers || []) : cleanCredits(body.credits) };
}
// a sticker's layers as they were saved, opened and ready to be drawn
async function stickerDoc(data) {
  const d = Object.assign(await deserializeDoc(data), { clear: true });
  for (const l of d.layers) if (l.type === 'text' && (GOOGLE_FONTS.includes(l.font) || (d.googleFonts || []).includes(l.font)) && await loadWebFont(l.font, l.fontWeight || null, !!l.italic)) regenerateText(l);
  return d;
}
// who is to be credited for what is in these layers: icons from the open sets, wherever they ended up
const creditsOf = (ls) => cleanCredits(ls.flatMap(l => [...(l.credits || []), ...((l.repeat && l.repeat.shapes) || []).flatMap(m => m.credits || [])]));
// a sticker into the library, as one that is there already or a new one → whether it is saved
async function keepSticker(id, name, data, { box, paint: cut, ...kept }) {
  const k = Math.min(1, 160 / Math.max(cut.width, cut.height)), t = document.createElement('canvas');
  t.width = Math.max(1, Math.round(cut.width * k)); t.height = Math.max(1, Math.round(cut.height * k));
  const g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cut, 0, 0, t.width, t.height);
  return listSticker({ id, name, w: Math.round(box.w), h: Math.round(box.h), thumb: t.toDataURL('image/webp', 0.85), updatedAt: Date.now() }, { doc: data, pics: { ...kept, box } });
}
async function listSticker(entry, body) {
  try { await persist.saveLibraryItem(entry.id, body); } catch { libFull(); return false; }
  library.stickers = [entry, ...library.stickers.filter(x => x.id !== entry.id)];
  return saveLibrary();
}
// A sticker saved again in the maker: this livery asks once whether its own should follow.
function offerStickers(was) {
  const old = new Map(was.map(x => [x.id, x.updatedAt]));
  for (const it of library.stickers) {
    const n = app.doc.layers.filter(l => l.sticker && l.sticker.id === it.id && l.sticker.at < it.updatedAt).length;
    if (n && old.has(it.id) && old.get(it.id) !== it.updatedAt) ui.offer(`${it.name} has changed. Update ${n > 1 ? `the ${n}` : 'the one'} in this livery?`, [['Update', () => actions.updateSticker(it.id)], ['Not now', () => {}]]);
  }
}
// copy: kept as another one, and that is then the one open → whether it was saved
async function saveSticker(copy = false) {
  if (libStuck) { ui.say('The library cannot be saved to this visit. Reload to try again', true); return false; }
  const d = app.doc, pics = stickerPics(d);
  if (!pics) { ui.tip('Nothing is painted yet'); return false; }
  if (copy || d.name === NO_NAME) {
    const name = await ui.askText({ title: copy ? 'Save a copy' : 'Save the sticker', label: 'Name', value: copy ? d.name + ' 2' : 'Sticker ' + (library.stickers.length + 1), ok: 'Save' });
    if (!name) return false;
    d.name = name.slice(0, 60);
  }
  const id = (!copy && app.sticker.id) || 'k' + newId(), data = serializeDoc(d);
  if (!await keepSticker(id, d.name, data, pics)) return false;
  app.sticker = { id, saved: stickerSum(data) };
  stickerAddress();
  change({ now: true }); // the name can be new; and what was kept as unfinished goes
  ui.say(`${d.name} is saved in Library › Stickers`);
  return true;
}
addEventListener('beforeunload', (e) => { if (app.stickerPage && stickerUnsaved()) { flush(); e.preventDefault(); } });

// ---- ?mapper: the map saves itself to the maps folder ----
// One new file for each car opened, by the car and the time; more saves go to that
// same file, and one that was there before is never written over.
let mapWrites = Promise.resolve();
// force: written even when nothing changed. → { saved: the file's name }, or { saved: false, error } saying why not
function saveMapFile(force = false) { return (mapWrites = mapWrites.then(() => writeMapFile(force))); }
async function writeMapFile(force) {
  const s = app.mapping, map = app.doc.regionMap;
  if (!s || !map) return { saved: false, error: "Open a car's blank template first" };
  const text = JSON.stringify(map, null, 2), was = s.file + s.error;
  if (!force && text === s.saved) return { saved: s.file || false };
  let error = '';
  try {
    const { dir, ok } = await persist.getMapsFolder();
    app.mapsDir = dir && { name: dir.name, ok };
    if (!dir) error = 'The map is not saved: click Choose maps folder first';
    else if (!ok) error = `The map is not saved: click Allow so Overspray can write to ${dir.name} again`;
    else {
      if (!s.file) {
        const now = new Date(), two = (n) => String(n).padStart(2, '0');
        const base = `${s.car.replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').trim() || 'Car'} ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}${two(now.getMinutes())}`;
        let name = `${base}.json`;
        for (let n = 2; await persist.readFileFromFolder(dir, name); n++) name = `${base} (${n}).json`;
        s.file = name;
      }
      await persist.writeFileToFolder(dir, s.file, new Blob([text], { type: 'application/json' }));
      s.saved = text;
      s.warned = false;
    }
  } catch (err) { error = 'The map could not be saved: ' + err.message; }
  if (error && !s.warned) { s.warned = true; ui.say(error, true); } // the panel keeps saying it until it is put right
  s.error = error;
  if (was !== s.file + error && !held && !typing()) ui.refresh(); // what the panel says about it changed
  return error ? { saved: false, error } : { saved: s.file };
}

// A live save can fail for a moment and then be fine: the sim holds the paint
// file open while it reads it. So a failed one is tried again a few times
// before Live is shown as paused; otherwise that change would never reach the
// car until the next edit.
const TRACE_PX = 1400; // Make shapes reads a picture no larger than this along its longer side: enough for a logo, and quick
// a picture's pixels, brought down to no more than `max` along its longer side → { px, w, h, k (the scale) }
function pixelsOf(src, max) {
  const k = Math.min(1, max / Math.max(src.width, src.height)), w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, w, h);
  return { px: g.getImageData(0, 0, w, h).data, w, h, k };
}
// The main colours of imported pictures saved as livery colours, so they are
// in the colour list (see paintColours). pics: [{ name, src (an image or canvas), scale, scaleY }]. → how many
function keepColours(pics) {
  const d = app.doc;
  const samples = pics.map(p => { const { px, w, h, k } = pixelsOf(p.src, 512); return { name: p.name, px, w, h, weight: p.scale * (p.scaleY ?? p.scale) / (k * k) }; });
  const found = paintColours(samples, { total: SIZE * SIZE, have: d.palette.map(c => c.color) });
  for (const c of found) d.palette.push({ id: 'c' + newId(), name: c.name || 'Colour ' + (d.palette.length + 1), color: c.color });
  return found.length;
}
// A spec map (red, green, blue: metallic, roughness, clearcoat) as Spec areas
// on top (in no group, so a click picks just the one): one over the whole sheet with its main finish, and one
// for each other finish in it (see specAreas). → how many
function specToAreas(src) {
  const { px, w, h } = pixelsOf(src, TRACE_PX), got = specAreas(px, w, h);
  if (!got) return 0;
  const d = app.doc, kx = SIZE / w, ky = SIZE / h, r = (v) => Math.round(v * 100) / 100;
  const area = (rgb, i) => {
    const f = writeFinish({ met: rgb[0], rough: rgb[1], clear: rgb[2] });
    return Object.assign(createFillLayer(d.baseColor), { name: 'Spec ' + i, specOnly: true, finishOwn: true, material: f.material, matParams: f.params }); // the base coat's colour: no new colour in the colour list
  };
  const made = [Object.assign(area(got.base, 1), { rx: 0, ry: 0, rw: SIZE, rh: SIZE }), ...got.areas.map((a, i) => {
    const s = area(a.rgb, i + 2);
    s.shape = 'path';
    setShape(s, shapeMapped(a.pts, (q) => ({ x: r(q.x * kx), y: r(q.y * ky) })));
    return s;
  })];
  d.layers.push(...made);
  return made.length;
}
const keptAs = app.mapperPage ? 'mapperPaint' : 'reviewPaint'; // the setting the driver's own paint is kept in: one for each page, so neither puts back the other's
const LIVE_RETRIES = 5;
let liveBusy = false, liveAgain = false, liveRetry = null;
// Live sends in steps, each once the edits pause, because a send freezes the
// screen while it paints the car's files. First the paint as drawn on screen
// (a nudge reaches the car fast), then, after a longer quiet, the high-quality
// paint and the spec map, which can lag behind. On the Spec tab the spec map
// goes first, and the paint only if a finish that shows in it has changed.
const LIVE_WAIT = 400, LIVE_FULL_WAIT = 3000;
const liveWants = { quick: false, full: false, spec: false };
let liveTimer = null, liveEdits = 0;
// the finishes that show in the paint too: Carbon's Show in paint, Sparkle's Brightness
let inPaint = '';
const finishesInPaint = (d) => JSON.stringify([[d.baseMaterial, d.baseMatParams], ...d.layers.map(l => [l.material, l.matParams, l.id]), ...(d.finishRules || []).map(r => [r.material, r.params, r.color])].map(([m, own, of]) => {
  const { met, rough, clear, ...p } = resolveParams(m, own);
  if (m === 'carbon') delete p.contrast; // that one is only in the spec map
  return p.show > 0 || p.bright > 0 || m === 'holo' ? [m, p, of] : 0;
}).filter(Boolean));
const liveWantPaint = () => {
  const was = inPaint;
  inPaint = finishesInPaint(app.doc);
  if (app.mode !== 'finish' || inPaint !== was) liveWants.quick = liveWants.full = true;
};
const liveSoon = () => {
  clearTimeout(liveTimer);
  liveEdits++;
  liveWants.spec = true;
  liveWantPaint();
  liveTimer = setTimeout(liveTick, app.mode === 'finish' ? 0 : LIVE_WAIT); // Spec tab: no paint to wait for
};
let settling = false; // a template is being opened, and its car's folder is not picked yet
let carSheet = null; // a picture for the car that is not the one on screen (see liveTick)
async function liveTick(attempt = 0) {
  clearTimeout(liveRetry);
  if (!app.live || app.workshop) return; // a shape being drawn is not the livery
  const d = app.doc;
  if (d.target === 'car' && !d.car && (settling || !d.template && !d.layers.length)) return; // no car yet and nothing to send, or its folder is on its way: not a problem to report
  if (liveBusy) { liveAgain = true; return; }
  const part = app.mode === 'finish' && liveWants.spec ? 'spec' : nextLivePart(liveWants);
  if (!part) return;
  const key = { quick: 'quick', paint: 'full', spec: 'spec' }[part], stamp = liveEdits;
  liveWants[key] = false; // an edit during the send sets it again
  liveBusy = true;
  let res;
  try {
    // the car gets the accurate picture; if the screen's is that already, it is not made a second time
    if (part === 'paint' && (dirty || !accurate || !composite)) { picture(true); requestDraw(); }
    if (part === 'quick' && (dirty || !composite)) picture(false); // the screen's own, as the next frame would make it
    const doc = shown();
    const picked = () => {
      if (!dirty && !sansGuide && composite && (part === 'quick' || accurate)) return composite;
      // made on the canvas the screen shows: copied off it, and the screen's own picture made again, or the guide for the car stayed on the sheet
      const made = renderPaint(doc, { linearEdges: true });
      carSheet ??= Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
      const g = carSheet.getContext('2d', { willReadFrequently: true });
      g.clearRect(0, 0, SIZE, SIZE); g.drawImage(made, 0, 0);
      dirty = true; requestDraw();
      return carSheet;
    };
    res = await saveToIracing(doc, app.custid, { quiet: true, only: part === 'spec' ? 'spec' : 'paint', paint: picked, specDoc: app.mode === 'map' || app.doc.layers.some(carOnly) ? liveSpec() : undefined }); // asked for when it is needed: the sheet may have been redrawn while the folder was being reached
  } catch (err) { // a drawing error must not leave Live busy for good, skipping every later edit
    res = { ok: false, error: err && err.message };
  }
  liveBusy = false;
  if (res.ok && app.reviewKept) persist.saveSetting(keptAs + 'At', paintStamps(app.reviewKept.car, app.reviewKept.files)).catch(() => {});
  if (!res.ok) liveWants[key] = true; // still to send
  if (liveAgain) { liveAgain = false; liveTick(); return; } // a newer change is waiting: send that
  if (!res.ok && attempt < LIVE_RETRIES) { liveRetry = setTimeout(() => liveTick(attempt + 1), 400); return; }
  if (res.ok && stamp === liveEdits && nextLivePart(liveWants)) liveTimer = setTimeout(liveTick, part === 'quick' ? LIVE_FULL_WAIT : 0);
  if (res.ok && res.outside && res.outside.length) { app.liveOutside = { names: res.outside, at: new Date() }; ui.refreshChrome(); }
  if (res.ok) ui.fixed('sim');
  if (app.liveBad !== !res.ok) {
    app.liveBad = !res.ok;
    if (!res.ok) ui.say(`Live paused${res.error ? ': ' + res.error.replace(/\.$/, '') : ''}. Click Live to reconnect.`, true, 'sim');
    ui.refreshChrome();
  }
}

// ---------- logo kits ----------
const KEEPS = 'This logo keeps its own colours';
// the kits listed in logos/index.json, read once a visit; one that cannot be read is left out
let kitsLoading = null;
const logoKits = () => (kitsLoading ||= (async () => {
  try {
    const ids = await (await fetch('logos/index.json')).json();
    const got = await Promise.all(ids.map((id) => fetch(`logos/${id}/logo.json`).then((r) => r.json()).then((data) => readKit(data, id)).catch(() => null)));
    return got.filter(Boolean);
  } catch { kitsLoading = null; return []; } // offline before it was ever fetched: tried again next time
})());

// ---------- fonts ----------
// text layers are pictures of text; a Google font has to be on the page
// before they can be re-drawn in it
const fontLoads = new Map(), fontReady = new Set();
const isWebFont = (f) => GOOGLE_FONTS.includes(f) || (app.doc.googleFonts || []).includes(f);
const cssUrl = (family, faces) => 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(family).replace(/%20/g, '+') + (faces ? ':' + faces : '') + '&display=swap';
const addCss = (href) => new Promise((done) => {
  const link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = href;
  link.onload = () => done(true); link.onerror = () => { link.remove(); done(false); };
  document.head.appendChild(link);
});
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];
// What Google has of a font: { weights, italics } (the weights it comes in,
// and those of them it has a real italic for). Google's service only sends
// the weights it is asked for and refuses a request that names one the font
// lacks, so each is tried: at most twenty small requests, once for a font,
// then kept in this browser.
let fontFaces = {};
try { fontFaces = JSON.parse(localStorage.getItem('next-fontfaces') || '{}') || {}; } catch { /* asked for again */ }
const facesAsked = new Map();
function findFaces(family) {
  if (fontFaces[family]) return Promise.resolve(fontFaces[family]);
  if (facesAsked.has(family)) return facesAsked.get(family);
  const has = async (faces) => { try { return (await fetch(cssUrl(family, faces))).ok; } catch { return null; } };
  const p = (async () => {
    let info;
    if (await has('ital,wght@0,100..900;1,100..900')) info = { weights: WEIGHTS, italics: WEIGHTS, range: 'ital,wght@0,100..900;1,100..900' };
    else if (await has('wght@100..900')) info = { weights: WEIGHTS, italics: [], range: 'wght@100..900' };
    else {
      const got = await Promise.all(WEIGHTS.map((w) => has('wght@' + w)));
      if (got.every((g) => g === null)) return null; // not reachable: try again another time
      const weights = WEIGHTS.filter((w, i) => got[i]);
      const slant = await Promise.all(weights.map((w) => has('ital,wght@1,' + w)));
      info = { weights, italics: weights.filter((w, i) => slant[i]) };
    }
    fontFaces[family] = info;
    try { localStorage.setItem('next-fontfaces', JSON.stringify(fontFaces)); } catch { /* kept for this visit only */ }
    return info;
  })();
  facesAsked.set(family, p);
  p.then((info) => { if (!info) facesAsked.delete(family); });
  return p;
}
// every face of a family in one stylesheet: the browser fetches a face's file only when something is drawn in it
const allFaces = (info) => info.range || (info.italics.length
  ? 'ital,wght@' + [...info.weights.map((w) => '0,' + w), ...info.italics.map((w) => '1,' + w)].join(';')
  : 'wght@' + info.weights.join(';'));
// Puts a Google font on the page, in the weight and slant a layer asks for.
// → true once it can be drawn with, false if Google has no such font (its
// names are case-sensitive) or it is unreachable.
function loadWebFont(family, weight = null, italic = false) {
  const key = `${family}|${weight || ''}|${italic ? 'i' : ''}`;
  if (fontLoads.has(key)) return fontLoads.get(key);
  const face = textFont({ font: family, fontWeight: weight, italic });
  const p = (async () => {
    if (!weight && !italic) { // the font as it comes: also how a name is checked
      if (!await addCss(cssUrl(family))) return false;
    } else {
      const info = await findFaces(family);
      if (!info || !info.weights.length) return false;
      if (!fontLoads.has(family + '|all')) fontLoads.set(family + '|all', addCss(cssUrl(family, allFaces(info))));
      if (!await fontLoads.get(family + '|all')) return false;
    }
    try { await document.fonts.load(face); } catch { return false; }
    return document.fonts.check(face);
  })();
  fontLoads.set(key, p);
  p.then((ok) => { if (ok) fontReady.add(key); else fontLoads.delete(key); }); // a miss may be retried later
  return p;
}
// every text layer whose font is not on the page yet gets it, and is drawn again when it arrives
function ensureDocFonts() {
  const wanted = new Map();
  for (const l of app.doc.layers) if (l.type === 'text' && isWebFont(l.font)) wanted.set(`${l.font}|${l.fontWeight || ''}|${l.italic ? 'i' : ''}`, l);
  for (const [key, like] of wanted) {
    if (fontReady.has(key)) continue;
    loadWebFont(like.font, like.fontWeight || null, !!like.italic).then((ok) => {
      if (!ok) return;
      let touched = false;
      for (const l of app.doc.layers) if (l.type === 'text' && `${l.font}|${l.fontWeight || ''}|${l.italic ? 'i' : ''}` === key) { regenerateText(l); touched = true; }
      if (touched) { dirty = true; requestDraw(); }
    });
  }
}

// ---------- what the menus do ----------

// the name a palette gives its base coat colour: it goes on the base coat when used
const BASE_COAT = 'Base coat';

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const safeName = () => (app.doc.name || 'livery').replace(/[^\w.-]+/g, '_');

// ?mapper: a template just opened becomes the car being mapped. The last car's map
// is saved and its own paint goes back on it first.
async function startMapping(d, car) {
  if (app.live || app.reviewKept) await actions.reviewLiveOff();
  await flush();
  app.mapping = app.mapMark = null;
  await setDoc(d, null);
  app.mapping = { car: car || 'Car', file: null, saved: JSON.stringify(d.regionMap, null, 2), warned: false, error: '' }; // nothing is saved until something is mapped
  actions.setMode('map');
}
// Is there a shared map for this livery's car, or a newer version of the one it uses? A car
// with no map work yet takes it straight away when its template was just opened (fresh);
// anyone else is asked. Offline, or with no such map, nothing is said.
let mapAsk = 0; // only the last livery opened is looked up
async function checkShared(fresh = false) {
  const ask = ++mapAsk, off = () => ask !== mapAsk || app.workshop || !app.doc.regionMap;
  if (app.mapperPage || app.reviewPage || off() || !app.doc.template || app.doc.target !== 'car') return;
  ui.closeOffer();
  try {
    const file = maplib.sharedFor(app.doc, await maplib.listMaps());
    if (!file || off()) return;
    const known = () => (app.doc.mapFrom && app.doc.mapFrom.sha === file.sha) || (app.doc.mapNo === file.sha && !(fresh && mapUntouched(app.doc.regionMap)));
    if (known()) return;
    const map = readMap(await maplib.fetchMap(file.url)), sum = maplib.mapSum(map);
    if (off() || known() || !(mapFit(app.doc.regionMap, map) >= FIT_OK)) return;
    if (maplib.mapSum(app.doc.regionMap) === sum) { app.doc.mapFrom = { name: file.name, sha: file.sha, sum }; return keepQuietly(); } // the very same map: most likely the one they shared
    if (fresh && mapUntouched(app.doc.regionMap)) {
      await flush(); // the template is an undo step of its own, so Undo takes off only the map
      if (off()) return;
      if (mapUntouched(app.doc.regionMap)) { await useShared(file, map); ui.say('Shared map loaded for this car. Undo takes it off'); return; }
    }
    const newer = !!(app.doc.mapFrom && app.doc.mapFrom.sha);
    const no = () => { app.doc.mapNo = file.sha; keepQuietly(); };
    const yes = () => { if (off()) ui.tip('Finish the shape first, then use Map › Browse maps…'); else useShared(file, map).then(() => { actions.setMode('map'); ui.showCard('m-file'); }); }; // to look it over, with Swap back at hand
    if (newer) ui.offer('The shared map for this car has been updated.' + (maplib.mapEdited(app.doc) ? " You've changed yours, and updating replaces your changes." : ''), [['Update', yes], ['Keep mine', no]]);
    else ui.offer("There's a shared map for this car.", [['Use it', yes], [mapUntouched(app.doc.regionMap) ? 'No thanks' : 'Keep mine', no]]);
  } catch { /* offline, or a map that cannot be read: Browse maps says why */ }
}
// a shared map takes the place of the one there, which is kept for Swap back when it had work in it
async function useShared(file, map) {
  const d = app.doc, sum = maplib.mapSum(map), had = d.regionMap && !mapUntouched(d.regionMap) && maplib.mapSum(d.regionMap) !== sum;
  if (had) d.mapBefore = { map: JSON.stringify(d.regionMap), from: d.mapFrom || null };
  d.mapFrom = { name: file.name, sha: file.sha, sum };
  d.mapNo = null;
  await putMap(map);
  if (had) ui.offer('Map swapped. Check your mirrored designs and patterns.', [['Swap back', actions.swapMapBack]]);
}
async function putMap(map, msg) {
  mapTools.cancel(); // whatever was being done was on the map before
  app.hidLinks.clear();
  app.doc.regionMap = map;
  app.piece = null;
  await actions.mapChanged(msg);
}
function readMap(text) {
  if (text.length > MAP_FILE_MAX) throw new Error('the file is too big for a map');
  return parseRegionMap(JSON.parse(text));
}
// saved with the livery without an undo step of its own: nothing on screen changed
async function keepQuietly() {
  await flush();
  if (undoStack.length) undoStack[undoStack.length - 1] = pack(serializeDoc(app.doc));
  await runSave();
}
// → false (and nothing changes) when another tab has that livery open
async function setDoc(doc, projectId) {
  await flush();
  if (projectId && !await claim(projectId)) return false;
  if (!projectId) { if (letGo) letGo(); letGo = heldId = null; }
  if (!app.stickerPage) remember(projectId);
  mapAsk++; if (ui) ui.closeOffer(); // about the livery before
  app.hidLinks.clear();
  if (tools) tools.cancel();
  if (mapTools) mapTools.cancel();
  app.piece = app.centreFor = null;
  app.groupEdit = null;
  if (litOnCar !== null) { setGuidePink(null); pairGuide = null; litOnCar = null; } // the pink panels were the last livery's
  app.lit = null; app.finding = false;
  app.trimming = false; app.picking = null; app.board = null;
  app.doc = doc;
  if (!doc.template && app.mode === 'map') actions.setMode('paint'); // Map is greyed out with no template
  leaveTab();
  oneSparkle(doc); // an older livery could have a different sparkle on each layer: they all take the first one's
  app.projectId = projectId;
  app.sel = doc.clear ? null : 'base'; app.sels = [];
  lastJson = null;
  ensureDocFonts();
  fit();
  resetHistory();
  change();
}
// the warning for pictures a livery could not load (see deserializeDoc), or '' when none
function missingNote(doc) {
  const names = (m) => `${m.length} picture${m.length > 1 ? 's' : ''} (${m.slice(0, 3).join(', ')}${m.length > 3 ? ', …' : ''})`;
  const m = doc.missingPictures || [], w = doc.webPictures || [];
  const one = m.length === 1, oneWeb = w.length === 1;
  return [
    m.length ? `${names(m)} could not be loaded: ${one ? 'it is' : 'they are'} kept but blank. Open the livery again once ${one ? 'it' : 'they'} can be reached.` : '',
    w.length ? `${names(w)} ${oneWeb ? 'points' : 'point'} to a website instead of being stored in the livery, so ${oneWeb ? "it isn't" : "they aren't"} loaded and ${oneWeb ? 'stays' : 'stay'} blank. Bring ${oneWeb ? 'it' : 'them'} in again from a file.` : '',
  ].filter(Boolean).join(' ');
}
// lands any pending edit in its own project before the doc is swapped
const flush = () => (saveTimer ? runSave() : Promise.resolve());

// Every selected layer, back to front. `sels` only counts while it holds the
// primary selection, so code that just sets app.sel never leaves a stale set.
// Finish mode's pick. how: none = t alone; 'add' = t joins (and leads) or leaves;
// 'range' = every row of the Finishes list from the lead to t
const fkey = (t) => t.kind + ':' + (t.kind === 'colour' ? t.colour : t.id);
function pickFinish(t, how) {
  if ((t && t.kind === 'cover') || (app.ftarget && app.ftarget.kind === 'cover')) how = null; // what lies over the whole sticker is picked alone
  const lead = app.ftarget, list = finishList(app.doc);
  const a = lead ? list.findIndex(f => fkey(f) === fkey(lead)) : -1, b = t ? list.findIndex(f => fkey(f) === fkey(t)) : -1;
  if (how === 'range' && a !== -1 && b !== -1) {
    app.fmore = list.slice(Math.min(a, b), Math.max(a, b) + 1).filter((_, i) => i + Math.min(a, b) !== a)
      .map(f => f.kind === 'colour' ? { kind: 'colour', colour: f.colour } : { kind: f.kind, id: f.id });
    return;
  }
  if (!how || !lead || !t) { app.ftarget = t; app.fmore = []; return; }
  const all = [lead, ...app.fmore], i = all.findIndex(x => fkey(x) === fkey(t));
  if (i === -1) all.unshift(t); else all.splice(i, 1);
  app.ftarget = all[0] || null; app.fmore = all.slice(1);
}

// the car's extra colour a selection names ('sw0', 'sw1', …), or null
const swatchAt = (id) => /^sw\d+$/.test(id || '') ? (app.doc.swatches || [])[+id.slice(2)] || null : looseAt(id);
// a part, picked on the Parts tab by one of its panels' ids with pc: before it: read and coloured as those squares are.
// Its colour is that of the layer that fills it, which is made when it is given one
function looseAt(id) {
  const set = /^pc:/.test(id || '') && carParts().find(s => s.ids.includes(id.slice(3)));
  if (!set) return null;
  const layer = () => partLayer(app.doc, set.ids);
  return { ...set, own: !!layer(), layer: layer(), texture: partTexture(app.doc, set.ids) || layer(), get color() { return (layer() || {}).color || app.doc.baseColor; }, set color(c) { paintPart(app.doc, set, c); pruneGroups(); }, get ref() { return (layer() || {}).colorRef; }, set ref(r) { const l = layer(); if (l) l.colorRef = r; } };
}
// the base coat or an extra colour: a colour of the livery's, not a layer
const fixedSel = () => app.sel === 'base' || (app.sel === 'border' && !!app.doc.clear) || !!swatchAt(app.sel);

function selectedLayers() {
  const ids = app.sels.length > 1 && app.sels.includes(app.sel) ? app.sels : app.sel && app.sel !== 'base' ? [app.sel] : [];
  return app.doc.layers.filter(l => ids.includes(l.id));
}
let anchor = null; // the layer clicked last in the Layers list: where a Shift+click's range starts
// the ids picked up with this one: its group, or just itself. The car's parts are each
// picked alone, unless the whole group is asked for (its row in the Layers list)
function groupOf(id, whole = false) {
  const l = app.doc.layers.find(x => x.id === id);
  return l && l.groupId && (whole || l.groupId !== PARTS) ? app.doc.layers.filter(x => x.groupId === l.groupId).map(x => x.id) : [id];
}
// the groups these layers are in, as they are now, for copies: how many layers each has, and where its first picture among these stands
const groupsIn = (ls) => (app.doc.groups || []).filter(g => ls.some(l => l.groupId === g.id)).map(g => ({ ...g, size: app.doc.layers.filter(l => l.groupId === g.id).length, at: ls.filter(l => l.groupId === g.id).map(placeOfPic).find(Boolean) }));
// after a move: a layer put between two of a group's layers joins that group;
// one moved away from the rest of its own leaves it
function settleGroups(ids) {
  const L = app.doc.layers;
  for (const id of ids) {
    const i = L.findIndex(l => l.id === id);
    if (i === -1) continue;
    const g = L[i].groupId, a = (L[i - 1] || {}).groupId, b = (L[i + 1] || {}).groupId;
    if (a && a === b && a !== PARTS) L[i].groupId = a; // (the car's parts are the Parts tab's: nothing else joins them)
    else if (g && a !== g && b !== g && L.some(l => l.groupId === g && l !== L[i])) L[i].groupId = null;
  }
  pruneGroups();
}
// a group needs two members to mean anything (but one part is still in Parts, and one
// layer may have a blend, an opacity or a mask from its group)
function pruneGroups() {
  const d = app.doc, n = new Map();
  for (const l of d.layers) if (l.groupId) n.set(l.groupId, (n.get(l.groupId) || 0) + 1);
  d.groups = (d.groups || []).filter(g => n.get(g.id) >= (g.id === PARTS || hasLook(g) ? 1 : 2));
  const left = new Set(d.groups.map(g => g.id));
  for (const l of d.layers) if (l.groupId && l.groupId !== PARTS && !left.has(l.groupId)) l.groupId = null;
}
// a fill that fades to nothing ends in its own colour, see-through: keep that true when the colour changes
function keepFadeOut(l) {
  if (typeof l.color2 === 'string' && l.color2.length === 9 && l.color2.endsWith('00')) l.color2 = l.color + '00';
}
// in Finish mode the paint is not to be disturbed: only an area may be changed
// a pattern's drawing is here, or it says why not
async function patternReady(id) {
  try { await loadPattern(id); return true; } catch { ui.say('That pattern did not load. Check the internet connection and try again.', true); return false; }
}
// a pattern's fade along the car with these arrows: laid one after another until a bar is moved by hand (set)
const alongWith = (was, lines, set = was.set) => cleanAlong({ on: was.on, set, lines: set && lines.length ? lines : layBars(lines) });
// a pattern layer (or a new one, for the pattern being picked) put on these panels; on none, it goes
function putPattern(l, ids) {
  const old = l && l.pattern, pattern = old ? withPanels(old, ids) : cleanPattern({ id: app.picking.id, panels: ids }), pts = pattern && patternOutline(app.doc.regionMap, ids);
  if (!pts) {
    app.doc.layers = app.doc.layers.filter(x => x !== l);
    app.picking.layer = null;
    app.sel = null; app.sels = [];
    app.ftarget = null; app.fmore = [];
    pruneGroups();
  } else {
    if (!l) {
      l = createFillLayer(app.colour);
      l.shape = 'path'; l.name = patternKind(pattern.id).name;
      app.doc.layers.push(l);
      app.picking.layer = l.id;
      landed([l]);
    }
    l.pattern = pattern;
    if (l.along) l.along = alongWith(l.along, linesFor(app.doc.regionMap, l.along.lines, ids));
    setShape(l, pts);
    app.sel = l.id; app.sels = [];
  }
  change({ now: true });
}
// Layers just put on the sheet. On the Spec tab they are areas, and what the
// Finish panel sets next: a logo's parts, or a saved group's, all together.
const stickerPicked = () => { const l = actions.selected(); return l && l.sticker ? l : null; };
function landed(made) {
  if (app.mode === 'parts' && !app.board) actions.setMode('paint'); // no board to put it on: it goes on the car
  if (app.mode !== 'finish') return;
  for (const l of made) asArea(l, app.finishKind);
  const ts = made.map(l => ({ kind: 'area', id: l.id }));
  app.ftarget = ts.pop(); app.fmore = ts;
}
const painting = () => app.mode === 'paint' || app.mode === 'parts'; // where layers are painted
const canChange = () => app.mode !== 'finish' || isArea(actions.selected());
let spaceHeld = false; // Space is down: a drag moves the sheet
let handFrom = 'select'; // the tool that was armed when the Hand was taken up
let pairingOn = false, unpaired = new Set(), pairGuide = null; // unpaired: exact pairs taken apart by hand, not paired again this visit; // pairGuide: the guide as it was before pink panels took its place on the car, false if it was off; null while there are none
const guideAsItWas = () => { const g = guideLayer(app.doc); return g ? { ...g } : false; };
// Map tab: while a group is being picked its panels are pink on the sheet and
// the car and the rest grey, so a wrong one is easy to spot. Another tool or
// tab only puts it aside: it is still there on coming back to Select
let layWas = '[]'; // the map's places when the part being placed was picked, for Cancel
function layStart() { layWas = JSON.stringify((app.doc.regionMap && app.doc.regionMap.places) || []); }
const groupEditing = () => (app.groupEdit && app.mode === 'map' && (app.tool === 'mpick' || (app.tool === 'hand' && handFrom === 'mpick')) ? app.groupEdit : null);
let litOnCar = null; // the ones the car shows now, null while it is not showing any this way
async function lightCar() {
  const ids = app.lit, key = ids && ids.join('|');
  if (key === litOnCar) return;
  litOnCar = key;
  if (ids) {
    if (pairGuide === null) pairGuide = guideAsItWas();
    setGuidePink(ids, true);
    await syncGuide(app.doc, true);
  } else {
    setGuidePink(null);
    await syncGuide(app.doc, !!pairGuide); // the car goes back to how it was
    pairGuide = null;
  }
  // only a look: nothing to save or undo, and no panel to rebuild under the user's hand
  dirty = true;
  liveWantPaint();
  requestDraw();
  liveSoon();
}
// after anything that changes which panels are lit
function relight() {
  const g = groupEditing(), look = app.finding && !g && app.mode === 'map' && (app.tool === 'mpick' || (app.tool === 'hand' && handFrom === 'mpick')) && app.piece;
  if (!look) app.finding = false; // another tool or tab, or no panel: the car is never left grey
  app.lit = g ? g.ids : look ? [app.piece] : null;
  requestDraw();
  return guideTurn(lightCar);
}
const toolChanged = () => {
  // the pairing list is open while Pair panels is armed (or the Hand taken up from it)
  const pairing = app.mode === 'map' && (app.tool === 'mpair' || (app.tool === 'hand' && handFrom === 'mpair'));
  if (pairing && !pairingOn) actions.pairStart();
  else if (!pairing && pairingOn) actions.pairEnd();
  pairingOn = pairing;
  relight();
  cv.classList.toggle('draw', (app.tool !== 'select' && app.tool !== 'mpick' && app.tool !== 'hand') || app.trimming || !!app.picking);
  handCursor();
};
// the open hand: Space is held, or the Hand tool is armed (never in the draw-a-shape window, whose view is held still)
const handCursor = () => cv.classList.toggle('pan', (spaceHeld || app.tool === 'hand') && !app.workshop);

// The library's list: pictures and sets as { id, name, thumb, … } without
// their data, which is read from storage only when one is used (libBody);
// shapes and palettes, which are small, in full. See js/library.js.
let library = { logos: [], shapes: [], sets: [], stickers: [], palettes: [] }; // sets: several layers kept as one thing (a badge in three colours, a logo with its lettering)
// The library is shared by every tab: a tab that saves it tells the others, which read it again,
// so one tab never writes back an old copy over what another just added.
const libTalk = 'BroadcastChannel' in self ? new BroadcastChannel(persist.DB_NAME + ':library') : null;
const readLibrary = (lib) => ({ logos: Array.isArray(lib?.logos) ? lib.logos : [], shapes: Array.isArray(lib?.shapes) ? lib.shapes : [], sets: Array.isArray(lib?.sets) ? lib.sets : [], stickers: Array.isArray(lib?.stickers) ? lib.stickers : [], palettes: readPalettes(lib?.palettes) });
let libStuck = false; // the old library could not be moved: nothing is saved this visit, so the move can be tried again
const libFull = () => ui.say("Could not save to the library: the browser's storage may be full", true);
// → whether it was saved
const saveLibrary = () => (libStuck ? Promise.resolve(false) : persist.saveLibraryIndex(library).then(() => { if (libTalk) libTalk.postMessage('saved'); return true; }).catch(() => { libFull(); return false; }));
if (libTalk) libTalk.onmessage = async () => { try { const was = library.stickers; library = readLibrary(await persist.loadLibraryIndex()); if (ui) { ui.refresh(); ui.libraryChanged(library); offerStickers(was); } } catch { /* keeps the copy it has */ } };
// a picture or set into the library: its data first, then the list that names it
async function keepInLibrary(kind, entry, body) {
  if (libStuck) return;
  try { await persist.saveLibraryItem(entry.id, body); } catch { libFull(); return; }
  library[kind].unshift(entry);
  await saveLibrary();
}
// a listed picture's, set's or sticker's data: { src }, { layers } or { doc }, or null if it is gone
const libBody = (item) => (item.src || item.layers || item.doc ? Promise.resolve(item) : persist.loadLibraryItem(item.id).catch(() => null));
// a small picture of a library picture, for the Library window
async function thumbOf(src) {
  try {
    const img = await loadImage(src), k = Math.min(1, 160 / Math.max(img.width, img.height, 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', 0.85); // keeps see-through parts; PNG where WebP can't be made
  } catch { return ''; }
}
// The library as it was until build 316, one record, into the new layout. It
// runs at every start: it does nothing once the old record is gone, and picks
// up anything a tab still on the old version has saved since.
async function moveOldLibrary() {
  const old = await persist.loadOldLibrary();
  if (!old) return;
  const have = new Set((await persist.loadLibraryIndex())?.logos?.map((x) => x.id) || []);
  const made = {};
  for (const p of readLibrary(old).logos) if (p.id && typeof p.src === 'string' && !have.has(p.id)) made[p.id] = { thumb: await thumbOf(p.src), sum: textSum(p.src) };
  await persist.moveOldLibrary((now) => moveIn(old, readLibrary(now), made), old);
}
// The copy of the old library that move kept: let go once everything in it is
// in the library too, each picture and set read to be sure.
// → what the library is missing, for settleOldCopy to ask about, or null
async function checkOldCopy() {
  if (libStuck) return null;
  const kept = await persist.loadOldCopy();
  if (!kept) return null;
  const old = readLibrary(kept), gone = new Set(), listed = new Set([...library.logos, ...library.sets].map((x) => x.id));
  for (const x of [...old.logos, ...old.sets]) {
    if (!listed.has(x.id)) continue;
    const body = await persist.loadLibraryItem(x.id); // cannot be read: that throws, and the copy stays
    if (!body || !(body.src || body.layers)) gone.add(x.id);
  }
  const left = leftBehind(old, library, gone), made = {};
  if (!Object.values(left).some((l) => l.length)) { await persist.dropOldCopy(); return null; }
  for (const x of left.logos) x.thumb = (made[x.id] = { thumb: await thumbOf(x.src), sum: textSum(x.src) }).thumb;
  return { old, gone, left, made };
}
async function settleOldCopy({ old, gone, left, made }) {
  try {
    if (await ui.oldItems(left)) {
      await persist.addToLibrary((now) => moveIn(old, withoutItems(readLibrary(now), gone), made));
      library = readLibrary(await persist.loadLibraryIndex());
      if (libTalk) libTalk.postMessage('saved');
      ui.refresh();
      ui.say('Put back in your library');
    }
    await persist.dropOldCopy();
  } catch { libFull(); } // the copy stays, and is asked about again next time
}
// A shape brought in from outside (an icon, an SVG file) is kept in the
// library, so it is there for Repeat and stamps too. One already kept (the
// same icon again) is not kept twice. → the library's copy
function keepShape(made) {
  const icon = made.credit ? made.credit.icon : null;
  const had = icon && library.shapes.find(x => (x.credits || []).some(c => c.icon === icon));
  if (had) return had;
  const { credit, ...rest } = made;
  const item = { id: 's' + newId(), ...rest, ...(credit ? { credits: [credit] } : {}) };
  library.shapes.unshift(item);
  saveLibrary();
  return item;
}

// settings of a text layer that change what its picture looks like
const TEXT_KEYS = new Set(['text', 'font', 'fontSize', 'textColor', 'outlineColor', 'outlineWidth', 'italic', 'letterSpacing', 'curve', 'fontWeight', 'lineSpacing', 'align']);

// a copy that shares nothing editable with the original (pictures are shared:
// they are never changed in place)
function cloneLayer(l) {
  const c = { ...l, id: newId() }; // still tagged with the original's group: paste gives copies a group of their own
  for (const k of ['pts', 'clipAt', 'stops']) if (Array.isArray(l[k])) c[k] = structuredClone(l[k]);
  if (Array.isArray(l.clip)) c.clip = l.clip.map(poly => poly.map(q => ({ ...q })));
  for (const k of ['matParams', 'fx', 'fadeFrom', 'fadeTo']) if (l[k]) c[k] = { ...l[k] };
  return c;
}

// Where a fade runs is set by two dots on the sheet (fadeFrom, fadeTo). Shapes
// selected together share them, so one fade runs across them all: those of
// `ls` that follow a fade line and have no dots yet take the dots another of
// them has, or else fresh ones laid across them all. fresh: lay them anew (the
// style changed, and its dots start somewhere else).
function aim(ls, fresh) {
  const using = ls.filter(hasAim);
  if (!using.length) return;
  const had = fresh ? null : using.find(l => l.fadeFrom && l.fadeTo);
  const x0 = Math.min(...using.map(l => l.rx)), y0 = Math.min(...using.map(l => l.ry));
  const box = { x: x0, y: y0, w: Math.max(...using.map(l => l.rx + l.rw)) - x0, h: Math.max(...using.map(l => l.ry + l.rh)) - y0 };
  const ends = had ? { a: had.fadeFrom, b: had.fadeTo } : fadeEnds(using[0], fadeStyleOf(using[0]), box);
  for (const l of using) if (fresh || !(l.fadeFrom && l.fadeTo)) { l.fadeFrom = { ...ends.a }; l.fadeTo = { ...ends.b }; }
}
const newSeed = () => (Math.random() * 0x7fffffff) | 0;
// the next colour for a repeat's copies: one already in the livery that they
// do not have yet, else a plain one
function nextMix(colors) {
  const has = new Set(colors.map(c => String(c || '').toLowerCase()));
  const livery = [app.doc.clear ? null : app.doc.baseColor, ...app.doc.layers.map(layerColour)].filter(Boolean).map(c => c.toLowerCase());
  return [...livery, '#ffffff', '#101114', '#808080'].find(c => !has.has(c)) || '#808080';
}
// What a repeat's copies take, or a stamp places, from its key: a ready-made
// shape's name, or 'own:<id>' for one saved in the library. A library shape
// is copied in, so the livery does not depend on this browser's library.
function motifOf(key) {
  if (SHAPES[key]) return { kind: key };
  const it = library.shapes.find(x => 'own:' + x.id === key);
  if (!it) return null;
  return { kind: 'own', id: it.id, name: it.name, w: it.w, h: it.h, ...(it.credits && it.credits.length ? { credits: it.credits } : {}), pts: (it.pts || boxOutline(it.shape, 0, 0, it.w, it.h)).map(q => (q.c ? { ...q, c: { ...q.c } } : { ...q })) };
}

// ---------- drawing a shape of my own ----------
// The livery is put aside and a blank sheet takes its place, so every drawing
// tool works on the new shape with nothing else in the way. The screen is
// dressed as a window of its own (see body.workshop in app.css) and the view
// is held still. Saving joins everything drawn into one shape for the library.
let aside = null; // the livery, and how its screen was left, while a shape is drawn
function startShape() {
  if (aside) return;
  tools.cancel(); mapTools.cancel();
  if (saveTimer) runSave(); // the livery's last edit is saved first: runSave reads it before it waits for anything
  aside = { doc: app.doc, view: { ...app.view }, sel: app.sel, sels: app.sels, mode: app.mode, colour: app.colour, undo: undoStack.splice(0), redo: redoStack.splice(0) };
  app.doc = createDoc();
  app.doc.name = 'shape';
  app.doc.baseColor = '#ffffff';
  app.workshop = true;
  app.mode = 'paint'; app.tool = 'pen'; app.sel = null; app.sels = []; app.board = null; app.colour = '#101114';
  app.trimming = false; app.picking = null;
  document.body.classList.add('workshop');
  $('shapebox').hidden = false;
  resetHistory();
  fit(); toolChanged();
  dirty = true;
  ui.refresh();
}
// keep: save what was drawn to the library (false: throw it away)
async function endShape(keep) {
  if (!aside) return;
  tools.cancel();
  let item = null;
  if (keep) {
    const drawn = app.doc.layers.filter(l => l.visible && l.type === 'fill' && !l.specOnly);
    if (!drawn.length) { ui.tip('Nothing is drawn yet'); return; }
    const name = await ui.askText({ title: 'Save the shape', label: 'Name', value: 'Shape ' + (library.shapes.length + 1), ok: 'Save' });
    if (!name) return; // back to drawing
    const all = joined(drawn.map(l => (isShape(l) ? l.pts : boxOutline(l.shape, l.rx, l.ry, l.rw, l.rh))));
    const b = shapeBounds(all), k = 300 / Math.max(b.w, b.h, 1e-6), r = (v) => Math.round(v * 100) / 100; // 300 px along its longer side, as icons come in
    const credits = cleanCredits(drawn.flatMap(l => l.credits || []));
    item = keepShape({ name, shape: 'path', pts: shapeMapped(all, p => ({ x: r((p.x - b.x) * k), y: r((p.y - b.y) * k) })), w: r(b.w * k), h: r(b.h * k), ...(credits.length ? { credits } : {}) });
  }
  clearTimeout(saveTimer); saveTimer = null;
  app.doc = aside.doc;
  Object.assign(app.view, aside.view);
  app.sel = aside.sel; app.sels = aside.sels; app.mode = aside.mode; app.colour = aside.colour; app.tool = app.mode === 'map' ? 'mpick' : 'select';
  undoStack.splice(0, undoStack.length, ...aside.undo);
  redoStack.splice(0, redoStack.length, ...aside.redo);
  aside = null;
  app.workshop = false;
  atParts();
  document.body.classList.remove('workshop');
  $('shapebox').hidden = true;
  skipCapture = false;
  syncUndo(); toolChanged();
  dirty = true;
  requestDraw();
  ui.refresh();
  if (item) ui.say(`${item.name} is in Your shapes`);
}

let reviewLiveBusy = false; // Live is being turned on there
// the template file a map under review goes on: the one it is named after, or else picked by hand, nearest names first
// ponytail: a pick is not remembered; keep it by car if some template never matches
async function reviewTemplate(name, files) {
  const same = templatesNamed(name, files);
  if (same.length === 1) return same[0];
  if (!files.length) { ui.say('There are no templates (PSD files) in that folder. Unzip them first', true); return null; }
  const from = same.length ? same : files, score = new Map(matchCar(name, from.map(f => f.name)).ranked.map(x => [x.folder, x.score]));
  const list = from.slice().sort((a, b) => score.get(b.name) - score.get(a.name) || a.name.localeCompare(b.name));
  const pick = await ui.pickList({ title: `Which template is ${name}?`, empty: '', items: list.map((f, i) => ({ id: String(i), name: f.name })) });
  return pick === null ? null : list[+pick];
}
// presses of C, 1, 2 and 3 take turns: each sees the guide as the one before left it
let guideQueue = Promise.resolve();
const guideTurn = (f) => (guideQueue = guideQueue.then(f, f));
const keepNumber = (v) => { app.custid = v.trim(); persist.saveSetting('custid', app.custid).catch(() => {}); };
// the palettes in a file, [] when it has none
async function palettesIn(file) {
  try { return readPalettes(JSON.parse(await file.text()), file.name.replace(/(\.palette)?\.json$/i, '')); } catch { return []; } // not JSON
}
// a palette's fonts join the livery's → how many were new
async function paletteFonts(p) {
  const d = app.doc, f = p.fonts || { google: [], custom: [] };
  let fonts = 0;
  d.googleFonts = d.googleFonts || []; d.customFonts = d.customFonts || [];
  for (const name of f.google) if (!d.googleFonts.includes(name)) { d.googleFonts.push(name); fonts++; }
  for (const font of f.custom) {
    if (d.customFonts.some(x => x.name === font.name)) continue;
    try { await registerCustomFont(font.name, font.data); d.customFonts.push({ name: font.name, data: font.data }); fonts++; } catch { /* not a usable font: left out */ }
  }
  return fonts;
}
const actions = {
  undo, redo, fit,
  drawShape: startShape,
  saveDrawnShape: () => endShape(true),
  cancelShape: () => endShape(false),
  zoomBy: (f) => setZoom(app.view.zoom * f),
  change,

  // ---- stickers ----
  // the sticker maker in a tab of its own, so the livery stays open; id: with that sticker from the library
  openMaker(id = '') { const tab = window.open('?stickers' + (id ? '=' + id : ''), '_blank'); if (tab) tab.opener = null; else ui.say('Allow pop-ups for this site to open the sticker maker', true); },
  async newSticker() { if (await letStickerGo()) await openSticker(newStickerDoc(), null); },
  async pickSticker() {
    const id = await ui.pickSticker(library.stickers.filter(x => !x.locked));
    if (id) await actions.showSticker(id);
  },
  // one from the library onto the maker's page → whether it is there
  async showSticker(id) {
    if (id === app.sticker.id) return true;
    if (!await letStickerGo()) return false;
    try { await openSticker(Object.assign(await deserializeDoc((await persist.loadLibraryItem(id)).doc), { clear: true }), id); return true; }
    catch { ui.say('Could not open that sticker', true); return false; }
  },
  copySticker: () => saveSticker(true),
  stickerIn: (id) => library.stickers.find(x => x.id === id) || null,
  // one from the library onto the car, or the board picked on Parts
  async addSticker(item) {
    const got = await stickerBody(item).catch(() => null);
    if (!got) { ui.say('That sticker is missing from the library', true); return; }
    if (app.mode === 'finish') actions.setMode('paint'); // it is paint as well as shine
    const l = createSticker(got.img, got.src, got.specImg, got.specSrc, item.name, got.from);
    if (got.credits.length) l.credits = got.credits;
    if (app.board) l.scale = Math.min(l.scale, app.board.p.w / l.img.width, app.board.p.h / l.img.height);
    const mid = screenToDoc(cv.clientWidth / 2, cv.clientHeight / 2);
    l.x = Math.round(Math.max(0, Math.min(SIZE, mid.x)));
    l.y = Math.round(Math.max(0, Math.min(SIZE, mid.y)));
    app.doc.layers.push(l);
    landed([l]);
    actions.setTool('select');
    app.sel = l.id; app.sels = [];
    change({ now: true });
  },
  editSticker() { const l = stickerPicked(); if (l && !(actions.stickerIn(l.sticker.id) || {}).locked) actions.openMaker(l.sticker.id); },
  // the library's version onto every one of it in the livery. Each keeps its size, turn and place: what
  // was drawn at a spot on the sticker's page stays at its spot on the car, however much was added round it
  async updateSticker(id = (stickerPicked() || { sticker: {} }).sticker.id) {
    const d = app.doc, item = actions.stickerIn(id), got = item && await stickerBody(item).catch(() => null);
    if (!got) { ui.say('That sticker is missing from the library', true); return; }
    if (app.doc !== d) return;
    for (const l of d.layers) {
      if (!l.sticker || l.sticker.id !== id) continue;
      const a = l.sticker.box, b = got.from.box, m = layerMatrix({ ...l, img: null });
      const was = (l.flat || l.img).width / a.w, is = got.img.width / b.w; // its picture's pixels to one of the page's: under 1 for one too big for the sheet
      const x = (b.x + b.w / 2 - a.x - a.w / 2) * was, y = (b.y + b.h / 2 - a.y - a.h / 2) * was;
      l.x += m.a * x + m.c * y; l.y += m.b * x + m.d * y;
      l.scale *= was / is; if (l.scaleY != null) l.scaleY *= was / is;
      Object.assign(l, { img: got.img, src: got.src, specImg: got.specImg, specSrc: got.specSrc, sticker: got.from, credits: got.credits, flat: null, specFlat: null });
      bendPicture(l);
    }
    change({ now: true });
  },

  // the sticker in the maker as one .sticker file, to send to someone. What is on the page is saved first, so
  // the file and the library hold the same thing
  async exportSticker() {
    if (!stickerPics(app.doc)) { ui.tip('Nothing is painted yet'); return; }
    const how = app.stickerLocks ? await ui.exportSticker() : { locked: false };
    if (!how) return;
    if ((!actions.stickerIn(app.sticker.id) || stickerUnsaved()) && !await saveSticker()) return;
    const { paint, ...pics } = stickerPics(app.doc), doc = serializeDoc(app.doc);
    const file = stickerFile(actions.stickerIn(app.sticker.id), { doc, pics, credits: creditsOf(app.doc.layers) }, how.locked);
    download(new Blob([JSON.stringify(file)], { type: 'application/json' }), safeName() + '.sticker');
    ui.say(`Downloaded ${safeName()}.sticker` + (how.locked ? ', locked' : ''));
  },
  pickStickerFile: () => $('file-sticker').click(),
  // a .sticker file into the library, and in the maker onto the page too, unless it is locked
  async loadStickerFile(file) {
    if (libStuck) { ui.say('The library cannot be added to this visit. Reload to try again', true); return; }
    let data = null, got = null;
    try { if (file.size <= LIVERY_FILE_MAX) data = JSON.parse(await file.text()); } catch { /* not JSON */ }
    if (data && data.overspray === 'sticker' && data.version > 1) { ui.say('This sticker is from a newer Overspray: reload the page to update, then import it again', true); return; }
    try {
      got = readStickerFile(data);
      if (got && got.locked) {
        const [a, b] = await Promise.all([loadImage(got.pics.src), loadImage(got.pics.specSrc)]);
        if (a.width !== b.width || a.height !== b.height || Math.max(a.width, a.height) > SIZE) got = null; // its finishes lie over its paint, dot for dot
        else got.thumb = await thumbOf(got.pics.src);
      } else if (got) await deserializeDoc(got.doc); // it has to open
    } catch { got = null; }
    if (!got) { ui.say('That is not an Overspray sticker file, or it is damaged', true); return; }
    got.updatedAt = Math.min(got.updatedAt, Date.now());
    if (got.credits) got.credits = cleanCredits(got.credits);
    let to = stickerPlace(got, library.stickers);
    if (to === 'copy') { got.id = `${got.id.slice(0, 40)}-${Math.round(got.updatedAt).toString(36)}`; to = stickerPlace(got, library.stickers); } // the same file brought in again is still the same one
    const opens = () => app.stickerPage && !actions.stickerIn(got.id).locked;
    if (to === 'same') { if (!opens() || await actions.showSticker(got.id)) ui.tip(`${got.name} is already in Library › Stickers` + (opens() ? ', so this is the one from there' : '')); return; }
    const { doc, pics, credits, ...entry } = got, was = library.stickers;
    if (!await listSticker(entry, stickerData(got))) return;
    ui.libraryChanged(library);
    ui.refresh();
    if (opens()) await actions.showSticker(got.id);
    ui.say(`${got.name} is in Library › Stickers` + (!got.locked ? '' : app.stickerPage ? '. It is locked, so it can go on a car but not be opened here' : '. It is locked: you can use it, but not edit it'));
    if (!app.stickerPage) offerStickers(was);
  },
  // The selected artwork becomes a sticker in the library, and that takes its place on the car. What ties it
  // to the car (trim, Mirrored, Continue across edges, what it is clipped to) stays with the one on the car,
  // and so do the opacity and blend of a single layer or a whole group: they mix it with the paint there.
  async makeSticker() {
    if (app.mode !== 'paint' || app.stickerPage) return;
    if (libStuck) { ui.say('The library cannot be saved to this visit. Reload to try again', true); return; }
    const d = app.doc, ls = selectedLayers().filter(l => l.visible).sort((a, b) => d.layers.indexOf(a) - d.layers.indexOf(b));
    if (!ls.length || ls.every(l => l.specSrc)) { ui.tip('Select the artwork to make into a sticker'); return; }
    if (ls.some(l => isArea(l) || l.car || l.pattern || l.board || l.groupId === PARTS || l === guideLayer(d))) { ui.tip('Patterns, parts, spec areas and a fade over the whole car belong to the car, so they cannot go in a sticker. Select only the artwork'); return; }
    const ids = new Set(ls.map(l => l.id)), top = ls.at(-1), tie = (l) => JSON.stringify([!!l.mirrored, !!l.mirrored && !!l.mirrorFlip, l.continues || null, l.clip && l.clip.length ? l.clip : null]);
    const base = (l) => { const b = clipBase(d.layers, l); return b ? (ids.has(b.id) ? 'in' : b.id) : null; }, bases = new Set(ls.map(base).filter(b => b !== 'in'));
    if (ls.some(l => tie(l) !== tie(top)) || bases.size > 1) { ui.tip('These are trimmed, mirrored, continued or clipped in different ways. Make them the same first, or do one at a time'); return; }
    const whole = (g) => d.layers.every(l => l.groupId !== g.id || ids.has(l.id)), groups = (d.groups || []).filter(g => ls.some(l => l.groupId === g.id) && whole(g));
    const g = groups.length === 1 && ls.every(l => l.groupId === groups[0].id) ? groups[0] : null;
    const name = (await ui.askText({ title: 'Make into sticker', label: 'Name', value: g && g.name !== 'Group' ? g.name : top.name, ok: 'Make' }) || '').slice(0, 60);
    if (!name || app.doc !== d) return;
    // on a page of its own, in the middle if it fits
    const cs = ls.flatMap(l => layerCorners(l)), mid = (k) => { const v = cs.map(q => q[k]), lo = Math.min(...v), hi = Math.max(...v); return hi - lo > SIZE ? 0 : Math.round((SIZE - lo - hi) / 2); }, dx = mid('x'), dy = mid('y');
    const used = new Set(ls.flatMap(layerColours)), fonts = new Set(ls.map(l => l.font)), inside = new Set(groups.map(x => x.id));
    const page = Object.assign(newStickerDoc(), { name, layers: ls, groups, finishRules: (d.finishRules || []).filter(r => used.has(r.color)), googleFonts: (d.googleFonts || []).filter(f => fonts.has(f)), customFonts: (d.customFonts || []).filter(f => fonts.has(f.name)) });
    const data = serializeDoc(page), out = bases.has(null) || !bases.size ? null : [...bases][0];
    data.layers = data.layers.map(l => ({ ...l, clip: null, clipAt: [], mirrored: undefined, mirrorFlip: undefined, continues: undefined, colorRef: undefined, clipTo: ids.has(l.clipTo) ? l.clipTo : undefined, groupId: inside.has(l.groupId) ? l.groupId : null }));
    const look = g || (ls.length === 1 ? top : null), solid = look && (g ? data.groups[0] : data.layers[0]), blend = look && look.blend && look.blend !== 'normal' ? look.blend : null;
    if (solid) { solid.opacity = 1; solid.blend = null; }
    let doc, pics;
    try {
      doc = await stickerDoc(data);
      for (const l of doc.layers) moveLayer(l, dx, dy);
      for (const x of doc.groups) Object.assign(x, copyLook(x, [1, 0, 0, 1, dx, dy]));
      pics = stickerPics(doc);
    } catch { ui.say('That could not be made into a sticker', true); return; }
    if (!pics) { ui.tip('Those layers paint nothing'); return; }
    const id = 'k' + newId();
    if (!await keepSticker(id, name, serializeDoc(doc), pics)) return;
    const got = await stickerBody(actions.stickerIn(id)).catch(() => null);
    if (!got || app.doc !== d || !ls.every(l => d.layers.includes(l))) { ui.say(`${name} is in Library › Stickers`); return; } // the livery changed meanwhile: it is left alone
    const made = createSticker(got.img, got.src, got.specImg, got.specSrc, name, got.from), b = got.from.box;
    Object.assign(made, { x: b.x + b.w / 2 - dx, y: b.y + b.h / 2 - dy, scale: b.w / got.img.width, scaleY: null });
    if (got.credits.length) made.credits = got.credits;
    for (const k of ['mirrored', 'mirrorFlip', 'continues', 'clip', 'clipAt']) if (top[k]) made[k] = structuredClone(top[k]);
    if (look) made.opacity = look.opacity ?? 1;
    if (blend) { made.blend = blend; if (g || !top.finishOwn) made.finishOwn = false; } // it goes on having the finish under it (keepsFinish)
    if (out) made.clipTo = out;
    if (!g && top.groupId && ls.every(l => l.groupId === top.groupId)) made.groupId = top.groupId; // some of a group's: it stays in it
    d.layers.splice(d.layers.indexOf(top), 1, made);
    d.layers = d.layers.filter(l => !ls.includes(l));
    passClips(ls, made);
    pruneGroups();
    app.sel = made.id; app.sels = [];
    change({ now: true });
    ui.say(`${name} is a sticker now, kept in Library › Stickers too`);
  },

  async newLivery() {
    const had = app.projectId && app.doc.name;
    await setDoc(newDoc(), null);
    if (had) ui.tip(`${had} is kept in File › Open › From this browser…`);
  },

  async open() {
    const list = (await persist.listProjects().catch(() => [])).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const id = await ui.pickProject(list);
    if (!id) return;
    try {
      let data = await persist.loadProject(id);
      if (typeof data === 'string') data = JSON.parse(data);
      if (!data) throw new Error('missing');
      if (await setDoc(await deserializeDoc(data), id) === false) { ui.tip('That livery is open in another tab'); return; }
      const lost = missingNote(app.doc);
      ui.say(`Opened ${app.doc.name}` + (lost ? ` · ${lost}` : ''), !!lost);
      checkShared();
    } catch {
      ui.say('Could not open that livery', true);
    }
  },

  // every change is saved by itself: this just does it now, and says so
  async save() {
    if (app.stickerPage) return saveSticker();
    if (app.mapperPage) { const res = await saveMapFile(true); ui.say(res.error || `Saved ${res.saved}`, !!res.error); return; }
    if (await runSave() === false) ui.say(SAVE_FAILED, true, 'save');
    else if (app.projectId) ui.say(`Saved ${app.doc.name}`);
    else ui.tip('Nothing to save yet: open a blank template to start');
    ui.refreshChrome();
  },
  // a name another livery has gets a number, as a new one does: each has its own backup file
  async rename(name) {
    name = (name || '').trim().slice(0, 60);
    if (!name || name === app.doc.name) return ui.refreshChrome();
    if (app.stickerPage) { app.doc.name = name; change({ now: true }); return; }
    const free = await freeName(name);
    app.doc.name = free;
    change({ now: true });
    if (free !== name) ui.tip(`The name ${name} is already taken, so this one is ${free}`);
  },

  // It starts in the templates folder, when one is set in Preferences; anywhere else can still be gone to
  async pickTemplate() {
    const dir = await persist.getTemplatesFolder().catch(() => null);
    if (!dir || !window.showOpenFilePicker) { $('file-template').click(); return; }
    let f;
    try {
      const [h] = await window.showOpenFilePicker({ startIn: dir, types: [{ description: 'Templates', accept: { 'image/vnd.adobe.photoshop': ['.psd'], 'image/x-xcf': ['.xcf'], 'image/*': ['.png', '.jpg', '.jpeg', '.webp'] } }] });
      f = await h.getFile();
    } catch (err) { if (err.name !== 'AbortError') $('file-template').click(); return; } // cancelled; or the folder has gone, so the plain way
    actions.loadTemplateFile(f);
  },
  tour: (name) => startTour(app, name, (on) => { app.show.pane = on; ui.refresh(); saveView(); }), // the pane is shown while it runs, then put back
  // where the cars' template files are: Trading Paints lists them all, free, no login
  getTemplate() { const tab = window.open('https://www.tradingpaints.com/cartemplates', '_blank'); if (tab) tab.opener = null; else ui.say('Allow pop-ups for this site, or open tradingpaints.com/cartemplates', true); },
  async loadTemplateFile(file) {
    ui.tip('Reading template…');
    try {
      const d = app.mapperPage ? newDoc() : app.doc; // there every template is a new map, not one added to the car before it
      settling = true;
      const had = !!d.regionMap, asLoaded = d.mapFrom && !maplib.mapEdited(d);
      const t = await loadTemplate(file, d.regionMap);
      d.template = t.template;
      d.regionMap = t.regionMap;
      const wrong = t.fit !== null && t.fit < FIT_OK; // the map there is another car's
      if (wrong && d.mapFrom && d.mapFrom.sha) d.mapFrom = null;
      if (wrong) d.mapBefore = null;
      if (!had && d.regionMap) d.mapFrom = { sum: maplib.mapSum(d.regionMap) };
      else if (asLoaded && d.mapFrom) d.mapFrom.sum = maplib.mapSum(d.regionMap); // the template's boxes were put in afresh: not a change of theirs
      d.kit = t.kit;
      app.kitSet = 0;
      d.target = templateTarget(t.carName);
      if (d.target !== 'car') d.car = null; // so a car opened after it finds its own folder, not the last car's
      leaveTab();
      // the template's extra colours; ones already set keep their colours
      app.board = null;
      d.swatches = t.swatches.map((p) => { const had = (d.swatches || []).find(o => o.name === p.name); if (!had) return { ...p, ref: null }; const { clear, ...rest } = p; return { ...rest, color: had.color, ref: had.ref, ...(had.clear && (p.points || isTape(p)) ? { clear: true } : {}), ...(had.hole && p.points ? { hole: true } : {}) }; });
      if (!fixedSel() && !d.layers.some(l => l.id === app.sel)) app.sel = 'base';
      if (!d.name || /^untitled livery( \d+)?$/i.test(d.name)) d.name = await freeName(t.carName || 'Untitled livery'); // named after the car
      if (app.mapperPage) await startMapping(d, t.carName);
      fit();
      change();
      await actions.findCar(t.carName);
      if (wrong) ui.say(misfit(t.fit, 'This template'), true);
      else ui.say((t.pieces ? `${t.pieces} panels found` : 'Template loaded') + (d.target === 'suit' && d.swatches.some(s => /glove/i.test(s.name)) ? ' · Painting a suit. The driver\'s gloves are in the Parts tab' : d.target !== 'car' ? ` · Painting a ${d.target}` : d.car ? ` · Car folder: ${d.car}` : ''));
      if (!wrong) checkShared(true);
    } catch (err) {
      ui.say('Could not load that template: ' + (err.message || 'unknown error'), true);
    } finally {
      settling = false;
      liveSoon(); // what waited for the car's folder
    }
  },

  // The linked paints folder and the car folders in it. After a reload the
  // browser still holds the folder but wants to be asked again before it can
  // be read (the same thing that pauses Live); request: ask now, which only
  // works from a click.
  async paintsFolder(request) {
    const root = (request && await persist.getPaintsFolder({ requestIfNeeded: true }).catch(() => null)) || await persist.getPaintsFolder().catch(() => null);
    return { root, cars: root ? await carFolders(root).catch(() => []) : [] };
  },

  // Which car folder this livery goes to: worked out from the template's name
  // (or the livery's) when one folder stands clear, asked for when none does.
  // → true once there is one
  async findCar(hint, request = false) {
    const d = app.doc;
    if (d.target !== 'car' || d.car) return true;
    const { root, cars } = await actions.paintsFolder(request);
    if (!cars.length) {
      if (root && request) ui.say(`There are no car folders in ${root.name}. Link the iRacing paints folder itself, not a car's folder.`, true);
      return false; // or nothing is linked, or it cannot be read until a click allows it
    }
    const { car } = matchCar(hint || d.name, cars);
    if (car) { d.car = car; change(); return true; }
    await actions.carSetup(hint);
    return !!d.car;
  },

  async carSetup(hint) {
    const look = async () => {
      const { root, cars } = await actions.paintsFolder(true), m = matchCar(hint || app.doc.name, cars);
      return { folder: root ? root.name : null, cars, car: app.doc.car || m.car, near: m.ranked.filter(r => r.score >= 0.3).slice(0, 3).map(r => r.folder) };
    };
    const res = await ui.carSetup({ custid: app.custid, idOk: validCustid(app.custid), target: app.doc.target, customNumber: app.doc.customNumber, ...await look(), look });
    if (!res) return false;
    if (app.mapperPage && app.reviewKept && !reviewLiveBusy) await actions.reviewLiveOff(); // another car or number: this one's own paint goes back first
    keepNumber(res.custid);
    if (res.cars) app.doc.car = res.car || null;
    app.doc.target = res.target;
    leaveTab();
    app.doc.customNumber = res.customNumber;
    change();
    return validCustid(app.custid);
  },

  // the person's own settings, not the livery's
  async preferences() {
    const [root, templates] = await Promise.all([persist.getPaintsFolder(), persist.getTemplatesFolder()].map(p => p.catch(() => null)));
    app.templatesDir = templates ? templates.name : '';
    const res = await ui.preferences({ custid: app.custid, folder: root ? root.name : null, templates: app.templatesDir, backup: backupState });
    if (res.custid.trim() !== app.custid) {
      if (app.mapperPage && app.reviewKept && !reviewLiveBusy) await actions.reviewLiveOff(); // under the old number: that paint goes back first
      keepNumber(res.custid);
    }
    if (res.linked) await actions.findCar(); // it may ask which car, so once this window is out of the way
  },

  // → { name } of the folder linked, { error } when it is the wrong one, null when it was cancelled
  async linkPaints() {
    try {
      if (app.mapperPage && app.reviewKept && !reviewLiveBusy) await actions.reviewLiveOff(); // while the folder it goes back to is still the linked one
      const h = await persist.pickPaintsFolder(isPaintsFolder);
      return h ? { name: h.name } : { error: 'That is one car\'s folder. Link the paints folder itself: Documents › iRacing › paints.' };
    } catch (err) {
      return err && err.name === 'AbortError' ? null : { error: 'Could not link that folder' };
    }
  },
  // Before anything goes to the sim: a number and a paints folder, both asked for in the one window
  // while either is missing. → whether both are there
  async simReady() {
    const linked = () => persist.getPaintsFolder().catch(() => null);
    if (validCustid(app.custid) && await linked()) return true;
    if (!await actions.carSetup()) return false;
    if (await linked()) return true;
    ui.tip('Link your iRacing paints folder first: File › Car setup…');
    return false;
  },

  // quiet: false asks for the folder permission, so it must come from a click
  async saveIracing() {
    if (!persist.fsSupported()) { ui.say('Saving to iRacing needs Chrome or Edge. Use Export TGA instead.', true); return false; }
    if (!await actions.simReady()) return false;
    if (!await actions.findCar(null, true)) return false;
    const res = await saveToIracing(realShown(), app.custid); // Live sends the "on car" layers; a save never does
    // a helmet or suit shows in iRacing's Paint Shop, which reads the file again when its tab is changed
    if (res.ok) ui.fixed('sim');
    if (res.ok) ui.say([`Saved ${res.paintName}`, res.backed && 'Your previous paint is kept in overspray-backup', app.doc.target !== 'car' && 'To see it in iRacing, open the Paint Shop and switch tabs'].filter(Boolean).join('. ') + (res.backed || app.doc.target !== 'car' ? '.' : ''));
    else ui.say(res.error, true, 'sim');
    return res.ok;
  },

  async toggleLive() {
    if (app.reviewPage || app.mapperPage) return actions.reviewLive();
    if (app.live && !app.liveBad) {
      app.live = false;
      app.liveOutside = null;
      // the car had the "on car" layers, or the Map tab's Flat: it gets the livery as it is again
      if (app.mode === 'map' || app.doc.layers.some(carOnly)) saveToIracing(realShown(), app.custid, { quiet: true }).catch(() => {});
    } else if (await actions.saveIracing()) { // a real save first: it proves the folder and the number
      app.live = true;
      app.liveBad = false;
      if (app.mode === 'map' || app.doc.layers.some(carOnly)) { Object.assign(liveWants, { quick: true, full: true, spec: true }); liveTick(); } // and then what the car is to show
    } else {
      return;
    }
    persist.saveSetting('liveSync', app.live).catch(() => {});
    ui.refreshChrome();
  },

  exportTga() {
    const [paintName, specName] = paintFilenames(app.doc, validCustid(app.custid) ? app.custid : safeName());
    download(canvasToTGA(exportPaintCanvas(app.doc, realPaint()), seeThroughMask(realShown())), paintName); // a helmet or suit at 1024, as Save to iRacing writes it
    if (specName) download(canvasToTGA(renderSpec(realShown())), specName);
    ui.say(specName ? `${paintName} is the paint; ${specName} is the spec map` : `Exported ${paintName}`);
  },
  exportPng() {
    realPaint().toBlob((b) => { if (b) download(b, safeName() + '.png'); }, 'image/png');
  },
  // the picked layers alone, as they are painted, over a clear sheet the size of the paint
  exportLayerPng() {
    const ls = selectedLayers();
    if (!ls.length) return;
    const g = ls[0].groupId && ls.every(l => l.groupId === ls[0].groupId) ? (app.doc.groups || []).find(x => x.id === ls[0].groupId) : null;
    const name = (ls.length > 1 ? (g ? g.name : 'layers') : ls[0].name).replace(/[^\w.-]+/g, '_');
    const sheet = paintOnly(ls);
    exportPaintCanvas(app.doc, sheet).toBlob((b) => { if (b) download(b, `${safeName()}_${name}.png`); }, 'image/png');
  },

  // Trading Paints takes the paint as a PNG, and a finish map only as the
  // .mip the sim itself makes from the last Save to iRacing. A car's Send
  // opens the upload page only once both files are down: otherwise it stays
  // here and says why, since the new tab would hide the message.
  async sendTp() {
    const name = safeName() + '.png'; // Trading Paints takes any file name (the .mip too); the upload page asks for the car and number
    const blob = await new Promise(done => exportPaintCanvas(app.doc, realPaint()).toBlob(done, 'image/png'));
    if (!blob) { ui.say('The paint could not be exported', true); return; }
    download(blob, name);
    let why = null;
    if (app.doc.target === 'car') {
      why = 'No spec map file: add your iRacing account number, then send again.';
      if (validCustid(app.custid)) try {
        const dir = await paintsDir(app.doc);
        if (!dir) throw 0; // no folder linked, or a reload dropped access to it
        const mip = await persist.readFileFromFolder(dir, `car_spec_${app.custid}.mip`);
        const tga = mip && await persist.readFileFromFolder(dir, `car_spec_${app.custid}.tga`);
        if (!mip) why = 'No spec map file yet: Save to iRacing, open the car in iRacing once, then send again.';
        else if (tga && mip.lastModified < tga.lastModified) why = 'Spec map file is out of date: open the car in iRacing once, then send again.';
        else { download(mip, safeName() + '_spec.mip'); why = null; }
      } catch { why = 'No spec map file: turn on Live (or link the paints folder) so Overspray can read it, then send again.'; }
    }
    if (why) { ui.say(`${name} downloaded. ${why}`, true); return; }
    // a few awaits in, the click still counts: browsers allow pop-ups for 5s after it
    // (no 'noopener' in the call: with it the answer is always null, blocked or not)
    const tab = window.open('https://www.tradingpaints.com/upload', '_blank');
    if (!tab) { ui.say('Allow pop-ups for this site, then send again', true); return; }
    tab.opener = null;
    ui.say(app.doc.target === 'car' ? `Downloaded ${name} (paint) and ${safeName()}_spec.mip (spec map)` : `Downloaded ${name}. Upload it as the paint.`);
  },

  setMode(mode) {
    if (mode === app.mode || (app.mapperPage && mode !== 'map' && app.doc.template) || (mode === 'finish' && app.doc.target !== 'car') || ((mode === 'map' || mode === 'parts') && needTemplate()) || (mode === 'parts' && !hasParts())) return;
    tools.cancel(); mapTools.cancel(); carGrad.close();
    if (app.mode === 'parts') { // what is picked there is not on the other tabs' lists
      app.partWas = app.sel; app.sel = null; app.sels = [];
    } else if (mode === 'parts') { // the same part or board as last time, or the one a layer of Paint's colours
      const l = actions.selected(), sets = carParts(), own = l && l.groupId === PARTS && sets.find(s => partLayer(app.doc, s.ids) === l), was = app.doc.layers.find(x => x.id === app.partWas);
      if (own) app.sel = 'pc:' + own.ids[0];
      else if (!boardOf(app.doc, l)) { app.sel = swatchAt(app.partWas) || boardOf(app.doc, was) ? app.partWas : sets.length ? 'pc:' + sets[0].ids[0] : 'sw' + Math.max(0, (app.doc.swatches || []).findIndex(onCar)); app.sels = []; }
    }
    const finishes = app.mode === 'map' || mode === 'map'; // the car goes Flat on the Map tab, see liveSpec
    app.mode = mode;
    if (finishes) { liveWants.spec = true; liveTick(); }
    app.looseHover = null;
    app.tool = mode === 'map' ? 'mpick' : 'select';
    app.ftarget = null; app.fmore = [];
    if (mode !== 'finish' && isArea(actions.selected())) app.sel = null; // an area is Finish mode's to select
    app.trimming = false; app.picking = null;
    app.centreFor = null;
    atParts();
    toolChanged();
    requestDraw();
    ui.refresh();
  },

  // ---- finishes ----
  // the layer a finish target is about, if it is about one
  finishLayer() {
    const t = app.ftarget;
    return t && (t.kind === 'layer' || t.kind === 'area') ? app.doc.layers.find(l => l.id === t.id) || null : null;
  },
  // the finish the target has now, as the engine stamps it: { material, params }
  finishNow() {
    const t = app.ftarget, l = actions.finishLayer();
    if (!t) return null;
    if (t.kind === 'colour') { const r = ruleFor(app.doc, t.colour); return { material: r ? r.material : 'gloss', params: (r && r.params) || null }; }
    const b = t.kind === 'border' && borderColours(app.doc).length ? app.doc.border : l;
    return b ? { material: b.material || 'gloss', params: b.matParams || null } : null;
  },
  // on the target and everything picked with it: the same whole finish on each
  // keep: only its carbon or sparkle changed, so one laid over the finish that is there still is
  applyFinish({ material, params }, keep = false) {
    if (!app.ftarget) return false;
    let did = false;
    for (const t of [app.ftarget, ...app.fmore]) {
      const own = params && structuredClone(params), l = t.kind !== 'colour' && app.doc.layers.find(x => x.id === t.id);
      if (t.kind === 'colour') { setRule(app.doc, t.colour, material, own); did = true; }
      else if (t.kind === 'border' && app.doc.border) { Object.assign(app.doc.border, { material, matParams: own }); did = true; }
      else if (l && !l.specSrc) { l.material = material; l.matParams = own; l.finishOwn = true; if (!keep && l.under) l.under = 'own'; did = true; }
    }
    return did;
  },
  // one of the six: its three numbers, keeping whatever sparkle or carbon is on
  setFinish(key) {
    needFinish();
    const now = actions.finishNow();
    if (!now || !MATERIALS[key]) return;
    const m = MATERIALS[key], cur = readFinish(now.material, now.params);
    if (!actions.applyFinish(writeFinish({ ...cur, met: m.met, rough: m.rough, clear: m.clear }, key))) return;
    app.finishKind = key;
    change({ now: true });
  },
  // an area that leaves the finish under it as it is, and only adds its carbon or sparkle
  finishUnder() {
    const l = actions.finishLayer(), f = l && readFinish(l.material, l.matParams);
    if (!l || l.specSrc) return;
    if (!isArea(l)) Object.assign(l, { finishOwn: false, material: 'gloss', matParams: null }); // a part whose paint has its own: it follows its colour again
    else if (app.mode === 'parts' && !f.carbon && !f.sparkle && !f.holo) textPart(app.doc, swatchAt(app.sel), null); // nothing left to add
    else l.under = true;
    change({ now: true });
  },
  // Carbon's switch and settings, of this finish alone. part: on | weave | across | size | contrast | show
  setCarbon(part, value) {
    const now = actions.finishNow();
    if (!now) return;
    const f = readFinish(now.material, now.params);
    if (part === 'on') { f.carbon = value ? { ...CARBON } : null; f.sparkle = f.holo = null; } // one or the other
    else if (f.carbon) f.carbon[part] = value;
    else return;
    if (!actions.applyFinish(writeFinish(f, presetOf(f) || now.material), true)) return;
    change(part === 'on' || part === 'weave' || part === 'across' ? { now: true } : { panels: false });
  },
  // Holographic's switch and settings, of this finish alone. part: on | style | level
  setHolo(part, value) {
    const now = actions.finishNow();
    if (!now) return;
    const f = readFinish(now.material, now.params);
    if (part === 'on') { f.holo = value ? { ...HOLO } : null; f.sparkle = f.carbon = null; }
    else if (f.holo) f.holo[part] = value;
    else return;
    if (!actions.applyFinish(writeFinish(f, presetOf(f) || now.material), true)) return;
    change(part === 'level' ? { panels: false } : { now: true });
  },
  // a slider or the Sparkle switch. part: met | rough | clear | sparkle | amount | size | strength
  tweakFinish(part, value) {
    const now = actions.finishNow();
    if (!now) return;
    const f = readFinish(now.material, now.params);
    const all = part === 'amount' || part === 'size' || part === 'strength' || part === 'bright';
    if (part === 'sparkle') { f.sparkle = value ? { ...(liverySparkle(app.doc) || SPARKLE) } : null; f.carbon = f.holo = null; } // switched on: the livery's sparkle
    else if (all) { if (!f.sparkle) return; f.sparkle[part] = value; }
    else f[part] = value;
    // it keeps the name of the finish it started from while its numbers are moved
    if (!actions.applyFinish(writeFinish(f, presetOf(readFinish(now.material, now.params)) || now.material), part === 'sparkle' || all)) return;
    if (all) oneSparkle(app.doc, f.sparkle); // one sparkle for the whole livery: every sparkly finish moves with it
    change(part === 'sparkle' ? { now: true } : { panels: false });
  },
  // the finish something else in the livery has, taken over whole. from: 'colour:#rrggbb' | 'layer:id' | 'area:id'
  copyFinish(from) {
    needFinish();
    const [kind, key] = from.split(/:(.*)/), src = finishList(app.doc).find(o => o.kind === kind && (kind === 'colour' ? o.colour : o.id) === key);
    if (!src || !actions.applyFinish({ material: src.material, params: src.params ? structuredClone(src.params) : null })) return;
    app.finishKind = presetOf(readFinish(src.material, src.params)) || src.material;
    change({ now: true });
  },
  // the three sliders back to where the named finish has them; sparkle or carbon stays
  resetFinish() {
    const now = actions.finishNow();
    if (!now) return;
    const key = FINISHES.includes(now.material) ? now.material : 'gloss', m = MATERIALS[key];
    if (actions.applyFinish(writeFinish({ ...readFinish(now.material, now.params), met: m.met, rough: m.rough, clear: m.clear }, key))) change({ now: true });
  },
  // "all of this colour" or "just this layer", for a target that came from a shape or text
  finishScope(scope) {
    const t = app.ftarget;
    if (!t) return;
    if (scope === 'layer' && t.kind === 'colour' && t.layerId) app.ftarget = { kind: 'layer', id: t.layerId };
    else if (scope === 'colour' && t.kind === 'layer') {
      const l = actions.finishLayer(), c = l && layerColour(l);
      if (!c) return;
      if (hasOwnFinish(l)) { l.finishOwn = false; l.material = 'gloss'; l.matParams = null; change({ now: true }); } // it follows its colour again
      app.ftarget = { kind: 'colour', colour: c, layerId: l.id };
    }
    requestDraw();
    ui.refresh();
  },
  // from the Finishes list. how: 'add' (Ctrl) | 'range' (Shift)
  finishSelect(kind, key, how) {
    if (app.picking) { app.picking = null; toolChanged(); } // done with that pattern's panels
    pickFinish(kind === 'colour' ? { kind, colour: key } : { kind, id: key }, how);
    app.sel = !(kind === 'layer' || kind === 'area') || app.fmore.length ? null : key; app.sels = []; // one of a logo's parts, by itself
    requestDraw();
    ui.refresh();
  },
  // Takes a finish off. A colour goes back to plain gloss; a layer follows its colour
  // again, so its row goes (a car gradient's stays: it has many colours to follow).
  // An area has no colour to follow: gloss, and Delete removes it.
  finishDefault(kind, key) {
    const d = app.doc, l = d.layers.find(x => x.id === key);
    if (kind === 'colour') clearRule(d, key);
    else if (kind === 'border') Object.assign(d.border, { material: 'gloss', matParams: null });
    else if (l && !l.specSrc) {
      Object.assign(l, { material: 'gloss', matParams: null });
      if (!isArea(l)) l.finishOwn = false;
      // its row may have just gone: what is picked goes with it, to the colour it now follows
      const t = app.ftarget, c = layerColour(l);
      if (t && t.kind === 'layer' && t.id === key && !hasOwnFinish(l)) app.ftarget = keepsFinish(l) ? t : c ? { kind: 'colour', colour: c, layerId: key } : null;
      app.fmore = app.fmore.filter(x => !(x.kind === 'layer' && x.id === key && !hasOwnFinish(l) && !keepsFinish(l)));
    }
    change({ now: true });
  },

  // ---- the map ----
  pickPiece(id) {
    const g = groupEditing();
    if (g) { if (id) { g.ids = togglePick(g.ids, id); const r = regionById(app.doc.regionMap, id); if (r.group && r.group !== g.was && g.ids.includes(id)) ui.tip(`${r.name} is in ${r.group}. Done takes it out of there`); relight(); ui.refresh(); } return; } // a click beside the panels loses nothing
    if (app.finding && !id) return actions.findPanel(); // Esc, or a click beside the panels: only the looking stops
    app.piece = id; app.mapMark = null; layStart(); requestDraw();
    if (app.finding) relight();
    ui.refresh();
  },
  // the picked panel pink and the rest grey, on the sheet and the car, until it is asked for again
  findPanel() {
    if (groupEditing()) { actions.groupBusy(); return; }
    if (!app.finding && !regionById(app.doc.regionMap, app.piece)) { ui.tip('Click a panel first'); return; }
    if (!app.finding && app.tool !== 'mpick') actions.setTool('mpick');
    app.finding = !app.finding;
    relight(); ui.refresh();
    if (app.finding && !app.live) ui.tip('Turn Live on to see it on the car too');
  },
  // every edit to the map ends here
  async mapChanged(msg) {
    await relight(); // before the undo step is made: a panel's name or group may be what changed
    if (guideLayer(app.doc)) await syncGuide(app.doc, true); // the guide on the car follows the map
    change({ now: true });
    if (msg) ui.say(msg);
  },
  mapRename(name) {
    const r = regionById(app.doc.regionMap, app.piece);
    if (!r || !name || name === r.name) return;
    renameRegion(app.doc.regionMap, r, name, app.doc.layers);
    app.piece = r.id; // the id follows the name
    actions.mapChanged();
  },
  groupEditing,
  // a new group, or one of the map's to change: its panels are clicked on and off until Done
  groupStart(name = null) {
    if (app.groupEdit) { actions.setTool('mpick'); return; } // one was put aside for another tool: back to it first
    app.groupEdit = { was: name, name: name || '', ids: inGroup(app.doc.regionMap, name).map(r => r.id) };
    app.piece = app.mapMark = null;
    if (app.tool === 'mpick') { relight(); ui.refresh(); } else actions.setTool('mpick');
  },
  groupStartNew: () => actions.groupStart(),
  groupName(name) { if (app.groupEdit) app.groupEdit.name = name; },
  groupEnd(msg) { app.groupEdit = null; ui.refresh(); return msg ? actions.mapChanged(msg) : relight(); },
  groupCancel: () => actions.groupEnd(),
  groupDone() {
    const g = groupEditing();
    if (!g) return;
    const had = inGroup(app.doc.regionMap, g.was).map(r => r.id), wrong = editGroup(app.doc.regionMap, g.was, g.name, g.ids);
    if (wrong) { ui.tip(wrong); return; }
    if (g.was) refillPart(app.doc, { ids: had, name: g.was }, { ids: g.ids, name: g.name.trim() });
    const n = g.ids.length;
    return actions.groupEnd(`${n} panel${n > 1 ? 's' : ''} in ${g.name.trim()}`);
  },
  groupDelete(name) {
    for (const r of inGroup(app.doc.regionMap, name)) setGroup(app.doc.regionMap, r, '');
    return actions.mapChanged(`${name} deleted. Its panels are still there`);
  },
  // the car is showing the group being picked, so the map can't go on or off it
  groupBusy() { if (app.lit) ui.tip(app.finding ? 'Stop finding the panel first (P)' : 'Finish the group first: Done or Cancel'); return !!app.lit; },
  mapPair(id) {
    const m = app.doc.regionMap, r = regionById(m, app.piece);
    if (!r) return;
    setMirror(m, r, id || null);
    const n = id ? addTwins(m).length : 0; // links made before the pairing get their twins now
    actions.mapChanged(id ? `${r.name} paired with ${regionById(m, id).name}${n ? `, and ${n} link${n > 1 ? 's' : ''} copied to the other side` : ''}` : `${r.name} unpaired`);
  },
  // ---- the pairing list (Pair panels): twins suggested, checked one by one ----
  // Opening it pairs the panels whose outlines match exactly; everything else waits to be checked.
  pairStart() {
    const m = app.doc.regionMap;
    if (!m) return;
    const exact = pairList(m).pairs.filter(p => p.exact && !unpaired.has(`${p.a.id}|${p.b.id}`));
    for (const p of exact) setMirror(m, p.a, p.b.id);
    if (!exact.length) return;
    const n = addTwins(m).length;
    actions.mapChanged(`${exact.length} pair${exact.length > 1 ? 's' : ''} matched exactly and ${exact.length > 1 ? 'were' : 'was'} paired: they are under Paired to check${n ? `, and ${n} link${n > 1 ? 's' : ''} copied to the other side` : ''}`);
  },
  async pairEnd() {
    app.pairOpen = app.pairHover = null;
    await guideTurn(async () => {
      if (pairGuide === null || pairingOn) return;
      setGuidePink(null);
      await syncGuide(app.doc, !!pairGuide); // the car goes back to how it was
      pairGuide = null;
      change({ now: true });
    });
  },
  // Parts tab: the row the pointer is on, lit up on the sheet
  looseHover(id) { if (app.looseHover !== id) { app.looseHover = id; requestDraw(); } },
  pairHover(ids) {
    if (String(ids) === String(app.pairHover)) return;
    app.pairHover = ids; requestDraw();
  },
  // the row, open (its panels pink on the sheet and on the car), or closed again
  pairOpen(key) {
    if (app.pairOpen && app.pairOpen.key === key) return actions.pairClose();
    actions.pairShow({ key, ids: key.split('|') });
  },
  pairClose() { app.pairOpen = null; actions.pairShow(null); },
  // msg: said once the car has caught up. One undo step, the map edit before it included
  async pairShow(open, msg) {
    app.pairOpen = open;
    requestDraw(); ui.refresh();
    await guideTurn(async () => {
      if (pairGuide === null) pairGuide = guideAsItWas();
      setGuidePink(app.pairOpen ? app.pairOpen.ids : null);
      await syncGuide(app.doc, true);
    });
    change({ now: true });
    if (msg) ui.say(msg);
  },
  // a panel clicked on the sheet while a row is open: the one to pair its first panel with
  pairPick(id) {
    const o = app.pairOpen;
    if (!o || id === o.ids[0]) return;
    actions.pairShow({ key: o.key, ids: [o.ids[0], id] });
  },
  // on to the next suggestion, or the row closes when there is none
  pairNext(msg) {
    const p = pairList(app.doc.regionMap).pairs[0];
    actions.pairShow(p ? { key: `${p.a.id}|${p.b.id}`, ids: [p.a.id, p.b.id] } : null, msg);
  },
  pairConfirm() {
    const m = app.doc.regionMap, o = app.pairOpen, [a, b] = o ? o.ids.map(id => regionById(m, id)) : [];
    if (!a || !b) return;
    setMirror(m, a, b.id);
    const n = addTwins(m).length;
    actions.pairNext(`${a.name} paired with ${b.name}${n ? `, and ${n} link${n > 1 ? 's' : ''} copied to the other side` : ''}`);
  },
  // checked: these panels have no twin, so they are not suggested again
  pairNone() {
    const m = app.doc.regionMap, rs = app.pairOpen ? app.pairOpen.ids.map(id => regionById(m, id)).filter(r => r && !r.mirror) : [];
    if (!rs.length) return;
    for (const r of rs) r.noPair = true;
    actions.pairNext(`${rs.map(r => r.name).join(' and ')}: no pair`);
  },
  pairHasPair() {
    const m = app.doc.regionMap, r = app.pairOpen && regionById(m, app.pairOpen.ids[0]);
    if (!r) return;
    delete r.noPair;
    app.pairOpen.key = r.id; // its row moves to No match found
    actions.mapChanged(`${r.name} can be paired again`);
  },
  pairUnpair() {
    const m = app.doc.regionMap, r = app.pairOpen && regionById(m, app.pairOpen.ids[0]);
    if (!r || !r.mirror) return;
    const was = regionById(m, r.mirror);
    setMirror(m, r, null);
    for (const k of [`${r.id}|${was.id}`, `${was.id}|${r.id}`]) unpaired.add(k);
    actions.pairShow({ key: `${r.id}|${was.id}`, ids: [r.id, was.id] }, `${r.name} and ${was.name} unpaired`);
  },
  pairRename(id, name) {
    const m = app.doc.regionMap, r = regionById(m, id);
    if (!r || !name || name === r.name) return;
    renameRegion(m, r, name, app.doc.layers);
    if (r.id !== id) { // the id follows the name
      const swap = (x) => (x === id ? r.id : x);
      if (app.pairOpen) app.pairOpen = { key: app.pairOpen.key.split('|').map(swap).join('|'), ids: app.pairOpen.ids.map(swap) };
      if (app.piece === id) app.piece = r.id;
      if (app.pairOpen) setGuidePink(app.pairOpen.ids);
    }
    actions.mapChanged();
  },
  mapFlip(kind) {
    const m = app.doc.regionMap, r = regionById(m, app.piece);
    if (!r || !r.mirror) return;
    const n = setMirrorKind(m, r, kind);
    actions.mapChanged(`${r.name} and ${regionById(m, r.mirror).name}: ${MIRROR_NAMES[kind]}${n ? `, ${n} twin link${n > 1 ? 's' : ''} moved to match` : ''}`);
  },
  centreStart() { app.centreFor = app.piece; actions.setTool('mcentre'); },
  centreRemove() {
    const r = regionById(app.doc.regionMap, app.piece);
    if (!r || !r.center) return;
    delete r.center;
    actions.mapChanged(`Centreline removed from ${r.name}`);
  },
  // One fade over the whole car, painted on each panel by its car line (see cargrad.js)
  // ---- the Parts tab ----
  carParts,
  hasParts,
  listed,
  openPart: () => actions.setMode('parts'), // from a part's layer, or something on a board, picked in Paint
  // the square, area or part of the car at a spot on the sheet, as app.sel names it, or null
  partAt(p) {
    const all = app.doc.swatches || [], i = all.findIndex(s => (s.points ? pointInPolygon(s.points, p.x, p.y) : p.x >= s.x && p.y >= s.y && p.x <= s.x + s.w && p.y <= s.y + s.h));
    if (i !== -1) return 'sw' + i;
    const r = app.doc.regionMap && pieceAt(app.doc.regionMap, p.x, p.y), set = r && carParts().find(s => s.ids.includes(r.id));
    return set ? 'pc:' + set.ids[0] : null;
  },
  // something on a board let go of: the board itself is picked, so more can be added → false when none was
  toBoard() {
    const b = boardOf(app.doc, actions.selected());
    if (b) actions.select('sw' + app.doc.swatches.indexOf(b));
    return !!b;
  },
  // the picked part is not filled any more: it matches the car, or shows the base coat
  matchCar() {
    const p = swatchAt(app.sel);
    if (!p || !p.ids) return;
    unpaintPart(app.doc, p);
    pruneGroups();
    change({ now: true });
  },
  // a part's Carbon, Sparkle and Holographic: over whatever paint and finish it has. kind: carbon | sparkle | holo
  partTexture(kind, on) {
    const p = swatchAt(app.sel);
    if (!p || !p.ids) return;
    const l = p.texture, has = l && l.under !== true; // a finish of its own, which stays
    if (!on && has) Object.assign(l, (({ material, params }) => ({ material, matParams: params }))(writeFinish({ ...readFinish(l.material, l.matParams), sparkle: null, carbon: null, holo: null })), { finishOwn: true });
    else {
      const w = on && writeFinish({ ...(l && l.under === 'own' ? readFinish(l.material, l.matParams) : readFinish('gloss')), sparkle: kind === 'sparkle' ? liverySparkle(app.doc) || SPARKLE : null, carbon: kind === 'carbon' ? { ...CARBON, show: 40 } : null, holo: kind === 'holo' ? { ...HOLO } : null });
      textPart(app.doc, p, w ? { material: w.material, matParams: w.params } : null);
    }
    change({ now: true });
  },
  // off: the part looks fitted after painting. on: paint above it in the Layers list goes over it
  setPaintOver(on) {
    const p = swatchAt(app.sel), l = p ? p.layer : actions.selected();
    if (!l) return;
    if (on) l.paintOver = true; else delete l.paintOver;
    change({ now: true });
  },
  addCarGradient() {
    if (needTemplate()) return;
    if (app.mode !== 'paint') actions.setMode('paint');
    const l = createFillLayer(app.colour);
    const n = app.doc.layers.filter(x => x.car).length + 1;
    l.name = 'Car gradient' + (n > 1 ? ' ' + n : '');
    Object.assign(l, { rx: 0, ry: 0, rw: SIZE, rh: SIZE });
    l.car = { blocks: [{ color: app.colour, from: 0, to: 0.2 }, { color: nextMix([app.colour]), from: 0.8, to: 1 }] };
    app.doc.layers.push(l);
    actions.setTool('select');
    app.sel = l.id; app.sels = [];
    change({ now: true });
    carGrad.open(l.id);
  },
  openAlong() { const l = actions.selected(); if (l && l.pattern && !l.locked && canChange() && !needTemplate()) { if (app.picking || app.trimming || app.tool !== 'select') actions.setTool('select'); carGrad.open(l.id); } },
  openCarGradient() { const l = actions.selected(); if (l && l.car) { actions.endTrim(); carGrad.open(l.id); } },
  layStep: () => mapTools.layStep(),
  // a panel's links, in Properties: the one under the pointer shows on the sheet; its ✕ takes it off, its twin too
  linkHover(i) {
    const l = i === null ? null : app.doc.regionMap.links[i];
    if (l !== app.linkHover) { app.linkHover = l; requestDraw(); }
  },
  linkHidden: (l) => app.hidLinks.has(linkId(app.doc.regionMap, l)),
  linksHidden: () => (app.hidLinks.size ? (app.doc.regionMap.links || []).filter(actions.linkHidden).length : 0),
  linkEye(i) {
    const m = app.doc.regionMap, l = m.links[i], id = linkId(m, l);
    if (app.hidLinks.delete(id)) { /* shown again */ } else { app.hidLinks.add(id); if (app.linkOn === l) mapTools.cancel(); app.linkHover = null; }
    requestDraw(); ui.refresh();
  },
  linksShowAll() { app.hidLinks.clear(); requestDraw(); ui.refresh(); },
  linkRemove(i) { app.linkHover = null; mapTools.removeLink(app.doc.regionMap.links[i]); },
  linkMatch(i, on) { mapTools.matchSides(app.doc.regionMap.links[i], on); },
  // a click on its row: its handles ready to use, and the sheet moved to it when some of it is out of view
  linkOpen(i) {
    const m = app.doc.regionMap, l = m.links[i];
    actions.setTool('mlink'); // lets go of the one before
    app.linkOn = l;
    app.hidLinks.delete(linkId(m, l));
    bringIntoView(['a', 'b'].flatMap(side => linkPoints(m, l, side)));
    requestDraw(); ui.refresh();
  },
  linkStart: () => actions.setTool('mlink'),
  // Place a part: on to the next one, or back to how this one was when it was picked. With none picked, it is over
  layDone: () => actions.pickPiece(null),
  layCancel() {
    if (actions.layStep() === 'pick') return actions.setTool('mpick');
    const m = app.doc.regionMap, r = regionById(m, app.piece), changed = JSON.stringify(m.places || []) !== layWas;
    if (changed) m.places = JSON.parse(layWas);
    actions.pickPiece(null);
    if (changed) actions.mapChanged(`${r ? r.name : 'The part'} is back as it was`);
  },
  // the part no longer placed on the car
  unplace() {
    const m = app.doc.regionMap, r = m && regionById(m, app.piece);
    if (!r || !dropPlace(m, r.id)) return;
    layStart(); // Cancel does not bring it back
    actions.mapChanged(`${r.name} no longer placed`);
  },
  snapPlace: () => mapTools.snapPlace(),
  toggleMapShow(k) { app.mapShow[k] = !app.mapShow[k]; requestDraw(); ui.refresh(); },
  // the guide on the car: C or View › Show in sim › Map puts it on with the parts last
  // ticked (all, if none were) or takes it off
  toggleGuide: () => guideTurn(async () => {
    if (!app.doc.regionMap) { ui.tip(NEEDS_TEMPLATE); return; }
    if (actions.groupBusy()) return;
    const s = app.mapShow, on = !guideLayer(app.doc);
    if (on && !s.carColours && !s.carLinks && !s.carCentres) s.carColours = s.carLinks = s.carCentres = true;
    await actions.carGuide(on);
  }),
  // one part of the map on the car (the Map tab's Sim switches, 1 2 3); the guide is on while any of them is
  toggleCarPart: (k) => guideTurn(async () => {
    if (!app.doc.regionMap) { ui.tip(NEEDS_TEMPLATE); return; }
    if (actions.groupBusy()) return;
    const s = app.mapShow;
    if (!guideLayer(app.doc)) s.carColours = s.carLinks = s.carCentres = false; // they showed off: start from just this one
    s[k] = !s[k];
    await actions.carGuide(s.carColours || s.carLinks || s.carCentres);
  }),
  async carGuide(on) {
    Object.assign(guideParts, { colours: app.mapShow.carColours, links: app.mapShow.carLinks, centres: app.mapShow.carCentres });
    await syncGuide(app.doc, on);
    change({ now: true });
    if (!on) ui.say('The map is off the car');
    else if (await liveForCar()) ui.say(`The map is on the car${ON_CAR}`);
  },
  guideOn: () => (app.lit && pairGuide !== null ? !!pairGuide : !!guideLayer(app.doc)),
  carOn: (k) => actions.guideOn() && app.mapShow[k],
  pickMapFile: () => $('file-map').click(),
  async loadMapFile(file) {
    if (file.size > MAP_FILE_MAX) { ui.say('Could not read that map: the file is too big for a map', true); return; }
    await actions.loadMapText(await file.text(), file.name);
  },
  // → the map, or null when it could not be read (and said so)
  async loadMapText(text, file) {
    try {
      const map = readMap(text);
      // the map there now came from the template, when one is loaded
      const fit = mapFit(app.doc.regionMap, map);
      app.doc.mapFrom = file ? { file, sum: maplib.mapSum(map) } : null;
      app.doc.mapBefore = null;
      await putMap(map, `Map loaded: ${map.regions.length} regions`);
      if (fit !== null && fit < FIT_OK) ui.say(misfit(fit, 'This map'), true);
      return map;
    } catch (err) {
      ui.say('Could not read that map: ' + (err.message || 'not a map file'), true);
      return null;
    }
  },
  saveMap() {
    const m = app.doc.regionMap;
    if (!m) return;
    const name = (m.car || 'car').trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase() || 'car';
    download(new Blob([JSON.stringify(m, null, 2)], { type: 'application/json' }), name + '.regions.json');
  },

  // ---- the shared map library (see maplib.js) ----
  async browseMaps() {
    let list;
    ui.tip('Looking for shared maps…');
    try { list = await maplib.listMaps(); } catch (err) { ui.say('Could not reach the map library: ' + err.message, true); return; }
    const mine = maplib.mapFileName(app.doc.car, app.doc.regionMap && app.doc.regionMap.car);
    list.sort((a, b) => (b.name === mine) - (a.name === mine)); // this car's first
    const pick = await ui.pickList({ title: 'Shared maps', empty: 'No maps shared yet.',
      items: list.map(f => ({ id: f.url, name: f.name.replace(/\.json$/, ''), note: f.name === mine ? 'This car' : '' })) });
    if (!pick) return;
    try {
      const text = await maplib.fetchMap(pick);
      if (app.mapperPage || app.reviewPage) { await actions.loadMapText(text); return; }
      const map = readMap(text), fit = mapFit(app.doc.regionMap, map);
      mapAsk++; // a look-up still under way has its answer
      ui.closeOffer();
      await useShared(list.find(f => f.url === pick), map);
      if (fit !== null && fit < FIT_OK) ui.say(misfit(fit, 'This map'), true);
      else ui.say(`Map loaded: ${map.regions.length} regions`);
    } catch (err) { ui.say('Could not load that map: ' + err.message, true); }
  },
  // the map a shared one took the place of comes back; the shared one is not offered again until it changes
  async swapMapBack() {
    const d = app.doc, was = d.mapBefore;
    if (!was || app.workshop) return;
    let map;
    try { map = readMap(was.map); } catch { ui.say('Could not read the map from before', true); return; }
    ui.closeOffer();
    d.mapNo = (d.mapFrom && d.mapFrom.sha) || null;
    d.mapFrom = was.from;
    d.mapBefore = null;
    await putMap(map, 'Your map from before is back');
  },
  // the map saved under the car's name, then GitHub's upload page for it,
  // which turns the upload into a pull request, so it waits for review
  shareMap() {
    const m = app.doc.regionMap;
    if (!m || !m.regions.length) { ui.tip('Make a map first'); return; }
    if (!app.doc.car) { ui.tip('Link your paints folder and choose the car first, so the map gets the car\'s name'); return; }
    const name = maplib.mapFileName(app.doc.car);
    download(new Blob([JSON.stringify(m, null, 2)], { type: 'application/json' }), name);
    const tab = window.open(maplib.uploadPage, '_blank');
    if (tab) tab.opener = null;
    ui.say(tab ? `Saved ${name}. Drop it onto the GitHub page that opened, then press Propose changes.` : 'Allow pop-ups for this site to open GitHub', !tab);
  },

  // ---- Exclusion zones (see maplib.js): where a league's broadcast decals go,
  // drawn over the paint so drivers keep things out from under them; never painted
  zoneOn: () => !!(app.zone && app.zone.on),
  async toggleZone() {
    const z = app.zone;
    if (z && z.on) { z.on = false; return actions.redraw(); }
    if (z && z.for === zoneCar()) { z.on = true; return actions.redraw(); }
    await actions.pickZoneLeague(z && z.league); // none yet, or another car now: this car's, from the same league
  },
  async pickZoneLeague(league) {
    const mine = zoneCar(), now = app.zone && app.zone.league;
    try {
      if (!league) {
        ui.tip('Looking for exclusion zones…');
        const leagues = await maplib.listLeagues();
        league = await ui.pickList({ title: 'Exclusion zone: pick a league', empty: 'No league has shared an exclusion zone yet.',
          items: leagues.map(l => ({ id: l.name, name: l.name, note: l.name === now ? 'Showing now' : '' })) });
        if (!league) return;
      }
      const cars = await maplib.listZones(league);
      let url = (cars.find(f => f.name === mine) || {}).url;
      if (!url) { // the car is not known, or this league has none for it
        url = await ui.pickList({ title: app.doc.car ? `${league} has no exclusion zone for ${app.doc.car}: pick a car` : `${league}: pick the car`, empty: 'This league has no exclusion zones yet.',
          items: cars.map(f => ({ id: f.url, name: f.name.replace(/\.json$/, '') })) });
        if (!url) return;
      }
      const z = maplib.parseZone(await maplib.fetchMap(url)), file = cars.find(f => f.url === url).name;
      app.zone = { league, file, path: zonePath(z.zones), zones: z.zones, on: true, for: mine }; // for: the car it was picked for, even when it is another car's
      ui.say(`Showing ${league}'s exclusion zone for ${file.replace(/\.json$/, '')}`);
      actions.redraw();
    } catch (err) { ui.say('Could not load the exclusion zone: ' + err.message, true); }
  },
  // the zone on show painted onto the car, as Panel colours on car does with
  // the panels: a locked sheet-sized layer on top, so the sim shows it too
  async toggleZoneOnCar() {
    const old = zoneLayer();
    if (old) { app.doc.layers.splice(app.doc.layers.indexOf(old), 1); change({ now: true }); ui.say('Exclusion zone is off the car'); return; }
    if (!app.zone || !app.zone.zones) { ui.tip('Show an exclusion zone first: View › Exclusion zone › Show'); return; }
    const src = (await zonePicture(app.zone.zones, SIZE, false)).toDataURL('image/png');
    const l = createImageLayer(await loadImage(src), src, ZONE_LAYER);
    l.scale = 1;
    l.locked = true; // sheet-sized: it must never be grabbed by a click
    app.doc.layers.push(l);
    change({ now: true });
    if (await liveForCar()) ui.say(`Exclusion zone is on the car${ON_CAR}`);
  },
  zoneOnCar: () => !!zoneLayer(),

  // ---- the kit's own decals and boxes (from the template PSD, kept with the livery)
  kitSets: () => ((app.doc.kit && app.doc.kit.sets) || []).length,
  hasBoxes: () => !!(app.doc.kit && app.doc.kit.boxes),
  kitSetNames: () => ((app.doc.kit && app.doc.kit.sets) || []).map(s => s.name),
  kitSetOn: () => ((app.doc.kit && app.doc.kit.sets) || []).indexOf(kitSet()),
  // View › Kit decals › a set (or Off, -1); the car shows the new set too when its decals are on it
  async showKitSet(i) {
    app.show.kitDecals = i >= 0;
    if (i >= 0) app.kitSet = i;
    saveView(); requestDraw(); ui.refresh();
    const old = carLayer(KIT_LAYER);
    if (old && i >= 0) { app.doc.layers.splice(app.doc.layers.indexOf(old), 1); await actions.toggleKitOnCar(KIT_LAYER, true); }
  },
  // the kit decal set on show, or the boxes, painted onto the car as a locked
  // layer on top, as Exclusion zone on car does; quietly: only swapping it for another set
  async toggleKitOnCar(name = KIT_LAYER, quietly = false) {
    const old = carLayer(name);
    if (old) { app.doc.layers.splice(app.doc.layers.indexOf(old), 1); change({ now: true }); ui.say(`${name} off the car`); return; }
    let p = name === KIT_LAYER ? kitSet() : app.doc.kit && app.doc.kit.boxes;
    if (!p) { ui.tip(app.doc.template ? 'This template has none: they come from the car\'s template PSD' : 'Open the car\'s blank template (PSD) first: these come from it'); return; }
    if (name === BOXES_LAYER) await loadBoxFont();
    const own = name === BOXES_LAYER && boxesPicture(), src = own ? own.toDataURL('image/png') : p.src;
    if (own) p = { x: 0, y: 0, w: SIZE, h: SIZE };
    const l = createImageLayer(await loadImage(src), src, name);
    Object.assign(l, { scale: p.w / l.img.width, x: p.x + p.w / 2, y: p.y + p.h / 2, locked: true });
    app.doc.layers.push(l);
    change({ now: true });
    if (await liveForCar() && !quietly) ui.say(`${name} on the car${ON_CAR}`);
  },
  kitOnCar: (which) => !!carLayer(which === 'boxes' ? BOXES_LAYER : KIT_LAYER),
  toggleBoxesOnCar: () => actions.toggleKitOnCar(BOXES_LAYER),
  // the picked layers, as they are painted, made into this car's exclusion zone (only with ?zones):
  // everything they cover is in, whatever its colour or how see-through
  makeZone() {
    const ls = selectedLayers();
    if (!ls.length) return;
    const sheet = paintOnly(ls);
    const zones = solidOutlines(sheet.getContext('2d').getImageData(0, 0, SIZE, SIZE).data, SIZE, SIZE);
    sheet.width = sheet.height = 0; // let its 16 MB go now
    if (!zones.length) { ui.tip('Nothing to make a zone from: the layer is empty'); return; }
    app.zone = { league: null, file: zoneCar(), path: zonePath(zones), zones, on: true, for: zoneCar() };
    ui.say(`Exclusion zone made: ${zones.length} ${zones.length === 1 ? 'area' : 'areas'}. Hide the layer to see it on its own.`);
    actions.redraw();
  },

  // the zone on show, sent to the shared library by GitHub's upload page (as
  // Share map does), after a look at it; and as a picture for the drivers
  async submitZone() {
    const z = app.zone;
    if (!z || !z.zones) { ui.tip('Make an exclusion zone first: right-click a layer > Make exclusion zone'); return; }
    if (!app.doc.car) { ui.tip('Link your paints folder and choose the car first, so the zone gets the car\'s name'); return; }
    const file = maplib.mapFileName(app.doc.car);
    const thumb = (await zonePicture(z.zones, 320, true)).toDataURL('image/png');
    const got = await ui.zoneSubmit({ car: (app.doc.regionMap && app.doc.regionMap.car) || app.doc.car, folder: app.doc.car, league: app.zoneLeague || z.league || '', thumb });
    if (!got) return;
    const league = maplib.leagueName(got.league);
    if (!league) { ui.tip('Give the league a name first'); return; }
    app.zoneLeague = league;
    download(new Blob([JSON.stringify({ format: 'overspray-zone', car: app.doc.car, league, zones: z.zones })], { type: 'application/json' }), file);
    const tab = window.open(maplib.zoneUploadPage(league), '_blank');
    if (tab) tab.opener = null;
    if (got.png) (await zonePicture(z.zones, SIZE, got.mesh)).toBlob((b) => { if (b) download(b, file.replace(/\.json$/, '.png')); }, 'image/png');
    ui.say(tab ? `Saved ${file}. Drop it onto the GitHub page that opened, then press Propose changes.` : 'Allow pop-ups for this site to open GitHub', !tab);
  },

  // admins: a GitHub key of theirs that can write to the maps repo
  async adminSignIn() {
    const key = await ui.askText({ title: 'Sign in to review maps', label: 'GitHub key', ok: 'Sign in' });
    if (!key) return;
    try {
      app.admin = { key, login: await maplib.signIn(key) };
      persist.saveSetting('mapsKey', key).catch(() => {});
      ui.say(`Signed in as ${app.admin.login}`);
    } catch (err) { ui.say('Could not sign in: ' + err.message, true); return; }
    await actions.loadReviews();
  },
  folders: () => persist.fsSupported(), // whether this browser can read a folder
  adminSignOut() {
    app.admin = null;
    app.reviews = null;
    persist.saveSetting('mapsKey', null).catch(() => {});
    ui.refresh();
  },
  // the review page, in a tab of its own
  reviewMaps() { window.open(location.pathname + '?review', '_blank', 'noopener'); },
  async loadReviews() {
    app.reviews = null; app.reviewsErr = '';
    ui.refresh();
    if (!app.admin) return;
    try { app.reviews = await maplib.openReviews(app.admin.key); } catch (err) { app.reviewsErr = err.message; }
    ui.refresh();
  },
  async pickTemplates() {
    try { app.templatesDir = (await persist.pickTemplatesFolder()).name; } catch { return; } // cancelled
    ui.refresh();
  },
  // one from the list: its own template is found and opened, with the map on it
  async reviewOpen(num) {
    const pr = (app.reviews || []).find(x => x.number === num);
    if (!pr || app.reviewBusy) return;
    app.reviewBusy = true;
    try {
      const dir = await persist.getTemplatesFolder({ ask: true }); // first, while the click still counts
      if (!dir) { ui.tip('Choose your templates folder first, and allow Overspray to read it'); return; }
      ui.tip('Opening the map…');
      const [{ next, now }, files] = await Promise.all([maplib.reviewMaps(app.admin.key, pr), persist.listTemplates(dir)]);
      const zone = pr.file.startsWith('zones/') ? maplib.parseZone(next) : null, carFile = maplib.carFile(pr.file).split('/').pop();
      const text = zone ? await maplib.carMap(app.admin.key, carFile) : next; // a zone does not name its template: the car's shared map does
      if (text && text.length > MAP_FILE_MAX) throw new Error('the file is too big for a map');
      const map = text ? parseRegionMap(JSON.parse(text)) : null, name = map ? map.car : carFile.replace(/\.json$/, '');
      const file = await reviewTemplate(name, files);
      if (!file) return;
      const t = await loadTemplate(await file.getFile(), null), doc = newDoc();
      doc.template = t.template;
      doc.regionMap = map || t.regionMap;
      let old = null;
      if (!zone) try { old = now && parseRegionMap(JSON.parse(now)); } catch { /* an unreadable old map: nothing to compare */ }
      await setDoc(doc, null);
      app.review = zone ? { pr, zone: true, side: 'new' } : { pr, old, next: map, text: JSON.stringify(map), side: 'new' };
      if (zone) app.zone = { league: zone.league, file: carFile, path: zonePath(zone.zones), zones: zone.zones, on: true, for: zoneCar() }; // over the sheet, to merge or reject as it is
      actions.setMode('map');
      ui.refresh();
      const fit = mapFit(t.regionMap, map);
      if (fit !== null && fit < FIT_OK) ui.say(misfit(fit, 'This map'), true);
      else ui.say('Opened on ' + file.name);
    } catch (err) { ui.say('Could not open that map: ' + err.message, true); }
    finally { app.reviewBusy = false; }
  },
  // Old / New: which map is on the sheet (and on the car, with the guide on).
  // Fixes go on New; Old is only for looking at.
  async reviewSide(side) {
    const r = app.review;
    if (!r || side === r.side || (side === 'old' && !r.old)) return;
    if (r.side === 'new') r.next = app.doc.regionMap;
    r.side = side;
    app.doc.regionMap = side === 'old' ? r.old : r.next;
    app.piece = null;
    await actions.mapChanged(side === 'old' ? 'Showing the map there now' : 'Showing the new map');
  },
  reviewOld: () => actions.reviewSide('old'),
  reviewNew: () => actions.reviewSide('new'),
  async reviewApprove() {
    const r = app.review;
    if (!r || r.busy) return; // a second click while GitHub is still merging
    if (r.side === 'new' && !r.zone) r.next = app.doc.regionMap;
    const now = JSON.stringify(r.next);
    r.busy = 'merge'; ui.refresh(); // the button says Merging… until GitHub answers
    try {
      await maplib.approve(app.admin.key, r.pr, now === r.text ? null : JSON.stringify(r.next, null, 2));
      ui.say(`Merged #${r.pr.number}${now === r.text ? '' : ', with your fixes'}`);
      await actions.reviewStop();
    } catch (err) { ui.say((err.merged ? '' : 'Could not merge: ') + err.message, true); }
    r.busy = false; ui.refresh();
  },
  async reviewReject() {
    const r = app.review;
    if (!r || r.busy) return;
    r.busy = 'reject'; ui.refresh();
    try {
      await maplib.reject(app.admin.key, r.pr);
      ui.say(`Closed #${r.pr.number} without merging`);
      await actions.reviewStop();
    } catch (err) { ui.say('Could not close it: ' + err.message, true); }
    r.busy = false; ui.refresh();
  },
  // ?mapper: the folder the maps are saved in
  async pickMaps() {
    if (!actions.folders()) { ui.say('Saving maps to a folder needs Chrome or Edge', true); return; }
    let dir;
    try { dir = await persist.pickMapsFolder(); } catch { return; } // cancelled
    app.mapsDir = { name: dir.name, ok: true };
    const s = app.mapping;
    if (s && s.file) { s.file = null; s.saved = ''; } // another folder: this map gets a file there
    if (s) await saveMapFile();
    ui.refresh();
  },
  async allowMaps() {
    const { dir, ok } = await persist.getMapsFolder({ ask: true }).catch(() => ({}));
    app.mapsDir = dir ? { name: dir.name, ok } : null;
    if (ok) await saveMapFile();
    ui.refresh();
  },

  // Live on the review page: the map under review goes on the car, and the
  // driver's own paint comes back when it is turned off or the review is done.
  // On ?mapper the same goes for the map being made.
  async reviewLive() {
    if (app.live && !app.liveBad) { await actions.reviewLiveOff(); return; }
    const rv = app.mapperPage ? app.mapping : app.review, still = () => rv === (app.mapperPage ? app.mapping : app.review);
    if (!rv && app.mapperPage) ui.tip("Open a car's blank template first");
    if (!rv || reviewLiveBusy) return;
    reviewLiveBusy = true;
    try {
      if (!persist.fsSupported()) { ui.say('Live needs Chrome or Edge', true); return; }
      if (!await actions.simReady()) return;
      const { root, cars } = await actions.paintsFolder(true);
      if (!root || !cars.length) { ui.say('Allow Overspray to write to your iRacing paints folder, then click Live again', true); return; }
      let car = null;
      if (app.mapperPage) {
        if (app.doc.target !== 'car') { ui.tip('Only a car has a map to look at in the sim'); return; }
        if (!app.doc.car && !await actions.findCar(rv.car, true)) return;
        car = app.doc.car;
      } else {
        const file = maplib.carFile(rv.pr.file).split('/').pop();
        car = cars.find(c => maplib.mapFileName(c) === file);
        if (!car) car = await ui.pickList({ title: `Which paints folder is ${file.replace(/\.json$/, '')}?`, empty: '', items: matchCar(file.replace(/\.json$/, ''), cars).ranked.map(x => ({ id: x.folder, name: x.folder })) });
      }
      if (!car || !still()) return;
      const other = await persist.loadSetting(app.mapperPage ? 'reviewPaint' : 'mapperPaint').catch(() => null); // that page has a map on this car: what is there now is not the driver's own paint
      if (other && other.car === car) { ui.say(`The ${app.mapperPage ? 'review' : 'mapper'} page still has a map on ${car}. Open it and put your own paint back first`, true); return; }
      const mine = (k) => k.car === car && k.files.some(f => f.name.endsWith(`_${app.custid}.tga`));
      if (app.reviewKept && !mine(app.reviewKept) && !await actions.reviewPutBack()) return; // another car's, still to go back
      const dir = await root.getDirectoryHandle(car), d = app.doc;
      if (!app.reviewKept) {
        // the sim reads one of two paint files, by its custom number switch: the one last changed is taken to be the one in use
        const [plain, num] = await Promise.all([false, true].map(async customNumber => (await persist.readFileFromFolder(dir, paintFilenames({ target: 'car', customNumber }, app.custid)[0]))?.lastModified || 0));
        const keep = { car, customNumber: num > plain };
        keep.files = await keepPaint(dir, paintFilenames({ target: 'car', customNumber: keep.customNumber }, app.custid));
        await persist.saveSetting(keptAs + 'At', {});
        await persist.saveSetting(keptAs, keep); // kept first: nothing is written to the car until it is
        app.reviewKept = keep;
      }
      if (!still()) return;
      d.car = car; d.customNumber = !!app.reviewKept.customNumber;
      app.live = true; app.liveBad = false;
      Object.assign(liveWants, { quick: true, full: true, spec: true });
      if (rv.zone ? actions.zoneOnCar() : actions.guideOn()) liveSoon();
      else await (rv.zone ? actions.toggleZoneOnCar() : actions.toggleGuide());
    } catch (err) { ui.say('Could not put the map on the car: ' + err.message, true); }
    finally { reviewLiveBusy = false; ui.refresh(); }
  },
  async reviewLiveOff() {
    app.live = app.liveBad = false; app.liveOutside = null;
    clearTimeout(liveTimer); clearTimeout(liveRetry);
    ui.refreshChrome();
    await actions.reviewPutBack();
  },
  // → whether it is done with. ask: from a click, for a folder the browser wants to be asked about again
  async reviewPutBack(ask = false) {
    const k = app.reviewKept;
    if (!k) return true;
    try {
      const { root } = await actions.paintsFolder(ask);
      const changed = await putPaintBack(await root.getDirectoryHandle(k.car), k.car, k.files, await persist.loadSetting(keptAs + 'At') || {});
      app.reviewKept = null;
      await persist.saveSetting(keptAs, null);
      (changed.length ? ui.tip : ui.say)(changed.length ? `${changed.join(' and ')} changed since ${app.mapperPage ? 'the map went on' : 'the review'}, so it is left as it is` : 'Your own paint is back on the car');
    } catch { ui.say(`Your own paint could not be put back on the car yet. It is kept: use Put it back ${app.mapperPage ? 'on this page' : 'in the list of maps'}`, true); }
    ui.refresh();
    return !app.reviewKept;
  },
  putBackNow: () => actions.reviewPutBack(true),
  // the name a map under review is saved by, when its file has a number after it
  savedAs: (file) => { const to = maplib.carFile(file); return to === file ? '' : to.split('/').pop().replace(/\.json$/, ''); },
  // back to the list
  async reviewStop() {
    if (!app.review) return;
    if (app.live) await actions.reviewLiveOff();
    app.review = null; app.zone = null;
    await setDoc(newDoc(), null);
    await actions.loadReviews();
  },

  // Flip: the selection turns over, left to right or top to bottom
  flipH() { if (canChange() && tools.flip(true)) change({ now: true }); },
  flipV() { if (canChange() && tools.flip(false)) change({ now: true }); },
  // ---- painting from the map ----
  // Mirrored: the layer is painted on its twin panel (or across its
  // centreline) as well, and both sides follow every edit
  mirror() {
    const l = actions.selected(), ls = selectedLayers();
    if (!l || app.stickerPage || app.mode === 'parts' || !canChange() || needTemplate()) return; // what is on a board stays on it
    // any of them mirrored: the switch is on, and this takes it off them all
    if (ls.some(x => x.mirrored)) { for (const x of ls) x.mirrored = false; change({ now: true }); return; }
    // every selected layer that has somewhere to mirror onto
    let done = 0, first = null, where = null;
    for (const x of ls) {
      const res = mirrorLayer(app.doc.regionMap, x); // only to find out whether it can be
      if (res.error) { first = first || res.error; continue; }
      x.mirrored = true; done++;
      where = where || (res.dst.mirror ? `Mirrored onto ${res.dst.name}` : `Mirrored across ${res.dst.name}'s centreline`);
    }
    if (!done) { ui.tip(first); ui.refresh(); return; }
    // some could not be: say so, or the others look forgotten
    if (first) ui.tip(`Mirrored ${done} of ${ls.length}. ${first}`);
    else ui.say(ls.length > 1 ? `Mirrored ${done} layers` : where);
    change({ now: true });
  },
  // Continues: what hangs over a linked edge of the layer's panel is painted
  // on the panel that edge meets, and follows every edit
  // Parts tab: the picked pitboard, or strip of tape, paints nothing, so what is under it shows
  clearBackground(on) {
    const p = swatchAt(app.sel);
    if (!p || !(p.points || isTape(p))) return;
    if (on) p.clear = true; else delete p.clear;
    change({ now: true });
  },
  // the picked name plate's background: its 'colour', the 'livery' under it, or
  // 'clear': see-through in the paint file, but for what was added to it (see seeThroughMask)
  plateBackground(kind) {
    const p = swatchAt(app.sel);
    if (!p || !p.points) return;
    delete p.clear; delete p.hole;
    if (kind === 'livery') p.clear = true;
    if (kind === 'clear') p.hole = true;
    change({ now: true });
  },
  continues() {
    const l = actions.selected(), ls = selectedLayers().filter(x => !x.pattern);
    if (!l || !ls.length || !canChange() || needTemplate()) return;
    if (ls.some(x => x.continues)) { for (const x of ls) x.continues = false; change({ now: true }); return; }
    if (ls.length > 1) { // each that sits on a panel with a linked edge
      let done = 0, first = null;
      for (const x of ls) {
        const s = seamsOf(app.doc.regionMap, x);
        if (s.error) first = first || s.error;
        else { x.continues = s.home.id; done++; }
      }
      if (!done) { ui.tip(first); ui.refresh(); return; }
      if (first) ui.tip(`${done} of ${ls.length} continue across edges. ${first}`);
      else ui.say(`${done} layers continue across edges`);
      change({ now: true });
      return;
    }
    const s = seamsOf(app.doc.regionMap, ls[0]);
    if (s.error) { ui.tip(s.error); ui.refresh(); return; }
    ls[0].continues = s.home.id;
    const names = [...new Set(s.links.map(({ link, side }) => (regionById(app.doc.regionMap, link[side === 'a' ? 'b' : 'a'].region) || {}).name))].filter(n => !s.homes.some(h => h.name === n));
    ui.say(names.length ? `Continues onto ${names.join(', ')} where it hangs over the edge` : 'Continues across the linked edges between its panels');
    change({ now: true });
  },
  // ---- fades ----
  // A shape's fill fades from its colour to a second one, or to nothing.
  // part: on | style ('linear' | 'radial', or 'along' for a pattern) | to (a hex) | out (to nothing)
  setFade(part, value) {
    // every selected shape: together they fade as one. Of the areas only a pattern
    // has a fade: its finish wears off into the one under it
    const ls = selectedLayers().filter(l => l.type === 'fill' && (!isArea(l) || l.pattern));
    if (!ls.length || !canChange()) return;
    if (part === 'style') {
      for (const l of ls) if (l.pattern && (l.along || value === 'along')) {
        // the first time, it starts with the car gradient's arrows, if this car has some on its panels
        const car = l.along ? [] : linesFor(app.doc.regionMap, (app.doc.regionMap || {}).carLines || [], l.pattern.panels);
        l.along = cleanAlong({ ...(l.along || { set: car.length > 0, lines: car }), on: value === 'along' });
      }
      if (value === 'along') {
        for (const l of ls) if (l.pattern) l.fillType = 'linear';
        aim(ls, false);
        change({ now: true });
        actions.openAlong();
        return;
      }
    }
    for (const l of ls) {
      // switched on, it starts as the usual want: a smooth fade to nothing
      // (the engine's own default second colour means none has been chosen yet)
      if (part === 'on') {
        l.fillType = value ? fadeStyleOf(l) : 'solid';
        if (value && (!l.color2 || l.color2 === '#101114')) l.color2 = l.color + '00';
      } else if (part === 'style') {
        l.fadeStyle = value === 'radial' ? 'radial' : 'linear';
        if (hasFade(l)) l.fillType = l.fadeStyle;
      } else if (part === 'to') l.color2 = value;
      else if (part === 'out') l.color2 = value ? l.color + '00' : '#ffffff'; // the same colour, see-through
    }
    aim(ls, part === 'style');
    change(part === 'to' ? { panels: false } : { now: true });
  },
  // ---- patterns ----
  // A pattern is a layer of its own, on the panels picked for it (see
  // js/patterns.js). Chosen in the Library: the pointer then picks its panels,
  // and the layer is made with the first one. On the Spec tab it is an area:
  // only the shine takes the pattern.
  async startPattern(id) {
    if (needTemplate()) return;
    if (!await patternReady(id)) return;
    if (app.mode === 'map' || app.mode === 'parts') actions.setMode('paint');
    actions.setTool('select');
    app.sel = null; app.sels = [];
    app.ftarget = null; app.fmore = [];
    app.picking = { id, layer: null };
    toolChanged(); requestDraw(); ui.refresh();
    ui.tip(`${patternKind(id).name}: click the panels to put it on`);
  },
  // Choose panels, on a pattern layer: carry on picking
  choosePanels() {
    const l = actions.selected();
    if (app.picking) return actions.endPicking();
    if (!l || !l.pattern || l.locked || app.mode === 'map' || !canChange() || needTemplate()) return;
    actions.setTool('select');
    app.picking = { id: l.pattern.id, layer: l.id, was: {
      layer: structuredClone(l), at: app.doc.layers.indexOf(l),
      group: structuredClone((app.doc.groups || []).find(g => g.id === l.groupId) || null), // and who is in it: with no panels left the layer goes, and a group of one with it
      members: l.groupId ? app.doc.layers.filter(x => x.groupId === l.groupId).map(x => x.id) : [],
    } };
    toolChanged(); requestDraw(); ui.refresh();
  },
  endPicking() { if (!app.picking) return; app.picking = null; toolChanged(); requestDraw(); ui.refresh(); },
  // Cancel: its panels are what they were when picking began, and a pattern that was new is gone
  cancelPicking() {
    if (!app.picking) return;
    const d = app.doc, { layer, was } = app.picking, now = d.layers.find(x => x.id === layer), same = was ? !!now && JSON.stringify(now) === JSON.stringify(was.layer) : !now;
    app.picking = null;
    toolChanged();
    if (same) { requestDraw(); ui.refresh(); return; }
    d.layers = d.layers.filter(x => x !== now);
    if (was) {
      d.layers.splice(was.at, 0, was.layer);
      if (was.group) {
        for (const x of d.layers) if (was.members.includes(x.id)) x.groupId = was.group.id;
        if (!d.groups.some(g => g.id === was.group.id)) d.groups.push(was.group);
      }
    }
    pruneGroups();
    app.sel = was ? was.layer.id : null; app.sels = [];
    app.ftarget = was && app.mode === 'finish' ? { kind: 'area', id: was.layer.id } : null; app.fmore = [];
    change({ now: true });
  },
  // the panel clicked joins the pattern, or leaves it
  pickPanel(id) {
    const l = app.doc.layers.find(x => x.id === app.picking.layer && x.pattern), had = l ? l.pattern.panels : [];
    putPattern(l, had.includes(id) ? had.filter(k => k !== id) : [...had, id]);
  },
  // every panel with a linked edge (or every panel, on a map with no links yet)
  allPanels() {
    if (!app.picking) return;
    const map = app.doc.regionMap, linked = new Set((map.links || []).flatMap(k => [k.a.region, k.b.region]));
    const ids = map.regions.filter(r => r.points && !r.kind && (!linked.size || linked.has(r.id))).map(r => r.id);
    if (!ids.length) { ui.tip('This template has no panels yet: set them up in Map'); return; }
    const l = app.doc.layers.find(x => x.id === app.picking.layer && x.pattern);
    putPattern(l, [...new Set([...(l ? l.pattern.panels : []), ...ids])]);
  },
  // part: id | reverse | size | turn | dx | dy, of every selected pattern layer
  async setPattern(part, value) {
    const doc = app.doc;
    if (part === 'id' && !await patternReady(value)) { ui.refresh(); return; }
    if (app.doc !== doc) return; // another livery (or an undo) came in while it loaded
    const ls = selectedLayers().filter(l => l.pattern && !l.locked);
    if (!ls.length || !canChange()) return;
    for (const l of ls) {
      if (part === 'id' && l.name === patternKind(l.pattern.id).name) l.name = patternKind(value).name; // unless it was given one of its own
      l.pattern = cleanPattern({ ...l.pattern, [part]: value });
    }
    if (app.picking && part === 'id') app.picking.id = value;
    change(part === 'reverse' || part === 'id' ? { now: true } : { panels: false });
  },
  // The colours a fade passes through between its own colour and the one it
  // fades to, [{ color, at: 0–1 }]. f(stops) → the new list, which every
  // selected shape takes, so they still fade as one. `panels`: as setRepeat.
  setFadeStops(f, panels = true) {
    const ls = selectedLayers().filter(l => l.type === 'fill' && !isArea(l));
    if (!ls.length || !canChange()) return;
    const next = f((ls.find(hasFade) || ls[0]).stops || []);
    for (const l of ls) l.stops = next.map(o => ({ ...o }));
    change(panels ? { now: true } : { panels: false });
  },
  // a new colour in the middle of the widest stretch, its box opened to choose it
  addFadeColour() {
    let k = 0;
    actions.setFadeStops((stops) => {
      const ats = [0, ...stops.map(o => o.at), 1];
      for (let i = 1; i < ats.length - 1; i++) if (ats[i + 1] - ats[i] >= ats[k + 1] - ats[k]) k = i; // a tie: the later stretch, so a new colour goes on towards the end
      const l = actions.selected() || {};
      return [...stops.slice(0, k), { color: nextMix([l.color, ...stops.map(o => o.color), String(l.color2 || '').slice(0, 7)]), at: (ats[k] + ats[k + 1]) / 2 }, ...stops.slice(k)];
    });
    ui.pickStop(k); // its row shows
    setTimeout(() => { const box = $(`f-stop-c${k}`); if (box) box.click(); }, 0);
  },
  fadeColour(k, part) { actions.setFadeStops((stops) => stops.map((o, i) => (i === k ? { ...o, ...part } : o)), false); },
  dropFadeColour(k) { actions.setFadeStops((stops) => stops.filter((_, i) => i !== k)); },
  // the mirrored side becomes a layer of its own, to be changed separately
  separate() {
    const l = actions.selected();
    if (!l || !l.mirrored) return;
    const res = mirrorLayer(app.doc.regionMap, l);
    if (res.error) { ui.say(res.error, true); return; }
    l.mirrored = false;
    res.copy.mirrored = false;
    if (res.copy.repeat) delete res.copy.repeat.at; // its own scatter from now on: only a Mirrored side's follows the original's
    app.doc.layers.splice(app.doc.layers.indexOf(l) + 1, 0, res.copy);
    app.sel = res.copy.id;
    change({ now: true });
  },
  trim() {
    if (!actions.selected() || app.mode === 'map' || app.mode === 'parts' || !canChange()) return;
    if (!app.doc.regionMap) { ui.tip(NEEDS_TEMPLATE); return; }
    if (actions.selected().car) carGrad.close(); // its own window takes clicks on panels too, for its groups
    app.trimming = !app.trimming; app.picking = null;
    toolChanged();
    requestDraw();
    ui.refresh();
  },
  endTrim() { if (!app.trimming) return; app.trimming = false; toolChanged(); requestDraw(); ui.refresh(); },
  trimClear() {
    if (!actions.selected() || !canChange()) return;
    for (const l of selectedLayers()) { l.clip = null; l.clipAt = null; }
    app.trimming = false; app.picking = null;
    toolChanged();
    change({ now: true });
  },

  setTool(id) {
    if (app.stickerPage && !app.workshop && ['piece', 'stamp'].includes(id)) return; // no panels; and a stamp is for liveries
    if (id === 'piece' && needTemplate()) return;
    if (app.mode === 'parts' && !['select', 'hand', ...(app.board ? ['shape', 'pen', 'text'] : [])].includes(id)) return; // only a board is drawn on there
    // The Hand is taken up and put down again (H a second time, its button, or
    // Esc) without disturbing what was in progress: a half-drawn pen shape, or
    // panels being picked for a trim, is still there when the tool it came
    // from is back.
    if (id === 'hand' && app.tool === 'hand') id = handFrom;
    const aside = id === 'hand' || (app.tool === 'hand' && id === handFrom);
    if (id === 'hand') handFrom = app.tool;
    if (!aside) {
      if (tools) tools.cancel();
      if (mapTools) mapTools.cancel();
      app.trimming = false; app.picking = null;
      if (id !== 'mcentre') app.centreFor = null;
      // Fill panel picked again while it is on: the next panel starts a new
      // layer, so the last one is let go of and keeps its colour and finish
      if (id === 'piece' && app.tool === 'piece') { app.sel = null; app.sels = []; app.ftarget = null; app.fmore = []; }
    }
    if (id === 'mplace' && !aside) { // a part already placed can be changed at once; else one is picked first
      if (!placeOf(app.doc.regionMap, app.piece)) app.piece = null;
      layStart();
    }
    app.tool = id;
    toolChanged();
    requestDraw();
    ui.refresh();
  },
  setShapeKind(kind) { app.shapeKind = kind; requestDraw(); ui.refresh(); },
  setStamp(part) { Object.assign(app.stamp, part); requestDraw(); },

  // ---- repeat: copies of a layer in a line or a grid ----
  // part: settings to change; null takes the repeat off. `panels`: redraw the
  // panel too, for a change that shows or hides settings (a slider need not).
  setRepeat(part, panels = true) {
    const ls = selectedLayers().filter(l => !l.locked && !l.pattern);
    if (!ls.length || !canChange()) return;
    for (const l of ls) {
      if (part === null) { delete l.repeat; continue; }
      const r = l.repeat || cleanRepeat({ seed: newSeed() });
      l.repeat = cleanRepeat({ ...r, ...(typeof part === 'function' ? part(r, l) : part), ...(l.keepColour ? { colors: [] } : {}) });
    }
    change({ panels });
  },
  repeatReroll() { actions.setRepeat({ seed: newSeed() }); },
  // the copies' other colours: they take turns with the layer's own, or pick by their roll
  addRepeatColour() {
    actions.setRepeat((r, l) => ({ colors: [...r.colors, nextMix([layerColour(l), ...r.colors])] }));
    // the new colour is there to be chosen: its box opens the colour pop-up straight away
    const r = (actions.selected() || {}).repeat, n = r ? r.colors.length : 0;
    if (n) setTimeout(() => { const box = $(`f-rep-c${n - 1}`); if (box) box.click(); }, 0);
  },
  // k: which of the extra colours, or -1 for the layer's own, whose place the first extra then takes
  dropRepeatColour(k) {
    if (k >= 0) return actions.setRepeat((r) => ({ colors: r.colors.filter((_, i) => i !== k) }));
    const r = (actions.selected() || {}).repeat;
    if (!r || !r.colors.length) return; // the only colour stays
    actions.setRepeat({ colors: r.colors.slice(1) }, false);
    actions.applyColour(r.colors[0]);
  },
  repeatColour(k, hex) { actions.setRepeat((r) => ({ colors: r.colors.map((c, i) => (i === k ? hex : c)) }), false); },
  // a shape's copies can take other outlines too
  addRepeatShape(key) { actions.setRepeat((r) => ({ shapes: [...r.shapes, motifOf(key)] })); },
  // k: which of the extra shapes, or -1 for the layer's own: the first extra
  // then becomes its outline, the same size, where it is
  dropRepeatShape(k) {
    if (k >= 0) return actions.setRepeat((r) => ({ shapes: r.shapes.filter((_, i) => i !== k) }));
    actions.setRepeat((r, l) => {
      if (l.type !== 'fill' || !r.shapes.length) return {}; // the only shape stays
      l.shape = 'path';
      setShape(l, placed(r.shapes[0], l.rx + l.rw / 2, l.ry + l.rh / 2, Math.max(l.rw, l.rh), l.turn || 0));
      return { shapes: r.shapes.slice(1) };
    });
  },
  ownShapes: () => library.shapes,
  setBandWidth(n) { app.bandWidth = Math.max(2, Math.min(800, Math.round(n) || 60)); requestDraw(); },
  // a band already drawn: its width or its ends (the picked layer's band, or null: it is an ordinary shape)
  bandNow: () => { const l = actions.selected(); return l && !l.locked && isShape(l) ? bandOf(l.pts, l.band) : null; },
  setBand(part, live) {
    const l = actions.selected(), b = actions.bandNow();
    if (!b) return;
    const n = { ...b, ...part };
    l.band = { start: n.start, end: n.end };
    setShape(l, bandOutline(n.a, n.b, n.width, n.start, n.end, n.flip));
    change(live ? { panels: false } : { now: true });
  },
  setBandEnds(part) { Object.assign(app.bandEnds, part); requestDraw(); },
  redraw() { requestDraw(); ui.refresh(); },
  saveView() { saveView(); }, // a view choice kept now, not only when the tab closes
  hint: () => (app.mode === 'map' ? (mapTools ? mapTools.hint() : '') : tools ? tools.hint() : ''),

  // ---- layers ----
  selected: () => app.doc.layers.find(l => l.id === app.sel) || null,
  selectedLayers,
  // several at once: the last one is the one Properties shows
  selectMany(ids) {
    const all = new Set();
    for (const id of ids) for (const m of groupOf(id)) all.add(m);
    app.sels = app.doc.layers.filter(l => all.has(l.id)).map(l => l.id);
    app.sel = app.sels[app.sels.length - 1] || null;
    if (app.sels.length < 2) app.sels = [];
    atParts();
    requestDraw();
    ui.refresh();
  },
  selectAll() { if (painting()) actions.selectMany(app.doc.layers.filter(l => l.visible && !l.locked && !isArea(l) && listed(l) && l.groupId !== PARTS).map(l => l.id)); },
  copy() {
    const ls = selectedLayers();
    if (ls.length) { app.clipboard = ls.map(cloneLayer); app.clipboardIds = ls.map(l => l.id); app.clipboardGroups = groupsIn(ls); ui.refreshChrome(); }
  },
  // was: the ids of the layers these are copies of
  paste(from = app.clipboard, was = app.clipboardIds || [], groups = app.clipboardGroups || []) {
    if (!from || !from.length || !painting()) return;
    if (app.mode === 'parts' && !app.board) { ui.tip('Pick the pitboard or name plate it goes on first'); return; }
    const made = from.map((src) => {
      const l = offBoard(cloneLayer(src));
      if (!/ copy$/.test(l.name)) l.name += ' copy';
      moveLayer(l, 40, 40);
      return l;
    });
    // copies of two or more of a group's layers make a group of their own; a lone one joins none, unless the group was only that.
    // A whole group's copy has its look too
    const n = new Map(), to = new Map();
    for (const l of made) if (l.groupId) n.set(l.groupId, (n.get(l.groupId) || 0) + 1);
    for (const l of made) {
      if (!l.groupId) continue;
      const g = groups.find(x => x.id === l.groupId), whole = g && g.size === n.get(l.groupId) && hasLook(g);
      if (n.get(l.groupId) < 2 && !whole && !to.has(l.groupId)) { l.groupId = null; continue; }
      if (!to.has(l.groupId)) {
        const id = 'g' + newId(), at = made.findIndex(x => x.groupId === g?.id && placeOfPic(x)), by = whole && at !== -1 && g.at ? movedBy(g.at, placeOfPic(made[at])) : null;
        app.doc.groups = [...(app.doc.groups || []), { id, name: (g ? g.name : 'Group') + ' copy', collapsed: true, turn: g ? g.turn || 0 : 0, ...(whole ? copyLook(g, by) : {}) }];
        to.set(l.groupId, id);
      }
      l.groupId = to.get(l.groupId);
    }
    reclip(made, was);
    // a second paste lands beside the first, not on top of it
    if (from === app.clipboard) for (const src of from) moveLayer(src, 40, 40);
    app.doc.layers.push(...made);
    app.sel = made[made.length - 1].id;
    app.sels = made.length > 1 ? made.map(l => l.id) : [];
    change({ now: true });
  },
  duplicate() { const ls = selectedLayers(); if (ls.length) actions.paste(ls.map(cloneLayer), ls.map(l => l.id), groupsIn(ls)); },
  // one layer, from the x on its row in the Layers list
  removeLayer(id) {
    const gone = app.doc.layers.find(l => l.id === id);
    if (!gone || app.mode === 'map' || (app.mode === 'finish' && !isArea(gone))) return;
    if (app.picking && app.picking.layer === id) { app.picking = null; toolChanged(); }
    app.doc.layers = app.doc.layers.filter(l => l.id !== id);
    app.fmore = app.fmore.filter(t => t.id !== id);
    if (app.ftarget && app.ftarget.id === id) app.ftarget = app.fmore.pop() || null;
    if (app.sel === id) app.sel = null;
    app.sels = app.sels.filter(x => x !== id);
    pruneGroups();
    change({ now: true });
  },
  remove() {
    const gone = new Set(selectedLayers().map(l => l.id));
    if (!gone.size || !canChange()) return;
    if (app.mode === 'finish') { app.ftarget = null; app.fmore = []; }
    app.doc.layers = app.doc.layers.filter(l => !gone.has(l.id));
    app.sel = null; app.sels = [];
    pruneGroups();
    change({ now: true });
  },
  // Group: the layers are picked up together from then on
  group() {
    const ls = selectedLayers();
    if (ls.length < 2 || !painting()) return;
    const id = 'g' + newId();
    app.doc.groups = [...(app.doc.groups || []), { id, name: 'Group', collapsed: true }]; // one row in the Layers list until it is opened
    for (const l of ls) l.groupId = id;
    // gathered together in the stack, where the front one is, so the Layers list shows them under the group
    const L = app.doc.layers, rest = L.filter(l => l.groupId !== id);
    rest.splice(L.indexOf(ls[ls.length - 1]) - ls.length + 1, 0, ...ls);
    app.doc.layers = rest;
    pruneGroups();
    change({ now: true });
  },
  ungroup() {
    const ls = selectedLayers().filter(l => l.groupId);
    if (!ls.length) return;
    for (const l of ls) l.groupId = null;
    pruneGroups();
    change({ now: true });
  },
  // Merge: the selected layers become one, in the top one's place. Shapes of
  // one colour become a single shape with several pieces, which can still be
  // recoloured, faded, mirrored, trimmed and reshaped. Anything else (text,
  // pictures, shapes of different colours) can only become one picture.
  async merge() {
    if (!painting()) return;
    const ids = new Set(selectedLayers().map(l => l.id));
    const targets = app.doc.layers.filter(l => ids.has(l.id) && l.visible && !isArea(l)); // back to front
    if (targets.some(l => l.specSrc)) { ui.tip('A sticker would lose its finish if it was merged. Group them instead'); return; }
    if (targets.length < 2) { ui.tip('Select two or more layers to merge. Ctrl+click them, or drag a box round them.'); return; }
    const top = targets[targets.length - 1], finished = targets.filter(l => !keepsFinish(l)), spec = finishSpec(app.doc, finished[finished.length - 1] || top); // (a blended one has the finish under it)
    const credits = cleanCredits(targets.flatMap(l => l.credits || [])); // whatever they become, the icons in them stay credited
    const same = (f) => targets.every(l => f(l) === f(top));
    const shapes = targets.every(l => isShape(l) || (isBox(l) && ['rect', 'ellipse', 'triangle'].includes(l.shape) && !l.flipH && !l.flipV));
    const sameColour = same(l => (l.color || '').toLowerCase());
    const sameRest = same(l => l.fillType || 'solid') && same(l => l.color2 || '') && same(l => JSON.stringify(l.stops || [])) && same(l => l.opacity ?? 1) && same(l => l.blend || '')
      && same(l => !!l.mirrored) && same(l => JSON.stringify(finishSpec(app.doc, l))) && same(l => JSON.stringify(l.clip || null))
      && same(l => clipBase(app.doc.layers, l)) // one cut by another is not its own outline
      && same(l => JSON.stringify(l.repeat || null)); // copies and a plain shape are not the same thing
    // They cannot simply become one shape as they are: ask what is wanted.
    // → 'shape' (like the top one) | a colour for them all | 'group' | 'picture'
    let how = 'shape';
    if (!(shapes && sameColour && sameRest)) {
      const colours = [...new Set(targets.filter(l => l.type === 'fill').map(l => (l.color || '').toLowerCase()).filter(Boolean))];
      how = await ui.mergeChoice({ shapes, sameColour, colours, top: top.name });
      if (!how) return;
    }
    if (how === 'group') return actions.group();
    if (how !== 'picture') {
      if (how !== 'shape') { top.color = how; top.colorRef = null; keepFadeOut(top); } // the colour chosen for them all
      setShape(top, joined(targets.map(l => (isShape(l) ? l.pts : boxOutline(l.shape, l.rx, l.ry, l.rw, l.rh)))));
      top.shape = 'path';
      if (credits.length) top.credits = credits;
      app.doc.layers = app.doc.layers.filter(l => l === top || !targets.includes(l));
      passClips(targets, top);
      pruneGroups();
      app.sel = top.id; app.sels = [];
      change({ now: true });
      ui.say(`Merged ${targets.length} shapes into one. Split takes it apart again.`);
      return;
    }
    // their mirrored sides are part of what is painted, so they are part of the picture
    // (a group merged whole takes its look with it; some of a group's layers stay in it, and have it from there)
    const inGroup = same(l => l.groupId) && (app.doc.groups || []).find(g => g.id === top.groupId && hasLook(g)), all = inGroup && app.doc.layers.every(l => l.groupId !== inGroup.id || targets.includes(l));
    const sheet = paintOnly(targets, inGroup && !all ? [] : app.doc.groups);
    const px = sheet.getContext('2d').getImageData(0, 0, SIZE, SIZE).data;
    let x0 = SIZE, y0 = SIZE, x1 = -1, y1 = -1;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (px[(y * SIZE + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
    }
    if (x1 < 0) { ui.tip('Those layers paint nothing, so there is nothing to merge'); return; }
    const crop = document.createElement('canvas'); // just what was painted, so the layer's box is its artwork
    crop.width = x1 - x0 + 1;
    crop.height = y1 - y0 + 1;
    crop.getContext('2d').drawImage(sheet, -x0, -y0);
    const src = crop.toDataURL('image/png');
    const merged = createImageLayer(await loadImage(src), src, `${top.name} (merged)`);
    merged.x = x0 + crop.width / 2;
    merged.y = y0 + crop.height / 2;
    merged.scale = 1;
    if (all) merged.blend = inGroup.blend === 'normal' ? null : inGroup.blend || null;
    else if (inGroup) merged.groupId = inGroup.id;
    if (targets.some(l => l.keepColour)) merged.keepColour = true;
    merged.linearMix = true; // its soft edges and fades go on mixing the way its parts' did
    if (credits.length) merged.credits = credits;
    // one finish for the lot: the top layer's
    merged.material = spec.material; merged.matParams = spec.params ? { ...spec.params } : null; merged.finishOwn = spec.material !== 'gloss' || !!spec.params;
    const at = app.doc.layers.indexOf(top);
    app.doc.layers.splice(at, 1, merged);
    app.doc.layers = app.doc.layers.filter(l => !targets.includes(l));
    passClips(targets, merged);
    pruneGroups();
    app.sel = merged.id; app.sels = [];
    change({ now: true });
    const finishes = new Set(finished.map(l => JSON.stringify(finishSpec(app.doc, l))));
    ui.say(finishes.size > 1 ? `Merged ${targets.length} layers into a picture. They had different finishes, so it took the top one's.` : `Merged ${targets.length} layers into a picture. Ctrl+Z brings them back.`);
  },
  // Clip to layer below: these show only where the next layer under them is painted. Any of them clipped: it is let go
  clipped: () => { const l = actions.selected(); return l ? clipBase(app.doc.layers, l) : null; }, // what the picked layer is clipped to
  clipOf: (l) => (l.clipTo ? clipBase(app.doc.layers, l) : null),
  clipBelow: () => clipBelow(app.doc, selectedLayers()),
  clip() {
    const ls = selectedLayers();
    if (!ls.length || !painting()) return;
    if (ls.some(l => actions.clipOf(l))) { for (const l of ls) delete l.clipTo; change({ now: true }); return; }
    const base = clipBelow(app.doc, ls);
    if (!base) { ui.tip('There is no layer below to clip to'); return; }
    for (const l of ls) l.clipTo = base.id;
    change({ now: true });
    ui.say(`Clipped to ${base.name}`);
  },
  // Split: a shape of several pieces becomes one shape per piece again
  split() {
    const l = actions.selected();
    if (!l || !isShape(l) || !painting()) return;
    const parts = pieces(l.pts);
    if (parts.length < 2) return;
    const made = parts.map(([a, b], i) => {
      const c = cloneLayer(l);
      c.name = `${l.name} ${i + 1}`;
      setShape(c, l.pts.slice(a, b).map((p, k) => { const q = { x: p.x, y: p.y }; if (p.c) q.c = { ...p.c }; return q; }));
      return c;
    });
    app.doc.layers.splice(app.doc.layers.indexOf(l), 1, ...made);
    app.sel = made[made.length - 1].id;
    app.sels = made.map(x => x.id);
    change({ now: true });
  },
  // One shape pulled tight round the selected ones, like a rubber band: two
  // circles become a slot whose sides are tangent to both. It takes their
  // place, with the front one's colour and settings.
  wrap() {
    if (!painting()) return;
    const ids = new Set(selectedLayers().map(l => l.id));
    const targets = app.doc.layers.filter(l => ids.has(l.id) && l.visible && l.type === 'fill' && !l.pattern && !isArea(l)); // back to front
    if (!targets.length) { ui.tip('Select the shapes to wrap. Ctrl+click them, or drag a box round them.'); return; }
    const top = targets[targets.length - 1];
    const pts = wrapped(targets.map(l => (isShape(l) ? l.pts : boxOutline(l.shape, l.rx, l.ry, l.rw, l.rh))));
    if (pts.length < 3) return;
    const credits = cleanCredits(targets.flatMap(l => l.credits || []));
    top.shape = 'path'; top.flipH = top.flipV = false;
    setShape(top, pts);
    if (credits.length) top.credits = credits;
    app.doc.layers = app.doc.layers.filter(l => l === top || !targets.includes(l));
    pruneGroups();
    app.sel = top.id; app.sels = [];
    change({ now: true });
  },
  // an outline-style shape made solid: its holes, and anything inside them, go
  fillIn() {
    const ls = selectedLayers().filter(l => isShape(l) && hasInner(l.pts));
    if (!ls.length || !canChange()) return;
    for (const l of ls) setShape(l, outerOnly(l.pts));
    change({ now: true });
  },
  // +1 forward, -1 back: every selected layer (a whole group, when that is
  // picked) steps past the next layer, or past the next group whole
  order(dir) {
    const L = app.doc.layers, on = new Set(selectedLayers().map(l => l.id));
    if (!on.size || !canChange()) return;
    const runs = []; // [first, last] of each stretch of selected layers, back to front
    L.forEach((l, i) => { if (!on.has(l.id)) return; const r = runs[runs.length - 1]; r && r[1] === i - 1 ? (r[1] = i) : runs.push([i, i]); });
    let moved = false;
    for (const [a, b] of dir > 0 ? runs.reverse() : runs) { // the one furthest ahead goes first, into room the others then have
      let j = dir > 0 ? b + 1 : a - 1;
      while (L[j] && boardOf(app.doc, L[j]) !== boardOf(app.doc, L[a])) j += dir; // past what is listed somewhere else
      const g = L[j] && L[j].groupId;
      if (!L[j] || on.has(L[j].id)) continue;
      let k = j;
      if (g && g !== L[a].groupId) while (L[k + dir] && L[k + dir].groupId === g && !on.has(L[k + dir].id)) k += dir;
      const run = L.splice(a, b - a + 1);
      L.splice(dir > 0 ? k - run.length + 1 : k, 0, ...run);
      moved = true;
    }
    if (moved) { settleGroups(on); change({ now: true }); }
  },
  // to the very front (+1) or the very back (-1), every selected layer in the order they were in
  orderEnd(dir) {
    const on = new Set(selectedLayers().map(l => l.id));
    if (!on.size || !canChange()) return;
    const taken = app.doc.layers.filter(l => on.has(l.id)), rest = app.doc.layers.filter(l => !on.has(l.id));
    app.doc.layers = dir > 0 ? [...rest, ...taken] : [...taken, ...rest];
    settleGroups(on);
    change({ now: true });
  },
  front: () => actions.orderEnd(+1),
  back: () => actions.orderEnd(-1),
  // dragged in the Layers list: put layer `id` just in front of `targetId`
  // (above it in the list), or just behind it; 'base' means the very back
  // join: the group the layer is in after (null: none)
  // whole: every layer of id's group goes, in the order they were in, beside another group, never into it
  reorder(id, targetId, inFront, whole = false, join = null) {
    const L = app.doc.layers, moving = new Set(whole ? groupOf(id, true) : [id]);
    if (!L.some(l => l.id === id) || moving.has(targetId)) return;
    const tg = whole && (L.find(l => l.id === targetId) || {}).groupId;
    if (tg) { const ms = L.filter(l => l.groupId === tg); targetId = (inFront ? ms[ms.length - 1] : ms[0]).id; }
    const taken = L.filter(l => moving.has(l.id)), rest = L.filter(l => !moving.has(l.id));
    const at = targetId === 'base' ? -1 : rest.findIndex(x => x.id === targetId);
    rest.splice(targetId === 'base' || targetId === 'border' ? 0 : at === -1 ? rest.length : at + (inFront ? 1 : 0), 0, ...taken);
    app.doc.layers = rest;
    app.sel = id;
    if (whole) app.sels = taken.length > 1 ? taken.map(l => l.id) : [];
    else { taken[0].groupId = join; pruneGroups(); }
    change({ now: true });
  },
  // a group as one row in the Layers list, or as a row for each of its layers
  foldGroup(gid) {
    const g = (app.doc.groups || []).find(x => x.id === gid);
    if (!g) return;
    g.collapsed = !g.collapsed;
    // ponytail: only the list redraws; not a paint change, so no redraw, save, send or undo step. It is saved with the next edit
    ui.refresh();
  },
  renameLayer(id, name) {
    const l = app.doc.layers.find(x => x.id === id);
    if (!l) return;
    l.name = name;
    change({ now: true });
  },
  renameGroup(gid, name) {
    const g = (app.doc.groups || []).find(x => x.id === gid);
    if (!g) return;
    g.name = name;
    change({ now: true });
  },
  // the group picked whole, with nothing else: its blend, opacity and mask are what Properties shows
  wholeGroup() {
    const ls = selectedLayers(), g = ls.length && ls[0].groupId && ls[0].groupId !== PARTS && (app.doc.groups || []).find(x => x.id === ls[0].groupId);
    return g && (ls.length > 1 || hasLook(g)) && ls.every(l => l.groupId === g.id) && ls.length === app.doc.layers.filter(l => l.groupId === g.id).length ? g : null;
  },
  // part: { blend } | { opacity } | { mask: on } | { mask: null } (removed). live: a slider still moving
  setGroupLook(part, live) {
    const g = actions.wholeGroup();
    if (!g) return;
    if ('blend' in part) g.blend = cleanGroupBlend(part.blend) || undefined;
    if ('opacity' in part) g.opacity = Math.max(0, Math.min(1, part.opacity));
    if ('mask' in part && g.mask) g.mask = part.mask === null ? undefined : { ...g.mask, off: !part.mask };
    change(live ? { panels: false } : { now: true });
  },
  dropMask() { actions.setGroupLook({ mask: null }); },
  showGroup(gid) {
    const ms = app.doc.layers.filter(l => l.groupId === gid), on = !ms.some(l => l.visible);
    for (const l of ms) l.visible = on;
    change();
  },
  removeGroup(gid) {
    if (app.mode !== 'paint') return;
    const gone = new Set(app.doc.layers.filter(l => l.groupId === gid).map(l => l.id));
    app.doc.layers = app.doc.layers.filter(l => !gone.has(l.id));
    if (gone.has(app.sel)) app.sel = null;
    app.sels = app.sels.filter(x => !gone.has(x));
    pruneGroups();
    change({ now: true });
  },
  forward: () => actions.order(+1),
  backward: () => actions.order(-1),
  nudge(dx, dy) {
    const ls = selectedLayers().filter(l => !l.locked);
    if (!ls.length || !canChange()) return;
    for (const l of ls) moveLayer(l, dx, dy);
    change({ panels: false });
  },
  // ---- text and pictures ----
  addText(p) {
    const l = createTextLayer();
    l.text = 'Text';
    l.name = 'Text';
    l.font = app.font;
    l.textColor = app.colour;
    l.x = Math.round(p.x); l.y = Math.round(p.y);
    regenerateText(l);
    app.doc.layers.push(l);
    landed([l]);
    app.tool = 'select';
    app.sel = l.id;
    toolChanged();
    ensureDocFonts();
    change({ now: true });
    // type straight away — once this press is over, or the sheet takes the focus back
    setTimeout(() => ui.focusField('f-text'), 0);
  },
  // the selected shape, turned round its middle to stand at deg
  turnTo(deg) {
    const l = actions.selected();
    if (!Number.isFinite(deg)) return;
    if (selectedLayers().length > 1) tools.turnManyTo(deg);
    else if (l && l.type === 'fill' && !l.pattern) tools.turnTo(l, deg);
    else return;
    if (l && l.repeat) ui.slid({ 'f-rep-angle': l.repeat.angle });
    change({ panels: false });
  },
  setInPlace(on) { app.inPlace = on; ui.refresh(); },
  manyTurn: () => (tools ? tools.manyTurnNow() : null),
  // one setting of the selected layer (or of each selected); text settings redraw the text
  fillsPanel: (l) => fillsPanel(app.doc.regionMap, l),
  // The line round each selected shape. part: on | width | color | corner
  // Crystal or Sparkle over the whole sticker. part: kind, soft, level, and Sparkle's amount, size, strength, bright
  setCover(part, value) {
    const d = app.doc;
    if (!d.clear) return;
    const c = d.cover ||= cleanCover({ kind: 'off' });
    if (part === 'kind' && value === 'sparkle') c.sparkle = { ...(liverySparkle(d) || SPARKLE) };
    if (part === 'kind' || part === 'soft' || part === 'level') c[part] = value;
    else { if (!c.sparkle) return; c.sparkle[part] = value; oneSparkle(d, c.sparkle); }
    d.cover = cleanCover(c);
    change(part === 'kind' || part === 'soft' ? { now: true } : { panels: false });
  },
  // the border round the sticker. part: on, width, color, sharp, fill, gap, and second-on, second-width, second-color
  setBorder(part, value) {
    if (!app.doc.clear) return;
    const b = app.doc.border ||= newBorder(), [, two, key] = /^(second-)?(.+)$/.exec(part);
    (two ? b.second : b)[key] = value;
    app.doc.border = cleanBorder(b);
    change(typeof value === 'boolean' ? { now: true } : { panels: false });
  },
  setOutline(part, value) {
    const ls = selectedLayers().filter(canOutline);
    if (!ls.length) return;
    for (const l of ls) {
      if (part === 'on') { l.outlineWidth = value ? 8 : 0; l.outlineColor ||= parseInt((l.color || '#000000').slice(3, 5), 16) > 150 ? '#101114' : '#ffffff'; } // one that shows on the shape
      else if (part === 'width') { if (hasOutline(l)) l.outlineWidth = Math.max(1, Math.min(OUTLINE_MAX, value)); }
      else if (part === 'color') l.outlineColor = value;
      else l.outlineCorner = value;
    }
    change(part === 'on' || part === 'corner' ? { now: true } : { panels: false });
  },
  setProp(key, value) {
    if (!actions.selected()) return;
    for (const l of selectedLayers()) {
      const hold = key === 'rotation' ? holdLine(l) : null; // its copies turn, their line stays
      if (key.startsWith('fx.')) l.fx = { ...(l.fx || {}), [key.slice(3)]: value };
      else l[key] = value;
      if (hold) { hold(); if (l.repeat) ui.slid({ 'f-rep-angle': l.repeat.angle }); }
      if (l.type === 'text' && TEXT_KEYS.has(key)) {
        if (key === 'text') l.name = String(value).split('\n')[0].trim().slice(0, 24) || 'Text';
        regenerateText(l);
        if (key === 'fontWeight' || key === 'italic') ensureDocFonts(); // that face of the font may still have to be fetched
      } else if (l.type === 'image' && key === 'curve') bendPicture(l, true);
    }
    change({ panels: false });
  },
  // The weights a font can be drawn in, for the Weight list: [] while that is
  // not known yet (the panel is drawn again when it is) or when there is only one.
  fontWeights(family) {
    if (TEXT_FONTS.includes(family)) return [400, 700]; // the computer's own fonts: the browser makes the bold
    if (!isWebFont(family)) return [];                  // an uploaded file is one weight
    if (fontFaces[family]) return fontFaces[family].weights.length > 1 ? fontFaces[family].weights : [];
    findFaces(family).then((info) => { const l = actions.selected(); if (info && info.weights.length > 1 && l && l.type === 'text' && l.font === family) ui.refresh(); });
    return [];
  },
  setFont(name) {
    if (name === '__upload') { $('file-font').click(); ui.refresh(); return; }
    if (name === '__google') { ui.refresh(); return actions.addGoogleFont(); }
    const l = actions.selected();
    app.font = name;
    if (!l || l.type !== 'text') return;
    l.font = name;
    l.fontWeight = null; // the new font as it comes; its own weights are offered once they are known
    regenerateText(l);
    ensureDocFonts(); // a Google font arrives a moment later and the text is redrawn in it
    change({ now: true });
  },
  // any font on Google Fonts, by its name
  async addGoogleFont() {
    const typed = await ui.askText({ title: 'Add a Google font', label: 'Font name', value: '', ok: 'Add' });
    if (!typed) return;
    const clean = typed.trim().replace(/\s+/g, ' ');
    ui.tip(`Looking for ${clean}…`);
    // Google's names are case-sensitive: try it as typed, then with each word capitalised
    let name = null;
    for (const cand of new Set([clean, clean.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase())])) {
      if (await loadWebFont(cand)) { name = cand; break; }
    }
    if (!name) { ui.say(`No Google font called "${clean}" was found. Check the spelling and capitals.`, true); return; }
    const d = app.doc;
    d.googleFonts = [...new Set([...(d.googleFonts || []), name])];
    actions.setFont(name);
    if (!actions.selected()) change();
    ui.refresh();
    ui.say(`${name} added`);
  },
  async uploadFont(file) {
    if (file.size > 4 * 1024 * 1024) { ui.say('That font file is over 4 MB', true); return; }
    const name = file.name.replace(/\.[^.]+$/, '').replace(/[^\w \-]+/g, ' ').trim() || 'custom font';
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const data = btoa(bin);
      await registerCustomFont(name, data);
      const d = app.doc;
      d.customFonts = (d.customFonts || []).filter(f => f.name !== name); // a re-upload replaces
      d.customFonts.push({ name, data });
      actions.setFont(name);
      if (!actions.selected()) change();
      ui.say(`${name} added. It is saved with this livery.`);
    } catch {
      ui.say('That file is not a usable font', true);
    }
  },
  pickImage: () => $('file-image').click(),
  // at: where on the sheet its centre goes (the middle of the view if not given)
  async addImageFile(file, at) {
    try {
      const src = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
      });
      await actions.addImage(src, file.name.replace(/\.[^.]+$/, ''), at);
    } catch {
      ui.say('Could not read that picture', true);
    }
  },
  // keep: remember it in the library (not for the built-in graphics, which are there already)
  async addImage(src, name, at, keep = true, fit = false) { // fit: brought down to the pitboard or name plate picked, to show whole on it
    let img = await loadImage(src);
    // A picture bigger than the sheet is brought down to it: it is never shown
    // larger on the car, and kept at full size it filled memory, the saved
    // livery, every undo step and the library (a 4000px logo is 64 MB decoded)
    // An SVG is made a picture of that size too, however small it says it is, so it is
    // sharp in any colour and at any size. One that gives no size comes in like a big picture
    const drawing = /^data:image\/svg/i.test(src) ? await svgSize(src, img) : null;
    const own = drawing || { w: img.width, h: img.height }, k = SIZE / Math.max(own.w, own.h);
    if (k < 1 || drawing) try {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(own.w * k)); c.height = Math.max(1, Math.round(own.h * k));
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      src = /^data:image\/jpeg/i.test(src) ? c.toDataURL('image/jpeg', 0.92) : c.toDataURL('image/png'); // a photo stays a JPEG: as a PNG it would be several times the size
      img = await loadImage(src);
    } catch { /* one that cannot be read back (from another site) is kept as it is */ }
    const l = createImageLayer(img, src, name || 'Picture');
    if (drawing && drawing.said && k > 1) l.scale = Math.min(l.scale, own.w / img.width); // the size it says it is
    if (app.zonesAsk && img.width === SIZE && img.height === SIZE) l.scale = 1; // a sheet (someone's exclusion zones): over the whole sheet, to trace or make a zone from
    if (fit && app.board) l.scale = Math.min(l.scale, app.board.p.w / img.width, app.board.p.h / img.height);
    const sum = keep && textSum(src);
    if (keep && !library.logos.some(x => x.sum === sum)) keepInLibrary('logos', { id: 'g' + newId(), name: name || 'Picture', thumb: await thumbOf(src), sum }, { src });
    const mid = at || screenToDoc(cv.clientWidth / 2, cv.clientHeight / 2);
    l.x = Math.round(Math.max(0, Math.min(SIZE, mid.x)));
    l.y = Math.round(Math.max(0, Math.min(SIZE, mid.y)));
    app.doc.layers.push(l);
    landed([l]);
    actions.setTool('select');
    app.sel = l.id;
    change({ now: true });
  },

  // A whole livery as one .overspray file: the same data the browser saves
  // (serializeDoc), so the template, pictures and custom fonts are inside it
  // and it opens on another computer or on the website as it was.
  exportLivery() {
    download(new Blob([JSON.stringify(serializeDoc(app.doc))], { type: 'application/json' }), safeName() + '.overspray');
    ui.say(`Downloaded ${safeName()}.overspray`);
  },
  pickLivery: () => $('file-livery').click(),
  notesSeen() {
    $('btn-news').hidden = true;
    try { localStorage.setItem(NOTES_KEY, self.VERSION); } catch { /* asked again next visit */ }
  },
  // The whole library as one file: every picture, shape, set, sticker and palette, to
  // keep somewhere safe or bring into another browser (File › Import › Overspray library)
  async exportLibrary() {
    const bodies = {};
    for (const it of [...library.logos, ...library.sets, ...library.stickers]) bodies[it.id] = await libBody(it);
    const file = libraryFile(library, bodies), d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    download(new Blob([JSON.stringify(file)], { type: 'application/json' }), `overspray-library-${day}.json`);
    const lost = library.logos.length + library.sets.length + library.stickers.length - file.logos.length - file.sets.length - file.stickers.length;
    ui.say(`Downloaded overspray-library-${day}.json` + (lost ? `. ${lost === 1 ? 'One item was' : lost + ' items were'} left out: ${lost === 1 ? 'its' : 'their'} data could not be read` : ''), !!lost);
  },
  pickLibraryFile: () => $('file-library').click(),
  // A library file into this browser's library: only what is not here yet is added
  async loadLibraryFile(file) {
    if (libStuck) { ui.say('The library cannot be added to this visit. Reload to try again', true); return; }
    let got = null;
    try { got = readLibraryFile(JSON.parse(await file.text()), SHAPES); } catch { /* not JSON */ }
    if (!got) { ui.say('That is not an Overspray library file', true); return; }
    got.palettes = readPalettes(got.palettes);
    for (const sh of got.shapes) if (sh.credits) sh.credits = cleanCredits(sh.credits);
    const made = {};
    for (const p of got.logos) made[p.id] = { thumb: await thumbOf(p.src), sum: textSum(p.src) };
    const was = { logos: library.logos.length, shapes: library.shapes.length + library.sets.length, stickers: library.stickers.length, palettes: library.palettes.length };
    try { await persist.addToLibrary((now) => moveIn(got, readLibrary(now), made)); } catch { libFull(); return; }
    library = readLibrary(await persist.loadLibraryIndex());
    if (libTalk) libTalk.postMessage('saved');
    ui.refresh();
    const n = (k, one, many) => (k ? [`${k} ${k === 1 ? one : many}`] : []);
    const added = [...n(library.logos.length - was.logos, 'picture', 'pictures'), ...n(library.shapes.length + library.sets.length - was.shapes, 'shape', 'shapes'), ...n(library.stickers.length - was.stickers, 'sticker', 'stickers'), ...n(library.palettes.length - was.palettes, 'palette', 'palettes')];
    (added.length ? ui.say : ui.tip)(added.length ? `Added ${added.length > 1 ? added.slice(0, -1).join(', ') + ' and ' + added.at(-1) : added[0]} to the library` : 'Everything in that file is already in the library');
  },
  async openLiveryFile(file) {
    let data;
    try {
      if (file.size > LIVERY_FILE_MAX) throw new Error('too big');
      data = JSON.parse(await file.text());
    } catch { data = null; }
    const format = data && typeof data.format === 'string' ? data.format : '';
    if (format !== 'overspray/1') {
      ui.say(/^overspray\/\d+$/.test(format) ? 'This livery is from a newer Overspray: reload the page to update, then open it again' : 'That is not an Overspray livery file', true);
      return;
    }
    try {
      const doc = await deserializeDoc(data);
      // the livery on screen is kept already (setDoc saves its last edit first)
      const kept = app.projectId ? ` · The one before is in File › Open › From this browser… as ${app.doc.name}` : '';
      // always a new project: opening a file never writes over one already here
      await setDoc(doc, freshId());
      await runSave();
      ui.refreshChrome();
      const lost = missingNote(doc);
      ui.say(`Opened ${doc.name}${kept}` + (lost ? ` · ${lost}` : ''), !!lost);
      checkShared();
    } catch {
      ui.say('Could not open that livery file', true);
    }
  },

  // A finished paint (a TGA from the iRacing folder, or a PNG/JPG) as a
  // picture layer stretched over the whole sheet, at the bottom so new layers
  // and the template lines go over it. Not kept in the library: it is big.
  // kind: 'layered' | 'flat', or either
  pickPaint(kind) {
    const layered = '.psd,.xcf', flat = '.tga,image/png,image/jpeg';
    $('file-paint').accept = kind === 'layered' ? layered : kind === 'flat' ? flat : `${flat},${layered}`;
    $('file-paint').click();
  },
  async importPaint(file) {
    if (/\.(psd|xcf)$/i.test(file.name)) return actions.importPsd(file);
    ui.tip('Reading paint…');
    try {
      let src;
      if (/\.tga$/i.test(file.name)) {
        const { w, h, rgba } = decodeTGA(await file.arrayBuffer(), { opaque: true });
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
        src = c.toDataURL('image/png');
      } else {
        src = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result);
          r.onerror = () => reject(r.error);
          r.readAsDataURL(file);
        });
      }
      let img = await loadImage(src);
      if (Math.max(img.width, img.height) > SIZE) { // a 4096 paint would be 64 MB decoded; the sheet shows 2048
        const c = document.createElement('canvas');
        c.width = c.height = SIZE;
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, SIZE, SIZE);
        src = c.toDataURL('image/png');
        img = await loadImage(src);
      }
      const l = createImageLayer(img, src, file.name.replace(/\.[^.]+$/, ''));
      l.scale = SIZE / img.width;
      l.scaleY = img.width === img.height ? null : SIZE / img.height;
      app.doc.layers.unshift(l);
      const kept = keepColours([{ name: l.name, src: img, scale: l.scale, scaleY: l.scaleY }]);
      if (app.mode !== 'paint') actions.setMode('paint');
      actions.setTool('select');
      app.sel = l.id;
      change({ now: true });
      ui.say((img.width === SIZE && img.height === SIZE ? 'Paint added as the bottom layer' : `Paint added as the bottom layer, stretched from ${img.width}x${img.height} to fit the sheet`) + (kept ? `, ${kept} colours saved to the colour list` : '') + (app.doc.template ? '' : ". Open the car's blank template too for panel lines"));
      // asked (one of the few popups): each flat colour as a shape, so finishes can go by colour
      if (!await ui.ask({ title: 'Split the paint into colours?', body: 'Each flat colour becomes a shape, so finishes can be set by colour. Fine detail and fades come out rougher. Make shapes in Properties does this later too.', ok: 'Split colours', cancel: 'Keep as one picture' })) return;
      if (!app.doc.layers.includes(l)) return;
      // Make shapes leaves the background out (right for a logo); on a paint it is the base coat, so the base coat takes it
      const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const corners = [[0, 0], [img.width - 1, 0], [0, img.height - 1], [img.width - 1, img.height - 1]].map(([x, y]) => { g.clearRect(0, 0, 1, 1); g.drawImage(img, x, y, 1, 1, 0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)]; });
      const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 24);
      const bg = corners.find(c => corners.filter(o => near(c, o)).length >= 3);
      if (bg) { app.doc.baseColor = '#' + bg.map(v => v.toString(16).padStart(2, '0')).join(''); app.doc.baseRef = null; }
      app.sel = l.id; app.sels = [];
      actions.makeShapes();
    } catch (err) {
      ui.say('Could not read that paint: ' + (err.message || 'unknown error'), true);
    }
  },

  // A livery PSD or GIMP file as its layers (see psdToLayers), at the bottom like a flat
  // paint. With no template yet, a PSD made from a kit is the template too.
  async importPsd(file) {
    const d = app.doc;
    ui.tip('Reading layers…');
    try {
      const { layers, lost, kit, spec, pit, flat } = await (/\.xcf$/i.test(file.name) ? xcfToLayers : psdToLayers)(await file.arrayBuffer());
      if (!d.template && kit) await actions.loadTemplateFile(file);
      if (!layers.length) { ui.say('No layers to bring in from that file', true); return; }
      const made = [], became = new Map(), groups = new Map(); // PSD group → its layers
      for (const e of layers) {
        const src = e.canvas.toDataURL('image/png');
        const l = createImageLayer(await loadImage(src), src, e.name);
        Object.assign(l, { x: e.x, y: e.y, scale: e.scale, scaleY: e.scaleY, opacity: e.opacity, blend: e.blend, visible: e.visible });
        if (e.group) groups.set(e.group, [...(groups.get(e.group) || []), l]);
        if (e.clip) l.clipTo = became.get(e.clip).id;
        became.set(e, l);
        made.push(l);
      }
      for (const [{ name, blend, opacity, mask }, ls] of groups) {
        const id = 'g' + newId(), g = { id, name, collapsed: true, ...copyLook({ blend, opacity }) };
        if (mask) { const src = mask.toDataURL('image/png'); g.mask = { img: await loadImage(src), src, m: [1, 0, 0, 1, 0, 0] }; }
        if (ls.length < 2 && !hasLook(g)) continue; // a group of one is just the layer
        d.groups = [...(d.groups || []), g];
        for (const l of ls) l.groupId = id;
      }
      d.layers.unshift(...made);
      let boxes = 0; // the pit box squares take the file's own colours
      for (const p of d.swatches || []) {
        const c = !p.points && pit(p.x + p.w / 2, p.y + p.h / 2);
        if (c && c !== p.color) { p.color = c; p.ref = null; boxes++; }
      }
      // blended layers (shading), glows and shadows are not colours of the livery
      const kept = keepColours(layers.filter(e => e.visible && !e.blend && !e.under && !(e.group && e.group.blend && e.group.blend !== 'normal')).map(e => { // (of a clipped one, what shows)
        const src = e.seen || e.canvas, k = e.canvas.width / src.width;
        return { name: e.name, src, scale: e.scale * k, scaleY: e.scaleY && e.scaleY * k };
      }));
      const areas = spec ? specToAreas(spec) : 0;
      if (app.mode !== 'paint') actions.setMode('paint');
      actions.setTool('select');
      app.sel = made[made.length - 1].id;
      change({ now: true });
      const { list } = lost, ids = new Set(made.map(l => l.id)), name = file.name.replace(/\.[^.]+$/, '');
      ui.note(importSaid(made.length, { kept, areas, boxes, lost }), list.length ? [['Show differences', async () => {
        if (await ui.importDiffs(list, !!flat)) await actions.importFlat(flat, ids, name);
      }]] : []);
    } catch (err) {
      ui.say('Could not read the layers in that file: ' + (err.message || 'unknown error'), true);
    }
  },
  // the file's own finished picture, in place of the layers that came from it (ids)
  async importFlat(flat, ids, name) {
    if (!app.doc.layers.some(l => ids.has(l.id))) { ui.tip('Those layers are not in this livery any more'); return; }
    let c = flat;
    if (Math.max(c.width, c.height) > SIZE) {
      c = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(flat, 0, 0, SIZE, SIZE);
    }
    const src = c.toDataURL('image/png'), l = createImageLayer(await loadImage(src), src, name), d = app.doc;
    l.scale = SIZE / c.width;
    l.scaleY = c.width === c.height ? null : SIZE / c.height;
    const at = d.layers.findIndex(x => ids.has(x.id));
    if (at === -1) return; // another livery was opened meanwhile
    d.layers.splice(at, 0, l);
    d.layers = d.layers.filter(x => !ids.has(x.id));
    d.groups = (d.groups || []).filter(g => d.layers.some(x => x.groupId === g.id));
    app.sel = l.id; app.sels = [];
    change({ now: true });
    ui.say(`${name} is in as one flat layer`);
  },

  // ---- the library ----
  // Kept in this browser, across liveries: pictures you have brought in, and
  // shapes you have saved. The built-in graphics come with the app.
  async openLibrary() {
    const pick = await ui.library(library, {
      kits: await logoKits(),
      kitFont: (k) => loadWebFont(k.font, k.weight || null, !!k.italic),
      remove(kind, id) {
        library[kind] = library[kind].filter(x => x.id !== id);
        saveLibrary().then(() => { if (kind !== 'shapes') persist.dropLibraryItem(id).catch(() => {}); }); // the list first: never listed with nothing behind it
      },
      search: searchIcons, fetchIcon: iconShape,
      flags: { list: loadFlags, find: findFlags, picture: flagPicture },
      patternPicture: (id) => patternPicture(id, app.colour),
      specOnly: app.mode === 'finish', // what is picked only changes the shine
      stickers: !app.stickerPage, openMaker: actions.openMaker, pickStickerFile: actions.pickStickerFile, noCar: app.stickerPage,
      shapesOnly: !!app.workshop, // drawing a shape: only shapes can become part of it
    });
    if (!pick) return;
    if (pick.kind === 'pattern') return actions.startPattern(pick.item.id);
    if (pick.kind === 'draw') return startShape();
    if (pick.kind === 'file') return actions.pickImage();
    if (pick.kind === 'shapefile') return $('file-shape').click();
    if (pick.kind === 'logos') {
      const body = await libBody(pick.item);
      if (!body?.src) { ui.say('That picture is missing from the library', true); return; }
      return actions.addImage(body.src, pick.item.name, undefined, false);
    }
    if (pick.kind === 'flag') return actions.addImage(pick.item.src, pick.item.name, undefined, false, true); // not kept in Your pictures: it is always in the Flags tab
    if (pick.kind === 'stickers') return actions.addSticker(pick.item);
    if (pick.kind === 'shapes') return actions.addShape(pick.item);
    if (pick.kind === 'sets') return actions.addSet(pick.item);
    if (pick.kind === 'kit') return actions.addKit(pick);
    if (pick.kind === 'icon') return actions.addShape(keepShape(pick.item));
  },
  // a shape from an SVG file: kept in the library, and put on the sheet
  async addShapeFile(file) {
    try {
      const made = svgToShape(await file.text());
      actions.addShape(keepShape({ name: file.name.replace(/\.[^.]+$/, '') || 'Shape', shape: 'path', ...made }));
    } catch (err) {
      ui.say(err.message || 'That file could not be read as a shape', true);
    }
  },
  // who is to be credited for what is in the livery: icons from the open sets, wherever they ended up
  credits() {
    return creditsOf(app.doc.layers);
  },
  // Several layers kept in the library as one thing. They are kept as a
  // livery keeps them (see serializeDoc), with a small picture to show in the
  // library, and without what belongs to the place they were made: their
  // trim, their Mirrored switch, and which saved colour they followed.
  async saveSet() {
    const ls = selectedLayers();
    if (ls.length < 2) return;
    const g = ls[0].groupId && ls.every(l => l.groupId === ls[0].groupId) ? (app.doc.groups || []).find(x => x.id === ls[0].groupId) : null;
    const name = await ui.askText({ title: 'Save to the library', label: 'Name', value: g && g.name !== 'Group' ? g.name : ls[0].name, ok: 'Save' });
    if (!name) return;
    const cs = ls.flatMap(l => layerCorners(l)), xs = cs.map(q => q.x), ys = cs.map(q => q.y);
    const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(1, Math.max(...xs) - x), h = Math.max(1, Math.max(...ys) - y);
    const layers = serializeDoc({ ...app.doc, layers: ls }).layers.map(l => ({ ...l, clip: undefined, clipAt: undefined, mirrored: false, colorRef: null, groupId: null }));
    const look = g && ls.length === app.doc.layers.filter(l => l.groupId === g.id).length && hasLook(g) ? serializeDoc({ ...app.doc, layers: [], groups: [g] }).groups[0] : null; // the whole group: its look is kept too
    // its picture: the layers alone, as they are painted, at library size
    const sheet = paintLayers(ends(withTints(starts({ ...app.doc, layers: ls }, app.doc.layers))).layers, { linearEdges: true });
    const k = 160 / Math.max(w, h), t = document.createElement('canvas');
    t.width = Math.max(1, Math.round(w * k)); t.height = Math.max(1, Math.round(h * k));
    const tg = t.getContext('2d'); tg.imageSmoothingQuality = 'high'; tg.drawImage(sheet, x, y, w, h, 0, 0, t.width, t.height);
    await keepInLibrary('sets', { id: 't' + newId(), name, x, y, w, h, thumb: t.toDataURL('image/png') }, { layers, ...(look ? { look } : {}) });
    ui.say(`${name} saved to the library, under Your shapes`);
  },
  // …and put on the sheet again: in the middle of the view, as a group of its own
  async addSet(item) {
    let made, look = {};
    try {
      const body = await libBody(item), { layers, groups } = await deserializeDoc({ format: 'overspray/1', layers: (body?.layers || []).map(l => (body.look ? { ...l, groupId: body.look.id } : l)), groups: body?.look ? [body.look] : [] });
      made = layers; look = groups[0] || {};
    } catch { made = []; }
    if (!made.length) { ui.say('That library item could not be read', true); return; }
    const mid = screenToDoc(cv.clientWidth / 2, cv.clientHeight / 2), dx = Math.round(mid.x - (item.x + item.w / 2)), dy = Math.round(mid.y - (item.y + item.h / 2));
    const gid = 'g' + newId();
    const was = made.map(l => l.id);
    for (const l of made) { offBoard(l); l.id = newId(); l.groupId = gid; moveLayer(l, dx, dy); }
    reclip(made, was);
    app.doc.groups = [...(app.doc.groups || []), { id: gid, name: item.name, collapsed: true, ...copyLook(look, [1, 0, 0, 1, dx, dy]) }];
    app.doc.layers.push(...made);
    landed(made);
    ensureDocFonts();
    actions.setTool('select');
    app.sel = made[made.length - 1].id; app.sels = made.length > 1 ? made.map(l => l.id) : [];
    change({ now: true });
  },
  // a logo kit, in the colours and with the words picked: one layer per part and word, as a group in the middle of the view
  async addKit({ item: k, texts, colours }) {
    if (k.words.length && !await loadWebFont(k.font, k.weight || null, !!k.italic)) ui.say(`${k.font} could not be loaded, so the words may sit a little off. Check your connection.`, true);
    const g = document.createElement('canvas').getContext('2d');
    const measure = (text, size) => { g.font = textFont({ font: k.font, fontWeight: k.weight, italic: k.italic }, size); return g.measureText(text).width; };
    let made;
    try {
      made = await Promise.all(kitLayers(k, { texts, colours }, screenToDoc(cv.clientWidth / 2, cv.clientHeight / 2), measure).map(async (s) => {
        if (s.kind === 'word') {
          const l = Object.assign(createTextLayer(), { name: s.name, text: s.text, font: k.font, fontWeight: k.weight || null, italic: !!k.italic, fontSize: s.size, textColor: s.colour, x: s.x, y: s.y });
          regenerateText(l);
          return l;
        }
        if (s.kind === 'shape') { const l = createFillLayer(s.colour); l.name = s.name; l.shape = 'path'; setShape(l, s.pts); return l; }
        // kept in the livery as the picture itself, so it opens without the kit's files
        const blob = await (await fetch(`logos/${k.id}/${s.file}`)).blob();
        const src = await new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = () => fail(r.error); r.readAsDataURL(blob); });
        return Object.assign(createImageLayer(await loadImage(src), src, s.name), { color: s.colour, x: s.x, y: s.y, scale: 1 });
      }));
    } catch { ui.say(`The ${k.name} logo could not be loaded. Check your connection.`, true); return; }
    if (k.locked) for (const l of made) l.keepColour = true;
    const d = app.doc, gid = 'g' + newId();
    if (k.words.length && !GOOGLE_FONTS.includes(k.font)) d.googleFonts = [...new Set([...(d.googleFonts || []), k.font])];
    if (made.length > 1) {
      for (const l of made) l.groupId = gid;
      d.groups = [...(d.groups || []), { id: gid, name: k.name + ' logo', collapsed: true }];
    }
    d.layers.push(...made);
    landed(made);
    ensureDocFonts();
    actions.setTool('select');
    app.sel = made[made.length - 1].id; app.sels = made.map(l => l.id);
    change({ now: true });
  },
  saveShape() {
    if (selectedLayers().length > 1) return actions.saveSet();
    const l = actions.selected();
    if (!l || l.type !== 'fill' || l.pattern) return;
    const item = { id: 's' + newId(), name: l.name, shape: l.shape, w: l.rw, h: l.rh };
    if (l.credits && l.credits.length) item.credits = l.credits; // made from an icon: the credit goes with it
    if (isShape(l)) item.pts = moved(l.pts, -l.rx, -l.ry); // from its own corner, so it can be put anywhere
    library.shapes.unshift(item);
    saveLibrary();
    ui.say(`${l.name} saved to the library`);
  },
  addShape(item) {
    const l = createFillLayer(app.colour), mid = screenToDoc(cv.clientWidth / 2, cv.clientHeight / 2);
    const x = Math.round(mid.x - item.w / 2), y = Math.round(mid.y - item.h / 2);
    l.name = item.name;
    l.shape = item.shape;
    if (item.credits && item.credits.length) l.credits = item.credits;
    if (item.pts) setShape(l, moved(item.pts, x, y));
    else { l.rx = x; l.ry = y; l.rw = item.w; l.rh = item.h; }
    app.doc.layers.push(l);
    landed([l]);
    actions.setTool('select');
    app.sel = l.id;
    change({ now: true });
  },

  // ---- colour ----
  // what the colour controls are showing: the selection's colour, else the
  // colour the next shape will get
  selCorner,
  swatchAt,
  currentColour() {
    const l = actions.selected();
    if (app.sel === 'base') return app.doc.baseColor;
    if (swatchAt(app.sel)) return swatchAt(app.sel).color;
    if (l && l.type === 'text') return l.textColor || app.colour;
    return l && (l.type === 'fill' || l.type === 'image') && l.color ? l.color : app.colour;
  },
  // Sets the selection's colour (base coat or a fill) and the colour for new
  // shapes. ref: the saved colour it now follows, or null for a one-off.
  // typed: it came from a control the user is still holding, so panels stay.
  applyColour(hex, { ref = null, typed = false } = {}) {
    if (!swatchAt(app.sel)) app.colour = hex; // an extra's colour is not the next shape's: a logo on the pitboard would vanish into it
    let painted = 0, kept = 0;
    if (app.sel === 'base') { app.doc.baseColor = hex; app.doc.baseRef = ref; painted = 1; }
    else if (swatchAt(app.sel)) { Object.assign(swatchAt(app.sel), { color: hex, ref }); delete swatchAt(app.sel).clear; delete swatchAt(app.sel).hole; painted = 1; } // a colour picked: the background is back
    else for (const l of selectedLayers()) { // every selected shape and text takes it
      if (l.keepColour) kept++;
      else if (l.type === 'fill') { l.color = hex; l.colorRef = ref; keepFadeOut(l); painted++; }
      else if (l.type === 'text') { l.textColor = hex; l.colorRef = ref; regenerateText(l); painted++; }
      else if (l.type === 'image') { l.color = hex; l.colorRef = ref; painted++; } // the whole picture, one colour
    }
    if (kept) ui.tip(KEEPS);
    if (!painted && !(kept && ref)) { if (!typed) ui.refresh(); return; } // nothing to paint: just the next shape's colour
    change({ panels: !typed });
  },
  setColour: (hex) => actions.applyColour(hex, { typed: true }),
  // A flat-colour picture (a logo, say) becomes shapes: one for each colour in
  // it, in a group where the picture was. The picture's background is left out.
  makeShapes() {
    const l = actions.selected();
    if (!l || (l.type !== 'image' && l.type !== 'text') || !l.img || !canChange()) return; // text is a picture of its letters
    if (l.keepColour) { ui.tip(KEEPS); return; } // shapes take any colour
    const iw = l.img.naturalWidth || l.img.width, ih = l.img.naturalHeight || l.img.height;
    const k = Math.min(1, TRACE_PX / Math.max(iw, ih)), w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(l.img, 0, 0, w, h);
    let found;
    try { found = traceImage(g.getImageData(0, 0, w, h).data, w, h); } catch { ui.say('That picture cannot be read. Bring it in again as a file from your computer.', true); return; }
    if (!found.length) { ui.tip('No flat colours found in that picture, so there are no shapes to make'); return; }
    // from the picture's own pixels to where it lies on the sheet
    const m = layerMatrix(l), r = (v) => Math.round(v * 100) / 100;
    const at = (q) => { const p = m.transformPoint(new DOMPoint(q.x / k - iw / 2, q.y / k - ih / 2)); return { x: r(p.x), y: r(p.y) }; };
    const gid = 'g' + newId();
    const made = found.map(({ color, pts }, i) => {
      const s = createFillLayer(l.color || color || app.colour); // a mask's cut-out has no colour of its own: it takes the current one
      s.name = found.length > 1 ? `${l.name} ${i + 1}` : l.name;
      s.shape = 'path'; s.opacity = l.opacity;
      setShape(s, shapeMapped(pts, at));
      if (l.clip) { s.clip = structuredClone(l.clip); s.clipAt = l.clipAt ? structuredClone(l.clipAt) : null; } // it stays trimmed to the same panels
      s.mirrored = !!l.mirrored;
      if (found.length > 1) s.groupId = gid;
      return s;
    });
    if (found.length > 1) app.doc.groups = [...(app.doc.groups || []), { id: gid, name: l.name, collapsed: true }];
    app.doc.layers.splice(app.doc.layers.indexOf(l), 1, ...made);
    app.sel = made[made.length - 1].id; app.sels = made.length > 1 ? made.map(s => s.id) : [];
    change({ now: true });
    ui.say(made.length > 1 ? `${made.length} shapes made, one for each colour, in a group` : 'Made into a shape');
  },
  // Leave parts of a picture out (a flag's background, say). It stays one
  // picture, and keeps the whole one so any part can come back.
  async partsOff() {
    const l = actions.selected();
    if (!l || l.type !== 'image' || l.specSrc || !canChange()) return;
    const whole = l.whole || l.src;
    let px, parts, c, g;
    try {
      const img = await loadImage(whole);
      c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      px = g.getImageData(0, 0, c.width, c.height).data;
      parts = findParts(px, c.width, c.height);
    } catch { ui.say('That picture cannot be read. Bring it in again as a file from your computer.', true); return; }
    if (!parts.list.length) { ui.tip('No flat colours found in that picture, so it has no parts to turn off'); return; }
    const off = await ui.pictureParts(px, parts, new Set((l.whole && l.off || []).map((i) => parts.one[i]).filter((p) => p >= 0)));
    if (!off || !app.doc.layers.includes(l)) return;
    let src = whole;
    if (off.size) { g.putImageData(new ImageData(withoutParts(px, parts, off), c.width, c.height), 0, 0); src = c.toDataURL('image/png'); }
    l.img = await loadImage(src); l.src = src;
    l.flat = null; bendPicture(l); // the new picture, bent as the old one was
    l.whole = off.size ? whole : undefined;
    l.off = off.size ? [...off].map((p) => parts.list[p].seed) : undefined;
    change({ now: true });
  },
  // a coloured picture back to its own colours
  ownColours() {
    for (const l of selectedLayers()) if (l.type === 'image' && !l.keepColour) { l.color = undefined; l.colorRef = null; }
    change();
  },
  usePalette(id) {
    const c = app.doc.palette.find(x => x.id === id);
    if (c) actions.applyColour(c.color, { ref: id });
  },
  async saveColour() {
    const d = app.doc, color = actions.currentColour();
    const name = await ui.askText({ title: 'Save this colour', label: 'Name', value: ['Main', 'Accent', 'Trim', 'Detail'][d.palette.length] || 'Colour ' + (d.palette.length + 1), ok: 'Save' });
    if (!name) return;
    const entry = { id: 'c' + newId(), name, color };
    d.palette.push(entry);
    actions.applyColour(color, { ref: entry.id }); // what is selected now follows it
    if (!actions.selected() && !fixedSel()) change();
  },
  // Palettes: sets of colours kept in this browser, for any livery to use,
  // and as files to share or keep somewhere safe
  async openPalettes() {
    const pick = await ui.palettes(library.palettes);
    const p = pick && library.palettes[pick.i];
    if (!pick) return;
    if (pick.act === 'save') return actions.liveryColours({ save: true });
    if (pick.act === 'import') return actions.pickPalette();
    if (pick.act === 'use') return actions.usePaletteSet(p);
    if (pick.act === 'export') {
      download(new Blob([JSON.stringify({ overspray: 'palette', ...p }, null, 2)], { type: 'application/json' }), p.name.replace(/[^\w.-]+/g, '_') + '.palette.json');
      return;
    }
    if (pick.act === 'delete') { // confirmed in the list. The saved colours it added to this livery go too: what is in them keeps the colour
      const d = app.doc, ids = new Set(d.palette.filter(c => c.from === p.name).map(c => c.id));
      if (ids.size) {
        d.palette = d.palette.filter(c => !ids.has(c.id));
        for (const l of d.layers) if (ids.has(l.colorRef)) l.colorRef = null;
        if (ids.has(d.baseRef)) d.baseRef = null;
        change({ now: true });
      }
      library.palettes.splice(pick.i, 1);
      saveLibrary();
    }
    actions.openPalettes();
  },
  // a palette of the same name is replaced
  keepPalettes(list) {
    for (const p of list) library.palettes = [p, ...library.palettes.filter(x => x.name !== p.name)];
    saveLibrary();
  },
  // Livery colours: every colour it has (the base coat first, then the saved
  // ones, then the rest it uses), each named and changed in one place. A
  // change reaches everything in that colour, its finish and repeats too, and
  // each becomes a saved colour that what is in it follows. `save`: kept as a
  // palette as well.
  async liveryColours({ save = false } = {}) {
    const d = app.doc, rows = [];
    const add = (name, color, id) => { if (color && !rows.some(r => r.color === color)) rows.push({ name, color, id }); };
    const base = String(d.baseColor || '').toLowerCase();
    if (!d.clear) add(BASE_COAT, base, d.baseRef);
    for (const c of d.palette) add(c.name, c.color, c.id);
    for (const color of ui.usedColours(Infinity)) add('Colour ' + (rows.length + 1), color);
    const res = await ui.liveryColours(rows, save);
    if (!res) return;
    const saved = new Map(); // a colour as it was → its saved colour, as it is now
    res.colors.forEach((r, k) => {
      const was = rows[k];
      if (was.from) { d.palette.push({ id: 'c' + newId(), ...r, from: was.from }); return; } // imported just now: nothing is in it yet. from: deleting that palette takes it out again
      let c = d.palette.find(x => x.id === was.id) || d.palette.find(x => x.color === was.color);
      if (!c) { c = { id: 'c' + newId() }; d.palette.push(c); }
      Object.assign(c, r);
      saved.set(was.color, c);
    });
    const now = (hex) => (saved.get(String(hex || '').toLowerCase()) || {}).color || hex;
    for (const l of d.layers) {
      const c = !l.keepColour && saved.get(layerColour(l));
      if (c) {
        l.colorRef = c.id;
        if (l.type === 'text') { l.textColor = c.color; regenerateText(l); } else { l.color = c.color; if (l.type === 'fill') keepFadeOut(l); }
      }
      if (l.repeat && Array.isArray(l.repeat.colors)) l.repeat.colors = l.repeat.colors.map(now);
    }
    const b = saved.get(base);
    if (b && !d.clear) { d.baseColor = b.color; d.baseRef = b.id; }
    for (const r of d.finishRules || []) r.color = now(r.color);
    if (res.palettes.length) { actions.keepPalettes(res.palettes); for (const p of res.palettes) await paletteFonts(p); }
    change({ now: true });
    if (!save) return;
    // its fonts go with it: those added by name, the built-in Google ones its
    // text uses, and the uploaded ones
    const google = [...(d.googleFonts || []), ...d.layers.filter(l => l.type === 'text' && GOOGLE_FONTS.includes(l.font)).map(l => l.font)];
    actions.keepPalettes(readPalettes({ name: res.name, colors: res.colors, fonts: { google, custom: d.customFonts } }));
    ui.say(`Palette "${res.name}" saved. Any livery can use it from Palettes.`);
  },
  // its colours join this livery's saved colours (one already there is not
  // added twice), the one named Base coat goes on the base coat, and its fonts
  // join the livery's
  async usePaletteSet(p) {
    const d = app.doc;
    let added = 0, base = null;
    for (const c of p.colors) {
      let saved = d.palette.find(x => x.color === c.color);
      if (!saved) { saved = { id: 'c' + newId(), name: c.name, color: c.color, from: p.name }; d.palette.push(saved); added++; } // from: so deleting the palette takes it out again
      if (!d.clear && c.name.trim().toLowerCase() === BASE_COAT.toLowerCase()) base = saved;
    }
    if (base) { d.baseColor = base.color; d.baseRef = base.id; }
    const fonts = await paletteFonts(p);
    change({ now: true });
    (added || base || fonts ? ui.say : ui.tip)((added ? `${added} colour${added > 1 ? 's' : ''} from "${p.name}" added` : `This livery already has every colour in "${p.name}"`) + (base ? ', base coat set' : '') + (fonts ? `, ${fonts} font${fonts > 1 ? 's' : ''} added` : ''));
  },
  pickPalette: () => $('file-palette').click(),
  // for Livery colours: one picked and read, nothing kept yet. → its palettes, or null when cancelled
  readPaletteFile: () => new Promise((done) => {
    const i = Object.assign(document.createElement('input'), { type: 'file', accept: $('file-palette').accept });
    i.onchange = async () => done(i.files[0] ? await palettesIn(i.files[0]) : null);
    i.oncancel = () => done(null);
    i.click();
  }),
  async loadPaletteFile(file) {
    const list = await palettesIn(file);
    if (!list.length) { ui.say('No colours found in that file', true); return; }
    actions.keepPalettes(list);
    for (const p of list) await actions.usePaletteSet(p); // and straight onto this livery
  },
  async renameColour(id) {
    const c = app.doc.palette.find(x => x.id === id);
    const name = c && await ui.askText({ title: 'Rename this colour', label: 'Name', value: c.name, ok: 'Rename' });
    if (!name || !app.doc.palette.includes(c)) return;
    c.name = name;
    change({ now: true });
  },
  deleteColour(id) {
    const d = app.doc;
    d.palette = d.palette.filter(x => x.id !== id);
    for (const l of d.layers) if (l.colorRef === id) l.colorRef = null; // they keep the colour, just stop following
    if (d.baseRef === id) d.baseRef = null;
    for (const p of d.swatches) if (p.ref === id) p.ref = null;
    change({ now: true });
  },
  // live: still being chosen
  recolour(id, color, live) {
    const d = app.doc, c = d.palette.find(x => x.id === id);
    if (!c) return;
    c.color = color;
    for (const l of d.layers) { // everything following it changes with it
      if (l.colorRef !== id) continue;
      if (l.type === 'text') { l.textColor = color; regenerateText(l); } else { l.color = color; keepFadeOut(l); }
    }
    if (d.baseRef === id) d.baseColor = color;
    for (const p of d.swatches) if (p.ref === id) p.color = color;
    change(live ? { panels: false } : { now: true });
  },

  // the top bar's button: the other one of light and dark from what is showing now
  flipTheme() {
    const dark = app.theme === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : app.theme === 'dark';
    actions.setTheme(dark ? 'light' : 'dark');
  },
  setTheme(theme) {
    app.theme = theme;
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('next-theme', theme); } catch { /* fine */ }
    requestDraw(); // the outlines on the sheet are a lighter blue in dark
    ui.refreshChrome();
  },
  setAccent(accent) {
    app.accent = accent;
    document.documentElement.dataset.accent = accent; // its colours are in app.css
    try { localStorage.setItem('next-accent', accent); } catch { /* fine */ }
    tabIcon();
    ui.refreshChrome();
  },

  // add: Ctrl- or Shift-click — it joins the selection, or leaves it
  // Shift+click in the Layers list: everything from the row clicked last to
  // this one, both included, as a file list does it. The row clicked last
  // stays the end the next Shift+click measures from.
  selectRange(id) {
    const L = app.doc.layers.filter(l => !isArea(l)), to = L.findIndex(l => l.id === id);
    const from = L.findIndex(l => l.id === (anchor && L.some(l2 => l2.id === anchor) ? anchor : app.sel));
    if (to === -1 || from === -1) return actions.select(id);
    const kept = anchor && L.some(l => l.id === anchor) ? anchor : app.sel;
    actions.selectMany(L.slice(Math.min(from, to), Math.max(from, to) + 1).map(l => l.id));
    anchor = kept;
  },
  // alone: just this layer, though it is in a group (its own row in the
  // Layers list, or a double click on the sheet). Otherwise one of a group brings the rest.
  // false (not left out): the group's own row, so all of it
  select(id, add = false, alone) {
    if (app.picking) { app.picking = null; toolChanged(); } // another layer: done with that pattern's panels
    anchor = id;
    const real = id !== 'base' && app.doc.layers.some(l => l.id === id);
    if (id !== 'base' && !(id === 'border' && app.doc.clear) && !swatchAt(id) && !real) { app.sel = null; app.sels = []; }
    else if (add && real && app.sel && app.sel !== 'base') {
      const cur = new Set(selectedLayers().map(l => l.id)), had = cur.has(id);
      for (const m of (alone ? [id] : groupOf(id, alone === false))) had ? cur.delete(m) : cur.add(m);
      app.sels = app.doc.layers.filter(l => cur.has(l.id)).map(l => l.id);
      app.sel = had ? app.sels[app.sels.length - 1] || null : id;
      if (app.sels.length < 2) app.sels = [];
    } else {
      const g = real && !alone ? groupOf(id, alone === false) : [];
      app.sel = id;
      app.sels = g.length > 1 ? g : [];
    }
    atParts();
    requestDraw();
    ui.refresh();
  },
};

// ---------- pointer and keys ----------

let pan = null;
cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (app.workshop) return; // the shape's window holds its view still
  const r = cv.getBoundingClientRect();
  setZoom(app.view.zoom * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });
const local = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
cv.addEventListener('pointerdown', (e) => {
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); // keys go to the sheet now
  if (app.workshop && (e.button === 1 || spaceHeld)) { e.preventDefault(); return; } // no panning there either
  // moving the sheet: the middle button, Space held, or the Hand tool (which needs nothing held:
  // a laptop touchpad freezes the pointer while a key is down, so Space-drag cannot work on one)
  if (e.button === 1 || (e.button === 0 && (spaceHeld || app.tool === 'hand'))) {
    e.preventDefault();
    pan = { x: e.clientX, y: e.clientY };
    cv.setPointerCapture(e.pointerId);
    cv.classList.add('panning');
  } else if (e.button === 0) {
    cv.setPointerCapture(e.pointerId);
    (carGrad && carGrad.holds(local(e)) ? carGrad : onSheet()).down(e, local(e));
  }
});
cv.addEventListener('pointermove', (e) => {
  if (!pan) { onSheet().move(e, local(e)); return; }
  app.view.x += (e.clientX - pan.x) / app.view.zoom;
  app.view.y += (e.clientY - pan.y) / app.view.zoom;
  pan = { x: e.clientX, y: e.clientY };
  requestDraw();
});
const endPan = (e) => { if (!pan) onSheet().up(e, local(e)); pan = null; cv.classList.remove('panning'); };
cv.addEventListener('pointerup', endPan);
cv.addEventListener('pointercancel', endPan);
// right-click on a shape's point removes it; anywhere else the stage's menu opens
cv.addEventListener('contextmenu', (e) => {
  if (app.mode !== 'map' && tools.context(local(e))) { e.preventDefault(); e.stopPropagation(); }
});

// Shortcuts stay alive after a slider or colour box is used; only a box you
// type in swallows keys.
const typing = () => {
  const el = document.activeElement;
  if (!el) return false;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !['range', 'color', 'checkbox', 'radio', 'button', 'file'].includes(el.type);
};
window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey, k = (e.key || '').toLowerCase();
  // in a box you type in, only the keys that have nothing to do with typing work
  if ($('dlg').open || (typing() && !(mod && (k === 's' || k === 'm')))) return;
  // Tab: the pane away and back, unless the keyboard is being used to get about
  if (e.key === 'Tab' && !mod && !e.shiftKey && !e.altKey && !app.workshop && !(document.activeElement && document.activeElement.matches(':focus-visible'))) { e.preventDefault(); app.show.pane = !app.show.pane; ui.refresh(); saveView(); return; }
  if (e.code === 'Space') { spaceHeld = true; handCursor(); e.preventDefault(); return; }
  if (app.tool === 'hand' && k === 'escape') { actions.setTool('hand'); return; } // put down: back to the tool it came from
  if (!mod && carGrad && carGrad.key(e)) { e.preventDefault(); return; }
  if (!mod && onSheet().key(e)) { e.preventDefault(); return; }
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); redo(); return; }
  if (mod && k === 's') { e.preventDefault(); app.workshop ? endShape(true) : actions.save(); return; }
  if (!mod && !app.workshop && app.stickerPage && ['c', '1', '2', '3'].includes(k)) return; // no car
  if (!mod && k === 'c' && !app.workshop) { actions.toggleGuide(); return; } // in every mode: the map on the car
  if (!mod && !app.workshop && ['1', '2', '3'].includes(k)) { actions.toggleCarPart(['carColours', 'carLinks', 'carCentres'][k - 1]); return; } // the Map tab's Sim switches
  if (app.workshop && !mod && (k === 'f' || k === '+' || k === '=' || k === '-' || k === 'g' || k === 't' || k === 'h')) return; // its view is held still, and it has no panels or text
  if (app.mode === 'map') { // the layer keys below belong to Paint
    if (mod) return;
    if (k === 'f') fit();
    else if (k === 'h') actions.setTool('hand');
    else if (k === 'p') actions.findPanel();
    else if (k === '+' || k === '=') actions.zoomBy(1.25);
    else if (k === '-') actions.zoomBy(0.8);
    else if (k === 'f1') { e.preventDefault(); ui.shortcuts(); }
    return;
  }
  if (app.mode === 'finish' && mod) return; // copy, paste, order and mirror belong to Paint
  if (mod && k === 'm') { e.preventDefault(); actions.mirror(); return; }
  if (mod && k === 'c') { actions.copy(); return; }
  if (mod && k === 'v') { e.preventDefault(); actions.paste(); return; }
  if (mod && k === 'd') { e.preventDefault(); actions.duplicate(); return; }
  if (mod && k === 'a') { e.preventDefault(); actions.selectAll(); return; }
  if (mod && e.altKey && e.code === 'KeyG') { e.preventDefault(); actions.clip(); return; }
  if (mod && k === 'g') { e.preventDefault(); e.shiftKey ? actions.ungroup() : actions.group(); return; }
  if (mod && k === 'e') { e.preventDefault(); actions.merge(); return; }
  // e.key is } and { with Shift held on most keyboards, so go by the physical key
  if (mod && e.code === 'BracketRight') { e.preventDefault(); e.shiftKey ? actions.front() : actions.forward(); return; }
  if (mod && e.code === 'BracketLeft') { e.preventDefault(); e.shiftKey ? actions.back() : actions.backward(); return; }
  if (mod) return;
  if (k.startsWith('arrow')) {
    const step = e.shiftKey ? 10 : 1;
    e.preventDefault();
    actions.nudge(k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0, k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0);
    return;
  }
  if (k === 'delete' || k === 'backspace') { actions.remove(); return; }
  if (k === 'escape') { if (!(app.mode === 'parts' && actions.toBoard())) actions.select(null); return; }
  if (k === 'v') actions.setTool('select');
  else if (k === 'h') actions.setTool('hand');
  else if (k === 'p') actions.setTool('pen');
  else if (k === 'u') actions.setTool('shape');
  else if (k === 's' && app.mode === 'paint') actions.setTool('stamp'); // S and U as Photoshop has them
  else if (k === 'b' && app.mode === 'paint') actions.setTool('band');
  else if (k === 'g') actions.setTool('piece');
  else if (k === 't') actions.setTool('text');
  else if (k === 'f') fit();
  else if (k === '+' || k === '=') actions.zoomBy(1.25);
  else if (k === '-') actions.zoomBy(0.8);
  else if (k === 'f1') { e.preventDefault(); ui.shortcuts(); } // not '?': on some keyboards that shares a key with an arrow
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceHeld = false; handCursor(); } });
window.addEventListener('blur', () => { spaceHeld = false; handCursor(); });
// a file dropped anywhere on the sheet is taken as a template
$('stage').addEventListener('dragover', (e) => e.preventDefault());
$('stage').addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (!f || app.reviewPage) return;
  if (app.mapperPage && !/\.(psd|xcf)$/i.test(f.name)) { ui.tip('Only a blank template opens here: PSD or XCF'); return; }
  if (!app.mapperPage && /\.sticker$/i.test(f.name)) { actions.loadStickerFile(f); return; }
  if (app.stickerPage && !(/^image\//.test(f.type) && !/\.(psd|xcf|tga)$/i.test(f.name))) { ui.tip('Only a picture can be dropped here'); return; }
  // a kit's PSD or GIMP file is a template; any other picture dropped on the sheet is a logo
  if (/\.overspray$/i.test(f.name)) actions.openLiveryFile(f);
  else if (/\.(psd|xcf)$/i.test(f.name)) actions.loadTemplateFile(f);
  else if (/\.tga$/i.test(f.name)) actions.importPaint(f); // a TGA is a paint (the browser cannot show one as a logo anyway)
  else if (app.mode !== 'map') actions.addImageFile(f, screenToDoc(...Object.values(local(e))));
});
for (const [id, fn] of [['file-library', (f) => actions.loadLibraryFile(f)], ['file-image', (f) => actions.addImageFile(f)], ['file-paint', (f) => actions.importPaint(f)], ['file-livery', (f) => actions.openLiveryFile(f)], ['file-sticker', (f) => actions.loadStickerFile(f)], ['file-shape', (f) => actions.addShapeFile(f)], ['file-font', (f) => actions.uploadFont(f)]]) {
  $(id).addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) fn(f);
  });
}
$('file-template').addEventListener('change', (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) actions.loadTemplateFile(f);
});
$('file-palette').addEventListener('change', (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) actions.loadPaletteFile(f);
});
$('file-map').addEventListener('change', (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) actions.loadMapFile(f);
});
$('btn-empty-template').addEventListener('click', actions.pickTemplate);
$('btn-empty-paint').addEventListener('click', () => actions.pickPaint());
$('btn-empty-livery').addEventListener('click', actions.pickLivery);
$('btn-news').addEventListener('click', () => ui.whatsNew());
$('btn-tour').addEventListener('click', () => actions.tour());
$('btn-undo').addEventListener('click', undo);
$('btn-redo').addEventListener('click', redo);
$('btn-theme').addEventListener('click', () => actions.flipTheme());
// the livery's name, renamed in place: Enter keeps it, Esc puts it back
$('doc-name').addEventListener('change', (e) => actions.rename(e.target.value));
$('doc-name').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') e.target.blur();
  if (e.key === 'Escape') { e.target.value = app.doc.name || ''; e.target.blur(); }
});
$('btn-live').addEventListener('click', actions.toggleLive);
$('btn-zoom-in').addEventListener('click', () => actions.zoomBy(1.25));
$('btn-zoom-out').addEventListener('click', () => actions.zoomBy(0.8));
$('btn-fit').addEventListener('click', fit);
new ResizeObserver(() => (app.workshop || isFitted() || !$('empty').hidden ? fit() : requestDraw())).observe($('stage')); // the shape's window follows the stage, and the start screen's sheet its words

// ---------- view choices ----------
// What is shown, where the sheet sits and where the cards are: kept in this
// browser over a reload. Nothing here is the livery, which the autosave keeps.
// _lab shares the live site's origin, so it keeps its own view as it keeps its own database:
// otherwise a tab of one moved where the other came back after a reload
const VIEW_KEY = 'next-view' + persist.COPY;
// the version whose change notes were last opened here; _lab has its own again
const NOTES_KEY = 'next-notes-seen' + persist.COPY;
const NOTES_ASK = 'next-notes-open'; // this tab is reloading for Update now: open the notes after it
// After an update: the notes open by themselves if Update now was clicked,
// else What's new glows in the bar until they are opened. Goes by VERSION, so
// a build with no notes of its own brings up neither. Someone new to the site
// has nothing to catch up on.
function offerNotes(newHere) {
  let seen = null, asked = false;
  try {
    seen = localStorage.getItem(NOTES_KEY);
    asked = !!sessionStorage.getItem(NOTES_ASK);
    sessionStorage.removeItem(NOTES_ASK);
  } catch { return; } // storage blocked: it would come back on every visit
  if (seen === self.VERSION) return;
  if (newHere && !seen) actions.notesSeen();
  else if (asked) ui.whatsNew();
  else $('btn-news').hidden = !$('btn-update').hidden; // one or the other: Update now leads to the notes too
}
function saveView() {
  if (!ui || app.reviewPage || app.mapperPage || app.stickerPage) return;
  const view = aside ? aside.view : app.view; // drawing a shape: the livery's view, not the shape window's
  try { localStorage.setItem(VIEW_KEY, JSON.stringify({ show: app.show, mapShow: app.mapShow, view })); } catch { /* not kept this time */ }
}
function loadView() {
  try { return JSON.parse(localStorage.getItem(VIEW_KEY)) || {}; } catch { return {}; }
}
// only the choices this version has, so one taken out does not come back
const takeBools = (into, from) => { for (const k in into) if (typeof (from || {})[k] === 'boolean') into[k] = from[k]; };
addEventListener('pagehide', saveView);
document.addEventListener('visibilitychange', () => { if (document.hidden) { saveView(); flush(); } }); // flush: an edit made just before the tab closes is saved too

// ---------- start ----------

// A browser's storage can stop answering (seen once in beta; clearing site data
// fixed it). Each read at start gets this long, then the splash says so and
// offers Reload; once one has hung, the rest are not waited for.
// ponytail: 10 s is a guess; a huge livery on a slow disk is the case to watch
let stuck = false;
const splashSay = (msg) => { $('splash-msg').textContent = msg; };
function splashFail(msg) {
  $('splash').classList.add('bad');
  splashSay(msg);
  $('splash-reload').hidden = false;
}
function within(p, ms = 10e3) {
  if (stuck) { p.catch(() => {}); return Promise.reject(new Error('stuck')); }
  return Promise.race([p, new Promise((_, no) => setTimeout(() => { stuck = true; no(new Error('timeout')); }, ms))]);
}

async function boot() {
  try { applyStoredTheme(localStorage.getItem('next-theme')); } catch { /* default theme */ }
  try { applyStoredAccent(localStorage.getItem('next-accent')); } catch { /* slate blue */ }
  app.doc = newDoc();
  splashSay('Loading settings…');
  app.custid = (await within(persist.loadSetting('custid')).catch(() => '')) || '';
  const mapsKey = await within(persist.loadSetting('mapsKey')).catch(() => null);
  if (mapsKey) app.admin = { key: mapsKey, login: '' }; // checked by GitHub on its first use
  if (app.reviewPage) { document.body.classList.add('reviewpage'); app.templatesDir = ((await within(persist.getTemplatesFolder()).catch(() => null)) || {}).name || ''; }
  else if (app.mapperPage) {
    document.body.classList.add('mapperpage');
    const { dir, ok } = await within(persist.getMapsFolder()).catch(() => ({}));
    app.mapsDir = dir ? { name: dir.name, ok } : null;
  } else if (!app.stickerPage) app.live = !!(await within(persist.loadSetting('liveSync')).catch(() => false)) && persist.fsSupported();
  if (app.live) {
    // After a reload the browser wants a click before it lets the page write
    // to the folder again. Say so on the button, instead of looking live and
    // sending nothing.
    let granted = false;
    try {
      const h = await within(persist.getPaintsFolder());
      granted = !!h && (await h.queryPermission({ mode: 'readwrite' })) === 'granted';
    } catch { /* treated as not granted */ }
    app.liveBad = !granted;
  }
  let stickerSays = '';
  if (app.stickerPage) { splashSay('Loading your sticker…'); stickerSays = await within(startStickers()).catch(() => ''); }
  let busy = false; // the last livery is open in another tab: this one starts a new livery
  if (!app.reviewPage && !app.mapperPage && !app.stickerPage) try {
    splashSay('Loading your livery…');
    let id = null;
    try { id = sessionStorage.getItem(TAB_KEY); } catch { /* blocked: the last one saved */ }
    const fresh = id === NEW_LIVERY; // (a reload after New stays on it; another tab opens the last one saved)
    id = fresh ? null : id || (await within(persist.loadSetting('next-project')).catch(() => null)) || null;
    let data = id && await claim(id) ? await within(persist.loadProject(id)) : null;
    busy = !!id && heldId !== id;
    if (!data && !id && !fresh) data = await within(persist.loadBlob('next-autosave')); // ponytail: from before every livery was a project; it becomes one on its next save
    else app.projectId = data ? id : null;
    if (data) {
      const json = typeof data === 'string' ? data : JSON.stringify(data);
      app.doc = await deserializeDoc(JSON.parse(json));
      oneSparkle(app.doc);
      lastJson = json;
      remember(app.projectId);
    }
  } catch { /* a bad save must not stop the app opening */ }
  // the sheet may already have been drawn once, from the blank livery this
  // started with, while the saved one was still loading: draw it again
  dirty = true;
  splashSay('Loading your library…');
  // no time limit on the move: a big library is copied once, and that can take a while
  try { await moveOldLibrary(); } catch {
    libStuck = true; // keep the old record as it is and use it this visit; the move is tried again next time
    try { library = readLibrary(await within(persist.loadOldLibrary())); } catch { /* an empty library */ }
  }
  if (!libStuck) try {
    const lib = await within(persist.loadLibraryIndex());
    if (lib) library = readLibrary(lib);
  } catch { /* an empty library */ }
  if (stuck) return splashFail('Could not load your saved work. Reload the page to try again');
  splashSay('Starting…');
  const saved = loadView(), newHere = !app.projectId && !Object.keys(saved).length;
  takeBools(app.show, saved.show);
  takeBools(app.mapShow, saved.mapShow);
  Object.assign(guideParts, { colours: app.mapShow.carColours, links: app.mapShow.carLinks, centres: app.mapShow.carCentres });
  ui = initUI(app, actions, VERSION);
  if (libStuck) ui.say("Your library could not be moved to its new layout, so changes to it are not saved this time. Reload to try again. If this keeps happening, the browser's storage may be full", true);
  if (busy) ui.note('Your last livery is open in another tab, so this tab starts a new one');
  else if (missingNote(app.doc)) ui.say(missingNote(app.doc), true);
  else if ((await within(backupState.now()).catch(() => null))?.paused) ui.say('Backup folder paused: File › Preferences… › Allow starts it again', true, 'backup');
  tools = initTools(app, {
    screenToDoc, docToScreen, change, requestDraw,
    select: actions.select, setTool: actions.setTool, toolChanged,
    tip: ui.tip, refreshChrome: ui.refreshChrome, slid: ui.slid, viewSize: () => ({ w: cv.clientWidth, h: cv.clientHeight }),
    endTrim: actions.endTrim, endPicking: actions.endPicking, cancelPicking: actions.cancelPicking, pickPanel: actions.pickPanel, addText: actions.addText,
    selectedLayers, selectMany: actions.selectMany,
    looseSet: looseAt, // the part of a row on the Parts tab
    listed, clipOf: actions.clipOf, partAt: actions.partAt, toBoard: actions.toBoard,
    // Fill panel on one of the car's parts: the part takes the colour, in its own layer → false when it is not one
    fillPart(r) {
      const set = app.mode === 'paint' && looseAt('pc:' + r.id);
      if (!set) return false;
      const l = paintPart(app.doc, set, app.colour);
      pruneGroups();
      app.sel = l.id; app.sels = [];
      change({ now: true });
      return true;
    },
    // a shape made in Finish mode is an area: it paints nothing and carries a finish
    motif: (key) => motifOf(key) || { kind: 'star' },
    created(layer) {
      if (app.mode === 'parts' && !app.board) actions.setMode('paint');
      if (app.mode !== 'finish') return;
      asArea(layer, app.finishKind);
      layer.name = 'Area ' + (app.doc.layers.filter(isArea).length + 1);
      app.ftarget = { kind: 'area', id: layer.id }; app.fmore = [];
    },
    // Finish mode: a click on the sheet says what the finish applies to
    borderAt,
    finishPick(hit, p, colour = null, adding = false, alone = false) { // colour: a Repeat copy's own, when one was clicked; alone: not the rest of its logo
      if (isArea(hit) && !adding && !alone) {
        if (selectedLayers().includes(hit)) return; // picked already: this press moves it
        const all = groupOf(hit.id);
        if (all.length > 1) {
          app.ftarget = { kind: 'area', id: hit.id }; app.fmore = all.filter(id => id !== hit.id).map(id => ({ kind: 'area', id }));
          app.sel = hit.id; app.sels = all;
          requestDraw();
          ui.refresh();
          return;
        }
      }
      let t = null;
      if (!hit) {
        const inSheet = p.x >= 0 && p.y >= 0 && p.x <= SIZE && p.y <= SIZE;
        t = app.doc.clear ? (borderAt(p) ? { kind: 'border', id: 'border' } : null) : inSheet ? { kind: 'colour', colour: app.doc.baseColor.toLowerCase() } : null;
      } else {
        const c = colour || layerColour(hit);
        t = isArea(hit) ? { kind: 'area', id: hit.id }
          : c && !hasOwnFinish(hit) && !keepsFinish(hit) ? { kind: 'colour', colour: c, layerId: hit.id } // by colour is the quick way in
          : { kind: 'layer', id: hit.id };
      }
      if (!(adding && !t)) pickFinish(t, adding && 'add'); // Ctrl or Shift on nothing changes nothing
      app.sel = hit && !app.fmore.length ? hit.id : null; app.sels = [];
      requestDraw();
      ui.refresh();
    },
    // which layers the target covers, for the outline on the sheet
    finishTargets() {
      if (!app.ftarget) return () => false;
      const ts = [app.ftarget, ...app.fmore];
      const cols = ts.filter(t => t.kind === 'colour').map(t => t.colour), ids = ts.filter(t => t.kind !== 'colour').map(t => t.id);
      return (l) => ids.includes(l.id) || (!isArea(l) && !hasOwnFinish(l) && !keepsFinish(l) && layerColours(l).some(c => cols.includes(c)));
    },
    areas: () => areasShown,
    arrowStep: () => (carGrad ? carGrad.step() : ''),
    mirrorImage: (l) => (l.mirrored && app.doc.regionMap ? mirrorImage(app.doc.regionMap, l) : null),
  });
  mapTools = initMap(app, {
    screenToDoc, docToScreen, requestDraw,
    tip: ui.tip, refreshChrome: ui.refreshChrome,
    setTool: actions.setTool, pickPiece: actions.pickPiece, unplace: actions.unplace, layDone: actions.layDone, layCancel: actions.layCancel, groupEditing,
    // the pointer over the sheet, for a tool that changes it as it goes; null: the usual one
    pointer: (c) => { cv.classList.toggle('cur', !!c); cv.style.setProperty('--cur', c || 'auto'); },
    groupDone: actions.groupDone, groupCancel: actions.groupCancel, mapChanged: actions.mapChanged, mapFlip: actions.mapFlip,
    pairPick: actions.pairPick, pairClose: actions.pairClose,
    letLinkGo: () => { app.linkOn = null; ui.refresh(); },
    lines: () => { const L = templateLines(app.doc); return [L.mesh, L.borders].filter(Boolean); }, // the template's lines, those switched on
  });
  carGrad = initCarGradient(app, {
    screenToDoc, docToScreen, requestDraw, tip: ui.tip, refreshChrome: ui.refreshChrome, choosePanels: actions.choosePanels,
    nextColour: (has) => nextMix(has),
    // live: while dragging; the save, undo step and paints folder follow once it is let go
    setBlocks(id, blocks, live) {
      const l = app.doc.layers.find(x => x.id === id);
      if (!l || !l.car) return;
      l.car = { blocks };
      l.color = ([...blocks].sort((a, b) => a.from - b.from).find((b) => !isClear(b.color)) || l).color; // its colour in the Layers list, finishes and palettes
      change(live ? { panels: false } : { now: true });
    },
    // set: a bar was moved by hand (a pattern's are laid out by themselves until then)
    setLines(lines, live, msg, set) {
      if (!app.doc.regionMap) return;
      const l = carGrad.pattern();
      if (l) l.along = alongWith(l.along, lines, set || l.along.set);
      else app.doc.regionMap.carLines = lines;
      change(live ? { panels: false } : { now: true });
      if (msg) ui.say(msg);
    },
    // a pattern's new arrow, on the end of the others
    addLine(id, lines, line) {
      const l = app.doc.layers.find(x => x.id === id);
      if (!l || !l.along) return;
      l.along = alongWith(l.along, [...lines, l.along.set && lines.length ? nextBar(lines, line) : line]);
      change({ now: true });
    },
  });
  ensureDocFonts();
  fit();
  const v = saved.view || {};
  // the last view comes back with a livery open (F fits it again); the empty start screen is always
  // centred, as its words are: a view kept from another window size put the sheet off to one side
  const empty = !app.doc.template && !app.doc.layers.length || app.stickerPage;
  if (!empty && Number.isFinite(v.x) && Number.isFinite(v.y) && v.zoom >= 0.05 && v.zoom <= 8) Object.assign(app.view, { x: v.x, y: v.y, zoom: v.zoom });
  resetHistory();
  ui.refresh();
  requestDraw();
  if (app.mapperPage) window.overspray = initMapCommands(app, {
    colour: (i) => ({ hue: (i * 137.5) % 360, light: i % 2 === 1 }), // as hue() in map.js
    changed: actions.mapChanged,
    async settle() { if (saveTimer) await runSave(); return saveMapFile().then(({ saved, error }) => ({ saved, ...(error ? { notSaved: error } : {}) })); },
    save: () => saveMapFile(true),
    async undo() { const p = undo(); if (!p) return false; await p; return true; },
    show: showPanels,
    snap: (id) => mapTools.snapPlace(id),
    // the grey view of Pair panels, on these panels; none: back to the usual one
    async find(ids) {
      if (app.tool !== 'mpair' && ids.length) actions.setTool('mpair');
      if (ids.length) return actions.pairShow({ key: ids.join('|'), ids });
      await actions.pairEnd();
      if (app.tool === 'mpair') actions.setTool('mpick');
    },
    state: () => ({ car: app.mapping ? app.mapping.car : null, mapsFolder: app.mapsDir ? app.mapsDir.name + (app.mapsDir.ok ? '' : ' (click Allow)') : 'none chosen: click Choose maps folder', file: app.mapping && app.mapping.file, live: app.live && !app.liveBad }),
  });
  if (app.reviewPage || app.mapperPage) {
    app.reviewKept = await within(persist.loadSetting(keptAs)).catch(() => null) || null;
    $('splash').remove();
    if (app.reviewKept) { // the page was closed with a map on the car
      const dir = await persist.getPaintsFolder().catch(() => null);
      if (dir && await dir.queryPermission({ mode: 'readwrite' }) === 'granted') await actions.reviewPutBack(); // else the list has a button for it: the browser asks only from a click
    }
    if (app.reviewPage) await actions.loadReviews(); else ui.refresh();
    return;
  }
  if (app.stickerPage) {
    $('splash').remove();
    if (stickerSays) ui.note(stickerSays);
    return;
  }
  const left = await checkOldCopy().catch(() => null); // not readable now: tried again next time
  $('splash').remove();
  if (left) await settleOldCopy(left);
  offerNotes(newHere);
  checkShared();
}
function applyStoredTheme(theme) {
  if (theme !== 'light' && theme !== 'dark') return;
  app.theme = theme;
  document.documentElement.dataset.theme = theme;
}
function applyStoredAccent(accent) {
  if (!ACCENTS.some(([k]) => k === accent)) return;
  app.accent = accent;
  document.documentElement.dataset.accent = accent;
  tabIcon();
}
// The can in the browser tab, in the accent colour. icon.svg is drawn in slate blue.
async function tabIcon() {
  const link = $('tab-icon');
  if (app.accent === 'slate') { link.href = 'icon.svg'; return; }
  const accent = app.accent, main = getComputedStyle(document.documentElement).getPropertyValue('--main').trim();
  const svg = await fetch('icon.svg').then((r) => (r.ok ? r.text() : '')).catch(() => '');
  if (svg && accent === app.accent) link.href = 'data:image/svg+xml,' + encodeURIComponent(svg.replaceAll('#55749A', main));
}
boot().catch(() => splashFail('Overspray did not finish loading. Reload the page to try again'));

// The site's service worker holds its update until a page asks for it. This
// page asks straight away. A page behind the new version that nobody has
// touched yet reloads once onto it, so opening the site always gives the
// newest one; a page someone is working in shows "Update now" in the bar
// instead, and never reloads by itself.
if ('serviceWorker' in navigator) {
  let reloaded = false, working = false;
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { working = true; }, { capture: true, once: true });
  const reload = () => {
    if (reloaded) return;
    reloaded = true;
    flush().finally(() => location.reload());
  };
  const updateBtn = document.getElementById('btn-update');
  updateBtn.addEventListener('click', () => {
    try { sessionStorage.setItem(NOTES_ASK, '1'); } catch { /* What's new glows instead */ }
    reload();
  });
  // A page opened online already runs the newest files (the worker fetches
  // network first), so a worker taking over at that build changes nothing: no
  // reload, no button. Only a page opened from the offline copy is behind.
  const newest = () => fetch(new URL('../version.js', import.meta.url), { cache: 'no-store' })
    .then((r) => r.text()).then((t) => Number((t.match(/BUILD\s*=\s*(\d+)/) || [])[1])).catch(() => NaN);
  navigator.serviceWorker.addEventListener('controllerchange', async () => {
    if (await newest() === self.BUILD) return;
    if (working) { updateBtn.hidden = false; $('btn-news').hidden = true; }
    else reload();
  });
  const take = (w) => w && w.postMessage({ type: 'SKIP_WAITING' });
  navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), { updateViaCache: 'none' }).then((reg) => { // none: version.js is asked for afresh too, or a bump could go unseen // from this file, not the page: the page may be at either address
    if (reg.waiting && navigator.serviceWorker.controller) take(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) take(w); });
    });
    // the browser only looks for a new version when a page opens; look again
    // every 5 minutes and on coming back to the tab, so the button turns up
    const look = () => reg.update().catch(() => {});
    setInterval(look, 5 * 60e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); });
  }).catch(() => { /* no worker (plain http on a LAN address): the page still works */ });
}

// the file name the open car's exclusion zone would have
function zoneCar() { return maplib.mapFileName(app.doc.car, app.doc.regionMap && app.doc.regionMap.car); }
// zones ([[[x, y], …], …]) as one path, to fill even-odd
function zonePath(zones) {
  const path = new Path2D();
  for (const o of zones) { o.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); path.closePath(); }
  return path;
}
// zones as a picture `size` square: pink at 80% (as the broadcasters' own),
// on nothing or, with the template, over it so you can see where they sit
async function zonePicture(zones, size, withTemplate) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (withTemplate && app.doc.template) try { g.drawImage(await loadImage(app.doc.template.src), 0, 0, size, size); } catch { /* no template picture: the zone alone */ }
  g.scale(size / SIZE, size / SIZE);
  g.fillStyle = 'rgba(255, 0, 204, .8)';
  g.fill(zonePath(zones), 'evenodd');
  return c;
}
const ZONE_LAYER = 'Exclusion zone'; // the layer that puts the zone on the car
const KIT_LAYER = 'Kit decals', BOXES_LAYER = 'Number and sponsor boxes'; // the layers that put the kit's decals, and its boxes, on the car
const CAR_ONLY = [ZONE_LAYER, KIT_LAYER, BOXES_LAYER];
const ON_CAR = '. It shows in the sim while Live is on; saves and exports leave it out.';
const carLayer = (name) => app.doc.layers.find(l => l.type === 'image' && l.locked && l.name === name) || null;
// an "on car" layer reaches the car only through Live: it is turned on (a click, so the folder can be asked for)
// → whether Live is on now (when it could not be, the reason has been said)
async function liveForCar() { if (!app.live || app.liveBad) await actions.toggleLive(); return app.live && !app.liveBad; }
// the kit decal set on show: the one picked, else the first
const kitSet = () => { const s = (app.doc.kit && app.doc.kit.sets) || []; return s[app.kitSet] || s[0] || null; };
// a kit picture, once decoded (a redraw follows when it is)
// how big an SVG is: { w, h, said }. said: false when it gives no size of its own
// (only its viewBox, or a share of the page), where w and h are just its proportions
async function svgSize(src, img) {
  const r = { w: img.width || 300, h: img.height || 150, said: true };
  try {
    const root = new DOMParser().parseFromString(await (await fetch(src)).text(), 'image/svg+xml').documentElement;
    const fixed = (k) => /^\s*[\d.]+\s*(?!%)[a-z]*\s*$/i.test(root.getAttribute(k) || '');
    if (fixed('width') && fixed('height')) return r;
    r.said = false;
    const v = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (v.length === 4 && v[2] > 0 && v[3] > 0) { r.w = v[2]; r.h = v[3]; }
  } catch { /* the browser's own reading of it */ }
  return r;
}
// The number and sponsor boxes as they show on the sheet and the car: one colour and a
// word for each kind, as every template has its own colours. Where they are is read from
// the template and kept in the map; a map without them shows the template's own picture.
const BOX_LOOK = { number: ['Number', '#d9650a'], sponsor: ['Sponsor', '#1769d2'] };
let boxesKept = { key: '', c: null };
// their font, fetched the first time they are wanted; offline they are in the app's own
let boxFont = null, boxFontIn = false;
const loadBoxFont = () => (boxFont ||= loadWebFont('Jost', 500).then((ok) => { boxFontIn = ok; if (ok) requestDraw(); }, () => {}));
function boxesPicture() {
  const zones = ((app.doc.regionMap && app.doc.regionMap.regions) || []).filter(r => BOX_LOOK[r.kind]);
  if (!zones.length) return null;
  loadBoxFont();
  const key = boxFontIn + zones.map(r => [r.kind, r.x, r.y, r.w, r.h, r.rot || 0].join()).join('|');
  if (boxesKept.key === key) return boxesKept.c;
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = SIZE;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const r of zones) {
    const [word, colour] = BOX_LOOK[r.kind], tall = r.h > r.w * 1.15; // a tall one, as on a bonnet, is read from the front of the car
    g.fillStyle = colour; g.globalAlpha = 0.9; g.fillRect(r.x, r.y, r.w, r.h); g.globalAlpha = 1;
    g.save();
    g.translate(r.x + r.w / 2, r.y + r.h / 2);
    g.rotate(((r.rot || 0) + (tall ? 90 : 0)) * Math.PI / 180);
    const long = tall ? r.h : r.w, short = tall ? r.w : r.h;
    const face = boxFontIn ? '"Jost"' : '"IBM Plex Sans", sans-serif';
    g.font = `500 100px ${face}`;
    const px = Math.max(8, Math.min(short * 0.6, long * 0.86 / g.measureText(word).width * 100));
    g.font = `500 ${px}px ${face}`;
    g.fillStyle = '#ffffff'; g.fillText(word, 0, 0);
    g.restore();
  }
  boxesKept = { key, c };
  return c;
}
const kitImgs = new Map();
function kitImg(src) {
  const had = kitImgs.get(src);
  if (had) return had === 'loading' ? null : had;
  if (kitImgs.size > 4) kitImgs.clear(); // ponytail: only the few on show are kept; another template's are let go
  kitImgs.set(src, 'loading');
  loadImage(src).then((img) => { kitImgs.set(src, img); requestDraw(); }, () => kitImgs.delete(src));
  return null;
}
function zoneLayer() { return app.doc.layers.find(l => l.type === 'image' && l.locked && l.name === ZONE_LAYER) || null; }
