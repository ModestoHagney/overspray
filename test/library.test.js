import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveIn, sameItems, textSum, itemKey } from '../js/library.js';

const OLD = {
  logos: [{ id: 'g1', name: 'Sponsor', src: 'data:image/png;base64,AAAA' }, { id: 'g2', name: 'Number', src: 'data:image/png;base64,BBBB' }],
  shapes: [{ id: 's1', name: 'Flame', pts: [{ x: 0, y: 0 }] }],
  sets: [{ id: 't1', name: 'Badge', x: 1, y: 2, w: 3, h: 4, thumb: 'data:thumb', layers: [{ type: 'fill' }] }],
  palettes: [{ name: 'Team', colours: [] }],
};
const EMPTY = { logos: [], shapes: [], sets: [], palettes: [] };

test('the old one-record library moves over whole: the list without the data, each item\'s data on its own', () => {
  const { index, bodies } = moveIn(OLD, EMPTY, { g1: { thumb: 'data:small', sum: 'x' } });
  assert.deepEqual(index.logos, [{ id: 'g1', name: 'Sponsor', thumb: 'data:small', sum: 'x' }, { id: 'g2', name: 'Number', thumb: '', sum: textSum('data:image/png;base64,BBBB') }]);
  assert.deepEqual(index.sets, [{ id: 't1', name: 'Badge', x: 1, y: 2, w: 3, h: 4, thumb: 'data:thumb' }]);
  assert.deepEqual(index.shapes, OLD.shapes);
  assert.deepEqual(index.palettes, OLD.palettes);
  assert.deepEqual(bodies, { g1: { src: OLD.logos[0].src }, g2: { src: OLD.logos[1].src }, t1: { layers: OLD.sets[0].layers } });
  assert.ok(!JSON.stringify(index).includes('base64,AAAA')); // no picture data in the list
});

test('a move run again (cut off, or a tab on the old version saved since) adds only what is new', () => {
  const first = moveIn(OLD, EMPTY).index;
  const later = { ...OLD, logos: [{ id: 'g3', name: 'New', src: 'data:new' }, ...OLD.logos], palettes: [...OLD.palettes, { name: 'Other', colours: [] }] };
  const { index, bodies } = moveIn(later, first);
  assert.deepEqual(index.logos.map(x => x.id), ['g1', 'g2', 'g3']);
  assert.deepEqual(Object.keys(bodies), ['g3']);
  assert.deepEqual(index.palettes.map(p => p.name), ['Team', 'Other']);
  assert.equal(index.shapes.length, 1);
});

test('items without an id or without their data are not moved', () => {
  const { index, bodies } = moveIn({ logos: [{ name: 'no id', src: 'data:a' }, { id: 'g9', name: 'no src' }], sets: [{ id: 't9' }], shapes: [null] }, EMPTY);
  assert.deepEqual([index.logos, index.sets, index.shapes, bodies], [[], [], [], {}]);
});

test('sameItems tells whether the old record changed after it was read', () => {
  assert.ok(sameItems(OLD, structuredClone(OLD)));
  assert.ok(!sameItems(OLD, { ...OLD, logos: OLD.logos.slice(1) }));
});

test('textSum: the same data gives the same sum, other data another', () => {
  assert.equal(textSum('data:abc'), textSum('data:abc'));
  assert.notEqual(textSum('data:abc'), textSum('data:abd'));
  assert.equal(itemKey('g1'), 'library:g1');
});
