import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as data from '../src/data/cities.ts';
import { parseCities } from '../src/lib/cities.ts';
import { KNOWN_CODES, cityCode } from '../src/lib/cityCode.ts';

test('well-known cities get the code people say', () => {
  assert.equal(cityCode('Atlanta, GA'), 'ATL');
  assert.equal(cityCode('Los Angeles, CA'), 'LAX');
  assert.equal(cityCode('New York City, NY'), 'NYC');
  assert.equal(cityCode('San Francisco, CA'), 'SFO');
});

test('other cities get three letters from their name', () => {
  assert.equal(cityCode('Pasadena, CA'), 'PAS');
  assert.equal(cityCode('Sierra Madre, CA'), 'SMA');
  assert.equal(cityCode('Rancho Santa Margarita, CA'), 'RSM');
  assert.equal(cityCode('Kraków, Poland'), 'KRA');
  assert.equal(cityCode(''), null);
  assert.equal(cityCode(null), null);
});

test('every well-known label is a real city in the list', () => {
  const db = parseCities(data);
  const missing = Object.keys(KNOWN_CODES).filter((l) => !db.byLabel.has(l));
  // A few spellings are kept as fallbacks for older saved cities; most must match the list.
  const fallbacks = ['new york, ny', 'saint louis, mo', 'st. louis, mo', 'montreal, qc'];
  assert.deepEqual(missing.filter((l) => !fallbacks.includes(l)), []);
});
