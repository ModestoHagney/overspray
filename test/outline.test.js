import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
const { createDoc, createFillLayer, serializeDoc, deserializeDoc } = await import('../js/engine.js');
const { withOutlines, onOutline, hasOutline, outlineColour } = await import('../js/outline.js');
const { finishList, setRule, withFinishes } = await import('../js/finish.js');
const { keepsFinish } = await import('../js/blend.js');
const { startClips } = await import('../js/clip.js');

const box = (over = {}) => ({ ...createFillLayer('#101010'), rx: 100, ry: 100, rw: 200, rh: 100, outlineWidth: 10, outlineColor: '#FFE29B', ...over });
const docOf = (...layers) => ({ ...createDoc(), layers });

test('the line is a layer of its own right under the shape, in its own colour', () => {
  const l = box({ mirrored: true, material: 'chrome', finishOwn: true, fillType: 'linear', repeat: { way: 'across', colors: ['#ff0000', '#00ff00'] } }), d = withOutlines(docOf(l));
  assert.equal(d.layers.length, 2);
  const [o, s] = d.layers;
  assert.equal(s, l);
  assert.deepEqual([o.color, o.fillType, o.material, o.finishOwn, o.mirrored], ['#ffe29b', 'solid', 'chrome', true, true]);
  assert.deepEqual(o.repeat.colors, ['#ffe29b', '#ffe29b']);
  assert.equal(o.line.w, 10);
  assert.equal(o.line.cut, undefined);
  assert.equal(withOutlines(docOf(box({ opacity: 0.5 }))).layers[0].line.cut, true);
});

test('no line of a shape on an area, a pattern, a car gradient, a part or text', () => {
  for (const over of [{ specOnly: true }, { pattern: { id: 'x' } }, { car: {} }, { groupId: 'parts' }, { type: 'text' }, { outlineWidth: 0 }]) assert.equal(hasOutline(box(over)), false, JSON.stringify(over));
  const d = docOf(box({ outlineWidth: 0 }));
  assert.equal(withOutlines(d), d);
});

const linesOf = (d) => withFinishes(withOutlines(d)).layers.filter(l => l.id.endsWith('~o'));

test('it has the finish of its shape, whatever its own colour is given, and its colour is not listed', () => {
  const d = docOf(box({ finishOwn: true, material: 'matte' }), box());
  assert.ok(!finishList(d).some(f => f.colour === '#ffe29b'));
  setRule(d, '#ffe29b', 'chrome');
  setRule(d, '#101010', 'metallic', { met: 255, rough: 51, clear: 0 });
  assert.deepEqual(linesOf(d).map(o => [o.material, o.matParams]), [['matte', null], ['metallic', { met: 255, rough: 51, clear: 0 }]]);
  d.layers.push(createFillLayer('#ffe29b')); // something else that colour: that is listed
  assert.ok(finishList(d).some(f => f.colour === '#ffe29b' && f.used === 1));
});

test('round Holographic it keeps its colour, on the metal under the chips', () => {
  const [o] = linesOf(docOf(box({ finishOwn: true, material: 'holo', matParams: { style: 1, level: 7 } })));
  assert.deepEqual([o.color, o.material, o.matParams], ['#ffe29b', 'chrome', { met: 255, rough: 26, clear: 0 }]);
});

test("each of a Repeat's copies has a line with that copy's finish", () => {
  const d = docOf(box({ repeat: { way: 'across', colors: ['#ff0000'] } }));
  setRule(d, '#ff0000', 'holo', { style: 1, level: 7 });
  assert.deepEqual(linesOf(d)[0].copyFinishes.map(f => f.material), ['gloss', 'chrome']);
});

test('round a blended shape with no finish of its own it keeps what is under it too', () => {
  const d = docOf(box({ blend: 'multiply' }));
  setRule(d, '#101010', 'chrome');
  assert.ok(keepsFinish(linesOf(d)[0]));
});

test('what is clipped to the shape is clipped to the shape, not to its line', () => {
  const a = box(), b = box({ clipTo: a.id });
  const [la, , lb, sb] = withOutlines(startClips(docOf(a, b))).layers;
  assert.equal(la.clipSet, undefined);
  assert.ok(lb.clipOn && lb.clipSet === sb.clipSet);
});

test('a click on the line counts, inside the shape or past the line does not', () => {
  const l = box();
  assert.equal(onOutline(l, { x: 95, y: 150 }), true);
  assert.equal(onOutline(l, { x: 88, y: 150 }), false);
  assert.equal(onOutline(l, { x: 150, y: 150 }), false);
  const hole = (x, y, w, h, back) => { const p = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]; return back ? p.reverse() : p; };
  const inner = hole(150, 130, 100, 40, true); inner[0].m = true;
  assert.equal(onOutline(box({ shape: 'path', pts: [...hole(100, 100, 200, 100), ...inner] }), { x: 156, y: 150 }), true);
});

test('it is kept when the livery is saved, and a silly width is brought in', async () => {
  const back = await deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(docOf(box({ outlineCorner: 'sharp' }), box({ outlineWidth: 900 }), box({ outlineWidth: 0 }))))));
  assert.deepEqual(back.layers.map(l => [l.outlineWidth, l.outlineCorner]), [[10, 'sharp'], [60, 'round'], [0, 'round']]);
  assert.equal(outlineColour(back.layers[0]), '#ffe29b');
});

test("a text's outline has the lettering's finish, and its colour is not listed", () => {
  // a canvas good enough to make the two pictures on
  const ctx = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 50 }) : () => {}), set: () => true });
  const was = document.createElement; document.createElement = () => ({ width: 0, height: 0, getContext: () => ctx });
  try {
    const l = { id: 't', type: 'text', text: '1', visible: true, fontSize: 100, textColor: '#FFE29B', outlineColor: '#000000', outlineWidth: 10, img: { res: 1 }, fx: { shadow: 5 }, finishOwn: true, material: 'chrome', scale: 1 };
    const d = docOf(l);
    assert.ok(!finishList(d).some(f => f.colour === '#000000'));
    setRule(d, '#000000', 'matte');
    const [o, t] = withFinishes(withOutlines(d)).layers;
    assert.deepEqual([o.id, o.material, o.textColor, o.part, !!o.fx], ['t~o', 'chrome', '#000000', 'line', true]);
    assert.deepEqual([t.id, t.material, t.part, t.fx], ['t', 'chrome', 'letters', null]);
    assert.equal(withOutlines(docOf({ ...l, opacity: 0.5 })).layers[0].part, 'ring');
    assert.equal(outlineColour({ ...l, specOnly: true }), null);
  } finally { document.createElement = was; }
});
