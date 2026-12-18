import { clamp, clamp01 } from './determinism.js';

/**
 * 16 orthogonal 2-nucleotide opcodes ({A, T, C, G}^2 -> 0..15) executed by a bounded-loop
 * register & receptor bytecode VM (zero heap allocations per tick, zero cellAge/id clock hacks):
 *   0..3  (AA, AT, AC, AG): Sense local photic, hydraulic, 4-lobe chemical receptor & topological contrast fields
 *   4..7  (TA, TT, TC, TG): Hill gate, threshold flag comparison, conditional branch/transport & feedback loop
 *   8..11 (CA, CT, CC, CG): Receptor-coupled catalysis (condense, cyclize, chelate/exchange, cleave) + epigenetic write
 *  12..15 (GA, GT, GC, GG): Local manifold morphogenesis, division plane steering & reproductive allocation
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
const MAX_VM_LOOPS = 8;
const MAX_VM_STEPS = 64;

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
 * - promoter (Float32Array(8)): cis-regulatory affinity profile over the 8 local cell channels
 * - repressor (Float32Array(8)): inhibitory cis-profile
 * - receptors (Array<Float32Array(4)>): 4 molecular binding-pocket lobes over [affinity, dipole, unsat, size]
 * - opcodes (Uint8Array): executable register-VM bytecode with jumps & conditional branches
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

  const receptors = Array.from({ length: 4 }, () => new Float32Array(4));
  const recCounts = Array.from({ length: 4 }, () => new Uint8Array(4));

  for (let i = 0; i < count; i++) {
    const norm = opcodes[i] / 15;
    const pSlot = i & 7;
    const rSlot = (i + 3) & 7;
    promoter[pSlot] += norm;
    pCounts[pSlot]++;
    repressor[rSlot] += 1 - norm;
    rCounts[rSlot]++;

    const lobe = i & 3;
    const axis = ((i >> 2) + lobe) & 3;
    receptors[lobe][axis] += norm;
    recCounts[lobe][axis]++;
  }

  for (let c = 0; c < 8; c++) {
    promoter[c] = pCounts[c] ? promoter[c] / pCounts[c] : ((geneIndex + c * 3) & 15) / 15;
    repressor[c] = rCounts[c] ? repressor[c] / rCounts[c] : ((geneIndex * 5 + c) & 15) / 15;
  }

  for (let l = 0; l < 4; l++) {
    for (let a = 0; a < 4; a++) {
      receptors[l][a] = recCounts[l][a]
        ? receptors[l][a] / recCounts[l][a]
        : promoter[(l * 2 + a) & 7];
    }
  }

  let variance = 0;
  const meanVal = promoter.reduce((s, v) => s + v, 0) / 8;
  for (let c = 0; c < 8; c++) {
    const d = promoter[c] - meanVal;
    variance += d * d;
  }
  const sharpness = 1.6 + Math.min(2.6, Math.sqrt(variance / 8) * 5.2);
  const threshold = clamp(0.24 + meanVal * 0.34, 0.2, 0.65);

  return {
    index: geneIndex,
    opcodes,
    promoter,
    repressor,
    receptors,
    sharpness,
    threshold,
    thresholdPower: Math.pow(threshold, sharpness),
  };
}

/**
 * Evaluates cis-regulatory promoter activation against the 8-channel local cell state vector:
 * state8 = [light, moisture, energy, massNorm, chromophore, morphogenGradient, lateralContrast, epigenetic0]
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
  if (net <= contract.threshold * 0.35) return 0;
  const powered = Math.pow(net, contract.sharpness);
  const kPow = contract.thresholdPower ?? Math.pow(contract.threshold, contract.sharpness);
  return powered / (powered + kPow + 1e-6);
}

/**
 * Evaluates Gaussian pocket match between a compiled 4D receptor lobe and a 4D ligand field.
 */
export function evaluateReceptorLobe(lobeVec, field4) {
  if (!lobeVec || !field4) return 0.5;
  let distSq = 0;
  for (let k = 0; k < 4; k++) {
    const d = lobeVec[k] - field4[k];
    distSq += d * d;
  }
  return Math.exp(-7.5 * (distSq * 0.25));
}

/**
 * Reusable zero-allocation register & control-flow bytecode VM.
 */
export class GeneVM {
  constructor() {
    this.reg = new Float32Array(8);
    this.epiScratch = new Float32Array(4);
    this.rxnScores = new Float32Array(5);
    this.rxnLobes = new Uint8Array(5);
    this.rwScores = new Float32Array(4);
  }

  /**
   * Selects the two strongest cis-activated genes strictly from local cell state & ligand binding
   * (zero cellAge or cell.id clocks!) and runs their register/branch bytecode programs.
   */
  execute(compiledContracts, state8, epigenetic4, _cellAge, _generation, intent, ligands = null) {
    const nGenes = compiledContracts.length;
    let bestIdx1 = -1;
    let bestAct1 = -1;
    let bestIdx2 = -1;
    let bestAct2 = 0.06;

    for (let i = 0; i < nGenes; i++) {
      const gene = compiledContracts[i];
      let act = evaluatePromoterContract(gene, state8);
      if (ligands) {
        const pocket0 = evaluateReceptorLobe(gene.receptors[0], ligands);
        const pocket1 = evaluateReceptorLobe(gene.receptors[1], ligands);
        let regBias = 0;
        for (let k = 0; k < 4; k++) {
          regBias += ligands[k] * (gene.promoter[k] - gene.repressor[k]);
        }
        act = clamp01(act * (0.68 + 0.64 * Math.max(pocket0, pocket1)) * (1 + 0.55 * Math.tanh(regBias * 1.4)));
      }
      // Epigenetic feedback coupling on regulatory channel
      const epiBias = epigenetic4[i & 3] * (gene.promoter[7] - 0.5) * 0.22;
      act = clamp01(act + epiBias);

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

    if (bestIdx1 >= 0 && bestAct1 < 0.05) {
      bestAct1 = 0.05;
    }

    const R = this.reg;
    const epiDelta = this.epiScratch;
    const rxnScores = this.rxnScores;
    const rxnLobes = this.rxnLobes;
    const rwScores = this.rwScores;
    R.fill(0);
    epiDelta.fill(0);
    rxnScores.fill(0);
    rxnLobes.fill(0);
    rwScores.fill(0);

    // Seed registers purely from local physical, chemical, and topological state
    R[0] = state8[0]; // local solar interception
    R[1] = state8[1]; // hydraulic moisture
    R[2] = state8[2]; // metabolic energy
    R[3] = state8[5]; // acropetal morphogen gradient
    R[4] = clamp01(epigenetic4[0] * 0.5 + 0.5);
    R[5] = state8[6] * 2 - 1; // signed lateral neighbor contrast [-1..1]
    R[6] = 0; // tropism accumulator
    R[7] = 0; // signed curvature accumulator

    let polarPump = 0;
    let permeabilityBias = 0.50;
    let bloomDrive = 0;
    let edgeScaleBias = 1.0;
    let anisotropyBias = 1.0;
    let divisionAngleAccum = (epigenetic4[2] + 1) * Math.PI * 0.5;

    const runGene = (contract, weight) => {
      const ops = contract.opcodes;
      const len = ops.length;
      if (!len) return;

      let ip = 0;
      let regX = contract.index & 3;
      let flag = R[2] > contract.threshold;
      let loops = 0;
      let steps = 0;

      while (ip < len && steps < MAX_VM_STEPS) {
        const op = ops[ip++];
        steps++;

        switch (op) {
          // --- SENSE (Receptor- & Topology-coupled register loads) ---
          case 0: { // AA: solar exposure vs local crowding
            R[0] = clamp01(R[0] * 0.42 + state8[0] * 0.58);
            R[1] = clamp01(R[1] * 0.5 + state8[6] * 0.5);
            regX = (regX + (R[0] > 0.55 ? 1 : 2)) & 7;
            break;
          }
          case 1: { // AT: hydraulic turgor & free metabolic energy
            R[1] = clamp01(R[1] * 0.38 + state8[1] * 0.62);
            R[2] = clamp01(R[2] * 0.38 + state8[2] * 0.62);
            flag = R[1] >= R[0];
            break;
          }
          case 2: { // AC: evaluate compiled 4D chemical receptor pocket (regX & 3)
            const lobe = contract.receptors[regX & 3];
            const response = ligands ? evaluateReceptorLobe(lobe, ligands) : state8[4];
            R[2] = clamp01(R[2] * 0.4 + response * 0.6);
            R[3] = clamp01(R[3] * 0.45 + (state8[4] * 0.6 + state8[3] * 0.4) * 0.55);
            flag = response > 0.52;
            break;
          }
          case 3: { // AG: local morphogen gradient, lateral neighbor contrast & epigenetic state
            const epiVal = clamp01(epigenetic4[regX & 3] * 0.5 + 0.5);
            R[3] = clamp01(state8[5] * 0.62 + state8[6] * 0.38);
            R[4] = clamp01(R[4] * 0.45 + epiVal * 0.55);
            regX = (regX + 1 + Math.round(R[3] * 3)) & 7;
            break;
          }

          // --- COMPUTE & CONTROL FLOW (Nonlinear gating, comparison, conditional jump, feedback loop) ---
          case 4: { // TA: cooperative Hill gate over R0/R2 -> cell expansion scale
            const drive = R[0] * 0.48 + R[2] * 0.52;
            const d2 = drive * drive;
            R[4] = d2 / (d2 + 0.20);
            flag = R[4] > 0.5;
            edgeScaleBias = clamp(edgeScaleBias + (R[4] - 0.46) * 0.18 * weight, 0.72, 1.36);
            break;
          }
          case 5: { // TT: register comparison & state-driven tangent plane divergence
            flag = R[2] + R[3] * 0.5 > R[1] + 0.25;
            const contrast = (R[3] - R[4]) * 1.35 + (state8[6] - 0.5) * 1.25;
            R[5] = Math.tanh(contrast);
            R[7] = clamp(R[7] + R[5] * 0.26 * weight, -0.9, 0.9);
            anisotropyBias = clamp(anisotropyBias + R[5] * 0.16 * weight, 0.74, 1.36);
            divisionAngleAccum += (0.55 + R[4] * 1.85) * (flag ? 1 : -1) * weight;
            break;
          }
          case 6: { // TC: conditional relative branch + active polar membrane pump
            const diff = R[0] - R[1];
            polarPump = clamp(polarPump + (diff * 0.55 + (R[3] - 0.45) * 0.55) * weight, -1, 1);
            permeabilityBias = clamp(permeabilityBias + (R[1] - 0.44) * 0.18 * weight, 0.1, 0.95);
            if (flag && loops < MAX_VM_LOOPS) {
              const jump = 1 + (regX & 3);
              ip = (ip + jump) % len;
              loops++;
              flag = false;
            }
            break;
          }
          case 7: { // TG: bounded feedback loop & gravitropic/phototropic balance
            const drive = (R[0] - R[1] * 0.78) + (R[3] - 0.42) * 0.45 + R[5] * 0.25 - state8[3] * 0.22;
            R[6] = clamp(R[6] + drive * 0.44 * weight, -0.92, 0.95);
            if (!flag && R[2] > 0.48 && loops < MAX_VM_LOOPS && ip >= 3) {
              ip -= 2 + (regX & 1);
              loops++;
              flag = true;
            }
            break;
          }

          // --- METABOLIZE (Accumulated receptor-lobe catalysis & epigenetic write) ---
          case 8: { // CA: bimolecular synthesis / condensation
            const lobeIdx = regX & 3;
            const aff = ligands ? evaluateReceptorLobe(contract.receptors[lobeIdx], ligands) : 0.5;
            rxnScores[1] += (0.14 + R[2] * 0.24 + aff * 0.22) * weight;
            rxnLobes[1] = lobeIdx;
            break;
          }
          case 9: { // CT: photochemical ring closure & pi-conjugation
            const lobeIdx = (regX + 1) & 3;
            const aff = ligands ? evaluateReceptorLobe(contract.receptors[lobeIdx], ligands) : 0.5;
            rxnScores[2] += (0.14 + R[0] * 0.26 + aff * 0.22) * weight;
            rxnLobes[2] = lobeIdx;
            break;
          }
          case 10: { // CC: donor-acceptor coordination & partner exchange (metathesis)
            const lobeIdx = (regX + 2) & 3;
            const aff = ligands ? evaluateReceptorLobe(contract.receptors[lobeIdx], ligands) : 0.5;
            rxnScores[3] += (0.14 + R[1] * 0.20 + R[3] * 0.12 + aff * 0.22) * weight;
            rxnLobes[3] = lobeIdx;
            break;
          }
          case 11: { // CG: catabolic cleavage / ring opening & inherited epigenetic commit
            const lobeIdx = (regX + 3) & 3;
            const needEnergy = clamp01(1 - state8[2]);
            if (state8[2] < 0.68) {
              rxnScores[4] += (0.12 + needEnergy * 0.30 + (1 - R[2]) * 0.16) * weight;
              rxnLobes[4] = lobeIdx;
            }
            const slot = (regX + ip) & 3;
            epiDelta[slot] = clamp(epiDelta[slot] + (R[slot] - 0.5) * 0.58 * weight, -0.5, 0.5);
            break;
          }

          // --- MORPHOGENESIS & DIFFERENTIATION (Accumulated local tissue rewrites) ---
          case 12: { // GA: apical / axial outgrowth (tip-extrude / patch elongation)
            rwScores[1] += (0.16 + R[3] * 0.26 + R[2] * 0.16 + Math.max(0, R[5]) * 0.12) * weight;
            anisotropyBias = clamp(anisotropyBias + (0.08 + R[3] * 0.10) * weight, 0.74, 1.38);
            break;
          }
          case 13: { // GT: laminar lateral expansion (ridge-split blade broadening)
            rwScores[2] += (0.16 + R[1] * 0.22 + R[0] * 0.18 + (1 - R[3]) * 0.10) * weight;
            edgeScaleBias = clamp(edgeScaleBias + 0.08 * weight, 0.72, 1.36);
            anisotropyBias = clamp(anisotropyBias - 0.06 * weight, 0.74, 1.38);
            break;
          }
          case 14: { // GC: radial whorl / cup differentiation (petal-fan + signed curvature)
            rwScores[3] += (0.15 + state8[4] * 0.24 + R[3] * 0.18 + R[4] * 0.12) * weight;
            const cupSign = flag ? 1 : -1;
            R[7] = clamp(R[7] + cupSign * (0.22 + state8[4] * 0.24) * weight, -0.9, 0.9);
            bloomDrive = clamp01(bloomDrive + (0.16 + state8[4] * 0.20) * weight);
            break;
          }
          case 15: { // GG: reproductive pigment concentration & seed investment
            bloomDrive = clamp01(bloomDrive + (0.30 + R[2] * 0.36 + state8[4] * 0.38) * weight);
            epiDelta[3] = clamp(epiDelta[3] + 0.24 * weight, -0.5, 0.5);
            break;
          }
        }
      }
    };

    if (bestIdx1 >= 0) runGene(compiledContracts[bestIdx1], bestAct1);
    if (bestIdx2 >= 0) runGene(compiledContracts[bestIdx2], bestAct2 * 0.72);

    let reactionCode = 0;
    let reactionScore = 0;
    for (let k = 1; k <= 4; k++) {
      if (rxnScores[k] > reactionScore) {
        reactionScore = rxnScores[k];
        reactionCode = k;
      }
    }
    let rewriteCode = 0;
    let rewriteScore = 0;
    for (let k = 1; k <= 3; k++) {
      if (rwScores[k] > rewriteScore) {
        rewriteScore = rwScores[k];
        rewriteCode = k;
      }
    }
    const reactionLobe = rxnLobes[reactionCode];

    intent.primaryGene = bestIdx1 >= 0 ? bestIdx1 : 0;
    intent.secondaryGene = bestIdx2;
    intent.activation = Math.max(0, bestAct1);
    intent.reactionMode = REACTION_MODES[reactionCode];
    intent.reactionLobe = reactionLobe;
    intent.reactionRate = clamp01(reactionScore);
    intent.polarPump = polarPump;
    intent.permeability = permeabilityBias;
    intent.rewriteFamily = REWRITE_FAMILIES[rewriteCode];
    intent.rewriteWeight = clamp01(rewriteScore);
    intent.edgeScale = edgeScaleBias;
    intent.anisotropy = anisotropyBias;
    intent.curvature = R[7];
    intent.tropism = R[6];
    intent.divisionAngle = ((divisionAngleAccum % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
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
    reactionLobe: 0,
    reactionRate: 0,
    polarPump: 0,
    permeability: 0.5,
    rewriteFamily: 'none',
    rewriteWeight: 0,
    edgeScale: 1.0,
    anisotropy: 1.0,
    curvature: 0,
    tropism: 0.2,
    divisionAngle: 0,
    bloomDrive: 0,
    epigeneticDelta0: 0,
    epigeneticDelta1: 0,
    epigeneticDelta2: 0,
    epigeneticDelta3: 0,
  };
}
