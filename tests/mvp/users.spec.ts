import { describe, expect, it } from 'vitest';
import { createUserRecord, normalizePhotoUrl, rollUserRecord, spendCoins, taskSnapshot, userSnapshot } from '../../api/_utils/users';

const telegram = { id: 42, first_name: 'Ada', username: 'ada' };

describe('MVP user state', () => {
  it('creates a server-owned free account with no fabricated balances', () => {
    const user = createUserRecord(telegram, Date.UTC(2026, 0, 1));
    const snapshot = userSnapshot(user, Date.UTC(2026, 0, 1));
    expect(snapshot.coins).toBe(0);
    expect(snapshot.pollen).toBe(0);
    expect(snapshot.points).toBe(0);
    expect(snapshot.growth.remaining).toBe(2_000);
    expect(snapshot.seeds.remaining).toBe(10);
  });

  it('accepts only bounded HTTPS Telegram profile photos', () => {
    expect(normalizePhotoUrl('https://t.me/i/userpic/320/avatar.jpg')).toBe('https://t.me/i/userpic/320/avatar.jpg');
    expect(normalizePhotoUrl('http://example.com/avatar.jpg')).toBeNull();
    expect(normalizePhotoUrl('not a url')).toBeNull();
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

  it('awards one point per ten spent coins while retaining remainder', () => {
    const user = createUserRecord(telegram, 1);
    user.coins = 100;
    expect(spendCoins(user, 26)).toBe(true);
    expect(user.coins).toBe(74);
    expect(user.points).toBe(2);
    expect(user.pointCoinRemainder).toBe(6);
  });

  it('unlocks only the current sequential task', () => {
    const user = createUserRecord(telegram, 1);
    user.taskProgress.maxAge = 10;
    expect(taskSnapshot(user).current.claimable).toBe(true);
    expect(taskSnapshot(user).upcoming[0].id).toBe('cells-100');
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
