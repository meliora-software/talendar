import { test } from 'node:test';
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
