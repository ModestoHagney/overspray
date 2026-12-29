import test from 'node:test';
import assert from 'node:assert/strict';

// engine.js makes its canvases when loaded; nothing here draws, so a stand-in will do
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };

const { createDoc, createFillLayer, serializeDoc, deserializeDoc } = await import('../js/engine.js');

// Three shapes, the first and last in a group "Front". Shapes load without a
// browser Image, so they are what these tests save and load.
function grouped() {
  const doc = createDoc();
  doc.layers = ['#111111', '#222222', '#333333'].map((color, i) => ({ ...createFillLayer(color), id: `S${i + 1}`, name: `s${i + 1}` }));
  doc.groups = [{ id: 'front', name: 'Front', collapsed: false, turn: 30 }];
  doc.layers[0].groupId = doc.layers[2].groupId = 'front';
  return doc;
}
const membership = (doc) => doc.layers.map(l => [l.id, l.groupId]);

test('a new livery has no groups', () => {
  assert.deepEqual(createDoc().groups, []);
});

test('groups and who is in them come back after saving and loading', async () => {
  const back = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(grouped()))));
  assert.deepEqual(back.groups, [{ id: 'front', name: 'Front', collapsed: false, turn: 30 }]);
  assert.deepEqual(membership(back), [['S1', 'front'], ['S2', null], ['S3', 'front']]);
});

test('a group left with no layers is dropped, and so is one named twice (the first stays)', async () => {
  const data = serializeDoc(grouped());
  data.groups.push({ id: 'front', name: 'Again', collapsed: true }, { id: 'rear', name: 'Rear' });
  const back = await deserializeDoc(data);
  assert.deepEqual(back.groups.map(g => g.name), ['Front']);
  data.layers = data.layers.filter(l => !l.groupId);
  assert.deepEqual((await deserializeDoc(data)).groups, []);
});

test('a layer naming a group that is not saved ends up in no group', async () => {
  const data = serializeDoc(grouped());
  data.groups = [];
  const back = await deserializeDoc(data);
  assert.deepEqual(back.groups, []);
  assert.ok(back.layers.every(l => l.groupId === null));
});

test('a save from before groups loads every layer, in no group', async () => {
  const data = serializeDoc(grouped());
  delete data.groups;
  data.layers.forEach(l => delete l.groupId);
  const back = await deserializeDoc(data);
  assert.deepEqual(membership(back), [['S1', null], ['S2', null], ['S3', null]]);
  assert.deepEqual(back.groups, []);
});

test('a group without a name is called "Group"; a bad group record is skipped', async () => {
  const data = serializeDoc(grouped());
  data.groups = [null, { name: 'no id' }, { id: 'front', name: '' }];
  assert.deepEqual((await deserializeDoc(data)).groups, [{ id: 'front', name: 'Group', collapsed: false }]);
});

// ---------- a group's own look (js/group.js) ----------
globalThis.DOMMatrix ??= class { // as much of one as layerMatrix uses
  constructor() { [this.a, this.b, this.c, this.d, this.e, this.f] = [1, 0, 0, 1, 0, 0]; }
  by(m) { const [a, b, c, d, e, f] = times([this.a, this.b, this.c, this.d, this.e, this.f], m); return Object.assign(new DOMMatrix(), { a, b, c, d, e, f }); }
  translate(x, y) { return this.by([1, 0, 0, 1, x, y]); }
  rotate(t) { const r = t * Math.PI / 180; return this.by([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]); }
  scale(x, y = x) { return this.by([x, 0, 0, y, 0, 0]); }
};
const { hasLook, startGroups, endGroups, maskFollows, movedBy, times, copyLook } = await import('../js/group.js');
const pic = (id, more = {}) => ({ id, type: 'image', img: { width: 10, height: 10 }, groupId: 'g', visible: true, x: 100, y: 100, scale: 1, rotation: 0, ...more });
const still = [1, 0, 0, 1, 0, 0];
const close = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${a} is not ${b}`));

test('a group\'s blend and opacity are saved, and what is not one is left out', async () => {
  const d = grouped();
  Object.assign(d.groups[0], { blend: 'multiply', opacity: 0.5 });
  const [g] = (await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(d))))).groups;
  assert.deepEqual([g.blend, g.opacity], ['multiply', 0.5]);
  Object.assign(d.groups[0], { blend: 'nonsense', opacity: 1 });
  const [h] = (await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(d))))).groups;
  assert.deepEqual([h.blend, h.opacity], [undefined, undefined]);
});

test('only a group whose look changes something is painted as one picture', () => {
  const set = (g, ...ls) => startGroups({ groups: [{ id: 'g', ...g }], layers: ls }).layers[0].groupSet;
  assert.equal(set({}, pic('a')), undefined);
  assert.equal(set({ blend: 'normal' }, pic('a')), undefined, 'nothing in it blends');
  assert.equal(set({ blend: 'normal' }, pic('a', { blend: 'multiply' })).through, false);
  assert.equal(set({ opacity: 0.5 }, pic('a', { blend: 'multiply' })).through, true, 'Pass through: they reach what is under it');
  assert.equal(set({ blend: 'screen' }, pic('a')).blend, 'screen');
  assert.equal(set({ mask: { img: {}, src: 'x', m: still, off: true } }, pic('a')), undefined, 'a mask turned off');
  assert.ok(hasLook({ id: 'g', opacity: 0.5 }) && !hasLook({ id: 'g' }) && !hasLook({ id: 'parts', opacity: 0.5 }));
});

test('a mask goes with its group, however that is moved, and not with one layer', () => {
  const a = pic('a'), b = pic('b', { x: 200 }), g = { id: 'g', mask: { img: {}, src: 'x', m: still } }, d = { groups: [g], layers: [a, b] };
  maskFollows(d);
  a.x += 30; b.x += 30;
  maskFollows(d);
  close(g.mask.m, [1, 0, 0, 1, 30, 0]);
  a.y += 50;
  maskFollows(d);
  close(g.mask.m, [1, 0, 0, 1, 30, 0]);
  // a quarter turn of both about 0,0
  for (const l of [a, b]) { [l.x, l.y] = [-l.y, l.x]; l.rotation += 90; }
  maskFollows(d);
  close(g.mask.m, [0, 1, -1, 0, 0, 30]);
  close(copyLook(g, [1, 0, 0, 1, 5, 6]).mask.m, [0, 1, -1, 0, 5, 36]);
});

test('a mirrored layer in a masked group is cut on its own side', () => {
  const start = startGroups({ groups: [{ id: 'g', mask: { img: {}, src: 'x', m: still } }], layers: [pic('a'), pic('b'), pic('c', { groupId: null })] });
  const [a, b, c] = start.layers, over = (l) => ({ ...l, id: l.id + '~m', groupId: null, y: 900 });
  const end = endGroups({ ...start, layers: [a, over(a), b, over(b), c] }).layers;
  assert.deepEqual(end.map(l => l.id), ['a', 'b', 'a~m', 'b~m', 'c']);
  assert.equal(end[2].groupSet, end[3].groupSet, 'and that side is one picture too');
  close(end[2].groupSet.mask.m, [1, 0, 0, 1, 0, 800]);
  close(end[0].groupSet.mask.m, still);
  assert.doesNotThrow(() => JSON.stringify(end));
});

test('one move after another, and the move between two places', () => {
  const was = [2, 0, 0, 3, 5, 6], now = [0, 1, -1, 0, 50, 60];
  close(times(movedBy(was, now), was), now);
  assert.equal(movedBy([0, 0, 0, 0, 1, 1], now), null);
});
