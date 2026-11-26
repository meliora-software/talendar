import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

// Tiny JSON-file store. Plenty for a church group; swap for SQLite if it grows a lot.
// Shape: { users: { [telegramId]: { birthDate, firstName, lastName, username, updatedAt } },
//          settings: { groupChatId, lastGreetingDate } }
const FILE = process.env.DATA_FILE ?? fileURLToPath(new URL('../data/users.json', import.meta.url));

let cache = null;
let writing = Promise.resolve();

async function load() {
  if (cache) return cache;
  try {
    const parsed = JSON.parse(await readFile(FILE, 'utf8'));
    // Older files stored users at the top level.
    cache = parsed.users ? { settings: {}, ...parsed } : { users: parsed, settings: {} };
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    cache = { users: {}, settings: {} };
  }
  return cache;
}

function persist() {
  writing = writing.then(async () => {
    await mkdir(dirname(FILE), { recursive: true });
    await writeFile(`${FILE}.tmp`, JSON.stringify(cache, null, 2));
    await rename(`${FILE}.tmp`, FILE);
  });
  return writing;
}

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

export async function getSetting(key) {
  return (await load()).settings[key] ?? null;
}

export async function setSetting(key, value) {
  (await load()).settings[key] = value;
  await persist();
}
