import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanCover, coverKind, crystalTile, crystalOver } from '../js/cover.js';

const flat = (n, ...c) => Uint8ClampedArray.from({ length: n * n * 4 }, (_, i) => c[i % 4]);
const on = (o = {}) => cleanCover({ kind: 'crystal', ...o });

test('the triangles cover every pixel once, and go on over the edge of the square', () => {
  const { N, rgb, rough } = crystalTile(), light = (i) => rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2];
  for (let i = 0; i < N * N; i++) assert.ok(light(i) > 330, `a hole at ${i % N}, ${i / N | 0}`);
  assert.deepEqual([...new Set(rough)].sort(), [0, 1, 2, 3, 4]);
  // no more of a jump over the edge than anywhere else
  const jump = (a, b) => { let s = 0; for (let y = 0; y < N; y++) for (let k = 0; k < 3; k++) s += Math.abs(rgb[(y * N + a) * 3 + k] - rgb[(y * N + b) * 3 + k]); return s / N; };
  const usual = Array.from({ length: 50 }, (_, x) => jump(x * 5, x * 5 + 1)).reduce((a, b) => a + b) / 50;
  assert.ok(jump(N - 1, 0) < usual * 1.6, `${jump(N - 1, 0)} against ${usual}`);
});

test('white takes the colour and the shine, black stays black on even metal', () => {
  const white = flat(60, 255, 255, 255, 255), spec = flat(60, 0, 0, 0, 255), black = flat(60, 0, 0, 0, 255), spec2 = flat(60, 0, 9, 191, 255);
  crystalOver(white, spec, 60, 60, on());
  crystalOver(black, spec2, 60, 60, on());
  assert.ok(white.some((v) => v < 210));
  assert.ok(spec.every((v, i) => i % 4 === 1 || v === [255, 0, 0, 255][i % 4]));
  assert.deepEqual([...new Set(spec.filter((_, i) => i % 4 === 1))].sort((a, b) => a - b), [0, 13, 26, 51, 77]);
  assert.ok(black.every((v, i) => v === (i % 4 === 3 ? 255 : 0)));
  assert.deepEqual([...spec2.slice(0, 4)], [255, 51, 0, 255]);
  const soft = flat(60, 0, 0, 0, 255);
  crystalOver(flat(60, 255, 255, 255, 255), soft, 60, 60, on({ soft: true }));
  assert.equal(Math.min(...soft.filter((_, i) => i % 4 === 1)), 26);
});

test('nothing is painted where the sticker is not', () => {
  const px = flat(20, 0, 0, 0, 0), spec = flat(20, 0, 0, 0, 0);
  crystalOver(px, spec, 20, 20, on());
  assert.ok([...px, ...spec].every((v) => v === 0));
});

test('what is laid over it on screen comes to the same colours', () => {
  const a = flat(40, 200, 90, 160, 255), over = a.slice(), x = -37, y = 512;
  crystalOver(over, null, 40, 40, on({ level: 70 }), x, y, 1, true);
  const b = a.slice();
  crystalOver(b, null, 40, 40, on({ level: 70 }), x, y);
  for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k++) assert.ok(Math.abs(a[i + k] + (over[i + k] - a[i + k]) * over[i + 3] / 255 - b[i + k]) < 1.5);
});

test('what is left out keeps its colour, on even metal', () => {
  const px = flat(20, 255, 60, 60, 255), spec = flat(20, 0, 90, 191, 255), only = flat(20, 0, 0, 0, 0), over = px.slice();
  crystalOver(px, spec, 20, 20, on(), 0, 0, 1, false, only);
  assert.deepEqual([...px], [...flat(20, 255, 60, 60, 255)]);
  assert.deepEqual([...spec], [...flat(20, 255, 51, 0, 255)]);
  crystalOver(over, null, 20, 20, on(), 0, 0, 1, true, only);
  assert.ok(over.every((v, i) => i % 4 !== 3 || v === 0));
});

test('only what is known is kept, and a car has none', () => {
  assert.equal(cleanCover(null), null);
  assert.equal(cleanCover({ kind: 'gold' }), null);
  assert.deepEqual(cleanCover({ kind: 'crystal', level: 900, soft: 1 }), { kind: 'crystal', soft: true, level: 100 });
  assert.deepEqual(cleanCover({ kind: 'sparkle' }).sparkle, { amount: 18, size: 1, strength: 100, bright: 50 });
  assert.equal(coverKind({ cover: on() }), 'off');
  assert.equal(coverKind({ clear: true, cover: on() }), 'crystal');
});
