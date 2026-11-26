import { getSetting } from './store.js';

const ACTIVE = new Set(['creator', 'administrator', 'member']);
const TTL_MS = 10 * 60_000;

/**
 * Only members of the linked church group may use the app and get greeted.
 * Results are cached for 10 minutes to avoid hitting Telegram on every request.
 */
export function createMembership(api, { skip = false } = {}) {
  const cache = new Map();

  async function isMember(userId) {
    if (skip) return true;
    const groupId = await getSetting('groupChatId');
    if (!groupId) return false;
    const key = `${groupId}:${userId}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.ok;
    let ok = false;
    try {
      const m = await api.getChatMember(groupId, Number(userId));
      ok = ACTIVE.has(m.status) || (m.status === 'restricted' && m.is_member);
    } catch {
      ok = false; // user never joined, or bot was removed from the group
    }
    cache.set(key, { ok, at: Date.now() });
    return ok;
  }

  return { isMember, clear: () => cache.clear() };
}
