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

export const PRODUCTS = Object.freeze({
  license: { id: 'license', title: 'Edenica License', description: 'Lifetime licensed limits and Chemistry access', stars: 1_000, license: true },
  // Existing unpaid/late Telegram invoices retain their historical product id.
  premium: { id: 'premium', title: 'Edenica License', description: 'Lifetime licensed limits and Chemistry access', stars: 1_000, license: true, legacy: true },
  coins_100: { id: 'coins_100', title: '100 Edenica Coins', description: '100 app-local FlowerCraft coins', stars: 25, coins: 100 },
  coins_500: { id: 'coins_500', title: '500 Edenica Coins', description: '500 app-local FlowerCraft coins', stars: 100, coins: 500 },
  coins_1000: { id: 'coins_1000', title: '1,000 Edenica Coins', description: '1,000 app-local FlowerCraft coins', stars: 180, coins: 1_000 },
  coins_5000: { id: 'coins_5000', title: '5,000 Edenica Coins', description: '5,000 app-local FlowerCraft coins', stars: 800, coins: 5_000 },
  coins_10000: { id: 'coins_10000', title: '10,000 Edenica Coins', description: '10,000 app-local FlowerCraft coins', stars: 1_500, coins: 10_000 },
});

export const TASKS = Object.freeze([
  { id: 'age-10', title: 'Grow a flower to age 10', metric: 'maxAge', target: 10, rewardCoins: 25 },
  { id: 'cells-100', title: 'Grow a flower to 100 cells', metric: 'maxCells', target: 100, rewardCoins: 50 },
  { id: 'mint-lineage', title: 'Mint a lineage', metric: 'mintedLineages', target: 1, rewardCoins: 100 },
  { id: 'accept-3', title: 'Accept three generations', metric: 'acceptedGenerations', target: 3, rewardCoins: 75 },
]);

export const LEAGUES = Object.freeze([
  { id: 'sprout', name: 'Sprout', min: 0, max: 499 },
  { id: 'bud', name: 'Bud', min: 500, max: 1_999 },
  { id: 'bloom', name: 'Bloom', min: 2_000, max: 9_999 },
  { id: 'eden', name: 'Eden', min: 10_000, max: Number.MAX_SAFE_INTEGER },
]);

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
