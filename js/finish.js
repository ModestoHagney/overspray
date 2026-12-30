// Finishes: how a painted surface looks (gloss, matte, chrome…), as opposed
// to its colour. iRacing reads them from the spec map; the engine stamps each
// layer's `material` into it. This file decides what that material is.
//
// A finish is set in one of three ways, the more specific winning:
//   an area   — a shape that paints nothing and only carries a finish
//               (a layer with specOnly), drawn on top;
//   a layer   — this layer's own finish (layer.finishOwn, layer.material);
//   a colour  — a rule, "everything this colour" (doc.finishRules). It
//               follows the colour: recolour a shape and its finish changes.
// Anything else is gloss, but for a blended layer (Multiply, Overlay…) with none
// of its own: it keeps whatever finish is under it (keepsFinish in blend.js). Pure: no canvas, runs under node --test.

import { CARBON_SIZE, MATERIALS, resolveParams } from './engine.js';
import { keepsFinish } from './blend.js';
import { HOLO_LEVEL } from './holo.js';
import { borderColours } from './border.js';
import { coverKind } from './cover.js';

// The finishes offered, in the order shown. Each is a starting point: three
// numbers (metallic, roughness, clearcoat — the spec map's three channels)
// that the sliders then move. Sparkle is separate and sits on top of any of
// them: the engine's 'flake' (single-pixel specks) or 'glitter' (chips)
// texture, built round those same three numbers.
export const FINISHES = ['gloss', 'satin', 'matte', 'flat', 'metallic', 'pearl', 'candy', 'chrome', 'velvet'];
export const finishName = (key) => (MATERIALS[key] || MATERIALS.gloss).label;
// bright: how much each fleck also lightens the paint under it (0 = a fleck is finish only, and reads dark unless it catches the light)
// Carbon is a weave over the finish in the same way (the engine's 'carbon', see
// carbon.js), so a finish has one or the other. Unlike Sparkle each finish
// keeps its own settings: twill on the bonnet, forged on the mirrors.
export const CARBON = { weave: 0, size: 2, contrast: 45, show: 0, across: 0 }; // what ticking Carbon starts with
// Holographic is colours and shine of its own (holo.js), so it is also instead of those two.
export const HOLO = { style: 1, level: 7 }; // what ticking Holographic starts with
export const SPARKLE = { amount: 18, size: 1, strength: 100, bright: 50 }; // what ticking Sparkle starts with

// A finish as the panel shows it, read from a material and its params:
// → { met, rough, clear, sparkle: null | { amount, size, strength } }, and carbon: { weave, size, contrast, show } when it has that
export function readFinish(material, params) {
  const key = MATERIALS[material] ? material : 'gloss', p = resolveParams(key, params);
  const sparkle = key === 'flake' ? { amount: p.density ?? 18, size: 1, strength: p.contrast ?? 100, bright: p.bright ?? 0 }
    : key === 'glitter' ? { amount: p.density ?? 30, size: Math.max(2, p.scale ?? 4), strength: p.contrast ?? 100, bright: p.bright ?? 0 }
    : null;
  return { met: p.met, rough: p.rough, clear: p.clear, sparkle, ...(key === 'carbon' ? { carbon: { weave: p.weave === 1 ? 1 : 0, size: p.scale, contrast: p.contrast, show: p.show, across: p.across === 1 ? 1 : 0 } } : {}), ...(key === 'holo' ? { holo: { style: p.style, level: p.level } } : {}) };
}
// the preset whose three numbers these are, if any
export function presetOf(f) {
  return FINISHES.find(k => MATERIALS[k].met === f.met && MATERIALS[k].rough === f.rough && MATERIALS[k].clear === f.clear) || null;
}
// …and back: the material and params the engine stamps. `hint`: the finish it
// was before, kept as its name when the numbers have been moved off a preset.
export function writeFinish(f, hint = 'gloss') {
  const n = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
  const base = { met: n(f.met, 0, 255), rough: n(f.rough, 0, 255), clear: n(f.clear, 0, 255) };
  if (f.sparkle) {
    const size = n(f.sparkle.size, 1, 12), amount = n(f.sparkle.amount, 1, 60), contrast = n(f.sparkle.strength, 0, 100), bright = n(f.sparkle.bright || 0, 0, 100);
    return size <= 1 ? { material: 'flake', params: { ...base, density: amount, contrast, bright } }
      : { material: 'glitter', params: { ...base, density: amount, scale: size, contrast, bright } };
  }
  if (f.carbon) return { material: 'carbon', params: { ...base, weave: f.carbon.weave === 1 ? 1 : 0, scale: n(f.carbon.size * 2, CARBON_SIZE[0] * 2, CARBON_SIZE[1] * 2) / 2, contrast: n(f.carbon.contrast, 0, 100), show: n(f.carbon.show, 0, 100), across: f.carbon.across ? 1 : 0 } };
  if (f.holo) return { material: 'holo', params: { ...base, style: n(f.holo.style, 0, 3), level: n(f.holo.level, ...HOLO_LEVEL) } };
  const key = presetOf(base) || (FINISHES.includes(hint) ? hint : 'gloss');
  return { material: key, params: presetOf(base) ? null : base };
}
// The livery has one sparkle: every finish with Sparkle on (the base coat,
// a layer's or area's own, a colour's rule) has the same amount, size,
// strength and brightness, over its own three numbers. So the whole sheet
// shares one sparkle pattern (engine.js sparklePattern).
// → the livery's sparkle (the first one found: base coat, then layers bottom up, then colour rules), or null
export function liverySparkle(doc) {
  const all = [[doc.baseMaterial, doc.baseMatParams], ...doc.layers.map(l => [l.material, l.matParams]), ...(doc.finishRules || []).map(r => [r.material, r.params])];
  if (doc.border) all.push([doc.border.material, doc.border.matParams]);
  for (const [m, p] of all) { const s = readFinish(m, p).sparkle; if (s) return s; }
  return coverKind(doc) === 'sparkle' ? doc.cover.sparkle : null;
}
// every finish with Sparkle on given this sparkle (default: the livery's own,
// so one that came in different, as a pasted layer or an old livery's, takes it)
export function oneSparkle(doc, sparkle = liverySparkle(doc)) {
  if (!sparkle) return;
  const fix = (m, p) => { const f = readFinish(m, p); return f.sparkle ? writeFinish({ ...f, sparkle }) : null; };
  let w = fix(doc.baseMaterial, doc.baseMatParams);
  if (w) { doc.baseMaterial = w.material; doc.baseMatParams = w.params; }
  for (const l of doc.layers) if ((w = fix(l.material, l.matParams))) { l.material = w.material; l.matParams = w.params; }
  if (doc.border && (w = fix(doc.border.material, doc.border.matParams))) { doc.border.material = w.material; doc.border.matParams = w.params; }
  if (coverKind(doc) === 'sparkle') doc.cover.sparkle = { ...sparkle };
  for (const r of doc.finishRules || []) if ((w = fix(r.material, r.params))) { r.material = w.material; r.params = w.params; }
}
// what to call it: "Matte", "Matte + sparkle", "Custom"…
// under: only a texture, over the finish that is there
export function finishLabel(material, params, under = false) {
  const f = readFinish(material, params), key = presetOf(f);
  if (f.holo) return 'Holographic';
  const name = under ? 'Same as the paint' : key ? finishName(key) : 'Custom';
  return f.sparkle ? `${name} + sparkle` : f.carbon ? `${name} + ${f.carbon.weave ? 'forged' : 'twill'} carbon` : name;
}

const hex = (c) => (typeof c === 'string' ? c.toLowerCase() : null);
// the one colour a layer is, if it has one (a picture only once it is given one)
export const layerColour = (l) => hex(l.type === 'fill' || l.type === 'image' ? l.color : l.type === 'text' ? l.textColor : null);
// every colour it paints: its own, and its Repeat's extra ones
export const layerColours = (l) => [...new Set([layerColour(l), ...((l.repeat && l.repeat.colors) || []).map(hex)])].filter(Boolean);
export const isArea = (l) => !!l && !!l.specOnly;
// …and any layer made into one: a drawn shape, text, a picture or a logo's parts, with this finish
export const asArea = (l, material) => Object.assign(l, { specOnly: true, finishOwn: true, material: material || 'gloss', matParams: null });
// a layer whose finish was set for itself
// a car gradient is many colours, so it always has one of its own
export const hasOwnFinish = (l) => !!l.finishOwn || !!l.car;

export function ruleFor(doc, colour) {
  const c = hex(colour);
  return (c && (doc.finishRules || []).find(r => r.color === c)) || null;
}

// a colour's rule as a finish, plain gloss without one
const specOf = (r) => r ? { material: r.material, params: r.params || null } : { material: 'gloss', params: null };

// the finish a layer ends up with: { material, params }
export function finishSpec(doc, layer) {
  if (isArea(layer) || hasOwnFinish(layer)) return { material: layer.material || 'gloss', params: layer.matParams || null };
  return specOf(keepsFinish(layer) ? null : ruleFor(doc, layerColour(layer)));
}
// a Repeat's copies in its extra colours take those colours' finishes:
// → [the layer's own, then one per extra colour], or null when all match
export function copyFinishes(doc, l, own) {
  const cs = (l.repeat && l.repeat.colors) || [];
  if (!cs.length) return null;
  const fs = [own, ...cs.map((c) => { const r = ruleFor(doc, c); return specOf(r); })];
  const key = (f) => f.material + JSON.stringify(f.params);
  return fs.some(f => key(f) !== key(own)) ? fs : null;
}
export function baseSpec(doc) {
  if (doc.baseMaterial && doc.baseMaterial !== 'gloss') return { material: doc.baseMaterial, params: doc.baseMatParams || null };
  const r = ruleFor(doc, doc.baseColor);
  return specOf(r);
}

// The doc as it is painted and finished: each layer carrying the finish it
// ends up with. The doc itself is returned when there is nothing to change.
export function withFinishes(doc) { return underCover(resolved(doc)); }
// What lies over a whole sticker takes the place of every finish under it: all is plain gloss, with
// Sparkle's flecks on it or for Crystal to go over (cover.js). Left as they are: a sticker's picture, which
// has its finishes in it already, and with Sparkle the second border (ownUnderSparkle, borderLayers in app.js).
function underCover(doc) {
  const kind = coverKind(doc);
  if (kind === 'off') return doc;
  const f = kind === 'sparkle' ? writeFinish({ ...readFinish('gloss'), sparkle: doc.cover.sparkle }) : { material: 'gloss', params: null };
  return { ...doc, layers: doc.layers.map((l) => (l.specSrc || keepsFinish(l) || (l.ownUnderSparkle && kind === 'sparkle') ? l
    : { ...l, material: f.material, matParams: f.params, copyFinishes: null })) };
}
function resolved(doc) {
  if (!(doc.finishRules || []).length) return doc;
  let changed = false;
  const layers = doc.layers.map((l) => {
    if (isArea(l) || l.finishSet || hasOwnFinish(l) || keepsFinish(l)) return l; // it already carries its own, copies and all
    const f = finishSpec(doc, l), copies = copyFinishes(doc, l, f);
    if (f.material === (l.material || 'gloss') && !f.params && !copies) return l;
    changed = true;
    return copies ? { ...l, material: f.material, matParams: f.params, copyFinishes: copies } : { ...l, material: f.material, matParams: f.params };
  });
  const base = baseSpec(doc), ownBase = doc.baseMaterial && doc.baseMaterial !== 'gloss';
  // a Gloss base with its sliders moved still has numbers to pass on: only a plain one leaves the doc as it is
  if (!changed && (ownBase || (base.material === 'gloss' && !base.params))) return doc;
  return ownBase ? { ...doc, layers } : { ...doc, layers, baseMaterial: base.material, baseMatParams: base.params };
}

// "everything this colour is <material>". A colour set to plain gloss keeps
// its rule: it is something the user chose, and it stays in the Finishes list
// until they take it out (clearRule).
export function setRule(doc, colour, material, params = null) {
  const c = hex(colour);
  if (!c || !material) return;
  const rule = params ? { color: c, material, params: { ...params } } : { color: c, material };
  const at = (doc.finishRules || []).findIndex(r => r.color === c);
  if (at === -1) doc.finishRules = [...(doc.finishRules || []), rule];
  else doc.finishRules[at] = rule; // it keeps its place in the list
}
export function clearRule(doc, colour) {
  const c = hex(colour);
  doc.finishRules = (doc.finishRules || []).filter(r => r.color !== c);
}

// The Finishes list. Nothing is ever without a finish, so every colour in the
// livery is listed with the one it has (gloss until it is changed), then the
// layers given a finish of their own, then the areas; last, a sticker's border.
// → [{ kind: 'colour', colour, material, params, used } | { kind: 'layer' | 'area', id, name, material, params }]
// `used`: how many layers (and the base coat) that colour is on. A rule for a
// colour no longer in the livery is kept, unlisted, in case the colour returns.
export function finishList(doc) {
  const used = new Map(); // colour → count, base coat first, then back to front
  const count = (c) => { if (c) used.set(c, (used.get(c) || 0) + 1); };
  if (!doc.clear) count(hex(doc.baseColor)); // (a sticker has no base coat)
  for (const l of doc.layers) if (l.visible !== false && !isArea(l) && !hasOwnFinish(l) && !keepsFinish(l)) layerColours(l).forEach(count);
  // (an outline's colour is not here: it has the finish of what it goes round. Nor is the border's: that is one of its own, last)
  const out = [];
  for (const [colour, n] of used) {
    const r = ruleFor(doc, colour);
    out.push({ kind: 'colour', colour, material: r ? r.material : 'gloss', params: (r && r.params) || null, used: n });
  }
  for (const l of doc.layers) {
    if (isArea(l)) out.push({ kind: 'area', id: l.id, name: l.name, material: l.material || 'gloss', params: l.matParams || null, ...(l.under ? { under: l.under } : {}) });
    else if (hasOwnFinish(l)) out.push({ kind: 'layer', id: l.id, name: l.name, material: l.material || 'gloss', params: l.matParams || null, ...(l.specSrc ? { sticker: true } : {}) }); // sticker: its finish is its own, and is not changed here
  }
  if (borderColours(doc).length) out.push({ kind: 'border', id: 'border', name: 'Border', material: doc.border.material || 'gloss', params: doc.border.matParams || null });
  return out;
}
