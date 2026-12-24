import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
const { weaveIn, carbonSpec, carbonTone } = await import('../js/carbon.js');
const { layPanels } = await import('../js/patternfit.js');
const { parseRegionMap } = await import('../js/regions.js');
const { MATERIALS, resolveParams, cleanFinishRules, createDoc, createFillLayer, serializeDoc, deserializeDoc } = await import('../js/engine.js');
const { readFinish, writeFinish, finishLabel, CARBON, SPARKLE } = await import('../js/finish.js');

const p = (over = {}) => ({ ...resolveParams('carbon'), ...over });

test('twill: two over, two under, one along on each row, and the same again every four strands', () => {
  const s = 6, { v } = weaveIn(p({ scale: s }), 0, 0, 96, 96), at = (i, j) => v[(j * s + 3) * 96 + i * s + 3] > 127 ? 1 : 0;
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(i => at(i, 0)), [1, 1, 0, 0, 1, 1, 0, 0]);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) assert.equal(at(i, j), at(i + 1, j + 3)); // the diagonal
});

test('a strand dips at both its ends and not in its middle', () => {
  const s = 12, { v, e } = weaveIn(p({ scale: s }), 0, 0, 96, 96), col = (y) => e[y * 96 + 6];
  assert.ok(v[6 * 96 + 6] > 200); // the strand at the corner runs down, over two rows
  assert.ok(col(0) > 200 && col(11) < 20 && col(23) > 200);
});

test('forged: the same every time, in four steps, and nearly all of it covered', () => {
  const a = weaveIn(p({ weave: 1, scale: 6 }), 0, 0, 200, 200).v, b = weaveIn(p({ weave: 1, scale: 6 }), 0, 0, 200, 200).v;
  assert.deepEqual(a, b);
  const seen = new Set(a);
  for (const k of [0, 85, 170, 255]) assert.ok(seen.has(k));
});

test('the weave turns with a panel and runs on over a linked edge', () => {
  // (the join is half way through a strand, not on the line between two)
  // b lies a quarter turn round from a: a's right edge is b's top edge
  const box = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  const region = (id, x, y, w, h) => ({ id, name: id, x, y, w, h, points: box(x, y, w, h) });
  const map = parseRegionMap({ format: 'overspray-regions/1', car: 't', regions: [region('a', 96, 96, 486, 240), region('b', 800, 600, 240, 240)],
    links: [{ a: { region: 'a', from: { x: 582, y: 96 }, to: { x: 582, y: 336 } }, b: { region: 'b', from: { x: 1040, y: 600 }, to: { x: 800, y: 600 } } }] });
  const laid = layPanels(map, ['a', 'b']), s = 12;
  const A = weaveIn(p({ scale: s }), 581, 96, 1, 240, laid).v, B = weaveIn(p({ scale: s }), 800, 600, 240, 1, laid).v;
  let same = 0;
  for (let i = 0; i < 240; i++) if ((A[i] > 127) === (B[239 - i] > 127)) same++;
  assert.ok(same > 170, `${same} of 240`); // a strand's own edge can fall on the join: not all of them
});

test('the strands differ on any finish, stay within the numbers, and are the finish itself at no contrast', () => {
  for (const k of Object.keys(MATERIALS)) {
    const m = resolveParams(k), get = (contrast, v, d) => { let out; carbonSpec({ ...m, contrast })(v, d, (a, b) => { out = [a, b]; }); return out; };
    assert.deepEqual(get(0, 255, 255), [m.met, m.rough]);
    const [a, b] = [get(45, 0, 0), get(45, 255, 0)];
    assert.ok(Math.abs(a[0] - b[0]) > 20 && Math.abs(a[1] - b[1]) > 20, k);
    for (const n of [...get(100, 255, 255), ...get(100, 0, 255)]) assert.ok(n >= 0 && n <= 255);
  }
  assert.equal(Math.abs(carbonTone(255, 255, 0)), 0);
});

test('a finish has carbon or sparkle, reads back as written, and is named by its weave', () => {
  const f = { met: 0, rough: 128, clear: 0, sparkle: null, carbon: { ...CARBON, weave: 1, size: 9 } }, w = writeFinish(f);
  assert.equal(w.material, 'carbon');
  assert.deepEqual(readFinish(w.material, w.params), f);
  assert.equal(finishLabel(w.material, w.params), 'Matte + forged carbon');
  assert.equal(readFinish('matte', null).carbon, undefined);
  assert.equal(readFinish(writeFinish({ ...f, sparkle: { ...SPARKLE } }).material, null).carbon, undefined);
});

test('carbon is kept when the livery is saved, on a layer, the base coat and a colour', async () => {
  const d = createDoc(), l = createFillLayer('#ff0000'), w = writeFinish({ met: 0, rough: 51, clear: 0, carbon: { weave: 1, size: 8, contrast: 60, show: 20 } });
  l.finishOwn = true; l.material = d.baseMaterial = w.material; l.matParams = w.params; d.baseMatParams = w.params;
  d.layers.push(l); d.finishRules = [{ color: '#00ff00', ...w }];
  const back = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(d))));
  for (const [m, q] of [[back.baseMaterial, back.baseMatParams], [back.layers[0].material, back.layers[0].matParams], [back.finishRules[0].material, back.finishRules[0].params]]) assert.deepEqual(readFinish(m, q), readFinish(w.material, w.params));
  assert.deepEqual(cleanFinishRules(d.finishRules)[0].params, w.params);
});
