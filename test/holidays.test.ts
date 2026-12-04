import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holidaysInMonth } from '../src/lib/birthdays.ts';

test('floating holidays land on the right days', () => {
  assert.equal(holidaysInMonth(2026, 11).get(26), 'Thanksgiving');
  assert.equal(holidaysInMonth(2026, 5).get(10), "Mother's Day");
  assert.equal(holidaysInMonth(2026, 5).get(25), 'Memorial Day');
  assert.equal(holidaysInMonth(2026, 1).get(19), 'Martin Luther King Jr. Day');
  assert.equal(holidaysInMonth(2026, 9).get(7), 'Labor Day');
});

test('Easter', () => {
  assert.equal(holidaysInMonth(2026, 4).get(5), 'Easter');
  assert.equal(holidaysInMonth(2025, 4).get(20), 'Easter');
  assert.equal(holidaysInMonth(2024, 3).get(31), 'Easter');
});

test('Lunar New Year and Diwali', () => {
  assert.equal(holidaysInMonth(2026, 2).get(17), 'Lunar New Year');
  assert.equal(holidaysInMonth(2026, 11).get(8), 'Diwali');
  assert.equal(holidaysInMonth(2024, 10).get(31), 'Halloween · Diwali');
});
