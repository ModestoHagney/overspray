import test from 'node:test';
import assert from 'node:assert/strict';

// engine.js makes scratch canvases as it loads: stub the page it touches
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
const { bendPixels, bentOutline, bendFor, mostBend, textPlan } = await import('../js/engine.js');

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

test('bentOutline: the lines shown while bending lie where the bent picture does', () => {
  for (const deg of [70, -70]) {
    const r = bendPixels(solid(200, 40), 200, 40, deg), { pts, arc } = bentOutline(200, 40, deg);
    assert.deepEqual(arc, r.arc);
    const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
    assert.ok(Math.abs(Math.max(...xs) * 2 - r.w) <= 1.5 && Math.abs(Math.min(...ys) * -2 - r.h) <= 1.5 && Math.abs(Math.max(...ys) * 2 - r.h) <= 1.5);
    const [a, b] = rows(r, r.w >> 1), mids = pts.filter(q => Math.abs(q.x) < 1e-9).map(q => q.y + r.h / 2).sort((p, q) => p - q);
    assert.ok(Math.abs(mids[0] - a) <= 1.5 && Math.abs(mids[1] - b - 1) <= 1.5);
  }
  assert.deepEqual(bentOutline(200, 40, 0).pts[0], { x: -100, y: -20 });
});

test('textPlan: whole lines when straight, letters along the arc when curved', () => {
  const ctx = { letterSpacing: '', measureText: (s) => ({ width: [...s].length * 50 }) }; // every letter 50 wide
  const straight = textPlan({ text: 'ABCDE', fontSize: 100, letterSpacing: 10 }, ctx);
  assert.deepEqual(straight.items.map(i => i.str), ['ABCDE']);
  assert.equal(straight.spacing, '10px');
  const up = textPlan({ text: 'ABCDE', fontSize: 100, letterSpacing: 10, curve: 90 }, ctx), [a, , c, , e] = up.items;
  assert.equal(up.spacing, '0px'); // the gaps are in the places
  assert.equal(up.items.length, 5);
  assert.ok(Math.abs(c.x - up.W / 2) < 1e-9 && Math.abs(c.turn) < 1e-9 && c.y < a.y); // the middle letter upright, and highest
  assert.ok(Math.abs(a.turn + e.turn) < 1e-9 && a.turn < 0 && Math.abs(a.y - e.y) < 1e-9);
  assert.ok(Math.abs(c.y - up.H / 2 - up.arc.mid) <= 0.5); // on the line the dot is measured from
  const down = textPlan({ text: 'ABCDE', fontSize: 100, curve: -90 }, ctx);
  assert.ok(down.items[2].y > down.items[0].y && down.items[0].turn > 0);
});
