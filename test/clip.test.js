import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
const { clipBase, clipBelow, reclip, startClips, endClips } = await import('../js/clip.js');
const { createDoc, createFillLayer, serializeDoc, deserializeDoc } = await import('../js/engine.js');
const { PARTS } = await import('../js/pieces.js');

const layer = (id, more = {}) => Object.assign(createFillLayer('#ff0000'), { id, name: id }, more);
const doc = (...layers) => Object.assign(createDoc(), { layers });

test('a layer is clipped to the one it names, only while that is there and under it', () => {
  const a = layer('a'), b = layer('b', { clipTo: 'a' }), c = layer('c', { clipTo: 'b' });
  assert.equal(clipBase([a, b], b), a);
  assert.equal(clipBase([b, a], b), null, 'above it now');
  assert.equal(clipBase([b], b), null, 'gone');
  assert.equal(clipBase([a, b, c], c), a, 'one that is clipped itself passes it on');
  assert.equal(clipBase([a], a), null);
});

test('clipping takes the nearest layer that can be clipped to, and shares it when that is clipped already', () => {
  const a = layer('a'), b = layer('b', { clipTo: 'a' }), area = layer('area', { specOnly: true }), part = layer('part', { groupId: PARTS }), c = layer('c'), d = layer('d');
  const l = doc(a, b, area, part, c, d);
  assert.equal(clipBelow(l, [c]), a);
  assert.equal(clipBelow(l, [c, d]), a, 'several: what is under the lowest');
  assert.equal(clipBelow(l, [d]), c);
  assert.equal(clipBelow(l, [a]), null);
  assert.equal(clipBelow(l, [area]), null);
});

test('it is saved with the livery, and copies made together stay clipped to one another', async () => {
  const back = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(doc(layer('a'), layer('b', { clipTo: 'a' }))))));
  assert.equal(back.layers[1].clipTo, 'a');
  assert.equal(back.layers[0].clipTo, undefined);
  const made = [layer('a2'), layer('b2', { clipTo: 'a' }), layer('c2', { clipTo: 'else' })];
  reclip(made, ['a', 'b', 'c']);
  assert.deepEqual(made.map(l => l.clipTo), [undefined, 'a2', 'else']);
});

test('every piece the bottom layer becomes is what the others are cut by', () => {
  const l = doc(layer('a'), layer('b', { clipTo: 'a' }), layer('c'));
  const start = startClips(l), [a, b, c] = start.layers;
  assert.ok(b.clipOn && a.clipSet === b.clipSet && !c.clipSet);
  const end = endClips({ ...start, layers: [a, { ...a, id: 'a~m' }, b, c] });
  assert.deepEqual(b.clipSet.layers.map(x => x.id), ['a', 'a~m']);
  assert.equal(end.layers.length, 4);
  assert.doesNotThrow(() => JSON.stringify(b), 'summed up as text while something is dragged');
  assert.equal(startClips(doc(layer('a'))).layers[0].clipSet, undefined);
});

test('hiding the bottom layer hides what is clipped to it; painted without it, it still cuts', () => {
  const a = layer('a', { visible: false }), b = layer('b', { clipTo: 'a' });
  assert.equal(startClips(doc(a, b)).layers[1].visible, false);
  a.visible = true;
  const start = startClips(doc(b), [a, b]), end = endClips(start);
  assert.deepEqual(end.layers.map(x => x.id), ['b']);
  assert.deepEqual(end.layers[0].clipSet.layers.map(x => x.id), ['a']);
});
