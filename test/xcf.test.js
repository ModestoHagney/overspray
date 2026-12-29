import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readXcf } from '../js/xcf.js';

// Fixtures saved by GIMP 2.10 (gimp-console, script-fu): a 100x70 sheet with,
// bottom to top, "bottom" (grey, no alpha), group "Sponsors" ("red box" 40x30
// at 5,6 with a mask hiding its left half; "shade", blue, multiply, 50%),
// "hidden one" (green, turned off), "mostly empty" (a sheet-size layer with
// one 7x5 yellow block at 80,50) and a text layer "Hi". zlib.xcf is rgb.xcf
// with its tiles packed as zlib (GIMP's "better but slower compression").
const read = (f, o) => readXcf(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)), o);
const px = (l, x, y) => { const i = ((y - l.top) * l.image.w + (x - l.left)) * 4; return [...l.image.rgba.slice(i, i + 4)]; };
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 1);

for (const f of ['rgb.xcf', 'zlib.xcf', 'u16linear.xcf', 'float.xcf']) {
  test(`readXcf ${f}: tree, settings and pixels`, async () => {
    const doc = await read(f);
    assert.equal(doc.width, 100); assert.equal(doc.height, 70);
    assert.deepEqual(doc.children.map(l => l.name), ['bottom', 'Sponsors', 'hidden one', 'mostly empty', 'Hi']);
    const [bottom, group, hidden, empty, text] = doc.children;
    assert.deepEqual(group.children.map(l => l.name), ['red box', 'shade']);
    const [red, shade] = group.children;
    assert.ok(near(px(bottom, 50, 30), [128, 128, 128, 255]));
    assert.deepEqual([red.left, red.top, red.image.w, red.image.h], [5, 6, 40, 30]);
    assert.ok(near(px(red, 30, 20), [255, 0, 0, 255]));
    assert.equal(red.mask.data[0], 0); // left half hidden
    assert.equal(red.mask.data[39], 255);
    assert.equal(red.mask.disabled, false);
    assert.equal(shade.blendMode, 'multiply');
    assert.ok(Math.abs(shade.opacity - 0.5) < 0.01);
    assert.equal(hidden.hidden, true);
    assert.equal(bottom.hidden, false);
    assert.deepEqual([empty.left, empty.top, empty.image.w, empty.image.h], [80, 50, 7, 5]); // trimmed to what shows
    assert.equal(text.text, true);
    assert.equal(bottom.text, false);
  });
}

test('readXcf: grey and indexed images come back as RGBA', async () => {
  const grey = await read('grey.xcf');
  const g = px(grey.children[0], 0, 0);
  assert.equal(g[0], g[1]); assert.equal(g[1], g[2]);
  const indexed = await read('indexed.xcf');
  assert.deepEqual(indexed.children.map(l => l.name), ['back', 'dot']);
  assert.deepEqual(px(indexed.children[0], 1, 1), [200, 30, 40, 255]);
  assert.deepEqual(px(indexed.children[1], 66, 4), [10, 20, 250, 255]);
});

test('readXcf: keep reads only the pixels asked for', async () => {
  const seen = [];
  const doc = await read('rgb.xcf', { keep: (n, up) => { seen.push([...up.map(g => g.name), n.name].join('/')); return n.name === 'shade'; } });
  assert.ok(seen.includes('Sponsors/red box'));
  assert.equal(doc.children[0].image, undefined);
  assert.ok(doc.children[1].children[1].image);
});

test('readXcf refuses what is not a GIMP file', async () => {
  await assert.rejects(readXcf(new Uint8Array(64)));
});

// A GIMP file written here: "Masked", a multiply group at 50% with a mask that
// hides its left half, holding one 4 x 2 red layer.
function maskedGroup(applied = 1) {
  const out = [];
  const u32 = (...n) => { for (const v of n) out.push(v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255); };
  const str = (s) => { u32(s.length + 1); out.push(...Buffer.from(s), 0); };
  const set = (at, v) => [24, 16, 8, 0].forEach((s, i) => { out[at + i] = v >>> s & 255; });
  const hole = () => { const at = out.length; u32(0); return at; };
  const pixels = (w, h, bpp, px) => { u32(w, h, bpp); const level = hole(); u32(0); set(level, out.length); u32(w, h); const tile = hole(); u32(0); set(tile, out.length); out.push(...px); };
  out.push(...Buffer.from('gimp xcf file\0'));
  u32(4, 2, 0, 17, 1); out.push(0); u32(0, 0); // its size, RGB; not compressed; no more properties
  const tops = [hole(), hole()]; u32(0); u32(0);
  const layer = (at, name, props, mask, bpp, px) => {
    set(at, out.length);
    u32(4, 2, 1); str(name); props(); u32(0, 0);
    const pix = hole(), m = hole();
    set(pix, out.length); pixels(4, 2, bpp, px);
    if (!mask) return;
    set(m, out.length); u32(4, 2); str('mask'); u32(0, 0);
    const mp = hole(); set(mp, out.length); pixels(4, 2, 1, mask);
  };
  layer(tops[0], 'Masked', () => { u32(29, 0, 6, 4, 128, 7, 4, 30, 11, 4, applied, 30, 4, 0); }, [0, 0, 255, 255, 0, 0, 255, 255], 4, Array(32).fill(0));
  layer(tops[1], 'red', () => { u32(30, 8, 0, 0); }, null, 4, Array(8).fill([255, 0, 0, 255]).flat());
  return Uint8Array.from(out).buffer;
}
test('readXcf: a group\'s own mask, blend and opacity', async () => {
  const [g] = (await readXcf(maskedGroup())).children;
  assert.deepEqual([g.name, g.blendMode, g.children.map(l => l.name)], ['Masked', 'multiply', ['red']]);
  assert.ok(Math.abs(g.opacity - 0.5) < 0.01);
  assert.deepEqual([g.mask.w, g.mask.h, [...g.mask.data], g.mask.disabled], [4, 2, [0, 0, 255, 255, 0, 0, 255, 255], false]);
  assert.equal((await readXcf(maskedGroup(0))).children[0].mask, undefined, 'turned off in the file');
});
