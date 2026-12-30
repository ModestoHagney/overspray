import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanBorder, newBorder, borderColours, borderMasks, borderRoom, fillHoles, squareCorners } from '../js/border.js';
import { contours } from '../js/trace.js';

const W = 200, H = 160;
const art = (...rects) => { const a = new Float32Array(W * H); for (const [x, y, w, h, v = 1] of rects) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) a[j * W + i] = v; return a; };
const at = (m, x, y) => +m[y * W + x].toFixed(3);
const border = (o = {}, second) => cleanBorder({ ...newBorder(), on: true, ...o, ...(second ? { second: { on: true, ...second } } : {}) });

test('a border is as wide as it says, all round', () => {
  const [m, two] = borderMasks(art([80, 60, 40, 30]), W, H, border({ width: 10 }));
  assert.equal(two, null);
  assert.deepEqual([at(m, 70, 75), at(m, 69, 75), at(m, 129, 75), at(m, 130, 75), at(m, 100, 50), at(m, 100, 49)], [1, 0, 1, 0, 1, 0]);
  assert.equal(at(m, 71, 51), 0); // the corner is round
});

test('a soft edge of the artwork moves out as it is', () => {
  const [m] = borderMasks(art([80, 60, 40, 30], [79, 60, 1, 30, 0.5]), W, H, border({ width: 10 }));
  assert.deepEqual([at(m, 70, 75), at(m, 69, 75), at(m, 68, 75)], [1, 0.5, 0]);
});

test('gaps up to the size are filled, wider ones are not', () => {
  const a = art([40, 60, 40, 40], [100, 60, 40, 40]); // 20 apart
  const mid = (gap, fill = true) => at(borderMasks(a, W, H, border({ width: 2, gap, fill }))[0], 90, 80);
  assert.deepEqual([mid(24), mid(16), mid(24, false)], [1, 0, 0]);
});

test('what is shut in is filled, however wide', () => {
  const a = art([30, 30, 100, 10], [30, 110, 100, 10], [30, 30, 10, 90], [120, 30, 10, 90]);
  assert.equal(at(borderMasks(a, W, H, border({ width: 4, gap: 5 }))[0], 80, 75), 1);
  assert.equal(at(borderMasks(a, W, H, border({ width: 4, fill: false }))[0], 80, 75), 0);
});

test('the second border keeps its width beside the first and never fills a gap by itself', () => {
  const a = art([40, 60, 40, 40], [106, 60, 40, 40]); // 26 apart: two of 10 and 6 cannot lie side by side in it
  const [one, two] = borderMasks(a, W, H, border({ width: 10, gap: 4 }, { width: 6 }));
  for (let i = 0; i < one.length; i++) if (two[i] > 0.5 && one[i] < 0.5) { const x = i % W, y = i / W | 0; assert.ok(x < 40 || x > 145 || y < 60 || y > 99, `a lump at ${x}, ${y}`); }
  assert.deepEqual([at(one, 30, 80), at(two, 29, 80), at(two, 24, 80), at(two, 23, 80)], [1, 1, 1, 0]);
});

test('the soft outer edge stays when holes are filled', () => {
  const a = art([50, 50, 40, 40], [49, 50, 1, 40, 0.6], [60, 60, 10, 10, 0]);
  fillHoles(a, W, H);
  assert.deepEqual([at(a, 49, 70), at(a, 65, 65), at(a, 48, 70)], [0.6, 1, 0]);
});

test('a square corner followed between pixels is square again', () => {
  const q = contours(art([50, 50, 40, 30]), W, H).map(squareCorners);
  assert.equal(q.length, 1);
  assert.deepEqual(q[0].map((p) => `${Math.round(p.x * 10) / 10},${Math.round(p.y * 10) / 10}`).sort(), ['50,50', '50,80', '90,50', '90,80']);
});

test('sharp corners are handed on, with both widths measured from the artwork', () => {
  const asked = [];
  borderMasks(art([80, 60, 40, 30]), W, H, border({ width: 10, sharp: true }, { width: 4 }), 1, (loops, r) => { asked.push([loops.length, r]); return new Float32Array(W * H); });
  assert.deepEqual(asked, [[1, 10], [1, 14]]);
});

test('only what is there is kept, and only a border that is on has colours', () => {
  assert.equal(cleanBorder(null), null);
  assert.deepEqual(cleanBorder({ on: 1, width: 999, color: 'red', second: { width: -3 } }), { ...newBorder(), on: true, width: 60, second: { on: false, width: 1, color: '#000000' } });
  assert.deepEqual(borderColours({ clear: true, border: border({ color: '#FF0000' }, {}) }), ['#ff0000', '#000000']);
  assert.deepEqual(borderColours({ clear: true, border: newBorder() }), []);
  assert.deepEqual(borderColours({ border: border() }), []); // a car has none
  assert.ok(borderRoom(border({ width: 60, sharp: true })) > borderRoom(border({ width: 60 })));
});

test('filling gaps leaves no bump beside a corner', () => {
  const edge = (fill, y) => { const [m] = borderMasks(art([60, 60, 80, 40]), W, H, border({ width: 20, fill })); let s = 0; for (let x = 0; x < 100; x++) s += 1 - m[y * W + x]; return s; };
  for (let y = 50; y < 80; y++) assert.ok(Math.abs(edge(true, y) - edge(false, y)) < 0.05, `row ${y}`);
});

test('a bay the outer border closes off is backing, not a lump of the outer colour', () => {
  const a = art([30, 30, 130, 10], [30, 30, 10, 90], [150, 30, 10, 90], [40, 114, 42, 6], [108, 114, 42, 6]); // a box with a 26 wide way in
  const [one, two] = borderMasks(a, W, H, border({ width: 9, gap: 1 }, { width: 5 }));
  for (let y = 40; y < 114; y++) for (let x = 40; x < 150; x++) assert.ok(at(two, x, y) < 0.5 || at(one, x, y) > 0.5, `a lump at ${x}, ${y}`);
  assert.equal(at(one, 95, 80), 1);
});
