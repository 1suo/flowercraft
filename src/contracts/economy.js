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

export function resourceLimits(license) {
  return license
    ? { growthCells: ECONOMY.licenseGrowthCells, seeds: ECONOMY.licenseSeeds }
    : { growthCells: ECONOMY.freeGrowthCells, seeds: ECONOMY.freeSeeds };
}

export function growthRefillCost(usedCells) {
  const consumed = Number.isFinite(Number(usedCells)) ? Math.max(0, Math.floor(Number(usedCells))) : 0;
  return Math.ceil(consumed / ECONOMY.refillCellsPerCoin);
}

export function utcDayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function nextUtcDay(now = Date.now()) {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

export function auctionMinimumBid(currentBid, openingBid) {
  const current = Math.max(0, Math.floor(Number(currentBid) || 0));
  const opening = Math.max(1, Math.floor(Number(openingBid) || 1));
  if (!current) return opening;
  return current + Math.max(
    ECONOMY.auctionMinIncrementCoins,
    Math.ceil(current * ECONOMY.auctionMinIncrementPercent / 100),
  );
}
