import { config } from '../config.js';
import { buildFounderLineages } from '../data/babylonSeeds.js';
import { BABYLON_AQUEDUCT_PRESETS, normalizeContext, serializeCanonicalContext } from './contextChemistry.js';
import { clamp01, DeterministicRng } from './determinism.js';
import { Flower } from './flower.js';
import { Genotype } from './genotype.js';
import { extractPhenotypeVector, phenotypeDistance } from './phenotypeSelection.js';

/**
 * Spatial & hydrological topology of the 14 stone planter basins across the 3 stepped tiers
 * of the Hanging Gardens of Babylon:
 * - Tier 3 (Crown Aqueduct, plots 0..2): Highest solar light, fresh aqueduct infusion, cascades into Tier 2.
 * - Tier 2 (Hanging Arcade, plots 3..7): Balanced sun + upstream metabolic exudates, cascades into Tier 1.
 * - Tier 1 (Sanctuary Canal, plots 8..13): Paludarium waterline, lush moisture + concentrated mineral runoff.
 */
export function buildTerracePlotDefinitions() {
  const plots = [];
  let globalIndex = 0;

  // Waterfall azimuth channels are placed at 90° and 270° (and 210°); offset plots so none sit inside a chute
  const tierAngleOffsets = {
    3: 0.32,
    2: 0.18,
    1: 0.05,
  };

  for (const tier of config.terraces.tiers) {
    const offset = tierAngleOffsets[tier.id] || 0;
    for (let i = 0; i < tier.plots; i++) {
      const angle = offset + (i / tier.plots) * Math.PI * 2;
      const x = Number((Math.cos(angle) * tier.radius).toFixed(4));
      const z = Number((Math.sin(angle) * tier.radius).toFixed(4));
      plots.push({
        index: globalIndex++,
        tierId: tier.id,
        tierName: tier.name,
        slotInTier: i + 1,
        code: `T${tier.id}·0${i + 1}`,
        x,
        y: tier.elevation,
        z,
        angle,
        radius: tier.radius,
        baseLight: tier.light,
        baseMoisture: tier.baseMoisture,
        ledgeRadius: tier.id === 3 ? 0.44 : tier.id === 2 ? 0.48 : 0.52,
        downstreamIndices: [],
        neighborIndices: [],
      });
    }
  }

  // Wire hydrological downstream aqueduct links (Tier 3 -> nearest 2 Tier 2 plots; Tier 2 -> nearest 2 Tier 1 plots)
  for (const plot of plots) {
    const lowerTierPlots = plots.filter((p) => p.tierId === plot.tierId - 1);
    if (lowerTierPlots.length > 0) {
      lowerTierPlots.sort((a, b) => {
        const da = Math.hypot(a.x - plot.x, a.z - plot.z);
        const db = Math.hypot(b.x - plot.x, b.z - plot.z);
        return da - db;
      });
      plot.downstreamIndices = lowerTierPlots.slice(0, 2).map((p) => p.index);
    }

    // Ecological pollination neighbors (closest 4 basins across any tier)
    const others = plots
      .filter((p) => p.index !== plot.index)
      .sort((a, b) => {
        const da = Math.hypot(a.x - plot.x, a.y - plot.y, a.z - plot.z);
        const db = Math.hypot(b.x - plot.x, b.y - plot.y, b.z - plot.z);
        return da - db;
      });
    plot.neighborIndices = others.slice(0, 4).map((p) => p.index);
  }

  return plots;
}

export const TERRACE_PLOTS = Object.freeze(buildTerracePlotDefinitions());

/**
 * Orchestrates the living Hanging Gardens of Babylon ecosystem:
 * - Natural Selection: solar gradient, top-down cascading aqueduct chemistry + plant exudates,
 *   crowding competition, senescence/starvation culling, and fitness-weighted cross-pollination dispersal.
 * - Artificial Selection: Royal Keeper pinning, manual pruning, 1- or 2-parent breeding placement,
 *   and Summit Aqueduct chemical infusion tuning.
 */
export class HangingGardensEcosystem {
  constructor({ aqueductContext = BABYLON_AQUEDUCT_PRESETS[0], seed = 2026 } = {}) {
    this.plots = TERRACE_PLOTS;
    this.aqueductContext = normalizeContext(aqueductContext);
    this.naturalSelectionEnabled = true;
    this.season = 0;
    this.totalBorn = 0;
    this.totalCulled = 0;
    this.amberYield = 0;
    this._rng = new DeterministicRng(seed);

    // Per-plot live slot state
    this.slots = this.plots.map((plot) => ({
      plotIndex: plot.index,
      nodeId: null,
      contextId: null,
      pinned: false,
      plantedSeason: 0,
      soilEnrichment: 0,
      flower: null,
      lastEvent: '',
    }));

    this.history = [];
    this.recentEvents = [];
  }

  setAqueductContext(nextContext) {
    this.aqueductContext = normalizeContext(nextContext);
    for (const slot of this.slots) {
      if (slot.flower) {
        slot.flower.setContext(this.aqueductContext);
      }
    }
    this._logEvent(`Aqueduct infused with ${this.aqueductContext.title}`);
  }

  /**
   * Seeds a fresh Hanging Gardens sanctuary with 6 balanced founder specimens across the 3 tiers,
   * leaving 8 open terrace basins for natural seed dispersal & human breeding!
   */
  populateFounderSanctuary({ initialAge = 16, createNodeCallback = null } = {}) {
    const founders = buildFounderLineages();
    // Place 2 on Tier 3 (0, 1), 2 on Tier 2 (3, 5), 2 on Tier 1 (8, 11)
    const initialPlotMap = [0, 1, 3, 5, 8, 11];

    founders.forEach((founder, idx) => {
      const plotIndex = initialPlotMap[idx];
      const plot = this.plots[plotIndex];
      const flower = new Flower({
        name: founder.name,
        genotype: founder.genotypeHex,
        context: this.aqueductContext,
        generation: 0,
        ledgeRadius: plot.ledgeRadius,
      });
      flower.grow(initialAge, {
        terraceLight: plot.baseLight,
        terraceMoisture: plot.baseMoisture,
        physicsStepsPerGrow: 10,
      });

      let nodeId = flower.id;
      let contextId = null;
      if (typeof createNodeCallback === 'function') {
        const reg = createNodeCallback({
          name: founder.name,
          genotypeHex: founder.genotypeHex,
          context: this.aqueductContext,
          generation: 0,
          parentIds: [],
          flower,
        });
        if (reg?.nodeId) nodeId = reg.nodeId;
        if (reg?.contextId) contextId = reg.contextId;
      }

      this.placeSpecimen(plotIndex, flower, {
        nodeId,
        contextId,
        pinned: idx === 0, // Crown flagship Lotus starts as a Royal Keeper example
      });
    });

    this._recordHistoryPoint();
  }

  placeSpecimen(plotIndex, flower, { nodeId = null, contextId = null, pinned = false } = {}) {
    const slot = this.slots[plotIndex];
    if (!slot) return false;
    const plot = this.plots[plotIndex];
    flower.physics.ledgeRadius = plot.ledgeRadius;
    slot.flower = flower;
    slot.nodeId = nodeId || flower.id;
    slot.contextId = contextId;
    slot.pinned = Boolean(pinned);
    slot.plantedSeason = this.season;
    slot.lastEvent = 'planted';
    this.totalBorn++;
    return true;
  }

  togglePin(plotIndex) {
    const slot = this.slots[plotIndex];
    if (!slot || !slot.flower) return false;
    slot.pinned = !slot.pinned;
    this._logEvent(`${slot.flower.name} (${this.plots[plotIndex].code}) ${slot.pinned ? 'crowned Royal Keeper' : 'released to nature'}`);
    return slot.pinned;
  }

  prunePlot(plotIndex, reason = 'pruned by Gardener') {
    const slot = this.slots[plotIndex];
    if (!slot || !slot.flower) return false;
    const oldName = slot.flower.name;
    // Compost biomass back into basin enrichment for the next seedling!
    slot.soilEnrichment = clamp01(slot.soilEnrichment + 0.25 + slot.flower.cells.size * 0.004);
    slot.flower = null;
    slot.nodeId = null;
    slot.contextId = null;
    slot.pinned = false;
    slot.lastEvent = reason;
    this.totalCulled++;
    this._logEvent(`${oldName} (${this.plots[plotIndex].code}) ${reason}`);
    return true;
  }

  /**
   * Advances the entire Hanging Gardens by one ecological season (growth + cascading hydrology + selection).
   * Returns any newly germinated natural offspring records so the store can index their lineage!
   */
  stepSeason({ onNaturalBirth = null } = {}) {
    this.season++;
    const cascadeStreams = Array.from({ length: this.plots.length }, () => new Map());
    const births = [];
    let seasonAmber = 0;

    // 1. Step tiers top-down (Tier 3 -> Tier 2 -> Tier 1) so metabolic exudates cascade downstream!
    for (let plotIdx = 0; plotIdx < this.plots.length; plotIdx++) {
      const slot = this.slots[plotIdx];
      const plot = this.plots[plotIdx];
      if (!slot.flower) continue;

      // Compute neighbor canopy shading penalty
      let shadePenalty = 0;
      for (const nbIdx of plot.neighborIndices) {
        const nbFlower = this.slots[nbIdx]?.flower;
        if (nbFlower && this.plots[nbIdx].tierId >= plot.tierId && nbFlower.cells.size > slot.flower.cells.size + 16) {
          shadePenalty += 0.04;
        }
      }

      const effectiveLight = clamp01(plot.baseLight - shadePenalty);
      const effectiveMoisture = clamp01(plot.baseMoisture + slot.soilEnrichment * 0.18);
      slot.soilEnrichment *= 0.92;

      slot.flower.grow(1, {
        terraceLight: effectiveLight,
        terraceMoisture: effectiveMoisture,
        upstreamCascade: cascadeStreams[plotIdx],
        physicsStepsPerGrow: 8,
      });

      // Route leached chromophores & metabolites down the aqueduct chutes to lower terraces
      if (plot.downstreamIndices.length > 0 && slot.flower.exudateBuffer.size > 0) {
        const split = 1 / plot.downstreamIndices.length;
        for (const downIdx of plot.downstreamIndices) {
          const targetMap = cascadeStreams[downIdx];
          for (const [sk, entry] of slot.flower.exudateBuffer.entries()) {
            const cur = targetMap.get(sk);
            if (cur) cur.amount = Math.min(6, cur.amount + entry.amount * split);
            else targetMap.set(sk, { chemical: entry.chemical, amount: entry.amount * split });
          }
        }
      }

      // Passive Royal Pollen / Amber yield from healthy blooming flora
      if (slot.flower.fitness.reproductiveBloom > 0.25 && slot.flower.fitness.vitality > 0.35) {
        seasonAmber += slot.flower.fitness.reproductiveBloom * slot.flower.fitness.score * (slot.pinned ? 0.65 : 0.45);
      }
    }

    if (seasonAmber > 0) {
      this.amberYield = Number((this.amberYield + seasonAmber).toFixed(2));
    }

    // 2. Natural Selection: Senescence / maladaptation culling & fitness-driven seed dispersal
    if (this.naturalSelectionEnabled) {
      for (let plotIdx = 0; plotIdx < this.plots.length; plotIdx++) {
        const slot = this.slots[plotIdx];
        if (!slot.flower || slot.pinned) continue;

        const flw = slot.flower;
        const starved = flw.age >= 14 && flw.fitness.vitality < config.selection.starvationThreshold;
        const senescent = flw.age >= config.selection.maxNaturalAge;
        if (starved || senescent) {
          this.prunePlot(plotIdx, starved ? 'withered under terrace pressure' : 'completed natural lifecycle');
        }
      }

      // Autonomous pollination & seed dispersal into open downstream or adjacent terrace basins
      const emptyPlots = this.slots.filter((s) => !s.flower).map((s) => s.plotIndex);
      if (emptyPlots.length > 0 && this.season % 3 === 0) {
        const fertileParents = this.slots.filter(
          (s) => s.flower
            && s.flower.age >= config.selection.matureAge
            && (s.flower.fitness.score >= config.selection.seedDispersalThreshold || s.pinned),
        );

        if (fertileParents.length > 0) {
          // Pick an empty plot and bias parent choice toward high-fitness & upstream/adjacent specimens
          const targetPlotIdx = this._rng.pick(emptyPlots);
          const targetPlot = this.plots[targetPlotIdx];

          const weighted = fertileParents.map((s) => {
            const p = this.plots[s.plotIndex];
            const dist = Math.hypot(p.x - targetPlot.x, p.y - targetPlot.y, p.z - targetPlot.z);
            const upstreamBonus = p.tierId >= targetPlot.tierId ? 1.35 : 0.85;
            const keeperBonus = s.pinned ? 1.45 : 1.0;
            const weight = Math.max(0.05, (s.flower.fitness.score ** 2) * upstreamBonus * keeperBonus / (0.8 + dist * 0.3));
            return { slot: s, weight };
          });

          const pickWeighted = (items) => {
            const total = items.reduce((acc, x) => acc + x.weight, 0);
            let r = this._rng.next() * total;
            for (const item of items) {
              r -= item.weight;
              if (r <= 0) return item.slot;
            }
            return items[items.length - 1].slot;
          };

          const primarySlot = pickWeighted(weighted);
          const otherPool = weighted.filter((x) => x.slot.plotIndex !== primarySlot.plotIndex);
          const mateSlot = otherPool.length > 0 && this._rng.chance(0.65) ? pickWeighted(otherPool) : null;

          let childGenotype = mateSlot
            ? Genotype.crossover(primarySlot.flower.genotype, mateSlot.flower.genotype, this._rng)
            : primarySlot.flower.genotype.clone();
          childGenotype = childGenotype.mutate({ stride: 'explore', rng: this._rng });

          const nextGen = Math.max(
            primarySlot.flower.generation,
            mateSlot ? mateSlot.flower.generation : 0,
          ) + 1;
          const parentNodeIds = mateSlot && mateSlot.nodeId && mateSlot.nodeId !== primarySlot.nodeId
            ? [primarySlot.nodeId, mateSlot.nodeId]
            : [primarySlot.nodeId];

          const seedling = new Flower({
            genotype: childGenotype,
            context: this.aqueductContext,
            generation: nextGen,
            parentIds: parentNodeIds,
            ledgeRadius: targetPlot.ledgeRadius,
          });
          seedling.grow(6, {
            terraceLight: targetPlot.baseLight,
            terraceMoisture: targetPlot.baseMoisture,
            physicsStepsPerGrow: 8,
          });

          let registeredNodeId = seedling.id;
          let registeredContextId = primarySlot.contextId;
          if (typeof onNaturalBirth === 'function') {
            const reg = onNaturalBirth({
              plotIndex: targetPlotIdx,
              flower: seedling,
              genotypeHex: childGenotype.toHexString(),
              context: this.aqueductContext,
              generation: nextGen,
              parentIds: parentNodeIds,
            });
            if (reg?.nodeId) registeredNodeId = reg.nodeId;
            if (reg?.contextId) registeredContextId = reg.contextId;
          }

          this.placeSpecimen(targetPlotIdx, seedling, {
            nodeId: registeredNodeId,
            contextId: registeredContextId,
            pinned: false,
          });
          births.push({ plotIndex: targetPlotIdx, flower: seedling, nodeId: registeredNodeId });
          this._logEvent(
            `${seedling.name} (G${nextGen}) sprouted in ${targetPlot.code} from ${primarySlot.flower.name}${mateSlot ? ` × ${mateSlot.flower.name}` : ''}`,
          );
        }
      }
    }

    this._recordHistoryPoint();
    return { season: this.season, births, amberDelta: seasonAmber };
  }

  _logEvent(message) {
    this.recentEvents.unshift({
      season: this.season,
      message,
      at: Date.now(),
    });
    if (this.recentEvents.length > 16) this.recentEvents.length = 16;
  }

  _recordHistoryPoint() {
    const stats = this.getEcosystemStats();
    this.history.push({
      season: this.season,
      meanFitness: stats.meanFitness,
      diversity: stats.diversity,
      bloomRatio: stats.bloomRatio,
      occupied: stats.occupiedCount,
    });
    if (this.history.length > 36) this.history.shift();
  }

  getEcosystemStats() {
    const occupied = this.slots.filter((s) => s.flower);
    if (occupied.length === 0) {
      return {
        season: this.season,
        occupiedCount: 0,
        totalPlots: this.plots.length,
        meanFitness: 0,
        peakFitness: 0,
        highestGeneration: 0,
        diversity: 0,
        bloomRatio: 0,
        keeperCount: 0,
        amberYield: Math.floor(this.amberYield),
      };
    }

    let fitSum = 0;
    let peakFit = 0;
    let maxGen = 0;
    let blooming = 0;
    let keepers = 0;
    const vectors = [];

    for (const s of occupied) {
      const f = s.flower.fitness.score;
      fitSum += f;
      if (f > peakFit) peakFit = f;
      if (s.flower.generation > maxGen) maxGen = s.flower.generation;
      if (s.flower.fitness.reproductiveBloom >= 0.28) blooming++;
      if (s.pinned) keepers++;
      vectors.push(extractPhenotypeVector(s.flower));
    }

    let pairDistSum = 0;
    let pairCount = 0;
    for (let i = 0; i < vectors.length; i++) {
      for (let j = i + 1; j < vectors.length; j++) {
        pairDistSum += phenotypeDistance(vectors[i], vectors[j]);
        pairCount++;
      }
    }

    const diversity = pairCount > 0 ? clamp01((pairDistSum / pairCount) * 2.4) : 0;

    return {
      season: this.season,
      occupiedCount: occupied.length,
      totalPlots: this.plots.length,
      meanFitness: Number((fitSum / occupied.length).toFixed(3)),
      peakFitness: Number(peakFit.toFixed(3)),
      highestGeneration: maxGen,
      diversity: Number(diversity.toFixed(3)),
      bloomRatio: Number((blooming / occupied.length).toFixed(3)),
      keeperCount: keepers,
      amberYield: Math.floor(this.amberYield),
    };
  }

  toSnapshot() {
    return {
      version: 'hg-sanctuary-1',
      season: this.season,
      naturalSelectionEnabled: this.naturalSelectionEnabled,
      amberYield: Number(this.amberYield.toFixed(2)),
      aqueductContext: JSON.parse(serializeCanonicalContext(this.aqueductContext)),
      slots: this.slots.map((slot) => ({
        plotIndex: slot.plotIndex,
        nodeId: slot.nodeId,
        contextId: slot.contextId,
        pinned: slot.pinned,
        plantedSeason: slot.plantedSeason,
        soilEnrichment: Number(slot.soilEnrichment.toFixed(3)),
        specimen: slot.flower ? slot.flower.toSnapshot({ includeCoordinates: true }) : null,
      })),
    };
  }

  hydrateFromSnapshot(snapshot) {
    if (!snapshot || snapshot.version !== 'hg-sanctuary-1') return false;
    this.season = Math.max(0, Number(snapshot.season) || 0);
    this.naturalSelectionEnabled = snapshot.naturalSelectionEnabled !== false;
    this.amberYield = Math.max(0, Number(snapshot.amberYield) || 0);
    if (snapshot.aqueductContext) {
      this.aqueductContext = normalizeContext(snapshot.aqueductContext);
    }
    if (Array.isArray(snapshot.slots)) {
      for (const sData of snapshot.slots) {
        const idx = Number(sData?.plotIndex);
        if (!Number.isInteger(idx) || idx < 0 || idx >= this.slots.length) continue;
        const slot = this.slots[idx];
        slot.nodeId = sData.nodeId || null;
        slot.contextId = sData.contextId || null;
        slot.pinned = Boolean(sData.pinned);
        slot.plantedSeason = Number(sData.plantedSeason) || 0;
        slot.soilEnrichment = clamp01(Number(sData.soilEnrichment) || 0);
        slot.flower = sData.specimen
          ? Flower.fromSnapshot(sData.specimen, { ledgeRadius: this.plots[idx].ledgeRadius })
          : null;
      }
    }
    this._recordHistoryPoint();
    return true;
  }
}
