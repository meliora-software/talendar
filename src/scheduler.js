import { zonedNow, celebratesOn, greetingMessage } from './birthdays.js';
import { listUsers, listGroups, setGroup } from './store.js';

const LATEST_SEND = '22:00'; // if the server was down all day, don't greet late at night

/** Send today's greeting if it's past the greeting time and it hasn't been sent today. */
export function shouldSend(now, greetingTime, lastSentIso) {
  return now.iso !== lastSentIso && now.time >= greetingTime && now.time < LATEST_SEND;
}

/** One pass over all linked groups. Exported for tests. */
export async function runGreetings({ api, isMember, now, greetingTime, log = console }) {
  const groups = await listGroups();
  if (!groups.length) return;
  const birthdayPeople = (await listUsers()).filter((u) => u.birthDate && celebratesOn(u.birthDate, now));

  for (const g of groups) {
    if (!shouldSend(now, greetingTime, g.lastGreetingDate)) continue;
    try {
      // Each group greets only its own members.
      const people = [];
      for (const u of birthdayPeople) if (await isMember(g.id, u.id)) people.push(u);
      if (people.length) {
        await api.sendMessage(Number(g.id), greetingMessage(people, now.iso), { parse_mode: 'HTML' });
        log.log(`Sent birthday greeting for ${people.length} member(s) to group ${g.id}`);
      }
      await setGroup(g.id, { lastGreetingDate: now.iso });
    } catch (err) {
      log.error(`Birthday greeting for group ${g.id} failed (will retry next minute):`, err.message);
    }
  }
}

/**
 * Checks once a minute. The "already sent today" date is saved per group,
 * so restarts never send twice, and a server that starts after 08:00 still catches up.
 */
export function startScheduler({ api, isMember, timeZone, greetingTime, log = console }) {
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      await runGreetings({ api, isMember, now: zonedNow(timeZone), greetingTime, log });
    } catch (err) {
      log.error('Birthday check failed (will retry next minute):', err.message);
    } finally {
      running = false;
    }
  }
  tick();
  return setInterval(tick, 60_000);
}
