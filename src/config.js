export const config = {
  genotype: {
    geneLength: {
      min: 16,
      max: 128,
    },
    numGenes: {
      min: 10,
      max: 100,
    },
    // Procedural templates for gene generation will be defined here
    templates: {
        accumulate: (targetLength) => {
            const block = [];
            block.push(pickRandom(config.vm.opcodes.setup.concat(config.vm.opcodes.adjust))); // Start with setup or adjust
            let pairs = 1;
            while (pairs < targetLength - 1 && Math.random() < 0.7) {
              // Random extension
              block.push(pickRandom(config.vm.opcodes.adjust));
              pairs++;
            }
            block.push(pickRandom(config.vm.opcodes.action));
            return block;
          },
          branch: (targetLength) => {
            const block = [pickRandom(config.vm.opcodes.setup.concat(config.vm.opcodes.adjust)), "TT"];
            if (targetLength > 2) block.push(pickRandom(config.vm.opcodes.control));
            if (targetLength > 3) block.push(pickRandom(config.vm.opcodes.action));
            return block;
          },
          loop: (targetLength) => {
            const block = [pickRandom(config.vm.opcodes.setup), pickRandom(config.vm.opcodes.adjust), "TT", "CT"];
            if (targetLength > 4) block.push(pickRandom(config.vm.opcodes.action));
            return block;
          },
          toggle: (targetLength) => {
            const block = [pickRandom(config.vm.opcodes.adjust), "TT", pickRandom(["CA", "CC"])];
            if (targetLength > 3) {
              // Nested evaluation
              const nested = config.genotype.templates.evaluate(2); // Embed mini-eval
              block.push(...nested);
            }
            if (targetLength > 5) block.push(pickRandom(config.vm.opcodes.action));
            return block;
          },
          evaluate: (targetLength) => {
            // Mini-template for nesting
            const block = [];
            for (let i = 0; i < Math.min(targetLength, 3); i++) {
              block.push(pickRandom(config.vm.opcodes.adjust));
            }
            block.push("TT");
            return block;
          },
    }
  },
  vm: {
    registers: ["R", "X", "F", "P", "L"],
    maxLoops: 16,
    opcodes: {
        // Inner opcodes: Modify VM state
        setup: ["AA", "AT", "TA", "GC", "GT"],
        adjust: ["AG", "AC", "TG", "TC"],
        control: ["CC", "CA", "CT", "CG"],
        compare: ["TT"],
        // Outer opcodes: Interact with the cell/hypergraph
        action: ["GG", "GA"],
    },
    descriptions: {
      'AA': 'R = X / 10',
      'AT': 'X = floor(R * 10)',
      'AG': 'R += X / 100',
      'AC': 'R -= X / 100',
      'TT': 'F = (R < X)',
      'TG': 'X++',
      'TC': 'R += 0.1',
      'TA': 'R -= 0.1',
      'CC': 'P += X * 2',
      'CA': 'if (F) P += X * 2',
      'CT': 'P -= X * 2',
      'CG': 'P = X * 2',
      'GT': 'SEED: Produce seed if cell is Stable/Energetic',
      'GC': 'R = descriptor[X % 8]',
      'GG': 'divide(R, X, F, L)',
      'GA': 'chemistry(X % 4)',
    }
  },
  hypergraph: {
    maxVertices: 30000,
    // Procedural rules for hypergraph modification will be defined here
    rules: {
        // ...
    }
  },
  cell: {
    epigeneticMarkers: 8,
  }
};

function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}
