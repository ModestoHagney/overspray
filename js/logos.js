// Logo kits: a logo kept as one picture (or drawn shape) per colour plus its words, so each
// colour can be changed without redrawing anything (logos/<kit>/logo.json,
// listed in logos/index.json). Positions are in the kit's own pixels, which
// go onto the sheet one to one. A kit can come in more than one form (the logo
// with its name, the name alone): `variants`, each with a size and parts of its own.
// A part is a picture (file) or a shape (path: SVG path data, in pixels from the
// part's corner), which stays sharp at any size.
// locked: true is for a logo whose owner does not want it in other colours: the
// Library offers none, and its layers refuse them. Its parts may then have no
// colour, and are shown as the pictures they are.

import { parsePath, asOutline } from './svgpath.js';
import { mapped } from './shapes.js';

const HEX = /^#[0-9a-f]{6}$/i;
const PATH = /^[Mm][\w\s.,+-]*$/; // (a locked logo's parts are pictures: a shape can be faded and reshaped)
const num = (v) => Number.isFinite(v);

// a kit file as read, checked → the kit, or throws saying what is wrong
export function readKit(data, id) {
  const bad = (what) => { throw new Error(`Logo kit ${id}: ${what}`); };
  if (!data || typeof data.name !== 'string' || !data.name) bad('no name');
  if (data.variants) {
    if (!Array.isArray(data.variants) || !data.variants.length || data.variants.some((v) => !v || !v.name)) bad('a variant has no name');
    const { variants, ...rest } = data, each = variants.map((v) => readKit({ ...rest, w: v.w, h: v.h, parts: v.parts }, id));
    return { ...each[0], variants: variants.map((v, i) => ({ name: v.name, w: v.w, h: v.h, parts: each[i].parts })) };
  }
  if (!num(data.w) || !num(data.h)) bad('no size');
  const colours = Array.isArray(data.colours) ? data.colours : [];
  if ((!colours.length && !data.locked) || colours.some((c) => !c || !c.key || !HEX.test(c.hex))) bad('a colour is missing its key or hex');
  const keys = new Set(colours.map((c) => c.key));
  const parts = Array.isArray(data.parts) ? data.parts : [];
  if (parts.some((p) => !p || !(p.path ? !data.locked && PATH.test(p.path) : /^[\w-]+\.png$/.test(p.file)) || !(keys.has(p.colour) || (data.locked && p.colour === undefined)) || ![p.x, p.y, p.w, p.h].every(num))) bad('a part is not right');
  const words = Array.isArray(data.words) ? data.words : [];
  if (words.some((t) => !t || typeof t.text !== 'string' || !keys.has(t.colour) || !num(t.size) || !num(t.top) || !(num(t.left) || num(t.right)))) bad('a word is not right');
  return { ...data, id, locked: !!data.locked, colours, parts, words, font: data.font || 'Arial Black' };
}

// the kit in one of its forms
export const kitVariant = (kit, i) => (kit.variants && kit.variants[i] ? { ...kit, ...kit.variants[i], name: kit.name } : kit);
// the colours a kit starts in: { key: hex }
export const kitColours = (kit) => Object.fromEntries(kit.colours.map((c) => [c.key, c.hex]));

// What Add to livery makes, with the kit's middle at mid ({ x, y } on the sheet)
// and texts[i] as the words typed in place of the kit's own (kit.words[i].text):
// pictures { kind: 'part', name, file, colour, x, y }, shapes { kind: 'shape',
// name, colour, pts (where they go on the sheet) } and words
// { kind: 'word', name, text, colour, size, x, y }, back to front, each at its
// centre. measure(text, size) → the text's width, as the canvas draws it.
// A text layer's centre is the middle of its line, which is where a CSS line of
// line-height 1 has its middle too: so a word's top is its line's top.
export function kitLayers(kit, { texts = [], colours = {} } = {}, mid, measure) {
  const ox = mid.x - kit.w / 2, oy = mid.y - kit.h / 2;
  const hex = (key) => (!kit.locked && HEX.test(colours[key] || '') ? colours[key] : kitColours(kit)[key]);
  const r = (v) => Math.round(v * 100) / 100;
  const out = kit.parts.map((p) => p.path ? { kind: 'shape', name: p.name || kit.name, colour: hex(p.colour), pts: mapped(asOutline(parsePath(p.path, 0.05)), (q) => ({ x: r(ox + p.x + q.x), y: r(oy + p.y + q.y) })) } : ({ kind: 'part', name: p.name || p.file, file: p.file, colour: hex(p.colour), x: ox + p.x + p.w / 2, y: oy + p.y + p.h / 2 }));
  for (const [i, t] of kit.words.entries()) {
    const text = String(texts[i] ?? t.text).trim();
    if (!text) continue; // a word left blank (the service, say) is left out
    const w = measure(text, t.size);
    out.push({ kind: 'word', name: text, text, colour: hex(t.colour), size: t.size, x: ox + (num(t.right) ? t.right - w / 2 : t.left + w / 2), y: oy + t.top + t.size / 2 });
  }
  return out;
}
