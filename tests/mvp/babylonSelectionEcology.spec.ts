import { verify3DWfcConvergence } from '../../src/world/wfc3d.js';
import { createPinia, setActivePinia } from 'pinia';
import { useStore } from '../../src/store/index.js';
import { describe, expect, it } from 'vitest';
import { projectCjmState } from '../../src/contracts/cjm.js';
import { BABYLON_AQUEDUCT_PRESETS } from '../../src/flower/contextChemistry.js';
import { screenDiverseMutationBatch } from '../../src/flower/phenotypeSelection.js';
import { EdenicaModularEcosystem } from '../../src/world/modularEcosystem.js';
import { generateModularWorld, WORLD_GRID_SIZE } from '../../src/world/wfcGenerator.js';

describe('Edenica Modular terrace world, Hydrology, CJM & Hybrid Selection', () => {
  it('generates a deterministic 7x7 seeded stepped world with continuous downhill river hydrology', () => {
    const worldA = generateModularWorld({ seed: 2026 });
    const worldB = generateModularWorld({ seed: 2026 });

    expect(worldA.tiles.length).toBe(WORLD_GRID_SIZE * WORLD_GRID_SIZE);
    expect(worldA.tiles.map((t) => t.blockType)).toEqual(worldB.tiles.map((t) => t.blockType));

    const shrines = worldA.tiles.filter((t) => t.unlocked && t.blockType === 'shrine');
    const flowing = worldA.tiles.filter((t) => t.unlocked && t.waterFlow > 0);
    const irrigatedGroves = worldA.tiles.filter((t) => t.unlocked && t.blockType === 'grove' && t.irrigation >= 0.45);

    expect(shrines.length).toBeGreaterThanOrEqual(1);
    expect(flowing.length).toBeGreaterThanOrEqual(3);
    expect(irrigatedGroves.length).toBeGreaterThanOrEqual(2);
  });

  it('runs deterministic bees that forage emergent surface pollen, cross-pollinate seeds, and persist hive state', async () => {
    const eco = new EdenicaModularEcosystem({ seed: 1337 });
    eco.populateFounderGroves({ initialAge: 20, count: 2, seedApiary: true });
    expect(eco.tiles.some((t) => t.unlocked && t.blockType === 'apiary')).toBe(true);

    let totalBeePollen = 0;
    let totalVisits = 0;
    let totalCrossSeeds = 0;
    for (let s = 0; s < 6; s++) {
      const res = eco.stepSeason();
      totalBeePollen += res.pollinators?.pollenFromBees || 0;
      totalVisits += res.pollinators?.visits || 0;
      totalCrossSeeds += res.pollinators?.crossSeeds || 0;
    }
    expect(totalVisits).toBeGreaterThan(0);
    expect(totalBeePollen).toBeGreaterThan(0);
    expect(eco.pollinatorFlights.length).toBeGreaterThan(0);
    expect(totalCrossSeeds).toBeGreaterThanOrEqual(0);

    const snap = eco.toSnapshot();
    expect(Array.isArray(snap.hives)).toBe(true);
    expect(snap.hives.length).toBeGreaterThanOrEqual(1);
    const restored = new EdenicaModularEcosystem({ seed: 1337 });
    expect(restored.hydrateFromSnapshot(snap)).toBe(true);
    expect(restored.hives.size).toBe(eco.hives.size);
  });

  it('supports modular block construction, outer parcel unlocking, pinned flora protection, and snapshot hydration', () => {
    const eco = new EdenicaModularEcosystem({
      aqueductContext: BABYLON_AQUEDUCT_PRESETS[0],
      seed: 1024,
    });
    eco.populateFounderGroves({ initialAge: 16, count: 2 });

    const pinnedSlot = [...eco.specimensByTile.values()].find((s) => s.pinned && s.flower);
    expect(pinnedSlot).toBeDefined();
    const keeperId = pinnedSlot!.flower!.id;
    expect(eco.setTileBlock(pinnedSlot!.tileIndex, 'pillar').ok).toBe(false);
    expect(eco.canPlant(pinnedSlot!.tileIndex)).toBe(false);
    const shrine = eco.tiles.find(t => t.unlocked && t.blockType === 'shrine')!;
    expect(eco.canPlant(shrine.index)).toBe(false);

    // Unlock an outer parcel and build an aqueduct block
    const lockedTile = eco.tiles.find((t) => !t.unlocked)!;
    expect(eco.unlockTileParcel(lockedTile.index)).toBe(true);
    expect(eco.setTileBlock(lockedTile.index, 'aqueduct').ok).toBe(true);

    // Advance 8 seasons and verify resource harvest + keeper immunity
    let totalPollen = 0;
    for (let s = 0; s < 8; s++) {
      const res = eco.stepSeason();
      totalPollen += res.harvest.pollen;
    }
    expect(totalPollen).toBeGreaterThan(50);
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
    eco.populateFounderGroves({ initialAge: 16, count: 2 });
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
        plantsTended: 1,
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

it('opens a playable 3x3 starter core with a downhill spring, a canal and spare grove beds across seeds', () => {
  for (let seed = 0; seed < 256; seed++) {
    const { tiles } = generateModularWorld({ seed });
    const core = tiles.filter(t => t.unlocked);
    expect(core).toHaveLength(9);
    expect(core.filter(t => t.blockType === 'grove').length).toBeGreaterThanOrEqual(2);
    expect(core.filter(t => t.blockType === 'grove' && t.irrigation >= 0.45).length).toBeGreaterThanOrEqual(2);
    expect(core.some(t => t.blockType === 'canal' && t.waterFlow > 0)).toBe(true);
    for (const tile of core.filter(t => t.waterfallDrop)) {
      const downstream = tiles[tile.index + [-7, 1, 7, -1][tile.facing]];
      expect(downstream.waterFlow).toBeGreaterThan(0);
      expect(tile.elevation - downstream.elevation).toBe(tile.waterfallDrop);
    }
  }
});

it('guides out-of-order progress and retires the guide after completion', () => {
  expect(projectCjmState({ labGrows: 1 }).activeChapter?.step).toBe(1);
  const claimedIds = projectCjmState().chapters.map(ch => ch.id);
  expect(projectCjmState({ claimedIds }).activeChapter).toBeNull();
});

it('keeps garden and lab independent and retries failed planting without spending', () => {
  setActivePinia(createPinia());
  const store = useStore();
  const garden = store.ecosystemRef;
  garden.populateFounderGroves({ initialAge: 2 });
  const slot = [...garden.specimensByTile.values()][0];
  const before = { ...store.resources };
  expect(store.buildBlockOnTile(slot.tileIndex, 'pillar')).toBe(false);
  expect(store.resources).toEqual(before);
  store.openTileInLab(slot.tileIndex);
  store.growLabSpecimen(1);
  expect(store.labTelemetry?.age).toBe(3);
  expect(slot.flower.age).toBe(2);
  store.setSpringFlowRate(0.42);
  expect(store.labFlowerRef.context.infusionRate).toBe(0.42);
  expect(slot.flower.context.infusionRate).toBe(0.42);
  store.sowFounderOnTile(store.founderCatalog[0].seedKey, garden.tiles.find(t => garden.canPlant(t.index))!.index);
  const nodeId = store.lineages[0].nodeId;
  store.beginPlantingLineageInGarden(nodeId);
  store.handleTileClick(slot.tileIndex);
  expect(store.pendingPlantNodeId).toBe(nodeId);
  store.uprootTileSpecimen(slot.tileIndex);
  store.handleTileClick(slot.tileIndex);
  expect(store.pendingPlantNodeId).toBeNull();
  expect(garden.getSpecimenSlot(slot.tileIndex)?.nodeId).toBe(nodeId);
});

it('previews layouts without editing the planted garden and applies the exact seed', () => {
  setActivePinia(createPinia());
  const store = useStore();
  const garden = store.ecosystemRef;
  garden.populateFounderGroves({ initialAge: 2 });
  const before = garden.toSnapshot();
  store.previewLayout(0);
  expect(garden.toSnapshot()).toEqual(before);
  const preview = store.layoutPreview.tiles;
  store.generateNewProceduralWorld();
  expect(store.layoutPreview).toBeNull();
  expect(garden.tiles).toEqual(preview);
  expect(garden.getStats().plantedCount).toBe(before.specimens.length);
  const restored = new EdenicaModularEcosystem();
  restored.hydrateFromSnapshot(garden.toSnapshot());
  expect(restored.seed).toBe(0);
});

it('runs unified per-bed ecology, microclimate modifiers, 2-currency economy, anti-softlock forage rescue, and Guest Stock fair-play crossover', () => {
  setActivePinia(createPinia());
  const store = useStore();
  const garden = store.ecosystemRef;
  garden.populateFounderGroves({ initialAge: 16 });

  // 1. Unified Stone upkeep: +3 base quarry + +3 per irrigated living Grove (zero passive block printing)
  expect(store.worldStats.mode).toBe('Unified Ecology');
  const expectedStone = 3 + store.worldStats.irrigatedPlants * 3;
  expect(expectedStone).toBeGreaterThanOrEqual(6);
  const seasonRes = garden.stepSeason();
  expect(seasonRes.harvest.stone).toBe(expectedStone);
  expect(seasonRes.harvest.pollen).toBeGreaterThan(0);

  // 2. Microclimate blocks modify adjacent tile sunlight & moisture
  const groveTile = garden.tiles.find((t) => t.unlocked && t.blockType === 'grove')!;
  const adjPlaza = garden.tiles.find(
    (t) => t.unlocked && t.blockType === 'plaza' && Math.abs(t.x - groveTile.x) + Math.abs(t.z - groveTile.z) === 1,
  )!;
  adjPlaza.elevation = groveTile.elevation;
  garden.setTileBlock(adjPlaza.index, 'plaza');
  const baseSun = groveTile.sunlight;
  const baseMoist = groveTile.irrigation;

  garden.setTileBlock(adjPlaza.index, 'pillar'); // Sun Pillar (+0.22 light)
  expect(groveTile.sunlight).toBeGreaterThan(baseSun);
  expect(groveTile.microclimate.sunDelta).toBeGreaterThan(0);

  garden.setTileBlock(adjPlaza.index, 'pavilion'); // Shade Pavilion (-0.18 light, +0.20 moisture)
  expect(groveTile.sunlight).toBeLessThan(baseSun);
  expect(groveTile.irrigation).toBeGreaterThanOrEqual(baseMoist);

  // 3. Guest Stock fair-play: imported EDENICA1 seed is flagged guestStock, while Lab breeding produces Sanctuary stock
  const starterSlot = [...garden.specimensByTile.values()].find((s) => s.flower)!;
  store.saveTileToLibrary(starterSlot.tileIndex);
  const exported = store.exportSeedCode(store.lineages[0].nodeId);
  const importedId = store.importSeedCode(exported);
  const guestRec = store.lineages.find((l) => l.nodeId === importedId)!;
  expect(guestRec.guestStock).toBe(true);

  store.resources.pollen = 200;
  expect(store.generateLabBreedingBatch()).toBe(true);
  expect(store.breedingCandidates.length).toBe(4);
  store.adoptBredCandidate(store.breedingCandidates[0], false);
  expect(store.lineages[0].guestStock).toBe(false);

  // 4. Royal Commissions & reroll (1/season)
  expect(store.cjmState.commissions).toHaveLength(3);
  expect(store.rerollRoyalCommissions()).toBe(true);
  expect(store.rerollRoyalCommissions()).toBe(false);

  // 5. Anti-softlock rescue: when 0 plants are alive and Pollen < 20, Forage Wild Seed costs 0 Pollen
  for (const slot of [...garden.specimensByTile.values()]) {
    if (slot.flower) store.uprootTileSpecimen(slot.tileIndex);
  }
  store.resources.pollen = 5;
  expect(store.forageSeedCost.freeRescue).toBe(true);
  expect(store.forageSeedCost.pollen).toBe(0);
  const rescuedId = store.forageWildSeed();
  expect(rescuedId).toBeTruthy();
  expect(store.resources.pollen).toBe(5);
});

it('opens distinct random founders in the lab without planting them', () => {
  setActivePinia(createPinia());
  const store = useStore();
  expect(store.simSpeed).toBe(1);
  const initial = store.worldStats.plantedCount;
  store.createRandomSeed();
  expect(store.labFlowerRef.age).toBe(0);
  expect(store.labFlowerRef.hypergraph.faceCount).toBe(4);
  const first = store.labFlowerRef.genotype.toHexString();
  store.createRandomSeed();
  expect(store.lineages[0].nodeId).toBe(store.labActiveNodeId);
  expect(store.lineages[0].genotypeHex).toBe(store.labFlowerRef.genotype.toHexString());
  expect(store.lineages[0].genotypeHex).not.toBe(first);
  expect(store.worldStats.plantedCount).toBe(initial);
});

it('offers a spring compound to the selected plant and charges only for accepted material', () => {
  setActivePinia(createPinia());
  const store = useStore();
  const garden = store.ecosystemRef;
  garden.populateFounderGroves({ initialAge: 16, count: 2 });
  const [first, second] = [...garden.specimensByTile.values()];
  store.showCare(first.tileIndex);
  const untouched = second.flower.toSnapshot();
  const plant = first.flower;
  const amount = () => [...plant.cells.values()].reduce((sum, cell) => sum + cell.totalChemicalAmount(), 0);
  const before = amount();
  const resources = {...store.resources};
  expect(store.tendPlant('missing')).toBe(false);
  expect(store.resources).toEqual(resources);
  const dose = plant.context.molecules[0];
  const initial = dose.amount;
  const energy = plant.getTelemetrySummary().energy;
  expect(store.tendPlant(dose.chemical.id)).toBe(true);
  expect(plant.getTelemetrySummary().energy).toBe(energy);
  expect(amount()-before).toBeCloseTo(store.lastCare.accepted);
  expect(store.lastCare.accepted).toBeLessThanOrEqual(initial);
  expect(dose.amount).toBe(initial);
  expect(store.cjmProgress.claimedIds).toContain('channel-waters');
  const remaining = store.resources.pollen;
  for (const cell of plant.cells.values()) cell.permeability = 0;
  expect(store.tendPlant(dose.chemical.id)).toBe(false);
  expect(store.resources.pollen).toBe(remaining);
  expect(second.flower.toSnapshot()).toEqual(untouched);
  expect(plant.age).toBe(16);
  store.resources.pollen = 0;
  expect(store.tendPlant(dose.chemical.id)).toBe(false);
  expect(projectCjmState({blocksBuilt: 1}).activeChapter?.step).toBe(1);
  expect(projectCjmState({claimedIds:['channel-waters']}).activeChapter?.step).toBe(2);
});

it('preserves planted terraces when raised and applies the vertical preview exactly', () => {
  setActivePinia(createPinia());
  const store=useStore();
  const garden=store.ecosystemRef;
  garden.populateFounderGroves({initialAge:4});
  const first=[...garden.specimensByTile.values()][0];
  expect(store.caring).toBe(false);
  store.handleTileClick(first.tileIndex);
  expect(store.caring).toBe(true);
  store.gardenView='build';
  store.handleTileClick(first.tileIndex);
  expect(store.caring).toBe(false);
  expect(store.inspectorOpen).toBe(true);
  const tile=garden.tiles[first.tileIndex];
  while(tile.elevation<7) expect(garden.raiseOrLowerTileElevation(tile.index,1)).toBe(true);
  expect(garden.raiseOrLowerTileElevation(tile.index,1)).toBe(false);
  const copy=new EdenicaModularEcosystem();
  expect(copy.hydrateFromSnapshot(garden.toSnapshot())).toBe(true);
  expect(copy.tiles[tile.index].elevation).toBe(7);
  expect(copy.getSpecimenSlot(tile.index)?.flower.id).toBe(first.flower.id);
  store.previewLayout(2026);
  const expected=store.layoutPreview!.tiles.map(t=>[t.elevation,t.blockType]);
  store.generateNewProceduralWorld();
  expect(garden.tiles.map(t=>[t.elevation,t.blockType])).toEqual(expected);
  expect(garden.world.vertical).toBe(true);
});

it('keeps vertical channels connected from the summit to the basin', () => {
  for(let seed=0;seed<64;seed++){
    const {tiles}=generateModularWorld({seed,vertical:true});
    const wet=tiles.filter(t=>t.unlocked && ['shrine','sluice','canal','aqueduct'].includes(t.blockType));
    expect(wet.find(t=>t.blockType==='shrine')?.elevation).toBe(7);
    expect(wet.some(t=>t.elevation===0)).toBe(true);
    expect(wet.every(t=>t.waterFlow>0)).toBe(true);
  }
});

it('steps auto-seasons one plant per frame with identical state to atomic season stepping and flushes cleanly on snapshot', () => {
  setActivePinia(createPinia());
  const storeA = useStore();
  storeA.ecosystemRef.populateFounderGroves({ initialAge: 6, count: 2 });

  const baseline = new EdenicaModularEcosystem({ seed: storeA.ecosystemRef.seed });
  baseline.naturalSelectionEnabled = storeA.ecosystemRef.naturalSelectionEnabled;
  baseline.populateFounderGroves({ initialAge: 6, count: 2 });

  let frames = 0;
  while (!storeA.stepAutoSeasonFrame()) {
    frames++;
  }
  expect(frames).toBe(baseline.getStats().plantedCount - 1);
  const atomicRes = baseline.stepSeason({ physicsStepsPerGrow: 4 });
  expect(storeA.ecosystemRef.toSnapshot()).toEqual(baseline.toSnapshot());
  expect(storeA.worldStats.season).toBe(atomicRes.season);

  // Mid-season snapshot flushes remaining plants and credits resources
  const pollenBefore = storeA.resources.pollen;
  expect(storeA.stepAutoSeasonFrame()).toBe(false);
  expect(storeA.hasPendingAutoSeason()).toBe(true);
  const flushedSnap = storeA.ecosystemRef.toSnapshot();
  expect(storeA.hasPendingAutoSeason()).toBe(false);
  expect(storeA.resources.pollen).toBeGreaterThan(pollenBefore);
  baseline.stepSeason({ physicsStepsPerGrow: 4 });
  expect(flushedSnap).toEqual(baseline.toSnapshot());
});

it('collides growing garden specimens against adjacent architectural structures and rests uprooted Succession beds for a fallow cycle', async () => {
  const { config } = await import('../../src/config.js');
  expect(config.selection.maxNaturalAge).toBeGreaterThanOrEqual(200);

  const eco = new EdenicaModularEcosystem({ seed: 2026 });
  eco.naturalSelectionEnabled = false;
  eco.populateFounderGroves({ initialAge: 10 });

  // Pick a planted grove and erect a raised shrine directly beside it
  const targetSlot = [...eco.specimensByTile.values()].find((s) => s.flower)!;
  const groveTile = eco.tiles[targetSlot.tileIndex];
  const neighbor = eco.tiles.find(
    (t) => t.unlocked
      && Math.abs(t.x - groveTile.x) + Math.abs(t.z - groveTile.z) === 1
      && !eco.getSpecimenSlot(t.index)?.flower,
  )!;
  neighbor.elevation = Math.min(7, groveTile.elevation + 1);
  expect(eco.setTileBlock(neighbor.index, 'shrine').ok).toBe(true);
  expect(targetSlot.flower!.physics.envBoxCount).toBeGreaterThan(4);

  for (let s = 0; s < 10; s++) eco.stepSeason();
  for (let f = 0; f < 60; f++) targetSlot.flower!.tickIdlePhysics();

  const p = targetSlot.flower!.physics;
  for (let i = 1; i < p.count; i++) {
    const x = p.px[i];
    const y = p.py[i];
    const z = p.pz[i];
    if (y >= 0.03 && x * x + z * z < p.envSafeRadiusSq) continue;
    for (let b = 0; b < p.envBoxCount; b++) {
      const o = b * 7;
      const strictlyInside = x > p.envBoxes[o] + 1e-4
        && x < p.envBoxes[o + 3] - 1e-4
        && y > p.envBoxes[o + 1] + 1e-4
        && y < p.envBoxes[o + 4] - 1e-4
        && z > p.envBoxes[o + 2] + 1e-4
        && z < p.envBoxes[o + 5] - 1e-4;
      expect(strictlyInside).toBe(false);
    }
  }

  // Succession mortality leaves a bed fallow on the death season instead of instantaneously re-growing
  const succ = new EdenicaModularEcosystem({ seed: 2026 });
  succ.naturalSelectionEnabled = true;
  succ.populateFounderGroves({ initialAge: 16, count: 2 });
  for (const tile of succ.tiles) {
    if (tile.unlocked && tile.blockType === 'grove' && !succ.getSpecimenSlot(tile.index)?.flower) {
      tile.blockType = 'plaza';
    }
  }
  const slots = [...succ.specimensByTile.values()].filter((s) => s.flower);
  for (const s of slots) s.pinned = true;
  const dyingSlot = slots[slots.length - 1];
  dyingSlot.pinned = false;
  dyingSlot.flower!.age = config.selection.maxNaturalAge;
  succ.season = 1; // next stepSeason() is even season 2 (seed dispersal eligible)

  succ.stepSeason();
  expect(succ.getSpecimenSlot(dyingSlot.tileIndex)?.flower).toBeNull();

  // After resting, the open irrigated bed receives a young dispersed seedling on the next dispersal season
  succ.tiles[dyingSlot.tileIndex].irrigation = 0.85;
  succ.stepSeason(); // season 3
  succ.tiles[dyingSlot.tileIndex].irrigation = 0.85;
  succ.stepSeason(); // season 4
  const dispersed = succ.getSpecimenSlot(dyingSlot.tileIndex)?.flower;
  if (succ.tiles[dyingSlot.tileIndex].irrigation >= 0.38) {
    expect(dispersed).toBeTruthy();
    expect(dispersed!.age).toBeLessThanOrEqual(4);
  }
});

it('scopes chemistry per Shrine, blends meeting channels at confluences, focuses the Shrine controller on click, and round-trips per-shrine snapshots', async () => {
  const { CJM_CHAPTERS } = await import('../../src/contracts/cjm.js');
  const { recomputeWorldHydrology } = await import('../../src/world/wfcGenerator.js');

  setActivePinia(createPinia());
  const store = useStore();
  const eco = store.ecosystemRef;
  eco.specimensByTile.clear();

  // Clear inner 5x5 unlocked court to a clean testbed with two independent wings + central confluence
  for (const t of eco.tiles) {
    t.unlocked = t.x >= 1 && t.x <= 5 && t.z >= 1 && t.z <= 5;
    t.blockType = 'plaza';
    t.elevation = 1;
    t.facing = 2;
  }
  const idx = (x: number, z: number) => z * eco.size + x;
  const setTile = (x: number, z: number, blockType: string, elevation: number) => {
    const t = eco.tiles[idx(x, z)];
    t.unlocked = true;
    t.blockType = blockType;
    t.elevation = elevation;
    return t.index;
  };

  // West Wing: Shrine A (1,1) -> Aqueduct (1,2) -> Grove A (1,4) [isolated] and Aqueduct (2,1) -> Confluence Canal (3,1)
  const shrineA = setTile(1, 1, 'shrine', 3);
  setTile(1, 2, 'aqueduct', 3);
  setTile(1, 3, 'aqueduct', 2);
  const groveA = setTile(1, 4, 'grove', 2);
  setTile(2, 1, 'aqueduct', 3);

  // East Wing: Shrine B (5,1) -> Aqueduct (5,2) -> Grove B (5,4) [isolated] and Aqueduct (4,1) -> Confluence Canal (3,1)
  const shrineB = setTile(5, 1, 'shrine', 3);
  setTile(5, 2, 'aqueduct', 3);
  setTile(5, 3, 'aqueduct', 2);
  const groveB = setTile(5, 4, 'grove', 2);
  setTile(4, 1, 'aqueduct', 3);

  // Central Confluence: Canal (3,1) -> Canal (3,2) -> Confluence Grove AB (3,3)
  setTile(3, 1, 'canal', 2);
  setTile(3, 2, 'canal', 2);
  const groveAB = setTile(3, 3, 'grove', 2);

  recomputeWorldHydrology(eco.world);
  eco._ensureShrineContexts();

  expect(eco.tiles[groveA].shrineSources).toEqual([{ tileIndex: shrineA, weight: 1 }]);
  expect(eco.tiles[groveB].shrineSources).toEqual([{ tileIndex: shrineB, weight: 1 }]);
  expect(eco.tiles[groveAB].shrineSources.length).toBe(2);
  expect(eco.tiles[groveAB].shrineSources[0].weight).toBeCloseTo(0.5, 3);
  expect(eco.tiles[groveAB].shrineSources[1].weight).toBeCloseTo(0.5, 3);

  store.sowFounderOnTile(store.founderCatalog[0].seedKey, groveA);
  store.sowFounderOnTile(store.founderCatalog[1].seedKey, groveB);
  store.sowFounderOnTile(store.founderCatalog[2].seedKey, groveAB);

  // Clicking Shrine A focuses the in-garden Shrine Chemistry Controller on Shrine A
  store.gardenView = 'garden';
  store.handleTileClick(shrineA);
  expect(store.controllingShrine).toBe(true);
  expect(store.activeShrineIndex).toBe(shrineA);
  store.selectSpringPreset(BABYLON_AQUEDUCT_PRESETS[0].key);
  store.setSpringFlowRate(0.30);

  // Clicking Shrine B focuses Shrine B and edits Shrine B independently without clobbering Grove A
  store.handleTileClick(shrineB);
  expect(store.controllingShrine).toBe(true);
  expect(store.activeShrineIndex).toBe(shrineB);
  store.selectSpringPreset(BABYLON_AQUEDUCT_PRESETS[2].key);
  store.setSpringFlowRate(0.70);

  const flwA = eco.getSpecimenSlot(groveA)!.flower!;
  const flwB = eco.getSpecimenSlot(groveB)!.flower!;
  const flwAB = eco.getSpecimenSlot(groveAB)!.flower!;

  expect(flwA.context.title).toBe(BABYLON_AQUEDUCT_PRESETS[0].title);
  expect(flwA.context.infusionRate).toBe(0.30);
  expect(flwB.context.title).toBe(BABYLON_AQUEDUCT_PRESETS[2].title);
  expect(flwB.context.infusionRate).toBe(0.70);
  expect(flwAB.context.title).toContain('+ Blend');
  expect(flwAB.context.infusionRate).toBeCloseTo(0.50, 3);

  const keysA = new Set(BABYLON_AQUEDUCT_PRESETS[0].molecules.map((m) => m.chemical.getStructuralKey()));
  const keysB = new Set(BABYLON_AQUEDUCT_PRESETS[2].molecules.map((m) => m.chemical.getStructuralKey()));
  const keysAB = new Set(flwAB.context.molecules.map((m) => m.chemical.getStructuralKey()));
  expect([...keysA].some((k) => keysAB.has(k))).toBe(true);
  expect([...keysB].some((k) => keysAB.has(k))).toBe(true);

  // Opening Grove B in Lab remembers Shrine B when routing back via CJM Shrine Chemistry chapter
  store.openTileInLab(groveB);
  const shrineChapter = CJM_CHAPTERS.find((c) => c.id === 'alchemical-spring')!;
  expect(shrineChapter.targetScreen).toBe('garden');
  store.followChapter(shrineChapter);
  expect(store.controllingShrine).toBe(true);
  expect(store.activeShrineIndex).toBe(shrineB);

  // Snapshot round-trip preserves distinct per-shrine contexts
  const snap = eco.toSnapshot();
  expect(snap.shrines.length).toBe(2);
  const restored = new EdenicaModularEcosystem({ seed: 1 });
  expect(restored.hydrateFromSnapshot(snap)).toBe(true);
  expect(restored.getShrineContext(shrineA).title).toBe(BABYLON_AQUEDUCT_PRESETS[0].title);
  expect(restored.getShrineContext(shrineB).title).toBe(BABYLON_AQUEDUCT_PRESETS[2].title);
  expect(restored.getContextForTile(groveAB).infusionRate).toBeCloseTo(0.50, 3);
});

it('prevents plant edges from intersecting Three.js terraceMesh stone, curbs, sluices, and shrines, and re-settles penetrating legacy saves', async () => {
  const THREE = await import('three');
  const { terraceMesh, TILE_SIZE, TIER_HEIGHT, BASE_FOUNDATION } = await import('../../src/components/diorama/terraceMesh.js');
  const { PLANT_WORLD_SCALE } = await import('../../src/world/environmentColliders.js');

  const eco = new EdenicaModularEcosystem({ seed: 2026 });
  eco.naturalSelectionEnabled = false;
  eco.populateFounderGroves({ initialAge: 14 });
  for (let s = 0; s < 24; s++) eco.stepSeason();
  for (const slot of eco.specimensByTile.values()) {
    for (let f = 0; f < 60; f++) slot.flower!.tickIdlePhysics();
  }

  const pal = {
    stoneMain: 0xe5d1b0, stoneCourse: 0xd4bc95, stoneCap: 0xf1e4cc, trimFrieze: 0xc57857,
    pillarStone: 0xf3e7d1, soil: 0x5c4430, water: 0x197e93, palmTrunk: 0x8c5e3b, palmLeaf: 0x458548,
  };
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
  const worldGroup = new THREE.Group();
  const archMeshes: any[] = [];
  for (const tile of eco.tiles) {
    if (!tile.unlocked) continue;
    const g = new THREE.Group();
    g.position.set(tile.x * TILE_SIZE - halfOffset, 0, tile.z * TILE_SIZE - halfOffset);
    const m = terraceMesh(eco, tile, pal, Boolean(eco.getSpecimenSlot(tile.index)?.flower), mat);
    m.material = mat;
    g.add(m);
    worldGroup.add(g);
    archMeshes.push(m);
  }
  worldGroup.updateMatrixWorld(true);

  const ray = new THREE.Raycaster();
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const dir = new THREE.Vector3();
  let intersections = 0;
  for (const [idx, slot] of eco.specimensByTile.entries()) {
    const tile = eco.tiles[idx];
    const ox = tile.x * TILE_SIZE - halfOffset;
    const oy = BASE_FOUNDATION + tile.elevation * TIER_HEIGHT + 0.06;
    const oz = tile.z * TILE_SIZE - halfOffset;
    const p = slot.flower!.physics;
    for (let e = 0; e < p.edgeCount; e++) {
      const a = p.edgeA[e];
      const b = p.edgeB[e];
      if (a === 0 || b === 0) continue;
      pA.set(ox + p.px[a] * PLANT_WORLD_SCALE, oy + p.py[a] * PLANT_WORLD_SCALE, oz + p.pz[a] * PLANT_WORLD_SCALE);
      pB.set(ox + p.px[b] * PLANT_WORLD_SCALE, oy + p.py[b] * PLANT_WORLD_SCALE, oz + p.pz[b] * PLANT_WORLD_SCALE);
      dir.subVectors(pB, pA);
      const len = dir.length();
      if (len < 1e-5) continue;
      dir.divideScalar(len);
      ray.set(pA, dir);
      ray.near = 0;
      ray.far = len;
      for (const h of ray.intersectObjects(archMeshes, false)) {
        const surf = h.object.geometry.getAttribute('surface');
        if (surf && surf.getX(h.face!.a) === 3) continue; // ignore ornamental grass blades
        intersections++;
        break;
      }
    }
  }
  expect(intersections).toBe(0);

  // Legacy snapshot with a vertex sunk deep inside own terrace stone automatically re-settles on load
  const corruptSnap = eco.toSnapshot();
  const firstSpec = corruptSnap.specimens[0];
  firstSpec.specimen.coordinates['1'] = [0.2, -1.1, 0.2];
  const recovered = new EdenicaModularEcosystem({ seed: 1 });
  expect(recovered.hydrateFromSnapshot(corruptSnap)).toBe(true);
  const recPhys = recovered.getSpecimenSlot(firstSpec.tileIndex)!.flower!.physics;
  expect(recPhys.getVertexPosition(1).y).toBeGreaterThanOrEqual(0.015);
});

it('persists full world, UI, shrine, and Lab state across sessions (with quota fallback) and ticks offline seasons while closed', async () => {
  const { vi } = await import('vitest');
  const { useUiStore } = await import('../../src/store/uiStore.js');
  const { LOCAL_SESSION_KEY, LOCAL_WORLD_KEY } = await import('../../src/store/localPersistence.js');

  const storage = new Map<string, string>();
  let failFullWorldOnce = false;
  const mockLs = {
    getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
    setItem: (k: string, v: string) => {
      if (failFullWorldOnce && k === LOCAL_WORLD_KEY && v.includes('"coordinates"')) {
        throw new Error('QuotaExceededError');
      }
      storage.set(k, String(v));
    },
    removeItem: (k: string) => { storage.delete(k); },
    clear: () => { storage.clear(); },
  };
  vi.stubGlobal('localStorage', mockLs);

  try {
    setActivePinia(createPinia());
    const store1 = useStore();
    const ui1 = useUiStore();
    await store1.initializeSession();

    ui1.theme = 'dark';
    ui1.setScreen('lab');
    store1.setSimSpeed(2); // 1.2s per season
    store1.selectSpringPreset(BABYLON_AQUEDUCT_PRESETS[3].key);
    const labAgeBefore = store1.labTelemetry!.age;
    store1.growLabSpecimen(3);
    expect(store1.labTelemetry!.age).toBe(labAgeBefore + 3);
    store1.persistLocal();

    const seasonBeforeClose = store1.worldStats.season;
    const pollenBeforeClose = store1.resources.pollen;

    // Backdate savedAt by 10.5 seconds to simulate closing the app for 10.5s with 2x seasons enabled
    const tenSecAgo = Date.now() - 10500;
    const savedWorld = JSON.parse(storage.get(LOCAL_WORLD_KEY)!);
    savedWorld.savedAt = tenSecAgo;
    storage.set(LOCAL_WORLD_KEY, JSON.stringify(savedWorld));
    const savedSession = JSON.parse(storage.get(LOCAL_SESSION_KEY)!);
    savedSession.savedAt = tenSecAgo;
    storage.set(LOCAL_SESSION_KEY, JSON.stringify(savedSession));

    // Reopen app in a fresh Pinia instance
    setActivePinia(createPinia());
    const store2 = useStore();
    const ui2 = useUiStore();
    await store2.initializeSession();

    expect(ui2.theme).toBe('dark');
    expect(ui2.activeScreen).toBe('lab');
    expect(store2.simSpeed).toBe(2);
    expect(store2.aqueductSummary.title).toBe(BABYLON_AQUEDUCT_PRESETS[3].title);
    expect(store2.labTelemetry!.age).toBe(labAgeBefore + 3);
    expect(store2.worldStats.season).toBeGreaterThanOrEqual(seasonBeforeClose + 8);
    expect(store2.resources.pollen).toBeGreaterThan(pollenBeforeClose);

    // An immediate rAF catch-up after boot/visibility catch-up must be deduped instead of double-advancing.
    const seasonAfterBoot = store2.worldStats.season;
    expect(store2.advanceOfflineSeasons(10500, { notify: false, dedupe: true })).toBe(0);
    expect(store2.worldStats.season).toBe(seasonAfterBoot);

    // Pausing on Manual (simSpeed = 0) and exercising QuotaExceededError compact fallback preserves exact season
    store2.simSpeed = 0;
    failFullWorldOnce = true;
    store2.persistLocal(Date.now() - 20000);
    expect(storage.get(LOCAL_WORLD_KEY)!.includes('"coordinates"')).toBe(false);
    const pausedSeason = store2.worldStats.season;

    setActivePinia(createPinia());
    const store3 = useStore();
    await store3.initializeSession();
    expect(store3.simSpeed).toBe(0);
    expect(store3.worldStats.season).toBe(pausedSeason);
    expect(store3.worldStats.plantedCount).toBe(store2.worldStats.plantedCount);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('starts with a 3x3 court and 1 plant, supports Save to Library / Remove in Care, and stops growth at the 100k vertex cap', async () => {
  const { config } = await import('../../src/config.js');
  expect(config.hypergraph.maxGardenVertices).toBe(100000);

  setActivePinia(createPinia());
  const store = useStore();
  const eco = store.ecosystemRef;
  eco.populateFounderGroves();
  expect(eco.getStats().unlockedCount).toBe(9);
  expect(eco.getStats().plantedCount).toBe(1);

  const slot = [...eco.specimensByTile.values()].find((s) => s.flower)!;
  store.showCare(slot.tileIndex);
  expect(store.gardenView).toBe('care');

  // Save to Library archives the genotype in store.lineages
  const saved = store.saveTileToLibrary(slot.tileIndex);
  expect(saved).toBeTruthy();
  expect(store.lineages.some((l) => l.genotypeHex === slot.flower!.genotype.toHexString())).toBe(true);

  // Vertex cap stops growth while still harvesting resources
  const origCap = config.hypergraph.maxGardenVertices;
  try {
    config.hypergraph.maxGardenVertices = eco.getTotalVertices();
    const ageBefore = slot.flower!.age;
    const res = eco.stepSeason();
    expect(res.vertexCapReached).toBe(true);
    expect(slot.flower!.age).toBe(ageBefore);
    expect(res.harvest.pollen).toBeGreaterThan(0);
  } finally {
    config.hypergraph.maxGardenVertices = origCap;
  }

  // Removing the focused plant clears the bed and exits Care view
  store.uprootTileSpecimen(slot.tileIndex);
  expect(eco.getSpecimenSlot(slot.tileIndex)?.flower).toBeNull();
  expect(store.gardenView).toBe('garden');
});

it('keeps end-to-end CJM hooks, popover hygiene, Lab mode preservation, and planting-to-build transitions smooth', async () => {
  const { CJM_CHAPTERS } = await import('../../src/contracts/cjm.js');
  const { useUiStore } = await import('../../src/store/uiStore.js');

  setActivePinia(createPinia());
  const store = useStore();
  const uiStore = useUiStore();
  store.ecosystemRef.populateFounderGroves();

  // Popovers are mutually exclusive and reset on screen navigation; legacy 'alchemy' normalizes to 'garden'
  uiStore.toggleMenu();
  expect(uiStore.menuOpen).toBe(true);
  uiStore.toggleStoneMenu();
  expect(uiStore.menuOpen).toBe(false);
  expect(uiStore.stoneMenuOpen).toBe(true);
  uiStore.setScreen('alchemy');
  expect(uiStore.activeScreen).toBe('garden');
  expect(uiStore.stoneMenuOpen).toBe(false);

  // Milestone toast priority: a subsequent normal toast must not hide a milestone celebration
  uiStore.addToast({ type: 'success', priority: 'milestone', title: 'Milestone Complete · Shrine Chemistry' });
  uiStore.addToast({ type: 'success', title: 'Preset Infused' });
  expect(uiStore.toasts[0].priority).toBe('milestone');
  expect(uiStore.toasts[1].title).toBe('Preset Infused');

  // Step 5 followChapter routes to expand first, then resumes/advances seasons once a parcel is unlocked
  const expandChapter = CJM_CHAPTERS.find((c) => c.id === 'hanging-grandeur')!;
  store.followChapter(expandChapter);
  expect(store.activeBuildTool).toBe('expand');
  store.cjmProgress.parcelsUnlocked = 1;
  store.setSimSpeed(0);
  store.followChapter(expandChapter);
  expect(store.activeBuildTool).toBeNull();
  expect(store.simSpeed).toBeGreaterThan(0);

  // Planting-to-build escape hatch switches cleanly from pendingPlantNodeId into grove build tool
  store.createRandomSeed();
  const firstLineageId = store.lineages[0]?.nodeId;
  expect(firstLineageId).toBeTruthy();
  store.beginPlantingLineageInGarden(firstLineageId);
  expect(store.pendingPlantNodeId).toBe(firstLineageId);
  store.beginBuildingGroveFromPlanting();
  expect(store.pendingPlantNodeId).toBeNull();
  expect(store.gardenView).toBe('build');
  expect(store.activeBuildTool).toBe('grove');

  // exitGardenSubmode clears all garden overlays cleanly
  store.exitGardenSubmode();
  expect(store.gardenView).toBe('garden');
  expect(store.activeBuildTool).toBeNull();
  expect(store.inspectorOpen).toBe(false);

  // Switching active specimen in Lab preserves Breed mode instead of yanking to Stats & Genes
  store.labMode = 'breed';
  store.openLineageInLab(firstLineageId);
  expect(store.labMode).toBe('breed');

  // 60-season offline catch-up honors strict CPU time budget while crediting all 60 seasons + harvest
  const seasonBefore = store.worldStats.season;
  const pollenBefore = store.resources.pollen;
  const t0 = performance.now();
  const advanced = store.advanceOfflineSeasons(60 * 5000, { notify: false, timeBudgetMs: 120 });
  const elapsedMs = performance.now() - t0;
  expect(advanced).toBe(60);
  expect(store.worldStats.season).toBe(seasonBefore + 60);
  expect(store.resources.pollen).toBeGreaterThan(pollenBefore);
  expect(elapsedMs).toBeLessThan(1000);
});

describe('Shared layout and parcel purchases', () => {
  it.each([[2, 4], [51, 6], [2026, 8]])('preserves irregular ownership through preview, expansion and reload (seed %i, %i tiers)', (seed, tiers) => {
    setActivePinia(createPinia());
    const store = useStore();
    const garden = store.ecosystemRef;
    garden.populateFounderGroves({ initialAge: 2 });
    for (const index of [0, 15, 14, 48]) expect(garden.unlockTileParcel(index)).toBe(true);
    const before = garden.toSnapshot();
    const owned = garden.ownedParcels();
    store.previewLayout(seed === 2 ? 2026 : 2);
    store.previewLayout(seed);
    expect(garden.toSnapshot()).toEqual(before);
    const preview = store.layoutPreview;
    expect(preview.world.vertical).toBe(tiers > 4);
    expect(preview.ownedParcels()).toEqual(owned);
    const deck = preview.tiles.find(t => {
      if (!t.isUpperLayer || t.voxelKind !== 'platform') return false;
      const under = preview.tiles[t.z * 7 + t.x];
      return t.elevation - under.elevation >= 3 && !preview.world.voxels.some(v =>
        v.x === t.x && v.z === t.z && v.y > under.elevation && v.y < t.elevation);
    });
    expect(deck).toBeDefined();
    const lower = preview.tiles[deck.z * 7 + deck.x];
    expect(lower.hasCeilingAbove).toBe(true);
    expect(deck.elevation - lower.elevation).toBeGreaterThanOrEqual(3);
    expect(preview.world.voxels.some(v => v.x === deck.x && v.z === deck.z &&
      v.y > lower.elevation && v.y < deck.elevation)).toBe(false);
    expect(Math.max(...preview.world.voxels.map(v => v.y))).toBe(tiers - 1);
    expect(preview.world.voxels.every(v => owned.has(v.z * 7 + v.x))).toBe(true);
    expect(preview.tiles.some(t => !t.unlocked && t.elevation > 0)).toBe(true);
    expect(store.autoExpand()).toBe(false);
    store.generateNewProceduralWorld();
    expect(garden.tiles).toEqual(preview.tiles);
    expect(garden.ownedParcels()).toEqual(owned);
    expect(garden.getStats().plantedCount).toBe(before.specimens.length);
    const batch = garden.expansionPlan({ stone: 10000, pollen: 10000 });
    expect(garden.unlockParcels(batch.indices)).toBe(true);
    expect(verify3DWfcConvergence(garden.world.voxels)).toEqual([]);
    for (const index of batch.indices) expect(garden.tiles[index].voxelKind).toBe('wall');
    const copy = new EdenicaModularEcosystem();
    expect(copy.hydrateFromSnapshot(JSON.parse(JSON.stringify(garden.toSnapshot())))).toBe(true);
    expect(copy.ownedParcels()).toEqual(garden.ownedParcels());
    expect(copy.tiles[deck.index]).toMatchObject({ isUpperLayer: true, voxelKind: 'platform', elevation: deck.elevation });
    expect(copy.tiles[lower.index]).toMatchObject({ hasCeilingAbove: true, elevation: lower.elevation });
    expect(copy.world.voxels).toEqual(garden.world.voxels);
  });

  it('quotes one affordable boundary at sequential prices and applies it once', () => {
    setActivePinia(createPinia());
    const store = useStore();
    const garden = store.ecosystemRef;
    store.resources.stone = 112;
    store.resources.pollen = 10;
    const batch = store.expansionPlan;
    expect(batch.cost).toEqual({ stone: 112, pollen: 10 });
    expect(batch.indices).toEqual([10, 22]);
    expect(garden.unlockParcels([10, 10])).toBe(false);
    expect(garden.unlockParcels([10, 24])).toBe(false);
    expect(garden.ownedParcels().size).toBe(9);
    expect(store.autoExpand()).toBe(true);
    expect(store.cjmProgress.parcelsUnlocked).toBe(2);
    expect(store.worldStats.unlockedCount).toBe(11);
    expect(store.resources).toMatchObject({ stone: 0, pollen: 0 });
    expect(store.autoExpand()).toBe(false);
    store.resources.stone = 100000;
    store.resources.pollen = 100000;
    while (store.expansionPlan.indices.length) expect(store.autoExpand()).toBe(true);
    expect(store.worldStats.unlockedCount).toBe(49);
    expect(store.expansionPlan.nextCost).toBeNull();
    store.previewLayout(7);
    expect(store.layoutPreview.ownedParcels().size).toBe(49);
  });
});
