import { canonicalTonAddress } from './tonAddress.js';

const USER_KEYS = Object.freeze([
  'id',
  'telegramId',
  'name',
  'username',
  'photoUrl',
  'walletAddress',
  'stateRevision',
  'amber',
  'purchasedStone',
  'mintedLineages',
  'updatedAt',
]);

function nonNegativeInt(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : fallback;
}

export function normalizeUserSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('User snapshot must be an object.');
  }

  const id = String(raw.id ?? raw.telegramId ?? '').trim();
  const telegramId = Number(raw.telegramId ?? raw.id);
  if (!id || !Number.isSafeInteger(telegramId) || telegramId <= 0) {
    throw new Error('User snapshot is missing a valid Telegram identity.');
  }

  let walletAddress = null;
  if (raw.walletAddress) {
    try {
      walletAddress = canonicalTonAddress(String(raw.walletAddress));
    } catch {
      walletAddress = null;
    }
  }

  let photoUrl = null;
  if (typeof raw.photoUrl === 'string' && raw.photoUrl.startsWith('https://') && raw.photoUrl.length <= 2048) {
    photoUrl = raw.photoUrl;
  }

  return {
    id,
    telegramId,
    name: String(raw.name || 'Royal Gardener').slice(0, 64),
    username: String(raw.username || '').replace(/^@/, '').trim().toLowerCase().slice(0, 64),
    photoUrl,
    walletAddress,
    stateRevision: nonNegativeInt(raw.stateRevision, 0),
    amber: nonNegativeInt(raw.amber ?? raw.pollen, 0),
    purchasedStone: nonNegativeInt(raw.purchasedStone, 0),
    mintedLineages: nonNegativeInt(raw.mintedLineages, 0),
    updatedAt: nonNegativeInt(raw.updatedAt, Date.now()),
  };
}

export function isValidUserSnapshot(raw) {
  try {
    const normalized = normalizeUserSnapshot(raw);
    return USER_KEYS.every((k) => Object.prototype.hasOwnProperty.call(normalized, k));
  } catch {
    return false;
  }
}
