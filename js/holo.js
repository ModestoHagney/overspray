// Holographic: a finish that brings its own colours. Small chips of pale colour
// over silver chrome, each with a roughness of its own so they catch the light
// one after another, or one smooth rainbow. While it is on it takes the place of
// the layer's colour and of its finish; both come back when it is turned off.
// It is fixed to the sheet, as Sparkle is, and each finish keeps its own settings.
// No canvas here, so it runs under node --test.

export const HOLO_STYLES = ['Squares', 'Triangles', 'Shards', 'Rainbow']; // by the number kept with the livery
export const HOLO_LEVEL = [1, 10];
// how much of the silver the chips really cover: 1 is half, 10 is 95%
export const holoShare = (level) => (45 + 5 * level) / 100;

// iRacing shows a metal's colour much darker than it is painted, so these are pale
const PINK = [255, 179, 220], GOLD = [255, 224, 138], GREEN = [182, 255, 176], CYAN = [157, 243, 255], BLUE = [169, 196, 255], VIOLET = [205, 176, 255], WHITE = [244, 245, 247];
const CHIPS = [PINK, GOLD, GREEN, CYAN, BLUE, VIOLET, WHITE, WHITE], ROUGH = [0, 13, 26, 51, 77];
const SILVER = [226, 229, 234], SILVER_ROUGH = 26;
const BANDS = [PINK, GOLD, GREEN, CYAN, BLUE, VIOLET], RAINBOW_ROUGH = 10;
const PERIOD = 56; // along the sheet, which is 40 px across the slanted bands
const SIDE = [2, 4, 4]; // how big a chip is, in pixels
const N = 256;

const made = new Map(); // the last few tiles
// A square that repeats over the sheet from its corner → { N, rgba, rough }
export function holoTile({ style, level } = {}) {
  const kind = HOLO_STYLES[style] ? style : 1, amount = Math.max(HOLO_LEVEL[0], Math.min(HOLO_LEVEL[1], Math.round(level) || 7));
  const key = kind === 3 ? 'rainbow' : kind + '|' + amount;
  if (!made.has(key)) {
    if (made.size > 7) made.delete(made.keys().next().value);
    made.set(key, kind === 3 ? rainbow() : chips(kind, holoShare(amount)));
  }
  return made.get(key);
}

// the metal under the chips, as a finish's numbers
export const holoMetal = (params) => ({ met: 255, rough: params && params.style === 3 ? RAINBOW_ROUGH : SILVER_ROUGH, clear: 0 });

function rainbow() {
  const n = PERIOD, rgba = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const t = ((x + y) % n) / n * BANDS.length, i = Math.floor(t), a = BANDS[i], b = BANDS[(i + 1) % BANDS.length];
    rgba.set([0, 1, 2].map(k => a[k] + (b[k] - a[k]) * (t - i)).concat(255), (y * n + x) * 4);
  }
  return { N: n, rgba, rough: new Uint8Array(n * n).fill(RAINBOW_ROUGH) };
}

// Chips laid at random, over the side and in at the other, until they cover the share asked for
function chips(kind, share) {
  let seed = 21; // the same every time
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const on = new Uint8Array(N * N), rgba = new Uint8ClampedArray(N * N * 4), rough = new Uint8Array(N * N).fill(SILVER_ROUGH), s = SIDE[kind], want = Math.round(share * N * N);
  for (let done = 0; done < want;) {
    let x = rand() * N, y = rand() * N;
    if (done > 0.75 * N * N) { // mostly covered: each goes where there is still silver, or it would take for ever
      let i;
      do i = Math.floor(rand() * N * N); while (on[i]);
      x = i % N + 0.5; y = Math.floor(i / N) + 0.5;
    }
    if (kind === 0) { x = Math.round(x - s / 2) + s / 2; y = Math.round(y - s / 2) + s / 2; } // on whole pixels, so it stays square
    const shape = outline(kind, s, rand), colour = 1 + Math.floor(rand() * CHIPS.length), r = ROUGH[Math.floor(rand() * ROUGH.length)];
    for (let py = Math.floor(y - s); py <= y + s; py++) for (let px = Math.floor(x - s); px <= x + s; px++) {
      if (!inside(shape, px + 0.5 - x, py + 0.5 - y)) continue;
      const i = ((py + N) % N) * N + (px + N) % N;
      if (!on[i]) { if (done >= want) continue; done++; }
      on[i] = colour; rough[i] = r;
    }
  }
  for (let i = 0; i < N * N; i++) { // on: 0 silver, else the chip's colour, from 1
    const c = on[i] ? CHIPS[on[i] - 1] : SILVER, o = i * 4;
    rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255;
  }
  return { N, rgba, rough };
}
function outline(kind, s, rand) {
  if (kind === 0) { const h = s / 2; return [[-h, -h], [h, -h], [h, h], [-h, h]]; }
  const turn = rand() * 2 * Math.PI, n = kind === 1 ? 3 : 4 + Math.floor(rand() * 2);
  return Array.from({ length: n }, (_, i) => {
    const a = turn + (i + (kind === 1 ? 0 : rand() * 0.6)) * 2 * Math.PI / n, r = s * (kind === 1 ? 0.66 : 0.38 + rand() * 0.42);
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
}
function inside(shape, x, y) {
  let c = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [a, b] = shape[i], [d, e] = shape[j];
    if ((b > y) !== (e > y) && x < (d - a) * (y - b) / (e - b) + a) c = !c;
  }
  return c;
}
