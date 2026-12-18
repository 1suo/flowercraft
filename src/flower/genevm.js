import { clamp, clamp01 } from './determinism.js';

/**
 * 16 orthogonal 2-nucleotide opcodes ({A, T, C, G}^2 -> 0..15):
 *   0..3  (AA, AT, AC, AG): Sense environmental, chemical, chromophore & topological channels
 *   4..7  (TA, TT, TC, TG): Nonlinear Hill gate, phyllotaxis oscillator, lateral contrast, tropism steering
 *   8..11 (CA, CT, CC, CG): Catalyze condense, cyclize, chelate, cleave + epigenetic commit
 *  12..15 (GA, GT, GC, GG): Morphogenesis (tip-extrude, ridge-split, petal-fan) & reproductive bloom/seed
 */
export const OPCODE_TABLE = Object.freeze([
  'AA', 'AT', 'AC', 'AG',
  'TA', 'TT', 'TC', 'TG',
  'CA', 'CT', 'CC', 'CG',
  'GA', 'GT', 'GC', 'GG',
]);

const NUC_TO_BITS = Object.freeze({ A: 0, T: 1, C: 2, G: 3 });
const REACTION_MODES = Object.freeze(['none', 'condense', 'cyclize', 'chelate', 'cleave']);
const REWRITE_FAMILIES = Object.freeze(['none', 'tip-extrude', 'ridge-split', 'petal-fan']);

export function opcodeToCode(twoChars) {
  const a = NUC_TO_BITS[twoChars[0]] ?? 0;
  const b = NUC_TO_BITS[twoChars[1]] ?? 0;
  return ((a << 2) | b) & 15;
}

export function codeToOpcode(code) {
  return OPCODE_TABLE[code & 15];
}

/**
 * Precompiles a nucleotide sequence into zero-alloc typed arrays:
 * - promoter (Float32Array(8)): cis-regulatory affinity profile over the 8 cell state channels
 * - repressor (Float32Array(8)): inhibitory profile
 * - opcodes (Uint8Array): executable register-VM bytecode
 */
export function compileGeneContract(gene, geneIndex = 0) {
  const raw = String(gene?.sequence || 'AAATTAAC');
  const cleanLength = Math.max(4, raw.length - (raw.length % 2));
  const count = cleanLength >> 1;
  const opcodes = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    const a = NUC_TO_BITS[raw[i * 2]] ?? 0;
    const b = NUC_TO_BITS[raw[i * 2 + 1]] ?? 0;
    opcodes[i] = ((a << 2) | b) & 15;
  }

  const promoter = new Float32Array(8);
  const repressor = new Float32Array(8);
  const pCounts = new Uint8Array(8);
  const rCounts = new Uint8Array(8);

  for (let i = 0; i < count; i++) {
    const norm = opcodes[i] / 15;
    const pSlot = i & 7;
    const rSlot = (i + 3) & 7;
    promoter[pSlot] += norm;
    pCounts[pSlot]++;
    repressor[rSlot] += 1 - norm;
    rCounts[rSlot]++;
  }

  for (let c = 0; c < 8; c++) {
    promoter[c] = pCounts[c] ? promoter[c] / pCounts[c] : ((geneIndex + c * 3) & 15) / 15;
    repressor[c] = rCounts[c] ? repressor[c] / rCounts[c] : ((geneIndex * 5 + c) & 15) / 15;
  }

  // Promoter specificity sharpness from opcode variance
  let variance = 0;
  const meanVal = promoter.reduce((s, v) => s + v, 0) / 8;
  for (let c = 0; c < 8; c++) {
    const d = promoter[c] - meanVal;
    variance += d * d;
  }
  const sharpness = 1.6 + Math.min(2.4, Math.sqrt(variance / 8) * 5.0);
  const threshold = clamp(0.24 + meanVal * 0.34, 0.2, 0.65);

  return {
    index: geneIndex,
    opcodes,
    promoter,
    repressor,
    sharpness,
    threshold,
    thresholdPower: Math.pow(threshold, sharpness),
  };
}

/**
 * Evaluates cis-regulatory promoter activation against the 8-channel cell state vector:
 * state8 = [light, moisture, energy, massNorm, chromophore, apexSignal, valenceNorm, epigenetic0]
 */
export function evaluatePromoterContract(contract, state8) {
  let matchSq = 0;
  let inhibSq = 0;
  for (let c = 0; c < 8; c++) {
    const s = state8[c];
    const dp = s - contract.promoter[c];
    const dr = s - contract.repressor[c];
    matchSq += dp * dp;
    inhibSq += dr * dr;
  }
  const affinity = 1 - Math.sqrt(matchSq * 0.125);
  const repression = Math.max(0, 0.62 - Math.sqrt(inhibSq * 0.125));
  const net = clamp01(affinity - repression * 0.55);
  if (net <= contract.threshold * 0.45) return 0;
  const powered = Math.pow(net, contract.sharpness);
  const kPow = contract.thresholdPower ?? Math.pow(contract.threshold, contract.sharpness);
  return powered / (powered + kPow + 1e-6);
}

/**
 * Reusable zero-allocation register VM executing compiled genes for every cell tick.
 */
export class GeneVM {
  constructor() {
    this.reg = new Float32Array(8);
    this.epiScratch = new Float32Array(4);
  }

  /**
   * Selects top 2 activated genes from compiledContracts and executes their bytecode.
   * Writes deterministic metabolic, morphogenetic, and reproductive commands into `intent`.
   */
  execute(compiledContracts, state8, epigenetic4, cellAge, generation, intent, ligands = null) {
    const nGenes = compiledContracts.length;
    let bestIdx1 = -1;
    let bestAct1 = 0.08;
    let bestIdx2 = -1;
    let bestAct2 = 0.08;

    for (let i = 0; i < nGenes; i++) {
      const gene = compiledContracts[i];
      let act = evaluatePromoterContract(gene, state8);
      if (ligands) {
        // Compare the local binding field to both regulatory sequences.
        // Empty cells contribute zero bias. No lookup by molecule or gene ID.
        let bias = 0;
        for (let k=0; k<4; k++) {
          bias += ligands[k] * (gene.promoter[k] - gene.repressor[k]);
        }
        act = clamp01(act * (1 + Math.tanh(bias)));
      }
      if (act > bestAct1) {
        bestAct2 = bestAct1;
        bestIdx2 = bestIdx1;
        bestAct1 = act;
        bestIdx1 = i;
      } else if (act > bestAct2) {
        bestAct2 = act;
        bestIdx2 = i;
      }
    }

    // Fallback to developmental cursor gene if environment is completely quiescent
    if (bestIdx1 < 0 && nGenes > 0) {
      bestIdx1 = (cellAge + generation) % nGenes;
      bestAct1 = 0.25;
    }

    const R = this.reg;
    const epiDelta = this.epiScratch;
    R.fill(0);
    epiDelta.fill(0);

    // Seed base registers from ambient local state
    R[0] = state8[0]; // light
    R[1] = state8[1]; // moisture
    R[2] = state8[2]; // energy
    R[3] = state8[5]; // apexSignal
    R[4] = epigenetic4[0];
    R[5] = epigenetic4[1];
    R[6] = 0; // tropism accumulator
    R[7] = 0; // curvature accumulator

    let reactionCode = 0;
    let reactionScore = 0;
    let rewriteCode = 0;
    let rewriteScore = 0;
    let polarPump = 0;
    let permeabilityBias = 0.52;
    let bloomDrive = 0;
    let edgeScaleBias = 1.0;
    let anisotropyBias = 1.0;
    let executedPrimary = bestIdx1;
    let executedSecondary = bestIdx2;

    const runGene = (contract, weight) => {
      const ops = contract.opcodes;
      const phaseBase = (cellAge * 0.6180339887 + contract.index * 0.381966) * Math.PI * 2;

      for (let ip = 0; ip < ops.length; ip++) {
        const op = ops[ip];
        switch (op) {
          // --- SENSE ---
          case 0: // AA: solar & canopy exposure
            R[0] = clamp01(R[0] * 0.45 + state8[0] * 0.55);
            R[1] = clamp01(R[1] * 0.5 + (state8[0] - state8[6] * 0.35 + 0.35) * 0.5);
            break;
          case 1: // AT: hydraulic moisture & metabolic energy
            R[1] = clamp01(R[1] * 0.4 + state8[1] * 0.6);
            R[2] = clamp01(R[2] * 0.4 + state8[2] * 0.6);
            break;
          case 2: // AC: chromophore optical density & structural mass
            R[2] = clamp01(R[2] * 0.45 + state8[4] * 0.55);
            R[3] = clamp01(R[3] * 0.45 + state8[3] * 0.55);
            break;
          case 3: // AG: mesh topology apex signal, valence & epigenetic memory
            R[3] = clamp01(state8[5] * 0.65 + (1 - state8[6]) * 0.35);
            R[0] = clamp01(R[0] * 0.5 + (epigenetic4[ip & 3] * 0.5 + 0.5) * 0.5);
            break;

          // --- COMPUTE ---
          case 4: { // TA: cooperative Hill gate
            const sum = R[0] * 0.5 + R[2] * 0.5;
            const s2 = sum * sum;
            R[4] = s2 / (s2 + 0.22);
            edgeScaleBias = clamp(edgeScaleBias + (R[4] - 0.48) * 0.16 * weight, 0.72, 1.38);
            break;
          }
          case 5: { // TT: golden-angle phyllotaxis oscillator
            const wave = Math.sin(phaseBase + ip * 2.3999632);
            R[5] = wave;
            R[7] = clamp(R[7] + wave * 0.28 * weight, -0.9, 0.9);
            anisotropyBias = clamp(anisotropyBias + wave * 0.14 * weight, 0.75, 1.35);
            break;
          }
          case 6: { // TC: lateral contrast & polar transport pump
            const diff = R[0] - R[1];
            polarPump = clamp(polarPump + (diff * 0.6 + (R[3] - 0.45) * 0.5) * weight, -1, 1);
            permeabilityBias = clamp(permeabilityBias + (R[1] - 0.45) * 0.18 * weight, 0.1, 0.95);
            break;
          }
          case 7: { // TG: tropism steering (> 0 sun-seeking spire, < 0 weeping hanging vine!)
            const drive = (R[0] - R[1] * 0.85) + R[5] * 0.25;
            R[6] = clamp(R[6] + drive * 0.42 * weight, -0.92, 0.95);
            break;
          }

          // --- METABOLIZE ---
          case 8: { // CA: molecular condensation (polymer/framework assembly)
            const s = (0.35 + R[2] * 0.65) * weight;
            if (s >= reactionScore) {
              reactionCode = 1; // condense
              reactionScore = s;
            }
            break;
          }
          case 9: { // CT: photochemical cyclization (solar ring closure -> vibrant pigments)
            const s = (0.28 + R[0] * 0.72) * weight;
            if (s >= reactionScore) {
              reactionCode = 2; // cyclize
              reactionScore = s;
            }
            break;
          }
          case 10: { // CC: metal/heteroatom chelation (Mg chlorophyll, Cu lapis, Fe ochre)
            const s = (0.32 + R[1] * 0.4 + R[0] * 0.35) * weight;
            if (s >= reactionScore) {
              reactionCode = 3; // chelate
              reactionScore = s;
            }
            break;
          }
          case 11: { // CG: exothermic cleavage & write inherited epigenetic memory
            const s = (0.3 + (1 - R[2]) * 0.65) * weight;
            if (s > reactionScore && state8[2] < 0.55) {
              reactionCode = 4; // cleave
              reactionScore = s;
            }
            const slot = ip & 3;
            epiDelta[slot] = clamp(epiDelta[slot] + (R[slot] - 0.5) * 0.55 * weight, -0.5, 0.5);
            break;
          }

          // --- MORPHOGENESIS & REPRODUCTION ---
          case 12: { // GA: apical tip extrusion (stems, branches, cascading tendrils)
            const w = (0.32 + R[3] * 0.45 + R[2] * 0.3) * weight;
            if (w >= rewriteScore) {
              rewriteCode = 1; // tip-extrude
              rewriteScore = w;
            }
            anisotropyBias = clamp(anisotropyBias + 0.12 * weight, 0.75, 1.38);
            break;
          }
          case 13: { // GT: paired-face ridge split (broad leaves, fronds, lush pads)
            const w = (0.3 + R[1] * 0.4 + R[0] * 0.35) * weight;
            if (w >= rewriteScore) {
              rewriteCode = 2; // ridge-split
              rewriteScore = w;
            }
            edgeScaleBias = clamp(edgeScaleBias + 0.08 * weight, 0.72, 1.38);
            break;
          }
          case 14: { // GC: star-corolla vertex fan & petal curvature (5-petal blossoms!)
            const w = (0.28 + state8[4] * 0.45 + R[3] * 0.35) * weight;
            if (w >= rewriteScore) {
              rewriteCode = 3; // petal-fan
              rewriteScore = w;
            }
            R[7] = clamp(R[7] + 0.34 * weight, -0.9, 0.9);
            bloomDrive = clamp01(bloomDrive + 0.25 * weight);
            break;
          }
          case 15: { // GG: reproductive bloom, pollen & seed condensation
            bloomDrive = clamp01(bloomDrive + (0.35 + R[2] * 0.4 + state8[4] * 0.35) * weight);
            break;
          }
        }
      }
    };

    if (bestIdx1 >= 0) runGene(compiledContracts[bestIdx1], bestAct1);
    if (bestIdx2 >= 0) runGene(compiledContracts[bestIdx2], bestAct2 * 0.72);

    intent.primaryGene = executedPrimary;
    intent.secondaryGene = executedSecondary;
    intent.activation = bestAct1;
    intent.reactionMode = REACTION_MODES[reactionCode];
    intent.reactionRate = clamp01(reactionScore);
    intent.polarPump = polarPump;
    intent.permeability = permeabilityBias;
    intent.rewriteFamily = REWRITE_FAMILIES[rewriteCode];
    intent.rewriteWeight = clamp01(rewriteScore);
    intent.edgeScale = edgeScaleBias;
    intent.anisotropy = anisotropyBias;
    intent.curvature = R[7];
    intent.tropism = R[6];
    intent.bloomDrive = bloomDrive;
    intent.epigeneticDelta0 = epiDelta[0];
    intent.epigeneticDelta1 = epiDelta[1];
    intent.epigeneticDelta2 = epiDelta[2];
    intent.epigeneticDelta3 = epiDelta[3];
    return intent;
  }
}

export function createEmptyIntent() {
  return {
    primaryGene: 0,
    secondaryGene: -1,
    activation: 0,
    reactionMode: 'none',
    reactionRate: 0,
    polarPump: 0,
    permeability: 0.5,
    rewriteFamily: 'none',
    rewriteWeight: 0,
    edgeScale: 1.0,
    anisotropy: 1.0,
    curvature: 0,
    tropism: 0.2,
    bloomDrive: 0,
    epigeneticDelta0: 0,
    epigeneticDelta1: 0,
    epigeneticDelta2: 0,
    epigeneticDelta3: 0,
  };
}
