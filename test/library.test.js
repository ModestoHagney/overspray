import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveIn, leftBehind, withoutItems, sameItems, textSum, itemKey, libraryFile, readLibraryFile } from '../js/library.js';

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

test('a library file holds every item with its data, and reads back into the same library elsewhere', () => {
  const { index, bodies } = moveIn(OLD, EMPTY);
  const file = JSON.parse(JSON.stringify(libraryFile(index, bodies)));
  assert.equal(file.overspray, 'library');
  assert.deepEqual(file.logos, [{ id: 'g1', name: 'Sponsor', src: OLD.logos[0].src }, { id: 'g2', name: 'Number', src: OLD.logos[1].src }]);
  assert.deepEqual(file.sets[0].layers, OLD.sets[0].layers);
  const there = moveIn(readLibraryFile(file), EMPTY);
  assert.deepEqual(there.index.logos.map((x) => x.id), ['g1', 'g2']);
  assert.deepEqual(Object.keys(there.bodies).sort(), ['g1', 'g2', 't1']);
});

test('an item whose data is gone is left out of the file', () => {
  const { index } = moveIn(OLD, EMPTY);
  const file = libraryFile(index, { g2: { src: 'data:image/png;base64,BBBB' } });
  assert.deepEqual(file.logos.map((x) => x.id), ['g2']);
  assert.deepEqual(file.sets, []);
});

test('bringing a file in twice, or a picture already kept under another id, adds nothing twice', () => {
  const have = moveIn(OLD, EMPTY).index;
  const again = moveIn(readLibraryFile(libraryFile(have, { g1: { src: OLD.logos[0].src }, g2: { src: OLD.logos[1].src }, t1: { layers: [] } })), have);
  assert.deepEqual(Object.keys(again.bodies), []);
  const copy = moveIn({ logos: [{ id: 'g9', name: 'Same', src: OLD.logos[0].src }] }, have);
  assert.deepEqual(Object.keys(copy.bodies), []);
});

test('a file is checked item by item: web pictures, odd ids and broken shapes are dropped', () => {
  assert.equal(readLibraryFile({ overspray: 'palette' }), null);
  assert.equal(readLibraryFile(null), null);
  const got = readLibraryFile({
    overspray: 'library',
    logos: [{ id: 'g1', name: 'Ok', src: 'data:image/png;base64,AA' }, { id: 'g2', src: 'https://example.com/a.png' }, { id: 'index', src: 'data:image/png;base64,AA' }, { id: 'g3', src: 'data:text/html,<b>' }],
    shapes: [{ id: 's1', name: 'Box', shape: 'ellipse', w: 10, h: 5 }, { id: 's2', w: '"><script>', h: 5 }, { id: 's3', shape: '"><x', w: 1, h: 1 },
      { id: 's4', w: 9, h: 9, pts: [{ x: 0, y: 0 }, { x: 1, y: 0, c: { x: 'a' } }, { x: 1, y: 1 }, { x: 'bad' }] }],
    sets: [{ id: 't1', name: 'Set', x: 0, y: 0, w: 1, h: 1, thumb: 'https://example.com/t.png', layers: [] }, { id: 't2', x: 0, y: 0, w: 1, layers: [] }],
  }, { ellipse: 'Ellipse' });
  assert.deepEqual(got.logos.map((x) => x.id), ['g1']);
  assert.deepEqual(got.shapes.map((x) => [x.id, x.shape]), [['s1', 'ellipse'], ['s3', 'rect'], ['s4', 'path']]);
  assert.deepEqual(got.shapes[2].pts, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]);
  assert.deepEqual(got.sets.map((x) => [x.id, x.thumb]), [['t1', '']]);
});

test('an old copy with everything in the library too has nothing left behind', () => {
  const { index } = moveIn(OLD, EMPTY);
  assert.deepEqual(leftBehind(OLD, index), EMPTY);
});

test('what the library is missing is found, in full, and nothing else', () => {
  const { index } = moveIn(OLD, EMPTY);
  const have = { ...index, logos: index.logos.slice(1), shapes: [], palettes: [] };
  assert.deepEqual(leftBehind(OLD, have).logos.map((x) => [x.id, x.src]), [['g1', OLD.logos[0].src]]);
  assert.deepEqual(leftBehind(OLD, have).shapes, OLD.shapes);
  assert.deepEqual(leftBehind(OLD, have).palettes, OLD.palettes);
  assert.deepEqual(leftBehind(OLD, have).sets, []);
});

test('a listed item with nothing behind it counts as missing, and putting it back lists it once', () => {
  const { index } = moveIn(OLD, EMPTY), gone = new Set(['t1']);
  assert.deepEqual(leftBehind(OLD, index, gone).sets, OLD.sets);
  const back = moveIn(OLD, withoutItems(index, gone));
  assert.deepEqual(back.index.sets.map((x) => x.id), ['t1']);
  assert.deepEqual(back.bodies, { t1: { layers: OLD.sets[0].layers } });
});

test('stickers go out in the library file and come in elsewhere; one without its layers is left out', () => {
  const doc = { format: 'overspray/1', layers: [{ type: 'fill' }] };
  const lib = { ...EMPTY, stickers: [{ id: 'k1', name: 'First', by: 'Sam', w: 20, h: 10, thumb: 'data:image/png;base64,AA', updatedAt: 5 }, { id: 'k2', name: 'Lost', w: 1, h: 1 }] };
  const file = JSON.parse(JSON.stringify(libraryFile(lib, { k1: { doc }, k2: null })));
  assert.deepEqual(file.stickers.map((x) => x.id), ['k1']);
  const { index, bodies } = moveIn(readLibraryFile(file), EMPTY);
  assert.deepEqual(index.stickers, [lib.stickers[0]]);
  assert.deepEqual(bodies, { k1: { doc } });
  assert.equal(moveIn(readLibraryFile(file), index).index.stickers.length, 1); // not twice
  assert.deepEqual(readLibraryFile({ ...file, stickers: [{ ...file.stickers[0], doc: { layers: [] } }, { ...file.stickers[0], id: 'x' }] }).stickers, []);
});

test('moving older items in keeps the stickers already there', () => {
  assert.deepEqual(moveIn(OLD, { ...EMPTY, stickers: [{ id: 'k1' }] }).index.stickers, [{ id: 'k1' }]);
});
