// Undo snapshots, packed small. Long strings (embedded pictures) are swapped
// for numbered stand-ins, so 40 snapshots of a logo-heavy livery do not hold
// 40 copies of every logo. The undo and redo stacks themselves live in app.js.

const interned = new Map(), internedBack = [];

// the livery's saved data → a snapshot (a JSON string with stand-ins)
export const pack = (data) => JSON.stringify(data, (k, v) => {
  if (typeof v !== 'string' || v.length < 1024) return v;
  let n = interned.get(v);
  if (n === undefined) { n = internedBack.push(v) - 1; interned.set(v, n); }
  return '\u0001' + n;
});

// a snapshot → the livery's saved data, with its long strings back
export const unpack = (snap) => JSON.parse(snap, (k, v) => (typeof v === 'string' && v[0] === '\u0001' ? internedBack[+v.slice(1)] : v));

// The long strings shared between undo steps (pictures, mostly: a text is a
// new picture every time it changes) are kept only while a step still uses
// them. Without this they piled up for as long as the page stayed open.
// stacks: every list of snapshots still in use; their stand-ins are renumbered in place.
const MARK = new RegExp(JSON.stringify('\u0001').slice(0, -1).replace(/\\/g, '\\\\') + '(\\d+)"', 'g'); // a shared string's stand-in as it reads in a snapshot's JSON
export function tidy(stacks) {
  if (internedBack.length <= 120) return;
  const used = new Set();
  for (const stack of stacks) for (const snap of stack) for (const m of snap.matchAll(MARK)) used.add(+m[1]);
  if (used.size === internedBack.length) return;
  const was = internedBack.slice(), to = new Map();
  interned.clear(); internedBack.length = 0;
  for (const n of [...used].sort((a, b) => a - b)) { to.set(n, internedBack.push(was[n]) - 1); interned.set(was[n], to.get(n)); }
  const renumber = (snap) => snap.replace(MARK, (_, n) => JSON.stringify('\u0001' + to.get(+n)));
  for (const stack of stacks) stack.forEach((snap, i) => { stack[i] = renumber(snap); });
}
