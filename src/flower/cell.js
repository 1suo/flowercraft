import { config } from '../config.js';
import { Chemical, ChemicalRegistry } from './chemical.js';
import { clamp, clamp01 } from './determinism.js';

export class Cell {
  constructor(id, {
    generation = 0,
    energy = 0.58,
    moisture = 0.72,
    structuralMass = 0.32,
    epigenetic = null,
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

    this.morphogenesis = {
      edgeScale: 1.0,
      anisotropy: 1.0,
      curvature: 0.0,
      tropism: 0.25,
    };

    this.chemicals = new Map(); // structuralKey -> { chemical, amount }
    this.state8 = new Float32Array(8);

    this._chemRevision = 0;
    this._cachedAppearance = null;
    this._cachedAppearanceRev = -1;
  }

  storeChemical(chemical, amount) {
    if (!chemical || !(amount > 1e-5)) return;
    const reg = ChemicalRegistry.register(chemical);
    const key = reg.getStructuralKey();
    const existing = this.chemicals.get(key);
    if (existing) {
      existing.amount = Math.min(12, existing.amount + amount);
      this._chemRevision++;
      return;
    }

    if (this.chemicals.size >= config.chemistry.maxCellSpecies) {
      // Evict lowest-priority non-chromophore carrier so bioactive pigments are protected
      let victimKey = null;
      let victimScore = Infinity;
      for (const [k, entry] of this.chemicals.entries()) {
        const protect = 1 + entry.chemical.optics.chromophore * 3.5 + entry.chemical.traits.photosynthetic * 2.5;
        const score = entry.amount * protect;
        if (score < victimScore) {
          victimScore = score;
          victimKey = k;
        }
      }
      const incomingScore = amount * (1 + reg.optics.chromophore * 3.5 + reg.traits.photosynthetic * 2.5);
      if (victimKey && incomingScore > victimScore * 0.85) {
        this.chemicals.delete(victimKey);
      } else {
        return;
      }
    }

    this.chemicals.set(key, { chemical: reg, amount: Math.min(12, amount) });
    this._chemRevision++;
  }

  totalChemicalAmount() {
    let sum = 0;
    for (const entry of this.chemicals.values()) sum += entry.amount;
    return sum;
  }

  /**
   * Selective membrane uptake from the terrace basin reservoir.
   */
  affinity(chemical, contract) {
    if (!contract) return 1;
    let distance = 0;
    for (let i=0; i<chemical.binding.length; i++) {
      const delta = chemical.binding[i] - contract.opcodes[i] / 15;
      distance += delta * delta;
    }
    return Math.exp(-9 * distance);
  }

  absorbFromReservoir(reservoir, uptakeFactor = 0.2, contract = null) {
    if (this.permeability <= 0.05 || uptakeFactor <= 0) return;
    // Competing species share finite membrane access. Normalize by the
    // strongest available ligand so a poorly matched spring still feeds cells.
    let peak = 1e-8;
    for (const entry of reservoir.values()) {
      if (entry.amount > 0.01) peak = Math.max(peak, this.affinity(entry.chemical, contract));
    }
    for (const entry of reservoir.values()) {
      if (entry.amount <= 0.01) continue;
      const chem = entry.chemical;
      const selectivity = (0.09 + 2.4 * this.affinity(chem, contract) / peak) * this.permeability * (0.35 + chem.traits.permeability * 0.65);
      const draw = Math.min(entry.amount * 0.18, entry.amount * uptakeFactor * selectivity);
      if (draw > 0.002) {
        entry.amount -= draw;
        this.storeChemical(chem, draw);
        this.moisture = clamp01(this.moisture + draw * chem.traits.mobility * 0.36);
      }
    }
  }

  /**
   * Computes the 8-channel input vector consumed by cis-regulatory promoters and GeneVM.
   */
  updateStateVector(apexSignal, degree) {
    let photoLoad = 0;
    let chromoLoad = 0;
    let total = 0;
    for (const { chemical, amount } of this.chemicals.values()) {
      total += amount;
      photoLoad += chemical.traits.photosynthetic * amount;
      chromoLoad += chemical.optics.chromophore * amount;
    }
    const inv = 1 / Math.max(0.25, total);
    this.state8[0] = clamp01(this.lightExposure);
    this.state8[1] = clamp01(this.moisture);
    this.state8[2] = clamp01(this.energy);
    this.state8[3] = clamp01(this.structuralMass);
    this.state8[4] = clamp01((chromoLoad + photoLoad) * inv * 0.65);
    this.state8[5] = clamp01(apexSignal);
    this.state8[6] = clamp01((degree - 3) / 6);
    this.state8[7] = clamp01(this.epigenetic[0] * 0.5 + 0.5);
    return this.state8;
  }

  /**
   * Executes cellular photosynthesis, basal respiration, and GeneVM-catalyzed molecular reactions.
   */
  metabolize(intent, exudateSink = null) {
    this.age++;
    this._cachedAppearance = null;
    if (this.divisionCooldown > 0 && this.id !== 0) this.divisionCooldown--;

    // 1. Apply GeneVM state updates
    this.lastGeneIndex = intent.primaryGene;
    this.permeability = clamp(this.permeability * 0.55 + intent.permeability * 0.45, 0.08, 0.96);
    this.polarPump = clamp(this.polarPump * 0.5 + intent.polarPump * 0.5, -1, 1);
    this.morphogenesis.edgeScale = clamp(this.morphogenesis.edgeScale * 0.65 + intent.edgeScale * 0.35, 0.70, 1.40);
    this.morphogenesis.anisotropy = clamp(this.morphogenesis.anisotropy * 0.65 + intent.anisotropy * (0.24 + 0.22 * this.state8[4]), 0.68, 1.55);
    this.morphogenesis.curvature = clamp(this.morphogenesis.curvature * 0.6 + intent.curvature * 0.4, -0.9, 0.9);
    this.morphogenesis.tropism = clamp(this.morphogenesis.tropism * 0.65 + intent.tropism * 0.35, -0.9, 0.95);

    this.epigenetic[0] = clamp(this.epigenetic[0] * 0.88 + intent.epigeneticDelta0, -1, 1);
    this.epigenetic[1] = clamp(this.epigenetic[1] * 0.88 + intent.epigeneticDelta1, -1, 1);
    this.epigenetic[2] = clamp(this.epigenetic[2] * 0.88 + intent.epigeneticDelta2, -1, 1);
    this.epigenetic[3] = clamp(this.epigenetic[3] * 0.88 + intent.epigeneticDelta3, -1, 1);

    // 2. Solar photosynthesis & metabolic respiration
    let photoCapacity = 0.06;
    let maxRigidity = 0;
    for (const { chemical, amount } of this.chemicals.values()) {
      photoCapacity += chemical.traits.photosynthetic * Math.sqrt(amount) * 0.28;
      if (chemical.traits.rigidity > maxRigidity) maxRigidity = chemical.traits.rigidity;
    }

    const hydrationEfficiency = 0.32 + this.moisture * 0.68;
    const solarGain = this.lightExposure * Math.min(0.42, photoCapacity) * hydrationEfficiency;
    const upkeep = 0.032 + this.structuralMass * 0.025 + this.bloom * 0.018;
    this.energy = clamp01(this.energy + solarGain - upkeep);
    this.moisture = clamp01(this.moisture - 0.024 * (0.5 + this.lightExposure * 0.7));
    this.structuralMass = clamp(this.structuralMass + maxRigidity * 0.012, 0.2, 0.95);

    // 3. Catalyzed molecular-graph reaction
    if (intent.reactionMode !== 'none' && intent.reactionRate > 0.14 && this.chemicals.size > 0) {
      this._runCatalyzedReaction(intent.reactionMode, intent.reactionRate, exudateSink);
    }

    // 4. Reproductive bloom accumulation on chromophore-rich mature tissue
    if (this.age >= 4 && intent.bloomDrive > 0.18 && this.energy > 0.3) {
      this.bloom = clamp01(this.bloom * 0.86 + intent.bloomDrive * (0.35 + this.state8[4] * 0.65) * 0.32);
    } else {
      this.bloom = clamp01(this.bloom * 0.95);
    }
  }

  _runCatalyzedReaction(mode, rate, exudateSink) {
    const entries = [...this.chemicals.values()].filter((e) => e.amount > 0.08);
    if (!entries.length) return;
    entries.sort((a, b) => (b.amount * (0.4 + b.chemical.traits.reactivity)) - (a.amount * (0.4 + a.chemical.traits.reactivity)));

    const isUnary = mode === 'cyclize' || mode === 'cleave';
    if (mode === 'cyclize' && this.lightExposure < 0.2) return;
    let primary, secondary, transition;
    // A highly concentrated inert species must not silence the whole cell.
    search: for (let i=0; i<entries.length; i++) {
      primary = entries[i];
      for (let j=i; j<(isUnary ? i+1 : entries.length); j++) {
        secondary = entries[j];
        transition = ChemicalRegistry.react(primary.chemical, isUnary ? null : secondary.chemical, mode);
        if (transition) break search;
      }
    }

    if (!transition || !transition.products?.length) return;

    const avail = isUnary
      ? primary.amount
      : primary.chemical === secondary.chemical
        ? primary.amount * 0.5
        : Math.min(primary.amount, secondary.amount);
    const extent = Math.min(avail * 0.28, 0.22 * rate);
    if (extent < 0.008) return;

    // Check thermodynamic / solar energy budget for endothermic synthesis
    const netEnergyCost = -transition.energyDelta * extent;
    if (netEnergyCost > 0 && this.energy + this.lightExposure * 0.15 < netEnergyCost) return;

    if (isUnary) {
      primary.amount -= extent;
    } else if (primary.chemical === secondary.chemical) {
      primary.amount -= extent * 2;
    } else {
      primary.amount -= extent;
      secondary.amount -= extent;
    }

    for (const [k, entry] of this.chemicals.entries()) {
      if (entry.amount <= 1e-4) this.chemicals.delete(k);
    }

    for (const prod of transition.products) {
      this.storeChemical(prod, extent);
      // Trace secondary metabolites exude gently into the terrace water cascade!
      if (exudateSink && prod.optics.chromophore > 0.18 && extent > 0.02) {
        const leak = extent * 0.08;
        const sk = prod.getStructuralKey();
        const cur = exudateSink.get(sk);
        if (cur) cur.amount = Math.min(4, cur.amount + leak);
        else if (exudateSink.size < 8) exudateSink.set(sk, { chemical: prod, amount: leak });
      }
    }

    this.energy = clamp01(this.energy + transition.energyDelta * extent);
    this._chemRevision++;
  }

  canDivide(meristemGate = 0.42) {
    if (this.id === 0) return false;
    if (this.divisionCooldown > 0) return false;
    return this.energy >= meristemGate && this.moisture >= 0.18;
  }

  /**
   * Splits resources & epigenetic memory into a newly divided daughter cell.
   */
  spawnDaughter(newId) {
    this.energy = clamp01(this.energy - 0.18);
    const sharedEnergy = this.energy * 0.48;
    this.energy *= 0.52;
    const sharedMoisture = this.moisture * 0.48;
    this.moisture *= 0.52;
    this.divisionCooldown = 4;

    const daughter = new Cell(newId, {
      generation: this.generation + 1,
      energy: Math.max(0.28, sharedEnergy),
      moisture: Math.max(0.32, sharedMoisture),
      structuralMass: clamp(this.structuralMass * 0.82, 0.2, 0.85),
      epigenetic: this.epigenetic,
    });
    daughter.lastGeneIndex = this.lastGeneIndex;
    daughter.permeability = this.permeability;
    daughter.morphogenesis = { ...this.morphogenesis };

    for (const entry of this.chemicals.values()) {
      const splitAmt = entry.amount * 0.44;
      if (splitAmt > 0.005) {
        entry.amount *= 0.56;
        daughter.storeChemical(entry.chemical, splitAmt);
      }
    }
    this._chemRevision++;
    return daughter;
  }

  /**
   * O(1) cached Beer-Lambert chromophore RGB + bioluminescence projection.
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
      // Each species adds absorption to the optical path through the cell.
      const weight = amount * opt.chromophore;
      rAcc -= Math.log(Math.max(0.001,opt.rgb[0])) * weight;
      gAcc -= Math.log(Math.max(0.001,opt.rgb[1])) * weight;
      bAcc -= Math.log(Math.max(0.001,opt.rgb[2])) * weight;
      wAcc += weight;
      lumAcc += opt.luminescence * weight;
    }

    let r = 0.52;
    let g = 0.52;
    let b = 0.52;
    let lum = 0;

    if (wAcc > 1e-4) {
      const depth = Math.log1p(12*wAcc)/wAcc;
      const base = Math.min(rAcc,gAcc,bAcc) * 0.8;
      r = Math.exp((base-rAcc)*depth);
      g = Math.exp((base-gAcc)*depth);
      b = Math.exp((base-bAcc)*depth);
      lum = clamp01((lumAcc / wAcc) * (0.55 + this.bloom * 0.75));
    }

    // Hydration/vitality dim when wilting
    const vitalityShade = 0.58 + clamp01(this.energy * 0.5 + this.moisture * 0.5) * 0.42;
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
      morphogenesis: {
        edgeScale: Number(this.morphogenesis.edgeScale.toFixed(4)),
        anisotropy: Number(this.morphogenesis.anisotropy.toFixed(4)),
        curvature: Number(this.morphogenesis.curvature.toFixed(4)),
        tropism: Number(this.morphogenesis.tropism.toFixed(4)),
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
    });
    cell.lastGeneIndex = Number.isInteger(data?.lastGeneIndex) ? data.lastGeneIndex : -1;
    cell.age = Number(data?.age) || 0;
    cell.permeability = Number(data?.permeability) ?? 0.5;
    cell.bloom = Number(data?.bloom) || 0;
    cell.divisionCooldown = Number(data?.divisionCooldown) || 0;
    if (data?.morphogenesis) {
      cell.morphogenesis = {
        edgeScale: clamp(Number(data.morphogenesis.edgeScale) || 1, 0.7, 1.4),
        anisotropy: clamp(Number(data.morphogenesis.anisotropy) || 1, 0.74, 1.36),
        curvature: clamp(Number(data.morphogenesis.curvature) || 0, -0.9, 0.9),
        tropism: clamp(Number(data.morphogenesis.tropism) ?? 0.2, -0.9, 0.95),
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
