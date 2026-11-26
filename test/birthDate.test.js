import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBirthDate } from '../src/birthDate.js';

const today = new Date(Date.UTC(2026, 10, 26));

test('accepts a normal past date', () => {
  assert.deepEqual(parseBirthDate('1994-03-12', today), { ok: true, value: '1994-03-12' });
});

test('accepts Feb 29 in a leap year, rejects it otherwise', () => {
  assert.equal(parseBirthDate('2000-02-29', today).ok, true);
  assert.equal(parseBirthDate('2001-02-29', today).ok, false);
});

test('accepts today, rejects the future', () => {
  assert.equal(parseBirthDate('2026-11-26', today).ok, true);
  assert.equal(parseBirthDate('2026-12-01', today).ok, false);
});

test('rejects bad formats and very old dates', () => {
  for (const bad of ['12/03/1994', '1994-3-12', '', null, 19940312, '1899-12-31']) {
    assert.equal(parseBirthDate(bad, today).ok, false, String(bad));
  }
});
