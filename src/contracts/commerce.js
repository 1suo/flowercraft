import { ECONOMY } from './economy.js';

const LICENSE_PRODUCT = Object.freeze({
  id: 'license',
  title: 'Edenica License',
  description: `Lifetime Chemistry access, ${ECONOMY.licenseGrowthCells.toLocaleString('en-US')} growth cells every four hours, and ${ECONOMY.licenseSeeds} daily seeds.`,
  stars: 1_000,
  license: true,
});

export const PRODUCTS = Object.freeze({
  license: LICENSE_PRODUCT,
  // Existing unpaid/late Telegram invoices retain their historical product id.
  premium: Object.freeze({ ...LICENSE_PRODUCT, id: 'premium', legacy: true }),
  coins_100: Object.freeze({ id: 'coins_100', title: '100 Coins', description: 'App-local growth, auction, and lineage currency.', stars: 25, coins: 100 }),
  coins_500: Object.freeze({ id: 'coins_500', title: '500 Coins', description: 'A compact coin reserve.', stars: 100, coins: 500 }),
  coins_1000: Object.freeze({ id: 'coins_1000', title: '1,000 Coins', description: 'Best for active lineage bidding.', stars: 180, coins: 1_000 }),
  coins_5000: Object.freeze({ id: 'coins_5000', title: '5,000 Coins', description: 'Large Garden reserve.', stars: 800, coins: 5_000 }),
  coins_10000: Object.freeze({ id: 'coins_10000', title: '10,000 Coins', description: 'Maximum launch coin pack.', stars: 1_500, coins: 10_000 }),
});

export const PURCHASE_PRODUCTS = Object.freeze(Object.values(PRODUCTS).filter((product) => !product.legacy));
