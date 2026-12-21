import { config } from '../config.js';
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
  const receptor = new Float32Array(8);

  // Derive independent cis-promoter, repressor, and 8-channel molecular receptor
  // profiles from distinct nucleotide windows so regulation and ligand binding
  // can evolve independently of opcode execution semantics.
  for (let c = 0; c < 8; c++) {
    const pA = opcodes[c % count];
    const pB = opcodes[(c + 8) % count];
    const rA = opcodes[(c + 5) % count];
    const rB = opcodes[(c + 13) % count];
    const lA = opcodes[(c + 2) % count];
    const lB = opcodes[(c + 11) % count];
    promoter[c] = ((pA * 5 + pB * 11 + 3) & 31) / 31;
    repressor[c] = ((rA * 7 + rB * 3 + 17) & 31) / 31;
    receptor[c] = ((lA * 13 + lB * 5 + 9) & 31) / 31;
  }

  const catalystBias = (opcodes[0] ^ opcodes[count >> 1] ^ opcodes[count - 1]) & 3;

  // Promoter specificity sharpness from promoter channel variance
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
    receptor,
    catalystBias,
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
    this._topIdx = new Int16Array(8);
    this._topAct = new Float32Array(8);
  }

  /**
   * Selects top active genes from compiledContracts and executes their bytecode.
   * Writes deterministic metabolic, morphogenetic, and reproductive commands into `intent`.
   */
  execute(compiledContracts, state8, epigenetic4, cellAge, generation, intent, ligands = null) {
    const nGenes = compiledContracts.length;
    const maxActive = Math.min(8, Math.max(2, config.vm.activeGenesPerTick || 4));
    const topIdx = this._topIdx;
    const topAct = this._topAct;
    let activeCount = 0;

    let hasLigands = false;
    if (ligands && ligands.length > 0) {
      for (let k = 0; k < ligands.length; k++) {
        if (ligands[k] > 1e-4) {
          hasLigands = true;
          break;
        }
      }
    }

    for (let i = 0; i < nGenes; i++) {
      const gene = compiledContracts[i];
      let act = evaluatePromoterContract(gene, state8);
      if (act > 0 && hasLigands) {
        // Match local 8-channel molecular fingerprint against the gene's dedicated receptor.
        const receptor = gene.receptor || gene.promoter;
        const dims = Math.min(ligands.length, receptor.length);
        let distSq = 0;
        for (let k = 0; k < dims; k++) {
          const d = ligands[k] - receptor[k];
          distSq += d * d;
        }
        const match = Math.exp(-3.5 * distSq / Math.max(1, dims));
        act = clamp01(act * (0.45 + 1.35 * match));
      }
      if (act > 0 && epigenetic4) {
        // All 4 epigenetic marks naturally modulate gene activation against regulatory fields.
        let epiBias = 0;
        for (let k = 0; k < 4; k++) {
          epiBias += epigenetic4[k] * (gene.promoter[4 + k] - gene.repressor[4 + k]);
        }
        if (epiBias !== 0) act = clamp01(act * (1 + 0.35 * Math.tanh(epiBias)));
      }
      if (act <= 0.08) continue;

      // Insertion into small sorted top-K buffer (zero allocation)
      let pos = activeCount < maxActive ? activeCount : maxActive - 1;
      if (activeCount >= maxActive && act <= topAct[pos]) continue;
      if (activeCount < maxActive) activeCount++;
      while (pos > 0 && act > topAct[pos - 1]) {
        topAct[pos] = topAct[pos - 1];
        topIdx[pos] = topIdx[pos - 1];
        pos--;
      }
      topAct[pos] = act;
      topIdx[pos] = i;
    }

    const R = this.reg;
    const epiDelta = this.epiScratch;
    R.fill(0);
    epiDelta.fill(0);

    // Seed base registers from ambient local state
    R[0] = state8[0]; // light
    R[1] = state8[1]; // turgor
    R[2] = state8[2]; // energy
    R[3] = state8[5]; // apexSignal
    R[4] = epigenetic4[0];
    R[5] = epigenetic4[1];
    R[6] = 0; // tropism accumulator
    R[7] = 0; // curvature accumulator

    let reactionCode1 = 0;
    let reactionScore1 = 0;
    let reactionBias1 = 0;
    let reactionCode2 = 0;
    let reactionScore2 = 0;
    let reactionBias2 = 0;

    let rewriteCode = 0;
    let rewriteScore = 0;
    let polarPump = 0;
    let permeabilityBias = 0.52;
    let exportDrive = 0;
    let edgeScaleBias = 1.0;
    let anisotropyBias = 1.0;

    const recordReaction = (code, score, bias) => {
      if (code === reactionCode1) {
        if (score > reactionScore1) {
          reactionScore1 = score;
          reactionBias1 = bias;
        }
        return;
      }
      if (score >= reactionScore1) {
        if (reactionCode1 !== 0 && reactionScore1 > reactionScore2) {
          reactionCode2 = reactionCode1;
          reactionScore2 = reactionScore1;
          reactionBias2 = reactionBias1;
        }
        reactionCode1 = code;
        reactionScore1 = score;
        reactionBias1 = bias;
      } else if (code === reactionCode2) {
        if (score > reactionScore2) {
          reactionScore2 = score;
          reactionBias2 = bias;
        }
      } else if (score > reactionScore2) {
        reactionCode2 = code;
        reactionScore2 = score;
        reactionBias2 = bias;
      }
    };

    const lig0 = hasLigands ? ligands[0] : 0;
    const lig2 = hasLigands && ligands.length > 2 ? ligands[2] : 0;
    const lig4 = hasLigands && ligands.length > 4 ? ligands[4] : 0;
    const lig5 = hasLigands && ligands.length > 5 ? ligands[5] : 0;
    const lig7 = hasLigands && ligands.length > 7 ? ligands[7] : 0;

    // Run top-K active genes without allocating a closure per cell.
    let passScale = 1.0;
    for (let pass = 0; pass < activeCount; pass++) {
      const contract = compiledContracts[topIdx[pass]];
      const weight = topAct[pass] * passScale;
      passScale *= 0.74;
      const ops = contract.opcodes;
      const cBias = contract.catalystBias ?? 0;
      const phaseBase = (cellAge * 0.6180339887 + contract.index * 0.381966) * Math.PI * 2;
      let gate = 1.0; // Conditional Hill gate updated by TA

      for (let ip = 0; ip < ops.length; ip++) {
        const op = ops[ip];
        const effW = weight * gate;
        switch (op) {
          // --- SENSE ---
          case 0: // AA: solar exposure & ligand affinity
            R[0] = clamp01(R[0] * 0.4 + state8[0] * 0.45 + lig0 * 0.15);
            R[1] = clamp01(R[1] * 0.5 + (state8[0] - state8[6] * 0.35 + 0.35) * 0.5);
            break;
          case 1: // AT: hydraulic turgor, metabolic energy & open-valence reactivity
            R[1] = clamp01(R[1] * 0.4 + state8[1] * 0.48 + lig2 * 0.12);
            R[2] = clamp01(R[2] * 0.4 + state8[2] * 0.6);
            break;
          case 2: // AC: chromophore/ring ligand profile & structural mass
            R[2] = clamp01(R[2] * 0.4 + state8[4] * 0.32 + (lig4 * 0.5 + lig5 * 0.5) * 0.28);
            R[3] = clamp01(R[3] * 0.45 + state8[3] * 0.35 + lig7 * 0.20);
            break;
          case 3: // AG: mesh topology apex signal, valence & all 4 epigenetic channels
            R[3] = clamp01(state8[5] * 0.6 + (1 - state8[6]) * 0.25 + (epigenetic4[(ip + 2) & 3] * 0.5 + 0.5) * 0.15);
            R[0] = clamp01(R[0] * 0.5 + (epigenetic4[ip & 3] * 0.5 + 0.5) * 0.5);
            break;

          // --- COMPUTE ---
          case 4: { // TA: cooperative Hill gate (conditionally gates downstream opcodes!)
            const sum = R[0] * 0.5 + R[2] * 0.5;
            const s2 = sum * sum;
            R[4] = s2 / (s2 + 0.22);
            gate = R[4] < 0.18 ? 0.15 : 0.35 + R[4] * 0.85;
            edgeScaleBias = clamp(edgeScaleBias + (R[4] - 0.48) * 0.16 * effW, 0.72, 1.38);
            break;
          }
          case 5: { // TT: golden-angle phyllotaxis oscillator
            const wave = Math.sin(phaseBase + ip * 2.3999632);
            R[5] = wave;
            R[7] = clamp(R[7] + wave * 0.28 * effW, -0.9, 0.9);
            anisotropyBias = clamp(anisotropyBias + wave * 0.14 * effW, 0.75, 1.35);
            break;
          }
          case 6: { // TC: lateral contrast & polar transport pump
            const diff = R[0] - R[1];
            polarPump = clamp(polarPump + (diff * 0.6 + (R[3] - 0.45) * 0.5) * effW, -1, 1);
            permeabilityBias = clamp(permeabilityBias + (R[1] - 0.45) * 0.20 * effW, 0.08, 0.96);
            break;
          }
          case 7: { // TG: tropism steering (> 0 sun-seeking spire, < 0 weeping hanging vine!)
            const drive = (R[0] - R[1] * 0.85) + R[5] * 0.25;
            R[6] = clamp(R[6] + drive * 0.44 * effW, -0.92, 0.95);
            break;
          }

          // --- METABOLIZE ---
          case 8: { // CA: molecular condensation (polymer/framework assembly)
            const s = (0.35 + R[2] * 0.65) * effW;
            recordReaction(1, s, cBias);
            break;
          }
          case 9: { // CT: photochemical cyclization (solar ring closure -> vibrant pigments)
            const s = (0.28 + R[0] * 0.72) * effW;
            recordReaction(2, s, cBias);
            break;
          }
          case 10: { // CC: metal/heteroatom chelation & metathesis
            const s = (0.32 + R[1] * 0.4 + R[0] * 0.35) * effW;
            recordReaction(3, s, cBias);
            break;
          }
          case 11: { // CG: cleavage & write inherited epigenetic memory
            const s = (0.3 + (1 - R[2]) * 0.65) * effW;
            if (state8[2] < 0.65) {
              recordReaction(4, s, cBias);
            }
            const slot = ip & 3;
            epiDelta[slot] = clamp(epiDelta[slot] + (R[slot] - 0.5) * 0.55 * effW, -0.5, 0.5);
            break;
          }

          // --- MORPHOGENESIS & REPRODUCTION ---
          case 12: { // GA: apical tip extrusion (stems, branches, cascading tendrils)
            const w = (0.32 + R[3] * 0.45 + R[2] * 0.3) * effW;
            if (w >= rewriteScore) {
              rewriteCode = 1; // tip-extrude
              rewriteScore = w;
            }
            anisotropyBias = clamp(anisotropyBias + 0.12 * effW, 0.75, 1.38);
            break;
          }
          case 13: { // GT: paired-face ridge split (broad leaves, fronds, lush pads)
            const w = (0.3 + R[1] * 0.4 + R[0] * 0.35) * effW;
            if (w >= rewriteScore) {
              rewriteCode = 2; // ridge-split
              rewriteScore = w;
            }
            edgeScaleBias = clamp(edgeScaleBias + 0.08 * effW, 0.72, 1.38);
            break;
          }
          case 14: { // GC: star-corolla vertex fan, petal curvature & surface export
            const w = (0.28 + state8[4] * 0.45 + R[3] * 0.35) * effW;
            if (w >= rewriteScore) {
              rewriteCode = 3; // petal-fan
              rewriteScore = w;
            }
            R[7] = clamp(R[7] + 0.34 * effW, -0.9, 0.9);
            exportDrive = clamp01(exportDrive + 0.25 * effW);
            break;
          }
          case 15: { // GG: membrane export drive (surface pollen & exudate)
            exportDrive = clamp01(exportDrive + (0.35 + R[2] * 0.4 + state8[4] * 0.35) * effW);
            break;
          }
        }
      }
    }

    intent.primaryGene = activeCount > 0 ? topIdx[0] : -1;
    intent.secondaryGene = activeCount > 1 ? topIdx[1] : -1;
    intent.activeGeneCount = activeCount;
    intent.activation = activeCount > 0 ? topAct[0] : 0;
    intent.reactionMode = REACTION_MODES[reactionCode1];
    intent.reactionRate = clamp01(reactionScore1);
    intent.catalystBias = reactionBias1;
    intent.secondaryReactionMode = REACTION_MODES[reactionCode2];
    intent.secondaryReactionRate = clamp01(reactionScore2);
    intent.secondaryCatalystBias = reactionBias2;
    intent.polarPump = polarPump;
    intent.permeability = permeabilityBias;
    intent.rewriteFamily = REWRITE_FAMILIES[rewriteCode];
    intent.rewriteWeight = clamp01(rewriteScore);
    intent.edgeScale = edgeScaleBias;
    intent.anisotropy = anisotropyBias;
    intent.curvature = R[7];
    intent.tropism = R[6];
    intent.exportDrive = exportDrive;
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
    activeGeneCount: 0,
    activation: 0,
    reactionMode: 'none',
    reactionRate: 0,
    catalystBias: 0,
    secondaryReactionMode: 'none',
    secondaryReactionRate: 0,
    secondaryCatalystBias: 0,
    polarPump: 0,
    permeability: 0.5,
    rewriteFamily: 'none',
    rewriteWeight: 0,
    edgeScale: 1.0,
    anisotropy: 1.0,
    curvature: 0,
    tropism: 0.2,
    exportDrive: 0,
    epigeneticDelta0: 0,
    epigeneticDelta1: 0,
    epigeneticDelta2: 0,
    epigeneticDelta3: 0,
  };
}
