import { PRODUCTS as SHARED_PRODUCTS } from '../../src/contracts/commerce.js';
import { LAUNCH_TASKS, POLLEN_LEAGUES } from '../../src/contracts/progression.js';

export const ECONOMY = Object.freeze({
  growthWindowMs: 4 * 60 * 60 * 1000,
  growthReservationMs: 10 * 60 * 1000,
  freeGrowthCells: 2_000,
  licenseGrowthCells: 20_000,
  freeSeeds: 10,
  licenseSeeds: 100,
  dailyCoins: 25,
  referralCoins: 100,
  generationMilestoneEvery: 10,
  generationMilestoneCoins: 50,
  qualifiedReferralGenerations: 10,
  licenseReferralCount: 5,
  refillCellsPerCoin: 20,
  referredPaymentCoinPercent: 10,
  auctionFeeBps: 500,
  auctionDurationMs: 24 * 60 * 60 * 1000,
  auctionExtensionWindowMs: 5 * 60 * 1000,
  auctionExtensionMs: 5 * 60 * 1000,
  auctionMinIncrementCoins: 10,
  auctionMinIncrementPercent: 5,
  gardenSpotCoins: 100,
});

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

export function leagueForPollen(pollen = 0) {
  const normalized = Math.max(0, Math.floor(Number(pollen) || 0));
  return LEAGUES.find((league) => normalized >= league.min && normalized <= league.max) || LEAGUES[0];
}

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
