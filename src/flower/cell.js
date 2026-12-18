import { config } from '../config.js';
import { Chemical, ChemicalRegistry } from './chemical.js';
import { clamp, clamp01 } from './determinism.js';
import { evaluateReceptorLobe } from './genevm.js';

// Compiled genes and registered molecules are immutable between mutations.
// Share binding calculations across all cells that express the same gene.
const receptorCache = new WeakMap();

export class Cell {
  constructor(id, {
    generation = 0,
    energy = 0.58,
    moisture = 0.72,
    structuralMass = 0.32,
    epigenetic = null,
    polarity = null,
  } = {}) {
    this.id = id;
    this.age = 0;
    this.generation = generation;
    this.energy = energy;
    this.moisture = moisture;
    this.lightExposure = 0.7;
    this.structuralMass = structuralMass;
    this.permeability = 0.55;
    this.polarPump = 0.1;
    this.bloom = 0;
    this.divisionCooldown = id === 0 ? 9999 : 2;
    this.lastGeneIndex = -1;

    this.epigenetic = new Float32Array(4);
    if (epigenetic) {
      for (let i = 0; i < 4; i++) this.epigenetic[i] = clamp(Number(epigenetic[i]) || 0, -1, 1);
    }

    this.polarity = {
      x: Number(polarity?.x) || 0,
      y: Number.isFinite(Number(polarity?.y)) ? Number(polarity.y) : 1,
      z: Number(polarity?.z) || 0,
    };

    this.morphogenesis = {
      edgeScale: 1.0,
      anisotropy: 1.0,
      curvature: 0.0,
      tropism: 0.25,
      divisionAngle: 0.0,
    };

    this.chemicals = new Map(); // structuralKey -> { chemical, amount }
    this.ligands = new Float32Array(4);
    this.state8 = new Float32Array(8);

    this._chemRevision = 0;
    this._cachedAppearance = null;
    this._cachedAppearanceRev = -1;
  }

  // Return the accepted quantity so rejected material stays with the donor.
  storeChemical(chemical, amount, capacity = config.chemistry.maxCellSpecies) {
    if (!chemical || !(amount > 0)) return 0;
    const key = chemical.getStructuralKey();
    let entry = this.chemicals.get(key);
    if (!entry) {
      if (this.chemicals.size >= capacity) return 0;
      entry = { chemical: ChemicalRegistry.register(chemical), amount: 0 };
      this.chemicals.set(key, entry);
    }
    const accepted = Math.min(12 - entry.amount, amount);
    entry.amount += accepted;
    this._chemRevision++;
    return accepted;
  }

  importChemical(chemical, amount) {
    // Leave room for a reaction with two distinct products.
    return this.storeChemical(chemical, amount, config.chemistry.maxCellSpecies - 2);
  }

  totalChemicalAmount() {
    let sum = 0;
    for (const entry of this.chemicals.values()) sum += entry.amount;
    return sum;
  }

  /**
   * Selective membrane binding affinity against a compiled gene's primary receptor pocket.
   */
  affinity(chemical, contract) {
    if (!contract) return 1;
    let sites = receptorCache.get(contract);
    if (!sites) receptorCache.set(contract, sites = new WeakMap());
    const cached = sites.get(chemical);
    if (cached !== undefined) return cached;
    const lobe = contract.receptors ? contract.receptors[0] : contract.promoter;
    let distance = 0;
    for (let i = 0; i < chemical.binding.length; i++) {
      const delta = chemical.binding[i] - lobe[i];
      distance += delta * delta;
    }
    const binding = Math.exp(-10 * distance);
    sites.set(chemical, binding);
    return binding;
  }

  absorbFromReservoir(reservoir, uptakeFactor = 0.2, contract = null) {
    if (this.permeability <= 0.05 || uptakeFactor <= 0) return;
    let peak = 1e-8;
    for (const entry of reservoir.values()) {
      if (entry.amount > 0.01) peak = Math.max(peak, this.affinity(entry.chemical, contract));
    }
    for (const entry of reservoir.values()) {
      if (entry.amount <= 0.01) continue;
      const chem = entry.chemical;
      const selectivity = (0.08 + 2.5 * this.affinity(chem, contract) / peak) * this.permeability * (0.35 + chem.traits.permeability * 0.65);
      const draw = Math.min(entry.amount * 0.18, entry.amount * uptakeFactor * selectivity);
      if (draw > 0.002) {
        const accepted = this.importChemical(chem, draw);
        entry.amount -= accepted;
        this.moisture = clamp01(this.moisture + accepted * chem.traits.mobility * 0.36);
      }
    }
  }

  /**
   * Computes the 8-channel local input vector consumed by cis-regulatory promoters and GeneVM.
   * Uses strictly local acropetal morphogen decay & 1-hop neighbor lateral contrast (no global maxHop oracle!).
   */
  updateStateVector(localMorphogen, lateralContrast = 0.5) {
    this.ligands.fill(0);
    let photoLoad = 0;
    let chromoLoad = 0;
    let total = 0;
    for (const { chemical, amount } of this.chemicals.values()) {
      total += amount;
      for (let i = 0; i < 4; i++) this.ligands[i] += amount * chemical.binding[i];
      photoLoad += chemical.traits.photosynthetic * amount;
      chromoLoad += chemical.optics.chromophore * amount;
    }
    const inv = 1 / Math.max(0.25, total);
    for (let i = 0; i < 4; i++) this.ligands[i] /= total + 0.25;
    this.state8[0] = clamp01(this.lightExposure);
    this.state8[1] = clamp01(this.moisture);
    this.state8[2] = clamp01(this.energy);
    this.state8[3] = clamp01(this.structuralMass);
    this.state8[4] = clamp01((chromoLoad + photoLoad) * inv * 0.68);
    this.state8[5] = clamp01(localMorphogen);
    this.state8[6] = clamp01(lateralContrast);
    this.state8[7] = clamp01(this.epigenetic[0] * 0.5 + 0.5);
    return this.state8;
  }

  /**
   * Executes cellular photosynthesis, basal respiration, and receptor-specific molecular reactions.
   */
  metabolize(intent, exudateSink = null, activeContract = null) {
    this.age++;
    this._cachedAppearance = null;
    if (this.divisionCooldown > 0 && this.id !== 0) this.divisionCooldown--;

    // 1. Apply GeneVM state updates
    this.lastGeneIndex = intent.primaryGene;
    this.permeability = clamp(this.permeability * 0.55 + intent.permeability * 0.45, 0.08, 0.96);
    this.polarPump = clamp(this.polarPump * 0.5 + intent.polarPump * 0.5, -1, 1);
    this.morphogenesis.edgeScale = clamp(this.morphogenesis.edgeScale * 0.62 + intent.edgeScale * 0.38, 0.72, 1.38);
    this.morphogenesis.anisotropy = clamp(this.morphogenesis.anisotropy * 0.62 + intent.anisotropy * (0.28 + 0.16 * this.state8[4]), 0.70, 1.42);
    this.morphogenesis.curvature = clamp(this.morphogenesis.curvature * 0.58 + intent.curvature * 0.42, -0.9, 0.9);
    this.morphogenesis.tropism = clamp(this.morphogenesis.tropism * 0.64 + intent.tropism * 0.36, -0.9, 0.95);
    this.morphogenesis.divisionAngle = Number.isFinite(intent.divisionAngle) ? intent.divisionAngle : 0;

    this.epigenetic[0] = clamp(this.epigenetic[0] * 0.88 + intent.epigeneticDelta0, -1, 1);
    this.epigenetic[1] = clamp(this.epigenetic[1] * 0.88 + intent.epigeneticDelta1, -1, 1);
    this.epigenetic[2] = clamp(this.epigenetic[2] * 0.88 + intent.epigeneticDelta2, -1, 1);
    this.epigenetic[3] = clamp(this.epigenetic[3] * 0.88 + intent.epigeneticDelta3, -1, 1);

    // 2. Solar photosynthesis & metabolic respiration
    let photoCapacity = 0;
    let rigidLoad = 0;
    for (const { chemical, amount } of this.chemicals.values()) {
      photoCapacity += chemical.traits.photosynthetic * Math.sqrt(amount) * 0.30;
      rigidLoad += amount * chemical.traits.rigidity;
    }

    const hydrationEfficiency = 0.32 + this.moisture * 0.68;
    const solarGain = this.lightExposure * Math.min(0.44, photoCapacity) * hydrationEfficiency;
    const upkeep = 0.030 + this.structuralMass * 0.024 + this.bloom * 0.018;
    this.energy = clamp01(this.energy + solarGain - upkeep);
    this.moisture = clamp01(this.moisture - 0.023 * (0.5 + this.lightExposure * 0.7));
    this.structuralMass = clamp(this.structuralMass + 0.024 * rigidLoad / (1 + rigidLoad), 0, 0.95);

    // 3. Receptor-guided catalyzed molecular-graph reaction
    const lobeVec = activeContract?.receptors?.[intent.reactionLobe & 3] || null;
    if (intent.reactionMode !== 'none' && intent.reactionRate > 0.12 && this.chemicals.size > 0) {
      this._runCatalyzedReaction(intent.reactionMode, intent.reactionRate, exudateSink, lobeVec);
    }

    // 4. Reproductive bloom accumulation on chromophore-rich mature tissue
    if (this.age >= 4 && intent.bloomDrive > 0.16 && this.energy > 0.28) {
      this.bloom = clamp01(this.bloom * 0.86 + intent.bloomDrive * (0.32 + this.state8[4] * 0.68) * 0.34);
    } else {
      this.bloom = clamp01(this.bloom * 0.95);
    }
  }

  _runCatalyzedReaction(mode, rate, exudateSink, receptorLobe = null) {
    const entries = [...this.chemicals.values()].filter((e) => e.amount > 0.06);
    if (!entries.length) return;
    if (mode === 'cyclize' && this.lightExposure < 0.2) return;

    // Score substrates by concentration * reactivity * enzyme receptor-pocket complementarity
    const substrateWeight = (entry) => {
      const pocket = receptorLobe ? 0.35 + 1.65 * evaluateReceptorLobe(receptorLobe, entry.chemical.binding) : 1.0;
      return entry.amount * (0.35 + entry.chemical.traits.reactivity) * pocket;
    };
    entries.sort((a, b) => substrateWeight(b) - substrateWeight(a));

    const isUnary = mode === 'cyclize' || mode === 'cleave';
    let bestPrimary = null;
    let bestSecondary = null;
    let bestTransition = null;
    let bestScore = -Infinity;

    const cap = Math.min(entries.length, 6);
    for (let i = 0; i < cap; i++) {
      const p = entries[i];
      for (let j = i; j < (isUnary ? i + 1 : cap); j++) {
        const s = entries[j];
        const cand = ChemicalRegistry.react(p.chemical, isUnary ? null : s.chemical, mode);
        if (!cand?.products?.length) continue;
        // Photochemical coupling allows solar flux to drive endothermic ring/pi synthesis
        const solarAssist = mode === 'cyclize' ? this.lightExposure * 0.18 : this.lightExposure * 0.06;
        const prodAffinity = receptorLobe
          ? evaluateReceptorLobe(receptorLobe, cand.products[0].binding) * 0.25
          : 0;
        const score = (substrateWeight(p) + (isUnary ? 0 : substrateWeight(s) * 0.6))
          * (1 + cand.energyDelta + solarAssist + prodAffinity);
        if (score > bestScore) {
          bestScore = score;
          bestPrimary = p;
          bestSecondary = s;
          bestTransition = cand;
        }
      }
    }

    if (!bestTransition || !bestPrimary) return;

    const avail = isUnary
      ? bestPrimary.amount
      : bestPrimary.chemical === bestSecondary.chemical
        ? bestPrimary.amount * 0.5
        : Math.min(bestPrimary.amount, bestSecondary.amount);
    const extent = Math.min(avail * 0.30, 0.24 * rate);
    if (extent < 0.008) return;

    // Photochemical energy helps pay endothermic bond upgrades; remainder comes from cellular ATP/energy
    const photoCredit = mode === 'cyclize' ? this.lightExposure * 0.16 * extent : 0;
    const netEnergyDelta = bestTransition.energyDelta * extent + photoCredit;
    if (netEnergyDelta < 0 && this.energy < -netEnergyDelta) return;

    const products = new Map();
    for (const product of bestTransition.products) {
      const key = product.getStructuralKey();
      products.set(key, (products.get(key) || 0) + extent);
    }
    let slots = this.chemicals.size;
    for (const [key, quantity] of products) {
      const entry = this.chemicals.get(key);
      if (!entry) slots++;
      if ((entry?.amount || 0) + quantity > 12) return;
    }
    const exportNew = slots > config.chemistry.maxCellSpecies;
    if (exportNew) {
      if (!exudateSink) return;
      let exports = exudateSink.size;
      for (const [key, quantity] of products) {
        if (this.chemicals.has(key)) continue;
        const entry = exudateSink.get(key);
        if (!entry) exports++;
        if (exports > 8 || (entry?.amount || 0) + quantity > 4) return;
      }
    }

    if (isUnary) {
      bestPrimary.amount -= extent;
    } else if (bestPrimary.chemical === bestSecondary.chemical) {
      bestPrimary.amount -= extent * 2;
    } else {
      bestPrimary.amount -= extent;
      bestSecondary.amount -= extent;
    }

    const output = exportNew
      ? [...bestTransition.products].sort((a, b) =>
        Number(this.chemicals.has(a.getStructuralKey())) - Number(this.chemicals.has(b.getStructuralKey())))
      : bestTransition.products;

    for (const prod of output) {
      let leak = 0;
      if (exudateSink) {
        const key = prod.getStructuralKey();
        const current = exudateSink.get(key);
        if (current || exudateSink.size < 8) {
          leak = exportNew && !this.chemicals.has(key)
            ? extent
            : Math.min(4 - (current?.amount || 0), extent * this.permeability * prod.traits.mobility);
          if (current) current.amount += leak;
          else if (leak > 0) exudateSink.set(key, { chemical: prod, amount: leak });
        }
      }
      this.storeChemical(prod, extent - leak);
    }

    this.energy = clamp01(this.energy + netEnergyDelta);
    this._chemRevision++;
  }

  canDivide(meristemGate = 0.42) {
    if (this.id === 0) return false;
    if (this.divisionCooldown > 0) return false;
    return this.energy >= meristemGate && this.moisture >= 0.18 && this.totalChemicalAmount() >= 0.04;
  }

  /**
   * Splits resources, rotated tangent-plane polarity & epigenetic memory into a daughter cell.
   */
  spawnDaughter(newId, siblingsLeft = 1, first = true) {
    if (first) this.energy = clamp01(this.energy - 0.18);
    const share = 1 / (1 + siblingsLeft);
    const sharedEnergy = this.energy * share;
    const sharedMoisture = this.moisture * share;
    const structuralMass = this.structuralMass * share;
    this.energy -= sharedEnergy;
    this.moisture -= sharedMoisture;
    this.structuralMass -= structuralMass;
    this.divisionCooldown = 4;

    // Rotate inherited polarity vector by the gene-steered divisionAngle
    const theta = this.morphogenesis.divisionAngle + (siblingsLeft - 1) * 1.0472;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const px = this.polarity.x;
    const py = this.polarity.y;
    const pz = this.polarity.z;
    const rx = px * cosT - pz * sinT + sinT * 0.24;
    const rz = px * sinT + pz * cosT + cosT * 0.24;
    const ry = py * 0.82 + this.morphogenesis.tropism * 0.32;
    const pLen = Math.hypot(rx, ry, rz) || 1;

    const daughter = new Cell(newId, {
      generation: this.generation + 1,
      energy: sharedEnergy,
      moisture: sharedMoisture,
      structuralMass,
      epigenetic: this.epigenetic,
      polarity: { x: rx / pLen, y: ry / pLen, z: rz / pLen },
    });
    daughter.lastGeneIndex = this.lastGeneIndex;
    daughter.permeability = this.permeability;
    daughter.morphogenesis = { ...this.morphogenesis };

    for (const entry of this.chemicals.values()) {
      const splitAmt = entry.amount * share;
      if (splitAmt > 0.005) {
        entry.amount -= splitAmt;
        daughter.storeChemical(entry.chemical, splitAmt);
      }
    }
    this._chemRevision++;
    return daughter;
  }

  /**
   * O(1) cached Beer-Lambert chromophore optical-depth RGB + luminescence projection.
   */
  getAppearance() {
    if (this._cachedAppearance && this._cachedAppearanceRev === this._chemRevision + Math.round(this.bloom * 20)) {
      return this._cachedAppearance;
    }

    let rAcc = 0;
    let gAcc = 0;
    let bAcc = 0;
    let wAcc = 0;
    let lumAcc = 0;

    for (const { chemical, amount } of this.chemicals.values()) {
      const opt = chemical.optics;
      const weight = amount * (0.04 + opt.chromophore);
      rAcc -= Math.log(Math.max(0.002, opt.rgb[0])) * weight;
      gAcc -= Math.log(Math.max(0.002, opt.rgb[1])) * weight;
      bAcc -= Math.log(Math.max(0.002, opt.rgb[2])) * weight;
      wAcc += weight;
      lumAcc += opt.luminescence * weight;
    }

    let r = 0.50;
    let g = 0.56;
    let b = 0.48;
    let lum = 0;

    if (wAcc > 1e-4) {
      const depth = Math.log1p(10 * wAcc) / wAcc;
      const base = Math.min(rAcc, gAcc, bAcc) * 0.72;
      r = Math.exp((base - rAcc) * depth);
      g = Math.exp((base - gAcc) * depth);
      b = Math.exp((base - bAcc) * depth);
      lum = clamp01((lumAcc / wAcc) * (0.55 + this.bloom * 0.75));
    }

    const vitalityShade = 0.60 + clamp01(this.energy * 0.5 + this.moisture * 0.5) * 0.40;
    const out = {
      r: clamp01(r * vitalityShade),
      g: clamp01(g * vitalityShade),
      b: clamp01(b * vitalityShade),
      luminescence: lum,
    };

    this._cachedAppearance = out;
    this._cachedAppearanceRev = this._chemRevision + Math.round(this.bloom * 20);
    return out;
  }

  serialize() {
    return {
      id: this.id,
      lastGeneIndex: this.lastGeneIndex,
      age: this.age,
      generation: this.generation,
      energy: Number(this.energy.toFixed(4)),
      moisture: Number(this.moisture.toFixed(4)),
      structuralMass: Number(this.structuralMass.toFixed(4)),
      permeability: Number(this.permeability.toFixed(4)),
      bloom: Number(this.bloom.toFixed(4)),
      divisionCooldown: this.divisionCooldown,
      epigenetic: Array.from(this.epigenetic, (v) => Number(v.toFixed(4))),
      polarity: {
        x: Number(this.polarity.x.toFixed(4)),
        y: Number(this.polarity.y.toFixed(4)),
        z: Number(this.polarity.z.toFixed(4)),
      },
      morphogenesis: {
        edgeScale: Number(this.morphogenesis.edgeScale.toFixed(4)),
        anisotropy: Number(this.morphogenesis.anisotropy.toFixed(4)),
        curvature: Number(this.morphogenesis.curvature.toFixed(4)),
        tropism: Number(this.morphogenesis.tropism.toFixed(4)),
        divisionAngle: Number((this.morphogenesis.divisionAngle || 0).toFixed(4)),
      },
      chemicals: [...this.chemicals.values()].map(({ chemical, amount }) => ({
        molecule: chemical.serialize(),
        amount: Number(amount.toFixed(4)),
      })),
    };
  }

  static deserialize(data) {
    const cell = new Cell(Number(data?.id) || 0, {
      generation: Number(data?.generation) || 0,
      energy: Number(data?.energy) ?? 0.5,
      moisture: Number(data?.moisture) ?? 0.6,
      structuralMass: Number(data?.structuralMass) ?? 0.3,
      epigenetic: data?.epigenetic,
      polarity: data?.polarity,
    });
    cell.lastGeneIndex = Number.isInteger(data?.lastGeneIndex) ? data.lastGeneIndex : -1;
    cell.age = Number(data?.age) || 0;
    cell.permeability = Number(data?.permeability) ?? 0.5;
    cell.bloom = Number(data?.bloom) || 0;
    cell.divisionCooldown = Number(data?.divisionCooldown) || 0;
    if (data?.morphogenesis) {
      cell.morphogenesis = {
        edgeScale: clamp(Number(data.morphogenesis.edgeScale) || 1, 0.72, 1.38),
        anisotropy: clamp(Number(data.morphogenesis.anisotropy) || 1, 0.70, 1.42),
        curvature: clamp(Number(data.morphogenesis.curvature) || 0, -0.9, 0.9),
        tropism: clamp(Number(data.morphogenesis.tropism) ?? 0.2, -0.9, 0.95),
        divisionAngle: Number(data.morphogenesis.divisionAngle) || 0,
      };
    }
    if (Array.isArray(data?.chemicals)) {
      for (const item of data.chemicals) {
        if (item?.molecule && item?.amount > 0) {
          cell.storeChemical(Chemical.deserialize(item.molecule), Number(item.amount));
        }
      }
    }
    return cell;
  }
}
