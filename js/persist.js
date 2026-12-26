// What the app keeps in the browser: settings, the autosave, saved projects
// and the library in IndexedDB, plus the iRacing paints folder the user picked
// (File System Access).

import { itemKey, sameItems } from './library.js';

// The test copy (/_lab/overspray) shares the live site's origin, so it keeps
// its own database, or testing would overwrite the live autosave. The new
// look's test copy (/_lab/overspray-ui) has one apart from both.
const at = globalThis.location?.pathname || '';
export const COPY = at.includes('/_lab/overspray-ui') ? '-ui' : at.includes('/_lab/') ? '-lab' : '';
export const DB_NAME = 'overspray' + COPY;
const STORE = 'kv'; // one key/value store holds everything

// The database, opened once and kept: a save started as the tab closes must
// reach it in the same moment, with no wait for it to open. It is let go when
// a newer version of the app asks to upgrade it, and opened again after.
let opened = null;
function openDb() {
  return opened ??= new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => { opened = null; reject(open.error); };
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => { db.close(); opened = null; };
      db.onclose = () => { opened = null; }; // closed by the browser (storage cleared)
      resolve(db);
    };
  });
}

// Run fn(store) in one transaction and resolve with what its request returns.
async function inStore(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
const kvSet = (key, value) => inStore('readwrite', (s) => s.put(value, key)).then(() => {});
const kvGet = (key) => inStore('readonly', (s) => s.get(key));

// ---------- settings ----------

export const saveSetting = (key, value) => kvSet('setting:' + key, value);
export const loadSetting = (key) => kvGet('setting:' + key);

// ---------- big records ----------
// The autosave and the library. IndexedDB keeps Blobs as they are, so these
// hold pictures as Blobs, not base64 text.

export const loadBlob = (key) => kvGet('blob:' + key);

// ---------- the library ----------
// A light list under one key (names, previews, shapes, palettes) and each
// picture or set of layers under its own key (see library.js). A full copy is
// always written before the list names it, so a tab closed in between leaves
// at worst a copy nobody lists, never a listed item with nothing behind it.

const LIB_INDEX = 'library:index', OLD_LIB = 'blob:next-library';

export const loadLibraryIndex = () => kvGet(LIB_INDEX);
export const saveLibraryIndex = (index) => kvSet(LIB_INDEX, index);
export const loadLibraryItem = (id) => kvGet(itemKey(id));
export const saveLibraryItem = (id, body) => kvSet(itemKey(id), body);
export const dropLibraryItem = (id) => inStore('readwrite', (s) => s.delete(itemKey(id))).then(() => {});
export const loadOldLibrary = () => kvGet(OLD_LIB);

// The old one-record library into the new layout, in one transaction, so it
// is all done or not at all. merge(list now) → { index, bodies } (moveIn).
// The old record is then kept as next-library-old, unless a tab still on the
// old version saved a different one meanwhile: that one stays, for the next start.
export const moveOldLibrary = (merge, seen) => inStore('readwrite', (s) => {
  const got = s.get(LIB_INDEX);
  got.onsuccess = () => {
    const { index, bodies } = merge(got.result);
    for (const [id, body] of Object.entries(bodies)) s.put(body, itemKey(id));
    s.put(index, LIB_INDEX);
    const old = s.get(OLD_LIB);
    old.onsuccess = () => {
      if (!old.result || !sameItems(old.result, seen)) return;
      s.put(old.result, OLD_LIB + '-old');
      s.delete(OLD_LIB);
    };
  };
  return got;
}).then(() => {});

// that kept record, or undefined; and letting it go once nothing in it is missing (see checkOldCopy)
export const loadOldCopy = () => kvGet(OLD_LIB + '-old');
export const dropOldCopy = () => inStore('readwrite', (s) => s.delete(OLD_LIB + '-old')).then(() => {});

// A library file brought in, the same way: every new item's data and the list
// that names them in one transaction. merge(list now) → { index, bodies } (moveIn).
export const addToLibrary = (merge) => inStore('readwrite', (s) => {
  const got = s.get(LIB_INDEX);
  got.onsuccess = () => {
    const { index, bodies } = merge(got.result);
    for (const [id, body] of Object.entries(bodies)) s.put(body, itemKey(id));
    s.put(index, LIB_INDEX);
  };
  return got;
}).then(() => {});

// ---------- projects ----------
// Each project is stored under its own key; a list of {id, name, updatedAt,
// thumb} sits beside them so the projects window can show every project, with
// a small picture, without reading any of them.

const PROJECT_LIST = 'projects:index';

export const listProjects = async () => (await kvGet(PROJECT_LIST)) ?? [];
export const loadProject = (id) => kvGet('project:' + id);

// One transaction, so two tabs saving at once can't each write back a list missing the other's livery.
export const saveProject = (id, meta, data) => inStore('readwrite', (s) => {
  s.put(data, 'project:' + id);
  const got = s.get(PROJECT_LIST);
  got.onsuccess = () => {
    const list = got.result ?? [], old = list.find(p => p.id === id);
    const entry = { ...old, id, ...meta, updatedAt: Date.now() };
    s.put(old ? list.map(p => (p === old ? entry : p)) : [...list, entry], PROJECT_LIST);
  };
  return got;
}).then(() => {});

// ---------- the paints folder ----------

export const fsSupported = () => 'showDirectoryPicker' in window;

// Ask the user for the paints folder and keep it. ok(handle) says whether it
// is the folder wanted; if not, nothing is kept and the answer is null.
export async function pickPaintsFolder(ok = () => true) {
  const dir = await window.showDirectoryPicker({ mode: 'readwrite' });
  if (!await ok(dir)) return null;
  await kvSet('paintsDir', dir);
  return dir;
}

// The kept folder, or null if there is none. With requestIfNeeded the browser
// is asked for write access again when it has lapsed; that prompt only shows
// during a click or key press, and a refusal gives null. Without it, the
// folder comes back even if access has lapsed.
export async function getPaintsFolder({ requestIfNeeded = false } = {}) {
  const dir = await kvGet('paintsDir');
  if (!dir) return null;
  const mode = { mode: 'readwrite' };
  if (!requestIfNeeded) return dir;
  let state = await dir.queryPermission(mode);
  if (state === 'prompt') state = await dir.requestPermission(mode);
  return state === 'granted' ? dir : null;
}

// The backup folder (Preferences): where each livery is also kept as an .overspray file.
export async function pickBackupFolder() {
  const dir = await window.showDirectoryPicker({ id: 'overspray-backup', mode: 'readwrite' });
  await kvSet('backupDir', dir);
  return dir;
}
export const getBackupFolder = () => kvGet('backupDir').then((d) => d || null);
export const dropBackupFolder = () => kvSet('backupDir', null);

// The folder of car templates: Open blank template… starts in it, and the review page (?review)
// opens maps on what is in it. Only ever read.
export async function pickTemplatesFolder() {
  const dir = await window.showDirectoryPicker({ id: 'overspray-templates' });
  await kvSet('templatesDir', dir);
  return dir;
}
// ask: from a click, the browser is asked for access again when it has lapsed (null: refused)
export async function getTemplatesFolder({ ask = false } = {}) {
  const dir = await kvGet('templatesDir');
  if (!dir || !ask) return dir || null;
  let state = await dir.queryPermission({ mode: 'read' });
  if (state === 'prompt') state = await dir.requestPermission({ mode: 'read' });
  return state === 'granted' ? dir : null;
}
// The folder the mapping page (?mapper) saves its maps in: chosen there, and nothing is saved until it is.
export async function pickMapsFolder() {
  const dir = await window.showDirectoryPicker({ id: 'overspray-maps', mode: 'readwrite' });
  await kvSet('mapsDir', dir);
  return dir;
}
// → { dir, ok }: ok when it can be written to now. ask: from a click, the browser is asked again when that has lapsed
export async function getMapsFolder({ ask = false } = {}) {
  const dir = await kvGet('mapsDir');
  if (!dir) return { dir: null, ok: false };
  let state = await dir.queryPermission({ mode: 'readwrite' });
  if (state === 'prompt' && ask) state = await dir.requestPermission({ mode: 'readwrite' });
  return { dir, ok: state === 'granted' };
}
// the templates in it, and in folders inside it (a zip often unpacks into one of its own) → file handles
export async function listTemplates(dir, deep = 3) {
  const out = [];
  for await (const entry of dir.values()) {
    if (entry.kind === 'file') { if (/\.(psd|xcf)$/i.test(entry.name) && !entry.name.startsWith('._')) out.push(entry); }
    else if (deep) out.push(...await listTemplates(entry, deep - 1));
  }
  return out;
}

export async function writeFileToFolder(dir, filename, blob) {
  const file = await dir.getFileHandle(filename, { create: true });
  const out = await file.createWritable();
  try {
    await out.write(blob);
    await out.close();
  } catch (err) { // let go of the file, or the next write can find it still held
    await out.abort().catch(() => {});
    throw err;
  }
}

// The file as a File, or null when it is not there.
export async function readFileFromFolder(dir, filename) {
  try {
    return await (await dir.getFileHandle(filename)).getFile();
  } catch {
    return null;
  }
}

// The folder's overspray-backup subfolder (made if create), or null.
export async function getBackupDir(dir, create = false) {
  return dir.getDirectoryHandle('overspray-backup', { create }).catch(() => null);
}

// The names of the folder's subfolders (the car folders of the paints folder),
// sorted; not recursive.
export async function listSubdirs(dir) {
  const names = [];
  try {
    for await (const [name, entry] of dir.entries()) if (entry.kind === 'directory') names.push(name);
  } catch { /* access taken away part way: keep what was listed */ }
  return names.sort((a, b) => a.localeCompare(b));
}
