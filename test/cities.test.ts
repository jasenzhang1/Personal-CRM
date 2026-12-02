import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as data from '../src/data/cities.ts';
import { findCity, parseCities, searchCities } from '../src/lib/cities.ts';

const db = parseCities(data);
const labels = (q: string, first?: string[]) => searchCities(db, q, first).map((c) => c.label);

test('typing a few letters lists real cities, biggest first, with state and country', () => {
  const r = searchCities(db, 'pasadena');
  assert.deepEqual(r.slice(0, 2).map((c) => c.label).sort(), ['Pasadena, CA', 'Pasadena, TX']);
  assert.equal(r.find((c) => c.label === 'Pasadena, CA')?.sub, 'California, United States');
  assert.ok(labels('pasa').includes('South Pasadena, CA') || labels('south pas').includes('South Pasadena, CA'));
});

test('smaller cities are there', () => {
  for (const c of ['Sierra Madre, CA', 'San Marino, CA', 'Altadena, CA', 'Isla Vista, CA', 'Waterloo, ON']) assert.ok(findCity(db, c), c);
});

test('text after a comma narrows by state, province or country', () => {
  assert.equal(labels('pasadena, california')[0], 'Pasadena, CA');
  assert.equal(labels('pasadena, tx')[0], 'Pasadena, TX');
  assert.equal(labels('london, uk')[0], 'London, United Kingdom');
  assert.equal(labels('london, ontario')[0], 'London, ON');
});

test('a word inside the name matches, accents are optional', () => {
  assert.ok(labels('madre').includes('Sierra Madre, CA'));
  assert.ok(labels('sao paulo')[0].startsWith('São Paulo'));
});

test('with nothing typed, the guess and your cities are offered; unknown ones are skipped', () => {
  assert.deepEqual(labels('', ['Los Angeles, CA', 'Not A Real Place', 'los angeles, ca', 'Pasadena, CA']), ['Los Angeles, CA', 'Pasadena, CA']);
});

test('your own cities come first among similar matches', () => {
  assert.equal(labels('pasadena', ['Pasadena, MD'])[0], 'Pasadena, MD');
});
