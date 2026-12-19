export const MAX_ELEVATION = 7;

/**
 * Modular architectural, hydrological, and botanical block definitions for Edenica.
 * Styled in Neo-Mesopotamian Luxe (carved obsidian masonry, brushed gold friezes, turquoise water).
 */
export const BLOCK_TYPES = Object.freeze({
  plaza: {
    id: 'plaza',
    name: 'Open terrace',
    shortLabel: 'TERRACE',
    category: 'architecture',
    unlockLevel: 1,
    cost: { stone: 15, water: 0, flora: 0 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.0,
    yieldPerSeason: { water: 0, flora: 0, stone: 4 },
    description: 'An open building site that produces four stone each season.',
  },
  grove: {
    id: 'grove',
    name: 'Palm & Flora Grove',
    shortLabel: 'GROVE',
    category: 'botanical',
    unlockLevel: 1,
    cost: { stone: 25, water: 20, flora: 0 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: true,
    prestigeAura: 0.05,
    yieldPerSeason: { water: 0, flora: 14, stone: 0 },
    description: 'Plant one seed here. Nearby channels supply irrigation.',
  },
  pillar: {
    id: 'pillar',
    name: 'Gilded Pillar',
    shortLabel: 'PILLAR',
    category: 'architecture',
    unlockLevel: 1,
    cost: { stone: 40, water: 0, flora: 0 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.18,
    yieldPerSeason: { water: 0, flora: 3, stone: 6 },
    description: 'Support nearby groves. Place pillars side by side at the same height to link them.',
  },
  aqueduct: {
    id: 'aqueduct',
    name: 'Aqueduct Channel',
    shortLabel: 'AQUEDUCT',
    category: 'hydrology',
    unlockLevel: 1,
    cost: { stone: 35, water: 15, flora: 0 },
    waterConductive: true,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.08,
    yieldPerSeason: { water: 10, flora: 0, stone: 0 },
    description: 'Connect neighboring water tiles at or below the spring. Straight spans can carry footbridges.',
  },
  sluice: {
    id: 'sluice',
    name: 'Waterfall Sluice',
    shortLabel: 'SLUICE',
    category: 'hydrology',
    unlockLevel: 1,
    cost: { stone: 50, water: 25, flora: 0 },
    waterConductive: true,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.15,
    yieldPerSeason: { water: 16, flora: 4, stone: 0 },
    description: 'Boost irrigation near a spillway. Water carries compounds to connected lower beds.',
  },
  stair: {
    id: 'stair',
    name: 'Grand Stairway',
    shortLabel: 'STAIRWAY',
    category: 'architecture',
    unlockLevel: 1,
    cost: { stone: 45, water: 0, flora: 0 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.12,
    yieldPerSeason: { water: 0, flora: 0, stone: 8 },
    description: 'Join levels and bring an entrance to the adjoining pavilion.',
  },
  canal: {
    id: 'canal',
    name: 'Canal Pool',
    shortLabel: 'CANAL',
    category: 'hydrology',
    unlockLevel: 1,
    cost: { stone: 30, water: 25, flora: 0 },
    waterConductive: true,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.10,
    yieldPerSeason: { water: 12, flora: 3, stone: 0 },
    description: 'Collect flowing water and irrigate the surrounding beds.',
  },
  pavilion: {
    id: 'pavilion',
    name: 'Colonnade Pavilion',
    shortLabel: 'PAVILION',
    category: 'architecture',
    unlockLevel: 2,
    cost: { stone: 110, water: 0, flora: 55 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.35,
    yieldPerSeason: { water: 0, flora: 15, stone: 12 },
    description: 'Shelter nearby beds. Level adjoining pavilions share a colonnade.',
  },
  shrine: {
    id: 'shrine',
    name: 'Temple Spring Shrine',
    shortLabel: 'SHRINE',
    category: 'hydrology',
    unlockLevel: 3,
    cost: { stone: 170, water: 40, flora: 120 },
    waterConductive: true,
    waterSource: true,
    canHoldFlower: false,
    prestigeAura: 0.40,
    yieldPerSeason: { water: 36, flora: 12, stone: 10 },
    description: 'Control spring chemistry here and route its compounds through level or lower channels.',
  },
});

export const BUILDABLE_BLOCK_LIST = Object.freeze([
  BLOCK_TYPES.pillar,
  BLOCK_TYPES.aqueduct,
  BLOCK_TYPES.grove,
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
 */
export function parcelUnlockCost(ringDist = 3, unlockedCount = 25) {
  const extra = Math.max(0, unlockedCount - 25);
  return {
    stone: 55 + extra * 12 + ringDist * 10,
    water: 35 + extra * 8,
    flora: Math.max(0, extra * 6),
  };
}
