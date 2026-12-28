import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
const { BLENDS, cleanBlend, blendFrom, keepsFinish } = await import('../js/blend.js');
const { readXcf } = await import('../js/xcf.js');
const { createDoc, createFillLayer, addInto } = await import('../js/engine.js');
const { finishSpec, finishList, setRule, withFinishes } = await import('../js/finish.js');

createRequire(import.meta.url)('../js/vendor/ag-psd.min.js'); // it leaves itself on globalThis
const { agPsd } = globalThis;
const imageData = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
agPsd.initializeCanvas((width, height) => ({ width, height, getContext: () => ({ createImageData: imageData }) }), imageData);

test('every blend offered is one a PSD can name, and comes back as itself', () => {
  const ids = BLENDS.flat().map(([id]) => id);
  const names = ids.map(id => (id === 'lighter' ? 'linear dodge' : id.replace(/-/g, ' ')));
  const file = agPsd.writePsd({ width: 4, height: 4, children: names.map(n => ({ name: n, blendMode: n, imageData: imageData(4, 4) })) });
  const back = agPsd.readPsd(file, { useImageData: true }).children;
  assert.deepEqual(back.map(l => blendFrom(l.blendMode)), ids);
});

test('Normal is null, and one Overspray does not have is undefined, to be counted', () => {
  assert.equal(blendFrom('normal'), null);
  assert.equal(blendFrom(undefined), null);
  for (const n of ['dissolve', 'linear burn', 'vivid light', 'subtract', 'other']) assert.equal(blendFrom(n), undefined, n);
  assert.equal(cleanBlend('source-out'), null);
});

test('a GIMP file\'s blends are read by their numbers, old and new', async () => {
  // a file GIMP saved, with the one Multiply layer in it set to each mode in turn
  const file = readFileSync(new URL('./fixtures/rgb.xcf', import.meta.url));
  const at = file.indexOf(Buffer.from([0, 0, 0, 7, 0, 0, 0, 4, 0, 0, 0, 30])) + 8;
  assert.ok(at > 8);
  for (const [mode, want] of [[4, 'screen'], [5, 'soft-light'], [23, 'overlay'], [31, 'screen'], [33, 'lighter'], [35, 'darken'], [42, 'color-dodge'], [43, 'color-burn'], [45, 'soft-light'], [52, 'exclusion'], [28, null], [34, undefined], [48, undefined]]) {
    file.writeUInt32BE(mode, at);
    const shade = (await readXcf(file)).children[1].children[1];
    assert.equal(blendFrom(shade.blendMode), want, String(mode));
  }
});

test('a blended layer keeps the finish under it unless it has its own', () => {
  const d = createDoc(), plain = createFillLayer('#111214'), over = Object.assign(createFillLayer('#d7263d'), { blend: 'overlay' });
  d.layers.push(plain, over);
  setRule(d, '#d7263d', 'chrome');
  assert.ok(keepsFinish(over) && !keepsFinish(plain));
  assert.equal(finishSpec(d, over).material, 'gloss', 'its colour is not what shows, so the rule for it is not taken');
  assert.equal(withFinishes(d).layers[1], over);
  assert.ok(!finishList(d).some(f => f.colour === '#d7263d'), 'nor is that colour listed');
  Object.assign(over, { finishOwn: true, material: 'matte' });
  assert.ok(!keepsFinish(over));
  assert.equal(finishSpec(d, over).material, 'matte');
  assert.ok(!keepsFinish({ blend: 'overlay', specOnly: true }), 'an area is nothing but a finish');
});

test('Linear Dodge adds up to white and then fades, as Photoshop does', () => {
  const on = (px) => { const d = Uint8ClampedArray.from(px); return { getContext: () => ({ getImageData: () => ({ data: d }) }), getImageData: () => ({ data: d }), putImageData() {}, d }; };
  const add = (under, over, opacity) => { const c = on(under); addInto(c, on(over), { x: 0, y: 0, w: 1, h: 1 }, opacity); return [...c.d]; };
  assert.deepEqual(add([100, 200, 0, 255], [100, 100, 50, 255]), [200, 255, 50, 255]);
  assert.deepEqual(add([200, 200, 200, 255], [200, 0, 200, 255], 0.5), [228, 200, 228, 255], 'half way to white, not white');
  assert.deepEqual(add([200, 200, 200, 255], [200, 0, 200, 0]), [200, 200, 200, 255]);
  assert.deepEqual(add([0, 0, 0, 0], [90, 60, 30, 128]), [90, 60, 30, 128], 'on nothing it is itself');
});
