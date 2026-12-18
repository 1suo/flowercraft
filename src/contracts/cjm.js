/**
 * Edenica Customer Journey Map (CJM) & Sanctuary Level Progression Contract.
 *
 * Connects the 4 core screens in a rewarding, self-explanatory gameplay arc:
 *   1. Garden (Modular Architecture, WFC Hydrology & Natural Ecology)
 *   2. Phyto-Lab (Close-up 3D Ontogenesis, GeneVM & Breed a new variety Breeding)
 *   3. Alchemy (Procedural Molecular Graphs, Stoichiometric Reactions & Spring Infusions)
 *   4. Lineage (Phylogenetic Ancestry Tree, Portable EDENICA1 Seeds & TON DNA Store v5)
 */
export const CJM_CHAPTERS = Object.freeze([
  {
    id: 'channel-waters',
    step: 1,
    title: 'Shape the garden',
    subtitle: 'Choose a block below, then tap a free terrace.',
    targetScreen: 'garden',
    ctaLabel: 'Build on Terrace',
    reward: { water: 70, flora: 40, stone: 90 },
    check: (ctx) => ctx.blocksBuilt >= 1,
  },
  {
    id: 'awaken-lab',
    step: 2,
    title: 'Grow a cutting',
    subtitle: 'Advance your specimen by one growth step.',
    targetScreen: 'lab',
    ctaLabel: 'Open Phyto-Lab',
    reward: { water: 50, flora: 100, stone: 80 },
    check: (ctx) => ctx.labGrows >= 1,
  },
  {
    id: 'royal-breeding',
    step: 3,
    title: 'Breed a new variety',
    subtitle: 'Grow four seedlings and keep one.',
    targetScreen: 'lab',
    ctaLabel: 'Breed Offspring',
    reward: { water: 80, flora: 120, stone: 130 },
    check: (ctx) => ctx.bredGenerations >= 1,
  },
  {
    id: 'alchemical-spring',
    step: 4,
    title: 'Molecular Spring',
    subtitle: 'Infuse a spring or run a reaction.',
    targetScreen: 'alchemy',
    ctaLabel: 'Open Alchemy',
    reward: { water: 110, flora: 140, stone: 120 },
    check: (ctx) => ctx.alchemyInfusions >= 1,
  },
  {
    id: 'hanging-grandeur',
    step: 5,
    title: 'Hanging Gardens Expansion',
    subtitle: 'Unlock an outer parcel and reach season 3.',
    targetScreen: 'garden',
    ctaLabel: 'Expand Sanctuary',
    reward: { water: 160, flora: 220, stone: 240 },
    check: (ctx) => ctx.parcelsUnlocked >= 1 && ctx.season >= 3,
  },
]);

export function computeSanctuaryLevel({
  completedChapters = 0,
  unlockedCount = 25,
  highestGeneration = 0,
  season = 0,
} = {}) {
  const score = completedChapters * 2
    + Math.max(0, unlockedCount - 25) * 0.6
    + highestGeneration * 1.2
    + Math.floor(season / 4) * 0.5;
  return Math.max(1, Math.min(12, 1 + Math.floor(score / 2)));
}

export function projectCjmState(progress = {}, worldStats = {}) {
  const ctx = {
    blocksBuilt: Number(progress.blocksBuilt) || 0,
    labGrows: Number(progress.labGrows) || 0,
    bredGenerations: Number(progress.bredGenerations) || 0,
    alchemyInfusions: Number(progress.alchemyInfusions) || 0,
    parcelsUnlocked: Number(progress.parcelsUnlocked) || 0,
    season: Number(worldStats.season) || 0,
  };

  const claimedSet = new Set(Array.isArray(progress.claimedIds) ? progress.claimedIds : []);
  const chapters = CJM_CHAPTERS.map((ch) => {
    const completed = claimedSet.has(ch.id) || ch.check(ctx);
    const claimed = claimedSet.has(ch.id);
    return {
      ...ch,
      completed,
      claimed,
      claimable: completed && !claimed,
    };
  });

  const activeChapter = chapters.find((c) => !c.completed) ?? null;
  const completedCount = chapters.filter((c) => c.completed).length;
  const level = computeSanctuaryLevel({
    completedChapters: completedCount,
    unlockedCount: worldStats.unlockedCount || 25,
    highestGeneration: worldStats.highestGeneration || 0,
    season: worldStats.season || 0,
  });

  return {
    level,
    completedCount,
    totalChapters: chapters.length,
    activeChapter,
    chapters,
  };
}
