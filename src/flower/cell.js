import { config } from '../config.js';
import { Chemical, ChemicalRegistry } from './chemical.js';
import { clamp, clamp01 } from './determinism.js';

// Compiled genes and registered molecules are immutable between mutations.
// Share binding calculations across all cells that express the same gene.
const receptorCache = new WeakMap();

// Module-level scratch buffers for zero-alloc reaction batch evaluation.
const _rxSlots = new Int32Array(32);
const _rxScores = new Float64Array(32);
const _rxProducts = new Map();
const _rxOutput = [];

function round4(v) {
  return Math.round(v * 10000) / 10000;
}

/**
 * Lazy Map-compatible facade over Cell's native typed-array chemical slots
 * (`_chemIds`, `_chemAmts`, `_chemRefs`). Allocated only when external UI or
 * unit tests access `cell.chemicals`.
 */
class CellChemicalsFacade {
  constructor(cell) {
    this._cell = cell;
  }

  get size() {
    return this._cell._chemCount;
  }

  _makeEntry(slot) {
    const cell = this._cell;
    const chem = cell._chemRefs[slot];
    const regId = cell._chemIds[slot];
    return {
      key: chem.getStructuralKey(),
      chemical: chem,
      get amount() {
        const idx = cell._findChemSlotById(regId);
        return idx >= 0 ? cell._chemAmts[idx] : 0;
      },
      set amount(val) {
        const idx = cell._findChemSlotById(regId);
        if (idx >= 0) {
          cell._chemAmts[idx] = Number(val) || 0;
          cell._chemRevision++;
        }
      },
    };
  }

  has(key) {
    return this._cell._findChemSlotByKey(key) >= 0;
  }

  get(key) {
    const idx = this._cell._findChemSlotByKey(key);
    return idx >= 0 ? this._makeEntry(idx) : undefined;
  }

  set(key, entry) {
    const chem = entry?.chemical;
    if (!chem) return this;
    const regChem = chem._registered ? chem : ChemicalRegistry.register(chem);
    const amt = Math.max(0, Number(entry?.amount) || 0);
    const cell = this._cell;
    const idx = cell._findChemSlotById(regChem._regId);
    if (idx >= 0) {
      cell._chemAmts[idx] = amt;
      cell._chemRevision++;
    } else {
      cell._insertChemSlot(regChem, amt);
    }
    return this;
  }

  delete(key) {
    const idx = this._cell._findChemSlotByKey(key);
    if (idx < 0) return false;
    this._cell._removeChemSlot(idx);
    return true;
  }

  clear() {
    this._cell.clearChemicals();
  }

  *keys() {
    const cell = this._cell;
    for (let i = 0; i < cell._chemCount; i++) {
      yield cell._chemRefs[i].getStructuralKey();
    }
  }

  *values() {
    const cell = this._cell;
    for (let i = 0; i < cell._chemCount; i++) {
      const chem = cell._chemRefs[i];
      yield { key: chem.getStructuralKey(), chemical: chem, amount: cell._chemAmts[i] };
    }
  }

  *entries() {
    const cell = this._cell;
    for (let i = 0; i < cell._chemCount; i++) {
      const chem = cell._chemRefs[i];
      const key = chem.getStructuralKey();
      yield [key, { key, chemical: chem, amount: cell._chemAmts[i] }];
    }
  }

  [Symbol.iterator]() {
    return this.entries();
  }

  forEach(cb, thisArg) {
    for (const [k, v] of this.entries()) {
      cb.call(thisArg, v, k, this);
    }
  }
}

export class Cell {
  constructor(id, {
    generation = 0,
    energy = 0.58,
    structuralMass = 0.32,
    epigenetic = null,
  } = {}) {
    this.id = id;
    this.age = 0;
    this.generation = generation;
    this.energy = energy;
    this.lightExposure = 0.7;
    this.structuralMass = structuralMass;
    this.permeability = 0.55;
    this.polarPump = 0.1;
    // Lazy per-cell pool of mobile reaction products leaked to the tissue surface.
    this._surfacePool = null;
    this.divisionCooldown = id === 0 ? 9999 : 2;
    this.lastGeneIndex = -1;

    this.epigenetic = new Float32Array(4);
    if (epigenetic) {
      for (let i = 0; i < 4; i++) this.epigenetic[i] = clamp(Number(epigenetic[i]) || 0, -1, 1);
    }

    this.morphogenesis = {
      edgeScale: 1.0,
      anisotropy: 1.0,
      curvature: 0.0,
      tropism: 0.25,
    };

    // Native fixed-slot SoA intracellular species storage (maxCellSpecies = 10, initial capacity 12).
    this._chemIds = new Uint32Array(12);
    this._chemAmts = new Float64Array(12);
    this._chemRefs = [];
    this._chemCount = 0;
    this._chemicalsFacade = null;

    this.ligands = new Float32Array(8);
    this.state8 = new Float32Array(8);

    this._chemRevision = 0;
    this._structureRev = 0;
    this._pressureRevision = -1;
    this._mobile = 0;
    this._rigid = 0;
    this._totalAmount = 0;
    this._photoCapacity = 0;
    this._photoChromoNorm = 0;
    this._cachedAppearance = null;
    this._cachedAppearanceRev = -1;
    this._cachedVitality = -1;
    this._rawR = 0.52;
    this._rawG = 0.52;
    this._rawB = 0.52;
    this._rawLum = 0;
    this._rawLumLoad = 0;
    this._rawAbsLoad = 0;
    this._rawSheen = 0.28;
    this._appearanceObj = {
      r: 0.52,
      g: 0.52,
      b: 0.52,
      luminescence: 0,
      glow: 0,
      roughness: 0.58,
      translucency: 0,
      opacity: 1,
      reflectivity: 0.12,
    };
  }

  get surfacePool() {
    if (this._surfacePool === null) {
      this._surfacePool = new Map();
    }
    return this._surfacePool;
  }

  set surfacePool(map) {
    this._surfacePool = map instanceof Map ? map : new Map();
  }

  get chemicals() {
    if (this._chemicalsFacade === null) {
      this._chemicalsFacade = new CellChemicalsFacade(this);
    }
    return this._chemicalsFacade;
  }

  _ensureChemCapacity(needed) {
    if (needed <= this._chemIds.length) return;
    let cap = this._chemIds.length * 2;
    while (cap < needed) cap *= 2;
    const nextIds = new Uint32Array(cap);
    const nextAmts = new Float64Array(cap);
    nextIds.set(this._chemIds);
    nextAmts.set(this._chemAmts);
    this._chemIds = nextIds;
    this._chemAmts = nextAmts;
  }

  _findChemSlotById(regId) {
    const ids = this._chemIds;
    const n = this._chemCount;
    for (let i = 0; i < n; i++) {
      if (ids[i] === regId) return i;
    }
    return -1;
  }

  _findChemSlotByKey(structuralKey) {
    const refs = this._chemRefs;
    const n = this._chemCount;
    for (let i = 0; i < n; i++) {
      if (refs[i].getStructuralKey() === structuralKey) return i;
    }
    return -1;
  }

  _insertChemSlot(regChem, amount) {
    const n = this._chemCount;
    this._ensureChemCapacity(n + 1);
    this._chemIds[n] = regChem._regId;
    this._chemAmts[n] = amount;
    this._chemRefs[n] = regChem;
    this._chemCount = n + 1;
    this._structureRev++;
    this._chemRevision++;
    return n;
  }

  _removeChemSlot(idx) {
    const last = this._chemCount - 1;
    if (idx < 0 || idx > last) return;
    const ids = this._chemIds;
    const amts = this._chemAmts;
    const refs = this._chemRefs;
    for (let i = idx; i < last; i++) {
      ids[i] = ids[i + 1];
      amts[i] = amts[i + 1];
      refs[i] = refs[i + 1];
    }
    refs.length = last;
    this._chemCount = last;
    this._structureRev++;
    this._chemRevision++;
  }

  clearChemicals() {
    if (this._chemCount === 0) return;
    this._chemCount = 0;
    this._chemRefs.length = 0;
    this._structureRev++;
    this._chemRevision++;
  }

  // Return the accepted quantity so rejected material stays with the donor.
  storeChemical(chemical, amount, capacity = config.chemistry.maxCellSpecies) {
    if (!chemical || !(amount > 0)) return 0;
    const regChem = chemical._registered ? chemical : ChemicalRegistry.register(chemical);
    const regId = regChem._regId;
    const slot = this._findChemSlotById(regId);
    if (slot >= 0) {
      const cur = this._chemAmts[slot];
      const accepted = Math.min(12 - cur, amount);
      if (accepted > 0) {
        this._chemAmts[slot] = cur + accepted;
        this._chemRevision++;
      }
      return accepted;
    }
    if (this._chemCount >= capacity) return 0;
    const accepted = Math.min(12, amount);
    if (accepted > 0) {
      this._insertChemSlot(regChem, accepted);
    }
    return accepted;
  }

  importChemical(chemical, amount) {
    // Leave room for a reaction with two distinct products.
    return this.storeChemical(chemical, amount, config.chemistry.maxCellSpecies - 2);
  }

  _refreshMechanicalChemistry() {
    if (this._pressureRevision === this._chemRevision) return;
    const lig = this.ligands;
    let l0 = 0, l1 = 0, l2 = 0, l3 = 0, l4 = 0, l5 = 0, l6 = 0, l7 = 0;
    let mobile = 0;
    let rigid = 0;
    let total = 0;
    let photoCap = 0;
    let photoLoad = 0;
    let chromoLoad = 0;
    const amts = this._chemAmts;
    const refs = this._chemRefs;
    const n = this._chemCount;
    for (let i = 0; i < n; i++) {
      const amount = amts[i];
      const chemical = refs[i];
      const traits = chemical.traits;
      total += amount;
      mobile += amount * traits.mobility;
      rigid += amount * traits.rigidity;
      const ps = traits.photosynthetic;
      photoCap += ps * Math.sqrt(amount) * 0.28;
      photoLoad += ps * amount;
      chromoLoad += chemical.optics.chromophore * amount;
      const fp = chemical.fingerprint;
      if (fp) {
        l0 += amount * fp[0];
        l1 += amount * fp[1];
        l2 += amount * fp[2];
        l3 += amount * fp[3];
        l4 += amount * fp[4];
        l5 += amount * fp[5];
        l6 += amount * fp[6];
        l7 += amount * fp[7];
      } else {
        const b = chemical.binding;
        l0 += amount * b[0];
        l1 += amount * b[1];
        l2 += amount * b[2];
        l3 += amount * b[3];
      }
    }
    const invNorm = 1 / (total + 0.25);
    lig[0] = l0 * invNorm;
    lig[1] = l1 * invNorm;
    lig[2] = l2 * invNorm;
    lig[3] = l3 * invNorm;
    lig[4] = l4 * invNorm;
    lig[5] = l5 * invNorm;
    lig[6] = l6 * invNorm;
    lig[7] = l7 * invNorm;
    this._mobile = mobile;
    this._rigid = rigid;
    this._totalAmount = total;
    this._photoCapacity = photoCap;
    this._photoChromoNorm = clamp01(((chromoLoad + photoLoad) / Math.max(0.25, total)) * 0.65);
    this._pressureRevision = this._chemRevision;
  }

  // Mobile inventory supplies pressure against the local structural load.
  // Proportional division preserves the ratio without copying a second pool.
  get turgor() {
    this._refreshMechanicalChemistry();
    return this._mobile / Math.max(1e-8, this._mobile + this.structuralMass);
  }

  // Live lignification emerges purely from deposited wall mass, intracellular
  // rigid-polymer vs mobile-solute balance, and hydraulic softness (1 - turgor).
  get lignification() {
    this._refreshMechanicalChemistry();
    const chemRigidity = this._rigid / Math.max(1e-8, this._rigid + this._mobile + 0.35);
    return clamp01(this.structuralMass * 0.62 + chemRigidity * 0.28 + (1 - this.turgor) * 0.10);
  }

  totalChemicalAmount() {
    this._refreshMechanicalChemistry();
    return this._totalAmount;
  }

  /**
   * Selective membrane uptake from the terrace basin reservoir.
   * Uses the gene's dedicated 8-channel molecular receptor (decoupled from promoter channels).
   */
  affinity(chemical, contract) {
    if (!contract) return 1;
    const regId = chemical._regId;
    const intCache = contract._affCache;
    if (intCache && regId) {
      const hit = intCache.get(regId);
      if (hit !== undefined) return hit;
    } else {
      let sites = receptorCache.get(contract);
      if (!sites) receptorCache.set(contract, sites = new WeakMap());
      const cached = sites.get(chemical);
      if (cached !== undefined) return cached;
    }
    const target = contract.receptor || contract.promoter;
    const fp = chemical.fingerprint || chemical.binding;
    const dims = Math.min(fp.length, target.length);
    let distance = 0;
    for (let i = 0; i < dims; i++) {
      const delta = fp[i] - target[i];
      distance += delta * delta;
    }
    const binding = Math.exp(-8 * distance / Math.max(1, dims));
    if (intCache && regId) intCache.set(regId, binding);
    else receptorCache.get(contract).set(chemical, binding);
    return binding;
  }

  absorbFromReservoir(reservoir, uptakeFactor = 0.2, contract = null, competitors = null) {
    if (this.permeability <= 0.05 || uptakeFactor <= 0) return;
    // Competing species share finite membrane access while preserving real receptor selectivity.
    const pool = reservoir instanceof Map ? reservoir.values() : reservoir;
    let peak = 1e-8;
    const compIter = competitors === null ? (reservoir instanceof Map ? reservoir.values() : reservoir) : competitors;
    for (const entry of compIter) {
      if (entry.amount > 0.01) {
        const aff = this.affinity(entry.chemical, contract);
        if (aff > peak) peak = aff;
      }
    }
    const invPeak = 1 / peak;
    for (const entry of pool) {
      if (entry.amount <= 0.01) continue;
      const chem = entry.chemical;
      const aff = this.affinity(chem, contract);
      const selectivity = (0.04 + 2.5 * (aff * invPeak) * (0.3 + 0.7 * aff)) * this.permeability * (0.35 + chem.traits.permeability * 0.65);
      const draw = Math.min(entry.amount * 0.18, entry.amount * uptakeFactor * selectivity);
      if (draw > 0.002) {
        const accepted = this.importChemical(chem, draw);
        entry.amount -= accepted;
      }
    }
  }

  /**
   * Computes the 8-channel local cell state vector consumed by cis-regulatory promoters and GeneVM:
   * [lightExposure, turgor, energy, structuralMass, photoChromoNorm, localDepletion, valenceNorm, epigeneticMix]
   */
  updateStateVector(localDepletion, degree) {
    this._refreshMechanicalChemistry();
    const turg = this._mobile / Math.max(1e-8, this._mobile + this.structuralMass);
    this.state8[0] = clamp01(this.lightExposure);
    this.state8[1] = clamp01(turg);
    this.state8[2] = clamp01(this.energy);
    this.state8[3] = clamp01(this.structuralMass);
    this.state8[4] = this._photoChromoNorm;
    this.state8[5] = clamp01(localDepletion);
    this.state8[6] = clamp01((degree - 3) / 6);
    this.state8[7] = clamp01((this.epigenetic[0] * 0.7 + this.epigenetic[2] * 0.3) * 0.5 + 0.5);
    return this.state8;
  }

  /**
   * Executes cellular photosynthesis, basal respiration, and GeneVM-catalyzed molecular reactions.
   */
  metabolize(intent, exudateSink = null, activeContract = null) {
    this.age++;
    if (this.divisionCooldown > 0 && this.id !== 0) this.divisionCooldown--;

    // 1. Apply GeneVM state updates with responsive smoothing & safe morphogenetic bounds
    this.lastGeneIndex = intent.primaryGene;
    this.permeability = clamp(this.permeability * 0.40 + intent.permeability * 0.60, 0.08, 0.96);
    this.polarPump = clamp(this.polarPump * 0.40 + intent.polarPump * 0.60, -1, 1);
    this.morphogenesis.edgeScale = clamp(this.morphogenesis.edgeScale * 0.50 + intent.edgeScale * 0.50, 0.70, 1.40);
    this.morphogenesis.anisotropy = clamp(this.morphogenesis.anisotropy * 0.50 + intent.anisotropy * (0.34 + 0.22 * this.state8[4]), 0.68, 1.55);
    this.morphogenesis.curvature = clamp(this.morphogenesis.curvature * 0.45 + intent.curvature * 0.55, -0.9, 0.9);
    this.morphogenesis.tropism = clamp(this.morphogenesis.tropism * 0.50 + intent.tropism * 0.50, -0.9, 0.95);

    // Chemistry-driven lignification (rigid polymers + low turgor + wall mass)
    // retains epigenetic fate longer while soft, turgid, mobile-rich meristems stay plastic.
    const retention = 0.86 + this.lignification * 0.11;
    this.epigenetic[0] = clamp(this.epigenetic[0] * retention + intent.epigeneticDelta0, -1, 1);
    this.epigenetic[1] = clamp(this.epigenetic[1] * retention + intent.epigeneticDelta1, -1, 1);
    this.epigenetic[2] = clamp(this.epigenetic[2] * retention + intent.epigeneticDelta2, -1, 1);
    this.epigenetic[3] = clamp(this.epigenetic[3] * retention + intent.epigeneticDelta3, -1, 1);

    // 2. Solar photosynthesis, metabolic respiration & reversible wall remodeling (O(1) cached reads!)
    this._refreshMechanicalChemistry();
    const photoCapacity = this._photoCapacity;

    const turg = this._mobile / Math.max(1e-8, this._mobile + this.structuralMass);
    const pressureEfficiency = 0.32 + turg * 0.68;
    const solarGain = this.lightExposure * Math.min(0.60, photoCapacity) * pressureEfficiency;
    const upkeep = 0.032 + this.structuralMass * 0.025;
    this.energy = clamp01(this.energy + solarGain - upkeep);

    // Reversible structural remodeling driven strictly by intracellular rigid-polymer vs
    // mobile-solute chemical equilibrium and turgor pressure (zero global pipe-model forcing).
    const chemRigidEq = this._rigid / (this._rigid + this._mobile * 0.25 + 0.25);
    const rigidEquilibrium = clamp(chemRigidEq, 0.12, 0.95);
    const wallDelta = rigidEquilibrium - this.structuralMass;
    const remodelRate = wallDelta >= 0
      ? 0.068 * (0.45 + 0.55 * (1 - turg))
      : 0.024 * (0.40 + 0.60 * turg) * (intent.reactionMode === 'cleave' ? 1.5 : 1.0);
    this.structuralMass = clamp(this.structuralMass + wallDelta * remodelRate, 0.08, 0.95);

    // 3. Catalyzed molecular-graph reactions via compiled enzymatic active sites
    const exportDrive = intent.exportDrive ?? intent.bloomDrive ?? 0;
    if (intent.reactionMode !== 'none' && intent.reactionRate > 0.14 && this._chemCount > 0) {
      this._runCatalyzedReaction(intent.reactionMode, intent.reactionRate, exudateSink, exportDrive, intent.enzyme ?? intent.catalystBias ?? 0, activeContract);
    }
    if (intent.secondaryReactionMode && intent.secondaryReactionMode !== 'none' && intent.secondaryReactionRate > 0.14 && this._chemCount > 0) {
      this._runCatalyzedReaction(intent.secondaryReactionMode, intent.secondaryReactionRate * 0.8, exudateSink, exportDrive, intent.secondaryEnzyme ?? intent.secondaryCatalystBias ?? 0, activeContract);
    }
  }

  surfacePollenAmount() {
    if (!this._surfacePool || this._surfacePool.size === 0) return 0;
    let total = 0;
    for (const entry of this._surfacePool.values()) total += entry.amount;
    return total;
  }

  // Optical attraction computed purely from the pooled molecules' own optics.
  surfacePollenAttraction() {
    if (!this._surfacePool || this._surfacePool.size === 0) return 0;
    let total = 0;
    for (const { chemical, amount } of this._surfacePool.values()) {
      const opt = chemical.optics;
      total += amount * (0.2 + opt.chromophore * 0.9 + opt.luminescence * 1.1);
    }
    return total;
  }

  withdrawSurface(maxAmount = 0.5) {
    if (maxAmount <= 0 || !this._surfacePool || this._surfacePool.size === 0) return [];
    const taken = [];
    let left = maxAmount;
    for (const [key, entry] of this._surfacePool.entries()) {
      if (left <= 1e-4) break;
      const take = Math.min(entry.amount, left);
      if (take > 1e-4) {
        entry.amount -= take;
        left -= take;
        taken.push({ chemical: entry.chemical, amount: take });
      }
      if (entry.amount <= 1e-4) this._surfacePool.delete(key);
    }
    if (taken.length) this._chemRevision++;
    return taken;
  }

  _runCatalyzedReaction(mode, rate, exudateSink, exportDrive = 0, catalyst = 0, activeContract = null) {
    const amts = this._chemAmts;
    const refs = this._chemRefs;
    const totalCount = this._chemCount;
    let nEntries = 0;
    for (let i = 0; i < totalCount; i++) {
      if (amts[i] > 0.08) _rxSlots[nEntries++] = i;
    }
    if (!nEntries) return;

    const bias = catalyst && typeof catalyst === 'object' ? (catalyst.bias ?? 0) : ((Number(catalyst) | 0) & 3);
    if (nEntries > 1) {
      // Precompute scalar sort keys & run closure-free insertion sort over slot indices (N <= 10)
      for (let i = 0; i < nEntries; i++) {
        const slot = _rxSlots[i];
        const chem = refs[slot];
        const amt = amts[slot];
        const tr = chem.traits;
        if (bias === 1) _rxScores[i] = tr.reactivity;
        else if (bias === 2) _rxScores[i] = -(amt / (0.2 + tr.reactivity));
        else if (bias === 3) _rxScores[i] = chem.optics.chromophore + tr.polarity;
        else _rxScores[i] = amt * (0.4 + tr.reactivity);
      }
      for (let i = 1; i < nEntries; i++) {
        const slot = _rxSlots[i];
        const score = _rxScores[i];
        let j = i - 1;
        while (j >= 0 && _rxScores[j] < score) {
          _rxSlots[j + 1] = _rxSlots[j];
          _rxScores[j + 1] = _rxScores[j];
          j--;
        }
        _rxSlots[j + 1] = slot;
        _rxScores[j + 1] = score;
      }
    }

    let isUnary = mode === 'cyclize' || mode === 'cleave' || mode === 'reduce' || mode === 'open_ring';
    let slotA = -1;
    let slotB = -1;
    let transition = null;
    const maxAtoms = config.chemistry.maxMoleculeAtoms;
    const isCondense = mode === 'condense';
    const isChelate = mode === 'chelate';

    // A highly concentrated inert species must not silence the whole cell.
    search: for (let i = 0; i < nEntries; i++) {
      slotA = _rxSlots[i];
      const chemA = refs[slotA];
      if (isUnary) {
        slotB = -1;
        transition = ChemicalRegistry.react(chemA, null, mode, catalyst);
        if (transition) break;
        continue;
      }
      const atomsA = chemA.atomCount;
      const openA = chemA.freeValence > 0;
      for (let j = i; j < nEntries; j++) {
        slotB = _rxSlots[j];
        const chemB = refs[slotB];
        if (atomsA + chemB.atomCount > maxAtoms && (isCondense || (isChelate && (openA || chemB.freeValence > 0)))) {
          continue;
        }
        transition = ChemicalRegistry.react(chemA, chemB, mode, catalyst);
        if (transition) break search;
      }
      if (mode === 'exchange') {
        // Intramolecular 2-bond skeletal isomerization or fallback ligand coupling
        transition = ChemicalRegistry.react(chemA, null, 'exchange', catalyst);
        if (transition) {
          isUnary = true;
          slotB = -1;
          break;
        }
        for (let j = i; j < nEntries; j++) {
          slotB = _rxSlots[j];
          const chemB = refs[slotB];
          if (atomsA + chemB.atomCount > maxAtoms && (openA || chemB.freeValence > 0)) continue;
          transition = ChemicalRegistry.react(chemA, chemB, 'chelate', catalyst);
          if (transition) break search;
        }
      }
    }

    if (!transition || !transition.products?.length) return;

    // Emergent cofactor catalysis: a spectator molecule matching the active gene's
    // receptor speeds kinetics and lowers activation barrier without creating energy.
    let cofactorBoost = 0;
    if (activeContract && totalCount > (isUnary ? 1 : 2)) {
      for (let i = 0; i < totalCount; i++) {
        if (amts[i] <= 0.04 || i === slotA || (!isUnary && i === slotB)) continue;
        const aff = this.affinity(refs[i], activeContract);
        if (aff >= 0.45) {
          const boost = clamp01((aff - 0.45) * 1.8) * Math.min(1, amts[i] * 0.8);
          if (boost > cofactorBoost) cofactorBoost = boost;
        }
      }
    }

    const amtA = amts[slotA];
    const amtB = isUnary ? 0 : amts[slotB];
    const avail = isUnary
      ? amtA
      : slotA === slotB
        ? amtA * 0.5
        : Math.min(amtA, amtB);
    const extent = Math.min(avail * (0.28 + cofactorBoost * 0.14), 0.22 * rate * (1 + cofactorBoost * 0.6));
    if (extent < 0.008) return;

    // Check thermodynamic / solar energy budget for endothermic synthesis
    const netEnergyCost = -transition.energyDelta * extent;
    if (netEnergyCost > 0 && this.energy < netEnergyCost * (1 - cofactorBoost * 0.35)) return;

    // Check the whole batch before withdrawing substrates. Repeated products
    // share one storage slot but each contributes to its concentration.
    const prods = transition.products;
    const nProds = prods.length;
    let slots = totalCount;
    let exportNew = false;

    if (nProds === 1) {
      const p0 = prods[0];
      const s0 = this._findChemSlotById(p0._regId);
      if (s0 < 0) slots++;
      if ((s0 >= 0 ? amts[s0] : 0) + extent > 12) return;
      exportNew = slots > config.chemistry.maxCellSpecies;
      if (exportNew) {
        if (!exudateSink) return;
        const ex0 = exudateSink.get(p0.getStructuralKey());
        const exports = ex0 ? exudateSink.size : exudateSink.size + 1;
        if (exports > 8 || (ex0 ? ex0.amount : 0) + extent > 4) return;
      }
    } else if (nProds === 2) {
      const p0 = prods[0];
      const p1 = prods[1];
      const s0 = this._findChemSlotById(p0._regId);
      if (p0._regId === p1._regId) {
        const q = extent * 2;
        if (s0 < 0) slots++;
        if ((s0 >= 0 ? amts[s0] : 0) + q > 12) return;
        exportNew = slots > config.chemistry.maxCellSpecies;
        if (exportNew) {
          if (!exudateSink) return;
          const ex0 = exudateSink.get(p0.getStructuralKey());
          const exports = ex0 ? exudateSink.size : exudateSink.size + 1;
          if (exports > 8 || (ex0 ? ex0.amount : 0) + q > 4) return;
        }
      } else {
        const s1 = this._findChemSlotById(p1._regId);
        if (s0 < 0) slots++;
        if (s1 < 0) slots++;
        if ((s0 >= 0 ? amts[s0] : 0) + extent > 12 || (s1 >= 0 ? amts[s1] : 0) + extent > 12) return;
        exportNew = slots > config.chemistry.maxCellSpecies;
        if (exportNew) {
          if (!exudateSink) return;
          let exports = exudateSink.size;
          if (s0 < 0) {
            const ex0 = exudateSink.get(p0.getStructuralKey());
            if (!ex0) exports++;
            if (exports > 8 || (ex0 ? ex0.amount : 0) + extent > 4) return;
          }
          if (s1 < 0) {
            const ex1 = exudateSink.get(p1.getStructuralKey());
            if (!ex1) exports++;
            if (exports > 8 || (ex1 ? ex1.amount : 0) + extent > 4) return;
          }
        }
      }
    } else {
      _rxProducts.clear();
      for (let i = 0; i < nProds; i++) {
        const p = prods[i];
        _rxProducts.set(p, (_rxProducts.get(p) || 0) + extent);
      }
      for (const [prod, quantity] of _rxProducts) {
        const s = this._findChemSlotById(prod._regId);
        if (s < 0) slots++;
        if ((s >= 0 ? amts[s] : 0) + quantity > 12) return;
      }
      exportNew = slots > config.chemistry.maxCellSpecies;
      if (exportNew) {
        if (!exudateSink) return;
        let exports = exudateSink.size;
        for (const [prod, quantity] of _rxProducts) {
          if (this._findChemSlotById(prod._regId) >= 0) continue;
          const entry = exudateSink.get(prod.getStructuralKey());
          if (!entry) exports++;
          if (exports > 8 || (entry?.amount || 0) + quantity > 4) return;
        }
      }
    }

    if (isUnary) {
      amts[slotA] -= extent;
    } else if (slotA === slotB) {
      amts[slotA] -= extent * 2;
    } else {
      amts[slotA] -= extent;
      amts[slotB] -= extent;
    }

    // Prune depleted reactants (higher slot index first so slot indices never shift!).
    const dropA = amts[slotA] <= 1e-4;
    const dropB = !isUnary && slotB !== slotA && amts[slotB] <= 1e-4;
    if (dropA && dropB) {
      if (slotA > slotB) {
        this._removeChemSlot(slotA);
        this._removeChemSlot(slotB);
      } else {
        this._removeChemSlot(slotB);
        this._removeChemSlot(slotA);
      }
    } else if (dropA) {
      this._removeChemSlot(slotA);
    } else if (dropB) {
      this._removeChemSlot(slotB);
    }

    // Reserve export slots before optional diffusion of existing products.
    let output = prods;
    if (exportNew && nProds > 1) {
      _rxOutput.length = 0;
      for (let k = 0; k < nProds; k++) _rxOutput.push(prods[k]);
      _rxOutput.sort((a, b) =>
        Number(this._findChemSlotById(a._regId) >= 0) - Number(this._findChemSlotById(b._regId) >= 0));
      output = _rxOutput;
    }
    const exportPerm = clamp(this.permeability * (1 + exportDrive * 0.65), 0.08, 0.98);
    for (let k = 0; k < output.length; k++) {
      const prod = output[k];
      let leak = 0;
      const rawLeak = extent * exportPerm * prod.traits.mobility;
      if (exudateSink) {
        const key = prod.getStructuralKey();
        const current = exudateSink.get(key);
        if (current || exudateSink.size < 8) {
          leak = exportNew && this._findChemSlotById(prod._regId) < 0 ? extent
            : Math.min(4 - (current?.amount || 0), rawLeak);
          if (current) current.amount += leak;
          else if (leak > 0) exudateSink.set(key, { chemical: prod, amount: leak });
        }
      }
      // Retain leaked mobile products in this cell's emergent surface pool.
      const surfAmt = leak > 0 ? leak : Math.min(rawLeak, 0.12);
      if (surfAmt > 1e-4 && this.age >= 4) {
        const key = prod.getStructuralKey();
        const pool = this.surfacePool;
        const curS = pool.get(key);
        if (curS) curS.amount = Math.min(2.0, curS.amount + surfAmt);
        else if (pool.size < 4) pool.set(key, { chemical: prod, amount: Math.min(2.0, surfAmt) });
      }
      this.storeChemical(prod, extent - leak);
    }

    this.energy = clamp01(this.energy + transition.energyDelta * extent);
    this._chemRevision++;
  }

  canDivide(meristemGate = 0.42) {
    if (this.id === 0) return false;
    if (this.divisionCooldown > 0) return false;
    return this.energy >= meristemGate && this.turgor >= 0.18 && this.totalChemicalAmount() >= 0.04;
  }

  /**
   * Conservatively resorbs an apoptotic cell's remaining chemicals, surface pool,
   * energy, and wall material into an adjacent surviving cell during edge collapse.
   */
  resorbInto(targetCell, exudateSink = null) {
    if (!targetCell || targetCell === this) return;
    targetCell.energy = clamp01(targetCell.energy + this.energy * 0.85);
    targetCell.structuralMass = clamp(targetCell.structuralMass + this.structuralMass * 0.35, 0.08, 0.95);
    for (let i = 0; i < this._chemCount; i++) {
      const amount = this._chemAmts[i];
      if (!(amount > 1e-4)) continue;
      const chemical = this._chemRefs[i];
      const accepted = targetCell.storeChemical(chemical, amount);
      const spill = amount - accepted;
      if (spill > 1e-4 && exudateSink) {
        const key = chemical.getStructuralKey();
        const cur = exudateSink.get(key);
        if (cur) cur.amount = Math.min(4, cur.amount + spill);
        else if (exudateSink.size < 8) exudateSink.set(key, { chemical, amount: Math.min(4, spill) });
      }
    }
    if (this._surfacePool && this._surfacePool.size > 0) {
      const dstPool = targetCell.surfacePool;
      for (const [key, entry] of this._surfacePool.entries()) {
        if (!(entry.amount > 1e-4)) continue;
        const cur = dstPool.get(key);
        if (cur) cur.amount = Math.min(2.0, cur.amount + entry.amount);
        else if (dstPool.size < 4) {
          dstPool.set(key, { chemical: entry.chemical, amount: Math.min(2.0, entry.amount) });
        }
      }
      this._surfacePool.clear();
    }
    this.clearChemicals();
    this.energy = 0;
    targetCell._chemRevision++;
  }

  /**
   * Splits resources & epigenetic memory into a newly divided daughter cell.
   */
  spawnDaughter(newId, siblingsLeft = 1, first = true) {
    // Charge once per mesh edit. Split the remaining budget equally even
    // when an edit inserts two vertices at once.
    if (first) this.energy = clamp01(this.energy - 0.18);
    const share = 1 / (1 + siblingsLeft);
    const sharedEnergy = this.energy * share;
    const structuralMass = this.structuralMass * share;
    this.energy -= sharedEnergy;
    this.structuralMass -= structuralMass;
    this.divisionCooldown = 4;

    const daughter = new Cell(newId, {
      generation: this.generation + 1,
      energy: sharedEnergy,
      structuralMass,
      epigenetic: this.epigenetic,
    });
    daughter.lastGeneIndex = this.lastGeneIndex;
    daughter.permeability = this.permeability;
    daughter.morphogenesis.edgeScale = this.morphogenesis.edgeScale;
    daughter.morphogenesis.anisotropy = this.morphogenesis.anisotropy;
    daughter.morphogenesis.curvature = this.morphogenesis.curvature;
    daughter.morphogenesis.tropism = this.morphogenesis.tropism;

    let writeIdx = 0;
    const ids = this._chemIds;
    const amts = this._chemAmts;
    const refs = this._chemRefs;
    const count = this._chemCount;
    for (let i = 0; i < count; i++) {
      let curAmt = amts[i];
      const chem = refs[i];
      const id = ids[i];
      const splitAmt = curAmt * share;
      if (splitAmt > 0.005) {
        curAmt -= splitAmt;
        daughter.storeChemical(chem, splitAmt);
      }
      if (curAmt > 1e-4) {
        ids[writeIdx] = id;
        amts[writeIdx] = curAmt;
        refs[writeIdx] = chem;
        writeIdx++;
      }
    }
    if (writeIdx !== count) {
      refs.length = writeIdx;
      this._chemCount = writeIdx;
      this._structureRev++;
    }
    this._chemRevision++;
    return daughter;
  }

  /**
   * O(1) cached Beer-Lambert chromophore RGB + bioluminescence + physical surface optics.
   */
  getAppearance() {
    const turg = this.turgor;
    const vitalityKey = this.energy + turg;
    const surfaceCount = this._surfacePool ? this._surfacePool.size : 0;
    const optKey = vitalityKey + this.structuralMass * 4.13 + surfaceCount * 0.17;
    if (this._cachedAppearance && this._cachedAppearanceRev === this._chemRevision) {
      if (this._cachedVitality === optKey) {
        return this._cachedAppearance;
      }
    } else {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let wAcc = 0;
      let lumAcc = 0;
      let absAcc = 0;
      let enSpreadAcc = 0;
      let totAmt = 0;

      const amts = this._chemAmts;
      const refs = this._chemRefs;
      const n = this._chemCount;
      for (let i = 0; i < n; i++) {
        const amt = amts[i];
        if (amt <= 0) continue;
        const chemical = refs[i];
        const opt = chemical.optics;
        const rgb = opt.rgb;
        absAcc += amt * (1 - (rgb[0] + rgb[1] + rgb[2]) / 3);
        enSpreadAcc += amt * (chemical.binding ? chemical.binding[1] : 0.28);
        totAmt += amt;
        const weight = amt * opt.chromophore;
        if (weight <= 0) continue;
        rAcc += opt.negLogR * weight;
        gAcc += opt.negLogG * weight;
        bAcc += opt.negLogB * weight;
        wAcc += weight;
        lumAcc += opt.luminescence * weight;
      }

      if (wAcc > 1e-4) {
        const depth = Math.log1p(12 * wAcc) / wAcc;
        const minAB = rAcc < gAcc ? rAcc : gAcc;
        const base = (minAB < bAcc ? minAB : bAcc) * 0.8;
        this._rawR = Math.exp((base - rAcc) * depth);
        this._rawG = Math.exp((base - gAcc) * depth);
        this._rawB = Math.exp((base - bAcc) * depth);
        this._rawLum = clamp01((lumAcc / wAcc) * 0.72);
      } else {
        this._rawR = 0.52;
        this._rawG = 0.52;
        this._rawB = 0.52;
        this._rawLum = 0;
      }
      this._rawLumLoad = lumAcc;
      this._rawAbsLoad = absAcc;
      this._rawSheen = totAmt > 1e-4 ? clamp01(enSpreadAcc / totAmt) : 0.28;
      this._cachedAppearanceRev = this._chemRevision;
    }

    // Hydration/vitality dim when wilting
    const vitalityShade = 0.58 + clamp01(vitalityKey * 0.5) * 0.42;
    const out = this._appearanceObj;
    out.r = clamp01(this._rawR * vitalityShade);
    out.g = clamp01(this._rawG * vitalityShade);
    out.b = clamp01(this._rawB * vitalityShade);
    out.luminescence = this._rawLum;

    // Rare concentrated bioluminescent bloom: requires genuinely high luminescence purity,
    // accumulated luminescent pigment mass, and live metabolic energy.
    const lumPurity = clamp01((this._rawLum - 0.091) / 0.032);
    const lumConc = 1 - Math.exp(-this._rawLumLoad * 6.0);
    const rawGlow = clamp01((lumPurity * lumConc * clamp01(this.energy) - 0.035) / 0.42);
    out.glow = rawGlow * rawGlow * (3 - 2 * rawGlow);

    // Surface roughness & reflectivity calibrated to real cell interquartile spreads:
    // lignified woody tissue -> dead-matte bark (0.85..0.94), hydrated waxy/mineral tissue -> glossy cuticle (0.10..0.24).
    const lign = this.lignification;
    const woodiness = clamp01((lign - 0.14) / 0.14);
    const hydration = clamp01((turg - 0.46) / 0.18);
    const surfPollen = surfaceCount > 0 ? this.surfacePollenAmount() : 0;
    const cuticleWax = clamp01(hydration * (1 - woodiness * 0.85) + Math.min(0.30, surfPollen * 0.25));
    out.roughness = clamp(0.46 + woodiness * 0.48 - cuticleWax * 0.36, 0.10, 0.94);
    const mineralContrast = clamp01((this._rawSheen - 0.28) / 0.08);
    out.reflectivity = clamp01((cuticleWax * 0.52 + mineralContrast * 0.48) * (1 - woodiness * 0.72));

    // Backlit subsurface translucency (SSS) + smooth gossamer transparency for thin, low-absorption hydrated tissue.
    const optDensity = 1 - Math.exp(-this._rawAbsLoad * 1.35);
    const thinness = clamp01((0.28 - this.structuralMass) / 0.16);
    out.translucency = clamp01(thinness * (0.25 + 0.75 * hydration) * (1 - optDensity * 0.75) * (1 - woodiness * 0.82));
    const gossamerRaw = clamp01((0.178 - this.structuralMass) / 0.072)
      * clamp01((0.22 - this._rawAbsLoad) / 0.13)
      * clamp01((turg - 0.48) / 0.16);
    const gossamer = gossamerRaw > 0 ? Math.pow(gossamerRaw, 0.6) : 0;
    out.opacity = clamp(1 - gossamer * 0.68, 0.32, 1.0);

    this._cachedAppearance = out;
    this._cachedVitality = optKey;
    return out;
  }

  serialize(indexMolecule = null) {
    const chemicals = new Array(this._chemCount);
    for (let i = 0; i < this._chemCount; i++) {
      const chem = this._chemRefs[i];
      const amt = round4(this._chemAmts[i]);
      chemicals[i] = indexMolecule
        ? [indexMolecule(chem), amt]
        : { molecule: chem.serialize(), amount: amt };
    }
    const hasSurface = this._surfacePool !== null && this._surfacePool.size > 0;
    const epi = this.epigenetic;
    return {
      id: this.id,
      lastGeneIndex: this.lastGeneIndex,
      age: this.age,
      generation: this.generation,
      energy: round4(this.energy),
      structuralMass: round4(this.structuralMass),
      permeability: round4(this.permeability),
      divisionCooldown: this.divisionCooldown,
      epigenetic: [round4(epi[0]), round4(epi[1]), round4(epi[2]), round4(epi[3])],
      morphogenesis: {
        edgeScale: round4(this.morphogenesis.edgeScale),
        anisotropy: round4(this.morphogenesis.anisotropy),
        curvature: round4(this.morphogenesis.curvature),
        tropism: round4(this.morphogenesis.tropism),
      },
      chemicals,
      surface: hasSurface
        ? (indexMolecule
          ? [...this._surfacePool.values()].map(({ chemical, amount }) => [indexMolecule(chemical), round4(amount)])
          : [...this._surfacePool.values()].map(({ chemical, amount }) => ({ molecule: chemical.serialize(), amount: round4(amount) })))
        : undefined,
    };
  }

  static deserialize(data, moleculeTable = null) {
    const cell = new Cell(Number(data?.id) || 0, {
      generation: Number(data?.generation) || 0,
      energy: Number(data?.energy) ?? 0.5,
      structuralMass: Number(data?.structuralMass) ?? 0.3,
      epigenetic: data?.epigenetic,
    });
    cell.lastGeneIndex = Number.isInteger(data?.lastGeneIndex) ? data.lastGeneIndex : -1;
    cell.age = Number(data?.age) || 0;
    cell.permeability = Number(data?.permeability) ?? 0.5;
    cell.divisionCooldown = Number(data?.divisionCooldown) || 0;
    if (data?.morphogenesis) {
      cell.morphogenesis = {
        edgeScale: clamp(Number(data.morphogenesis.edgeScale) || 1, 0.7, 1.4),
        anisotropy: clamp(Number(data.morphogenesis.anisotropy) || 1, 0.68, 1.55),
        curvature: clamp(Number(data.morphogenesis.curvature) || 0, -0.9, 0.9),
        tropism: clamp(Number(data.morphogenesis.tropism) ?? 0.2, -0.9, 0.95),
      };
    }
    if (Array.isArray(data?.chemicals)) {
      for (const item of data.chemicals) {
        if (Array.isArray(item)) {
          const chem = moleculeTable?.[item[0]];
          const amt = Number(item[1]);
          if (chem && amt > 0) {
            cell.storeChemical(chem instanceof Chemical ? chem : Chemical.deserialize(chem), amt);
          }
        } else if (item?.molecule && item?.amount > 0) {
          cell.storeChemical(Chemical.deserialize(item.molecule), Number(item.amount));
        }
      }
    }
    if (Array.isArray(data?.surface)) {
      for (const item of data.surface) {
        if (Array.isArray(item)) {
          const chem = moleculeTable?.[item[0]];
          const amt = Number(item[1]);
          if (chem && amt > 0) {
            const c = chem instanceof Chemical ? chem : Chemical.deserialize(chem);
            cell.surfacePool.set(c.getStructuralKey(), { chemical: c, amount: Math.min(2.0, amt) });
          }
        } else if (item?.molecule && item?.amount > 0) {
          const c = Chemical.deserialize(item.molecule);
          cell.surfacePool.set(c.getStructuralKey(), { chemical: c, amount: Math.min(2.0, Number(item.amount)) });
        }
      }
    }
    return cell;
  }
}
