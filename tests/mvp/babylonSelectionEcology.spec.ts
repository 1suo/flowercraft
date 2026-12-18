import { describe, expect, it } from 'vitest';
import { projectCjmState } from '../../src/contracts/cjm.js';
import { BABYLON_AQUEDUCT_PRESETS } from '../../src/flower/contextChemistry.js';
import { screenDiverseMutationBatch } from '../../src/flower/phenotypeSelection.js';
import { EdenicaModularEcosystem } from '../../src/world/modularEcosystem.js';
import { generateModularWorld, WORLD_GRID_SIZE } from '../../src/world/wfcGenerator.js';

describe('Edenica Modular WFC World, Hydrology, CJM & Hybrid Selection', () => {
  it('generates a deterministic 7x7 Noise + WFC stepped world with continuous downhill river hydrology', () => {
    const worldA = generateModularWorld({ seed: 2026 });
    const worldB = generateModularWorld({ seed: 2026 });

    expect(worldA.tiles.length).toBe(WORLD_GRID_SIZE * WORLD_GRID_SIZE);
    expect(worldA.tiles.map((t) => t.blockType)).toEqual(worldB.tiles.map((t) => t.blockType));

    const shrines = worldA.tiles.filter((t) => t.unlocked && t.blockType === 'shrine');
    const flowing = worldA.tiles.filter((t) => t.unlocked && t.waterFlow > 0);
    const irrigatedGroves = worldA.tiles.filter((t) => t.unlocked && t.blockType === 'grove' && t.irrigation >= 0.45);

    expect(shrines.length).toBeGreaterThanOrEqual(1);
    expect(flowing.length).toBeGreaterThanOrEqual(4);
    expect(irrigatedGroves.length).toBeGreaterThanOrEqual(2);
  });

  it('supports modular block construction, outer parcel unlocking, pinned flora protection, and snapshot hydration', () => {
    const eco = new EdenicaModularEcosystem({
      aqueductContext: BABYLON_AQUEDUCT_PRESETS[0],
      seed: 1024,
    });
    eco.populateFounderGroves({ initialAge: 16 });

    const pinnedSlot = [...eco.specimensByTile.values()].find((s) => s.pinned && s.flower);
    expect(pinnedSlot).toBeDefined();
    const keeperId = pinnedSlot!.flower!.id;

    // Unlock an outer parcel and build an aqueduct block
    const lockedTile = eco.tiles.find((t) => !t.unlocked)!;
    expect(eco.unlockTileParcel(lockedTile.index)).toBe(true);
    expect(eco.setTileBlock(lockedTile.index, 'aqueduct').ok).toBe(true);

    // Advance 8 seasons and verify resource harvest + keeper immunity
    let totalWater = 0;
    for (let s = 0; s < 8; s++) {
      const res = eco.stepSeason();
      totalWater += res.harvest.water;
    }
    expect(totalWater).toBeGreaterThan(50);
    expect(eco.getSpecimenSlot(pinnedSlot!.tileIndex)?.flower?.id).toBe(keeperId);

    // Snapshot round-trip preserves entire 7x7 modular world + planted organisms
    const snap = eco.toSnapshot();
    expect(snap.version).toBe('edenica-modular-1');
    const restored = new EdenicaModularEcosystem({ seed: 1 });
    expect(restored.hydrateFromSnapshot(snap)).toBe(true);
    expect(restored.season).toBe(eco.season);
    expect(restored.getStats().plantedCount).toBe(eco.getStats().plantedCount);
    expect(restored.getStats().unlockedCount).toBe(eco.getStats().unlockedCount);
  });

  it('projects CJM chapters and screens 2-parent artificial selection batches into 4 diverse mature candidates', () => {
    const eco = new EdenicaModularEcosystem({ seed: 88 });
    eco.populateFounderGroves({ initialAge: 16 });
    const occupied = [...eco.specimensByTile.values()].filter((s) => s.flower);

    const candidates = screenDiverseMutationBatch({
      primaryParentGenotype: occupied[0].flower!.genotype,
      secondaryParentGenotype: occupied[1].flower!.genotype,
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

    const cjm = projectCjmState(
      {
        blocksBuilt: 2,
        labGrows: 1,
        bredGenerations: 1,
        alchemyInfusions: 1,
        parcelsUnlocked: 1,
      },
      { ...eco.getStats(), season: 4 },
    );
    expect(cjm.completedCount).toBe(5);
    expect(cjm.level).toBeGreaterThanOrEqual(5);
  });
});
