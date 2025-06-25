export class Genotype {
  constructor(genes) {
    this.genes = genes || this.generateInitialGenes(64, 0);
    // this.genes = this.generateRandomGenes();
    console.log("genotype", this);
  }

  generateRandomGenes() {
    const numGenes = 10 + Math.floor(Math.random() * 100); // 100 to 500 genes
    const genes = [];
    for (let i = 0; i < numGenes; i++) {
      genes.push(new Gene(Math.floor(Math.random() * 128)));
    }
    return genes;
  }

  generateInitialGenes(bands, meridians) {
    let initialGenes = [];

    // First gene: Splits initial cell into a vertical line
    initialGenes.push(new Gene(64));

    for (let i = 0; i < bands; i++) {
      initialGenes.push(new Gene(16));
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

  toHexString() {
    const TOTAL_EXPECTED_BITS = 2176;
    const nucleotideMap = { A: "00", T: "01", C: "10", G: "11" };

    let fullBinaryString = "";

    for (const gene of this.genes) {
      for (const nucleotide of gene.sequence) {
        fullBinaryString += nucleotideMap[nucleotide];
      }
    }

    const paddedBinaryString = fullBinaryString.padStart(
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
    const FIRST_GENE_NUCLEOTIDE_LENGTH = 64;
    const SUBSEQUENT_GENE_COUNT = 64;
    const SUBSEQUENT_GENE_NUCLEOTIDE_LENGTH = 16;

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

    // First gene (64 nucleotides)
    const firstGeneSequence = [];
    for (let i = 0; i < FIRST_GENE_NUCLEOTIDE_LENGTH; i++) {
      if (currentBitIndex + 2 <= binaryString.length) {
        const nucleotideBits = binaryString.substring(
          currentBitIndex,
          currentBitIndex + 2,
        );
        if (reverseNucleotideMap[nucleotideBits]) {
          firstGeneSequence.push(reverseNucleotideMap[nucleotideBits]);
        } else {
          throw new Error(
            `Invalid nucleotide bits found for first gene: ${nucleotideBits} at index ${currentBitIndex}.`,
          );
        }
        currentBitIndex += 2;
      } else {
        throw new Error(
          "Incomplete first gene sequence encountered during deserialization. Not enough bits.",
        );
      }
    }
    reconstructedGenes.push(
      new Gene(FIRST_GENE_NUCLEOTIDE_LENGTH, firstGeneSequence.join("")),
    );

    // Subsequent 64 genes (16 nucleotides each)
    for (let geneIdx = 0; geneIdx < SUBSEQUENT_GENE_COUNT; geneIdx++) {
      const subsequentGeneSequence = [];
      for (let i = 0; i < SUBSEQUENT_GENE_NUCLEOTIDE_LENGTH; i++) {
        if (currentBitIndex + 2 <= binaryString.length) {
          const nucleotideBits = binaryString.substring(
            currentBitIndex,
            currentBitIndex + 2,
          );
          if (reverseNucleotideMap[nucleotideBits]) {
            subsequentGeneSequence.push(reverseNucleotideMap[nucleotideBits]);
          } else {
            throw new Error(
              `Invalid nucleotide bits found for subsequent gene ${geneIdx}: ${nucleotideBits} at index ${currentBitIndex}.`,
            );
          }
          currentBitIndex += 2;
        } else {
          throw new Error(
            `Incomplete subsequent gene ${
              geneIdx + 1
            } sequence encountered during deserialization. Not enough bits.`,
          );
        }
      }
      reconstructedGenes.push(
        new Gene(
          SUBSEQUENT_GENE_NUCLEOTIDE_LENGTH,
          subsequentGeneSequence.join(""),
        ),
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
    const setupOps = ["AA", "AT", "TA"];
    const adjustOps = ["AG", "AC", "TG", "TC"];
    const controlOps = ["CC", "CA", "CT", "CG"];
    const actionOps = ["GG", "GA"];

    const totalLength = length + (length % base);
    const totalPairs = totalLength / base;
    const usablePairs = totalPairs - 1; // Reserve 1 for final action

    const sequence = [];

    // Template definitions with length control
    const templates = {
      accumulate: (targetLength) => {
        const block = [];
        block.push(pickRandom(setupOps.concat(adjustOps))); // Start with setup or adjust
        let pairs = 1;
        while (pairs < targetLength - 1 && Math.random() < 0.7) {
          // Random extension
          block.push(pickRandom(adjustOps));
          pairs++;
        }
        block.push(pickRandom(actionOps));
        return block;
      },
      branch: (targetLength) => {
        const block = [pickRandom(setupOps.concat(adjustOps)), "TT"];
        if (targetLength > 2) block.push(pickRandom(controlOps));
        if (targetLength > 3) block.push(pickRandom(actionOps));
        return block;
      },
      loop: (targetLength) => {
        const block = [pickRandom(setupOps), pickRandom(adjustOps), "TT", "CT"];
        if (targetLength > 4) block.push(pickRandom(actionOps));
        return block;
      },
      toggle: (targetLength) => {
        const block = [pickRandom(adjustOps), "TT", pickRandom(["CA", "CC"])];
        if (targetLength > 3) {
          // Nested evaluation
          const nested = templates.evaluate(2); // Embed mini-eval
          block.push(...nested);
        }
        if (targetLength > 5) block.push(pickRandom(actionOps));
        return block;
      },
      evaluate: (targetLength) => {
        // Mini-template for nesting
        const block = [];
        for (let i = 0; i < Math.min(targetLength, 3); i++) {
          block.push(pickRandom(adjustOps));
        }
        block.push("TT");
        return block;
      },
    };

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
    const opcodeCategories = {
      setup: ["AA", "AT", "TA"],
      adjust: ["AG", "AC", "TG", "TC"],
      control: ["CC", "CA", "CT", "CG"],
      action: ["GG", "GA"],
      compare: ["TT"],
    };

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
