import { config } from '../config.js';
import { clamp, DeterministicRng } from './determinism.js';
import { attachCompiledGeneTable, compileGeneContract, OPCODE_TABLE } from './genevm.js';

export { compileGeneContract };

const MAGIC_HG01 = 'hg01';
const MAGIC_FC01 = 'fc01';

// 2-bit base table (00=A, 01=T, 10=C, 11=G) & ASCII hex lookup tables.
const CHAR_TO_BASE = (() => {
  const lut = new Uint8Array(128);
  lut[84] = 1; lut[116] = 1; // T / t -> 01
  lut[67] = 2; lut[99] = 2;  // C / c -> 10
  lut[71] = 3; lut[103] = 3; // G / g -> 11
  return lut;
})();

const HEX_NIBBLE_LUT = (() => {
  const lut = new Int8Array(128).fill(-1);
  for (let i = 0; i <= 9; i++) lut[48 + i] = i;
  for (let i = 0; i < 6; i++) {
    lut[97 + i] = 10 + i;
    lut[65 + i] = 10 + i;
  }
  return lut;
})();

const BYTE_TO_HEX = Array.from({ length: 256 }, (_, b) => b.toString(16).padStart(2, '0'));

function sequenceToOpcodes(sequence) {
  const str = String(sequence || 'AAATACAGGTTT');
  const len = str.length;
  if (len === 0) return DEFAULT_OPS_FALLBACK.slice();
  const opCount = (len + 1) >> 1;
  const ops = new Uint8Array(opCount);
  for (let i = 0; i < opCount; i++) {
    const c0 = str.charCodeAt(i * 2);
    const b0 = c0 < 128 ? CHAR_TO_BASE[c0] : 0;
    const idx1 = i * 2 + 1;
    const c1 = idx1 < len ? str.charCodeAt(idx1) : 65;
    const b1 = c1 < 128 ? CHAR_TO_BASE[c1] : 0;
    ops[i] = (b0 << 2) | b1;
  }
  return ops;
}

const DEFAULT_OPS_FALLBACK = (() => {
  const s = 'AAATACAGGTTT';
  const out = new Uint8Array(6);
  for (let i = 0; i < 6; i++) {
    out[i] = (CHAR_TO_BASE[s.charCodeAt(i * 2)] << 2) | CHAR_TO_BASE[s.charCodeAt(i * 2 + 1)];
  }
  return out;
})();

function opcodesToSequence(opcodes) {
  let out = '';
  for (let i = 0; i < opcodes.length; i++) {
    out += OPCODE_TABLE[opcodes[i] & 15];
  }
  return out;
}

function encodeOpcodesToHex(opcodes, opcodeCount) {
  if (opcodeCount <= 0) return '00';
  let out = '';
  let i = 0;
  for (; i + 1 < opcodeCount; i += 2) {
    out += BYTE_TO_HEX[((opcodes[i] & 15) << 4) | (opcodes[i + 1] & 15)];
  }
  if (i < opcodeCount) {
    out += BYTE_TO_HEX[(opcodes[i] & 15) << 4];
  }
  return out;
}

function decodeHexToOpcodes(hex, start, hexChars, keepOpcodes) {
  const ops = new Uint8Array(keepOpcodes);
  for (let k = 0; k < hexChars; k++) {
    const code = hex.charCodeAt(start + k);
    const nib = code < 128 ? HEX_NIBBLE_LUT[code] : -1;
    if (nib < 0) {
      throw new SyntaxError('Invalid hexadecimal character in genotype payload.');
    }
    if (k < keepOpcodes) ops[k] = nib;
  }
  return ops;
}

const STRIDE_SCALE = Object.freeze({
  refine: 0.45,
  fine: 0.45,
  explore: 1.0,
  medium: 1.0,
  wild: 2.15,
  bold: 2.15,
});

// 16-bit opcode category masks:
// MORPH_OPCODES:   TA(4), TT(5), TG(7), GA(12), GT(13), GC(14)
// PIGMENT_OPCODES: AC(2), CA(8), CT(9), CC(10), GG(15)
const MORPH_MASK = (1 << 4) | (1 << 5) | (1 << 7) | (1 << 12) | (1 << 13) | (1 << 14);
const PIGMENT_MASK = (1 << 2) | (1 << 8) | (1 << 9) | (1 << 10) | (1 << 15);

function buildOpcodePool(lockMask) {
  const allowed = [];
  for (let op = 0; op < 16; op++) {
    if (((lockMask >>> op) & 1) === 0) allowed.push(op);
  }
  return Uint8Array.from(allowed.length ? allowed : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
}

const POOL_BY_LOCK = [
  buildOpcodePool(0),
  buildOpcodePool(MORPH_MASK),
  buildOpcodePool(PIGMENT_MASK),
  buildOpcodePool(MORPH_MASK | PIGMENT_MASK),
];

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

export class Gene {
  constructor(source, _direct = false) {
    if (_direct && source instanceof Uint8Array) {
      this.opcodes = source;
    } else if (source instanceof Uint8Array) {
      if (source.length === 0) {
        this.opcodes = DEFAULT_OPS_FALLBACK.slice();
      } else {
        const copy = new Uint8Array(source.length);
        for (let i = 0; i < source.length; i++) copy[i] = source[i] & 15;
        this.opcodes = copy;
      }
    } else {
      this.opcodes = sequenceToOpcodes(source);
    }
    this._sequence = null;
    this._template = null;
  }

  static fromOpcodes(opcodes) {
    return new Gene(opcodes, true);
  }

  get sequence() {
    if (this._sequence === null) {
      this._sequence = opcodesToSequence(this.opcodes);
    }
    return this._sequence;
  }

  set sequence(val) {
    this.opcodes = sequenceToOpcodes(val);
    this._sequence = null;
    this._template = null;
  }

  clone() {
    const copy = new Gene(this.opcodes.slice(), true);
    copy._template = this._template;
    copy._sequence = this._sequence;
    return copy;
  }
}

export class Genotype {
  constructor(genes = null, { seed = null, archetype = null, geneCount, geneOpcodes } = {}) {
    if (Array.isArray(genes) && genes.length > 0) {
      this.genes = genes.map((g) => {
        if (g instanceof Gene) return g.clone();
        if (g instanceof Uint8Array) return new Gene(g);
        if (g?.opcodes instanceof Uint8Array) return new Gene(g.opcodes);
        return new Gene(g?.sequence ?? g);
      });
    } else {
      // Legacy archetype names are deterministic seed namespaces only.
      const rng = asRng(archetype ? `${archetype}:${seed}` : seed);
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
      this.genes = new Array(count);
      for (let g = 0; g < count; g++) {
        const ops = new Uint8Array(opLen);
        for (let k = 0; k < opLen; k++) {
          ops[k] = Math.floor(rng.next() * 16);
        }
        this.genes[g] = Gene.fromOpcodes(ops);
      }
    }
    this._compiled = null;
  }

  static createArchetype(archetype = 'balanced', seed = 1) {
    return new Genotype(null, { seed, archetype });
  }

  getCompiledContracts() {
    if (!this._compiled) {
      this._compiled = attachCompiledGeneTable(
        this.genes.map((gene, idx) => compileGeneContract(gene, idx)),
      );
    }
    return this._compiled;
  }

  getLinearLength() {
    let total = 0;
    for (let i = 0; i < this.genes.length; i++) total += this.genes[i].opcodes.length;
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
    let out = MAGIC_HG01 + BYTE_TO_HEX[this.genes.length & 0xff];
    for (let i = 0; i < this.genes.length; i++) {
      const ops = this.genes[i].opcodes;
      const opcodeCount = clamp(ops.length, 1, 255);
      out += BYTE_TO_HEX[opcodeCount] + encodeOpcodesToHex(ops, opcodeCount);
    }
    return out;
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
      const genes = new Array(geneCount);
      for (let i = 0; i < geneCount; i++) {
        const opcodeCount = Number.parseInt(hex.slice(cursor, cursor + 2), 16);
        cursor += 2;
        if (!Number.isFinite(opcodeCount) || opcodeCount < 1 || opcodeCount > 128) {
          throw new Error(`Invalid hg01 opcode length at gene ${i}.`);
        }
        const hexChars = opcodeCount + (opcodeCount & 1);
        if (cursor + hexChars > hex.length) {
          throw new Error(`Truncated hg01 payload at gene ${i}.`);
        }
        const ops = decodeHexToOpcodes(hex, cursor, hexChars, opcodeCount);
        cursor += hexChars;
        genes[i] = Gene.fromOpcodes(ops);
      }
      if (cursor !== hex.length) {
        throw new Error('Trailing bytes in hg01 genotype payload.');
      }
      const gt = Object.create(Genotype.prototype);
      gt.genes = genes;
      gt._compiled = null;
      return gt;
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
      const maxOpcodes = config.genotype.bounds.maxOpcodes;
      for (let i = 0; i < geneCount; i++) {
        const nucLen = Number.parseInt(hex.slice(cursor, cursor + 4), 16);
        cursor += 4;
        if (!Number.isFinite(nucLen) || nucLen < 2 || nucLen % 2 !== 0) {
          throw new Error('Invalid legacy fc01 gene length.');
        }
        const opcodeCount = nucLen >> 1;
        const hexChars = opcodeCount + (opcodeCount & 1);
        if (cursor + hexChars > hex.length) {
          throw new Error('Truncated legacy fc01 gene payload.');
        }
        if (imported.length < maxGenes) {
          const ops = decodeHexToOpcodes(hex, cursor, hexChars, Math.min(opcodeCount, maxOpcodes));
          imported.push(Gene.fromOpcodes(ops));
        }
        cursor += hexChars;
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

    const lockIdx = (lockShape ? 1 : 0) | (lockColor ? 2 : 0);
    const lockMask = (lockShape ? MORPH_MASK : 0) | (lockColor ? PIGMENT_MASK : 0);
    const pool = POOL_BY_LOCK[lockIdx];
    const poolLen = pool.length;

    const nextGenes = new Array(this.genes.length);
    for (let g = 0; g < this.genes.length; g++) {
      const gene = this.genes[g];
      if (!rand.chance(effGeneRate)) {
        nextGenes[g] = gene.clone();
        continue;
      }
      const src = gene.opcodes;
      const opCount = src.length;
      const dst = new Uint8Array(opCount);
      for (let i = 0; i < opCount; i++) {
        const current = src[i];
        const locked = ((lockMask >>> current) & 1) !== 0;
        if (!locked && rand.chance(effOpRate)) {
          // Half the time do a nearby 1-bit (1-nucleotide) transition, half a full opcode jump
          if (rand.chance(0.55)) {
            const candidate = (current ^ (1 << rand.int(0, 3))) & 15;
            dst[i] = ((lockMask >>> candidate) & 1) !== 0 ? current : candidate;
          } else {
            dst[i] = pool[Math.floor(rand.next() * poolLen)];
          }
        } else {
          dst[i] = current;
        }
      }
      nextGenes[g] = Gene.fromOpcodes(dst);
    }

    const gt = Object.create(Genotype.prototype);
    gt._compiled = null;

    // Copy-number changes would bypass the mutation locks.
    if (lockShape || lockColor) {
      gt.genes = nextGenes;
      return gt;
    }

    // Structural genome evolution on wild/explore strides: duplicate & diverge a regulatory gene
    if (scale >= 1.0 && rand.chance(0.18 * scale) && nextGenes.length < config.genotype.bounds.maxGenes) {
      const donor = rand.pick(nextGenes).clone();
      nextGenes.push(donor);
    } else if (scale >= 1.0 && rand.chance(0.12 * scale) && nextGenes.length > config.genotype.bounds.minGenes) {
      nextGenes.splice(rand.int(0, nextGenes.length - 1), 1);
    }

    gt.genes = nextGenes;
    return gt;
  }

  /**
   * Homologous promoter-aligned 2-parent crossover:
   * Pairs genes with similar cis-regulatory promoters and recombines intragenic opcodes
   * while preserving unique tail regulators from the primary parent.
   */
  static crossover(parentA, parentB, rng = null) {
    const rand = asRng(rng);
    const contractsA = parentA.getCompiledContracts();
    const contractsB = parentB.getCompiledContracts();
    const usedB = new Uint8Array(contractsB.length);
    const childGenes = new Array(contractsA.length);
    const maxOpcodes = config.genotype.bounds.maxOpcodes;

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

      const geneA = parentA.genes[i];
      if (bestJ >= 0 && bestDist < 1.2) {
        usedB[bestJ] = 1;
        const geneB = parentB.genes[bestJ];
        if (rand.chance(0.45)) {
          // Intragenic crossover: half the time recombine cleanly at the cis-regulatory / coding boundary
          // (promoter-enzyme shuffling), half the time at an arbitrary coding boundary.
          const opsA = geneA.opcodes;
          const opsB = geneB.opcodes;
          const minOps = Math.min(opsA.length, opsB.length);
          const cisBoundary = cA.cisLength > 0 && cA.cisLength < minOps ? cA.cisLength : 0;
          const split = cisBoundary > 0 && rand.chance(0.5)
            ? cisBoundary
            : rand.int(1, Math.max(1, minOps - 1));
          const tailLen = Math.max(0, opsB.length - split);
          const mergedLen = Math.min(maxOpcodes, split + tailLen);
          const headLen = Math.min(split, mergedLen);
          const merged = new Uint8Array(mergedLen);
          merged.set(opsA.subarray(0, headLen), 0);
          if (headLen < mergedLen) {
            merged.set(opsB.subarray(split, split + (mergedLen - headLen)), headLen);
          }
          childGenes[i] = Gene.fromOpcodes(merged);
        } else {
          childGenes[i] = (rand.chance(0.5) ? geneA : geneB).clone();
        }
      } else {
        childGenes[i] = geneA.clone();
      }
    }

    const gt = Object.create(Genotype.prototype);
    gt.genes = childGenes;
    gt._compiled = null;
    return gt;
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
