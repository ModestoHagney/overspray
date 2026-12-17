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
  const ids = new Set([...list(have.logos), ...list(have.sets), ...list(have.shapes)].map((x) => x.id));
  const fresh = (kind) => list(old[kind]).filter((x) => x.id && !ids.has(x.id));
  const bodies = {};
  const logos = fresh('logos').filter((x) => typeof x.src === 'string').map(({ src, ...rest }) => {
    bodies[rest.id] = { src };
    return { ...rest, thumb: made[rest.id]?.thumb || '', sum: made[rest.id]?.sum || textSum(src) };
  });
  const sets = fresh('sets').filter((x) => Array.isArray(x.layers)).map(({ layers, ...rest }) => {
    bodies[rest.id] = { layers };
    return rest;
  });
  const names = new Set(list(have.palettes).map((p) => p.name));
  return {
    index: {
      logos: [...list(have.logos), ...logos],
      shapes: [...list(have.shapes), ...fresh('shapes')],
      sets: [...list(have.sets), ...sets],
      palettes: [...list(have.palettes), ...list(old.palettes).filter((p) => !names.has(p.name))],
    },
    bodies,
  };
}

// whether two old-style records hold the same items: the old one is only put
// aside if no tab has saved a different one since it was read
export const sameItems = (a, b) => {
  const ids = (r) => JSON.stringify(['logos', 'shapes', 'sets', 'palettes'].map((k) => list(r?.[k]).map((x) => x.id || x.name)));
  return ids(a) === ids(b);
};
