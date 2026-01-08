import { config } from '../config.js';

export class Genotype {
  constructor(genes) {
    this.genes = genes || this.generateInitialGenes(16); // 1 + 16 = 17 genes
    // this.genes = this.generateRandomGenes();
    console.log("genotype", this);
  }

  generateRandomGenes() {
    const numGenes = 17;
    const genes = [];
    for (let i = 0; i < numGenes; i++) {
      genes.push(new Gene(64));
    }
    return genes;
  }

  generateInitialGenes(count) {
    let initialGenes = [];

    // First gene: Specialty/Splits
    initialGenes.push(new Gene(64));

    for (let i = 0; i < count; i++) {
      initialGenes.push(new Gene(64));
    }
    return initialGenes;
  }

  mutate(rate1 = 0.2, rate2 = 0.2) {
    // Create deep copy of genes array with new Gene instances
    const newGenes = this.genes.map(
      (gene) => new Gene(gene.sequence.length, gene.sequence, gene.base),
    );

    // Mutate the copies
    for (const gene of newGenes) {
      if (Math.random() < rate1) {
        const mutatedGene = gene.mutate(rate2);
        // Replace with mutated version (even if unchanged, it’s a new instance)
        gene.sequence = mutatedGene.sequence;
      }
    }

    return new Genotype(newGenes);
  }

  crossover(otherGenotype) {
    const newGenes = [];
    const shorterGeneCount = Math.min(this.genes.length, otherGenotype.genes.length);

    for (let i = 0; i < shorterGeneCount; i++) {
      newGenes.push(Math.random() < 0.5 ? this.genes[i] : otherGenotype.genes[i]);
    }

    return new Genotype(newGenes);
  }

  toHexString() {
    const TOTAL_EXPECTED_BITS = 2176;
    const nucleotideMap = { A: "00", T: "01", C: "10", G: "11" };

    let fullBinaryString = "";

    for (const gene of this.genes) {
      for (const nucleotide of gene.sequence) {
        fullBinaryString += nucleotideMap[nucleotide];
      }
    }

    const paddedBinaryString = fullBinaryString.padEnd(
      TOTAL_EXPECTED_BITS,
      "0",
    );

    const bigIntValue = BigInt("0b" + paddedBinaryString);

    const byteLength = Math.ceil(TOTAL_EXPECTED_BITS / 8);
    const hexString = bigIntValue.toString(16).padStart(byteLength * 2, "0");

    return hexString;
  }

  static fromHexString(hexString) {
    const TOTAL_EXPECTED_BITS = 2176;
    const reverseNucleotideMap = { "00": "A", "01": "T", 10: "C", 11: "G" };
    
    const GENE_COUNT = 17;
    const GENE_NUCLEOTIDE_LENGTH = 64;

    if (!hexString || hexString.length === 0) {
      return new Genotype([]); // Return an empty Genotype if input is empty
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
      .padStart(TOTAL_EXPECTED_BITS, "0");

    // Reconstruct Gene objects from the binary string
    const reconstructedGenes = [];
    let currentBitIndex = 0;

    for (let geneIdx = 0; geneIdx < GENE_COUNT; geneIdx++) {
      const geneSequence = [];
      for (let i = 0; i < GENE_NUCLEOTIDE_LENGTH; i++) {
        if (currentBitIndex + 2 <= binaryString.length) {
          const nucleotideBits = binaryString.substring(
            currentBitIndex,
            currentBitIndex + 2,
          );
          if (reverseNucleotideMap[nucleotideBits]) {
            geneSequence.push(reverseNucleotideMap[nucleotideBits]);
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
        new Gene(GENE_NUCLEOTIDE_LENGTH, geneSequence.join("")),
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

    // Ensure final action
    sequence.push(pickRandom(actionOps));

    // Trim to exact length
    return sequence.slice(0, totalPairs).join("");

    function pickRandom(arr) {
      return arr[Math.floor(Math.random() * arr.length)];
    }
  }

  // Mutate opcodes within this gene based on a per-opcode rate
  mutate(rate = 0.2) {
    const opcodeCategories = config.vm.opcodes;

    const getCategory = (opcode) => {
      for (const [category, opcodes] of Object.entries(opcodeCategories)) {
        if (opcodes.includes(opcode)) return category;
      }
      return null;
    };

    const opcodes = this.sequence.match(/.{1,2}/g).slice(); // Copy array
    let mutated = false;

    for (let i = 0; i < opcodes.length; i++) {
      if (Math.random() < rate) {
        const oldOpcode = opcodes[i];
        const category = getCategory(oldOpcode);

        // Skip mutation if it’s the last position and an action opcode
        if (i === opcodes.length - 1 && category === "action") continue;

        const replacements = opcodeCategories[category];
        if (!replacements || replacements.length <= 1) continue;

        let newOpcode;
        do {
          newOpcode =
            replacements[Math.floor(Math.random() * replacements.length)];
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
