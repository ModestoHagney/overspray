import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegionMap, parseRegionMap, cornersAndEdges, linkMatch, endsPastCorners, twinGap } from '../js/regions.js';

// the commands pull in engine.js; stub the DOM it touches at import
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
const { initMapCommands, colourWord } = await import('../next/mapcommands.js');

const rect = (n, x, y, w, h) => ({ id: `piece_${n}`, name: `panel_${n}`, x, y, w, h, points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] });
// a car seen from above, front to the left: 1 the bonnet (across the middle), 2 and 3 the
// front wings either side of it, 4 a long side on 2's side and 5 its twin, 6 a loose wing
const car = () => ({ ...createRegionMap('Test'), regions: [
  rect(1, 400, 400, 200, 200), rect(2, 400, 100, 200, 100), rect(3, 400, 800, 200, 100),
  rect(4, 800, 100, 600, 100), rect(5, 800, 800, 600, 100), rect(6, 1500, 450, 60, 100),
  { id: 'number_1', name: 'Number 1', kind: 'number', x: 0, y: 0, w: 50, h: 50 },
], links: [] });

function setUp({ template = {}, save = { saved: 'Test.json' } } = {}) {
  const app = { doc: { template, regionMap: car() } }, steps = [JSON.stringify(app.doc.regionMap)], shown = [], found = [], snapped = [];
  const env = {
    colour: (i) => ({ hue: (i * 137.5) % 360, light: i % 2 === 1 }),
    changed: async () => { steps.push(JSON.stringify(app.doc.regionMap)); },
    settle: async () => save, save: async () => save,
    undo: async () => { if (steps.length < 2) return false; steps.pop(); app.doc.regionMap = JSON.parse(steps.at(-1)); return true; },
    show: (ids) => shown.push(ids), find: async (ids) => { found.push(ids); }, snap: async (id) => { snapped.push(id); return id !== 'piece_1'; }, state: () => ({ car: 'Test', live: true }),
  };
  return { app, o: initMapCommands(app, env), steps, shown, found, snapped, map: () => app.doc.regionMap };
}

test('corners and edges are numbered round the outline, each edge from its corner to the next', () => {
  const { corners, edges } = cornersAndEdges(rect(1, 0, 0, 200, 100));
  assert.deepEqual(corners, [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }]);
  assert.deepEqual(edges.map(e => [e.from, e.to, e.length]), [[0, 1, 200], [1, 2, 100], [2, 3, 200], [3, 0, 100]]);
  assert.deepEqual(edges[0].mid, { x: 100, y: 0 });
});

test('a circle has no corners, so no edges', () => {
  const points = Array.from({ length: 60 }, (_, k) => ({ x: 200 + 100 * Math.cos(k * Math.PI / 30), y: 200 + 100 * Math.sin(k * Math.PI / 30) }));
  assert.deepEqual(cornersAndEdges({ points }), { corners: [], edges: [] });
});

test('linkMatch: the same bend turned or flipped matches; a straight edge against it does not; the wrong way round shows', () => {
  const bend = (k, x) => ({ id: k, name: k, x, y: 0, w: 100, h: 300, points: [{ x, y: 0 }, { x: x + 100, y: 100 }, { x: x + 100, y: 300 }, { x, y: 300 }] });
  const m = { ...car(), regions: [bend('a', 0), bend('b', 500), rect(9, 1000, 0, 100, 341)] };
  const side = (r, x) => ({ region: r, from: { x, y: 0 }, to: { x: x + 100, y: 300 }, dir: 1 });
  assert.ok(linkMatch(m, { a: side('a', 0), b: side('b', 500) }).off < 0.01);
  const back = linkMatch(m, { a: side('a', 0), b: { region: 'b', from: { x: 600, y: 300 }, to: { x: 500, y: 0 }, dir: -1 } });
  assert.ok(back.off > 9 && back.swapped < 0.01, JSON.stringify(back));
  assert.ok(linkMatch(m, { a: side('a', 0), b: { region: 'piece_9', from: { x: 1100, y: 0 }, to: { x: 1100, y: 341 }, dir: 1 } }).off > 9);
});

test('endsPastCorners finds an end dropped just past a corner, and leaves a whole edge alone', () => {
  const m = car(), whole = { region: 'piece_4', from: { x: 800, y: 200 }, to: { x: 1400, y: 200 } }, over = { region: 'piece_5', from: { x: 800, y: 810 }, to: { x: 1400, y: 800 } };
  assert.deepEqual(endsPastCorners(m, { a: whole, b: over }), [{ side: 'b', end: 'from', past: 10, corner: { x: 800, y: 800 } }]);
});

test('every command says so when no template is open', async () => {
  const { o } = setUp({ template: null });
  for (const run of [() => o.panels(), () => o.link([1, 1], [2, 3]), () => o.undo(), () => o.save(), () => o.check()]) assert.match((await run()).error, /blank template/);
  assert.ok((await o.help()).commands['check()']); // help works anyway
});

test('panels: numbers from the names, a colour, edges, and no number or sponsor boxes', async () => {
  const { o } = setUp(), all = await o.panels();
  assert.deepEqual(all.map(p => p.panel), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(all[3], { panel: 4, colour: colourWord(3 * 137.5 % 360, true), box: [800, 100, 600, 100], corners: [[800, 100], [1400, 100], [1400, 200], [800, 200]], edges: [{ corners: [1, 2], length: 600 }, { corners: [2, 3], length: 100 }, { corners: [3, 4], length: 600 }, { corners: [4, 1], length: 100 }], twin: null, centreline: null, links: [] });
  assert.equal((await o.panels(4)).length, 1);
  assert.match((await o.panels(9)).error, /no panel 9/);
});

test('a renamed panel goes by its name', async () => {
  const { o, map } = setUp();
  map().regions[1].name = 'left_wing';
  assert.deepEqual((await o.panels('Left_Wing')).map(p => p.panel), ['left_wing']);
  assert.match((await o.panels(2)).error, /no panel 2/);
});

test('corners shows the panels asked for, and none clears them', async () => {
  const { o, shown } = setUp();
  assert.equal((await o.corners(1, 2)).showing.length, 2);
  await o.corners();
  assert.deepEqual(shown, [['piece_1', 'piece_2'], []]);
});

test('find lights up one panel or two, and none puts the usual colours back', async () => {
  const { o, found, map } = setUp(), was = JSON.stringify(map());
  assert.deepEqual(await o.find(6, 2), { ok: true, showing: [{ panel: 6, colour: 'pink' }, { panel: 2, colour: 'blue' }] });
  assert.deepEqual((await o.find()).showing, []);
  assert.deepEqual(found, [['piece_6', 'piece_2'], []]);
  assert.match((await o.find(1, 2, 3)).error, /one panel, or two/);
  assert.match((await o.find(99)).error, /no panel 99/);
  assert.equal(JSON.stringify(map()), was); // only looked at: the map is as it was
});

test('an edge to an edge makes a link, and its copy on the other side once the panels are paired', async () => {
  const { o, map } = setUp();
  assert.deepEqual((await o.centre(1, 1, 4)).ok, true);
  assert.deepEqual((await o.pair(2, 3)).pair, [2, 3]);
  const res = await o.link([1, 1], [2, 3]); // the bonnet's top edge, the wing's bottom one
  assert.equal(res.link, 1);
  assert.equal(res.twin, 2);
  assert.deepEqual(res.lengths, [200, 200]);
  assert.equal(res.saved, 'Test.json');
  assert.equal(res.look, undefined);
  const [l, t] = map().links;
  assert.deepEqual([l.a.from.x, l.b.from.x], [l.a.to.x === 400 ? 600 : 400, l.a.from.x]); // left meets left
  assert.deepEqual([t.a.region, t.b.region].sort(), ['piece_1', 'piece_3']);
  assert.deepEqual((await o.check()).links, []);
  assert.doesNotThrow(() => parseRegionMap(JSON.parse(JSON.stringify(map())))); // still a map that opens
});

test('links made before the pairing are copied when it is made', async () => {
  const { o, map } = setUp();
  const one = await o.link([2, 2], [4, 4]);
  assert.equal(one.twin, null);
  assert.match(one.note, /pair both panels/);
  await o.pair(2, 3);
  assert.deepEqual((await o.pair(4, 5)).linksCopied, [2]);
  assert.equal(map().links.length, 2);
});

test('a longer edge gives a stretch as long as the shorter, where near says', async () => {
  const { o, map } = setUp();
  const res = await o.link([1, 1], { panel: 4, edge: 3, near: [850, 200] });
  assert.deepEqual(res.lengths, [200, 200]);
  assert.deepEqual([map().links[0].b.from.x, map().links[0].b.to.x].sort((a, b) => a - b), [800, 1000]);
});

test('by ends: from meets from, positions move to the nearest edge, through picks the way round', async () => {
  const { o, map } = setUp();
  await o.link({ panel: 1, from: 1, to: 2 }, { panel: 2, from: [405, 210], to: [596, 206] });
  assert.deepEqual(map().links[0], { a: { region: 'piece_1', from: { x: 400, y: 400 }, to: { x: 600, y: 400 } }, b: { region: 'piece_2', from: { x: 405, y: 200 }, to: { x: 596, y: 200 } } });
  const long = await o.link({ panel: 1, from: 1, to: 2, through: [500, 600] }, [4, 3]);
  assert.equal(long.lengths[0], 600);
  assert.match((await o.link({ panel: 1, from: [50, 50], to: 2 }, [4, 3])).error, /too far/);
  assert.match((await o.link({ panel: 1, from: 1, to: 1 }, [4, 3])).error, /apart/);
  assert.match((await o.link({ panel: 1, from: 9, to: 1 }, [4, 3])).error, /corners 1 to 4/);
  assert.match((await o.link([1, 9], [4, 3])).error, /edges 1 to 4/);
  assert.match((await o.link([1], [4, 3])).error, /needs/);
  assert.equal(map().links.length, 2); // nothing was added by the ones that failed
});

test('ends on one side and an edge on the other, either way round', async () => {
  const { o, map } = setUp();
  await o.link([2, 3], { panel: 1, from: 1, to: 2 });
  const l = map().links[0];
  assert.deepEqual([l.a.region, l.b.region], ['piece_2', 'piece_1']);
  assert.equal(l.a.from.x, l.b.from.x);
});

test('the same link twice, and an edge with itself, are refused; swap changes which ends meet, on the twin too', async () => {
  const { o, map } = setUp();
  await o.pair(2, 3); await o.pair(4, 5);
  await o.link([2, 2], [4, 4]);
  assert.match((await o.link([4, 4], [2, 2])).error, /Already linked: that is link 1/);
  assert.ok((await o.link([2, 2], [2, 2])).error);
  const from = map().links[0].b.from.y;
  await o.swap(1);
  assert.notEqual(map().links[0].b.from.y, from);
  assert.ok(twinGap(map(), map().links[0]).twin === map().links[1]);
  assert.equal(map().links[0].a.from.y - 100, 900 - map().links[1].a.from.y);
});

test('unlink takes the twin with it, and undo brings both back', async () => {
  const { o, map } = setUp();
  await o.pair(2, 3); await o.pair(4, 5); await o.link([2, 2], [4, 4]);
  assert.deepEqual((await o.unlink(2)).removed, [2, 1]);
  assert.equal((await o.undo()).links, 2);
  assert.equal(map().links.length, 2);
  assert.match((await o.unlink(3)).error, /1 to 2/);
});

test('pair: null unpairs, a panel is not its own twin, and one taken from another says so', async () => {
  const { o, map } = setUp();
  await o.pair(2, 3);
  assert.deepEqual((await o.pair(2, 4)).unpaired, [[2, 3]]);
  assert.equal(map().regions[2].mirror, undefined);
  await o.pair(2, null);
  assert.equal(map().regions[1].mirror, undefined);
  assert.ok((await o.pair(2, 2)).error && (await o.pair(2)).error && (await o.pair(2, 3, 'sideways')).error);
  assert.equal((await o.pair(2, 3, 'rot180')).lies, 'rot180');
  assert.match((await o.centre(2, 1, 4)).error, /not both/);
});

test('place: one place a piece, placed again it moves, null takes it off', async () => {
  const { o, map } = setUp(), on = (x) => ({ panel: 4, from: [x, 120], to: [x + 60, 120] });
  await o.place({ panel: 6, from: [1500, 500], to: [1560, 500] }, on(900));
  await o.place({ panel: 6, from: [1500, 500], to: [1560, 500] }, on(1000));
  assert.deepEqual(map().places, [{ piece: { region: 'piece_6', from: { x: 1500, y: 500 }, to: { x: 1560, y: 500 } }, at: { region: 'piece_4', from: { x: 1000, y: 120 }, to: { x: 1060, y: 120 } } }]);
  assert.equal((await o.panels(6))[0].placedOver, 4);
  assert.ok(!(await o.check()).panelsWithNoLinks.includes(6));
  await o.place(6, null);
  assert.deepEqual(map().places, []);
  assert.ok((await o.place(6, null)).error);
});

test('check: lengths that differ, sides that differ, and panels left out', async () => {
  const { o, map } = setUp();
  await o.pair(2, 3); await o.pair(4, 5);
  await o.link({ panel: 2, from: 3, to: 4 }, { panel: 4, from: 3, to: [1100, 200] });
  const { links, panelsWithNoLinks, panelsWithNoTwinOrCentreline } = await o.check();
  assert.equal(links.length, 2);
  assert.match(links[0].look[0], /Lengths differ: 200 px on 2, 300 px on 4/);
  assert.deepEqual(panelsWithNoLinks, [1, 6]);
  assert.deepEqual(panelsWithNoTwinOrCentreline, [1, 6]);
  map().links[1].b.to.x += 12; // one side nudged by hand
  assert.match((await o.check()).links[0].look.at(-1), /Left and right differ: link 2 is 12 px/);
});

test('commands run in the order given even when nothing waits for them, and a save that failed is told', async () => {
  const { o, map } = setUp({ save: { saved: false, notSaved: 'no folder' } });
  o.pair(2, 3); o.pair(4, 5);
  const res = await o.link([2, 2], [4, 4]);
  assert.equal(map().links.length, 2);
  assert.equal(res.notSaved, 'no folder');
  assert.equal(o.last, res);
});

test('corners lists spots along the longer edges, in order from the first corner', async () => {
  const { o } = setUp(), [p] = (await o.corners(4)).showing;
  assert.deepEqual([p.edges[0].along[0], p.edges[0].along.at(-1), p.edges[0].along.length], [[850, 100], [1350, 100], 11]);
  assert.equal(p.edges[1].along, undefined);
  assert.deepEqual(cornersAndEdges(rect(1, 0, 0, 200, 100)).edges.map(e => [e.out.x + 0, e.out.y + 0]), [[0, -1], [1, 0], [0, 1], [-1, 0]]);
});

test('a whole edge across the centreline is its own match, even when the outline is a little uneven', async () => {
  const { o, map } = setUp();
  map().regions[0].points = [{ x: 400, y: 400 }, { x: 600, y: 404 }, { x: 600, y: 600 }, { x: 400, y: 600 }];
  await o.centre(1, 4, 3); await o.centre(2, 1, 2); // both across the middle; 1's top edge is lower at one end
  assert.equal((await o.link([1, 1], [2, 3])).twin, 'itself, across the centreline');
  await o.centre(4, 1, 2); // copying over again does not bring the second one in
  assert.equal(map().links.length, 1);
  assert.deepEqual((await o.unlink(1)).removed, [1]);
});

test('point: pins two spots, moves and removes them, on the twin too, and says when a spot is not on the link', async () => {
  const { o, map } = setUp();
  await o.pair(2, 3); await o.pair(4, 5);
  await o.link({ panel: 2, from: 3, to: 4 }, { panel: 4, from: 3, to: [1200, 200] });
  assert.deepEqual((await o.point(1, [540, 200], [1300, 200])).points, [[[540, 200], [1300, 200]]]);
  assert.equal(map().links[1].a.mids[0].x, 540); // 3 and 5 lie below 2 and 4, so their spots are at the same x
  assert.deepEqual((await o.point(1, [530, 200], [1300, 200])).points, [[[530, 200], [1300, 200]]]); // the same b spot: moved
  const was = JSON.stringify(map().links);
  assert.match((await o.point(1, [500, 200], [1000, 200])).error, /second spot is not on the stretch of panel 4/);
  assert.match((await o.point(1, [590, 200], [1250, 200])).error, /first spot is not on the stretch of panel 2 between/);
  assert.equal(JSON.stringify(map().links), was);
  map().links[0].a.from = { x: 520, y: 200 }; // the end past the point, by hand
  assert.match(JSON.stringify((await o.check()).links), /middle point lies outside/);
  map().links[0].a.from = { x: 600, y: 200 };
  assert.equal((await o.point(1, null)).points, undefined);
  assert.equal(map().links[1].a.mids, undefined);
  assert.match((await o.point(1, null)).error, /no middle points/);
});

test('rename names a panel, keeps its links, and refuses a name in use', async () => {
  const { o, map } = setUp();
  await o.link([1, 1], [2, 3]);
  assert.deepEqual(await o.rename(2, 'Left Wing'), { ok: true, panel: 'left_wing', was: 2, saved: 'Test.json' });
  assert.ok((await o.links())[0].b.panel === 'left_wing' || (await o.links())[0].a.panel === 'left_wing');
  assert.match((await o.rename(3, 'left wing')).error, /already called left_wing/);
  assert.match((await o.rename(3, '!!')).error, /needs a panel and a name/);
  assert.match((await o.rename(3)).error, /needs a panel and a name/);
  assert.equal((await o.rename('left_wing', 2)).panel, 2);
  assert.ok(map().regions.some(r => r.name === 'panel_2'));
});

test('group puts panels in a group, lists it, and takes them out', async () => {
  const { o, map } = setUp();
  assert.deepEqual((await o.group('Mirrors', 2, 3)).panels, [2, 3]);
  assert.deepEqual((await o.group('mirrors', 6)).panels, [2, 3, 6]); // the same one, whatever its capitals
  assert.deepEqual((await o.group()).groups, { Mirrors: [2, 3, 6] });
  assert.equal((await o.panels(6))[0].group, 'Mirrors');
  assert.match((await o.group('Doors', 4, 99)).error, /no panel 99/);
  assert.equal(map().regions.find(r => r.name === 'panel_4').group, undefined); // none of it is done
  await o.rename(6, 'tip');
  assert.deepEqual((await o.group('Mirrors')).panels, [2, 3, 'tip']);
  assert.deepEqual((await o.group(null, 2, 3, 'tip')).takenOut, [2, 3, 'tip']);
  assert.deepEqual((await o.group()).groups, {});
  assert.match((await o.group(17, 18)).error, /name first/);
  assert.match((await o.group('Nope')).error, /no group Nope/);
});

test('snap needs a placed piece, and says when nothing fits', async () => {
  const { o, snapped } = setUp();
  assert.match((await o.snap(6)).error, /not placed yet/);
  await o.place({ panel: 6, from: [1500, 500], to: [1560, 500] }, { panel: 4, from: [900, 150], to: [960, 150] });
  assert.deepEqual(await o.snap(6), { ok: true, panel: 6, placedOver: 4, from: [900, 150], to: [960, 150], saved: 'Test.json' });
  await o.place({ panel: 1, from: [400, 500], to: [600, 500] }, { panel: 4, from: [900, 150], to: [960, 150] });
  assert.match((await o.snap(1)).error, /No lines near it/);
  assert.deepEqual(snapped, ['piece_6', 'piece_1']);
});
