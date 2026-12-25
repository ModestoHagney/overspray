import test from 'node:test';
import assert from 'node:assert/strict';

// tools.js pulls in engine.js; stub the DOM it touches at import
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => null }),
};
const { initTools } = await import('../next/tools.js');
const { parseRegionMap } = await import('../js/regions.js');
const { pieces } = await import('../js/shapes.js');

const box = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];

const setup = () => {
  const regionMap = parseRegionMap({
    format: 'overspray-regions/1', car: 'test',
    regions: [
      { id: 'door', name: 'Door', x: 0, y: 0, w: 400, h: 200, points: box(0, 0, 400, 200) },
      { id: 'roof', name: 'Roof', x: 1000, y: 0, w: 400, h: 400, points: box(1000, 0, 400, 400) },
      { id: 'boot', name: 'Boot', x: 0, y: 1000, w: 400, h: 400, points: box(0, 1000, 400, 400) },
    ],
  });
  const app = { tool: 'piece', mode: 'paint', colour: '#ff0000', doc: { regionMap, layers: [] }, sel: null };
  const tools = initTools(app, {
    screenToDoc: (x, y) => ({ x, y }), change() {}, requestDraw() {}, fillPart: () => false, created() {}, say() {},
    selectedLayers: () => app.doc.layers.filter(l => l.id === app.sel),
  });
  const click = (x, y, shiftKey = false) => tools.down({ shiftKey }, { x, y });
  return { app, tools, click, layers: () => app.doc.layers };
};

test('Fill panel: the panels clicked after the first join its layer', () => {
  const { click, layers } = setup();
  click(100, 100); click(1100, 100); click(100, 1100);
  assert.equal(layers().length, 1);
  assert.equal(layers()[0].name, 'door + roof + boot'); // panel names are lowercase (see cleanName)
  assert.equal(pieces(layers()[0].pts).length, 3);
  click(1100, 100); // already in it: nothing is added twice
  assert.equal(layers().length, 1);
  assert.equal(pieces(layers()[0].pts).length, 3);
});

test('Fill panel: picking a tool, or another layer, ends the run', () => {
  const { app, tools, click, layers } = setup();
  click(100, 100);
  tools.cancel(); // what picking any tool does, Fill panel itself too
  click(1100, 100);
  assert.equal(layers().length, 2);
  app.sel = layers()[0].id; // the first one, picked in the Layers list
  click(100, 1100);
  assert.equal(layers().length, 3);
});

test('Fill panel: Shift+click adds the panel to whichever shape is selected', () => {
  const { app, tools, click, layers } = setup();
  click(100, 100);
  tools.cancel();
  click(1100, 100);
  app.sel = layers()[0].id;
  click(100, 1100, true);
  assert.equal(layers().length, 2);
  assert.equal(layers()[0].name, 'door + boot');
});
