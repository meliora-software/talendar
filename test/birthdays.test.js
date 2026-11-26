import { test } from 'node:test';
import assert from 'node:assert/strict';
import { celebratesOn, daysUntil, upcoming, greetingMessage, zonedNow } from '../src/birthdays.js';
import { shouldSend } from '../src/scheduler.js';

const day = (y, m, d) => ({ y, m, d });

test('celebrates on the matching day and month, any year', () => {
  assert.equal(celebratesOn('1994-03-12', day(2026, 3, 12)), true);
  assert.equal(celebratesOn('1994-03-12', day(2026, 3, 13)), false);
});

test('29 February is celebrated on 28 February in non-leap years', () => {
  assert.equal(celebratesOn('2000-02-29', day(2027, 2, 28)), true);
  assert.equal(celebratesOn('2000-02-29', day(2028, 2, 28)), false);
  assert.equal(celebratesOn('2000-02-29', day(2028, 2, 29)), true);
});

test('daysUntil counts to this year or wraps to next year', () => {
  assert.equal(daysUntil('1994-11-26', day(2026, 11, 26)), 0);
  assert.equal(daysUntil('1994-11-27', day(2026, 11, 26)), 1);
  assert.equal(daysUntil('1994-11-25', day(2026, 11, 26)), 364);
  assert.equal(daysUntil('1990-01-01', day(2026, 12, 31)), 1);
});

test('upcoming is sorted soonest first and hides the year', () => {
  const list = upcoming(
    [
      { id: '1', firstName: 'Ion', birthDate: '1980-12-25' },
      { id: '2', firstName: 'Maria', lastName: 'Pop', birthDate: '1990-11-28' },
      { id: '3', firstName: 'Fără dată' },
    ],
    day(2026, 11, 26)
  );
  assert.deepEqual(list, [
    { id: '2', name: 'Maria Pop', day: 28, month: 11, daysUntil: 2 },
    { id: '1', name: 'Ion', day: 25, month: 12, daysUntil: 29 },
  ]);
});

test('greeting tags each person by first name and escapes names', () => {
  const one = greetingMessage([{ id: '5', firstName: 'Ana', lastName: 'Pop' }], '2026-11-26');
  assert.match(one, /<a href="tg:\/\/user\?id=5">Ana<\/a>/);
  assert.doesNotMatch(one, /\{name\}|Pop/);
  const many = greetingMessage([{ id: '1', firstName: 'A' }, { id: '2', firstName: 'B' }, { id: '3', firstName: '<C>' }], '2026-11-26');
  assert.match(many, />A<\/a>, <a[^>]*>B<\/a> și <a[^>]*>&lt;C&gt;<\/a>/);
  assert.doesNotMatch(many, /bucurie dublă/);
});

test('greeting text is stable for a day and varies across days', () => {
  const p = [{ id: '5', firstName: 'Ana' }];
  assert.equal(greetingMessage(p, '2026-03-01'), greetingMessage(p, '2026-03-01'));
  const texts = new Set(Array.from({ length: 30 }, (_, i) => greetingMessage(p, `2026-04-${String(i + 1).padStart(2, '0')}`)));
  assert.ok(texts.size >= 3, `only ${texts.size} different greetings in a month`);
});

test('single greetings speak to one person, group greetings to several', () => {
  for (let d = 1; d <= 28; d++) {
    const iso = `2026-02-${String(d).padStart(2, '0')}`;
    assert.doesNotMatch(greetingMessage([{ id: '1', firstName: 'A' }], iso), /(?<!\p{L})(vă|voastră|sunteți|dragilor)(?!\p{L})/u);
    assert.doesNotMatch(greetingMessage([{ id: '1', firstName: 'A' }, { id: '2', firstName: 'B' }], iso), /(?<!\p{L})(te|ta|ești|ai)(?!\p{L})/u);
  }
});

test('sends once a day, from the greeting time until 22:00', () => {
  const now = (time, iso = '2026-11-26') => ({ iso, time });
  assert.equal(shouldSend(now('07:59'), '08:00', null), false);
  assert.equal(shouldSend(now('08:00'), '08:00', null), true);
  assert.equal(shouldSend(now('13:30'), '08:00', '2026-11-25'), true); // server started late: catch up
  assert.equal(shouldSend(now('08:01'), '08:00', '2026-11-26'), false); // already sent today
  assert.equal(shouldSend(now('22:00'), '08:00', null), false);
});

test('zonedNow uses Romania time, not server time', () => {
  // 22:30 UTC on 31 Dec is already 00:30 on 1 Jan in Bucharest (UTC+2 in winter).
  const n = zonedNow('Europe/Bucharest', new Date(Date.UTC(2026, 11, 31, 22, 30)));
  assert.deepEqual(n, { y: 2027, m: 1, d: 1, time: '00:30', iso: '2027-01-01' });
});
