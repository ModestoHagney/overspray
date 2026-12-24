import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
globalThis.fetch = async () => { throw new Error('offline'); };
const { cleanPattern, cleanAlong, layBars, nextBar, linesFor, fadeEndsOn, withPanels, patternOutline, withPatternPanels, PATTERNS } = await import('../js/patterns.js');
const { createDoc, createFillLayer, serializeDoc, deserializeDoc } = await import('../js/engine.js');
const { asArea } = await import('../js/finish.js');
const { mirrorLayer, withSeams } = await import('../js/mirror.js');
const { parseRegionMap, renameRegion, regionById } = await import('../js/regions.js');
const { layPanels, fitPattern, readShapes } = await import('../js/patternfit.js');

const box = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const region = (id, x, y, w, h) => ({ id, name: id, x, y, w, h, points: box(x, y, w, h) });
const link = (a, ax, ay, bx, by, b, cx, cy, dx, dy) => ({ a: { region: a, from: { x: ax, y: ay }, to: { x: bx, y: by } }, b: { region: b, from: { x: cx, y: cy }, to: { x: dx, y: dy } } });
// a, the largest, meets b along its right edge; b meets c along its bottom; a
// and c share a short edge of their own that does not lie together on the flat
const map = () => parseRegionMap({
  format: 'overspray-regions/1', car: 'test',
  regions: [region('a', 100, 100, 400, 300), region('b', 700, 300, 300, 300), { ...region('c', 1200, 900, 300, 280), points: [{ x: 1200, y: 900 }, { x: 1500, y: 900 }, { x: 1500, y: 1180 }, { x: 1361.7, y: 1180 }] }, region('d', 1700, 1700, 100, 100)],
  links: [link('a', 500, 100, 500, 400, 'b', 700, 300, 700, 600), link('b', 700, 600, 1000, 600, 'c', 1200, 900, 1500, 900), link('a', 500, 400, 400, 400, 'c', 1200, 900, 1250, 986.6)],
});
const at = { size: 100, turn: 0, dx: 0, dy: 0 };
const kind = (id) => PATTERNS.find(p => p.id === id);
const file = (id) => readFileSync(new URL('../patterns/' + kind(id).file, import.meta.url), 'utf8');
const through = (m, x, y) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
const near = (p, q, by = 1.5) => assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < by, `${JSON.stringify(p)} is not at ${JSON.stringify(q)}`);
const layer = (id, panels, m) => { const l = createFillLayer('#ff0000'); l.shape = 'path'; l.pattern = cleanPattern({ id, panels }); l.pts = patternOutline(m, panels); return l; };

test('the largest panel stays put and the others are laid beside it by their longest edges', () => {
  const laid = layPanels(map(), ['c', 'b', 'a', 'd']), place = (id) => laid.panels.get(id).place;
  assert.deepEqual(laid.ids, ['a', 'b', 'c', 'd']);
  assert.deepEqual(place('a'), [1, 0, 0, 1, 0, 0]);
  near(through(place('b'), 700, 300), { x: 500, y: 100 });
  near(through(place('c'), 1200, 900), { x: 500, y: 400 });
  assert.deepEqual(place('d'), [1, 0, 0, 1, 0, 0]); // nothing leads to it: as it lies
  assert.equal(laid.over[150 * 2048 + 150], 1);
  assert.equal(laid.over[1750 * 2048 + 1750], 4);
  assert.equal(laid.over[0], 0);
});

test('which order the panels were picked in makes no difference', () => {
  const one = fitPattern(layPanels(map(), ['a', 'b', 'c']), kind('hex-camo'), null, at), two = fitPattern(layPanels(map(), ['c', 'a', 'b']), kind('hex-camo'), null, at);
  assert.deepEqual(one.get('b').lines, two.get('b').lines);
});

test('hex camo lines run on over every linked edge, one that does not lie together too', () => {
  const laid = layPanels(map(), ['a', 'b', 'c']), got = fitPattern(laid, kind('hex-camo'), null, at);
  // where the lines cross an edge, on each side of it, as a distance along it
  const meets = (lines, P) => {
    const out = [], a = P[0], b = P[P.length - 1], L = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
    const on = (x, y) => [(x - a.x) * ux + (y - a.y) * uy, (x - a.x) * -uy + (y - a.y) * ux];
    for (let i = 0; i < lines.length; i += 4) {
      const [s, h] = on(lines[i], lines[i + 1]), [t, k] = on(lines[i + 2], lines[i + 3]);
      if (h > 0 !== k > 0) { const v = s + (t - s) * h / (h - k); if (v > 6 && v < L - 6) out.push(v); }
    }
    return out;
  };
  for (const k of laid.links) {
    const A = meets(got.get(k.a).lines, k.A), B = meets(got.get(k.b).lines, k.B);
    assert.ok(A.length >= (k.len > 200 ? 4 : 1), `${k.a}-${k.b}: too few lines to tell`);
    const alike = A.filter(v => B.some(w => Math.abs(v - w) < 3)).length;
    assert.ok(alike >= A.length * 0.75, `${k.a}-${k.b}: ${alike} of ${A.length} meet`);
  }
});

test('every side of a Blobby tile is the same, and reads the same backwards', () => {
  const { width, tiles } = JSON.parse(file('blobby'));
  const inside = (polys, x, y) => polys.some(p => { let r = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) r = !r; return r; });
  const side = (tile, k, t) => { const c = Math.cos(k * Math.PI / 3), s = Math.sin(k * Math.PI / 3), n = width / 2 - 0.5; return inside(tile, c * n - s * t, s * n + c * t); };
  let off = 0, n = 0;
  for (const tile of tiles) for (let k = 0; k < 6; k++) for (let t = -65; t <= 65; t += 1) { n++; if (side(tile, k, t) !== side(tiles[0], 0, t) || side(tile, k, t) !== side(tile, k, -t)) off++; }
  assert.ok(off < n * 0.04, `${off} of ${n}`);
});

test('a loose shape lying over an edge is drawn on both sides of it, and none overlaps another', () => {
  const laid = layPanels(map(), ['a', 'b']), art = readShapes(file('amoeba')), got = fitPattern(laid, kind('amoeba'), art, at);
  const { place } = laid.panels.get('b'), same = got.get('a').shapes.filter(u => got.get('b').shapes.some(v => { const p = through(place, v.m[4], v.m[5]); return v.n === u.n && Math.hypot(p.x - u.m[4], p.y - u.m[5]) < 1; }));
  assert.ok(same.length >= 1, 'none carried over');
  const mids = got.get('b').shapes.map(s => ({ x: s.m[4], y: s.m[5] }));
  for (let i = 0; i < mids.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(mids[i].x - mids[j].x, mids[i].y - mids[j].y) > 40, 'one on top of another');
});

test('every pattern has its drawing, and it can be read', () => {
  for (const p of PATTERNS) {
    if (p.sort === 'cells') continue;
    if (p.sort === 'tiles') { assert.ok(JSON.parse(file(p.id)).tiles.length > 5); continue; }
    const { size, shapes } = readShapes(file(p.id));
    assert.equal(size, 2048);
    assert.ok(shapes.length > 100 && shapes.every(s => s.r < 200 && s.dots.length), p.id);
  }
});

test('size, turn and slide are about the middle of the largest panel', () => {
  const laid = layPanels(map(), ['a']), art = { size: 2048, shapes: [{ x: 300, y: 250, r: 5, polys: [], dots: [0, 0] }] }, k = kind('confetti');
  const mid = (more) => fitPattern(laid, k, art, { ...at, ...more }).get('a').shapes.map(s => ({ x: s.m[4], y: s.m[5] }));
  near(mid({})[0], { x: 300, y: 250 }, 0.01);
  near(mid({ turn: 40, size: 200 }).find(q => Math.hypot(q.x - 300, q.y - 250) < 1), { x: 300, y: 250 }, 0.01);
  near(mid({ dx: 20, dy: -10 })[0], { x: 320, y: 240 }, 0.01);
});

test('taking a panel out leaves the others as they were; a new one lines them all up again', () => {
  const p = cleanPattern({ id: 'blobby', panels: ['a', 'b', 'c'] }), less = withPanels(p, ['a', 'c']);
  assert.deepEqual([less.panels, less.fit], [['a', 'c'], ['a', 'b', 'c']]);
  assert.deepEqual(withPanels(less, ['a', 'c', 'b']).fit, ['a', 'b', 'c']);
  assert.deepEqual(withPanels(less, ['a', 'c', 'd']).fit, ['a', 'c', 'd']);
  assert.equal(withPanels(p, []), null);
});

test('the panels are laid out once until the map changes, and are a number to JSON', () => {
  const doc = createDoc(); doc.regionMap = map();
  doc.layers.push(layer('blobby', ['a', 'b'], doc.regionMap));
  const first = withPatternPanels(doc).layers[0].patternOn;
  assert.equal(withPatternPanels(doc, true).layers[0].patternOn.laid, first.laid);
  assert.ok(JSON.stringify(first).length < 10);
  doc.regionMap.links[0].b.to.y = 590;
  assert.notEqual(withPatternPanels(doc).layers[0].patternOn.laid, first.laid);
  assert.equal(doc.layers[0].patternOn, undefined);
});

test('a pattern layer is not mirrored, and is painted as one layer', () => {
  const doc = createDoc(); doc.regionMap = map();
  doc.layers.push(layer('blobby', ['a', 'b'], doc.regionMap));
  assert.ok(mirrorLayer(doc.regionMap, doc.layers[0]).error);
  assert.equal(withSeams(doc).layers.length, 1);
});

test('a pattern is saved and comes back, follows a renamed panel, and nonsense is left out', async () => {
  const doc = createDoc(); doc.regionMap = map();
  const l = layer('blobby', ['a', 'b'], doc.regionMap);
  l.pattern = cleanPattern({ ...l.pattern, size: 60, turn: 15, reverse: true, fit: ['a', 'b', 'c'] }); l.mirrored = true;
  doc.layers.push(l);
  renameRegion(doc.regionMap, regionById(doc.regionMap, 'b'), 'door', doc.layers);
  assert.deepEqual([l.pattern.panels, l.pattern.fit], [['a', 'door'], ['a', 'door', 'c']]);
  const back = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(doc))));
  assert.deepEqual(back.layers[0].pattern, l.pattern);
  assert.equal(back.layers[0].mirrored, false);
  assert.deepEqual(back.missingPictures, ['Blobby pattern']); // offline
  assert.equal(cleanPattern({ id: 'blobby', panels: [] }), null); // from before patterns were layers of their own: a plain shape
  assert.equal(cleanPattern({ id: 'nothing', panels: ['a'] }), null);
  assert.deepEqual([cleanPattern({ id: 'blobby', panels: ['a'], size: 1e9 }).size, cleanPattern({ id: 'blobby', panels: ['a'], size: 'x' }).size], [300, 100]);
});

test('a pattern only in the shine is saved and comes back as one, its fade too', async () => {
  const doc = createDoc(); doc.regionMap = map();
  const l = asArea(layer('hex-camo', ['a', 'b'], doc.regionMap), 'matte');
  Object.assign(l, { fillType: 'linear', color2: l.color + '00', fadeFrom: { x: 100, y: 200 }, fadeTo: { x: 500, y: 200 } });
  doc.layers.push(l);
  const painted = withPatternPanels(doc).layers[0]; // still an area once it is laid on its panels, so the paint leaves it out
  assert.ok(painted.specOnly && painted.patternOn);
  const back = (await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(doc))))).layers[0];
  assert.deepEqual([back.specOnly, back.material, back.pattern, back.fillType, back.color2, back.fadeFrom, back.fadeTo],
    [true, 'matte', l.pattern, 'linear', l.color + '00', l.fadeFrom, l.fadeTo]);
});

const arrow = (regions, x0, y0, x1, y1) => ({ regions, from: { x: x0, y: y0 }, to: { x: x1, y: y1 }, a: 0, b: 1 });
test('arrows share the fade by length, one after another, and a new one goes on from the last', () => {
  const ls = layBars([arrow(['a'], 0, 0, 300, 0), arrow(['b'], 0, 0, 0, 100)]);
  assert.deepEqual(ls.map(l => [l.a, l.b]), [[0, 0.75], [0.75, 1]]);
  const set = [{ ...ls[0], a: 0, b: 0.3 }], more = nextBar(set, arrow(['b'], 0, 0, 0, 100));
  assert.ok(Math.abs(more.a - 0.3) < 1e-9 && Math.abs(more.b - 0.4) < 1e-9);
  assert.equal(nextBar([{ ...ls[0], a: 0, b: 1 }], arrow(['b'], 0, 0, 0, 300)).b, 1); // no room left: it stays on the strip
  assert.deepEqual(layBars([]), []);
});

test('a fade along the car: each panel by its arrow, a twin by its pair\'s, the rest left to the dots', () => {
  const m = map(); regionById(m, 'b').mirror = 'd'; regionById(m, 'd').mirror = 'b';
  const l = layer('hex-camo', ['a', 'b', 'c', 'd'], m);
  l.along = cleanAlong({ on: true, lines: layBars([arrow(['a'], 100, 200, 500, 200), arrow(['b'], 800, 600, 800, 200)]) });
  assert.equal(fadeEndsOn(m, l).size, 0); // no fade: nothing to follow
  l.fillType = 'linear';
  const ends = fadeEndsOn(m, l);
  assert.deepEqual([...ends.keys()], ['a', 'b', 'd']);
  assert.deepEqual(ends.get('a'), { p0: { x: 100, y: 200 }, p1: { x: 900, y: 200 } }); // half the fade on it, so the end lies as far again
  assert.deepEqual(ends.get('b'), { p0: { x: 800, y: 1000 }, p1: { x: 800, y: 200 } });
  l.along = { ...l.along, on: false };
  assert.equal(fadeEndsOn(m, l).size, 0);
  assert.deepEqual(linesFor(m, l.along.lines, ['d']).map(x => x.regions), [['b']]); // kept for its twin
});

test('the arrows are saved, follow a renamed panel, and nonsense is left out', async () => {
  const doc = createDoc(); doc.regionMap = map();
  const l = layer('hex-camo', ['a', 'b'], doc.regionMap);
  l.fillType = 'linear'; l.along = cleanAlong({ on: true, set: true, lines: [{ ...arrow(['b'], 0, 0, 9, 0), a: 0.2, b: 0.6, color: '#e6194b' }] });
  doc.layers.push(l);
  renameRegion(doc.regionMap, regionById(doc.regionMap, 'b'), 'door', doc.layers);
  const back = (await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(doc))))).layers[0];
  assert.deepEqual(back.along, l.along);
  assert.deepEqual(back.along.lines[0].regions, ['door']);
  assert.deepEqual(cleanAlong({ on: 1, set: true, lines: [null, { regions: ['a'] }, { ...arrow(['a'], 0, 0, 1, 1), color: 'red"' }] }).lines, [arrow(['a'], 0, 0, 1, 1)]);
  assert.equal(cleanAlong({ lines: 'x' }), undefined);
});
