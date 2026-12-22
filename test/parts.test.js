import test from 'node:test';
import assert from 'node:assert/strict';
import { findParts, partAt, partsIn, withoutParts } from '../js/parts.js';

const BLUE = [0, 0, 160, 255], WHITE = [255, 255, 255, 255], RED = [200, 0, 0, 255], CLEAR = [0, 0, 0, 0];
// a picture from a function of x and y
const paint = (w, h, at) => { const px = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(at(x, y), (y * w + x) * 4); return px; };
const inBox = (x, y, a, b, c, d) => x >= a && x < c && y >= b && y < d;
const alpha = (px, w, x, y) => px[(y * w + x) * 4 + 3];

test('two areas of one colour that do not touch are two parts', () => {
  const px = paint(40, 20, (x, y) => (inBox(x, y, 4, 4, 12, 12) || inBox(x, y, 24, 4, 32, 12) ? WHITE : BLUE));
  const parts = findParts(px, 40, 20);
  assert.equal(parts.list.length, 3);
  assert.notEqual(partAt(parts, 6, 6), partAt(parts, 26, 6));
  assert.equal(partAt(parts, 99, 6), -1);
  // a box round one star leaves the other, and the background, alone
  assert.deepEqual(partsIn(parts, 20, 0, 36, 16), [partAt(parts, 26, 6)]);
  // the background runs to the edges, where a box cannot start: most of it is enough
  assert.ok(partsIn(parts, 1, 1, 39, 19).includes(partAt(parts, 0, 0)));
  const out = withoutParts(px, parts, new Set([partAt(parts, 0, 0)]));
  assert.equal(alpha(out, 40, 0, 0), 0);
  assert.deepEqual([...out.slice((6 * 40 + 6) * 4, (6 * 40 + 6) * 4 + 4)], WHITE);
});

test('a soft edge keeps the colour of the side that stays, as see-through as it was mixed', () => {
  const px = paint(20, 10, (x) => (x < 9 ? BLUE : x > 9 ? WHITE : [128, 128, 208, 255])); // half and half at x = 9
  const parts = findParts(px, 20, 10);
  assert.equal(parts.list.length, 2);
  const at = (5 * 20 + 9) * 4;
  const noBlue = withoutParts(px, parts, new Set([partAt(parts, 0, 5)]));
  assert.deepEqual([...noBlue.slice(at, at + 3)], WHITE.slice(0, 3));
  assert.ok(Math.abs(noBlue[at + 3] - 128) < 4);
  const none = withoutParts(px, parts, new Set([0, 1]));
  assert.equal(none[at + 3], 0);
  assert.deepEqual(withoutParts(px, parts, new Set()), px);
});

test('clear stays clear, and a part fading to clear goes with its edge', () => {
  const px = paint(20, 20, (x, y) => (inBox(x, y, 5, 5, 15, 15) ? RED : inBox(x, y, 4, 4, 16, 16) ? [200, 0, 0, 90] : CLEAR));
  const parts = findParts(px, 20, 20);
  assert.equal(parts.list.length, 1);
  assert.equal(partAt(parts, 0, 0), -1);
  const out = withoutParts(px, parts, new Set([0]));
  for (let i = 3; i < out.length; i += 4) assert.equal(out[i], 0);
});

test('the pixel kept for a part finds the same part again', () => {
  const px = paint(40, 20, (x, y) => (inBox(x, y, 4, 4, 12, 12) ? RED : inBox(x, y, 24, 4, 32, 12) ? WHITE : BLUE));
  const parts = findParts(px, 40, 20);
  parts.list.forEach((p, i) => assert.equal(findParts(px, 40, 20).one[p.seed], i));
});
