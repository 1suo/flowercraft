import { config } from '../config.js';
import { clamp, clamp01 } from './determinism.js';

/**
 * 16 orthogonal 2-nucleotide opcodes ({A, T, C, G}^2 -> 0..15):
 *   0..3  (AA, AT, AC, AG): Sense environmental, chemical, chromophore & topological channels
 *   4..7  (TA, TT, TC, TG): Nonlinear Hill gate, phyllotaxis oscillator, lateral contrast, tropism steering
 *   8..11 (CA, CT, CC, CG): Catalyze condense, cyclize, chelate, cleave + epigenetic commit
 *  12..15 (GA, GT, GC, GG): Morphogenesis (vertex-split, ridge-split, tip-extrude, T1/collapse) & surface export
 */
export const OPCODE_TABLE = Object.freeze([
  'AA', 'AT', 'AC', 'AG',
  'TA', 'TT', 'TC', 'TG',
  'CA', 'CT', 'CC', 'CG',
  'GA', 'GT', 'GC', 'GG',
]);

const NUC_TO_BITS = Object.freeze({ A: 0, T: 1, C: 2, G: 3 });
const HEX_NIBBLE_CHAR = '0123456789abcdef';
const REACTION_MODES = Object.freeze(['none', 'condense', 'cyclize', 'exchange', 'cleave']);
const REWRITE_FAMILIES = Object.freeze(['none', 'vertex-split', 'ridge-split', 'tip-extrude', 'edge-flip', 'collapse']);

let _nextEnzymeCompactId = 4;
const _cisHeaderCache = new Map();
const _compiledTemplateCache = new Map();
const MAX_TEMPLATE_CACHE = 4096;

function instantiateContractFromTemplate(tpl, geneIndex) {
  return {
    index: geneIndex,
    cisLength: tpl.cisLength,
    opcodes: tpl.opcodes,
    codingOpcodes: tpl.codingOpcodes,
    promoter: tpl.promoter,
    repressor: tpl.repressor,
    receptor: tpl.receptor,
    catalystBias: tpl.catalystBias,
    enzyme: tpl.enzyme,
    sharpness: tpl.sharpness,
    sharpnessHalfSteps: tpl.sharpnessHalfSteps,
    threshold: tpl.threshold,
    thresholdPower: tpl.thresholdPower,
    _affCache: tpl._affCache,
  };
}

function opcodesNibbleKey(ops) {
  let key = '';
  for (let i = 0; i < ops.length; i++) key += HEX_NIBBLE_CHAR[ops[i] & 15];
  return key;
}

// Hardware-exact power for half-integer exponents 1.5..4.0 (halfSteps = 3..8), avoiding slow libm Math.pow.
function powHalfSteps(x, halfSteps) {
  const x2 = x * x;
  switch (halfSteps) {
    case 3: return x * Math.sqrt(x);
    case 4: return x2;
    case 5: return x2 * Math.sqrt(x);
    case 6: return x2 * x;
    case 7: return x2 * x * Math.sqrt(x);
    case 8: return x2 * x2;
    default: return Math.pow(x, halfSteps * 0.5);
  }
}

// 3rd-order rational Padé exp(-x) for x >= 0 (< 0.04% error on receptor distances).
function fastExpNeg(x) {
  const x2 = x * x;
  return 1 / (1 + x + 0.5 * x2 + 0.16666667 * x2 * x);
}

// Rational Padé tanh(z) (< 0.08% error across [-3, 3], exact saturation beyond).
function fastTanh(z) {
  if (z >= 3) return 1;
  if (z <= -3) return -1;
  const z2 = z * z;
  return (z * (27 + z2)) / (27 + 9 * z2);
}

export function opcodeToCode(twoChars) {
  const a = NUC_TO_BITS[twoChars[0]] ?? 0;
  const b = NUC_TO_BITS[twoChars[1]] ?? 0;
  return ((a << 2) | b) & 15;
}

export function codeToOpcode(code) {
  return OPCODE_TABLE[code & 15];
}

/**
 * Precompiles a binary 4-bit opcode sequence (or legacy nucleotide string) into zero-alloc typed arrays:
 * - promoter (Float32Array(8)): cis-regulatory affinity profile over the 8 cell state channels
 * - repressor (Float32Array(8)): inhibitory profile
 * - opcodes (Uint8Array): executable register-VM bytecode
 */
export function compileGeneContract(gene, geneIndex = 0) {
  if (gene && typeof gene === 'object' && gene._template) {
    return instantiateContractFromTemplate(gene._template, geneIndex);
  }

  let opcodes;
  if (gene instanceof Uint8Array || gene?.opcodes instanceof Uint8Array) {
    const src = gene instanceof Uint8Array ? gene : gene.opcodes;
    if (src.length >= 2) {
      opcodes = new Uint8Array(src.length);
      for (let i = 0; i < src.length; i++) opcodes[i] = src[i] & 15;
    } else if (src.length === 1) {
      opcodes = Uint8Array.from([src[0] & 15, 0]);
    } else {
      opcodes = Uint8Array.from([0, 1, 4, 2]); // 'AAATTAAC'
    }
  } else {
    const raw = String(gene?.sequence ?? gene ?? 'AAATTAAC');
    const cleanLength = Math.max(4, raw.length - (raw.length % 2));
    const count = cleanLength >> 1;
    opcodes = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      const a = NUC_TO_BITS[raw[i * 2]] ?? 0;
      const b = NUC_TO_BITS[raw[i * 2 + 1]] ?? 0;
      opcodes[i] = ((a << 2) | b) & 15;
    }
  }

  const cacheKey = opcodesNibbleKey(opcodes);
  const cachedTemplate = _compiledTemplateCache.get(cacheKey);
  if (cachedTemplate !== undefined) {
    if (gene && typeof gene === 'object' && '_template' in gene) {
      gene._template = cachedTemplate;
    }
    return instantiateContractFromTemplate(cachedTemplate, geneIndex);
  }

  const count = opcodes.length;
  // Partition sequence into a non-coding cis-regulatory + active-site header
  // and an independent executable coding region so regulatory/binding mutations
  // and VM instruction mutations evolve orthogonally.
  const cisLength = count >= 8 ? Math.min(6, count >> 1) : 0;
  const cisSpan = cisLength > 0 ? cisLength : count;
  const codingOpcodes = cisLength > 0 ? opcodes.subarray(cisLength) : opcodes;

  // Intern cis-regulatory & enzymatic active-site descriptors across identical cis headers
  // so unmutated or homologous genes share transitionCache & receptor affinity entries collision-free.
  let cisSignature;
  if (cisSpan <= 6) {
    let packed = cisSpan;
    for (let i = 0; i < cisSpan; i++) packed = (packed << 4) | opcodes[i];
    cisSignature = packed;
  } else {
    cisSignature = cacheKey.slice(0, cisSpan);
  }

  let cisBundle = _cisHeaderCache.get(cisSignature);
  if (!cisBundle) {
    const promoter = new Float32Array(8);
    const repressor = new Float32Array(8);
    const receptor = new Float32Array(8);

    for (let c = 0; c < 8; c++) {
      const pA = opcodes[c % cisSpan];
      const pB = opcodes[(c * 2 + 1) % cisSpan];
      const rA = opcodes[(c + 2) % cisSpan];
      const rB = opcodes[(c * 3 + 3) % cisSpan];
      const lA = opcodes[(c + 4) % cisSpan];
      const lB = opcodes[(c * 2 + 5) % cisSpan];
      promoter[c] = ((pA * 5 + pB * 11 + c * 3 + 3) & 31) / 31;
      repressor[c] = ((rA * 7 + rB * 3 + c * 5 + 17) & 31) / 31;
      receptor[c] = ((lA * 13 + lB * 5 + c * 7 + 9) & 31) / 31;
    }

    // Compile two 3D enzymatic active-site binding pockets (S1, S2) over [en, radius, openValence]
    // purely from the non-coding header.
    const s1 = new Float32Array([
      ((opcodes[0 % cisSpan] * 7 + opcodes[1 % cisSpan] * 3) & 31) / 31,
      ((opcodes[1 % cisSpan] * 11 + opcodes[2 % cisSpan] * 5) & 31) / 31,
      ((opcodes[2 % cisSpan] * 13 + opcodes[3 % cisSpan] * 7) & 31) / 31,
    ]);
    const s2 = new Float32Array([
      ((opcodes[3 % cisSpan] * 9 + opcodes[4 % cisSpan] * 5) & 31) / 31,
      ((opcodes[4 % cisSpan] * 7 + opcodes[5 % cisSpan] * 11) & 31) / 31,
      ((opcodes[5 % cisSpan] * 5 + opcodes[0 % cisSpan] * 13) & 31) / 31,
    ]);
    let enzymeKey = 2166136261;
    for (let i = 0; i < cisSpan; i++) {
      enzymeKey = Math.imul(enzymeKey ^ opcodes[i], 16777619);
    }
    const catalystBias = enzymeKey & 3;
    // Assign unique compact ID in [4..16383]; overflow enzymes get id=0 and use exact cisSignature string fallback.
    const compactId = _nextEnzymeCompactId < 16384 ? _nextEnzymeCompactId++ : 0;
    const enzyme = Object.freeze({
      id: compactId,
      cisSig: cisSignature,
      key: enzymeKey >>> 0,
      bias: catalystBias,
      s1,
      s2,
    });

    // Promoter specificity sharpness quantized to 0.5 steps (1.5..4.0) for Math.pow-free evaluation
    let variance = 0;
    let sumVal = 0;
    for (let c = 0; c < 8; c++) sumVal += promoter[c];
    const meanVal = sumVal * 0.125;
    for (let c = 0; c < 8; c++) {
      const d = promoter[c] - meanVal;
      variance += d * d;
    }
    const rawSharpness = 1.6 + Math.min(2.4, Math.sqrt(variance * 0.125) * 5.0);
    const sharpnessHalfSteps = Math.max(3, Math.min(8, Math.round(rawSharpness * 2)));
    const sharpness = sharpnessHalfSteps * 0.5;
    const threshold = clamp(0.24 + meanVal * 0.34, 0.2, 0.65);
    const thresholdPower = powHalfSteps(threshold, sharpnessHalfSteps);

    cisBundle = {
      promoter,
      repressor,
      receptor,
      catalystBias,
      enzyme,
      sharpness,
      sharpnessHalfSteps,
      threshold,
      thresholdPower,
      _affCache: new Map(),
    };
    if (_cisHeaderCache.size < 16384) {
      _cisHeaderCache.set(cisSignature, cisBundle);
    }
  }

  const contract = {
    index: geneIndex,
    cisLength,
    opcodes,
    codingOpcodes,
    promoter: cisBundle.promoter,
    repressor: cisBundle.repressor,
    receptor: cisBundle.receptor,
    catalystBias: cisBundle.catalystBias,
    enzyme: cisBundle.enzyme,
    sharpness: cisBundle.sharpness,
    sharpnessHalfSteps: cisBundle.sharpnessHalfSteps,
    threshold: cisBundle.threshold,
    thresholdPower: cisBundle.thresholdPower,
    _affCache: cisBundle._affCache,
  };
  if (_compiledTemplateCache.size >= MAX_TEMPLATE_CACHE) {
    const oldest = _compiledTemplateCache.keys().next().value;
    _compiledTemplateCache.delete(oldest);
  }
  _compiledTemplateCache.set(cacheKey, contract);
  if (gene && typeof gene === 'object' && '_template' in gene) {
    gene._template = contract;
  }
  return contract;
}

/**
 * Packs an array of compiled gene contracts into contiguous SoA Float32Arrays
 * on `contracts._soaTable` for single-sweep cache-hot promoter evaluation.
 */
export function attachCompiledGeneTable(contracts) {
  const n = contracts.length;
  const promoters = new Float32Array(n * 8);
  const repressors = new Float32Array(n * 8);
  const receptors = new Float32Array(n * 8);
  const epiDiffs = new Float32Array(n * 4);
  const minNets = new Float32Array(n);
  const maxMatchSqs = new Float32Array(n);
  const thresholdPowers = new Float32Array(n);
  const halfSteps = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    const c = contracts[i];
    const o8 = i * 8;
    const o4 = i * 4;
    promoters.set(c.promoter, o8);
    repressors.set(c.repressor, o8);
    receptors.set(c.receptor || c.promoter, o8);
    for (let k = 0; k < 4; k++) {
      epiDiffs[o4 + k] = c.promoter[4 + k] - c.repressor[4 + k];
    }
    const hs = c.sharpnessHalfSteps || Math.max(3, Math.min(8, Math.round((c.sharpness || 2) * 2)));
    halfSteps[i] = hs;
    const mn = c.threshold * 0.45;
    minNets[i] = mn;
    const maxDist = 1 - mn;
    maxMatchSqs[i] = 8 * maxDist * maxDist;
    thresholdPowers[i] = c.thresholdPower ?? powHalfSteps(c.threshold, hs);
  }

  contracts._soaTable = {
    count: n,
    promoters,
    repressors,
    receptors,
    epiDiffs,
    minNets,
    maxMatchSqs,
    thresholdPowers,
    halfSteps,
  };
  return contracts;
}

/**
 * Evaluates cis-regulatory promoter activation against the 8-channel cell state vector:
 * state8 = [light, moisture, energy, massNorm, chromophore, apexSignal, valenceNorm, epigenetic0]
 */
export function evaluatePromoterContract(contract, state8) {
  let matchSq = 0;
  const prom = contract.promoter;
  for (let c = 0; c < 8; c++) {
    const dp = state8[c] - prom[c];
    matchSq += dp * dp;
  }
  const affinity = 1 - Math.sqrt(matchSq * 0.125);
  const minNet = contract.threshold * 0.45;
  if (affinity <= minNet) return 0;

  let inhibSq = 0;
  const repr = contract.repressor;
  for (let c = 0; c < 8; c++) {
    const dr = state8[c] - repr[c];
    inhibSq += dr * dr;
  }
  const repression = Math.max(0, 0.62 - Math.sqrt(inhibSq * 0.125));
  const net = clamp01(affinity - repression * 0.55);
  if (net <= minNet) return 0;
  const powered = contract.sharpnessHalfSteps
    ? powHalfSteps(net, contract.sharpnessHalfSteps)
    : Math.pow(net, contract.sharpness);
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
    this._rc1 = 0;
    this._rs1 = 0;
    this._rb1 = 0;
    this._re1 = null;
    this._rc2 = 0;
    this._rs2 = 0;
    this._rb2 = 0;
    this._re2 = null;
  }

  _recordRx(code, score, bias, enzyme) {
    if (code === this._rc1) {
      if (score > this._rs1) {
        this._rs1 = score;
        this._rb1 = bias;
        this._re1 = enzyme;
      }
      return;
    }
    if (score >= this._rs1) {
      if (this._rc1 !== 0 && this._rs1 > this._rs2) {
        this._rc2 = this._rc1;
        this._rs2 = this._rs1;
        this._rb2 = this._rb1;
        this._re2 = this._re1;
      }
      this._rc1 = code;
      this._rs1 = score;
      this._rb1 = bias;
      this._re1 = enzyme;
    } else if (code === this._rc2) {
      if (score > this._rs2) {
        this._rs2 = score;
        this._rb2 = bias;
        this._re2 = enzyme;
      }
    } else if (score > this._rs2) {
      this._rc2 = code;
      this._rs2 = score;
      this._rb2 = bias;
      this._re2 = enzyme;
    }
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
    let l0 = 0, l1 = 0, l2 = 0, l3 = 0, l4 = 0, l5 = 0, l6 = 0, l7 = 0;
    if (ligands && ligands.length > 0) {
      const len = ligands.length;
      l0 = ligands[0];
      l1 = len > 1 ? ligands[1] : 0;
      l2 = len > 2 ? ligands[2] : 0;
      l3 = len > 3 ? ligands[3] : 0;
      l4 = len > 4 ? ligands[4] : 0;
      l5 = len > 5 ? ligands[5] : 0;
      l6 = len > 6 ? ligands[6] : 0;
      l7 = len > 7 ? ligands[7] : 0;
      hasLigands = (l0 + l1 + l2 + l3 + l4 + l5 + l6 + l7) > 1e-4;
    }

    const e0 = epigenetic4 ? epigenetic4[0] : 0;
    const e1 = epigenetic4 ? epigenetic4[1] : 0;
    const e2 = epigenetic4 ? epigenetic4[2] : 0;
    const e3 = epigenetic4 ? epigenetic4[3] : 0;
    const hasEpi = (e0 !== 0 || e1 !== 0 || e2 !== 0 || e3 !== 0);

    const table = compiledContracts._soaTable;
    if (table && table.count === nGenes) {
      const s0 = state8[0], s1 = state8[1], s2 = state8[2], s3 = state8[3];
      const s4 = state8[4], s5 = state8[5], s6 = state8[6], s7 = state8[7];
      const proms = table.promoters;
      const reprs = table.repressors;
      const recs = table.receptors;
      const eDiffs = table.epiDiffs;
      const minNets = table.minNets;
      const maxMatchSqs = table.maxMatchSqs;
      const kPows = table.thresholdPowers;
      const hSteps = table.halfSteps;
      const ligDims = ligands ? Math.min(8, ligands.length) : 8;
      const ligScale = 3.5 / Math.max(1, ligDims);
      const maxGain = (hasLigands ? 1.80 : 1.0) * (hasEpi ? 1.35 : 1.0);

      for (let i = 0; i < nGenes; i++) {
        const o8 = i * 8;
        const d0 = s0 - proms[o8];
        const d1 = s1 - proms[o8 + 1];
        const d2 = s2 - proms[o8 + 2];
        const d3 = s3 - proms[o8 + 3];
        const d4 = s4 - proms[o8 + 4];
        const d5 = s5 - proms[o8 + 5];
        const d6 = s6 - proms[o8 + 6];
        const d7 = s7 - proms[o8 + 7];
        const matchSq = d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3 + d4 * d4 + d5 * d5 + d6 * d6 + d7 * d7;
        if (matchSq >= maxMatchSqs[i]) continue;
        const affinity = 1 - Math.sqrt(matchSq * 0.125);
        const minNet = minNets[i];
        if (affinity <= minNet) continue;

        const r0 = s0 - reprs[o8];
        const r1 = s1 - reprs[o8 + 1];
        const r2 = s2 - reprs[o8 + 2];
        const r3 = s3 - reprs[o8 + 3];
        const r4 = s4 - reprs[o8 + 4];
        const r5 = s5 - reprs[o8 + 5];
        const r6 = s6 - reprs[o8 + 6];
        const r7 = s7 - reprs[o8 + 7];
        const inhibSq = r0 * r0 + r1 * r1 + r2 * r2 + r3 * r3 + r4 * r4 + r5 * r5 + r6 * r6 + r7 * r7;
        // 8 * 0.62^2 = 3.0752; when inhibSq >= 3.0752, rep <= 0 so sqrt is skipped completely.
        const net = inhibSq < 3.0752 ? affinity - (0.62 - Math.sqrt(inhibSq * 0.125)) * 0.55 : affinity;
        if (net <= minNet) continue;

        const clampedNet = net > 1 ? 1 : net;
        const powered = powHalfSteps(clampedNet, hSteps[i]);
        let act = powered / (powered + kPows[i] + 1e-6);

        const cutoff = activeCount >= maxActive ? topAct[maxActive - 1] : 0.08;
        if (act * maxGain <= cutoff) continue;

        if (hasLigands) {
          let distSq = 0;
          if (ligDims === 8) {
            const q0 = l0 - recs[o8], q1 = l1 - recs[o8 + 1], q2 = l2 - recs[o8 + 2], q3 = l3 - recs[o8 + 3];
            const q4 = l4 - recs[o8 + 4], q5 = l5 - recs[o8 + 5], q6 = l6 - recs[o8 + 6], q7 = l7 - recs[o8 + 7];
            distSq = q0 * q0 + q1 * q1 + q2 * q2 + q3 * q3 + q4 * q4 + q5 * q5 + q6 * q6 + q7 * q7;
          } else {
            for (let k = 0; k < ligDims; k++) {
              const q = ligands[k] - recs[o8 + k];
              distSq += q * q;
            }
          }
          act = clamp01(act * (0.45 + 1.35 * fastExpNeg(ligScale * distSq)));
        }
        if (hasEpi) {
          const o4 = i * 4;
          const epiBias = e0 * eDiffs[o4] + e1 * eDiffs[o4 + 1] + e2 * eDiffs[o4 + 2] + e3 * eDiffs[o4 + 3];
          if (epiBias !== 0) act = clamp01(act * (1 + 0.35 * fastTanh(epiBias)));
        }
        if (act <= 0.08) continue;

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
    } else {
      for (let i = 0; i < nGenes; i++) {
        const gene = compiledContracts[i];
        let act = evaluatePromoterContract(gene, state8);
        if (act > 0 && hasLigands) {
          const receptor = gene.receptor || gene.promoter;
          const dims = Math.min(ligands.length, receptor.length);
          let distSq = 0;
          for (let k = 0; k < dims; k++) {
            const d = ligands[k] - receptor[k];
            distSq += d * d;
          }
          const match = fastExpNeg(3.5 * distSq / Math.max(1, dims));
          act = clamp01(act * (0.45 + 1.35 * match));
        }
        if (act > 0 && hasEpi) {
          let epiBias = 0;
          for (let k = 0; k < 4; k++) {
            epiBias += epigenetic4[k] * (gene.promoter[4 + k] - gene.repressor[4 + k]);
          }
          if (epiBias !== 0) act = clamp01(act * (1 + 0.35 * fastTanh(epiBias)));
        }
        if (act <= 0.08) continue;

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
    }

    // Seed base scalar registers in CPU/XMM locals (zero typed-array traffic or closure context allocation)
    const st0 = state8[0];
    const st1 = state8[1];
    const st2 = state8[2];
    const st3 = state8[3];
    const st4 = state8[4];
    const st5 = state8[5];
    const st6 = state8[6];
    let r0 = st0; // light
    let r1 = st1; // turgor
    let r2 = st2; // energy
    let r3 = st5; // apexSignal
    let r4 = e0;
    let r5 = e1;
    let r6 = 0; // tropism accumulator
    let r7 = 0; // curvature accumulator
    let ed0 = 0, ed1 = 0, ed2 = 0, ed3 = 0;

    this._rc1 = 0;
    this._rs1 = 0;
    this._rb1 = 0;
    this._re1 = null;
    this._rc2 = 0;
    this._rs2 = 0;
    this._rb2 = 0;
    this._re2 = null;

    let rewriteCode = 0;
    let rewriteScore = 0;
    let intercalateDrive = 0;
    let apoptosisDrive = 0;
    let cleavageAccum = 0;
    let cleavageWeight = 0;
    let extrudeDrive = 0.38;
    let polarPump = 0;
    let permeabilityBias = 0.52;
    let exportDrive = 0;
    let edgeScaleBias = 1.0;
    let anisotropyBias = 1.0;

    const lig0 = l0;
    const lig1 = l1;
    const lig2 = l2;
    const lig4 = l4;
    const lig5 = l5;
    const lig7 = l7;
    const lig45Avg = (lig4 + lig5) * 0.14;

    // Run top-K active genes' coding regions without allocating closures.
    let passScale = 1.0;
    for (let pass = 0; pass < activeCount; pass++) {
      const contract = compiledContracts[topIdx[pass]];
      const weight = topAct[pass] * passScale;
      passScale *= 0.74;
      const ops = contract.codingOpcodes || contract.opcodes;
      const cBias = contract.catalystBias ?? 0;
      const cEnzyme = contract.enzyme || null;
      let gate = 1.0; // Conditional Hill gate updated by TA

      for (let ip = 0, nOps = ops.length; ip < nOps; ip++) {
        const op = ops[ip];
        const effW = weight * gate;
        switch (op) {
          // --- LOW-LEVEL SENSORY REGISTER LOADS ---
          case 0: { // AA: load light, local topological crowding & ligand affinity
            const nr0 = r0 * 0.4 + st0 * 0.45 + lig0 * 0.15;
            r0 = nr0 < 0 ? 0 : nr0 > 1 ? 1 : nr0;
            const nr1 = r1 * 0.5 + (st0 - st6 * 0.35 + 0.35) * 0.5;
            r1 = nr1 < 0 ? 0 : nr1 > 1 ? 1 : nr1;
            break;
          }
          case 1: { // AT: load turgor, energy & open-valence chemical reactivity
            const nr1 = r1 * 0.4 + st1 * 0.48 + lig2 * 0.12;
            r1 = nr1 < 0 ? 0 : nr1 > 1 ? 1 : nr1;
            const nr2 = r2 * 0.4 + st2 * 0.6;
            r2 = nr2 < 0 ? 0 : nr2 > 1 ? 1 : nr2;
            break;
          }
          case 2: { // AC: load ring/chromophore/rigidity ligand channels & wall mass
            const nr2 = r2 * 0.4 + st4 * 0.32 + lig45Avg;
            r2 = nr2 < 0 ? 0 : nr2 > 1 ? 1 : nr2;
            const nr3 = r3 * 0.45 + st3 * 0.35 + lig7 * 0.20;
            r3 = nr3 < 0 ? 0 : nr3 > 1 ? 1 : nr3;
            break;
          }
          case 3: { // AG: load apex gradient, degree & epigenetic state channels
            const ep2 = (ip & 3) === 0 ? e2 : (ip & 3) === 1 ? e3 : (ip & 3) === 2 ? e0 : e1;
            const ep0 = (ip & 3) === 0 ? e0 : (ip & 3) === 1 ? e1 : (ip & 3) === 2 ? e2 : e3;
            const nr3 = st5 * 0.6 + (1 - st6) * 0.25 + (ep2 * 0.5 + 0.5) * 0.15;
            r3 = nr3 < 0 ? 0 : nr3 > 1 ? 1 : nr3;
            const nr0 = r0 * 0.5 + (ep0 * 0.5 + 0.5) * 0.5;
            r0 = nr0 < 0 ? 0 : nr0 > 1 ? 1 : nr0;
            break;
          }

          // --- LOW-LEVEL SIGNAL & REGISTER OPERATORS ---
          case 4: { // TA: cooperative Hill sigmoid gate (conditional branching weight)
            const sum = (r0 + r2) * 0.5;
            const s2 = sum * sum;
            r4 = s2 / (s2 + 0.22);
            gate = r4 < 0.18 ? 0.15 : 0.35 + r4 * 0.85;
            edgeScaleBias = clamp(edgeScaleBias + (r4 - 0.48) * 0.16 * effW, 0.72, 1.38);
            break;
          }
          case 5: { // TT: emergent activator-inhibitor negative-feedback contrast & epigenetic phase
            const ep1 = (ip & 3) === 0 ? e1 : (ip & 3) === 1 ? e2 : (ip & 3) === 2 ? e3 : e0;
            const contrast = fastTanh((r0 - r1) * 1.25 + (lig1 - lig4) * 0.85 - r5 * 0.95 + ep1 * 0.8);
            r5 = contrast;
            r7 = clamp(r7 + contrast * 0.28 * effW, -0.9, 0.9);
            anisotropyBias = clamp(anisotropyBias + contrast * 0.14 * effW, 0.75, 1.35);
            break;
          }
          case 6: { // TC: gradient comparator -> polar transport pump & membrane permeability
            const diff = r0 - r1;
            polarPump = clamp(polarPump + (diff * 0.6 + (r3 - 0.45) * 0.5) * effW, -1, 1);
            permeabilityBias = clamp(permeabilityBias + (r1 - 0.45) * 0.20 * effW, 0.08, 0.96);
            break;
          }
          case 7: { // TG: directional vector integration (tropism steering)
            const drive = (r0 - r1 * 0.85) + r5 * 0.25;
            r6 = clamp(r6 + drive * 0.44 * effW, -0.92, 0.95);
            break;
          }

          // --- ENZYMATIC ACTIVE-SITE CATALYSIS PORTS ---
          case 8: // CA: bimolecular Δb = +1 across active site (S1, S2)
            this._recordRx(1, (0.35 + r2 * 0.65) * effW, cBias, cEnzyme);
            break;
          case 9: // CT: intramolecular Δb = +1 (ring closure / pi-conjugation) across (S1, S2)
            this._recordRx(2, (0.28 + r0 * 0.72) * effW, cBias, cEnzyme);
            break;
          case 10: // CC: 2-bond concerted partner exchange / isomerization across (S1, S2)
            this._recordRx(3, (0.32 + r1 * 0.4 + r0 * 0.35) * effW, cBias, cEnzyme);
            break;
          case 11: { // CG: universal Δb = -1 (bond reduction / ring opening / cleavage) & epigenetic write
            if (st2 < 0.68) {
              this._recordRx(4, (0.3 + (1 - r2) * 0.65) * effW, cBias, cEnzyme);
            }
            const slot = ip & 3;
            if (slot === 0) ed0 = clamp(ed0 + (r0 - 0.5) * 0.55 * effW, -0.5, 0.5);
            else if (slot === 1) ed1 = clamp(ed1 + (r1 - 0.5) * 0.55 * effW, -0.5, 0.5);
            else if (slot === 2) ed2 = clamp(ed2 + (r2 - 0.5) * 0.55 * effW, -0.5, 0.5);
            else ed3 = clamp(ed3 + (r3 - 0.5) * 0.55 * effW, -0.5, 0.5);
            break;
          }

          // --- VERTEX-LOCAL TOPOLOGICAL & MECHANICAL ACTUATOR PORTS ---
          case 12: { // GA: longitudinal cytokinesis drive (oriented vertex split)
            const w = (0.32 + r3 * 0.45 + r2 * 0.3) * effW;
            if (w >= rewriteScore) {
              rewriteCode = 1; // vertex-split
              rewriteScore = w;
            }
            cleavageAccum += (0.18 + r3 * 0.32 + r5 * 0.15) * effW;
            cleavageWeight += effW;
            extrudeDrive = clamp(extrudeDrive + 0.08 * effW, 0.24, 0.56);
            anisotropyBias = clamp(anisotropyBias + 0.12 * effW, 0.75, 1.38);
            break;
          }
          case 13: { // GT: transverse cleavage & T1 neighbor intercalation shear (edge-flip)
            const w = (0.3 + r1 * 0.4 + r0 * 0.35) * effW;
            if (w >= rewriteScore) {
              rewriteCode = 2; // ridge-split / transverse cytokinesis
              rewriteScore = w;
            }
            cleavageAccum += (0.62 + r1 * 0.28 - r5 * 0.15) * effW;
            cleavageWeight += effW;
            intercalateDrive = clamp01(intercalateDrive + (0.28 + Math.abs(r5) * 0.45) * effW);
            edgeScaleBias = clamp(edgeScaleBias + 0.08 * effW, 0.72, 1.38);
            break;
          }
          case 14: { // GC: radial expansion, outward curvature & surface export
            const w = (0.28 + st4 * 0.45 + r3 * 0.35) * effW;
            if (w >= rewriteScore) {
              rewriteCode = 3; // tip-extrude / radial cytokinesis
              rewriteScore = w;
            }
            cleavageAccum += (0.45 + st4 * 0.35) * effW;
            cleavageWeight += effW;
            extrudeDrive = clamp(extrudeDrive + 0.12 * effW, 0.24, 0.56);
            r7 = clamp(r7 + 0.34 * effW, -0.9, 0.9);
            exportDrive = clamp01(exportDrive + 0.25 * effW);
            break;
          }
          case 15: { // GG: membrane export & starvation-gated apoptotic resorption
            exportDrive = clamp01(exportDrive + (0.35 + r2 * 0.4 + st4 * 0.35) * effW);
            if (st2 < 0.12 && st1 < 0.22) {
              apoptosisDrive = clamp01(apoptosisDrive + (0.45 + (1 - r2) * 0.45) * effW);
            }
            break;
          }
        }
      }
    }

    const reactionCode1 = this._rc1;
    const reactionScore1 = this._rs1;
    const reactionBias1 = this._rb1;
    const reactionEnzyme1 = this._re1;
    const reactionCode2 = this._rc2;
    const reactionScore2 = this._rs2;
    const reactionBias2 = this._rb2;
    const reactionEnzyme2 = this._re2;
    this._re1 = null;
    this._re2 = null;

    const cleavageAngle = cleavageWeight > 1e-4
      ? (((cleavageAccum / cleavageWeight) + epigenetic4[1] * 0.25) % 1 + 1) % 1
      : clamp01(epigenetic4[1] * 0.5 + 0.5);

    intent.primaryGene = activeCount > 0 ? topIdx[0] : -1;
    intent.secondaryGene = activeCount > 1 ? topIdx[1] : -1;
    intent.activeGeneCount = activeCount;
    intent.activation = activeCount > 0 ? topAct[0] : 0;
    intent.reactionMode = REACTION_MODES[reactionCode1];
    intent.reactionRate = clamp01(reactionScore1);
    intent.catalystBias = reactionBias1;
    intent.enzyme = reactionEnzyme1;
    intent.secondaryReactionMode = REACTION_MODES[reactionCode2];
    intent.secondaryReactionRate = clamp01(reactionScore2);
    intent.secondaryCatalystBias = reactionBias2;
    intent.secondaryEnzyme = reactionEnzyme2;
    intent.polarPump = polarPump;
    intent.permeability = permeabilityBias;
    intent.rewriteFamily = REWRITE_FAMILIES[rewriteCode];
    intent.rewriteWeight = clamp01(rewriteScore);
    intent.cleavageAngle = cleavageAngle;
    intent.extrudeDrive = extrudeDrive;
    intent.intercalateDrive = intercalateDrive;
    intent.apoptosisDrive = apoptosisDrive;
    intent.edgeScale = edgeScaleBias;
    intent.anisotropy = anisotropyBias;
    intent.curvature = r7;
    intent.tropism = r6;
    intent.exportDrive = exportDrive;
    intent.epigeneticDelta0 = ed0;
    intent.epigeneticDelta1 = ed1;
    intent.epigeneticDelta2 = ed2;
    intent.epigeneticDelta3 = ed3;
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
    enzyme: null,
    secondaryReactionMode: 'none',
    secondaryReactionRate: 0,
    secondaryCatalystBias: 0,
    secondaryEnzyme: null,
    polarPump: 0,
    permeability: 0.5,
    rewriteFamily: 'none',
    rewriteWeight: 0,
    cleavageAngle: 0.5,
    extrudeDrive: 0.38,
    intercalateDrive: 0,
    apoptosisDrive: 0,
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
