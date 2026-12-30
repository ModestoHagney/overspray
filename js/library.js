// The library in the browser's storage: a light list (names, small previews,
// shapes and palettes) under one key, and each picture or set of layers under
// its own key, read only when it is used. These are the parts with no storage
// or page in them, so the tests can run them.
//
// Until build 316 the whole library was one record, read in full at every
// start and written in full at every change. moveIn copies such a record into
// the new layout.

// a list entry's own key for its full copy
export const itemKey = (id) => 'library:' + id;

// A short fingerprint of a picture's data, so the same picture brought in
// twice is kept once without the list holding the picture itself (FNV-1a).
export function textSum(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16) + ':' + s.length;
}

const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

// The old one-record library `old` added to the list `have`, skipping what
// `have` already holds (by id; palettes by name), so a move that was cut off,
// or a tab still on the old version saving it again, adds only what is new.
// made: { [picture id]: { thumb, sum } }, worked out beforehand (it needs a canvas).
// → { index, bodies: { [id]: full copy } } — the bodies to write, all before the index
export function moveIn(old, have, made = {}) {
  const ids = new Set([...list(have.logos), ...list(have.sets), ...list(have.shapes), ...list(have.stickers)].map((x) => x.id));
  const fresh = (kind) => list(old[kind]).filter((x) => x.id && !ids.has(x.id));
  const bodies = {};
  const sums = new Set(list(have.logos).map((x) => x.sum)); // the same picture under another id is kept once
  const logos = fresh('logos').filter((x) => typeof x.src === 'string').filter((x) => {
    const sum = made[x.id]?.sum || textSum(x.src);
    return !sums.has(sum) && sums.add(sum);
  }).map(({ src, ...rest }) => {
    bodies[rest.id] = { src };
    return { ...rest, thumb: made[rest.id]?.thumb || '', sum: made[rest.id]?.sum || textSum(src) };
  });
  const sets = fresh('sets').filter((x) => Array.isArray(x.layers)).map(({ layers, ...rest }) => {
    bodies[rest.id] = { layers };
    return rest;
  });
  const stickers = fresh('stickers').filter((x) => (x.locked ? x.pics : x.doc) && typeof (x.locked ? x.pics : x.doc) === 'object').map((x) => {
    const { doc, pics, credits, ...rest } = x;
    bodies[rest.id] = stickerData(x);
    return rest;
  });
  const names = new Set(list(have.palettes).map((p) => p.name));
  return {
    index: {
      logos: [...list(have.logos), ...logos],
      shapes: [...list(have.shapes), ...fresh('shapes')],
      sets: [...list(have.sets), ...sets],
      stickers: [...list(have.stickers), ...stickers],
      palettes: [...list(have.palettes), ...list(old.palettes).filter((p) => !names.has(p.name))],
    },
    bodies,
  };
}

// What the old record holds that the library does not. gone: ids the library
// lists with nothing behind them; those count as missing too.
// → { logos, shapes, sets, palettes }, items of the old record in full
export function leftBehind(old, have, gone = new Set()) {
  const { index, bodies } = moveIn(old, withoutItems(have, gone));
  const added = (kind) => { const ids = new Set(list(withoutItems(have, gone)[kind]).map((x) => x.id)); return index[kind].filter((x) => !ids.has(x.id)).map((x) => ({ ...x, ...bodies[x.id] })); };
  return { logos: added('logos'), shapes: added('shapes'), sets: added('sets'), palettes: index.palettes.slice(list(have.palettes).length) };
}
// the library's list without the pictures and sets named in `ids`
export const withoutItems = (lib, ids) => ({ ...lib, logos: list(lib.logos).filter((x) => !ids.has(x.id)), sets: list(lib.sets).filter((x) => !ids.has(x.id)) });

// whether two old-style records hold the same items: the old one is only put
// aside if no tab has saved a different one since it was read
export const sameItems = (a, b) => {
  const ids = (r) => JSON.stringify(['logos', 'shapes', 'sets', 'palettes'].map((k) => list(r?.[k]).map((x) => x.id || x.name)));
  return ids(a) === ids(b);
};

// A sticker's full copy: its layers (doc), or for a locked one only what it looks like (pics: its paint,
// its finishes and its box) and who is to be credited for what is in it.
export const stickerData = ({ locked, doc, pics, credits }) => (locked ? { pics, ...(credits && credits.length ? { credits } : {}) } : { doc });

// ---------- the library as a file ----------
// One JSON file holding every picture, shape, set, sticker and palette, to keep or to
// move to another browser. It is laid out as the old one-record library was,
// so moveIn brings it in and skips what is already there.

// list → the file's contents; bodies: { [id]: { src } | { layers } | { doc } }. An item
// whose data is gone (null) is left out.
export function libraryFile(lib, bodies) {
  const strip = ({ thumb, sum, ...rest }) => rest; // made again on import
  return {
    overspray: 'library', version: 1,
    logos: list(lib.logos).filter((x) => bodies[x.id]?.src).map((x) => ({ ...strip(x), src: bodies[x.id].src })),
    shapes: list(lib.shapes),
    sets: list(lib.sets).filter((x) => Array.isArray(bodies[x.id]?.layers)).map((x) => ({ ...x, layers: bodies[x.id].layers })),
    stickers: list(lib.stickers).filter((x) => (x.locked ? bodies[x.id]?.pics : bodies[x.id]?.doc)).map((x) => ({ ...x, ...stickerData({ ...bodies[x.id], locked: x.locked }) })),
    palettes: list(lib.palettes),
  };
}

// A file someone sent is checked item by item: anything malformed is dropped,
// and only what the app itself would have saved is kept (pictures stored in
// the file, never fetched from an address; ids that cannot name another key).
// Palettes and credits are cleaned by the caller (readPalettes, cleanCredits).
// A sticker's layers are checked as a livery's are, when it is opened (deserializeDoc).
// → { logos, shapes, sets, stickers, palettes } as moveIn reads it, or null if it is not a library file
const okId = (v) => typeof v === 'string' && /^[gstk][\w-]{1,60}$/.test(v);
const name = (v, or) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : or);
const num = (v) => Number.isFinite(v);
const picture = (v) => typeof v === 'string' && /^data:image\//i.test(v);
function cleanPts(pts) {
  if (!Array.isArray(pts)) return null;
  const ok = (q) => q && num(q.x) && num(q.y);
  const out = pts.filter(ok).map((q) => { const o = { x: q.x, y: q.y }; if (ok(q.c)) o.c = { x: q.c.x, y: q.c.y }; if (q.m) o.m = true; return o; });
  if (out.length) delete out[0].m;
  return out.length >= 3 ? out : null;
}
const png = (v) => typeof v === 'string' && /^data:image\/png;base64,[\w+/=]+$/.test(v);
function cleanSticker(x) {
  if (!x || typeof x !== 'object' || !okId(x.id) || !num(x.w) || !num(x.h) || x.w <= 0 || x.h <= 0) return null;
  const item = { id: x.id, name: name(x.name, 'Sticker'), w: x.w, h: x.h, thumb: picture(x.thumb) ? x.thumb : '', updatedAt: num(x.updatedAt) ? x.updatedAt : 0 };
  if (!x.locked) return x.doc && x.doc.format === 'overspray/1' && Array.isArray(x.doc.layers) ? { ...item, doc: x.doc } : null;
  const p = x.pics, b = p && p.box;
  if (!p || !png(p.src) || !png(p.specSrc) || !b || ![b.x, b.y, b.w, b.h].every(num) || b.w <= 0 || b.h <= 0) return null;
  return { ...item, locked: true, pics: { src: p.src, specSrc: p.specSrc, box: { x: b.x, y: b.y, w: b.w, h: b.h } }, ...(Array.isArray(x.credits) ? { credits: x.credits } : {}) };
}

// ---------- one sticker as a file (.sticker) ----------
// item: its entry in the list; body: its full copy. locked: the file has no layers in it at all, only
// what the sticker looks like, so there is nothing in it that could be unlocked.
export const stickerFile = ({ id, name, w, h, thumb, updatedAt }, body, locked) =>
  ({ overspray: 'sticker', version: 1, id, name, w, h, thumb, updatedAt, ...(locked ? { locked: true } : {}), ...stickerData({ ...body, locked }) });
// → the sticker as moveIn takes it, or null if that is not what the file holds. Credits are cleaned by the caller
export const readStickerFile = (data) => (data && typeof data === 'object' && data.overspray === 'sticker' ? cleanSticker(data) : null);
// Where one from a file goes in the list, by its id: 'new'; 'same', it is there already; 'replace', a newer
// version of a locked one, or that one with its layers; 'copy', beside one with layers, which may have been changed here
export function stickerPlace(got, have) {
  const had = have.find((x) => x.id === got.id);
  if (had && had.locked && !got.locked && got.updatedAt >= (had.updatedAt || 0)) return 'replace';
  return !had ? 'new' : (had.updatedAt || 0) >= got.updatedAt ? 'same' : had.locked ? 'replace' : 'copy';
}
export function readLibraryFile(data, shapeKinds = {}) {
  if (!data || typeof data !== 'object' || data.overspray !== 'library') return null;
  const logos = list(data.logos).filter((x) => okId(x.id) && picture(x.src)).map((x) => ({ id: x.id, name: name(x.name, 'Picture'), src: x.src }));
  const shapes = list(data.shapes).filter((x) => okId(x.id) && num(x.w) && num(x.h) && x.w > 0 && x.h > 0).map((x) => {
    const pts = cleanPts(x.pts);
    const shape = pts ? 'path' : Object.hasOwn(shapeKinds, x.shape) ? x.shape : 'rect';
    return { id: x.id, name: name(x.name, 'Shape'), shape, w: x.w, h: x.h, ...(pts ? { pts } : {}), ...(Array.isArray(x.credits) ? { credits: x.credits } : {}) };
  });
  const sets = list(data.sets).filter((x) => okId(x.id) && Array.isArray(x.layers) && [x.x, x.y, x.w, x.h].every(num))
    .map((x) => ({ id: x.id, name: name(x.name, 'Set'), x: x.x, y: x.y, w: x.w, h: x.h, thumb: picture(x.thumb) ? x.thumb : '', layers: x.layers }));
  const stickers = list(data.stickers).map(cleanSticker).filter(Boolean);
  return { logos, shapes, sets, stickers, palettes: list(data.palettes) };
}
