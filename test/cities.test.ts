import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as data from '../src/data/cities.ts';
import { findCity, milesBetween, parseCities, scatter, searchCities } from '../src/lib/cities.ts';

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

test('saved cities are found on the map, including older ones written differently', async () => {
  const { CITY_COORDS } = await import('../src/data/cityCoords.ts');
  const { cityIndex, milesBetween, parseCoords } = await import('../src/lib/cities.ts');
  const xy = parseCoords(CITY_COORDS);
  assert.equal(xy.length, db.labels.length * 2, 'one coordinate per city');
  const at = (label: string) => {
    const i = cityIndex(db, label);
    assert.notEqual(i, null, label);
    return [xy[i! * 2], xy[i! * 2 + 1]] as [number, number];
  };
  assert.equal(db.labels[cityIndex(db, 'pasadena, california')!], 'Pasadena, CA');
  assert.equal(cityIndex(db, 'Not A Real Place'), null);
  assert.equal(cityIndex(db, 'California'), null, 'a state is not a city');
  const la = at('Los Angeles, CA');
  assert.ok(Math.abs(la[0] - 34.05) < 0.1 && Math.abs(la[1] + 118.24) < 0.1);
  const miles = milesBetween(la, at('Pasadena, CA'));
  assert.ok(miles > 5 && miles < 15, `LA to Pasadena is ~10 miles, got ${miles}`);
  const sf = milesBetween(la, at('San Francisco, CA'));
  assert.ok(sf > 330 && sf < 370, `LA to SF is ~350 miles, got ${sf}`);
});

test('people in the same city get their own spot, the same every time, wider in a big city', () => {
  const la: [number, number] = [34.05, -118.24];
  const a = scatter(la, 10, 1);
  assert.deepEqual(scatter(la, 10, 1), a);
  assert.notDeepEqual(scatter(la, 10, 2), a);
  const spots = Array.from({ length: 200 }, (_, i) => scatter(la, 10, i));
  const far = Math.max(...spots.map((s) => milesBetween(la, s)));
  assert.ok(far <= 18 / 1.609 + 0.5 && far > 5, `spread ${far} mi`);
  const town = Math.max(...Array.from({ length: 200 }, (_, i) => milesBetween(la, scatter(la, 20000, i))));
  assert.ok(town < 2, `town spread ${town} mi`);
});
