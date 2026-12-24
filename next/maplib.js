// The shared map library: one map per car in a public GitHub repo, at
// cars/<iRacing car folder>.json. Anyone reads it with no login; people add
// maps by pull request (Share opens GitHub's upload page, which makes one for
// them, or sends it from here for an admin, whose uploads GitHub would put
// straight in); admins, anyone with write access to the repo, review them here with
// a GitHub key of their own. No page elements in here.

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

async function gh(path, key, opts = {}) {
  const res = await fetch(path.startsWith('http') ? path : API + path, {
    ...opts,
    cache: 'no-store', // GitHub lets a browser reuse an answer for a minute, so a map just merged or removed showed as it was
    headers: { Accept: 'application/vnd.github+json', ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const why = await res.json().catch(() => ({}));
    throw new Error(res.status === 401 ? 'GitHub did not accept that key'
      : res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0' ? 'GitHub says too many requests: try again in an hour'
      : why.message || `GitHub said ${res.status}`);
  }
  return res.status === 204 ? true : res.json();
}

const text = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`could not fetch the map (${res.status})`);
  return res.text();
};

// → [{ name (file), url (raw) }], A to Z
export async function listMaps() {
  const files = (await gh('/contents/cars')) || [];
  return files.filter(f => f.type === 'file' && f.name.endsWith('.json'))
    .map(f => ({ name: f.name, url: `${f.download_url}?v=${f.sha}` })) // its own address for each version: GitHub hands out the old file for minutes after a change
    .sort((a, b) => a.name.localeCompare(b.name));
}
export const fetchMap = text;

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
  return me.login;
}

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
    if (f && pr.head.repo) out.push({ number: pr.number, title: pr.title, by: pr.user.login, branch: pr.head.repo.full_name === REPO ? pr.head.ref : null, file: f.filename, sha: pr.head.sha, url: `https://raw.githubusercontent.com/${pr.head.repo.full_name}/${pr.head.sha}/${f.filename}` });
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

// merge it; then, when the admin changed the map, write their fixes on top.
// A copy the browser named "car (1).json" goes over the car's own file instead.
// Merged already (a second try after the fixes failed to save): only the fixes are written.
// sha: GitHub merges only the commit that was reviewed; one pushed since is refused.
export async function approve(key, pr, fixed) {
  if (!(await gh(`/pulls/${pr.number}`, key)).merged) await gh(`/pulls/${pr.number}/merge`, key, { method: 'PUT', body: JSON.stringify({ merge_method: 'squash', sha: pr.sha }) });
  const to = carFile(pr.file), moved = to !== pr.file;
  if (fixed === null && !moved) return tidy(key, pr);
  try { await saveFixes(key, pr, fixed, to, moved); await tidy(key, pr); } catch (err) { throw Object.assign(new Error(`Merged, but ${fixed !== null ? 'your fixes' : `the move to ${to}`} did not save: ${err.message}. Press Merge again to retry`), { merged: true }); }
}
async function saveFixes(key, pr, fixed, to, moved) {
  const merged = moved ? await gh(`/contents/${pr.file}?ref=main`, key) : null;
  const body = fixed !== null ? fixed : await text(merged.download_url);
  const cur = await gh(`/contents/${to}?ref=main`, key);
  await gh(`/contents/${to}`, key, { method: 'PUT', body: JSON.stringify({ message: fixed !== null ? `Fixes to ${to} from review of #${pr.number}` : `${pr.file} saved as ${to} (#${pr.number})`, content: base64(body), sha: cur && cur.sha, branch: 'main' }) });
  if (moved) await gh(`/contents/${pr.file}`, key, { method: 'DELETE', body: JSON.stringify({ message: `Remove ${pr.file}: saved as ${to}`, sha: merged.sha, branch: 'main' }) });
}

export const reject = (key, pr) => gh(`/pulls/${pr.number}`, key, { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) }).then(() => tidy(key, pr));

// An admin's own map, on a branch of its own with a pull request, so it waits
// for review as everyone else's does.
// → the pull request's number, or null when the shared map is the same already
const BRANCH = 'map/';
export async function submitMap(key, file, body) {
  const path = `/contents/cars/${file}`, content = base64(body);
  // The branch starts at the last commit that changed a map, not at main's newest: when that one
  // changed a workflow file, GitHub makes a branch there only for a key that may change workflows
  const [last, cur] = await Promise.all([gh('/commits?sha=main&path=cars&per_page=1', key), gh(`${path}?ref=main`, key)]);
  if (!last || !last.length) throw new Error('that key cannot see the maps repo');
  if (cur && cur.content && cur.content.replace(/\s/g, '') === content) return null;
  const car = file.replace(/\.json$/, ''), branch = `${BRANCH}${car}-${Date.now()}`;
  await gh('/git/refs', key, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: last[0].sha }) });
  try {
    await gh(path, key, { method: 'PUT', body: JSON.stringify({ message: `Map for ${car}`, content, branch, ...(cur ? { sha: cur.sha } : {}) }) });
    return (await gh('/pulls', key, { method: 'POST', body: JSON.stringify({ title: `Map for ${car}`, head: branch, base: 'main' }) })).number;
  } catch (err) { await tidy(key, { branch }); throw err; }
}
// the branch submitMap made is no use once its pull request is done with; anyone else's is left alone
const tidy = (key, pr) => (pr.branch && pr.branch.startsWith(BRANCH) ? gh(`/git/refs/heads/${pr.branch}`, key, { method: 'DELETE' }).catch(() => {}) : null);
function base64(s) {
  let bin = '';
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin);
}
