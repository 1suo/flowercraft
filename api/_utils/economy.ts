import { PRODUCTS as SHARED_PRODUCTS } from '../../src/contracts/commerce.js';
import { ECONOMY as SHARED_ECONOMY, growthRefillCost as sharedGrowthRefillCost, nextUtcDay as sharedNextUtcDay, resourceLimits as sharedResourceLimits, utcDayKey as sharedUtcDayKey } from '../../src/contracts/economy.js';
import { LAUNCH_TASKS, POLLEN_LEAGUES, leagueForPollen as sharedLeagueForPollen } from '../../src/contracts/progression.js';

export const ECONOMY = SHARED_ECONOMY;

export const PRODUCTS = SHARED_PRODUCTS;

export const TASKS = LAUNCH_TASKS;
export const LEAGUES = POLLEN_LEAGUES;

export const VIP_USERNAMES = new Set(['i1991', 'uvidimsyavseti']);

export const utcDayKey = sharedUtcDayKey;
export const nextUtcDay = sharedNextUtcDay;

export const leagueForPollen = sharedLeagueForPollen;
export const resourceLimits = sharedResourceLimits;
export const growthRefillCost = sharedGrowthRefillCost;

export function auctionMinimumBid(currentBid: number, openingBid: number) {
  if (!currentBid) return Math.max(1, Math.floor(openingBid));
  return currentBid + Math.max(
    ECONOMY.auctionMinIncrementCoins,
    Math.ceil(currentBid * ECONOMY.auctionMinIncrementPercent / 100),
  );
}
