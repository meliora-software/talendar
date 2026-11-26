import { listGroups } from './store.js';

const ACTIVE = new Set(['creator', 'administrator', 'member']);
const MEMBER_TTL_MS = 10 * 60_000;   // remember "is a member" for 10 minutes
const REFUSED_TTL_MS = 30_000;       // re-check refusals quickly, so fixes take effect at once

/**
 * Who belongs to which linked group. A person's birthday is only ever shown to,
 * and greeted in, groups they are a member of.
 *
 * Telegram only guarantees getChatMember for other users when the bot is an
 * ADMIN of the group. Without that, some real members can come back as "left".
 */
export function createMembership(api, { skip = false, log = console } = {}) {
  const cache = new Map();

  async function isMember(groupId, userId) {
    if (skip) return true;
    const key = `${groupId}:${userId}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < (hit.ok ? MEMBER_TTL_MS : REFUSED_TTL_MS)) return hit.ok;

    let ok = false;
    let reason = '';
    try {
      const m = await api.getChatMember(Number(groupId), Number(userId));
      ok = ACTIVE.has(m.status) || (m.status === 'restricted' && m.is_member);
      reason = `status=${m.status}${m.status === 'restricted' ? ` is_member=${m.is_member}` : ''}`;
    } catch (err) {
      reason = `Telegram error: ${err.description ?? err.message}`;
    }
    if (!ok && log.debug) log.debug(`User ${userId} not in group ${groupId} (${reason})`);
    cache.set(key, { ok, at: Date.now() });
    return ok;
  }

  /** Linked groups this user is a member of. */
  async function groupsOf(userId) {
    const groups = await listGroups();
    const mine = [];
    for (const g of groups) if (await isMember(g.id, userId)) mine.push(g);
    if (!mine.length && groups.length) {
      log.warn(`User ${userId} is not a member of any linked group. If they are, make the bot an admin of their group.`);
    }
    return mine;
  }

  return { isMember, groupsOf, clear: () => cache.clear() };
}
