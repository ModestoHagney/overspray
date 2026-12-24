import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readKit, kitColours, kitVariant, kitLayers } from '../js/logos.js';

const jim = () => readKit(JSON.parse(readFileSync(new URL('../logos/jim/logo.json', import.meta.url))), 'jim');
const measure = (text, size) => text.length * size / 2; // any fixed width will do

test('every kit in the list can be read, and its pictures are there', () => {
  for (const id of JSON.parse(readFileSync(new URL('../logos/index.json', import.meta.url)))) {
    const kit = readKit(JSON.parse(readFileSync(new URL(`../logos/${id}/logo.json`, import.meta.url))), id);
    for (const p of kit.parts) assert.ok(readFileSync(new URL(`../logos/${id}/${p.file}`, import.meta.url)).length);
  }
});

test('a kit with a part in an unknown colour is refused', () => {
  const data = JSON.parse(readFileSync(new URL('../logos/jim/logo.json', import.meta.url)));
  data.parts[0].colour = 'hat';
  assert.throws(() => readKit(data, 'jim'), /part/);
});

test("Jim's: two pictures and two words, centred on the middle given", () => {
  const kit = jim(), mid = { x: 1024, y: 1024 };
  const ls = kitLayers(kit, { texts: ["Jim's", 'Mowing'] }, mid, measure);
  assert.deepEqual(ls.map((l) => l.kind), ['part', 'part', 'word', 'word']);
  assert.equal(ls[0].colour, '#007736');
  assert.equal(ls[1].colour, '#fdddb7');
  const ox = 1024 - kit.w / 2, oy = 1024 - kit.h / 2;
  assert.equal(ls[0].x, ox + 291 + 387 / 2);
  // "Jim's" ends where the kit says, whatever its width; the service starts where it says
  assert.equal(ls[2].x + measure("Jim's", 135) / 2, ox + 318);
  assert.equal(ls[3].x - measure('Mowing', 135) / 2, ox + 142);
  assert.equal(ls[3].y, oy + 373 + 135 / 2);
  assert.equal(ls[3].name, 'Mowing');
});

test('colours picked replace the starting ones; no service leaves just the name', () => {
  const kit = jim();
  const ls = kitLayers(kit, { texts: ["Jim's", '  '], colours: { ...kitColours(kit), skin: '#c08050', words: 'nope' } }, { x: 0, y: 0 }, measure);
  assert.equal(ls.length, 3);
  assert.equal(ls[1].colour, '#c08050');
  assert.equal(ls[2].colour, '#007736'); // not a colour: the kit's own
});

test('a name typed in place of the kit\'s still ends where the kit says', () => {
  const kit = jim(), ox = -kit.w / 2;
  const ls = kitLayers(kit, { texts: ["Bob's", 'Fencing'] }, { x: 0, y: 0 }, measure);
  assert.equal(ls[2].text, "Bob's");
  assert.equal(ls[2].x + measure("Bob's", 135) / 2, ox + 318);
  assert.equal(ls[3].text, 'Fencing');
});

test('a kit in more than one form gives the parts of the one asked for', () => {
  const kit = readKit(JSON.parse(readFileSync(new URL('../logos/overspray/logo.json', import.meta.url))), 'overspray');
  assert.deepEqual(kit.variants.map((v) => v.name), ['Logo and name', 'Just the name', 'Just the logo']);
  assert.equal(kitLayers(kitVariant(kit, 1), {}, { x: 0, y: 0 }, measure).length, 1);
  const bad = { name: 'X', colours: [{ key: 'a', hex: '#000000' }], variants: [{ name: 'One', w: 1, h: 1, parts: [{ file: 'a.png', colour: 'zz', x: 0, y: 0, w: 1, h: 1 }] }] };
  assert.throws(() => readKit(bad, 'x'), /part/);
});

test('a locked logo may be a picture with no colours to pick, and keeps the ones it has', () => {
  const part = { file: 'a.png', x: 0, y: 0, w: 10, h: 10 }, plain = { name: 'X', w: 10, h: 10, parts: [part] };
  assert.throws(() => readKit(plain, 'x'), /colour/);
  const kit = readKit({ ...plain, locked: true }, 'x');
  assert.equal(kitLayers(kit, {}, { x: 0, y: 0 }, measure)[0].colour, undefined);
  const two = readKit({ ...plain, locked: true, colours: [{ key: 'a', hex: '#112233' }], parts: [{ ...part, colour: 'a' }] }, 'x');
  assert.equal(kitLayers(two, { colours: { a: '#ffffff' } }, { x: 0, y: 0 }, measure)[0].colour, '#112233');
  assert.throws(() => readKit({ ...plain, locked: true, parts: [{ ...part, colour: 'zz' }] }, 'x'), /part/);
});
