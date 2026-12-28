import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRegionMap } from '../js/regions.js';

// maplib.js reaches engine.js, which makes scratch canvases at module scope (see iracing.test.js)
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => null }),
};
const { parseZone, leagueName, openReviews, approve, signIn, listMaps, sharedFor, mapSum, mapEdited, mapSource } = await import('../next/maplib.js');

const zone = (zones, extra = {}) => JSON.stringify({ format: 'overspray-zone', car: 'supercars-mustang', league: 'test', zones, ...extra });
const box = [[10, 10], [110, 10], [110, 60], [10, 60]];

test('an exclusion zone file reads into its outlines', () => {
  const z = parseZone(zone([box, box.map(([x, y]) => [x + 500, y])]));
  assert.equal(z.car, 'supercars-mustang');
  assert.equal(z.league, 'test');
  assert.equal(z.zones.length, 2);
  assert.deepEqual(z.zones[1][0], [510, 10]);
});

test('anything else is turned away', () => {
  assert.throws(() => parseZone('{"format":"overspray-map","zones":[]}'), /not an exclusion zone/);
  assert.throws(() => parseZone(zone([[[0, 0], [1, 1]]])), /closed outline/);
  assert.throws(() => parseZone(zone([[[0, 0], [1, 'x'], [2, 2]]])), /closed outline/);
  assert.throws(() => parseZone(zone([[[0, 0], [1e9, 0], [2, 2]]])), /closed outline/);
  assert.throws(() => parseZone(zone(Array(501).fill(box))), /too many zones/);
  assert.throws(() => parseZone('not json'));
});

test('a league name is made safe for its folder', () => {
  assert.equal(leagueName('  Trackspot Racing League! '), 'trackspot-racing-league');
  assert.equal(leagueName('GT3 -- Sprint'), 'gt3-sprint');
  assert.equal(leagueName('!!!'), '');
});

// A stand-in for GitHub: answers by path, and keeps every request it was sent.
function fakeGitHub(routes) {
  const sent = [];
  globalThis.fetch = async (url, opts = {}) => {
    sent.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
    const key = Object.keys(routes).find((k) => url.endsWith(k));
    const body = key ? routes[key] : null;
    return { ok: !!key, status: key ? 200 : 404, headers: new Map(), json: async () => body };
  };
  return sent;
}

test('Merge asks GitHub for the commit that was reviewed, so one pushed since is refused', async () => {
  const sent = fakeGitHub({
    '/pulls?state=open&per_page=50': [{ number: 7, title: 'GR86', user: { login: 'someone' }, head: { sha: 'abc123', repo: { full_name: 'someone/overspray-maps' } } }],
    '/pulls/7/files': [{ filename: 'cars/toyotagr86.json', status: 'added' }],
    '/pulls/7': { merged: false },
    '/pulls/7/merge': { merged: true },
  });
  const [pr] = await openReviews('key');
  assert.equal(pr.sha, 'abc123');
  await approve('key', pr, null);
  const merge = sent.find((r) => r.method === 'PUT' && r.url.endsWith('/pulls/7/merge'));
  assert.deepEqual(merge.body, { merge_method: 'squash', sha: 'abc123' });
});

test('fixes made in review go in by a pull request of their own, never straight into main', async () => {
  const c = { commit: { sha: 'c1' } };
  const sent = fakeGitHub({ '/pulls/7': { merged: false }, '/pulls/7/merge': { sha: 'm7' }, '/git/refs': {}, '/contents/cars/a.json': c, '/pulls': { number: 8 }, '/pulls/8/merge': { sha: 'm8' } });
  await approve('key', { number: 7, sha: 'abc', file: 'cars/a.json' }, '{"é":1}');
  const writes = sent.filter((r) => r.method !== 'GET').map((r) => [r.method, r.url.replace(/.*overspray-maps/, ''), r.body]);
  const branch = writes[2][2].branch;
  assert.match(branch, /^review-fixes\/7-\d+$/);
  assert.deepEqual(writes.map((w) => w.slice(0, 2)), [['PUT', '/pulls/7/merge'], ['POST', '/git/refs'], ['PUT', '/contents/cars/a.json'], ['POST', '/pulls'], ['PUT', '/pulls/8/merge'], ['DELETE', '/git/refs/heads/' + branch]]);
  assert.deepEqual(writes[1][2], { ref: 'refs/heads/' + branch, sha: 'm7' });
  assert.equal(Buffer.from(writes[2][2].content, 'base64').toString(), '{"é":1}');
  assert.deepEqual(writes[4][2], { merge_method: 'squash', sha: 'c1' });
  assert.ok(sent.every((r) => !r.body || r.body.branch !== 'main'));
});

// GitHub's answers to a key: what it may do is only told by trying
const keyed = (refs, pulls) => {
  globalThis.fetch = async (url, opts = {}) => {
    const [status, body] = url.endsWith('/user') ? [200, { login: 'boss' }] : opts.method !== 'POST' ? [200, { permissions: { push: true } }] : url.endsWith('/git/refs') ? refs : pulls;
    return { ok: status < 300, status, headers: new Map(), json: async () => body };
  };
};
test('a key that cannot write is turned away at sign-in, whatever its owner may do', async () => {
  const yes = [422, { message: 'Validation Failed' }], no = [403, { message: 'Resource not accessible by personal access token' }];
  keyed(yes, yes);
  assert.equal(await signIn('key'), 'boss');
  for (const [a, b] of [[no, yes], [yes, no], [[404, {}], yes]]) { keyed(a, b); await assert.rejects(signIn('key'), /Contents and Pull requests/); }
});

test('the shared maps are asked for afresh, each version by its own address', async () => {
  fakeGitHub({ '/contents/cars': [{ type: 'file', name: 'a.json', download_url: 'https://raw/a.json', sha: 's1' }] });
  const real = globalThis.fetch; let how;
  globalThis.fetch = (u, o) => { how = o.cache; return real(u, o); };
  assert.deepEqual(await listMaps(), [{ name: 'a.json', sha: 's1', url: 'https://raw/a.json?v=s1' }]);
  assert.equal(how, 'no-store');
});

test('the shared map for a car: the one in use, then its folder, then its template name', () => {
  const files = ['hyundaivelostern', 'specracer', 'stockcars2-arcachevy25'].map((n) => ({ name: n + '.json' }));
  const got = (doc) => (sharedFor(doc, files) || {}).name;
  assert.equal(got({ car: 'stockcars2 arcachevy25' }), 'stockcars2-arcachevy25.json');
  assert.equal(got({ car: 'porsche992rgt3', regionMap: { car: 'Hyundai Veloster N' } }), undefined); // the folder settles it
  assert.equal(got({ regionMap: { car: 'Hyundai Veloster N' } }), 'hyundaivelostern.json');
  assert.equal(got({ regionMap: { car: 'Porsche 992r GT3' } }), undefined);
  assert.equal(got({ mapFrom: { name: 'specracer.json', sha: 's' }, car: 'hyundaivelostern' }), 'specracer.json');
  assert.equal(sharedFor({ regionMap: { car: 'x' } }, []), null);
});

test('a shared map counts as changed only once something in it is', () => {
  const map = { format: 'overspray-regions/1', car: 'a', regions: [{ id: 'hood', name: 'Hood', x: 0, y: 0, w: 9, h: 9 }] };
  const doc = { regionMap: parseRegionMap(map), mapFrom: { name: 'a.json', sha: 's', sum: mapSum(map) } };
  assert.equal(mapEdited(doc), false);
  doc.regionMap.regions[0].noPair = true;
  assert.equal(mapEdited(doc), true);
  assert.equal(mapEdited({ regionMap: map }), false);
});

test('the Map file card says where the map came from, and whether it was changed since', () => {
  const regionMap = parseRegionMap({ format: 'overspray-regions/1', car: 'a', regions: [{ id: 'hood', name: 'Hood', x: 0, y: 0, w: 9, h: 9 }] });
  const sum = mapSum(regionMap), shared = { name: 'specracer.json', sha: 's', sum };
  assert.equal(mapSource({ regionMap: null }), '');
  assert.equal(mapSource({ regionMap }), 'From the template');
  assert.equal(mapSource({ regionMap, mapFrom: { sum } }), 'From the template');
  assert.equal(mapSource({ regionMap, mapFrom: { file: 'my-map.json', sum } }), 'File: my-map.json');
  assert.equal(mapSource({ regionMap, mapFrom: shared }), 'Shared map: specracer');
  regionMap.regions[0].noPair = true;
  assert.equal(mapSource({ regionMap, mapFrom: shared }), 'Shared map: specracer (changed by you)');
  assert.equal(mapSource({ regionMap }), 'Your own map');
});
