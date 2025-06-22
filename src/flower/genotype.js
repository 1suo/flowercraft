export class Genotype {
  constructor(genes) {
    this.genes = genes || this.generateInitialGenes(64, 0);
    // this.genes = this.generateRandomGenes();
    // console.log("genes", this.genes);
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

  toBigInt() {
    let binary = "";
    const nucleotideMap = { A: "00", T: "01", C: "10", G: "11" };

    for (const gene of this.genes) {
      for (const nucleotide of gene.sequence) {
        binary += nucleotideMap[nucleotide];
      }
    }

    return BigInt("0b" + binary);
  }
}

class Gene {
  constructor(length, sequence = "", base = 2) {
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
