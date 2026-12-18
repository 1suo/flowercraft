import { describe, expect, it } from 'vitest';
import { BABYLON_AQUEDUCT_PRESETS } from '../../src/flower/contextChemistry.js';
import { screenDiverseMutationBatch } from '../../src/flower/phenotypeSelection.js';
import { HangingGardensEcosystem, TERRACE_PLOTS } from '../../src/flower/terraceEcology.js';

describe('Babylon Hanging Gardens Terrace Ecology & Hybrid Selection', () => {
  it('wires top-down aqueduct hydrology from Tier 3 Crown -> Tier 2 Arcade -> Tier 1 Canal', () => {
    expect(TERRACE_PLOTS.length).toBe(14);
    const tier3 = TERRACE_PLOTS.filter((p) => p.tierId === 3);
    const tier2 = TERRACE_PLOTS.filter((p) => p.tierId === 2);
    const tier1 = TERRACE_PLOTS.filter((p) => p.tierId === 1);
    expect(tier3.length).toBe(3);
    expect(tier2.length).toBe(5);
    expect(tier1.length).toBe(6);

    for (const p of tier3) {
      expect(p.downstreamIndices.length).toBe(2);
      for (const down of p.downstreamIndices) {
        expect(TERRACE_PLOTS[down].tierId).toBe(2);
      }
    }
    for (const p of tier1) {
      expect(p.downstreamIndices.length).toBe(0);
    }
  });

  it('protects Royal Keepers while autonomously cross-pollinating empty terraces over seasons', () => {
    const eco = new HangingGardensEcosystem({
      aqueductContext: BABYLON_AQUEDUCT_PRESETS[0],
      seed: 1024,
    });
    eco.populateFounderSanctuary({ initialAge: 16 });
    expect(eco.slots[0].pinned).toBe(true);
    const keeperId = eco.slots[0].flower!.id;

    for (let s = 0; s < 12; s++) {
      eco.stepSeason();
    }

    // Keeper plot 0 remains protected
    expect(eco.slots[0].flower?.id).toBe(keeperId);
    // Natural seed dispersal colonizes open basins
    expect(eco.getEcosystemStats().occupiedCount).toBeGreaterThan(6);

    // Snapshot round-trip preserves entire Hanging Gardens state
    const snap = eco.toSnapshot();
    const restored = new HangingGardensEcosystem();
    expect(restored.hydrateFromSnapshot(snap)).toBe(true);
    expect(restored.season).toBe(eco.season);
    expect(restored.getEcosystemStats().occupiedCount).toBe(eco.getEcosystemStats().occupiedCount);
  });

  it('screens 2-parent Royal Crossbreeding batches into 4 diverse mature candidates', () => {
    const eco = new HangingGardensEcosystem({ seed: 88 });
    eco.populateFounderSanctuary({ initialAge: 16 });
    const occupied = eco.slots.filter((s) => s.flower);

    const candidates = screenDiverseMutationBatch({
      primaryParentGenotype: occupied[0].flower!.genotype,
      secondaryParentGenotype: occupied[2].flower!.genotype,
      context: BABYLON_AQUEDUCT_PRESETS[1],
      stride: 'explore',
      mutateChemistry: true,
      previewAge: 18,
      batchSize: 4,
      seed: 555,
    });

    expect(candidates.length).toBe(4);
    for (const cand of candidates) {
      expect(cand.genotypeHex.startsWith('hg01')).toBe(true);
      expect(cand.traitBadges.length).toBeGreaterThanOrEqual(1);
      expect(cand.flower.hypergraph.validateManifold().valid).toBe(true);
    }
  });
});
