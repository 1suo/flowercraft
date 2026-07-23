import { describe, expect, it } from 'vitest';
import { LAUNCH_TASKS, POLLEN_LEAGUES, leagueForPollen as sharedLeagueForPollen, projectTaskState } from '../../src/contracts/progression.js';
import { PRODUCTS as SHARED_PRODUCTS, PURCHASE_PRODUCTS } from '../../src/contracts/commerce.js';
import { ECONOMY as SHARED_ECONOMY, auctionMinimumBid as sharedAuctionMinimumBid, growthRefillCost as sharedGrowthRefillCost, nextUtcDay as sharedNextUtcDay, utcDayKey as sharedUtcDayKey } from '../../src/contracts/economy.js';
import { ECONOMY, LEAGUES, PRODUCTS, TASKS, auctionMinimumBid, growthRefillCost, leagueForPollen, nextUtcDay, resourceLimits, utcDayKey } from '../../api/_utils/economy';
import gardenStoreSource from '../../src/store/gardenStore.js?raw';
import referralSource from '../../src/components/social/ReferralProgram.vue?raw';
import dailyTasksSource from '../../src/components/social/DailyTasks.vue?raw';
import leaderboardSource from '../../src/components/social/Leaderboard.vue?raw';
import gameSource from '../../api/game.ts?raw';
import usersSource from '../../api/_utils/users.ts?raw';

describe('MVP economy', () => {
  it('uses the launch free and licensed limits', () => {
    expect(ECONOMY).toBe(SHARED_ECONOMY);
    expect(resourceLimits(false)).toEqual({ growthCells: 2_000, seeds: 10 });
    expect(resourceLimits(true)).toEqual({ growthCells: 20_000, seeds: 100 });
    expect(ECONOMY.licenseReferralCount).toBe(5);
    expect(growthRefillCost).toBe(sharedGrowthRefillCost);
    expect(growthRefillCost(0)).toBe(0);
    expect(growthRefillCost(2_000)).toBe(100);
    expect(nextUtcDay).toBe(sharedNextUtcDay);
    expect(utcDayKey).toBe(sharedUtcDayKey);
    expect(gameSource).toMatch(/case 'refillGrowth'[\s\S]*status: 'settled_by_refill'[\s\S]*growthRefillCost\(consumedCells\)/);
    expect(gameSource).not.toMatch(/Finish pending growth before refilling/);
  });

  it('requires the larger of ten coins and five percent for rebids', () => {
    expect(auctionMinimumBid).toBe(sharedAuctionMinimumBid);
    expect(auctionMinimumBid(0, 25)).toBe(25);
    expect(auctionMinimumBid(100, 1)).toBe(110);
    expect(auctionMinimumBid(1_000, 1)).toBe(1_050);
  });

  it('maps exact league boundaries', () => {
    expect(leagueForPollen(499).id).toBe('sprout');
    expect(leagueForPollen(500).id).toBe('bud');
    expect(leagueForPollen(2_000).id).toBe('bloom');
    expect(leagueForPollen(10_000).id).toBe('eden');
  });

  it('shares task and league definitions with client progression', () => {
    expect(TASKS).toBe(LAUNCH_TASKS);
    expect(LEAGUES).toBe(POLLEN_LEAGUES);
    expect(leagueForPollen).toBe(sharedLeagueForPollen);
    expect(projectTaskState(['age-10'], { acceptedGenerations: 1 })).toMatchObject({
      version: 2,
      index: 1,
      claimedTaskIds: ['age-10'],
      current: { id: 'accept-1', claimable: true },
    });
    const allTaskIds = LAUNCH_TASKS.map((task) => task.id);
    expect(projectTaskState(allTaskIds, {})).toEqual({
      version: 2,
      complete: true,
      index: LAUNCH_TASKS.length,
      claimedTaskIds: allTaskIds,
      current: null,
      upcoming: [],
    });
    expect(LAUNCH_TASKS.every(Object.isFrozen)).toBe(true);
    expect(POLLEN_LEAGUES.every(Object.isFrozen)).toBe(true);
  });

  it('shares the visible Stars catalog with server validation', () => {
    expect(PRODUCTS).toBe(SHARED_PRODUCTS);
    expect(PURCHASE_PRODUCTS.map((product) => product.id)).toEqual(['license', 'coins_100', 'coins_500', 'coins_1000', 'coins_5000', 'coins_10000']);
    expect(PURCHASE_PRODUCTS).not.toContainEqual(expect.objectContaining({ legacy: true }));
    expect(SHARED_PRODUCTS.license.description).toContain(SHARED_ECONOMY.licenseGrowthCells.toLocaleString('en-US'));
    expect(SHARED_PRODUCTS.license.description).toContain(`${SHARED_ECONOMY.licenseSeeds} daily seeds`);
    expect(SHARED_PRODUCTS.premium).toEqual({ ...SHARED_PRODUCTS.license, id: 'premium', legacy: true });
    expect(Object.values(SHARED_PRODUCTS).every(Object.isFrozen)).toBe(true);
  });

  it('uses the shared Garden spot price for every client fallback', () => {
    expect(gardenStoreSource).toMatch(/spotPrice = ref\(ECONOMY\.gardenSpotCoins\)/);
    expect(gardenStoreSource.match(/\|\| ECONOMY\.gardenSpotCoins/g)).toHaveLength(2);
    expect(gardenStoreSource).not.toMatch(/spotPrice[^\n]*100|cached\.spotPrice\) \|\| 100|result\?\.spotPrice\) \|\| 100/);
  });

  it('derives visible progression and referral copy from shared contracts', () => {
    expect(referralSource).toMatch(/ECONOMY\.qualifiedReferralGenerations[\s\S]*ECONOMY\.referralCoins/);
    expect(referralSource).not.toMatch(/ten accepted generations|100 coins on first activity/);
    expect(dailyTasksSource).toMatch(/LAUNCH_TASKS\.length/);
    expect(dailyTasksSource).not.toMatch(/store\.task\.index \+ 1 \}\/4/);
    expect(usersSource).toMatch(/`\$\{ECONOMY\.licenseReferralCount\} qualified referrals unlocked/);
    expect(leaderboardSource).toMatch(/activeLeague\.min[\s\S]*maxLabel \}\} POLLEN/);
    expect(leaderboardSource).not.toMatch(/\bPTS\b|\?\? 499/);
  });
});
