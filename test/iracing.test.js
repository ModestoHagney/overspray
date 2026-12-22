import test from 'node:test';
import assert from 'node:assert/strict';

// iracing.js pulls in engine.js, which makes scratch canvases at module
// scope; stub just enough DOM for the import (see engine.test.js).
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => null }),
};
const { paintFilenames, validCustid, matchCar, backupOriginals, nextLivePart, templateTarget } = await import('../js/iracing.js');

test('paintFilenames: car paint and its spec map', () => {
  assert.deepEqual(paintFilenames({ target: 'car', customNumber: false }, '123456'), ['car_123456.tga', 'car_spec_123456.tga']);
});

test('paintFilenames: a custom-number paint uses the car_num_ prefix, same spec name', () => {
  assert.deepEqual(paintFilenames({ target: 'car', customNumber: true }, '123456'), ['car_num_123456.tga', 'car_spec_123456.tga']);
});

test('paintFilenames: helmets and suits have no spec map', () => {
  assert.deepEqual(paintFilenames({ target: 'helmet' }, '7'), ['helmet_7.tga', null]);
  assert.deepEqual(paintFilenames({ target: 'suit' }, '7'), ['suit_7.tga', null]);
});

test('templateTarget: a helmet or suit template is told by its name', () => {
  for (const n of ['Helmet', 'Helmet (1)', 'my_helmet_2026']) assert.equal(templateTarget(n), 'helmet', n);
  for (const n of ['Driver Suit', 'driver_suit']) assert.equal(templateTarget(n), 'suit', n);
  for (const n of ['Porsche 992.2', 'template_P9922', 'Pursuit', '']) assert.equal(templateTarget(n), 'car', n);
});

test('validCustid: digits only', () => {
  assert.equal(validCustid('123456'), true);
  assert.equal(validCustid(' 123456 '), true);
  for (const bad of ['', null, undefined, '12a', 'car', '12 34']) assert.equal(validCustid(bad), false);
});

test('matchCar: the template\'s name finds its car folder, and says when it cannot tell', () => {
  const folders = ['bmwm4gt3', 'bmwm4gt4', 'ferrari488gt3', 'ferrari488gt3evo', 'hyundaielantracn7', 'hyundaivelostern', 'mx5 cup', 'mx5 mx52016', 'porsche992cup', 'rt2000'];
  assert.equal(matchCar('Hyundai Veloster N', folders).car, 'hyundaivelostern');
  assert.equal(matchCar('BMW_M4_GT3_template.psd', folders).car, 'bmwm4gt3');
  assert.equal(matchCar('Ferrari 488 GT3 Evo', folders).car, 'ferrari488gt3evo'); // the longer whole name wins
  assert.equal(matchCar('Porsche 911 GT3 Cup (992)', folders).car, 'porsche992cup');
  const lost = matchCar('Skip Barber Formula 2000', folders);
  assert.equal(lost.car, null);                        // nothing close: it is asked for
  assert.equal(lost.ranked.length, folders.length);    // with every folder listed, nearest first
  assert.equal(matchCar('untitled livery', folders).car, null);
  assert.equal(matchCar('anything', []).car, null);
});

// a folder in memory, with just the calls persist.js makes on a real one
function fakeFolder() {
  const files = new Map(), dirs = new Map();
  return {
    files,
    async getFileHandle(name, { create } = {}) {
      if (!files.has(name) && !create) throw new Error('NotFound');
      return { getFile: async () => files.get(name), createWritable: async () => ({ write: async (b) => files.set(name, b), close: async () => {}, abort: async () => {} }) };
    },
    async getDirectoryHandle(name, { create } = {}) {
      if (!dirs.has(name) && !create) throw new Error('NotFound');
      if (!dirs.has(name)) dirs.set(name, fakeFolder());
      return dirs.get(name);
    },
  };
}

test('backupOriginals: the paint that was there first is kept, and never overwritten by a later save', async () => {
  const car = fakeFolder();
  car.files.set('car_1.tga', 'trading paints');
  assert.equal(await backupOriginals(car, ['car_1.tga', 'car_spec_1.tga']), true);
  car.files.set('car_1.tga', 'overspray');
  assert.equal(await backupOriginals(car, ['car_1.tga', 'car_spec_1.tga']), false);
  const kept = (await car.getDirectoryHandle('overspray-backup')).files;
  assert.equal(kept.get('car_1.tga'), 'trading paints');
  assert.equal(kept.has('car_spec_1.tga'), false); // nothing was there to keep
});

test('nextLivePart: the screen paint first, then the high-quality paint, then the spec map', () => {
  assert.equal(nextLivePart({ quick: true, full: true, spec: true }), 'quick');
  assert.equal(nextLivePart({ quick: false, full: true, spec: true }), 'paint');
  assert.equal(nextLivePart({ quick: false, full: false, spec: true }), 'spec'); // the Spec tab: the paint did not change
  assert.equal(nextLivePart({ quick: false, full: false, spec: false }), null);
});
