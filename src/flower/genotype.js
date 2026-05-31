import { config } from '../config.js';

const SERIALIZED_GENOTYPE_MAGIC = 'fc01';
const LEGACY_GENE_COUNT = 32;
const LEGACY_GENE_NUCLEOTIDE_LENGTH = 34;
const LEGACY_EXPECTED_BITS = LEGACY_GENE_COUNT * LEGACY_GENE_NUCLEOTIDE_LENGTH * 2;
const NUCLEOTIDE_TO_BITS = { A: '00', T: '01', C: '10', G: '11' };
const BITS_TO_NUCLEOTIDE = { '00': 'A', '01': 'T', '10': 'C', '11': 'G' };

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

  mutate(rate1 = 0.2, rate2 = 0.2, options = {}) {
    // Create deep copy of genes array with new Gene instances
    const newGenes = this.genes.map(
      (gene) => new Gene(gene.sequence.length, gene.sequence, gene.base),
    );
    if (rate1 <= 0 || rate2 <= 0) {
      return new Genotype(newGenes);
    }
    const totalLength = this.getLinearLength();
    const rangeStart = Number.isFinite(options.rangeStart)
      ? Math.max(0, Math.min(totalLength, Math.round(options.rangeStart)))
      : 0;
    const rangeEnd = Number.isFinite(options.rangeEnd)
      ? Math.max(rangeStart, Math.min(totalLength, Math.round(options.rangeEnd)))
      : totalLength;

    // Mutate the copies
    let offset = 0;
    for (const gene of newGenes) {
      const geneStart = offset;
      const geneEnd = geneStart + gene.sequence.length;
      offset = geneEnd;

      if (rangeEnd <= geneStart || rangeStart >= geneEnd) continue;

      if (randomUnit(options.rng) < rate1) {
        const mutatedGene = gene.mutate(rate2, {
          rangeStart: Math.max(0, rangeStart - geneStart),
          rangeEnd: Math.min(gene.sequence.length, rangeEnd - geneStart),
          rng: options.rng,
        });
        // Replace with mutated version (even if unchanged, it’s a new instance)
        gene.sequence = mutatedGene.sequence;
      }
    }

    return new Genotype(newGenes);
  }

  crossover(otherGenotype, options = {}) {
    const newGenes = [];
    const shorterGeneCount = Math.min(this.genes.length, otherGenotype.genes.length);

    for (let i = 0; i < shorterGeneCount; i++) {
      newGenes.push(randomUnit(options.rng) < 0.5 ? this.genes[i] : otherGenotype.genes[i]);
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
  mutate(rate = 0.2, options = {}) {
    const opcodeCategories = config.vm.opcodes;

    const getCategory = (opcode) => {
      for (const [category, opcodes] of Object.entries(opcodeCategories)) {
        if (opcodes.includes(opcode)) return category;
      }
      return null;
    };

    const opcodes = this.sequence.match(/.{1,2}/g).slice(); // Copy array
    let mutated = false;
    if (rate <= 0) return new Gene(this.sequence.length, this.sequence, this.base);
    const rangeStart = Number.isFinite(options.rangeStart)
      ? Math.max(0, Math.min(this.sequence.length, Math.round(options.rangeStart)))
      : 0;
    const rangeEnd = Number.isFinite(options.rangeEnd)
      ? Math.max(rangeStart, Math.min(this.sequence.length, Math.round(options.rangeEnd)))
      : this.sequence.length;

    for (let i = 0; i < opcodes.length; i++) {
      const opcodeStart = i * 2;
      const opcodeEnd = opcodeStart + 2;
      if (opcodeEnd <= rangeStart || opcodeStart >= rangeEnd) continue;

      if (randomUnit(options.rng) < rate) {
        const oldOpcode = opcodes[i];
        const category = getCategory(oldOpcode);

        // Skip mutation if it’s the last position and an action opcode
        if (i === opcodes.length - 1 && category === "action") continue;

        const replacements = opcodeCategories[category];
        if (!replacements || replacements.length <= 1) continue;

        let newOpcode;
        do {
          newOpcode =
            replacements[Math.floor(randomUnit(options.rng) * replacements.length)];
        } while (newOpcode === oldOpcode);

        opcodes[i] = newOpcode;
        mutated = true;
      }
    }

    if (mutated) {
      this.sequence = opcodes.join("");
    }

    return new Gene(
      this.sequence.length,
      mutated ? opcodes.join("") : this.sequence,
      this.base,
    );
  }
}
