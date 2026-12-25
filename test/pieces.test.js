import test from 'node:test';
import assert from 'node:assert/strict';

// pieces.js pulls in engine.js; stub the DOM it touches at import
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
const { placeOf, placeAt, laidOver, shifted, setPlace, dropPlace, placedSets, stripsOf, withPieces, linesNear, snapTo } = await import('../js/pieces.js');
const { createDoc, createFillLayer, serializeDoc, deserializeDoc } = await import('../js/engine.js');
const { bounds, joined } = await import('../js/shapes.js');
const { finishList } = await import('../js/finish.js');
const { parseRegionMap, setMirror, placeMatrix, renameRegion, regionById } = await import('../js/regions.js');

const box = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const part = (id, x, y, w, h, points = box(x, y, w, h)) => ({ id, name: id, x, y, w, h, points });
// lopsided lids, so their mirror kind is not in doubt: b is a's, turned over top to bottom
const lidA = [{ x: 1000, y: 0 }, { x: 1100, y: 0 }, { x: 1100, y: 40 }, { x: 1020, y: 40 }];
const lidB = [{ x: 1000, y: 140 }, { x: 1100, y: 140 }, { x: 1100, y: 100 }, { x: 1020, y: 100 }];
function map({ over = lidB } = {}) {
  const m = parseRegionMap({ format: 'overspray-regions/1', car: 'test', regions: [
    { ...part('bonnet', 0, 0, 400, 400), center: { a: { x: 0, y: 0 }, b: { x: 0, y: 400 } } },
    part('lidA', 1000, 0, 100, 40, lidA), part('lidB', 1000, 100, 100, 40, over), part('strip', 1000, 300, 100, 10), part('other', 1300, 300, 100, 100),
  ] });
  setMirror(m, regionById(m, 'lidA'), 'lidB');
  return m;
}
const near = (p, q, by = 0.05) => assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < by, `${JSON.stringify(p)} is not ${JSON.stringify(q)}`);
const put = (m, q) => ({ x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f });
const at = (m, id, x, y) => placeAt(regionById(m, id), regionById(m, 'bonnet'), x, y);
const shape = (color, x, y, w, h) => Object.assign(createFillLayer(color), { rx: x, ry: y, rw: w, rh: h });

test('a piece goes down with its middle where it was clicked, at its own size', () => {
  const m = map(), over = laidOver(m, at(m, 'lidA', 200, 100));
  near(over.mid, { x: 200, y: 100 });
  near(over.pts[0], { x: 150, y: 80 });
});

test('shifted moves, turns and sizes the copy about its middle', () => {
  const m = map(), place = at(m, 'lidA', 200, 100);
  place.at = shifted(place.at, { x: 200, y: 100 }, { dx: 10, dy: 5, turn: Math.PI / 2, size: 0.5 });
  const over = laidOver(m, place);
  near(over.mid, { x: 210, y: 105 });
  near(over.pts[0], { x: 220, y: 80 }); // was 50 left and 20 up
});

test('the twin is placed at the mirrored spot across the centreline, showing the mirrored part', () => {
  const m = map(), place = at(m, 'lidA', 200, 100), twin = setPlace(m, place);
  assert.equal(twin.piece.region, 'lidB');
  const a = laidOver(m, place), b = laidOver(m, twin);
  a.pts.forEach((p, i) => near(b.pts[i], { x: p.x, y: 400 - p.y }));
  setPlace(m, at(m, 'lidA', 300, 100)); // placed again: moved, not added
  assert.equal(m.places.length, 2);
  assert.equal(dropPlace(m, 'lidB'), 2);
});

test('twins that lie the same way on the sheet: one is turned over, and that is kept with the map', () => {
  const same = lidA.map(p => ({ x: p.x, y: p.y + 100 })), m = map({ over: same });
  regionById(m, 'lidA').mirrorKind = regionById(m, 'lidB').mirrorKind = 'same';
  const twin = setPlace(m, at(m, 'lidA', 200, 100));
  assert.equal(twin.flip, true);
  const kept = placeOf(parseRegionMap(JSON.parse(JSON.stringify(m))), 'lidB');
  assert.equal(kept.flip, true);
  near(laidOver(m, kept).pts[0], { x: 150, y: 320 }); // the mirror of lidA's first corner at (150, 80)
});

test('a pair is one tile, and a placed twin is not listed again', () => {
  const m = map();
  setPlace(m, at(m, 'other', 100, 200)); setPlace(m, at(m, 'lidA', 200, 100));
  assert.deepEqual(placedSets(m).map(s => s.ids), [['other'], ['lidA', 'lidB']]);
  assert.deepEqual(placedSets(null), []);
});

test('a piece that matches is copied from its spot; no places, no change', () => {
  const m = map(), doc = { ...createDoc(), regionMap: m, layers: [shape('#ff0000', 0, 0, 400, 400)] };
  assert.equal(withPieces(doc), doc);
  const place = at(m, 'lidA', 200, 100);
  setPlace(m, place);
  const out = withPieces(doc);
  assert.equal(out.copies.length, 2);
  near(put(out.copies[0].m, { x: 200, y: 100 }), { x: 1050, y: 20 });
  assert.deepEqual(out.copies[0].m, placeMatrix(place));
  assert.equal(out.layers.length, 1);
});

test('a colour of its own goes over the car and under what is put on the piece', () => {
  const m = map();
  setPlace(m, at(m, 'lidA', 200, 100));
  const logo = shape('#00ff00', 1040, 10, 20, 10), whole = shape('#0000ff', 0, 0, 2048, 60); // its middle is on lidA
  whole.rx = 26; // 26 to 2074
  const doc = { ...createDoc(), regionMap: m, layers: [logo, whole], pieces: { lidA: '#123456', lidB: '#123456' } };
  const out = withPieces(doc);
  assert.equal(out.copies.length, 0);
  assert.deepEqual(out.layers.map(l => l.id), [whole.id, 'piece~lidA', 'piece~lidB', logo.id]);
  assert.equal(out.layers[1].color, '#123456');
  assert.deepEqual(out.layers.map(l => !!l.onPiece), [false, false, false, true]);
  assert.equal(logo.onPiece, undefined); // the livery's own layer is left alone
});

test('a piece\'s own colour takes the finish that colour has', () => {
  const m = map();
  setPlace(m, at(m, 'lidA', 200, 100));
  const doc = { ...createDoc(), regionMap: m, pieces: { lidA: '#123456' }, finishRules: [{ color: '#123456', material: 'chrome' }] };
  assert.equal(withPieces(doc).layers[0].material, 'chrome');
  assert.ok(finishList(doc).some(f => f.colour === '#123456'));
});

test('what is put on a matching piece stays over the copy', () => {
  const m = map();
  setPlace(m, at(m, 'lidA', 200, 100));
  const logo = shape('#00ff00', 1040, 10, 20, 10), car = shape('#ff0000', 0, 0, 400, 400);
  const out = withPieces({ ...createDoc(), regionMap: m, layers: [logo, car] });
  assert.deepEqual(out.layers.map(l => [l.id, !!l.onPiece]), [[car.id, false], [logo.id, true]]);
});

test('a strip linked only to a placed piece goes with it; one linked elsewhere too does not', () => {
  const m = map();
  m.links = [{ a: { region: 'lidA', from: { x: 1020, y: 40 }, to: { x: 1100, y: 40 } }, b: { region: 'strip', from: { x: 1020, y: 300 }, to: { x: 1100, y: 300 } } }];
  setPlace(m, at(m, 'lidA', 200, 100));
  assert.deepEqual(stripsOf(m, 'lidA').map(r => r.id), ['strip']);
  const doc = { ...createDoc(), regionMap: m };
  const copies = withPieces(doc).copies;
  assert.ok(copies.length > 2); // the strip's, besides the pair's
  assert.ok(copies.slice(1).some(c => c.clip[0].every(p => p.y > 290 && p.y < 320)));
  assert.ok(withPieces({ ...doc, pieces: { lidA: '#123456' } }).layers.some(l => l.id === 'piece~strip'));
  m.links.push({ a: { region: 'strip', from: { x: 1000, y: 310 }, to: { x: 1100, y: 310 } }, b: { region: 'other', from: { x: 1300, y: 300 }, to: { x: 1400, y: 300 } } });
  assert.deepEqual(stripsOf(m, 'lidA'), []);
});

test('a piece\'s colour is saved with the livery, and follows it when the panel is renamed', async () => {
  const doc = createDoc();
  assert.equal(serializeDoc(doc).pieces, undefined);
  doc.regionMap = map(); doc.pieces = { lidA: '#123456', bad: 'red' };
  const back = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(doc))));
  assert.deepEqual(back.pieces, { lidA: '#123456' });
  const r = regionById(back.regionMap, 'lidA');
  renameRegion(back.regionMap, r, 'Tow cover', back.layers, back.pieces);
  assert.deepEqual(back.pieces, { [r.id]: '#123456' });
});

test('snap lays the outline on the drawn one from a rough start, and says when there is none', () => {
  const w = 300, h = 200, gray = new Uint8Array(w * h).fill(255);
  // an oval drawn at (150, 100), 60 by 30, turned 0.2
  for (let i = 0; i < 4000; i++) { const t = i / 4000 * Math.PI * 2, x = 60 * Math.cos(t), y = 30 * Math.sin(t); gray[Math.round(100 + x * Math.sin(0.2) + y * Math.cos(0.2)) * w + Math.round(150 + x * Math.cos(0.2) - y * Math.sin(0.2))] = 0; }
  const mid = { x: 508, y: 393 }; // the window's corner is at (350, 300), so the oval is at (500, 400)
  const pts = Array.from({ length: 40 }, (_, i) => ({ x: mid.x + 54 * Math.cos(i / 40 * Math.PI * 2), y: mid.y + 27 * Math.sin(i / 40 * Math.PI * 2) }));
  const to = snapTo(linesNear(gray, w, h, 350, 300), pts, mid);
  assert.ok(to && to.off < 1);
  assert.ok(Math.abs(to.dx + 8) < 1 && Math.abs(to.dy - 7) < 1 && Math.abs(to.turn - 0.2) < 0.03 && Math.abs(to.size - 60 / 54) < 0.03, JSON.stringify(to));
  assert.equal(snapTo(linesNear(new Uint8Array(w * h).fill(255), w, h, 350, 300), pts, mid), null);
});

test('several panels filled as one layer: the part on a placed piece goes over it, trimmed to it', () => {
  const m = map();
  setPlace(m, at(m, 'lidA', 200, 100));
  const lid = regionById(m, 'lidA'), box = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  const both = shape('#00ff00', 0, 0, 10, 10);
  both.shape = 'path';
  both.pts = joined([box(0, 1000, 300, 300), box(lid.x, lid.y, lid.w, lid.h)]);
  const { x, y, w, h } = bounds(both.pts);
  Object.assign(both, { rx: x, ry: y, rw: w, rh: h });
  const out = withPieces({ ...createDoc(), regionMap: m, layers: [both] });
  assert.deepEqual(out.layers.map(l => [l.id, !!l.onPiece, (l.clip || []).length]), [[both.id, false, 0], [both.id, true, 1]]);
});
