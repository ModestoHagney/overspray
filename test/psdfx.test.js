import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mendPsd, effectsOn, fillOf, maskBox, pathSteps, rampOf, runOf, glowOf, strokeOf, rgbOf } from '../js/psdfx.js';
import { blendFrom } from '../js/blend.js';

createRequire(import.meta.url)('../js/vendor/ag-psd.min.js'); // it leaves itself on globalThis
const { agPsd } = globalThis;
const imageData = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
agPsd.initializeCanvas((width, height) => ({ width, height, getContext: () => ({ createImageData: imageData }) }), imageData);

const near = (a, b, by = 1.5) => assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`);
const px = (value) => ({ units: 'Pixels', value });
const black = { r: 0, g: 0, b: 0 }, white = { r: 255, g: 255, b: 255 };
const gradient = { type: 'solid', name: 'g', smoothness: 1, colorStops: [{ color: white, location: 0, midpoint: 0.5 }, { color: black, location: 1, midpoint: 0.5 }], opacityStops: [{ opacity: 1, location: 0, midpoint: 0.5 }, { opacity: 1, location: 1, midpoint: 0.5 }] };

// a PSD's bytes, with every `from` in them made `to`
function swap(buf, from, to) {
  const b = Buffer.from(buf);
  let n = 0;
  for (let i = -1; (i = b.indexOf(from, i + 1, 'latin1')) !== -1; n++) b.write(to, i, 'latin1');
  assert.ok(n, `no ${from} in the file`);
  return b;
}
const bytes = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const read = (buf) => agPsd.readPsd(buf, { useImageData: true }).children[0];

test('a group\'s effects, and those of a layer with a Smooth gradient, are read', () => {
  const file = agPsd.writePsd({ width: 8, height: 8, children: [{ name: 'a', imageData: imageData(8, 8), effects: { gradientOverlay: [{ enabled: true, blendMode: 'normal', opacity: 1, gradient, angle: 0, type: 'linear', reverse: false, align: true, scale: 1, offset: { x: 0, y: 0 }, interpolationMethod: 'perceptual' }] } }] });
  const full = (l) => !!(l.effects && l.effects.gradientOverlay);
  assert.ok(full(read(file)));
  const group = bytes(swap(file, '8BIMlfx2', '8BIMlfxs')); // how Photoshop keeps a group's
  assert.ok(!full(read(group.slice(0))), 'the reader passes over it by itself');
  mendPsd(group);
  assert.ok(full(read(group)));
  const smooth = bytes(swap(file, 'gradientInterpolationMethodType\0\0\0\0Perc', 'gradientInterpolationMethodType\0\0\0\0Smoo'));
  assert.ok(!full(read(smooth.slice(0))));
  mendPsd(smooth);
  assert.ok(full(read(smooth)));
});

test('patterns are read out of the file, plain or packed', () => {
  const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeUInt32BE(v >>> 0, i * 4)); return b; };
  const one = (id, packed) => { // 3 × 2: red across the top, green under it
    const planes = [[9, 9, 9, 0, 0, 0], [0, 0, 0, 8, 8, 8], [7, 7, 7, 7, 7, 7]].map(p => (packed ? Buffer.from([0, 2, 0, 2, 254, p[0], 254, p[3]]) : Buffer.from(p)))
      .map(p => Buffer.concat([u32(1, 23 + p.length, 8, 0, 0, 2, 3), Buffer.from([0, 8, packed ? 1 : 0]), p]));
    const list = Buffer.concat([u32(0, 0, 2, 3, 3), ...planes, u32(0, 0)]);
    const body = Buffer.concat([u32(1, 3), Buffer.from([0, 3, 0, 2]), u32(2), Buffer.from([0, 80, 0, 0]), Buffer.from([id.length]), Buffer.from(id), u32(3, list.length), list]);
    return Buffer.concat([u32(body.length), body, Buffer.alloc((4 - body.length % 4) % 4)]);
  };
  const patt = Buffer.concat([one('plain', false), one('packed', true)]);
  const file = Buffer.from(agPsd.writePsd({ width: 8, height: 8, children: [{ name: 'a', imageData: imageData(8, 8) }] }));
  // put in at the end of the layers' part of the file, which is told its new length
  let o = 26; o += 4 + file.readUInt32BE(o); o += 4 + file.readUInt32BE(o);
  const end = o + 4 + file.readUInt32BE(o), block = Buffer.concat([Buffer.from('8BIMPatt'), u32(patt.length), patt]);
  const whole = Buffer.concat([file.subarray(0, end), block, file.subarray(end)]);
  whole.writeUInt32BE(end - o - 4 + block.length, o);
  const got = mendPsd(bytes(whole));
  assert.deepEqual([...got.keys()], ['plain', 'packed']);
  for (const p of got.values()) assert.deepEqual([p.w, p.h, [...p.rgba.slice(0, 4)], [...p.rgba.slice(20, 24)]], [3, 2, [9, 0, 7, 255], [0, 8, 7, 255]]);
});

test('a file that is not laid out as expected is left to the reader', () => {
  assert.equal(mendPsd(new ArrayBuffer(4)).size, 0);
  assert.equal(mendPsd(bytes(Buffer.from('8BPS\x00\x01' + 'x'.repeat(60), 'latin1'))).size, 0);
});

test('only effects that are on are used, and what cannot be drawn is named', () => {
  const fx = { solidFill: [{ enabled: true, blendMode: 'normal', opacity: 0.5, color: white }], gradientOverlay: [{ enabled: false, gradient }], satin: { enabled: true }, stroke: [{ enabled: true, fillType: 'pattern', pattern: { id: 'gone' }, size: px(3) }], dropShadow: [{ enabled: false }], patternOverlay: { enabled: true, blendMode: 'normal', pattern: { id: 'gone' } }, outerGlow: { enabled: true, blendMode: 'normal', color: black, opacity: 1, size: px(18), choke: px(17), range: 0.5 } };
  const got = effectsOn(fx, new Map(), blendFrom);
  assert.deepEqual(got.overlays.map(o => [o.kind, o.opacity]), [['colour', 0.5]]);
  assert.deepEqual(got.left, ['Satin', 'Pattern Overlay', 'Stroke']);
  assert.deepEqual([got.glow.size, got.glow.spread], [18, 0.17]);
  assert.deepEqual(effectsOn({ ...fx, disabled: true }, new Map(), blendFrom), { overlays: [], glow: null, shadows: [], strokes: [], left: [], near: [] });
});

test('a gradient mixes as Photoshop\'s does, from where Photoshop starts it', () => {
  // white to black, Perceptual, at 150% and moved 19% right: greys read off a livery's own flattened picture
  const ramp = rampOf(gradient, false, 'perceptual'), run = runOf({ angle: 0, scale: 1.5, offset: { x: 0.1924, y: 0 } }, { x: 0, y: 610, w: 2048, h: 1438 });
  for (const [x, grey] of [[368, 218], [641, 190], [1001, 148], [1522, 87], [1882, 49]]) {
    const t = (x + 0.5 - (run.x - run.dx)) / (2 * run.dx), i = ramp.findIndex(s => s.at >= t), p = ramp[i - 1], q = ramp[i];
    near(p.c[0] + (q.c[0] - p.c[0]) * (t - p.at) / (q.at - p.at), grey, 3);
  }
  assert.ok(runOf({ angle: 90, scale: 1, offset: { x: 0, y: 0 } }, { x: 0, y: 0, w: 10, h: 10 }).dy < 0, '90° runs up the sheet');
  near(rampOf(gradient, true, 'perceptual')[0].c[0], 0);
  assert.equal(rampOf({ type: 'noise' }), null);
});

test('a glow is solid to its spread, and gone at its size', () => {
  const w = 120, h = 90, a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < 60; x++) a[y * w + x] = 1;
  glowOf(a, w, h, { size: 18, spread: 0.17, range: 0.5 });
  const at = (d) => a[45 * w + 59 + d]; // d pixels out from a straight edge, as measured on that same livery (its 91% opacity taken off)
  for (const [d, want] of [[2, 1], [5, 0.8], [7, 0.58], [10, 0.32], [13, 0.13], [16, 0.02], [19, 0]]) near(at(d), want, 0.04);
});

test('colours in the ways a PSD gives them', () => {
  assert.deepEqual(rgbOf({ r: 1, g: 2, b: 3 }), [1, 2, 3]);
  assert.deepEqual(rgbOf({ h: 0, s: 100, b: 100 }).map(Math.round), [255, 0, 0]);
  assert.deepEqual(rgbOf({ c: 0, m: 0, y: 0, k: 0 }), [255, 255, 255]);
  near(rgbOf({ k: 50 })[0], 128);
  assert.equal(rgbOf(null), null);
});

test('the import says what came in, in whole sentences', async () => {
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
  const { importSaid } = await import('../js/psd.js');
  const none = { list: [], text: 0, hidden: 0, patterns: false };
  assert.equal(importSaid(1, { kept: 0, areas: 0, boxes: 0, lost: none }), '1 layer added at the bottom.');
  assert.equal(importSaid(66, { kept: 10, areas: 6, boxes: 2, lost: { ...none, text: 17, hidden: 2 } }),
    "66 layers added at the bottom. 10 colours and 6 spec areas came in too, and the pit boxes took the file's colours. 2 layers are hidden, as in the file. Text came in as pictures (17).");
  assert.equal(importSaid(3, { kept: 0, areas: 0, boxes: 1, lost: { ...none, hidden: 1, list: [{ name: 'Logo', why: ['Stroke left out'] }] } }),
    "3 layers added at the bottom. The pit boxes took the file's colours. 1 layer is hidden, as in the file. 1 looks different from the file.");
});

test('a shadow falls away from the light, by the file\'s own angle when it is set to that', () => {
  const s = { enabled: true, blendMode: 'multiply', color: black, opacity: 0.6, size: px(8), choke: px(25), distance: px(10), angle: 90 };
  const of = (e, light) => effectsOn({ dropShadow: [e] }, new Map(), blendFrom, light).shadows[0];
  const got = of(s);
  assert.deepEqual([got.dx, got.dy, got.size, got.spread, got.opacity, got.blend], [0, 10, 8, 0.25, 0.6, 'multiply']);
  assert.deepEqual([of({ ...s, angle: 180 }).dx, of({ ...s, angle: 0 }).dx], [10, -10]);
  near(of({ ...s, useGlobalLight: true }, 180).dx, 10, 0);
  assert.deepEqual(effectsOn({ dropShadow: [{ ...s, contour: { name: 'Cone', curve: [{ x: 0, y: 0 }, { x: 128, y: 255 }, { x: 255, y: 0 }] } }] }, new Map(), blendFrom).near, ['Drop Shadow']);
  // half as strong as the edge it falls from: a soft edge crosses its shape's own half way
  const w = 80, h = 60, a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < 40; x++) a[y * w + x] = 1;
  glowOf(a, w, h, { size: 9, spread: 0, range: 1 });
  near((a[30 * w + 39] + a[30 * w + 40]) / 2, 0.5, 0.01);
  near(a[30 * w + 20], 1, 0.01);
});

test('a stroke is as wide as it says, on the side it says', () => {
  const w = 60, h = 60, a = new Float32Array(w * h);
  for (let y = 20; y < 40; y++) for (let x = 20; x < 40; x++) a[y * w + x] = 1;
  const across = (list) => (list ? [...list.slice(30 * w, 30 * w + 30)].reduce((t, v) => t + v, 0) : 0);
  for (const [position, out, into] of [['outside', 4, 0], ['inside', 0, 4], ['center', 2, 2]]) {
    const s = strokeOf(a, w, h, { size: 4, position });
    near(across(s.out) - (s.out ? s.out[30 * w + 20] : 0), out, 0.01); near(across(s.into) - (s.into ? s.into.slice(30 * w, 30 * w + 20).reduce((t, v) => t + v, 0) : 0), into, 0.01);
    if (s.out) assert.equal(s.out[30 * w + 30], 0, 'none in the middle');
  }
});

test('a fill layer\'s colour, gradient or pattern, out of a real file', () => {
  const write = (vectorFill, more = {}) => read(agPsd.writePsd({ width: 100, height: 50, children: [{ name: 'f', vectorFill, ...more }] }));
  const plain = write({ type: 'color', color: { r: 10, g: 20, b: 30 } });
  assert.ok(!plain.imageData && plain.vectorFill, 'it has no pixels of its own');
  assert.equal(fillOf(plain.vectorFill, new Map()).css, 'rgba(10,20,30,1)');
  const g = fillOf(write({ ...gradient, style: 'radial', angle: 30, scale: 0.5, reverse: false, align: true }).vectorFill, new Map());
  assert.deepEqual([g.kind, g.type, g.scale, g.align], ['gradient', 'radial', 0.5, true]);
  assert.equal(fillOf({ ...gradient, style: 'diamond' }, new Map()), null);
  const tile = { w: 1, h: 1, rgba: [] };
  assert.equal(fillOf({ type: 'pattern', id: 'x', linked: true }, new Map([['x', tile]])).tile, tile);
  assert.equal(fillOf({ type: 'pattern', id: 'gone' }, new Map()), null);
});

test('a drawn path: added pieces are one step, so a hole stays a hole, and others are done in turn', () => {
  const box = (operation, x) => ({ open: false, operation, knots: [[x, 0], [x + 10, 0], [x + 10, 10]].map(([a, b]) => ({ linked: true, points: [a - 1, b, a, b, a + 1, b] })) });
  const { steps, all } = pathSteps({ paths: [box('combine', 0), box('combine', 20), box('subtract', 5), { operation: 'combine', knots: [] }] });
  assert.deepEqual([steps.map(s => [s.op, s.paths.length]), all], [[['combine', 2], ['subtract', 1]], false]);
  assert.deepEqual(steps[0].paths[0].slice(0, 2), [[0, 0], [[1, 0], [9, 0], [10, 0]]], 'out of one point, in to the next');
  assert.deepEqual(steps[0].paths[0].at(-1).at(-1), [0, 0], 'and back to the first');
  assert.equal(pathSteps({ paths: [box('subtract', 0)] }).all, true, 'taken away first: from the whole page');
});

test('a shadow set to show through its layer says so', () => {
  const shadow = (o) => effectsOn({ dropShadow: [{ enabled: true, blendMode: 'normal', color: black, ...o }] }, new Map(), blendFrom).shadows[0].through;
  assert.deepEqual([shadow({}), shadow({ layerConceals: true }), shadow({ layerConceals: false })], [undefined, undefined, true]);
});

test('a gradient fill fits what its mask shows, not the mask\'s whole box', () => {
  const w = 6, h = 5, data = new Uint8ClampedArray(w * h * 4);
  for (const [x, y] of [[2, 1], [4, 3]]) data[(y * w + x) * 4] = 9; // however faint
  assert.deepEqual(maskBox(data, w, h, { left: 100, top: 50 }), { x: 102, y: 51, w: 3, h: 3 });
  assert.equal(maskBox(new Uint8ClampedArray(w * h * 4), w, h, { left: 0, top: 0 }), null);
});
