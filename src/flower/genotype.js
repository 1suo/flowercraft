import { config } from '../config.js';
import { clamp, DeterministicRng } from './determinism.js';
import { codeToOpcode, compileGeneContract, OPCODE_TABLE, opcodeToCode } from './genevm.js';

export { compileGeneContract };

const MAGIC_HG01 = 'hg01';
const MAGIC_FC01 = 'fc01';
const NUC_TO_BITS = { A: '00', T: '01', C: '10', G: '11' };
const BITS_TO_NUC = { '00': 'A', '01': 'T', '10': 'C', '11': 'G' };

const STRIDE_SCALE = Object.freeze({
  refine: 0.45,
  fine: 0.45,
  explore: 1.0,
  medium: 1.0,
  wild: 2.15,
  bold: 2.15,
});

const MORPH_OPCODES = new Set(['GA', 'GT', 'GC', 'TA', 'TT', 'TG']);
const PIGMENT_OPCODES = new Set(['CA', 'CT', 'CC', 'AC', 'GG']);

function encodeNucleotidesToHex(sequence) {
  let bits = '';
  for (let i = 0; i < sequence.length; i++) {
    bits += NUC_TO_BITS[sequence[i]] || '00';
  }
  const padded = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  if (!padded.length) return '00';
  return BigInt(`0b${padded}`).toString(16).padStart(padded.length / 4, '0');
}

function decodeHexToNucleotides(hex, nucleotideLength) {
  const bitLen = Math.ceil((nucleotideLength * 2) / 8) * 8;
  const bits = BigInt(`0x${hex || '0'}`).toString(2).padStart(bitLen, '0');
  let out = '';
  for (let i = 0; i < nucleotideLength; i++) {
    out += BITS_TO_NUC[bits.slice(i * 2, i * 2 + 2)] || 'A';
  }
  return out;
}

function asRng(rngOrSeed) {
  if (rngOrSeed instanceof DeterministicRng) return rngOrSeed;
  if (rngOrSeed && typeof rngOrSeed.next === 'function') {
    const wrapped = new DeterministicRng(1);
    wrapped.next = () => rngOrSeed.next();
    return wrapped;
  }
  if (typeof rngOrSeed === 'function') {
    const wrapped = new DeterministicRng(1);
    wrapped.next = rngOrSeed;
    return wrapped;
  }
  if (rngOrSeed !== undefined && rngOrSeed !== null) return new DeterministicRng(rngOrSeed);
  return new DeterministicRng(Math.floor(Math.random() * 0xffffffff));
}

/**
 * Builds an expressive gene sequence biased toward a botanical developmental motif
 * while staying pure 2-letter GeneVM bytecode.
 */
function buildArchetypeGene(rng, archetype, geneIdx, opcodeLen) {
  const ops = [];
  const sensePool = ['AA', 'AT', 'AC', 'AG'];
  const computePool = ['TA', 'TT', 'TC', 'TG'];
  const metabPool = ['CA', 'CT', 'CC', 'CG'];

  // Regulatory & sensing header
  ops.push(sensePool[geneIdx % 4]);
  ops.push(rng.pick(sensePool));

  for (let i = 2; i < opcodeLen - 3; i++) {
    const roll = rng.next();
    if (archetype === 'hanging-vine') {
      // Moisture-heavy downward weeping cascade + lateral tendrils + tip blooms
      if (roll < 0.28) ops.push('AT');
      else if (roll < 0.52) ops.push('TG');
      else if (roll < 0.74) ops.push(rng.pick(['CC', 'CT', 'CA']));
      else ops.push(rng.pick(['GA', 'GA', 'GC']));
    } else if (archetype === 'star-lotus') {
      // Radial star-corolla blossoms + broad aquatic pads + anthocyanin cyclization
      if (roll < 0.26) ops.push(rng.pick(['AA', 'AC']));
      else if (roll < 0.52) ops.push(rng.pick(['TT', 'TA']));
      else if (roll < 0.76) ops.push(rng.pick(['CT', 'CC']));
      else ops.push(rng.pick(['GC', 'GC', 'GT', 'GG']));
    } else if (archetype === 'arch-palm') {
      // Sun-seeking upright trunk + broad overarching fronds
      if (roll < 0.28) ops.push('AA');
      else if (roll < 0.52) ops.push(rng.pick(['TG', 'TA']));
      else if (roll < 0.75) ops.push(rng.pick(['CC', 'CA']));
      else ops.push(rng.pick(['GA', 'GT', 'GT']));
    } else if (archetype === 'lapis-fern') {
      // Golden-angle spiral fronds + Cu/P chelation luminescence
      if (roll < 0.25) ops.push(rng.pick(['AT', 'AG']));
      else if (roll < 0.52) ops.push(rng.pick(['TT', 'TC']));
      else if (roll < 0.78) ops.push(rng.pick(['CC', 'CG', 'CT']));
      else ops.push(rng.pick(['GT', 'GA', 'GC']));
    } else {
      // Balanced Babylonian flora
      if (roll < 0.25) ops.push(rng.pick(sensePool));
      else if (roll < 0.50) ops.push(rng.pick(computePool));
      else if (roll < 0.75) ops.push(rng.pick(metabPool));
      else ops.push(rng.pick(['GA', 'GT', 'GC', 'GG']));
    }
  }

  // Ensure terminal metabolic + morphogenetic/reproductive effectors exist across genome
  if (geneIdx % 4 === 0) ops.push('CC', 'GA', 'TA');
  else if (geneIdx % 4 === 1) ops.push('CT', 'GT', 'TT');
  else if (geneIdx % 4 === 2) ops.push('CT', 'GC', 'GG');
  else ops.push('CA', 'CG', rng.pick(['GA', 'GC', 'GG']));

  return ops.slice(0, opcodeLen).join('');
}

export class Gene {
  constructor(sequence) {
    const clean = String(sequence || 'AAATACAGGTTT').toUpperCase().replace(/[^ATCG]/g, 'A');
    this.sequence = clean.length % 2 === 0 ? clean : `${clean}A`;
  }

  clone() {
    return new Gene(this.sequence);
  }
}

export class Genotype {
  constructor(genes = null, { seed = null, archetype = 'balanced', geneCount, geneOpcodes } = {}) {
    if (Array.isArray(genes) && genes.length > 0) {
      this.genes = genes.map((g) => (g instanceof Gene ? g.clone() : new Gene(g?.sequence ?? g)));
    } else {
      const rng = asRng(seed);
      const count = clamp(
        Number(geneCount) || config.genotype.defaults.geneCount,
        config.genotype.bounds.minGenes,
        config.genotype.bounds.maxGenes,
      );
      const opLen = clamp(
        Number(geneOpcodes) || config.genotype.defaults.geneOpcodes,
        config.genotype.bounds.minOpcodes,
        config.genotype.bounds.maxOpcodes,
      );
      this.genes = Array.from(
        { length: count },
        (_, idx) => new Gene(buildArchetypeGene(rng, archetype, idx, opLen)),
      );
    }
    this._compiled = null;
  }

  static createArchetype(archetype = 'balanced', seed = 1) {
    return new Genotype(null, { seed, archetype });
  }

  getCompiledContracts() {
    if (!this._compiled) {
      this._compiled = this.genes.map((gene, idx) => compileGeneContract(gene, idx));
    }
    return this._compiled;
  }

  getLinearLength() {
    let total = 0;
    for (const g of this.genes) total += g.sequence.length >> 1;
    return total;
  }

  clone() {
    return new Genotype(this.genes.map((g) => g.clone()));
  }

  /**
   * Self-describing canonical `hg01` hex encoding:
   * `hg01` + 2-hex geneCount + per-gene (2-hex opcodeCount + packed 2-bit nucleotide hex).
   */
  toHexString() {
    const parts = [MAGIC_HG01, this.genes.length.toString(16).padStart(2, '0')];
    for (const gene of this.genes) {
      const opcodeCount = clamp(gene.sequence.length >> 1, 1, 255);
      const trimmed = gene.sequence.slice(0, opcodeCount * 2);
      parts.push(opcodeCount.toString(16).padStart(2, '0'));
      parts.push(encodeNucleotidesToHex(trimmed));
    }
    return parts.join('').toLowerCase();
  }

  /**
   * Decodes `hg01` canonical genotypes (and gracefully imports legacy `fc01` payloads by projecting
   * a bounded slice so old stored records never crash).
   */
  static fromHexString(rawHex) {
    const hex = String(rawHex || '').trim().toLowerCase();
    if (hex.startsWith(MAGIC_HG01)) {
      let cursor = 4;
      const geneCount = Number.parseInt(hex.slice(cursor, cursor + 2), 16);
      cursor += 2;
      if (!Number.isFinite(geneCount) || geneCount < 1 || geneCount > 128) {
        throw new Error('Invalid hg01 genotype gene count.');
      }
      const genes = [];
      for (let i = 0; i < geneCount; i++) {
        const opcodeCount = Number.parseInt(hex.slice(cursor, cursor + 2), 16);
        cursor += 2;
        if (!Number.isFinite(opcodeCount) || opcodeCount < 1 || opcodeCount > 128) {
          throw new Error(`Invalid hg01 opcode length at gene ${i}.`);
        }
        const nucLen = opcodeCount * 2;
        const hexChars = Math.ceil((nucLen * 2) / 8) * 2;
        const chunk = hex.slice(cursor, cursor + hexChars);
        if (chunk.length !== hexChars) {
          throw new Error(`Truncated hg01 payload at gene ${i}.`);
        }
        cursor += hexChars;
        genes.push(new Gene(decodeHexToNucleotides(chunk, nucLen)));
      }
      if (cursor !== hex.length) {
        throw new Error('Trailing bytes in hg01 genotype payload.');
      }
      return new Genotype(genes);
    }

    if (hex.startsWith(MAGIC_FC01)) {
      let cursor = 4;
      const geneCount = Number.parseInt(hex.slice(cursor, cursor + 4), 16);
      cursor += 4;
      if (!Number.isFinite(geneCount) || geneCount < 1 || geneCount > 256) {
        throw new Error('Invalid legacy fc01 gene count.');
      }
      const imported = [];
      const maxGenes = config.genotype.bounds.maxGenes;
      const maxNucs = config.genotype.bounds.maxOpcodes * 2;
      for (let i = 0; i < geneCount; i++) {
        const nucLen = Number.parseInt(hex.slice(cursor, cursor + 4), 16);
        cursor += 4;
        if (!Number.isFinite(nucLen) || nucLen < 2 || nucLen % 2 !== 0) {
          throw new Error('Invalid legacy fc01 gene length.');
        }
        const hexChars = Math.ceil((nucLen * 2) / 8) * 2;
        const chunk = hex.slice(cursor, cursor + hexChars);
        cursor += hexChars;
        if (imported.length < maxGenes) {
          const decoded = decodeHexToNucleotides(chunk, nucLen);
          imported.push(new Gene(decoded.slice(0, maxNucs)));
        }
      }
      return new Genotype(imported);
    }

    throw new Error('Unsupported genotype format: expected canonical hg01 payload.');
  }

  /**
   * Applies stride-scaled point mutations, cis-promoter drift, and occasional gene duplication
   * while respecting optional morphology or pigment locks.
   */
  mutate({
    stride = 'explore',
    geneRate = 0.28,
    opcodeRate = 0.14,
    lockShape = false,
    lockColor = false,
    rng = null,
  } = {}) {
    const rand = asRng(rng);
    const scale = STRIDE_SCALE[stride] || 1.0;
    const effGeneRate = clamp(geneRate * scale, 0.05, 0.92);
    const effOpRate = clamp(opcodeRate * scale, 0.03, 0.55);

    const allowedReplacements = OPCODE_TABLE.filter((op) => {
      if (lockShape && MORPH_OPCODES.has(op)) return false;
      if (lockColor && PIGMENT_OPCODES.has(op)) return false;
      return true;
    });
    const pool = allowedReplacements.length ? allowedReplacements : OPCODE_TABLE;

    const nextGenes = this.genes.map((gene) => {
      if (!rand.chance(effGeneRate)) return gene.clone();
      const opCount = gene.sequence.length >> 1;
      const mutatedOps = [];
      for (let i = 0; i < opCount; i++) {
        const current = gene.sequence.slice(i * 2, i * 2 + 2);
        const locked = (lockShape && MORPH_OPCODES.has(current))
          || (lockColor && PIGMENT_OPCODES.has(current));
        if (!locked && rand.chance(effOpRate)) {
          // Half the time do a nearby 1-nucleotide transition, half a full opcode jump
          if (rand.chance(0.55)) {
            const code = opcodeToCode(current) ^ (1 << rand.int(0, 3));
            const candidate = codeToOpcode(code);
            const candLocked = (lockShape && MORPH_OPCODES.has(candidate))
              || (lockColor && PIGMENT_OPCODES.has(candidate));
            mutatedOps.push(candLocked ? current : candidate);
          } else {
            mutatedOps.push(rand.pick(pool));
          }
        } else {
          mutatedOps.push(current);
        }
      }
      return new Gene(mutatedOps.join(''));
    });

    // Copy-number changes would bypass the mutation locks.
    if (lockShape || lockColor) return new Genotype(nextGenes);

    // Structural genome evolution on wild/explore strides: duplicate & diverge a regulatory gene
    if (scale >= 1.0 && rand.chance(0.18 * scale) && nextGenes.length < config.genotype.bounds.maxGenes) {
      const donor = rand.pick(nextGenes).clone();
      nextGenes.push(donor);
    } else if (scale >= 1.0 && rand.chance(0.12 * scale) && nextGenes.length > config.genotype.bounds.minGenes) {
      nextGenes.splice(rand.int(0, nextGenes.length - 1), 1);
    }

    return new Genotype(nextGenes);
  }

  /**
   * Homologous promoter-aligned 2-parent crossover:
   * Pairs genes with similar cis-regulatory promoters and recombines intragenic sequences
   * while preserving unique tail regulators from the primary parent.
   */
  static crossover(parentA, parentB, rng = null) {
    const rand = asRng(rng);
    const contractsA = parentA.getCompiledContracts();
    const contractsB = parentB.getCompiledContracts();
    const usedB = new Uint8Array(contractsB.length);
    const childGenes = [];

    for (let i = 0; i < contractsA.length; i++) {
      const cA = contractsA[i];
      let bestJ = -1;
      let bestDist = Infinity;
      for (let j = 0; j < contractsB.length; j++) {
        if (usedB[j]) continue;
        let dist = 0;
        for (let k = 0; k < 8; k++) {
          const d = cA.promoter[k] - contractsB[j].promoter[k];
          dist += d * d;
        }
        if (dist < bestDist) {
          bestDist = dist;
          bestJ = j;
        }
      }

      const seqA = parentA.genes[i].sequence;
      if (bestJ >= 0 && bestDist < 1.2) {
        usedB[bestJ] = 1;
        const seqB = parentB.genes[bestJ].sequence;
        if (rand.chance(0.45)) {
          // Intragenic single-point crossover on opcode boundary
          const opsA = seqA.length >> 1;
          const opsB = seqB.length >> 1;
          const split = rand.int(1, Math.max(1, Math.min(opsA, opsB) - 1));
          const merged = seqA.slice(0, split * 2) + seqB.slice(split * 2);
          const maxNucs = config.genotype.bounds.maxOpcodes * 2;
          childGenes.push(new Gene(merged.slice(0, maxNucs)));
        } else {
          childGenes.push(new Gene(rand.chance(0.5) ? seqA : seqB));
        }
      } else {
        childGenes.push(new Gene(seqA));
      }
    }

    return new Genotype(childGenes);
  }
}

export function isCanonicalGenotypeHex(value) {
  if (typeof value !== 'string' || !value.startsWith(MAGIC_HG01)) return false;
  try {
    const decoded = Genotype.fromHexString(value);
    return decoded.toHexString() === value;
  } catch {
    return false;
  }
}
