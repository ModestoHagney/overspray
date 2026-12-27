// Overspray: the map commands (?mapper). The mapping page is the ordinary app
// with these put on the page as `overspray`, so a Claude session that can run
// JavaScript in the tab maps a car by saying what meets what, instead of
// clicking and dragging on the sheet. Nothing here is on at the usual address.
//
// Every command that changes the map goes through the same steps as the button
// that does it (twins copied, one undo step, sent to the car), waits for the map
// to be saved, and answers with a plain object; what went wrong comes back as
// { error }, in words. It has no page in it, so tests can run it: what it needs
// from the app is in `env`.

import { placeOf, setPlace, dropPlace } from '../js/pieces.js';
import { regionOutline, regionById, snapToOutline, edgeLink, swapLinkEnds, twinLink, addTwins, setMirror, setMirrorKind, sameLink, centerLine, cornersAndEdges, linkMatch, linkPoints, endsPastCorners, twinGap, recentre, linkMids, midsFit, addMid, moveMid, removeMid, syncTwin, alongLink, renameRegion, cleanName, groupNames, setGroup, MIRROR_KINDS, MAP_LIMITS } from '../js/regions.js';

const REACH = 60;        // a position further than this (px) from the edge it is for is a mistake
const CORNER_PULL = 4;   // a position this near a corner lands on it, as a click does
const LENGTHS = 1.15;    // sides of a link whose lengths differ by more than this get a mention
const PAST = 4;          // an end this far past a corner gets a mention (px)
const EVEN = 3;          // left and right further apart than this get a mention (px)

const HELP = {
  'help()': 'This list, and what is open now.',
  'panels()': 'Every panel: its number, colour on the map, place on the sheet, corners, edges, twin, centreline and group. panels(13) for one, panels(13, 15) for some.',
  'corners(13)': "Shows a panel's corner and edge numbers on the sheet, zooms to it, and lists spots along its longer edges; corners(13, 15) for two at once, corners() to clear them.",
  'find(13)': 'To look for a panel on the car: it turns pink and every other one grey, on the sheet and in the sim, where the numbers, links and centrelines go too. find(13, 15) shows the second one blue. find() puts the usual colours back: do that before going on.',
  'pair(13, 14)': 'Makes two panels twins, left and right. Links on one side are copied to the other. pair(13, null) unpairs. How they lie is worked out; a third value sets it: flip, flipV, rot180 or same.',
  'centre(3, 1, 4)': 'Centreline of a panel, from a corner to its match on the other side: corner numbers or positions [x, y]. centre(3, null) removes it.',
  'link([13, 2], [15, 5])': "Panel 13's edge 2 meets panel 15's edge 5 on the car. The copy on the other side is made too. A much longer edge gives a stretch as long as the shorter one: say where with { panel: 13, edge: 2, near: [x, y] }.",
  'link({ panel: 13, from: 2, to: 3 }, { panel: 15, from: 6, to: 5 })': 'The same by its ends: from meets from, to meets to. An end is a corner number or a position [x, y], moved to the nearest edge. It takes the shorter way round; through: [x, y] picks the other. Either side can be given as an edge or by its ends.',
  'link(..., ..., { swap: true })': 'The other ends meet. swap(4) does it to link 4 afterwards, and to its twin.',
  'point(4, [x, y], [x, y])': "A middle point on link 4: the spot on its first panel (a) meets the spot on its second (b). For edges whose ends meet but whose middle does not. A spot can be a corner number. Giving a point's b spot again moves it; the other side of the car follows. Across the middle of the car the centreline is a lock by itself. point(4, [x, y], null) removes the one nearest that spot, point(4, null) all of them.",
  'place({ panel: 20, from: [x, y], to: [x, y] }, { panel: 3, from: [x, y], to: [x, y] })': 'Where a loose piece (a wing) sits on a bigger panel: a line along the piece, front to back, and the matching line on the panel. Its twin is placed on the other side too. place(20, null) removes both.',
  'snap(20)': 'Fits a placed piece to the lines the template draws on the panel under it, as Snap to lines does, and its twin with it. Put it roughly in place first.',
  "rename(13, 'bonnet')": 'Names a panel: small letters, digits and _. Links, twins, groups and places follow. From then on it goes by that name. rename(\'bonnet\', 13) gives it a number again.',
  "group('Mirrors', 17, 18)": "Puts panels in a group, so Fill panel fills them all at once. More can be added later the same way. A panel is in one group at most. group(null, 17) takes it out, group('Mirrors') lists one, group() lists them all.",
  'links()': 'Every link: its number, what it joins, the lengths, and its twin. Numbers change when a link is removed.',
  'check()': 'What looks wrong: lengths or shapes that do not match, ends just past a corner, left and right that differ, panels with no link or no twin.',
  'unlink(4)': 'Removes link 4 and its twin.',
  'undo()': 'Takes back the last change.',
  'save()': 'Saves the map to the maps folder. Every change does this by itself.',
};

// a map colour in words, for matching what is seen on the car: hue in degrees, and the lighter or darker of the two shades
const WORDS = [[12, 'red'], [40, 'orange'], [68, 'yellow'], [95, 'lime'], [150, 'green'], [178, 'teal'], [200, 'cyan'], [250, 'blue'], [285, 'purple'], [325, 'pink'], [347, 'crimson'], [360, 'red']];
export const colourWord = (hue, light) => `${light ? 'light' : 'strong'} ${WORDS.find(([to]) => hue <= to)[1]}`;

const r1 = (v) => Math.round(v * 10) / 10;
const xy = (q) => [Math.round(q.x), Math.round(q.y)];
const pointAt = ([x, y]) => ({ x, y });
const isSpot = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
class Wrong extends Error {} // said back to whoever ran the command

// app.doc is the livery; env: { colour(i) → { hue, light }, changed(msg), settle(), undo(), save(), show(ids), find(ids), snap(id) → whether it fitted, state() }
export function initMapCommands(app, env) {
  const map = () => {
    if (!app.doc.regionMap || !app.doc.template) throw new Wrong("Open a car's blank template first (File › Open blank template…)");
    return app.doc.regionMap;
  };
  const panels = () => map().regions.filter((r) => !r.kind);
  // panels go by the number in their name (panel_13); one that has been renamed goes by its name
  const numOf = (r) => { const m = /^panel_(\d+)$/.exec(r.name); return m ? +m[1] : r.name; };
  const nameOf = (id) => { const r = regionById(map(), id); return r ? numOf(r) : id; };
  function panel(v) {
    const list = panels(), t = String(v).toLowerCase();
    const r = (/^\d+$/.test(t) && list.find((x) => x.name === `panel_${+t}`)) || list.find((x) => x.name.toLowerCase() === t || x.id === v);
    if (!r) throw new Wrong(`There is no panel ${typeof v === 'object' ? JSON.stringify(v) : v}. panels() lists them`);
    return r;
  }
  const pt = (q) => ({ x: r1(q.x), y: r1(q.y) });
  // a corner number, or a position moved to the nearest edge → a spot on the panel's outline
  function spot(r, v, what) {
    if (Number.isInteger(v)) {
      const cs = cornersAndEdges(r).corners;
      if (!cs[v - 1]) throw new Wrong(`Panel ${numOf(r)} has ${cs.length ? `corners 1 to ${cs.length}` : 'no corners'}, so no corner ${v} for ${what}. A position [x, y] works too`);
      return pt(cs[v - 1]);
    }
    if (!isSpot(v)) throw new Wrong(`${what} needs a corner number or a position [x, y]`);
    const q = snapToOutline(regionOutline(r), v[0], v[1], CORNER_PULL);
    if (q.d > REACH) throw new Wrong(`${what} [${v}] is ${Math.round(q.d)} px from panel ${numOf(r)}'s edge: too far to be meant for it`);
    return pt(q);
  }
  const apart = (a, b) => { if (Math.hypot(a.x - b.x, a.y - b.y) < 2) throw new Wrong('The two ends are at the same spot: they need to be apart'); };

  // one side of a link as given → { click } (an edge) or { side } (a stretch placed by its ends)
  function sideOf(v, which) {
    if (Array.isArray(v)) v = { panel: v[0], edge: v[1] };
    if (!v || typeof v !== 'object') throw new Wrong(`The ${which} side needs [panel, edge] or { panel, from, to }`);
    const r = panel(v.panel);
    if (v.edge !== undefined) {
      const es = cornersAndEdges(r).edges, e = es[v.edge - 1];
      if (!e) throw new Wrong(`Panel ${numOf(r)} has ${es.length ? `edges 1 to ${es.length}` : 'no edges: give positions [x, y] for its ends'}, so no edge ${v.edge}`);
      if (v.near === undefined) return { click: { region: r.id, ...e.mid } };
      const q = Number.isInteger(v.near) ? spot(r, v.near, 'near') : isSpot(v.near) ? { x: v.near[0], y: v.near[1] } : null;
      if (!q) throw new Wrong('near needs a corner number or a position [x, y]');
      return { click: { region: r.id, ...along(r, v.edge - 1, q) } };
    }
    const from = spot(r, v.from, 'from'), to = spot(r, v.to, 'to');
    apart(from, to);
    const side = { region: r.id, from, to };
    if (v.through !== undefined) {
      const q = spot(r, v.through, 'through');
      const off = (dir) => Math.min(...linkPoints(map(), { a: { ...side, dir } }, 'a').map((p) => Math.hypot(p.x - q.x, p.y - q.y)));
      side.dir = off(1) <= off(-1) ? 1 : -1;
    }
    return { side };
  }
  // the spot on one edge nearest to q, kept just inside its ends so it can only mean that edge
  function along(r, k, q) {
    const { corners, edges } = cornersAndEdges(r), e = edges[k], side = { region: r.id, from: corners[e.from], to: corners[e.to], dir: 1 };
    const pts = linkPoints(map(), { a: side }, 'a', 0.02, 0.98, 2);
    return pts.reduce((b, p) => (Math.hypot(p.x - q.x, p.y - q.y) < Math.hypot(b.x - q.x, b.y - q.y) ? p : b));
  }

  // which numbered edge a side of a link is, when it is a whole one; else its ends
  const sideSays = (s) => {
    const r = regionById(map(), s.region);
    return { panel: nameOf(s.region), from: xy(s.from), to: xy(s.to), ...(r ? edgeUnder(r, s) : {}) };
  };
  function edgeUnder(r, s) {
    const mid = linkPoints(map(), { a: s }, 'a', 0.5, 0.5)[0], { corners, edges } = cornersAndEdges(r);
    if (!mid) return {};
    let best = null;
    edges.forEach((e, k) => {
      const pts = linkPoints(map(), { a: { region: r.id, from: corners[e.from], to: corners[e.to], dir: 1 } }, 'a');
      const d = Math.min(...pts.map((p) => Math.hypot(p.x - mid.x, p.y - mid.y)));
      if (!best || d < best.d) best = { d, edge: k + 1 };
    });
    return best ? { edge: best.edge } : {};
  }
  // what is off about one link, in words
  function wrongWith(l) {
    const m = linkMatch(map(), l), out = [];
    if (!m) return ['One of its panels is gone'];
    const long = Math.max(m.a, m.b), short = Math.min(m.a, m.b);
    if (long > short * LENGTHS) out.push(`Lengths differ: ${Math.round(m.a)} px on ${nameOf(l.a.region)}, ${Math.round(m.b)} px on ${nameOf(l.b.region)}`);
    if (m.off > Math.max(5, long * 0.03)) out.push(`The edges are not the same shape: ${r1(m.off)} px apart on average${m.swapped < m.off / 2 ? '. The other way round they match better: swap() it' : ''}`);
    if (!midsFit(map(), l)) out.push('A middle point lies outside the link, or two have crossed: point() removes them');
    for (const e of endsPastCorners(map(), l)) if (e.past > PAST) out.push(`On ${nameOf(l[e.side].region)} its ${e.end} end runs ${Math.round(e.past)} px past the corner at [${xy(e.corner)}]`);
    return out;
  }
  const numberOf = (l) => (l ? map().links.indexOf(l) + 1 : 0);
  function linkSays(l) {
    const m = linkMatch(map(), l), t = twinGap(map(), l);
    return { link: numberOf(l), a: sideSays(l.a), b: sideSays(l.b), ...(m ? { lengths: [r1(m.a), r1(m.b)], shapesApart: r1(m.off) } : {}), ...(l.a.mids || l.b.mids ? { points: linkMids(map(), l).map((q) => [xy(q.a), xy(q.b)]) } : {}), twin: t && t.twin ? (t.twin === l ? 'itself, across the centreline' : numberOf(t.twin)) : null, ...(l.apart ? { matchesTwin: false } : {}) };
  }
  // the link on the other side that goes along with this one, or null: none, itself, or set apart from it
  function follower(m, l) {
    const t = l.apart ? null : twinGap(m, l);
    return t && t.twin !== l ? t.twin : null;
  }
  function linkAt(n) {
    const links = map().links || [], l = Number.isInteger(n) ? links[n - 1] : null;
    if (!l) throw new Wrong(links.length ? `There is no link ${n}: they are 1 to ${links.length}. links() lists them` : 'There are no links yet');
    return l;
  }
  const others = (added) => (added.length ? { linksCopied: added.map(numberOf) } : {});

  // the change is finished off (undo step, the car, the file) → what the save came to
  async function done(msg, answer) {
    await env.changed(msg);
    return { ok: true, ...answer(), ...await env.settle() };
  }

  const commands = {
    help: () => ({ commands: HELP, note: 'Each one answers with a plain object, and { error } when it could not be done. Use await. overspray.last is the last answer.', ...env.state() }),

    panels(...which) {
      const list = panels(), some = which.length ? which.map(panel) : list;
      return some.map((r) => {
        const { corners, edges } = cornersAndEdges(r), c = env.colour(list.indexOf(r)), cl = centerLine(r), on = (map().places || []).find((p) => p.piece.region === r.id);
        return {
          panel: numOf(r), colour: colourWord(c.hue, c.light),
          box: [r.x, r.y, r.w, r.h].map(Math.round),
          corners: corners.map(xy),
          edges: edges.map((e) => ({ corners: [e.from + 1, e.to + 1], length: Math.round(e.length) })),
          twin: r.mirror ? nameOf(r.mirror) : null,
          centreline: cl ? [xy(r.center.a), xy(r.center.b)] : null,
          links: (map().links || []).filter((l) => l.a.region === r.id || l.b.region === r.id).map(numberOf),
          ...(on ? { placedOver: nameOf(on.at.region) } : {}),
          ...(r.group ? { group: r.group } : {}),
        };
      });
    },

    corners(...which) {
      const rs = which.filter((v) => v !== null && v !== undefined).map(panel);
      env.show(rs.map((r) => r.id));
      if (!rs.length) return { ok: true, showing: [] };
      return { ok: true, showing: commands.panels(...rs.map((r) => r.id)).map(({ panel: n, corners, edges }, i) => ({
        panel: n, corners,
        // spots along a longer edge, for a link that takes only part of it
        edges: edges.map((e) => ({ ...e, ...(e.length > 100 ? { along: linkPoints(map(), { a: { region: rs[i].id, from: pointAt(corners[e.corners[0] - 1]), to: pointAt(corners[e.corners[1] - 1]), dir: 1 } }, 'a', 0, 1, 50).slice(1, -1).map(xy) } : {}) })),
      })) };
    },

    async find(...which) {
      const rs = which.filter((v) => v !== null && v !== undefined).map(panel);
      if (rs.length > 2) throw new Wrong('find() shows one panel, or two');
      await env.find(rs.map((r) => r.id));
      await env.settle();
      const { live } = env.state();
      return { ok: true, showing: rs.map((r, i) => ({ panel: numOf(r), colour: ['pink', 'blue'][i] })), ...(live ? {} : { note: 'Live is off, so the car does not show it' }) };
    },

    pair(a, b, flip) {
      const m = map(), ra = panel(a);
      if (flip !== undefined && !MIRROR_KINDS.includes(flip)) throw new Wrong(`How they lie is one of ${MIRROR_KINDS.join(', ')}`);
      if (b === null) {
        if (!ra.mirror) throw new Wrong(`Panel ${numOf(ra)} has no twin`);
        setMirror(m, ra, null);
        return done(`${ra.name} unpaired`, () => ({ panel: numOf(ra), twin: null }));
      }
      if (b === undefined) throw new Wrong('pair() needs two panels');
      const rb = panel(b);
      if (ra === rb) throw new Wrong('A panel cannot be its own twin: use centre() for one that sits across the middle');
      const broken = [ra, rb].filter((r) => r.mirror && r.mirror !== ra.id && r.mirror !== rb.id).map((r) => [numOf(r), nameOf(r.mirror)]);
      if (!(ra.mirror === rb.id && flip)) setMirror(m, ra, rb.id);
      const before = new Set(m.links || []);
      if (flip) setMirrorKind(m, ra, flip); else addTwins(m);
      const added = (m.links || []).filter((l) => !before.has(l));
      return done(`${ra.name} paired with ${rb.name}`, () => ({ pair: [numOf(ra), numOf(rb)], lies: ra.mirrorKind, ...(broken.length ? { unpaired: broken } : {}), ...others(added) }));
    },

    centre(p, a, b) {
      const m = map(), r = panel(p);
      if (a === null) {
        if (!r.center) throw new Wrong(`Panel ${numOf(r)} has no centreline`);
        delete r.center;
        return done(`Centreline taken off ${r.name}`, () => ({ panel: numOf(r), centreline: null }));
      }
      if (r.mirror) throw new Wrong(`Panel ${numOf(r)} is paired with ${nameOf(r.mirror)}: a panel has a twin or a centreline, not both`);
      const from = spot(r, a, 'The first corner'), to = spot(r, b, 'The second corner');
      apart(from, to);
      recentre(m, r)({ a: from, b: to });
      const added = addTwins(m), cl = centerLine(r);
      return done(`Centreline set on ${r.name}`, () => ({ panel: numOf(r), matching: [xy(from), xy(to)], runs: cl ? [xy(cl.p0), xy(cl.p1)] : null, ...others(added) }));
    },

    link(a, b, { swap = false } = {}) {
      const m = map(), A = sideOf(a, 'first'), B = sideOf(b, 'second');
      let l;
      if (A.side && B.side) l = { a: A.side, b: B.side };
      else if (B.side) { const back = edgeLink(m, B.side, A.click); l = back && { a: back.b, b: back.a }; }
      else l = edgeLink(m, A.side || A.click, B.click);
      if (!l) throw new Wrong('Those are the same stretch of edge: a link needs two');
      if (l.a.region === l.b.region && sameLink({ a: l.a, b: l.a }, { a: l.b, b: l.b }, 2)) throw new Wrong('Those are the same stretch of edge: a link needs two');
      if (swap) swapLinkEnds(m, l);
      const had = (m.links || []).find((x) => sameLink(x, l, 2));
      if (had) throw new Wrong(`Already linked: that is link ${numberOf(had)}. swap(${numberOf(had)}) changes which ends meet`);
      (m.links || (m.links = [])).push(l);
      const twin = twinLink(m, l);
      if (twin) m.links.push(twin);
      return done(`Linked panel ${nameOf(l.a.region)} and ${nameOf(l.b.region)}`, () => {
        const bad = wrongWith(l), match = twinGap(m, l);
        return { ...linkSays(l), ...(match && match.twin ? {} : { note: 'Not copied to the other side: pair both panels, or give the middle one a centreline, and it will be' }), ...(bad.length ? { look: bad } : {}) };
      });
    },

    swap(n) {
      const m = map(), l = linkAt(n), twin = follower(m, l);
      for (const x of [l, twin]) if (x) swapLinkEnds(m, x);
      return done(`Ends swapped on link ${n}`, () => linkSays(l));
    },

    point(n, a, b) {
      const m = map(), l = linkAt(n), twin = follower(m, l);
      const said = (msg) => { if (twin) syncTwin(m, l, twin); return done(msg, () => linkSays(l)); };
      if (a === undefined) throw new Wrong('point() needs a spot on each side of the link: point(4, [x, y], [x, y])');
      if (a === null || b === null) {
        const all = linkMids(m, l), q = a === null ? null : spot(regionById(m, l.a.region), a, 'The spot');
        if (!all.length) throw new Wrong(`Link ${n} has no middle points`);
        const far = (p) => Math.hypot(p.a.x - q.x, p.a.y - q.y);
        for (const p of q ? [all.reduce((x, y) => (far(y) < far(x) ? y : x))] : all) removeMid(m, l, p.t);
        return said(`Middle point${q ? '' : 's'} taken off link ${n}`);
      }
      const at = { a: spot(regionById(m, l.a.region), a, 'The first spot'), b: spot(regionById(m, l.b.region), b, 'The second spot') };
      const on = alongLink(m, l, 'b', at.b.x, at.b.y);
      if (on === null) throw new Wrong(`The second spot is not on the stretch of panel ${nameOf(l.b.region)} that link ${n} takes`);
      const near = linkMids(m, l).find((q) => Math.hypot(q.b.x - at.b.x, q.b.y - at.b.y) < 3);
      const before = structuredClone({ a: l.a, b: l.b }), undo = (why) => { Object.assign(l, before); throw new Wrong(why); };
      const k = near ? near.t : addMid(m, l, on);
      if (k === null) undo('Too close to an end of the link, another point or the centreline, which locks the middle by itself');
      moveMid(m, l, 'a', k, at.a.x, at.a.y);
      const got = linkMids(m, l).find((q) => q.t === k);
      if (!got || Math.hypot(got.a.x - at.a.x, got.a.y - at.a.y) > 3) undo(`The first spot is not on the stretch of panel ${nameOf(l.a.region)} between the points or ends either side of it`);
      return said(`Middle point on link ${n}`);
    },

    place(piece, on) {
      const m = map(), r = panel(piece && typeof piece === 'object' ? piece.panel : piece);
      if (on === null) {
        if (!placeOf(m, r.id)) throw new Wrong(`Panel ${numOf(r)} is not placed`);
        dropPlace(m, r.id);
        return done(`${r.name} is no longer placed`, () => ({ panel: numOf(r), placedOver: null }));
      }
      if (!on || typeof on !== 'object') throw new Wrong('place() needs a line on the piece and the matching line on a panel: { panel, from: [x, y], to: [x, y] } for each');
      const home = panel(on.panel);
      if (home === r) throw new Wrong('A piece is placed over another panel, not itself');
      // positions stay where they are given: they are lines across the panels, not spots on an edge
      const line = (q, v, what) => {
        const at = (x, end) => { if (Number.isInteger(x)) return spot(q, x, end); if (!isSpot(x)) throw new Wrong(`${what} needs from and to: corner numbers or positions [x, y]`); return { x: r1(x[0]), y: r1(x[1]) }; };
        const from = at(v.from, 'from'), to = at(v.to, 'to');
        apart(from, to);
        return { region: q.id, from, to };
      };
      const placed = { piece: line(r, piece, 'The piece'), at: line(home, on, 'The panel') };
      const twin = setPlace(m, placed); // one place per piece: placing again moves it
      const len = (s) => Math.round(Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y));
      return done(`${r.name} placed over ${home.name}`, () => ({ panel: numOf(r), placedOver: numOf(home), lengths: [len(placed.piece), len(placed.at)], ...(twin ? { twin: nameOf(twin.piece.region) } : {}) }));
    },

    async snap(v) {
      const r = panel(v), at = () => placeOf(map(), r.id);
      if (!at()) throw new Wrong(`Panel ${numOf(r)} is not placed yet: place() it roughly first`);
      if (!await env.snap(r.id)) throw new Wrong('No lines near it that fit. Move it closer with place(), or leave it for the user to place by hand');
      const { at: on } = at();
      return { ok: true, panel: numOf(r), placedOver: nameOf(on.region), from: xy(on.from), to: xy(on.to), ...await env.settle() };
    },

    rename(v, name) {
      const m = map(), r = panel(v), was = numOf(r), t = typeof name === 'string' || Number.isInteger(name) ? cleanName(name) : '';
      if (!t) throw new Wrong('rename() needs a panel and a name with letters or digits in it');
      const to = /^\d+$/.test(t) ? `panel_${+t}` : t; // a number alone is what an unnamed panel goes by
      if (to.length > MAP_LIMITS.name) throw new Wrong(`That name is too long: ${MAP_LIMITS.name} letters at most`);
      if (panels().some((x) => x !== r && x.name === to)) throw new Wrong(`Another panel is already called ${to}`);
      const answer = () => ({ panel: numOf(r), was });
      if (to === r.name) return { ok: true, ...answer() };
      const before = r.name;
      renameRegion(m, r, to, app.doc.layers);
      return done(`${before} is now ${to}`, answer);
    },

    group(name, ...which) {
      const m = map(), inIt = (g) => panels().filter((r) => r.group === g).map(numOf);
      if (name === undefined) return { ok: true, groups: Object.fromEntries(groupNames(m).map((g) => [g, inIt(g)])) };
      if (name !== null && (typeof name !== 'string' || !name.trim())) throw new Wrong("group() needs the group's name first, then its panels: group('Mirrors', 17, 18)");
      if (!which.length) {
        const g = name && groupNames(m).find((x) => x.toLowerCase() === name.trim().toLowerCase());
        if (!g) throw new Wrong(name === null ? 'group(null, 17) needs the panels to take out' : `There is no group ${name}. group() lists them`);
        return { ok: true, group: g, panels: inIt(g) };
      }
      const rs = which.flat().map(panel); // all of them found before any is changed
      let g = '';
      for (const r of rs) g = setGroup(m, r, name);
      const list = rs.map(numOf);
      return done(g ? `${list.join(', ')} in ${g}` : `${list.join(', ')} in no group`, () => (g ? { group: g, panels: inIt(g) } : { group: null, takenOut: list }));
    },

    links: () => (map().links || []).map(linkSays),

    check() {
      const m = map(), links = m.links || [], out = [], told = new Set();
      for (const l of links) {
        const look = wrongWith(l), t = twinGap(m, l);
        if (l.apart) { /* its sides differ on purpose */ }
        else if (t && !t.twin) look.push('No match on the other side of the car');
        else if (t && t.twin !== l && !told.has(l)) {
          told.add(t.twin);
          const len = Math.max(...Object.values(linkMatch(m, l) || {}).slice(0, 2));
          if (t.off > EVEN || (t.uneven > 2 && t.uneven > len * 0.04)) look.push(`Left and right differ: link ${numberOf(t.twin)} is ${Math.round(Math.max(t.off, t.uneven))} px off matching it`);
        }
        if (look.length) out.push({ link: numberOf(l), joins: [nameOf(l.a.region), nameOf(l.b.region)], look });
      }
      const has = (r) => links.some((l) => l.a.region === r.id || l.b.region === r.id) || (m.places || []).some((p) => p.piece.region === r.id);
      return {
        links: out,
        panelsWithNoLinks: panels().filter((r) => !has(r)).map(numOf),
        panelsWithNoTwinOrCentreline: panels().filter((r) => !r.mirror && !r.center && !r.noPair).map(numOf),
      };
    },

    unlink(n) {
      const m = map(), l = linkAt(n), gone = [l, follower(m, l)].filter(Boolean), nums = gone.map(numberOf);
      m.links = m.links.filter((x) => !gone.includes(x));
      return done(`Link ${n} removed`, () => ({ removed: nums, linksLeft: m.links.length }));
    },

    async undo() {
      map();
      if (!await env.undo()) throw new Wrong('Nothing to undo');
      return { ok: true, links: (map().links || []).length, ...await env.settle() };
    },

    async save() {
      map();
      const res = await env.save();
      if (res.error) throw new Wrong(res.error);
      return { ok: true, ...res };
    },
  };

  // one at a time, in the order they were asked for, whether or not each was waited for
  let queue = Promise.resolve();
  const out = { last: null };
  for (const [name, fn] of Object.entries(commands)) {
    out[name] = (...args) => (queue = queue.then(async () => {
      try { out.last = await fn(...args); } catch (err) {
        if (!(err instanceof Wrong)) console.error(err);
        out.last = { error: err.message };
      }
      return out.last;
    }));
  }
  return out;
}
