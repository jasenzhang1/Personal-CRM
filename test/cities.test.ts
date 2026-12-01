import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalCity, KNOWN_CITIES, searchCities } from '../src/lib/cities.ts';

test('smaller cities are suggested, with either spelling of the state', () => {
  assert.equal(searchCities('pasadena')[0], 'Pasadena, CA');
  assert.equal(searchCities('Pasadena, California')[0], 'Pasadena, CA');
  assert.equal(searchCities('pasadena, ca')[0], 'Pasadena, CA');
  assert.ok(searchCities('pasa').includes('South Pasadena, CA'));
  assert.ok(searchCities('la canada').includes('La Cañada Flintridge, CA'), 'accents are optional');
});

test('your own cities and the guess come before the built-in list', () => {
  assert.deepEqual(searchCities('', ['Pasadena, CA', 'Tokyo, Japan', 'pasadena, ca']), ['Pasadena, CA', 'Tokyo, Japan']);
  assert.equal(searchCities('p', ['Paris, France'])[0], 'Paris, France');
});

test('a typed city is stored the standard way when it is a listed one', () => {
  assert.equal(canonicalCity('pasadena, california'), 'Pasadena, CA');
  assert.equal(canonicalCity(' Pasadena, CA '), 'Pasadena, CA');
  assert.equal(canonicalCity('Tiny Town, CA'), 'Tiny Town, CA', 'unlisted cities are kept as typed');
});

test('the built-in list has no duplicates', () => {
  assert.equal(new Set(KNOWN_CITIES.map((c) => c.toLowerCase())).size, KNOWN_CITIES.length);
});
