import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const file = join(mkdtempSync(join(tmpdir(), 'talendar-')), 'users.json');
process.env.DATA_FILE = file;
const today = new Date();
const mmdd = `${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
writeFileSync(file, JSON.stringify({
  users: {
    1: { firstName: 'Ana', birthDate: `1990-${mmdd}` },   // in church only
    2: { firstName: 'Bogdan', birthDate: `1985-${mmdd}` }, // in other group only
    3: { firstName: 'Cora', birthDate: `1970-${mmdd}` },   // in both
  },
  groups: { '-1': { title: 'Biserica' }, '-2': { title: 'Alt grup' } },
}));

const { migrate, listGroups } = await import('../src/store.js');
const { runGreetings } = await import('../src/scheduler.js');

test('old single-group files become one linked group, keeping the last greeting date', () => {
  const v2 = { users: { 7: { birthDate: '1990-01-01' } }, settings: { groupChatId: -100123, lastGreetingDate: '2026-11-26' } };
  assert.deepEqual(migrate(v2), {
    users: { 7: { birthDate: '1990-01-01' } },
    groups: { '-100123': { title: '', linkedAt: null, lastGreetingDate: '2026-11-26' } },
  });
  assert.deepEqual(migrate({ 7: { birthDate: '1990-01-01' } }), { users: { 7: { birthDate: '1990-01-01' } }, groups: {} });
});

test('each group is greeted only for its own members, once per day', async () => {
  const membersOf = { '-1': ['1', '3'], '-2': ['2', '3'] };
  const isMember = async (g, u) => membersOf[g].includes(String(u));
  const sent = [];
  const api = { sendMessage: async (chat, text) => sent.push({ chat, text }) };
  const now = { y: today.getFullYear(), m: today.getMonth() + 1, d: today.getDate(), time: '08:00', iso: `${today.getFullYear()}-${mmdd}` };
  const quiet = { log: () => {}, error: console.error };

  await runGreetings({ api, isMember, now, greetingTime: '08:00', log: quiet });
  await runGreetings({ api, isMember, now, greetingTime: '08:00', log: quiet }); // e.g. restart

  assert.equal(sent.length, 2);
  const church = sent.find((m) => m.chat === -1).text;
  const other = sent.find((m) => m.chat === -2).text;
  assert.match(church, /Ana/); assert.match(church, /Cora/); assert.doesNotMatch(church, /Bogdan/);
  assert.match(other, /Bogdan/); assert.match(other, /Cora/); assert.doesNotMatch(other, /Ana/);
  assert.ok((await listGroups()).every((g) => g.lastGreetingDate === now.iso));
});
