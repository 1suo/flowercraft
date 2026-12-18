import { config } from '../config.js';
import { buildFounderLineages } from '../data/babylonSeeds.js';
import { BABYLON_AQUEDUCT_PRESETS, normalizeContext, toCanonicalContextObject } from '../flower/contextChemistry.js';
import { clamp01, DeterministicRng } from '../flower/determinism.js';
import { Flower } from '../flower/flower.js';
import { Genotype } from '../flower/genotype.js';
import { extractPhenotypeVector, phenotypeDistance } from '../flower/phenotypeSelection.js';
import { getBlockDef, MAX_ELEVATION } from './blocks.js';
import { buildGroveEnvironmentColliders } from './environmentColliders.js';
import { generateModularWorld, recomputeWorldHydrology, WORLD_GRID_SIZE } from './wfcGenerator.js';

export const GROVE_LEDGE_RADIUS = 0.44;

/**
 * Unites the procedural terraced world (`7x7` stepped alabaster & lapis terraces,
 * aqueduct rivers, waterfall sluices, pillars, pavilions, and staircases) with Edenica's
 * emergent biological `Flower` organisms (chemistry + GeneVM + closed-2-manifold hypergraph + XPBD).
 */
export class EdenicaModularEcosystem {
  constructor({ seed = 2026, vertical = false, aqueductContext = BABYLON_AQUEDUCT_PRESETS[0] } = {}) {
    this.seed = seed;
    this.aqueductContext = normalizeContext(aqueductContext);
    this.naturalSelectionEnabled = true;
    this.season = 0;
    this._rng = new DeterministicRng(seed);

    this.world = generateModularWorld({ seed, vertical, size: WORLD_GRID_SIZE });
    this.specimensByTile = new Map(); // tileIndex -> { tileIndex, nodeId, pinned, plantedSeason, soilEnrichment, flower }
    this.history = [];
    this.recentEvents = [];
    this._pendingSeason = null;
  }

  hasPendingSeason() {
    return this._pendingSeason !== null;
  }

  _flushPendingSeason() {
    while (this._pendingSeason) {
      this.stepSeasonIncremental();
    }
  }

  get tiles() {
    return this.world.tiles;
  }

  get size() {
    return this.world.size;
  }

  getSpecimenSlot(tileIndex) {
    return this.specimensByTile.get(tileIndex) || null;
  }

  setAqueductContext(nextContext) {
    this._flushPendingSeason();
    this.aqueductContext = normalizeContext(nextContext);
    for (const slot of this.specimensByTile.values()) {
      if (slot.flower) {
        slot.flower.setContext(this.aqueductContext);
      }
    }
    this._logEvent(`Summit spring infused with ${this.aqueductContext.title}`);
  }

  /**
   * Populates unlocked Grove beds in a freshly generated world with founder Edenica specimens.
   */
  populateFounderGroves({ initialAge = 16, onRegisterLineage = null } = {}) {
    this._pendingSeason = null;
    this.specimensByTile.clear();
    const founders = buildFounderLineages();
    const unlockedGroves = this.tiles
      .filter((t) => t.unlocked && t.blockType === 'grove')
      .sort((a, b) => (b.elevation * 2 + b.irrigation) - (a.elevation * 2 + a.irrigation));

    const count = Math.min(5, unlockedGroves.length, founders.length);
    for (let i = 0; i < count; i++) {
      const tile = unlockedGroves[i];
      const founder = founders[i];
      const flower = new Flower({
        name: founder.name,
        genotype: founder.genotypeHex,
        context: this.aqueductContext,
        generation: 0,
        ledgeRadius: GROVE_LEDGE_RADIUS,
      });
      this.syncFlowerEnvironment(tile.index, flower);
      flower.grow(initialAge, {
        terraceLight: tile.sunlight,
        terraceMoisture: Math.max(0.55, tile.irrigation),
        physicsStepsPerGrow: 10,
      });

      let nodeId = flower.id;
      if (typeof onRegisterLineage === 'function') {
        const reg = onRegisterLineage({
          name: founder.name,
          genotypeHex: founder.genotypeHex,
          context: this.aqueductContext,
          generation: 0,
          parentIds: [],
          flower,
        });
        if (reg?.nodeId) nodeId = reg.nodeId;
      }

      this.placeSpecimenOnTile(tile.index, flower, {
        nodeId,
        pinned: i === 0,
      });
    }

    this._recordHistory();
  }

  /**
   * Regenerates a brand-new seeded Hanging Gardens layout while optionally
   * replanting existing living flowers onto the new world's Grove beds!
   */
  regenerateWorld(newSeed = Date.now(), { keepExistingFlora = true, vertical = this.world.vertical } = {}) {
    this._flushPendingSeason();
    const preserved = keepExistingFlora
      ? [...this.specimensByTile.values()].filter((s) => s.flower)
      : [];

    const nextWorld = generateModularWorld({ seed: newSeed, vertical, size: WORLD_GRID_SIZE });
    if (preserved.length > nextWorld.tiles.filter(t => t.unlocked && t.blockType === 'grove').length) return false;
    this.seed = newSeed;
    this._rng = new DeterministicRng(newSeed);
    this.world = nextWorld;
    this.specimensByTile.clear();

    if (preserved.length > 0) {
      const targetGroves = this.tiles
        .filter((t) => t.unlocked && t.blockType === 'grove')
        .sort((a, b) => b.elevation - a.elevation);

      preserved.slice(0, targetGroves.length).forEach((entry, idx) => {
        const tile = targetGroves[idx];
        this.placeSpecimenOnTile(tile.index, entry.flower, {
          nodeId: entry.nodeId,
          pinned: entry.pinned,
        });
      });
    } else if (!keepExistingFlora) {
      this.populateFounderGroves({ initialAge: 16 });
    }

    this._logEvent('Generated new procedural Hanging Gardens architecture');
    this._recordHistory();
    return true;
  }

  syncFlowerEnvironment(tileIndex, flower) {
    if (!flower?.physics) return;
    flower.physics.ledgeRadius = GROVE_LEDGE_RADIUS;
    flower.physics.setEnvironmentColliders(buildGroveEnvironmentColliders(this.world, tileIndex));
  }

  _syncAllEnvironmentColliders() {
    for (const slot of this.specimensByTile.values()) {
      if (slot.flower) {
        this.syncFlowerEnvironment(slot.tileIndex, slot.flower);
      }
    }
  }

  canPlant(tileIndex) {
    const tile = this.tiles[tileIndex];
    return tile?.unlocked && tile.blockType === 'grove' && !this.specimensByTile.get(tileIndex)?.flower;
  }

  placeSpecimenOnTile(tileIndex, flower, { nodeId = null, pinned = false } = {}) {
    this._flushPendingSeason();
    if (!this.canPlant(tileIndex)) return false;
    this.syncFlowerEnvironment(tileIndex, flower);
    this.specimensByTile.set(tileIndex, {
      tileIndex,
      nodeId: nodeId || flower.id,
      pinned: Boolean(pinned),
      plantedSeason: this.season,
      soilEnrichment: this.specimensByTile.get(tileIndex)?.soilEnrichment || 0,
      flower,
    });
    return true;
  }

  /**
   * Places a modular architectural, hydrological, or botanical block at `tileIndex`
   * and recomputes river flow, waterfall sluice cascades, and grove irrigation!
   */
  setTileBlock(tileIndex, blockType, explicitFacing = null) {
    this._flushPendingSeason();
    const tile = this.tiles[tileIndex];
    if (!tile || !tile.unlocked) return { ok: false, reason: 'Parcel is locked' };
    const def = getBlockDef(blockType);
    if (!def) return { ok: false, reason: 'Unknown block type' };

    if (this.specimensByTile.get(tileIndex)?.flower) {
      return { ok: false, reason: 'Uproot the plant before replacing its grove.' };
    }
    if (tile.blockType === 'shrine' && def.id !== 'shrine'
      && !this.tiles.some(t => t !== tile && t.unlocked && t.blockType === 'shrine')) {
      return { ok: false, reason: 'Build another spring before replacing your last one.' };
    }
    if (!def.canHoldFlower && this.specimensByTile.has(tileIndex)) {
      this.specimensByTile.delete(tileIndex);
    }

    tile.blockType = def.id;

    if (explicitFacing !== null) {
      tile.facing = explicitFacing & 3;
    } else if (def.id === 'stair' || def.id === 'sluice' || def.id === 'shrine') {
      // Auto-orient toward lowest neighbor
      const dirs = [
        { dir: 0, dx: 0, dz: -1 },
        { dir: 1, dx: 1, dz: 0 },
        { dir: 2, dx: 0, dz: 1 },
        { dir: 3, dx: -1, dz: 0 },
      ];
      let bestDir = tile.facing;
      let lowest = tile.elevation + 1;
      for (const d of dirs) {
        const nx = tile.x + d.dx;
        const nz = tile.z + d.dz;
        if (nx < 0 || nz < 0 || nx >= this.size || nz >= this.size) continue;
        const nb = this.tiles[nz * this.size + nx];
        if (nb.elevation < lowest) {
          lowest = nb.elevation;
          bestDir = d.dir;
        }
      }
      tile.facing = bestDir;
    }

    recomputeWorldHydrology(this.world);
    this._syncAllEnvironmentColliders();
    return { ok: true, tile };
  }

  rotateTile(tileIndex) {
    this._flushPendingSeason();
    const tile = this.tiles[tileIndex];
    if (!tile || !tile.unlocked) return false;
    tile.facing = (tile.facing + 1) & 3;
    recomputeWorldHydrology(this.world);
    this._syncAllEnvironmentColliders();
    return true;
  }

  raiseOrLowerTileElevation(tileIndex, delta) {
    this._flushPendingSeason();
    const tile = this.tiles[tileIndex];
    if (!tile || !tile.unlocked) return false;
    const next = Math.max(0, Math.min(MAX_ELEVATION, tile.elevation + delta));
    if (next === tile.elevation) return false;
    tile.elevation = next;
    recomputeWorldHydrology(this.world);
    this._syncAllEnvironmentColliders();
    return true;
  }

  unlockTileParcel(tileIndex) {
    this._flushPendingSeason();
    const tile = this.tiles[tileIndex];
    if (!tile || tile.unlocked) return false;
    tile.unlocked = true;
    recomputeWorldHydrology(this.world);
    this._syncAllEnvironmentColliders();
    this._logEvent(`Unlocked outer terrace parcel (${tile.x + 1}, ${tile.z + 1})`);
    return true;
  }

  togglePin(tileIndex) {
    const slot = this.specimensByTile.get(tileIndex);
    if (!slot?.flower) return false;
    slot.pinned = !slot.pinned;
    return slot.pinned;
  }

  uprootSpecimen(tileIndex, reason = 'composted into grove soil') {
    this._flushPendingSeason();
    const slot = this.specimensByTile.get(tileIndex);
    if (!slot?.flower) return false;
    const oldName = slot.flower.name;
    const nextEnrichment = clamp01((slot.soilEnrichment || 0) + 0.25);
    this.specimensByTile.set(tileIndex, {
      tileIndex,
      nodeId: null,
      pinned: false,
      plantedSeason: this.season,
      soilEnrichment: nextEnrichment,
      flower: null,
    });
    this._logEvent(`${oldName} ${reason}`);
    return true;
  }

  /**
   * Advances one plant step of an in-progress or newly started season so live 60 FPS
   * auto-seasons spread multi-plant growth across consecutive frames without blocking.
   */
  stepSeasonIncremental({ onNaturalBirth = null, onComplete = null } = {}) {
    if (!this._pendingSeason) {
      this.season++;
      recomputeWorldHydrology(this.world);

      let waterGain = 8; // Base river dew
      let floraGain = 0;
      let stoneGain = 6; // Base quarry yield

      for (const tile of this.tiles) {
        if (!tile.unlocked) continue;
        const def = getBlockDef(tile.blockType);
        const flowFactor = def.waterConductive ? Math.max(0.25, tile.waterFlow) : 1.0;
        waterGain += def.yieldPerSeason.water * flowFactor;
        stoneGain += def.yieldPerSeason.stone;
        if (tile.blockType !== 'grove') {
          floraGain += def.yieldPerSeason.flora * flowFactor;
        }
      }

      // Step occupied groves from highest elevation down to lowest (0)
      const activeGroves = [...this.specimensByTile.values()]
        .filter((s) => s.flower && this.tiles[s.tileIndex]?.unlocked && this.tiles[s.tileIndex]?.blockType === 'grove')
        .sort((a, b) => this.tiles[b.tileIndex].elevation - this.tiles[a.tileIndex].elevation);

      const exudateByTile = new Map();
      const outlets = new Uint8Array(this.tiles.length);
      for (const slot of activeGroves) {
        for (const index of this.tiles[slot.tileIndex].upstreamIndices) outlets[index]++;
      }

      this._pendingSeason = {
        waterGain,
        floraGain,
        stoneGain,
        activeGroves,
        exudateByTile,
        outlets,
        cursor: 0,
        onNaturalBirth,
        onComplete,
      };
    }

    const job = this._pendingSeason;
    if (job.cursor < job.activeGroves.length) {
      const slot = job.activeGroves[job.cursor++];
      if (slot.flower && this.specimensByTile.get(slot.tileIndex)?.flower === slot.flower) {
        const tile = this.tiles[slot.tileIndex];
        const cascade = new Map();
        for (const upIdx of tile.upstreamIndices) {
          const upEx = job.exudateByTile.get(upIdx);
          if (!upEx) continue;
          for (const [sk, entry] of upEx.entries()) {
            const cur = cascade.get(sk);
            if (cur) cur.amount = Math.min(5, cur.amount + entry.amount * 0.5 / job.outlets[upIdx]);
            else cascade.set(sk, { chemical: entry.chemical, amount: entry.amount * 0.5 / job.outlets[upIdx] });
          }
        }

        const effectiveMoisture = clamp01(tile.irrigation + (slot.soilEnrichment || 0) * 0.2 + tile.prestigeBonus * 0.25);
        slot.soilEnrichment = (slot.soilEnrichment || 0) * 0.9;

        slot.flower.grow(1, {
          terraceLight: tile.sunlight,
          terraceMoisture: effectiveMoisture,
          upstreamCascade: cascade,
          physicsStepsPerGrow: 8,
        });

        if (slot.flower.exudateBuffer.size > 0 && tile.irrigation > 0.35) {
          job.exudateByTile.set(tile.index, new Map(slot.flower.exudateBuffer));
        }

        // Cultivated beds turn reliable irrigation into construction income.
        if (!this.naturalSelectionEnabled && tile.irrigation >= 0.45) job.stoneGain += 2;

        const prestigeMult = 1 + tile.prestigeBonus;
        const bloomMult = 0.6 + slot.flower.fitness.reproductiveBloom * 0.9;
        job.floraGain += (8 + slot.flower.fitness.score * 14) * prestigeMult * bloomMult;
      }

      if (job.cursor < job.activeGroves.length) {
        return { done: false, result: null };
      }
    }

    // Clear pending marker before post-growth turnover/dispersal mutations
    this._pendingSeason = null;

    // Natural selection: withering on severely dry/maladapted groves & seed dispersal into empty irrigated groves
    if (this.naturalSelectionEnabled) {
      const uprootedThisSeason = new Set();
      for (const slot of job.activeGroves) {
        if (slot.pinned || !slot.flower || this.specimensByTile.get(slot.tileIndex)?.flower !== slot.flower) continue;
        const flw = slot.flower;
        const starved = flw.age >= 14 && flw.fitness.vitality < config.selection.starvationThreshold;
        const senescent = flw.age >= config.selection.maxNaturalAge;
        if (starved || senescent) {
          this.uprootSpecimen(
            slot.tileIndex,
            starved ? 'withered from low irrigation' : 'completed natural lifecycle',
          );
          uprootedThisSeason.add(slot.tileIndex);
        }
      }

      const openIrrigatedGroves = this.tiles.filter(
        (t) => t.unlocked
          && t.blockType === 'grove'
          && t.irrigation >= 0.38
          && !uprootedThisSeason.has(t.index)
          && !this.specimensByTile.get(t.index)?.flower,
      );

      if (openIrrigatedGroves.length > 0 && this.season % 2 === 0) {
        const fertile = job.activeGroves.filter(
          (s) => this.specimensByTile.get(s.tileIndex)?.flower === s.flower && s.flower
            && s.flower.age >= config.selection.matureAge
            && (s.flower.fitness.score >= 0.48 || s.pinned),
        );

        if (fertile.length > 0) {
          const targetTile = this._rng.pick(openIrrigatedGroves);
          const sortedParents = fertile
            .slice()
            .sort((a, b) => (b.flower.fitness.score + (b.pinned ? 0.2 : 0)) - (a.flower.fitness.score + (a.pinned ? 0.2 : 0)));
          const parentA = sortedParents[0];
          const parentB = sortedParents.length > 1 && this._rng.chance(0.6) ? sortedParents[1] : null;

          let childGeno = parentB
            ? Genotype.crossover(parentA.flower.genotype, parentB.flower.genotype, this._rng)
            : parentA.flower.genotype.clone();
          childGeno = childGeno.mutate({ stride: 'explore', rng: this._rng });

          const nextGen = Math.max(parentA.flower.generation, parentB?.flower?.generation || 0) + 1;
          const parentIds = [parentA.nodeId, parentB?.nodeId].filter(Boolean);

          const seedling = new Flower({
            genotype: childGeno,
            context: this.aqueductContext,
            generation: nextGen,
            parentIds,
            ledgeRadius: GROVE_LEDGE_RADIUS,
          });
          this.syncFlowerEnvironment(targetTile.index, seedling);
          seedling.grow(2, {
            terraceLight: targetTile.sunlight,
            terraceMoisture: targetTile.irrigation,
            physicsStepsPerGrow: 8,
          });

          let newNodeId = seedling.id;
          if (typeof job.onNaturalBirth === 'function') {
            const reg = job.onNaturalBirth({
              tileIndex: targetTile.index,
              flower: seedling,
              genotypeHex: childGeno.toHexString(),
              context: this.aqueductContext,
              generation: nextGen,
              parentIds,
            });
            if (reg?.nodeId) newNodeId = reg.nodeId;
          }

          this.placeSpecimenOnTile(targetTile.index, seedling, { nodeId: newNodeId, pinned: false });
          this._logEvent(
            `${seedling.name} (G${nextGen}) took root in irrigated Grove (${targetTile.x + 1},${targetTile.z + 1})`,
          );
        }
      }
    }

    this._recordHistory();
    const result = {
      season: this.season,
      harvest: {
        water: Math.round(job.waterGain),
        flora: Math.round(job.floraGain),
        stone: Math.round(job.stoneGain),
      },
    };
    if (typeof job.onComplete === 'function') {
      job.onComplete(result);
    }
    return { done: true, result };
  }

  /**
   * Advances one Edenica season:
   * 1. Computes architectural & hydrological resource harvest (`water`, `flora`, `stone`).
   * 2. Steps planted Grove organisms top-down (`highest first`), routing upstream leached
   *    chromophores into downstream groves and applying Pavilion/Pillar prestige bonuses.
   * 3. Executes natural selection turnover & cross-pollinated seed dispersal into open irrigated Groves.
   */
  stepSeason({ onNaturalBirth = null } = {}) {
    this._flushPendingSeason();
    let finalResult = null;
    while (!finalResult) {
      const step = this.stepSeasonIncremental({ onNaturalBirth });
      if (step.done) finalResult = step.result;
    }
    return finalResult;
  }

  _logEvent(message) {
    this.recentEvents.unshift({ season: this.season, message, at: Date.now() });
    if (this.recentEvents.length > 16) this.recentEvents.length = 16;
  }

  _recordHistory() {
    const stats = this.getStats();
    this.history.push({
      season: this.season,
      meanFitness: stats.meanFitness,
      diversity: stats.diversity,
      irrigatedGroves: stats.irrigatedGroveCount,
    });
    if (this.history.length > 32) this.history.shift();
  }

  getStats() {
    const unlockedTiles = this.tiles.filter((t) => t.unlocked);
    const groves = unlockedTiles.filter((t) => t.blockType === 'grove');
    const irrigatedGroves = groves.filter((t) => t.irrigation >= 0.45);
    const waterTiles = unlockedTiles.filter((t) => t.waterFlow > 0);
    const livingSlots = [...this.specimensByTile.values()].filter(
      (s) => s.flower && this.tiles[s.tileIndex]?.unlocked && this.tiles[s.tileIndex]?.blockType === 'grove',
    );

    let fitSum = 0;
    let maxGen = 0;
    const vectors = [];

    for (const s of livingSlots) {
      fitSum += s.flower.fitness.score;
      if (s.flower.generation > maxGen) maxGen = s.flower.generation;
      vectors.push(extractPhenotypeVector(s.flower));
    }

    let distSum = 0;
    let pairs = 0;
    for (let i = 0; i < vectors.length; i++) {
      for (let j = i + 1; j < vectors.length; j++) {
        distSum += phenotypeDistance(vectors[i], vectors[j]);
        pairs++;
      }
    }

    return {
      season: this.season,
      unlockedCount: unlockedTiles.length,
      totalTiles: this.tiles.length,
      groveCount: groves.length,
      irrigatedGroveCount: irrigatedGroves.length,
      plantedCount: livingSlots.length,
      flowingWaterTiles: waterTiles.length,
      meanFitness: livingSlots.length ? Number((fitSum / livingSlots.length).toFixed(3)) : 0,
      highestGeneration: maxGen,
      mode: this.naturalSelectionEnabled ? 'Succession' : 'Cultivation',
      irrigatedPlants: livingSlots.filter(s => this.tiles[s.tileIndex].irrigation >= 0.45).length,
      nurserySlots: groves.filter(t => t.irrigation >= 0.38 && !this.specimensByTile.get(t.index)?.flower).length,
      diversity: pairs ? Number(clamp01((distSum / pairs) * 2.4).toFixed(3)) : 0,
    };
  }

  toSnapshot() {
    this._flushPendingSeason();
    return {
      version: 'edenica-modular-1',
      seed: this.seed,
      vertical: this.world.vertical,
      season: this.season,
      naturalSelectionEnabled: this.naturalSelectionEnabled,
      aqueductContext: toCanonicalContextObject(this.aqueductContext),
      tiles: this.tiles.map((t) => ({
        index: t.index,
        x: t.x,
        z: t.z,
        elevation: t.elevation,
        blockType: t.blockType,
        facing: t.facing,
        unlocked: t.unlocked,
      })),
      specimens: [...this.specimensByTile.values()]
        .filter((s) => s.flower)
        .map((s) => ({
          tileIndex: s.tileIndex,
          nodeId: s.nodeId,
          pinned: s.pinned,
          plantedSeason: s.plantedSeason,
          soilEnrichment: Number((s.soilEnrichment || 0).toFixed(3)),
          specimen: s.flower.toSnapshot({ includeCoordinates: true }),
        })),
    };
  }

  hydrateFromSnapshot(snap) {
    this._pendingSeason = null;
    if (!snap || snap.version !== 'edenica-modular-1' || !Array.isArray(snap.tiles)) return false;
    if (snap.tiles.length !== this.tiles.length) return false;

    this.seed = Number.isFinite(Number(snap.seed)) ? Number(snap.seed) : 2026;
    this.world.vertical = snap.vertical === true;
    this.season = Math.max(0, Number(snap.season) || 0);
    this.naturalSelectionEnabled = snap.naturalSelectionEnabled !== false;
    if (snap.aqueductContext) {
      this.aqueductContext = normalizeContext(snap.aqueductContext);
    }

    for (let i = 0; i < snap.tiles.length; i++) {
      const src = snap.tiles[i];
      const dst = this.tiles[i];
      dst.elevation = Math.max(0, Math.min(MAX_ELEVATION, Math.trunc(Number(src.elevation)) || 0));
      dst.blockType = getBlockDef(src.blockType).id;
      dst.facing = (Number(src.facing) || 0) & 3;
      dst.unlocked = Boolean(src.unlocked);
    }

    recomputeWorldHydrology(this.world);
    this.specimensByTile.clear();

    if (Array.isArray(snap.specimens)) {
      for (const item of snap.specimens) {
        const idx = Number(item?.tileIndex);
        if (!Number.isInteger(idx) || idx < 0 || idx >= this.tiles.length) continue;
        if (!item.specimen) continue;
        const flw = Flower.fromSnapshot(item.specimen, { ledgeRadius: GROVE_LEDGE_RADIUS });
        this.specimensByTile.set(idx, {
          tileIndex: idx,
          nodeId: item.nodeId || flw.id,
          pinned: Boolean(item.pinned),
          plantedSeason: Number(item.plantedSeason) || 0,
          soilEnrichment: clamp01(Number(item.soilEnrichment) || 0),
          flower: flw,
        });
      }
    }

    this._syncAllEnvironmentColliders();
    this._recordHistory();
    return true;
  }
}
