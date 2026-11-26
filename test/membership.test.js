import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const file = join(mkdtempSync(join(tmpdir(), 'talendar-')), 'users.json');
writeFileSync(file, JSON.stringify({ users: {}, groups: { '-100500': { title: 'A' }, '-100600': { title: 'B' } } }));
process.env.DATA_FILE = file;
const { createMembership } = await import('../src/membership.js');

const quiet = { warn: () => {} };
const G = '-100500';
const apiReturning = (answers) => ({
  calls: 0,
  async getChatMember(chat, userId) {
    this.calls++;
    const a = answers[`${chat}:${userId}`] ?? answers[userId];
    if (a instanceof Error) throw a;
    return a;
  },
});

test('members, admins and restricted members are allowed; others refused', async () => {
  const api = apiReturning({
    1: { status: 'member' },
    2: { status: 'administrator' },
    3: { status: 'restricted', is_member: true },
    4: { status: 'restricted', is_member: false },
    5: { status: 'left' },
    6: Object.assign(new Error('x'), { description: 'Bad Request: user not found' }),
  });
  const m = createMembership(api, { log: quiet });
  assert.deepEqual(
    await Promise.all([1, 2, 3, 4, 5, 6].map((id) => m.isMember(G, id))),
    [true, true, true, false, false, false]
  );
});

test('groupsOf returns only the linked groups the user is in, and warns when none', async () => {
  const warnings = [];
  const api = apiReturning({ '-100500:20': { status: 'member' }, '-100600:20': { status: 'left' }, 21: { status: 'left' } });
  const m = createMembership(api, { log: { warn: (s) => warnings.push(s) } });
  assert.deepEqual((await m.groupsOf(20)).map((g) => g.title), ['A']);
  assert.deepEqual(await m.groupsOf(21), []);
  assert.match(warnings[0], /User 21 is not a member of any linked group.*make the bot an admin/);
});

test('a refusal is re-checked after 30 seconds, a member is remembered for 10 minutes', async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  try {
    const answers = { 8: { status: 'left' }, 9: { status: 'member' } };
    const api = apiReturning(answers);
    const m = createMembership(api, { log: quiet });

    assert.equal(await m.isMember(G, 8), false);
    answers[8] = { status: 'member' }; // e.g. bot was made admin, or person joined
    mock.timers.tick(10_000);
    assert.equal(await m.isMember(G, 8), false, 'still cached after 10 s');
    mock.timers.tick(25_000);
    assert.equal(await m.isMember(G, 8), true, 'fixed after 35 s');

    await m.isMember(G, 9);
    const before = api.calls;
    mock.timers.tick(5 * 60_000);
    await m.isMember(G, 9);
    assert.equal(api.calls, before, 'member answer reused within 10 minutes');
  } finally {
    mock.timers.reset();
  }
});
