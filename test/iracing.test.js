import test from 'node:test';
import assert from 'node:assert/strict';

// iracing.js pulls in engine.js, which makes scratch canvases at module
// scope; stub just enough DOM for the import (see engine.test.js).
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => null }),
};
const { paintFilenames, validCustid, matchCar, backupOriginals, nextLivePart, templateTarget, keepPaint, putPaintBack, whenFree } = await import('../js/iracing.js');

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

// a folder: { [name]: { text, at } }
const folder = (files) => ({
  files,
  async getFileHandle(name, { create } = {}) {
    if (!files[name] && !create) throw Object.assign(new Error('no'), { name: 'NotFoundError' });
    if (files[name] === 'locked') throw Object.assign(new Error('locked'), { name: 'NotReadableError' });
    let next;
    return {
      getFile: async () => Object.assign(new Blob([files[name].text]), { lastModified: files[name].at }),
      createWritable: async () => ({ write: async (b) => { next = await b.text(); }, close: async () => { files[name] = { text: next, at: 999 }; }, abort: async () => {} }),
    };
  },
  async removeEntry(name) { delete files[name]; },
});

test('after a review the driver has their own files again, and none that were not there', async () => {
  const dir = folder({ 'car_1.tga': { text: 'mine', at: 1 } });
  const kept = await keepPaint(dir, ['car_1.tga', 'car_spec_1.tga', null]);
  dir.files['car_1.tga'] = { text: 'map', at: 5 }; dir.files['car_spec_1.tga'] = { text: 'map', at: 6 };
  assert.deepEqual(await putPaintBack(dir, 'mx5', kept, { 'car_1.tga': 5, 'car_spec_1.tga': 6 }), []);
  assert.deepEqual(Object.keys(dir.files), ['car_1.tga']);
  assert.equal(dir.files['car_1.tga'].text, 'mine');
});

test('a file changed since the review, or never written by it, is left alone', async () => {
  const dir = folder({ 'car_1.tga': { text: 'mine', at: 1 }, 'car_spec_1.tga': { text: 'mine too', at: 1 } });
  const kept = await keepPaint(dir, ['car_1.tga', 'car_spec_1.tga']);
  dir.files['car_1.tga'] = { text: 'newer', at: 9 };
  assert.deepEqual(await putPaintBack(dir, 'mx5', kept, { 'car_1.tga': 5 }), ['car_1.tga']);
  assert.equal(dir.files['car_1.tga'].text, 'newer');
  assert.equal(dir.files['car_spec_1.tga'].at, 1);
});

test('a file that is there but cannot be read stops the review from starting, and is not taken for missing', async () => {
  await assert.rejects(keepPaint(folder({ 'car_1.tga': 'locked' }), ['car_1.tga']), /locked/);
});

test('a busy file is tried again, up to a limit; any other error is not', async () => {
  const failing = (times, name) => { let n = 0; return { run: async () => { n++; if (n <= times) throw Object.assign(new Error('x'), { name }); return n; }, tries: () => n }; };
  assert.equal(await whenFree(failing(3, 'InvalidStateError').run, 5, 1), 4);
  const stuck = failing(99, 'InvalidStateError');
  await assert.rejects(whenFree(stuck.run, 5, 1), { name: 'InvalidStateError' });
  assert.equal(stuck.tries(), 6);
  const other = failing(1, 'QuotaExceededError');
  await assert.rejects(whenFree(other.run, 5, 1), { name: 'QuotaExceededError' });
  assert.equal(other.tries(), 1);
});
