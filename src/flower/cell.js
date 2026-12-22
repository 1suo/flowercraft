import { config } from '../config.js';
import { Chemical, ChemicalRegistry } from './chemical.js';
import { clamp, clamp01 } from './determinism.js';

// Compiled genes and registered molecules are immutable between mutations.
// Share binding calculations across all cells that express the same gene.
const receptorCache = new WeakMap();

// Module-level scratch buffers for zero-alloc reaction batch evaluation.
const _rxEntries = [];
const _rxScores = new Float64Array(32);
const _rxProducts = new Map();
const _rxOutput = [];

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
    // Per-cell pool of mobile reaction products leaked to the tissue surface.
    // Bees forage and exchange chemicals directly from this emergent pool.
    this.surfacePool = new Map();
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

    this.chemicals = new Map(); // structuralKey -> { chemical, amount }
    this.ligands = new Float32Array(8);
    this.state8 = new Float32Array(8);

    this._chemRevision = 0;
    this._structureRev = 0;
    this._chemList = [];
    this._chemListRev = -1;
    this._chemListSize = -1;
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
    this._appearanceObj = { r: 0.52, g: 0.52, b: 0.52, luminescence: 0 };
  }

  // Return the accepted quantity so rejected material stays with the donor.
  storeChemical(chemical, amount, capacity = config.chemistry.maxCellSpecies) {
    if (!chemical || !(amount > 0)) return 0;
    const key = chemical.getStructuralKey();
    let entry = this.chemicals.get(key);
    if (!entry) {
      if (this.chemicals.size >= capacity) return 0;
      entry = { key, chemical: ChemicalRegistry.register(chemical), amount: 0 };
      this.chemicals.set(key, entry);
      this._structureRev++;
    }
    const accepted = Math.min(12 - entry.amount, amount);
    if (accepted > 0) {
      entry.amount += accepted;
      this._chemRevision++;
    }
    return accepted;
  }

  getChemEntries() {
    if (this._chemListRev === this._structureRev && this._chemListSize === this.chemicals.size) {
      return this._chemList;
    }
    const list = this._chemList;
    list.length = 0;
    for (const [key, entry] of this.chemicals.entries()) {
      if (entry.key === undefined) entry.key = key;
      list.push(entry);
    }
    this._chemListRev = this._structureRev;
    this._chemListSize = list.length;
    return list;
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
    const entries = this.getChemEntries();
    for (let i = 0; i < entries.length; i++) {
      const { chemical, amount } = entries[i];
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

  // Live lignification combines deposited wall mass with intracellular rigid-polymer
  // vs mobile-solute balance and hydraulic softness (1 - turgor).
  get lignification() {
    this._refreshMechanicalChemistry();
    const chemRigidity = this._rigid / Math.max(1e-8, this._rigid + this._mobile + 0.35);
    return clamp01(this.structuralMass * 0.55 + chemRigidity * 0.35 + (1 - this.turgor) * 0.10);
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
   * Computes the 8-channel input vector consumed by cis-regulatory promoters and GeneVM,
   * plus the 8-channel concentration-weighted molecular ligand profile.
   */
  updateStateVector(apexSignal, degree) {
    this._refreshMechanicalChemistry();
    const turg = this._mobile / Math.max(1e-8, this._mobile + this.structuralMass);
    this.state8[0] = clamp01(this.lightExposure);
    this.state8[1] = clamp01(turg);
    this.state8[2] = clamp01(this.energy);
    this.state8[3] = clamp01(this.structuralMass);
    this.state8[4] = this._photoChromoNorm;
    this.state8[5] = clamp01(apexSignal);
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

    // Reversible structural remodeling driven by live rigid-polymer vs mobile-solute balance & turgor.
    const rigidEquilibrium = clamp(this._rigid / (this._rigid + this._mobile * 0.25 + 0.25), 0.12, 0.95);
    const wallDelta = rigidEquilibrium - this.structuralMass;
    const remodelRate = wallDelta >= 0
      ? 0.065 * (0.45 + 0.55 * (1 - turg))
      : 0.024 * (0.40 + 0.60 * turg) * (intent.reactionMode === 'cleave' ? 1.5 : 1.0);
    this.structuralMass = clamp(this.structuralMass + wallDelta * remodelRate, 0.08, 0.95);

    // 3. Catalyzed molecular-graph reactions via compiled enzymatic active sites
    const exportDrive = intent.exportDrive ?? intent.bloomDrive ?? 0;
    if (intent.reactionMode !== 'none' && intent.reactionRate > 0.14 && this.chemicals.size > 0) {
      this._runCatalyzedReaction(intent.reactionMode, intent.reactionRate, exudateSink, exportDrive, intent.enzyme ?? intent.catalystBias ?? 0, activeContract);
    }
    if (intent.secondaryReactionMode && intent.secondaryReactionMode !== 'none' && intent.secondaryReactionRate > 0.14 && this.chemicals.size > 0) {
      this._runCatalyzedReaction(intent.secondaryReactionMode, intent.secondaryReactionRate * 0.8, exudateSink, exportDrive, intent.secondaryEnzyme ?? intent.secondaryCatalystBias ?? 0, activeContract);
    }
  }

  surfacePollenAmount() {
    let total = 0;
    for (const entry of this.surfacePool.values()) total += entry.amount;
    return total;
  }

  // Optical attraction computed purely from the pooled molecules' own optics.
  surfacePollenAttraction() {
    let total = 0;
    for (const { chemical, amount } of this.surfacePool.values()) {
      const opt = chemical.optics;
      total += amount * (0.2 + opt.chromophore * 0.9 + opt.luminescence * 1.1);
    }
    return total;
  }

  withdrawSurface(maxAmount = 0.5) {
    if (maxAmount <= 0 || this.surfacePool.size === 0) return [];
    const taken = [];
    let left = maxAmount;
    for (const [key, entry] of this.surfacePool.entries()) {
      if (left <= 1e-4) break;
      const take = Math.min(entry.amount, left);
      if (take > 1e-4) {
        entry.amount -= take;
        left -= take;
        taken.push({ chemical: entry.chemical, amount: take });
      }
      if (entry.amount <= 1e-4) this.surfacePool.delete(key);
    }
    if (taken.length) this._chemRevision++;
    return taken;
  }

  _runCatalyzedReaction(mode, rate, exudateSink, exportDrive = 0, catalyst = 0, activeContract = null) {
    _rxEntries.length = 0;
    const chemEntries = this.getChemEntries();
    for (let i = 0; i < chemEntries.length; i++) {
      const e = chemEntries[i];
      if (e.amount > 0.08) _rxEntries.push(e);
    }
    const nEntries = _rxEntries.length;
    if (!nEntries) return;
    const bias = catalyst && typeof catalyst === 'object' ? (catalyst.bias ?? 0) : ((Number(catalyst) | 0) & 3);
    if (nEntries > 1) {
      // Precompute scalar sort keys & run closure-free insertion sort (N <= 10)
      for (let i = 0; i < nEntries; i++) {
        const e = _rxEntries[i];
        const tr = e.chemical.traits;
        if (bias === 1) _rxScores[i] = tr.reactivity;
        else if (bias === 2) _rxScores[i] = -(e.amount / (0.2 + tr.reactivity));
        else if (bias === 3) _rxScores[i] = e.chemical.optics.chromophore + tr.polarity;
        else _rxScores[i] = e.amount * (0.4 + tr.reactivity);
      }
      for (let i = 1; i < nEntries; i++) {
        const item = _rxEntries[i];
        const score = _rxScores[i];
        let j = i - 1;
        while (j >= 0 && _rxScores[j] < score) {
          _rxEntries[j + 1] = _rxEntries[j];
          _rxScores[j + 1] = _rxScores[j];
          j--;
        }
        _rxEntries[j + 1] = item;
        _rxScores[j + 1] = score;
      }
    }

    let isUnary = mode === 'cyclize' || mode === 'cleave' || mode === 'reduce' || mode === 'open_ring';
    let primary, secondary, transition;
    // A highly concentrated inert species must not silence the whole cell.
    search: for (let i = 0; i < _rxEntries.length; i++) {
      primary = _rxEntries[i];
      if (isUnary) {
        secondary = null;
        transition = ChemicalRegistry.react(primary.chemical, null, mode, catalyst);
        if (transition) break;
        continue;
      }
      for (let j = i; j < _rxEntries.length; j++) {
        secondary = _rxEntries[j];
        transition = ChemicalRegistry.react(primary.chemical, secondary.chemical, mode, catalyst);
        if (transition) break search;
      }
      if (mode === 'exchange') {
        // Intramolecular 2-bond skeletal isomerization or fallback ligand coupling
        transition = ChemicalRegistry.react(primary.chemical, null, 'exchange', catalyst);
        if (transition) {
          isUnary = true;
          secondary = null;
          break;
        }
        for (let j = i; j < _rxEntries.length; j++) {
          secondary = _rxEntries[j];
          transition = ChemicalRegistry.react(primary.chemical, secondary.chemical, 'chelate', catalyst);
          if (transition) break search;
        }
      }
    }

    if (!transition || !transition.products?.length) return;

    // Emergent cofactor catalysis: a spectator molecule matching the active gene's
    // receptor speeds kinetics and lowers activation barrier without creating energy.
    let cofactorBoost = 0;
    if (activeContract && chemEntries.length > (isUnary ? 1 : 2)) {
      for (let i = 0; i < chemEntries.length; i++) {
        const e = chemEntries[i];
        if (e.amount <= 0.04 || e === primary || (!isUnary && e === secondary)) continue;
        const aff = this.affinity(e.chemical, activeContract);
        if (aff >= 0.45) {
          const boost = clamp01((aff - 0.45) * 1.8) * Math.min(1, e.amount * 0.8);
          if (boost > cofactorBoost) cofactorBoost = boost;
        }
      }
    }

    const avail = isUnary
      ? primary.amount
      : primary.chemical === secondary.chemical
        ? primary.amount * 0.5
        : Math.min(primary.amount, secondary.amount);
    const extent = Math.min(avail * (0.28 + cofactorBoost * 0.14), 0.22 * rate * (1 + cofactorBoost * 0.6));
    if (extent < 0.008) return;

    // Check thermodynamic / solar energy budget for endothermic synthesis
    const netEnergyCost = -transition.energyDelta * extent;
    if (netEnergyCost > 0 && this.energy < netEnergyCost * (1 - cofactorBoost * 0.35)) return;

    // Check the whole batch before withdrawing substrates. Repeated products
    // share one storage slot but each contributes to its concentration.
    const prods = transition.products;
    const nProds = prods.length;
    let slots = this.chemicals.size;
    let exportNew = false;
    if (nProds === 1) {
      const k0 = prods[0].getStructuralKey();
      const e0 = this.chemicals.get(k0);
      if (!e0) slots++;
      if ((e0 ? e0.amount : 0) + extent > 12) return;
      exportNew = slots > config.chemistry.maxCellSpecies;
      if (exportNew) {
        if (!exudateSink) return;
        const ex0 = exudateSink.get(k0);
        const exports = ex0 ? exudateSink.size : exudateSink.size + 1;
        if (exports > 8 || (ex0 ? ex0.amount : 0) + extent > 4) return;
      }
    } else if (nProds === 2) {
      const k0 = prods[0].getStructuralKey();
      const k1 = prods[1].getStructuralKey();
      const e0 = this.chemicals.get(k0);
      if (k0 === k1) {
        const q = extent * 2;
        if (!e0) slots++;
        if ((e0 ? e0.amount : 0) + q > 12) return;
        exportNew = slots > config.chemistry.maxCellSpecies;
        if (exportNew) {
          if (!exudateSink) return;
          const ex0 = exudateSink.get(k0);
          const exports = ex0 ? exudateSink.size : exudateSink.size + 1;
          if (exports > 8 || (ex0 ? ex0.amount : 0) + q > 4) return;
        }
      } else {
        const e1 = this.chemicals.get(k1);
        if (!e0) slots++;
        if (!e1) slots++;
        if ((e0 ? e0.amount : 0) + extent > 12 || (e1 ? e1.amount : 0) + extent > 12) return;
        exportNew = slots > config.chemistry.maxCellSpecies;
        if (exportNew) {
          if (!exudateSink) return;
          let exports = exudateSink.size;
          if (!e0) {
            const ex0 = exudateSink.get(k0);
            if (!ex0) exports++;
            if (exports > 8 || (ex0 ? ex0.amount : 0) + extent > 4) return;
          }
          if (!e1) {
            const ex1 = exudateSink.get(k1);
            if (!ex1) exports++;
            if (exports > 8 || (ex1 ? ex1.amount : 0) + extent > 4) return;
          }
        }
      }
    } else {
      _rxProducts.clear();
      for (let i = 0; i < nProds; i++) {
        const key = prods[i].getStructuralKey();
        _rxProducts.set(key, (_rxProducts.get(key) || 0) + extent);
      }
      for (const [key, quantity] of _rxProducts) {
        const entry = this.chemicals.get(key);
        if (!entry) slots++;
        if ((entry?.amount || 0) + quantity > 12) return;
      }
      exportNew = slots > config.chemistry.maxCellSpecies;
      if (exportNew) {
        if (!exudateSink) return;
        let exports = exudateSink.size;
        for (const [key, quantity] of _rxProducts) {
          if (this.chemicals.has(key)) continue;
          const entry = exudateSink.get(key);
          if (!entry) exports++;
          if (exports > 8 || (entry?.amount || 0) + quantity > 4) return;
        }
      }
    }

    if (isUnary) {
      primary.amount -= extent;
    } else if (primary.chemical === secondary.chemical) {
      primary.amount -= extent * 2;
    } else {
      primary.amount -= extent;
      secondary.amount -= extent;
    }
    // Prune depleted reactants so dead 0-amount entries never clog species slots.
    if (primary.amount <= 1e-4) {
      this.chemicals.delete(primary.key ?? primary.chemical.getStructuralKey());
      this._structureRev++;
    }
    if (!isUnary && secondary !== primary && secondary.amount <= 1e-4) {
      this.chemicals.delete(secondary.key ?? secondary.chemical.getStructuralKey());
      this._structureRev++;
    }

    // Reserve export slots before optional diffusion of existing products.
    let output = transition.products;
    if (exportNew && transition.products.length > 1) {
      _rxOutput.length = 0;
      for (let k = 0; k < transition.products.length; k++) _rxOutput.push(transition.products[k]);
      _rxOutput.sort((a, b) =>
        Number(this.chemicals.has(a.getStructuralKey())) - Number(this.chemicals.has(b.getStructuralKey())));
      output = _rxOutput;
    }
    const exportPerm = clamp(this.permeability * (1 + exportDrive * 0.65), 0.08, 0.98);
    for (const prod of output) {
      let leak = 0;
      const key = prod.getStructuralKey();
      const rawLeak = extent * exportPerm * prod.traits.mobility;
      if (exudateSink) {
        const current = exudateSink.get(key);
        if (current || exudateSink.size < 8) {
          leak = exportNew && !this.chemicals.has(key) ? extent
            : Math.min(4 - (current?.amount || 0), rawLeak);
          if (current) current.amount += leak;
          else if (leak > 0) exudateSink.set(key, { chemical: prod, amount: leak });
        }
      }
      // Retain leaked mobile products in this cell's emergent surface pool.
      const surfAmt = leak > 0 ? leak : Math.min(rawLeak, 0.12);
      if (surfAmt > 1e-4 && this.age >= 4) {
        const curS = this.surfacePool.get(key);
        if (curS) curS.amount = Math.min(2.0, curS.amount + surfAmt);
        else if (this.surfacePool.size < 4) this.surfacePool.set(key, { chemical: prod, amount: Math.min(2.0, surfAmt) });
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
    for (const { chemical, amount } of this.chemicals.values()) {
      if (!(amount > 1e-4)) continue;
      const accepted = targetCell.storeChemical(chemical, amount);
      const spill = amount - accepted;
      if (spill > 1e-4 && exudateSink) {
        const key = chemical.getStructuralKey();
        const cur = exudateSink.get(key);
        if (cur) cur.amount = Math.min(4, cur.amount + spill);
        else if (exudateSink.size < 8) exudateSink.set(key, { chemical, amount: Math.min(4, spill) });
      }
    }
    for (const [key, entry] of this.surfacePool.entries()) {
      if (!(entry.amount > 1e-4)) continue;
      const cur = targetCell.surfacePool.get(key);
      if (cur) cur.amount = Math.min(2.0, cur.amount + entry.amount);
      else if (targetCell.surfacePool.size < 4) {
        targetCell.surfacePool.set(key, { chemical: entry.chemical, amount: Math.min(2.0, entry.amount) });
      }
    }
    this.chemicals.clear();
    this._structureRev++;
    this.surfacePool.clear();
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
    daughter.morphogenesis = { ...this.morphogenesis };

    for (const [key, entry] of this.chemicals.entries()) {
      const splitAmt = entry.amount * share;
      if (splitAmt > 0.005) {
        entry.amount -= splitAmt;
        daughter.storeChemical(entry.chemical, splitAmt);
        if (entry.amount <= 1e-4) {
          this.chemicals.delete(key);
          this._structureRev++;
        }
      }
    }
    this._chemRevision++;
    return daughter;
  }

  /**
   * O(1) cached Beer-Lambert chromophore RGB + bioluminescence projection.
   */
  getAppearance() {
    const vitalityKey = this.energy + this.turgor;
    if (this._cachedAppearance && this._cachedAppearanceRev === this._chemRevision) {
      if (this._cachedVitality === vitalityKey) {
        return this._cachedAppearance;
      }
    } else {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let wAcc = 0;
      let lumAcc = 0;

      const entries = this.getChemEntries();
      for (let i = 0; i < entries.length; i++) {
        const { chemical, amount } = entries[i];
        const opt = chemical.optics;
        const weight = amount * opt.chromophore;
        if (weight <= 0) continue;
        rAcc += (opt.negLogR ?? -Math.log(Math.max(0.001, opt.rgb[0]))) * weight;
        gAcc += (opt.negLogG ?? -Math.log(Math.max(0.001, opt.rgb[1]))) * weight;
        bAcc += (opt.negLogB ?? -Math.log(Math.max(0.001, opt.rgb[2]))) * weight;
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
      this._cachedAppearanceRev = this._chemRevision;
    }

    // Hydration/vitality dim when wilting
    const vitalityShade = 0.58 + clamp01(vitalityKey * 0.5) * 0.42;
    const out = this._appearanceObj;
    out.r = clamp01(this._rawR * vitalityShade);
    out.g = clamp01(this._rawG * vitalityShade);
    out.b = clamp01(this._rawB * vitalityShade);
    out.luminescence = this._rawLum;

    this._cachedAppearance = out;
    this._cachedVitality = vitalityKey;
    return out;
  }

  serialize(indexMolecule = null) {
    return {
      id: this.id,
      lastGeneIndex: this.lastGeneIndex,
      age: this.age,
      generation: this.generation,
      energy: Number(this.energy.toFixed(4)),
      structuralMass: Number(this.structuralMass.toFixed(4)),
      permeability: Number(this.permeability.toFixed(4)),
      divisionCooldown: this.divisionCooldown,
      epigenetic: Array.from(this.epigenetic, (v) => Number(v.toFixed(4))),
      morphogenesis: {
        edgeScale: Number(this.morphogenesis.edgeScale.toFixed(4)),
        anisotropy: Number(this.morphogenesis.anisotropy.toFixed(4)),
        curvature: Number(this.morphogenesis.curvature.toFixed(4)),
        tropism: Number(this.morphogenesis.tropism.toFixed(4)),
      },
      chemicals: indexMolecule
        ? [...this.chemicals.values()].map(({ chemical, amount }) => [
          indexMolecule(chemical),
          Number(amount.toFixed(4)),
        ])
        : [...this.chemicals.values()].map(({ chemical, amount }) => ({
          molecule: chemical.serialize(),
          amount: Number(amount.toFixed(4)),
        })),
      surface: this.surfacePool.size
        ? (indexMolecule
          ? [...this.surfacePool.values()].map(({ chemical, amount }) => [indexMolecule(chemical), Number(amount.toFixed(4))])
          : [...this.surfacePool.values()].map(({ chemical, amount }) => ({ molecule: chemical.serialize(), amount: Number(amount.toFixed(4)) })))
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
