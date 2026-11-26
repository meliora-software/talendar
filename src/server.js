import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateInitData } from './initData.js';
import { createBot, startBot } from './bot.js';
import { getUser, setUser, listUsers, listGroups, setGroup } from './store.js';
import { parseBirthDate } from './birthDate.js';
import { createMembership } from './membership.js';
import { startScheduler } from './scheduler.js';
import { upcoming, zonedNow } from './birthdays.js';

const {
  BOT_TOKEN, WEBAPP_URL, PORT = '3000', INIT_DATA_MAX_AGE = '86400',
  TIMEZONE = 'Europe/Bucharest', GREETING_TIME = '08:00',
} = process.env;
if (!BOT_TOKEN) {
  console.error('BOT_TOKEN is not set. Copy .env.example to .env and fill it in.');
  process.exit(1);
}
if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(GREETING_TIME)) {
  console.error('GREETING_TIME must look like 08:00');
  process.exit(1);
}

const NO_BOT = process.env.NO_BOT === '1';
const bot = createBot(BOT_TOKEN, { webAppUrl: WEBAPP_URL, greetingTime: GREETING_TIME, onGroupChange: () => membership.clear(), apiRoot: process.env.TELEGRAM_API_ROOT });
// DEV_SKIP_MEMBERSHIP=1 lets you test the API locally without a real group. Never set it in production.
const DEV_SKIP = process.env.DEV_SKIP_MEMBERSHIP === '1';
const membership = createMembership(bot.api, { skip: DEV_SKIP });

/** Groups the user may see. In dev mode without groups, a pretend group holds everyone. */
async function visibleGroups(userId) {
  if (DEV_SKIP && !(await listGroups()).length) return [{ id: 'dev', title: 'Grup de test' }];
  return membership.groupsOf(userId);
}

/** Fill in a group's title the first time it's needed (older links didn't store it). */
async function groupTitle(g) {
  if (g.title || g.id === 'dev') return g.title;
  try {
    const chat = await bot.api.getChat(Number(g.id));
    await setGroup(g.id, { title: chat.title ?? '' });
    return chat.title ?? '';
  } catch {
    return '';
  }
}

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/** Reads `Authorization: tma <initData>` and validates it. */
function authenticate(req) {
  const [scheme, initData] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'tma') return { ok: false, error: 'expected Authorization: tma <initData>' };
  return validateInitData(initData, BOT_TOKEN, { maxAgeSeconds: Number(INIT_DATA_MAX_AGE) });
}

async function readJson(req, limit = 16_384) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error('body too large');
  }
  return body ? JSON.parse(body) : {};
}

// ---- API routes --------------------------------------------------------
const routes = {
  // Returns the verified Telegram user.
  'GET /api/me': async (req, res, auth) => {
    json(res, 200, { user: auth.data.user ?? null, authDate: Number(auth.data.auth_date) });
  },

  // The current user's saved birth date (or null).
  'GET /api/birthdate': async (req, res, auth) => {
    const saved = await getUser(auth.data.user.id);
    json(res, 200, { birthDate: saved?.birthDate ?? null });
  },

  // Upcoming birthdays, one list per group the user is in (day and month only).
  // A person appears only in groups they are a member of, so nothing leaks between groups.
  'GET /api/birthdays': async (req, res, auth) => {
    const today = zonedNow(TIMEZONE);
    const me = String(auth.data.user.id);
    const withDates = (await listUsers()).filter((u) => u.birthDate);
    // Opened from a group's button (Telegram signs start_param, so it can't be faked):
    // show ONLY that group. Opened privately: show each of the user's groups separately.
    const fromGroup = /^g(-?\d+)$/.exec(auth.data.start_param ?? '')?.[1];
    let groups = auth.groups;
    if (fromGroup) {
      groups = auth.groups.filter((g) => g.id === fromGroup);
      if (!groups.length) {
        const linked = (await listGroups()).some((g) => g.id === fromGroup);
        return json(res, 403, { error: linked ? 'not_member' : 'group_not_linked' });
      }
    }

    const result = [];
    for (const g of groups) {
      const members = [];
      for (const u of withDates) if (await membership.isMember(g.id, u.id)) members.push(u);
      const list = upcoming(members, today).map(({ id, ...rest }) => ({ ...rest, isMe: id === me }));
      result.push({ title: (await groupTitle(g)) || 'Grupul', list });
    }
    json(res, 200, { groups: result });
  },

  // Save the current user's birth date.
  'PUT /api/birthdate': async (req, res, auth) => {
    const id = auth.data.user.id;
    let body;
    try { body = await readJson(req); } catch { return json(res, 400, { error: 'cerere invalidă' }); }
    const parsed = parseBirthDate(body.birthDate);
    if (!parsed.ok) return json(res, 400, { error: parsed.error });
    const saved = await setUser(id, { birthDate: parsed.value });
    json(res, 200, { birthDate: saved.birthDate });
  },
};

// Keep each member's display name current, for the list and the greeting.
async function rememberName(user) {
  const saved = await getUser(user.id);
  const names = { firstName: user.first_name ?? '', lastName: user.last_name ?? '', username: user.username ?? '' };
  if (!saved || saved.firstName !== names.firstName || saved.lastName !== names.lastName || saved.username !== names.username) {
    await setUser(user.id, names);
  }
}

async function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const rel = normalize(urlPath === '/' ? '/index.html' : urlPath).replace(/^(\.\.[/\\])+/, '');
  const filePath = join(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR)) return json(res, 403, { error: 'forbidden' });
  try {
    const data = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    json(res, 404, { error: 'not found' });
  }
}

const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://x').pathname;
    if (path.startsWith('/api/')) {
      const handler = routes[`${req.method} ${path}`];
      if (!handler) return json(res, 404, { error: 'not found' });
      const auth = authenticate(req);
      if (!auth.ok) return json(res, 401, { error: auth.error });
      if (path !== '/api/me') {
        const user = auth.data.user;
        if (!user?.id) return json(res, 400, { error: 'utilizatorul Telegram lipsește' });
        if (!DEV_SKIP && !(await listGroups()).length) return json(res, 403, { error: 'no_group' });
        auth.groups = await visibleGroups(user.id);
        if (!auth.groups.length) return json(res, 403, { error: 'not_member' });
        await rememberName(user);
      }
      return await handler(req, res, auth);
    }
    if (req.method === 'GET' || req.method === 'HEAD') return await serveStatic(req, res);
    json(res, 405, { error: 'method not allowed' });
  } catch (err) {
    console.error(err);
    json(res, 500, { error: 'internal error' });
  }
});

server.listen(Number(PORT), () => {
  console.log(`Mini App server on http://localhost:${PORT}`);
  if (NO_BOT) return console.log('NO_BOT=1: bot and birthday greetings not started');
  if (!WEBAPP_URL?.startsWith('https://')) {
    console.warn('WEBAPP_URL must be an https:// URL for Telegram to open the app. Bot not started.');
    return;
  }
  startBot(bot, WEBAPP_URL).catch((err) => console.error('Bot failed to start:', err.message));
  startScheduler({ api: bot.api, isMember: membership.isMember, timeZone: TIMEZONE, greetingTime: GREETING_TIME });
  console.log(`Birthday greetings: every day at ${GREETING_TIME} (${TIMEZONE})`);
});
