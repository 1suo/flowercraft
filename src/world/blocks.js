/**
 * Modular architectural, hydrological, and botanical block definitions for Edenica.
 * Styled in Neo-Mesopotamian Luxe (carved obsidian masonry, brushed gold friezes, turquoise water).
 */
export const BLOCK_TYPES = Object.freeze({
  plaza: {
    id: 'plaza',
    name: 'Obsidian Terrace',
    shortLabel: 'TERRACE',
    category: 'architecture',
    unlockLevel: 1,
    cost: { stone: 15, water: 0, flora: 0 },
    waterConductive: false,
    waterSource: false,
    canHoldFlower: false,
    prestigeAura: 0.0,
    yieldPerSeason: { water: 0, flora: 0, stone: 4 },
    description: 'Carved basalt foundation capped with brushed gold-inlaid limestone.',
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
    description: 'Fertile irrigated planter bed hosting living procedural Edenica flora.',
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
    description: 'Fluted Mesopotamian column granting structural shelter (+18% vitality to neighbor groves).',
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
    description: 'Carved gold-lined stone conduit routing spring water across level terraces.',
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
    description: 'Stepped spillway cascading water and dissolved plant pigments to lower tiers.',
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
    description: 'Ceremonial stepped limestone stairs with twin brushed-gold balustrades.',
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
    description: 'Deep obsidian water basin collecting waterfall cascades and hydrating nearby groves.',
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
    description: 'Four-column golden entablature sanctuary boosting surrounding grove bloom by +35%.',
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
    description: 'High-elevation cuneiform temple spring generating perennial aqueduct water flow.',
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
