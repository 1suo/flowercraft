import { config } from '../config.js';
import { buildFounderLineages } from '../data/babylonSeeds.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  generateAqueductContext,
  normalizeContext,
  serializeCanonicalContext,
  toCanonicalContextObject,
} from '../flower/contextChemistry.js';
import { clamp01, DeterministicRng } from '../flower/determinism.js';
import { Flower } from '../flower/flower.js';
import { Genotype } from '../flower/genotype.js';
import { extractPhenotypeVector, phenotypeDistance } from '../flower/phenotypeSelection.js';
import { getBlockDef, MAX_ELEVATION, parcelUnlockCost } from './blocks.js';
import { buildGroveEnvironmentColliders } from './environmentColliders.js';
import { hydrateHives, serializeHives, stepPollinators, syncHives } from './pollinators.js';
import { sync3DVoxelsWithTiles, verify3DWfcConvergence, WFC_PROTOS } from './wfc3d.js';
import { generateModularWorld, recomputeWorldHydrology, WORLD_GRID_SIZE } from './wfcGenerator.js';
import { normalizeLocationId, VALID_CASTLE_ARCHETYPES } from './locations.js';

export const GROVE_LEDGE_RADIUS = 0.86;

function restoreArchitecture(world, savedTiles) {
  delete world.voxels;
  for (const tile of world.tiles) {
    delete tile.voxelKind;
    delete tile.conn6;
    delete tile.cap6;
  }
  if (!world.vertical && !savedTiles.some(t => Array.isArray(t?.voxelColumn))) return;

  const voxels = [];
  for (const tile of world.tiles.slice(0, world.size ** 2)) {
    const column = savedTiles[tile.index]?.voxelColumn;
    if (!tile.unlocked || !Array.isArray(column)) continue;
    for (let y = 0; y <= MAX_ELEVATION; y++) {
      if (column[y] == null) continue;
      const proto = WFC_PROTOS.find(p => p.id === column[y]);
      if (!proto || proto.module === 'air') return;
      voxels.push({ x: tile.x, z: tile.z, y, protoId: proto.id,
        module: proto.module, facing: proto.facing, mountMask: proto.mountMask });
    }
  }
  if (voxels.length) {
    const hasCustomStacked = world.tiles.length > world.size ** 2;
    if (!hasCustomStacked && verify3DWfcConvergence(voxels).length) return;
    world.voxels = sync3DVoxelsWithTiles(voxels, []);
  } else {
    // Older saves only identify playable surfaces. Never overlay a different seed layout.
    for (const initialUnlockedRadius of [1, 2]) {
      const candidate = generateModularWorld({ seed: world.seed, vertical: true, initialUnlockedRadius });
      if (candidate.tiles.length !== world.tiles.length) continue;
      if (!candidate.tiles.every((t, i) => {
        const saved = world.tiles[i];
        return t.unlocked === saved.unlocked && (!t.unlocked ||
          (t.x === saved.x && t.z === saved.z && t.elevation === saved.elevation));
      })) continue;
      world.voxels = candidate.voxels;
      break;
    }
  }
  syncSurfaceMasks(world);
}

function syncSurfaceMasks(world) {
  for (const tile of world.tiles) {
    if (!tile.unlocked) continue;
    const v = world.voxels?.find(v => v.x === tile.x && v.z === tile.z && v.y === tile.elevation);
    if (v) Object.assign(tile, { voxelKind: v.module, conn6: v.conn6, cap6: v.cap6 });
  }
}

function blendShrineContexts(weightedEntries) {
  if (!weightedEntries.length) return normalizeContext(BABYLON_AQUEDUCT_PRESETS[0]);
  if (weightedEntries.length === 1) return weightedEntries[0].context;

  const firstCtx = weightedEntries[0].context;
  const firstSerial = serializeCanonicalContext(firstCtx);
  if (weightedEntries.every((e) => serializeCanonicalContext(e.context) === firstSerial)) {
    return firstCtx;
  }

  let totalWeight = 0;
  for (const e of weightedEntries) totalWeight += e.weight;
  if (!(totalWeight > 0)) return firstCtx;

  let infusionRate = 0;
  const byKey = new Map();
  for (const { context, weight } of weightedEntries) {
    const w = weight / totalWeight;
    infusionRate += context.infusionRate * w;
    for (const { chemical, amount } of context.molecules) {
      const sk = chemical.getStructuralKey();
      const cur = byKey.get(sk);
      if (cur) cur.amount += amount * w;
      else byKey.set(sk, { chemical, amount: amount * w });
    }
  }

  const molecules = [...byKey.values()]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 16)
    .map((m) => ({ chemical: m.chemical, amount: Math.max(0.01, Number(m.amount.toFixed(4))) }));

  return normalizeContext({
    key: 'blended',
    title: `${firstCtx.title} + Blend`,
    subtitle: `Blended from ${weightedEntries.length} shrines`,
    infusionRate,
    molecules,
  });
}

/**
 * Unites the procedural terraced world (`7x7` stepped alabaster & lapis terraces,
 * aqueduct rivers, waterfall sluices, pillars, pavilions, and staircases) with Edenica's
 * emergent biological `Flower` organisms (chemistry + GeneVM + closed-2-manifold hypergraph + XPBD).
 */
export class EdenicaModularEcosystem {
  constructor({ seed = 2026, vertical = false, initialUnlockedRadius, parcels, minimumGroves, noiseScale = 0.5, noiseStrength, floatingAiriness, locationId, archetype, heightPreset, aqueductContext = BABYLON_AQUEDUCT_PRESETS[0] } = {}) {
    this.seed = seed;
    this.locationId = normalizeLocationId(locationId);
    this.aqueductContext = normalizeContext(aqueductContext);
    this.shrineContexts = new Map(); // shrine tileIndex -> normalizedContext
    this._tileContextCache = null;
    this.naturalSelectionEnabled = true;
    this.season = 0;
    this._rng = new DeterministicRng(seed);

    this.world = generateModularWorld({
      seed,
      vertical,
      parcels,
      minimumGroves,
      noiseScale,
      ...(Number.isFinite(noiseStrength) ? { noiseStrength } : {}),
      ...(Number.isFinite(floatingAiriness) ? { floatingAiriness } : {}),
      size: WORLD_GRID_SIZE,
      ...(initialUnlockedRadius ? { initialUnlockedRadius } : {}),
      ...(locationId ? { locationId: this.locationId } : {}),
      ...(archetype && archetype !== 'auto' ? { archetype } : {}),
      ...(heightPreset && heightPreset !== 'balanced' ? { heightPreset } : {}),
    });
    this._ensureShrineContexts(this.aqueductContext);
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

  getUnlockedShrines() {
    return this.tiles
      .filter((t) => t.unlocked && getBlockDef(t.blockType).waterSource)
      .sort((a, b) => (b.elevation - a.elevation) || (a.index - b.index));
  }

  _ensureShrineContexts(defaultContext = this.aqueductContext) {
    const shrines = this.getUnlockedShrines();
    const validIndices = new Set(shrines.map((t) => t.index));
    for (const idx of [...this.shrineContexts.keys()]) {
      if (!validIndices.has(idx)) this.shrineContexts.delete(idx);
    }

    for (const shrine of shrines) {
      if (this.shrineContexts.has(shrine.index)) continue;
      if (this.shrineContexts.size === 0) {
        this.shrineContexts.set(shrine.index, normalizeContext(defaultContext));
      } else {
        const usedKeys = new Set([...this.shrineContexts.values()].map((c) => c.key));
        const unusedPreset = BABYLON_AQUEDUCT_PRESETS.find((p) => !usedKeys.has(p.key));
        const fresh = unusedPreset
          ? normalizeContext(unusedPreset)
          : generateAqueductContext(this.seed * 31 + shrine.index + 1);
        this.shrineContexts.set(shrine.index, fresh);
      }
    }

    if (shrines.length > 0) {
      this.aqueductContext = this.shrineContexts.get(shrines[0].index) || normalizeContext(defaultContext);
    }
    this._tileContextCache = null;
  }

  _nearestShrineIndex(tile) {
    const shrines = this.getUnlockedShrines();
    if (!shrines.length || !tile) return null;
    let best = shrines[0];
    let bestDist = Math.hypot(best.x - tile.x, best.z - tile.z);
    for (let i = 1; i < shrines.length; i++) {
      const s = shrines[i];
      const d = Math.hypot(s.x - tile.x, s.z - tile.z);
      if (d < bestDist - 1e-6) {
        bestDist = d;
        best = s;
      }
    }
    return best.index;
  }

  getShrineContext(tileIndex) {
    if (this.shrineContexts.has(tileIndex)) {
      return this.shrineContexts.get(tileIndex);
    }
    const primary = this.getUnlockedShrines()[0];
    return (primary && this.shrineContexts.get(primary.index)) || this.aqueductContext;
  }

  tileReceivesFromShrine(tileIndex, shrineIndex) {
    const tile = this.tiles[tileIndex];
    if (!tile || !Number.isInteger(shrineIndex)) return false;
    if (tile.index === shrineIndex) return true;
    const sources = (tile.shrineSources || []).filter((s) => this.shrineContexts.has(s.tileIndex) && s.weight > 0);
    if (sources.length > 0) {
      return sources.some((s) => s.tileIndex === shrineIndex);
    }
    return this._nearestShrineIndex(tile) === shrineIndex;
  }

  getShrineFedGroves(shrineIndex) {
    return this.tiles.filter(
      (t) => t.unlocked
        && t.blockType === 'grove'
        && (t.shrineSources || []).some((s) => s.tileIndex === shrineIndex && s.weight > 0),
    );
  }

  getContextForTile(tileIndex) {
    const tile = this.tiles[tileIndex];
    if (!tile) return this.aqueductContext;
    if (tile.unlocked && getBlockDef(tile.blockType).waterSource) {
      return this.getShrineContext(tile.index);
    }
    if (!this._tileContextCache) this._tileContextCache = new Map();
    if (this._tileContextCache.has(tile.index)) {
      return this._tileContextCache.get(tile.index);
    }

    const sources = (tile.shrineSources || []).filter((s) => this.shrineContexts.has(s.tileIndex) && s.weight > 0);
    let resolved;
    if (sources.length === 1) {
      resolved = this.shrineContexts.get(sources[0].tileIndex);
    } else if (sources.length > 1) {
      resolved = blendShrineContexts(
        sources.map((s) => ({ context: this.shrineContexts.get(s.tileIndex), weight: s.weight })),
      );
    } else {
      const nearestIdx = this._nearestShrineIndex(tile);
      resolved = nearestIdx !== null ? this.getShrineContext(nearestIdx) : this.aqueductContext;
    }

    this._tileContextCache.set(tile.index, resolved);
    return resolved;
  }

  _syncSpecimenContexts({ changedShrineIndex = null } = {}) {
    this._tileContextCache = null;
    for (const slot of this.specimensByTile.values()) {
      if (!slot.flower) continue;
      const nextCtx = this.getContextForTile(slot.tileIndex);
      const changed = serializeCanonicalContext(slot.flower.context) !== serializeCanonicalContext(nextCtx);
      const fedByTarget = changedShrineIndex !== null && this.tileReceivesFromShrine(slot.tileIndex, changedShrineIndex);
      if (changed || fedByTarget) {
        slot.flower.setContext(nextCtx);
      }
    }
  }

  setShrineContext(tileIndex, nextContext) {
    this._flushPendingSeason();
    const normalized = normalizeContext(nextContext);
    const tile = this.tiles[tileIndex];
    const targetShrine = tile?.unlocked && getBlockDef(tile.blockType).waterSource
      ? tile
      : this.getUnlockedShrines()[0] || null;

    if (!targetShrine) {
      this.aqueductContext = normalized;
      this._syncSpecimenContexts();
      this._logEvent(`Summit spring infused with ${normalized.title}`);
      return normalized;
    }

    this.shrineContexts.set(targetShrine.index, normalized);
    const primary = this.getUnlockedShrines()[0];
    if (primary) {
      this.aqueductContext = this.shrineContexts.get(primary.index) || normalized;
    }
    this._syncSpecimenContexts({ changedShrineIndex: targetShrine.index });
    this._logEvent(`Shrine (${targetShrine.x + 1},${targetShrine.z + 1}) infused with ${normalized.title}`);
    return normalized;
  }

  setAqueductContext(nextContext) {
    this._flushPendingSeason();
    this.aqueductContext = normalizeContext(nextContext);
    for (const shrine of this.getUnlockedShrines()) {
      this.shrineContexts.set(shrine.index, this.aqueductContext);
    }
    this._tileContextCache = null;
    for (const slot of this.specimensByTile.values()) {
      if (slot.flower) {
        slot.flower.setContext(this.getContextForTile(slot.tileIndex));
      }
    }
    this._logEvent(`Summit spring infused with ${this.aqueductContext.title}`);
  }

  /**
   * Populates unlocked Grove beds in a freshly generated world with founder Edenica specimens.
   * Defaults to 1 pinned starter plant so players grow, earn resources/seeds, and expand sequentially.
   */
  populateFounderGroves({ initialAge = 12, count: requestedCount = 1, seedApiary = false, onRegisterLineage = null } = {}) {
    this._pendingSeason = null;
    this.specimensByTile.clear();
    const founders = buildFounderLineages();
    const unlockedGroves = this.tiles
      .filter((t) => t.unlocked && t.blockType === 'grove')
      .sort((a, b) => (b.elevation * 2 + b.irrigation) - (a.elevation * 2 + a.irrigation));

    const count = Math.min(Math.max(1, requestedCount), unlockedGroves.length, founders.length);
    for (let i = 0; i < count; i++) {
      const tile = unlockedGroves[i];
      const founder = founders[i];
      const tileContext = this.getContextForTile(tile.index);
      const flower = new Flower({
        name: founder.name,
        genotype: founder.genotypeHex,
        context: tileContext,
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
          context: tileContext,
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

    if (seedApiary && !this.tiles.some((t) => t.unlocked && t.blockType === 'apiary')) {
      const plaza = this.tiles
        .filter((t) => t.unlocked && t.blockType === 'plaza')
        .sort((a, b) => (Math.abs(a.x - 3) + Math.abs(a.z - 3)) - (Math.abs(b.x - 3) + Math.abs(b.z - 3)))[0];
      if (plaza) plaza.blockType = 'apiary';
    }
    syncHives(this);

    this._recordHistory();
  }

  setLocation(id) {
    this.locationId = normalizeLocationId(id);
    return this.locationId;
  }

  /**
   * Regenerates a brand-new seeded Hanging Gardens layout while optionally
   * replanting existing living flowers onto the new world's Grove beds!
   */
  regenerateWorld(newSeed = Date.now(), { keepExistingFlora = true, vertical = this.world.vertical, initialUnlockedRadius, previewWorld, locationId, archetype, heightPreset } = {}) {
    this._flushPendingSeason();
    const preserved = keepExistingFlora
      ? [...this.specimensByTile.values()].filter((s) => s.flower)
      : [];

    const prevOrderedContexts = this.getUnlockedShrines().map((s) => this.getShrineContext(s.index));
    const nextLocationId = locationId ?? previewWorld?.locationId;
    const nextWorld = previewWorld ?? generateModularWorld({
      seed: newSeed, vertical, initialUnlockedRadius,
      minimumGroves: preserved.length,
      parcels: initialUnlockedRadius ? undefined : this.ownedParcels(),
      ...(nextLocationId ? { locationId: normalizeLocationId(nextLocationId) } : {}),
      ...(archetype && archetype !== 'auto' ? { archetype } : {}),
      ...(heightPreset && heightPreset !== 'balanced' ? { heightPreset } : {}),
    });
    if (preserved.length > nextWorld.tiles.filter(t => t.unlocked && t.blockType === 'grove').length) return false;
    this.seed = newSeed;
    if (nextLocationId) this.locationId = normalizeLocationId(nextLocationId);
    this._rng = new DeterministicRng(newSeed);
    this.world = nextWorld;
    this.shrineContexts.clear();
    const nextShrines = this.getUnlockedShrines();
    nextShrines.forEach((shrine, i) => {
      if (prevOrderedContexts[i]) {
        this.shrineContexts.set(shrine.index, prevOrderedContexts[i]);
      }
    });
    this._ensureShrineContexts(prevOrderedContexts[0] || this.aqueductContext);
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
      this._syncSpecimenContexts();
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
   * Non-mutating placement & hydrology predictor for build previews and hover hints.
   */
  previewBlockPlacement(tileIndex, blockType) {
    const tile = this.tiles[tileIndex];
    if (!tile) {
      return {
        ok: false,
        reason: 'Invalid tile',
        isWaterBlock: false,
        willConnectWater: false,
        willIrrigate: false,
        nearbyWaterCount: 0,
        waterHint: '',
        flowFrom: null,
      };
    }

    const def = getBlockDef(blockType);
    if (!def) {
      return {
        ok: false,
        reason: 'Unknown block type',
        isWaterBlock: false,
        willConnectWater: false,
        willIrrigate: false,
        nearbyWaterCount: 0,
        waterHint: '',
        flowFrom: null,
      };
    }

    let ok = true;
    let reason = '';
    if (!tile.unlocked) {
      ok = false;
      reason = 'Parcel is locked';
    } else if (this.specimensByTile.get(tileIndex)?.flower) {
      ok = false;
      reason = 'Uproot the plant before replacing its grove.';
    } else if (
      tile.blockType === 'shrine'
      && def.id !== 'shrine'
      && !this.tiles.some((t) => t !== tile && t.unlocked && t.blockType === 'shrine')
    ) {
      ok = false;
      reason = 'Build another spring before replacing your last one.';
    }

    const isWaterBlock = Boolean(def.waterConductive);
    const sameColUnlocked = this.tiles.filter(
      (t) => t.unlocked && t.index !== tile.index && t.x === tile.x && t.z === tile.z,
    );

    let nearbyWaterCount = 0;
    let bestDropFeederElev = -1;
    let bestDropFeeder = null;
    let hasLevelFeeder = false;
    let bestLevelFeeder = null;
    let bestIrrigateFeeder = null;
    let bestIrrigateScore = -1;

    for (const nb of this.tiles) {
      if (!nb.unlocked || nb.index === tile.index) continue;
      const dx = Math.abs(nb.x - tile.x);
      const dz = Math.abs(nb.z - tile.z);
      if (dx > 1 || dz > 1) continue;

      const nbDef = getBlockDef(nb.blockType);
      const nbHasWater = nb.waterFlow > 0 || Boolean(nbDef.waterSource);
      if (!nbHasWater) continue;

      const dy = Math.abs(nb.elevation - tile.elevation);
      const inWaterfallMist = (nb.waterfallDrop || 0) > 0
        && tile.elevation <= nb.elevation + 1
        && tile.elevation >= nb.elevation - nb.waterfallDrop - 1;
      if (dy <= 3 || inWaterfallMist) {
        nearbyWaterCount += 1;
        const dist = dx + dz;
        const distWeight = dist === 0 ? 1.15 : dist === 1 ? 1.0 : 0.65;
        const splashBonus = nb.blockType === 'sluice' ? 0.25 : 0;
        const score = (Math.max(nb.waterFlow || 0, nbDef.waterSource ? 1 : 0) * distWeight)
          + splashBonus
          + (nb.elevation >= tile.elevation ? 0.15 : 0);
        if (score > bestIrrigateScore) {
          bestIrrigateScore = score;
          bestIrrigateFeeder = nb;
        }
      }

      // Cardinal water-flow feeder check (physically unobstructed downhill/level reach)
      if (dx + dz === 1 && nb.elevation >= tile.elevation) {
        const blockedByHigherStacked = sameColUnlocked.some(
          (other) => other.elevation > tile.elevation && other.elevation <= nb.elevation,
        );
        if (!blockedByHigherStacked) {
          if (nb.elevation > tile.elevation) {
            if (
              nb.elevation > bestDropFeederElev
              || (nb.elevation === bestDropFeederElev && (nb.waterFlow || 0) > (bestDropFeeder?.waterFlow || 0))
            ) {
              bestDropFeederElev = nb.elevation;
              bestDropFeeder = nb;
            }
          } else {
            hasLevelFeeder = true;
            if (!bestLevelFeeder || (nb.waterFlow || 0) > (bestLevelFeeder.waterFlow || 0)) {
              bestLevelFeeder = nb;
            }
          }
        }
      }
    }

    let willConnectWater = false;
    let willIrrigate = nearbyWaterCount > 0;
    let waterHint = '';
    let flowFeeder = null;

    if (def.id === 'shrine') {
      willConnectWater = true;
      willIrrigate = true;
      waterHint = 'Creates a new spring source ✓';
      flowFeeder = null;
    } else if (isWaterBlock) {
      if (bestDropFeederElev >= 0) {
        willConnectWater = true;
        willIrrigate = true;
        waterHint = `Waterfall drop from Tier ${bestDropFeederElev + 1} ✓`;
        flowFeeder = bestDropFeeder;
      } else if (hasLevelFeeder) {
        willConnectWater = true;
        willIrrigate = true;
        waterHint = 'Water connects here ✓';
        flowFeeder = bestLevelFeeder;
      } else {
        willConnectWater = false;
        willIrrigate = false;
        waterHint = 'No higher water nearby — lower tier or link from Shrine';
        flowFeeder = null;
      }
    } else if (def.id === 'grove') {
      willIrrigate = nearbyWaterCount > 0;
      waterHint = willIrrigate
        ? 'Irrigated by nearby water ✓'
        : 'Dry spot — build Aqueduct/Canal next to it';
      flowFeeder = willIrrigate ? (bestDropFeeder || bestLevelFeeder || bestIrrigateFeeder) : null;
    } else if (willIrrigate) {
      flowFeeder = bestDropFeeder || bestLevelFeeder || bestIrrigateFeeder;
    }

    const flowFrom = flowFeeder
      ? { x: flowFeeder.x, z: flowFeeder.z, elevation: flowFeeder.elevation }
      : null;

    return {
      ok,
      reason,
      isWaterBlock,
      willConnectWater,
      willIrrigate,
      nearbyWaterCount,
      waterHint,
      flowFrom,
    };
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
    } else if (def.id === 'stair' || def.id === 'aqueduct' || def.id === 'sluice' || def.id === 'canal' || def.id === 'shrine') {
      const dirs = [
        { dir: 0, dx: 0, dz: -1 },
        { dir: 1, dx: 1, dz: 0 },
        { dir: 2, dx: 0, dz: 1 },
        { dir: 3, dx: -1, dz: 0 },
      ];
      const neighborsInDir = (d) => {
        const nx = tile.x + d.dx;
        const nz = tile.z + d.dz;
        if (nx < 0 || nz < 0 || nx >= this.size || nz >= this.size) return [];
        return this.tiles.filter((t) => t.unlocked && t.x === nx && t.z === nz);
      };

      if (def.id === 'stair') {
        // Stairs rise toward their back face `(facing + 2) & 3`:
        // orient AWAY from the highest adjacent elevation step, or toward lowest neighbor if no higher step exists.
        let bestHigherDir = null;
        let highestElev = tile.elevation;
        let bestLowerDir = null;
        let lowestElev = tile.elevation;
        for (const d of dirs) {
          for (const nb of neighborsInDir(d)) {
            if (nb.elevation > highestElev) {
              highestElev = nb.elevation;
              bestHigherDir = (d.dir + 2) & 3;
            }
            if (nb.elevation < lowestElev) {
              lowestElev = nb.elevation;
              bestLowerDir = d.dir;
            }
          }
        }
        if (bestHigherDir !== null) {
          tile.facing = bestHigherDir;
        } else if (bestLowerDir !== null) {
          tile.facing = bestLowerDir;
        }
      } else {
        // Water blocks (`aqueduct`, `sluice`, `canal`, `shrine`):
        // prefer facing toward the lowest adjacent downhill/level water-conductive neighbor,
        // falling back to the lowest unlocked neighbor so spillways align naturally.
        let bestWaterDir = null;
        let lowestWaterElev = tile.elevation + 1;
        let bestAnyDir = null;
        let lowestAnyElev = tile.elevation + 1;
        for (const d of dirs) {
          const cands = neighborsInDir(d);
          if (!cands.length) continue;
          // Highest unlocked neighbor at <= tile.elevation matches unobstructed 3D gravity flow
          let reachable = null;
          let lowestInCol = cands[0];
          for (const nb of cands) {
            if (nb.elevation < lowestInCol.elevation) lowestInCol = nb;
            if (nb.elevation <= tile.elevation && (!reachable || nb.elevation > reachable.elevation)) {
              reachable = nb;
            }
          }
          const target = reachable || lowestInCol;
          if (target.elevation <= tile.elevation && getBlockDef(target.blockType).waterConductive) {
            if (target.elevation < lowestWaterElev) {
              lowestWaterElev = target.elevation;
              bestWaterDir = d.dir;
            }
          }
          if (target.elevation < lowestAnyElev) {
            lowestAnyElev = target.elevation;
            bestAnyDir = d.dir;
          }
        }
        if (bestWaterDir !== null) {
          tile.facing = bestWaterDir;
        } else if (bestAnyDir !== null) {
          tile.facing = bestAnyDir;
        }
      }
    }

    recomputeWorldHydrology(this.world);
    this._ensureShrineContexts();
    this._syncSpecimenContexts();
    this._syncAllEnvironmentColliders();
    return { ok: true, tile };
  }

  rotateTile(tileIndex) {
    this._flushPendingSeason();
    const tile = this.tiles[tileIndex];
    if (!tile || !tile.unlocked) return false;
    tile.facing = (tile.facing + 1) & 3;
    recomputeWorldHydrology(this.world);
    this._syncSpecimenContexts();
    this._syncAllEnvironmentColliders();
    return true;
  }

  raiseOrLowerTileElevation(tileIndex, delta) {
    this._flushPendingSeason();
    const tile = this.tiles[tileIndex];
    if (!tile || !tile.unlocked) return false;
    const prev = tile.elevation;
    const next = Math.max(0, Math.min(MAX_ELEVATION, prev + delta));
    if (next === prev) return false;

    const sameColOthers = this.tiles.filter(
      (t) => t.unlocked && t.index !== tile.index && t.x === tile.x && t.z === tile.z,
    );
    const lo = Math.min(prev, next);
    const hi = Math.max(prev, next);
    if (sameColOthers.some((t) => t.elevation >= lo && t.elevation <= hi)) {
      return false;
    }

    tile.elevation = next;

    if (Array.isArray(this.world.voxels)) {
      const hasHigherStacked = sameColOthers.some((t) => t.elevation > prev);
      let nextVoxels = this.world.voxels;
      if (next > prev) {
        const existingY = new Set(
          nextVoxels.filter((v) => v.x === tile.x && v.z === tile.z).map((v) => v.y),
        );
        const additions = [];
        for (let y = prev + 1; y <= next; y++) {
          if (!existingY.has(y)) {
            additions.push({ x: tile.x, z: tile.z, y, module: 'wall', protoId: 'wall' });
          }
        }
        if (additions.length) {
          nextVoxels = [...nextVoxels, ...additions];
        }
      } else {
        nextVoxels = nextVoxels.filter((v) => {
          if (v.x !== tile.x || v.z !== tile.z) return true;
          if (v.y <= next) return true;
          if (hasHigherStacked && v.y > prev) return true;
          return false;
        });
        if (!nextVoxels.some((v) => v.x === tile.x && v.z === tile.z && v.y === next)) {
          nextVoxels = [...nextVoxels, { x: tile.x, z: tile.z, y: next, module: 'wall', protoId: 'wall' }];
        }
      }
      this.world.voxels = sync3DVoxelsWithTiles(nextVoxels, []);
      syncSurfaceMasks(this.world);
    }

    recomputeWorldHydrology(this.world);
    this._ensureShrineContexts();
    this._syncSpecimenContexts();
    this._syncAllEnvironmentColliders();
    return true;
  }

  canAddSkyBridge(tileIndex) {
    const baseTile = this.tiles[tileIndex];
    if (!baseTile) {
      return { ok: false, reason: 'Invalid terrace tile.' };
    }
    if (!baseTile.unlocked) {
      return { ok: false, reason: 'Unlock this outer terrace parcel first.' };
    }
    if (baseTile.index >= this.size * this.size || baseTile.isUpperLayer) {
      return { ok: false, reason: 'Choose a lower court terrace to span a Sky Deck above.' };
    }
    if (baseTile.elevation + 3 > MAX_ELEVATION) {
      return { ok: false, reason: 'Not enough sky headroom above this high terrace.' };
    }
    const hasUpper = this.tiles.some(
      (t) => t.unlocked && t.index !== baseTile.index && t.x === baseTile.x && t.z === baseTile.z && t.elevation > baseTile.elevation,
    );
    if (hasUpper) {
      return { ok: false, reason: 'A Sky Deck already spans above this terrace.' };
    }
    return { ok: true, deckY: Math.min(MAX_ELEVATION, baseTile.elevation + 3), reason: '' };
  }

  addSkyBridgeAt(tileIndex) {
    this._flushPendingSeason();
    const check = this.canAddSkyBridge(tileIndex);
    if (!check.ok) return { ok: false, reason: check.reason };

    const baseTile = this.tiles[tileIndex];
    const deckY = check.deckY;
    baseTile.hasCeilingAbove = true;

    const newTile = {
      index: this.tiles.length,
      x: baseTile.x,
      z: baseTile.z,
      elevation: deckY,
      unlocked: true,
      blockType: 'plaza',
      facing: 0,
      waterFlow: 0,
      irrigation: 0,
      sunlight: 0.96,
      waterConnections: [false, false, false, false],
      upstreamIndices: [],
      shrineSources: [],
      prestigeBonus: 0.12,
      voxelKind: 'platform',
      isUpperLayer: true,
      hasCeilingAbove: false,
    };
    this.world.tiles.push(newTile);

    let nextVoxels;
    if (Array.isArray(this.world.voxels)) {
      nextVoxels = this.world.voxels.filter(
        (v) => !(v.x === baseTile.x && v.z === baseTile.z && v.y > baseTile.elevation && v.y <= deckY),
      );
    } else {
      nextVoxels = [];
      for (const t of this.tiles) {
        if (!t.unlocked || t === newTile) continue;
        if (t.index < this.size * this.size) {
          for (let y = 0; y <= t.elevation; y++) {
            nextVoxels.push({ x: t.x, z: t.z, y, module: 'wall', protoId: 'wall', facing: 0, mountMask: 0 });
          }
        } else {
          nextVoxels.push({
            x: t.x,
            z: t.z,
            y: t.elevation,
            module: t.voxelKind || 'platform',
            protoId: t.voxelKind === 'platform' ? 'platform_span_0' : 'wall',
            facing: t.facing || 0,
            mountMask: 0,
          });
        }
      }
    }

    const cardinalOffsets = [
      { dx: 0, dz: -1 },
      { dx: 1, dz: 0 },
      { dx: 0, dz: 1 },
      { dx: -1, dz: 0 },
    ];
    const hasAdjacentSupportAtDeck = cardinalOffsets.some(({ dx, dz }) =>
      nextVoxels.some((v) => v.x === baseTile.x + dx && v.z === baseTile.z + dz && v.y === deckY),
    );

    if (!hasAdjacentSupportAtDeck) {
      for (let y = baseTile.elevation + 1; y <= deckY - 1; y++) {
        nextVoxels.push({
          x: baseTile.x,
          z: baseTile.z,
          y,
          module: 'column',
          protoId: 'column',
          facing: 0,
          mountMask: 0,
        });
      }
    }

    nextVoxels.push({
      x: baseTile.x,
      z: baseTile.z,
      y: deckY,
      module: 'platform',
      protoId: 'platform_span_0',
      facing: 0,
      mountMask: 0,
    });

    this.world.voxels = sync3DVoxelsWithTiles(nextVoxels, []);
    syncSurfaceMasks(this.world);

    recomputeWorldHydrology(this.world);
    this._ensureShrineContexts();
    this._syncSpecimenContexts();
    this._syncAllEnvironmentColliders();
    this._logEvent(`Built aerial Sky Deck above (${baseTile.x + 1},${baseTile.z + 1}) at Tier ${deckY + 1}`);
    return { ok: true, tile: newTile };
  }

  captureBuildSnapshot() {
    return {
      tileStates: this.tiles.map((t) => ({
        index: t.index,
        x: t.x,
        z: t.z,
        unlocked: t.unlocked,
        elevation: t.elevation,
        blockType: t.blockType,
        facing: t.facing,
        isUpperLayer: Boolean(t.isUpperLayer),
        hasCeilingAbove: Boolean(t.hasCeilingAbove),
        voxelKind: t.voxelKind,
      })),
      voxels: Array.isArray(this.world.voxels) ? this.world.voxels.map((v) => ({ ...v })) : null,
    };
  }

  restoreBuildSnapshot(snap) {
    if (!snap || !Array.isArray(snap.tileStates)) return false;
    this._flushPendingSeason();

    const targetLen = snap.tileStates.length;
    if (this.tiles.length > targetLen) {
      for (let i = targetLen; i < this.tiles.length; i++) {
        if (this.specimensByTile.get(i)?.flower) {
          return false;
        }
      }
      for (let i = targetLen; i < this.tiles.length; i++) {
        this.specimensByTile.delete(i);
      }
      this.world.tiles.length = targetLen;
    } else if (this.tiles.length < targetLen) {
      for (let i = this.tiles.length; i < targetLen; i++) {
        const st = snap.tileStates[i];
        this.world.tiles.push({
          index: st.index,
          x: st.x,
          z: st.z,
          elevation: Math.max(0, Math.min(MAX_ELEVATION, st.elevation)),
          unlocked: Boolean(st.unlocked),
          blockType: getBlockDef(st.blockType).id,
          facing: (st.facing || 0) & 3,
          waterFlow: 0,
          irrigation: 0,
          sunlight: 0.96,
          waterConnections: [false, false, false, false],
          upstreamIndices: [],
          shrineSources: [],
          prestigeBonus: 0,
          isUpperLayer: Boolean(st.isUpperLayer),
          hasCeilingAbove: Boolean(st.hasCeilingAbove),
          ...(st.voxelKind ? { voxelKind: st.voxelKind } : {}),
        });
      }
    }

    for (const st of snap.tileStates) {
      const tile = this.tiles[st.index];
      if (!tile) continue;
      const hasLivingSpecimen = Boolean(this.specimensByTile.get(st.index)?.flower);
      tile.unlocked = hasLivingSpecimen ? true : Boolean(st.unlocked);
      tile.elevation = Math.max(0, Math.min(MAX_ELEVATION, st.elevation));
      tile.blockType = hasLivingSpecimen ? 'grove' : getBlockDef(st.blockType).id;
      tile.facing = (st.facing || 0) & 3;
      if (st.isUpperLayer !== undefined) tile.isUpperLayer = Boolean(st.isUpperLayer);
      if (st.hasCeilingAbove !== undefined) tile.hasCeilingAbove = Boolean(st.hasCeilingAbove);
      if (st.voxelKind !== undefined) tile.voxelKind = st.voxelKind;
      else delete tile.voxelKind;
    }
    if (Array.isArray(snap.voxels)) {
      this.world.voxels = sync3DVoxelsWithTiles(snap.voxels.map((v) => ({ ...v })), []);
      syncSurfaceMasks(this.world);
    } else if (snap.voxels === null && this.world.voxels) {
      delete this.world.voxels;
      for (const tile of this.tiles) {
        delete tile.voxelKind;
        delete tile.conn6;
        delete tile.cap6;
      }
    }
    recomputeWorldHydrology(this.world);
    this._ensureShrineContexts();
    this._syncSpecimenContexts();
    this._syncAllEnvironmentColliders();
    return true;
  }

  ownedParcels() {
    return new Set(this.tiles.slice(0, this.size ** 2).filter(t => t.unlocked).map(t => t.index));
  }

  parcelCost(index, count = this.ownedParcels().size) {
    const { x, z } = this.tiles[index];
    const center = Math.floor(this.size / 2);
    return parcelUnlockCost(Math.abs(x - center) + Math.abs(z - center), count);
  }

  expansionPlan(resources) {
    const owned = this.ownedParcels();
    const frontier = this.tiles.slice(0, this.size ** 2)
      .filter(t => !t.unlocked && this.tiles.some(n => owned.has(n.index)
        && Math.abs(n.x - t.x) + Math.abs(n.z - t.z) === 1))
      .sort((a, b) => this.parcelCost(a.index, owned.size).stone - this.parcelCost(b.index, owned.size).stone
        || a.index - b.index);
    const indices = [];
    const cost = { stone: 0, pollen: 0 };
    for (const tile of frontier) {
      const price = this.parcelCost(tile.index, owned.size + indices.length);
      if (cost.stone + price.stone > resources.stone || cost.pollen + price.pollen > resources.pollen) break;
      cost.stone += price.stone;
      cost.pollen += price.pollen;
      indices.push(tile.index);
    }
    return { indices, cost, nextCost: frontier.length ? this.parcelCost(frontier[0].index, owned.size) : null };
  }

  unlockTileParcel(tileIndex) {
    return this.unlockParcels([tileIndex]);
  }

  unlockParcels(indices) {
    if (!indices.length || new Set(indices).size !== indices.length
      || indices.some(i => !Number.isInteger(i) || i >= this.size ** 2 || !this.tiles[i] || this.tiles[i].unlocked)) return false;
    this._flushPendingSeason();
    for (const index of indices) this.tiles[index].unlocked = true;
    if (this.world.voxels) {
      const additions = indices.flatMap(i => {
        const { x, z, elevation } = this.tiles[i];
        return Array.from({ length: elevation + 1 }, (_, y) => ({ x, z, y, module: 'wall', protoId: 'wall' }));
      });
      const joined = sync3DVoxelsWithTiles([...this.world.voxels, ...additions], []);
      // Legacy courts may require open air beside a purchased parcel.
      if (!verify3DWfcConvergence(joined).length) {
        this.world.voxels = joined;
        syncSurfaceMasks(this.world);
      }
    }
    recomputeWorldHydrology(this.world);
    this._ensureShrineContexts();
    this._syncSpecimenContexts();
    this._syncAllEnvironmentColliders();
    this._logEvent(`Unlocked ${indices.length} terrace parcel(s)`);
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

  _hydrologySignature() {
    let h = 2166136261;
    const tiles = this.tiles;
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const bt = t.blockType || '';
      const code = (t.unlocked ? 1 : 0)
        | ((t.elevation & 15) << 1)
        | ((t.facing & 3) << 5)
        | (((bt.charCodeAt(0) || 0) & 31) << 7)
        | (((bt.charCodeAt(1) || 0) & 31) << 12);
      h = Math.imul(h ^ code, 16777619);
    }
    return h >>> 0;
  }

  _ensureHydrologyCurrent() {
    const sig = this._hydrologySignature();
    if (this._hydrologySig === sig) return;
    recomputeWorldHydrology(this.world);
    this._hydrologySig = sig;
  }

  /**
   * Advances one plant step of an in-progress or newly started season so live 60 FPS
   * auto-seasons spread multi-plant growth across consecutive frames without blocking.
   */
  stepSeasonIncremental({ onNaturalBirth = null, onComplete = null, physicsStepsPerGrow = 8 } = {}) {
    if (!this._pendingSeason) {
      this.season++;
      this._ensureHydrologyCurrent();

      let pollenGain = 0;
      let stoneGain = 4; // Base quarry trickle (keeps browser/dev mode playable without Stars)

      for (const tile of this.tiles) {
        if (!tile.unlocked) continue;
        const def = getBlockDef(tile.blockType);
        const flowFactor = def.waterConductive ? Math.max(0.25, tile.waterFlow) : 1.0;
        stoneGain += def.yieldPerSeason.stone || 0;
        if (tile.blockType !== 'grove') {
          pollenGain += (def.yieldPerSeason.pollen || 0) * flowFactor;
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
        pollenGain,
        stoneGain,
        activeGroves,
        exudateByTile,
        outlets,
        cursor: 0,
        physicsStepsPerGrow,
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

        const maxGardenVertices = config.hypergraph.maxGardenVertices || 100000;
        if (this.getTotalVertices() < maxGardenVertices) {
          slot.flower.grow(1, {
            terraceLight: tile.sunlight,
            terraceMoisture: effectiveMoisture,
            upstreamCascade: cascade,
            physicsStepsPerGrow: job.physicsStepsPerGrow ?? 8,
          });
        } else {
          job.vertexCapReached = true;
        }

        if (slot.flower.exudateBuffer.size > 0 && tile.irrigation > 0.35) {
          job.exudateByTile.set(tile.index, new Map(slot.flower.exudateBuffer));
        }

        // Cultivated beds turn reliable irrigation into construction income.
        if (!this.naturalSelectionEnabled && tile.irrigation >= 0.45) job.stoneGain += 2;

        const prestigeMult = 1 + tile.prestigeBonus;
        const pollenMult = 0.6 + (slot.flower.fitness.pollenExport || 0) * 0.9;
        // Small baseline yield from healthy beds; bees amplify & cross-pollinate via emergent pollen.
        job.pollenGain += (2 + slot.flower.fitness.score * 4) * prestigeMult * pollenMult;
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
          // Prefer cross-pollinated seeds deposited by bees when available.
          let crossSeed = null;
          let crossOwner = null;
          for (const s of sortedParents) {
            const idx = s.flower.seeds.findIndex((sd) => sd.crossPollinated);
            if (idx >= 0) {
              crossSeed = s.flower.seeds.splice(idx, 1)[0];
              crossOwner = s;
              break;
            }
          }
          const parentA = crossOwner || sortedParents[0];
          const parentB = crossOwner
            ? null
            : sortedParents.length > 1 && this._rng.chance(0.6) ? sortedParents[1] : null;

          let childGeno = crossSeed
            ? Genotype.fromHexString(crossSeed.genotypeHex)
            : parentB
              ? Genotype.crossover(parentA.flower.genotype, parentB.flower.genotype, this._rng)
              : parentA.flower.genotype.clone().mutate({ stride: 'explore', rng: this._rng });
          if (!crossSeed && parentB) childGeno = childGeno.mutate({ stride: 'explore', rng: this._rng });

          const nextGen = (crossOwner ? crossOwner.flower.generation : Math.max(parentA.flower.generation, parentB?.flower?.generation || 0)) + 1;
          const parentIds = crossSeed
            ? [parentA.nodeId, crossSeed.donorNodeId].filter(Boolean)
            : [parentA.nodeId, parentB?.nodeId].filter(Boolean);

          const targetContext = this.getContextForTile(targetTile.index);
          const seedling = new Flower({
            genotype: childGeno,
            context: targetContext,
            generation: nextGen,
            parentIds,
            ledgeRadius: GROVE_LEDGE_RADIUS,
          });
          this.syncFlowerEnvironment(targetTile.index, seedling);
          seedling.grow(2, {
            terraceLight: targetTile.sunlight,
            terraceMoisture: targetTile.irrigation,
            physicsStepsPerGrow: job.physicsStepsPerGrow ?? 8,
          });

          let newNodeId = seedling.id;
          if (typeof job.onNaturalBirth === 'function') {
            const reg = job.onNaturalBirth({
              tileIndex: targetTile.index,
              flower: seedling,
              genotypeHex: childGeno.toHexString(),
              context: targetContext,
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

    const poll = stepPollinators(this);
    job.pollenGain += poll.pollenGain;

    this._recordHistory();
    const result = {
      season: this.season,
      vertexCapReached: Boolean(job.vertexCapReached),
      harvest: {
        pollen: Math.round(job.pollenGain),
        stone: Math.round(job.stoneGain),
      },
      pollinators: {
        visits: poll.totalVisits,
        crossSeeds: poll.crossSeeds,
        pollenFromBees: Math.round(poll.pollenGain),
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
  stepSeason({ onNaturalBirth = null, physicsStepsPerGrow = 8 } = {}) {
    this._flushPendingSeason();
    let finalResult = null;
    while (!finalResult) {
      const step = this.stepSeasonIncremental({ onNaturalBirth, physicsStepsPerGrow });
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

  getTotalVertices() {
    let total = 0;
    for (const s of this.specimensByTile.values()) {
      if (s?.flower) total += s.flower.physics?.count || s.flower.hypergraph?.vertexSet?.size || 0;
    }
    return total;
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

    const totalVertices = this.getTotalVertices();
    const maxGardenVertices = config.hypergraph.maxGardenVertices || 100000;
    return {
      season: this.season,
      unlockedCount: this.ownedParcels().size,
      totalTiles: this.size ** 2,
      groveCount: groves.length,
      irrigatedGroveCount: irrigatedGroves.length,
      plantedCount: livingSlots.length,
      totalVertices,
      maxGardenVertices,
      vertexCapReached: totalVertices >= maxGardenVertices,
      flowingWaterTiles: waterTiles.length,
      meanFitness: livingSlots.length ? Number((fitSum / livingSlots.length).toFixed(3)) : 0,
      highestGeneration: maxGen,
      mode: this.naturalSelectionEnabled ? 'Succession' : 'Cultivation',
      irrigatedPlants: livingSlots.filter(s => this.tiles[s.tileIndex].irrigation >= 0.45).length,
      nurserySlots: groves.filter(t => t.irrigation >= 0.38 && !this.specimensByTile.get(t.index)?.flower).length,
      diversity: pairs ? Number(clamp01((distSum / pairs) * 2.4).toFixed(3)) : 0,
    };
  }

  toSnapshot({ includeCoordinates = true } = {}) {
    this._flushPendingSeason();
    const columns = new Map();
    for (const v of this.world.voxels || []) {
      const index = v.z * this.size + v.x;
      if (!columns.has(index)) columns.set(index, []);
      columns.get(index)[v.y] = v.protoId;
    }
    return {
      version: 'edenica-modular-1',
      seed: this.seed,
      locationId: this.locationId,
      ...(this.world.castleForm ? { castleForm: this.world.castleForm } : {}),
      vertical: this.world.vertical,
      season: this.season,
      naturalSelectionEnabled: this.naturalSelectionEnabled,
      aqueductContext: toCanonicalContextObject(this.aqueductContext),
      shrines: this.getUnlockedShrines().map((t) => ({
        tileIndex: t.index,
        context: toCanonicalContextObject(this.getShrineContext(t.index)),
      })),
      hives: serializeHives(this),
      tiles: this.tiles.map((t) => ({
        index: t.index,
        x: t.x,
        z: t.z,
        elevation: t.elevation,
        blockType: t.blockType,
        facing: t.facing,
        unlocked: t.unlocked,
        ...(columns.has(t.index) ? { voxelColumn: columns.get(t.index) } : {}),
        ...(t.isUpperLayer ? { isUpperLayer: true } : {}),
        ...(t.hasCeilingAbove ? { hasCeilingAbove: true } : {}),
      })),
      specimens: [...this.specimensByTile.values()]
        .filter((s) => s.flower)
        .map((s) => ({
          tileIndex: s.tileIndex,
          nodeId: s.nodeId,
          pinned: s.pinned,
          plantedSeason: s.plantedSeason,
          soilEnrichment: Number((s.soilEnrichment || 0).toFixed(3)),
          specimen: s.flower.toSnapshot({ includeCoordinates }),
        })),
    };
  }

  hydrateFromSnapshot(snap) {
    this._pendingSeason = null;
    if (!snap || snap.version !== 'edenica-modular-1' || !Array.isArray(snap.tiles)) return false;
    const baseCount = WORLD_GRID_SIZE * WORLD_GRID_SIZE;
    if (snap.tiles.length < baseCount) return false;

    this.seed = Number.isFinite(Number(snap.seed)) ? Number(snap.seed) : 2026;
    this.locationId = normalizeLocationId(snap.locationId);
    this.world.seed = this.seed;
    this.world.castleForm = VALID_CASTLE_ARCHETYPES.includes(snap.castleForm) ? snap.castleForm : undefined;
    this.world.vertical = snap.vertical === true;
    this.season = Math.max(0, Number(snap.season) || 0);
    this.naturalSelectionEnabled = snap.naturalSelectionEnabled !== false;
    if (snap.aqueductContext) {
      this.aqueductContext = normalizeContext(snap.aqueductContext);
    }

    this.world.tiles.length = baseCount;
    for (let i = 0; i < snap.tiles.length; i++) {
      const src = snap.tiles[i];
      if (!src) continue;
      if (i < baseCount) {
        const dst = this.tiles[i];
        dst.elevation = Math.max(0, Math.min(MAX_ELEVATION, Math.trunc(Number(src.elevation)) || 0));
        dst.blockType = getBlockDef(src.blockType).id;
        dst.facing = (Number(src.facing) || 0) & 3;
        dst.unlocked = Boolean(src.unlocked);
        dst.isUpperLayer = Boolean(src.isUpperLayer);
        dst.hasCeilingAbove = Boolean(src.hasCeilingAbove);
      } else {
        this.world.tiles.push({
          index: i,
          x: Math.max(0, Math.min(WORLD_GRID_SIZE - 1, Math.trunc(Number(src.x)) || 0)),
          z: Math.max(0, Math.min(WORLD_GRID_SIZE - 1, Math.trunc(Number(src.z)) || 0)),
          elevation: Math.max(0, Math.min(MAX_ELEVATION, Math.trunc(Number(src.elevation)) || 0)),
          blockType: getBlockDef(src.blockType).id,
          facing: (Number(src.facing) || 0) & 3,
          unlocked: Boolean(src.unlocked),
          isUpperLayer: Boolean(src.isUpperLayer),
          hasCeilingAbove: Boolean(src.hasCeilingAbove),
        });
      }
    }

    restoreArchitecture(this.world, snap.tiles);
    recomputeWorldHydrology(this.world);
    this.shrineContexts.clear();
    if (Array.isArray(snap.shrines)) {
      for (const entry of snap.shrines) {
        const idx = Number(entry?.tileIndex);
        if (!Number.isInteger(idx) || idx < 0 || idx >= this.tiles.length) continue;
        const tile = this.tiles[idx];
        if (!tile?.unlocked || !getBlockDef(tile.blockType).waterSource || !entry.context) continue;
        this.shrineContexts.set(idx, normalizeContext(entry.context));
      }
    }
    this._ensureShrineContexts(this.aqueductContext);
    hydrateHives(this, snap.hives);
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
    for (const slot of this.specimensByTile.values()) {
      if (slot.flower?.physics?.needsEnvironmentSettle?.()) {
        slot.flower.physics.discardLivePose();
        slot.flower.physics.step(8);
        slot.flower.physics.snapshotPreviousPositions();
      }
    }
    this._recordHistory();
    return true;
  }
}
