import { config } from '../config.js';

const VM_CONTEXT_SIZE = 16;
const NUCLEOTIDE_VALUE = { A: 0, T: 1, C: 2, G: 3 };
const PROMOTER_DIMENSIONS = 12;
const RECEPTOR_DIMENSIONS = 8;
const RECEPTOR_LOBES = 4;
const OPCODE_CATEGORIES = ['setup', 'adjust', 'control', 'action'];

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampRange(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function mean(values, fallback = 0.5) {
  if (!values.length) return fallback;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function normalizedEntropy(values) {
  if (!values.length) return 0;
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / values.length;
    entropy -= p * Math.log2(p);
  }
  return clamp01(entropy / 4);
}

function contractBucket(target) {
  let bucket = 0;
  for (let i = 0; i < 6; i++) {
    if ((target[i] || 0) >= 0.5) bucket |= 1 << i;
  }
  return bucket;
}

function opcodeCategoryIndex(opcode) {
  const opcodes = config.vm?.opcodes || {};
  for (let idx = 0; idx < OPCODE_CATEGORIES.length; idx++) {
    const list = opcodes[OPCODE_CATEGORIES[idx]];
    if (list && list.includes(opcode)) return idx;
  }
  return 0;
}

export function compileGeneContract(gene, geneIndex = 0) {
  const sequence = String(gene?.sequence || '');
  const opcodes = sequence.match(/.{1,2}/g) || [];
  const values = opcodes.map((opcode) => {
    const left = NUCLEOTIDE_VALUE[opcode[0]] || 0;
    const right = NUCLEOTIDE_VALUE[opcode[1]] || 0;
    return (left * 4 + right) / 15;
  });

  const promoterTarget = Array.from({ length: PROMOTER_DIMENSIONS }, (_, dimension) => mean(
    values.filter((_, index) => index % PROMOTER_DIMENSIONS === dimension),
    ((geneIndex + dimension * 7) % 16) / 15,
  ));

  const inhibitorTarget = Array.from({ length: PROMOTER_DIMENSIONS }, (_, dimension) => mean(
    values
      .filter((_, index) => (index + 5) % PROMOTER_DIMENSIONS === dimension)
      .map((value) => 1 - value),
    ((geneIndex * 5 + dimension * 3 + 7) % 16) / 15,
  ));

  const categoryCounts = [0, 0, 0, 0];
  for (let i = 0; i < opcodes.length; i++) {
    categoryCounts[opcodeCategoryIndex(opcodes[i])]++;
  }
  let dominantCatIndex = 0;
  for (let i = 1; i < 4; i++) {
    if (categoryCounts[i] > categoryCounts[dominantCatIndex]) dominantCatIndex = i;
  }
  const preferredCategory = OPCODE_CATEGORIES[dominantCatIndex];

  const receptorLobes = Array.from({ length: RECEPTOR_LOBES }, (_, lobe) => {
    const lobeValues = values.filter((_, index) => index % RECEPTOR_LOBES === lobe);
    const motifTarget = mean(lobeValues, (geneIndex % 16) / 15);
    const target = Array.from({ length: RECEPTOR_DIMENSIONS }, (_, dimension) => mean(
      values.filter((_, index) => (index + lobe * 3) % RECEPTOR_DIMENSIONS === dimension),
      ((geneIndex * 3 + lobe * 5 + dimension * 7) % 16) / 15,
    ));
    const lobeMean = mean(target, 0.5);
    const lobeOps = opcodes.filter((_, index) => index % RECEPTOR_LOBES === lobe);
    const lobeCatCounts = [0, 0, 0, 0];
    for (let i = 0; i < lobeOps.length; i++) lobeCatCounts[opcodeCategoryIndex(lobeOps[i])]++;
    let lobeCatIdx = dominantCatIndex;
    for (let i = 0; i < 4; i++) {
      if (lobeCatCounts[i] > lobeCatCounts[lobeCatIdx]) lobeCatIdx = i;
    }
    return {
      target,
      motifTarget,
      preferredValence: 1 + (Math.round(lobeMean * 3) % 4),
      preferredCategory: OPCODE_CATEGORIES[lobeCatIdx],
      motifBias: clamp01(motifTarget),
    };
  });

  const entropy = normalizedEntropy(values);
  const bandwidth = 0.12 + entropy * 0.38;
  const meanValue = mean(values, 0.5);
  const hillCoefficient = 1.5 + (1 - entropy) * 2.5;
  const activationThreshold = clampRange(0.25 + meanValue * 0.45, 0.25, 0.72);
  const epigeneticMask = Array.from({ length: 8 }, (_, index) => {
    const raw = mean(
      values.filter((_, pos) => pos % 8 === index),
      ((geneIndex + index * 3) % 16) / 15,
    );
    return (raw - 0.5) * 2;
  });

  return {
    geneIndex,
    promoterTarget,
    promoterBandwidth: bandwidth,
    promoterBucket: contractBucket(promoterTarget),
    receptorLobes,
    receptorBandwidth: 0.10 + entropy * 0.34,
    specificity: 1 - entropy * 0.65,
    preferredValence: 1 + (Math.round(meanValue * 3) % 4),
    preferredCategory,
    motifBias: clamp01(mean(receptorLobes.map((lobe) => lobe.motifBias), 0.5)),
    hillCoefficient,
    activationThreshold,
    epigeneticMask,
    inhibitorLobe: {
      target: inhibitorTarget,
      bandwidth: clampRange(bandwidth * 1.15, 0.14, 0.55),
      threshold: clampRange(0.32 + (1 - meanValue) * 0.40, 0.28, 0.78),
      hillCoefficient: 1.4 + entropy * 1.8,
      weight: 0.35 + entropy * 0.35,
    },
  };
}

export function evaluatePromoterContract(contract, field, chemView = null, epigenetic = null) {
  if (!contract?.promoterTarget?.length) return 0;
  const len = contract.promoterTarget.length;
  let distSq = 0;
  for (let i = 0; i < len; i++) {
    const delta = contract.promoterTarget[i] - (field?.[i] || 0);
    distSq += delta * delta;
  }
  distSq /= len;
  const bw = Math.max(0.04, contract.promoterBandwidth || 0.2);
  const rawMatch = clamp01(Math.exp(-distSq / (2 * bw * bw)));

  let epiDrive = 0;
  if (epigenetic && epigenetic.length && contract.epigeneticMask?.length) {
    const count = Math.min(8, epigenetic.length, contract.epigeneticMask.length);
    for (let i = 0; i < count; i++) {
      epiDrive += (epigenetic[i] || 0) * (contract.epigeneticMask[i] || 0);
    }
    epiDrive = clampRange(epiDrive / count, -0.35, 0.35);
  }

  let chemBoost = 0;
  if (chemView) {
    const cat = contract.preferredCategory;
    if (cat === 'action') chemBoost = ((chemView.energyPool || 0) - 0.3) * 0.12;
    else if (cat === 'adjust') chemBoost = ((chemView.reactivity || 0) - 0.3) * 0.10;
    else if (cat === 'control') chemBoost = ((chemView.regulatoryTension || 0) - 0.3) * 0.10;
    else chemBoost = ((chemView.field || 0) - 0.3) * 0.08;
  }

  const x = clamp01(rawMatch + epiDrive * 0.22 + chemBoost);
  const n = contract.hillCoefficient || 2.0;
  const k = contract.activationThreshold || 0.45;
  const xN = Math.pow(x, n);
  const kN = Math.pow(k, n);
  const hillActivation = x <= 0 ? 0 : clamp01(((1 + kN) * xN) / (xN + kN));

  const inh = contract.inhibitorLobe;
  if (!inh?.target?.length) return hillActivation;

  let inhDistSq = 0;
  const inhLen = inh.target.length;
  for (let i = 0; i < inhLen; i++) {
    const delta = inh.target[i] - (field?.[i] || 0);
    inhDistSq += delta * delta;
  }
  inhDistSq /= inhLen;
  const inhBw = Math.max(0.04, inh.bandwidth || 0.25);
  const inhMatch = clamp01(Math.exp(-inhDistSq / (2 * inhBw * inhBw)));
  const inhN = inh.hillCoefficient || 1.8;
  const inhK = inh.threshold || 0.5;
  const inhXN = Math.pow(inhMatch, inhN);
  const inhKN = Math.pow(inhK, inhN);
  const inhHill = inhMatch <= 0 ? 0 : clamp01(((1 + inhKN) * inhXN) / (inhXN + inhKN));
  const repression = 1 / (1 + (inh.weight || 0.5) * inhHill * 1.4);

  return clamp01(hillActivation * repression);
}

function registerUnit(value) {
  return Math.abs(Math.floor(value)) % VM_CONTEXT_SIZE / (VM_CONTEXT_SIZE - 1);
}

function encodeBand(value, max = 7) {
  return Math.max(0, Math.min(max, Math.floor(Math.abs(value)))).toString(36);
}

function encodeMod36(value) {
  const n = Math.floor(Math.abs(Number.isFinite(value) ? value : 0)) % 36;
  return n.toString(36);
}

function cellByte(cell, index) {
  return cell?.getDescriptorByte ? cell.getDescriptorByte(index) : 0;
}

function topologyCount(cell, index, unit) {
  if (!cell?.getTopologyByte) return null;
  return Math.max(0, Math.round(cell.getTopologyByte(index) / unit));
}

export class GeneVM {
  constructor(cell) {
    this.reg = {
      R: 0.0,
      X: 0,
      F: false,
      P: 0,
      L: 0,
    };
    this.maxL = config.vm.maxLoops;

    this.cell = cell;
    this.sequence = "";
    this.lastRun = null;
    this.currentContract = null;

    this.getRegisterMatch = () => `R4M00000000`;

    this.getMatch = () => {
      const neighborCount = topologyCount(this.cell, 0, 24);
      const incidentFaceCount = topologyCount(this.cell, 2, 32);
      if (neighborCount === null || incidentFaceCount === null) {
        return this.getRegisterMatch();
      }

      const neighborRadius = Math.abs(Math.floor(this.reg.X + this.reg.L)) % 2;
      const faceRadius = this.reg.F ? 0 : Math.floor(Math.max(0, Math.min(1, this.reg.R)) * 2);
      const localPairs = topologyCount(this.cell, 4, 24);
      const closedCount = topologyCount(this.cell, 2, 32);
      const boundary = Math.round((this.cell.getTopologyByte?.(7) || 0) / 64);
      return [
        'R4M',
        encodeBand(neighborRadius + faceRadius, 35),
        encodeBand((this.reg.X + this.reg.L) % 4, 35),
        encodeBand(neighborCount, 35),
        encodeBand(incidentFaceCount, 35),
        encodeBand(localPairs, 35),
        encodeBand(closedCount, 35),
        encodeBand(boundary, 35),
        encodeBand(this.reg.F ? 1 : 0, 35),
      ].join("");
    };

    this.getRewriteDescriptor = () => {
      const topologyByte0 = this.cell?.getTopologyByte ? this.cell.getTopologyByte(0) : 0;
      const topologyByte2 = this.cell?.getTopologyByte ? this.cell.getTopologyByte(2) : 0;
      const topologyByte4 = this.cell?.getTopologyByte ? this.cell.getTopologyByte(4) : 0;
      const topologyByte5 = this.cell?.getTopologyByte ? this.cell.getTopologyByte(5) : 0;
      const localValence = Math.round(topologyByte0 / 24);
      const topologyMix = Math.round(topologyByte0 / 24)
        + Math.round(topologyByte2 / 32)
        + Math.round(topologyByte4 / 24);

      const chemView = this.cell?.getChemistryView?.() || null;
      const epigenetic = this.cell?.epigenetic;
      const polarity = this.cell?.polarity || { x: 0, y: 1, z: 0 };

      const chemSalt = chemView
        ? Math.round((chemView.field || 0) * 11 + (chemView.strain || 0) * 7 + (chemView.sitePolarity || 0) * 13)
        : 0;
      let epiSalt = 0;
      if (epigenetic && epigenetic.length) {
        for (let i = 0; i < Math.min(8, epigenetic.length); i++) {
          epiSalt += Math.round((epigenetic[i] || 0) * (i + 3));
        }
      }
      const polaritySalt = Math.round(
        Math.abs(polarity.x || 0) * 11
        + Math.abs((polarity.y ?? 1) + 1) * 5
        + Math.abs(polarity.z || 0) * 7,
      );
      const topologySalt = localValence * 3
        + Math.round(topologyByte5 / 32)
        + chemSalt
        + epiSalt
        + polaritySalt;

      const registerDrive = Math.floor(this.reg.R * 35);
      const mass = Math.round(cellByte(this.cell, 7) / 32);
      const energy = Math.round(cellByte(this.cell, 3) / 32);
      const stability = Math.round(cellByte(this.cell, 6) / 32);
      const reactivity = Math.round(cellByte(this.cell, 2) / 32);
      const transfer = Math.round(cellByte(this.cell, 4) / 32);
      const permeability = Math.round(cellByte(this.cell, 5) / 32);

      // Keep reg.X unmasked on slot 1 so R=0, X=0..3 preserves access to all 4 R4 families.
      return [
        this.reg.X + this.reg.L * 3 + topologySalt + transfer,
        this.reg.X + this.reg.L * 5 + registerDrive + topologyMix + (topologySalt - (topologySalt % 4)) + permeability,
        this.reg.X * 5 + topologyMix + (this.reg.F ? 13 : 0) + stability,
        this.reg.L + registerDrive + topologySalt + mass + energy,
        this.reg.X + registerDrive + topologyMix + reactivity,
        this.reg.L * 7 + this.reg.X + topologySalt + stability,
        registerDrive + topologyMix + (this.reg.F ? 17 : 0) + transfer + permeability,
        this.reg.X * 11 + this.reg.L * 5 + registerDrive + topologyMix + topologySalt + mass + energy,
      ].map((value) => encodeMod36(value));
    };

    this.getAction = () => {
      const bytes = this.getRewriteDescriptor();
      return `R4R${bytes.join("")}`;
    };

    this.getRewriteContext = () => {
      const morph = this.cell?.morphogenesis || { restScale: 1, anisotropy: 0, curvature: 0, divisionAngle: 0 };
      const descriptorBytes = Array.from({ length: 8 }, (_, index) => cellByte(this.cell, index));
      const topologyBytes = Array.from({ length: 8 }, (_, index) => this.cell?.getTopologyByte ? this.cell.getTopologyByte(index) : 0);
      return {
        descriptorBytes,
        topologyBytes,
        targetCurvature: morph.curvature,
        divisionAngle: morph.divisionAngle,
        restScale: morph.restScale,
        anisotropy: morph.anisotropy,
      };
    };

    this.getCellAction = () => {
      return [
        this.reg.F ? "1" : "0",
        Math.floor(this.reg.R * 10) % 6, // 0-5
        Math.floor(this.reg.R * 100) % 3, // 0-5
      ].join("");
    };
  }

  resetRegisters() {
    this.reg = {
      R: 0.0,
      X: 0,
      F: false,
      P: 0,
      L: 0,
    };
  }

  // Run the gene program on the given cell.
  run(gene, contract = null) {
    // Simple loop: interpret 2-letter opcodes until the end of the sequence.
    this.resetRegisters();
    this.sequence = gene.sequence;
    this.currentContract = contract;
    this.lastRun = {
      opcodes: 0,
      contextReads: 0,
      externalActions: 0,
      chemistryRequests: 0,
    };

    while (this.reg.P < this.sequence.length) {
      let opcode = this.sequence.substr(this.reg.P, 2);
      this.reg.P += 2;
      if (opcode.length === 2) {
        this.executeOpcode(opcode);
      } else {
        console.warn("Invalid opcode:", opcode);
      }
    }

    this._commitCellState(contract);

    const result = {
      ...this.lastRun,
      flag: this.reg.F,
      registerR: this.reg.R,
      registerX: this.reg.X,
      loops: this.reg.L,
    };
    this.resetRegisters();
    this.lastRun = null;
    this.currentContract = null;
    return result;
  }

  _commitCellState(contract) {
    const cell = this.cell;
    if (!cell) return;
    const rVal = clamp01(this.reg.R);
    const xVal = (Math.abs(Math.floor(this.reg.X)) % 16) / 15;
    const fVal = this.reg.F ? 1 : 0;
    const lVal = clamp01(this.reg.L / Math.max(1, this.maxL));
    const actVal = clamp01((this.lastRun?.externalActions || 0) * 0.5);
    const readVal = clamp01((this.lastRun?.contextReads || 0) * 0.25);

    if (cell.epigenetic && cell.epigenetic.length >= 8) {
      const epi = cell.epigenetic;
      const decay = 0.88;
      const idx = (contract?.geneIndex ?? Math.abs(Math.floor(this.reg.X))) % 8;
      epi[idx] = clamp01(epi[idx] * decay + (1 - decay) * (0.5 * rVal + 0.3 * actVal + 0.2 * fVal));
      epi[(idx + 1) % 8] = clamp01(epi[(idx + 1) % 8] * decay + (1 - decay) * (0.6 * xVal + 0.4 * lVal));
      epi[6] = clamp01(epi[6] * decay + (1 - decay) * readVal);
      epi[7] = clamp01(epi[7] * decay + (1 - decay) * actVal);
    }

    const chemView = cell.getChemistryView?.() || null;
    const epi0 = cell.epigenetic?.[0] ?? 0;
    const epi1 = cell.epigenetic?.[1] ?? 0;
    const epi2 = cell.epigenetic?.[2] ?? 0;
    const epi3 = cell.epigenetic?.[3] ?? 0;
    const epi4 = cell.epigenetic?.[4] ?? 0;
    const epi5 = cell.epigenetic?.[5] ?? 0;
    const epi6 = cell.epigenetic?.[6] ?? 0;
    const epi7 = cell.epigenetic?.[7] ?? 0;

    if (cell.morphogenesis && typeof cell.morphogenesis === 'object') {
      const boundary = cell.boundaryExposure || { root: 1, canopy: 0.5, surface: 0.5 };
      const root = clamp01(boundary.root ?? 1);
      const canopy = clamp01(boundary.canopy ?? 0.5);
      const surface = clamp01(boundary.surface ?? 0.5);
      const neighborCount = (cell.getTopologyByte ? cell.getTopologyByte(0) : 0) / 24;
      const valenceDelta = clampRange((neighborCount - 5.5) / 3.5, -1, 1);

      const sizeMass = chemView?.sizeMass ?? (cellByte(cell, 7) / 255);
      const rigidity = chemView?.rigidity ?? (cellByte(cell, 0) / 255);
      const mobility = chemView?.mobility ?? (cellByte(cell, 1) / 255);
      const energy = chemView?.energy ?? (cellByte(cell, 3) / 255);
      const sitePolarity = chemView?.sitePolarity ?? 0.5;
      const strain = chemView?.strain ?? 0.35;
      const field = chemView?.field ?? 0.5;
      const permeability = chemView?.permeability ?? (cellByte(cell, 5) / 255);
      const opticalDensity = chemView?.opticalDensity ?? 0.3;

      const axisContrast = canopy - root;
      const expansionDrive =
        axisContrast * 1.95
        + (sizeMass - 0.35) * 0.85
        + (permeability - 0.35) * 0.65
        - (rigidity - 0.40) * 0.75
        + (opticalDensity - 0.20) * 0.75
        + (rVal - 0.35) * 1.15
        + (xVal - 0.35) * 0.65
        + (epi0 - epi4) * 1.45
        + (surface - 0.50) * 0.55
        + valenceDelta * 0.35;
      const expansionFate = Math.tanh(expansionDrive * 1.85);
      const restScale = clampRange(
        1.16 + expansionFate * 0.58 + (epi5 - 0.35) * 0.18 + (energy - 0.40) * 0.14,
        0.50,
        1.90,
      );

      const anisoDrive =
        (rVal - 0.35) * 1.35
        + (sitePolarity - 0.45) * 1.25
        + (epi1 - epi2) * 1.50
        + (root - canopy) * 1.05
        + (fVal ? 0.50 : -0.25)
        + (mobility - rigidity) * 0.65;
      const anisoFate = Math.tanh(anisoDrive * 1.65);
      const anisotropy = clampRange(
        0.05 + anisoFate * 0.70 + (epi6 - epi7) * 0.14,
        -0.75,
        0.85,
      );

      const regionalBellVsMargin = Math.sin(axisContrast * Math.PI * 1.45) * 1.65 - (surface - 0.52) * 1.55;
      const geneCurvatureBias =
        (rVal - 0.30) * 1.10
        + (xVal - 0.35) * 0.90
        + (fVal ? 0.55 : 0)
        + (epi2 - epi3) * 2.10
        + (epi6 - 0.25) * 0.55;
      const chemCurvatureBias =
        (strain - 0.22) * 1.35
        + (opticalDensity - 0.20) * 0.85
        - (rigidity - 0.40) * 0.65
        + valenceDelta * 0.85;
      const curvatureDrive = regionalBellVsMargin + geneCurvatureBias + chemCurvatureBias;
      const curvature = clampRange(Math.tanh(curvatureDrive * 1.75) * 0.88, -0.90, 0.90);

      cell.morphogenesis = {
        restScale,
        anisotropy,
        curvature,
        divisionAngle: ((xVal * 0.45 + epi3 * 0.30 + field * 0.15 + canopy * 0.10) * Math.PI * 2) % (Math.PI * 2),
      };
    }

    if (Number.isFinite(cell.membraneGate)) {
      const perm = chemView?.permeability ?? (cellByte(cell, 5) / 255);
      const targetGate = clampRange(0.55 + 0.85 * perm + 0.40 * rVal - 0.20 * lVal, 0.15, 2.0);
      cell.membraneGate = clampRange(cell.membraneGate * 0.75 + targetGate * 0.25, 0.15, 2.0);
    }

    if (Number.isFinite(cell.polarTransportBias)) {
      const transport = chemView?.transportAffinity ?? (cellByte(cell, 4) / 255);
      const sign = fVal ? 1 : -1;
      const targetBias = clampRange(sign * (0.20 + 0.38 * transport) * (rVal - 0.25), -0.65, 0.65);
      cell.polarTransportBias = clampRange(cell.polarTransportBias * 0.8 + targetBias * 0.2, -0.65, 0.65);
    }
  }

  executeOpcode(opcode) {
    if (this.lastRun) this.lastRun.opcodes++;
    switch (opcode) {
      case "AA": // Move X to R (scaled to 0-1)
        this.reg.R = registerUnit(this.reg.X);
        break;
      case "AT": // Move R to X (cast double to int)
        this.reg.X = Math.floor(Math.max(0, Math.min(1, this.reg.R)) * (VM_CONTEXT_SIZE - 1));
        break;
      case "AG": // Add scaled X to R (clamped)
        this.reg.R = Math.min(
          1.0,
          this.reg.R + registerUnit(this.reg.X)
        );
        break;
      case "AC": // Subtract scaled X from R (clamped)
        this.reg.R = Math.max(
          0.0,
          this.reg.R - registerUnit(this.reg.X)
        );
        break;
      case "TT": // Compare R to X, set flag
        this.reg.F = this.reg.R < registerUnit(this.reg.X);
        break;
      case "TG": // Increment X
        this.reg.X += 1;
        break;
      case "TC": // Increment R (bounded)
        this.reg.R = Math.min(1.0, this.reg.R + 0.1);
        break;
      case "TA": // Decrement R
        this.reg.R = Math.max(0.0, this.reg.R - 0.1);
        break;

      // ─── CONTROL FLOW ───────────────────────────────
      case "CC": // Jump forward by X opcodes
        if (this.reg.L < this.maxL) {
          this.reg.P = (this.reg.P + Math.floor(this.reg.X) * 2) % this.sequence.length;
          this.reg.L += 1;
        }
        break;
      case "CA": // Conditional jump forward if F
        if (this.reg.F && this.reg.L < this.maxL) {
          this.reg.P = (this.reg.P + Math.floor(this.reg.X) * 2) % this.sequence.length;
          this.reg.L += 1;
        }
        this.reg.F = false; // Reset flag after use
        break;
      case "CT": // Jump backward by X opcodes
        if (this.reg.L < this.maxL) {
          const offset = Math.floor(this.reg.X) * 2;
          this.reg.P = (this.reg.P - offset + this.sequence.length * 100) % this.sequence.length;
          this.reg.L += 1;
        }
        break;
      case "CG": // Set P to X (direct jump)
        if (this.reg.L < this.maxL) {
          this.reg.P = (Math.floor(this.reg.X) * 2) % this.sequence.length;
          this.reg.L += 1;
        }
        break;

      case "GT": // Zero R and X
        this.reg.R = 0.0;
        this.reg.X = 0;
        break;

      // ─── EXTERNAL INTERACTIONS ──────────────────────
      case "GC": { // SENSING: receptor affinity, or direct topology when F is set
        if (this.lastRun) this.lastRun.contextReads++;
        if (this.reg.F) {
          const index = Math.floor(Math.abs(this.reg.X)) % 8;
          this.reg.R = (this.cell.getTopologyByte?.(index) || 0) / 255;
          this.reg.F = false;
        } else {
          this.reg.R = this.cell.evaluateChemicalReceptor?.(this.currentContract, this.reg.X) || 0;
        }
        break;
      }
      case "GG": // Modify hypergraph
        if (this.lastRun) this.lastRun.externalActions++;
        this.cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: this.cell.id,
            match: this.getMatch(),
            action: this.getAction(),
            context: this.getRewriteContext(),
          },
        });
        break;
      case "GA": { // METABOLISM: request bounded catalysis from local chemistry
        if (this.lastRun) this.lastRun.externalActions++;
        if (this.lastRun?.chemistryRequests >= 1) break;
        if (this.lastRun) this.lastRun.chemistryRequests++;
        this.cell.requestReaction?.({
          contract: this.currentContract,
          lobeIndex: Math.floor(Math.abs(this.reg.X)) % 4,
          catalyticDrive: Math.max(0, Math.min(1, this.reg.R)),
          bondDeltaBias: this.reg.F ? 1 : -1,
          specificity: Math.max(0, Math.min(1, (this.currentContract?.specificity || 0.5) + this.reg.L / Math.max(1, this.maxL) * 0.2)),
          bondOrderPreference: 1 + Math.min(2, Math.floor(Math.max(0, Math.min(1, this.reg.R)) * 3)),
        });
        break;
      }

      default:
        console.warn("Unknown opcode:", opcode);
        break;
    }
  }
}
