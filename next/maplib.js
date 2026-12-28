// The shared map library: one map per car in a public GitHub repo, at
// cars/<iRacing car folder>.json. Anyone reads it with no login; people add
// maps by pull request (Share opens GitHub's upload page, which makes one for
// them); admins, anyone with write access to the repo, review them here with
// a GitHub key of their own. A rule on the repo lets nothing into main but by
// pull request, an admin's own maps and review fixes too. No page elements in here.

import { matchCar } from '../js/iracing.js';
import { parseRegionMap, mapUntouched } from '../js/regions.js';
import { textSum } from '../js/library.js';

export const REPO = 'ModestoHagney/overspray-maps';
const API = `https://api.github.com/repos/${REPO}`;
export const uploadPage = `https://github.com/${REPO}/upload/main/cars`;
export const zoneUploadPage = (league) => `https://github.com/${REPO}/upload/main/zones/${encodeURIComponent(league)}`;
// a league's folder name: lowercase letters, digits and -
export const leagueName = (s) => (s || '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]+/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');

// the file a car's map goes in: its iRacing car folder, or failing that the
// template's name, made safe for a file name
export const mapFileName = (car, fallback) =>
  ((car || fallback || 'car').trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase() || 'car') + '.json';

const KEY_NEEDS = `that key can't change the maps. On GitHub, give it Contents and Pull requests, both Read and write, for ${REPO}, or sign in with one that has them`;
async function gh(path, key, opts = {}) {
  const res = await fetch(path.startsWith('http') ? path : API + path, {
    ...opts,
    cache: 'no-store', // GitHub lets a browser reuse an answer for a minute, so a map just merged or removed showed as it was
    headers: { Accept: 'application/vnd.github+json', ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (res.status === 404 && !(opts.method && opts.method !== 'GET')) return null; // a write answered so was refused: the key may not even know of it
  if (!res.ok) {
    const why = await res.json().catch(() => ({}));
    throw Object.assign(new Error(res.status === 401 ? 'GitHub did not accept that key'
      : res.status === 404 || /not accessible by personal access token/i.test(why.message) ? KEY_NEEDS
      : res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0' ? 'GitHub says too many requests: try again in an hour'
      : why.message || `GitHub said ${res.status}`), { status: res.status });
  }
  return res.status === 204 ? true : res.json();
}

const text = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`could not fetch the map (${res.status})`);
  return res.text();
};

// → [{ name (file), sha (its version), url (raw) }], A to Z
export async function listMaps() {
  const files = (await gh('/contents/cars')) || [];
  return files.filter(f => f.type === 'file' && f.name.endsWith('.json'))
    .map(f => ({ name: f.name, sha: f.sha, url: `${f.download_url}?v=${f.sha}` })) // its own address for each version: GitHub hands out the old file for minutes after a change
    .sort((a, b) => a.name.localeCompare(b.name));
}
export const fetchMap = text;

// A map's fingerprint. It is read as a file first, so the same map gives the same
// one whether it was just fetched, has been saved with a livery, or was built here.
export const mapSum = (map) => textSum(JSON.stringify(parseRegionMap(JSON.parse(JSON.stringify(map)))));
// has the map this livery uses been changed since it was loaded (or found in the template)?
export const mapEdited = (doc) => !!doc.mapFrom && mapSum(doc.regionMap) !== doc.mapFrom.sum;
// where the livery's map came from, in words for the Map file card
export function mapSource(doc) {
  const { mapFrom: f, regionMap: m } = doc;
  if (!m) return '';
  if (!f) return mapUntouched(m) ? 'From the template' : 'Your own map'; // a livery from before this was kept
  return (f.sha ? `Shared map: ${f.name.replace(/\.json$/, '')}` : f.file ? `File: ${f.file}` : 'From the template') + (mapEdited(doc) ? ' (changed by you)' : '');
}
// which of the shared maps (see listMaps) is for this livery's car, or null: the one it
// uses already, else by its paints folder, else by the name of its template
export function sharedFor(doc, files) {
  const by = (name) => files.find(f => f.name === name) || null;
  if (doc.mapFrom && doc.mapFrom.sha) return by(doc.mapFrom.name);
  if (doc.car) return by(mapFileName(doc.car));
  const { car } = matchCar(doc.regionMap && doc.regionMap.car, files.map(f => f.name.replace(/\.json$/, '')));
  return car && by(car + '.json');
}

// ---------- Exclusion zones ----------
// Where a league's broadcast decals go, one file per car, at
// zones/<league>/<iRacing car folder>.json: { format, car, league, zones },
// zones a list of closed outlines, each [[x, y], …] on the 2048 sheet. Drivers
// see them on top of their paint; they are never painted.

const ZONE_MAX = { zones: 500, points: 20000 };

// → [{ name, url }] for the leagues (folders under zones/), or for the cars in one league
const listed = (files, dirs) => (files || [])
  .filter(f => (dirs ? f.type === 'dir' : f.type === 'file' && f.name.endsWith('.json')))
  .map(f => ({ name: f.name, url: f.download_url }))
  .sort((a, b) => a.name.localeCompare(b.name));
export const listLeagues = async () => listed(await gh('/contents/zones'), true);
export const listZones = async (league) => listed(await gh(`/contents/zones/${encodeURIComponent(league)}`), false);

// a zone file's text → { car, league, zones }; throws when it is not one
export function parseZone(text) {
  const raw = JSON.parse(text);
  if (!raw || raw.format !== 'overspray-zone' || !Array.isArray(raw.zones)) throw new Error('not an exclusion zone file');
  if (raw.zones.length > ZONE_MAX.zones) throw new Error('too many zones in one file');
  let n = 0;
  const ok = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 4096;
  const zones = raw.zones.map((z) => {
    if (!Array.isArray(z) || z.length < 3 || !z.every(p => Array.isArray(p) && ok(p[0]) && ok(p[1]))) throw new Error('a zone is not a closed outline');
    if ((n += z.length) > ZONE_MAX.points) throw new Error('the zones have too many points');
    return z.map(p => [p[0], p[1]]);
  });
  return { car: String(raw.car || ''), league: String(raw.league || ''), zones };
}

// ---------- review (admins) ----------

// → the GitHub login, when the key can write to the repo; throws otherwise
export async function signIn(key) {
  const [me, repo] = await Promise.all([gh('https://api.github.com/user', key), gh('', key)]);
  if (!me || !repo) throw new Error('that key cannot see the maps repo');
  if (!(repo.permissions && repo.permissions.push)) throw new Error(`${me.login} cannot approve maps: they need write access to ${REPO}`);
  // That is what the person may do; a key can be allowed less. So it is tried on two things that
  // cannot be made (a branch at no commit, a pull request from no branch): a key that may write is
  // told they are not valid, any other that it may not.
  await mayWrite(key, '/git/refs', { ref: 'refs/heads/overspray-key-test', sha: '0'.repeat(40) });
  await mayWrite(key, '/pulls', { title: 'Key test', head: 'overspray-key-test', base: 'main' });
  return me.login;
}
const mayWrite = (key, path, body) => gh(path, key, { method: 'POST', body: JSON.stringify(body) }).catch((err) => { if (err.status !== 422) throw err; });

// A browser saving a second copy of a map names it "car (1).json"; the car's
// file is the name without that
export const carFile = (f) => f.replace(/\s*\(\d+\)(?=\.json$)/, '');

// open pull requests that change a car's map → [{ number, title, by, file, url }]
export async function openReviews(key) {
  const prs = (await gh('/pulls?state=open&per_page=50', key)) || [];
  const out = [];
  for (const pr of prs) {
    const files = (await gh(`/pulls/${pr.number}/files`, key)) || [];
    if (files.length !== 1) continue; // Merge takes every file in it, and only this one is shown
    const f = files.find(x => /^(cars\/[^/]+|zones\/[^/]+\/[^/]+)\.json$/.test(x.filename) && x.status !== 'removed');
    // raw_url goes by way of github.com, which a page can't read from: the
    // file straight from raw.githubusercontent.com, at the pull request's head
    if (f && pr.head.repo) out.push({ number: pr.number, title: pr.title, by: pr.user.login, file: f.filename, sha: pr.head.sha, url: `https://raw.githubusercontent.com/${pr.head.repo.full_name}/${pr.head.sha}/${f.filename}` });
  }
  return out;
}

// the pull request's map and the one on main now (null for a new car) → { next, now }
export async function reviewMaps(key, pr) {
  const [next, cur] = await Promise.all([text(pr.url), gh(`/contents/${carFile(pr.file)}?ref=main`, key)]);
  return { next, now: cur ? await text(cur.download_url) : null };
}

// a car's shared map, as text, or null when it has none
export async function carMap(key, file) {
  const cur = await gh(`/contents/cars/${file}?ref=main`, key);
  return cur ? text(cur.download_url) : null;
}

// merge it; then, when the admin changed the map, save their fixes on top.
// A copy the browser named "car (1).json" goes over the car's own file instead.
// Merged already (a second try after the fixes failed to save): only the fixes are written.
// sha: GitHub merges only the commit that was reviewed; one pushed since is refused.
export async function approve(key, pr, fixed) {
  const was = await gh(`/pulls/${pr.number}`, key);
  const at = was.merged ? was.merge_commit_sha : (await merge(key, pr.number, pr.sha)).sha;
  const to = carFile(pr.file), moved = to !== pr.file;
  if (fixed === null && !moved) return;
  try { await saveFixes(key, pr, fixed, to, moved, at); } catch (err) { throw Object.assign(new Error(`Merged, but ${fixed !== null ? 'your fixes' : `the move to ${to}`} did not save: ${err.message}. Press Merge again to retry`), { merged: true }); }
}
const merge = (key, number, sha) => gh(`/pulls/${number}/merge`, key, { method: 'PUT', body: JSON.stringify({ merge_method: 'squash', sha }) });

// The fixes go in by a pull request of their own, merged at once: the maps repo
// takes nothing straight into main. at: the commit the reviewed map was merged as,
// where their branch starts.
async function saveFixes(key, pr, fixed, to, moved, at) {
  const branch = `review-fixes/${pr.number}-${Date.now()}`, title = fixed !== null ? `Fixes to ${to} from review of #${pr.number}` : `${pr.file} saved as ${to} (#${pr.number})`;
  await gh('/git/refs', key, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: at }) });
  try {
    const on = (file) => gh(`/contents/${file}?ref=${encodeURIComponent(branch)}`, key);
    const cur = await on(to);
    let head = (await gh(`/contents/${to}`, key, { method: 'PUT', body: JSON.stringify({ message: title, content: base64(fixed !== null ? fixed : await text(pr.url)), branch, ...(cur ? { sha: cur.sha } : {}) }) })).commit.sha;
    if (moved) head = (await gh(`/contents/${pr.file}`, key, { method: 'DELETE', body: JSON.stringify({ message: `Remove ${pr.file}: saved as ${to}`, sha: (await on(pr.file)).sha, branch }) })).commit.sha;
    const { number } = await gh('/pulls', key, { method: 'POST', body: JSON.stringify({ title, head: branch, base: 'main' }) });
    // GitHub takes a moment to work out that a new pull request can be merged, and refuses until it has
    for (let left = 4; ; left--) {
      try { await merge(key, number, head); break; } catch (err) { if (!left || err.status !== 405) throw err; await new Promise((r) => setTimeout(r, 1500)); }
    }
  } finally { // done with either way; left unmerged, its pull request closes with it
    await gh(`/git/refs/heads/${branch}`, key, { method: 'DELETE' }).catch(() => {});
  }
}

export const reject = (key, pr) => gh(`/pulls/${pr.number}`, key, { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) });

function base64(s) {
  let bin = '';
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin);
}
