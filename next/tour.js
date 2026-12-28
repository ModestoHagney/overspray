// Tutorials: the screen dims except the one thing a step is about, and a
// bubble beside it says what it does. Only ever started by a click (Start
// tutorial, or Help), never by itself.
// A step: { at: () => element or null (null: the bubble sits in the middle),
// text, done: () => true once the person has done what the step asks (it then
// moves on by itself; Next stays off till then unless free), skip: () => true when there is nothing to do,
// need: { open: () => true while its window is open, at, text: how to open it again }, shown instead while it is closed }

const $ = (id) => document.getElementById(id);
const seen = (el) => el && el.getClientRects().length > 0;
const q = (sel) => document.querySelector(sel);
const tool = (id) => () => q(`#tools [data-tool="${id}"]`);
const NEEDS = ' Opens once a template is in.';
// Paint mode's own strip: the tools steps point at are only there
const noSpec = () => !q('[data-mode="finish"]'); // a helmet or a suit has no Spec tab
const toMode = (m) => () => { const b = q(`[data-mode="${m}"]`); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); };
const toPaint = toMode('paint');
const shown = (...els) => els.find(seen) || null; // the first of them on screen
// a tool picked, as its button would
const pick = (id) => () => { const b = tool(id)(); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); };
// several elements as one spot: the box round all of them on screen
const around = (...els) => {
  const on = els.filter(seen);
  return !on.length ? null : { getClientRects: () => [1], getBoundingClientRect: () => {
    const rs = on.map((e) => e.getBoundingClientRect()), left = Math.min(...rs.map((r) => r.left)), top = Math.min(...rs.map((r) => r.top));
    const right = Math.max(...rs.map((r) => r.right)), bottom = Math.max(...rs.map((r) => r.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  } };
};
// a tool's options (Shape's shapes, Band's width and ends, Stamp's shape and size): its card in the pane, or the tool with its box beside it
const withOpts = (id) => () => shown($('f-tool')) || around(tool(id)(), $('toolopts'));
// a card of the pane, opened: what a step points at in it is not there while it is shut
const card = (id) => () => { const c = $(id); if (c) c.open = true; };
const doThen = (...fs) => () => fs.forEach((f) => f());

const TUTORIALS = {
  setup: (app) => {
    let layers = 0;
    return [
      { at: () => document.querySelector('[data-mode="map"]'), text: '<b>Map tab.</b> Tell Overspray which panel is which, its twin on the other side and where panels meet. Mirrored and paint that runs across seams use it. It opens once a template is in.' },
      { at: () => document.querySelector('[data-mode="paint"]'), text: '<b>Paint tab.</b> Where you paint: colours, shapes, text and logos.' },
      { at: () => document.querySelector('[data-mode="parts"]'), text: '<b>Parts tab.</b> Small parts such as mirrors and door handles, the name plate, pit box and pitboard.' },
      { skip: noSpec, at: () => document.querySelector('[data-mode="finish"]'), text: '<b>Spec tab.</b> The spec map: which parts are gloss, matte or chrome.' },
      { at: () => (seen($('btn-empty-template')) ? $('btn-empty-template') : document.querySelector('#menus button')),
        text: '<b>Open blank template…</b> (in the File menu) Pick your car\'s template. No template yet? <a href="https://www.tradingpaints.com/cartemplates" target="_blank" rel="noopener">Download one from Trading Paints</a>, then come back here.',
        done: () => !!app.doc.template, skip: () => !!app.doc.template },
      { at: () => $('btn-live'),
        text: '<b>Live.</b> Press it. The first time, a window asks for two things. Your iRacing customer number: in iRacing, click your name or helmet in the top right, then the copy button beside your ID. And your paints folder: Documents › iRacing › paints.',
        done: () => app.live && !app.liveBad, skip: () => app.live && !app.liveBad, free: 1 }, // Next skips it: iRacing may not be to hand
      { at: () => null, text: '<b>Open the car in iRacing.</b> In iRacing, go to My Content › My Licensed Cars, select (or search for) the car your template is for, click View Car, then click the Car Model tab. It shows the car in 3D with your paint on it. Keep it open.' },
      { at: () => document.querySelector('[data-tool="piece"]'),
        text: '<b>Fill panel (G).</b> Pick it, then click a panel on the sheet.',
        start: () => { toPaint(); pick('select')(); layers = app.doc.layers.length; }, done: () => app.doc.layers.length > layers },
      { at: () => $('btn-live'), text: '<b>Look at the car in iRacing.</b> The panel you filled should now be painted. Every change you make goes to the car like this while Live is on.' },
      { at: () => null, text: '<b>You are set up.</b> Hover any button to see what it does, and F1 lists the keys.' },
    ];
  },
  painting: (app) => [
    { at: tool('select'), start: doThen(toPaint, pick('select')), text: '<b>Select (V).</b> Click something on the sheet to pick it, then drag to move it. Its settings show in Properties on the right.' },
    { at: tool('hand'), start: pick('hand'), text: '<b>Hand (H).</b> Drag to move around the sheet. Holding Space does the same with any tool, and the mouse wheel zooms.' },
    { at: tool('pen'), start: pick('pen'), text: '<b>Pen (P).</b> Click points to draw your own shape. Enter finishes it.' },
    { at: withOpts('shape'), start: pick('shape'), text: '<b>Shape (U).</b> Ready-made shapes. Pick one here, then drag on the sheet to size it. Each one is a layer of its own.' },
    { at: withOpts('band'), start: pick('band'), text: '<b>Band (B).</b> A straight stripe. Click where it starts, then where it ends. It snaps to panel edges. Set its width and the shape of its ends here.' },
    { at: withOpts('stamp'), start: pick('stamp'), text: '<b>Stamp (S).</b> Pick a shape and a size here, then each click drops another copy, all the same size. The copies go in one Stamps layer, so they move and change colour together.' },
    { at: tool('text'), start: pick('text'), text: '<b>Text (T).</b> Click where the text goes, then type. The font is in Properties.' },
    { at: tool('image'), text: '<b>Library.</b> Logos, pictures and the shapes you have saved. The Library tutorial shows it.' },
    { at: tool('piece'), start: () => { if (app.doc.template) pick('piece')(); }, text: '<b>Fill panel (G).</b> Click a panel to fill it. The next panels you click join the same layer. Press G again to start a new one.' + NEEDS },
    { at: tool('cargrad'), text: '<b>Car gradient.</b> A fade along the whole car, matching on both sides.' + NEEDS },
    { at: () => q('[data-mode="parts"]'), text: '<b>Parts tab.</b> The small parts of the car, such as mirrors and door handles, then the name plate, pit box and pitboard.' + NEEDS },
    { at: () => shown($('f-colour'), $('c-pick'), q('[data-panel="props"]')), start: doThen(toPaint, pick('select'), () => { const base = q('.row[data-layer="base"]'); if (!app.sel && base) base.click(); }), text: '<b>Colour.</b> Click the square to pick a colour for what is selected, or type its code. The squares under it are colours already in this livery: click one to use it again.' },
    { skip: noSpec, at: () => q('[data-mode="finish"]'), text: '<b>Spec tab.</b> This is where colours and layers get their finish.', done: () => app.mode === 'finish' },
    { skip: noSpec, at: () => q('[data-panel="layers"]'), start: toMode('finish'), text: '<b>Spec map.</b> Click a colour on the sheet, or a layer, to pick it. This list shows everything that has a finish of its own; the rest is gloss.' },
    { skip: noSpec, at: () => q('.finishes') || q('[data-panel="props"]'), start: doThen(toMode('finish'), () => { const base = q('[data-fin]'); if (!app.ftarget && base) base.click(); }, card('f-finish')), // nothing picked: the Base coat (first in the list), so the whole panel shows
      text: '<b>Finish.</b> Pick Gloss, Matte, Chrome and so on for what you picked (the Base coat, if nothing was). The sliders under it fine-tune it.' },
    { at: () => null, text: '<b>That is painting.</b> Hover any tool to see what it does; the line at the bottom says how to use the one you have.' },
  ],
  maps: (app) => {
    const toMap = toMode('map');
    let layers = 0;
    return [
      { at: () => (seen($('btn-empty-template')) ? $('btn-empty-template') : q('#menus button')),
        text: '<b>Open blank template…</b> (in the File menu) The map is made from your car\'s template, so open it first.',
        done: () => !!app.doc.template, skip: () => !!app.doc.template },
      { at: () => q('[data-mode="map"]'), text: '<b>Map tab.</b> Where you tell Overspray how the panels fit together on the car.', done: () => app.mode === 'map' },
      { at: () => q('[data-act="browseMaps"]'), start: doThen(toMap, card('m-file')), text: '<b>Browse maps…</b> Someone may have mapped this car already. Look here first: if there is one, load it and you are done.' },
      { at: () => q('.maptable'),
        start: doThen(toMap, card('m-show')), text: '<b>Show the map.</b> Panel colours, linked edges and centrelines, each with two switches: <b>Sheet</b> is this screen, <b>Sim</b> is the car in iRacing, so you can tell which panel is which. C turns the map on the car on or off; keys 1, 2 and 3 switch its three parts.' },
      { at: tool('mpair'), start: toMap, text: '<b>Pair panels.</b> Click a panel, then its twin on the other side of the car. Mirrored paints both.' },
      { at: tool('mcentre'), start: toMap, text: '<b>Centreline.</b> For a panel that crosses the middle, like the bonnet or roof. Click two matching corners, one each side.' },
      { at: tool('mlink'), start: toMap, text: '<b>Link edges.</b> Where two panels meet on the car, so paint carries across. Click an edge, then the edge it meets on the other panel. Drag an end to fine-tune it, or a handle where two of its colours do not meet on the car.' },
      { at: tool('mplace'), start: toMap, text: '<b>Place a part.</b> For a small part drawn on its own, like a door handle. Click it, click where it sits on the car, drag the copy into position, then press Done. It then matches the paint there, or gets its own colour on the Parts tab.' },
      { at: tool('mgroup'), start: toMap, text: '<b>Group panels.</b> For panels you paint as one, like a pair of mirrors. Click it, click the panels, give them a name, then press Done. They are filled together, and show on the Parts tab.' },
      { at: () => q('[data-mode="paint"]'), text: '<b>Paint tab.</b> Now see what the map does.', done: () => app.mode === 'paint' },
      { at: tool('piece'), start: () => { toPaint(); pick('select')(); layers = app.doc.layers.length; }, text: '<b>Fill panel (G).</b> Pick it, then click a panel that has a twin, so there is something to mirror.', done: () => app.doc.layers.length > layers },
      { at: () => shown(q('.switch:has(#f-mirrored)'), q('[data-panel="props"]')), start: toPaint, text: '<b>Mirrored (Ctrl+M).</b> Switch it on in Properties. The panel you filled gets painted on its twin too, or across the centreline.' },
      { at: () => null, text: '<b>That is maps.</b> Share map… sends yours to the shared library, so the next person with this car can use it.' },
    ];
  },
  gradients: (app) => {
    const win = () => shown(q('.cgwin')), open = () => !!win();
    const again = { open, at: () => shown(q('[data-act="openCarGradient"]'), q('[data-panel="layers"]')), text: '<b>The car gradient window</b> was closed. Select the car gradient layer, then <b>Edit gradient…</b> in Properties opens it again.' };
    const lineCount = () => ((app.doc.regionMap && app.doc.regionMap.carLines) || []).length;
    let lines = 0;
    return [
      { at: () => (seen($('btn-empty-template')) ? $('btn-empty-template') : q('#menus button')),
        text: '<b>Open blank template…</b> (in the File menu) A car gradient is laid out on the car\'s panels, so open its template first.',
        done: () => !!app.doc.template, skip: () => !!app.doc.template },
      { at: tool('cargrad'), start: toPaint, text: '<b>Car gradient.</b> One fade along the whole car, the same on both sides. Click it: it adds a car gradient layer and opens its window.', done: open },
      { need: again, at: () => q('.cgwin .cg-bar0'), text: '<b>The bar</b> stands for the car, front to back. Each panel takes the colours of its own stretch of it.' },
      { need: again, at: () => q('.cgwin .cg-bar0'), text: '<b>Its colours.</b> Each has a square: drag it to move the colour, click it to change it. The two grips above it say how long the colour stays solid: drag them apart for more. Between two colours it fades; colours that touch meet at a sharp edge.' },
      { need: again, at: () => q('.cgwin .cg-own'), text: '<b>The colour you picked.</b> Change it here, take it out with ✕, or switch on <b>Transparent</b> to show the paint under the gradient.' },
      { need: again, at: () => q('.cgwin [data-cg="add"]'), text: '<b>Add a colour.</b> One more, in the widest gap.' },
      { need: again, at: () => q('.cgwin .cg-acts'), start: () => { lines = lineCount(); }, // beside the window, so the sheet stays in view
        text: 'The first group is started for you; <b>Add group</b> starts the next one. Click the panels that go together on the sheet. Click one again to drop it.', done: () => !!q('.cgwin [data-cg="aim"]:not([disabled])') },
      { need: again, at: () => q('.cgwin .cg-acts'), text: '<b>Set direction.</b> Click it, then click the sheet twice: where the arrow starts, at the front of the car, and where it points, towards the back. Shift locks the angle.', done: () => lineCount() > lines },
      { need: again, at: () => q('.cgwin .cg-lines'), text: '<b>A bar</b> for the group, with the same number and arrow as on the sheet. Drag it to where the panels sit under the bar, and drag its ends to stretch it. Click it to change its panels.' },
      { at: () => null, text: '<b>That is the car gradient.</b> The panel lines are saved with the car\'s map, so every car gradient on this car uses them. <b>Edit gradient…</b> in Properties opens the window again.' },
    ];
  },
  library: (app) => {
    const open = () => !!q('dialog.lib[open]');
    const tab = (k) => () => !!q(`[data-libtab="${k}"][aria-pressed="true"]`);
    const again = { open, at: tool('image'), text: '<b>Library.</b> The library was closed. Open it again to carry on.' };
    return [
      { at: tool('image'), start: toPaint, text: '<b>Library.</b> Click it to open the library.', done: open },
      { need: again, at: () => q('[data-libtab="logos"]'), text: '<b>Your pictures.</b> Logos and pictures you bring in are kept here for every livery. <b>Picture from a file…</b> brings one in.' },
      { need: again, at: () => q('[data-libtab="shapes"]'), text: '<b>Your shapes.</b> Click it.', done: tab('shapes') },
      { need: again, at: () => q('.tiles') || q('#dlg-body .note'), text: 'Shapes you draw, find or bring in are kept here. Click one to put it on the sheet. A shape takes a colour, and works with Stamp and Repeat too.' },
      { need: again, at: () => q('[data-lib="draw:"]'), text: '<b>Draw a shape</b> opens a blank page to draw your own. The Drawing shapes tutorial shows how.' },
      { need: again, at: () => q('[data-lib="shapefile:"]'), text: '<b>Shape from an SVG file…</b> makes a shape from what an SVG file fills.' },
      { need: again, at: () => q('[data-libtab="search"]'), text: '<b>Search icons.</b> Click it.', done: tab('search') },
      { need: again, at: () => q('#lib-q'), text: 'Type a word, like flame or wing, and press Enter. Click a find to put it on the sheet as a shape. It is kept in Your shapes too.' },
      { at: () => null, text: '<b>That is the library.</b> Right-click a layer and choose More › Save to library to keep several selected layers as one, in Your shapes.' },
    ];
  },
  shapes: (app) => {
    const drawing = () => !!app.workshop;
    const again = { open: drawing, at: tool('image'), text: '<b>Draw a shape</b> was closed. Open the library, click <b>Your shapes</b>, then <b>Draw a shape</b> to carry on.' };
    return [
      { at: tool('image'), start: toPaint, text: '<b>Library.</b> Open it, click <b>Your shapes</b>, then <b>Draw a shape</b>.', done: drawing },
      { need: again, at: () => $('shapebox'), text: '<b>Draw a shape.</b> A blank page. Everything drawn here becomes one shape for your library.' },
      { need: again, at: tool('pen'), start: pick('pen'), text: '<b>Pen (P).</b> Click points round your shape, then press Enter. Backspace takes back a point, and Shift holds 45°.' },
      { need: again, at: withOpts('shape'), start: pick('shape'), text: '<b>Shape (U).</b> Ready-made shapes work here too. Draw them over each other to build one shape out of several.' },
      { need: again, at: () => $('sb-wrap'), start: pick('select'), text: '<b>Wrap.</b> Select shapes first. One shape is pulled tight round them, like a rubber band: two circles become a slot.' },
      { need: again, at: () => $('sb-split'), text: '<b>Split.</b> Makes each piece a shape of its own again.' },
      { need: again, at: () => $('sb-fillIn'), text: '<b>Fill in.</b> Makes it solid: its holes are filled.' },
      { at: () => q('[data-act="saveDrawnShape"]'), text: '<b>Save to library</b> (Ctrl+S). Joins everything into one shape, names it and keeps it in Your shapes. <b>Cancel</b> throws the drawing away.' },
      { at: () => null, text: '<b>That is drawing shapes.</b> A saved shape takes a colour, and works with Shape, Stamp and Repeat like any other.' },
    ];
  },
};
// in order: the end of one offers the next
export const TUTORIAL_NAMES = { setup: 'Getting set up', painting: 'Painting', maps: 'Maps', gradients: 'Gradients', library: 'Library', shapes: 'Drawing shapes' };

let stop = null;

// The pane is shown for the tutorial (its steps point into it), then put back as it was
export function startTour(app, name = 'setup', showPane) {
  if (stop) stop();
  const steps = TUTORIALS[name](app), wasHidden = !app.show.pane;
  app.touring = true;
  showPane(true);
  const dim = document.createElement('div'), spot = document.createElement('div'), bubble = document.createElement('div');
  dim.className = 'tour-dim';
  spot.className = 'tour-spot';
  bubble.className = 'tour-bubble';
  bubble.setAttribute('role', 'dialog');
  bubble.setAttribute('aria-label', 'Tutorial');
  document.body.append(dim, spot, bubble);
  let k = -1, at = null, armed = false, away = false; // away: the step's window was closed
  const passed = new Set(); // steps already got past once: coming back to one, Next is on

  const go = (n) => {
    if (n > k && k >= 0) passed.add(k);
    while (n < steps.length - 1 && n > k && steps[n].skip && steps[n].skip()) n++; // nothing to do there: on to the next
    k = Math.max(0, Math.min(steps.length - 1, n));
    const s = steps[k];
    if (s.start) s.start();
    armed = !!s.done && !s.done(); // already done (coming Back to it): it waits for Next
    away = !!s.need && !s.need.open();
    draw();
  };
  const draw = () => {
    const s = steps[k], last = k === steps.length - 1, names = Object.keys(TUTORIAL_NAMES), more = names[names.indexOf(name) + 1];
    const wait = away || (armed && !s.free && !passed.has(k)); // Next stays off until it is done
    bubble.innerHTML = `<p>${(away ? s.need.text : s.text).replace(/^(<b>[^<]*?)\.<\/b>/, '$1</b>')}</p><footer><span>${k + 1} of ${steps.length}</span>${last ? '' : '<button class="btn quiet" data-t="skip">Skip</button>'}` +
      `<button class="btn" data-t="back"${k ? '' : ' disabled'}>Back</button><button class="btn main" data-t="next"${wait ? ' disabled title="Do this step first. Skip ends the tutorial."' : ''}>${last ? 'Done' : 'Next'}</button></footer>` +
      (last && more ? `<footer><button class="btn main" data-t="more">Next tutorial: ${TUTORIAL_NAMES[more]}</button></footer>` : '');
    at = null;
    place();
  };
  // the spot sits on the step's element; the bubble beside it, kept on screen
  const place = () => {
    const host = q('dialog[open]') || document.body; // over an open dialog (the library), the tour goes inside it
    if (bubble.parentNode !== host) host.append(dim, spot, bubble);
    const el = (away ? steps[k].need : steps[k]).at();
    at = seen(el) ? el : null;
    const r = at ? at.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0, right: innerWidth / 2, bottom: innerHeight / 2 };
    const pad = at ? 4 : 0;
    const x0 = r.left - pad, y0 = r.top - pad, w = r.width + 2 * pad, h = r.height + 2 * pad, c = Math.min(8, w / 2, h / 2);
    Object.assign(spot.style, { left: x0 + 'px', top: y0 + 'px', width: w + 'px', height: h + 'px' });
    spot.hidden = !at;
    // the whole page dark, with a rounded hole where the step's element is
    dim.style.clipPath = at ? `path(evenodd, 'M0 0H${innerWidth}V${innerHeight}H0Z M${x0 + c} ${y0}H${x0 + w - c}A${c} ${c} 0 0 1 ${x0 + w} ${y0 + c}V${y0 + h - c}A${c} ${c} 0 0 1 ${x0 + w - c} ${y0 + h}H${x0 + c}A${c} ${c} 0 0 1 ${x0} ${y0 + h - c}V${y0 + c}A${c} ${c} 0 0 1 ${x0 + c} ${y0}Z')` : '';
    const bw = bubble.offsetWidth, bh = bubble.offsetHeight, gap = 12;
    let x, y;
    if (!at) { x = (innerWidth - bw) / 2; y = (innerHeight - bh) / 2; }
    else if (r.left < 80) { x = r.right + gap; y = r.top; } // the tool strip: to its right
    else { x = r.left + r.width / 2 - bw / 2; y = r.bottom + bh + gap < innerHeight ? r.bottom + gap : r.top - bh - gap; }
    bubble.style.left = Math.max(8, Math.min(innerWidth - bw - 8, x)) + 'px';
    bubble.style.top = Math.max(8, Math.min(innerHeight - bh - 8, y)) + 'px';
  };
  // ponytail: polls 5 times a second for the step's element and whether it is done; events per step if this ever costs
  const tick = setInterval(() => {
    const s = steps[k];
    const lost = !!s.need && !s.need.open();
    if (lost !== away) { away = lost; return draw(); } // its window closed, or open again: the bubble says so
    if (armed && s.done()) return go(k + 1);
    place();
  }, 200);
  const onClick = (e) => {
    const t = e.target.closest('[data-t]');
    if (!t) return;
    if (t.dataset.t === 'next') return k === steps.length - 1 ? stop() : go(k + 1);
    if (t.dataset.t === 'back') return go(k - 1);
    if (t.dataset.t === 'more') { const names = Object.keys(TUTORIAL_NAMES); return startTour(app, names[names.indexOf(name) + 1], showPane); }
    stop();
  };
  const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.stopPropagation(); stop(); } };
  bubble.addEventListener('click', onClick);
  addEventListener('keydown', onKey, true);
  stop = () => { clearInterval(tick); removeEventListener('keydown', onKey, true); dim.remove(); spot.remove(); bubble.remove(); app.touring = false; showPane(!wasHidden); stop = null; };
  go(0);
}
