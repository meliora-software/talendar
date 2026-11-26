// Pure helpers for birthday math. Dates are plain calendar dates: { y, m, d } with m 1-based.

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const DAY_MS = 86_400_000;

/** Current calendar date and time in a time zone, e.g. Europe/Bucharest. */
export function zonedNow(timeZone, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date).map((p) => [p.type, p.value])
  );
  return {
    y: Number(parts.year), m: Number(parts.month), d: Number(parts.day),
    time: `${parts.hour}:${parts.minute}`,
    iso: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/** The day a birthday is celebrated in year y. 29 Feb moves to 28 Feb in non-leap years. */
function celebrationDay(birthIso, y) {
  const [, m, d] = birthIso.split('-').map(Number);
  return m === 2 && d === 29 && !isLeap(y) ? { m: 2, d: 28 } : { m, d };
}

export function celebratesOn(birthIso, today) {
  const c = celebrationDay(birthIso, today.y);
  return c.m === today.m && c.d === today.d;
}

export function daysUntil(birthIso, today) {
  const t = Date.UTC(today.y, today.m - 1, today.d);
  let c = celebrationDay(birthIso, today.y);
  let next = Date.UTC(today.y, c.m - 1, c.d);
  if (next < t) {
    c = celebrationDay(birthIso, today.y + 1);
    next = Date.UTC(today.y + 1, c.m - 1, c.d);
  }
  return Math.round((next - t) / DAY_MS);
}

const MONTHS_RO = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie',
  'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];

/** "12 martie" — day and month only, never the year (keeps ages private). */
export function dayMonthRo(birthIso) {
  const [, m, d] = birthIso.split('-').map(Number);
  return `${d} ${MONTHS_RO[m - 1]}`;
}

export function displayName(u) {
  return [u.firstName, u.lastName].filter(Boolean).join(' ') || (u.username ? `@${u.username}` : 'Membru');
}

/** Upcoming birthdays, soonest first. Only day and month are exposed, never the year. */
export function upcoming(users, today) {
  return users
    .filter((u) => u.birthDate)
    .map((u) => {
      const [, month, day] = u.birthDate.split('-').map(Number);
      return { id: u.id, name: displayName(u), day, month, daysUntil: daysUntil(u.birthDate, today) };
    })
    .sort((a, b) => a.daysUntil - b.daysUntil || a.name.localeCompare(b.name, 'ro'));
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Greetings rotate day by day so the group doesn't see the same text every time.
// {name} is replaced with the tagged name(s). Wording avoids gendered forms
// ("dragă" works for everyone), so it fits any member.
const GREETINGS_ONE = [
  '🎉 Bună dimineața! Azi avem un motiv de bucurie: {name} își serbează ziua de naștere! 🎂\n\n' +
    'La mulți ani, dragă {name}! Să ai un an plin de zâmbete, sănătate și pace, și Domnul să te binecuvânteze în tot ce faci! 💐',
  '🥳 {name}, azi e ziua ta! 🎂\n\n' +
    'Ne bucurăm tare mult că ești parte din familia noastră. Îți dorim o zi frumoasă, un an plin de binecuvântări și multă bucurie în suflet. La mulți ani! 💛',
  '☀️ Începem ziua cu o veste bună: azi {name} își serbează ziua! 🎈\n\n' +
    '„Domnul să te binecuvânteze și să te păzească!” (Numeri 6:24)\n' +
    'Toată familia bisericii îți trimite gânduri bune și o îmbrățișare caldă. La mulți ani! 🤗',
  '🎂 La mulți ani cu sănătate, dragă {name}! 🎉\n\n' +
    'Fie ca anul care vine să-ți aducă liniște, oameni dragi alături și multe motive de mulțumire. Te îmbrățișăm cu drag! ❤️',
];
const GREETINGS_MANY = [
  '🎉 Bună dimineața! Azi avem bucurie dublă: {name} își serbează ziua de naștere! 🎂\n\n' +
    'La mulți ani, dragilor! Să aveți un an plin de zâmbete, sănătate și pace, și Domnul să vă binecuvânteze în tot ce faceți! 💐',
  '🥳 {name}, azi e ziua voastră! 🎂\n\n' +
    'Ne bucurăm tare mult că sunteți parte din familia noastră. Vă dorim o zi frumoasă, un an plin de binecuvântări și multă bucurie în suflet. La mulți ani! 💛',
  '☀️ Începem ziua cu o veste bună: azi {name} își serbează ziua! 🎈\n\n' +
    '„Domnul să vă binecuvânteze și să vă păzească!” (Numeri 6:24)\n' +
    'Toată familia bisericii vă trimite gânduri bune și o îmbrățișare caldă. La mulți ani! 🤗',
  '🎂 La mulți ani cu sănătate, {name}! 🎉\n\n' +
    'Fie ca anul care vine să vă aducă liniște, oameni dragi alături și multe motive de mulțumire. Vă îmbrățișăm cu drag! ❤️',
];

/** Same pick for the whole day (so a retry never changes the text), different on other days. */
function pickFor(dateIso, list) {
  const n = [...dateIso].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return list[n % list.length];
}

/** Telegram HTML greeting that tags (and notifies) each person. */
export function greetingMessage(people, dateIso = new Date().toISOString().slice(0, 10)) {
  // First name only sounds warmer; the tag still points to the right person.
  const tag = (u) => `<a href="tg://user?id=${u.id}">${escapeHtml(u.firstName || displayName(u))}</a>`;
  const tags = people.map(tag);
  const names = tags.length === 1 ? tags[0] : `${tags.slice(0, -1).join(', ')} și ${tags.at(-1)}`;
  let text = pickFor(dateIso, people.length === 1 ? GREETINGS_ONE : GREETINGS_MANY);
  if (people.length > 2) text = text.replace('bucurie dublă', 'bucurie mare');
  return text.replaceAll('{name}', names);
}
