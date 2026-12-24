import test from 'node:test';
import assert from 'node:assert/strict';
import { parseZone, leagueName, openReviews, approve, reject, submitMap, listMaps } from '../next/maplib.js';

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

test('an admin\'s map goes to a pull request, never straight into main', async () => {
  const sent = fakeGitHub({ '/commits?sha=main&path=cars&per_page=1': [{ sha: 'm1' }], '/contents/cars/hyundaivelostern.json?ref=main': { sha: 'old', content: 'eA==' }, '/git/refs': {}, '/contents/cars/hyundaivelostern.json': {}, '/pulls': { number: 12 } });
  assert.equal(await submitMap('key', 'hyundaivelostern.json', '{"é":1}'), 12);
  const writes = sent.filter((r) => r.method !== 'GET');
  assert.deepEqual(writes.map((r) => r.method), ['POST', 'PUT', 'POST']);
  const branch = writes[1].body.branch;
  assert.match(branch, /^map\/hyundaivelostern-\d+$/);
  assert.equal(writes[0].body.ref, 'refs/heads/' + branch);
  assert.equal(writes[0].body.sha, 'm1'); // the last commit that changed a map, never one that changed a workflow
  assert.equal(writes[1].body.sha, 'old');
  assert.equal(Buffer.from(writes[1].body.content, 'base64').toString(), '{"é":1}');
  assert.deepEqual([writes[2].body.head, writes[2].body.base], [branch, 'main']);
});

test('a map the same as the shared one is not sent', async () => {
  const sent = fakeGitHub({ '/commits?sha=main&path=cars&per_page=1': [{ sha: 'm1' }], '/contents/cars/a.json?ref=main': { sha: 'old', content: btoa('{"a":1}') + '\n' } });
  assert.equal(await submitMap('key', 'a.json', '{"a":1}'), null);
  assert.ok(sent.every((r) => r.method === 'GET'));
});

test('only the branch Share map made is removed once its pull request is done with', async () => {
  const routes = { '/pulls/7': {}, '/git/refs/heads/map/a-1': {}, '/git/refs/heads/mine': {} };
  let sent = fakeGitHub(routes);
  await reject('key', { number: 7, branch: 'map/a-1' });
  assert.deepEqual(sent.map((r) => r.method), ['PATCH', 'DELETE']);
  sent = fakeGitHub(routes);
  await reject('key', { number: 7, branch: 'mine' });
  assert.deepEqual(sent.map((r) => r.method), ['PATCH']);
});

test('the shared maps are asked for afresh, each version by its own address', async () => {
  fakeGitHub({ '/contents/cars': [{ type: 'file', name: 'a.json', download_url: 'https://raw/a.json', sha: 's1' }] });
  const real = globalThis.fetch; let how;
  globalThis.fetch = (u, o) => { how = o.cache; return real(u, o); };
  assert.deepEqual(await listMaps(), [{ name: 'a.json', url: 'https://raw/a.json?v=s1' }]);
  assert.equal(how, 'no-store');
});
