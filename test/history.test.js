import test from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack, tidy } from '../js/history.js';

// a picture as a livery saves it: a long data URL, different for each n
const pic = (n) => 'data:image/png;base64,' + String(n).padStart(4, '0').repeat(300);

test('undo snapshots keep their pictures through a tidy-up that renumbers the shared ones', () => {
  const logo = pic('logo'); // in every step, as a logo that never changes would be
  const docs = Array.from({ length: 130 }, (_, i) => ({ name: 'step ' + i, layers: [{ src: logo }, { src: pic(i), text: 'short' }] }));
  const undo = docs.map(pack);
  assert.ok(undo[0].length < 1024, 'long strings are swapped for stand-ins');
  // the oldest steps fall off (as past the 40-step limit), and one is kept for redo
  const kept = undo.slice(90, 129), redo = [undo[129]];
  tidy([kept, redo]);
  assert.deepEqual([...kept, ...redo].map(unpack), docs.slice(90));
  // a step packed after the tidy-up still shares the logo and comes back whole
  const next = { name: 'next', layers: [{ src: logo }, { src: pic(999) }] };
  assert.deepEqual(unpack(pack(next)), next);
});
