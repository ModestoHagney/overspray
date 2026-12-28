// Overspray region maps — labeled areas over the 2048 UV sheet with mirror
// relationships ("Left Door mirrors Right Door"). Pure data helpers; all
// coordinates are in 2048-sheet space. Every region has a rectangle (x, y, w,
// h); one may also carry "points", an outline of its real shape, in which case
// the rectangle is that outline's bounding box. A map may also carry "links":
// pairs of edge stretches that meet on the car (see the seam links section).
export const REGIONS_FORMAT = 'overspray-regions/1';

// The ways a twin can sit relative to its panel. 'flip' mirrors left to right
// and is what a hand-made pair gets; 'flipV' mirrors top to bottom (twins
// above and below each other on the sheet); 'rot180' is the panel turned half
// way round, no mirroring; 'same' is an unturned copy.
export const MIRROR_KINDS = ['flip', 'flipV', 'rot180', 'same'];

// caps on what a map file may hold, so a shared map that is broken or hostile
// cannot freeze the page; real cars use a small part of each
export const MAP_LIMITS = { regions: 1000, points: 200000, links: 5000, mids: 100, name: 80 };

// an empty map for a car
export const createRegionMap = (car) => ({ format: REGIONS_FORMAT, car: car || 'unknown car', regions: [] });

// Check a map read from JSON and return a clean copy holding only the fields
// known here. Anything wrong throws, with a message fit to show the user.
export function parseRegionMap(data) {
  if (typeof data !== 'object' || data === null) throw new Error('not a region map object');
  if (data.format !== REGIONS_FORMAT) throw new Error(`unknown format "${data.format}" (expected ${REGIONS_FORMAT})`);
  if (!Array.isArray(data.regions)) throw new Error('missing "regions" array');
  if (data.regions.length > MAP_LIMITS.regions) throw new Error(`too many regions (over ${MAP_LIMITS.regions})`);
  const nPoints = data.regions.reduce((n, r) => n + (r && Array.isArray(r.points) ? r.points.length : 0), 0);
  if (nPoints > MAP_LIMITS.points) throw new Error(`outlines are too detailed (over ${MAP_LIMITS.points} corners)`);
  for (const k of ['links', 'places', 'carLines']) {
    if (Array.isArray(data[k]) && data[k].length > MAP_LIMITS.links) throw new Error(`too many ${k} (over ${MAP_LIMITS.links})`);
  }
  const seen = new Set(); // ids so far, then every id once the regions are read
  const regions = [];
  data.regions.forEach((r, i) => {
    if (typeof r !== 'object' || r === null) throw new Error(`region ${i} is not an object`);
    const { id } = r;
    if (!id || typeof id !== 'string') throw new Error(`region ${i} has no id`);
    if (seen.has(id)) throw new Error(`duplicate region id "${id}"`);
    seen.add(id);
    const bad = ['x', 'y', 'w', 'h'].find(k => !Number.isFinite(r[k]));
    if (bad) throw new Error(`region "${id}" has a bad "${bad}"`);
    if (!(r.w > 0 && r.h > 0)) throw new Error(`region "${id}" has a non-positive size`);
    const named = typeof r.name === 'string' && r.name ? r.name : id;
    const out = { id, name: named.slice(0, MAP_LIMITS.name), x: r.x, y: r.y, w: r.w, h: r.h };
    if (!r.kind) out.name = cleanName(out.name) || cleanName(id) || 'panel'; // panel names follow the rule, whoever wrote the file
    if (r.mirror && typeof r.mirror === 'string') out.mirror = r.mirror;
    if (r.center !== undefined) {
      const { a, b } = r.center || {};
      const ok = (q) => q && Number.isFinite(q.x) && Number.isFinite(q.y);
      if (!ok(a) || !ok(b) || (a.x === b.x && a.y === b.y)) throw new Error(`region "${r.id}" has a bad "center"`);
      out.center = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
    }
    if (r.points !== undefined) {
      if (!Array.isArray(r.points) || r.points.length < 3
          || !r.points.every(q => q && Number.isFinite(q.x) && Number.isFinite(q.y))) {
        throw new Error(`region "${r.id}" has a bad "points" outline`);
      }
      out.points = r.points.map(q => ({ x: q.x, y: q.y }));
    }
    // zones read from a template (zones.js): sponsor or number box, which way
    // up artwork goes in it, and how its twin is turned
    if (['sponsor', 'number'].includes(r.kind)) out.kind = r.kind;
    if (r.rot === 90 || r.rot === 180 || r.rot === 270) out.rot = r.rot;
    if (out.mirror && MIRROR_KINDS.includes(r.mirrorKind)) out.mirrorKind = r.mirrorKind;
    if (r.noPair === true && !out.mirror) out.noPair = true; // checked: it has no twin (see suggestPairs)
    const group = !r.kind && typeof r.group === 'string' && groupName(r.group);
    if (group) out.group = group;
    regions.push(out);
  });
  const orphan = regions.find(r => r.mirror && !seen.has(r.mirror));
  if (orphan) throw new Error(`region "${orphan.id}" mirrors unknown id "${orphan.mirror}"`);
  const car = typeof data.car === 'string' && data.car ? data.car.slice(0, MAP_LIMITS.name) : 'unknown car';
  const map = { format: REGIONS_FORMAT, car, regions };
  if (data.links !== undefined) {
    if (!Array.isArray(data.links)) throw new Error('"links" is not an array');
    const pt = (q) => q && Number.isFinite(q.x) && Number.isFinite(q.y);
    map.links = data.links.map((l, i) => {
      const out = {};
      for (const side of ['a', 'b']) {
        const e = l && l[side];
        if (!e || !pt(e.from) || !pt(e.to)) throw new Error(`link ${i} has a bad "${side}" end`);
        if (!seen.has(e.region)) throw new Error(`link ${i} joins unknown region "${e.region}"`);
        out[side] = { region: e.region, from: { x: e.from.x, y: e.from.y }, to: { x: e.to.x, y: e.to.y } };
        if (e.dir === 1 || e.dir === -1) out[side].dir = e.dir;
        if (e.mids !== undefined) {
          if (!Array.isArray(e.mids) || e.mids.length > MAP_LIMITS.mids || !e.mids.every(q => pt(q) && q.t > 0 && q.t < 1)) throw new Error(`link ${i} has a bad middle point on "${side}"`);
          if (e.mids.length) out[side].mids = e.mids.map(q => ({ t: q.t, x: q.x, y: q.y })).sort((p, q) => p.t - q.t);
        }
      }
      if (l.apart === true) out.apart = true; // its two sides of the car are set by hand (see setApart)
      return out;
    });
    tidyLinks(map);
  }
  // a loose piece (a wing, a mirror) placed where it sits on the car: a line
  // along the piece, and the line it matches on another panel (see placeMatrix)
  if (data.places !== undefined) {
    if (!Array.isArray(data.places)) throw new Error('"places" is not an array');
    const pt = (q) => q && Number.isFinite(q.x) && Number.isFinite(q.y);
    map.places = data.places.map((pl, i) => {
      const out = {};
      for (const k of ['piece', 'at']) {
        const e = pl && pl[k];
        if (!e || !pt(e.from) || !pt(e.to)) throw new Error(`place ${i} has a bad "${k}" line`);
        if (!seen.has(e.region)) throw new Error(`place ${i} is on unknown region "${e.region}"`);
        out[k] = { region: e.region, from: { x: e.from.x, y: e.from.y }, to: { x: e.to.x, y: e.to.y } };
      }
      if (pl.flip === true) out.flip = true;
      return out;
    });
  }
  // which stretch of the car each panel takes a car gradient from: a line
  // dragged over one or more panels, front to back, and where it runs along
  // the car (a, b: 0 front to 1 back)
  if (data.carLines !== undefined) {
    if (!Array.isArray(data.carLines)) throw new Error('"carLines" is not an array');
    const pt = (q) => q && Number.isFinite(q.x) && Number.isFinite(q.y);
    map.carLines = data.carLines.map((cl, i) => {
      if (!cl || !Array.isArray(cl.regions) || !pt(cl.from) || !pt(cl.to) || !Number.isFinite(cl.a) || !Number.isFinite(cl.b)) throw new Error(`car line ${i} is malformed`);
      return { regions: cl.regions.filter(id => seen.has(id)), from: { x: cl.from.x, y: cl.from.y }, to: { x: cl.to.x, y: cl.to.y }, a: cl.a, b: cl.b, ...(/^#[0-9a-f]{6}$/i.test(cl.color) ? { color: cl.color } : {}) };
    }).filter(cl => cl.regions.length);
  }
  return map;
}
// How well two maps' traced panels line up, 0..1: the share of outlined
// panels (sponsor/number zones aside) that have a panel of the same box in the
// other map, taken the worse way round. Maps traced from the same template
// score 1; a map made for another car, or before iRacing redrew the template,
// scores low. null when either map has no traced panels to compare.
export function mapFit(a, b, tol = 4) {
  const boxes = (m) => (m ? m.regions : []).filter(r => r.points && !r.kind);
  const A = boxes(a), B = boxes(b);
  if (!A.length || !B.length) return null;
  const share = (P, Q) => P.filter(p => Q.some(q => Math.abs(p.x - q.x) <= tol && Math.abs(p.y - q.y) <= tol
    && Math.abs(p.w - q.w) <= tol && Math.abs(p.h - q.h) <= tol)).length / P.length;
  return Math.min(share(A, B), share(B, A));
}

// nothing has been done to this map yet: it is only the panels found in the template
export const mapUntouched = (m) => !(m.links || []).length && !(m.places || []).length && !(m.carLines || []).length
  && !m.regions.some(r => !r.kind && (r.group || r.center || r.mirror || r.noPair));

export const regionById = (map, id) => map.regions.find(r => r.id === id) ?? null;

// even-odd test: is (x, y) inside the closed outline?
export function pointInPolygon(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// The region under (x, y). Where regions overlap, the one listed last is on top.
export function regionAt(map, x, y) {
  const hit = (r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
    && (!r.points || pointInPolygon(r.points, x, y));
  return map.regions.findLast(hit) ?? null;
}

// Which relation (see MIRROR_KINDS) lays src's outline most closely over
// dst's — how a pair of outlined regions should be mirrored when nothing has
// recorded it yet. Plain boxes fit every way equally, and then it is 'flip',
// the default. `kinds` narrows the choice, e.g. to the two reflections. The
// fit is measured both ways round, so which panel is named first can't change it.
// Where they sit on the sheet comes first: twins mirror across the line halfway
// between them, so side by side is a left/right flip and one above the other a
// top/bottom one. Near-symmetric panels (doors) fit several ways about as well,
// so another kind only wins there when it fits clearly better. Placed corner to
// corner, the shape alone decides.
export function guessMirrorKind(src, dst, kinds = MIRROR_KINDS) {
  if (kinds === MIRROR_KINDS) {
    const dx = Math.abs(dst.x + dst.w / 2 - src.x - src.w / 2), dy = Math.abs(dst.y + dst.h / 2 - src.y - src.h / 2);
    const placed = dx > 2 * dy ? 'flip' : dy > 2 * dx ? 'flipV' : null;
    if (placed) {
      const best = guessMirrorKind(src, dst, MIRROR_KINDS.filter(k => k !== placed));
      return mirrorMiss(src, dst, best) < mirrorMiss(src, dst, placed) / 2 ? best : placed;
    }
  }
  let best = kinds[0], bestD = Infinity;
  for (const kind of kinds) {
    const d = mirrorMiss(src, dst, kind);
    if (d < bestD - 1e-6) { best = kind; bestD = d; }
  }
  return best;
}

// how far src and dst land from each other's outlines under a kind, both ways round
function mirrorMiss(src, dst, kind) {
  const miss = (from, to, kind) => {
    const pts = regionOutline(from), onto = regionOutline(to);
    let d = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      for (const r of [p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }]) {
        const m = mirrorPointKind(from, to, r.x, r.y, kind);
        d += snapToOutline(onto, m.x, m.y).d;
      }
    }
    return d;
  };
  return miss(src, dst, kind) + miss(dst, src, kind);
}
// Where (x, y) in src lands in its twin dst: the same spot as a share of each
// box, turned or mirrored as the kind says.
export function mirrorPointKind(src, dst, x, y, kind) {
  let u = src.w ? (x - src.x) / src.w : 0, v = src.h ? (y - src.y) / src.h : 0;
  if (kind === 'flip' || kind === 'rot180') u = 1 - u;
  if (kind === 'flipV' || kind === 'rot180') v = 1 - v;
  return { x: dst.x + u * dst.w, y: dst.y + v * dst.h };
}

// ---------- centerline ----------
// A region that spans the middle of the car (bonnet, roof, bumpers) can carry
// "center": two twin corners, one each side — { a, b }. Its centerline runs
// through the point halfway between them, square to the line joining them, so
// it comes out right however the region is turned on the sheet.

// { mid, dir (unit vector along the line), angle (degrees, as layers rotate),
//   p0, p1 (the line's ends, spanning the region) } — or null without a center
export function centerLine(r) {
  if (!r.center) return null;
  const { a, b } = r.center;
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  if (!len) return null;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const dir = { x: -dy / len, y: dx / len };
  let t0 = Infinity, t1 = -Infinity;
  for (const q of regionOutline(r)) {
    const t = (q.x - mid.x) * dir.x + (q.y - mid.y) * dir.y;
    if (t < t0) t0 = t;
    if (t > t1) t1 = t;
  }
  return {
    mid, dir, angle: Math.atan2(dir.y, dir.x) * 180 / Math.PI,
    p0: { x: mid.x + dir.x * t0, y: mid.y + dir.y * t0 },
    p1: { x: mid.x + dir.x * t1, y: mid.y + dir.y * t1 },
  };
}

// (x, y) mirrored across the region's centerline
export function mirrorAcross(r, x, y) {
  const c = centerLine(r);
  if (!c) return { x, y };
  const vx = x - c.mid.x, vy = y - c.mid.y;
  const along = vx * c.dir.x + vy * c.dir.y;
  return { x: c.mid.x + 2 * along * c.dir.x - vx, y: c.mid.y + 2 * along * c.dir.y - vy };
}

// ---------- trimming ----------

// Push an outline outwards by d px (each corner along the average of its two
// edges' outward directions). Good for the few px of bleed a trim needs; not a
// general polygon offset.
export function growOutline(pts, d) {
  let area = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) area += pts[j].x * pts[i].y - pts[i].x * pts[j].y;
  const sign = area > 0 ? 1 : -1; // which side of an edge is outside
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const e1 = norm(p.x - a.x, p.y - a.y), e2 = norm(b.x - p.x, b.y - p.y);
    // outward normals of the two edges meeting here, averaged
    const m = norm(sign * (e1.y + e2.y), -sign * (e1.x + e2.x));
    return { x: p.x + m.x * d, y: p.y + m.y * d };
  });
}
function norm(x, y) {
  const l = Math.hypot(x, y);
  return l ? { x: x / l, y: y / l } : { x: 0, y: 0 };
}

// The window a layer is trimmed to when the user picks the spot (x, y) in a
// region: the region's outline — or, when it has a centerline, the half of it
// on that spot's side — grown by `bleed` px. The bleed keeps paint under the
// very edge of the piece (the sim blends a little across piece edges) and lets
// the two halves of a centre piece overlap by a hair instead of leaving a seam.
export function trimShape(r, x, y, bleed = 3) {
  let pts = regionOutline(r);
  const c = centerLine(r);
  if (c) {
    // keep the side of the centerline that (x, y) is on
    const nx = -c.dir.y, ny = c.dir.x;
    const side = (q) => (q.x - c.mid.x) * nx + (q.y - c.mid.y) * ny;
    const keep = side({ x, y }) >= 0 ? 1 : -1;
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      const sp = side(p) * keep, sq = side(q) * keep;
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
    }
    if (out.length >= 3) pts = out;
  }
  return growOutline(pts, bleed).map(q => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }));
}

// Panel names are lowercase letters, digits and _ only (left_door, rear_wing_2):
// a space or anything else becomes _. The id is made the same way.
export const cleanName = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

// An id made from a name, with _2, _3... added when the map already has it.
export function uniqueRegionId(name, map) {
  const base = cleanName(name) || 'region';
  const taken = new Set(map.regions.map(r => r.id));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
  return id;
}

// Rename a region. Its id follows the new name (see uniqueRegionId), and a
// mirror partner pointing at the old id is repointed, as is a layer set to
// Continue across edges from it (its `continues` holds the panel's id), and one
// whose pattern is on it.
export function renameRegion(map, region, name, layers = []) {
  if (!region.kind) name = cleanName(name) || region.name;
  const others = map.regions.filter(r => r !== region);
  const id = uniqueRegionId(name, { regions: others });
  for (const r of others) if (r.mirror === region.id) r.mirror = id;
  for (const l of map.links || []) for (const side of ['a', 'b']) if (l[side].region === region.id) l[side].region = id;
  for (const pl of map.places || []) for (const k of ['piece', 'at']) if (pl[k].region === region.id) pl[k].region = id;
  for (const cl of map.carLines || []) cl.regions = cl.regions.map(r => (r === region.id ? id : r));
  for (const l of layers) {
    if (l.continues === region.id) l.continues = id;
    if (l.pattern) { const as = (r) => (r === region.id ? id : r); l.pattern = { ...l.pattern, panels: l.pattern.panels.map(as), fit: l.pattern.fit.map(as) }; }
    if (l.along) l.along = { ...l.along, lines: l.along.lines.map(cl => ({ ...cl, regions: cl.regions.map(r => (r === region.id ? id : r)) })) };
  }
  region.id = id;
  region.name = name;
  return region;
}

// ---------- groups ----------
// Panels that are painted together (a mirror's shell, arm and triangle, on both
// sides) carry the same `group`, and Fill panel fills them all at once.
const groupName = (name) => String(name || '').replace(/\s+/g, ' ').trim().slice(0, MAP_LIMITS.name).trim();
// every group in the map, in the order they are first met
export const groupNames = (map) => [...new Set(map.regions.filter(r => !r.kind && r.group).map(r => r.group))];
// the panels in a group, by its name; none once the last one is taken out
export const inGroup = (map, name) => (name ? map.regions.filter(r => !r.kind && r.group === name) : []);
// the panels in this one's group, itself included; on its own when it has none
export const groupOf = (map, region) => (region.group ? inGroup(map, region.group) : [region]);
// Put a panel in a group, or in none (an empty name). A group already there is
// found whatever its capitals → the group's name, or ''
export function setGroup(map, region, name) {
  const clean = groupName(name);
  if (!clean) { delete region.group; return ''; }
  region.group = groupNames(map).find(g => g.toLowerCase() === clean.toLowerCase()) || clean;
  return region.group;
}

// A group made or changed in one go: `was` its name before (null for a new one),
// ids the panels it is to have. One that was in another group moves to this one
// → what is wrong, in words, or null once it is done
export function editGroup(map, was, name, ids) {
  const clean = groupName(name), rs = ids.map(id => regionById(map, id)).filter(Boolean);
  if (!clean) return 'Type a name for the group first';
  if (!rs.length) return was ? 'Pick at least one panel, or delete the group' : 'Click the panels to put in the group first';
  const same = (g) => g.toLowerCase() === clean.toLowerCase();
  if (groupNames(map).some(g => g !== was && same(g))) return `There is already a group called ${groupNames(map).find(g => g !== was && same(g))}`;
  for (const r of inGroup(map, was)) delete r.group; // first, so a name with only its capitals changed takes
  for (const r of rs) setGroup(map, r, clean);
  return null;
}
// A panel clicked while a group is being picked: added, or taken out if it was in → the new list
export const togglePick = (ids, id) => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);

// what each mirrorKind looks like, for the panel settings
export const MIRROR_NAMES = { flip: 'Left/Right', flipV: 'Top/Bottom', rot180: 'Turned 180°', same: 'Same way' };

// Set how a pair lies on the sheet by hand, when the guess got it wrong. The
// twins of links on either panel are moved to match (each link made first
// keeps its place, its twin follows), and links that can now have a twin get
// one → how many twins were moved or added
export function setMirrorKind(map, region, kind) {
  const partner = region.mirror && regionById(map, region.mirror);
  if (!partner || !MIRROR_KINDS.includes(kind)) return 0;
  const on = (l) => [l.a.region, l.b.region].some(id => id === region.id || id === partner.id);
  const pairs = [], done = new Set();
  for (const l of map.links || []) {
    if (done.has(l) || !on(l)) continue;
    const t = twinOf(map, l); // found under the old kind, before it changes
    done.add(l);
    if (t) { done.add(t); pairs.push([l, t]); }
  }
  region.mirrorKind = partner.mirrorKind = kind;
  for (const [l, t] of pairs) syncTwin(map, l, t);
  return pairs.length + addTwins(map).length;
}

// Moving a panel's centreline: → a function that sets it, as often as a drag needs, and
// lays the links on the panel to match. One side of each stays where it is and the
// other follows: the one worked on last, by lastDone(link) → { n, t } (n: higher is
// later; t: the point of a link across the middle), or else the one made first
export function recentre(map, region, lastDone = () => null) {
  const pairs = [], across = [], done = new Set();
  if (!region.mirror) for (const l of map.links || []) {
    if (done.has(l) || l.apart || ![l.a.region, l.b.region].includes(region.id)) continue;
    const t = twinOf(map, l), at = lastDone(l), other = t && lastDone(t);
    if (t) { done.add(t); pairs.push(other && other.n > (at ? at.n : -1) ? [t, l] : [l, t]); }
    else if (centreOf(map, l)) {
      const late = !!at && at.t > 0.5, keep = linkMids(map, l).map(q => q.t).filter(t => t > 0.5 === late);
      across.push([l, keep]);
    }
  }
  return (center) => {
    region.center = center;
    for (const [l, t] of pairs) syncTwin(map, l, t);
    for (const [l, ts] of across) {
      for (const t of ts) dropMid(l, roundT(1 - t));
      for (const t of ts) mirrorMid(map, l, t);
    }
  };
}

// Pair a region with its mirror partner on the other side of the car (or,
// with no partner id, unpair it). Pairs always point both ways, so whatever
// either region was paired with before is released. How the two lie on the
// sheet is recorded as their mirrorKind, guessed from their outlines.
export function setMirror(map, region, partnerId) {
  const partner = partnerId ? regionById(map, partnerId) : null;
  for (const r of [region, partner]) {
    if (!r) continue;
    const old = r.mirror && regionById(map, r.mirror);
    if (old && old.mirror === r.id) { delete old.mirror; delete old.mirrorKind; }
    delete r.mirror;
    delete r.mirrorKind;
  }
  if (partner && partner !== region) {
    region.mirror = partner.id;
    partner.mirror = region.id;
    region.mirrorKind = partner.mirrorKind = guessMirrorKind(region, partner);
    delete region.noPair; delete partner.noPair;
  }
}

// Twins the map could have but doesn't yet, for the Pair panels list to put to
// the user. Panels already paired, given a centreline (they are their own twin)
// or marked as having no pair are left out. Two panels are a candidate only at
// the same size, give or take 5%; how well one's outline lands on the other's,
// flipped the best way, is the fit (1: exactly, 0: off by a twentieth of their
// size on average). Each panel is suggested with the one it fits best, and only
// when that one fits it best back.
// → { pairs: [{ a, b, fit, exact, weak }] best first, none: [panels with no suggestion] }
// exact: the outlines match to under half a pixel (and 99%), with no other panel that close;
// weak: a loose fit, or another panel fits nearly as well.
export function suggestPairs(map) {
  const open = map.regions.filter(r => !r.kind && !r.mirror && !r.center && !r.noPair);
  const near = (p, q) => Math.abs(p - q) <= 0.05 * Math.max(p, q);
  const score = new Map(), best = new Map();
  for (let i = 0; i < open.length; i++) for (let j = i + 1; j < open.length; j++) {
    const a = open[i], b = open[j];
    if (!(near(a.w, b.w) && near(a.h, b.h)) && !(near(a.w, b.h) && near(a.h, b.w))) continue;
    const n = 2 * (regionOutline(a).length + regionOutline(b).length);
    const miss = mirrorMiss(a, b, guessMirrorKind(a, b)) / n; // on average, in px
    for (const [p, q] of [[a, b], [b, a]]) {
      const s = score.get(p) || [];
      s.push({ q, miss });
      score.set(p, s);
    }
  }
  for (const [p, s] of score) { s.sort((x, y) => x.miss - y.miss); best.set(p, s); }
  const pairs = [], paired = new Set();
  for (const a of open) {
    const s = best.get(a);
    if (!s || paired.has(a)) continue;
    const b = s[0].q, back = best.get(b);
    if (back[0].q !== a) continue;
    const size = (a.w + a.h + b.w + b.h) / 4, miss = s[0].miss;
    const fit = Math.max(0, 1 - miss / (0.05 * size));
    if (fit <= 0) continue;
    // the runner-up for either panel, as a share of this fit's miss
    const second = Math.min(s[1] ? s[1].miss : Infinity, back[1] ? back[1].miss : Infinity);
    const close = second < Math.max(miss * 1.5, miss + 0.5);
    pairs.push({ a, b, fit, exact: miss < 0.5 && fit >= 0.99 && !close, weak: fit < 0.8 || close });
    paired.add(a); paired.add(b);
  }
  pairs.sort((x, y) => y.fit - x.fit);
  return { pairs, none: open.filter(r => !paired.has(r)) };
}

// the region's shape as corners: its outline, or the four corners of its box
export function regionOutline(r) {
  return r.points || [
    { x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h },
  ];
}

// distance from (x, y) to the segment a-b
function segDist(a, b, x, y) {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
}

// A test for spots near a stretch of a panel's edge (pts along it, from
// linkPoints): true when the straight way from the spot to the nearest point of
// the stretch stays inside the panel. Where a panel folds back close to itself,
// a band along one side of a slit stops at the slit instead of jumping across
// it; at a corner it still runs right into the corner. Only outline within
// `reach` px of the stretch is looked at.
export function nearestIsStretch(outline, stretch, reach) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of stretch) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
  const near = [];
  outline.forEach((b, i) => {
    const a = outline[(i || outline.length) - 1];
    if (Math.max(a.x, b.x) >= x0 - reach && Math.min(a.x, b.x) <= x1 + reach && Math.max(a.y, b.y) >= y0 - reach && Math.min(a.y, b.y) <= y1 + reach) near.push([a, b]);
  });
  // The stretch's and the outline's segments in a grid, so a spot looks only at
  // the cells round it: a spot within CELL of the stretch finds its nearest
  // point there, and its short way to that point can only cross outline there.
  // A spot further out (none, for a band 2*reach wide) looks at everything.
  const CELL = reach + 2, cellOf = (v) => Math.floor(v / CELL);
  const i0 = cellOf(x0 - reach) - 1, j0 = cellOf(y0 - reach) - 1, ni = cellOf(x1 + reach) + 2 - i0, nj = cellOf(y1 + reach) + 2 - j0;
  const grid = (segs) => { // each cell: the segments passing through it (cells outside the box are left empty)
    const g = Array.from({ length: ni * nj }, () => []);
    segs.forEach(([a, b], k) => {
      for (let i = Math.max(0, cellOf(Math.min(a.x, b.x)) - i0); i <= Math.min(ni - 1, cellOf(Math.max(a.x, b.x)) - i0); i++)
        for (let j = Math.max(0, cellOf(Math.min(a.y, b.y)) - j0); j <= Math.min(nj - 1, cellOf(Math.max(a.y, b.y)) - j0); j++) g[i * nj + j].push(k);
    });
    return g;
  };
  const segs = stretch.slice(1).map((b, k) => [stretch[k], b]), segGrid = grid(segs), nearGrid = grid(near);
  const every = [segs.map((_, k) => k)], everyNear = [near.map((_, k) => k)];
  // the lists of the 3x3 cells round a spot; a segment in two of them is looked at twice, which is harmless
  const around = (g, x, y) => {
    const ci = cellOf(x) - i0, cj = cellOf(y) - j0;
    if (ci < 1 || cj < 1 || ci > ni - 2 || cj > nj - 2) return null; // off the grid: look at everything
    return [g[(ci - 1) * nj + cj - 1], g[(ci - 1) * nj + cj], g[(ci - 1) * nj + cj + 1], g[ci * nj + cj - 1], g[ci * nj + cj], g[ci * nj + cj + 1], g[(ci + 1) * nj + cj - 1], g[(ci + 1) * nj + cj], g[(ci + 1) * nj + cj + 1]];
  };
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const crosses = (p, q, a, b) => cross(p, q, a) * cross(p, q, b) < 0 && cross(a, b, p) * cross(a, b, q) < 0;
  let bx = 0, by = 0, bd = Infinity;
  const nearest = (x, y, lists) => {
    let bk = Infinity;
    bd = Infinity;
    for (const l of lists) for (const k of l) {
      const [a, b] = segs[k], dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
      const qx = a.x + t * dx, qy = a.y + t * dy, d = Math.hypot(qx - x, qy - y);
      if (d < bd || (d === bd && k < bk)) { bd = d; bx = qx; by = qy; bk = k; } // the first of equals, as a plain scan gives
    }
  };
  return (x, y) => {
    const cells = around(segGrid, x, y);
    if (cells) nearest(x, y, cells);
    const local = cells && bd <= CELL;
    if (!local) nearest(x, y, every);
    if (bd === Infinity || bd < 0.5) return true;
    // stop half a px short of the edge, so the edge the point sits on doesn't count
    const p = { x, y }, q = { x: bx + (x - bx) * 0.5 / bd, y: by + (y - by) * 0.5 / bd };
    for (const l of local ? around(nearGrid, x, y) : everyNear) for (const k of l) if (crosses(p, q, near[k][0], near[k][1])) return false;
    return true;
  };
}

// What a panel's label says: only its number while it has the name it was found
// with (panel_13), as that can be drawn bigger, or the name it was given.
// line: it would read as another number upside down (6 and 9, 68 and 89), and a
// panel can lie any way up on the car, so it is underlined.
export function panelLabel(name) {
  const n = (/^panel_(\d+)$/.exec(name) || [])[1];
  if (!n) return { text: name, number: false, line: false };
  const over = [...n].reverse().map(d => ({ 0: '0', 1: '1', 6: '9', 8: '8', 9: '6' })[d]);
  return { text: n, number: true, line: !over.includes(undefined) && over[0] !== '0' && over.join('') !== n };
}

// A point well inside the region to hang a label on, and how much room it has
// there (px to the nearest edge). Points inside any `avoid` region are skipped,
// so a label keeps clear of smaller regions sitting on top of this one.
// ponytail: best of a 24x24 grid over the box, not the true widest point —
// swap in a proper pole-of-inaccessibility search if labels land badly.
export function labelPoint(r, avoid = []) {
  const pts = regionOutline(r);
  const N = 24;
  let best = { x: r.x + r.w / 2, y: r.y + r.h / 2, room: 0 };
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = r.x + (i + 0.5) * r.w / N, y = r.y + (j + 0.5) * r.h / N;
      if (!pointInPolygon(pts, x, y) || regionAt({ regions: avoid }, x, y)) continue;
      let room = Infinity;
      for (let k = 0, m = pts.length - 1; k < pts.length; m = k++) room = Math.min(room, segDist(pts[m], pts[k], x, y));
      if (room > best.room) best = { x, y, room };
    }
  }
  return best;
}

// ---------- piece detection ----------
// A template's wireframe draws every piece of the sheet as its own connected
// network of lines, with clear space between pieces. So each connected network
// is one piece, and the outer edge of the network is the piece's outline.

function polygonArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j].x * pts[i].y - pts[i].x * pts[j].y;
  return Math.abs(a) / 2;
}

// Walk the outer edge of the 8-connected blob whose first pixel in scan order
// is (x0, y0), along pixel edges with the blob on the right. Returns the
// corners, clockwise on screen.
function traceOutline(mask, w, h, x0, y0) {
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] > 0;
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1]; // E S W N
  const RX = [0, -1, -1, 0], RY = [0, 0, -1, -1]; // pixel ahead-right of a corner, per heading
  const pts = [];
  let x = x0, y = y0, d = 0;
  do {
    x += DX[d]; y += DY[d];
    const l = (d + 3) % 4; // ahead-left is ahead-right of the heading one turn left
    const nd = at(x + RX[l], y + RY[l]) ? l : at(x + RX[d], y + RY[d]) ? d : (d + 1) % 4;
    if (nd !== d) pts.push({ x, y });
    d = nd;
  } while (x !== x0 || y !== y0 || d !== 0);
  return pts;
}

// Douglas-Peucker on a closed ring: drop corners that sit within `tol` pixels
// of the line between the corners kept either side.
export function simplifyOutline(pts, tol) {
  const n = pts.length;
  if (n < 4 || tol <= 0) return pts;
  let far = 1, best = -1;
  for (let i = 1; i < n; i++) {
    const d = (pts[i].x - pts[0].x) ** 2 + (pts[i].y - pts[0].y) ** 2;
    if (d > best) { best = d; far = i; }
  }
  const keep = new Uint8Array(n);
  keep[0] = keep[far] = 1;
  const stack = [[0, far], [far, n]]; // index n is pts[0] again, closing the ring
  while (stack.length) {
    const [a, b] = stack.pop();
    const A = pts[a], B = pts[b % n];
    let idx = -1, max = tol;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(A, B, pts[i].x, pts[i].y);
      if (d > max) { max = d; idx = i; }
    }
    if (idx !== -1) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// mask: w*h bytes, non-zero where the wireframe has a line. Returns one
// outline (array of { x, y }) per piece, largest first.
// minArea drops specks; tolerance is how far (px) a simplified outline may
// stray from the traced one — raise it for fewer points, lower for a closer fit.
export function detectPieces(mask, w, h, { minArea = 300, tolerance = 2 } = {}) {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const found = [];
  for (let p0 = 0; p0 < w * h; p0++) {
    if (!mask[p0] || seen[p0]) continue;
    // flood the whole network so it is traced once, from its first pixel
    let n = 0;
    stack[n++] = p0; seen[p0] = 1;
    while (n) {
      const p = stack[--n], x = p % w, y = (p - x) / w;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
          const q = ny * w + nx;
          if (mask[q] && !seen[q]) { seen[q] = 1; stack[n++] = q; }
        }
      }
    }
    const x0 = p0 % w;
    const pts = simplifyOutline(traceOutline(mask, w, h, x0, (p0 - x0) / w), tolerance);
    const area = polygonArea(pts);
    if (pts.length >= 3 && area >= minArea) found.push({ pts, area });
  }
  return found.sort((a, b) => b.area - a.area).map(f => f.pts);
}

// a region map with one outlined region per detected piece, "Panel 1" being
// the largest — small pieces come last so they win the hover inside big ones
export function piecesRegionMap(car, outlines) {
  const map = createRegionMap(car);
  outlines.forEach((outline, i) => {
    const points = outline.map(q => ({ x: Math.round(q.x), y: Math.round(q.y) }));
    const xs = points.map(q => q.x), ys = points.map(q => q.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    map.regions.push({
      id: `piece_${i + 1}`, name: `panel_${i + 1}`, // the id keeps its old word: maps already saved use it
      x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, points,
    });
  });
  return map;
}

// ---------- seam links ----------
// A link says "this stretch of one region's edge meets that stretch of
// another's on the car": { a: { region, from, to }, b: { region, from, to } }.
// a.from meets b.from and a.to meets b.to; in between, equal fractions of the
// two stretches are taken to meet. Where the regions sit on the sheet, and how
// they are turned, does not matter. A long edge that meets two regions simply
// carries two links. A side may also say which way round the outline it runs
// from `from` to `to` (dir: 1 = the order the corners are listed, -1 = the
// other way); without it, the shorter way is meant.
// Panels are not stretched evenly on the sheet, so a side may also hold middle
// points, mids: [{ t, x, y }]: the spot (x, y) is `t` of the way along the
// join (0 at from, 1 at to), and the rest is spread evenly between them. The
// spots at the same t on the two sides meet on the car. See addMid.

// distance along the outline to each corner, plus the full way round
function arcs(pts) {
  const cum = [0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  return cum;
}

function atArc(pts, cum, s) {
  const L = cum[pts.length];
  s = ((s % L) + L) % L;
  let i = 0;
  while (i < pts.length - 1 && cum[i + 1] < s) i++;
  const a = pts[i], b = pts[(i + 1) % pts.length], seg = cum[i + 1] - cum[i];
  const t = seg ? (s - cum[i]) / seg : 0;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// The spot on the outline nearest (x, y): { x, y, s (distance along the
// outline), d (distance from the given point) }. A corner within `corner` px
// wins over the bare edge, so a click near a corner lands exactly on it.
export function snapToOutline(pts, x, y, corner = 0) {
  const cum = arcs(pts);
  let best = { d: Infinity };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
    const px = a.x + t * dx, py = a.y + t * dy, d = Math.hypot(x - px, y - py);
    if (d < best.d) best = { x: px, y: py, s: cum[i] + t * Math.sqrt(len2), d };
  }
  let near = corner;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(x - pts[i].x, y - pts[i].y);
    if (d <= near) { near = d; best = { x: pts[i].x, y: pts[i].y, s: cum[i], d }; }
  }
  return best;
}

// The stretch of outline between the sharp corners (a turn of `deg` or more) either
// side of the spot nearest (x, y): { start, len } as distances round the outline,
// or null when there are no sharp corners. On a corner, `d`'s sign picks the side.
// Gentle bends don't count: a traced curve is lots of short straight bits.
export function edgeSpan(pts, x, y, d, deg = 45) {
  const cum = arcs(pts), L = cum[pts.length], s = snapToOutline(pts, x, y).s, n = pts.length;
  const cs = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
    const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y, k = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    if (k && Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / k))) >= deg * Math.PI / 180) cs.push(cum[i]);
  }
  if (!cs.length) return null;
  const ahead = (u) => (u - s + L) % L, behind = (u) => (s - u + L) % L, eps = 1e-6;
  const at = cs.find((u) => ahead(u) < eps || ahead(u) > L - eps); // the corner s sits on, if any
  const others = cs.filter((u) => u !== at);
  const next = others.length ? others.reduce((p, u) => (ahead(u) < ahead(p) ? u : p)) : at;
  const prev = others.length ? others.reduce((p, u) => (behind(u) < behind(p) ? u : p)) : at;
  const [start, end] = at === undefined ? [prev, next] : d > 0 ? [at, next] : [prev, at];
  return { start, len: ((end - start) % L + L) % L || L };
}

// The spot `d` px further round the outline from the outline spot nearest (x, y);
// negative goes back. Kept inside `span` (from edgeSpan) when one is given.
export function slideAlong(pts, x, y, d, span = null) {
  const cum = arcs(pts), L = cum[pts.length], s = snapToOutline(pts, x, y).s;
  if (!span) return atArc(pts, cum, s + d);
  let u = ((s - span.start) % L + L) % L; // how far into the span s is
  if (L - u < 1e-6) u = 0;
  if (span.len === L && u < 1e-6 && d < 0) u = L; // the only corner: going back starts from its far side
  return atArc(pts, cum, span.start + Math.max(0, Math.min(span.len, u + d)));
}

// One side of a link as a run along its region's outline: where it starts,
// how long it is and which way round it goes. Null if the region is gone.
function linkStretch(map, link, side) {
  const st = plainStretch(map, link, side), c = st && centreOf(map, link);
  if (!c) return st;
  // the middle comes first: a point on the wrong side of it, or on it, is left out
  const u = c[side], keep = st.knots.filter(q => (q.t < 0.5 ? q.u < u : q.t > 0.5 && q.u > u));
  st.knots = [...keep.filter(q => q.t < 0.5), { t: 0.5, u }, ...keep.filter(q => q.t > 0.5)];
  return st;
}
function plainStretch(map, link, side) {
  const region = regionById(map, link[side].region);
  if (!region) return null;
  const pts = regionOutline(region), cum = arcs(pts), L = cum[pts.length];
  const s0 = snapToOutline(pts, link[side].from.x, link[side].from.y).s;
  const s1 = snapToOutline(pts, link[side].to.x, link[side].to.y).s;
  const fwd = (s1 - s0 + L) % L;
  const dir = link[side].dir || (fwd <= L / 2 ? 1 : -1);
  const st = { pts, cum, L, start: s0, len: dir === 1 ? fwd : (L - fwd) % L, dir };
  // how far along (px) each t is: the ends, and the middle points in order between them. One that
  // an end has gone past, or that is out of order, is left out
  st.knots = [{ t: 0, u: 0 }];
  for (const q of link[side].mids || []) {
    const u = alongOf(st, snapToOutline(pts, q.x, q.y).s), last = st.knots[st.knots.length - 1];
    if (q.t > last.t && u > last.u && u < st.len) st.knots.push({ t: q.t, u });
  }
  st.knots.push({ t: 1, u: st.len });
  return st;
}
// A link across the middle of the car (a bumper's whole edge): where the
// centreline crosses each side is one and the same spot on the car, so it is a
// lock by itself, half way along the join (t 0.5), and what is done on one half
// is done on the other. → { a, b } (px along each side), or null: a panel with no
// centreline, or a link that only just reaches over it, which has a twin instead.
const centres = new WeakMap(); // link → { key, c }: a pattern asks for it at hundreds of spots
function centreOf(map, link) {
  if (!link.a || !link.b) return null;
  const ra = regionById(map, link.a.region), rb = regionById(map, link.b.region);
  if (!ra || !rb || ra.mirror || rb.mirror || !ra.center || !rb.center) return null;
  const at = (r, sd) => [r.center.a.x, r.center.a.y, r.center.b.x, r.center.b.y, r.x, r.y, r.w, r.h, sd.from.x, sd.from.y, sd.to.x, sd.to.y, sd.dir];
  const key = [...at(ra, link.a), ...at(rb, link.b)].join(), kept = centres.get(link);
  if (kept && kept.key === key && kept.pa === ra.points && kept.pb === rb.points) return kept.c;
  const a = crossing(plainStretch(map, link, 'a'), centerLine(ra)), b = crossing(plainStretch(map, link, 'b'), centerLine(rb));
  const c = a !== null && b !== null ? { a, b } : null;
  centres.set(link, { key, pa: ra.points, pb: rb.points, c });
  return c;
}
// how far along a stretch it crosses a panel's centreline, nearest its middle; null when it does not, or only near an end
function crossing(st, cl) {
  if (!cl || !st.len) return null;
  const n = Math.max(2, Math.ceil(st.len / 4));
  const off = (u) => { const q = atArc(st.pts, st.cum, st.start + st.dir * u); return (q.x - cl.mid.x) * cl.dir.y - (q.y - cl.mid.y) * cl.dir.x; };
  let best = null, u0 = 0, d0 = off(0);
  for (let k = 1; k <= n; k++) {
    const u1 = st.len * k / n, d1 = off(u1);
    if ((d0 < 0) !== (d1 < 0)) { const u = u0 + (u1 - u0) * d0 / (d0 - d1); if (best === null || Math.abs(u - st.len / 2) < Math.abs(best - st.len / 2)) best = u; }
    u0 = u1; d0 = d1;
  }
  return best !== null && best >= st.len / 4 && best <= st.len * 3 / 4 ? best : null;
}
// how far along a stretch (px, the way it runs) a distance round its outline is
const alongOf = (st, s) => ((st.dir * (s - st.start)) % st.L + st.L) % st.L;
// between how far along the join a spot is (t, 0 to 1) and how far along this side (u, px)
function between(knots, from, to, v) {
  let i = 1;
  while (i < knots.length - 1 && v > knots[i][from]) i++;
  const p = knots[i - 1], q = knots[i], d = q[from] - p[from];
  return d ? p[to] + (q[to] - p[to]) * (v - p[from]) / d : p[to];
}
const spotAt = (st, t) => atArc(st.pts, st.cum, st.start + st.dir * between(st.knots, 't', 'u', t));

// Which way round its outline a link side currently runs (1 or -1). Storing
// this on the side as `dir` keeps it running that way while an end is moved,
// even once the stretch grows past half the outline.
export function linkDir(map, link, side) {
  const st = linkStretch(map, link, side);
  return st ? st.dir : 1;
}

// points along one side of a link from fraction t0 to t1 of its stretch,
// about every `step` px — for drawing it
export function linkPoints(map, link, side, t0 = 0, t1 = 1, step = 6) {
  const st = linkStretch(map, link, side);
  if (!st) return [];
  const n = Math.max(1, Math.ceil(Math.abs(t1 - t0) * st.len / step));
  const out = [];
  for (let k = 0; k <= n; k++) out.push(spotAt(st, t0 + (t1 - t0) * k / n));
  return out;
}

// One side of a link in `n` even parts of the join, for drawing its colours:
// [[points of part 1], [points of part 2], …], each starting where the last ends
export function linkParts(map, link, side, n, step = 6) {
  const st = linkStretch(map, link, side);
  if (!st) return [];
  const m = Math.max(1, Math.ceil(st.len / n / step));
  return Array.from({ length: n }, (_, k) => Array.from({ length: m + 1 }, (_, i) => spotAt(st, (k + i / m) / n)));
}
// length in px of the longer side of a link
export function linkLength(map, link) {
  const a = linkStretch(map, link, 'a'), b = linkStretch(map, link, 'b');
  return Math.max(a ? a.len : 0, b ? b.len : 0);
}

// The same link on the other side of the car: each side carried to its
// panel's twin (or, for a panel with no twin, across its own centreline) and
// landed on that panel's edge. Null when a side's panel has neither, or when
// the result is already in the map, or is the link itself: a whole edge across
// the centreline is its own twin. An outline is never drawn quite even, so that
// one lands a few px off, more on a long edge: a tenth of its length is let by.
export function twinLink(map, link) {
  if (centreOf(map, link)) return null;
  const out = carriedLink(map, link);
  if (out && sameLink(link, out, Math.max(2, Math.min(30, linkLength(map, link) * 0.1)))) return null;
  return out && !(map.links || []).some(l => sameLink(l, out, 2)) ? out : null;
}
// every link that has no twin yet but could have one now (after a pairing or a
// centreline is added) gets its twin → the twins added
export function addTwins(map) {
  const added = [];
  tidyLinks(map);
  for (const l of [...(map.links || [])]) {
    const t = !l.apart && !twinOf(map, l) && twinLink(map, l);
    if (t) { map.links.push(t); added.push(t); }
  }
  return added;
}
// A link across the middle of the car is its own twin. Older builds put a second
// one over it, which hid what was done to the first: that one goes, and so do middle
// points left on the wrong side of the centreline or past an end.
function tidyLinks(map) {
  const drop = new Set();
  for (const l of map.links || []) {
    if (drop.has(l)) continue;
    if (centreOf(map, l)) {
      const over = carriedLink(map, l);
      for (const o of map.links) if (o !== l && !drop.has(o) && (sameLink(o, l, 30) || (over && sameLink(o, over, 30)))) drop.add(o);
    }
    if (midsFit(map, l)) continue;
    const ok = ['a', 'b'].map(k => linkStretch(map, l, k).knots);
    for (const q of linkMids(map, l)) if (!ok.every(ks => ks.some(sameT(q.t)))) dropMid(l, q.t);
  }
  if (drop.size) map.links.splice(0, map.links.length, ...map.links.filter(l => !drop.has(l)));
}
// the link already in the map that is this one's twin (made with it, and maybe
// nudged a little since), or null
export function twinOf(map, link) {
  return link.apart ? null : otherSide(map, link);
}
// the same, for a link set apart from its twin too: the two may have been moved well
// away from each other by then, so the nearest one set apart as well is it
// ponytail: up to 100 px; a pair moved further apart than that is not known as one again
export function otherSide(map, link) {
  if (centreOf(map, link)) return null;
  const out = carriedLink(map, link);
  if (!out) return null;
  const all = (map.links || []).filter(l => l !== link && !l.apart === !link.apart);
  if (!link.apart) return all.find(l => sameLink(l, out, 30)) || null;
  let best = null, near = 100;
  for (const l of all) { const d = linkGap(l, out); if (d < near) { near = d; best = l; } }
  return best;
}
// can what is done to this link be done on the other side of the car too?
export const hasOtherSide = (map, link) => !!(link.apart || centreOf(map, link) || otherSide(map, link));
// A panel is not always drawn even, so a link and its twin can be set apart: each is
// then moved by itself. Nothing moves as they part. Put back, the twin is laid to
// match this link again (one across the centreline: at its next change) → the twin, or null
export function setApart(map, link, apart) {
  const twin = otherSide(map, link);
  for (const l of [link, twin]) if (l) { if (apart) l.apart = true; else delete l.apart; }
  if (!apart && twin) syncTwin(map, link, twin);
  else if (!apart) addTwins(map); // the other one was removed meanwhile
  return twin;
}
// after a link is edited: its twin (from twinOf, found before the edit) set to
// match it again, carried across the same way it was made → false if it can't be
export function syncTwin(map, link, twin) {
  const out = carriedLink(map, link);
  if (out) { twin.a = out.a; twin.b = out.b; }
  return !!out;
}
// the same two stretches, either way round, ends within tol px
export const sameLink = (l, o, tol) => linkGap(l, o) < tol;
// how far (px) the worst end of one link is from the other's, either way round; Infinity on other panels
function linkGap(l, o) {
  const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const gap = (s, t) => (s.region !== t.region ? Infinity : Math.min(Math.max(d(s.from, t.from), d(s.to, t.to)), Math.max(d(s.from, t.to), d(s.to, t.from))));
  return Math.min(Math.max(gap(l.a, o.a), gap(l.b, o.b)), Math.max(gap(l.a, o.b), gap(l.b, o.a)));
}
function carriedLink(map, link) {
  const out = {};
  for (const side of ['a', 'b']) {
    const src = regionById(map, link[side].region);
    const dst = src && (src.mirror ? regionById(map, src.mirror) : centerLine(src) ? src : null);
    if (!dst) return null;
    const kind = MIRROR_KINDS.includes(src.mirrorKind) ? src.mirrorKind : src.mirror && guessMirrorKind(src, dst);
    const pts = regionOutline(dst);
    const carry = (q) => {
      const p = src.mirror ? mirrorPointKind(src, dst, q.x, q.y, kind) : mirrorAcross(src, q.x, q.y);
      const s = snapToOutline(pts, p.x, p.y);
      return { x: Math.round(s.x * 10) / 10, y: Math.round(s.y * 10) / 10 };
    };
    const e = { region: dst.id, from: carry(link[side].from), to: carry(link[side].to) };
    if (Math.hypot(e.from.x - e.to.x, e.from.y - e.to.y) < 2) return null;
    // run round the outline the way that passes where the original's middle lands
    const mid = carry(linkPoints(map, { [side]: { ...link[side], mids: undefined } }, side, 0.5, 0.5)[0]);
    const off = (dir) => { const q = linkPoints(map, { [side]: { ...e, dir } }, side, 0.5, 0.5)[0]; return Math.hypot(q.x - mid.x, q.y - mid.y); };
    e.dir = off(1) <= off(-1) ? 1 : -1;
    if (link[side].mids) e.mids = link[side].mids.map(q => ({ t: q.t, ...carry(q) }));
    out[side] = e;
  }
  return out;
}

// Where does the spot at (x, y) meet the other piece? If (x, y) is within
// maxDist of a linked stretch, returns { index, side, t, at, partner } — `at`
// is the spot on that stretch, `partner` the spot it meets on the other side.
export function matchPoint(map, x, y, maxDist) {
  let best = null;
  (map.links || []).forEach((link, index) => {
    for (const side of ['a', 'b']) {
      const st = linkStretch(map, link, side);
      if (!st) continue;
      const p = snapToOutline(st.pts, x, y);
      if (p.d > maxDist || (best && p.d >= best.d)) continue;
      const along = alongOf(st, p.s);
      if (along > st.len + 1e-6) continue;
      const other = linkStretch(map, link, side === 'a' ? 'b' : 'a');
      if (!other) continue;
      const t = between(st.knots, 'u', 't', Math.min(along, st.len));
      best = {
        index, side, t, d: p.d, at: { x: p.x, y: p.y },
        partner: spotAt(other, t),
      };
    }
  });
  return best;
}

// ---------- linking by edge ----------
// A link is made by clicking an edge on one panel, then the edge it meets on
// another: an edge is the whole stretch of outline between two real corners.
// (Links were once suggested from the template's mesh lines instead. Measured
// against the hand-made links of a finished map, two thirds could never be
// suggested and most of what was suggested was wrong, so that went.)

// binary-search version of atArc, for walking long outlines
function arcAt(pts, cum, s) {
  const L = cum[pts.length];
  s = ((s % L) + L) % L;
  let lo = 0, hi = pts.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cum[m] <= s) lo = m; else hi = m - 1; }
  const a = pts[lo], b = pts[(lo + 1) % pts.length], seg = cum[lo + 1] - cum[lo], t = seg ? (s - cum[lo]) / seg : 0;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, i: lo };
}
// > 0: the corners run clockwise on screen, so the inside is on the right going round
const turnOf = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; } return Math.sign(a) || 1; };

// The real corners round an outline, as distances round it, in order: where it turns 50
// degrees or more between 10 px before and 10 px after. A traced curve is
// lots of short straight bits that each turn a little, so measuring over a
// stretch leaves its wobbles out; a bend cut into a few bits counts once.
function realCorners(pts, cum) {
  const L = cum[pts.length], W = 10, found = [];
  for (let i = 0; i < pts.length; i++) {
    const s = cum[i], p = arcAt(pts, cum, s - W), q = pts[i], r = arcAt(pts, cum, s + W);
    const ux = q.x - p.x, uy = q.y - p.y, vx = r.x - q.x, vy = r.y - q.y, k = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const turn = k ? Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / k))) : 0;
    if (turn >= 50 * Math.PI / 180) found.push({ s, turn });
  }
  // a bend cut into a few bits is found at each of them: keep its sharpest
  const out = [];
  for (const c of found) {
    const last = out[out.length - 1];
    if (last && c.s - last.s < W) { if (c.turn > last.turn) out[out.length - 1] = c; }
    else out.push(c);
  }
  if (out.length > 1 && out[0].s + L - out[out.length - 1].s < W) { if (out[out.length - 1].turn > out[0].turn) out[0] = out[out.length - 1]; out.pop(); }
  return out.map(c => c.s).sort((a, b) => a - b);
}

// The whole edge at the outline spot nearest (x, y): { start, len } as
// distances round the outline, going the way the corners are listed, and
// `at`, how far along it that spot is (0 to 1). Null when the outline has
// fewer than two corners (a circle has no edge to pick out).
export function edgeAt(pts, x, y) {
  const cum = arcs(pts), L = cum[pts.length], cs = realCorners(pts, cum), n = cs.length;
  if (n < 2) return null;
  const s = snapToOutline(pts, x, y).s;
  let i = n - 1; // the corner at or before s; before the first one, that is the last one, round the join
  for (let k = 0; k < n; k++) if (cs[k] <= s + 1e-6) i = k;
  const start = cs[i], len = ((cs[(i + 1) % n] - start) % L + L) % L;
  return { start, len, at: (((s - start) % L) + L) % L / len };
}

// A panel's real corners and the edges between them, both numbered from 0 the way
// the outline is listed: edge k runs from corner k to the next one, and is the
// same whole edge a click on it picks (see edgeAt). Fewer than two corners: no edges.
// → { corners: [{ x, y }], edges: [{ from, to (corner numbers), length, mid: { x, y }, out: { x, y } }] }
// (out: which way is off the panel at the edge's middle, 1 long)
export function cornersAndEdges(region) {
  const pts = regionOutline(region), cum = arcs(pts), L = cum[pts.length], cs = realCorners(pts, cum), n = cs.length;
  const at = (s) => { const q = arcAt(pts, cum, s); return { x: q.x, y: q.y }; };
  const turn = turnOf(pts);
  const out = (s) => { const a = at(s - 2), b = at(s + 2), l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: turn * (b.y - a.y) / l, y: -turn * (b.x - a.x) / l }; };
  return {
    corners: cs.map(at),
    edges: n < 2 ? [] : cs.map((s, k) => { const length = ((cs[(k + 1) % n] - s) % L + L) % L; return { from: k, to: (k + 1) % n, length, mid: at(s + length / 2), out: out(s + length / 2) }; }),
  };
}

// How well the two sides of a link suit each other: each side's length, and how
// far apart (px, on average) their shapes stay once one is turned, sized and, if
// need be, flipped onto the other. swapped: the same with one side's ends changed
// over; much less than `off` means the link may be the wrong way round.
// → { a, b (lengths), off, swapped }, or null when a panel is gone
export function linkMatch(map, link) {
  const a = linkStretch(map, link, 'a'), b = linkStretch(map, link, 'b');
  if (!a || !b) return null;
  const N = 32, run = (st) => {
    const q = Array.from({ length: N + 1 }, (_, k) => spotAt(st, k / N));
    const mx = q.reduce((t, p) => t + p.x, 0) / q.length, my = q.reduce((t, p) => t + p.y, 0) / q.length;
    return q.map(p => ({ x: p.x - mx, y: p.y - my }));
  };
  const A = run(a), B = run(b), k = a.len ? b.len / a.len : 1;
  const apart = (P, Q) => {
    let same = 0, re = 0, im = 0, fre = 0, fim = 0;
    P.forEach((p, i) => {
      const q = Q[i], x = p.x * k, y = p.y * k;
      same += x * x + y * y + q.x * q.x + q.y * q.y;
      re += x * q.x + y * q.y; im += x * q.y - y * q.x; // the best turn as it lies...
      fre += x * q.x - y * q.y; fim += x * q.y + y * q.x; // ...and flipped over
    });
    return Math.sqrt(Math.max(0, same - 2 * Math.max(Math.hypot(re, im), Math.hypot(fre, fim))) / P.length);
  };
  return { a: a.len, b: b.len, off: apart(A, B), swapped: apart(A, [...B].reverse()) };
}

// Ends of a link that run a little way (under `reach` px) round a corner onto the
// next edge, as an end dropped just past the corner does.
// → [{ side, end: 'from' | 'to', past (px), corner: { x, y } }]
export function endsPastCorners(map, link, reach = 30) {
  const out = [];
  for (const side of ['a', 'b']) {
    const st = linkStretch(map, link, side);
    if (!st) continue;
    for (const s of realCorners(st.pts, st.cum)) {
      const along = ((st.dir * (s - st.start)) % st.L + st.L) % st.L;
      if (along > st.len) continue;
      const near = Math.min(along, st.len - along);
      if (near <= 1 || near >= reach || st.len < reach * 2) continue;
      const q = arcAt(st.pts, st.cum, s);
      out.push({ side, end: along < st.len / 2 ? 'from' : 'to', past: near, corner: { x: q.x, y: q.y } });
    }
  }
  return out;
}

// The link that is this one's match on the other side of the car, and how far
// (px) its worst end is from where this one's lands there. A link across the
// centreline can be its own match. uneven: how much (px) a side of one is longer
// than the same side of the other. → { twin, off, uneven }, twin null when there is none;
// null when one of its panels has no pair or centreline to carry it by
export function twinGap(map, link) {
  const want = carriedLink(map, link);
  if (!want) return null;
  const twin = otherSide(map, link) || (centreOf(map, link) || sameLink(link, want, 30) ? link : null);
  if (!twin) return { twin: null, off: 0, uneven: 0 };
  const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const gap = (s, t) => (s.region !== t.region ? Infinity : Math.min(Math.max(d(s.from, t.from), d(s.to, t.to)), Math.max(d(s.from, t.to), d(s.to, t.from))));
  const straight = Math.max(gap(want.a, twin.a), gap(want.b, twin.b)), crossed = Math.max(gap(want.a, twin.b), gap(want.b, twin.a));
  const len = (l, side) => { const st = linkStretch(map, l, side); return st ? st.len : 0; };
  const uneven = Math.max(...['a', 'b'].map((side) => Math.abs(len(link, side) - len(twin, straight <= crossed ? side : side === 'a' ? 'b' : 'a'))));
  return { twin, off: Math.min(straight, crossed), uneven };
}

// How much longer one edge may be than the one it meets before only a stretch
// of it, as long as the other, is linked. (Panels are not all drawn to quite
// the same scale, so edges that do meet end to end differ a little.)
const EDGE_SLACK = 1.15;

// The link two clicked edges make. a, b: { region, x, y }, a click near an
// edge of each panel; a may instead be a stretch placed by hand,
// { region, from, to } (it is kept as it is, `from` its end 1).
// - Each side is its whole edge, corner to corner. Where one edge is much
//   longer than the other (a roof against a long side panel), the long one
//   gives a stretch as long as the short one, round where it was clicked and
//   kept inside the edge.
// - Which ends meet: clicked near an end on both (the outer thirds), those two
//   ends meet. Otherwise the panels are taken to lie either side of the join,
//   as they nearly always do.
// → { a, b } with a.from meeting b.from, or null: an outline with no corners,
// or the same stretch clicked twice.
export function edgeLink(map, a, b) {
  const geo = (c) => { const r = regionById(map, c.region), pts = r && regionOutline(r), cum = pts && arcs(pts); return r ? { pts, cum, L: cum[pts.length], turn: turnOf(pts) } : null; };
  const A = geo(a), B = geo(b);
  if (!A || !B) return null;
  // a side going forward round its outline: { start, len }, where along it the click was, and whether its end 1 is the start
  const side = (G, c) => {
    if (!c.from) { const e = edgeAt(G.pts, c.x, c.y); return e && { ...e, mid: e.start + e.at * e.len }; }
    const st = linkStretch(map, { a: c }, 'a');
    return st.len ? { start: st.dir === 1 ? st.start : st.start - st.len, len: st.len, placed: true, first: st.dir === 1 } : null;
  };
  let sa = side(A, a), sb = side(B, b);
  if (!sa || !sb) return null;
  const cut = (s, len) => { const start = Math.max(s.start, Math.min(s.start + s.len - len, s.mid - len / 2)); return { ...s, start, len, at: (s.mid - start) / len }; };
  if (sb.len > sa.len * EDGE_SLACK) sb = cut(sb, sa.len);
  else if (!sa.placed && sa.len > sb.len * EDGE_SLACK) sa = cut(sa, sb.len);
  if (a.region === b.region) { // the same stretch twice is no link
    const d = (((sb.start - sa.start) % A.L) + A.L) % A.L;
    if (d < sa.len - 1 || A.L - d < sb.len - 1) return null;
  }
  const sure = (s) => s.placed || Math.abs(s.at - 0.5) > 1 / 6;
  const aFirst = sa.placed ? sa.first : sa.at <= 0.5;
  const bFirst = sure(sa) && sure(sb) ? sb.at <= 0.5 : (A.turn * B.turn === 1 ? !aFirst : aFirst);
  const pt = (G, s) => { const q = arcAt(G.pts, G.cum, s); return { x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }; };
  const ends = (G, s, first) => ({ from: pt(G, first ? s.start : s.start + s.len), to: pt(G, first ? s.start + s.len : s.start), dir: first ? 1 : -1 });
  const kept = { region: a.region, from: a.from && { x: a.from.x, y: a.from.y }, to: a.to && { x: a.to.x, y: a.to.y }, ...(a.dir ? { dir: a.dir } : {}) };
  return { a: sa.placed ? kept : { region: a.region, ...ends(A, sa, aFirst) }, b: { region: b.region, ...ends(B, sb, bFirst) } };
}

// The whole edge under a click as one side of a link, its end 1 (`from`) the
// end nearer the click: { region, from, to, dir }, or null (see edgeAt).
export function edgeSide(map, c) {
  const r = regionById(map, c.region), pts = r && regionOutline(r), e = r && edgeAt(pts, c.x, c.y);
  if (!e) return null;
  const cum = arcs(pts), first = e.at <= 0.5, pt = (s) => { const q = arcAt(pts, cum, s); return { x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }; };
  return { region: c.region, from: pt(first ? e.start : e.start + e.len), to: pt(first ? e.start + e.len : e.start), dir: first ? 1 : -1 };
}

// A link made the wrong way round put right: side b's two ends change places,
// so each end of a now meets the other end of b. The stretches stay as they are.
export function swapLinkEnds(map, link) {
  const dir = linkDir(map, link, 'b');
  [link.b.from, link.b.to] = [link.b.to, link.b.from];
  link.b.dir = -dir;
  if (link.b.mids) link.b.mids = link.b.mids.map(q => ({ ...q, t: roundT(1 - q.t) })).reverse(); // still the same spots, counted from the other end
}

// ---------- middle points ----------
const roundT = (t) => Math.round(t * 1e4) / 1e4;
const sameT = (t) => (q) => Math.abs(q.t - t) < 2e-4;
const round1 = (q) => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 });
const MID_GAP = 2; // px a middle point keeps from its neighbours and the ends

// The middle points of a link, end 1 first: [{ t, a, b }], the two spots that meet
export function linkMids(map, link) {
  const ts = [...new Set(['a', 'b'].flatMap(k => (link[k].mids || []).map(q => q.t)))].sort((p, q) => p - q);
  const A = linkStretch(map, link, 'a'), B = linkStretch(map, link, 'b');
  return A && B ? ts.map(t => ({ t, a: round1(spotAt(A, t)), b: round1(spotAt(B, t)) })) : [];
}
// where the centreline locks a link by itself: { t, a, b }, or null (see centreOf)
export function centreSpot(map, link) {
  return centreOf(map, link) && { t: 0.5, a: spotAt(linkStretch(map, link, 'a'), 0.5), b: spotAt(linkStretch(map, link, 'b'), 0.5) };
}
// false when an end has gone past a middle point, or two of them have crossed
export const midsFit = (map, link) => ['a', 'b'].every(k => {
  const st = linkStretch(map, link, k);
  return !st || (link[k].mids || []).every(q => st.knots.some(sameT(q.t)));
});
// how far along the join (0 to 1) the spot of one side nearest (x, y) is, or null when that is off the stretch
export function alongLink(map, link, side, x, y) {
  const st = linkStretch(map, link, side), u = st && alongOf(st, snapToOutline(st.pts, x, y).s);
  return st && u <= st.len + 1e-6 ? between(st.knots, 'u', 't', Math.min(u, st.len)) : null;
}

const putMid = (link, k, t, q) => { link[k].mids = [...(link[k].mids || []).filter(o => !sameT(t)(o)), { t, ...round1(q) }].sort((p, o) => p.t - o.t); };
const dropMid = (link, t) => {
  for (const k of ['a', 'b']) {
    if (!link[k].mids) continue;
    link[k].mids = link[k].mids.filter(q => !sameT(t)(q));
    if (!link[k].mids.length) delete link[k].mids;
  }
};
// how far along (px) the point at t may go on a side: between its neighbours, the centreline and the ends
function roomOf(st, t) {
  const before = st.knots.filter(q => q.t < t - 2e-4), after = st.knots.filter(q => q.t > t + 2e-4);
  return [before[before.length - 1].u + MID_GAP, after[0].u - MID_GAP];
}
// On a link across the centreline, the match of the point at t on the other half
// is put where that one's spots land there (on `only` one side, or both). Where
// there is no room for it (that half is shorter) the point has none.
function mirrorMid(map, link, t, only = null) {
  if (link.apart || !centreOf(map, link)) return;
  const v = roundT(1 - t), spots = {}, had = (link.a.mids || []).some(sameT(v));
  for (const k of only && had ? [only] : ['a', 'b']) {
    const q = (link[k].mids || []).find(sameT(t)), st = linkStretch(map, link, k), p = q && mirrorAcross(regionById(map, link[k].region), q.x, q.y);
    if (!p) return;
    const u = alongOf(st, snapToOutline(st.pts, p.x, p.y).s), [lo, hi] = roomOf(st, v);
    if (lo > hi || u > st.len || (!had && (u < lo || u > hi))) return;
    spots[k] = atArc(st.pts, st.cum, st.start + st.dir * Math.max(lo, Math.min(hi, u)));
  }
  for (const k in spots) putMid(link, k, v, spots[k]);
}

// Pin the two spots at t to each other. Both sides get a point where they
// already lie, so nothing moves until one is moved. → its t, or null: too near
// an end, the centreline or another point, or as many as a link can hold
export function addMid(map, link, t) {
  t = roundT(t);
  const sides = ['a', 'b'].map(k => [k, linkStretch(map, link, k)]);
  for (const [k, st] of sides) {
    if (!st || (link[k].mids || []).length > MAP_LIMITS.mids - 2) return null;
    const u = between(st.knots, 't', 'u', t);
    if (st.knots.some(q => Math.abs(q.u - u) < MID_GAP)) return null;
  }
  for (const [k, st] of sides) putMid(link, k, t, spotAt(st, t));
  mirrorMid(map, link, t);
  return t;
}

// Move one side of the point at t to the spot of its edge nearest (x, y), kept
// between its neighbours; only that side's blocks change size.
export function moveMid(map, link, side, t, x, y) {
  const st = linkStretch(map, link, side);
  if (!st || !st.knots.some(sameT(t)) || !(link[side].mids || []).some(sameT(t))) return false;
  const [lo, hi] = roomOf(st, t);
  if (lo > hi) return false;
  let u = alongOf(st, snapToOutline(st.pts, x, y).s);
  if (u > st.len) u = u - st.len < st.L - u ? st.len : 0; // off the stretch: the end it is nearer
  putMid(link, side, t, atArc(st.pts, st.cum, st.start + st.dir * Math.max(lo, Math.min(hi, u))));
  mirrorMid(map, link, t, side);
  return true;
}

// Move the point at t itself: both its spots go `d` px along the join (the way
// `side` is dragged to (x, y)), so what meets there still does, and the colours
// are left even. → its new t
export function shiftMid(map, link, side, t, x, y) {
  const sts = { a: linkStretch(map, link, 'a'), b: linkStretch(map, link, 'b') };
  if (!sts.a || !sts.b || !['a', 'b'].every(k => sts[k].knots.some(sameT(t)))) return t;
  const at = (k) => sts[k].knots.find(sameT(t)).u;
  const st = sts[side];
  let u = alongOf(st, snapToOutline(st.pts, x, y).s), d;
  if (u > st.len) u = u - st.len < st.L - u ? st.len : 0;
  d = u - at(side);
  for (const k of ['a', 'b']) { const [lo, hi] = roomOf(sts[k], t); d = Math.max(lo - at(k), Math.min(hi - at(k), d)); }
  const spots = {}, ts = [];
  for (const k of ['a', 'b']) {
    spots[k] = atArc(sts[k].pts, sts[k].cum, sts[k].start + sts[k].dir * (at(k) + d));
    ts.push(between(sts[k].knots.filter(q => !sameT(t)(q)), 'u', 't', at(k) + d)); // as if it were not there
  }
  const now = roundT((ts[0] + ts[1]) / 2);
  if (Math.abs(now - 0.5) < 1e-3 && centreOf(map, link)) return t;
  if (sts.a.knots.some(q => !sameT(t)(q) && sameT(now)(q))) return t;
  removeMid(map, link, t);
  for (const k of ['a', 'b']) putMid(link, k, now, spots[k]);
  mirrorMid(map, link, now);
  return now;
}

// Take off the point at t (and its match across the centreline)
export function removeMid(map, link, t) {
  dropMid(link, t);
  if (!link.apart && centreOf(map, link)) dropMid(link, roundT(1 - t));
}

// One side of a link, ends and middle points together, `d` px along its
// outline from where `from` (a copy of that side) has it. Positive: the way it runs.
export function slideSide(map, link, side, from, d) {
  const st = linkStretch(map, { a: from }, 'a');
  if (!st) return;
  const to = (q) => round1(atArc(st.pts, st.cum, snapToOutline(st.pts, q.x, q.y).s + st.dir * d));
  Object.assign(link[side], { from: to(from.from), to: to(from.to), dir: st.dir });
  if (from.mids) link[side].mids = from.mids.map(q => ({ t: q.t, ...to(q) }));
}
// how far (px) it is along a side's outline from the spot nearest p to the one nearest q, the short way; positive: the way the side runs
export function alongEdge(map, link, side, p, q) {
  const st = linkStretch(map, link, side), s = (o) => snapToOutline(st.pts, o.x, o.y).s;
  const d = ((st.dir * (s(q) - s(p))) % st.L + st.L) % st.L;
  return d > st.L / 2 ? d - st.L : d;
}

// The matrix { a, b, c, d, e, f } (a canvas transform) that lands p0 on q0
// and p1 on q1: turned and scaled to fit, after reflecting about the line
// p0-p1 when `reflect`. Null if either line has no length.
function fit(p0, p1, q0, q1, reflect) {
  const ux = p1.x - p0.x, uy = p1.y - p0.y, wx = q1.x - q0.x, wy = q1.y - q0.y;
  const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
  if (!lu || !lw) return null;
  // turn and scale this line onto the other...
  const k = lw / lu, cos = (ux * wx + uy * wy) / (lu * lw), sin = (ux * wy - uy * wx) / (lu * lw);
  let a = k * cos, c = -k * sin, b = k * sin, d = k * cos;
  if (reflect) {
    // ...after reflecting about this line itself
    const nx = ux / lu, ny = uy / lu, r00 = 2 * nx * nx - 1, r01 = 2 * nx * ny, r11 = 2 * ny * ny - 1;
    [a, c, b, d] = [a * r00 + c * r01, a * r01 + c * r11, b * r00 + d * r01, b * r01 + d * r11];
  }
  return { a, b, c, d, e: q0.x - (a * p0.x + c * p0.y), f: q0.y - (b * p0.x + d * p0.y) };
}

// which side of the line s-(s+v) a panel lies on (+1 / -1), judged from a point well inside it
const sideOf = (r, s, vx, vy) => { const c = labelPoint(r); return Math.sign(vx * (c.y - s.y) - vy * (c.x - s.x)) || 1; };
// which side of one side of a link its panel lies on, as the stretch runs (+1:
// to the left of the way it runs, as sideOf): tried just either side of the
// edge all along it, so a thin, curved or slit panel whose middle sits beyond
// the line between the stretch's ends is still read right
function sideAlong(map, link, side, r) {
  const pts = linkPoints(map, link, side, 0, 1, 3), out = regionOutline(r);
  let vote = 0;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k], l = Math.hypot(b.x - a.x, b.y - a.y);
    if (!l) continue;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, nx = -(b.y - a.y) / l * 1.5, ny = (b.x - a.x) / l * 1.5;
    vote += pointInPolygon(out, mx + nx, my + ny) - pointInPolygon(out, mx - nx, my - ny);
  }
  const end = pts[pts.length - 1];
  return Math.sign(vote) || (pts.length ? sideOf(r, pts[0], end.x - pts[0].x, end.y - pts[0].y) : 1);
}

// The two sides of a link beside each other: → { A, B (the spots that meet, about
// every 4 px), reflect, depth(p) → how far into the panel across p is }, or null.
function seamOf(map, link, side) {
  const o = side === 'a' ? 'b' : 'a';
  const ra = regionById(map, link[side].region), rb = regionById(map, link[o].region);
  const n = Math.max(2, Math.min(240, Math.round(linkLength(map, link) / 4)));
  const at = (sd) => { const st = linkStretch(map, link, sd); return st ? Array.from({ length: n + 1 }, (_, k) => spotAt(st, k / n)) : []; };
  if (!ra || !rb) return null;
  const A = at(side), B = at(o);
  if (!A.length || !B.length) return null;
  const into = sideAlong(map, link, o, rb), reflect = sideAlong(map, link, side, ra) === into;
  // the way most of the edge runs (its straight part), which depth is measured square to
  const far = Math.max(1, Math.floor(n / 48)), few = Math.floor(n / far), a = (k) => A[k * far], b = (k) => B[k * far];
  let best = null;
  for (let i = 0; i <= few; i++) for (let j = i + Math.max(1, Math.ceil(few / 2)); j <= few; j++) {
    const m = fit(a(i), a(j), b(i), b(j), reflect);
    if (!m) continue;
    let off = 0;
    for (let k = 0; k <= few && (!best || off < best.off); k++) off += Math.min(10, Math.hypot(m.a * a(k).x + m.c * a(k).y + m.e - b(k).x, m.b * a(k).x + m.d * a(k).y + m.f - b(k).y));
    if (!best || off < best.off) best = { off, i, j };
  }
  if (!best) return null;
  const s = b(best.i), e = b(best.j), l = Math.hypot(e.x - s.x, e.y - s.y), tx = (e.x - s.x) / l, ty = (e.y - s.y) / l, nx = -ty * into, ny = tx * into;
  const cuts = []; // how deep the edge lies, by how far along that way
  for (const q of B) { const u = q.x * tx + q.y * ty; if (!cuts.length || u > cuts[cuts.length - 1].u + 0.5) cuts.push({ u, h: q.x * nx + q.y * ny }); }
  const depth = (p) => {
    const u = p.x * tx + p.y * ty, v = p.x * nx + p.y * ny;
    let lo = 0, hi = cuts.length - 1;
    if (u <= cuts[0].u) return v - cuts[0].h;
    if (u >= cuts[hi].u) return v - cuts[hi].h;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cuts[mid].u <= u) lo = mid; else hi = mid; }
    const c = cuts[lo], d = cuts[hi];
    return v - c.h - (d.h - c.h) * (u - c.u) / (d.u - c.u);
  };
  return { A, B, reflect, depth };
}

const FADE = 7; // spots (about 4 px each) past where a picture crosses that still count, less and less

// The way back over a seam for what crosses it from spot i to spot j: → back(p),
// where a point of the panel across lies on the sheet beside this side, however
// deep it is and past the link's ends too.
// One turn and size is found that suits that part of the edge best, so what is
// carried keeps its shape. Where the two edges differ there, the spot is moved
// to meet at the edge and eases back to the steady place further in.
function wayBack({ A, B, reflect }, i, j) {
  const lo = Math.max(0, i - FADE), hi = Math.min(A.length - 1, j + FADE), sy = reflect ? -1 : 1, P = [];
  for (let k = lo; k <= hi; k++) {
    const t = Math.max(0, i - k, k - j) / (FADE + 1);
    P.push({ ax: A[k].x, ay: A[k].y, bx: B[k].x, by: B[k].y, w: 1 - t * t * (3 - 2 * t), r: 0 });
  }
  let st = null;
  for (let go = 0; go < 12; go++) { // again, minding what fits badly (a rounded corner) less each time
    let W = 0, ax = 0, ay = 0, bx = 0, by = 0, c = 0, s = 0, mb = 0, ma = 0;
    for (const q of P) { const w = q.w / (1 + (q.r / 8) ** 2); q.v = w; W += w; ax += w * q.ax; ay += w * q.ay; bx += w * q.bx; by += w * q.by; }
    ax /= W; ay /= W; bx /= W; by /= W;
    for (const q of P) {
      const x = q.bx - bx, y = (q.by - by) * sy, u = q.ax - ax, z = q.ay - ay;
      c += q.v * (x * u + y * z); s += q.v * (x * z - y * u); mb += q.v * (x * x + y * y); ma += q.v * (u * u + z * z);
    }
    const h = Math.hypot(c, s);
    if (!h || !mb) break;
    const k = Math.sqrt(ma / mb) / h, C = c * k, D = s * k;
    st = (p) => { const x = p.x - bx, y = (p.y - by) * sy; return { x: ax + C * x - D * y, y: ay + D * x + C * y }; };
    let moved = 0;
    for (const q of P) { const g = st({ x: q.bx, y: q.by }); q.dx = q.ax - g.x; q.dy = q.ay - g.y; const r = Math.hypot(q.dx, q.dy); moved = Math.max(moved, Math.abs(r - q.r)); q.r = r; }
    if (moved < 0.1) break;
  }
  if (!st) return null;
  let most = 0;
  for (const q of P) { q.dx *= q.w; q.dy *= q.w; most = Math.max(most, q.r * q.w); }
  const ease = Math.max(24, 4 * most);
  return (p) => {
    const g = st(p);
    let near = Infinity, W = 0, x = 0, y = 0;
    for (const q of P) {
      const d = (q.bx - p.x) ** 2 + (q.by - p.y) ** 2, w = 1 / (d + 1) ** 2;
      if (d < near) near = d;
      W += w; x += w * q.dx; y += w * q.dy;
    }
    const t = Math.sqrt(near) / ease;
    if (t >= 1) return g;
    const e = (1 - t * t * (3 - 2 * t)) / W;
    return { x: g.x + x * e, y: g.y + y * e };
  };
}

// How a point of the panel across a link lies on the sheet beside this side of
// it, for something that crosses all of it: → { back(p), depth(p) }, or null.
export function seamField(map, link, side) {
  const seam = seamOf(map, link, side), back = seam && wayBack(seam, 0, seam.A.length - 1);
  return back ? { back, depth: seam.depth } : null;
}

// seamOf and the ways back over it, kept until the link or either of its
// panels changes: a drag asks for the same ones every frame
const seams = new WeakMap(); // link → { key, a?, b? }
function keptSeam(map, link, side) {
  const key = JSON.stringify([link, regionById(map, link.a.region), regionById(map, link.b.region)]);
  let kept = seams.get(link);
  if (!kept || kept.key !== key) seams.set(link, kept = { key });
  if (!(side in kept)) { kept[side] = seamOf(map, link, side); if (kept[side]) kept[side].ways = new Map(); }
  return kept[side];
}
function keptWay(seam, i, j) {
  const key = i * 1000 + j;
  if (!seam.ways.has(key)) { if (seam.ways.size > 60) seam.ways.clear(); seam.ways.set(key, wayBack(seam, i, j)); }
  return seam.ways.get(key);
}

// What a layer standing on `home` puts on the panels its linked edges lead to,
// and on the panels those lead to in turn: → [{ to, m, strip }] (to: the panel;
// m, strip: as carryPieces gives). box: where the layer lies. A panel is
// reached once, by the fewest links and then the longest, and the way stops at
// a panel nothing lands on. touches(spots): whether the layer paints any of
// those spots beside its own panel. Past the first panel it must paint the next
// edge itself to go over it: big letters on a roof, carried onto the side, left
// loose bits on the bonnet that no letter led to.
// meets(spots): for each of those spots, whether the layer (or its group) lies
// over it: what is carried is turned to suit that part of the edge. Without it,
// or where it lies over none, box tells.
export function carriedOnto(map, home, box, rough = false, touches = null, meets = null) {
  const done = new Set([home.id]), out = [];
  let ring = [{ id: home.id, back: (p) => p, past: () => Infinity }];
  while (ring.length) {
    const ways = ring.flatMap(from => (map.links || []).flatMap(link => ['a', 'b'].filter(sd => link[sd].region === from.id)
      .map(side => ({ from, link, side, id: link[side === 'a' ? 'b' : 'a'].region, len: linkLength(map, link) }))));
    ring = [];
    for (const { from, link, side, id } of ways.sort((p, q) => q.len - p.len)) {
      const seam = !done.has(id) && keptSeam(map, link, side);
      if (!seam) continue;
      if (touches && from.id !== home.id && !touches(linkPoints(map, link, side, 0, 1, 3).filter(p => from.past(p) > 0).map(from.back))) continue;
      const spots = seam.A.map(from.back), last = spots.length - 1;
      let on = meets ? meets(spots) : [];
      if (!on.includes(true)) on = spots.map(q => q.x >= box.x0 && q.x <= box.x1 && q.y >= box.y0 && q.y <= box.y1);
      const crossed = on.includes(true), back = keptWay(seam, crossed ? on.indexOf(true) : 0, crossed ? on.lastIndexOf(true) : last);
      if (!back) continue;
      const step = { id, back: (p) => from.back(back(p)), past: (p) => Math.min(seam.depth(p) + 4, from.past(back(p))) };
      const to = regionById(map, id), pieces = carryPieces({ ...step, to }, box, rough);
      if (!pieces.length) continue; // another edge may still bring something here
      done.add(id); ring.push(step);
      for (const p of pieces) out.push({ to, ...p });
    }
  }
  return out;
}

// the part of a square where a number given at its corners is above nought
function cutTo(pts, at) {
  if (at.every(d => d > 0)) return pts;
  return pts.flatMap((p, i) => {
    const j = (i + 1) % pts.length, q = pts[j], t = at[i] / (at[i] - at[j]);
    const cross = (at[i] > 0) !== (at[j] > 0) ? [{ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }] : [];
    return at[i] > 0 ? [p, ...cross] : cross;
  });
}

// What is carried onto one of those panels, as few flat pieces as show it
// true: → [{ m, strip }], the matrix that carries it and the square of the
// sheet it is kept to. box: { x0, y0, x1, y1 }, where the layer lies; pieces it
// does not reach are left out. The panel is cut in four, and again, wherever
// one matrix would be more than about half a pixel out (rough: a few pixels,
// for a drag), down to 16px squares, or 4px round a tight corner. The squares lie on whole pixels, so neighbours meet unseen; one
// that is only partly past the edges it is reached over is cut along them.
export function carryPieces({ to, back, past }, box, rough = false) {
  const out = [], slack = rough ? 2.5 : 0.6, least = rough ? 32 : 16;
  const cut = (x, y, s) => {
    const P = [];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) P.push({ x: x + s * i / 2, y: y + s * j / 2 });
    const Q = P.map(back), xs = Q.map(q => q.x), ys = Q.map(q => q.y), pad = s > 64 ? s / 2 : 4;
    if (Math.max(...xs) < box.x0 - pad || Math.min(...xs) > box.x1 + pad || Math.max(...ys) < box.y0 - pad || Math.min(...ys) > box.y1 + pad) return;
    const deep = P.map(past), onto = deep.filter(d => d > 0).length;
    if (!onto && s <= 128) return;
    // the matrix through three of its corners, tried on the rest
    const ux = (Q[2].x - Q[0].x) / s, uy = (Q[2].y - Q[0].y) / s, vx = (Q[6].x - Q[0].x) / s, vy = (Q[6].y - Q[0].y) / s;
    const far = Math.max(...P.map((p, k) => Math.hypot(Q[0].x + ux * (p.x - x) + vx * (p.y - y) - Q[k].x, Q[0].y + uy * (p.x - x) + vy * (p.y - y) - Q[k].y)));
    if ((s > least && far >= slack) || (!rough && s > 4 && far > 1.5) || (s > (rough ? 64 : 32) && onto < 9)) { const h = s / 2; cut(x, y, h); cut(x + h, y, h); cut(x, y + h, h); cut(x + h, y + h, h); return; }
    const k = ux * vy - uy * vx;
    if (!onto || !k) return;
    const strip = cutTo([P[0], P[2], P[8], P[6]], [deep[0], deep[2], deep[8], deep[6]]);
    if (strip.length < 3) return;
    const a = vy / k, b = -uy / k, c = -vx / k, d = ux / k;
    out.push({ m: { a, b, c, d, e: x - a * Q[0].x - c * Q[0].y, f: y - b * Q[0].x - d * Q[0].y }, strip });
  };
  const S = 256, x0 = Math.floor((to.x - 4) / 8) * 8, y0 = Math.floor((to.y - 4) / 8) * 8;
  for (let y = y0; y < to.y + to.h + 4; y += S) for (let x = x0; x < to.x + to.w + 4; x += S) cut(x, y, S);
  return out;
}

// How the sheet round a placed piece's spot on the car lands on the piece
// itself: the line drawn on the other panel laid onto the line drawn along the
// piece (turned, scaled and moved to fit), and turned over about it when the
// place says `flip`. Null if either line has no length.
export function placeMatrix(place) {
  return fit(place.at.from, place.at.to, place.piece.from, place.piece.to, !!place.flip);
}

// Where a car line puts the front and back of the car on the sheet: its line
// (from → to) runs from a to b along the car, so the whole car (0 → 1) spans
// p0 → p1. Null if the line or its stretch of the car has no length.
// The car lines with every paired panel's twin added: a panel with no line of
// its own whose pair (Map › Pair panels) has one takes that line, its arrow
// mirrored onto it. The twins are marked `twin` (and `of`, the index of
// the line they copy) and are not saved.
// `lines`: these instead of the map's own (a pattern's fade has its own arrows, see patterns.js).
export function carLinesWithTwins(map, lines = map && map.carLines) {
  const ls = lines || [], lined = new Set(ls.flatMap(cl => cl.regions)), out = [...ls];
  ls.forEach((cl, of) => { for (const id of cl.regions) {
    const src = regionById(map, id), dst = src && src.mirror && regionById(map, src.mirror);
    if (!dst || lined.has(dst.id)) continue;
    const kind = MIRROR_KINDS.includes(src.mirrorKind) ? src.mirrorKind : guessMirrorKind(src, dst);
    const m = (q) => mirrorPointKind(src, dst, q.x, q.y, kind);
    out.push({ ...cl, regions: [dst.id], from: m(cl.from), to: m(cl.to), twin: true, of });
    lined.add(dst.id);
  } });
  return out;
}

export function carLineEnds(cl) {
  const d = cl.b - cl.a;
  if (Math.abs(d) < 1e-4 || (cl.from.x === cl.to.x && cl.from.y === cl.to.y)) return null;
  const at = (t) => ({ x: cl.from.x + (t - cl.a) / d * (cl.to.x - cl.from.x), y: cl.from.y + (t - cl.a) / d * (cl.to.y - cl.from.y) });
  return { p0: at(0), p1: at(1) };
}
