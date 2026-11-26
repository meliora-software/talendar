import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateInitData, signInitData } from '../src/initData.js';

const TOKEN = '123456:TEST-TOKEN';
const now = 1_800_000_000;
const fields = { auth_date: now - 10, query_id: 'AAE', user: { id: 42, first_name: 'Ada' } };

test('accepts correctly signed data', () => {
  const r = validateInitData(signInitData(fields, TOKEN), TOKEN, { now });
  assert.equal(r.ok, true);
  assert.equal(r.data.user.id, 42);
});

test('rejects wrong token', () => {
  const r = validateInitData(signInitData(fields, TOKEN), '999:OTHER', { now });
  assert.deepEqual(r, { ok: false, error: 'bad signature' });
});

test('rejects tampered field', () => {
  const tampered = signInitData(fields, TOKEN).replace('Ada', 'Eve');
  assert.equal(validateInitData(tampered, TOKEN, { now }).ok, false);
});

test('rejects expired data', () => {
  const r = validateInitData(signInitData({ ...fields, auth_date: now - 100_000 }, TOKEN), TOKEN, { now });
  assert.deepEqual(r, { ok: false, error: 'initData expired' });
});

test('rejects missing hash and empty input', () => {
  assert.equal(validateInitData('auth_date=1', TOKEN).ok, false);
  assert.equal(validateInitData('', TOKEN).ok, false);
});
