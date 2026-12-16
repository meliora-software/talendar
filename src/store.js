import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

// Tiny JSON-file store. Plenty for a few church groups; swap for SQLite if it grows a lot.
// Shape:
//   users:  { [telegramUserId]: { birthDate, firstName, lastName, username, updatedAt } }
//   groups: { [telegramChatId]: { title, linkedAt, lastGreetingDate } }
// A person has one birth date; which groups see it depends on where they are a member.
const FILE = process.env.DATA_FILE ?? fileURLToPath(new URL('../data/users.json', import.meta.url));

let cache = null;
let writing = Promise.resolve();

/** Bring older files up to date. Exported for tests. */
export function migrate(parsed) {
  // v1: users stored at the top level.
  const data = parsed.users ? { ...parsed } : { users: parsed };
  data.groups ??= {};
  // v2: one linked group in settings.groupChatId.
  const s = data.settings;
  if (s?.groupChatId && !data.groups[s.groupChatId]) {
    data.groups[s.groupChatId] = { title: '', linkedAt: null, lastGreetingDate: s.lastGreetingDate ?? null };
  }
  delete data.settings;
  return data;
}

async function load() {
  if (cache) return cache;
  try {
    cache = migrate(JSON.parse(await readFile(FILE, 'utf8')));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    cache = { users: {}, groups: {} };
  }
  return cache;
}

function persist() {
  // An earlier failed write must not block this one.
  writing = writing.catch(() => {}).then(async () => {
    await mkdir(dirname(FILE), { recursive: true });
    await writeFile(`${FILE}.tmp`, JSON.stringify(cache, null, 2));
    await rename(`${FILE}.tmp`, FILE);
  });
  return writing;
}

// ---- users ---------------------------------------------------------------
export async function getUser(id) {
  return (await load()).users[id] ?? null;
}

export async function setUser(id, patch) {
  const data = await load();
  data.users[id] = { ...data.users[id], ...patch, updatedAt: new Date().toISOString() };
  await persist();
  return data.users[id];
}

/** @returns {Promise<Array<{ id: string } & Record<string, any>>>} */
export async function listUsers() {
  return Object.entries((await load()).users).map(([id, u]) => ({ id, ...u }));
}

// ---- groups --------------------------------------------------------------
/** @returns {Promise<Array<{ id: string, title: string, lastGreetingDate: string|null }>>} */
export async function listGroups() {
  return Object.entries((await load()).groups).map(([id, g]) => ({ id, ...g }));
}

export async function getGroup(id) {
  return (await load()).groups[id] ?? null;
}

export async function setGroup(id, patch) {
  const data = await load();
  data.groups[id] = { title: '', linkedAt: null, lastGreetingDate: null, ...data.groups[id], ...patch };
  await persist();
  return data.groups[id];
}

export async function deleteGroup(id) {
  const data = await load();
  if (!data.groups[id]) return false;
  delete data.groups[id];
  await persist();
  return true;
}

/** A group upgraded to a supergroup gets a new id; keep its settings. */
export async function moveGroup(fromId, toId) {
  const data = await load();
  if (!data.groups[fromId]) return false;
  data.groups[toId] = { ...data.groups[fromId], ...data.groups[toId] };
  delete data.groups[fromId];
  await persist();
  return true;
}
