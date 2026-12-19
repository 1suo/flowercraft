export const MAX_ELEVATION = 7;

/**
 * Modular architectural, hydrological, and botanical block definitions for Edenica.
 * Economy uses two currencies:
 *   - `pollen`: harvested emergently by bees foraging surface pollen molecules
 *   - `stone`: earned steadily from masonry/cultivation or purchased with Telegram Stars
 * Water is simulated in-scene via springs, channels, and tile irrigation rather than a currency.
 */
export const BLOCK_TYPES = Object.freeze({
  plaza: {
    id: 'plaza',
    name: 'Open terrace',
    shortLabel: 'TERRACE',
    category: 'architecture',
    unlockLevel: 1,
    cost: { stone: 15, pollen: 0 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.0,
    yieldPerSeason: { pollen: 0, stone: 2 },
    description: 'An open building site that yields a small stone trickle each season.',
  },
  grove: {
    id: 'grove',
    name: 'Palm & Flora Grove',
    shortLabel: 'GROVE',
    category: 'botanical',
    unlockLevel: 1,
    cost: { stone: 25, pollen: 0 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: true,
    prestigeAura: 0.05,
    yieldPerSeason: { pollen: 0, stone: 0 },
    description: 'Plant one seed here. Nearby channels supply irrigation and bees harvest pollen.',
  },
  pillar: {
    id: 'pillar',
    name: 'Gilded Pillar',
    shortLabel: 'PILLAR',
    category: 'architecture',
    unlockLevel: 1,
    cost: { stone: 40, pollen: 0 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.18,
    yieldPerSeason: { pollen: 2, stone: 4 },
    description: 'Support nearby groves. Place pillars side by side at the same height to link them.',
  },
  aqueduct: {
    id: 'aqueduct',
    name: 'Aqueduct Channel',
    shortLabel: 'AQUEDUCT',
    category: 'hydrology',
    unlockLevel: 1,
    cost: { stone: 35, pollen: 0 },
    waterConductive: true,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.08,
    yieldPerSeason: { pollen: 0, stone: 0 },
    description: 'Route spring substrate through neighboring tiles at or below the spring.',
  },
  sluice: {
    id: 'sluice',
    name: 'Waterfall Sluice',
    shortLabel: 'SLUICE',
    category: 'hydrology',
    unlockLevel: 1,
    cost: { stone: 50, pollen: 0 },
    waterConductive: true,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.15,
    yieldPerSeason: { pollen: 3, stone: 0 },
    description: 'Boost irrigation near a spillway and cascade compounds to lower beds.',
  },
  stair: {
    id: 'stair',
    name: 'Grand Stairway',
    shortLabel: 'STAIRWAY',
    category: 'architecture',
    unlockLevel: 1,
    cost: { stone: 45, pollen: 0 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.12,
    yieldPerSeason: { pollen: 0, stone: 6 },
    description: 'Join levels, bring an entrance to the adjoining pavilion, and earn stone.',
  },
  canal: {
    id: 'canal',
    name: 'Canal Pool',
    shortLabel: 'CANAL',
    category: 'hydrology',
    unlockLevel: 1,
    cost: { stone: 30, pollen: 0 },
    waterConductive: true,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.10,
    yieldPerSeason: { pollen: 2, stone: 0 },
    description: 'Collect flowing substrate and irrigate the surrounding beds.',
  },
  apiary: {
    id: 'apiary',
    name: 'Apiary Hive',
    shortLabel: 'APIARY',
    category: 'ecology',
    unlockLevel: 1,
    cost: { stone: 60, pollen: 0 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.15,
    yieldPerSeason: { pollen: 0, stone: 0 },
    description: 'Bees forage surface pollen molecules, deliver pollen currency, and cross-pollinate nearby plants.',
  },
  pavilion: {
    id: 'pavilion',
    name: 'Colonnade Pavilion',
    shortLabel: 'PAVILION',
    category: 'architecture',
    unlockLevel: 2,
    cost: { stone: 110, pollen: 50 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.35,
    yieldPerSeason: { pollen: 10, stone: 8 },
    description: 'Shelter nearby beds. Level adjoining pavilions share a colonnade.',
  },
  shrine: {
    id: 'shrine',
    name: 'Temple Spring Shrine',
    shortLabel: 'SHRINE',
    category: 'hydrology',
    unlockLevel: 3,
    cost: { stone: 160, pollen: 100 },
    waterConductive: true,
    waterSource: true,
    canHoldFlower: false,
    prestigeAura: 0.40,
    yieldPerSeason: { pollen: 8, stone: 6 },
    description: 'Control spring chemistry here and route its compounds through level or lower channels.',
  },
});

export const BUILDABLE_BLOCK_LIST = Object.freeze([
  BLOCK_TYPES.pillar,
  BLOCK_TYPES.aqueduct,
  BLOCK_TYPES.grove,
  BLOCK_TYPES.apiary,
  BLOCK_TYPES.sluice,
  BLOCK_TYPES.stair,
  BLOCK_TYPES.canal,
  BLOCK_TYPES.pavilion,
  BLOCK_TYPES.shrine,
]);

export function getBlockDef(typeId) {
  return BLOCK_TYPES[typeId] || BLOCK_TYPES.plaza;
}

/**
 * Cost to unlock a locked outer expansion parcel at Manhattan distance `ringDist` from center.
 * Scales smoothly from the 3x3 (9-tile) starter court.
 */
export function parcelUnlockCost(ringDist = 2, unlockedCount = 9) {
  const extra = Math.max(0, unlockedCount - 9);
  return {
    stone: 40 + extra * 8 + ringDist * 6,
    pollen: Math.max(0, extra * 10),
  };
}
