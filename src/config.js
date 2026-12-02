export const config = {
  physics: {
    algorithm: "xpbd", // "xpbd" or "graph"
    execution: "gpu", // "cpu" or "gpu"; algorithm and execution are separate axes.
  },
  genotype: {
    defaults: {
      geneCount: 256,
      geneLength: 64,
    },
    geneLength: {
      min: 16,
      max: 512,
    },
    numGenes: {
      min: 10,
      max: 256,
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
            block.push(pickTerminalOp());
            return block;
          },
          branch: (targetLength) => {
            const block = [pickRandom(config.vm.opcodes.setup.concat(config.vm.opcodes.adjust)), "TT"];
            if (targetLength > 2) block.push(pickRandom(config.vm.opcodes.control));
            if (targetLength > 3) block.push(pickTerminalOp());
            return block;
          },
          loop: (targetLength) => {
            const block = [pickRandom(config.vm.opcodes.setup), pickRandom(config.vm.opcodes.adjust), "TT", "CT"];
            if (targetLength > 4) block.push(pickTerminalOp());
            return block;
          },
          sense: (targetLength) => {
            const block = [];
            const addressSteps = Math.max(0, Math.min(targetLength - 2, Math.floor(Math.random() * 8)));
            for (let i = 0; i < addressSteps; i++) block.push("TG");
            block.push("GC");
            if (block.length < targetLength - 1) block.push(pickRandom(config.vm.opcodes.adjust.concat(config.vm.opcodes.compare)));
            if (block.length < targetLength) block.push(pickTerminalOp());
            return block;
          },
          toggle: (targetLength) => {
            const block = [pickRandom(config.vm.opcodes.adjust), "TT", pickRandom(["CA", "CC"])];
            if (targetLength > 3) {
              // Nested evaluation
              const nested = config.genotype.templates.evaluate(2); // Embed mini-eval
              block.push(...nested);
            }
            if (targetLength > 5) block.push(pickTerminalOp());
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
      'AA': 'R = normalized X context address',
      'AT': 'X = floor(R * 15)',
      'AG': 'R += normalized X context address',
      'AC': 'R -= normalized X context address',
      'TT': 'F = (R < normalized X context address)',
      'TG': 'X++',
      'TC': 'R += 0.1',
      'TA': 'R -= 0.1',
      'CC': 'P += X * 2',
      'CA': 'if (F) P += X * 2',
      'CT': 'P -= X * 2',
      'CG': 'P = X * 2',
      'GT': 'R = 0; X = 0',
      'GC': 'R = receptor[X % 4]; if F, read topology[X % 8]',
      'GG': 'request local tissue rewrite; chemistry pays accepted growth',
      'GA': 'request one local reaction via receptor lobe X % 4',
    }
  },
  hypergraph: {
    maxVertices: 30000,
    localTopology: {
      enabled: true,
      mode: "closedSurface",
      maxPairIncidence: 2,
      maxVertexNeighbors: 8,
      maxOpenPairs: 8,
      maxClosedPairs: 8,
      maxHyperedgeSize: 3,
      allowBinaryEdges: true,
      requireClosedSurface: true,
      autoCloseIsolatedTriangles: true,
      requireSingleRootSurface: true,
      rootFrameEdgeLength: 10,
      rootFrameFixedVertexCount: 1,
      allowVertexRemoval: false,
    },
    // Procedural rules for hypergraph modification will be defined here
    rules: {
        // ...
    }
  },
  cell: {
    epigeneticMarkers: 8,
    chemicalCapacity: 16,
    protectedChemicalSlots: 6,
  }
};

function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

function pickTerminalOp(actionProbability = 0.2) {
    if (Math.random() < actionProbability) return pickRandom(config.vm.opcodes.action);
    return pickRandom(config.vm.opcodes.compare.concat(config.vm.opcodes.adjust, config.vm.opcodes.setup));
}
