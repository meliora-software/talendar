/**
 * Validate a birth date string in YYYY-MM-DD form.
 * Must be a real calendar date, not in the future, and not before 1900.
 * @returns {{ ok: true, value: string } | { ok: false, error: string }}
 */
export function parseBirthDate(input, today = new Date()) {
  if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return { ok: false, error: 'data trebuie să fie în formatul AAAA-LL-ZZ' };
  }
  const [y, m, d] = input.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return { ok: false, error: 'data nu există în calendar' };
  }
  if (y < 1900) return { ok: false, error: 'data este prea veche' };
  // Allow "today" in any timezone: compare against tomorrow in UTC.
  const limit = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1);
  if (date.getTime() > limit) return { ok: false, error: 'data este în viitor' };
  return { ok: true, value: input };
}
