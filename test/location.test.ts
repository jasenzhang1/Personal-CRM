import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityFromEmail, cityFromPhone, guessCity } from '../src/lib/location.ts';

test('US and Canada numbers: area code → city, however the number is written', () => {
  for (const p of ['(310) 555-0100', '310-555-0100', '+1 310 555 0100', '13105550100', '0013105550100']) {
    assert.deepEqual(cityFromPhone(p), { city: 'Los Angeles, CA', why: 'area code 310' }, p);
  }
  assert.equal(cityFromPhone('416-555-0100')?.city, 'Toronto, ON');
  assert.equal(cityFromPhone('530-555-0100')?.city, 'California', 'wide area codes give the state');
});

test('other countries: country code → country', () => {
  assert.deepEqual(cityFromPhone('+86 138 0013 8000'), { city: 'China', why: 'phone code +86' });
  assert.equal(cityFromPhone('+852 9123 4567')?.city, 'Hong Kong', 'longest code wins');
  assert.equal(cityFromPhone('+44 20 7946 0958')?.city, 'United Kingdom');
});

test('no guess from unknown or short numbers', () => {
  assert.equal(cityFromPhone('800-555-0100'), null);
  assert.equal(cityFromPhone('555-0100'), null);
  assert.equal(cityFromPhone(null), null);
});

test('university emails, including subdomains', () => {
  assert.deepEqual(cityFromEmail('Jo@G.UCLA.edu'), { city: 'Los Angeles, CA', why: 'ucla.edu email' });
  assert.equal(cityFromEmail('jo@gmail.com'), null);
  assert.equal(cityFromEmail('not an email'), null);
});

test('a school email beats the phone area code', () => {
  assert.equal(guessCity({ phone: '212-555-0100', email: 'jo@ucsd.edu' })?.city, 'San Diego, CA');
  assert.equal(guessCity({ phone: '212-555-0100', email: 'jo@gmail.com' })?.city, 'New York, NY');
  assert.equal(guessCity({}), null);
});
