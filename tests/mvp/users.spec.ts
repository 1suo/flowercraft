import { describe, expect, it } from 'vitest';
import { Address } from '@ton/core';
import { bumpUserRevision, createUserRecord, hasVisibleUserChange, normalizePhotoUrl, rollUserRecord, sameUserSnapshotContent, spendCoins, taskSnapshot, userSnapshot } from '../../api/_utils/users';
import { isCompleteUserSnapshot } from '../../src/contracts/userState.js';

const telegram = { id: 42, first_name: 'Ada', username: 'ada' };

describe('MVP user state', () => {
  it('creates a server-owned free account with no fabricated balances', () => {
    const user = createUserRecord(telegram, Date.UTC(2026, 0, 1));
    const snapshot = userSnapshot(user, Date.UTC(2026, 0, 1));
    expect(snapshot.coins).toBe(0);
    expect(snapshot.stateRevision).toBe(0);
    expect(snapshot.pollen).toBe(0);
    expect(snapshot).not.toHaveProperty('points');
    expect(snapshot.license.active).toBe(false);
    expect(snapshot.growth.remaining).toBe(2_000);
    expect(snapshot.growth.refillCost).toBe(0);
    expect(snapshot.seeds.remaining).toBe(10);
  });

  it('repairs a legacy record missing its snapshot id from Telegram identity', () => {
    const user = createUserRecord(telegram, 1);
    delete user.id;

    const snapshot = userSnapshot(user, 2);

    expect(snapshot.id).toBe(String(telegram.id));
    expect(isCompleteUserSnapshot(snapshot)).toBe(true);
  });

  it('prices growth refill by consumed cells', () => {
    const user = createUserRecord(telegram, 1);
    user.growth.usedCells = 2_000;
    expect(userSnapshot(user, 2).growth.refillCost).toBe(100);
  });

  it('increments the monotonic snapshot revision for authoritative mutations', () => {
    const user = createUserRecord(telegram, 1);
    expect(bumpUserRevision(user)).toBe(1);
    expect(userSnapshot(user, 2).stateRevision).toBe(1);
    expect(sameUserSnapshotContent(userSnapshot(user, 2), { ...userSnapshot(user, 2), stateRevision: 99 })).toBe(true);
    expect(sameUserSnapshotContent(userSnapshot(user, 2), { ...userSnapshot(user, 2), coins: 1 })).toBe(false);
  });

  it('detects request-time visible changes from the stored sync boundary', () => {
    const start = Date.UTC(2026, 0, 1);
    const source = createUserRecord(telegram, start);
    source.lastSync = start;
    expect(hasVisibleUserChange(source, rollUserRecord(source, start + 1), start + 1)).toBe(false);
    expect(hasVisibleUserChange(source, rollUserRecord(source, start + 4 * 60 * 60 * 1000), start + 4 * 60 * 60 * 1000)).toBe(true);
    expect(hasVisibleUserChange(source, { ...rollUserRecord(source, start + 1), walletAddress: `0:${'0'.repeat(64)}` }, start + 1)).toBe(true);
  });

  it('accepts only bounded HTTPS Telegram profile photos', () => {
    expect(normalizePhotoUrl('https://t.me/i/userpic/320/avatar.jpg')).toBe('https://t.me/i/userpic/320/avatar.jpg');
    expect(normalizePhotoUrl('http://example.com/avatar.jpg')).toBeNull();
    expect(normalizePhotoUrl('not a url')).toBeNull();
  });

  it('normalizes persisted wallet identity to canonical raw TON form', () => {
    const raw = `0:${'0'.repeat(64)}`;
    const friendly = Address.parse(raw).toString();
    const user = createUserRecord(telegram, 1);
    user.walletAddress = friendly;
    expect(rollUserRecord(user, 2).walletAddress).toBe(raw);
    user.walletAddress = 'invalid';
    expect(rollUserRecord(user, 2).walletAddress).toBeNull();
  });

  it('rolls growth and seed windows', () => {
    const start = Date.UTC(2026, 0, 1);
    const user = createUserRecord(telegram, start);
    user.growth.usedCells = 1_900;
    user.seeds.used = 9;
    const rolled = rollUserRecord(user, start + 24 * 60 * 60 * 1000);
    expect(rolled.growth.usedCells).toBe(0);
    expect(rolled.seeds.used).toBe(0);
  });

  it('preserves purchased Garden spots and compensates legacy accounts once', () => {
    const user = createUserRecord(telegram, 1);
    user.gardenSpotCount = 4;
    expect(rollUserRecord(user, 2).gardenSpotCount).toBe(4);
    delete user.gardenSpotCount;
    expect(rollUserRecord(user, 2).gardenSpotCount).toBe(2);
  });

  it('bounds qualified referrals by the persisted referral count', () => {
    const user = createUserRecord(telegram, 1);
    user.referralCount = 2;
    user.qualifiedReferralCount = 7;
    expect(rollUserRecord(user, 2).qualifiedReferralCount).toBe(2);
  });

  it('spends coins without manufacturing leaderboard pollen', () => {
    const user = createUserRecord(telegram, 1);
    user.coins = 100;
    expect(spendCoins(user, 26)).toBe(true);
    expect(user.coins).toBe(74);
    expect(user.pollen).toBe(0);
    expect(user).not.toHaveProperty('points');
    expect(user).not.toHaveProperty('pointCoinRemainder');
  });

  it('migrates legacy points and premium into the current pollen and license contract', () => {
    const legacy: any = createUserRecord(telegram, 1);
    delete legacy.license;
    legacy.premium = { active: true, source: 'legacy-payment', grantedAt: 1 };
    legacy.pollen = 7;
    legacy.points = 11;

    const rolled = rollUserRecord(legacy, 2);

    expect(rolled.pollen).toBe(18);
    expect(rolled.license).toMatchObject({ active: true, source: 'legacy-payment' });
    expect(rolled).not.toHaveProperty('premium');
    expect(rolled).not.toHaveProperty('points');
  });

  it('keeps a legacy active entitlement when an inactive license shell also exists', () => {
    const legacy: any = createUserRecord(telegram, 1);
    legacy.license = { active: false, source: null, grantedAt: null };
    legacy.premium = { active: true, source: 'legacy-payment', grantedAt: 1 };

    expect(rollUserRecord(legacy, 2).license).toMatchObject({ active: true, source: 'legacy-payment' });
  });

  it('unlocks only the current sequential task', () => {
    const user = createUserRecord(telegram, 1);
    user.taskProgress.maxAge = 10;
    expect(taskSnapshot(user).current.claimable).toBe(true);
    expect(taskSnapshot(user).upcoming[0].id).toBe('accept-1');
  });

  it('migrates accepted and minted totals into launch task progress', () => {
    const legacy: any = createUserRecord(telegram, 1);
    legacy.acceptedGenerations = 3;
    legacy.mintedLineages = 1;
    legacy.taskProgress.acceptedGenerations = 0;
    legacy.taskProgress.mintedLineages = 0;

    const rolled = rollUserRecord(legacy, 2);

    expect(rolled.taskProgress.acceptedGenerations).toBe(3);
    expect(rolled.taskProgress.mintedLineages).toBe(1);
  });

  it('drops unknown and bounds oversized persisted user fields', () => {
    const user = createUserRecord(telegram, 1);
    user.name = 'x'.repeat(1_000);
    user.untrustedPayload = 'y'.repeat(10_000);
    user.taskProgress.untrustedMetric = 'z'.repeat(10_000);

    const rolled = rollUserRecord(user, 2);

    expect(rolled.name).toHaveLength(64);
    expect(rolled).not.toHaveProperty('untrustedPayload');
    expect(rolled.taskProgress).not.toHaveProperty('untrustedMetric');
    expect(JSON.stringify(rolled).length).toBeLessThan(2_000);
  });
});
