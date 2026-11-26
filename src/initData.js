import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Validate Telegram.WebApp.initData as described in
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 *
 * @param {string} initData  raw query string from Telegram.WebApp.initData
 * @param {string} botToken  your bot token
 * @param {{ maxAgeSeconds?: number, now?: number }} [opts]
 * @returns {{ ok: true, data: Record<string, any> } | { ok: false, error: string }}
 */
export function validateInitData(initData, botToken, opts = {}) {
  const { maxAgeSeconds = 86400, now = Math.floor(Date.now() / 1000) } = opts;
  if (!initData || typeof initData !== 'string') return { ok: false, error: 'missing initData' };

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/.test(hash)) return { ok: false, error: 'missing or malformed hash' };
  params.delete('hash');

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secretKey).update(dataCheckString).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) return { ok: false, error: 'bad signature' };

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate)) return { ok: false, error: 'missing auth_date' };
  if (maxAgeSeconds > 0 && now - authDate > maxAgeSeconds) return { ok: false, error: 'initData expired' };

  const data = {};
  for (const [k, v] of params.entries()) {
    if (['user', 'receiver', 'chat'].includes(k)) {
      try { data[k] = JSON.parse(v); } catch { return { ok: false, error: `invalid ${k} JSON` }; }
    } else {
      data[k] = v;
    }
  }
  return { ok: true, data };
}

/** Build a signed initData string. Only for tests and local dev. */
export function signInitData(fields, botToken) {
  const params = new URLSearchParams(
    Object.entries(fields).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)])
  );
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  params.set('hash', createHmac('sha256', secretKey).update(dataCheckString).digest('hex'));
  return params.toString();
}
