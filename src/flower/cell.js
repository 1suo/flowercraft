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
    this.lastGeneIndex = 0;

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
  absorbFromReservoir(reservoir, uptakeFactor = 0.2) {
    if (this.permeability <= 0.05 || uptakeFactor <= 0) return;
    for (const [key, entry] of reservoir.entries()) {
      if (entry.amount <= 0.01) continue;
      const chem = entry.chemical;
      const selectivity = this.permeability * (0.35 + chem.traits.permeability * 0.65);
      const draw = Math.min(entry.amount * 0.18, entry.amount * uptakeFactor * selectivity);
      if (draw > 0.002) {
        entry.amount -= draw;
        this.storeChemical(chem, draw);
        if (chem.formula === 'H2O') {
          this.moisture = clamp01(this.moisture + draw * 0.35);
        }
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
    this.state8[4] = clamp01(chromoLoad * inv * 1.35);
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
    if (this.divisionCooldown > 0 && this.id !== 0) this.divisionCooldown--;

    // 1. Apply GeneVM state updates
    this.lastGeneIndex = intent.primaryGene;
    this.permeability = clamp(this.permeability * 0.55 + intent.permeability * 0.45, 0.08, 0.96);
    this.polarPump = clamp(this.polarPump * 0.5 + intent.polarPump * 0.5, -1, 1);
    this.morphogenesis.edgeScale = clamp(this.morphogenesis.edgeScale * 0.65 + intent.edgeScale * 0.35, 0.70, 1.40);
    this.morphogenesis.anisotropy = clamp(this.morphogenesis.anisotropy * 0.65 + intent.anisotropy * 0.35, 0.74, 1.36);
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

    const primary = entries[0];
    const secondary = entries.length > 1 ? entries[1] : entries[0];

    let transition = null;
    let isUnary = false;
    if (mode === 'cyclize' || mode === 'cleave') {
      if (mode === 'cyclize' && this.lightExposure < 0.2) return;
      transition = ChemicalRegistry.react(primary.chemical, null, mode);
      isUnary = true;
    } else {
      transition = ChemicalRegistry.react(primary.chemical, secondary.chemical, mode);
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
  getAppearance(isRootBase = false) {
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
      // Sublinear amount weight + squared chromophore selectivity so trace floral pigments shine clearly
      const weight = Math.pow(amount, 0.65) * (0.04 + opt.chromophore * opt.chromophore * 2.6);
      rAcc += opt.rgb[0] * weight;
      gAcc += opt.rgb[1] * weight;
      bAcc += opt.rgb[2] * weight;
      wAcc += weight;
      lumAcc += opt.luminescence * weight;
    }

    let r = 0.26;
    let g = 0.54;
    let b = 0.32;
    let lum = 0;

    if (wAcc > 1e-4) {
      r = rAcc / wAcc;
      g = gAcc / wAcc;
      b = bAcc / wAcc;
      lum = clamp01((lumAcc / wAcc) * (0.55 + this.bloom * 0.75));
    }

    // Basal structural lignification gives woody warm mahogany/olive stems near the root anchor
    if (isRootBase) {
      const bark = clamp01(this.structuralMass * 0.65);
      r = r * (1 - bark) + 0.46 * bark;
      g = g * (1 - bark) + 0.28 * bark;
      b = b * (1 - bark) + 0.18 * bark;
    } else if (this.bloom > 0.25) {
      // Floral bloom boosts pigment vibrancy & crispness
      const mean = (r + g + b) / 3;
      const boost = 1 + this.bloom * 0.38;
      r = clamp01(mean + (r - mean) * boost + this.bloom * 0.05);
      g = clamp01(mean + (g - mean) * boost + this.bloom * 0.03);
      b = clamp01(mean + (b - mean) * boost + this.bloom * 0.05);
      lum = clamp01(lum + this.bloom * 0.18);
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
