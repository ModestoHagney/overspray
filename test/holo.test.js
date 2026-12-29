import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
const { holoTile, holoShare } = await import('../js/holo.js');
const { cleanFinishRules, createDoc, createFillLayer, serializeDoc, deserializeDoc } = await import('../js/engine.js');
const { readFinish, writeFinish, finishLabel, HOLO, SPARKLE } = await import('../js/finish.js');

const silver = ({ rgba }) => { let n = 0; for (let i = 0; i < rgba.length; i += 4) if (rgba[i] === 226 && rgba[i + 1] === 229 && rgba[i + 2] === 234) n++; return n; };

test('the chips cover the share asked for, from half to 95%', () => {
  assert.equal(holoShare(1), 0.5);
  assert.equal(holoShare(10), 0.95);
  for (const style of [0, 1, 2]) for (const level of [1, 7, 10]) {
    const t = holoTile({ style, level });
    assert.equal(silver(t), t.N * t.N - Math.round(holoShare(level) * t.N * t.N), `${style} ${level}`);
  }
});

test('the rainbow repeats, with no step where it starts again', () => {
  const { N, rgba, rough } = holoTile({ style: 3 }), at = (x, y) => [...rgba.subarray(((y % N) * N + x % N) * 4, ((y % N) * N + x % N) * 4 + 3)];
  for (let x = 0; x < N; x++) {
    const a = at(x, 0), b = at(x + 1, 0);
    assert.ok(a.every((v, k) => Math.abs(v - b[k]) < 14), `${x}: ${a} ${b}`);
  }
  assert.deepEqual(at(5, 0), at(0, 5)); // slanted
  assert.ok(rough.every(r => r === 10));
});

test('a finish reads back as written, and its three numbers wait under it', () => {
  const w = writeFinish({ met: 230, rough: 102, clear: 0, sparkle: null, holo: { style: 2, level: 12 } });
  assert.equal(w.material, 'holo');
  assert.equal(finishLabel(w.material, w.params), 'Holographic');
  const f = readFinish(w.material, w.params);
  assert.deepEqual(f.holo, { style: 2, level: 10 });
  assert.equal(writeFinish({ ...f, holo: null }).material, 'metallic');
  assert.equal(readFinish('gloss', null).holo, undefined);
  assert.equal(writeFinish({ ...f, sparkle: { ...SPARKLE }, holo: null }).material, 'flake');
});

test('it is kept when the livery is saved, on a layer, the base coat and a colour', async () => {
  const d = createDoc(), l = createFillLayer('#ff0000'), w = writeFinish({ met: 0, rough: 51, clear: 0, holo: { ...HOLO, style: 3 } });
  Object.assign(l, { material: w.material, matParams: w.params, finishOwn: true });
  d.layers.push(l);
  Object.assign(d, { baseMaterial: w.material, baseMatParams: w.params, finishRules: [{ color: '#00ff00', material: w.material, params: w.params }] });
  const back = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(d))));
  assert.deepEqual(back.layers[0].matParams, w.params);
  assert.deepEqual(back.baseMatParams, w.params);
  assert.deepEqual(cleanFinishRules(back.finishRules)[0].params, w.params);
});
