import crypto from 'node:crypto';
import { TelegramUser } from './auth.js';
import { ECONOMY, TASKS, leagueForPollen, nextUtcDay, resourceLimits, utcDayKey } from './economy.js';
import { Database, Transaction } from './database.js';
import { canonicalTonAddress } from '../../src/contracts/tonAddress.js';

export type UserRecord = Record<string, any>;

export function newReferralCode() {
  return crypto.randomBytes(6).toString('base64url').toUpperCase();
}

export function normalizeUsername(username?: string) {
  return String(username || '').replace(/^@/, '').trim().toLowerCase();
}

export function normalizePhotoUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function boundedString(value: unknown, maxLength: number, fallback = '') {
  if (typeof value === 'string') return value.slice(0, maxLength);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value).slice(0, maxLength);
  return fallback;
}

function nullableString(value: unknown, maxLength: number) {
  const normalized = boundedString(value, maxLength).trim();
  return normalized || null;
}

function nonNegativeInteger(value: unknown, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value === 'string' && value.length > 32) return 0;
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(0, Math.floor(number))) : 0;
}

function timestamp(value: unknown, fallback: number) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
}

export function createUserRecord(user: TelegramUser, now = Date.now()): UserRecord {
  const username = normalizeUsername(user.username);
  return {
    id: String(user.id),
    telegramId: user.id,
    name: String(user.username || [user.first_name, user.last_name].filter(Boolean).join(' ') || 'Anonymous').slice(0, 64),
    username,
    photoUrl: normalizePhotoUrl(user.photo_url),
    license: { active: false, source: null, grantedAt: null },
    vipInviter: false,
    stateRevision: 0,
    coins: 0,
    pollen: 0,
    growth: { windowStartedAt: now, usedCells: 0, reservedCells: 0 },
    seeds: { day: utcDayKey(now), used: 0 },
    dailyBonusDay: null,
    referralCode: newReferralCode(),
    referredBy: null,
    referralRewarded: false,
    referralCount: 0,
    qualifiedReferralCount: 0,
    acceptedGenerations: 0,
    mintedLineages: 0,
    taskIndex: 0,
    taskProgress: { maxAge: 0, maxCells: 0, mintedLineages: 0, acceptedGenerations: 0 },
    unreadNotifications: 0,
    walletAddress: null,
    gardenSpotCount: 1,
    createdAt: now,
    lastSync: now,
  };
}

export function rollUserRecord(source: UserRecord, now = Date.now()) {
  const currentLicense = source.license || {};
  const legacyPremium = source.premium || {};
  const license = Boolean(currentLicense.active || legacyPremium.active);
  const licenseSource = currentLicense.active ? currentLicense : legacyPremium.active ? legacyPremium : currentLicense;
  const growth = {
    windowStartedAt: timestamp(source.growth?.windowStartedAt, now),
    usedCells: nonNegativeInteger(source.growth?.usedCells),
    reservedCells: nonNegativeInteger(source.growth?.reservedCells),
  };
  if (now - growth.windowStartedAt >= ECONOMY.growthWindowMs) {
    growth.windowStartedAt = now;
    growth.usedCells = 0;
    growth.reservedCells = 0;
  }
  const day = utcDayKey(now);
  const seeds = source.seeds?.day === day
    ? { day, used: nonNegativeInteger(source.seeds?.used) }
    : { day, used: 0 };
  const user = {
    id: boundedString(source.id, 32),
    telegramId: nonNegativeInteger(source.telegramId),
    name: boundedString(source.name, 64, 'Anonymous') || 'Anonymous',
    username: normalizeUsername(boundedString(source.username, 64)),
    photoUrl: normalizePhotoUrl(source.photoUrl),
    license: {
      active: license,
      source: nullableString(licenseSource.source, 32),
      grantedAt: licenseSource.grantedAt == null ? null : timestamp(licenseSource.grantedAt, now),
    },
    vipInviter: Boolean(source.vipInviter),
    stateRevision: nonNegativeInteger(source.stateRevision),
    coins: nonNegativeInteger(source.coins),
    pollen: Math.min(Number.MAX_SAFE_INTEGER, nonNegativeInteger(source.pollen) + nonNegativeInteger(source.points)),
    growth,
    seeds,
    dailyBonusDay: nullableString(source.dailyBonusDay, 10),
    referralCode: boundedString(source.referralCode, 32).trim().toUpperCase() || newReferralCode(),
    referredBy: nullableString(source.referredBy, 32),
    referralRewarded: Boolean(source.referralRewarded),
    referralCount: nonNegativeInteger(source.referralCount),
    qualifiedReferralCount: nonNegativeInteger(source.qualifiedReferralCount),
    acceptedGenerations: nonNegativeInteger(source.acceptedGenerations),
    mintedLineages: nonNegativeInteger(source.mintedLineages),
    taskIndex: nonNegativeInteger(source.taskIndex, TASKS.length),
    taskProgress: {
      maxAge: nonNegativeInteger(source.taskProgress?.maxAge),
      maxCells: nonNegativeInteger(source.taskProgress?.maxCells),
      mintedLineages: nonNegativeInteger(source.taskProgress?.mintedLineages),
      acceptedGenerations: nonNegativeInteger(source.taskProgress?.acceptedGenerations),
    },
    unreadNotifications: nonNegativeInteger(source.unreadNotifications),
    walletAddress: canonicalTonAddress(source.walletAddress) || null,
    // Accounts created before Garden spots were normalized receive one recovery spot.
    gardenSpotCount: source.gardenSpotCount === undefined ? 2 : Math.max(1, nonNegativeInteger(source.gardenSpotCount, 1_000)),
    createdAt: timestamp(source.createdAt, now),
    lastSync: now,
  };
  const limits = resourceLimits(license);
  growth.usedCells = Math.min(growth.usedCells, limits.growthCells);
  growth.reservedCells = Math.min(growth.reservedCells, Math.max(0, limits.growthCells - growth.usedCells));
  seeds.used = Math.min(seeds.used, limits.seeds);
  return user;
}

export function spendCoins(user: UserRecord, amount: number) {
  const coins = Math.max(0, Math.floor(amount));
  if (user.coins < coins) return false;
  user.coins -= coins;
  return true;
}

export function bumpUserRevision(user: UserRecord) {
  user.stateRevision = nonNegativeInteger(user.stateRevision) + 1;
  return user.stateRevision;
}

export function taskSnapshot(user: UserRecord) {
  const task = TASKS[user.taskIndex] || null;
  if (!task) return { complete: true, index: TASKS.length, current: null, upcoming: [] };
  const progress = Math.max(0, Number(user.taskProgress?.[task.metric]) || 0);
  return {
    complete: false,
    index: user.taskIndex,
    current: { ...task, progress, claimable: progress >= task.target },
    upcoming: TASKS.slice(user.taskIndex + 1).map(({ id, title }) => ({ id, title })),
  };
}

export function userSnapshot(user: UserRecord, now = Date.now()) {
  const rolled = rollUserRecord(user, now);
  const license = Boolean(rolled.license?.active);
  const limits = resourceLimits(license);
  const league = leagueForPollen(rolled.pollen);
  return {
    id: rolled.id,
    name: rolled.name,
    username: rolled.username || null,
    photoUrl: rolled.photoUrl,
    stateRevision: rolled.stateRevision,
    license: rolled.license,
    coins: rolled.coins,
    pollen: rolled.pollen,
    growth: {
      limit: limits.growthCells,
      used: rolled.growth.usedCells,
      reserved: rolled.growth.reservedCells,
      remaining: Math.max(0, limits.growthCells - rolled.growth.usedCells - rolled.growth.reservedCells),
      resetsAt: rolled.growth.windowStartedAt + ECONOMY.growthWindowMs,
      refillCost: Math.ceil(Math.max(0, limits.growthCells - rolled.growth.usedCells) / ECONOMY.refillCellsPerCoin),
    },
    seeds: {
      limit: limits.seeds,
      used: rolled.seeds.used,
      remaining: Math.max(0, limits.seeds - rolled.seeds.used),
      resetsAt: nextUtcDay(now),
    },
    dailyBonus: { claimable: rolled.dailyBonusDay !== utcDayKey(now), coins: ECONOMY.dailyCoins },
    referral: {
      code: rolled.referralCode,
      count: rolled.referralCount || 0,
      qualifiedCount: rolled.qualifiedReferralCount || 0,
      licenseTarget: ECONOMY.licenseReferralCount,
      referredBy: rolled.referredBy || null,
      vip: rolled.vipInviter,
    },
    acceptedGenerations: rolled.acceptedGenerations,
    mintedLineages: rolled.mintedLineages,
    walletAddress: rolled.walletAddress || null,
    unreadNotifications: rolled.unreadNotifications,
    league,
    task: taskSnapshot(rolled),
  };
}

export function sameUserSnapshotContent(left: Record<string, any>, right: Record<string, any>) {
  const { stateRevision: _leftRevision, ...leftContent } = left;
  const { stateRevision: _rightRevision, ...rightContent } = right;
  return JSON.stringify(leftContent) === JSON.stringify(rightContent);
}

export function hasVisibleUserChange(source: UserRecord, next: UserRecord, now = Date.now()) {
  const previousSyncAt = Number.isFinite(Number(source?.lastSync)) ? Number(source.lastSync) : now;
  return !sameUserSnapshotContent(userSnapshot(source, previousSyncAt), userSnapshot(next, now));
}

export function notificationWrite(
  tx: Transaction,
  db: Database,
  userId: string,
  notificationId: string,
  payload: { type: string; title: string; message: string },
  now = Date.now(),
) {
  tx.set(db.collection('users').doc(userId).collection('notifications').doc(notificationId), {
    id: notificationId,
    ...payload,
    read: false,
    createdAt: now,
  });
}
