import { DeterministicRng } from '../flower/determinism.js';

export const RANK_UNLOCK_TRACK = Object.freeze([
  { level: 1, title: 'Initiate Court', unlock: 'Botanical Grove · Aqueduct Channel · Strata I–II' },
  { level: 2, title: 'Pollinator Keeper', unlock: 'Apiary Hive · Wild Bee Nursery Pollination' },
  { level: 3, title: 'Cascade Mason', unlock: 'Waterfall Sluice (75% Exudate Carry) · Stratum III' },
  { level: 4, title: 'Confluence Alchemist', unlock: 'Spring Shrine (Multi-Spring Blending) · Stratum IV' },
  { level: 5, title: 'Solar Architect', unlock: 'Sun Pillar (+22% Light Microclimate) · Stratum V' },
  { level: 6, title: 'Colonnade Master', unlock: 'Shade Pavilion (-18% Sun · +20% Moisture) · Stratum VI' },
  { level: 7, title: 'Royal Botanist', unlock: 'Tier II Royal Commissions (+Stone & Pollen)' },
  { level: 8, title: 'Manifold Sculptor', unlock: 'Sky Deck Galleries & Deep Canopy Records' },
  { level: 9, title: 'Crucible Savant', unlock: 'Tier III Synthesis Commissions' },
  { level: 10, title: 'Citadel Warden', unlock: 'High-Relief Multi-Terrace Commissions' },
  { level: 11, title: 'Grand Chronicler', unlock: 'Tier IV Emergent Atlas Commissions' },
  { level: 12, title: 'Sovereign of Edenica', unlock: 'Maximum Sanctuary Prestige' },
]);

// Layer 1: 5-Chapter Act I Onboarding. Milestones credit independently; first unfinished supplies the guide.
export const CJM_CHAPTERS = Object.freeze([
  {
    id: 'channel-waters',
    step: 1,
    title: 'Nourish Your First Grove',
    subtitle: 'Tap your living plant and offer a spring compound dose (8✿).',
    targetScreen: 'garden',
    ctaLabel: 'Tend Plant',
    reward: { pollen: 45, stone: 90 },
    check: (ctx) => ctx.plantsTended >= 1,
  },
  {
    id: 'apiary-harvest',
    legacyId: 'awaken-lab',
    step: 2,
    title: 'Raise an Apiary Hive',
    subtitle: 'Build an Apiary so bees forage surface pollen and cross-pollinate beds.',
    targetScreen: 'garden',
    ctaLabel: 'Build Apiary',
    reward: { pollen: 85, stone: 95 },
    check: (ctx) => ctx.apiaryCount >= 1 || ctx.beeVisits >= 1 || ctx.labGrows >= 1,
  },
  {
    id: 'royal-breeding',
    step: 3,
    title: 'Breed a New Lineage',
    subtitle: 'Cross or mutate a specimen in the Lab and adopt 1 of 4 seedlings.',
    targetScreen: 'lab',
    ctaLabel: 'Breed in Lab',
    reward: { pollen: 115, stone: 130 },
    check: (ctx) => ctx.bredGenerations >= 1,
  },
  {
    id: 'alchemical-spring',
    step: 4,
    title: 'Catalyze Shrine Chemistry',
    subtitle: 'Tap a Spring Shrine to run a Crucible reaction or infuse a stratum.',
    targetScreen: 'garden',
    ctaLabel: 'Open Shrine',
    reward: { pollen: 135, stone: 140 },
    check: (ctx) => ctx.alchemyInfusions >= 1,
  },
  {
    id: 'hanging-grandeur',
    step: 5,
    title: 'Expand the Sanctuary',
    subtitle: 'Unlock an outer terrace parcel and reach Season 3.',
    targetScreen: 'garden',
    ctaLabel: 'Expand Parcel',
    reward: { pollen: 200, stone: 240 },
    check: (ctx) => ctx.parcelsUnlocked >= 1 && ctx.season >= 3,
  },
]);

export function computeSanctuaryLevel({
  completedChapters = 0,
  completedCommissions = 0,
  atlasCount = 0,
  unlockedCount = 9,
  highestGeneration = 0,
  season = 0,
} = {}) {
  const score = completedChapters * 2.0
    + completedCommissions * 0.9
    + Math.min(28, atlasCount) * 0.25
    + Math.max(0, unlockedCount - 9) * 0.45
    + highestGeneration * 1.2
    + Math.floor(season / 4) * 0.5;
  return Math.max(1, Math.min(12, 1 + Math.floor(score / 2)));
}

const SPECTRAL_COMMISSION_BANDS = Object.freeze([
  { band: 'crimson', label: 'Crimson' },
  { band: 'amber', label: 'Amber' },
  { band: 'emerald', label: 'Emerald' },
  { band: 'cyan', label: 'Cyan' },
  { band: 'cobalt', label: 'Cobalt' },
  { band: 'violet', label: 'Violet' },
]);

function buildCommissionTemplates(level, rng) {
  const list = [
    {
      kind: 'de-novo-synthesis',
      build(tier, slotIdx, slotStep) {
        const target = Math.min(4, 1 + Math.floor((tier + (slotIdx % 2)) / 2));
        return {
          id: `comm-synth-${slotIdx}-${slotStep}`,
          slotIndex: slotIdx,
          kind: 'de-novo-synthesis',
          title: `Enzyme Synthesis (${target}+ Novel)`,
          subtitle: `Cultivate a Sanctuary plant synthesizing ${target}+ de novo molecule${target === 1 ? '' : 's'} absent from its spring.`,
          targetScreen: 'garden',
          ctaLabel: 'Inspect Grove',
          reward: { stone: 75 + tier * 20, pollen: 35 + tier * 10 },
          evaluate: (obs) => ({
            current: obs.maxPlantNovelMolecules,
            target,
            progressLabel: `${obs.maxPlantNovelMolecules}/${target} novel`,
            completed: obs.maxPlantNovelMolecules >= target,
          }),
        };
      },
    },
    {
      kind: 'vertical-canopy',
      build(tier, slotIdx, slotStep) {
        const target = Number((0.36 + tier * 0.08).toFixed(2));
        return {
          id: `comm-height-${slotIdx}-${slotStep}`,
          slotIndex: slotIdx,
          kind: 'vertical-canopy',
          title: `Ascending Canopy (${Math.round(target * 100)} cm)`,
          subtitle: `Grow a living Sanctuary plant reaching at least ${Math.round(target * 100)} cm vertical span.`,
          targetScreen: 'garden',
          ctaLabel: 'View Garden',
          reward: { stone: 70 + tier * 18, pollen: 30 + tier * 8 },
          evaluate: (obs) => ({
            current: obs.maxLiveHeight,
            target,
            progressLabel: `${Math.round(obs.maxLiveHeight * 100)}/${Math.round(target * 100)} cm`,
            completed: obs.maxLiveHeight >= target,
          }),
        };
      },
    },
    {
      kind: 'terrace-cascade',
      build(tier, slotIdx, slotStep) {
        const target = Number((0.08 + tier * 0.05).toFixed(2));
        return {
          id: `comm-cascade-${slotIdx}-${slotStep}`,
          slotIndex: slotIdx,
          kind: 'terrace-cascade',
          title: `Terrace Overhang (${Math.round(target * 100)} cm)`,
          subtitle: `Drape or overhang a living Sanctuary plant ${Math.round(target * 100)} cm past its planter curb.`,
          targetScreen: 'garden',
          ctaLabel: 'View Garden',
          reward: { stone: 80 + tier * 20, pollen: 35 + tier * 10 },
          evaluate: (obs) => ({
            current: obs.maxLiveSpanOut,
            target,
            progressLabel: `${Math.round(obs.maxLiveSpanOut * 100)}/${Math.round(target * 100)} cm`,
            completed: obs.maxLiveSpanOut >= target,
          }),
        };
      },
    },
    {
      kind: 'spectral-chromophore',
      build(tier, slotIdx, slotStep) {
        const pickBand = tier >= 2 && rng.chance(0.5) ? rng.pick(SPECTRAL_COMMISSION_BANDS) : null;
        if (pickBand) {
          return {
            id: `comm-band-${pickBand.band}-${slotIdx}-${slotStep}`,
            slotIndex: slotIdx,
            kind: 'spectral-chromophore',
            title: `${pickBand.label} Absorption Band`,
            subtitle: `Cultivate a living Sanctuary plant whose Beer-Lambert pigment peaks in the ${pickBand.label} band.`,
            targetScreen: 'lab',
            ctaLabel: 'Breed / Tune',
            reward: { stone: 90 + tier * 22, pollen: 40 + tier * 10 },
            evaluate: (obs) => {
              const hit = obs.liveSpectralBands.includes(pickBand.band);
              return {
                current: hit ? 1 : 0,
                target: 1,
                progressLabel: hit ? `${pickBand.label} active` : 'Not expressed yet',
                completed: hit,
              };
            },
          };
        }
        const target = Number(Math.min(0.45, 0.14 + tier * 0.04).toFixed(2));
        return {
          id: `comm-chroma-${slotIdx}-${slotStep}`,
          slotIndex: slotIdx,
          kind: 'spectral-chromophore',
          title: `Saturated Chromophores (${Math.round(target * 100)}%)`,
          subtitle: `Reach ${Math.round(target * 100)}% optical pigment saturation in a living Sanctuary plant.`,
          targetScreen: 'garden',
          ctaLabel: 'Open Shrine',
          reward: { stone: 80 + tier * 18, pollen: 35 + tier * 10 },
          evaluate: (obs) => ({
            current: obs.maxLiveChromophore,
            target,
            progressLabel: `${Math.round(obs.maxLiveChromophore * 100)}/${Math.round(target * 100)}%`,
            completed: obs.maxLiveChromophore >= target,
          }),
        };
      },
    },
    {
      kind: 'cellular-manifold',
      build(tier, slotIdx, slotStep) {
        const target = 14 + tier * 8;
        return {
          id: `comm-cells-${slotIdx}-${slotStep}`,
          slotIndex: slotIdx,
          kind: 'cellular-manifold',
          title: `Living Manifold (${target}+ Cells)`,
          subtitle: `Grow a healthy Sanctuary plant with ${target}+ cells and >= 50% metabolic vitality.`,
          targetScreen: 'garden',
          ctaLabel: 'View Garden',
          reward: { stone: 75 + tier * 18, pollen: 35 + tier * 10 },
          evaluate: (obs) => ({
            current: obs.maxHealthyCells,
            target,
            progressLabel: `${obs.maxHealthyCells}/${target} cells`,
            completed: obs.maxHealthyCells >= target,
          }),
        };
      },
    },
  ];

  if (level >= 2) {
    list.push({
      kind: 'bee-nursery',
      build(tier, slotIdx, slotStep) {
        const targetVisits = 4 + tier * 4;
        return {
          id: `comm-bees-${slotIdx}-${slotStep}`,
          slotIndex: slotIdx,
          kind: 'bee-nursery',
          title: 'Pollinator Ecology',
          subtitle: `Record ${targetVisits}+ Apiary bee visits or sprout a wild seedling in an irrigated Nursery Bed.`,
          targetScreen: 'garden',
          ctaLabel: 'View Apiary',
          reward: { stone: 75 + tier * 18, pollen: 45 + tier * 10 },
          evaluate: (obs) => {
            const done = obs.nurseryBirths >= 1 || obs.beeVisits >= targetVisits;
            return {
              current: obs.nurseryBirths >= 1 ? targetVisits : obs.beeVisits,
              target: targetVisits,
              progressLabel: obs.nurseryBirths >= 1 ? 'Nursery sprouted' : `${obs.beeVisits}/${targetVisits} visits`,
              completed: done,
            };
          },
        };
      },
    });
  }

  if (level >= 4) {
    list.push({
      kind: 'shrine-confluence',
      build(tier, slotIdx, slotStep) {
        return {
          id: `comm-confluence-${slotIdx}-${slotStep}`,
          slotIndex: slotIdx,
          kind: 'shrine-confluence',
          title: 'Two-Spring Confluence',
          subtitle: 'Irrigate a living Sanctuary plant where channels from 2+ Spring Shrines blend.',
          targetScreen: 'garden',
          ctaLabel: 'Build Shrine',
          reward: { stone: 125 + tier * 25, pollen: 60 + tier * 12 },
          evaluate: (obs) => ({
            current: obs.confluenceGroveCount,
            target: 1,
            progressLabel: `${obs.confluenceGroveCount}/1 blended grove`,
            completed: obs.confluenceGroveCount >= 1,
          }),
        };
      },
    });
  }

  return list;
}

export function projectRoyalCommissions({
  seed = 2026,
  level = 1,
  completedCommissions = 0,
  commissionNonce = 0,
  commissionSlots = [0, 0, 0],
  observables = {},
} = {}) {
  const obs = {
    maxPlantNovelMolecules: Number(observables.maxPlantNovelMolecules) || 0,
    maxLiveHeight: Number(observables.maxLiveHeight) || 0,
    maxLiveSpanOut: Number(observables.maxLiveSpanOut) || 0,
    maxLiveChromophore: Number(observables.maxLiveChromophore) || 0,
    maxHealthyCells: Number(observables.maxHealthyCells) || 0,
    liveSpectralBands: Array.isArray(observables.liveSpectralBands) ? observables.liveSpectralBands : [],
    beeVisits: Number(observables.beeVisits) || 0,
    nurseryBirths: Number(observables.nurseryBirths) || 0,
    confluenceGroveCount: Number(observables.confluenceGroveCount) || 0,
  };

  const usedKinds = new Set();
  const commissions = [];
  for (let slotIdx = 0; slotIdx < 3; slotIdx++) {
    const slotStep = Math.max(0, Math.floor(Number(commissionSlots[slotIdx]) || 0));
    const slotRng = new DeterministicRng(`commission:${seed}:n${commissionNonce}:s${slotIdx}:k${slotStep}`);
    const templates = buildCommissionTemplates(level, slotRng);
    const available = templates.filter((t) => !usedKinds.has(t.kind));
    const pool = available.length > 0 ? available : templates;
    const picked = slotRng.pick(pool);
    usedKinds.add(picked.kind);
    const tier = Math.min(5, Math.floor((completedCommissions + slotStep) / 3));
    const built = picked.build(tier, slotIdx, `${commissionNonce}-${slotStep}`);
    const evalState = built.evaluate(obs);
    commissions.push({
      id: built.id,
      slotIndex: slotIdx,
      kind: built.kind,
      title: built.title,
      subtitle: built.subtitle,
      targetScreen: built.targetScreen,
      ctaLabel: built.ctaLabel,
      reward: built.reward,
      current: evalState.current,
      target: evalState.target,
      progressLabel: evalState.progressLabel,
      completed: evalState.completed,
      claimable: evalState.completed,
    });
  }
  return commissions;
}

export function normalizeAtlasRecords(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const numEntry = (e) => ({
    value: Number((Number(e?.value ?? e) || 0).toFixed(3)),
    holder: typeof e?.holder === 'string' ? e.holder.slice(0, 48) : '',
    season: Math.max(0, Math.floor(Number(e?.season) || 0)),
  });
  return {
    maxHeight: numEntry(src.maxHeight),
    maxCascade: numEntry(src.maxCascade),
    maxCells: numEntry(src.maxCells),
    maxLuminescence: numEntry(src.maxLuminescence),
    maxPollenFlux: numEntry(src.maxPollenFlux),
    maxGeneration: numEntry(src.maxGeneration),
  };
}

export function projectCjmState(progress = {}, worldStats = {}, observables = {}) {
  const ctx = {
    plantsTended: Number(progress.plantsTended) || 0,
    labGrows: Number(progress.labGrows) || 0,
    bredGenerations: Number(progress.bredGenerations) || 0,
    alchemyInfusions: Number(progress.alchemyInfusions) || 0,
    parcelsUnlocked: Number(progress.parcelsUnlocked) || 0,
    beeVisits: Number(progress.beeVisits) || 0,
    nurseryBirths: Number(progress.nurseryBirths) || 0,
    apiaryCount: Number(worldStats.apiaryCount) || 0,
    season: Number(worldStats.season) || 0,
  };

  const claimedSet = new Set(Array.isArray(progress.claimedIds) ? progress.claimedIds : []);
  const chapters = CJM_CHAPTERS.map((ch) => {
    const legacyClaimed = Boolean(ch.legacyId && claimedSet.has(ch.legacyId));
    const completed = claimedSet.has(ch.id) || legacyClaimed || ch.check(ctx);
    const claimed = claimedSet.has(ch.id) || legacyClaimed;
    let statusHint = '';
    if (!completed && ch.id === 'hanging-grandeur') {
      if (ctx.parcelsUnlocked < 1) {
        statusHint = 'Unlock 1 outer parcel';
      } else if (ctx.season < 3) {
        statusHint = `Season ${ctx.season}/3`;
      }
    }
    return {
      ...ch,
      completed,
      claimed,
      claimable: completed && !claimed,
      statusHint,
    };
  });

  const activeChapter = chapters.find((c) => !c.completed) ?? null;
  const completedCount = chapters.filter((c) => c.completed).length;
  const completedCommissions = Math.max(0, Math.floor(Number(progress.completedCommissions) || 0));
  const discoveredMolecules = Array.isArray(progress.discoveredMolecules) ? progress.discoveredMolecules : [];

  const level = computeSanctuaryLevel({
    completedChapters: completedCount,
    completedCommissions,
    atlasCount: discoveredMolecules.length,
    unlockedCount: worldStats.unlockedCount || 9,
    highestGeneration: worldStats.highestGeneration || 0,
    season: worldStats.season || 0,
  });

  const commissions = projectRoyalCommissions({
    seed: Number(worldStats.seed) || 2026,
    level,
    completedCommissions,
    commissionNonce: Math.max(0, Math.floor(Number(progress.commissionNonce) || 0)),
    commissionSlots: Array.isArray(progress.commissionSlots) ? progress.commissionSlots : [0, 0, 0],
    observables: {
      ...observables,
      beeVisits: ctx.beeVisits,
      nurseryBirths: ctx.nurseryBirths,
      confluenceGroveCount: Number(worldStats.confluenceGroveCount) || 0,
    },
  });

  const nextRank = RANK_UNLOCK_TRACK.find((r) => r.level === level + 1) || null;
  const currentRank = RANK_UNLOCK_TRACK.find((r) => r.level === level) || RANK_UNLOCK_TRACK[0];

  return {
    level,
    currentRank,
    nextRank,
    rankTrack: RANK_UNLOCK_TRACK,
    completedCount,
    totalChapters: chapters.length,
    activeChapter,
    chapters,
    commissions,
    completedCommissions,
    claimableCommission: commissions.find((c) => c.claimable) || null,
    atlas: {
      discoveredCount: discoveredMolecules.length,
      discoveredMolecules,
      records: normalizeAtlasRecords(progress.records),
    },
  };
}
