// Overspray: everything around the canvas — menus, tool strip,
// the panel cards, dialogs, the right-click menu and the toast. It reads the
// app state and calls back into `actions`; it holds no livery state itself.

import { pieces, hue, linkColours, pairList, partName, PAIR_COLOURS } from './map.js';
import { SHAPES, BAND_ENDS, PLAIN_SHAPES, roundedOf, plainOf, hollowOf, hollowed, softened, boxOutline, aspect, hasInner } from '../js/shapes.js';
import { PATTERNS, PATTERN_LIMITS, patternKind, patternPicture } from '../js/patterns.js';
import { PARTS, isBoard, onCar, theBoard, boardOf } from '../js/pieces.js';
import { CARBON_SIZE, TEXT_FONTS, GOOGLE_FONTS, fadeStyleOf, carStops, strayExtras, mostBend, isTape } from '../js/engine.js';
import { BLENDS, keepsFinish } from '../js/blend.js';
import { FINISHES, finishName, finishLabel, finishList, layerColour, isArea, readFinish, presetOf } from '../js/finish.js';
import { HOLO_STYLES, HOLO_LEVEL } from '../js/holo.js';
import { BORDER_MAX, GAP_MAX, newBorder, borderColours } from '../js/border.js';
import { STRENGTH, cleanCover, coverKind } from '../js/cover.js';
import { canOutline, hasOutline, outlineColour, OUTLINE_MAX } from '../js/outline.js';
import { COPY } from '../js/persist.js';
import { MIRROR_NAMES, mapUntouched, hasOtherSide, groupNames, inGroup, panelLabel } from '../js/regions.js';
import { mapSource } from './maplib.js';
import { renderTile } from './preview.js';
import { initPicker, esc } from './picker.js';
import { carCss } from './cargrad.js';
import { kitColours, kitVariant } from '../js/logos.js';
import { partAt, partsIn, withoutParts } from '../js/parts.js';

// Accent colours, by the name app.css knows them as
export const ACCENTS = [['slate', 'Slate blue'], ['red', 'Red'], ['orange', 'Orange'], ['lime', 'Lime'], ['purple', 'Purple'], ['pink', 'Pink']];

const $ = (id) => document.getElementById(id);

const I = { // 20x20 line icons: the ready-made shapes
  ellipse: '<circle cx="10" cy="10" r="6.5"/>',
  rect: '<rect x="4" y="4.5" width="12" height="11" rx="1"/>',
  triangle: '<path d="M10 4 17 16H3z"/>',
  star: '<path d="m10 3 2.1 4.6 5 .5-3.8 3.3 1.1 4.9L10 13.8l-4.4 2.5 1.1-4.9L2.9 8.1l5-.5z"/>',
  diamond: '<path d="M10 3 17 10 10 17 3 10z"/>',
  hexagon: '<path d="M6.5 4h7l3.5 6-3.5 6h-7L3 10z"/>',
  chevron: '<path d="M4 4h5l6 6-6 6H4l6-6z"/>',
  cross: '<path d="M8 3h4v5h5v4h-5v5H8v-5H3V8h5z"/>',
  round: '<rect x="3.5" y="4.5" width="13" height="11" rx="3.5"/>',
  edit: '<path d="M4 16h3l8-8-3-3-8 8z"/><path d="m11 6 3 3"/>',
};
// everything else is from Tabler Icons (MIT, icons/TABLER-LICENSE.txt), drawn in a 24x24 box; the
// name on each line is Tabler's own
const TABLER = {
  lock: '<path d="M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6z"/><path d="M11 16a1 1 0 1 0 2 0a1 1 0 0 0 -2 0"/><path d="M8 11v-4a4 4 0 1 1 8 0v4"/>', // lock
  select: '<path d="M7.904 17.563a1.2 1.2 0 0 0 2.228 .308l2.09 -3.093l4.907 4.907a1.067 1.067 0 0 0 1.509 0l1.047 -1.047a1.067 1.067 0 0 0 0 -1.509l-4.907 -4.907l3.113 -2.09a1.2 1.2 0 0 0 -.309 -2.228l-13.582 -3.904l3.904 13.563"/>', // pointer
  hand: '<path d="M8 13v-7.5a1.5 1.5 0 0 1 3 0v6.5"/><path d="M11 5.5v-2a1.5 1.5 0 1 1 3 0v8.5"/><path d="M14 5.5a1.5 1.5 0 0 1 3 0v6.5"/><path d="M17 7.5a1.5 1.5 0 0 1 3 0v8.5a6 6 0 0 1 -6 6h-2h.208a6 6 0 0 1 -5.012 -2.7a69.74 69.74 0 0 1 -.196 -.3c-.312 -.479 -1.407 -2.388 -3.286 -5.728a1.5 1.5 0 0 1 .536 -2.022a1.867 1.867 0 0 1 2.28 .28l1.47 1.47"/>', // hand-stop
  shape: '<path d="M12 3l-4 7h8l-4 -7"/><path d="M14 17a3 3 0 1 0 6 0a3 3 0 1 0 -6 0"/><path d="M4 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4"/>', // triangle-square-circle
  pen: '<path d="M3 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M17 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M3 19a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M17 19a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M5 7l0 10"/><path d="M7 5l10 0"/><path d="M7 19l10 0"/><path d="M19 7l0 10"/>', // shape
  band: '<g transform="rotate(-45 12 12) translate(12 12) scale(1.15) translate(-12 -12)"><path d="M4 10a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -4"/></g>', // crop-16-9, tilted
  stamp: '<path d="M21 17.85h-18c0 -4.05 1.421 -4.05 3.79 -4.05c5.21 0 1.21 -4.59 1.21 -6.8a4 4 0 1 1 8 0c0 2.21 -4 6.8 1.21 6.8c2.369 0 3.79 0 3.79 4.05"/><path d="M5 21h14"/>', // rubber-stamp
  text: '<path d="M4 20l3 0"/><path d="M14 20l7 0"/><path d="M6.9 15l6.9 0"/><path d="M10.2 6.3l5.8 13.7"/><path d="M5 20l6 -16l2 0l7 16"/>', // typography
  image: '<path d="M7 5.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667l0 -8.666"/><path d="M4.012 7.26a2.005 2.005 0 0 0 -1.012 1.737v10c0 1.1 .9 2 2 2h10c.75 0 1.158 -.385 1.5 -1"/><path d="M17 7h.01"/><path d="M7 13l3.644 -3.644a1.21 1.21 0 0 1 1.712 0l3.644 3.644"/><path d="M15 12l1.644 -1.644a1.21 1.21 0 0 1 1.712 0l2.644 2.644"/>', // library-photo
  piece: '<path d="M5 16l1.465 1.638a2 2 0 1 1 -3.015 .099l1.55 -1.737"/><path d="M13.737 9.737c2.299 -2.3 3.23 -5.095 2.081 -6.245c-1.15 -1.15 -3.945 -.217 -6.244 2.082c-2.3 2.299 -3.231 5.095 -2.082 6.244c1.15 1.15 3.946 .218 6.245 -2.081"/><path d="M7.492 11.818c.362 .362 .768 .676 1.208 .934l6.895 4.047c1.078 .557 2.255 -.075 3.692 -1.512c1.437 -1.437 2.07 -2.614 1.512 -3.692c-.372 -.718 -1.72 -3.017 -4.047 -6.895a6.015 6.015 0 0 0 -.934 -1.208"/>', // bucket-droplet
  cargrad: '<g fill="currentColor" stroke="none"><path d="M2 5a3 3 0 0 1 3 -3h6v20h-6a3 3 0 0 1 -3 -3v-14zm11 -3h6a3 3 0 0 1 3 3v14a3 3 0 0 1 -3 3h-6v-3.586l7.707 -7.707a1 1 0 0 0 -1.414 -1.414l-6.293 6.293v-2.172l7.207 -7.207a1 1 0 0 0 -1.414 -1.414l-5.793 5.793v-2.172l3.707 -3.707a1 1 0 0 0 -1.414 -1.414l-2.293 2.293v-3.586zm6.293 12.293l-5 5a1 1 0 0 0 1.414 1.414l5 -5a1 1 0 0 0 -1.414 -1.414z"/></g>', // square-half, filled
  mgroup: '<path d="M7 5a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2l0 -10"/><path d="M17 17v2a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2h2"/>', // box-multiple
  mcentre: '<path d="M12 4l0 16"/><path d="M8 8l-4 4l4 4"/><path d="M16 16l4 -4l-4 -4"/>', // separator-vertical
  mpair: '<path d="M20 20h-2a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h2"/><path d="M4 20h2a2 2 0 0 0 2 -2v-12a2 2 0 0 0 -2 -2h-2"/><path d="M12 8v8"/>', // spacing-horizontal
  mlink: '<path d="M9 15l6 -6"/><path d="M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464"/><path d="M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463"/>', // link
  mplace: '<path d="M4 7h3a1 1 0 0 0 1 -1v-1a2 2 0 0 1 4 0v1a1 1 0 0 0 1 1h3a1 1 0 0 1 1 1v3a1 1 0 0 0 1 1h1a2 2 0 0 1 0 4h-1a1 1 0 0 0 -1 1v3a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-1a2 2 0 0 0 -4 0v1a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h1a2 2 0 0 0 0 -4h-1a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1"/>', // puzzle
  eye: '<path d="M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6"/>', // eye
  close: '<path d="M18 6l-12 12"/><path d="M6 6l12 12"/>', // x
  plus: '<path d="M12 5l0 14"/><path d="M5 12l14 0"/>', // plus
  chev: '<path d="M9 6l6 6l-6 6"/>', // chevron-right
  clip: '<path d="M18 6h-6a3 3 0 0 0 -3 3v10l-4 -4m8 0l-4 4"/>', // corner-left-down
  tick: '<path d="M5 12l5 5l10 -10"/>', // check
  cog: '<path d="M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065"/><path d="M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/>', // settings
  reset: '<path d="M3.06 13a9 9 0 1 0 .49 -4.087"/><path d="M3 4.001v5h5"/><path d="M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/>', // restore
  'lay-top': '<path d="M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12"/><path d="M4 9l16 0"/>', // layout-navbar
  'lay-under': '<path d="M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12"/><path d="M4 15l16 0"/>', // layout-bottombar
  'lay-side': '<path d="M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12"/><path d="M15 4l0 16"/>', // layout-sidebar-right
};
TABLER.mpick = TABLER.select;
// an outline as SVG path data (a point marked `m` starts a separate piece)
function pathData(pts, f = (v) => v) {
  let start = 0;
  return pts.map((a, i) => {
    const head = !i || a.m ? ((start = i), `M${f(a.x)} ${f(a.y)}`) : '';
    const last = i + 1 === pts.length || !!pts[i + 1].m, b = pts[last ? start : i + 1];
    return head + (a.c ? `Q${f(a.c.x)} ${f(a.c.y)} ${f(b.x)} ${f(b.y)}` : `L${f(b.x)} ${f(b.y)}`) + (last ? 'Z' : '');
  }).join('');
}
// every ready-made shape that has no icon drawn by hand gets one from its own outline
for (const kind of Object.keys(SHAPES)) {
  if (I[kind]) continue;
  const a = aspect(kind), w = a > 1 ? 14 / a : 14, h = a > 1 ? 14 : 14 * a, x = 10 - w / 2, y = 10 - h / 2, f = (v) => +v.toFixed(2);
  // a rounded one is drawn rounder than it really is: at this size its true corners would not show
  // and a hollow one's band is drawn thicker, so its two edges stand apart
  const solid = PLAIN_SHAPES.find((k) => hollowOf(k) === kind);
  const pts = plainOf(kind) ? softened(plainOf(kind), x, y, w, h, 2.3) : solid ? hollowed(solid, x, y, w, h, 3) : boxOutline(kind, x, y, w, h);
  I[kind] = `<path d="${pathData(pts, f)}"/>`;
}
const svg = (name) => TABLER[name] ? `<svg class="tb" viewBox="0 0 24 24">${TABLER[name]}</svg>` : `<svg viewBox="0 0 20 20">${I[name]}</svg>`;
// a shape's own outline, drawn small: { pts, w, h } or a ready-made { shape, w, h }
const shapeSvg = (it) => {
  const pad = Math.max(it.w, it.h) * 0.06, box = `${-pad} ${-pad} ${it.w + 2 * pad} ${it.h + 2 * pad}`;
  let d;
  if (it.pts) d = pathData(it.pts);
  else if (it.shape === 'ellipse') d = `M0 ${it.h / 2}A${it.w / 2} ${it.h / 2} 0 1 0 ${it.w} ${it.h / 2}A${it.w / 2} ${it.h / 2} 0 1 0 0 ${it.h / 2}Z`;
  else if (it.shape === 'triangle') d = `M${it.w / 2} 0L${it.w} ${it.h}L0 ${it.h}Z`;
  else d = `M0 0H${it.w}V${it.h}H0Z`;
  return `<svg viewBox="${box}" aria-hidden="true"><path d="${d}" fill="currentColor" fill-rule="nonzero"/></svg>`;
};

// what each tool is: its name, its key, one line on using it, and the tutorial that shows it
const TIPS = {
  select: ['Select', 'V', 'Click something to pick it. Drag to move it, or drag a corner to resize it.', 'painting'],
  hand: ['Hand', 'H', 'Drag to move around the sheet.', 'painting'],
  pen: ['Pen', 'P', 'Click to add points. Enter finishes the shape.', 'shapes'],
  shape: ['Shape', 'U', 'Drag to draw a circle, square, star or any other shape.', 'painting'],
  band: ['Band', 'B', 'A straight stripe: click where it starts, then where it ends.', 'painting'],
  stamp: ['Stamp', 'S', 'Click to put the same shape down again and again.', 'painting'],
  text: ['Text', 'T', 'Click where the words should go, then type.', 'painting'],
  image: ['Library', '', 'Your pictures, icons, flags and patterns.', 'library'],
  piece: ['Fill panel', 'G', 'Click panels to fill them. They share one layer; pick the tool again to start a new one.', 'painting'],
  cargrad: ['Car gradient', '', 'One fade that runs along the whole car.', 'gradients'],
  mpick: ['Select', '', 'Click a panel to name it and set its twin.', 'maps'],
  mcentre: ['Centreline', '', 'For a panel that crosses the middle of the car, such as the bonnet.', 'maps'],
  mpair: ['Pair panels', '', 'Match the left and right twins, so Mirrored paints both.', 'maps'],
  mlink: ['Link edges', '', 'Join two edges that meet on the car, so paint carries across.', 'maps'],
  mplace: ['Place a part', '', 'Show where a loose part, such as a wing, sits on the car.', 'maps'],
  mgroup: ['Group panels', '', 'Panels in a group are filled together, and show on the Parts tab as one part.', 'maps'],
};
// on the Spec tab the same tools set what shines, not what is painted
const FINISH_LINES = {
  select: 'Click a colour or a layer to choose its finish.', pen: 'Click points round an area to give it a finish of its own.', shape: 'Drag out an area to give it a finish of its own.',
  text: 'Words that only show in the shine.', image: 'Logos, pictures and shapes that only show in the shine.', piece: 'Click a panel to give it a finish of its own. Panels you click share one.',
};
// The strip on the left: [name, its tools]. The first few of a group show (two, or as many as
// the third entry says); clicking its name lists them all.
const TOOLS = [['', ['select', 'hand']], ['Draw', ['shape', 'pen', 'band', 'stamp']], ['Add', ['text', 'image']], ['Fill', ['piece', 'cargrad']]];
// Parts mode: nothing to draw with until the pitboard or a name plate is picked
const PART_TOOLS = [['', ['select', 'hand']]], BOARD_TOOLS = [...PART_TOOLS, ['Draw', ['shape', 'pen']], ['Add', ['text', 'image']]];
// Finish mode: the same drawing tools, but what they draw is an area
const FINISH_TOOLS = [['', ['select', 'hand']], ['Draw', ['shape', 'pen']], ['Add', ['text', 'image']], ['Fill', ['piece']]];
// tools and Properties controls that need the template's panels: greyed out without one
const NEEDS = 'Open a blank template first';
const PANEL_TOOLS = ['piece', 'cargrad'];
const PANEL_CONTROLS = '[data-act="separate"], [data-act="trim"], [data-act="trimClear"], #f-continues, #f-mirrorFlip, #f-mirrored';
const MAP_TOOLS = [['', ['mpick', 'hand']], ['Match', ['mpair', 'mcentre', 'mlink']], ['Parts', ['mplace', 'mgroup']]];
// drawing a shape: text is a picture and there are no panels to fill, so those are put away
const SHAPE_TOOLS = [['', ['select']], ['Draw', ['shape', 'pen', 'band', 'stamp']], ['Add', ['image']]];
// the sticker maker: no car, so no panels to fill
const STICKER_TOOLS = [['', ['select', 'hand']], ['Draw', ['shape', 'pen', 'band']], ['Add', ['text', 'image']]];
const STICKER_FINISH_TOOLS = FINISH_TOOLS.slice(0, 3);
const PANELS = ['layers', 'props'];
const FINISH_TIPS = { gloss: 'Shiny, like new paint', satin: 'A soft sheen, between Gloss and Matte', matte: 'Dull, with a little shine', flat: 'No shine at all', metallic: 'Shiny, with a metal glint', pearl: 'Metallic with a softer glow', candy: 'Deep and glossy, half metal', chrome: 'A mirror: it reflects everything', velvet: 'Metal with a soft, dusty sheen' };
const WEIGHT_NAMES = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semi bold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
// A slider: its name and number over a thin line with a handle, which is dragged
// (Shift: slowly) or the line clicked where it should go; the number is typed.
// The range input underneath holds the value and is what the panels listen to;
// it still takes the arrow keys. off: greyed out.
// slVars: where the handle is and where the colour runs, for app.css. One that can
// go below zero is coloured from its zero.
const slVars = (v, min, max) => {
  const part = (n) => ((n - min) / (max - min)) * 100, z = min < 0 && max > 0 ? part(0) : 0, at = part(v);
  return `--z:${z}%;--at:${at}%;--a:${Math.min(z, at)}%;--b:${Math.max(z, at)}%`;
};
const isBottom = (id) => id === 'base' || id === 'border'; // the row under all the layers: a car's base coat, or a sticker's border
const slider = (id, min, max, v, label, title = '', step = 1, off = false) => {
  const dis = off ? ' disabled' : '';
  const n = Math.round(v / step) * step;
  return `<div class="fillbar${min < 0 && max > 0 ? ' mid' : ''}" style="${slVars(n, min, max)}"${title ? ` title="${title}"` : ''}><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${n}" aria-label="${label}"${dis}>` +
    `<span class="bname">${label}</span><input class="nbox" data-for="${id}" type="number" min="${min}" max="${max}" step="${step}" value="${n}" aria-label="${label}: exact value"${dis}><div class="track"><i></i></div></div>`;
};
// a picture's Curve, as far as one of its shape can bend
const curveSlider = (l) => { const f = l.flat || l.img, m = f ? mostBend(f.naturalWidth || f.width, f.naturalHeight || f.height) : 180; return slider('f-curve', -m, m, l.curve || 0, 'Curve', 'Or pull the blue dot under it on the sheet'); };
const hexOf = (v) => (/^#?[0-9a-f]{6}$/i.test(String(v).trim()) ? '#' + String(v).trim().replace('#', '').toLowerCase() : null);

// The bottom bar: the tool's own words (parts between ' · '), each with the mouse
// button or the key it is about. What every tool can do comes after them (still:
// not while a shape is drawn, where the sheet is held in place).
const MOUSE = { l: '<path class="on" d="M7 1.8A5.2 5.2 0 0 0 2 7v2h5z"/>', m: '<rect class="on" x="6" y="4" width="3" height="5" rx="1.5"/>', r: '<path class="on" d="M8 1.8A5.2 5.2 0 0 1 13 7v2H8z"/>' };
const mouse = (k) => `<svg viewBox="0 0 15 18" aria-hidden="true">${MOUSE[k]}<rect x="1.5" y="1" width="12" height="16" rx="6"/></svg>`;
const KEYS = /^((?:Ctrl|Shift|Alt|Enter|Esc|Delete|Backspace|Space|← →|[A-Z])(?:[+-](?:click|drag|[A-Z]))?(?: or (?:Esc|Backspace|Delete))?) (?=\S)/;
function hintHtml(text, still) {
  let first = true;
  const own = text.split(' · ').filter(Boolean).map((part) => {
    if (/^wheel /.test(part)) return '';
    const key = KEYS.exec(part), rest = key ? part.slice(key[0].length) : part, lead = !key && first && /^(click|drag|now )/i.test(part);
    if (lead) first = false;
    return `<span>${key ? key[1].split(' or ').map((k) => `<kbd class="kbd">${k}</kbd>`).join('or') : lead ? mouse('l') : ''}<b>${esc(rest[0].toUpperCase() + rest.slice(1))}</b></span>`;
  });
  return own.join('') + (still ? '' : `<span>${mouse('m')}<b>Pan, wheel zooms</b></span><span>${mouse('r')}<b>Menu</b></span>`);
}
// The Google fonts in the font list, each shown in its own letters: only the letters
// of its name are fetched, under a name of their own so the full font is not taken for them.
const fontPics = new Set();
async function showFont(f) {
  if (fontPics.has(f)) return;
  fontPics.add(f);
  try {
    const res = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(f)}&text=${encodeURIComponent(f)}&display=swap`);
    if (!res.ok) return;
    const st = document.createElement('style');
    st.textContent = (await res.text()).replace(/font-family:[^;]+;/g, `font-family: "list ${f.replace(/["\\]/g, '')}";`);
    document.head.append(st);
  } catch { fontPics.delete(f); } // offline: its name in the app's own font
}

export function initUI(app, actions, version) {
  // The pane beside the sheet: the list (Layers, and what the other tabs have in its place) and
  // the settings of what is picked, with a bar between them to share out the height. Its cog has
  // how it is laid out, kept in this browser. layout: top | under | side; split: the list's share
  // of the height, null for the usual one; shut: the half put away while they are side by side.
  const pane = { layout: 'top', side: 'right', open: 'several', saved: 'card', split: null, shut: '' };
  try { Object.assign(pane, JSON.parse(localStorage.getItem('next-pane') || '{}')); } catch { /* as it comes */ }
  const keepPane = () => { try { localStorage.setItem('next-pane', JSON.stringify(pane)); } catch { /* kept for this visit */ } };
  const panels = {}, dock = $('dock');
  for (const key of PANELS) {
    const p = document.createElement('section');
    p.className = 'panel';
    p.dataset.panel = key;
    p.innerHTML = '<header><h2></h2></header><div class="body"></div>';
    panels[key] = p;
    dock.append(p);
  }
  panels.props.insertAdjacentHTML('beforeend', '<div class="savedbar" hidden></div>');
  panels.layers.insertAdjacentHTML('afterend', '<div class="grip" title="Drag to resize" aria-hidden="true"></div>');
  const paneBtns = document.createElement('div');
  paneBtns.className = 'panebtns';
  paneBtns.innerHTML = `<button type="button" class="icon" data-cog aria-label="Layout of this pane" title="Layout" aria-expanded="false">${svg('cog')}</button><button type="button" class="icon arrow" data-act="show:pane">${svg('chev')}</button>`;
  panels.props.querySelector('header').insertAdjacentHTML('beforeend', `<button type="button" class="icon arrow" data-act="half:props">${svg('chev')}</button>`);
  const cog = document.createElement('div');
  cog.className = 'cog';
  cog.hidden = true;
  dock.append(cog);
  // Side by side, each half can be put away by itself. Properties comes back while a job runs in
  // it, since its Done and Cancel are there, and a tutorial has both.
  const aside = () => pane.layout === 'side' && !app.touring;
  const paneOn = () => app.show.pane || (aside() && !!job());
  const isShut = (half) => aside() && (half === 'props' ? pane.shut === 'props' && !job() : pane.shut === 'layers' || !app.show.pane);
  function toggleHalf(half) {
    const back = isShut(half);
    if (!back && pane.shut && pane.shut !== half) return run('show:pane'); // the last one open: the whole pane goes, and comes back as it was
    if (!back) pane.shut = half; else if (pane.shut === half) pane.shut = '';
    keepPane();
    if (back && !app.show.pane) return run('show:pane');
    refresh();
  }
  // everything about the pane that is not its contents: where things sit, and whether it is there
  function drawPane() {
    const on = paneOn(), first = pane.layout === 'under' ? panels.props : panels.layers;
    dock.className = `dock lay-${pane.layout}${pane.side === 'left' ? ' onleft' : ''}${on ? '' : ' hid'}${on && (isShut('layers') || isShut('props')) ? ' half' : ''}`;
    dock.closest('.app').classList.toggle('paneleft', pane.side === 'left');
    if (pane.split) dock.style.setProperty('--split', pane.split + '%'); else dock.style.removeProperty('--split');
    for (const key of PANELS) { panels[key].hidden = !on; panels[key].classList.toggle('shut', on && isShut(key)); }
    const home = on ? first.querySelector('header') : dock;
    if (paneBtns.parentElement !== home) home.append(paneBtns);
    const point = (arrow, open, what, key = '') => { // which way an arrow points, and what it says
      arrow.classList.toggle('back', (pane.side === 'left') === open);
      const says = `${open ? 'Hide' : 'Show'} ${what}`;
      if (arrow.dataset.said === undefined) arrow.title = says + key;
      arrow.setAttribute('aria-label', says);
    };
    const halves = on && aside(), arrow = paneBtns.querySelector('.arrow'), own = panels.props.querySelector('header > .arrow');
    arrow.dataset.act = halves ? 'half:layers' : 'show:pane';
    if (halves) point(arrow, !isShut('layers'), listName()); else point(arrow, on, 'the pane', ' (Tab)');
    own.hidden = !halves || !!job();
    point(own, !isShut('props'), 'Properties');
    paneBtns.querySelector('[data-cog]').setAttribute('aria-expanded', !cog.hidden);
    if (cog.hidden) return;
    const pick = (key, title, opts, now, tip = '') => `<div class="field"${tip ? ` title="${tip}"` : ''}><span>${title}</span><div class="seg">${opts.map(([v, name]) => `<button type="button" data-cfg="${key}" data-v="${v}" aria-pressed="${v === now}">${name}</button>`).join('')}</div></div>`;
    cog.innerHTML =
      `<div class="field"><span>Layout</span><div class="lays">${[['top', 'Layers on top'], ['under', 'Properties on top'], ['side', 'Side by side']].map(([v, name]) => `<button type="button" data-cfg="layout" data-v="${v}" aria-pressed="${pane.layout === v}">${svg('lay-' + v)}${name}</button>`).join('')}</div></div>` +
      pick('side', 'Side of the screen', [['left', 'Left'], ['right', 'Right']], pane.side) +
      pick('open', 'Open cards', [['one', 'One at a time'], ['several', 'Several']], pane.open, 'How many cards stay open in Properties') +
      pick('saved', 'Saved colours', [['card', 'In the Colour card'], ['always', 'Always showing']], pane.saved, 'Where your saved colours show');
  }
  function setPane(key, v) {
    pane[key] = v;
    if (key === 'layout') pane.split = null;
    if (key === 'open' && v === 'one') { // the first one open stays
      const first = panels.props.querySelector('.card[open]');
      openFolds.clear();
      if (first) openFolds.add(first.id);
    }
    keepPane();
    refresh();
  }
  // the bar between the two halves
  dock.querySelector('.grip').addEventListener('pointerdown', (e) => {
    const g = e.target, y = e.clientY, h = panels.layers.offsetHeight, all = dock.clientHeight, way = pane.layout === 'under' ? -1 : 1;
    g.setPointerCapture(e.pointerId);
    const move = (m) => { pane.split = Math.round(Math.max(90, Math.min(all - 180, h + (m.clientY - y) * way)) / all * 1000) / 10; dock.style.setProperty('--split', pane.split + '%'); };
    g.addEventListener('pointermove', move);
    g.addEventListener('lostpointercapture', () => { g.removeEventListener('pointermove', move); keepPane(); }, { once: true });
  });

  // ---------- menus ----------
  const SIM_TIP = 'Turns Live on. Not saved or exported';
  // [label, shortcut, action, { off, tick, tip }]
  const hasLayer = () => app.sel !== null && !isBottom(app.sel) && !actions.swatchAt(app.sel);
  // what can be done to the selected shapes as shapes, and whether each applies now
  const shapeCan = () => {
    const ls = actions.selectedLayers(), fills = ls.filter((l) => l.type === 'fill' && !l.specOnly && !l.pattern), one = ls.length === 1 ? ls[0] : null;
    const parts = one && !one.pattern && Array.isArray(one.pts) && one.pts.some((q) => q.m);
    return { merge: ls.length > 1, wrap: fills.length > 0 && fills.length === ls.length, split: !!parts, fillIn: !!parts && hasInner(one.pts) };
  };
  const shapeItems = () => {
    const can = shapeCan();
    return [['Shape', '', '', { sub: [['Merge', 'Ctrl+E', 'merge', { off: !can.merge }], ['Wrap', '', 'wrap', { off: !can.wrap }], ['Split', '', 'split', { off: !can.split }], ['Fill in', '', 'fillIn', { off: !can.fillIn }]] }]];
  };
  const layerItems = () => [
    ['Copy', 'Ctrl+C', 'copy', { off: !hasLayer() }], ['Paste', 'Ctrl+V', 'paste', { off: !app.clipboard || (app.mode === 'parts' && !app.board) }], ['Duplicate', 'Ctrl+D', 'duplicate', { off: !hasLayer() }], 0,
    ['Arrange', '', '', { sub: [['Bring to front', 'Ctrl+Shift+]', 'front', { off: !hasLayer() }], ['Bring forward', 'Ctrl+]', 'forward', { off: !hasLayer() }],
      ['Send backward', 'Ctrl+[', 'backward', { off: !hasLayer() }], ['Send to back', 'Ctrl+Shift+[', 'back', { off: !hasLayer() }]] }], 0,
    ['Save to library', '', 'saveShape', { off: ((actions.selected() || {}).type !== 'fill' || !!actions.selected().pattern) && actions.selectedLayers().length < 2 }],
    ...(app.stickersOn && !app.stickerPage ? [['Make into sticker…', '', 'makeSticker', { off: app.mode !== 'paint' || !actions.selectedLayers().some((l) => !l.specSrc), tip: 'Keeps it in Library › Stickers with its finishes, and puts the sticker in its place' }]] : []),
    ['Export PNG', '', 'exportLayerPng', { off: !hasLayer() }],
    ...(app.zonesAsk ? [['Make exclusion zone', '', 'makeZone', { off: !hasLayer(), tip: 'Everything this layer covers becomes the exclusion zone for this car' }]] : []),
    ...shapeItems(), 0,
    app.stickerPage ? 0 : ['Mirrored', 'Ctrl+M', 'mirror', { off: !hasLayer() || app.mode === 'parts', needs: 1, tick: !!(actions.selected() || {}).mirrored }],
    ['Clip to layer below', 'Ctrl+Alt+G', 'clip', { off: !hasLayer() || (!actions.clipped() && !actions.clipBelow()), tick: !!actions.clipped() }],
    ['Flip', '', '', { sub: [['Left/Right', '', 'flipH', { off: !hasLayer() }], ['Top/Bottom', '', 'flipV', { off: !hasLayer() }]] }], ...(app.stickerPage ? [] : [['Trim', '', 'trim', { off: !hasLayer() || app.mode === 'parts', needs: 1 }]]), 0,
    ['Delete', 'Del', 'remove', { off: !hasLayer() }],
  ];
  // the right-click menu: what is wanted most, the rest under More
  const ctxItems = (...more) => {
    const all = layerItems().filter(Boolean), named = (n) => all.find((it) => it[0] === n), arrange = named('Arrange')[3].sub, top = ['Copy', 'Paste', 'Duplicate', 'Arrange', 'Mirrored', 'Clip to layer below', 'Delete', 'Shape'];
    return [named('Copy'), named('Paste'), named('Duplicate'), 0, arrange[1], arrange[2], ...(named('Mirrored') ? [named('Mirrored')] : []), named('Clip to layer below'), 0,
      ['More', '', '', { sub: [arrange[0], arrange[3], 0, ...all.filter((it) => !top.includes(it[0])), 0, ...named('Shape')[3].sub, ...more] }], 0, named('Delete')];
  };
  const layerItem = (n) => layerItems().find((it) => it && it[0] === n);
  const PREFS = ['Preferences…', '', 'preferences', { tip: 'Your customer number, your folders, and the light or dark look' }];
  const menuDefs = () => ({
    File: app.mapperPage ? [ // no livery is open or kept there
      ['Open blank template…', '', 'pickTemplate', { tip: "The car's template from Trading Paints (PSD is best). The map of the last one is saved first" }],
      ['Get a template…', '', 'getTemplate', { tip: "Where to download your car's template" }], 0,
      ['Choose maps folder…', '', 'pickMaps', { tip: 'Where the maps made here are saved' }],
      ['Save map', 'Ctrl+S', 'save', { tip: 'Every change is saved by itself. This saves it right now', needs: 1 }], 0,
      ['Car setup…', '', 'carSetup', { tip: 'Which car the map is for, so Live can put it on the car' }], 0,
      PREFS,
    ] : app.stickerPage ? [
      ['New', '', 'newSticker', { tip: 'Start an empty sticker' }],
      ['Open…', '', 'pickSticker', { tip: 'A sticker saved in your library' }],
      ['Save', 'Ctrl+S', 'save', { tip: 'Keep it in Library › Stickers' }],
      ['Save a copy…', '', 'copySticker', { tip: 'Keep it as another sticker, and carry on with that one' }], 0,
      ['Import sticker…', '', 'pickStickerFile', { tip: 'A .sticker file someone sent you: it goes in Library › Stickers' }],
      ['Export sticker…', '', 'exportSticker', { tip: 'Download it as one .sticker file, to send to someone' }],
      ['Import colour palette…', '', 'pickPalette', { tip: "A palette file: its colours join this sticker's saved colours" }], 0,
      PREFS,
    ] : [
      ['New', '', 'newLivery', { tip: 'Start an empty livery. The one open now stays in Open › From this browser…' }],
      ['Open', '', '', { sub: [
        ['From this browser…', '', 'open', { tip: 'Liveries saved in this browser\'s storage' }],
        ['From a file…', '', 'pickLivery', { tip: 'An .overspray file: a livery exported from Overspray on this or another computer' }],
      ] }],
      ['Save', 'Ctrl+S', 'save', { tip: 'Save to browser storage' }], 0,
      ['Open blank template…', '', 'pickTemplate', { tip: "The car's template from Trading Paints (PSD is best): its panels and lines" }],
      ['Get a template…', '', 'getTemplate', { tip: "Where to download your car's template" }],
      ['Car setup…', '', 'carSetup', { tip: 'Which car this livery is for, or a helmet or suit' }], 0,
      ['Import', '', '', { sub: [
        ['Layered paint (PSD, XCF)…', '', 'pickPaint:layered', { tip: 'Each layer in the file comes in as a layer of its own, under the ones already here' }],
        ['Flat paint (TGA, PNG)…', '', 'pickPaint:flat', { tip: 'A finished paint comes in as one layer, under the ones already here' }], 0,
        ['Colour palette…', '', 'pickPalette', { tip: "A palette file: its colours join this livery's saved colours" }],
        ...(app.stickersOn ? [['Sticker…', '', 'pickStickerFile', { tip: 'A .sticker file someone sent you: it goes in Library › Stickers' }]] : []),
        ['Overspray library…', '', 'pickLibraryFile', { tip: 'A library file exported from Overspray: what is not in your library yet is added to it' }],
      ] }],
      ['Export', '', '', { sub: [
        ['TGA', '', 'exportTga', { tip: 'Download the paint as a TGA file, to copy into iRacing yourself' }],
        ['PNG', '', 'exportPng', { tip: 'Download the paint as a picture' }],
        ['Overspray livery', '', 'exportLivery', { tip: 'Download this livery as one .overspray file, every layer and spec area in it, to keep or open elsewhere' }],
        ['Overspray library', '', 'exportLibrary', { tip: 'Download everything in your library as one file, to keep or to bring into another browser' }],
      ] }], 0,
      ['Save to iRacing', '', 'saveIracing', { tip: 'Writes the paint and spec map into the linked folder; iRacing shows it on the car' }],
      ['Send to Trading Paints', '', 'sendTp', { tip: 'Upload it to Trading Paints so other drivers see it' }], 0,
      PREFS,
    ],
    Edit: [
      ['Undo', 'Ctrl+Z', 'undo', { off: !app.canUndo }], ['Redo', 'Ctrl+Y', 'redo', { off: !app.canRedo }], 0,
      ...['Copy', 'Paste', 'Duplicate', 'Delete'].map(layerItem), 0, // the rest of what a layer can do is in the right-click menu
      ['Select all', 'Ctrl+A', 'selectAll'],
      ['Group', 'Ctrl+G', 'group', { off: actions.selectedLayers().length < 2 }],
      ['Ungroup', 'Ctrl+Shift+G', 'ungroup', { off: !actions.selectedLayers().some((l) => l.groupId) }],
      ...(app.mapperPage ? [] : [0,
        [app.stickerPage ? 'Sticker colours…' : 'Livery colours…', '', 'liveryColours', { tip: `Every colour in this ${app.stickerPage ? 'sticker' : 'livery'}, to change them in one go` }],
        ['Palettes…', '', 'openPalettes', { tip: 'Named colour sets you can keep and use again' }]]),
    ],
    View: [
      ['Layers and Properties', 'Tab', 'show:pane', { tick: app.show.pane }],
      ['Fit to screen', 'F', 'fit'], 0,
      ...(app.stickerPage ? [] : [['Panel outlines', '', 'show:outlines', { tick: app.show.outlines, needs: 1 }], ['Template lines', '', 'show:lines', { tick: app.show.lines, needs: 1 }], ['Mesh', '', 'show:mesh', { tick: app.show.mesh, needs: 1 }], 0,
      ['Exclusion zone', '', '', { sub: [
        ['Show', '', 'toggleZone', { tick: actions.zoneOn(), needs: 1, tip: 'Shows where a league\'s broadcast decals go, so you can keep your paint clear of them' }],
        ['League…', '', 'pickZoneLeague', { needs: 1, tip: 'Pick which league\'s exclusion zone to show' }],
        ...(app.zonesAsk ? [['Submit…', '', 'submitZone', { off: !(app.zone && app.zone.zones), tip: 'Send the exclusion zone on show to the shared library, through GitHub' }]] : []),
      ] }],
      ['Kit decals', '', '', { sub: [
        ['Off', '', 'kitSet:-1', { tick: !app.show.kitDecals, needs: 1, off: !actions.kitSets() }],
        ...actions.kitSetNames().map((n, i) => [esc(n), '', 'kitSet:' + i, { tick: app.show.kitDecals && actions.kitSetOn() === i, needs: 1, tip: i ? 'Decals the template keeps hidden, for another series. Only a view: never painted' : 'The decals the template shows. Only a view: never painted' }]),
      ] }],
      ['Number and sponsor boxes', '', 'show:kitBoxes', { tick: app.show.kitBoxes, needs: 1, off: !actions.hasBoxes(), tip: 'Shows where the template says the number (orange) and sponsor (blue) decals go' }], 0,
      ['Show in sim', '', '', { sub: [
        ['Map', 'C', 'toggleGuide', { tick: actions.guideOn(), needs: 1, tip: 'Paints the map onto the car. Pick which parts on the Map tab, under Sim. ' + SIM_TIP }],
        ['Exclusion zone', '', 'toggleZoneOnCar', { tick: actions.zoneOnCar(), needs: 1, tip: 'Paints the exclusion zone onto the car, so you can see it in the sim. ' + SIM_TIP }],
        ['Kit decals', '', 'toggleKitOnCar', { tick: actions.kitOnCar('decals'), needs: 1, off: !actions.kitSets(), tip: `Paints the kit decals on show onto the car, so you can see them in the sim. ${SIM_TIP}` }],
        ['Number and sponsor boxes', '', 'toggleBoxesOnCar', { tick: actions.kitOnCar('boxes'), needs: 1, off: !actions.hasBoxes(), tip: `Paints the number and sponsor boxes onto the car, so you can see them in the sim. ${SIM_TIP}` }],
      ] }], 0]),
      ['Theme', '', '', { sub: [['Light', '', 'theme:light', { tick: app.theme === 'light' }], ['Dark', '', 'theme:dark', { tick: app.theme === 'dark' }], ['Match system', '', 'theme:system', { tick: app.theme === 'system' }]] }],
      ['Accent colour', '', '', { sub: ACCENTS.map(([k, name]) => [name, '', 'accent:' + k, { tick: app.accent === k }]) }],
    ],
    Help: [...(app.mapperPage || app.stickerPage ? [] : [['Tutorials', '', '', { sub: [['Getting set up', '', 'tour', { tip: 'The screen dims and walks you through the tabs, a template, Live and your first painted panel' }], ['Painting', '', 'tour:painting', { tip: 'The tools on the left, picking a colour, and the spec map' }], ['Maps', '', 'tour:maps', { tip: 'Finding a map for your car, or making one: pairs, centrelines and links' }], ['Gradients', '', 'tour:gradients', { tip: 'The car gradient: one fade along the whole car, and which panels sit where' }], ['Library', '', 'tour:library', { tip: 'Your pictures and shapes, and searching for icons' }], ['Drawing shapes', '', 'tour:shapes', { tip: 'Drawing a shape of your own and keeping it in the library' }]] }], 0]), ['Keyboard shortcuts…', 'F1', 'shortcuts'], ["What's new…", '', 'whatsnew', { tip: 'What changed in each version' }], ['About…', '', 'about']],
  });
  const itemHtml = (it) => {
    if (!it) return '<hr>';
    const [label, key, act, o = {}] = it;
    // a submenu: opens beside its row on hover, or on a tap (focus)
    if (o.sub) return `<div class="submenu"><button type="button" class="subhead" aria-haspopup="true"><span>${label}</span><kbd aria-hidden="true">›</kbd></button><div class="drop">${o.sub.map(itemHtml).join('')}</div></div>`;
    const cls = 'tick' in o ? (o.tick ? 'tick' : 'notick') : '';
    const bare = o.needs && !app.doc.template, tip = bare ? NEEDS : o.tip;
    return `<button data-act="${act}" class="${cls}"${o.off || bare ? ' disabled' : ''}${tip ? ` title="${tip}"` : ''}><span>${label}</span><kbd>${key}</kbd></button>`;
  };
  function drawMenus() {
    const open = document.querySelector('.menu.open')?.dataset.menu;
    $('menus').innerHTML = Object.entries(menuDefs()).map(([name, items]) =>
      `<div class="menu${name === open ? ' open' : ''}" data-menu="${name}"><button aria-haspopup="true">${name}</button><div class="drop"${name === open ? '' : ' hidden'}>${items.map(itemHtml).join('')}</div></div>`).join('');
  }
  const closeMenus = () => document.querySelectorAll('.menu.open').forEach((m) => { m.classList.remove('open'); m.querySelector('.drop').hidden = true; });

  // ---------- the strip, modes, hint ----------
  // a band's width and its two ends: the one about to be drawn, or one on the sheet
  const bandHtml = (id, width, ends) => slider(id, 4, Math.max(300, Math.ceil(width)), width, 'Width', 'How wide the band is, in pixels') +
    [['start', 'Start'], ['end', 'End']].map(([k, label]) => field(label, `<select id="${id}-${k}" title="The shape of the end where the band ${k}s">${Object.entries(BAND_ENDS).map(([v, name]) => `<option value="${v}"${ends[k] === v ? ' selected' : ''}>${name}</option>`).join('')}</select>`)).join('');
  // what the armed tool draws with, or '' for a tool with nothing to choose
  function toolOpts() {
    // the plain shapes in a row, under each one its round-cornered version,
    // and under that its hollow version (a gap where there is none)
    const pick = (k) => (k ? `<button type="button" class="tool" data-kind="${k}" title="${SHAPES[k]}" aria-label="${SHAPES[k]}" aria-pressed="${app.shapeKind === k}">${svg(k)}</button>` : '<span></span>');
    if (app.tool === 'shape') return `<div class="shapes" style="grid-template-columns:repeat(${PLAIN_SHAPES.length}, 1fr)">${[PLAIN_SHAPES, PLAIN_SHAPES.map(roundedOf), PLAIN_SHAPES.map(hollowOf)].map((row) => row.map(pick).join('')).join('')}</div>`;
    if (app.tool === 'band') return bandHtml('f-band', app.bandWidth, app.bandEnds);
    if (app.tool === 'stamp') return field('Shape', `<select id="f-stamp" title="What each click stamps">${motifOptions(app.stamp.key)}</select>`) + slider('f-stamp-size', 10, 600, app.stamp.size, 'Size', 'How big each stamp is, in pixels');
    return '';
  }
  function drawChrome() {
    drawMenus();
    const why = $('m-carnote'); // Live came on, went off or paused: only this line of the Map panel follows
    if (why) { why.textContent = carNote(); why.hidden = !why.textContent; }
    const nm = $('doc-name');
    nm.hidden = !app.projectId && !app.stickerPage;
    if (document.activeElement !== nm) nm.value = app.doc.name || '';
    if (app.stickerPage) {
      nm.setAttribute('aria-label', 'Sticker name');
      $('btn-back').hidden = false;
    }
    const bare = !app.doc.template;
    $('modes').innerHTML = [['map', 'Map', bare ? NEEDS : 'Which panel is which, their twins and where they meet'], ['paint', 'Paint', 'Shapes, text and logos'], ['parts', 'Parts', bare ? NEEDS : app.doc.target === 'car' ? 'Mirrors, door handles, name plate, pit box and pitboard' : 'The small parts with a colour of their own'], ['finish', 'Spec', 'Finishes: gloss, satin, matte, metallic, chrome and more']].filter(([id]) => (id !== 'finish' || app.doc.target === 'car') && (!app.stickerPage || id === 'paint' || id === 'finish')).map(([id, name, tip]) =>
      `<button data-mode="${id}"${tip ? ` title="${tip}"` : ''}${bare && (id === 'map' || id === 'parts') ? ' disabled' : ''} aria-pressed="${app.mode === id}">${name}</button>`).join('');
    const strip = app.workshop ? SHAPE_TOOLS : app.stickerPage ? (app.mode === 'finish' ? STICKER_FINISH_TOOLS : STICKER_TOOLS) : app.mode === 'map' ? MAP_TOOLS : app.mode === 'finish' ? FINISH_TOOLS : app.mode === 'parts' ? (app.board ? BOARD_TOOLS : PART_TOOLS) : TOOLS;
    const attrs = (id) => `data-tool="${id}" aria-label="${TIPS[id][0]}"${bare && PANEL_TOOLS.includes(id) ? ' aria-disabled="true"' : ''} aria-pressed="${id === (actions.groupEditing() && app.tool === 'mpick' ? 'mgroup' : app.tool)}"`;
    $('tools').innerHTML = strip.map(([name, ids]) => `<div class="tgrp"${name ? ` role="group" aria-label="${name}"` : ''}><div class="tpair">${ids.map((id) => `<button class="tool" ${attrs(id)}>${svg(id)}</button>`).join('')}</div>${name ? `<div class="gname" aria-hidden="true">${name}</div>` : ''}</div>`).join('<hr>');
    // The tool's own choices are the first card in the pane. Without Properties (hidden, or while
    // a shape is drawn) they sit beside the strip.
    const opts = $('toolopts'), own = app.workshop || !paneOn() || isShut('props') ? toolOpts() : '';
    opts.hidden = !own;
    opts.innerHTML = own;
    const btn = $('tools').querySelector('.tool[aria-pressed="true"]');
    if (btn && own) { // level with the button it belongs to
      const r = btn.getBoundingClientRect();
      opts.style.top = Math.max(4, r.top + r.height / 2 - $('stage').getBoundingClientRect().top - opts.offsetHeight / 2) + 'px';
    }
    // drawing a shape: its window's own buttons follow what is selected
    if (app.workshop) { const can = shapeCan(); for (const k of ['wrap', 'split', 'fillIn']) $('sb-' + k).disabled = !can[k]; }
    $('hint').innerHTML = hintHtml(actions.hint(), !!app.workshop);
    const live = $('btn-live');
    live.setAttribute('aria-pressed', app.live);
    const paused = app.live && app.liveBad;
    const outside = app.live && !paused && app.liveOutside; // something else changed the car's files: Live put them back
    live.classList.toggle('bad', paused);
    live.classList.toggle('warn', !!outside);
    live.innerHTML = `<i></i>${paused ? 'Live paused' : app.live ? 'Live is on' : 'Live is off'}`;
    live.title = paused ? 'Click to reconnect to the iRacing paints folder'
      : outside ? `Another app (Trading Paints, maybe) changed ${outside.names.join(' and ')}. Live put Overspray's back at ${outside.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
      : 'Send every change to the car in iRacing';
    drawPane();
  }

  // ---------- panels ----------
  const swatch = (l) => {
    if (l.car) return `background:${carCss(l.car.blocks)}`;
    if (l.type === 'fill' && l.color) return `background:${esc(l.color)}`;
    // ponytail: the layer's own picture as the swatch; skip the very large ones
    if (l.src && l.src.length < 300000 && /^data:image\/[\w+.-]+;base64,[\w+/=]+$/.test(l.src)) return `background-image:url(${l.src})`;
    return 'background:var(--hover)';
  };
  // room at the left for the arrows, in a list where something folds
  const gutted = (html) => (html.includes('class="twist"') ? `<div class="gut">${html}</div>` : html);
  const clipMark = (l) => { const to = actions.clipOf(l); return to ? `<span class="clipto" title="Clipped to ${esc(to.name)}: it only shows there">${svg('clip')}</span>` : ''; };
  const layerRow = (l) => `<div class="row${actions.selectedLayers().includes(l) ? ' sel' : ''}${l.groupId || app.mode === 'parts' ? ' grouped' : ''}" data-layer="${esc(l.id)}" draggable="true">${clipMark(l)}<span class="sw" style="${swatch(l)}"></span><span class="name">${esc(l.name)}</span>${l.mirrored ? '<span class="tags"><i title="Mirrored">⇄</i></span>' : ''}<button class="rowx" data-del="${esc(l.id)}" title="Delete" aria-label="Delete ${esc(l.name)}">${svg('close')}</button><button class="eye${l.visible ? '' : ' off'}" data-eye="${esc(l.id)}" title="Show or hide" aria-label="Show or hide ${esc(l.name)}">${svg('eye')}</button></div>`;
  function layersHtml() {
    const d = app.doc;
    const picked = new Set(actions.selectedLayers().map((l) => l.id));
    const groups = new Map((d.groups || []).map((g) => [g.id, g]));
    const shown = [...d.layers].reverse().filter((l) => !isArea(l) && !boardOf(d, l)); // an area is Finish mode's, and what is on a board the Parts tab's: they show there
    // A group is one row when it is folded: its name, its colours in the swatch,
    // and how many layers it holds. Unfolded, that row heads its layers.
    const head = (g, ms) => {
      const cols = [...new Set(ms.map((l) => layerColour(l)).filter(Boolean))].slice(0, 4), n = cols.length;
      const sw = n ? `background:linear-gradient(90deg, ${cols.map((c, i) => `${esc(c)} ${i / n * 100}% ${(i + 1) / n * 100}%`).join(', ')})` : swatch(ms[0]);
      const seen = ms.some((l) => l.visible), parts = g.id === PARTS && app.doc.target === 'car', open = !g.collapsed && !parts;
      return `<div class="row grouped ghead${ms.some((l) => picked.has(l.id)) ? ' sel' : ''}" data-layer="${esc(ms[0].id)}" data-group="${esc(g.id)}" draggable="true" title="${parts ? 'The car\'s parts that have a colour of their own. Click it to open the Parts tab' : `A group of ${ms.length} layers. Double-click its name to rename it.`}">` +
        (parts ? '' : `<button class="twist" data-fold="${esc(g.id)}" aria-expanded="${open}" title="${open ? 'Fold it to one row' : 'Show its layers'}" aria-label="${open ? 'Fold' : 'Unfold'} ${esc(g.name)}">${svg('chev')}</button>`) +
        `<span class="sw" style="${sw}"></span><span class="name">${esc(g.name)}</span><span class="count">${ms.length}</span>` +
        `<button class="rowx" data-delg="${esc(g.id)}" title="Delete the group and its layers" aria-label="Delete ${esc(g.name)}">${svg('close')}</button><button class="eye${seen ? '' : ' off'}" data-eyeg="${esc(g.id)}" title="Show or hide" aria-label="Show or hide ${esc(g.name)}">${svg('eye')}</button></div>`;
    };
    const rows = [], headed = new Set();
    for (const l of shown) {
      const g = l.groupId && groups.get(l.groupId);
      if (g && !headed.has(g.id)) { headed.add(g.id); rows.push(head(g, shown.filter((x) => x.groupId === g.id))); }
      if (!g || (!g.collapsed && !(g.id === PARTS && d.target === 'car'))) rows.push(layerRow(l));
    }
    if (!d.clear) rows.push(`<div class="row${app.sel === 'base' ? ' sel' : ''}" data-layer="base"><span class="sw" style="background:${esc(d.baseColor)}"></span><span class="name">Base coat</span></div>`);
    else { // a sticker has no base coat: at the bottom is the border round it
      const cs = borderColours(d), n = cs.length;
      const sw = n ? stripes(cs) : 'border-style:dashed';
      rows.push(`<div class="row${app.sel === 'border' ? ' sel' : ''}" data-layer="border" title="A line round the whole sticker"><span class="sw" style="${sw}"></span><span class="name">Border</span>${n ? '' : '<span class="count">Off</span>'}</div>`);
    }
    return gutted(rows.join(''));
  }
  const field = (label, html) => `<label class="field"><span>${label}</span>${html}</label>`;
  // Across, or from the middle: which way the fade line runs. Shown with
  // the paint's fade.
  // A pattern can also fade along arrows drawn on its panels.
  const alongOn = (l) => !!l.pattern && !!l.along && l.along.on;
  const fadeWay = (l) => {
    const now = alongOn(l) ? 'along' : fadeStyleOf(l);
    return `<div class="seg">${[['linear', 'Across', ''], ['radial', 'From the middle', ''], ...(l.pattern ? [['along', 'Along the car', 'Draw arrows on the panels: the fade follows them, from the first to the last']] : [])]
      .map(([k, name, tip]) => `<button data-fade="${k}" aria-pressed="${k === now}"${tip ? ` title="${tip}"` : ''}>${name}</button>`).join('')}</div>`;
  };
  const aimHtml = (l) => (!alongOn(l) ? `<div class="note">Drag the two dots ${l.pattern ? '' : 'on the shape '}to aim it</div>`
    : `<div class="acts"><button class="btn full" data-act="openAlong" title="Which way each panel fades, and which part of the fade it gets">Edit arrows… · ${l.along.lines.length}</button></div>`);
  // a colour: its square (which opens the pop-up), its code to type, and whatever follows it
  const colourRow = (id, hex, attrs, label, more = '') => `<div class="crow"><input id="${id}" type="color" value="${esc(hex)}" ${attrs} aria-label="${label}"><input class="hex" data-hexfor="${id}" type="text" value="${esc(hex.toUpperCase())}" maxlength="7" spellcheck="false" autocomplete="off" title="Type or paste a colour code" aria-label="${label}: its code"${/\bdisabled\b/.test(attrs) ? ' disabled' : ''}>${more}</div>`;
  // A shape's paint can fade to a second colour, or to nothing.
  // `l`: the shape whose settings show (the first, when several are selected).
  // Its colours are handles on a bar; the one picked has its own row under it.
  // fadeAt: which that is, a number among the ones in between, or 'end'. The first
  // is the layer's own colour, which has the row at the top of the card.
  let fadeAt = 'end', fadeOf = null;
  const fadeOut = (l) => typeof l.color2 === 'string' && l.color2.length === 9 && l.color2.endsWith('00');
  const fadeCss = (l) => [`${l.color} 0%`, ...(l.stops || []).map((o) => `${o.color} ${o.at * 100}%`), `${l.color2 || '#ffffff'} 100%`].map(esc).join(', ');
  function fadeHtml(l) {
    const fading = l.fillType === 'linear' || l.fillType === 'radial', stops = l.stops || [], out = fadeOut(l);
    if (fadeOf !== l.id) { fadeOf = l.id; fadeAt = 'end'; }
    if (fadeAt !== 'end' && !stops[fadeAt]) fadeAt = 'end';
    const handle = (k, at, c, name) => `<button type="button" class="stop" data-stop="${k}"${typeof k === 'number' ? '' : ' data-end'} aria-pressed="${k === fadeAt}" style="left:${at * 100}%;--c:${esc(c)}" title="${name}" aria-label="${name}"></button>`;
    return `<label class="switch" title="The paint fades to a second colour, or to nothing">Fade<input id="f-fade" type="checkbox"${fading ? ' checked' : ''}></label>` + (!fading ? '' :
      fadeWay(l) +
      `<div class="fader"><div class="fbar" style="--g:${fadeCss(l)}">${handle('own', 0, l.color, 'Its own colour: the one above')}${stops.map((o, k) => handle(k, o.at, o.color, 'Drag it along the fade, or click it for its colour')).join('')}${handle('end', 1, l.color2 || '#ffffff', 'What it fades to')}</div>` +
      `<button type="button" class="addsq" data-act="addFadeColour" title="Add a colour for the fade to pass through on the way" aria-label="Add a colour to the fade"${stops.length < 8 ? '' : ' disabled'}>${svg('plus')}</button></div>` +
      (fadeAt === 'end' ? (out ? '' : colourRow('f-fade-to', hexOf(l.color2 || '') || '#ffffff', '', 'The colour it fades to')) +
        `<label class="switch" title="It wears off, and what is under it shows">Fade to nothing<input id="f-fade-out" type="checkbox"${out ? ' checked' : ''}></label>`
        : colourRow(`f-stop-c${fadeAt}`, hexOf(stops[fadeAt].color) || '#ffffff', `data-fstop="${fadeAt}"`, `Colour ${fadeAt + 2} of the fade`, `<button type="button" class="rowx" data-fstopdrop="${fadeAt}" title="Take this colour out" aria-label="Take this colour out">${svg('close')}</button>`)) +
      aimHtml(l));
  }
  // A pattern layer's Properties, and what shows while its panels are being
  // picked: that is a job (see job()), so nothing else is there until it is done.
  const pickingHtml = () => {
    const l = app.doc.layers.find((x) => x.id === app.picking.layer && x.pattern);
    return '<div class="note">Click panels to put the pattern on. Click one again to take it off.</div>' + howMany(l ? l.pattern.panels.length : 0) +
      '<div class="acts"><button class="btn" data-act="allPanels" title="Every panel with a linked edge">All panels</button></div>' + jobBtns('cancelPicking', 'endPicking', 'Its panels go back to what they were (Esc)');
  };
  // A job with steps takes over Properties until it is done, and the list above waits: choosing a pattern's
  // panels, making or changing a group, placing a part. → what it is called, or ''
  const job = () => (app.picking ? 'Choose panels' : app.mode !== 'map' ? '' : actions.groupEditing() ? (actions.groupEditing().was ? 'Change group' : 'New group') : app.tool === 'mplace' ? 'Place a part' : '');
  const howMany = (n) => `<b>${n ? `${n} panel${n > 1 ? 's' : ''} picked` : 'No panels picked yet'}</b>`;
  const jobBtns = (cancel, done, tip) => `<div class="acts"><button class="btn" data-act="${cancel}" title="${tip}">Cancel</button><button class="btn main" data-act="${done}" title="Enter does the same">Done</button></div>`;
  const choosePanels = (l) => `<div class="acts"><button class="btn full" data-act="choosePanels" title="Click panels on the sheet to add them or take them out"${l.locked ? ' disabled' : ''}>Choose panels · ${l.pattern.panels.length}</button></div>`;
  // every pattern as a small picture; the pictures are drawn once, as they are first wanted
  const patPics = new Map();
  const patternKinds = (l) => `<div class="ptiles">${PATTERNS.map((k) => `<button type="button" data-pat="${k.id}" aria-pressed="${l.pattern.id === k.id}"${l.locked ? ' disabled' : ''}><img alt=""${patPics.get(k.id) ? ` src="${patPics.get(k.id)}"` : ''}>${esc(k.name)}</button>`).join('')}</div>`;
  let patsBusy = false;
  async function drawPatterns() {
    if (patsBusy || !panels.props.querySelector('.ptiles')) return;
    patsBusy = true;
    for (const { id } of PATTERNS) {
      if (patPics.get(id)) continue;
      try { patPics.set(id, await patternPicture(id, '#3f4a57')); } catch { continue; } // offline: its name is still there
      const im = panels.props.querySelector(`[data-pat="${id}"] img`);
      if (im) im.src = patPics.get(id);
      await new Promise((ok) => setTimeout(ok, 0)); // the screen keeps up while they are drawn
    }
    patsBusy = false;
  }
  function patternSliders(l) {
    const s = (k, label, title) => slider(`f-pat-${k}`, ...PATTERN_LIMITS[k], l.pattern[k], label, title);
    return '<label class="switch" title="Colours the gaps instead of the shapes">Reverse<input id="f-pat-reverse" type="checkbox"' + (l.pattern.reverse ? ' checked' : '') + (l.locked ? ' disabled' : '') + '></label>' +
      s('size', 'Size', 'How big the pattern is') + s('turn', 'Rotate', 'Which way the pattern runs, on the largest panel. The others follow it') +
      `<div class="two">${s('dx', 'Across', 'Slides the pattern across the largest panel')}${s('dy', 'Down', 'Slides the pattern down the largest panel')}</div>`;
  }
  // its fade on the Spec tab: there is no second colour to fade to, only the finish under it
  const shineFade = (l) => `<label class="switch" title="This finish wears off into the one under it">Fade out<input id="f-fade" type="checkbox"${l.fillType !== 'solid' ? ' checked' : ''}></label>` +
    (l.fillType === 'solid' ? '' : fadeWay(l) + aimHtml(l));
  function patternHtml(l) {
    return fold('f-patc', 'Pattern', choosePanels(l) + patternKinds(l) + patternSliders(l), esc(patternKind(l.pattern.id).name)) +
      colourCard(l) + fold('f-place', 'Place', panelEdge(l)) + fold('f-look', 'Look', lookTail(l), pct(l));
  }
  // what every kind of layer has: how strong it is, and how it is laid over what is under it
  const pct = (l) => Math.round((l.opacity ?? 1) * 100) + '%';
  const blendOpts = (now) => BLENDS.map((set) => '<hr>' + set.map(([v, n]) => opt(v, n, now === v)).join('')).join('');
  const lookTail = (l) => slider('f-opacity', 0, 100, (l.opacity ?? 1) * 100, 'Opacity') +
    field('Blend', `<select id="f-blend" title="How it mixes with the paint under it. Multiply darkens, Screen lightens, Overlay does both">${opt('', 'Normal', !l.blend)}${blendOpts(l.blend)}</select>`) + clipHtml();
  // a group's own blend, opacity and mask (js/group.js), when the whole of it is picked; clip: with Clip to layer below, where no Look card has it
  const groupCard = (g, clip) => {
    const o = Math.round((g.opacity ?? 1) * 100), name = g.blend && g.blend !== 'normal' ? BLENDS.flat().find(([v]) => v === g.blend)[1] : '';
    return fold('f-glook', 'Group', slider('f-gopacity', 0, 100, o, 'Opacity', 'Fades the group as one picture') +
      field('Blend', `<select id="f-gblend" title="How the group mixes with the paint under it. Pass through: each layer mixes with it by its own blend. Normal: they mix only with one another">${opt('', 'Pass through', !g.blend)}${opt('normal', 'Normal', g.blend === 'normal')}${blendOpts(g.blend)}</select>`) +
      (g.mask ? `<div class="lrow"><label class="switch grow" title="Hides part of the group. It came in with the file, and moves with the group">Mask<input id="f-gmask" type="checkbox"${g.mask.off ? '' : ' checked'}></label><button class="btn" data-act="dropMask" title="Take the mask off for good. The whole group shows">Remove</button></div>` : '') +
      (clip ? clipHtml() : ''), [name, o + '%'].filter(Boolean).join(' · '));
  };
  const clipHtml = () => {
    const on = actions.selectedLayers().map(actions.clipOf).find(Boolean), to = on || actions.clipBelow();
    return !to ? '' : `<label class="switch" title="${on ? 'Clipped to' : 'Shows only where this layer is painted:'} ${esc(to.name)} (Ctrl+Alt+G)">Clip to layer below<input id="f-clip" type="checkbox"${on ? ' checked' : ''}></label>`;
  };
  // Repeat: the layer copied in a line, a grid, or scattered, from where it
  // is. `l`: the layer whose settings show (the first, when several are selected).
  function repeatHtml(l) {
    const r = l.repeat, way = r && r.way, grid = way === 'grid', scatter = way === 'scatter';
    const across = way === 'across' || grid, down = way === 'down' || grid;
    const out = (attr, k, what) => `<button type="button" class="mx" ${attr}="${k}" title="Take this ${what} out" aria-label="Take ${what} ${k + 2} out">${svg('close')}</button>`;
    const tile = (sh, k) => `<span class="mwrap"><span class="mtile" title="${esc(sh.kind === 'own' ? sh.name : SHAPES[sh.kind])}">${sh.kind === 'own' ? shapeSvg(sh) : svg(sh.kind)}</span>${out('data-repsdrop', k, 'shape')}</span>`;
    const several = r && (r.colors.length || r.shapes.length);
    // the layer's own colour and shape come first: changed or taken out like the others
    const ownColour = r ? hexOf(layerColour(l) || '') || '#ffffff' : '';
    const ownShape = !r || l.type !== 'fill' ? '' : l.shape === 'path' && Array.isArray(l.pts)
      ? shapeSvg({ pts: l.pts.map((q) => ({ x: q.x - l.rx, y: q.y - l.ry, ...(q.c ? { c: { x: q.c.x - l.rx, y: q.c.y - l.ry } } : {}), ...(q.m ? { m: true } : {}) })), w: l.rw, h: l.rh })
      : SHAPES[l.shape] ? svg(l.shape) : shapeSvg({ shape: l.shape, w: l.rw, h: l.rh });
    return fold('f-repfold', 'Repeat', `<label class="switch" title="Copies of this layer in a line, a grid or scattered">Repeat<input id="f-rep-on" type="checkbox"${r ? ' checked' : ''}></label>` +
      (!r ? '' :
        field('Way', `<select id="f-rep-way">${[['across', 'Across'], ['down', 'Down'], ['grid', 'Grid'], ['scatter', 'Scatter']].map(([v, n]) => opt(v, n, v === way)).join('')}</select>`) +
        (scatter ?
          `<div class="note">Scattered over the panels it is trimmed to, or the whole sheet</div>` +
          slider('f-rep-count', 1, 500, r.count, 'Amount') +
          slider('f-rep-space', -400, 400, r.space, 'Space') :
          `<label class="switch" title="As many as reach the edge of the sheet. Trim it to keep them to a panel.">To the edge<input id="f-rep-fill" type="checkbox"${r.fill ? ' checked' : ''}></label>` +
          (r.fill ? '' : (across ? slider('f-rep-count', 1, 100, r.count, grid ? 'Across' : 'Copies') : '') +
            (down ? slider('f-rep-rows', 1, 100, r.rows, grid ? 'Down' : 'Copies') : '')) +
          (across ? slider('f-rep-gapX', -200, 400, r.gapX, grid ? 'Gap across' : 'Gap') : '') +
          (down ? slider('f-rep-gapY', -200, 400, r.gapY, grid ? 'Gap down' : 'Gap') : '') +
          slider('f-rep-angle', -180, 180, r.angle, 'Angle')) +
        // more colours, and for a shape more outlines: the copies take turns with the layer's own, or pick by their roll
        (l.keepColour ? '' : `<div class="field"><span>Colours</span><span class="pair wrap">` +
          `<span class="mwrap"><input data-repc="-1" id="f-rep-cown" type="color" value="${esc(ownColour)}" title="The layer's own colour: click to change it" aria-label="The layer's own colour">${r.colors.length ? out('data-repcdrop', -1, 'colour') : ''}</span>` +
          r.colors.map((c, k) => `<span class="mwrap"><input data-repc="${k}" id="f-rep-c${k}" type="color" value="${esc(c)}" title="Click to change this colour" aria-label="Copy colour ${k + 2}">${out('data-repcdrop', k, 'colour')}</span>`).join('') +
          (r.colors.length < 6 ? `<button type="button" class="addsq" data-act="addRepeatColour" title="Add a colour for the copies to take, along with the layer's own" aria-label="Add a colour for the copies">${svg('plus')}</button>` : '') + '</span></div>') +
        (l.type !== 'fill' ? '' :
          `<div class="field"><span>Shapes</span><span class="pair wrap"><span class="mwrap"><span class="mtile" title="The layer's own shape">${ownShape}</span>${r.shapes.length ? out('data-repsdrop', -1, 'shape') : ''}</span>${r.shapes.map(tile).join('')}` +
          (r.shapes.length < 6 ? `<span class="addsq" title="Add a shape for the copies to take, along with this one">${svg('plus')}<select id="f-rep-addshape" aria-label="Add a shape for the copies">${opt('', 'Add a shape…', true)}${motifOptions('', null)}</select></span>` : '') +
          '</span></div>') +
        (!several ? '' : field('Mix', `<select id="f-rep-mix">${opt('turn', 'In turn', r.mix === 'turn')}${opt('random', 'Random', r.mix === 'random')}</select>`)) +
        slider('f-rep-rSize', 0, 100, r.rSize, 'Random size') +
        slider('f-rep-rTurn', 0, 100, r.rTurn, 'Random rotation') +
        `<div class="acts"><button class="btn" data-act="repeatReroll" title="Try another random mix"${scatter || r.rSize || r.rTurn || (several && r.mix === 'random') ? '' : ' disabled'}>Re-roll</button></div>` +
        `<label class="switch" title="The copies get fainter the further they are from the layer">Fade out<input id="f-rep-fadeOut" type="checkbox"${r.fadeOut ? ' checked' : ''}></label>` +
        `<label class="switch" title="The copies get smaller the further they are from the layer">Shrink<input id="f-rep-shrink" type="checkbox"${r.shrink ? ' checked' : ''}></label>`), r ? 'On' : 'Off');
  }
  // what a repeat's copies can take or a stamp place: the ready-made shapes,
  // then the library's. `current`: its key; `kept`: a shape of its own that
  // has since left the library, so the list can still name it.
  const motifOptions = (current, kept) => {
    const own = actions.ownShapes();
    const group = (label, keys) => section(label) + keys.filter(Boolean).map((k) => opt(k, SHAPES[k], k === current)).join('');
    return PLAIN_SHAPES.map((k) => opt(k, SHAPES[k], k === current)).join('') +
      group('Rounded', PLAIN_SHAPES.map(roundedOf)) + group('Hollow', PLAIN_SHAPES.map(hollowOf)) +
      (own.length || kept ? section('Your shapes') + own.map((it) => opt('own:' + it.id, it.name, 'own:' + it.id === current)).join('') + (kept && !own.some((it) => 'own:' + it.id === current) ? opt(current, kept, true) : '') : '');
  };
  // The Colour card: the colour itself, its fade when it has one, then the colours the
  // livery uses and the ones saved with it, to pick from. What is set to a saved colour
  // follows it when it is changed. l: the layer it is about, null for the next shape's
  function colourCard(l, group = null) { // group: picked whole, so the strength is the group's
    return fold('f-colour', 'Colour', colourPick(l, group), colourState());
  }
  // what the current colour is called, for the card while it is closed
  function colourState() {
    const { cur, named } = colourNow();
    return `<i class="sdot" style="--c:${esc(cur)}"></i>${esc(named ? named.name : cur.toUpperCase())}`;
  }
  function colourNow() {
    const d = app.doc, sel = actions.selected() || actions.swatchAt(app.sel), linked = app.sel === 'base' ? d.baseRef : sel ? sel.colorRef || sel.ref : null;
    return { linked, cur: hexOf(actions.currentColour()) || '#000000', named: d.palette.find((c) => c.id === linked) };
  }
  // l: the layer, for its opacity and fade (none for a part or the next shape)
  function colourPick(l = null, group = null) {
    const d = app.doc, { linked, cur, named } = colourNow();
    const many = actions.selectedLayers(), kept = many.length > 0 && many.every((x) => x.keepColour);
    const square = (c, attr, title, on) => `<button type="button" ${attr} class="${on ? 'on' : ''}" style="--c:${esc(c)}" title="${esc(title)}" aria-label="${esc(title)}"></button>`;
    const saved = d.palette.map((c) => String(c.color).toLowerCase()), used = usedColours().filter((c) => !saved.includes(c));
    return colourRow('c-pick', cur, `data-colour="pick" title="${kept ? 'This logo keeps its own colours' : named ? esc(named.name) : 'Choose a colour'}"${kept ? ' disabled' : ''}`, 'Colour',
        l ? `<label class="pct" title="How strong it is: 0 is see-through"><input class="nbox" data-for="${group ? 'f-gopacity' : 'f-opacity'}" type="number" min="0" max="100" value="${Math.round(((group || l).opacity ?? 1) * 100)}" aria-label="Opacity"></label>` : '') +
      (l && l.type === 'fill' ? fadeHtml(l) : '') +
      (used.length ? `<div class="field"><span>Colours in use</span><div class="sws">${used.map((c) => square(c, `data-col="${c}"`, c.toUpperCase(), c === cur)).join('')}</div></div>` : '') +
      (pane.saved === 'always' ? '' : `<div class="field"><span>Saved colours</span>${savedHtml(linked)}</div>`);
  }
  const savedHtml = (linked) => (app.doc.palette.length ? `<div class="sws">${app.doc.palette.map((c) => `<button type="button" data-pal="${esc(c.id)}" class="${c.id === linked ? 'on' : ''}" style="--c:${esc(c.color)}" title="${esc(`${c.name} · ${c.color.toUpperCase()}\nRight-click to rename, change or delete`)}" aria-label="${esc(c.name)}"></button>`).join('')}</div>` : '') +
    '<div class="acts"><button class="btn" data-act="saveColour" title="Keep this colour with the livery">Save colour</button><button class="btn" data-act="liveryColours" title="Name or change any colour in the livery">Edit all</button></div>';
  // A card: a group of settings that opens and closes by itself. state: a word shown while it
  // is closed, such as On or Off. An empty one is left out.
  const fold = (id, title, body, state = '') => (!body ? '' : `<details class="card" id="${id}"${openFolds.has(id) ? ' open' : ''}><summary>${svg('chev')}<span>${title}</span><span class="st">${state}</span></summary><div class="bd">${body}</div></details>`);
  const lrow = (label, html) => `<div class="lrow"><span class="lb">${label}</span><span class="grow">${html}</span></div>`;
  // where the selection's top-left corner is on the sheet, typed to move it there
  const posBoxes = () => {
    const at = actions.selCorner();
    const box = (k, v) => `<label class="xy">${k.toUpperCase()}<input id="f-pos-${k}" class="num" type="number" step="1" value="${v}"></label>`;
    return !at ? '' : `<div title="Top-left corner, in pixels">${lrow('Position', box('x', at.x) + box('y', at.y))}</div>`;
  };
  const flipBtns = () => lrow('Flip', '<button class="btn" data-act="flipH" title="Flip it left to right">Left/right</button><button class="btn" data-act="flipV" title="Flip it top to bottom">Top/bottom</button>');
  // trimmed: how many panels it is kept to, and a way to take that off
  const panelEdge = (l) => lrow('Panel edge', trimButtons(l) + (trimCount(l) ? trimClear(l) : ''));
  // Where layers show on the car, the same in Properties and the Finish panel: what stays on or
  // off is a switch, what does something is a button. more: that panel's own buttons, after these
  function onCarHtml(ls, l, more = '') {
    if (app.mode === 'parts' || app.stickerPage) return app.mode === 'finish' ? '' : flipBtns(); // what is on a board stays on it
    const on = (k) => (ls.some((x) => x[k]) ? ' checked' : ''), pics = ls.filter((x) => x.type === 'text' || x.type === 'image');
    return `<label class="switch" title="Mirror to paired panel or across centreline${app.mode === 'paint' ? ' (Ctrl+M)' : ''}">Mirrored<input id="f-mirrored" type="checkbox"${on('mirrored')}></label>` +
      (pics.length ? `<label class="switch" title="Off: it reads the right way round on both sides. On: a true mirror image.">Reverse the other side<input id="f-mirrorFlip" type="checkbox"${pics.some((x) => x.mirrorFlip) ? ' checked' : ''}${pics.some((x) => x.mirrored) ? '' : ' disabled'}></label>` : '') +
      `<label class="switch" title="Carries on over linked edges onto the next panel">Continue across edges<input id="f-continues" type="checkbox"${on('continues')}></label>` +
      (app.mode === 'paint' ? flipBtns() : '') + panelEdge(ls.find((x) => trimCount(x)) || l) + (more ? `<div class="acts">${more}</div>` : '');
  }
  // ---------- the Parts tab's two panels ----------
  // On the car: its parts from the map (a group, or a piece placed on a panel), then the areas drawn on
  // the sheet for its headlights and windows. Under them what is no part of its paint: the pit box and the
  // rest of the small squares, and the pitboard. What is on a board is listed under it, front first.
  const shutBoards = new Set(); // the ones folded to one row, this visit
  function partsListHtml() {
    const all = app.doc.swatches || [], stray = strayExtras(all), car = app.doc.target === 'car';
    const row = (id, name, sw, says = '', more = '', cls = '') => `<div class="row${app.sel === id ? ' sel' : ''}${cls}" data-swpick="${esc(id)}">${more}<span class="sw${sw[0]}" style="${sw[1]}"></span><span class="name">${name}</span>${says ? `<span class="count">${says}</span>` : ''}</div>`;
    const parts = actions.carParts().map((set) => {
      const id = 'pc:' + set.ids[0], p = actions.swatchAt(id);
      return row(id, esc(set.name), p.own ? ['', `background:${esc(p.color)}`] : [' area', ''], p.own ? '' : p.placed ? 'Matches the car' : 'Not painted');
    });
    const square = (p, i) => {
      const kids = isBoard(p) ? app.doc.layers.filter((l) => boardOf(app.doc, l) === p).reverse() : [], open = !shutBoards.has(p.name);
      return row('sw' + i, esc(p.name) + (stray.has(i) ? ' *' : ''), p.hole ? [' glass', ''] : p.clear ? [' none', ''] : ['', `background:${esc(p.color)}`], kids.length ? kids.length : '',
        kids.length ? `<button class="twist" data-foldboard="${esc(p.name)}" aria-expanded="${open}" title="${open ? 'Fold it to one row' : 'Show what is on it'}" aria-label="${open ? 'Fold' : 'Unfold'} ${esc(p.name)}">${svg('chev')}</button>` : '', isBoard(p) ? ' board' : '') +
        (open ? kids.map(layerRow).join('') : '');
    };
    const pick = (f) => all.map((p, i) => (f(p) ? square(p, i) : '')).join('');
    const part = (title, html) => (html ? (car ? `<div class="sub">${title}</div>` : '') + html : '');
    // the second heading names only what this car has
    const has = (f) => all.some((p) => !onCar(p) && f(p)), box = (p) => /^pit\s*box/i.test(p.name);
    const kinds = [has((p) => !p.points && box(p)) && 'pit box', has((p) => p.points) && 'pitboard', has((p) => !p.points && !box(p)) && 'small trim'].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');
    const offCar = kinds.charAt(0).toUpperCase() + kinds.slice(1);
    return gutted(part('On the car', parts.join('') + pick(onCar)) + part(offCar, pick((p) => !onCar(p)))) ||
      '<div class="note">This template has no parts of its own, or it was not loaded as a PSD. Panels grouped or placed on the Map tab show here.</div>';
  }
  // the settings of the part, square or board picked there
  function partCards(p) {
    if (p.ids) {
      const now = actions.finishNow(), f = readFinish(now ? now.material : 'gloss', now && now.params), l = actions.finishLayer(), under = !now || (!!l && l.under === true), preset = !under && presetOf(f);
      return partColour(p, p.own ? paintOverHtml(p.layer) : '', `<div class="acts"><button class="btn" data-act="matchCar" title="${p.placed ? 'It shows what is painted at its spot on the car again' : 'It shows the base coat again'}"${p.own ? '' : ' disabled'}>Clear colour</button></div>`) +
        fold('f-finish', 'Finish', f.holo ? HOLO_NOTE : finishTiles(preset) + `<div class="acts"><button class="btn full" data-under aria-pressed="${under}" title="Uses the finish of the paint under it">Same as the paint under it</button></div>` +
          (under ? '' : finishSliders(f, preset)), f.holo ? 'Holographic' : under ? 'Same as the paint' : preset ? finishName(preset) : 'Custom') +
        shineCards(f, false, false);
    }
    const plate = isBoard(p) && onCar(p);
    const back = plate ? lrow('Shows', `<div class="seg">${[['colour', 'Colour', 'The plate is painted its colour'], ['livery', 'Livery', 'What is under the plate shows: your livery, or the pitboard'], ['clear', 'Clear', 'See-through glass on the car. Any layer over the plate still shows']]
      .map(([k, n, tip]) => `<button data-plate="${k}" title="${tip}" aria-pressed="${k === (p.hole ? 'clear' : p.clear ? 'livery' : 'colour')}">${n}</button>`).join('')}</div>`)
      : p.points ? `<label class="switch" title="No colour here, so the livery shows through">Transparent background<input id="f-swclear" type="checkbox"${p.clear ? ' checked' : ''}></label>`
      : isTape(p) ? `<label class="switch" title="No tape here, so your livery shows">Clear<input id="f-swclear" type="checkbox"${p.clear ? ' checked' : ''}></label>` : '';
    const stray = strayExtras(app.doc.swatches).has((app.doc.swatches || []).indexOf(p));
    return partColour(p, back) + (isBoard(p) ? `<div class="note">Text, logos and shapes you add now go on ${esc(theBoard(p))}.</div>`
      : p.points ? '' : app.doc.target === 'suit' ? (/glove/i.test(p.name) ? '<div class="note">These are the driver\'s gloves. The big glove shapes on the sheet are the pit crew\'s.</div>' : '')
      : '<div class="note">One flat colour only: iRacing takes it from a small square on the sheet.</div>') +
      (stray ? '<div class="note">* Not found on the car. This square may set a colour that only shows in a session, or may not be used.</div>' : '');
  }
  // its Colour card: the plain colour, no fade and no opacity
  function partColour(p, first = '', last = '') {
    const none = p.ids ? !p.own : p.hole || p.clear, state = none ? (p.ids ? (p.placed ? 'Matches the car' : 'Not painted') : p.hole ? 'Clear' : 'Livery') : null;
    return fold('f-colour', isBoard(p) ? 'Background' : 'Colour', (p.ids ? '' : first) + colourPick() + (p.ids ? first : '') + last, state || colourState());
  }
  const paintOverHtml = (l) => `<label class="switch" title="On: designs that cross the panel go over this part. Off: the part covers them">Livery on top<input id="f-paintover" type="checkbox"${l.paintOver ? ' checked' : ''}></label>`;
  // nothing is selected: a tool that paints shows the colour it will use
  const PAINTERS = ['shape', 'pen', 'band', 'stamp', 'text', 'piece'];
  const bandCard = () => { const b = actions.bandNow(); return b ? fold('f-bandc', 'Band', bandHtml('f-ban', b.width, b)) : ''; };
  // a sticker: its colours and finishes are changed in the maker
  function stickerActs(l) {
    const it = app.stickersOn && !app.stickerPage && l.sticker, has = it && actions.stickerIn(it.id);
    const update = has && has.updatedAt > it.at ? '<button class="btn" data-act="updateSticker" title="It has changed in the library since it was put on">Update</button>' : '';
    if (has && has.locked) return '<div class="note">Locked, so it can be used but not edited</div>' + (update ? `<div class="acts">${update}</div>` : '');
    return !it ? '' : `<div class="acts"><button class="btn" data-act="editSticker" title="${has ? 'Opens it in the sticker maker, in a new tab' : 'It is no longer in the library'}"${has ? '' : ' disabled'}>Edit sticker</button>` +
      update + '</div>';
  }
  const toolCard = () => { const html = toolOpts(); return html && fold('f-tool', app.tool === 'shape' ? 'Shape to draw' : app.tool === 'band' ? 'Band to draw' : TIPS[app.tool][0], html); };
  function propsHtml() {
    const g = actions.selectedLayers().length === 1 && actions.wholeGroup();
    return layerHtml() + (g ? groupCard(g) : ''); // a group of one layer: both
  }
  function layerHtml() {
    if (app.sel === 'base') return colourCard(null);
    if (app.sel === 'border') return borderCard();
    if (actions.swatchAt(app.sel)) return partCards(actions.swatchAt(app.sel));
    if (app.mode === 'parts' && !hasLayer()) return '<div class="note">Click a part in the list, or on the sheet, to change it.</div>';
    const many = actions.selectedLayers();
    if (many.length > 1) { // several: what can be done to them together
      const grouped = many.some((x) => x.groupId), whole = actions.wholeGroup(); // a whole group: its own look, in place of each layer's
      const fills = many.filter((x) => x.type === 'fill' && !x.specOnly);
      const l0 = many.find((x) => x.id === app.sel) || many[0], turn = actions.manyTurn(); // null: nothing among them can turn
      return `<div class="acts"><button class="btn" data-act="group" title="Select and move them together (Ctrl+G)"${grouped ? ' disabled' : ''}>Group</button>` +
        `<button class="btn" data-act="ungroup" title="Back to separate layers (Ctrl+Shift+G)"${grouped ? '' : ' disabled'}>Ungroup</button>` +
        `<button class="btn" data-act="merge" title="Join them into one (Ctrl+E)">Merge</button>` +
        `<button class="btn" data-act="wrap" title="One shape stretched round them all, like a rubber band"${shapeCan().wrap ? '' : ' disabled'}>Wrap</button></div>` +
        colourCard(fills.length ? { ...(fills.find((x) => x.fillType === 'linear' || x.fillType === 'radial') || fills[0]), opacity: l0.opacity } : l0, whole) +
        fold('f-place', 'Place', posBoxes() + (turn === null ? '' : slider('f-turn', -180, 180, turn, 'Rotate', app.inPlace ? 'Rotates each around its own middle' : 'Rotates them together, around their middle') +
            `<label class="switch" title="On: each layer rotates around its own middle. Off: they rotate together.">In place<input id="f-inplace" type="checkbox"${app.inPlace ? ' checked' : ''}></label>`) +
          onCarHtml(many, l0), many.some((x) => x.mirrored) ? 'Mirrored' : '') +
        (whole ? groupCard(whole, true) : fold('f-look', 'Look', lookTail(l0), pct(l0))) + outlineCard(many) +
        (app.mode === 'parts' ? '' : repeatHtml(many.find((x) => x.repeat) || many[0]));
    }
    const l = app.doc.layers.find((x) => x.id === app.sel);
    if (l && l.pattern) return patternHtml(l);
    if (!l) return PAINTERS.includes(app.tool) ? colourCard(null) : `<div class="note">Click a layer${app.stickerPage ? '' : ', or something on the car,'} to change it.</div>` +
      (app.stickerPage ? '<div class="note">Draw it close to the size it will be on the car. Shrinking it a lot thins its lines and blurs effects like Crystal.</div>' : '');
    if (l.car) { // one fade over the whole car: its colours and car lines are set in its own window
      // Every car gradient on the car shares its groups of panels: which one paints which only matters with
      // two or more. It is a trim like any other, but named for what it does here.
      const several = app.doc.layers.filter((x) => x.car).length > 1, n = trimCount(l);
      return `<div class="acts"><button class="btn" data-act="openCarGradient" title="Its colours along the car, and which stretch of the car each panel is">Edit gradient…</button></div>` +
        (!several && !n && !app.trimming ? '' : lrow(`<span class="says">${app.trimming ? 'Click panels on the sheet' : n ? `On ${n} panel${n > 1 ? 's' : ''}` : 'On all panels'}</span>`, `<button class="btn" data-act="trim" aria-pressed="${!!app.trimming}" title="${app.trimming ? 'Click again when done' : 'Choose which panels this gradient paints'}">${app.trimming ? 'Done' : n ? 'Change…' : 'Choose panels…'}</button>` + (n && !app.trimming ? trimClear(l) : ''))) +
        fold('f-look', 'Look', lookTail(l), pct(l));
    }
    if (app.mode === 'paint' && app.doc.target === 'car' && (l.groupId === PARTS || boardOf(app.doc, l))) return (l.specSrc ? '' : colourCard(l)) + // its other settings are there
      `<div class="note">${l.groupId === PARTS ? 'This is the colour of a part.' : `This is on ${esc(theBoard(boardOf(app.doc, l)))}.`}</div><div class="acts"><button class="btn" data-act="openPart" title="The rest of its settings are there">Open in the Parts tab</button></div>`;
    const isText = l.type === 'text', isPic = isText || l.type === 'image';
    const fx = l.fx || {};
    const lined = isText && String(l.text || '').includes('\n'); // settings that only mean something with several lines
    // for text, what it says and in what comes first
    const head = (isText ? fold('f-textc', 'Text', textHtml(l), esc(l.font || '')) : '') + bandCard() + (l.specSrc ? stickerActs(l) : colourCard(l));
    const inPieces = Array.isArray(l.pts) && l.pts.some((q) => q.m);
    const place = l.locked ? '' : posBoxes() +
      (isPic ? slider('f-rotation', -180, 180, Math.round(l.rotation || 0), 'Rotate') :
        l.type === 'fill' ? slider('f-turn', -180, 180, ((l.turn || 0) % 360 + 540) % 360 - 180, 'Rotate') : '') +
      onCarHtml([l], l, `<button class="btn full" data-act="separate" title="Separate mirrored layers"${l.mirrored ? '' : ' disabled'}>Separate</button>`);
    const look = (!isText ? '' :
      `<div class="with">${slider('f-outlineWidth', 0, 30, l.outlineWidth || 0, 'Outline')}<input id="f-outlineColor" type="color" value="${esc(hexOf(l.outlineColor || '') || '#000000')}" ${l.keepColour ? 'disabled ' : ''}title="Outline colour" aria-label="Outline colour"></div>` +
      slider('f-letterSpacing', -40, 40, l.letterSpacing || 0, 'Spacing') +
      slider('f-curve', -180, 180, l.curve || 0, 'Curve', 'Or pull the blue dot under it on the sheet') +
      (!lined ? '' : slider('f-lineSpacing', 60, 300, l.lineSpacing || 120, 'Line spacing') +
        field('Lines', `<select id="f-align">${[['left', 'Left'], ['center', 'Centred'], ['right', 'Right']].map(([v, n]) => opt(v, n, v === (l.align || 'center'))).join('')}</select>`)) +
      `<label class="switch">Italic<input id="f-italic" type="checkbox"${l.italic ? ' checked' : ''}></label>`) +
      (l.type !== 'image' || l.specSrc ? '' : curveSlider(l)) +
      (!isPic ? '' :
      `<div class="with">${slider('f-fx-shadow', 0, 60, fx.shadow || 0, 'Shadow')}<input id="f-fx-shadowColor" type="color" value="${esc(hexOf(fx.shadowColor || '') || '#000000')}" title="Shadow colour" aria-label="Shadow colour"></div>` +
      `<div class="two">${slider('f-fx-shadowDX', -60, 60, fx.shadowDX ?? 8, 'Across', 'Where the shadow falls: across')}${slider('f-fx-shadowDY', -60, 60, fx.shadowDY ?? 8, 'Down', 'Where the shadow falls: down')}</div>`) +
      lookTail(l);
    // what turns it into something else
    const off = (can) => (can ? '' : ' disabled');
    const shapeHow = l.type === 'image' ? 'For a flat-colour picture such as a logo: one shape for each colour in it, with the background left out. Each shape then takes a colour like any other.'
      : isText ? 'The lettering becomes a shape, so it can fade and be reshaped. It can no longer be retyped.' : 'For a picture or text';
    const turnInto = l.locked || l.specSrc ? '' : `<div class="acts"><button class="btn" data-act="split" title="Undo a merge"${off(inPieces)}>Split</button>` +
      `<button class="btn" data-act="fillIn" title="Make it solid: its holes are filled"${off(inPieces && hasInner(l.pts))}>Fill in</button>` +
      `<button class="btn" data-act="makeShapes" title="${shapeHow}"${off(isPic && !l.keepColour)}>Make shapes</button>` +
      `<button class="btn" data-act="ownColours" title="Go back to its original colours"${off(l.type === 'image' && l.color && !l.keepColour)}>Original colours</button>` +
      `${partsBtn(l.type === 'image')}</div>`;
    if (app.mode === 'parts') return head + fold('f-place', 'Place', place) + fold('f-look', 'Look', look, pct(l)) + outlineCard([l]);
    return head + fold('f-place', 'Place', place, l.mirrored ? 'Mirrored' : '') + fold('f-look', 'Look', look, pct(l)) + outlineCard([l]) + (l.specOnly ? '' : repeatHtml(l)) + fold('f-shape', 'Shape', turnInto);
  }
  // the line round a whole sticker, and the second one outside it
  function borderCard() {
    const b = app.doc.border || newBorder(), two = b.second;
    const line = (id, o, name) => `<div class="with">${slider(id + 'width', 1, BORDER_MAX, o.width, 'Width')}<input id="${id}color" type="color" value="${esc(o.color)}" title="${name} colour. Its finish is on the Spec tab, under Border" aria-label="${name} colour"></div>`;
    const tick = (part, on, label, tip) => `<label class="switch" title="${tip}">${label}<input id="f-edge-${part}" type="checkbox"${on ? ' checked' : ''}></label>`;
    return `<div class="card"><div class="bd">${tick('on', b.on, 'Border', 'A line round everything on the sticker')}` + (!b.on ? '' : line('f-edge-', b, 'Border') +
      tick('fill', b.fill, 'Fill gaps', 'Puts everything on one solid backing in the border\'s colour') + (b.fill ? slider('f-edge-gap', 1, GAP_MAX, b.gap, 'Gap size', 'Gaps up to this wide are filled. What is shut in is always filled') : '') +
      lrow('Corners', `<div class="seg"><button data-edgecorner="round" aria-pressed="${!b.sharp}">Round</button><button data-edgecorner="sharp" aria-pressed="${b.sharp}">Sharp</button></div>`) +
      tick('second-on', two.on, 'Second border', 'Another line outside the first') + (two.on ? line('f-edge-second-', two, 'Second border') : '')) + '</div></div>';
  }
  // the line round a shape: ls, the shapes picked
  function outlineCard(ls) {
    const l = ls.find(hasOutline) || ls.find(canOutline);
    if (!l || actions.fillsPanel(l)) return '';
    const on = hasOutline(l), sharp = l.outlineCorner === 'sharp';
    return fold('f-outline', 'Outline', `<label class="switch" title="A line round the outside of the shape. It has the same finish as the shape">Outline<input id="f-line-on" type="checkbox"${on ? ' checked' : ''}></label>` +
      (!on ? '' : `<div class="with">${slider('f-line-width', 1, OUTLINE_MAX, l.outlineWidth, 'Width')}<input id="f-line-color" type="color" value="${esc(outlineColour(l))}" title="Outline colour" aria-label="Outline colour"></div>` +
        lrow('Corners', `<div class="seg"><button data-linecorner="round" aria-pressed="${!sharp}">Round</button><button data-linecorner="sharp" aria-pressed="${sharp}">Sharp</button></div>`)), on ? l.outlineWidth + ' px' : 'Off');
  }
  const partsBtn = (can = true) => `<button class="btn full" data-act="partsOff" title="Click parts of the picture to hide them. You can bring them back"${can ? '' : ' disabled'}>Turn off parts…</button>`;
  // what a text layer says, and in what font: in Properties, and at the top of the Finish panel for text in the shine
  let fontQ = ''; // what is typed in the font search
  const findFonts = () => {
    const q = fontQ.trim().toLowerCase();
    for (const b of panels.props.querySelectorAll('.fonts [data-font]')) b.hidden = !b.dataset.font.toLowerCase().includes(q);
    for (const h of panels.props.querySelectorAll('.fonts .sub')) { let n = h.nextElementSibling; while (n && n.hidden) n = n.nextElementSibling; h.hidden = !n || n.classList.contains('sub'); }
  };
  function textHtml(l) {
    // this livery's fonts first: the Google fonts added to it, the uploaded ones, the
    // others its text uses; then the rest. Each under a heading when it has any.
    const google = [...new Set(app.doc.googleFonts || [])], uploaded = (app.doc.customFonts || []).map((f) => f.name).filter((f) => !google.includes(f));
    const used = [...new Set(app.doc.layers.filter((x) => x.type === 'text' && x.font).map((x) => x.font))].filter((f) => !google.includes(f) && !uploaded.includes(f));
    const mine = [...google, ...uploaded, ...used], rest = [...new Set([...TEXT_FONTS, ...GOOGLE_FONTS])].filter((f) => !mine.includes(f));
    for (const list of [google, uploaded, used, rest]) list.sort((a, b) => a.localeCompare(b)); // A to Z within each heading
    const row = (f) => `<button type="button" data-font="${esc(f)}" aria-pressed="${f === l.font}" style="font-family:${esc(`"list ${f.replace(/["\\]/g, '')}", "${f.replace(/["\\]/g, '')}", var(--ui)`)}">${esc(f)}</button>`;
    const part = (list, label) => (!list.length ? '' : `<div class="sub">${label}</div>` + list.map(row).join(''));
    const fonts = mine.length ? part(google, 'Google fonts added') + part(uploaded, 'Uploaded fonts') + part(used, app.stickerPage ? 'Used in this sticker' : 'Used in this livery') + part(rest, 'All fonts') : rest.map(row).join('');
    const weights = actions.fontWeights(l.font);
    const weight = weights.length < 2 ? '' : field('Weight', `<select id="f-fontWeight" title="How thick the letters are">${weights.map((w) => opt(w, WEIGHT_NAMES[w], w === (l.fontWeight || 400))).join('')}</select>`);
    return field('Text', `<textarea id="f-text" rows="2" spellcheck="false" title="Enter starts a new line">${esc(l.text)}</textarea>`) +
      `<div class="field"><span>Font</span><input id="f-fontq" type="text" value="${esc(fontQ)}" placeholder="Search fonts" spellcheck="false" autocomplete="off" aria-label="Search fonts"><div class="fonts">${fonts}</div></div>` +
      '<div class="acts"><button class="btn" data-font="__google" title="Any font on Google Fonts, by its name">Google font…</button><button class="btn" data-font="__upload" title="A font file on this computer (TTF, OTF, WOFF)">Upload font…</button></div>' +
      weight +
      slider('f-fontSize', 40, 400, l.fontSize || 160, 'Size');
  }
  // the folds left open stay open while the panel is redrawn, and next visit
  const openFolds = new Set(['f-tool', 'f-bandc', 'f-colour', 'f-textc', 'f-patc', 'f-finish', 'f-place', 'm-panel', 'm-show']);
  try { const kept = JSON.parse(localStorage.getItem('next-cards')); if (Array.isArray(kept)) { openFolds.clear(); kept.forEach((id) => openFolds.add(id)); } } catch { /* the usual ones open */ }
  // a card opened and brought into sight
  const showCard = (id) => { const c = $(id); if (c) { openCard(c); c.scrollIntoView({ block: 'nearest' }); } };
  const openCard = (c) => { c.open = true; openFolds.add(c.id); }; // kept at once: its toggle event comes too late when the panel is drawn twice in a row
  const trimCount = (l) => (Array.isArray(l.clip) ? l.clip.length : 0);
  // Trim keeps its name: lit while panels are being picked, with how many it is trimmed to
  function trimButtons(l) {
    const n = trimCount(l);
    return `<button class="btn" data-act="trim" aria-pressed="${!!app.trimming}" title="${app.trimming ? 'Click again when done' : 'Choose the panels it shows in'}">${app.trimming ? 'Done' : n ? `Trimmed to ${n}` : 'Trim to panel'}</button>`;
  }
  const trimClear = (l) => `<button class="btn" data-act="trimClear" title="Show it everywhere again"${trimCount(l) ? '' : ' disabled'}>Clear</button>`;
  // ---------- Finish mode's two panels ----------
  const stripes = (cs) => `background:linear-gradient(90deg, ${cs.map((c, i) => `${esc(c)} ${i / cs.length * 100}% ${(i + 1) / cs.length * 100}%`).join(', ')})`;
  const COVERS = { off: 'Off', crystal: 'Crystal', sparkle: 'Sparkle' };
  // what lies over a whole sticker
  function coverHtml() {
    const c = app.doc.cover || cleanCover({ kind: 'off' }), s = c.sparkle, seg = (attr, all, on) => `<div class="seg">${all.map(([k, name, tip]) => `<button ${attr}="${k}" aria-pressed="${k === on}"${tip ? ` title="${tip}"` : ''}>${name}</button>`).join('')}</div>`;
    return `<div class="card"><div class="bd">${seg('data-cover', [['off', 'Off'], ['crystal', 'Crystal', 'Holographic triangles in place of every finish. Black and the second border keep their colour'], ['sparkle', 'Sparkle', 'Flecks on plain gloss, in place of every finish. The second border keeps its own']], c.kind)}` +
      (c.kind === 'crystal' ? slider('fn-v-level', ...STRENGTH, c.level, 'Strength', 'How much it colours the sticker') + lrow('Shine', seg('data-covershine', [['sharp', 'Sharp', 'The triangles flash one by one'], ['soft', 'Soft', 'Fewer bright flashes']], c.soft ? 'soft' : 'sharp')) : '') +
      (c.kind === 'sparkle' ? slider('fn-v-amount', 1, 60, s.amount, 'Amount') + slider('fn-v-size', 1, 12, s.size, 'Size') + slider('fn-v-strength', 0, 100, s.strength, 'Strength') + slider('fn-v-bright', 0, 100, s.bright, 'Brightness', 'Lightens the paint under each fleck, so it shows in the shade too') : '') + '</div></div>';
  }
  // what has a finish of its own; everything else is gloss
  function finishesHtml() {
    const t = app.ftarget;
    const row = (f) => {
      const key = f.kind === 'colour' ? f.colour : f.id;
      const on = t && [t, ...app.fmore].some((x) => x.kind === f.kind && (f.kind === 'colour' ? x.colour === f.colour : x.id === f.id));
      const layer = f.kind === 'colour' ? null : app.doc.layers.find((l) => l.id === f.id);
      const sw = f.kind === 'colour' ? `background:${esc(f.colour)}` : f.kind === 'border' ? stripes(borderColours(app.doc)) : f.kind === 'area' ? 'background:var(--accent-soft);border-style:dashed' : swatch(layer);
      // one that only adds carbon or sparkle to the paint under it says just that
      const only = f.under === true && readFinish(f.material, f.params), full = f.sticker ? 'Sticker' : finishLabel(f.material, f.params, f.under === true);
      const what = only && only.carbon ? carbonName(only.carbon) + ' carbon' : only && only.sparkle ? 'Sparkle' : full; // (Holographic's full name is that already)
      // already the default: nothing to put back (a layer set to plain gloss still has its own, in the way of its colour's)
      const plain = f.material === 'gloss' && !f.params;
      const follows = f.kind === 'layer' && !layer.car; // it goes back to its colour's finish, not to plain gloss
      const back = follows ? `Remove this finish. It ${layer.blend ? 'keeps the finish under it' : 'follows its colour'} again` : 'Back to Gloss, the default';
      const reset = (plain && !follows) || only || f.sticker ? '' : `<button class="eye" data-findef="${f.kind}:${esc(key)}" title="${back}" aria-label="${back}">${svg('reset')}</button>`;
      // only what is in the shine alone: deleting a painted layer from here would take its paint too
      const del = f.kind === 'area' ? `<button class="rowx" data-del="${esc(key)}" title="Delete" aria-label="Delete ${esc(f.name)}">${svg('close')}</button>` : '';
      return `<div class="row${on ? ' sel' : ''}" data-fin="${f.kind}:${esc(key)}"${what === full ? '' : ` title="${full}"`}><span class="sw" style="${sw}"></span><span class="name">${f.kind === 'colour' ? esc(f.colour.toUpperCase()) : esc(f.name)}</span><span class="count">${what}</span>${del}${reset}</div>`;
    };
    const all = finishList(app.doc), part = (title, fs) => (fs.length ? `<div class="sub">${title}</div>` + fs.map(row).join('') : '');
    const kind = coverKind(app.doc); // over everything on a sticker, so above everything in its list
    const whole = !app.doc.clear ? '' : `<div class="row${t && t.kind === 'cover' ? ' sel' : ''}" data-fin="cover:cover" title="An effect over the artwork and its border together"><span class="sw" style="${kind === 'off' ? 'border-style:dashed' : 'background:linear-gradient(135deg, #699bff, #5fe1ff 30%, #ffeb82 55%, #ff91d7 78%, #aa78ff)'}"></span><span class="name">Whole sticker</span><span class="count">${COVERS[kind]}</span></div>`;
    return whole + part('Colours', all.filter((f) => f.kind === 'colour')) + part('Layers', all.filter((f) => f.kind === 'layer' || f.kind === 'area')) + part('Border', all.filter((f) => f.kind === 'border'));
  }
  // the colour the preview is shown in: the target's own, or neutral grey
  // for an area (it paints nothing) or a picture; a car gradient's colours, left to right
  function targetColour() {
    const t = app.ftarget;
    if (app.mode === 'parts') { const p = actions.swatchAt(app.sel); return p && p.own ? p.color : '#9aa0ab'; }
    if (!t) return '#9aa0ab';
    if (t.kind === 'colour') return t.colour;
    if (t.kind === 'border') return (borderColours(app.doc) || [])[0] || '#9aa0ab';
    const layer = app.doc.layers.find((l) => l.id === t.id);
    if (layer && layer.car) return carStops(layer.car.blocks);
    return (t.kind === 'layer' && layer && layerColour(layer)) || '#9aa0ab';
  }
  // it leaves the finish under it as it is: only a texture over that, or a blended layer with no finish of its own
  const sameAsPaint = (l) => !!l && (l.under === true || keepsFinish(l));
  // the finish's name, kept right while a slider moves
  function sayFinish() {
    const name = $('f-label'), now = name && actions.finishNow();
    if (now) name.textContent = finishLabel(now.material, now.params, sameAsPaint(actions.finishLayer()));
  }
  // each finish on its button, as the middle of a ball in the target's colour. Drawn one a
  // frame, and kept: the panel is built again on every change
  const balls = new Map();
  let ballRun = 0;
  function drawBalls() {
    const col = targetColour(), run = ++ballRun, list = [...panels.props.querySelectorAll('[data-finish] .sq')];
    const next = () => {
      if (run !== ballRun || !list.length) return;
      const box = list.shift(), key = box.parentElement.dataset.finish, id = key + JSON.stringify(col);
      let c = balls.get(id), fresh = !c;
      if (!c) {
        if (balls.size > 90) balls.clear();
        c = Object.assign(document.createElement('canvas'), { width: 150, height: 150 });
        c.setAttribute('aria-hidden', 'true');
        balls.set(id, c);
      }
      box.replaceChildren(c);
      if (fresh) try { renderTile(c, key, null, col); } catch { /* its name still says which it is */ }
      fresh ? requestAnimationFrame(next) : next();
    };
    next();
  }
  // The settings of a finish, the same on the Spec tab and on a part's cards. why: what greys out
  // the ones that show in the paint, or false
  const finishTiles = (on) => `<div class="finishes">${FINISHES.map((k) => `<button data-finish="${k}" aria-pressed="${k === on}" title="${FINISH_TIPS[k]}"><span class="sq"></span>${finishName(k)}</button>`).join('')}</div>`;
  const finishSliders = (f, preset) => slider('fn-met', 0, 255, f.met, 'Metallic', 'Higher looks more like metal') + slider('fn-rough', 0, 255, f.rough, 'Roughness', 'Higher is duller, lower is shinier') + slider('fn-clear', 0, 255, f.clear, 'Clearcoat', '16 is shiniest, 255 is dullest. Below 16 is off') +
      `<div class="acts"><button class="btn" data-act="resetFinish" title="Reset to default settings"${preset ? ' disabled' : ''}>Reset</button></div>`;
  const sparkleHtml = (f, why) => `<label class="switch" title="Specks or chips that catch the light, over this finish">Sparkle<input id="fn-sparkle" type="checkbox"${f.sparkle ? ' checked' : ''}></label>` +
      (!f.sparkle ? '' : slider('fn-amount', 1, 60, f.sparkle.amount, 'Amount') + slider('fn-size', 1, 12, f.sparkle.size, 'Size') + slider('fn-strength', 0, 100, f.sparkle.strength, 'Strength') + slider('fn-bright', 0, 100, f.sparkle.bright, 'Brightness', why || 'Lightens the paint under each fleck, so it shows in the shade too', 1, !!why));
  const carbonHtml = (f, why) => `<label class="switch" title="A carbon weave in the shine, over whatever paint is there">Carbon<input id="fn-carbon" type="checkbox"${f.carbon ? ' checked' : ''}></label>` +
      (!f.carbon ? '' : `<div class="seg"><button data-weave="0" aria-pressed="${!f.carbon.weave}" title="Woven strands, stepping diagonally">Twill</button><button data-weave="1" aria-pressed="${!!f.carbon.weave}" title="Short chips pressed together, lying every way">Forged</button></div>` +
        slider('fn-c-size', ...CARBON_SIZE, f.carbon.size, 'Size', 'How wide a strand is, in pixels of the sheet', 0.5) + slider('fn-c-contrast', 0, 100, f.carbon.contrast, 'Contrast', 'How differently the strands shine') + slider('fn-c-show', 0, 100, f.carbon.show, 'Show in paint', why || 'Shades the weave into the paint, so it shows in the shade. For bare carbon, use a little on near-black', 1, !!why) +
        (f.carbon.weave ? '' : `<label class="switch" title="On: the weave continues over linked edges. Off: each panel picks a separate direction for the weave">Weave across panels<input id="fn-c-across" type="checkbox"${f.carbon.across ? ' checked' : ''}></label>`));
  // ponytail: only on the test copy until it goes out with stickers. A livery that has it can still turn it off anywhere
  const holoShown = (f) => !!COPY || !!f.holo;
  const holoHtml = (f) => `<label class="switch" title="Silver chrome covered in small chips of colour, in place of the layer's own colour and finish">Holographic<input id="fn-holo" type="checkbox"${f.holo ? ' checked' : ''}></label>` +
      (!f.holo ? '' : field('Style', `<select id="fn-h-style">${HOLO_STYLES.map((s, i) => opt(i, s, i === f.holo.style)).join('')}</select>`) +
        (f.holo.style === 3 ? '' : slider('fn-h-level', ...HOLO_LEVEL, f.holo.level, 'Density', 'How much of the silver the chips cover: 1 is half, 10 is nearly all')));
  const HOLO_NOTE = '<div class="note">Holographic is on, with a finish of its own. Turn it off to set one here</div>';
  const carbonName = (c) => (c.weave ? 'Forged' : 'Twill');
  // the two cards under Finish, on this tab and on Parts. The words: why one of their sliders does nothing here, or false
  const shineCards = (f, noBright, noShow) => fold('f-sparkle', 'Sparkle', sparkleHtml(f, noBright), f.sparkle ? 'On' : 'Off') + fold('f-carbon', 'Carbon', carbonHtml(f, noShow), f.carbon ? carbonName(f.carbon) : 'Off') +
    (holoShown(f) ? fold('f-holo', 'Holographic', holoHtml(f), f.holo ? HOLO_STYLES[f.holo.style] : 'Off') : '');
  function finishHtml() {
    const t = app.ftarget, d = app.doc;
    if (!t || (t.kind === 'border' && !borderColours(d).length)) return '<div class="note">Click a colour or a layer on the sheet</div>';
    if (t.kind === 'cover') return coverHtml();
    const covered = coverKind(d) === 'off' ? '' : `<div class="note">${COVERS[coverKind(d)]} is over the whole sticker, so this finish ${t.kind === 'border' && borderColours(d).length > 1 && coverKind(d) === 'sparkle' ? 'shows on the second border only' : 'does not show'}</div>`;
    const layer = t.kind === 'colour' ? null : d.layers.find((l) => l.id === t.id);
    if ([t, ...app.fmore].every((x) => x.kind === 'layer' && (d.layers.find((l) => l.id === x.id) || {}).specSrc)) return '<div class="note">Sticker, keeps its own finish</div>' + (app.fmore.length ? '' : stickerActs(layer));
    const now = actions.finishNow() || { material: 'gloss', params: null };
    const f = readFinish(now.material, now.params), preset = presetOf(f);
    const many = app.fmore.length + 1;
    const blended = many === 1 && t.kind === 'layer' && !!layer && !!layer.blend && !layer.car, under = many === 1 && sameAsPaint(layer);
    const areas = [t, ...app.fmore].every((x) => x.kind === 'area'), held = actions.selectedLayers();
    // an area is not in the paint, so what shows there does nothing for it. Brightness is the
    // whole livery's, so it stays while something painted has Sparkle too
    const NOT_PAINT = 'This only changes the shine, so there is no paint of its own to show in';
    const onPart = many === 1 && !!layer && !!layer.under; // it shades the paint as well
    const noBright = areas && !onPart && !finishList(d).some((o) => o.kind !== 'area' && readFinish(o.material, o.params).sparkle);
    const lone = many === 1 && t.kind === 'area' && layer && app.sel === layer.id, words = lone && layer.type === 'text';
    const label = many > 1 ? `${many} picked` : t.kind === 'colour' ? `<i class="sdot" style="--c:${esc(t.colour)}"></i>Everything this colour` : t.kind === 'border' ? borderColours(d).length > 1 ? 'Both borders' : 'The border' : t.kind === 'area' ? esc(layer ? layer.name : 'Area') : `Just ${esc(layer ? layer.name : 'this layer')}`;
    // a shape or text can be finished with its whole colour, or by itself
    const canScope = many === 1 && ((t.kind === 'colour' && t.layerId) || (t.kind === 'layer' && layer && !layer.car && !blended && layerColour(layer)));
    const scope = !canScope ? '' : `<div class="seg"><button data-scope="colour" aria-pressed="${t.kind === 'colour'}" title="Everything painted this colour gets the finish">All this colour</button><button data-scope="layer" aria-pressed="${t.kind === 'layer'}" title="Only this layer, whatever its colour">Just this layer</button></div>`;
    // the finish of anything else in the livery, taken over whole: no numbers to match by eye
    const others = finishList(d).filter((o) => !o.sticker && !(o.kind === t.kind && (o.kind === 'colour' ? o.colour === t.colour : o.id === t.id)));
    const same = !others.length ? '' : field('Same as', `<select id="fn-same" title="Take the finish another colour or layer has, exactly">${opt('', 'Choose…', true)}${others.map((o) =>
      opt(`${o.kind}:${o.kind === 'colour' ? o.colour : o.id}`, `${o.kind === 'colour' ? o.colour.toUpperCase() : o.name} · ${finishLabel(o.material, o.params)}`, false)).join('')}</select>`);
    const pattern = lone && layer.pattern ? layer : null, onPanels = held.length > 0 && held.every((l) => l.pattern); // a pattern's place is the panels it is on
    return covered + (words ? fold('f-textc', 'Text', textHtml(layer) + slider('f-outlineWidth', 0, 30, layer.outlineWidth || 0, 'Outline', 'Thickens the letters'), esc(layer.font || '')) : '') +
      (!pattern ? '' : fold('f-patc', 'Pattern', choosePanels(pattern) + patternKinds(pattern) + shineFade(pattern) + patternSliders(pattern), esc(patternKind(pattern.pattern.id).name))) +
      fold('f-finish', 'Finish', `<div class="ftarget"><span id="f-target">${label}</span><b id="f-label"></b></div>` + scope +
      (f.holo ? HOLO_NOTE : finishTiles(!under && preset)) +
      (!f.holo && (onPart || blended) ? `<div class="acts"><button class="btn full" data-under aria-pressed="${under}" title="The finish that is under it stays${blended ? '' : '. Only the carbon or sparkle below is added'}">Same as the paint</button></div>` : '') +
      same +
      (under || f.holo ? '' : finishSliders(f, preset)), f.holo ? 'Holographic' : under ? 'Same as the paint' : preset ? finishName(preset) : 'Custom') + shineCards(f, noBright && NOT_PAINT, areas && !onPart && NOT_PAINT) +
      // where it shows on the car, at the bottom so the finishes stay put
      (areas && layer && held.length === many ? fold('f-place', 'Place', (onPanels ? panelEdge(held.find((x) => trimCount(x)) || layer) : onCarHtml(held, layer, lone && layer.type === 'image' ? partsBtn() : '')), held.some((x) => x.mirrored) ? 'Mirrored' : '') : '');
  }

  // ---------- Map mode's two panels ----------
  const opt = (v, label, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(label)}</option>`;
  // a heading between a list's sections: not indented like a group's, and not pickable
  const section = (label) => `<option class="sect" disabled>${esc(label)}</option>`;
  function piecesHtml() {
    const list = pieces(app.doc.regionMap);
    if (!list.length) return '<div class="note">Open a blank template to get a map</div>';
    if (app.tool === 'mpair') return pairsHtml(list);
    const edit = actions.groupEditing(), picked = new Set(edit ? edit.ids : [app.piece]);
    return list.map((r, i) => `<div class="row${picked.has(r.id) ? ' sel' : ''}" data-piece="${esc(r.id)}"><span class="sw" style="background:${hue(i)}"></span><span class="name">${esc(r.name)}</span><span class="tags">${r.mirror ? '<i title="Has a twin">⇄</i>' : ''}${r.center ? '<i title="Has a centreline">┆</i>' : ''}</span></div>`).join('');
  }
  // Pair panels: the twins suggested, to check one by one; then the panels
  // with no suggestion, the pairs made, and the panels checked as having none.
  // The row clicked is in Properties (its panels go pink, on the car too) to name, confirm or change.
  function pairsHtml(list) {
    const m = app.doc.regionMap, { pairs, none } = pairList(m), o = app.pairOpen;
    const nameOf = (id) => (list.find((r) => r.id === id) || { name: id }).name;
    // label: one name, or a pair's two: the first at the left, the second at the right, ⇄ between
    const row = (key, label, tag = '', weak = false) => {
      const on = o && o.key === key;
      const names = Array.isArray(label) ? `<span class="name two"><span>${esc(label[0])}</span><i>⇄</i><span>${esc(label[1])}</span></span>` : `<span class="name">${esc(label)}</span>`;
      return `<div class="row${on ? ' sel' : ''}" data-pairrow="${esc(key)}">${names}<span class="tags${weak ? ' weak' : ''}"${tag ? ' title="How closely the two shapes match"' : ''}>${tag}</span></div>`;
    };
    const twins = list.filter((r) => r.mirror && list.findIndex((x) => x.id === r.mirror) > list.indexOf(r));
    const singles = list.filter((r) => r.noPair);
    const part = (title, rows) => (rows.length ? `<div class="sub">${title}</div>` + rows.join('') : '');
    return (pairs.length || none.length ? '' : '<div class="note">Every panel is checked</div>') +
      part('Check these', pairs.map((p) => row(`${p.a.id}|${p.b.id}`, [p.a.name, p.b.name], `${Math.round(p.fit * 100)}%`, p.weak))) +
      part('No match found', none.map((r) => row(r.id, r.name))) +
      part('Paired', twins.map((r) => row(`${r.id}|${r.mirror}`, [r.name, nameOf(r.mirror)]))) +
      part('No pair', singles.map((r) => row(r.id, r.name)));
  }
  const openPair = () => (app.mode === 'map' && app.tool === 'mpair' && app.pairOpen ? app.pairOpen.ids.map((id) => pieces(app.doc.regionMap).find((r) => r.id === id)).filter(Boolean) : []);
  function pairHtml([a, b]) {
    const together = b && a.mirror === b.id;
    const btn = (act, label, title = '', cls = '') => `<button class="btn${cls}" data-act="${act}"${title ? ` title="${title}"` : ''}>${label}</button>`;
    return [a, b].filter(Boolean).map((r, i) => `<label class="pname"><span class="sw" style="background:${PAIR_COLOURS[i]}"></span><input type="text" data-rname="${esc(r.id)}" value="${esc(r.name)}" aria-label="Name of the ${i ? 'blue' : 'pink'} panel"></label>`).join('') +
      '<div class="acts">' + (together ? btn('pairUnpair', 'Unpair')
        : a.noPair ? btn('pairHasPair', 'Has a pair', 'Puts it back in the list to pair')
        : (b ? btn('pairConfirm', 'Confirm', 'These two are twins', ' main') : '') + btn('pairNone', 'No pair', b ? 'Neither of these has a twin' : 'It has no twin')) + '</div>' +
      (together || a.noPair ? '' : `<div class="note">${b ? 'Wrong one? Click its pair on the sheet.' : 'Click its pair on the sheet.'}</div>`);
  }
  // the shared map library: browse and share for everyone; review for admins
  // (see maplib.js), on a page of its own (?review)
  function libraryHtml() {
    const rv = app.review;
    if (rv) {
      return `<div class="note">Reviewing ${esc(rv.pr.file.replace(/^cars\//, ''))} · #${rv.pr.number} by ${esc(rv.pr.by)}</div>` +
        (actions.savedAs(rv.pr.file) ? `<div class="note">Will be saved as ${esc(actions.savedAs(rv.pr.file))}</div>` : '') +
        (rv.zone ? '' : `<div class="seg"><button data-act="reviewOld" aria-pressed="${rv.side === 'old'}"${rv.old ? '' : ' disabled title="A new car: there is no map for it yet"'}>Old</button><button data-act="reviewNew" aria-pressed="${rv.side === 'new'}">New</button></div>`) +
        `<div class="acts"><button class="btn" data-act="reviewApprove" title="Merges it, with any fixes you made to New"${rv.busy ? ' disabled' : ''}>${rv.busy === 'merge' ? 'Merging…' : 'Merge'}</button><button class="btn" data-act="reviewReject" title="Closes the pull request without merging"${rv.busy ? ' disabled' : ''}>${rv.busy === 'reject' ? 'Closing…' : 'Reject'}</button></div>` +
        '<div class="acts"><button class="btn" data-act="reviewStop" title="The pull request stays open">Back to the list</button></div>';
    }
    return '<div class="acts"><button class="btn" data-act="browseMaps" title="Maps other people have made, ready to load">Browse maps…</button><button class="btn" data-act="shareMap" title="Send this map to the shared library, through GitHub">Share map…</button></div>' +
      (app.doc.mapBefore ? '<div class="acts"><button class="btn" data-act="swapMapBack" title="Puts back the map you had before the shared one. Your painting stays">Swap back</button></div>' : '') +
      (app.admin ? '<div class="acts"><button class="btn" data-act="reviewMaps" title="Opens the review page in a new tab">Review maps…</button></div>' : '');
  }
  // the review page (?review): what is waiting, in place of the start screen's words
  function drawReviews() {
    document.body.classList.toggle('reviewlist', !app.review);
    const name = (f) => f.replace(/^cars\/|\.json$/g, '').replace(/^zones\/(.+)\/(.+)$/, '$2 (exclusion zone, $1)');
    const list = app.reviewsErr ? `<div class="note">Could not reach GitHub: ${esc(app.reviewsErr)}</div>`
      : !app.reviews ? '<div class="note">Looking for maps to review…</div>'
        : !app.reviews.length ? '<div class="note">Nothing waiting for review.</div>'
          : `<div class="plist">${app.reviews.map((pr) => `<button type="button" data-review="${pr.number}"><span><b>${esc(name(pr.file))}</b><small>#${pr.number} by ${esc(pr.by)}${actions.savedAs(pr.file) ? ` · Will be saved as ${esc(actions.savedAs(pr.file))}` : ''}</small></span></button>`).join('')}</div>`;
    $('empty').innerHTML = `<div class="reviews"><h3>Maps to review</h3>` + (app.reviewKept ? `<div class="rfolder"><span class="note">Your own paint for ${esc(app.reviewKept.car)} is still to go back on the car.</span><button class="btn main" data-act="putBackNow">Put it back</button></div>` : '') + (!app.admin
      ? '<div class="note">For the people who approve shared maps.</div><div class="acts"><button class="btn main" data-act="adminSignIn">Sign in to review…</button></div>'
      : `<div class="rfolder"><span class="note">${!actions.folders() ? 'Opening a map needs Chrome or Edge.' : app.templatesDir ? `Templates folder: ${esc(app.templatesDir)}` : 'Choose the folder your car templates (PSD files) are in. They are only read, never uploaded.'}</span>` +
        `${actions.folders() ? `<button class="btn${app.templatesDir ? '' : ' main'}" data-act="pickTemplates">${app.templatesDir ? 'Change…' : 'Choose folder…'}</button>` : ''}</div>${list}` +
        '<div class="acts"><button class="btn" data-act="loadReviews">Refresh</button><button class="btn" data-act="adminSignOut">Sign out</button></div>') + '</div>';
  }
  // ?mapper: where the map is saved, and the driver's own paint when it is still to go back
  function mapsHtml() {
    const s = app.mapping, dir = app.mapsDir, row = (note, btn) => `<div class="rfolder"><span class="note">${note}</span>${btn}</div>`;
    return (app.reviewKept && !app.live ? row(`Your own paint for ${esc(app.reviewKept.car)} is still to go back on the car.`, '<button class="btn main" data-act="putBackNow">Put it back</button>') : '') +
      (!actions.folders() ? row('Saving maps needs Chrome or Edge.', '')
        : !dir ? row('Choose the folder your maps are saved in.', '<button class="btn main" data-act="pickMaps">Choose maps folder…</button>')
          : row(`Maps folder: ${esc(dir.name)}`, dir.ok ? '<button class="btn" data-act="pickMaps">Change…</button>' : '<button class="btn main" data-act="allowMaps" title="The browser wants to be asked again">Allow</button>')) +
      (s ? `<div class="note">${s.error ? esc(s.error) : s.file ? `Saved as ${esc(s.file)}` : 'Not saved yet: it is saved at the first change'}</div>` : '');
  }
  // its start screen, in place of the usual one's words
  function drawMapper() {
    const open = !!app.doc.template;
    document.body.classList.toggle('reviewlist', !open);
    if (!open) $('empty').innerHTML = `<div class="reviews"><h3>Map a car</h3><div class="note">Nothing painted here is kept: only the map, in your maps folder.</div>${mapsHtml()}<div class="acts"><button class="btn main" data-act="pickTemplate">Open blank template…</button></div></div>`;
  }
  // why the map is not reaching the car though it is switched on there
  const carNote = () => (!actions.guideOn() || (app.live && !app.liveBad) ? '' : app.live ? 'Live is paused, so the car does not have the map. Click Live to reconnect.' : 'Live is off, so the car does not have the map. Click Live at the top.');
  // a group being picked: its name, how many panels, and any that come from another group
  function groupEditHtml(m, g) {
    const from = g.ids.map((id) => m.regions.find((r) => r.id === id)).filter((r) => r && r.group && r.group !== g.was);
    return field('Name', `<input id="m-groupname" type="text" maxlength="80" placeholder="Mirrors" value="${esc(g.name)}">`) +
      '<div class="note">Click panels to pick them. Panels in a group are filled together.</div>' + howMany(g.ids.length) +
      [...new Set(from.map((r) => r.group))].map((o) => `<div class="note">${esc(from.filter((r) => r.group === o).map((r) => panelLabel(r.name).text).join(', '))} will move here from ${esc(o)}</div>`).join('') +
      jobBtns('groupCancel', 'groupDone', 'Leaves it as it was (Esc)');
  }
  // something the panel has, with the × that takes it off
  const removable = (label, value, act, tip) => field(label, `<span class="xval"><span>${esc(value)}</span><button class="rowx" data-act="${act}" title="${tip}" aria-label="${tip}">${svg('close')}</button></span>`);
  const groupRows = (m) => groupNames(m).map((g) => `<div class="row" data-editgroup="${esc(g)}" title="See its panels, add some or take some out"><span class="name">${esc(g)}</span><button class="rowx" data-delgroup="${esc(g)}" title="Delete the group. Its panels stay" aria-label="Delete ${esc(g)}">${svg('close')}</button><span class="tags">${inGroup(m, g).length}</span></div>`).join('');
  const groupsList = (m) => `<div>${groupRows(m) || '<div class="note">Panels in a group are filled together.</div>'}</div>` +
    '<div class="acts"><button class="btn" data-act="groupStartNew" title="Panels in a group are filled together">New group</button></div>';
  // the way back for links put away with their eye, on this panel or another
  const hiddenLinks = () => { const n = actions.linksHidden(); return n ? `<div class="acts"><button class="btn" data-act="linksShowAll" title="Shows every linked edge on the sheet again">Show all (${n} hidden)</button></div>` : ''; };
  // the links of one panel, by the panel each one meets
  function linksList(m, r, mine) {
    const cols = linkColours(m), name = (id) => (m.regions.find((x) => x.id === id) || { name: id }).name;
    const sides = new Set(mine.filter((l) => hasOtherSide(m, l))); // the ones with another side to match
    return (sides.size ? '<div class="linkhead">Match other side</div>' : '') + `<div>${mine.map((l) => {
      const i = m.links.indexOf(l), to = name(l.a.region === r.id ? l.b.region : l.a.region);
      return `<div class="row${l === app.linkOn ? ' sel' : ''}" data-link="${i}" title="Show it on the sheet, ready to adjust"><span class="sdot" style="--c:${cols[i]}"></span><span class="name">${esc(to)}</span>${sides.has(l) ? `<label class="switch" title="Off: adjust each side separately, for a panel that isn\'t drawn evenly. Turning it on copies this side to the other"><input type="checkbox" data-linkmatch="${i}" aria-label="Match the other side: link to ${esc(to)}"${l.apart ? '' : ' checked'}></label>` : ''}<button class="eye${actions.linkHidden(l) ? ' off' : ''}" data-linkeye="${i}" title="Show or hide its colours on the sheet, for now" aria-label="Show or hide the link to ${esc(to)}">${svg('eye')}</button><button class="rowx" data-droplink="${i}" title="Remove this link${l.apart ? '' : ', and its twin on the other side'}" aria-label="Remove the link to ${esc(to)}">${svg('close')}</button></div>`;
    }).join('') || '<div class="note">Linked edges carry paint from one panel to the next.</div>'}</div>` +
      `<div class="acts"><button class="btn" data-act="linkStart" title="Click an edge, then the edge it meets">${mine.length ? 'Link another edge' : 'Link an edge'}</button></div>` + hiddenLinks();
  }
  // Place a part: which of its three steps this is
  function layHtml(m, r) {
    const step = actions.layStep(), pl = r && (m.places || []).find((x) => x.piece.region === r.id), on = pl && m.regions.find((x) => x.id === pl.at.region);
    return step === 'pick' ? '<div class="note">Click a part on the sheet: a wing, a door handle, a bonnet trim. Click one already placed to change it.</div><div class="acts"><button class="btn" data-act="layCancel" title="Back to Select (Esc)">Done</button></div>'
      : step === 'place' ? `<b>${esc(partName(r))}</b><div class="note">Now click where it sits on the car.</div><div class="acts"><button class="btn" data-act="layCancel" title="Pick another part (Esc)">Cancel</button></div>`
        : `<b>${esc(partName(r))}</b>` + removable('Placed over', on ? on.name : '', 'unplace', 'Take it off the car') + '<div class="note">Drag it into place on the sheet.</div>' +
          `<div class="acts"><button class="btn" data-act="snapPlace" title="${SNAP_TIP}">Snap to lines</button></div>` + jobBtns('layCancel', 'layDone', 'Back to how it was (Esc)');
  }
  const SNAP_TIP = 'Fit its outline to the lines drawn on the panel. Put it roughly in place first';
  // nothing has been done to this map yet: someone else's is worth a look first
  const noMapYet = (m) => !!m && mapUntouched(m);
  function panelHtml(m, r, list) {
    const pl = (m.places || []).find((x) => x.piece.region === r.id), on = pl && list.find((x) => x.id === pl.at.region); // a loose piece placed where it sits on the car
    return field('Name', `<input id="m-name" type="text" value="${esc(r.name)}">`) +
      `<div class="acts"><button class="btn" data-act="findPanel" title="Turns it pink and every other panel grey, here and on the car (P)">${app.finding ? 'Stop finding' : 'Find on car'}</button></div>` +
      field('Twin', `<select id="m-pair" title="The same panel on the other side of the car">${opt('', 'None', !r.mirror)}${list.filter((x) => x !== r).map((x) => opt(x.id, x.name, x.id === r.mirror)).join('')}</select>`) +
      (r.mirror ? field('Flip', `<select id="m-flip" title="Which way round the twin is on the sheet">${Object.entries(MIRROR_NAMES).map(([k, v]) => opt(k, v, k === (r.mirrorKind || 'flip'))).join('')}</select>`) : '') +
      (r.group ? field('Group', `<span>${esc(r.group)}</span>`) : '') +
      (!pl ? '' : removable('Placed over', on ? on.name : '', 'unplace', 'Take it off the car') + `<div class="acts"><button class="btn" data-act="snapPlace" title="${SNAP_TIP}">Snap to lines</button></div>`) +
      (r.center ? removable('Centreline', 'Set', 'centreRemove', 'Remove the centreline') : '<div class="acts"><button class="btn" data-act="centreStart" title="Click two matching corners, one on each side">Set centreline</button></div>');
  }
  const showMapHtml = () => '<div class="maptable"><span></span><span class="col" title="The sheet on this screen">Sheet</span><span class="col" title="The car in iRacing. C turns it all on or off">Sim</span>' +
    [['Panel colours', 'colours', 'carColours', '1'],
      ['Linked edges', 'links', 'carLinks', '2'],
      ['Centrelines', 'centres', 'carCentres', '3']].map(([name, k, car, key]) =>
      `<span class="name">${name}</span><label class="switch" title="Show on the sheet"><input id="m-${k}" type="checkbox" aria-label="${name} on the sheet"${app.mapShow[k] ? ' checked' : ''}></label>` +
      `<label class="switch" title="Show on the car in iRacing (${key}). Turns Live on"><input id="m-${car}" type="checkbox" aria-label="${name} in the sim"${actions.carOn(car) ? ' checked' : ''}></label>`).join('') + '</div>' +
    `<div id="m-carnote" class="note"${carNote() ? '' : ' hidden'}>${carNote()}</div>` + (app.piece ? '' : hiddenLinks()); // with a panel picked it is under its links
  function pieceHtml() {
    const m = app.doc.regionMap, list = pieces(m), pair = openPair();
    if (!list.length) return '<div class="note">Open a blank template to get a map</div>' + libraryHtml();
    if (actions.groupEditing()) return groupEditHtml(m, actions.groupEditing());
    const r = list.find((x) => x.id === app.piece);
    if (app.tool === 'mplace') return layHtml(m, r);
    if (pair.length) return pairHtml(pair);
    const mine = r ? (m.links || []).filter((l) => l.a.region === r.id || l.b.region === r.id) : [], groups = groupNames(m).length;
    return (r ? fold('m-panel', 'Panel', panelHtml(m, r, list))
      : `<div class="note">${app.tool === 'mpair' ? 'Click a pair in the list to check it, or click a panel, then its pair on the sheet.' : 'Click a panel to name it, or to see what it meets.'}</div>`) +
      fold('m-groups', 'Groups', groupsList(m), groups || '') +
      (r ? fold('m-edges', 'Linked edges', linksList(m, r, mine), mine.length || '') : '') +
      fold('m-show', 'Show the map', showMapHtml()) +
      fold('m-file', 'Map file', (app.review || app.mapperPage ? '' : `<div class="note mapsrc">${esc(mapSource(app.doc))}</div>`) + '<div class="acts"><button class="btn" data-act="pickMapFile" title="A map saved as a file">Load map…</button><button class="btn" data-act="saveMap" title="Download this map as a file">Save map…</button></div>' + (app.review ? '' : libraryHtml())) +
      (app.mapperPage ? `<div class="under">${mapsHtml()}</div>` : '') + (app.review ? `<div class="under">${libraryHtml()}</div>` : '');
  }
  // colours in use; `max`: how many, for the swatches
  function usedColours(max = 14) {
    const n = new Map();
    const add = (c) => { const h = hexOf(c || ''); if (h) n.set(h, (n.get(h) || 0) + 1); };
    if (!app.doc.clear) add(app.doc.baseColor);
    for (const l of app.doc.layers) if (l.visible && !isArea(l)) { add(layerColour(l)); add(outlineColour(l)); } // an area paints nothing
    borderColours(app.doc).forEach(add);
    // in the order they sit in the livery (base coat, then back to front), so
    // a swatch does not jump about when a colour is used more or less
    return [...n.keys()].slice(0, max);
  }
  function greyPanelControls() {
    if (app.doc.template) return;
    for (const el of panels.props.querySelectorAll(PANEL_CONTROLS)) { el.disabled = true; (el.closest('label') || el).title = NEEDS; }
  }
  // what the settings below are about, for their heading
  function aboutWhat() {
    if (app.mode === 'map') { const r = pieces(app.doc.regionMap).find((x) => x.id === app.piece); return openPair().map((x) => x.name).join(' and ') || (r ? r.name : ''); }
    if (app.mode === 'finish') {
      const t = app.ftarget, l = t && t.kind !== 'colour' && app.doc.layers.find((x) => x.id === t.id);
      return !t ? '' : app.fmore.length ? `${app.fmore.length + 1} picked` : t.kind === 'colour' ? t.colour.toUpperCase() : t.kind === 'border' ? (borderColours(app.doc).length ? 'Border' : '') : t.kind === 'cover' ? 'Whole sticker' : l ? l.name : '';
    }
    if (app.sel === 'base') return 'Base coat';
    if (app.sel === 'border') return 'Border';
    const part = actions.swatchAt(app.sel), many = actions.selectedLayers();
    if (part) return part.name;
    return many.length > 1 ? `${many.length} layers` : many.length ? many[0].name : '';
  }
  const listName = () => (app.mode === 'map' ? (app.tool === 'mpair' ? 'Pairs' : 'Panels') : app.mode === 'finish' ? 'Spec map' : app.mode === 'parts' ? 'Parts' : 'Layers');
  function drawHeads() {
    const what = job() || isShut('props') ? '' : aboutWhat();
    panels.layers.querySelector('h2').textContent = listName();
    panels.props.querySelector('h2').innerHTML = (job() || 'Properties') + (what ? `: <span>${esc(what)}</span>` : '');
  }
  let was = ''; // what the panel was about when it was last built
  const SCROLLS = ['.fonts', '.ptiles'];
  function drawPanels() {
    const inMap = app.mode === 'map', inFinish = app.mode === 'finish';
    const props = panels.props.querySelector('.body'), about = JSON.stringify([app.mode, app.tool, app.sel, app.ftarget, app.piece]), same = about === was;
    // lists stay where they were scrolled to, and the font search keeps the cursor
    const at = same ? SCROLLS.map((q) => (props.querySelector(q) || {}).scrollTop) : [], hold = document.activeElement && document.activeElement.id === 'f-fontq';
    if (!same) { was = about; fontQ = ''; }
    drawHeads();
    panels.layers.querySelector('.body').innerHTML = inMap ? piecesHtml() : inFinish ? finishesHtml() : app.mode === 'parts' ? partsListHtml() : layersHtml();
    for (const el of panels.layers.querySelector('.body').children) el.inert = !!job(); // the list waits for the job, but still scrolls
    props.innerHTML = inMap ? pieceHtml() : app.picking ? pickingHtml() : toolCard() + (inFinish ? finishHtml() : propsHtml());
    // something else picked, and none of its cards is one left open: its first one opens
    const cards = [...props.querySelectorAll(':scope > .card')];
    if (inMap) { // a panel picked shows its own settings; with none, a car with no map yet shows where to find one
      const own = [$('m-panel'), $('m-edges')].filter(Boolean);
      if (!same && own.length && !own.some((c) => c.open)) openCard(own[0]);
      else if (!same && !own.length && $('m-file') && noMapYet(app.doc.regionMap)) openCard($('m-file'));
    } else if (inFinish) { // its finish shows, whatever of the other tabs' cards is open
      if (!same && $('f-finish') && !['f-finish', 'f-sparkle', 'f-carbon', 'f-holo'].some((id) => $(id) && $(id).open)) openCard($('f-finish'));
    } else if (!same && cards.length && !cards.some((c) => c.open)) openCard(cards[0]);
    if (!same) props.scrollTop = 0;
    const bar = panels.props.querySelector('.savedbar');
    bar.hidden = pane.saved !== 'always' || !!job() || (app.mode !== 'paint' && app.mode !== 'parts');
    bar.innerHTML = bar.hidden ? '' : '<b>Saved colours</b>' + savedHtml(colourNow().linked);
    if (fontQ) findFonts();
    SCROLLS.forEach((q, i) => {
      const box = props.querySelector(q), on = box && box.querySelector('[aria-pressed="true"]');
      if (at[i] !== undefined && box) box.scrollTop = at[i];
      else if (on) box.scrollTop = on.offsetTop - box.offsetTop - box.clientHeight / 2 + on.offsetHeight / 2;
    });
    if (hold && $('f-fontq')) { const b = $('f-fontq'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }
    greyPanelControls();
    sayFinish(); drawBalls(); drawPatterns();
    if (props.querySelector('.fonts')) for (const f of GOOGLE_FONTS) showFont(f);
    for (const f of app.doc.googleFonts || []) if (props.querySelector('.fonts')) showFont(f);
    const cur = panels.layers.querySelector('.row.sel');
    if ((inMap || app.mode === 'parts') && cur && !actions.groupEditing()) cur.scrollIntoView({ block: 'nearest' });
  }
  const refreshChrome = () => drawChrome();
  const refresh = () => { drawChrome(); drawPanels(); if (app.reviewPage) drawReviews(); if (app.mapperPage) drawMapper(); };

  // A slider and the box beside it are one control. A value typed in the box
  // moves the slider and is announced as the slider's own change, so nothing
  // else needs to know about the box; a dragged slider fills the box in.
  const fillIn = (t) => {
    const bar = t.closest('.fillbar');
    if (bar) bar.style.cssText = slVars(+t.value, +t.min, +t.max);
    for (const box of document.querySelectorAll(`.nbox[data-for="${t.id}"]`)) if (document.activeElement !== box) box.value = t.value; // not under a half-typed number
  };
  // sliders kept up with a drag on the sheet: { id: value }
  const slid = (vals) => { for (const [id, v] of Object.entries(vals)) { const t = $(id); if (t) { t.value = v; fillIn(t); } } };
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.classList && t.classList.contains('nbox')) {
      const s = $(t.dataset.for), v = Math.max(+t.min, Math.min(+t.max, +t.value));
      if (!s || t.value === '' || !Number.isFinite(v)) return; // half-typed
      s.value = v;
      s.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (t.type === 'range') {
      fillIn(t);
    } else if (t.type === 'color' && t.id) { // its code beside it
      const box = document.querySelector(`[data-hexfor="${t.id}"]`);
      if (box && document.activeElement !== box) box.value = t.value.toUpperCase();
    }
  }, true);
  // What rebuilds a panel waits until the mouse button is up: a click that takes the
  // cursor out of a box would otherwise lose the button it was on its way to.
  let pressing = false;
  const waiting = [];
  const afterPress = (fn) => { if (pressing) waiting.push(fn); else fn(); };
  const released = () => { pressing = false; setTimeout(() => waiting.splice(0).forEach((fn) => fn()), 0); };
  document.addEventListener('pointerdown', () => { pressing = true; }, true);
  document.addEventListener('pointerup', released, true);
  document.addEventListener('pointercancel', released, true);
  document.addEventListener('dragend', released, true); // a row being dragged sends no pointerup
  // Drags in a panel: f(event) for each move, then done(moved). The box the cursor was in is left first.
  const dragOn = (e, el, f, done) => {
    e.preventDefault();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    el.setPointerCapture(e.pointerId);
    let went = 0, x = e.clientX;
    const move = (m) => { went += Math.abs(m.clientX - x); f(m, m.clientX - x, went); x = m.clientX; };
    const up = () => { for (const k of ['pointermove', 'pointerup', 'pointercancel']) el.removeEventListener(k, k === 'pointermove' ? move : up); done(went >= 3); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  // The handle goes to where the line is pressed, then follows the pointer; pressed on the
  // handle itself it stays put until it is dragged. Shift moves it slowly.
  document.addEventListener('pointerdown', (e) => {
    const line = e.button === 0 && e.target.closest && e.target.closest('.track');
    const r = line && line.parentElement.querySelector('input[type="range"]');
    if (!r || r.disabled) return;
    const min = +r.min, max = +r.max, step = +r.step || 1, box = line.getBoundingClientRect(), per = (max - min) / Math.max(1, box.width), first = r.value;
    let v = +r.value;
    const set = () => {
      const n = Math.round(Math.max(min, Math.min(max, v)) / step) * step;
      if (n === +r.value) return;
      r.value = n;
      r.dispatchEvent(new Event('input', { bubbles: true }));
    };
    if (Math.abs(e.clientX - box.left - Math.max(8, Math.min(box.width - 8, (v - min) / per))) > 10) { v = min + (e.clientX - box.left) * per; }
    dragOn(e, line, (m, dx) => { v = Math.max(min, Math.min(max, v + dx * (m.shiftKey ? Math.min(per, Math.max(per / 8, 0.05)) : per))); set(); },
      () => { if (r.value !== first && r.isConnected) r.dispatchEvent(new Event('change', { bubbles: true })); });
    set();
  }, true);
  // A fade's handles: dragged along it, between their neighbours, or clicked for their colour
  document.addEventListener('pointerdown', (e) => {
    const h = e.button === 0 && e.target.closest && e.target.closest('.stop');
    if (!h) return;
    const k = h.dataset.stop, bar = h.parentElement, w = bar.clientWidth;
    dragOn(e, h, (m, dx, went) => { if (went >= 3 && k !== 'own' && k !== 'end') moveStop(+k, dx / w, bar, h); }, (moved) => {
      if (k === 'own' && !moved) return $('c-pick').click();
      if (k !== 'own') pickStop(k === 'end' ? 'end' : +k);
      if (moved && k !== 'own' && k !== 'end') actions.change({ now: true });
    });
  }, true);
  document.addEventListener('keydown', (e) => {
    const h = e.target.closest && e.target.closest('.stop');
    if (!h || !/^(Arrow(Left|Right)|Enter| )$/.test(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const k = h.dataset.stop;
    if (!e.key.startsWith('Arrow')) return k === 'own' ? $('c-pick').click() : pickStop(k === 'end' ? 'end' : +k);
    if (k !== 'own' && k !== 'end') moveStop(+k, e.key === 'ArrowLeft' ? -0.01 : 0.01, h.parentElement, h);
  }, true);
  const fadeLayer = () => { const ls = actions.selectedLayers().filter((l) => l.type === 'fill' && !isArea(l)); return ls.find((l) => l.fillType === 'linear' || l.fillType === 'radial') || ls[0]; };
  function moveStop(k, by, bar, h) {
    const l = fadeLayer(), stops = (l && l.stops) || [];
    if (!stops[k]) return;
    const lo = k ? stops[k - 1].at : 0, hi = k + 1 < stops.length ? stops[k + 1].at : 1;
    actions.fadeColour(k, { at: Math.max(lo + 0.01, Math.min(hi - 0.01, stops[k].at + by)) });
    h.style.left = fadeLayer().stops[k].at * 100 + '%';
    bar.style.setProperty('--g', fadeCss(fadeLayer()));
  }
  // the fade's handle whose colour shows: also set by the app when it adds one
  function pickStop(k) { fadeAt = k; const l = fadeLayer(); if (l) fadeOf = l.id; refresh(); }
  // A box that is done with says so as its slider's 'change'. That waits until
  // the boxes are left altogether: some panels are rebuilt on it, which would
  // take the next box from under a click that goes straight from one to another.
  const isBox = (el) => !!(el && el.classList && el.classList.contains('nbox'));
  let owed = null;
  const settleBoxes = () => {
    if (pressing) return void waiting.push(settleBoxes);
    if (isBox(document.activeElement) || !owed) return;
    const s = owed; owed = null;
    if (s.isConnected) s.dispatchEvent(new Event('change', { bubbles: true }));
  };
  document.addEventListener('change', (e) => {
    const t = e.target, s = isBox(t) && $(t.dataset.for);
    if (!s) return;
    t.value = s.value; // what it came to, held within its range
    owed = s;
    setTimeout(settleBoxes, 0);
  }, true);
  document.addEventListener('focusout', (e) => { if (isBox(e.target)) setTimeout(settleBoxes, 0); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (isBox(e.target) || (e.target.dataset && e.target.dataset.hexfor))) { e.preventDefault(); e.target.blur(); } }, true); // Enter: done with the box
  // a colour's code typed: the same as choosing it in its square
  document.addEventListener('change', (e) => {
    const t = e.target, box = t.dataset && t.dataset.hexfor && $(t.dataset.hexfor), hex = box && hexOf(t.value);
    if (!box) return;
    e.stopPropagation();
    if (!hex) { t.value = box.value.toUpperCase(); return; } // not a colour: back to what it was
    t.value = hex.toUpperCase();
    if (hex === box.value) return;
    box.value = hex;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    afterPress(() => (box.isConnected ? box.dispatchEvent(new Event('change', { bubbles: true })) : refresh()));
  }, true);

  // controls inside Properties: these must not rebuild the panel they sit in
  // the colour box at the top of Properties
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (!t.dataset || !t.dataset.colour) return;
    const v = t.value;
    const sw = panels.layers.querySelector(`[data-layer="${CSS.escape(String(app.sel))}"] .sw`);
    if (sw && (app.sel === 'base' || (actions.selected() || {}).type === 'fill')) sw.style.background = v;
    actions.setColour(v);
    // a picture's first colour: "Original colours" comes on (the colour boxes are left alone, one is in use)
    if (app.mode === 'paint' && (actions.selected() || {}).type === 'image' && panels.props.querySelector('[data-act="ownColours"]:disabled')) { const b = panels.props.querySelector('[data-act="ownColours"]'); b.disabled = false; }
  });
  panels.props.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'f-fontq') { fontQ = t.value; findFonts(); return; }
    const layer = app.doc.layers.find((x) => x.id === app.sel);
    // Finish mode's sliders: the finish's numbers; the preview follows in place
    const weave = /^fn-c-(size|contrast|show)$/.exec(t.id || '');
    if (weave) { actions.setCarbon(weave[1], +t.value); sayFinish(); return; }
    if (/^fn-v-/.test(t.id || '')) { actions.setCover(t.id.slice(5), +t.value); return; }
    if (t.id === 'fn-h-level') { actions.setHolo('level', +t.value); return; }
    const fn = /^fn-(met|rough|clear|amount|size|strength|bright)$/.exec(t.id || '');
    if (fn) { actions.tweakFinish(fn[1], +t.value); sayFinish(); return; }
    if (t.id === 'f-fade-to' || t.dataset.fstop !== undefined) {
      if (t.id === 'f-fade-to') actions.setFade('to', t.value); else actions.fadeColour(+t.dataset.fstop, { color: t.value });
      const h = panels.props.querySelector('.stop[aria-pressed="true"]');
      if (h) { h.style.setProperty('--c', t.value); h.parentElement.style.setProperty('--g', fadeCss(fadeLayer())); }
      return;
    }
    if (t.dataset.repc !== undefined) { if (+t.dataset.repc < 0) actions.setColour(t.value); else actions.repeatColour(+t.dataset.repc, t.value); return; } // -1: the layer's own colour
    const rep = /^f-rep-(count|rows|gapX|gapY|angle|space|rSize|rTurn)$/.exec(t.id || '');
    if (rep) { actions.setRepeat({ [rep[1]]: +t.value }, false); return; }
    const pat = /^f-pat-(size|turn|dx|dy)$/.exec(t.id || '');
    if (pat) { actions.setPattern(pat[1], +t.value); return; }
    if (/^f-edge-.*(width|color|gap)$/.test(t.id)) { actions.setBorder(t.id.slice(7), t.type === 'color' ? t.value : +t.value); return; }
    if (t.id === 'f-line-width' || t.id === 'f-line-color') { actions.setOutline(t.id.slice(7), t.type === 'color' ? t.value : +t.value); return; }
    if (t.id === 'f-turn') { actions.turnTo(+t.value); return; }
    if (t.id === 'f-ban') { actions.setBand({ width: +t.value }, true); return; }
    // plain settings: the control's id names the layer setting it sets
    const m = /^f-(fx-)?(fontSize|outlineWidth|outlineColor|letterSpacing|lineSpacing|curve|rotation|shadow|shadowColor|shadowDX|shadowDY|text)$/.exec(t.id || '');
    if (m && layer) {
      const v = t.type === 'range' ? +t.value : t.value;
      actions.setProp((m[1] ? 'fx.' : '') + m[2], v);
      if (m[2] === 'text') { drawHeads(); const row = panels.layers.querySelector(`[data-layer="${CSS.escape(layer.id)}"] .name`); if (row) row.textContent = layer.name;
        const fin = panels.layers.querySelector(`[data-fin="${CSS.escape('area:' + layer.id)}"] .name`), of = $('f-target');
        if (fin) fin.textContent = layer.name;
        if (of) of.textContent = layer.name; }
      return;
    }
    if (t.id === 'f-opacity' && layer) {
      for (const x of actions.selectedLayers()) x.opacity = t.value / 100;
      actions.change({ panels: false });
    }
    if (t.id === 'f-gopacity') actions.setGroupLook({ opacity: t.value / 100 }, true);
  });
  document.addEventListener('input', (e) => { // the armed tool's own choices, in the pane or beside the strip
    if (e.target.id === 'f-stamp-size') actions.setStamp({ size: +e.target.value });
    else if (e.target.id === 'f-stamp') actions.setStamp({ key: e.target.value });
    else if (e.target.id === 'f-band') actions.setBandWidth(+e.target.value);
    else if (e.target.id === 'f-band-start') actions.setBandEnds({ start: e.target.value });
    else if (e.target.id === 'f-band-end') actions.setBandEnds({ end: e.target.value });
  });
  // Layers list: drag a row up or down to change what is in front of what.
  // The top of the list is the front of the sheet.
  let dragId = null;
  let dragWhole = false; // the row being dragged is a group's own: all its layers move
  const dropMark = (row, cls) => { for (const r of panels.layers.querySelectorAll('.drop-above, .drop-below, .drop-into')) r.classList.remove('drop-above', 'drop-below', 'drop-into'); if (row && cls) row.classList.add(cls); };
  // the top half of a row is just above it, the bottom half just below;
  // a group's own row takes a layer into the group, save its top quarter
  // (just above the group, so there is still a way above one at the top of the list)
  const dropSpot = (e) => {
    const row = e.target.closest('.row[data-layer]');
    if (!row || !dragId || row.dataset.layer === dragId) return null;
    const box = row.getBoundingClientRect(), y = (e.clientY - box.top) / box.height;
    if (isBottom(row.dataset.layer)) return { row, at: 'above' }; // nothing goes behind the base coat
    if (row.dataset.group === PARTS && app.doc.target === 'car') return { row, at: y < 0.5 ? 'above' : 'below' }; // nothing else goes in with the parts
    if (row.dataset.group && !dragWhole) return { row, at: y < 0.25 ? 'above' : 'into' };
    return { row, at: y < 0.5 ? 'above' : 'below' };
  };
  panels.layers.addEventListener('dragstart', (e) => {
    const row = e.target.closest('.row[data-layer][draggable]');
    if (!row || app.mode === 'map') { e.preventDefault(); return; }
    dragId = row.dataset.layer; dragWhole = !!row.dataset.group;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
  });
  panels.layers.addEventListener('dragover', (e) => {
    const spot = dropSpot(e);
    if (!spot) { dropMark(null); return; }
    e.preventDefault();
    dropMark(spot.row, 'drop-' + spot.at);
  });
  panels.layers.addEventListener('drop', (e) => {
    const spot = dropSpot(e);
    dropMark(null);
    if (!spot) return;
    e.preventDefault();
    // above a row in the list = in front of that layer on the sheet
    // (a group's own row stands for its front layer: into the group = in front of that one, in the group;
    // a layer dropped beside one of a group's layers is in that group, beside any other row it is in none)
    const { row, at } = spot, gid = row.dataset.group;
    const id = gid === PARTS && at === 'below' ? app.doc.layers.find((l) => l.groupId === PARTS).id : row.dataset.layer; // under all of them
    const join = gid ? (at === 'into' ? gid : null) : (app.doc.layers.find((l) => l.id === id) || {}).groupId || null;
    actions.reorder(dragId, id, at !== 'below', dragWhole, join);
  });
  // A name in the list is renamed by a double click, or by a click on it once
  // it is already the one selected (as file lists do). The first click selects,
  // which redraws the list, so the browser's own dblclick never arrives (its
  // target is gone): two clicks on the same name, close together, are counted here.
  let nameClick = { key: null, at: 0 };
  panels.layers.addEventListener('click', (e) => {
    const row = e.target.closest('.row[data-layer]');
    if (!row || isBottom(row.dataset.layer) || e.target.matches('.rename') || !e.target.closest('.name') || e.shiftKey || e.ctrlKey || e.metaKey || row.dataset.group === PARTS && app.doc.target === 'car' || (app.mode !== 'paint' && app.mode !== 'parts')) return;
    const gid = row.dataset.group, key = gid || row.dataset.layer, sel = actions.selectedLayers();
    const twice = nameClick.key === key && performance.now() - nameClick.at < 450;
    const already = gid ? sel.length === app.doc.layers.filter((l) => l.groupId === gid).length && sel.every((l) => l.groupId === gid) : sel.length === 1 && sel[0].id === key;
    nameClick = twice ? { key: null, at: 0 } : { key, at: performance.now() };
    if (!twice && !already) return;
    e.stopPropagation(); // it is already selected: nothing else to do with this click
    nameClick = { key: null, at: 0 };
    renameHere(row, gid, key);
  }, true);
  // The name turns into a box where it is: Enter or a click away keeps it, Esc leaves it as it was.
  function renameHere(row, gid, key) {
    const span = row.querySelector('.name'), box = document.createElement('input');
    box.className = 'name rename';
    box.value = span.textContent;
    box.setAttribute('aria-label', 'Name');
    span.replaceWith(box);
    row.draggable = false; // so dragging in the box selects its text
    let done = false;
    const end = (keep) => {
      if (done) return;
      done = true;
      const name = box.value.trim();
      if (keep && name && name !== span.textContent) gid ? actions.renameGroup(gid, name) : actions.renameLayer(key, name);
      else if (box.isConnected) { box.replaceWith(span); row.draggable = true; }
    };
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') end(true);
      else if (e.key === 'Escape') end(false);
    });
    box.addEventListener('blur', () => end(true));
    for (const t of ['click', 'dblclick', 'mousedown', 'pointerdown', 'contextmenu']) box.addEventListener(t, (e) => e.stopPropagation());
    box.focus();
    box.select();
  }
  // Parts tab: the row under the pointer lights its part
  panels.layers.addEventListener('pointerover', (e) => { const t = e.target.closest('[data-swpick]'); actions.looseHover(t ? t.dataset.swpick : null); });
  panels.layers.addEventListener('pointerleave', () => actions.looseHover(null));
  // the name of the group being picked: kept as it is typed, as each panel clicked rebuilds the box
  panels.props.addEventListener('input', (e) => { if (e.target.id === 'm-groupname') actions.groupName(e.target.value); });
  panels.props.addEventListener('keydown', (e) => {
    if (e.target.id !== 'm-groupname' || (e.key !== 'Escape' && e.key !== 'Enter')) return;
    e.preventDefault(); e.stopPropagation();
    e.key === 'Enter' ? actions.groupDone() : actions.groupCancel();
  });
  // the pairing list: the row under the pointer lights its panels; a name box in Properties renames its panel
  panels.layers.addEventListener('pointerover', (e) => {
    const row = e.target.closest && e.target.closest('[data-pairrow]');
    actions.pairHover(row ? row.dataset.pairrow.split('|') : null);
  });
  panels.layers.addEventListener('pointerleave', () => actions.pairHover(null));
  // a panel's links: the row under the pointer shows on the sheet
  panels.props.addEventListener('pointerover', (e) => { const row = e.target.closest('[data-link]'); actions.linkHover(row ? +row.dataset.link : null); });
  panels.props.addEventListener('pointerleave', () => actions.linkHover(null));
  panels.props.addEventListener('change', (e) => {
    if (e.target.dataset.linkmatch) return actions.linkMatch(+e.target.dataset.linkmatch, e.target.checked);
    if (e.target.dataset.rname) actions.pairRename(e.target.dataset.rname, e.target.value.trim());
  });
  panels.layers.addEventListener('dragend', () => { dragId = null; dropMark(null); });

  // Every colour box opens the app's own colour pop-up (see picker.js), which
  // has the livery's colours in it; the browser's own is never shown.
  // While a colour is being chosen the panels are left alone (so they do not
  // jump under the mouse); once it is let go of, or the pop-up closes, the
  // swatches, chips and dots elsewhere catch up.
  const picker = initPicker({
    colours: () => ({ saved: app.doc.palette.map((c) => ({ name: c.name, color: hexOf(c.color) })).filter((c) => c.color), used: usedColours() }),
    settled: () => refresh(),
  });
  document.addEventListener('change', (e) => { if (e.target instanceof HTMLInputElement && e.target.type === 'color') refresh(); });
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || t.type !== 'color' || !t.id) return;
    e.preventDefault();
    picker.open(t);
  }, true);

  // a saved colour is renamed, changed or deleted from its square
  document.addEventListener('contextmenu', (e) => {
    const c = e.target.closest('[data-pal]');
    if (!c) return;
    const id = esc(c.dataset.pal);
    palAt = e;
    openCtx(e, [['Rename…', '', 'renameColour:' + id], ['Change colour…', '', 'recolour:' + id, { tip: 'What is set to it changes with it' }], ['Delete', '', 'deleteColour:' + id, { tip: 'What is painted with it stays as it is' }]]);
  });
  // Change colour…: the colour pop-up needs a colour box to work, so one is put, unseen, where the menu was
  let palAt = null;
  function recolour(id) {
    const c = app.doc.palette.find((x) => x.id === id);
    if (!c) return;
    $('pal-box')?.remove();
    const box = document.createElement('input');
    Object.assign(box, { type: 'color', id: 'pal-box', value: hexOf(c.color) || '#000000', tabIndex: -1 });
    box.style.cssText = `position:fixed;left:${palAt.clientX}px;top:${palAt.clientY}px;width:0;height:0;border:0;opacity:0;pointer-events:none`;
    document.body.append(box);
    box.oninput = () => actions.recolour(id, box.value, true);
    box.onchange = () => { actions.recolour(id, box.value); box.remove(); };
    picker.open(box);
  }
  panels.props.addEventListener('toggle', (e) => {
    if (!e.target.classList.contains('card')) return;
    if (e.target.open && pane.open === 'one') { // the others close
      openFolds.clear();
      for (const c of panels.props.querySelectorAll('.card[open]')) if (c !== e.target) c.open = false;
    }
    if (e.target.open) openFolds.add(e.target.id); else openFolds.delete(e.target.id);
    try { localStorage.setItem('next-cards', JSON.stringify([...openFolds])); } catch { /* kept for this visit */ }
  }, true);
  panels.props.addEventListener('change', (e) => {
    const id = e.target.id;
    if (app.mode === 'parts' && (id === 'fn-carbon' || id === 'fn-sparkle' || id === 'fn-holo')) return actions.partTexture(id.slice(3), e.target.checked);
    if (id === 'f-paintover') return actions.setPaintOver(e.target.checked);
    if (id === 'fn-carbon') return actions.setCarbon('on', e.target.checked);
    if (id === 'fn-holo') return actions.setHolo('on', e.target.checked);
    if (id === 'fn-h-style') return actions.setHolo('style', +e.target.value);
    if (id === 'fn-c-across') return actions.setCarbon('across', e.target.checked ? 1 : 0);
    if (id === 'fn-sparkle') return actions.tweakFinish('sparkle', e.target.checked);
    if (id === 'fn-same') { if (e.target.value) actions.copyFinish(e.target.value); return; }
    if (/^fn-/.test(id)) return refresh(); // a slider let go: Reset comes or goes, the list's name updates
    if (id === 'f-ban-start' || id === 'f-ban-end') return actions.setBand({ [id.slice(6)]: e.target.value });
    if (/^f-edge-.*(on|fill)$/.test(id)) return actions.setBorder(id.slice(7), e.target.checked);
    if (/^f-edge-/.test(id)) return refresh(); // a colour or a width let go: the list's swatch
    if (id === 'f-line-on') return actions.setOutline('on', e.target.checked);
    if (id === 'f-inplace') return actions.setInPlace(e.target.checked);
    if (id === 'f-mirrored') return actions.mirror();
    if (id === 'f-continues') return actions.continues();
    if (id === 'f-swclear') return actions.clearBackground(e.target.checked);
    if (id === 'f-fontWeight') { actions.setProp('fontWeight', +e.target.value === 400 ? null : +e.target.value); return; }
    if (id === 'f-align') { actions.setProp('align', e.target.value === 'center' ? null : e.target.value); return; }
    if (id === 'f-pat-reverse') return actions.setPattern('reverse', e.target.checked);
    if (id === 'f-fade') return actions.setFade('on', e.target.checked);
    if (id === 'f-rep-on') return actions.setRepeat(e.target.checked ? {} : null);
    if (id === 'f-rep-way') return actions.setRepeat({ way: e.target.value });
    if (id === 'f-rep-fill') return actions.setRepeat({ fill: e.target.checked });
    if (id === 'f-rep-mix') return actions.setRepeat({ mix: e.target.value });
    if (id === 'f-rep-fadeOut' || id === 'f-rep-shrink') return actions.setRepeat({ [id.slice(6)]: e.target.checked });
    if (id === 'f-rep-addshape') { if (e.target.value) actions.addRepeatShape(e.target.value); return; }
    if (e.target.dataset.fstop !== undefined) return; // as the Repeat colours just below
    if (e.target.dataset.repc !== undefined) return; // nothing is redrawn: that would swallow the click that took the focus away
    if (id === 'f-fade-out') return actions.setFade('out', e.target.checked);
    if (id === 'f-italic') { actions.setProp('italic', e.target.checked); return; }
    if (id === 'f-mirrorFlip') { actions.setProp('mirrorFlip', e.target.checked); return; }
    if (id === 'f-clip') return actions.clip();
    if (id === 'f-gblend') return actions.setGroupLook({ blend: e.target.value });
    if (id === 'f-gmask') return actions.setGroupLook({ mask: e.target.checked });
    if (id === 'f-blend') { actions.setProp('blend', e.target.value || null); return; }
    if (id === 'm-name') return actions.mapRename(e.target.value.trim());
    if (id === 'm-pair') return actions.mapPair(e.target.value);
    if (id === 'm-flip') return actions.mapFlip(e.target.value);
    if (id === 'm-colours') return actions.toggleMapShow('colours');
    if (id === 'm-links') return actions.toggleMapShow('links');
    if (id === 'm-centres') return actions.toggleMapShow('centres');
    if (['m-carColours', 'm-carLinks', 'm-carCentres'].includes(id)) return actions.toggleCarPart(id.slice(2));
  });

  // ---------- messages ----------
  // One column at the foot of the sheet, newest at the bottom. A problem (bad)
  // stays until it is closed, so it cannot be missed; the same one twice shows
  // once. An ordinary message is one at a time and fades by itself: something done
  // has a tick (say), a tip or a "do this first" has nothing (tip).
  let plain = null, plainTimer = null;
  // about: what a problem is with, so fixed(about) takes its message down once it is put right
  const fixed = (about) => $('toasts').querySelectorAll(`.toast[data-about="${about}"]`).forEach((t) => t.remove());
  function say(msg, bad = false, about = '') {
    const box = $('toasts');
    if (bad) {
      if (about) fixed(about);
      if ([...box.querySelectorAll('.toast.bad > span')].some((s) => s.textContent === msg)) return;
      const t = document.createElement('div');
      t.className = 'toast bad';
      if (about) t.dataset.about = about;
      t.innerHTML = `<i class="badge warn">!</i><span></span><button type="button" class="rowx" title="Close" aria-label="Close this message">${svg('close')}</button>`;
      t.querySelector('span').textContent = msg;
      t.lastChild.onclick = () => t.remove();
      box.append(t);
      return;
    }
    fading('toast', `<i class="badge">${svg('tick')}</i>`, msg, 3200);
  }
  const tip = (msg) => fading('toast plain', '', msg, Math.max(3200, msg.length * 70)); // it is there to be read, so a long one stays longer
  function fading(cls, icon, msg, ms) {
    if (plain) plain.remove();
    clearTimeout(plainTimer);
    const t = plain = document.createElement('div');
    t.className = cls;
    t.innerHTML = icon + '<span></span>';
    t.lastChild.textContent = msg;
    $('toasts').append(t);
    plainTimer = setTimeout(() => { t.remove(); if (plain === t) plain = null; }, ms);
  }

  // A question that can wait, in the same place: it stays until one of its buttons is
  // pressed. One at a time. buttons: [label, what it does]; the ✕ does nothing.
  let offered = null, noted = null;
  function closeOffer() { if (offered) offered.remove(); offered = null; }
  function offer(msg, buttons) { closeOffer(); offered = staying(msg, buttons); }
  // A plain message with too much in it to fade. One at a time, and beside a question, not in its place
  function note(msg, buttons = []) {
    if (noted) noted.remove();
    if (plain) plain.remove(); // "Reading…": it is read
    noted = staying(msg, buttons);
  }
  function staying(msg, buttons) {
    const t = document.createElement('div');
    t.className = 'toast plain offer';
    t.setAttribute('role', 'status');
    t.innerHTML = `<span></span>${buttons.map(([label], i) => `<button type="button" data-i="${i}">${esc(label)}</button>`).join('')}<button type="button" class="rowx" title="Close" aria-label="Close this message">${svg('close')}</button>`;
    t.firstChild.textContent = msg;
    t.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      t.remove();
      if (t === offered) offered = null;
      if (b.dataset.i) buttons[+b.dataset.i][1]();
    };
    $('toasts').prepend(t);
    return t;
  }

  // ---------- dialogs ----------
  const dlg = $('dlg');
  $('dlg-cancel').addEventListener('click', () => dlg.close('cancel'));
  $('dlg-x').addEventListener('click', () => dlg.close('cancel'));
  // the bottom bar's left side: buttons a dialog adds of its own, across from OK and Close
  const acts = document.createElement('span');
  acts.id = 'dlg-acts';
  acts.style.cssText = 'display:flex;gap:8px;margin-right:auto';
  dlg.querySelector('footer').prepend(acts);
  // A click outside closes only a dialog that holds nothing to lose (light). Both the press
  // and the release must be outside, so a drag that strays out of the box keeps it open.
  let light = false, pressOut = false;
  const outside = (e) => { const r = dlg.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
  dlg.addEventListener('pointerdown', (e) => { pressOut = light && e.target === dlg && outside(e); });
  dlg.addEventListener('pointerup', (e) => { if (pressOut && e.target === dlg && outside(e)) dlg.close('cancel'); pressOut = false; });
  // body: trusted markup built here (callers escape anything a user typed)
  function ask({ title, body = '', ok = 'OK', cancel = 'Cancel', lightClose = false }) {
    light = lightClose;
    acts.innerHTML = ''; acts.onclick = null;
    return new Promise((resolve) => {
      $('dlg-title').textContent = title;
      $('dlg-body').innerHTML = body && !body.includes('<') ? `<div class="note">${body}</div>` : body;
      $('dlg-ok').hidden = ok === null;
      $('dlg-ok').textContent = ok || '';
      $('dlg-cancel').hidden = cancel === null;
      $('dlg-cancel').textContent = cancel || '';
      dlg.returnValue = '';
      dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
      dlg.showModal();
    });
  }
  async function askText({ title, label, value = '', ok = 'OK' }) {
    const p = ask({ title, ok, body: `<label><span>${esc(label)}</span><input id="dlg-text" type="text" value="${esc(value)}"></label>` });
    $('dlg-text').select();
    return (await p) ? $('dlg-text').value.trim() || null : null;
  }
  // What came in looking different from the file, layer by layer. flat: the file has its own
  // finished picture → true to use that instead
  const importDiffs = (list, flat) => ask({
    title: 'Differences from the file', ok: flat ? "Use the file's picture" : null, cancel: flat ? 'Keep the layers' : 'Close', lightClose: true,
    body: `<ul class="differs">${list.map(({ name, why }) => `<li><b>${esc(name)}</b>: ${esc(why.join(', '))}</li>`).join('')}</ul>` +
      (flat ? '<div class="note">The file also holds its own finished picture. It can go in as one flat layer in place of these layers: it looks exactly right, with everything the file had switched on, but its parts cannot be moved or recoloured. Ctrl+Z brings the layers back.</div>' : ''),
  });
  // the exclusion zone about to be sent: what it is for, and a look at it → { league, png, mesh }, or null
  async function zoneSubmit({ car, folder, league, thumb }) {
    const p = ask({ title: 'Submit exclusion zone', ok: 'Submit', body:
      `<img class="zthumb" alt="The zone to be sent" src="${esc(thumb)}">` +
      `<div class="note">Car: ${esc(car)}<br>Paints folder: ${esc(folder)}</div>` +
      `<label><span>League</span><input id="z-league" type="text" value="${esc(league)}" placeholder="my-league"></label>` +
      '<label class="switch" title="Also download the zone as a picture, to share with the drivers">Save PNG<input id="z-png" type="checkbox" checked></label>' +
      '<label class="switch" title="Puts the template under the zone in the picture, so drivers can see where it sits">Include mesh<input id="z-mesh" type="checkbox"></label>' });
    $('z-league').focus();
    if (!await p) return null;
    return { league: $('z-league').value, png: $('z-png').checked, mesh: $('z-mesh').checked };
  }
  // The parts of a picture, to click off and on → the Set of those off, or null.
  // What is off stays faintly in view, so it can be clicked on again.
  // ponytail: no zoom; add it if parts turn out too small to click
  async function pictureParts(px, parts, off) {
    const { w, h, one, two, share } = parts;
    const p = ask({ title: 'Turn off parts', ok: 'Done', body:
      '<div class="note">Click a part to turn it off, or drag a box around several. Do it again to turn them back on.</div>' +
      `<canvas class="partsview" width="${w}" height="${h}" style="aspect-ratio: ${w} / ${h}; width: min(100%, calc((60vh - 110px) * ${w / h}))"></canvas>` +
      '<div class="acts"><button type="button" class="btn" id="parts-on">Turn all on</button></div>' });
    dlg.classList.add('wide');
    const cv = $('dlg-body').querySelector('canvas'), g = cv.getContext('2d'), accent = getComputedStyle(dlg).getPropertyValue('--sheet-line').trim();
    const sheet = (data) => { const c = document.createElement('canvas'); c.width = w; c.height = h; if (data) c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0); return c; };
    const whole = sheet(px), lit = sheet();
    let left, over = -1, from = null, to = null;
    const draw = () => {
      g.clearRect(0, 0, w, h);
      g.globalAlpha = 0.15; g.drawImage(whole, 0, 0);
      g.globalAlpha = 1; g.drawImage(left, 0, 0);
      if (over >= 0 && !to) { g.globalAlpha = 0.45; g.drawImage(lit, 0, 0); g.globalAlpha = 1; }
      if (to) { g.strokeStyle = accent; g.lineWidth = 2 * w / cv.clientWidth; g.strokeRect(from.x, from.y, to.x - from.x, to.y - from.y); }
    };
    const redo = () => { left = sheet(withoutParts(px, parts, off)); $('parts-on').disabled = !off.size; draw(); };
    const at = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * w / r.width, y: (e.clientY - r.top) * h / r.height }; };
    const point = (id) => { // light up the part under the pointer
      if (id === over) return;
      over = id;
      if (id >= 0) {
        const d = new Uint8ClampedArray(w * h * 4), c = lit.getContext('2d');
        for (let i = 0; i < one.length; i++) d[i * 4 + 3] = one[i] === id ? 255 - share[i] : two[i] === id ? share[i] : 0;
        c.putImageData(new ImageData(d, w, h), 0, 0);
        c.globalCompositeOperation = 'source-in'; c.fillStyle = accent; c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'source-over';
      }
      cv.style.cursor = id >= 0 ? 'pointer' : '';
      draw();
    };
    const flip = (ids) => { const on = ids.every((i) => off.has(i)); for (const i of ids) if (on) off.delete(i); else off.add(i); };
    cv.onpointerdown = (e) => { if (e.button) return; cv.setPointerCapture(e.pointerId); from = at(e); from.cx = e.clientX; from.cy = e.clientY; };
    cv.onpointermove = (e) => {
      const q = at(e);
      if (from && (to || Math.hypot(e.clientX - from.cx, e.clientY - from.cy) > 4)) { to = q; draw(); } else if (!from) point(partAt(parts, q.x, q.y));
    };
    cv.onpointerup = () => {
      if (!from) return;
      const id = partAt(parts, from.x, from.y);
      if (to) flip(partsIn(parts, Math.min(from.x, to.x), Math.min(from.y, to.y), Math.max(from.x, to.x), Math.max(from.y, to.y))); else if (id >= 0) flip([id]);
      lit.getContext('2d').clearRect(0, 0, w, h); // no highlight over what was just clicked: it would hide the change
      from = to = null; redo();
    };
    cv.onpointercancel = () => { from = to = null; draw(); };
    cv.onpointerleave = () => { if (!from) point(-1); };
    $('parts-on').onclick = () => { off.clear(); redo(); };
    redo();
    const ok = await p;
    dlg.classList.remove('wide');
    return ok ? off : null;
  }
  const ago = (ts) => {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60);
    return h < 24 ? h + ' h ago' : Math.round(h / 24) + ' days ago';
  };
  // a list to pick one from: items [{ id, name, note }] → the picked id, or null. A long one can be searched
  async function pickList({ title, items, empty }) {
    let picked = null;
    const find = items.length > 8;
    const body = items.length
      ? `${find ? '<input id="pl-q" type="text" placeholder="Search" spellcheck="false" autocomplete="off" aria-label="Search this list">' : ''}<div class="plist">${items.map((p) => `<button type="button" data-id="${esc(p.id)}">${p.thumb ? `<img alt="" src="${esc(p.thumb)}">` : ''}<span><b>${esc(p.name)}</b><small>${esc(p.note || '')}</small></span></button>`).join('')}</div>${find ? '<div class="note" id="pl-none" hidden>Nothing matches</div>' : ''}`
      : `<div class="note">${esc(empty)}</div>`;
    const p = ask({ title, body, ok: null, lightClose: true });
    $('dlg-body').onclick = (e) => {
      const b = e.target.closest('button[data-id]');
      if (b) { picked = b.dataset.id; dlg.close('ok'); }
    };
    if (find) {
      const q = $('pl-q'), rows = [...$('dlg-body').querySelectorAll('button[data-id]')];
      $('dlg-body').style.minHeight = $('dlg-body').offsetHeight + 'px'; // the window keeps its size as the list gets shorter
      q.oninput = () => {
        const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
        rows.forEach((b, i) => { const name = items[i].name.toLowerCase(); b.hidden = !words.every((w) => name.includes(w)); });
        $('pl-none').hidden = rows.some((b) => !b.hidden);
        $('dlg-body').scrollTop = 0;
      };
      q.onkeydown = (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault(); // it must not close the window with nothing picked
        const first = q.value.trim() && rows.find((b) => !b.hidden);
        if (first) first.click();
      };
      q.focus();
    }
    await p;
    $('dlg-body').onclick = null;
    $('dlg-body').style.minHeight = '';
    return picked;
  }
  // what an old copy of the library holds that the library does not (see checkOldCopy): it stays
  // open until one or the other is picked → true to put them back, false to delete them
  async function oldItems(left) {
    const rows = [...left.logos.map((x) => [x, 'Picture']), ...left.sets.map((x) => [x, 'Set of layers']), ...left.shapes.map((x) => [x, 'Shape']), ...left.palettes.map((x) => [x, 'Palette'])];
    const body = '<div class="note">These were in an older copy of your library and are not in it now. Put back what you still want, or delete the old copy.</div>' +
      `<div class="plist still">${rows.map(([x, kind]) => `<div>${x.thumb ? `<img alt="" src="${esc(x.thumb)}">` : kind === 'Shape' ? `<i>${shapeSvg(x)}</i>` : ''}<span><b>${esc(x.name || kind)}</b><small>${kind}</small></span></div>`).join('')}</div>`;
    for (;;) {
      const p = ask({ title: 'Older library items', body, ok: 'Put them back', cancel: 'Delete them' });
      $('dlg-ok').focus(); // so Enter is the safe one
      if (await p) return true;
      if (dlg.returnValue !== 'cancel') continue; // Esc
      if (await ask({ title: 'Delete them for good?', body: `${rows.length === 1 ? 'This item' : `These ${rows.length} items`} can't be brought back afterwards.`, ok: 'Delete', cancel: 'Back' })) return false;
    }
  }
  const pickProject = (list) => pickList({ title: 'Open from this browser', empty: 'No liveries kept in this browser yet.',
    items: list.map((p) => ({ id: p.id, thumb: p.thumb, name: p.name || 'untitled', note: p.updatedAt ? ago(p.updatedAt) : '' })) });
  const pickSticker = (list) => pickList({ title: 'Open a sticker', empty: 'No stickers saved yet.',
    items: list.map((p) => ({ id: p.id, thumb: p.thumb, name: p.name, note: p.updatedAt ? ago(p.updatedAt) : '' })) });
  // Export sticker → { locked }, or null
  async function exportSticker() {
    const p = ask({ title: 'Export sticker', ok: 'Export', body: '<label class="switch">Lock<input id="x-lock" type="checkbox"></label>' +
      '<div class="note">Locked, others can put it on their car but not edit it. Your own copy stays as it is.</div>' });
    return await p ? { locked: $('x-lock').checked } : null;
  }
  // the sticker on the page has changes: → 'save', 'drop', or null to stay with it
  async function saveFirst(name) {
    const p = ask({ title: 'Save your changes first?', body: `${esc(name)} has changes that are not saved.`, ok: 'Save' });
    acts.innerHTML = '<button type="button" class="btn bad">Don\'t save</button>';
    acts.onclick = (e) => { if (e.target.closest('button')) dlg.close('drop'); };
    const ok = await p, drop = dlg.returnValue === 'drop';
    acts.innerHTML = ''; acts.onclick = null;
    return ok ? 'save' : drop ? 'drop' : null;
  }
  const NUM_TIP = 'Your paint has its own numbers, so iRacing does not stamp its own over them';
  // a folder on this computer in a window: its name with Change…, or Choose… while there is none.
  // more: other buttons, [id, label, tip]
  const folderRow = (id, title, tip) => `<div class="drow" title="${tip}"><span>${title}</span><span class="pair" id="${id}"></span></div>`;
  const drawFolder = (id, name, more = []) => {
    const btn = (k, label, title = '') => `<button type="button" class="btn" data-bk="${k}"${title ? ` title="${title}"` : ''}>${label}</button>`;
    $(id).innerHTML = !actions.folders() ? '<span class="note">Needs Chrome or Edge</span>'
      : !name ? btn('pick', 'Choose…') : `<b title="${esc(name)}">${esc(name)}</b>` + more.map((m) => btn(...m)).join('') + btn('pick', 'Change…');
  };
  const NUMBER_TIP = 'In iRacing, click your name at the top right and copy your ID. It\'s also in your paint file names (car_123456.tga)';
  const numberRow = (v) => `<label title="${NUMBER_TIP}"><span>Customer number</span><input id="cs-id" type="text" inputmode="numeric" placeholder="e.g. 123456" value="${esc(v)}"></label>`;
  const PAINTS_TIP = 'Documents\\iRacing\\paints, so Save to iRacing and Live can write there';
  // the paints folder's row: each choice works straight away, from its own click. done(what linkPaints said)
  const paintsRow = (now, done) => {
    drawFolder('cs-paints', now);
    $('cs-paints').onclick = async (e) => {
      if (!e.target.closest('[data-bk]')) return;
      const got = await actions.linkPaints();
      if (!got || !$('cs-paints')) return; // cancelled, or the window was closed meanwhile
      $('cs-bad').textContent = got.error || '';
      $('cs-bad').hidden = !got.error;
      if (got.name) { drawFolder('cs-paints', got.name); await done(got); }
    };
  };
  const PAINTS_ROW = folderRow('cs-paints', 'iRacing paints folder', PAINTS_TIP) + '<div class="note bad" id="cs-bad" role="alert" hidden></div>';

  // What is about the person and their computer, whichever livery is open. All of it works
  // straight away. → { custid, linked: a paints folder was chosen }
  async function preferences(cur) {
    const themes = [['light', 'Light'], ['dark', 'Dark'], ['system', 'Match system']];
    const look = () => { $('pf-look').innerHTML = `<div class="drow"><span>Theme</span><div class="seg">${themes.map(([v, name]) => `<button type="button" data-look="theme:${v}" aria-pressed="${app.theme === v}">${name}</button>`).join('')}</div></div>` +
      `<div class="drow"><span>Accent colour</span><div class="accs">${ACCENTS.map(([k, name]) => `<button type="button" data-look="accent:${k}" data-accent="${k}" title="${name}" aria-label="${name}" aria-pressed="${app.accent === k}"></button>`).join('')}</div></div>`; };
    const p = ask({ title: 'Preferences', ok: 'Done', cancel: null, body: numberRow(cur.custid) + PAINTS_ROW +
      folderRow('pf-tpl', 'Templates folder', "Where you keep your cars' templates: Open blank template… starts there. Optional") +
      folderRow('cs-bk', 'Backup folder', 'Every livery is also kept in this folder as an .overspray file, updated within a minute of a change. Optional') +
      '<div class="prefs" id="pf-look"></div>' });
    let linked = false;
    paintsRow(cur.folder, () => { linked = true; });
    drawFolder('pf-tpl', cur.templates);
    $('pf-tpl').onclick = async (e) => { if (e.target.closest('[data-bk]')) { await actions.pickTemplates(); if ($('pf-tpl')) drawFolder('pf-tpl', app.templatesDir); } };
    look();
    $('pf-look').onclick = (e) => {
      const b = e.target.closest('[data-look]');
      if (!b) return;
      run(b.dataset.look); look();
      $('pf-look').querySelector(`[data-look="${b.dataset.look}"]`).focus(); // drawn again: the keyboard stays where it was
    };
    const b = cur.backup, backup = (st) => $('cs-bk') && drawFolder('cs-bk', st && st.name, [...(st && st.paused ? [['allow', 'Allow', 'The browser wants a click before it lets the page write there again']] : []), ['stop', 'Stop', 'No more backups. The files already there stay']]);
    $('cs-bk').onclick = async (e) => { const t = e.target.closest('[data-bk]'); if (t) backup(await b[t.dataset.bk]()); };
    backup(await b.now());
    let custid = cur.custid;
    $('cs-id').oninput = (e) => { custid = e.target.value; };
    await p;
    return { custid, linked };
  }

  // Which car the livery is for. The customer number and the paints folder are asked for here
  // too while there is none: they are needed before anything can be saved to iRacing, and one
  // window is enough. After that they are in Preferences.
  async function carSetup(cur) {
    const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
    const carRow = () => { $('cs-cars').innerHTML = (cur.cars.length ? `<label><span>Car folder</span><select id="cs-car">${opt('', 'Choose…', !cur.cars.includes(cur.car))}` +
        (cur.near.length ? `<optgroup label="Closest to this livery's name">${cur.near.map((c) => opt(c, c, false)).join('')}</optgroup><optgroup label="All">` : '') +
        cur.cars.map((c) => opt(c, c, c === cur.car)).join('') + (cur.near.length ? '</optgroup>' : '') + '</select></label>'
      : cur.folder ? `<div class="note">No car folders found in ${esc(cur.folder)}. Link the iRacing paints folder itself, in File › Preferences….</div>` : ''); };
    const needId = !cur.idOk, needFolder = !cur.folder;
    const p = ask({ title: 'Car setup', ok: 'Save', body: (needId ? numberRow(cur.custid) : '') + (needFolder ? PAINTS_ROW : '') +
      `<label><span>Painting a</span><select id="cs-target">${opt('car', 'Car', cur.target === 'car')}${opt('helmet', 'Helmet', cur.target === 'helmet')}${opt('suit', 'Suit', cur.target === 'suit')}</select></label>` +
      `<label class="check"><input id="cs-num" type="checkbox"${cur.customNumber ? ' checked' : ''}><span>Custom number paint</span></label>` +
      '<div class="prefs" id="cs-cars"></div>' +
      '<div class="note" id="cs-nocar">Helmets and suits go in the main paints folder, so there\'s no car folder to choose.</div>' });
    let picked = ''; // the car folder chosen, kept while this is a helmet or suit
    // a helmet or suit has no number of its own and no car folder: both greyed out, saying why
    const carOnly = () => {
      const car = $('cs-target').value === 'car', num = $('cs-num'), sel = $('cs-car');
      num.disabled = !car;
      num.parentNode.classList.toggle('off', !car);
      num.parentNode.title = car ? NUM_TIP : 'Only for cars';
      $('cs-nocar').hidden = car;
      if (!sel) return;
      sel.disabled = !car;
      sel.parentNode.classList.toggle('off', !car);
      const none = sel.querySelector('[data-none]');
      if (!car && !none) { picked = sel.value; sel.insertAdjacentHTML('afterbegin', '<option data-none value="">Not needed</option>'); sel.selectedIndex = 0; }
      else if (car && none) { none.remove(); sel.value = picked; }
    };
    $('cs-target').onchange = carOnly;
    carRow();
    carOnly();
    if (needFolder) paintsRow(null, async () => { Object.assign(cur, await cur.look()); if ($('cs-cars')) { carRow(); carOnly(); } }); // its cars can be chosen now
    if (!await p) return null;
    return { custid: needId ? $('cs-id').value : cur.custid, target: $('cs-target').value, customNumber: $('cs-num').checked, cars: cur.cars.length, car: $('cs-car') ? ($('cs-target').value === 'car' ? $('cs-car').value : picked) : null };
  }
  // Livery colours: each one's colour (picker or hex) and name. The base
  // coat's keeps its name, so it goes on the base coat wherever a palette of
  // them is used. `save`: kept as a palette, so it asks the palette's name too.
  // → { name, colors: [{ name, color }] } or null
  // An imported palette's colours join as more rows, and nothing is kept until Apply.
  async function liveryColours(rows, save) {
    const row = (r, k) => `<div class="lcrow"><input id="lc-pick-${k}" type="color" value="${esc(r.color)}" title="Choose a colour" aria-label="Colour"><input id="lc-hex-${k}" class="mono" type="text" maxlength="7" spellcheck="false" value="${esc(r.color)}" aria-label="Hex">` +
      `<input id="lc-n-${k}" type="text" maxlength="40" value="${esc(r.name)}" aria-label="Name"${k || app.doc.clear ? '' : ' disabled title="The Base coat colour keeps this name, so it goes on the Base coat wherever a palette of these is used"'}></div>`;
    const p = ask({
      title: save ? 'Save as a palette' : app.stickerPage ? 'Sticker colours' : 'Livery colours', ok: save ? 'Save' : 'Apply',
      body: (save ? `<label><span>Palette name</span><input id="lc-name" type="text" maxlength="40" value="${esc(app.doc.name || 'My palette')}"></label>` : '<div class="note" id="lc-note" role="status">Change a colour here and everything in it changes too.</div>') +
        rows.map(row).join(''),
    });
    const wire = (k) => {
      $('lc-pick-' + k).oninput = () => { $('lc-hex-' + k).value = $('lc-pick-' + k).value; };
      $('lc-hex-' + k).oninput = () => { const v = hexOf($('lc-hex-' + k).value); if (v) $('lc-pick-' + k).value = v; };
    };
    rows.forEach((r, k) => wire(k));
    const palettes = [];
    if (!save) {
      acts.innerHTML = '<button type="button" class="btn" title="A palette file: its colours are added below">Import palette…</button>';
      acts.onclick = async () => {
        const list = await actions.readPaletteFile();
        if (!list || !$('lc-note')) return; // cancelled, or the window was closed meanwhile
        const before = rows.length;
        let base = false;
        for (const c of list.flatMap((x) => x.colors.map((y) => ({ ...y, from: x.name })))) {
          if (c.name.trim().toLowerCase() === rows[0].name.toLowerCase()) { $('lc-pick-0').value = $('lc-hex-0').value = c.color; base = true; continue; }
          if (rows.some((r, k) => hexOf($('lc-pick-' + k).value) === c.color)) continue;
          rows.push(c);
          $('dlg-body').insertAdjacentHTML('beforeend', row(c, rows.length - 1));
          wire(rows.length - 1);
        }
        palettes.push(...list);
        const n = rows.length - before;
        $('lc-note').textContent = !list.length ? 'No colours found in that file.' : (n ? `${n} colour${n > 1 ? 's' : ''} added below` : 'Every colour in that palette is here already') + (base ? ', and the base coat changed to the one in it' : '') + '. Apply keeps this.';
        if (n) $('lc-n-' + (rows.length - 1)).scrollIntoView({ block: 'nearest' });
      };
    }
    if (!await p) return null;
    const name = save ? $('lc-name').value.trim() : '';
    if (save && !name) return null;
    return { name, palettes, colors: rows.map((r, k) => ({ name: $('lc-n-' + k).value.trim() || r.name, color: hexOf($('lc-pick-' + k).value) || r.color })) };
  }
  // The saved palettes. → { act: 'save' | 'import' | 'use' | 'export' | 'delete', i } or null
  const fontNames = (p) => (p.fonts ? [...p.fonts.google, ...p.fonts.custom.map((f) => f.name)] : []);
  async function palettes(list) {
    let picked = null;
    const body = `<div class="acts"><button type="button" class="btn" data-pp="save" title="Its saved colours and every colour it uses">Save this livery's colours</button><button type="button" class="btn" data-pp="import">Import a file…</button></div>` +
      (!list.length ? '<div class="note">No palettes yet. Save this livery\'s colours as one, or import a palette file.</div>'
        : list.map((p, i) => `<div class="prow"><button type="button" class="pbtn" data-pp="use" data-i="${i}" title="Add these colours to this livery">${p.colors.map((c) => `<i style="background:${esc(c.color)}" title="${esc(c.name)}"></i>`).join('')}<b>${esc(p.name)}</b><small>${fontNames(p).length ? 'Fonts: ' + esc(fontNames(p).join(', ')) : 'No fonts'}</small></button>` +
          `<span class="pacts"><button type="button" class="btn" data-pp="export" data-i="${i}" title="Download it as a file to share or keep">Export</button><button type="button" class="btn" data-pp="delete" data-i="${i}">Delete</button></span></div>`).join(''));
    dlg.classList.add('pal');
    const p = ask({ title: 'Palettes', body, ok: null, cancel: 'Close', lightClose: true });
    dlg.onclick = (e) => { // anywhere in the window, so a click off an armed Delete stands it down
      const b = e.target.closest('button[data-pp]'), armed = $('dlg-body').querySelector('.btn.bad');
      if (armed && armed !== b) { armed.classList.remove('bad'); armed.textContent = 'Delete'; } // a click anywhere else: not deleted
      if (b && b.dataset.pp === 'delete' && b !== armed) { b.classList.add('bad'); b.textContent = 'Confirm'; return; } // the first click asks
      if (b) { picked = { act: b.dataset.pp, i: +b.dataset.i || 0 }; dlg.close('ok'); }
    };
    await p;
    dlg.onclick = null;
    dlg.classList.remove('pal');
    return picked;
  }
  // ---------- the library ----------
  // → { kind: 'logos' | 'graphics' | 'shapes' | 'file', item } or null
  // The library: my own pictures, my own shapes, and a search of the open icon
  // sets, whose finds come in as shapes. search(query) → { ids, capped, draw(ids) };
  // fetchIcon(find) → the shape made from one.
  // shapesOnly: pictures are left out (a shape is being drawn, and only shapes can join it)
  // specOnly: opened on the Spec tab, where only a thing's outline counts: no colours to set
  // kits: logo kits (js/logos.js), all under Logos; kitFont(kit) puts a kit's font on the page for its preview
  // stickers: with the Stickers tab, whose tiles and Make a sticker open the maker (openMaker(id));
  // noCar: opened in the maker itself, where there are no panels to put a pattern on
  let relist = null; // the open window, listed again: see libraryChanged
  const libraryChanged = (lib) => { if (relist) relist(lib); };
  async function library(lib, { stickers = false, openMaker, pickStickerFile, noCar = false, remove, search, fetchIcon, flags, patternPicture, shapesOnly = false, specOnly = false, kits = [], kitFont = () => {} }) {
    let tab = shapesOnly ? (lib.shapes.length ? 'shapes' : 'search') : lib.logos.length ? 'logos' : lib.shapes.length ? 'shapes' : 'search', picked = null;
    let dropping = null; // the sticker about to be deleted, once that is confirmed
    let query = '', hits = null, found = null, shown = 0, state = ''; // hits: what the last search matched; found: those drawn so far; state: '' | 'busy' | a message
    let only = '', ticket = 0; // only: the one set shown, or '' for all of them; ticket: which search or page is the latest
    const PAGE = 64; // drawn at a time: each find's drawing has to be fetched
    const pool = () => (!hits ? [] : only ? hits.ids.filter((id) => id.startsWith(only + ':')) : hits.ids);
    const count = (k) => (k ? hits.ids.filter((id) => id.startsWith(k + ':')).length : hits.ids.length) + (hits.capped ? '+' : '');
    const FILTERS = [['', 'All'], ['simple-icons', 'Logos'], ['game-icons', 'Game Icons'], ['material-symbols', 'Material Symbols'], ['mdi', 'Material Design'], ['bi', 'Bootstrap']];
    const tile = (kind, it, art, own) => `<span class="tilewrap"><button type="button" class="tile" data-lib="${kind}:${esc(it.id)}" title="${esc(it.name)}">${art}<span>${esc(it.name)}</span></button>${own ? `<button type="button" class="tilex" data-libx="${kind}:${esc(it.id)}" title="Remove from the library" aria-label="Remove ${esc(it.name)}">${svg('close')}</button>` : ''}</span>`;
    const results = () => (state === 'busy' ? '<div class="note">Searching…</div>'
      : state ? `<div class="note">${esc(state)}</div>`
      : !found ? '<div class="note">Type a word and press Enter: flame, wing, skull, wrench…</div>'
      : !found.length ? '<div class="note">Nothing found for that. Try another word.</div>'
      : `<div class="tiles">${found.map((it, k) => `<span class="tilewrap"><button type="button" class="tile" data-icon="${k}" title="${esc(it.name)} · ${esc(it.set)}${it.licence ? ' · ' + esc(it.licence) : ''}"><img alt="" loading="lazy" src="${esc(it.preview)}"><span>${esc(it.name)}</span></button></span>`).join('')}</div>` +
        (shown < pool().length ? `<button type="button" class="btn" data-more>Show more · ${pool().length - shown} left</button>` : ''));
    const filters = () => FILTERS.map(([k, name]) => `<button type="button" data-only="${k}" aria-pressed="${k === only}">${name}${hits ? ' · ' + count(k) : ''}</button>`).join('');
    // a logo kit's tab: the logo as it will come in, its words as typed and a colour per part
    const kitAt = {}; // kit id → { texts, colours }: kept while the library is open
    let kitId = null; // the logo opened on the Logos tab, or null for all of them
    const kitOf = () => (tab === 'kits' && kits.find((k) => k.id === kitId)) || null;
    const kitNow = (k) => (kitAt[k.id] ||= { variant: 0, texts: k.words.map((t) => t.text), colours: kitColours(k) });
    // a logo drawn to fit a box; live: the one whose words and colours are being changed
    const kitArt = (kit, bw, bh, live) => {
      const st = kitNow(kit), k = kitVariant(kit, st.variant), s = Math.min(bw / k.w, bh / k.h);
      const vars = k.colours.map((c) => `--k-${esc(c.key)}:${st.colours[c.key]}`).join(';');
      const word = (t, i) => `<div class="kitword"${live ? ` id="kit-w${i}"` : ''} style="${Number.isFinite(t.right) ? `right:${k.w - t.right}px` : `left:${t.left}px`};top:${t.top}px;font:${k.italic ? 'italic ' : ''}${k.weight || 400} ${t.size}px '${esc(k.font)}';color:var(--k-${esc(t.colour)})">${esc(st.texts[i])}</div>`;
      return `<div style="width:${k.w * s}px;height:${k.h * s}px"><div class="kitart"${live ? ' id="kit-art"' : ''} style="width:${k.w}px;height:${k.h}px;transform:scale(${s});${vars}">` +
        k.parts.map((p) => p.path ? `<svg class="kitpart" viewBox="0 0 ${p.w} ${p.h}" style="left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px"><path d="${esc(p.path)}" fill="var(--k-${esc(p.colour)})"/></svg>` : !p.colour ? `<img class="kitpart" alt="" src="logos/${esc(k.id)}/${esc(p.file)}" style="left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px">` : `<div class="kitpart" style="left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px;-webkit-mask-image:url('logos/${esc(k.id)}/${esc(p.file)}');mask-image:url('logos/${esc(k.id)}/${esc(p.file)}');background:var(--k-${esc(p.colour)})"></div>`).join('') +
        k.words.map(word).join('') + '</div></div>';
    };
    const kitTile = (k) => `<span class="tilewrap"><button type="button" class="tile" data-kitopen="${esc(k.id)}" title="${esc(k.name)}"><div class="kitthumb">${kitArt(k, 84, 56)}</div><span>${esc(k.name)}</span></button></span>`;
    const kitBody = (kit) => {
      const st = kitNow(kit), k = kitVariant(kit, st.variant);
      return `<div class="kit"><div class="kitview" role="img" aria-label="${esc(k.name)} logo as it will be added">${kitArt(kit, 440, 330, true)}</div>` +
        `<div class="kitside"><button type="button" class="btn" data-kitopen="" title="All the logos" style="align-self:flex-start">← Back</button>${!k.variants ? '' : `<div class="kitforms" role="group" aria-label="What to add">${k.variants.map((v, i) => `<button type="button" class="btn" data-kitform="${i}" aria-pressed="${i === st.variant}">${esc(v.name)}</button>`).join('')}</div>`}${k.words.map((t, i) => `<label class="kitfield"><input type="text" data-kitword="${i}" value="${esc(st.texts[i])}" spellcheck="false" autocomplete="off" aria-label="${t.service ? 'Service' : 'Name'}"></label>`).join('')}` +
        (specOnly ? '<div class="note">Only its outline is used here: it changes the shine, not the paint.</div>' : k.locked ? '<div class="note">This logo keeps its own colours.</div>' : k.colours.filter((c) => k.parts.some((p) => p.colour === c.key) || k.words.some((t) => t.colour === c.key)).map((c) => `<div class="kitcol"><span>${esc(c.name)}</span><span class="kitpick"><button type="button" class="eye" data-kitundo="${esc(c.key)}" title="Back to ${c.hex}" aria-label="Reset ${esc(c.name)} colour">${svg('reset')}</button><input type="color" id="kit-c-${esc(c.key)}" data-kitcol="${esc(c.key)}" value="${st.colours[c.key]}" aria-label="${esc(c.name)} colour"></span></div>`).join('') +
        '<button type="button" class="btn" data-kitreset style="align-self:flex-start">Reset colours</button>') +
        '<button type="button" class="btn main" data-kitadd style="margin-top:auto">' + (noCar ? 'Add to sticker' : 'Add to livery') + '</button></div></div>';
    };
    // the Flags tab: every flag, narrowed as you type
    let flagQ = '', flagAll = null, flagState = '';
    const flagTiles = () => {
      if (!flagAll) return `<div class="note">${esc(flagState || 'Loading flags…')}</div>`;
      const some = flags.find(flagAll, flagQ);
      return some.length ? `<div class="tiles">${some.map((f) => `<span class="tilewrap"><button type="button" class="tile" data-flag="${esc(f.code)}" title="${esc(f.name)}"><img alt="" loading="lazy" src="${esc(f.thumb)}"><span>${esc(f.name)}</span></button></span>`).join('')}</div>`
        : '<div class="note">No flag by that name.</div>';
    };
    const showFlags = () => { if (tab === 'flags' && $('lib-flags')) $('lib-flags').innerHTML = flagTiles(); };
    const openFlags = async () => {
      if (flagAll) return;
      flagState = '';
      try { flagAll = await flags.list(); } catch { flagState = 'The flags could not be reached. They need an internet connection.'; }
      showFlags();
    };
    // the Patterns tab: a picture of each in the current colour, drawn when the tab is first opened
    const pics = new Map();
    const drawPics = async () => {
      for (const p of PATTERNS) {
        if (pics.has(p.id)) continue;
        try { pics.set(p.id, await patternPicture(p.id)); } catch { continue; } // offline: its name is still there, and picking it says so
        const img = $('lib-pat-' + p.id);
        if (img) img.src = pics.get(p.id);
      }
    };
    const show = () => { if (tab === 'search' && $('lib-found')) { $('lib-only').innerHTML = filters(); $('lib-found').innerHTML = results(); } };
    const draw = () => {
      const sets = shapesOnly ? [] : lib.sets || []; // several layers saved as one: not something a shape can be drawn from
      const tabs = [['logos', `Your pictures${lib.logos.length ? ' · ' + lib.logos.length : ''}`], ['shapes', `Your shapes${lib.shapes.length + sets.length ? ' · ' + (lib.shapes.length + sets.length) : ''}`], ...(!stickers || shapesOnly ? [] : [['stickers', `Stickers${lib.stickers.length ? ' · ' + lib.stickers.length : ''}`]]), ...(shapesOnly || noCar ? [] : [['patterns', 'Patterns']]), ['search', 'Search icons'], ...(shapesOnly ? [] : [['flags', 'Flags']]), ...(shapesOnly || !kits.length ? [] : [['kits', 'Logos']])].filter(([k]) => !shapesOnly || k !== 'logos');
      const side = tab === 'logos' ? '<button type="button" class="btn" data-lib="file:">Picture from a file…</button>'
        : tab === 'shapes' ? (shapesOnly ? '' : '<button type="button" class="btn main" data-lib="draw:" title="A blank page and the drawing tools: what you draw is saved here as one shape">Draw a shape</button>') +
          `<button type="button" class="btn" data-lib="shapefile:" title="What the file fills becomes a shape: it takes a colour and works as a stamp or a repeat's shape">Shape from an SVG file…</button>`
        : tab === 'stickers' ? (dropping ? '<button type="button" class="btn bad" data-dropsticker="yes">Delete</button><button type="button" class="btn" data-dropsticker="">Cancel</button>'
          : '<button type="button" class="btn main" data-sticker="" title="Opens the sticker maker in a new tab. What you save there shows here">Make a sticker</button><button type="button" class="btn" data-stickerfile title="A .sticker file someone sent you">Import a sticker…</button>') : '';
      const grid = tab === 'logos' ? lib.logos.map((it) => tile('logos', it, `<img alt="" src="${esc(it.thumb || it.src || '')}">`, true)).join('')
        : tab === 'stickers' ? lib.stickers.map((it) => `<span class="tilewrap"><button type="button" class="tile" data-lib="stickers:${esc(it.id)}" title="${esc(it.name)}${it.locked ? '. Locked, so it cannot be edited' : ''}"><img alt="" src="${esc(it.thumb)}"><span>${esc(it.name)}</span></button>${it.locked ? `<span class="tilee mark" role="img" aria-label="Locked" title="Locked: it can go on a car, but not be edited">${svg('lock')}</span>` : `<button type="button" class="tilee" data-sticker="${esc(it.id)}" title="Edit in the sticker maker" aria-label="Edit ${esc(it.name)}">${svg('edit')}</button>`}<button type="button" class="tilex" data-libx="stickers:${esc(it.id)}" title="Delete" aria-label="Delete ${esc(it.name)}">${svg('close')}</button></span>`).join('')
        : sets.map((it) => tile('sets', it, `<img alt="" src="${esc(it.thumb)}">`, true)).join('') + lib.shapes.map((it) => tile('shapes', it, shapeSvg(it), true)).join('');
      const empty = tab === 'logos' ? 'Pictures you bring in are kept here.' : tab === 'stickers' ? 'Stickers you make are kept here. A sticker has its own colours and finishes.' : 'Shapes you save, search for or bring in from a file are kept here. Select several layers, right-click one and choose More › Save to library to keep them as one.';
      $('dlg-body').innerHTML = `<div class="tabs">${tabs.map(([k, name]) => `<button type="button" data-libtab="${k}" aria-pressed="${k === tab}">${name}</button>`).join('')}</div>` +
        (kitOf() ? kitBody(kitOf())
          : tab === 'kits' ? `<div class="tiles">${kits.map(kitTile).join('')}</div>`
          : tab === 'patterns'
          ? `<div class="tiles">${PATTERNS.map((p) => `<span class="tilewrap"><button type="button" class="tile pat" data-pattern="${p.id}" title="${esc(p.name)}"><img alt="" id="lib-pat-${p.id}"${pics.has(p.id) ? ` src="${pics.get(p.id)}"` : ''}><span>${esc(p.name)}</span></button></span>`).join('')}</div>` +
            '<div class="note">Pick one, then click the panels to put it on. It lines up from panel to panel.</div>'
          : tab === 'flags'
          ? `<input id="flag-q" type="text" placeholder="Search flags" value="${esc(flagQ)}" spellcheck="false" autocomplete="off" aria-label="Search flags"><div id="lib-flags">${flagTiles()}</div>` +
            '<div class="note small">Flags from <a href="https://flagpedia.net" target="_blank" rel="noopener">Flagpedia</a>.</div>'
          : tab === 'search'
          ? `<input id="lib-q" type="text" placeholder="Search icons" value="${esc(query)}" spellcheck="false" autocomplete="off" aria-label="Search icons">` +
            `<div class="seg" id="lib-only">${filters()}</div><div id="lib-found">${results()}</div>` +
            '<div class="note small">They come in as shapes. From Game Icons (credit kept with the livery), Material Symbols, Material Design Icons, Bootstrap Icons and Simple Icons (brand logos).</div>' +
            '<div class="note small">More logos, old versions too: <a href="https://www.brandsoftheworld.com" target="_blank" rel="noopener">Brands of the World</a>, <a href="https://commons.wikimedia.org/wiki/Category:Logos" target="_blank" rel="noopener">Wikimedia Commons</a> and <a href="https://logos.fandom.com" target="_blank" rel="noopener">Logopedia</a>. Bring a download in with Shape from an SVG file or Picture from a file.</div>'
          : grid ? `<div class="tiles">${grid}</div>` : `<div class="note">${empty}</div>`);
      acts.innerHTML = side; // this tab's own buttons sit in the bottom bar, so the tabs keep one row
      if (tab === 'search') $('lib-q').focus();
      if (tab === 'flags') { $('flag-q').focus(); openFlags(); }
      if (tab === 'kits') for (const k of kitOf() ? [kitOf()] : kits) if (k.words.length) kitFont(k);
      if (tab === 'patterns') drawPics();
    };
    const offline = 'The search could not be reached. It needs an internet connection.';
    // the next PAGE of the finds in the set shown, drawn; dropped if another search or filter has started since
    const page = async () => {
      const t = ++ticket, ids = pool().slice(shown, shown + PAGE);
      try { const got = await hits.draw(ids); if (t !== ticket) return; shown += ids.length; found = [...(found || []), ...got]; state = ''; }
      catch { if (t !== ticket) return; state = offline; }
      show();
    };
    const run = async () => {
      query = $('lib-q').value.trim();
      if (!query) return;
      const t = ++ticket;
      hits = found = null; shown = 0; state = 'busy'; show();
      try { const h = await search(query); if (t !== ticket) return; hits = h; }
      catch { if (t === ticket) { state = offline; show(); } return; }
      await page();
    };
    relist = (now) => { lib = now; if (dropping && !lib.stickers.some((x) => x.id === dropping.id)) dropping = null; if (['logos', 'shapes', 'stickers'].includes(tab)) draw(); }; // another tab saved something
    const p = ask({ title: 'Library', ok: null, cancel: 'Close', lightClose: true });
    dlg.classList.add('wide', 'lib');
    draw();
    // typing and colour picking change the preview in place: a redraw would take the focus away
    $('dlg-body').oninput = (e) => {
      const k = kitOf(), t = e.target;
      if (t.id === 'flag-q') { flagQ = t.value; showFlags(); return; }
      if (!k) return;
      if (t.dataset.kitword) { kitNow(k).texts[+t.dataset.kitword] = t.value; $('kit-w' + t.dataset.kitword).textContent = t.value; }
      if (t.dataset.kitcol) { kitNow(k).colours[t.dataset.kitcol] = t.value; $('kit-art').style.setProperty('--k-' + t.dataset.kitcol, t.value); }
    };
    $('dlg-body').onkeydown = (e) => { if (e.key === 'Enter' && e.target.id === 'flag-q') e.preventDefault(); if (e.key === 'Enter' && e.target.id === 'lib-q') { e.preventDefault(); run(); } }; // Enter searches; it must not close the dialog
    $('dlg-body').onclick = acts.onclick = async (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.libtab) { tab = t.dataset.libtab; kitId = dropping = null; draw(); return; }
      if (t.dataset.sticker !== undefined) { openMaker(t.dataset.sticker); return; } // this window stays, and lists it once it is saved
      if (t.dataset.stickerfile !== undefined) { pickStickerFile(); return; } // the same
      if (t.dataset.dropsticker !== undefined) { if (t.dataset.dropsticker) { remove('stickers', dropping.id); lib.stickers = lib.stickers.filter((x) => x.id !== dropping.id); } dropping = null; draw(); return; }
      if (t.dataset.kitopen !== undefined) { kitId = t.dataset.kitopen || null; draw(); return; }
      if (t.dataset.kitform) { kitNow(kitOf()).variant = +t.dataset.kitform; draw(); return; }
      if (t.dataset.kitundo) { const k = kitOf(); kitNow(k).colours[t.dataset.kitundo] = kitColours(k)[t.dataset.kitundo]; draw(); return; }
      if (t.dataset.kitreset !== undefined) { kitNow(kitOf()).colours = kitColours(kitOf()); draw(); return; }
      if (t.dataset.kitadd !== undefined) { const k = kitOf(); const st = kitNow(k); picked = { kind: 'kit', item: kitVariant(k, st.variant), texts: st.texts, colours: st.colours }; dlg.close('ok'); return; }
      if (t.dataset.only !== undefined) { only = t.dataset.only; found = null; shown = 0; if (hits) { state = 'busy'; show(); page(); } else show(); return; } // the same finds, narrowed: nothing is searched again
      if (t.dataset.more !== undefined) { t.disabled = true; page(); return; }
      if (t.dataset.pattern) { picked = { kind: 'pattern', item: PATTERNS.find((p) => p.id === t.dataset.pattern) }; dlg.close('ok'); return; }
      if (t.dataset.flag) { // fetched before the dialog closes, like an icon
        const f = flagAll.find((x) => x.code === t.dataset.flag);
        t.disabled = true;
        try { picked = { kind: 'flag', item: { name: f.name, src: await flags.picture(f) } }; dlg.close('ok'); }
        catch { t.disabled = false; say('That flag could not be reached. It needs an internet connection.', true); }
        return;
      }
      if (t.dataset.icon !== undefined) { // a find: fetched and made into a shape before the dialog closes
        const it = found[+t.dataset.icon];
        t.disabled = true;
        try { picked = { kind: 'icon', item: await fetchIcon(it) }; dlg.close('ok'); }
        catch (err) { t.disabled = false; say(err.message || 'That icon could not be made into a shape', true); }
        return;
      }
      const [kind, id] = (t.dataset.libx || t.dataset.lib || '').split(':');
      if (t.dataset.libx && kind === 'stickers') { dropping = lib.stickers.find((x) => x.id === id); draw(); return; } // hours of work can go: asked first
      if (t.dataset.libx) { remove(kind, id); lib[kind] = lib[kind].filter((x) => x.id !== id); draw(); return; }
      if (!kind) return;
      picked = kind === 'file' || kind === 'shapefile' || kind === 'draw' ? { kind } : { kind, item: lib[kind].find((x) => x.id === id) };
      dlg.close('ok');
    };
    await p;
    relist = null;
    $('dlg-body').onclick = $('dlg-body').onkeydown = $('dlg-body').oninput = acts.onclick = null;
    acts.innerHTML = '';
    dlg.classList.remove('wide', 'lib');
    return picked && (picked.kind === 'file' || picked.kind === 'shapefile' || picked.kind === 'draw' || picked.item) ? picked : null;
  }
  // Merging layers that cannot simply become one shape: what should happen?
  // → 'shape' | '#rrggbb' (make them all this colour, then one shape) | 'group' | 'picture' | null
  async function mergeChoice({ shapes, sameColour, colours, top }) {
    let picked = null;
    const why = !shapes ? 'Text, pictures and patterns cannot be part of a shape.'
      : !sameColour ? 'These shapes are different colours. One shape has one colour.'
      : 'These shapes have different settings (Fade, Finish, Trim or Mirrored).';
    const oneShape = !shapes ? ''
      : !sameColour ? `<div class="sub">Make them all</div><div class="dots">${colours.map((c) => `<button type="button" class="dot big" data-pick="${esc(c)}" style="background:${esc(c)}" title="${esc(c.toUpperCase())}" aria-label="Make them all ${esc(c)}"></button>`).join('')}</div>`
      : `<button type="button" class="btn" data-pick="shape">One shape, like ${esc(top)}</button>`;
    const p = ask({
      title: 'Merge', ok: null,
      body: `<div class="note">${why}</div>${oneShape}<div class="acts"><button type="button" class="btn" data-pick="group" title="They stay separate, but are picked up together">Group them instead</button><button type="button" class="btn" data-pick="picture" title="One flat picture: it can be given one colour, but not reshaped">Merge into a picture</button></div>`,
    });
    $('dlg-body').onclick = (e) => {
      const t = e.target.closest('[data-pick]');
      if (t) { picked = t.dataset.pick; dlg.close('ok'); }
    };
    await p;
    $('dlg-body').onclick = null;
    return picked;
  }
  // Keyboard shortcuts, laid out as other programs lay theirs out: one action
  // to a row under the name it usually goes by, keys as keycaps, in groups.
  // Each entry: [action, ...ways], a way being the keys pressed together.
  // (What the keys really do is in the keydown handler in app.js and key() in tools.js.)
  const MAC = /Mac|iPhone|iPad/.test(navigator.platform || '');
  const KEYS = [
    ['Tools', [
      ['Select', ['V']], ['Hand', ['H']], ['Pen', ['P']], ['Shape', ['U']], ['Band', ['B']], ['Stamp', ['S']],
      ['Text', ['T']], ['Fill panel', ['G']],
    ]],
    ['View', [
      ['Pan', ['Space', 'Drag'], ['Middle-drag']], ['Zoom', ['Scroll']], ['Zoom in', ['+']], ['Zoom out', ['−']], ['Fit to screen', ['F']], ['Show or hide the side pane', ['Tab']],
      ['Find panel on car (Map)', ['P']], ['Map in sim', ['C']], ['Panel colours in sim', ['1']], ['Linked edges in sim', ['2']], ['Centrelines in sim', ['3']],
    ]],
    ['Selection', [
      ['Select all', ['Ctrl', 'A']], ['Deselect', ['Esc']], ['Add to selection', ['Ctrl', 'Click'], ['Shift', 'Click']], ['Select a range in Layers', ['Shift', 'Click']], ['Select one layer of a group', ['Double-click']], ['Marquee select', ['Drag']],
    ]],
    ['Edit', [
      ['Undo', ['Ctrl', 'Z']], ['Redo', ['Ctrl', 'Y'], ['Ctrl', 'Shift', 'Z']],
      ['Copy', ['Ctrl', 'C']], ['Paste', ['Ctrl', 'V']], ['Duplicate', ['Ctrl', 'D']], ['Delete', ['Del'], ['Backspace']],
      ['Nudge 1 px', ['Arrow keys']], ['Nudge 10 px', ['Shift', 'Arrow keys']],
    ]],
    ['Arrange', [
      ['Bring forward', ['Ctrl', ']']], ['Send backward', ['Ctrl', '[']], ['Bring to front', ['Ctrl', 'Shift', ']']], ['Send to back', ['Ctrl', 'Shift', '[']],
      ['Group', ['Ctrl', 'G']], ['Ungroup', ['Ctrl', 'Shift', 'G']], ['Merge', ['Ctrl', 'E']], ['Mirrored', ['Ctrl', 'M']], ['Clip to layer below', ['Ctrl', 'Alt', 'G']],
    ]],
    ['Drawing', [
      ['Finish path', ['Enter']], ['Remove last point', ['Backspace']], ['Cancel', ['Esc']],
      ['Constrain angle to 45°', ['Shift']], ['Constrain proportions', ['Shift']], ['Rotate in 15° steps', ['Shift']],
      ['Add point', ['Click path']], ['Delete point', ['Right-click']], ['Context menu', ['Right-click']],
    ]],
    ['File', [
      ['Save', ['Ctrl', 'S']], ['Keyboard shortcuts', ['F1']],
    ]],
  ];
  const keycap = (k) => `<kbd>${esc(MAC && k === 'Ctrl' ? '⌘' : k)}</kbd>`;
  const shortcuts = () => {
    const group = ([name, rows]) => `<section><h4>${name}</h4>${rows.map(([action, ...ways]) =>
      `<div class="key"><span>${action}</span><span class="caps">${ways.map((w) => w.map(keycap).join('<i>+</i>')).join('<i class="or">or</i>')}</span></div>`).join('')}</section>`;
    // two columns, each a run of whole groups
    const cols = [[KEYS[0], KEYS[1], KEYS[2], KEYS[6]], [KEYS[3], KEYS[4], KEYS[5]]]; // Tools, View, Selection, File | Edit, Arrange, Drawing
    const p = ask({ title: 'Keyboard shortcuts', ok: 'Close', cancel: null, lightClose: true, body: `<div class="keys">${cols.map((c) => `<div>${c.map(group).join('')}</div>`).join('')}</div>` });
    dlg.classList.add('wide');
    return p.then(() => dlg.classList.remove('wide'));
  };
  // who drew the icons used in the open livery: the open sets ask to be named
  const credits = () => {
    const list = actions.credits();
    return !list.length ? '' : '<div class="sub">Icons in this livery</div>' + list.map((c) =>
      `<div class="note">${esc(c.name)}: ${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.set)}</a>` : esc(c.set)}${c.author ? ' by ' + esc(c.author) : ''}${c.licence ? ', ' + esc(c.licence) : ''}</div>`).join('');
  };
  const about = () => ask({ title: 'About', ok: 'Close', cancel: null, lightClose: true, body: `<div class="brandname">Overspray</div><div class="note">${esc(version)}</div><div class="note">Originally based on <a href="https://github.com/OblivionsPeak/clearcoat" target="_blank" rel="noopener">Clearcoat by OblivionsPeak</a></div><div class="note">Licence: <a href="https://github.com/ModestoHagney/overspray/blob/main/LICENSE" target="_blank" rel="noopener">AGPL-3.0</a></div><div class="note">Icons: <a href="https://tabler.io/icons" target="_blank" rel="noopener">Tabler Icons</a>, MIT</div>` + credits() });

  // the change notes (CHANGELOG.md, served with the app): ## version, ### New/Fixed, - item
  const GH_NOTES = 'https://github.com/ModestoHagney/overspray/blob/main/CHANGELOG.md';
  const whatsNew = async () => {
    let md = '';
    try { const r = await fetch('./CHANGELOG.md'); if (r.ok) md = await r.text(); } catch { /* offline with no copy kept: the link below */ }
    let body = '', list = false;
    const end = () => { if (list) body += '</ul>'; list = false; };
    for (const line of md.split('\n')) {
      if (line.startsWith('## ')) { end(); body += `<h4>${esc(line.slice(3))}</h4>`; }
      else if (line.startsWith('### ')) { end(); body += `<div class="sub">${esc(line.slice(4))}</div>`; }
      else if (line.startsWith('- ')) { if (!list) body += '<ul>'; list = true; body += `<li>${esc(line.slice(2))}</li>`; }
      else end();
    }
    end();
    if (body) actions.notesSeen();
    else body = `<div class="note">The change notes didn't load. <a href="${GH_NOTES}" target="_blank" rel="noopener">Read them on GitHub</a></div>`;
    const p = ask({ title: "What's new", ok: 'Close', cancel: null, lightClose: true, body: `<div class="notes">${body}</div>` });
    dlg.classList.add('notes-dlg');
    return p.then(() => dlg.classList.remove('notes-dlg'));
  };

  // ---------- clicks ----------
  const run = (act) => {
    if (!act) return;
    if (act.startsWith('show:')) { const k = act.slice(5); app.show[k] = !app.show[k]; actions.redraw(); actions.saveView(); return; } // a view choice: nothing in the livery changes
    if (act.startsWith('half:')) return toggleHalf(act.slice(5));
    if (act.startsWith('theme:')) return actions.setTheme(act.slice(6));
    if (act.startsWith('accent:')) return actions.setAccent(act.slice(7));
    if (act.startsWith('pickPaint:')) return actions.pickPaint(act.slice(10));
    if (act.startsWith('kitSet:')) return actions.showKitSet(+act.slice(7));
    if (act.startsWith('renameColour:')) return actions.renameColour(act.slice(13));
    if (act.startsWith('recolour:')) return recolour(act.slice(9));
    if (act.startsWith('deleteColour:')) return actions.deleteColour(act.slice(13));
    if (act.startsWith('tour:')) return actions.tour(act.slice(5));
    if (act === 'shortcuts') return shortcuts();
    if (act === 'about') return about();
    if (act === 'whatsnew') return whatsNew();
    return actions[act]();
  };
  document.addEventListener('click', (e) => {
    document.querySelector('.ctx')?.remove();
    const cogBtn = e.target.closest('[data-cog]');
    if (cogBtn || (!cog.hidden && !cog.contains(e.target))) { cog.hidden = !cogBtn || !cog.hidden; drawPane(); }
    if (cogBtn) return closeMenus();
    const cfg = e.target.closest('[data-cfg]');
    if (cfg) { setPane(cfg.dataset.cfg, cfg.dataset.v); return drawPane(); }
    const menuBtn = e.target.closest('.menu > button');
    if (menuBtn) {
      const m = menuBtn.parentElement, on = !m.classList.contains('open');
      closeMenus();
      m.classList.toggle('open', on);
      m.querySelector('.drop').hidden = !on;
      return;
    }
    const t = e.target.closest('button, .row');
    if (!t || !t.closest('.drop')) closeMenus();
    if (!t || t.disabled) return;
    if (t.dataset.act !== undefined) { closeMenus(); return run(t.dataset.act); }
    if (t.dataset.review) return actions.reviewOpen(+t.dataset.review);
    if (t.dataset.mode) return actions.setMode(t.dataset.mode);
    if (t.dataset.findef) { const [kind, key] = t.dataset.findef.split(/:(.*)/); return actions.finishDefault(kind, key); }
    if (t.dataset.fin) { const [kind, key] = t.dataset.fin.split(/:(.*)/); return actions.finishSelect(kind, key, e.shiftKey ? 'range' : (e.ctrlKey || e.metaKey) && 'add'); }
    if (t.dataset.under !== undefined) return actions.finishUnder();
    if (t.dataset.finish) return actions.setFinish(t.dataset.finish);
    if (t.dataset.scope) return actions.finishScope(t.dataset.scope);
    if (t.dataset.plate) return actions.plateBackground(t.dataset.plate);
    if (t.dataset.fade) return actions.setFade('style', t.dataset.fade);
    if (t.dataset.cover) return actions.setCover('kind', t.dataset.cover);
    if (t.dataset.covershine) return actions.setCover('soft', t.dataset.covershine === 'soft');
    if (t.dataset.edgecorner) return actions.setBorder('sharp', t.dataset.edgecorner === 'sharp');
    if (t.dataset.linecorner) return actions.setOutline('corner', t.dataset.linecorner);
    if (t.dataset.weave) return actions.setCarbon('weave', +t.dataset.weave);
    if (t.dataset.repsdrop !== undefined) return actions.dropRepeatShape(+t.dataset.repsdrop);
    if (t.dataset.repcdrop !== undefined) return actions.dropRepeatColour(+t.dataset.repcdrop);
    if (t.dataset.fstopdrop !== undefined) return actions.dropFadeColour(+t.dataset.fstopdrop);
    if (t.dataset.piece) return actions.pickPiece(t.dataset.piece);
    if (t.dataset.linkeye) return actions.linkEye(+t.dataset.linkeye);
    if (t.dataset.droplink) return actions.linkRemove(+t.dataset.droplink);
    if (t.dataset.link) return e.target.closest('label') ? undefined : actions.linkOpen(+t.dataset.link); // not from its switch
    if (t.dataset.delgroup) return actions.groupDelete(t.dataset.delgroup);
    if (t.dataset.editgroup) return actions.groupStart(t.dataset.editgroup);
    if (t.dataset.pairrow) return actions.pairOpen(t.dataset.pairrow);
    if (t.dataset.tool === 'image') return actions.openLibrary(); // nothing to arm: it opens the library
    if (t.dataset.tool === 'cargrad') return actions.addCarGradient(); // nor here: it adds one and opens its window
    if (t.dataset.tool === 'mgroup') return actions.groupStartNew(); // Select, with a group being picked
    if (t.dataset.tool) return actions.setTool(t.dataset.tool);
    if (t.dataset.pat) return actions.setPattern('id', t.dataset.pat);
    if (t.dataset.font) return actions.setFont(t.dataset.font);
    if (t.dataset.pal) return actions.usePalette(t.dataset.pal);
    if (t.dataset.col) return actions.applyColour(t.dataset.col);
    if (t.dataset.kind) return actions.setShapeKind(t.dataset.kind);
    if (t.dataset.del) return actions.removeLayer(t.dataset.del);
    if (t.dataset.fold) return actions.foldGroup(t.dataset.fold);
    if (t.dataset.delg) return actions.removeGroup(t.dataset.delg);
    if (t.dataset.eyeg) return actions.showGroup(t.dataset.eyeg);
    if (t.dataset.eye) {
      const l = app.doc.layers.find((x) => x.id === t.dataset.eye);
      if (l) { l.visible = !l.visible; actions.change(); }
      return;
    }
    if (t.dataset.foldboard) { shutBoards.has(t.dataset.foldboard) ? shutBoards.delete(t.dataset.foldboard) : shutBoards.add(t.dataset.foldboard); return refresh(); }
    if (t.dataset.swpick) return actions.select(t.dataset.swpick);
    if (t.dataset.group === PARTS && app.doc.target === 'car') return actions.openPart();
    if (t.dataset.layer) { // Shift: the whole run from the row clicked last to this one; Ctrl: add or take out this one
      if (e.shiftKey && !isBottom(t.dataset.layer) && panels.layers.contains(t)) return actions.selectRange(t.dataset.layer);
      // a layer's own row is that layer alone, even in a group; the group's row is the group
      return actions.select(t.dataset.layer, e.ctrlKey || e.metaKey || e.shiftKey, !t.dataset.group && panels.layers.contains(t));
    }
  });

  // a submenu that would run off the right of the window opens to the left instead
  document.addEventListener('pointerover', (e) => {
    const sub = e.target.closest('.submenu');
    if (!sub) return;
    const d = sub.querySelector(':scope > .drop');
    sub.classList.remove('flip');
    if (sub.getBoundingClientRect().right + d.offsetWidth > window.innerWidth - 4) sub.classList.add('flip');
  });
  // right-click menus: on the sheet, and on a row of the Layers list
  const openCtx = (e, items) => {
    e.preventDefault();
    document.querySelector('.ctx')?.remove();
    const m = document.createElement('div');
    m.className = 'drop ctx';
    m.innerHTML = items.map(itemHtml).join('');
    document.body.append(m);
    m.style.left = Math.max(4, Math.min(e.clientX, innerWidth - m.offsetWidth - 4)) + 'px';
    m.style.top = Math.max(4, Math.min(e.clientY, innerHeight - m.offsetHeight - 4)) + 'px';
  };
  $('stage').addEventListener('contextmenu', (e) => {
    openCtx(e, app.mode === 'map' ? [['Fit to screen', 'F', 'fit']] : ctxItems(0, ['Fit to screen', 'F', 'fit'])); // the Map tab has no layers to act on
  });
  panels.layers.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.row[data-layer]');
    if (!row || (app.mode !== 'paint' && app.mode !== 'parts')) return;
    e.preventDefault();
    const id = row.dataset.layer;
    if (isBottom(id) || (row.dataset.group === PARTS && app.doc.target === 'car')) return; // nothing in the menu applies to the base coat or the parts
    if (!actions.selectedLayers().some((l) => l.id === id)) actions.select(id); // the menu is about what is selected
    openCtx(e, ctxItems());
  });

  // Esc shuts what is open over the screen before it means anything else
  window.addEventListener('keydown', (e) => {
    const ctx = document.querySelector('.ctx'), menu = document.querySelector('.menu.open');
    if (e.key !== 'Escape' || (cog.hidden && !ctx && !menu)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    cog.hidden = true;
    if (ctx) ctx.remove();
    closeMenus();
    drawChrome();
  }, true);

  // ---------- tips ----------
  // Whatever has a title says it in the app's own look, a moment after the pointer
  // stops on it. A tool's has its picture, key and what it does, and the tutorial it is in.
  // The title is taken off while it shows, or the browser would add its own.
  let tipOn = null, tipBox = null, tipTimer = null, pressedAt = null;
  const tipOff = () => {
    clearTimeout(tipTimer);
    if (tipBox) tipBox.remove();
    if (tipOn && tipOn.dataset.said !== undefined) { if (!tipOn.title) tipOn.title = tipOn.dataset.said; delete tipOn.dataset.said; }
    tipOn = tipBox = null;
  };
  const showTip = (el) => {
    const id = el.dataset.tool, about = id && TIPS[id], words = el.dataset.said;
    if (!el.isConnected || (!about && !words)) return;
    tipBox = document.createElement('div');
    tipBox.className = 'tip' + (about ? ' rich' : '');
    if (about) {
      const [name, key, , learn] = about, line = (app.mode === 'finish' && FINISH_LINES[id]) || about[2];
      tipBox.innerHTML = `<div class="pic">${el.querySelector('svg').outerHTML}</div><b>${name}${key ? `<kbd>${key}</kbd>` : ''}</b><p>${line}</p>` +
        (el.getAttribute('aria-disabled') === 'true' ? `<p>${NEEDS}.</p>` : '') + (learn && !app.workshop && !app.mapperPage && !app.reviewPage ? '<button type="button" class="link">Learn more</button>' : '');
      const more = tipBox.querySelector('.link');
      if (more) more.onclick = () => { tipOff(); actions.tour(learn); };
    } else tipBox.textContent = words;
    (el.closest('dialog') || document.body).append(tipBox);
    const r = el.getBoundingClientRect(), w = tipBox.offsetWidth, h = tipBox.offsetHeight, beside = !!el.closest('.tools'), left = r.left > innerWidth / 2;
    const x = beside ? (left ? r.left - w - 8 : r.right + 8) : r.left + r.width / 2 - w / 2, y = beside ? r.top : r.bottom + 7 + h < innerHeight ? r.bottom + 7 : r.top - h - 7;
    tipBox.style.left = Math.max(6, Math.min(innerWidth - w - 6, x)) + 'px';
    tipBox.style.top = Math.max(6, Math.min(innerHeight - h - 6, y)) + 'px';
  };
  const tipFor = (t) => {
    if (tipBox && tipBox.contains(t)) return clearTimeout(tipTimer); // on the tip itself, for its link
    const el = t.closest && t.closest('[title], [data-said], [data-tool]');
    if (el && el === tipOn) return;
    const shown = !!tipBox;
    if (shown && tipBox.classList.contains('rich') && !el) { clearTimeout(tipTimer); tipTimer = setTimeout(tipOff, 250); return; } // time to reach the link
    tipOff();
    if (!el) return;
    tipOn = el;
    if (el.title) { el.dataset.said = el.title; el.removeAttribute('title'); }
    tipTimer = setTimeout(() => showTip(el), shown ? 80 : 500);
  };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch' || e.buttons || (pressedAt && Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) < 6)) return; // just clicked: what took its place is not explained unasked
    pressedAt = null;
    tipFor(e.target);
  });
  document.addEventListener('pointerdown', (e) => { pressedAt = { x: e.clientX, y: e.clientY }; if (!tipBox || !tipBox.contains(e.target)) tipOff(); }, true);
  document.addEventListener('keydown', tipOff, true);
  document.addEventListener('wheel', tipOff, { capture: true, passive: true });
  document.documentElement.addEventListener('pointerleave', tipOff);
  document.addEventListener('focusin', (e) => { if (e.target.dataset && e.target.dataset.tool && e.target.matches(':focus-visible')) tipFor(e.target); });

  // put the cursor in a Properties box, ready to type over what is there
  const focusField = (id) => { const el = $(id); if (el) { el.focus(); if (el.select) el.select(); } };
  return { pickSticker, exportSticker, saveFirst, libraryChanged, pickStop, refresh, refreshChrome, slid, say, tip, note, fixed, showCard, offer, closeOffer, ask, importDiffs, askText, zoneSubmit, pictureParts, pickList, oldItems, pickProject, carSetup, preferences, shortcuts, whatsNew, palettes, liveryColours, usedColours, focusField, library, mergeChoice };
}
