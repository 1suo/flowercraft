import { config } from '../config.js';
import { compileGeneContract } from './genevm.js';

export { compileGeneContract };

const SERIALIZED_GENOTYPE_MAGIC = 'fc01';
const LEGACY_GENE_COUNT = 32;
const LEGACY_GENE_NUCLEOTIDE_LENGTH = 34;
const LEGACY_EXPECTED_BITS = LEGACY_GENE_COUNT * LEGACY_GENE_NUCLEOTIDE_LENGTH * 2;
const NUCLEOTIDE_TO_BITS = { A: '00', T: '01', C: '10', G: '11' };
const BITS_TO_NUCLEOTIDE = { '00': 'A', '01': 'T', '10': 'C', '11': 'G' };

const STRIDE_RATE_SCALE = {
  fine: 0.55,
  subtle: 0.55,
  local: 0.55,
  explore: 1.0,
  medium: 1.0,
  bold: 1.45,
  leap: 1.45,
  broad: 1.45,
};

const SHAPE_LOCKED_OPCODES = new Set(['GG', 'CA', 'CC', 'CT', 'CG']);
const COLOR_LOCKED_OPCODES = new Set(['GA', 'AG', 'AC', 'TC', 'TA']);
const PROMOTER_SHIFT_PAIRS = new Map([
  ['TC', 'TA'],
  ['TA', 'TC'],
  ['AG', 'AC'],
  ['AC', 'AG'],
  ['AA', 'AT'],
  ['AT', 'AA'],
  ['TG', 'GT'],
  ['GT', 'TG'],
]);

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function contractBucket(target) {
  let bucket = 0;
  for (let i = 0; i < 6; i++) {
    if ((target[i] || 0) >= 0.5) bucket |= 1 << i;
  }
  return bucket;
}

function hammingDistance(a, b) {
  let value = (a ^ b) & 0x3f;
  let count = 0;
  while (value) {
    count += value & 1;
    value >>>= 1;
  }
  return count;
}

function targetDistance(a, b) {
  if (!a?.length || !b?.length) return 1;
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    sum += d * d;
  }
  return Math.sqrt(sum / len);
}

function encodeSequence(sequence = '') {
  let binary = '';
  for (const nucleotide of sequence) {
    binary += NUCLEOTIDE_TO_BITS[nucleotide] || '00';
  }
  const padded = binary.padEnd(Math.ceil(binary.length / 8) * 8, '0');
  return BigInt(`0b${padded || '0'}`)
    .toString(16)
    .padStart(padded.length / 4, '0');
}

function decodeSequence(hex, nucleotideLength) {
  const bitLength = Math.ceil((nucleotideLength * 2) / 8) * 8;
  const binary = BigInt(`0x${hex || '0'}`).toString(2).padStart(bitLength, '0');
  const sequence = [];
  for (let i = 0; i < nucleotideLength; i++) {
    sequence.push(BITS_TO_NUCLEOTIDE[binary.slice(i * 2, i * 2 + 2)] || 'A');
  }
  return sequence.join('');
}

function readHexInt(hex, cursor, width, label) {
  const chunk = hex.slice(cursor, cursor + width);
  if (chunk.length !== width) {
    throw new Error(`Invalid genotype encoding: missing ${label}.`);
  }
  const value = Number.parseInt(chunk, 16);
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid genotype encoding: malformed ${label}.`);
  }
  return {
    value,
    cursor: cursor + width,
  };
}

function randomUnit(rng) {
  if (typeof rng === 'function') return rng();
  if (rng && typeof rng.next === 'function') return rng.next();
  return Math.random();
}

export class Genotype {
  constructor(genes) {
    this.genes = genes || this.generateInitialGenes(config.genotype.defaults.geneCount);
    this._compiledGeneContracts = null;
    this._promoterBuckets = null;
    // this.genes = this.generateRandomGenes();
  }

  generateRandomGenes() {
    const numGenes = config.genotype.defaults.geneCount;
    const genes = [];
    for (let i = 0; i < numGenes; i++) {
      genes.push(new Gene(config.genotype.defaults.geneLength));
    }
    return genes;
  }

  generateInitialGenes(count) {
    let initialGenes = [];
    for (let i = 0; i < count; i++) {
      initialGenes.push(new Gene(config.genotype.defaults.geneLength));
    }
    return initialGenes;
  }

  getLinearLength() {
    return this.genes.reduce((total, gene) => total + (gene.sequence?.length || 0), 0);
  }

  getCompiledGeneContracts() {
    if (this._compiledGeneContracts) return this._compiledGeneContracts;
    this._compiledGeneContracts = this.genes.map((gene, index) => compileGeneContract(gene, index));
    this._promoterBuckets = Array.from({ length: 64 }, () => []);
    for (const contract of this._compiledGeneContracts) {
      this._promoterBuckets[contract.promoterBucket].push(contract);
    }
    return this._compiledGeneContracts;
  }

  getPromoterCandidates(field, limit = 48) {
    this.getCompiledGeneContracts();
    if (!this._compiledGeneContracts.length) return [];
    const bucket = contractBucket(field || []);
    const candidates = [];
    for (let distance = 0; distance <= 6 && candidates.length < limit; distance++) {
      for (let index = 0; index < 64; index++) {
        if (hammingDistance(bucket, index) !== distance) continue;
        candidates.push(...this._promoterBuckets[index]);
      }
    }
    return candidates
      .map((contract) => ({
        contract,
        coarseDistance: contract.promoterTarget.slice(0, 6).reduce((sum, target, index) => sum + Math.abs(target - (field[index] || 0)), 0),
      }))
      .sort((a, b) => a.coarseDistance - b.coarseDistance || a.contract.geneIndex - b.contract.geneIndex)
      .slice(0, limit)
      .map((entry) => entry.contract);
  }

  mutate(rate1OrOptions = 0.2, rate2Arg = 0.2, options = {}) {
    let rawRate1 = 0.2;
    let rawRate2 = 0.2;
    let opts = options || {};
    if (rate1OrOptions && typeof rate1OrOptions === 'object') {
      opts = rate1OrOptions;
      rawRate1 = Number.isFinite(opts.geneRate) ? opts.geneRate : (Number.isFinite(opts.rate1) ? opts.rate1 : 0.2);
      rawRate2 = Number.isFinite(opts.opcodeRate) ? opts.opcodeRate : (Number.isFinite(opts.rate2) ? opts.rate2 : 0.2);
    } else {
      rawRate1 = Number.isFinite(rate1OrOptions) ? rate1OrOptions : 0.2;
      rawRate2 = Number.isFinite(rate2Arg) ? rate2Arg : 0.2;
    }

    // Create deep copy of genes array with new Gene instances
    const newGenes = this.genes.map(
      (gene) => new Gene(gene.sequence.length, gene.sequence, gene.base),
    );
    if (rawRate1 <= 0 || rawRate2 <= 0 || newGenes.length === 0) {
      return new Genotype(newGenes);
    }

    const stride = String(opts.stride || 'explore').toLowerCase();
    const strideScale = STRIDE_RATE_SCALE[stride] ?? 1.0;
    const rate1 = rawRate1 >= 0.999 ? rawRate1 : clamp01(rawRate1 * strideScale);
    const rate2 = rawRate2 >= 0.999 ? rawRate2 : clamp01(rawRate2 * strideScale);
    const lockShape = Boolean(opts.lockShape);
    const lockColor = Boolean(opts.lockColor);

    const totalLength = this.getLinearLength();
    const rangeStart = Number.isFinite(opts.rangeStart)
      ? Math.max(0, Math.min(totalLength, Math.round(opts.rangeStart)))
      : 0;
    const rangeEnd = Number.isFinite(opts.rangeEnd)
      ? Math.max(rangeStart, Math.min(totalLength, Math.round(opts.rangeEnd)))
      : totalLength;
    const hasSubRange = rangeStart > 0 || rangeEnd < totalLength;

    const expressedSet = new Set();
    if (opts.expressedGeneIndices) {
      for (const idx of opts.expressedGeneIndices) {
        if (Number.isInteger(idx) && idx >= 0 && idx < newGenes.length) {
          expressedSet.add(idx);
        }
      }
    }
    const targetSet = new Set(expressedSet);
    if (expressedSet.size > 0) {
      for (const idx of expressedSet) {
        if (idx - 1 >= 0) targetSet.add(idx - 1);
        if (idx + 1 < newGenes.length) targetSet.add(idx + 1);
      }
    }

    let expressedGeneRate = rate1;
    let unexpressedGeneRate = rate1;
    if (targetSet.size > 0 && targetSet.size < newGenes.length && rate1 < 0.999) {
      const totalExpected = rate1 * newGenes.length;
      expressedGeneRate = clamp01((0.70 * totalExpected) / targetSet.size);
      const remainingExpected = Math.max(0, totalExpected - expressedGeneRate * targetSet.size);
      unexpressedGeneRate = clamp01(remainingExpected / (newGenes.length - targetSet.size));
    }

    // Mutate the copies
    let offset = 0;
    for (let geneIndex = 0; geneIndex < newGenes.length; geneIndex++) {
      const gene = newGenes[geneIndex];
      const geneStart = offset;
      const geneEnd = geneStart + gene.sequence.length;
      offset = geneEnd;

      if (rangeEnd <= geneStart || rangeStart >= geneEnd) continue;

      const geneRate = targetSet.has(geneIndex) ? expressedGeneRate : unexpressedGeneRate;
      if (randomUnit(opts.rng) < geneRate) {
        const mutatedGene = gene.mutate(rate2, {
          rangeStart: Math.max(0, rangeStart - geneStart),
          rangeEnd: Math.min(gene.sequence.length, rangeEnd - geneStart),
          rng: opts.rng,
          stride,
          lockShape,
          lockColor,
          allowPromoterShift: !hasSubRange,
        });
        gene.sequence = mutatedGene.sequence;
      }
    }

    // Optional gene duplication on full-genotype explore/bold mutations
    const maxGenes = config.genotype?.numGenes?.max ?? 256;
    const dupProb = hasSubRange || rate1 >= 0.999
      ? 0
      : (stride === 'bold' || stride === 'leap' || stride === 'broad'
        ? 0.14 * rate1
        : (stride === 'fine' || stride === 'subtle' || stride === 'local' ? 0 : 0.06 * rate1));
    if (dupProb > 0 && newGenes.length < maxGenes && randomUnit(opts.rng) < dupProb) {
      const pool = expressedSet.size > 0 ? [...expressedSet] : Array.from({ length: newGenes.length }, (_, i) => i);
      const sourceIdx = pool[Math.floor(randomUnit(opts.rng) * pool.length) % pool.length];
      const sourceGene = newGenes[sourceIdx];
      if (sourceGene) {
        const dup = sourceGene.mutate(Math.min(0.35, rate2 * 0.75), {
          rng: opts.rng,
          stride,
          lockShape,
          lockColor,
          allowPromoterShift: true,
        });
        newGenes.push(dup);
      }
    }

    return new Genotype(newGenes);
  }

  crossover(otherGenotype, rngOrOptions = {}) {
    const rng = (typeof rngOrOptions === 'function' || typeof rngOrOptions?.next === 'function')
      ? rngOrOptions
      : rngOrOptions?.rng;

    const genesA = this.genes || [];
    const genesB = otherGenotype?.genes || [];
    if (genesB.length === 0) {
      return new Genotype(genesA.map((gene) => new Gene(gene.sequence.length, gene.sequence, gene.base)));
    }
    if (genesA.length === 0) {
      return new Genotype(genesB.map((gene) => new Gene(gene.sequence.length, gene.sequence, gene.base)));
    }

    const contractsA = this.getCompiledGeneContracts();
    const contractsB = otherGenotype.getCompiledGeneContracts?.()
      || genesB.map((gene, idx) => compileGeneContract(gene, idx));

    const newGenes = [];
    const pairedB = new Set();
    const maxGenes = config.genotype?.numGenes?.max ?? 256;
    const alignRadius = 2;

    for (let i = 0; i < genesA.length && newGenes.length < maxGenes; i++) {
      let bestJ = -1;
      let bestDist = Infinity;
      const startJ = Math.max(0, i - alignRadius);
      const endJ = Math.min(genesB.length - 1, i + alignRadius);
      for (let j = startJ; j <= endJ; j++) {
        if (pairedB.has(j)) continue;
        const dist = targetDistance(contractsA[i]?.promoterTarget, contractsB[j]?.promoterTarget);
        if (dist < bestDist) {
          bestDist = dist;
          bestJ = j;
        }
      }

      if (bestJ >= 0) {
        pairedB.add(bestJ);
        const chosen = randomUnit(rng) < 0.5 ? genesA[i] : genesB[bestJ];
        newGenes.push(new Gene(chosen.sequence.length, chosen.sequence, chosen.base));
      } else {
        // Non-homologous tail/unpaired gene from A preserved
        newGenes.push(new Gene(genesA[i].sequence.length, genesA[i].sequence, genesA[i].base));
      }
    }

    // Preserve unpaired non-homologous tail genes from B
    for (let j = 0; j < genesB.length && newGenes.length < maxGenes; j++) {
      if (pairedB.has(j)) continue;
      newGenes.push(new Gene(genesB[j].sequence.length, genesB[j].sequence, genesB[j].base));
    }

    return new Genotype(newGenes);
  }

  toHexString() {
    const header = [
      SERIALIZED_GENOTYPE_MAGIC,
      this.genes.length.toString(16).padStart(4, '0'),
    ];
    const body = this.genes.flatMap((gene) => {
      const sequence = gene.sequence || '';
      return [
        sequence.length.toString(16).padStart(4, '0'),
        encodeSequence(sequence),
      ];
    });

    return header.concat(body).join('');
  }

  static fromHexString(hexString) {
    hexString = String(hexString || '').trim();
    if (hexString.length === 0) {
      return new Genotype([]); // Return an empty Genotype if input is empty
    }

    if (hexString.startsWith(SERIALIZED_GENOTYPE_MAGIC)) {
      let cursor = SERIALIZED_GENOTYPE_MAGIC.length;
      try {
        const geneCountRead = readHexInt(hexString, cursor, 4, 'gene count');
        const geneCount = geneCountRead.value;
        cursor = geneCountRead.cursor;

        const reconstructedGenes = [];
        for (let geneIdx = 0; geneIdx < geneCount; geneIdx++) {
          const lengthRead = readHexInt(hexString, cursor, 4, `gene ${geneIdx} length`);
          const nucleotideLength = lengthRead.value;
          cursor = lengthRead.cursor;
          const encodedHexLength = Math.ceil((nucleotideLength * 2) / 8) * 2;
          const encoded = hexString.slice(cursor, cursor + encodedHexLength);
          if (encoded.length !== encodedHexLength) {
            throw new Error(`Invalid genotype encoding: gene ${geneIdx} sequence is truncated.`);
          }
          cursor += encodedHexLength;
          reconstructedGenes.push(new Gene(nucleotideLength, decodeSequence(encoded, nucleotideLength)));
        }

        if (cursor === hexString.length) {
          return new Genotype(reconstructedGenes);
        }
      } catch {
        // Fall through to the legacy fixed 32x34 format. Old payloads can
        // coincidentally start with the dynamic-format magic prefix.
      }
    }

    // Convert the hexadecimal string to a BigInt
    let bigIntValue;
    try {
      bigIntValue = BigInt("0x" + hexString);
    } catch (e) {
      // If conversion fails, throw an error to signal invalid input
      throw new Error(
        `Failed to convert hex string to BigInt: ${e.message}. Input: ${hexString}`,
      );
    }

    // Convert BigInt back to a padded binary string
    const binaryString = bigIntValue
      .toString(2)
      .padStart(LEGACY_EXPECTED_BITS, "0");

    // Reconstruct Gene objects from the binary string
    const reconstructedGenes = [];
    let currentBitIndex = 0;

    for (let geneIdx = 0; geneIdx < LEGACY_GENE_COUNT; geneIdx++) {
      const geneSequence = [];
      for (let i = 0; i < LEGACY_GENE_NUCLEOTIDE_LENGTH; i++) {
        if (currentBitIndex + 2 <= binaryString.length) {
          const nucleotideBits = binaryString.substring(
            currentBitIndex,
            currentBitIndex + 2,
          );
          if (BITS_TO_NUCLEOTIDE[nucleotideBits]) {
            geneSequence.push(BITS_TO_NUCLEOTIDE[nucleotideBits]);
          } else {
            throw new Error(
              `Invalid nucleotide bits found for gene ${geneIdx}: ${nucleotideBits} at index ${currentBitIndex}.`,
            );
          }
          currentBitIndex += 2;
        } else {
          // This might happen if bit count is not exact multiple, we pad with 'A' (00)
          geneSequence.push("A");
          currentBitIndex += 2;
        }
      }
      reconstructedGenes.push(
        new Gene(LEGACY_GENE_NUCLEOTIDE_LENGTH, geneSequence.join("")),
      );
    }

    if (currentBitIndex < binaryString.length) {
      console.warn(
        `Warning: Not all bits were consumed during genotype deserialization. Remaining bits: ${
          binaryString.length - currentBitIndex
        }`,
      );
    }

    // Returns a new Genotype instance using the reconstructed genes
    return new Genotype(reconstructedGenes);
  }
}

export class Gene {
  constructor(length, sequence, base = 2) {
    this.sequence = sequence || this.randomDNASequence(length, base);
    this.base = base;
  }

  randomDNASequence(length, base) {
    const setupOps = config.vm.opcodes.setup;
    const adjustOps = config.vm.opcodes.adjust;
    const controlOps = config.vm.opcodes.control;
    const actionOps = config.vm.opcodes.action;

    const totalLength = length + (length % base);
    const totalPairs = totalLength / base;
    const usablePairs = totalPairs - 1; // Reserve 1 for final action

    const sequence = [];

    // Template definitions with length control
    const templates = config.genotype.templates;

    // Generate sequence
    let pairsLeft = usablePairs;
    while (pairsLeft > 0) {
      const templateKeys = Object.keys(templates);
      const templateKey = pickRandom(templateKeys);
      const targetLength = Math.min(
        Math.floor(Math.random() * 5) + 2,
        pairsLeft,
      ); // 2-6 pairs
      const block = templates[templateKey](targetLength);
      const blockLength = Math.min(block.length, pairsLeft);
      sequence.push(...block.slice(0, blockLength));
      pairsLeft -= blockLength;
    }

    const terminalOps = Math.random() < 0.2
      ? actionOps
      : config.vm.opcodes.compare.concat(adjustOps, setupOps);
    sequence.push(pickRandom(terminalOps));

    // Trim to exact length
    return sequence.slice(0, totalPairs).join("");

    function pickRandom(arr) {
      return arr[Math.floor(Math.random() * arr.length)];
    }
  }

  // Mutate opcodes within this gene based on a per-opcode rate
  mutate(rateOrOptions = 0.2, options = {}) {
    let rate = 0.2;
    let opts = options || {};
    if (rateOrOptions && typeof rateOrOptions === 'object') {
      opts = rateOrOptions;
      rate = Number.isFinite(opts.opcodeRate) ? opts.opcodeRate : (Number.isFinite(opts.rate) ? opts.rate : 0.2);
    } else {
      rate = Number.isFinite(rateOrOptions) ? rateOrOptions : 0.2;
    }

    const opcodeCategories = config.vm.opcodes;
    const allOpcodes = Object.values(opcodeCategories).flat();

    const getCategory = (opcode) => {
      for (const [category, opcodes] of Object.entries(opcodeCategories)) {
        if (opcodes.includes(opcode)) return category;
      }
      return null;
    };

    const opcodes = (this.sequence.match(/.{1,2}/g) || []).slice(); // Copy array
    let mutated = false;
    if (rate <= 0 || opcodes.length === 0) {
      return new Gene(this.sequence.length, this.sequence, this.base);
    }
    const lockShape = Boolean(opts.lockShape);
    const lockColor = Boolean(opts.lockColor);
    const stride = String(opts.stride || 'explore').toLowerCase();
    const isBold = stride === 'bold' || stride === 'leap' || stride === 'broad';

    const rangeStart = Number.isFinite(opts.rangeStart)
      ? Math.max(0, Math.min(this.sequence.length, Math.round(opts.rangeStart)))
      : 0;
    const rangeEnd = Number.isFinite(opts.rangeEnd)
      ? Math.max(rangeStart, Math.min(this.sequence.length, Math.round(opts.rangeEnd)))
      : this.sequence.length;
    const hasSubRange = rangeStart > 0 || rangeEnd < this.sequence.length;

    const isLocked = (opcode) => {
      if (lockShape && SHAPE_LOCKED_OPCODES.has(opcode)) return true;
      if (lockColor && COLOR_LOCKED_OPCODES.has(opcode)) return true;
      return false;
    };

    for (let i = 0; i < opcodes.length; i++) {
      const opcodeStart = i * 2;
      const opcodeEnd = opcodeStart + 2;
      if (opcodeEnd <= rangeStart || opcodeStart >= rangeEnd) continue;

      if (randomUnit(opts.rng) < rate) {
        const oldOpcode = opcodes[i];
        if (isLocked(oldOpcode)) continue;
        const category = getCategory(oldOpcode);

        // Skip mutation if it’s the last position and an action opcode
        if (i === opcodes.length - 1 && category === "action") continue;

        let replacements;
        if (!hasSubRange && isBold && i < opcodes.length - 1 && randomUnit(opts.rng) < 0.25) {
          replacements = allOpcodes.filter((op) => op !== oldOpcode && !isLocked(op));
        } else {
          replacements = (opcodeCategories[category] || []).filter((op) => !isLocked(op));
        }
        if (!replacements || replacements.length === 0 || (replacements.length === 1 && replacements[0] === oldOpcode)) {
          continue;
        }

        let newOpcode;
        let guard = 0;
        do {
          newOpcode = replacements[Math.floor(randomUnit(opts.rng) * replacements.length) % replacements.length];
          guard++;
        } while (newOpcode === oldOpcode && guard < 8);

        if (newOpcode && newOpcode !== oldOpcode) {
          opcodes[i] = newOpcode;
          mutated = true;
        }
      }
    }

    // Promoter-threshold shift: smoothly shift regulatory bias/order without breaking range filters
    if (!hasSubRange && opts.allowPromoterShift !== false && opcodes.length >= 2 && randomUnit(opts.rng) < 0.15) {
      const idx = Math.floor(randomUnit(opts.rng) * (opcodes.length - 1)) % (opcodes.length - 1);
      const op = opcodes[idx];
      const shifted = PROMOTER_SHIFT_PAIRS.get(op);
      if (shifted && !isLocked(op) && !isLocked(shifted)) {
        opcodes[idx] = shifted;
        mutated = true;
      } else if (!isLocked(op) && !isLocked(opcodes[idx + 1])) {
        const tmp = opcodes[idx];
        opcodes[idx] = opcodes[idx + 1];
        opcodes[idx + 1] = tmp;
        mutated = true;
      }
    }

    return new Gene(
      this.sequence.length,
      mutated ? opcodes.join("") : this.sequence,
      this.base,
    );
  }
}
