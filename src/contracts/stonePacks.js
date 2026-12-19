// Stone packs purchasable with Telegram Stars (currency: XTR).
export const STONE_PACKS = Object.freeze([
  { id: 'stone-100', label: 'Quarry Cache', stone: 100, stars: 25 },
  { id: 'stone-500', label: 'Mason Crate', stone: 500, stars: 100 },
  { id: 'stone-1500', label: 'Royal Masonry', stone: 1500, stars: 250 },
]);

export function getStonePack(packId) {
  return STONE_PACKS.find((p) => p.id === packId) || null;
}
