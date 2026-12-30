import test from 'node:test';
import assert from 'node:assert/strict';

// Just enough of a browser for engine.js to load under node: it makes its
// canvases when loaded, and image layers need an Image that "loads" (one whose
// src has "gone" in it fails, as a picture from a site that took it down would).
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
globalThis.Image = class { set src(s) { queueMicrotask(() => (s.includes('gone') ? this.onerror?.() : this.onload?.())); } };

const { createDoc, createFillLayer, serializeDoc, deserializeDoc, fadeStops, carStops, resolveParams, defaultParams, readPalettes, MATERIALS, strayExtras, paintedBox, createSticker, layFinish, solidClears } = await import('../js/engine.js');

// a text layer made by hand (createTextLayer needs a real canvas to draw on)
const handText = (extra = {}) => ({
  id: 'T1', type: 'text', name: 'text', visible: true, opacity: 1, material: 'gloss', img: {}, src: 'data:image/png;base64,x',
  text: 'GO', font: 'Impact', fontSize: 120, textColor: '#ff0000', outlineColor: '#ffffff', outlineWidth: 2,
  italic: true, letterSpacing: 3, curve: 0, fx: null, x: 300, y: 400, scale: 2, rotation: 10, flipH: false, flipV: false,
  ...extra,
});
const saveAndLoad = (doc) => deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(doc))));

test('saving text keeps its bend (0 when it has none) and its shadow (null when none)', () => {
  const shadow = { shadow: 15, shadowDX: -4, shadowDY: 10, shadowColor: '#202020' };
  const doc = createDoc();
  doc.layers.push(handText({ curve: 120, fx: shadow }), handText({ id: 'T2', curve: undefined }));
  const [bent, flat] = serializeDoc(doc).layers;
  assert.deepEqual([bent.curve, bent.fx], [120, shadow]);
  assert.deepEqual([flat.curve, flat.fx], [0, null]);
  assert.deepEqual([bent.font, bent.fontSize, bent.italic, bent.letterSpacing, bent.outlineWidth], ['Impact', 120, true, 3, 2]);
});

test('a layer keeps its blend through save and load; one there is no such thing as is Normal', async () => {
  const doc = createDoc();
  doc.layers.push({ ...createFillLayer('#123456'), id: 'A', blend: 'multiply' }, { ...createFillLayer('#123456'), id: 'B', blend: 'soft-light' }, { ...createFillLayer('#123456'), id: 'C', blend: 'source-out' });
  const back = await saveAndLoad(doc);
  assert.deepEqual(back.layers.map(l => l.blend), ['multiply', 'soft-light', null]);
});

test('a repeat keeps its settings through save and load, cleaned; an old pattern loads as the plain shape', async () => {
  const doc = createDoc();
  const repeat = { way: 'scatter', count: 9999, space: 12, colors: ['#FF0000', 'nope'], shapes: [{ kind: 'star' }, { kind: 'nope' }], mix: 'random', seed: 7, fadeOut: true };
  doc.layers.push({ ...createFillLayer('#123456'), id: 'A', repeat }, { ...createFillLayer('#123456'), id: 'B', motif: { kind: 'star', size: 80, gap: 40 } });
  const back = await saveAndLoad(doc);
  const r = back.layers[0].repeat;
  assert.deepEqual([r.way, r.count, r.space, r.colors, r.shapes, r.mix, r.seed, r.fadeOut, r.shrink], ['scatter', 500, 12, ['#ff0000'], [{ kind: 'star' }], 'random', 7, true, false]);
  assert.equal(back.layers[1].motif, undefined);
  assert.equal(back.layers[1].repeat, undefined);
});

test('extra colour squares keep their name, place and colour through save and load, cleaned; an older save\'s pitbox loads too', async () => {
  const doc = createDoc();
  doc.swatches = [{ name: 'Cockpit', x: 1986, y: 2021, w: 27, h: 24, color: '#ff0000', ref: 'gone' }, { name: 'Pit box', x: 9999, y: -5, w: 27, h: 24, color: '#03ff32', ref: null }, { x: 0, y: 0, w: 1, h: 1, color: 'red' }];
  const back = await saveAndLoad(doc);
  assert.deepEqual(back.swatches, [{ name: 'Cockpit', x: 1986, y: 2021, w: 27, h: 24, color: '#ff0000', ref: null }, { name: 'Pit box', x: 2048, y: 0, w: 27, h: 24, color: '#03ff32', ref: null }]);
  const board = await deserializeDoc({ swatches: [{ name: 'Pitboard', x: 0, y: 0, w: 10, h: 10, color: '#ffffff', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 99999, y: 10 }] }] });
  assert.deepEqual(board.swatches[0].points, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 2048, y: 10 }]);
  // "Transparent background" stays on through a load, on an area only
  const clear = await deserializeDoc({ swatches: [{ name: 'Name plate', x: 0, y: 0, w: 10, h: 10, color: '#000000', clear: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }, { name: 'Rollbar', x: 0, y: 0, w: 9, h: 9, color: '#000000', clear: true }] });
  assert.deepEqual(clear.swatches.map(p => !!p.clear), [true, false]);
  // see-through is kept through a save, and only an area can have it
  const hole = await deserializeDoc({ swatches: [{ name: 'Name plate', x: 0, y: 0, w: 10, h: 10, color: '#000000', hole: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }, { name: 'Rollbar', x: 0, y: 0, w: 9, h: 9, color: '#000000', hole: true }] });
  assert.deepEqual(serializeDoc(hole).swatches.map(p => !!p.hole), [true, false]);
  const old = await deserializeDoc({ pitbox: [{ x: 1, y: 2, w: 3, h: 4, color: '#ff0000' }, { x: 5, y: 2, w: 3, h: 4, color: '#00ff00' }] });
  assert.deepEqual(old.swatches.map(p => p.name), ['Pit box 1', 'Pit box 2']);
});

test('a new shape is a 600 x 400 gloss box in the middle with no fade colours, and saves its middle colour', () => {
  const s = createFillLayer('#abcdef');
  assert.deepEqual([s.type, s.color, s.material, s.shape, s.fillType], ['fill', '#abcdef', 'gloss', 'rect', 'solid']);
  assert.deepEqual([s.rx, s.ry, s.rw, s.rh], [724, 824, 600, 400]);
  assert.deepEqual([s.colorMid, s.midPos, s.stops], [null, 0.5, []]);
  assert.equal(createFillLayer().color, '#e8e6e1');
  const doc = createDoc();
  doc.layers.push({ ...s, colorMid: '#111111', midPos: 0.8 });
  const [saved] = serializeDoc(doc).layers;
  assert.deepEqual([saved.colorMid, saved.midPos], ['#111111', 0.8]);
});

test('a fade keeps the colours it passes through, in order along it', async () => {
  const fill = createFillLayer('#123456');
  fill.stops = [{ color: '#00ff00', at: 0.7 }, { color: '#ff0000', at: 0.2 }];
  const doc = createDoc();
  doc.layers.push(fill);
  const back = await saveAndLoad(doc);
  assert.deepEqual(fadeStops(back.layers[0]).map(o => o.color), ['#ff0000', '#00ff00']);
  assert.deepEqual(fadeStops({ colorMid: '#abcdef', midPos: 0.3 }), [{ color: '#abcdef', at: 0.3 }]); // an older save's middle colour
});

test('a car gradient: solid blocks, gaps fade, touching blocks meet sharp, the later one wins an overlap', async () => {
  assert.deepEqual(carStops([{ color: '#0000ff', from: 0.5, to: 0.6 }, { color: '#000000', from: 0, to: 0.2 }, { color: '#ff0000', from: 0.55, to: 0.8 }]), [
    { at: 0, color: '#000000' }, { at: 0.2, color: '#000000' },
    { at: 0.5, color: '#0000ff' }, { at: 0.6, color: '#0000ff' },
    { at: 0.6, color: '#ff0000' }, { at: 0.8, color: '#ff0000' },
  ]);
  // one wholly behind another is left out, so its colour does not leak at the join
  assert.deepEqual(carStops([{ color: '#000000', from: 0, to: 0.6 }, { color: '#ff0000', from: 0.2, to: 0.4 }, { color: '#ffffff', from: 0.6, to: 1 }]).map((s) => s.color), ['#000000', '#000000', '#ffffff', '#ffffff']);
  // see-through: each side of it wears off in the colour it meets
  assert.deepEqual(carStops([{ color: '#000000', from: 0, to: 0.2 }, { color: '#12345600', from: 0.4, to: 0.6 }, { color: '#ff0000', from: 0.8, to: 1 }]), [
    { at: 0, color: '#000000' }, { at: 0.2, color: '#000000' },
    { at: 0.4, color: '#00000000' }, { at: 0.5, color: '#00000000' }, { at: 0.5, color: '#ff000000' }, { at: 0.6, color: '#ff000000' },
    { at: 0.8, color: '#ff0000' }, { at: 1, color: '#ff0000' },
  ]);
  const fill = createFillLayer('#000000');
  fill.car = { blocks: [{ color: '#000000', from: 0, to: 0.2 }] };
  const doc = createDoc();
  doc.layers.push(fill, createFillLayer('#ffffff'));
  const back = await saveAndLoad(doc);
  assert.deepEqual(back.layers[0].car, fill.car);
  assert.equal(back.layers[1].car, null);
});

test('loading a shape fills in what an older save left out', async () => {
  const doc = await deserializeDoc({ layers: [
    { type: 'fill', color: '#445566', fillType: 'radial', colorMid: '#998877', midPos: 0.1 },
    { type: 'fill' },
  ] });
  const [a, b] = doc.layers;
  assert.deepEqual([a.colorMid, a.midPos, a.fillType], ['#998877', 0.1, 'radial']);
  assert.deepEqual([b.color, b.colorMid, b.midPos, b.fillType, b.color2, b.shape, b.material], ['#e8e6e1', null, 0.5, 'solid', '#101114', 'rect', 'gloss']);
  assert.deepEqual([b.rx, b.ry, b.rw, b.rh, b.visible, b.opacity], [0, 0, 2048, 2048, true, 1]);
});

test('loading a file keeps only real colours, so a colour cannot carry markup', async () => {
  const bad = '#000"><img src=x onerror=alert(1)>';
  const doc = await deserializeDoc({ baseColor: bad, layers: [
    { type: 'fill', color: bad, color2: bad, colorMid: bad, stops: [{ color: bad, at: 0.5 }, { color: '#112233', at: 0.6 }],
      car: { blocks: [{ color: bad, from: 0, to: 0.5 }, { color: '#aabbcc', from: 0.5, to: 1 }] } },
  ] });
  const [f] = doc.layers;
  assert.equal(doc.baseColor, '#1a6cff');
  assert.deepEqual([f.color, f.color2, f.colorMid], ['#e8e6e1', '#101114', null]);
  assert.deepEqual(f.stops, [{ color: '#112233', at: 0.6 }]);
  assert.deepEqual(f.car.blocks.map(b => b.color), ['#aabbcc']);
});

test('loading a picture keeps its shadow (missing numbers filled in) and its own height scale', async () => {
  const doc = await deserializeDoc({ layers: [
    { type: 'image', src: 'data:a', fx: { shadow: 30, shadowColor: '#0000ff' }, scale: 0.5, scaleY: 1.5 },
    { type: 'image', src: 'data:b', scale: 0.5 },
  ] });
  const [a, b] = doc.layers;
  assert.deepEqual(a.fx, { shadow: 30, shadowDX: 8, shadowDY: 8, shadowColor: '#0000ff' });
  assert.deepEqual([a.scale, a.scaleY, b.scaleY, b.fx], [0.5, 1.5, null, null]);
  assert.deepEqual([b.x, b.y, b.rotation, b.flipH], [1024, 1024, 0, false]);
});

test('a picture that will not load is kept blank and named, and saves back as it was', async () => {
  const doc = await deserializeDoc({ layers: [
    { type: 'image', id: 'ok', name: 'Number', src: 'data:fine' },
    { type: 'image', id: 'lost', name: 'Sponsor', src: 'data:gone', x: 500 },
  ] });
  assert.deepEqual(doc.layers.map(l => l.id), ['ok', 'lost']);
  assert.deepEqual(doc.missingPictures, ['Sponsor']);
  assert.deepEqual([doc.layers[1].img.width, doc.layers[1].img.height], [1, 1]);
  const saved = serializeDoc(doc).layers[1];
  assert.deepEqual([saved.src, saved.x], ['data:gone', 500]);
});

test('loading leaves out kinds of layer it does not know, and keeps the livery settings it does', async () => {
  const doc = await deserializeDoc({ name: 'Mine', target: 'suit', customNumber: 1, baseColor: '#000000', baseMaterial: 'chrome', layers: [{ type: 'hologram' }, { type: 'fill', id: 'keep' }] });
  assert.deepEqual([doc.name, doc.target, doc.customNumber, doc.baseColor, doc.baseMaterial], ['Mine', 'suit', true, '#000000', 'chrome']);
  assert.deepEqual(doc.layers.map(l => l.id), ['keep']);
  const odd = await deserializeDoc({ target: 'boat' });
  assert.deepEqual([odd.name, odd.target, odd.baseColor], ['untitled livery', 'car', '#1a6cff']);
});

test('a finish starts from its own numbers, and a layer\'s changes go over them', () => {
  assert.deepEqual(defaultParams('matte'), { met: 0, rough: 128, clear: 0 });
  assert.deepEqual(defaultParams('glitter'), { met: 170, rough: 60, clear: 0, density: 30, scale: 4, contrast: 100 });
  assert.deepEqual(defaultParams('no such finish'), defaultParams('gloss'));
  assert.deepEqual(resolveParams('chrome', { rough: 50 }), { met: 255, rough: 50, clear: 0 });
  assert.deepEqual(resolveParams('flake', null), defaultParams('flake'));
  assert.notEqual(defaultParams('gloss'), defaultParams('gloss')); // a new object each time
  assert.deepEqual(Object.keys(MATERIALS), ['gloss', 'satin', 'matte', 'flat', 'metallic', 'pearl', 'candy', 'chrome', 'velvet', 'flake', 'glitter', 'carbon', 'holo']);
});

test('readPalettes: one palette, a list of them, or just colours', () => {
  const one = { overspray: 'palette', name: 'Team', colors: [{ name: 'Main', color: '#FF0000' }, { name: 'Bad', color: 'red' }, { color: 'abc' }] };
  assert.deepEqual(readPalettes(one), [{ name: 'Team', colors: [{ name: 'Main', color: '#ff0000' }, { name: 'Colour 3', color: '#aabbcc' }] }]);
  assert.equal(readPalettes([one, { name: 'Empty', colors: [] }]).length, 1); // a palette with no colour is left out
  assert.deepEqual(readPalettes({ palettes: [one] })[0].name, 'Team');
  assert.deepEqual(readPalettes(['#000000', '#fff'], 'gulf'), [{ name: 'gulf', colors: [{ name: 'Colour 1', color: '#000000' }, { name: 'Colour 2', color: '#ffffff' }] }]);
  assert.deepEqual(readPalettes(null), []);
  assert.deepEqual(readPalettes('nonsense'), []);
});

test('readPalettes: fonts travel with a palette, cleaned, and a fonts-only palette is kept', () => {
  const [p] = readPalettes({ name: 'Team', colors: ['#ff0000'], fonts: { google: ['Oswald', ' Oswald ', 3], custom: [{ name: 'Mine', data: 'AAAA' }, { name: 'Bad' }] } });
  assert.deepEqual(p.fonts, { google: ['Oswald'], custom: [{ name: 'Mine', data: 'AAAA' }] });
  assert.equal('fonts' in readPalettes({ colors: ['#ff0000'], fonts: { google: [] } })[0], false); // none: left out
  assert.equal(readPalettes({ name: 'Just fonts', colors: [], fonts: { google: ['Oswald'] } }).length, 1);
});

test('the kit\'s decal sets and boxes come back from a save, broken ones left out', async () => {
  const doc = createDoc();
  const pic = { src: 'data:image/png;base64,x', x: 10, y: 20, w: 30, h: 40 };
  doc.kit = { sets: [{ name: 'Base decals', ...pic }, { name: 'IMSA Car_decal', ...pic, src: 'https://evil.example/x.png' }], boxes: pic };
  const back = await saveAndLoad(doc);
  assert.deepEqual(back.kit, { sets: [{ name: 'Base decals', ...pic }], boxes: pic });
  assert.equal((await saveAndLoad(createDoc())).kit, null);
});

test('a credit link from a file is kept only when it is a web address', async () => {
  const { cleanCredits } = await import('../js/engine.js');
  const [ok, bad] = cleanCredits([{ icon: 'a', url: 'https://game-icons.net' }, { icon: 'b', url: 'javascript:alert(1)' }]);
  assert.equal(ok.url, 'https://game-icons.net');
  assert.equal(bad.url, '');
});

test('a picture or template at a web address is never fetched: the picture is kept blank and named', async () => {
  const asked = [], Real = globalThis.Image;
  globalThis.Image = class extends Real { set src(s) { asked.push(s); super.src = s; } };
  try {
    const doc = await deserializeDoc({ template: 'https://example.com/t.png', layers: [
      { type: 'image', id: 'web', name: 'Logo', src: 'https://example.com/logo.png' },
      { type: 'image', id: 'ok', name: 'Number', src: 'data:not-loaded-before' }, // not one an earlier test loaded: those come from the cache
    ] });
    assert.deepEqual(asked, ['data:not-loaded-before']);
    assert.deepEqual([doc.webPictures, doc.missingPictures], [['Logo'], []]);
    assert.equal(doc.template, null);
    assert.deepEqual(doc.layers.map(l => l.id), ['web', 'ok']);
  } finally { globalThis.Image = Real; }
});

test('strayExtras: the one square on a layer that is not the size of the rest', () => {
  const sq = (name, w, h) => ({ name, x: 0, y: 0, w, h });
  const ss = [sq('Pit box 1', 11, 8), sq('Pit box 2', 11, 8), sq('Rollbar', 16, 16),
    sq('Hoodpin Tape 1', 6, 22), sq('Hoodpin Tape 2', 6, 22), sq('Hoodpin Tape 3', 7, 22), sq('Hoodpin Tape 4', 39, 26), sq('Hoodpin Tape 5', 6, 22),
    { name: 'Pitboard', x: 0, y: 0, w: 197, h: 178, points: [] }];
  assert.deepEqual([...strayExtras(ss)], [6]);
  assert.equal(strayExtras([sq('Alt Blocks 1', 26, 24), sq('Alt Blocks 2', 26, 24), sq('Alt Blocks 3', 26, 24)]).size, 0); // all one size
  assert.equal(strayExtras([sq('Wrap 1', 30, 30), sq('Wrap 2', 60, 10)]).size, 0); // two: no telling which is odd
  assert.equal(strayExtras([sq('Mix 1', 30, 30), sq('Mix 2', 60, 10), sq('Mix 3', 5, 5)]).size, 0); // no size shared
  assert.equal(strayExtras(null).size, 0);
});

test('a livery remembers its shared map, the version turned down, and the map from before', async () => {
  const regionMap = { format: 'overspray-regions/1', car: 'a', regions: [{ id: 'hood', name: 'hood', x: 0, y: 0, w: 9, h: 9 }] };
  const from = { name: 'a.json', sha: 's2', sum: 'x:1' };
  const mine = { ...createDoc(), regionMap, mapFrom: from, mapNo: 's3', mapBefore: { map: '{}', from: null } };
  const doc = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(mine))));
  assert.deepEqual([doc.mapFrom, doc.mapNo, doc.mapBefore], [from, 's3', { map: '{}', from: null }]);
  const file = await deserializeDoc({ regionMap, mapFrom: { file: 'mine.json', sum: 'x:1' } });
  assert.deepEqual(file.mapFrom, { file: 'mine.json', sum: 'x:1' });
  const bad = await deserializeDoc({ regionMap, mapFrom: { name: 'a.json' }, mapNo: 7, mapBefore: { map: 5 } });
  assert.deepEqual([bad.mapFrom, bad.mapNo, bad.mapBefore], [null, null, undefined]);
});

test('the page of a sticker stays see-through when saved and loaded; a livery does not say', async () => {
  const back = await saveAndLoad({ ...createDoc(), clear: true });
  assert.equal(back.clear, true);
  const plain = JSON.parse(JSON.stringify(serializeDoc(createDoc())));
  assert.ok(!('clear' in plain));
});

test('paintedBox is the box round every painted pixel, however faint; null for an empty sheet', () => {
  const d = new Uint8ClampedArray(8 * 6 * 4), dot = (x, y, a) => { d[(y * 8 + x) * 4 + 3] = a; };
  assert.equal(paintedBox(d, 8, 6), null);
  dot(2, 1, 255); dot(5, 4, 1);
  assert.deepEqual(paintedBox(d, 8, 6), { x: 2, y: 1, w: 4, h: 4 });
});

test('a sticker on the car keeps its finishes and where it came from through save and load', async () => {
  const from = { id: 'k1', at: 5, box: { x: 10, y: 20, w: 30, h: 40 } }, pic = { width: 30, height: 40 };
  const doc = createDoc();
  doc.layers.push(createSticker(pic, 'data:image/png;base64,p', pic, 'data:image/png;base64,s', 'First', from));
  const [l] = (await saveAndLoad(doc)).layers;
  assert.deepEqual([l.src, l.specSrc, l.sticker, l.keepColour, l.finishOwn], ['data:image/png;base64,p', 'data:image/png;base64,s', from, true, true]);
  assert.ok(l.specImg);
});

test('finishes at a web address are not fetched, and a broken note of where a sticker came from is dropped', async () => {
  const [l] = (await deserializeDoc({ layers: [{ id: 'a', type: 'image', src: 'data:image/png;base64,p', specSrc: 'https://x.y/s.png', sticker: { id: 'k1', at: 5 } }] })).layers;
  assert.deepEqual([l.specSrc, l.specImg, l.sticker], [undefined, undefined, undefined]);
});

test('an edge between two finishes mixes metallic and roughness, but takes one clearcoat or the other', () => {
  const at = (alpha, under = [0, 0, 0, 255], clears = [191]) => { const d = Uint8ClampedArray.from(under); layFinish(d, [255, 51, 191, alpha], clears); return [...d]; };
  assert.deepEqual(at(72), [72, 14, 0, 255]);
  assert.deepEqual(at(200), [200, 40, 191, 255]);
  assert.deepEqual(at(0), [0, 0, 0, 255]);
  assert.deepEqual(at(255), [255, 51, 191, 255]);
  assert.deepEqual(at(72, [0, 0, 0, 0]), [255, 51, 191, 72]); // over nothing (a sticker's page): its own, as faint as it is
  assert.equal(at(255, undefined, [0, 255])[2], 255); // the nearest of those it has
});

test('the clearcoats of a sticker are those with a solid spot, not the ones along its edges', () => {
  const w = 9, d = new Uint8ClampedArray(w * w * 4).fill(255);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) d[(y * w + x) * 4 + 2] = x < 4 ? 191 : x === 4 ? 54 : 0;
  assert.deepEqual(solidClears(d, w, w).sort((a, b) => a - b), [0, 191]);
});

test("a sticker's border is saved with it, and a car has none", async () => {
  const border = { on: true, width: 20, color: '#ffcc00', sharp: true, fill: false, gap: 40, second: { on: true, width: 6, color: '#101010' }, material: 'chrome', matParams: { roughness: 51 } };
  assert.deepEqual((await saveAndLoad({ ...createDoc(), clear: true, border })).border, border);
  assert.equal((await saveAndLoad({ ...createDoc(), border })).border, null);
});

test('what lies over a whole sticker is saved with it, and a car has none', async () => {
  const cover = { kind: 'crystal', soft: true, level: 70 };
  assert.deepEqual((await saveAndLoad({ ...createDoc(), clear: true, cover })).cover, cover);
  assert.equal((await saveAndLoad({ ...createDoc(), cover })).cover, null);
});
