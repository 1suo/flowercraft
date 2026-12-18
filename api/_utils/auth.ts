import crypto from 'node:crypto';

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  photo_url?: string;
}

export function verifyTelegramInitData(initData: string): TelegramUser | null {
  const urlParams = new URLSearchParams(initData);
  const hash = urlParams.get('hash');
  const authDateRaw = urlParams.get('auth_date');
  const botToken = process.env.BOT_TOKEN || '';

  if (!hash || !authDateRaw || !botToken) return null;

  const authDate = Number(authDateRaw);
  const now = Math.floor(Date.now() / 1000);
  const maxAgeSeconds = 24 * 60 * 60;
  if (!Number.isFinite(authDate) || authDate <= 0 || authDate > now + 60 || now - authDate > maxAgeSeconds) {
    return null;
  }

  urlParams.delete('hash');

  const params = Array.from(urlParams.entries())
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');

  const secretKey = crypto
    .createHmac('sha256', 'WebAppData')
    .update(botToken)
    .digest();

  const calculatedHash = crypto
    .createHmac('sha256', secretKey)
    .update(params)
    .digest('hex');

  const expected = Buffer.from(hash, 'hex');
  const actual = Buffer.from(calculatedHash, 'hex');
  if (expected.length !== actual.length) return null;
  if (typeof crypto.timingSafeEqual === 'function') {
    if (!crypto.timingSafeEqual(expected, actual)) return null;
  } else {
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected[i] ^ actual[i];
    if (diff !== 0) return null;
  }

  const userJson = urlParams.get('user');
  if (!userJson) return null;

  try {
    return JSON.parse(userJson) as TelegramUser;
  } catch (e) {
    return null;
  }
}
