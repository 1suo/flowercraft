import { TelegramUser } from './auth.js';
import { canonicalTonAddress } from '../../src/contracts/tonAddress.js';
import { normalizeUserSnapshot, parseReferralCode } from '../../src/contracts/userState.js';

export type UserRecord = {
  id: string;
  telegramId: number;
  name: string;
  username: string;
  photoUrl: string | null;
  walletAddress: string | null;
  stateRevision: number;
  amber: number;
  purchasedStone: number;
  mintedLineages: number;
  invitedBy: string | null;
  invitedCount: number;
  createdAt: number;
  updatedAt: number;
};

export function normalizeUsername(username?: string) {
  return String(username || '').replace(/^@/, '').trim().toLowerCase().slice(0, 64);
}

export function normalizePhotoUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function createUserRecord(user: TelegramUser, now = Date.now()): UserRecord {
  const username = normalizeUsername(user.username);
  const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ');
  return {
    id: String(user.id),
    telegramId: user.id,
    name: String(username || fullName || 'Royal Gardener').slice(0, 64),
    username,
    photoUrl: normalizePhotoUrl(user.photo_url),
    walletAddress: null,
    stateRevision: 1,
    amber: 0,
    purchasedStone: 0,
    mintedLineages: 0,
    invitedBy: null,
    invitedCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function rollUserRecord(source: Record<string, any> = {}, now = Date.now()): UserRecord {
  const telegramId = Number(source.telegramId ?? source.id) || 1;
  let walletAddress: string | null = null;
  if (source.walletAddress) {
    try {
      walletAddress = canonicalTonAddress(String(source.walletAddress));
    } catch {
      walletAddress = null;
    }
  }
  return {
    id: String(source.id ?? telegramId),
    telegramId,
    name: String(source.name || 'Royal Gardener').slice(0, 64),
    username: normalizeUsername(source.username),
    photoUrl: normalizePhotoUrl(source.photoUrl),
    walletAddress,
    stateRevision: Math.max(0, Math.floor(Number(source.stateRevision) || 0)),
    amber: Math.max(0, Math.floor(Number(source.amber ?? source.pollen) || 0)),
    purchasedStone: Math.max(0, Math.floor(Number(source.purchasedStone) || 0)),
    mintedLineages: Math.max(0, Math.floor(Number(source.mintedLineages) || 0)),
    invitedBy: parseReferralCode(source.invitedBy),
    invitedCount: Math.max(0, Math.floor(Number(source.invitedCount) || 0)),
    createdAt: Math.max(1, Math.floor(Number(source.createdAt) || now)),
    updatedAt: Math.max(1, Math.floor(Number(source.updatedAt) || now)),
  };
}

export function bumpUserRevision(user: UserRecord, now = Date.now()) {
  user.stateRevision = Math.max(0, Math.floor(Number(user.stateRevision) || 0)) + 1;
  user.updatedAt = now;
  return user;
}

export function hasVisibleUserChange(previous: Record<string, any>, next: UserRecord, _now = Date.now()) {
  const prev = rollUserRecord(previous, _now);
  return prev.name !== next.name
    || prev.username !== next.username
    || prev.photoUrl !== next.photoUrl
    || prev.walletAddress !== next.walletAddress
    || prev.amber !== next.amber
    || prev.purchasedStone !== next.purchasedStone
    || prev.mintedLineages !== next.mintedLineages
    || prev.invitedBy !== next.invitedBy
    || prev.invitedCount !== next.invitedCount;
}

export function userSnapshot(record: Record<string, any>, now = Date.now()) {
  return normalizeUserSnapshot({
    ...rollUserRecord(record, now),
    updatedAt: record?.updatedAt || now,
  });
}
