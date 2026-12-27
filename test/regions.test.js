import test from 'node:test';
import assert from 'node:assert/strict';
import { REGIONS_FORMAT, MAP_LIMITS, mapFit, createRegionMap, parseRegionMap, regionById, regionAt, uniqueRegionId, detectPieces, piecesRegionMap, simplifyOutline, renameRegion, labelPoint, pointInPolygon, snapToOutline, slideAlong, edgeSpan, matchPoint, linkPoints, linkLength, linkDir, twinLink, twinOf, otherSide, setApart, recentre, syncTwin, addTwins, nearestIsStretch, setMirrorKind, seamField, carriedOnto, centerLine, mirrorAcross, setMirror, trimShape, growOutline, guessMirrorKind, regionOutline, suggestPairs, edgeAt, edgeSide, edgeLink, swapLinkEnds, linkMids, midsFit, addMid, moveMid, removeMid, slideSide, shiftMid, centreSpot, linkParts, setGroup, groupOf, groupNames, inGroup, editGroup, togglePick } from '../js/regions.js';

// Two doors, each the other's twin. Fields in `extra` replace the map's own.
const rawMap = (extra = {}) => ({
  format: REGIONS_FORMAT, car: 'test car',
  regions: [
    { id: 'door_l', name: 'Left Door', x: 100, y: 200, w: 300, h: 150, mirror: 'door_r' },
    { id: 'door_r', name: 'Right Door', x: 900, y: 200, w: 300, h: 150, mirror: 'door_l' },
  ],
  ...extra,
});
const box = (id, x = 0, y = 0, w = 1, h = 1, more = {}) => ({ id, x, y, w, h, ...more });
const withRegions = (...regions) => parseRegionMap(rawMap({ regions }));

// ---------------------------------------------------------------- reading a map

test('a good map comes back with its boxes, twins and car', () => {
  const map = parseRegionMap(rawMap());
  assert.equal(map.format, REGIONS_FORMAT);
  assert.equal(map.car, 'test car');
  assert.deepEqual(map.regions.map(r => [r.id, r.mirror]), [['door_l', 'door_r'], ['door_r', 'door_l']]);
  assert.deepEqual(map.regions[0], { id: 'door_l', name: 'left_door', x: 100, y: 200, w: 300, h: 150, mirror: 'door_r' });
});

test('a region with no name, or an empty one, is named after its id', () => {
  const [a, b] = withRegions(box('hood', 0, 0, 10, 10), box('roof', 20, 0, 10, 10, { name: '' })).regions;
  assert.equal(a.name, 'hood');
  assert.equal(b.name, 'roof');
});

test('fields the map format does not know are dropped', () => {
  const [r] = withRegions(box('hood', 0, 0, 10, 10, { color: 'red', locked: true })).regions;
  assert.deepEqual(Object.keys(r).sort(), ['h', 'id', 'name', 'w', 'x', 'y']);
});

test('a missing, empty or non-text car reads as "unknown car"', () => {
  const { car, ...noCar } = rawMap();
  for (const m of [noCar, rawMap({ car: '' }), rawMap({ car: 42 })]) assert.equal(parseRegionMap(m).car, 'unknown car');
});

test('broken maps are refused with a message saying what is wrong', () => {
  const refuses = (data, msg) => assert.throws(() => parseRegionMap(data), msg);
  for (const v of [null, 'nope', 7]) refuses(v, /not a region map object/);
  refuses(rawMap({ format: 'overspray-regions/2' }), /unknown format "overspray-regions\/2"/);
  refuses({ regions: [] }, /unknown format/);
  refuses({ format: REGIONS_FORMAT, car: 'c' }, /missing "regions" array/);
  refuses({ format: REGIONS_FORMAT, regions: {} }, /missing "regions" array/);
  refuses(rawMap({ regions: [{ x: 0, y: 0, w: 1, h: 1 }] }), /region 0 has no id/);
  refuses(rawMap({ regions: [box('')] }), /region 0 has no id/);
  refuses(rawMap({ regions: [null] }), /region 0 is not an object/);
  refuses(rawMap({ regions: [box('a'), box('a', 5, 5)] }), /duplicate region id "a"/);
  refuses(rawMap({ regions: [box('r', 0, 0, 0, 1)] }), /non-positive size/);
  refuses(rawMap({ regions: [box('r', 0, 0, 1, -3)] }), /non-positive size/);
  refuses(rawMap({ regions: [box('a', 0, 0, 1, 1, { mirror: 'ghost' })] }), /region "a" mirrors unknown id "ghost"/);
});

test('each box number must be a real number', () => {
  for (const k of ['x', 'y', 'w', 'h']) {
    for (const bad of [undefined, '12', -Infinity, NaN]) {
      assert.throws(() => withRegions(box('r', 0, 0, 1, 1, { [k]: bad })), new RegExp(`region "r" has a bad "${k}"`));
    }
  }
});

test('a new map is empty and names its car', () => {
  assert.deepEqual(createRegionMap('mx5'), { format: REGIONS_FORMAT, car: 'mx5', regions: [] });
  assert.equal(createRegionMap().car, 'unknown car');
});

// ---------------------------------------------------------------- finding regions

test('regionAt gives the door under a point, null between and around them', () => {
  const map = parseRegionMap(rawMap());
  assert.equal(regionAt(map, 150, 250).id, 'door_l');
  assert.equal(regionAt(map, 950, 250).id, 'door_r');
  assert.equal(regionAt(map, 500, 250), null);
  assert.equal(regionAt(map, 50, 50), null);
});

test('regionAt: where boxes overlap, the later one is on top', () => {
  const map = withRegions(box('under', 0, 0, 100, 100), box('over', 50, 50, 100, 100));
  assert.equal(regionAt(map, 75, 75).id, 'over');
  assert.equal(regionAt(map, 25, 25).id, 'under');
});

test('regionAt counts a box edge as inside', () => {
  const map = withRegions(box('r', 5, 15, 20, 10));
  assert.equal(regionAt(map, 5, 15)?.id, 'r');
  assert.equal(regionAt(map, 25, 25)?.id, 'r');
  assert.equal(regionAt(map, 4.99, 15), null);
  assert.equal(regionAt(map, 25, 25.01), null);
});

test('regionById finds a region by id, null for an id not there', () => {
  const map = parseRegionMap(rawMap());
  assert.equal(regionById(map, 'door_r').name, 'right_door');
  assert.equal(regionById(map, 'nope'), null);
});

// ---------------------------------------------------------------- ids

test('uniqueRegionId turns a name into lowercase words joined by _', () => {
  const id = (name) => uniqueRegionId(name, createRegionMap('c'));
  assert.equal(id('Front Bumper'), 'front_bumper');
  assert.equal(id(' --Side Pod (L)!'), 'side_pod_l');
  assert.equal(id('Wing #2/top'), 'wing_2_top');
});

test('uniqueRegionId adds the next free number when the id is taken', () => {
  assert.equal(uniqueRegionId('Hood', withRegions(box('hood'), box('hood_2', 5, 5))), 'hood_3');
  assert.equal(uniqueRegionId('Hood', withRegions(box('hood'), box('hood_3', 5, 5))), 'hood_2');
});

test('uniqueRegionId uses "region" when nothing is left of the name', () => {
  assert.equal(uniqueRegionId('', createRegionMap('c')), 'region');
  assert.equal(uniqueRegionId('!!!', createRegionMap('c')), 'region');
  assert.equal(uniqueRegionId('***', withRegions(box('region'))), 'region_2');
});

// ---------------------------------------------------------------- outlined regions

// An L: the full 100x100 box minus its top-right quarter.
const L_SHAPE = [
  { x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 50 }, { x: 100, y: 100 }, { x: 0, y: 100 },
];

test('parseRegionMap keeps a valid outline and rejects a bad one', () => {
  const ok = parseRegionMap(rawMap({ regions: [{ id: 'l', x: 0, y: 0, w: 100, h: 100, points: L_SHAPE }] }));
  assert.deepEqual(ok.regions[0].points, L_SHAPE);
  assert.notEqual(ok.regions[0].points, L_SHAPE); // copied, not shared
  for (const points of [[], L_SHAPE.slice(0, 2), [{ x: 0, y: 0 }, { x: 1 }, { x: 2, y: 2 }], 'nope']) {
    assert.throws(
      () => parseRegionMap(rawMap({ regions: [{ id: 'l', x: 0, y: 0, w: 100, h: 100, points }] })),
      /bad "points"/,
    );
  }
});

test('regionAt follows the outline, not the bounding box', () => {
  const map = parseRegionMap(rawMap({
    regions: [
      { id: 'under', x: 0, y: 0, w: 100, h: 100 },
      { id: 'l', x: 0, y: 0, w: 100, h: 100, points: L_SHAPE },
    ] }));
  assert.equal(regionAt(map, 25, 25).id, 'l');
  assert.equal(regionAt(map, 75, 75).id, 'l');
  assert.equal(regionAt(map, 75, 25).id, 'under'); // inside l's box, outside its shape
});

// ---------------------------------------------------------------- detectPieces

// Draw the outline of a w×h box plus a grid line every `step` px, the way a
// wireframe draws one piece as a mesh.
function drawMesh(mask, W, x0, y0, w, h, step) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const edge = x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1;
      if (edge || (x - x0) % step === 0 || (y - y0) % step === 0) mask[y * W + x] = 1;
    }
  }
}

test('detectPieces finds one outline per separate mesh, largest first', () => {
  const W = 200, H = 120;
  const mask = new Uint8Array(W * H);
  drawMesh(mask, W, 10, 10, 41, 31, 10);   // small piece
  drawMesh(mask, W, 80, 20, 101, 81, 20);  // large piece
  mask[5 * W + 190] = 1;                   // a stray speck
  const pieces = detectPieces(mask, W, H);
  assert.equal(pieces.length, 2);
  const map = piecesRegionMap('test car', pieces);
  assert.deepEqual(map.regions.map(r => [r.id, r.name, r.x, r.y, r.w, r.h]), [
    ['piece_1', 'panel_1', 80, 20, 101, 81],
    ['piece_2', 'panel_2', 10, 10, 41, 31],
  ]);
  assert.equal(map.regions[0].points.length, 4); // a box simplifies to its corners
  parseRegionMap(map); // what detection produces must load as a map
});

test('detectPieces traces a diagonal line network and a concave shape', () => {
  const W = 60, H = 60;
  const mask = new Uint8Array(W * H);
  // an L drawn with 1px lines, including a diagonal that only touches corner to corner
  for (let i = 10; i <= 50; i++) { mask[10 * W + i] = 1; mask[i * W + 10] = 1; mask[50 * W + i] = 1; }
  for (let i = 10; i <= 30; i++) { mask[i * W + 50] = 1; mask[30 * W + (20 + i)] = 1; }
  for (let i = 30; i <= 50; i++) mask[i * W + 50] = 1;
  for (let i = 0; i <= 40; i++) mask[(10 + i) * W + (10 + i)] = 1; // diagonal
  const [outline] = detectPieces(mask, W, H, { minArea: 100 });
  const map = parseRegionMap(piecesRegionMap('test car', [outline]));
  assert.equal(regionAt(map, 30, 30).id, 'piece_1');
  assert.equal(regionAt(map, 5, 5), null);
});

test('simplifyOutline drops points on a straight run and keeps real corners', () => {
  const ring = [];
  for (let x = 0; x < 100; x += 5) ring.push({ x, y: 0 });
  for (let y = 0; y < 100; y += 5) ring.push({ x: 100, y });
  for (let x = 100; x > 0; x -= 5) ring.push({ x, y: 100 });
  for (let y = 100; y > 0; y -= 5) ring.push({ x: 0, y });
  assert.deepEqual(simplifyOutline(ring, 1), [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]);
});

// ---------------------------------------------------------------- renameRegion / labelPoint

test('renameRegion makes the id follow the name and repoints the mirror partner', () => {
  const map = parseRegionMap(rawMap());
  renameRegion(map, regionById(map, 'door_l'), 'Driver Door');
  assert.deepEqual(map.regions.map(r => [r.id, r.name, r.mirror]), [
    ['driver_door', 'driver_door', 'door_r'],
    ['door_r', 'right_door', 'driver_door'],
  ]);
  parseRegionMap(map); // still a valid map: no dangling mirror
});

test('renameRegion avoids another region\'s id but not its own', () => {
  const map = piecesRegionMap('test car', [L_SHAPE, L_SHAPE, L_SHAPE]);
  renameRegion(map, map.regions[0], 'Roof');
  renameRegion(map, map.regions[1], 'Roof');
  renameRegion(map, map.regions[0], 'Roof'); // renaming to its current name is a no-op
  assert.deepEqual(map.regions.map(r => r.id), ['roof', 'roof_2', 'piece_3']);
});

test('labelPoint lands inside the shape and keeps off regions drawn over it', () => {
  const [l] = parseRegionMap(rawMap({ regions: [{ id: 'l', x: 0, y: 0, w: 100, h: 100, points: L_SHAPE }] })).regions;
  const p = labelPoint(l);
  assert.ok(pointInPolygon(L_SHAPE, p.x, p.y));
  assert.ok(p.room > 15); // the widest part of the L, not a corner
  const over = { id: 'over', x: 0, y: 40, w: 100, h: 60 }; // covers the L's foot
  const q = labelPoint(l, [over]);
  assert.ok(q.y < 40 && pointInPolygon(L_SHAPE, q.x, q.y));
});

// ---------------------------------------------------------------- seam links

// Two 100px squares. Square A's right edge (top to bottom) meets square B's
// top edge (right to left) — as if B were turned a quarter and moved away.
function linkedMap() {
  return parseRegionMap(rawMap({
    regions: [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 500, y: 300, w: 100, h: 100 },
    ],
    links: [{
      a: { region: 'a', from: { x: 100, y: 0 }, to: { x: 100, y: 100 } },
      b: { region: 'b', from: { x: 600, y: 300 }, to: { x: 500, y: 300 } } }] }));
}

test('snapToOutline lands on the edge, and on a corner when one is close', () => {
  const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  const edge = snapToOutline(sq, 104, 40, 8);
  assert.deepEqual([edge.x, edge.y, edge.s], [100, 40, 140]);
  const corner = snapToOutline(sq, 97, 5, 8);
  assert.deepEqual([corner.x, corner.y, corner.s], [100, 0, 100]);
});

test('matchPoint carries a spot across a link to a turned, far-away region', () => {
  const map = linkedMap();
  const m = matchPoint(map, 102, 25, 5); // a quarter of the way down A's right edge
  assert.equal(m.side, 'a');
  assert.ok(Math.abs(m.t - 0.25) < 1e-9);
  assert.deepEqual(m.at, { x: 100, y: 25 });
  assert.deepEqual(m.partner, { x: 575, y: 300 }); // a quarter of the way along B's top edge, from the right
  const back = matchPoint(map, 575, 298, 5); // and the same link read from B's side
  assert.deepEqual(back.partner, { x: 100, y: 25 });
});

test('seamField follows a bent edge: every spot along one side lies on the matching spot of the other', () => {
  // A's right edge is straight; B's top edge has a kink, so a single straight line would drift in the middle
  const map = parseRegionMap(rawMap({
    regions: [
      { id: 'a', x: 0, y: 0, w: 100, h: 200 },
      { id: 'b', x: 500, y: 300, w: 200, h: 200, points: [{ x: 500, y: 300 }, { x: 600, y: 260 }, { x: 700, y: 300 }, { x: 700, y: 500 }, { x: 500, y: 500 }] },
    ],
    links: [{ a: { region: 'a', from: { x: 100, y: 0 }, to: { x: 100, y: 200 } }, b: { region: 'b', from: { x: 700, y: 300 }, to: { x: 500, y: 300 }, dir: -1 } }] }));
  const link = map.links[0], f = seamField(map, link, 'a');
  for (let k = 0; k <= 12; k++) {
    const p = f.back(linkPoints(map, link, 'b', k / 12, k / 12)[0]), q = linkPoints(map, link, 'a', k / 12, k / 12)[0];
    assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 4, `cut ${k}`); // the edge is followed in 16px steps, so a sharp kink is rounded a little
  }
  // inside B, below its kink, lies past A's edge; above the kink is not over the edge at all
  assert.ok(f.back({ x: 600, y: 300 }).x > 105);
  assert.ok(f.depth({ x: 600, y: 300 }) > 0 && f.depth({ x: 600, y: 240 }) < 0);
});

test('matchPoint ignores spots off the linked stretch or too far from it', () => {
  const map = linkedMap();
  assert.equal(matchPoint(map, 50, 0, 5), null);   // A's top edge is not linked
  assert.equal(matchPoint(map, 130, 50, 5), null); // too far from the edge
});

test('linkPoints follows the stretch end to end, on both sides', () => {
  const map = linkedMap();
  const a = linkPoints(map, map.links[0], 'a'), b = linkPoints(map, map.links[0], 'b');
  assert.deepEqual([a[0], a[a.length - 1]], [{ x: 100, y: 0 }, { x: 100, y: 100 }]);
  assert.deepEqual([b[0], b[b.length - 1]], [{ x: 600, y: 300 }, { x: 500, y: 300 }]);
  assert.equal(linkLength(map, map.links[0]), 100);
});

test('links survive parsing and follow a renamed region; bad links are rejected', () => {
  const map = linkedMap();
  renameRegion(map, regionById(map, 'b'), 'Rear Bumper');
  assert.equal(map.links[0].b.region, 'rear_bumper');
  assert.deepEqual(parseRegionMap(map).links, map.links);
  assert.throws(() => parseRegionMap({ ...map, links: [{ a: map.links[0].a, b: { ...map.links[0].b, region: 'nope' } }] }), /unknown region "nope"/);
  assert.throws(() => parseRegionMap({ ...map, links: [{ a: map.links[0].a }] }), /bad "b" end/);
  assert.equal(parseRegionMap(rawMap()).links, undefined); // maps without links stay as they were
});

test('a link side runs the shorter way by default, and keeps a stored dir past half the outline', () => {
  const map = linkedMap();
  const side = map.links[0].a; // A's right edge, top to bottom: the way the corners are listed
  assert.equal(linkDir(map, map.links[0], 'a'), 1);
  side.dir = 1;
  side.to = { x: 0, y: 50 }; // slide the end on round the bottom and half-way up the left edge
  assert.equal(linkLength(map, { a: side, b: side }), 250); // 100 right + 100 bottom + 50 left, not the 150 short way
  delete side.dir;
  assert.equal(linkLength(map, { a: side, b: side }), 150);
  side.dir = -1;
  assert.equal(parseRegionMap(map).links[0].a.dir, -1); // dir survives a save and load
});

test('twinLink links the matching edges on the other side of the car, and not twice', () => {
  const map = parseRegionMap(rawMap({
    regions: [
      { id: 'ld', x: 0, y: 0, w: 100, h: 100, mirror: 'rd', mirrorKind: 'flip' },
      { id: 'rd', x: 300, y: 0, w: 100, h: 100, mirror: 'ld', mirrorKind: 'flip' },
      { id: 'lq', x: 0, y: 200, w: 100, h: 100, mirror: 'rq', mirrorKind: 'flip' },
      { id: 'rq', x: 300, y: 200, w: 100, h: 100, mirror: 'lq', mirrorKind: 'flip' },
      { id: 'roof', x: 600, y: 0, w: 200, h: 100, center: { a: { x: 600, y: 0 }, b: { x: 800, y: 0 } } },
      { id: 'lone', x: 600, y: 300, w: 100, h: 100 },
    ],
    links: [{ a: { region: 'ld', from: { x: 0, y: 100 }, to: { x: 100, y: 100 } }, b: { region: 'lq', from: { x: 0, y: 200 }, to: { x: 100, y: 200 } } }] }));
  const t = twinLink(map, map.links[0]);
  assert.deepEqual([t.a.region, t.a.from, t.a.to], ['rd', { x: 400, y: 100 }, { x: 300, y: 100 }]);
  assert.deepEqual([t.b.region, t.b.from, t.b.to], ['rq', { x: 400, y: 200 }, { x: 300, y: 200 }]);
  // it runs along the bottom edge, not round the other three sides
  assert.equal(linkLength(map, t), 100);
  map.links.push(t);
  assert.equal(twinLink(map, map.links[0]), null); // already there
  assert.equal(twinLink(map, t), null);            // and linking the other side finds the first
  // each finds the other to be removed with it, even nudged a little
  t.a.from = { x: 392, y: 100 };
  assert.equal(twinOf(map, map.links[0]), t);
  assert.equal(twinOf(map, t), map.links[0]);
  // an end moved on one: syncTwin sets the twin to match again
  map.links[0].a.from = { x: 10, y: 100 };
  assert.equal(syncTwin(map, map.links[0], t), true);
  assert.deepEqual([t.a.region, t.a.from, t.a.to], ['rd', { x: 390, y: 100 }, { x: 300, y: 100 }]);
  assert.deepEqual(t.b.from, { x: 400, y: 200 });
  // a panel with only a centreline is carried across it: left half of the roof's front edge to the right half
  const roof = { a: { region: 'ld', from: { x: 100, y: 0 }, to: { x: 100, y: 50 } }, b: { region: 'roof', from: { x: 600, y: 100 }, to: { x: 650, y: 100 } } };
  const r = twinLink(map, roof);
  assert.deepEqual([r.b.region, r.b.from, r.b.to], ['roof', { x: 800, y: 100 }, { x: 750, y: 100 }]);
  assert.deepEqual([r.a.region, r.a.from, r.a.to], ['rd', { x: 300, y: 0 }, { x: 300, y: 50 }]);
  // a panel with neither has no other side
  assert.equal(twinLink(map, { a: roof.a, b: { region: 'lone', from: { x: 600, y: 300 }, to: { x: 700, y: 300 } } }), null);
});

test('addTwins gives links made before a pairing their twins, once', () => {
  const map = parseRegionMap(rawMap({
    regions: [
      { id: 'ld', x: 0, y: 0, w: 100, h: 100 }, { id: 'rd', x: 300, y: 0, w: 100, h: 100 },
      { id: 'lq', x: 0, y: 200, w: 100, h: 100, mirror: 'rq', mirrorKind: 'flip' },
      { id: 'rq', x: 300, y: 200, w: 100, h: 100, mirror: 'lq', mirrorKind: 'flip' },
    ],
    links: [{ a: { region: 'ld', from: { x: 0, y: 100 }, to: { x: 100, y: 100 } }, b: { region: 'lq', from: { x: 0, y: 200 }, to: { x: 100, y: 200 } } }] }));
  assert.equal(addTwins(map).length, 0); // the doors aren't paired yet: no other side
  setMirror(map, regionById(map, 'ld'), 'rd');
  assert.equal(addTwins(map).length, 1);
  assert.deepEqual([map.links[1].a.region, map.links[1].b.region], ['rd', 'rq']);
  assert.equal(addTwins(map).length, 0); // not twice
});

test('nearestIsStretch stops a band at a slit but not at a corner', () => {
  // a panel with a slit 10 px wide cut down from the top; the stretch is the slit's left wall
  const outline = [{ x: 0, y: 0 }, { x: 95, y: 0 }, { x: 95, y: 80 }, { x: 105, y: 80 }, { x: 105, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }];
  const wall = Array.from({ length: 27 }, (_, k) => ({ x: 95, y: k * 80 / 26 }));
  const mine = nearestIsStretch(outline, wall, 22);
  assert.equal(mine(85, 40), true);   // beside the wall, on its own side
  assert.equal(mine(110, 40), false); // across the slit
  assert.equal(mine(85, 95), true);   // below the slit's end: still a straight way inside
  // a corner: the top edge's band runs right into it
  const top = Array.from({ length: 32 }, (_, k) => ({ x: k * 95 / 31, y: 0 }));
  assert.equal(nearestIsStretch(outline, top, 22)(3, 10), true);
});

test('nearestIsStretch gives what a plain scan of every segment gives', () => {
  // the slow way it used to be done, for comparing
  const plain = (outline, stretch, x, y) => {
    let best = null, bd = Infinity;
    for (let k = 1; k < stretch.length; k++) {
      const a = stretch[k - 1], b = stretch[k], dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
      const q = { x: a.x + t * dx, y: a.y + t * dy }, d = Math.hypot(q.x - x, q.y - y);
      if (d < bd) { bd = d; best = q; }
    }
    if (!best || bd < 0.5) return true;
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const p = { x, y }, q = { x: best.x + (x - best.x) * 0.5 / bd, y: best.y + (y - best.y) * 0.5 / bd };
    const xs = stretch.map(q => q.x), ys = stretch.map(q => q.y), r = 22; // only outline near the stretch, as before
    return !outline.some((b, i) => {
      const a = outline[(i || outline.length) - 1];
      if (Math.max(a.x, b.x) < Math.min(...xs) - r || Math.min(a.x, b.x) > Math.max(...xs) + r || Math.max(a.y, b.y) < Math.min(...ys) - r || Math.min(a.y, b.y) > Math.max(...ys) + r) return false;
      return cross(p, q, a) * cross(p, q, b) < 0 && cross(a, b, p) * cross(a, b, q) < 0;
    });
  };
  // a zigzag panel, the stretch its jagged top, and spots near and far
  const outline = [{ x: 0, y: 100 }, ...Array.from({ length: 9 }, (_, k) => ({ x: k * 25, y: k % 2 ? 40 : 0 })), { x: 200, y: 100 }];
  const top = [];
  for (let k = 1; k < 9; k++) for (let s = 0; s < 8; s++) { const a = outline[k], b = outline[k + 1]; top.push({ x: a.x + (b.x - a.x) * s / 8, y: a.y + (b.y - a.y) * s / 8 }); }
  const mine = nearestIsStretch(outline, top, 22);
  let seed = 7, odd = 0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 4000; n++) { const x = rnd() * 260 - 30, y = rnd() * 160 - 30; if (mine(x, y) !== plain(outline, top, x, y)) odd++; }
  assert.equal(odd, 0);
});

test('guessMirrorKind gives the same answer whichever panel comes first', () => {
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const box = (pts) => { const xs = pts.map(p => p.x), ys = pts.map(p => p.y); return { points: pts, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
  for (let k = 0; k < 300; k++) { // a notched panel and a rough, not exact, mirror of it
    const a = box([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 40 + 20 * r() }, { x: 60 + 30 * r(), y: 60 + 30 * r() }, { x: 100, y: 100 }, { x: 0, y: 100 }]);
    const b = box(a.points.map(p => ({ x: 300 - p.x + 8 * (r() - 0.5), y: p.y + 8 * (r() - 0.5) })).concat([{ x: 300 - 20 * r(), y: 100 }]));
    assert.equal(guessMirrorKind(a, b), guessMirrorKind(b, a));
  }
});

test('setMirrorKind moves the twins to match and leaves the first link alone', () => {
  const map = parseRegionMap(rawMap({
    regions: [
      { id: 'ld', x: 0, y: 0, w: 100, h: 100, mirror: 'rd', mirrorKind: 'flip' },
      { id: 'rd', x: 300, y: 0, w: 100, h: 100, mirror: 'ld', mirrorKind: 'flip' },
      { id: 'lq', x: 0, y: 200, w: 100, h: 100, mirror: 'rq', mirrorKind: 'flip' },
      { id: 'rq', x: 300, y: 200, w: 100, h: 100, mirror: 'lq', mirrorKind: 'flip' },
    ],
    links: [{ a: { region: 'ld', from: { x: 0, y: 100 }, to: { x: 100, y: 100 } }, b: { region: 'lq', from: { x: 0, y: 200 }, to: { x: 100, y: 200 } } }] }));
  addTwins(map);
  const [first, twin] = map.links;
  assert.equal(setMirrorKind(map, regionById(map, 'rd'), 'flipV'), 1);
  assert.equal(regionById(map, 'ld').mirrorKind, 'flipV');
  assert.deepEqual([first.a.from, first.a.to], [{ x: 0, y: 100 }, { x: 100, y: 100 }]); // where it was drawn
  assert.deepEqual([twin.a.region, twin.a.from.y, twin.a.to.y], ['rd', 0, 0]); // now the top edge
  assert.equal(map.links.length, 2);
});

test('guessMirrorKind goes by where the twins sit on the sheet', () => {
  const box = (pts) => { const xs = pts.map(p => p.x), ys = pts.map(p => p.y); return { points: pts, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
  const rect = (x, y) => box([{ x, y }, { x: x + 200, y }, { x: x + 200, y: y + 100 }, { x, y: y + 100 }]);
  assert.equal(guessMirrorKind(rect(0, 0), rect(500, 0)), 'flip');   // side by side
  assert.equal(guessMirrorKind(rect(0, 0), rect(0, 400)), 'flipV');  // one above the other
  // a notched panel and the same panel turned 180°, side by side: the shape clearly says turned
  const notched = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 60, y: 100 }, { x: 40, y: 60 }, { x: 0, y: 60 }];
  const turned = box(notched.map(p => ({ x: 900 - p.x, y: 100 - p.y })));
  assert.equal(guessMirrorKind(box(notched), turned), 'rot180');
  assert.equal(guessMirrorKind(box(notched), box(notched.map(p => ({ x: 900 - p.x, y: p.y })))), 'flip');
});

test('carriedOnto carries into a thin curved panel whose middle sits beyond its edge\'s line', () => {
  // a banana-shaped strip: its top edge bows up, so the line between that edge's ends runs below the panel's middle
  const arc = (r, a0, a1) => Array.from({ length: 19 }, (_, k) => { const t = (a0 + (a1 - a0) * k / 18) * Math.PI / 180; return { x: Math.round((500 + r * Math.cos(t)) * 10) / 10, y: Math.round((600 + r * Math.sin(t)) * 10) / 10 }; });
  const top = arc(320, 225, 315), pts = [...top, ...arc(260, 315, 225)];
  const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
  const map = parseRegionMap(rawMap({
    regions: [
      { id: 'side', x: 300, y: 800, w: 400, h: 200 },
      { id: 'strip', x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), points: pts },
    ],
    links: [{ a: { region: 'side', from: { x: 300, y: 800 }, to: { x: 700, y: 800 } }, b: { region: 'strip', from: top[0], to: top[18] } }] }));
  const strip = regionById(map, 'strip'), all = { x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 };
  const pieces = carriedOnto(map, regionById(map, 'side'), all);
  for (const deg of [235, 270, 305]) for (const r of [315, 290, 265]) { // from its edge to its far side
    const x = 500 + r * Math.cos(deg * Math.PI / 180), y = 600 + r * Math.sin(deg * Math.PI / 180);
    assert.ok(pointInPolygon(regionOutline(strip), x, y));
    assert.equal(pieces.filter(p => pointInPolygon(p.strip, x, y)).length, 1, `${deg}, ${r}`);
  }
});

// a wide panel with a rounded corner linked to a straight-edged one, and that one to a third
const cornered = (extra = []) => {
  const bend = Array.from({ length: 10 }, (_, k) => { const t = Math.PI / 2 * k / 9; return { x: 1000 - 40 + 40 * Math.sin(t), y: 40 - 40 * Math.cos(t) }; });
  return parseRegionMap(rawMap({
    regions: [
      { id: 'side', x: 600, y: 600, w: 400, h: 300 },
      { id: 'roof', x: 600, y: 0, w: 400, h: 400, points: [{ x: 600, y: 0 }, ...bend, { x: 1000, y: 400 }, { x: 600, y: 400 }] },
      { id: 'far', x: 100, y: 0, w: 300, h: 400 },
      { id: 'loose', x: 1200, y: 0, w: 300, h: 300 },
    ],
    links: [{ a: { region: 'side', from: { x: 600, y: 600 }, to: { x: 1000, y: 600 } }, b: { region: 'roof', from: { x: 600, y: 0 }, to: { x: 1000, y: 40 }, dir: 1 } }, ...extra] }));
};

test('carriedOnto shows each spot once round a tight corner, joined up, and as deep as the panel goes', () => {
  const map = cornered(), all = { x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 };
  const pieces = carriedOnto(map, regionById(map, 'side'), all), roof = regionOutline(regionById(map, 'roof'));
  assert.ok(pieces.every(p => p.to.id === 'roof'));
  const { back } = seamField(map, map.links[0], 'a');
  for (let y = 3.5; y < 400; y += 9) for (let x = 603.5; x < 1000; x += 9) {
    if (!pointInPolygon(roof, x, y)) continue;
    const on = pieces.filter(p => pointInPolygon(p.strip, x, y));
    assert.equal(on.length, 1, `${x}, ${y}`);
    const { m } = on[0], q = back({ x, y }); // and what its matrix puts there is what lies there
    // the last few px beside the edge the corner turns into are looser: there the way back changes within one 16px square
    assert.ok(Math.hypot(m.a * q.x + m.c * q.y + m.e - x, m.b * q.x + m.d * q.y + m.f - y) < (x > 992 ? 7 : 3), `${x}, ${y}`);
  }
});

test('carriedOnto follows a panel or link changed since it was last asked', () => {
  const map = cornered(), side = regionById(map, 'side'), all = { x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 };
  const at = () => { const { m } = carriedOnto(map, side, all).find(p => pointInPolygon(p.strip, 701, 201)); return [m.a, m.b, m.c, m.d, m.e, m.f].map(n => Math.round(n * 100) / 100); };
  const was = at();
  assert.deepEqual(at(), was);
  map.links[0].a.to = { x: 900, y: 600 };
  const now = at();
  assert.notDeepEqual(now, was);
  assert.deepEqual(now, (() => { const link = map.links[0]; map.links[0] = structuredClone(link); return at(); })()); // as when worked out afresh
});

test('carriedOnto goes on to the panels beyond, only while something lands there', () => {
  const map = cornered([{ a: { region: 'roof', from: { x: 600, y: 0 }, to: { x: 600, y: 400 } }, b: { region: 'far', from: { x: 400, y: 0 }, to: { x: 400, y: 400 } } }]);
  const side = regionById(map, 'side'), onto = (box) => [...new Set(carriedOnto(map, side, box).map(p => p.to.id))];
  assert.deepEqual(onto({ x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 }), ['roof', 'far']);
  assert.deepEqual(onto({ x0: 820, y0: 560, x1: 840, y1: 700 }), ['roof']); // over the edge, well short of the next
  assert.deepEqual(onto({ x0: 700, y0: 700, x1: 750, y1: 750 }), []); // not over any edge
});

test('carriedOnto goes past the first panel only over an edge the layer paints', () => {
  const map = cornered([{ a: { region: 'roof', from: { x: 600, y: 0 }, to: { x: 600, y: 400 } }, b: { region: 'far', from: { x: 400, y: 0 }, to: { x: 400, y: 400 } } }]);
  const side = regionById(map, 'side'), all = { x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 }, asked = [];
  const onto = (touches) => [...new Set(carriedOnto(map, side, all, false, touches).map(p => p.to.id))];
  assert.deepEqual(onto((spots) => { asked.push(spots); return false; }), ['roof']); // the first is never asked about
  assert.deepEqual(onto(() => true), ['roof', 'far']);
  const { back } = seamField(map, map.links[0], 'a'), at = back({ x: 600, y: 200 });
  assert.ok(asked[0].some(p => Math.hypot(p.x - at.x, p.y - at.y) < 3)); // the edge, as it lies beside the layer's own panel
});

// a bumper with a straight edge against a bonnet whose edge bends back either side of its middle, a step at each shut line
const nose = () => {
  const edge = [[0, 0], [60, 120], [90, 220], [104, 232], [110, 330], [104, 428], [90, 440], [60, 540], [0, 660]].map(([d, y]) => ({ x: 410 - d, y }));
  return parseRegionMap(rawMap({
    regions: [
      { id: 'bumper', x: 0, y: 0, w: 200, h: 680 },
      { id: 'bonnet', x: 300, y: 0, w: 500, h: 660, points: [...edge, { x: 800, y: 660 }, { x: 800, y: 0 }] },
    ],
    links: [{ a: { region: 'bumper', from: { x: 200, y: 0 }, to: { x: 200, y: 680 }, dir: 1 }, b: { region: 'bonnet', from: { x: 410, y: 0 }, to: { x: 410, y: 660 }, dir: 1 } }] }));
};
const starAt = (x, y, r = 80) => Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5, k = i % 2 ? r * 0.4 : r; return { x: x + k * Math.cos(a), y: y + k * Math.sin(a) }; });
const carriedStar = (map, home, x, y, r) => {
  const star = starAt(x, y, r), meets = (spots) => spots.map(q => pointInPolygon(star, q.x, q.y));
  return { star, pieces: carriedOnto(map, regionById(map, home), { x0: x - 90, y0: y - 90, x1: x + 90, y1: y + 90 }, false, null, meets) };
};
const areaOf = (pts) => Math.abs(pts.reduce((n, p, i) => { const q = pts[(i + 1) % pts.length]; return n + p.x * q.y - q.x * p.y; }, 0)) / 2;
const turnOf = (pieces) => { const { m } = pieces.reduce((p, q) => (areaOf(q.strip) > areaOf(p.strip) ? q : p)); return Math.atan2(m.b, m.a) * 180 / Math.PI; };

test('what is carried keeps its shape, whichever panel it starts on, and meets at the seam', () => {
  const map = nose(), [link] = map.links;
  for (const [home, side, x, y] of [['bumper', 'a', 195, 180], ['bumper', 'a', 190, 340], ['bonnet', 'b', 310, 330], ['bonnet', 'b', 345, 160]]) {
    const { star, pieces } = carriedStar(map, home, x, y), o = side === 'a' ? 'b' : 'a';
    // away from the seam it is only turned and sized, never squashed
    let all = 0, bent = 0;
    for (const { m, strip } of pieces) {
      const p = Math.hypot(m.a, m.b), q = Math.hypot(m.c, m.d), skew = Math.abs(m.a * m.c + m.b * m.d) / (p * q), n = areaOf(strip);
      all += n; if (skew > 0.03 || Math.abs(p / q - 1) > 0.03) bent += n;
    }
    assert.ok(pieces.length && bent / all < 0.35, `${home} ${y}: ${bent / all}`);
    let met = 0;
    for (let k = 1; k < 200; k++) {
      const [p] = linkPoints(map, link, side, k / 200, k / 200), [q] = linkPoints(map, link, o, k / 200, k / 200);
      const on = pointInPolygon(star, p.x, p.y) && pieces.find(c => pointInPolygon(c.strip, q.x, q.y));
      if (!on) continue;
      met++;
      assert.ok(Math.hypot(on.m.a * p.x + on.m.c * p.y + on.m.e - q.x, on.m.b * p.x + on.m.d * p.y + on.m.f - q.y) < 1.5, `${home} ${y}: ${k}`);
    }
    assert.ok(met > 5);
  }
});

test('what is carried from the middle of the edge is not tilted, and it turns smoothly when slid along', () => {
  const map = nose(), at = (y) => turnOf(carriedStar(map, 'bumper', 195, y).pieces);
  assert.ok(Math.abs(at(340)) < 1, `${at(340)}`);
  let last = at(100);
  assert.ok(Math.abs(last) > 15); // out on the wing it follows the edge there
  for (let y = 105; y <= 580; y += 5) { const now = at(y); assert.ok(Math.abs(now - last) < 3, `${y}: ${last} to ${now}`); last = now; }
});

// ---------------------------------------------------------------- centerline

test('centerLine runs square to the twin corners through their midpoint, spanning the region', () => {
  // a 200x100 box whose twin corners are its top-left and bottom-left: the car's middle is the level line y=50
  const r = { id: 'roof', x: 0, y: 0, w: 200, h: 100, center: { a: { x: 0, y: 0 }, b: { x: 0, y: 100 } } };
  const c = centerLine(r);
  assert.deepEqual(c.mid, { x: 0, y: 50 });
  assert.deepEqual([c.p0, c.p1].map(q => [Math.round(q.x), Math.round(q.y)]).sort((p, q) => p[0] - q[0]), [[0, 50], [200, 50]]);
  assert.ok(Math.abs(Math.abs(c.angle) % 180) < 1e-9); // level
  assert.deepEqual(mirrorAcross(r, 30, 10), { x: 30, y: 90 });
  assert.equal(centerLine({ id: 'door', x: 0, y: 0, w: 1, h: 1 }), null);
});

test('centerLine follows a region turned on the sheet', () => {
  // twin corners on a 45° slant: the centerline is the other diagonal
  const r = { id: 'bonnet', x: 0, y: 0, w: 100, h: 100, center: { a: { x: 0, y: 0 }, b: { x: 100, y: 100 } } };
  const m = mirrorAcross(r, 100, 0); // a point on the centerline stays put
  assert.ok(Math.abs(m.x - 100) < 1e-9 && Math.abs(m.y) < 1e-9);
  const n = mirrorAcross(r, 0, 0);   // one twin lands on the other
  assert.ok(Math.abs(n.x - 100) < 1e-9 && Math.abs(n.y - 100) < 1e-9);
});

test('parseRegionMap keeps a valid center and rejects a bad one', () => {
  const center = { a: { x: 1, y: 2 }, b: { x: 3, y: 4 } };
  const ok = parseRegionMap(rawMap({ regions: [{ id: 'roof', x: 0, y: 0, w: 10, h: 10, center }] }));
  assert.deepEqual(ok.regions[0].center, center);
  for (const bad of [{ a: center.a }, { a: center.a, b: center.a }, null]) {
    assert.throws(() => parseRegionMap(rawMap({ regions: [{ id: 'roof', x: 0, y: 0, w: 10, h: 10, center: bad }] })), /bad "center"/);
  }
});

test('setMirror pairs both ways, releases old partners, and unpairs', () => {
  const map = parseRegionMap(rawMap({
    regions: [
      { id: 'a', x: 0, y: 0, w: 1, h: 1, mirror: 'b' },
      { id: 'b', x: 2, y: 0, w: 1, h: 1, mirror: 'a' },
      { id: 'c', x: 4, y: 0, w: 1, h: 1 },
    ] }));
  const [a, b, c] = map.regions;
  setMirror(map, a, 'c'); // a leaves b for c
  assert.deepEqual([a.mirror, b.mirror, c.mirror], ['c', undefined, 'a']);
  setMirror(map, b, 'c'); // c is taken over by b, a is released
  assert.deepEqual([a.mirror, b.mirror, c.mirror], [undefined, 'c', 'b']);
  setMirror(map, c, null); // unpair
  assert.deepEqual([a.mirror, b.mirror, c.mirror], [undefined, undefined, undefined]);
  setMirror(map, a, 'a');  // a region cannot mirror itself — that is what a centerline is for
  assert.equal(a.mirror, undefined);
  parseRegionMap(map);
});

// ---------------------------------------------------------------- trimming

const boxOf = (pts) => [Math.min(...pts.map(q => q.x)), Math.min(...pts.map(q => q.y)), Math.max(...pts.map(q => q.x)), Math.max(...pts.map(q => q.y))];

test('growOutline pushes every side out, whichever way round the outline is listed', () => {
  const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  for (const pts of [sq, [...sq].reverse()]) {
    const [x0, y0, x1, y1] = boxOf(growOutline(pts, 2));
    assert.ok(x0 < -1 && y0 < -1 && x1 > 101 && y1 > 101, JSON.stringify([x0, y0, x1, y1]));
  }
});

test('trimShape is the whole region, or the clicked half when it has a centerline', () => {
  const plain = { id: 'door', x: 0, y: 0, w: 200, h: 100 };
  assert.deepEqual(boxOf(trimShape(plain, 50, 50, 0)), [0, 0, 200, 100]);
  // twin corners top-left and bottom-left: the centerline is the level line y=50
  const roof = { ...plain, id: 'roof', center: { a: { x: 0, y: 0 }, b: { x: 0, y: 100 } } };
  assert.deepEqual(boxOf(trimShape(roof, 150, 20, 0)), [0, 0, 200, 50]);
  assert.deepEqual(boxOf(trimShape(roof, 150, 80, 0)), [0, 50, 200, 100]);
  // with bleed the two halves overlap a little, so no seam shows between them
  const top = boxOf(trimShape(roof, 150, 20)), bottom = boxOf(trimShape(roof, 150, 80));
  assert.ok(top[3] > 50 && bottom[1] < 50);
});

// ---------------------------------------------------------------- how a mirror partner lies

test('guessMirrorKind tells how a partner lies from the two outlines', () => {
  const at = (pts, dx, dy) => {
    const p = pts.map(q => ({ x: q.x + dx, y: q.y + dy }));
    const xs = p.map(q => q.x), ys = p.map(q => q.y);
    return { id: 'r', x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), points: p };
  };
  const src = at(L_SHAPE, 0, 0);
  assert.equal(guessMirrorKind(src, at(L_SHAPE.map(q => ({ x: 100 - q.x, y: q.y })), 300, 0)), 'flip');
  assert.equal(guessMirrorKind(src, at(L_SHAPE.map(q => ({ x: q.x, y: 100 - q.y })), 0, 300)), 'flipV');
  assert.equal(guessMirrorKind(src, at(L_SHAPE.map(q => ({ x: 100 - q.x, y: 100 - q.y })), 300, 300)), 'rot180');
  assert.equal(guessMirrorKind(src, at(L_SHAPE, 300, 300)), 'same');
  // two plain boxes fit every way, and then it is the default
  assert.equal(guessMirrorKind({ id: 'a', x: 0, y: 0, w: 10, h: 10 }, { id: 'b', x: 50, y: 0, w: 10, h: 10 }), 'flip');
  // narrowed to the two reflections: a stacked twin that is not in the same column is still top/bottom
  assert.equal(guessMirrorKind(src, at(L_SHAPE.map(q => ({ x: q.x, y: 100 - q.y })), 40, 300), ['flip', 'flipV']), 'flipV');
  assert.equal(guessMirrorKind(src, at(L_SHAPE.map(q => ({ x: 100 - q.x, y: 100 - q.y })), 300, 300), ['flip', 'flipV']) === 'rot180', false);
});

test('setMirror records how the pair lies, and clears it when unpaired', () => {
  const below = L_SHAPE.map(q => ({ x: q.x, y: 400 - q.y }));
  const map = parseRegionMap(rawMap({
    regions: [
      { id: 'a', x: 0, y: 0, w: 100, h: 100, points: L_SHAPE },
      { id: 'b', x: 0, y: 300, w: 100, h: 100, points: below },
    ] }));
  const [a, b] = map.regions;
  setMirror(map, a, 'b');
  assert.deepEqual([a.mirrorKind, b.mirrorKind], ['flipV', 'flipV']);
  assert.equal(parseRegionMap(map).regions[0].mirrorKind, 'flipV'); // survives a save and load
  setMirror(map, a, null);
  assert.deepEqual([a.mirrorKind, b.mirrorKind], [undefined, undefined]);
});

test('slideAlong moves a spot round the outline, kept to its edge by edgeSpan', () => {
  const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  assert.deepEqual(slideAlong(sq, 50, 0, 1), { x: 51, y: 0 });
  assert.deepEqual(slideAlong(sq, 50, 0, -1), { x: 49, y: 0 });
  assert.deepEqual(slideAlong(sq, 100, 0, 1), { x: 100, y: 1 }); // with no span it goes round
  const top = edgeSpan(sq, 50, 0, 1);
  assert.deepEqual(top, { start: 0, len: 100 });
  assert.deepEqual(slideAlong(sq, 95, 0, 10, top), { x: 100, y: 0 }); // stops at the corner
  assert.deepEqual(slideAlong(sq, 100, 0, 10, top), { x: 100, y: 0 }); // and stays there
  assert.deepEqual(slideAlong(sq, 100, 0, -10, top), { x: 90, y: 0 }); // back along its own edge is fine
  assert.deepEqual(slideAlong(sq, 5, 0, -10, top), { x: 0, y: 0 });
  // on a corner, the way the first press goes picks the edge
  assert.deepEqual(edgeSpan(sq, 100, 0, 1), { start: 100, len: 100 });
  assert.deepEqual(edgeSpan(sq, 100, 0, -1), { start: 0, len: 100 });
  assert.deepEqual(edgeSpan(sq, 0, 0, -1), { start: 300, len: 100 }); // wraps round
  // gentle bends aren't corners: a curve of 10 degree turns has none
  const circle = Array.from({ length: 36 }, (_, i) => ({ x: 100 * Math.cos(i * Math.PI / 18), y: 100 * Math.sin(i * Math.PI / 18) }));
  assert.equal(edgeSpan(circle, 100, 0, 1), null);
});

// ---------------------------------------------------------------- shared maps

test('parseRegionMap refuses maps over the size caps and cuts long names', () => {
  const many = Array.from({ length: MAP_LIMITS.regions + 1 }, (_, i) => ({ id: 'r' + i, x: 0, y: 0, w: 1, h: 1 }));
  assert.throws(() => parseRegionMap(rawMap({ regions: many })), /too many regions/);
  const pts = Array.from({ length: MAP_LIMITS.points + 1 }, (_, i) => ({ x: i, y: i % 2 }));
  assert.throws(() => parseRegionMap(rawMap({ regions: [{ id: 'a', x: 0, y: 0, w: 1, h: 1, points: pts }] })), /too detailed/);
  const map = parseRegionMap(rawMap({ car: 'c'.repeat(500), regions: [{ id: 'a', name: 'n'.repeat(500), x: 0, y: 0, w: 1, h: 1 }] }));
  assert.equal(map.car.length, MAP_LIMITS.name);
  assert.equal(map.regions[0].name.length, MAP_LIMITS.name);
});

test('mapFit: same template scores 1, another car scores low, nothing traced is null', () => {
  const sq = (x, y, s) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }];
  const a = piecesRegionMap('car', [sq(0, 0, 100), sq(200, 0, 100), sq(400, 0, 50)]);
  const b = piecesRegionMap('car', [sq(1, 0, 100), sq(200, 2, 100), sq(400, 0, 50)]);
  a.regions[0].name = 'Bonnet'; // renaming and pairing don't change the fit
  assert.equal(mapFit(a, b), 1);
  const other = piecesRegionMap('other', [sq(0, 0, 100), sq(600, 600, 300)]);
  assert.ok(mapFit(a, other) < 0.9);
  assert.equal(mapFit(a, rawMap()), null);
  assert.equal(mapFit(null, a), null);
});

test('suggestPairs finds twins, marks exact and weak ones, and leaves checked panels out', () => {
  const box = (id, pts) => { const xs = pts.map(p => p.x), ys = pts.map(p => p.y); return { id, name: id, points: pts, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
  const notched = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 60, y: 100 }, { x: 40, y: 60 }, { x: 0, y: 60 }];
  const flip = (pts, at, dy = 0) => pts.map(p => ({ x: at - p.x, y: p.y + dy }));
  const hood = notched.map(p => ({ x: p.x * 1.3, y: p.y * 0.6 + 900 }));
  const wing = notched.map(p => ({ x: p.x * 0.7, y: p.y * 0.8 + 300 })); // another size: not the doors' twin
  const map = { regions: [
    box('door_l', notched), box('door_r', flip(notched, 900)),                                     // an exact mirror
    box('wing_l', wing), box('wing_r', flip(wing, 900).map((p, i) => (i === 4 ? { x: p.x - 6, y: p.y } : p))), // near
    box('roof', [{ x: 0, y: 600 }, { x: 400, y: 600 }, { x: 400, y: 700 }, { x: 0, y: 700 }]),     // no twin
    box('hood', hood), box('boot', flip(hood, 900)),
  ] };
  map.regions[5].noPair = true; // checked by hand: not suggested
  let s = suggestPairs(map);
  const keyed = s.pairs.map(p => [p.a.id, p.b.id, p.exact]);
  assert.deepEqual(keyed, [['door_l', 'door_r', true], ['wing_l', 'wing_r', false]]);
  assert.ok(s.pairs[1].fit > 0.8 && s.pairs[1].fit < 1);
  assert.deepEqual(s.none.map(r => r.id), ['roof', 'boot']);
  setMirror(map, map.regions[0], 'door_r'); // paired: out of the list
  s = suggestPairs(map);
  assert.deepEqual(s.pairs.map(p => p.a.id), ['wing_l']);
  // the same shape four times over: none of them is sure which is its twin
  const many = { regions: [0, 1, 2, 3].map(k => box('p' + k, notched.map(p => ({ x: p.x + 300 * k, y: p.y })))) };
  assert.ok(suggestPairs(many).pairs.every(p => p.weak && !p.exact));
});

test('parseRegionMap keeps noPair only on a panel with no twin', () => {
  const map = parseRegionMap(rawMap({ regions: [
    { id: 'roof', x: 0, y: 0, w: 10, h: 10, noPair: true },
    { id: 'a', x: 20, y: 0, w: 10, h: 10, mirror: 'b', noPair: true },
    { id: 'b', x: 40, y: 0, w: 10, h: 10, mirror: 'a' },
  ] }));
  assert.equal(map.regions[0].noPair, true);
  assert.equal(map.regions[1].noPair, undefined);
});

test('panel names are cleaned: lowercase, no spaces or special characters', () => {
  const map = parseRegionMap(rawMap({ regions: [
    { id: 'a', name: 'Left Door!', x: 0, y: 0, w: 10, h: 10 },
    { id: 'b', name: '  Rear  Wing (2) ', x: 20, y: 0, w: 10, h: 10 },
    { id: 's', name: 'Sponsor 1 (200×100)', x: 40, y: 0, w: 10, h: 10, kind: 'sponsor' }, // a kit's own box keeps its label
  ] }));
  assert.deepEqual(map.regions.map(r => r.name), ['left_door', 'rear_wing_2', 'Sponsor 1 (200×100)']);
  renameRegion(map, map.regions[0], 'Bonnet Scoop');
  assert.equal(map.regions[0].name, 'bonnet_scoop');
  renameRegion(map, map.regions[0], '!!!'); // nothing left: the name stays as it was
  assert.equal(map.regions[0].name, 'bonnet_scoop');
});

// ---------------------------------------------------------------- linking by edge

// Two panels apart on the sheet: A's bottom edge meets B's top edge on the car.
// Both run clockwise on screen, so A's bottom runs right to left and B's top left to right.
function edgeSheet(wA = 400, wB = 410) {
  const rect = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  return parseRegionMap(piecesRegionMap('test car', [rect(0, 0, wA, 200), rect(1000, 0, wB, 150)]));
}
const A = (x, y) => ({ region: 'piece_1', x, y }), B = (x, y) => ({ region: 'piece_2', x, y });
const at = (p, x, y) => Math.hypot(p.x - x, p.y - y) < 1;

test('the edge under a spot runs corner to corner', () => {
  const pts = regionOutline(edgeSheet().regions[0]);
  const e = edgeAt(pts, 300, 196); // just inside the bottom edge, a quarter along it from the right
  assert.ok(Math.abs(e.start - 600) < 1 && Math.abs(e.len - 400) < 1 && Math.abs(e.at - 0.25) < 0.01, JSON.stringify(e));
  assert.ok(Math.abs(edgeAt(pts, 10, 3).start) < 1); // the top edge, which starts where the outline does
  // no corners, no edge
  const round = Array.from({ length: 72 }, (_, k) => ({ x: 500 + 100 * Math.cos(k * Math.PI / 36), y: 500 + 100 * Math.sin(k * Math.PI / 36) }));
  assert.equal(edgeAt(round, 600, 500), null);
});

test('one side from a click: the whole edge, end 1 the end nearer the click', () => {
  const s = edgeSide(edgeSheet(), A(300, 196));
  assert.ok(at(s.from, 400, 200) && at(s.to, 0, 200) && s.dir === 1, JSON.stringify(s));
  const t = edgeSide(edgeSheet(), A(90, 196));
  assert.ok(at(t.from, 0, 200) && at(t.to, 400, 200) && t.dir === -1, JSON.stringify(t));
});

test('two clicked edges make a link, the ends nearer the clicks meeting', () => {
  const map = edgeSheet();
  const l = edgeLink(map, A(350, 196), B(1380, 4)); // both near their right ends
  assert.ok(at(l.a.from, 400, 200) && at(l.a.to, 0, 200) && at(l.b.from, 1410, 0) && at(l.b.to, 1000, 0), JSON.stringify(l));
  const m = edgeLink(map, A(350, 196), B(1030, 4)); // the second near its left end: the other way round
  assert.ok(at(m.a.from, 400, 200) && at(m.b.from, 1000, 0) && at(m.b.to, 1410, 0), JSON.stringify(m));
  // each side runs along its whole edge
  assert.ok(Math.abs(linkPoints(map, l, 'a', 0, 1, 1).length - 401) <= 1 && Math.abs(linkPoints(map, l, 'b', 0, 1, 1).length - 411) <= 1);
});

test('clicked near the middle, the panels are taken to lie either side of the join', () => {
  const l = edgeLink(edgeSheet(), A(190, 196), B(1215, 4));
  // A's bottom-left corner meets B's top-left one, as when B hangs below A
  assert.ok(at(l.a.from, 0, 200) && at(l.b.from, 1000, 0) && at(l.b.to, 1410, 0), JSON.stringify(l));
  const m = edgeLink(edgeSheet(), A(350, 196), B(1215, 4)); // one click near an end is not enough to go on
  assert.ok(at(m.a.from, 400, 200) && at(m.b.from, 1410, 0), JSON.stringify(m));
});

test('a much longer edge gives a stretch as long as the other, round the click', () => {
  const long = edgeSheet(400, 900);
  const l = edgeLink(long, A(350, 196), B(1450, 4)); // B's top edge is 900: 400 of it, round x 1450
  assert.ok(at(l.b.from, 1650, 0) && at(l.b.to, 1250, 0), JSON.stringify(l.b));
  const c = edgeLink(long, A(350, 196), B(1040, 4)); // near B's corner: the stretch starts on the corner
  assert.ok(at(c.b.from, 1000, 0) && at(c.b.to, 1400, 0), JSON.stringify(c.b));
  // the long edge clicked first is the one cut down
  const f = edgeLink(edgeSheet(900, 400), A(450, 196), B(1200, 4));
  assert.ok([f.a.from.x, f.a.to.x].sort((p, q) => p - q).every((x, k) => Math.abs(x - [250, 650][k]) < 1) && Math.abs(f.b.from.x - f.b.to.x) > 399, JSON.stringify(f));
});

test('a first side placed by hand is kept, its end 1 meeting the end clicked near', () => {
  const map = edgeSheet(900, 400), hand = { region: 'piece_1', from: { x: 300, y: 200 }, to: { x: 700, y: 200 } };
  const l = edgeLink(map, hand, B(1380, 4)); // near B's right end: that end meets end 1
  assert.deepEqual(l.a, hand);
  assert.ok(at(l.b.from, 1400, 0) && at(l.b.to, 1000, 0), JSON.stringify(l.b));
  const g = edgeLink(map, hand, B(1200, 4)); // clicked in the middle: either side of the join, x 300 on A over B's left end
  assert.ok(at(g.b.from, 1000, 0) && at(g.b.to, 1400, 0), JSON.stringify(g.b));
});

test('the same edge twice is no link; another edge of the same panel is', () => {
  const map = edgeSheet();
  assert.equal(edgeLink(map, A(350, 196), A(100, 196)), null);
  assert.ok(edgeLink(map, A(350, 196), A(100, 4)));
});

test('swapping a link\'s ends keeps both stretches and turns one round', () => {
  const map = edgeSheet(), l = edgeLink(map, A(350, 196), B(1380, 4));
  const before = linkPoints(map, l, 'b', 0, 1, 10), a = JSON.stringify(l.a);
  swapLinkEnds(map, l);
  assert.equal(JSON.stringify(l.a), a);
  assert.deepEqual(linkPoints(map, l, 'b', 0, 1, 10), before.reverse());
  // one placed by hand, with no way round written down, too
  const h = { a: { region: 'piece_1', from: { x: 400, y: 200 }, to: { x: 0, y: 200 } }, b: { region: 'piece_2', from: { x: 1000, y: 0 }, to: { x: 1410, y: 0 } } };
  swapLinkEnds(map, h);
  assert.ok(at(h.b.from, 1410, 0) && at(h.b.to, 1000, 0) && Math.abs(linkPoints(map, h, 'b', 0, 1, 1).length - 411) <= 1);
});

test('renameRegion repoints a layer set to Continue across edges from that panel', () => {
  const map = parseRegionMap(rawMap());
  const layers = [{ id: 'a', continues: 'door_l' }, { id: 'b', continues: 'door_r' }, { id: 'c' }];
  renameRegion(map, regionById(map, 'door_l'), 'Driver Door', layers);
  assert.deepEqual(layers.map(l => l.continues), ['driver_door', 'door_r', undefined]);
});

test('a whole edge across the centreline gets no second link over it, even when its outline is a little uneven; half of it still gets its twin', () => {
  const pts = (...q) => q.map(([x, y]) => ({ x, y })), center = (y) => ({ a: { x: 400, y }, b: { x: 600, y } });
  const map = { regions: [
    { id: 'hood', name: 'hood', x: 400, y: 400, w: 200, h: 200, points: pts([400, 400], [600, 404], [600, 600], [400, 600]), center: center(600) },
    { id: 'nose', name: 'nose', x: 400, y: 100, w: 200, h: 100, points: pts([400, 100], [600, 100], [600, 200], [400, 200]), center: center(100) },
  ], links: [] };
  const link = (x) => ({ a: { region: 'hood', from: { x: 400, y: 400 }, to: { x, y: 400 + (x - 400) / 50 } }, b: { region: 'nose', from: { x: 400, y: 200 }, to: { x, y: 200 } } });
  assert.equal(twinLink(map, link(600)), null);
  map.links = [link(600)];
  assert.deepEqual(addTwins(map), []);
  map.links = [link(500)];
  assert.equal(addTwins(map).length, 1);
});

// middle points: a (0..400 along y 200) meets b (1000..1400 along y 0)
const midSheet = () => {
  const map = edgeSheet();
  map.links = [{ a: { region: 'piece_1', from: { x: 0, y: 200 }, to: { x: 400, y: 200 }, dir: -1 }, b: { region: 'piece_2', from: { x: 1000, y: 0 }, to: { x: 1400, y: 0 }, dir: 1 } }];
  return map;
};
const spotOf = (map, l, side, t) => { const q = linkPoints(map, l, side, t, t)[0]; return [Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10]; };

test('a middle point moves nothing until it is moved, and then only the side it is moved on', () => {
  const map = midSheet(), [l] = map.links, t = addMid(map, l, 0.25);
  for (const v of [0, 0.1, 0.25, 0.6, 1]) assert.deepEqual([spotOf(map, l, 'a', v), spotOf(map, l, 'b', v)], [[400 * v, 200], [1000 + 400 * v, 0]]);
  assert.ok(moveMid(map, l, 'a', t, 140, 205));
  // the ends stay, one part is stretched and the other squeezed, and b is as it was
  assert.deepEqual([0, 0.125, 0.25, 0.625, 1].map(v => spotOf(map, l, 'a', v)[0]), [0, 70, 140, 270, 400]);
  assert.deepEqual([0, 0.125, 0.25, 0.625, 1].map(v => spotOf(map, l, 'b', v)[0]), [1000, 1050, 1100, 1250, 1400]);
  // the spot under the pointer meets the right one, asked from either side
  assert.ok(at(matchPoint(map, 270, 200, 5).partner, 1250, 0));
  assert.ok(at(matchPoint(map, 1050, 0, 5).partner, 70, 200));
  removeMid(map, l, t);
  assert.deepEqual([l.a.mids, l.b.mids, spotOf(map, l, 'a', 0.25)], [undefined, undefined, [100, 200]]);
});

test('middle points keep their order: never past each other or an end, and an end that passes one says so', () => {
  const map = midSheet(), [l] = map.links, p = addMid(map, l, 0.25), q = addMid(map, l, 0.5);
  moveMid(map, l, 'a', p, 390, 200);
  assert.deepEqual(spotOf(map, l, 'a', p), [198, 200]);
  moveMid(map, l, 'a', q, 900, 200);
  assert.deepEqual(spotOf(map, l, 'a', q), [398, 200]);
  assert.equal(addMid(map, l, 0.001), null);
  assert.equal(linkMids(map, l).length, 2);
  assert.ok(midsFit(map, l));
  l.a.from = { x: 300, y: 200 };
  assert.equal(midsFit(map, l), false);
});

test('middle points are saved and loaded, bad ones refused, and swapping the ends twice gives the link back', () => {
  const map = midSheet(), [l] = map.links;
  moveMid(map, l, 'a', addMid(map, l, 0.25), 140, 200);
  const back = parseRegionMap(JSON.parse(JSON.stringify(map)));
  assert.deepEqual(back.links, map.links);
  back.links[0].a.mids[0].t = 1.5;
  assert.throws(() => parseRegionMap(back), /bad middle point/);
  const was = JSON.stringify(map.links);
  swapLinkEnds(map, l); swapLinkEnds(map, l);
  assert.equal(JSON.stringify(map.links), was);
});

test('a middle point is carried to the twin link, and sliding a side takes its points along', () => {
  const map = parseRegionMap(rawMap({ regions: [
    { id: 'l1', x: 0, y: 0, w: 100, h: 100, mirror: 'r1', mirrorKind: 'flip' }, { id: 'r1', x: 300, y: 0, w: 100, h: 100, mirror: 'l1', mirrorKind: 'flip' },
    { id: 'l2', x: 0, y: 200, w: 100, h: 100, mirror: 'r2', mirrorKind: 'flip' }, { id: 'r2', x: 300, y: 200, w: 100, h: 100, mirror: 'l2', mirrorKind: 'flip' }],
    links: [{ a: { region: 'l1', from: { x: 10, y: 100 }, to: { x: 90, y: 100 } }, b: { region: 'l2', from: { x: 10, y: 200 }, to: { x: 90, y: 200 } } }] }));
  const [l] = map.links;
  addTwins(map);
  const t = addMid(map, l, 0.5);
  moveMid(map, l, 'a', t, 60, 100);
  syncTwin(map, l, map.links[1]);
  assert.deepEqual(linkMids(map, map.links[1]), [{ t: 0.5, a: { x: 340, y: 100 }, b: { x: 350, y: 200 } }]);
  slideSide(map, l, 'a', structuredClone(l.a), 5);
  assert.deepEqual([l.a.from, l.a.to, l.a.mids[0].x], [{ x: 15, y: 100 }, { x: 95, y: 100 }, 65]);
});

const centred = () => {
  const map = midSheet();
  regionById(map, 'piece_1').center = { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } };
  regionById(map, 'piece_2').center = { a: { x: 1000, y: 0 }, b: { x: 1400, y: 0 } };
  return map;
};

test('the centreline is a lock by itself on a link across it, and a point on one half has one on the other that follows', () => {
  const map = centred(), [l] = map.links;
  assert.equal(centreSpot(midSheet(), midSheet().links[0]), null); // both panels need one
  const t = addMid(map, l, 0.3);
  moveMid(map, l, 'a', t, 150, 200);
  assert.deepEqual(linkMids(map, l).map(q => [q.t, q.a.x, q.b.x]), [[0.3, 150, 1120], [0.7, 250, 1280]]);
  moveMid(map, l, 'a', t, 390, 200); // stays on its own half
  assert.deepEqual(linkMids(map, l).map(q => q.a.x), [198, 202]);
  assert.equal(addMid(map, l, 0.5), null); // already locked there
  // the ends uneven by far: the middle still meets, and points are still copied over
  moveMid(map, l, 'a', t, 150, 200);
  l.a.to = { x: 310, y: 200 };
  assert.deepEqual([centreSpot(map, l).a.x, centreSpot(map, l).b.x], [200, 1200]);
  assert.ok(at(matchPoint(map, 200, 200, 5).partner, 1200, 0));
  moveMid(map, l, 'a', t, 130, 200);
  assert.deepEqual(linkMids(map, l).map(q => q.a.x), [130, 270]);
  removeMid(map, l, t);
  assert.deepEqual(linkMids(map, l), []);
});

test('a second link over one across the centreline goes when the map is read, and a half link keeps its twin', () => {
  const map = centred(), [l] = map.links;
  l.a.to = { x: 340, y: 200 };
  map.links.push({ a: { region: 'piece_1', from: { x: 398, y: 200 }, to: { x: 62, y: 200 }, dir: 1 }, b: { region: 'piece_2', from: { x: 1400, y: 0 }, to: { x: 1002, y: 0 }, dir: -1 } });
  const back = parseRegionMap(JSON.parse(JSON.stringify(map)));
  assert.deepEqual(back.links, [l]);
  assert.equal(twinLink(back, back.links[0]), null);
  const half = centred();
  half.links[0].a.to = { x: 204, y: 200 }; half.links[0].b.to = { x: 1204, y: 0 }; // just past the middle
  assert.equal(addTwins(half).length, 1);
  assert.equal(parseRegionMap(half).links.length, 2);
});

test('shifting a point moves both its spots and leaves an even link even; its match goes along', () => {
  const map = midSheet(), [l] = map.links;
  let t = shiftMid(map, l, 'a', addMid(map, l, 0.25), 180, 200);
  assert.deepEqual(linkMids(map, l), [{ t: 0.45, a: { x: 180, y: 200 }, b: { x: 1180, y: 0 } }]);
  moveMid(map, l, 'a', t, 170, 200); // 10 px of difference is kept
  t = shiftMid(map, l, 'b', t, 1100, 0);
  assert.deepEqual(linkMids(map, l).map(q => [q.a.x, q.b.x]), [[90, 1100]]);
  const m2 = centred(), [k] = m2.links;
  shiftMid(m2, k, 'a', addMid(m2, k, 0.25), 60, 200);
  assert.deepEqual(linkMids(m2, k).map(q => [q.a.x, q.b.x]), [[60, 1060], [340, 1340]]);
});

test('what is carried over a link meets at its middle points', () => {
  const map = midSheet(), [l] = map.links;
  moveMid(map, l, 'a', addMid(map, l, 0.25), 125, 200);
  const f = seamField(map, l, 'a');
  for (const [b, a] of [[1100, 125], [1050, 62.5], [1250, 262.5]]) { const q = f.back({ x: b, y: 0 }); assert.ok(Math.hypot(q.x - a, q.y - 200) < 3, `${b}: ${JSON.stringify(q)}`); }
});

test('linkParts cuts both sides at the same spots of the join, whichever way a middle point stretches them', () => {
  const map = midSheet(), [l] = map.links;
  moveMid(map, l, 'a', addMid(map, l, 0.5), 240, 200);
  const cuts = (side) => { const p = linkParts(map, l, side, 4); return [...p.map(q => q[0]), p[3].at(-1)].map(q => Math.round(q.x)); };
  assert.deepEqual(cuts('a'), [0, 120, 240, 320, 400]);
  assert.deepEqual(cuts('b'), [1000, 1100, 1200, 1300, 1400]);
  assert.deepEqual(linkParts(map, l, 'a', 4, Infinity).map(p => p.length), [2, 2, 2, 2]);
});

test('a panel is labelled by its number until it is named, underlined when it reads as another upside down', async () => {
  const { panelLabel } = await import('../js/regions.js');
  assert.deepEqual(panelLabel('panel_13'), { text: '13', number: true, line: false });
  assert.deepEqual(panelLabel('hood'), { text: 'hood', number: false, line: false });
  const lined = [];
  for (let n = 1; n < 100; n++) if (panelLabel(`panel_${n}`).line) lined.push(n);
  assert.deepEqual(lined, [6, 9, 16, 18, 19, 61, 66, 68, 81, 86, 89, 91, 98, 99]);
});

test('a panel\'s group is saved with the map, follows a rename, and takes the spelling already used', () => {
  const box = (id) => ({ id, name: id, x: 0, y: 0, w: 10, h: 10 });
  const m = { ...createRegionMap('Test'), regions: [box('a'), box('b'), box('c'), { ...box('z'), kind: 'number', group: 'Mirrors' }] };
  setGroup(m, m.regions[0], '  Wing   mirrors ');
  assert.equal(setGroup(m, m.regions[1], 'WING MIRRORS'), 'Wing mirrors');
  const back = parseRegionMap(JSON.parse(JSON.stringify(m)));
  assert.deepEqual(back.regions.map(r => r.group), ['Wing mirrors', 'Wing mirrors', undefined, undefined]);
  renameRegion(back, back.regions[1], 'arm');
  assert.deepEqual(groupOf(back, back.regions[0]).map(r => r.id), ['a', 'arm']);
  assert.deepEqual(groupOf(back, back.regions[2]).map(r => r.id), ['c']);
  setGroup(back, back.regions[0], ' ');
  assert.deepEqual(inGroup(back, 'Wing mirrors').map(r => r.id), ['arm']); // one out, the rest stay
  assert.deepEqual(inGroup(back, null), []);
  setGroup(back, back.regions[1], '');
  assert.deepEqual(groupNames(back), []);
  assert.deepEqual(inGroup(back, 'Wing mirrors'), []);
  assert.equal(parseRegionMap({ ...m, regions: [{ ...box('a'), group: 5 }] }).regions[0].group, undefined);
});

test('a group is picked by clicking panels on and off, and made or changed in one go', () => {
  assert.deepEqual(togglePick(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(togglePick(['a', 'b', 'c'], 'b'), ['a', 'c']);
  const m = { ...createRegionMap('Test'), regions: ['a', 'b', 'c', 'd'].map(id => ({ id, name: id, x: 0, y: 0, w: 10, h: 10 })) };
  const now = () => Object.fromEntries(groupNames(m).map(g => [g, inGroup(m, g).map(r => r.id).join('')]));
  assert.match(editGroup(m, null, ' ', ['a']), /name/);
  assert.match(editGroup(m, null, 'Mirrors', []), /Click the panels/);
  assert.equal(editGroup(m, null, 'mirrors', ['a', 'b']), null);
  assert.equal(editGroup(m, null, 'Doors', ['c', 'd']), null);
  assert.match(editGroup(m, null, 'DOORS', ['a']), /already a group called Doors/);
  assert.match(editGroup(m, 'mirrors', 'doors', ['a']), /already a group called Doors/);
  assert.match(editGroup(m, 'mirrors', 'mirrors', []), /delete the group/);
  assert.deepEqual(now(), { mirrors: 'ab', Doors: 'cd' }); // nothing changed by the ones refused
  assert.equal(editGroup(m, 'mirrors', 'Mirrors', ['a', 'c']), null); // b out, c over from Doors, a capital
  assert.deepEqual(now(), { Mirrors: 'ac', Doors: 'd' });
});

test('a link set apart from its twin is adjusted by itself, stays so when the map is read again, and matches again when put back', () => {
  const box = (id, x, more) => ({ id, x, y: 0, w: 100, h: 100, ...more });
  let map = parseRegionMap({
    format: REGIONS_FORMAT, car: 'test',
    regions: [box('l', 0, { mirror: 'r', mirrorKind: 'flip' }), box('r', 300, { mirror: 'l', mirrorKind: 'flip' }), { id: 'mid', x: 0, y: 200, w: 400, h: 100, center: { a: { x: 0, y: 200 }, b: { x: 400, y: 200 } } }],
    links: [{ a: { region: 'l', from: { x: 0, y: 100 }, to: { x: 100, y: 100 } }, b: { region: 'mid', from: { x: 0, y: 200 }, to: { x: 100, y: 200 } } }] });
  assert.equal(addTwins(map).length, 1);
  const before = JSON.stringify(map.links[1]);
  assert.equal(setApart(map, map.links[0], true), map.links[1]);
  map = parseRegionMap(JSON.parse(JSON.stringify(map)));
  const [l, t] = map.links;
  assert.deepEqual([l.apart, t.apart, twinOf(map, l)], [true, true, null]);
  assert.equal(JSON.stringify({ a: t.a, b: t.b }), before); // nothing moved
  l.b.to = { x: 60, y: 200 }; // further than a twin that still matches would be known by
  assert.equal(addTwins(map).length, 0);
  assert.equal(otherSide(map, l), t);
  assert.equal(setApart(map, l, false), t);
  assert.deepEqual([t.b.from, t.b.to, 'apart' in l, 'apart' in t], [{ x: 400, y: 200 }, { x: 340, y: 200 }, false, false]);
  assert.equal(twinOf(map, l), t);
  // its twin removed while apart: put back, it gets a new one
  setApart(map, l, true); map.links.pop();
  setApart(map, l, false);
  assert.equal(map.links.length, 2);
});

test('a link across the centreline, set apart: a point on one half has none on the other', () => {
  const map = centred(), [l] = map.links;
  setApart(map, l, true);
  addMid(map, l, 0.25);
  assert.deepEqual(linkMids(map, l).map(q => q.t), [0.25]);
  setApart(map, l, false);
  assert.equal(map.links.length, 1);
});

test('moving a centreline lays the links to match: the side made first stays, or the one worked on last; one set apart stays as it is', () => {
  const box = (id, x, more) => ({ id, x, y: 0, w: 100, h: 100, ...more });
  const make = () => {
    const map = parseRegionMap({ format: REGIONS_FORMAT, car: 'test',
      regions: [box('l', 0, { mirror: 'r', mirrorKind: 'flip' }), box('r', 300, { mirror: 'l', mirrorKind: 'flip' }), { id: 'mid', x: 0, y: 200, w: 400, h: 100, center: { a: { x: 0, y: 200 }, b: { x: 400, y: 200 } } }],
      links: [{ a: { region: 'l', from: { x: 0, y: 100 }, to: { x: 100, y: 100 } }, b: { region: 'mid', from: { x: 20, y: 200 }, to: { x: 100, y: 200 } } }] });
    addTwins(map);
    return { map, mid: regionById(map, 'mid'), l: map.links[0], t: map.links[1] };
  };
  const moved = { a: { x: 0, y: 200 }, b: { x: 396, y: 200 } }, xs = (k) => [k.b.from.x, k.b.to.x];
  let { map, mid, l, t } = make();
  const set = recentre(map, mid);
  set({ a: { x: 0, y: 200 }, b: { x: 340, y: 200 } }); set(moved); // a drag there and back: only where it ends counts
  assert.deepEqual([xs(l), xs(t)], [[20, 100], [376, 296]]);
  ({ map, mid, l, t } = make());
  recentre(map, mid, (k) => (k === t ? { n: 1, t: 0 } : null))(moved);
  assert.deepEqual([xs(t), xs(l)], [[380, 300], [16, 96]]);
  ({ map, mid, l, t } = make());
  setApart(map, l, true);
  recentre(map, mid)(moved);
  assert.deepEqual([xs(l), xs(t)], [[20, 100], [380, 300]]);
  // across the middle: the points on one half stay, the other half's follow
  const c = centred(), k = c.links[0], r = regionById(c, k.a.region), side = r.center;
  addMid(c, k, 0.25);
  const [p, q] = linkMids(c, k).map(o => o.a.x);
  recentre(c, r)({ a: side.a, b: { x: side.b.x - 4, y: side.b.y } });
  assert.deepEqual(linkMids(c, k).map(o => o.a.x), [p, q - 4]);
});
