// Saving a livery into the iRacing paints folder, with no page elements in
// here so any screen can use it.
//
// (It began as a copy of that part of the original screen's main.js, which
// this fork no longer carries.)

import { renderPaint, renderSpec, seeThroughMask } from './engine.js';
import { canvasToTGA } from './tga.js';
import * as persist from './persist.js';

// What Live sends next, from what is waiting: the paint as drawn on screen
// ('quick', so a nudge reaches the car fast), then the high-quality paint
// ('paint'), then the spec map ('spec'). null: nothing waits.
export const nextLivePart = ({ quick, full, spec }) => (quick ? 'quick' : full ? 'paint' : spec ? 'spec' : null);

export const validCustid = (custid) => /^\d+$/.test(String(custid || '').trim());

// [paintName, specName] for what the doc paints. Custom Number paints use the
// car_num_ prefix; helmets and suits have no spec map (specName = null).
export function paintFilenames(doc, custid) {
  if (doc.target === 'helmet') return [`helmet_${custid}.tga`, null];
  if (doc.target === 'suit') return [`suit_${custid}.tga`, null];
  return [`car_${doc.customNumber ? 'num_' : ''}${custid}.tga`, `car_spec_${custid}.tga`];
}

// What a template is for, going by its file name: iRacing's own are called
// "Helmet" and "Driver Suit"; everything else is a car.
export const templateTarget = (name) => (/(^|[^a-z])helmet([^a-z]|$)/i.test(name) ? 'helmet' : /(^|[^a-z])suit([^a-z]|$)/i.test(name) ? 'suit' : 'car');

// iRacing's helmet and suit templates are 1024×1024, so those two are brought
// down from the 2048 sheet; a car ships at full size.
export function exportPaintCanvas(doc, canvas) {
  if (doc.target === 'car') return canvas;
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, 1024, 1024);
  return c;
}

// The car folders in the linked paints folder (the backups folder is not one).
export const carFolders = async (root) => (await persist.listSubdirs(root)).filter(n => n !== 'overspray-backup');
// Is this the paints folder itself, and not one car's folder inside it?
// ponytail: told by having folders in it, or by its name when it is empty.
export const isPaintsFolder = async (handle) => /^paints$/i.test(handle.name) || (await carFolders(handle)).length > 0;

// Which car folder a template is for, going by the template's file name
// ("Hyundai Veloster N" → hyundaivelostern).
// → { car, ranked }: car is the folder when one stands clear of the rest
// (else null); ranked is every folder, nearest first, as [{ folder, score }].
// A folder whose whole name is in the template's name beats any that only
// shares letters with it, the longer the better (ferrari488gt3evo over
// ferrari488gt3); otherwise it is the share of letter pairs they have in common.
export function matchCar(name, folders) {
  const norm = (s) => String(s || '').toLowerCase().replace(/template|iracing|\.psd$/g, '').replace(/[^a-z0-9]/g, '');
  const pairs = (s) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
  const t = norm(name), tp = pairs(t);
  const ranked = folders.map((folder) => {
    const f = norm(folder), fp = pairs(f);
    let both = 0;
    for (const p of fp) if (tp.has(p)) both++;
    return { folder, score: f.length > 2 && t.includes(f) ? 1 + f.length : fp.size + tp.size ? 2 * both / (fp.size + tp.size) : 0 };
  }).sort((a, b) => b.score - a.score || a.folder.localeCompare(b.folder));
  const [a, b] = ranked;
  const clear = !!a && a.score >= 0.5 && (!b || a.score - b.score >= 0.1);
  return { car: clear ? a.folder : null, ranked };
}

// Where a livery's files go: a car's own folder inside the linked paints
// folder (doc.car); a helmet or a suit goes in the paints folder itself.
// → the folder, or null when there is none to write to
export async function paintsDir(doc, { requestIfNeeded = false } = {}) {
  const root = await persist.getPaintsFolder({ requestIfNeeded }).catch(() => null);
  if (!root || doc.target !== 'car') return root;
  if (!doc.car) return null;
  return root.getDirectoryHandle(doc.car).catch(() => null); // folder gone, or permission pending
}

// Another tab, iRacing or Trading Paints at the same file makes Chrome refuse it
// for a moment: a save by hand waits and tries again. Live has tries of its own (see liveTick).
const BUSY = ['InvalidStateError', 'NoModificationAllowedError', 'NotReadableError'];
export async function whenFree(run, tries = 5, wait = 400) {
  for (let k = 0; ; k++) {
    try { return await run(); } catch (err) {
      if (!BUSY.includes(err && err.name) || k >= tries) throw err;
      await new Promise(done => setTimeout(done, wait));
    }
  }
}

// Snapshot whatever is in the folder already (e.g. a Trading Paints livery)
// into overspray-backup/ — only if no snapshot exists yet, so repeated saves
// never overwrite the true original.
export async function backupOriginals(handle, names) {
  let backed = false;
  for (const name of names) {
    if (!name) continue; // no spec map for this target
    const existing = await persist.readFileFromFolder(handle, name);
    if (!existing) continue;
    const bdir = await persist.getBackupDir(handle, true);
    if (!bdir) return false;
    if (await persist.readFileFromFolder(bdir, name)) continue; // original already kept
    await persist.writeFileToFolder(bdir, name, existing);
    backed = true;
  }
  return backed;
}

// a canvas tainted by a cross-origin image cannot be read back; say so
// plainly instead of surfacing a raw SecurityError
function assertExportable(canvas) {
  try {
    canvas.getContext('2d').getImageData(0, 0, 1, 1);
  } catch {
    throw new Error('An imported image is blocking export. Re-import that artwork as a file from your computer, then save again.');
  }
}

// Writes the paint (and, for a car, the spec map) into the linked folder.
// quiet = a live save: never prompts for permission.
// → { ok, paintName, specName, backed, outside (names of files something else had changed: put back), error }
// paint: a function that hands over the paint already made for this doc
// (accurate edges) if the caller still has it, else null: making it again is
// the slow part on a livery of many layers.
// only: 'paint' or 'spec' writes just that file (Live sends them apart).
// specDoc: the doc the spec map is made from, when it differs from doc (Live
// leaves the "on car" layers out of it, as they would stamp Gloss over the
// finishes, and on the Map tab sends Flat all over).
// One save at a time: a click on Live or Save to iRacing while a live save is
// still writing would open the same file twice, and one of the two fails.
let queue = Promise.resolve();
// What was last written to each file: { sum, at (its last-changed time) }, by
// car folder and file name. A live save skips a file it would write the same
// again, unless something else (Trading Paints, say) has changed it since.
const written = new Map();
const sumOf = async (blob) => new Uint8Array(await crypto.subtle.digest('SHA-1', await blob.arrayBuffer())).join();
// Reviewing a map shows it on the car, in the place of the driver's own paint:
// what is there first is kept, and goes back after.
// → [{ name, blob }], blob null for a file that was not there
export async function keepPaint(dir, names) {
  const files = [];
  for (const name of names.filter(Boolean)) {
    let blob = null;
    try { blob = new Blob([await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer()]); } catch (err) { if (err.name !== 'NotFoundError') throw err; } // there but not readable: never taken for missing
    files.push({ name, blob });
  }
  return files;
}
// when each of them was last written from here → { [name]: its last-changed time }; kept too, for a tab closed before they go back
export const paintStamps = (car, files) => Object.fromEntries(files.map(({ name }) => [name, written.get(`${car}/${name}`)?.at]).filter(([, at]) => at));
// Only a file that is still as it was written from here goes back: one never
// written needs nothing, and one something else has changed since is newer.
// It waits its turn behind a save under way. → the names left alone as changed
export function putPaintBack(dir, car, files, at = {}) {
  const run = queue.then(async () => {
    const changed = [];
    for (const { name, blob } of files) {
      const key = `${car}/${name}`, ours = written.get(key)?.at || at[name];
      if (!ours) continue;
      const now = await persist.readFileFromFolder(dir, name);
      if (now && now.lastModified !== ours) { changed.push(name); continue; }
      if (blob) await persist.writeFileToFolder(dir, name, blob);
      else if (now) await dir.removeEntry(name);
      written.delete(key);
    }
    return changed;
  });
  queue = run.catch(() => {});
  return run;
}
export function saveToIracing(...args) {
  const run = queue.then(() => writeLivery(...args));
  queue = run.catch(() => {});
  return run;
}

async function writeLivery(doc, custid, { quiet = false, paint: made = null, specDoc = doc, only = null } = {}) {
  custid = String(custid || '').trim();
  if (!validCustid(custid)) return { ok: false, error: 'Enter your iRacing customer number first.' };
  try {
    if (doc.target === 'car' && !doc.car) return { ok: false, error: 'Choose the car\'s folder first: File › Car setup.' };
    const handle = await paintsDir(doc, { requestIfNeeded: !quiet });
    if (!handle) return { ok: false, error: 'No iRacing paints folder linked, its permission was lost, or the car\'s folder is not in it.' };
    const [paintName, specName] = paintFilenames(doc, custid);
    const tries = quiet ? 0 : 5, backed = await whenFree(() => backupOriginals(handle, [paintName, specName]), tries);
    const outside = []; // the files something else changed since the last write
    const put = async (name, blob) => {
      const key = (doc.car || '') + '/' + name, was = written.get(key), sum = await sumOf(blob);
      const now = was && await persist.readFileFromFolder(handle, name); // its date only: nothing is read from it
      const moved = !!was && (!now || now.lastModified !== was.at);
      if (moved) outside.push(name);
      if (quiet && was && !moved && was.sum === sum) return; // Live: the car has it already
      await whenFree(() => persist.writeFileToFolder(handle, name, blob), tries);
      const after = await persist.readFileFromFolder(handle, name);
      written.set(key, { sum, at: after ? after.lastModified : 0 });
    };
    if (only !== 'spec') {
      const paint = exportPaintCanvas(doc, (made && made()) || renderPaint(doc, { linearEdges: true }));
      assertExportable(paint);
      await put(paintName, canvasToTGA(paint, seeThroughMask(doc)));
    }
    if (specName && only !== 'paint') {
      const spec = renderSpec(specDoc);
      assertExportable(spec);
      await put(specName, canvasToTGA(spec));
    }
    return { ok: true, paintName, specName, backed, outside };
  } catch (err) {
    if (BUSY.includes(err.name)) return { ok: false, error: 'The paint file is being used by something else. Close other Overspray tabs, then try again.' };
    return { ok: false, error: err.message || 'Could not write to the folder.' };
  }
}
