// Blend modes: how a layer's colours mix with what is under them. A layer keeps
// the canvas's own name for its blend (layer.blend, null for Normal), so the
// engine hands it straight to the browser, which mixes the stored colours by the
// same sums as Photoshop. No canvas in here.
// ponytail: Linear Dodge is the canvas's plain add, the same only where the layer is
// solid or the sum stays under white: faded over a light colour it comes out brighter
// than Photoshop's. Mixing it by the pixel, as mixLinearInto does, would match.

// in the order Photoshop lists them, and in its groups
export const BLENDS = [
  [['darken', 'Darken'], ['multiply', 'Multiply'], ['color-burn', 'Colour Burn']],
  [['lighten', 'Lighten'], ['screen', 'Screen'], ['color-dodge', 'Colour Dodge'], ['lighter', 'Linear Dodge (Add)']],
  [['overlay', 'Overlay'], ['soft-light', 'Soft Light'], ['hard-light', 'Hard Light']],
  [['difference', 'Difference'], ['exclusion', 'Exclusion']],
  [['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Colour'], ['luminosity', 'Luminosity']],
];
const known = new Set(BLENDS.flat().map(([id]) => id));
export const cleanBlend = (b) => (known.has(b) ? b : null);

// A Photoshop file's name for one ("soft light", as the PSD reader gives it) →
// ours, null for Normal, or undefined: Overspray has none like it (Dissolve,
// Linear Burn, Vivid Light, Subtract…).
export function blendFrom(name) {
  if (!name || name === 'normal' || name === 'pass through') return null;
  return name === 'linear dodge' ? 'lighter' : cleanBlend(name.replace(/ /g, '-')) || undefined;
}

// A blended layer only shades what is under it, so the finish there stays, unless
// the layer was given one of its own. (Its colour's rule does not count: that
// colour is not what shows.) An area, or a car gradient, always has its own.
export const keepsFinish = (l) => !!l.blend && !l.finishOwn && !l.car && !l.specOnly;
