import { getSetting } from './store.js';

const ACTIVE = new Set(['creator', 'administrator', 'member']);
const MEMBER_TTL_MS = 10 * 60_000;   // remember "is a member" for 10 minutes
const REFUSED_TTL_MS = 30_000;       // re-check refusals quickly, so fixes take effect at once

/**
 * Only members of the linked church group may use the app and get greeted.
 *
 * Telegram only guarantees getChatMember for other users when the bot is an
 * ADMIN of the group. Without that, some real members can come back as "left"
 * or cause an error, so make the bot an admin of the church group.
 */
export function createMembership(api, { skip = false, log = console } = {}) {
  const cache = new Map();

  async function isMember(userId) {
    if (skip) return true;
    const groupId = await getSetting('groupChatId');
    if (!groupId) return false;
    const key = `${groupId}:${userId}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < (hit.ok ? MEMBER_TTL_MS : REFUSED_TTL_MS)) return hit.ok;

    let ok = false;
    let reason = '';
    try {
      const m = await api.getChatMember(groupId, Number(userId));
      ok = ACTIVE.has(m.status) || (m.status === 'restricted' && m.is_member);
      reason = `status=${m.status}${m.status === 'restricted' ? ` is_member=${m.is_member}` : ''}`;
    } catch (err) {
      reason = `Telegram error: ${err.description ?? err.message}`;
    }
    if (!ok) {
      log.warn(`Refused user ${userId} for group ${groupId} (${reason}). If this person IS in the group, make the bot an admin there.`);
    }
    cache.set(key, { ok, at: Date.now() });
    return ok;
  }

  return { isMember, clear: () => cache.clear() };
}
