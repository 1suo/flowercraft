export class Genotype {
  constructor() {
    this.genes = this.generateInitialGenes(8, 8);
    // this.genes.push(...this.generateRandomGenes());
    console.log("genes", this.genes);
  }

  generateRandomGenes() {
    const numGenes = 100 + Math.floor(Math.random() * 400); // 100 to 500 genes
    const genes = [];
    for (let i = 0; i < numGenes; i++) {
      const sequence = this.randomDNASequence(
        6 + Math.floor(Math.random() * 4) * 2,
        ""
      );
      genes.push(new Gene(sequence));
    }
    return genes;
  }

  randomDNASequence(length, base = "") {
    const setupOps = ["AA", "AT", "TA"];
    const adjustOps = ["AG", "AC", "TG", "TC"];
    const controlOps = ["CC", "CA", "CT", "CG"];
    const actionOps = ["GG", "GA"];

    const totalLength = Math.max(base.length, length) + (length % 2);
    const totalPairs = Math.max(0, (totalLength - base.length) / 2);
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
        pairsLeft
      ); // 2-6 pairs
      const block = templates[templateKey](targetLength);
      const blockLength = Math.min(block.length, pairsLeft);
      sequence.push(...block.slice(0, blockLength));
      pairsLeft -= blockLength;
    }

    // Ensure final action
    sequence.push(pickRandom(actionOps));

    // Trim to exact length
    return base + sequence.slice(0, totalPairs).join("");

    function pickRandom(arr) {
      return arr[Math.floor(Math.random() * arr.length)];
    }
  }

  generateInitialGenes(bands, meridians) {
    let initialGenes = [];

    // First gene: Splits initial cell into a vertical line
    let zygoteGene = new Gene(this.randomDNASequence(16, ""));
    initialGenes.push(zygoteGene);

    for (let i = 0; i < bands; i++) {
      let geneSeq = "";
      initialGenes.push(new Gene(this.randomDNASequence(16, geneSeq)));
    }

    for (let i = 0; i < meridians; i++) {
      let geneSeq = "";
      initialGenes.push(new Gene(this.randomDNASequence(16, geneSeq)));
    }

    return initialGenes;
  }
}

class Gene {
  constructor(sequence) {
    this.sequence = sequence;
  }
}
