import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_FILE = join(mkdtempSync(join(tmpdir(), 'talendar-')), 'users.json');
const { createBot } = await import('../src/bot.js');

const GROUP = { id: -100500, type: 'supergroup', title: 'Biserica' };
const ADMIN = { id: 1, is_bot: false, first_name: 'Admin' };
const MEMBER = { id: 2, is_bot: false, first_name: 'Membru' };

/** A bot whose Telegram API calls are recorded instead of sent. */
function fakeBot() {
  const bot = createBot('123:FAKE', { webAppUrl: 'https://example.test', greetingTime: '08:00' });
  bot.botInfo = { id: 99, is_bot: true, first_name: 'Talendar', username: 'TalendarBot' };
  const calls = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    if (method === 'getChatMember') {
      return { ok: true, result: { status: payload.user_id === ADMIN.id ? 'administrator' : 'member', user: {} } };
    }
    if (method === 'sendMessage') {
      return { ok: true, result: { message_id: 1000 + calls.length, date: 0, chat: { id: payload.chat_id, type: 'supergroup' } } };
    }
    return { ok: true, result: true };
  });
  return { bot, calls };
}

let updateId = 1;
const command = (from, text, chat = GROUP, extra = {}) => ({
  update_id: updateId++,
  message: {
    message_id: updateId, date: 0, chat, from, text,
    entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }],
    ...extra,
  },
});

const sent = (calls) => calls.filter((c) => c.method === 'sendMessage');
const deleted = (calls) => calls.filter((c) => c.method === 'deleteMessage');

test('admin /start in the group posts the button', async () => {
  const { bot, calls } = fakeBot();
  await bot.handleUpdate(command(ADMIN, '/start'));
  assert.equal(sent(calls).length, 1);
  assert.match(JSON.stringify(sent(calls)[0].payload.reply_markup), /startapp/);
});

test('member /start in the group is ignored and deleted', async () => {
  const { bot, calls } = fakeBot();
  await bot.handleUpdate(command(MEMBER, '/start'));
  assert.equal(sent(calls).length, 0);
  assert.equal(deleted(calls).length, 1);
});

test('anonymous admin (posting as the group) counts as admin', async () => {
  const { bot, calls } = fakeBot();
  const anon = { id: 1087968824, is_bot: true, first_name: 'Group', username: 'GroupAnonymousBot' };
  await bot.handleUpdate(command(anon, '/start', GROUP, { sender_chat: GROUP }));
  assert.equal(sent(calls).length, 1);
});

test('member /setgroup is ignored too', async () => {
  const { bot, calls } = fakeBot();
  await bot.handleUpdate(command(MEMBER, '/setgroup'));
  assert.equal(sent(calls).length, 0);
  assert.equal(deleted(calls).length, 1);
});

test('anyone can /start in a private chat', async () => {
  const { bot, calls } = fakeBot();
  await bot.handleUpdate(command(MEMBER, '/start', { id: MEMBER.id, type: 'private', first_name: 'Membru' }));
  assert.equal(sent(calls).length, 1);
  assert.match(JSON.stringify(sent(calls)[0].payload.reply_markup), /web_app/);
});

test('member /start still ignored when the bot cannot delete messages', async () => {
  const { bot, calls } = fakeBot();
  bot.api.config.use(async (prev, method, payload, signal) =>
    method === 'deleteMessage'
      ? { ok: false, error_code: 400, description: "Bad Request: message can't be deleted" }
      : prev(method, payload, signal)
  );
  await bot.handleUpdate(command(MEMBER, '/start'));
  assert.equal(sent(calls).length, 0);
});

test('/calendar in the group: member text, app button, both messages deleted after 1 minute', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { bot, calls } = fakeBot();
    const update = command(MEMBER, '/calendar');
    await bot.handleUpdate(update);

    const reply = sent(calls)[0].payload;
    assert.match(reply.text, /Apasă butonul de mai jos/);
    assert.doesNotMatch(reply.text, /setgroup|Administrator/i);
    assert.match(JSON.stringify(reply.reply_markup), /startapp/);

    mock.timers.tick(59_000);
    assert.equal(deleted(calls).length, 0, 'nothing deleted before a minute');
    mock.timers.tick(1_000);
    await new Promise((r) => setImmediate(r));
    const ids = deleted(calls).map((c) => c.payload.message_id).sort();
    assert.deepEqual(ids, [update.message.message_id, 1001 + calls.findIndex((c) => c.method === 'sendMessage')].sort());
  } finally {
    mock.timers.reset();
  }
});

test('/calendar in a private chat: opens the app directly and is never deleted', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { bot, calls } = fakeBot();
    await bot.handleUpdate(command(MEMBER, '/calendar', { id: MEMBER.id, type: 'private', first_name: 'Membru' }));
    assert.match(JSON.stringify(sent(calls)[0].payload.reply_markup), /web_app/);
    mock.timers.tick(120_000);
    await new Promise((r) => setImmediate(r));
    assert.equal(deleted(calls).length, 0);
  } finally {
    mock.timers.reset();
  }
});

test('/calendar for a member who already saved a date: shows day and month, no year, "see birthdays" button', async () => {
  const { setUser } = await import('../src/store.js');
  await setUser(MEMBER.id, { firstName: 'Membru', birthDate: '1990-03-12' });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { bot, calls } = fakeBot();
    await bot.handleUpdate(command(MEMBER, '/calendar'));
    const reply = sent(calls)[0].payload;
    assert.match(reply.text, /Ți-am notat ziua: 12 martie 🎂/);
    assert.doesNotMatch(reply.text, /1990/);
    assert.match(JSON.stringify(reply.reply_markup), /Vezi zilele de naștere.*startapp/);
  } finally {
    mock.timers.reset();
    await setUser(MEMBER.id, { birthDate: null });
  }
});

test('/calendar from an anonymous admin gets the general text', async () => {
  const { bot, calls } = fakeBot();
  const anon = { id: 1087968824, is_bot: true, first_name: 'Group', username: 'GroupAnonymousBot' };
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await bot.handleUpdate(command(anon, '/calendar', GROUP, { sender_chat: GROUP }));
    assert.match(sent(calls)[0].payload.text, /spune-mi când e ziua ta/);
  } finally {
    mock.timers.reset();
  }
});

test('/setgroup by an admin links that group without unlinking others; /unsetgroup unlinks it', async () => {
  const { listGroups, setGroup } = await import('../src/store.js');
  await setGroup('-777', { title: 'Biserica' });
  const { bot } = fakeBot();
  await bot.handleUpdate(command(ADMIN, '/setgroup'));
  let ids = (await listGroups()).map((g) => g.id).sort();
  assert.deepEqual(ids, ['-100500', '-777']);
  assert.equal((await listGroups()).find((g) => g.id === '-100500').title, 'Biserica');

  await bot.handleUpdate(command(ADMIN, '/unsetgroup'));
  ids = (await listGroups()).map((g) => g.id);
  assert.deepEqual(ids, ['-777']);
});

test('member /unsetgroup is ignored', async () => {
  const { listGroups, setGroup } = await import('../src/store.js');
  await setGroup(String(GROUP.id), { title: 'Biserica' });
  const { bot, calls } = fakeBot();
  await bot.handleUpdate(command(MEMBER, '/unsetgroup'));
  assert.ok((await listGroups()).some((g) => g.id === String(GROUP.id)));
  assert.equal(sent(calls).length, 0);
});

test('removing the bot from a group forgets that group', async () => {
  const { listGroups, setGroup } = await import('../src/store.js');
  await setGroup(String(GROUP.id), { title: 'Biserica' });
  const { bot } = fakeBot();
  await bot.handleUpdate({
    update_id: updateId++,
    my_chat_member: {
      chat: GROUP, from: ADMIN, date: 0,
      old_chat_member: { status: 'member', user: bot.botInfo },
      new_chat_member: { status: 'kicked', user: bot.botInfo, until_date: 0 },
    },
  });
  assert.ok(!(await listGroups()).some((g) => g.id === String(GROUP.id)));
});

test('group buttons carry the group id so the app can show that group first', async () => {
  const { bot, calls } = fakeBot();
  await bot.handleUpdate(command(ADMIN, '/start'));
  assert.match(JSON.stringify(sent(calls)[0].payload.reply_markup), /startapp=g-100500/);
});

test('/calendar replies with the app button, and is cleaned up in the group', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { bot, calls } = fakeBot();
    await bot.handleUpdate(command(MEMBER, '/calendar'));
    const reply = sent(calls)[0].payload;
    assert.match(reply.text, /nicio zi de naștere|Ți-am notat ziua/);
    assert.match(JSON.stringify(reply.reply_markup), /startapp=g-100500/);
    mock.timers.tick(60_000);
    await new Promise((r) => setImmediate(r));
    assert.equal(deleted(calls).length, 2);
  } finally {
    mock.timers.reset();
  }
});

test('/calendar@BotName (as Telegram sends it from the menu in groups) works too', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { bot, calls } = fakeBot();
    await bot.handleUpdate(command(MEMBER, '/calendar@TalendarBot'));
    assert.equal(sent(calls).length, 1);
  } finally {
    mock.timers.reset();
  }
});

test('/help gets no reply; in the group it is deleted, in private it is left alone', async () => {
  const { bot, calls } = fakeBot();
  await bot.handleUpdate(command(MEMBER, '/help'));
  assert.equal(sent(calls).length, 0);
  assert.equal(deleted(calls).length, 1);
  await bot.handleUpdate(command(MEMBER, '/help', { id: MEMBER.id, type: 'private', first_name: 'Membru' }));
  assert.equal(sent(calls).length, 0);
  assert.equal(deleted(calls).length, 1);
});
