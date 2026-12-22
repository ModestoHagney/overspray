import test from 'node:test';
import assert from 'node:assert/strict';
import { flagList, findFlags } from '../next/flags.js';

const list = flagList({ us: 'United States', gb: 'United Kingdom', au: 'Australia', at: 'Austria', ge: 'Georgia', 'us-ga': 'Georgia', ci: "Côte d'Ivoire", mu: 'Mauritius', 'gb-eng': 'England', nl: 'Netherlands' });
const names = (q) => findFlags(list, q).map((f) => f.name);

test('flagList: in name order, a US state told apart from a country of the same name', () => {
  assert.deepEqual(list.map((f) => f.name).slice(0, 3), ['Australia', 'Austria', "Côte d'Ivoire"]);
  assert.deepEqual(names('georgia'), ['Georgia', 'Georgia (US)']);
});

test('findFlags: part of a name, a code, or what people call it; accents do not matter', () => {
  assert.deepEqual(names('aus'), ['Australia', 'Austria']);
  assert.deepEqual(names('cote'), ["Côte d'Ivoire"]);
  assert.equal(names('UK')[0], 'United Kingdom');
  assert.equal(names('usa')[0], 'United States');
  assert.equal(names('au')[0], 'Australia');
  assert.equal(names('au').at(-1), 'Mauritius'); // it only has it in the middle
  assert.deepEqual(names('zzz'), []);
  assert.equal(names(' ').length, list.length);
});
