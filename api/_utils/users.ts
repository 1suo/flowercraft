import crypto from 'node:crypto';
import type admin from 'firebase-admin';
import { TelegramUser } from './auth.js';
import { ECONOMY, TASKS, leagueForPoints, nextUtcDay, resourceLimits, utcDayKey } from './economy.js';

export type UserRecord = Record<string, any>;

export function newReferralCode() {
  return crypto.randomBytes(6).toString('base64url').toUpperCase();
}

export function normalizeUsername(username?: string) {
  return String(username || '').replace(/^@/, '').trim().toLowerCase();
}

export function createUserRecord(user: TelegramUser, now = Date.now()): UserRecord {
  const username = normalizeUsername(user.username);
  return {
    id: String(user.id),
    telegramId: user.id,
    name: String(user.username || [user.first_name, user.last_name].filter(Boolean).join(' ') || 'Anonymous').slice(0, 64),
    username,
    premium: { active: false, source: null, grantedAt: null },
    vipInviter: false,
    coins: 0,
    points: 0,
    pointCoinRemainder: 0,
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
    createdAt: now,
    lastSync: now,
  };
}

export function rollUserRecord(source: UserRecord, now = Date.now()) {
  const user = { ...source };
  const premium = Boolean(user.premium?.active);
  const growth = { windowStartedAt: Number(user.growth?.windowStartedAt) || now, usedCells: Math.max(0, Number(user.growth?.usedCells) || 0), reservedCells: Math.max(0, Number(user.growth?.reservedCells) || 0) };
  if (now - growth.windowStartedAt >= ECONOMY.growthWindowMs) {
    growth.windowStartedAt = now;
    growth.usedCells = 0;
    growth.reservedCells = 0;
  }
  const day = utcDayKey(now);
  const seeds = user.seeds?.day === day
    ? { day, used: Math.max(0, Number(user.seeds?.used) || 0) }
    : { day, used: 0 };
  user.growth = growth;
  user.seeds = seeds;
  user.lastSync = now;
  user.premium = user.premium || { active: false, source: null, grantedAt: null };
  user.coins = Math.max(0, Math.floor(Number(user.coins) || 0));
  user.points = Math.max(0, Math.floor(Number(user.points) || 0));
  user.pointCoinRemainder = Math.max(0, Math.floor(Number(user.pointCoinRemainder) || 0));
  user.taskProgress = { maxAge: 0, maxCells: 0, mintedLineages: 0, acceptedGenerations: 0, ...(user.taskProgress || {}) };
  user.taskIndex = Math.max(0, Math.floor(Number(user.taskIndex) || 0));
  user.unreadNotifications = Math.max(0, Math.floor(Number(user.unreadNotifications) || 0));
  user.acceptedGenerations = Math.max(0, Math.floor(Number(user.acceptedGenerations) || 0));
  user.mintedLineages = Math.max(0, Math.floor(Number(user.mintedLineages) || 0));
  user.vipInviter = Boolean(user.vipInviter);
  const limits = resourceLimits(premium);
  growth.usedCells = Math.min(growth.usedCells, limits.growthCells);
  growth.reservedCells = Math.min(growth.reservedCells, Math.max(0, limits.growthCells - growth.usedCells));
  seeds.used = Math.min(seeds.used, limits.seeds);
  return user;
}

export function spendCoins(user: UserRecord, amount: number) {
  const coins = Math.max(0, Math.floor(amount));
  if (user.coins < coins) return false;
  user.coins -= coins;
  const total = (user.pointCoinRemainder || 0) + coins;
  user.points += Math.floor(total / ECONOMY.pointsCoinsPerPoint);
  user.pointCoinRemainder = total % ECONOMY.pointsCoinsPerPoint;
  return true;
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
  const premium = Boolean(rolled.premium?.active);
  const limits = resourceLimits(premium);
  const league = leagueForPoints(rolled.points);
  return {
    id: rolled.id,
    name: rolled.name,
    username: rolled.username || null,
    premium: rolled.premium,
    coins: rolled.coins,
    points: rolled.points,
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
      premiumTarget: ECONOMY.premiumReferralCount,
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

export function notificationWrite(
  tx: admin.firestore.Transaction,
  db: admin.firestore.Firestore,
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
