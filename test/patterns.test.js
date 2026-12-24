import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
const { cleanPattern, movedPattern, panelsUnder, lineUp, withPatternPanels, mirroredPattern, clearOf, placedTile, PATTERNS } = await import('../js/patterns.js');
const { createDoc, createFillLayer, serializeDoc, deserializeDoc } = await import('../js/engine.js');
const { withMirrors, withSeams } = await import('../js/mirror.js');
const { parseRegionMap, renameRegion, regionById } = await import('../js/regions.js');
const { existsSync } = await import('node:fs');

const box = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const region = (id, x, y, w, h, more) => ({ id, name: id, x, y, w, h, points: box(x, y, w, h), ...more });
// a and b meet along a's right edge and b's left one; b and c along b's bottom
// (200 long) and c's top; a and c share a short edge too, which would put c elsewhere
const map = () => parseRegionMap({
  format: 'overspray-regions/1', car: 'test',
  regions: [region('a', 0, 0, 200, 200), region('b', 600, 300, 200, 200), region('c', 1200, 900, 200, 200), region('d', 1700, 1700, 100, 100)],
  links: [
    { a: { region: 'a', from: { x: 200, y: 0 }, to: { x: 200, y: 200 } }, b: { region: 'b', from: { x: 600, y: 300 }, to: { x: 600, y: 500 } } },
    { a: { region: 'b', from: { x: 600, y: 500 }, to: { x: 800, y: 500 } }, b: { region: 'c', from: { x: 1200, y: 900 }, to: { x: 1400, y: 900 } } },
    { a: { region: 'a', from: { x: 0, y: 200 }, to: { x: 60, y: 200 } }, b: { region: 'c', from: { x: 1200, y: 900 }, to: { x: 1260, y: 900 } } },
  ],
});
const shape = (...boxes) => {
  const l = createFillLayer('#ff0000'); l.shape = 'path';
  l.pts = boxes.flatMap((b, i) => b.map((q, k) => (i && !k ? { ...q, m: true } : { ...q })));
  const xs = l.pts.map(q => q.x), ys = l.pts.map(q => q.y);
  l.rx = Math.min(...xs); l.ry = Math.min(...ys); l.rw = Math.max(...xs) - l.rx; l.rh = Math.max(...ys) - l.ry;
  return l;
};
const through = (m, x, y) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f });
const near = (p, q) => assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 1.5, `${JSON.stringify(p)} is not at ${JSON.stringify(q)}`);

test('every pattern in the list has its file', () => {
  for (const p of PATTERNS) assert.ok(existsSync(new URL('../patterns/' + p.file, import.meta.url)), p.file);
});

test('the pattern runs on over an edge, and on from there over the longest edge', () => {
  const on = lineUp(map(), ['a', 'b', 'c']);
  assert.deepEqual([...on.keys()], ['b', 'c']); // a has it as placed
  const one = on.get('b').parts;
  near(through(one[0].m, 200, 100), { x: 600, y: 400 });
  // c goes by b (200) and not by a (60): b's bottom left lies at 200, 200 beside a
  near(through(on.get('c').parts[0].m, 200, 200), { x: 1200, y: 900 });
});

test('a panel lines up only with the ones before it, and one with no edge is left as placed', () => {
  assert.deepEqual([...lineUp(map(), ['c', 'a', 'd']).keys()], ['a']);
  near(through(lineUp(map(), ['c', 'a']).get('a').parts[0].m, 1200, 900), { x: 0, y: 200 });
});

test('panels already there stay where they are when another is added', () => {
  const m = map();
  assert.deepEqual(lineUp(m, ['a', 'b']).get('b'), lineUp(m, ['a', 'b', 'c']).get('b'));
});

test('which panels a shape is on, in the order of its pieces', () => {
  assert.deepEqual(panelsUnder(map(), shape(box(600, 300, 200, 200), box(0, 0, 200, 200), box(1000, 100, 50, 50)).pts), ['b', 'a']);
  assert.deepEqual(panelsUnder(null, shape(box(0, 0, 9, 9)).pts), []);
});

test('the lining up is worked out once until the map changes, and is a number to JSON', () => {
  const doc = createDoc(); doc.regionMap = map();
  const l = shape(box(0, 0, 200, 200), box(600, 300, 200, 200));
  l.pattern = cleanPattern({ id: 'blobby', panels: ['a', 'b'] });
  doc.layers.push(l);
  const first = withPatternPanels(doc).layers[0].patternOn;
  assert.equal(withPatternPanels(doc).layers[0].patternOn, first);
  assert.ok(JSON.stringify(first).length < 10);
  doc.regionMap.links[0].b.to.y = 490;
  assert.notEqual(withPatternPanels(doc).layers[0].patternOn, first);
  assert.equal(l.patternOn, undefined);
});

test('a moved or turned shape takes its pattern along, no longer lined up', () => {
  const p = cleanPattern({ id: 'blobby', at: { x: 100, y: 50 }, dx: 10, turn: 170, panels: ['a', 'b'] });
  const q = movedPattern(p, (s) => ({ x: s.x + 5, y: s.y }), { turn: 20 });
  assert.deepEqual([q.at, q.dx, q.turn, q.panels], [{ x: 105, y: 50 }, 10, -170, []]);
  assert.deepEqual(p.panels, ['a', 'b']);
});

// where a spot of the tile lands
const spot = (p, u, v) => { const [a, b, c, d, e, f] = placedTile(p, 2, 100); return { x: a * u + c * v + e, y: b * u + d * v + f }; };
test('a flip and a mirror image put every spot of the pattern where the shape goes', () => {
  const p = cleanPattern({ id: 'blobby', at: { x: 100, y: 50 }, dx: 10, dy: -4, turn: 30 });
  const ways = {
    flip: (q) => ({ x: 900 - q.x, y: q.y }), flipV: (q) => ({ x: q.x, y: 900 - q.y }), rot180: (q) => ({ x: 900 - q.x, y: 700 - q.y }), same: (q) => ({ x: q.x + 9, y: q.y }),
  };
  for (const [kind, f] of Object.entries(ways)) near(spot(mirroredPattern(map(), p, f, kind, null), 20, 70), f(spot(p, 20, 70)));
  near(spot(movedPattern(p, ways.flip, { flipped: 'h' }), 20, 70), ways.flip(spot(p, 20, 70)));
  near(spot(movedPattern(p, ways.flipV, { flipped: 'v' }), 20, 70), ways.flipV(spot(p, 20, 70)));
  const over = (q) => ({ x: q.y, y: q.x }); // a centreline at 45°
  near(spot(mirroredPattern(map(), p, over, null, 45), 20, 70), over(spot(p, 20, 70)));
});

test('a mirrored panel filled from edge to edge is not patterned twice', () => {
  const doc = createDoc(); doc.regionMap = map();
  Object.assign(regionById(doc.regionMap, 'a'), { center: { a: { x: 0, y: 0 }, b: { x: 200, y: 0 } } });
  const l = shape(box(0, 0, 200, 200)); l.mirrored = true; l.pattern = cleanPattern({ id: 'blobby' });
  doc.layers.push(l);
  assert.equal(withSeams(withMirrors(doc)).layers.length, 1);
  l.pts = box(0, 0, 80, 200); l.rw = 80;
  assert.equal(withSeams(withMirrors(doc)).layers.length, 2);
  assert.equal(clearOf(box(0, 0, 10, 10), box(20, 0, 10, 10)).length, 4);
});

test('a pattern is saved and comes back, follows a renamed panel, and nonsense is left out', async () => {
  const doc = createDoc(); doc.regionMap = map();
  const l = shape(box(0, 0, 200, 200)); l.pattern = cleanPattern({ id: 'blobby', size: 40, turn: 15, reverse: true, at: { x: 7, y: 8 }, panels: ['a', 'b'] });
  doc.layers.push(l);
  renameRegion(doc.regionMap, regionById(doc.regionMap, 'b'), 'door', doc.layers);
  assert.deepEqual(l.pattern.panels, ['a', 'door']);
  const back = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(doc))));
  assert.deepEqual(back.layers[0].pattern, l.pattern);
  assert.deepEqual(back.missingPictures, ['Blobby pattern']); // no pictures under node
  assert.equal(cleanPattern({ size: 5 }), null);
  assert.deepEqual([cleanPattern({ id: 'x', size: 1e9 }).size, cleanPattern({ id: 'x', at: { x: 'a' } }).at.x], [200, 1024]);
});
