import test from 'node:test';
import assert from 'node:assert/strict';

// engine.js makes scratch canvases as it loads: stub the page it touches
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
const { bendPixels, bendFor, mostBend, arcWidth } = await import('../js/engine.js');

// a w × h picture of one solid colour
const solid = (w, h) => { const px = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < px.length; i += 4) px.set([200, 40, 10, 255], i); return px; };
// the rows a column of the result is painted on: [first, last]
const rows = (r, x) => { const on = []; for (let y = 0; y < r.h; y++) if (r.data[(y * r.w + x) * 4 + 3] > 127) on.push(y); return [on[0], on.at(-1)]; };

test('bendPixels: above 0 the middle stands higher than the ends, below 0 lower', () => {
  const up = bendPixels(solid(200, 40), 200, 40, 90), down = bendPixels(solid(200, 40), 200, 40, -90);
  const c = up.w >> 1;
  assert.ok(rows(up, c)[0] <= 1 && rows(up, 8)[0] > 20);
  assert.ok(rows(down, c)[1] >= down.h - 2 && rows(down, 8)[1] < down.h - 20);
  assert.ok(up.arc.mid < up.arc.end && down.arc.mid > down.arc.end);
});

test('bendPixels: the middle keeps its height, and colour does not bleed at the edges', () => {
  const r = bendPixels(solid(200, 40), 200, 40, 60), [a, b] = rows(r, r.w >> 1);
  assert.ok(Math.abs(b - a + 1 - 40) <= 1);
  assert.ok(Math.abs(r.arc.foot - (b + 1 - r.h / 2)) <= 1.5); // the dot sits at the foot of its middle
  for (let i = 0; i < r.data.length; i += 4) if (r.data[i + 3] > 8) assert.ok(Math.abs(r.data[i] - 200) <= 1);
});

test('bendPixels: made small, it is the same bend on fewer pixels', () => {
  const full = bendPixels(solid(200, 40), 200, 40, 90), half = bendPixels(solid(200, 40), 200, 40, 90, 0.5);
  assert.ok(Math.abs(half.w * 2 - full.w) <= 2 && Math.abs(half.h * 2 - full.h) <= 2);
  assert.deepEqual(half.arc, full.arc);
});

test('bendFor: gives back the degrees that make a bow, and stops at the most', () => {
  for (const deg of [-150, -30, 12, 90, 170]) {
    const { arc } = bendPixels(solid(100, 4), 100, 4, deg);
    assert.equal(bendFor(100, arc.end - arc.mid), deg);
  }
  assert.equal(bendFor(100, 500), 180);
  assert.equal(bendFor(100, -500, 60), -60);
  assert.equal(bendFor(100, 0), 0);
});

test('mostBend: a wide picture bends all the way, a tall one stops before its inside closes up', () => {
  assert.equal(mostBend(400, 50), 180);
  for (const [w, h] of [[100, 100], [50, 200]]) { const m = mostBend(w, h); assert.ok(m > 0 && w / (m * Math.PI / 180) > h / 2); }
});

test('arcWidth: the box round bent text is as wide as its letters, not a letter more each side', () => {
  const widths = Array(9).fill(100), size = 160, wide = (deg) => arcWidth(widths, 0, 900 / (deg * Math.PI / 180), size);
  assert.ok(Math.abs(wide(0.01) - 900) < 1); // hardly bent: the straight line's width
  for (const deg of [30, 60, 120]) {
    const chord = 2 * 900 / (deg * Math.PI / 180) * Math.sin(deg * Math.PI / 360);
    assert.ok(wide(deg) >= chord && wide(deg) < chord + size * 1.2, `${deg}: ${wide(deg)}`);
  }
  assert.equal(arcWidth([], 0, 100, size), 0);
  assert.ok(arcWidth([300, 50, 50], 0, 200, size) >= arcWidth([50, 50, 50], 0, 200, size)); // even about the middle, however uneven the letters
});
