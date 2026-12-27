import test from 'node:test';
import assert from 'node:assert/strict';

// pieces.js pulls in engine.js; stub the DOM it touches at import
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
const { placeOf, placeAt, laidOver, shifted, setPlace, dropPlace, partSets, partLayer, paintPart, unpaintPart, refillPart, partTexture, textPart, PARTS, isBoard, boardOf, stripsOf, withPieces, linesNear, snapTo } = await import('../js/pieces.js');
const { createDoc, createFillLayer, serializeDoc, deserializeDoc, isTape } = await import('../js/engine.js');
const { bounds, joined } = await import('../js/shapes.js');
const { finishList } = await import('../js/finish.js');
const { parseRegionMap, setMirror, placeMatrix, regionById, setGroup } = await import('../js/regions.js');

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
  assert.deepEqual(partSets(m).map(s => s.ids), [['other'], ['lidA', 'lidB']]);
  assert.deepEqual(partSets(null), []);
  for (const id of ['strip', 'lidA']) setGroup(m, regionById(m, id), 'Latches'); // a group is one tile, named for it; what is left of the pair is its own
  assert.deepEqual(partSets(m), [{ ids: ['lidA', 'strip'], name: 'Latches', placed: true }, { ids: ['other'], name: 'other', placed: true }, { ids: ['lidB'], name: regionById(m, 'lidB').name, placed: true }]);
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

test('a part is filled by an ordinary layer, over what it would match, and matches again without it', () => {
  const m = map();
  setPlace(m, at(m, 'lidA', 200, 100));
  const car = shape('#ff0000', 0, 0, 400, 400), doc = { ...createDoc(), regionMap: m, layers: [car] }, [set] = partSets(m);
  assert.equal(partLayer(doc, set.ids), null);
  const l = paintPart(doc, set, '#123456');
  assert.equal(partLayer(doc, set.ids), l);
  assert.equal(paintPart(doc, set, '#abcdef'), l); // the same layer, not another
  assert.deepEqual(doc.layers.map(x => x.color), [car.color, '#abcdef']);
  assert.deepEqual(withPieces(doc).layers.filter(x => x.onPiece).map(x => [x.id, x.clip.length]), [[l.id, 2]]);
  assert.ok(finishList(doc).some(f => f.colour === '#abcdef'));
  unpaintPart(doc, set);
  assert.deepEqual(doc.layers, [car]);
});

test('two parts filled as one layer: a new colour for one takes it out of there; a big layer over both is let be', () => {
  const m = map(), whole = shape('#0000ff', 0, 0, 2048, 2048), a = { ids: ['lidA'], name: 'A' }, b = { ids: ['other'], name: 'B' };
  const doc = { ...createDoc(), regionMap: m, layers: [whole] };
  const l = paintPart(doc, { ids: ['lidA', 'other'], name: 'A + B' }, '#111111');
  assert.equal(partLayer(doc, a.ids), l);
  const l2 = paintPart(doc, a, '#222222');
  assert.notEqual(l2, l);
  assert.equal(l.name, 'B');
  assert.equal(partLayer(doc, b.ids), l);
  assert.equal(l.rx > 1290, true); // only the one left
  unpaintPart(doc, a); unpaintPart(doc, b);
  assert.deepEqual(doc.layers, [whole]);
});

test('a group that changes keeps its layer, with its finish, and the layer keeps up', () => {
  const m = map(), doc = { ...createDoc(), regionMap: m, layers: [] }, was = { ids: ['lidA', 'other'], name: 'Bits' };
  const l = paintPart(doc, was, '#111111');
  l.material = 'chrome';
  refillPart(doc, was, { ids: ['lidA', 'lidB'], name: 'Lids' });
  assert.deepEqual(doc.layers, [l]);
  assert.equal(l.name, 'Lids');
  assert.deepEqual(['lidA', 'lidB', 'other'].map(id => !!partLayer(doc, [id])), [true, true, false]);
  assert.equal(l.material, 'chrome');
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
  const filled = { ...doc, layers: [] };
  paintPart(filled, { ids: ['lidA'], name: 'A' }, '#123456');
  assert.ok(partLayer(filled, ['strip'])); // filled with it
  m.links.push({ a: { region: 'strip', from: { x: 1000, y: 310 }, to: { x: 1100, y: 310 } }, b: { region: 'other', from: { x: 1300, y: 300 }, to: { x: 1400, y: 300 } } });
  assert.deepEqual(stripsOf(m, 'lidA'), []);
});

test('part colours are kept in one group, and look fitted: over the paint, under a logo on the part', () => {
  const m = map(), old = shape('#00ff00', 1320, 320, 20, 20), stripe = shape('#ff0000', 0, 0, 2048, 2048), doc = { ...createDoc(), regionMap: m, layers: [old] };
  setGroup(m, regionById(m, 'other'), 'Mirror');
  const [set] = partSets(m), l = paintPart(doc, set, '#111111');
  doc.layers.push(stripe);
  assert.deepEqual([l.groupId, doc.groups.map(g => g.id)], [PARTS, [PARTS]]);
  assert.deepEqual(withPieces(doc).layers.map(x => x.id), [stripe.id, l.id, old.id]);
  l.paintOver = true;
  assert.deepEqual(withPieces(doc).layers.map(x => x.id), [old.id, l.id, stripe.id]);
});

test('paint goes over a placed part: what is on the car after its colour is copied onto it', () => {
  const m = map();
  setPlace(m, at(m, 'other', 200, 100));
  const before = shape('#00ff00', 0, 0, 400, 400), after = shape('#ff0000', 150, 0, 100, 400), doc = { ...createDoc(), regionMap: m, layers: [before] };
  const l = paintPart(doc, partSets(m)[0], '#111111');
  doc.layers.push(after);
  const top = () => withPieces(doc).layers.at(-1);
  assert.deepEqual([top().id, top().after], [l.id, undefined]);
  l.paintOver = true;
  assert.deepEqual([[...top().after.ids], top().after.copies.map(c => c.of)], [[after.id], ['other']]);
});

test('carbon on a part is an area over what is there, painted last, and it needs no colour', async () => {
  const m = map(), doc = { ...createDoc(), regionMap: m, layers: [] };
  setGroup(m, regionById(m, 'other'), 'Mirror');
  const [set] = partSets(m), l = textPart(doc, set, { material: 'carbon', matParams: { show: 40 } });
  doc.layers.push(shape('#ff0000', 0, 0, 2048, 2048));
  assert.deepEqual([l.specOnly, l.under, partLayer(doc, set.ids), partTexture(doc, set.ids)], [true, true, null, l]);
  assert.equal(withPieces(doc).layers.at(-1).id, l.id);
  const back = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(doc))));
  assert.equal(back.layers.find(x => x.id === l.id).under, true);
  refillPart(doc, set, { ids: ['other', 'lidA'], name: 'Bits' });
  assert.ok(partTexture(doc, ['lidA']) === l && l.name === 'Bits');
  textPart(doc, set, null);
  assert.equal(partTexture(doc, set.ids), null);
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

test('what is on the pitboard is known by its board, and still is after a save', async () => {
  const doc = createDoc(), points = box(0, 0, 100, 50), area = (name, x) => ({ name, x, y: 0, w: 100, h: 50, points, color: '#ffffff', ref: null });
  doc.swatches = [area('Pitboard', 0), area('Name plate 1', 200), area('Headlight 1', 400), { name: 'Pit box', x: 0, y: 100, w: 9, h: 9, color: '#112233', ref: null }];
  assert.deepEqual(doc.swatches.map(isBoard), [true, true, false, false], 'nothing goes on headlight tape or a colour square');
  doc.layers = [{ ...shape('#ff0000', 0, 0, 10, 10), board: 'Name plate 1' }, shape('#00ff00', 0, 0, 10, 10), { ...shape('#0000ff', 0, 0, 10, 10), board: 'Headlight 1' }];
  const back = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(doc))));
  assert.deepEqual(back.layers.map(l => (boardOf(back, l) || {}).name), ['Name plate 1', undefined, undefined]);
  back.swatches = back.swatches.filter(s => s.name !== 'Name plate 1'); // another template, without it
  assert.equal(boardOf(back, back.layers[0]), null, 'then it is a layer like any other');
});

test('hood pin tape: known by its name, and a strip left clear is saved with the livery', async () => {
  const sq = (name) => ({ name, x: 10, y: 10, w: 6, h: 22, color: '#ff0000' });
  assert.deepEqual(['Hoodpin Tape 1', 'Tape 4', 'Rollbar', 'Tapered trim'].map((n) => isTape(sq(n))), [true, true, false, false]);
  assert.equal(isTape({ ...sq('X tape'), points: box(0, 0, 9, 9) }), false); // an area, not a square
  const doc = createDoc();
  doc.swatches = [{ ...sq('Tape 1'), clear: true }, sq('Tape 2'), { ...sq('Rollbar'), clear: true }];
  const back = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(doc))));
  assert.deepEqual(back.swatches.map((p) => !!p.clear), [true, false, false]);
});
