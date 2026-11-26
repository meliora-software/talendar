import { zonedNow, celebratesOn, greetingMessage } from './birthdays.js';
import { listUsers, getSetting, setSetting } from './store.js';

const LATEST_SEND = '22:00'; // if the server was down all day, don't greet late at night

/** Send today's greeting if it's past the greeting time and it hasn't been sent today. */
export function shouldSend(now, greetingTime, lastSentIso) {
  return now.iso !== lastSentIso && now.time >= greetingTime && now.time < LATEST_SEND;
}

/**
 * Checks once a minute. The "already sent today" date is saved to disk,
 * so restarts never send twice, and a server that starts after 08:00 still catches up.
 */
export function startScheduler({ api, isMember, timeZone, greetingTime, log = console }) {
  let running = false;

  async function tick() {
    if (running) return;
    running = true;
    try {
      const groupId = await getSetting('groupChatId');
      if (!groupId) return;
      const now = zonedNow(timeZone);
      if (!shouldSend(now, greetingTime, await getSetting('lastGreetingDate'))) return;

      const people = [];
      for (const u of await listUsers()) {
        if (u.birthDate && celebratesOn(u.birthDate, now) && (await isMember(u.id))) people.push(u);
      }
      if (people.length) {
        await api.sendMessage(groupId, greetingMessage(people, now.iso), { parse_mode: 'HTML' });
        log.log(`Sent birthday greeting for ${people.length} member(s)`);
      }
      await setSetting('lastGreetingDate', now.iso);
    } catch (err) {
      log.error('Birthday check failed (will retry next minute):', err.message);
    } finally {
      running = false;
    }
  }

  tick();
  return setInterval(tick, 60_000);
}
