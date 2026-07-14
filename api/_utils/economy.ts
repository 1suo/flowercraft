import { PRODUCTS as SHARED_PRODUCTS } from '../../src/contracts/commerce.js';
import { ECONOMY as SHARED_ECONOMY } from '../../src/contracts/economy.js';
import { LAUNCH_TASKS, POLLEN_LEAGUES, leagueForPollen as sharedLeagueForPollen } from '../../src/contracts/progression.js';

export const ECONOMY = SHARED_ECONOMY;

export const PRODUCTS = SHARED_PRODUCTS;

export const TASKS = LAUNCH_TASKS;
export const LEAGUES = POLLEN_LEAGUES;

export const VIP_USERNAMES = new Set(['i1991', 'uvidimsyavseti']);

export function utcDayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function nextUtcDay(now = Date.now()) {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

export const leagueForPollen = sharedLeagueForPollen;

export function resourceLimits(license: boolean) {
  return license
    ? { growthCells: ECONOMY.licenseGrowthCells, seeds: ECONOMY.licenseSeeds }
    : { growthCells: ECONOMY.freeGrowthCells, seeds: ECONOMY.freeSeeds };
}

export function auctionMinimumBid(currentBid: number, openingBid: number) {
  if (!currentBid) return Math.max(1, Math.floor(openingBid));
  return currentBid + Math.max(
    ECONOMY.auctionMinIncrementCoins,
    Math.ceil(currentBid * ECONOMY.auctionMinIncrementPercent / 100),
  );
}
