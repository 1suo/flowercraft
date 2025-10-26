import { Opcodes } from './ChemVM.js';

export class Genotype {
  constructor(genes) {
    this.genes = genes || this.generateInitialGenes(16, 32);
    console.log("genotype", this);
  }

  generateRandomGenes(numGenes = 50, geneLength = 64) {
    const genes = [];
    for (let i = 0; i < numGenes; i++) {
      genes.push(new Gene(geneLength));
    }
    return genes;
  }

  generateInitialGenes(numGenes, geneLength) {
    let initialGenes = [];
    for (let i = 0; i < numGenes; i++) {
        initialGenes.push(new Gene(geneLength));
    }
    return initialGenes;
  }

  mutate(rate1 = 0.1, rate2 = 0.1) {
    const newGenes = this.genes.map(
      (gene) => new Gene(gene.sequence.length, [...gene.sequence]),
    );

    for (const gene of newGenes) {
        if (Math.random() < rate1) {
            gene.mutate(rate2);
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

    // Add remaining genes from the longer parent
    const longerParent = this.genes.length > otherGenotype.genes.length ? this : otherGenotype;
    for (let i = shorterGeneCount; i < longerParent.genes.length; i++) {
        if (Math.random() < 0.1) { // Small chance to inherit from the longer parent
            newGenes.push(longerParent.genes[i]);
        }
    }

    return new Genotype(newGenes);
  }

  toHexString() {
    let hexString = '';
    for (const gene of this.genes) {
        const seq = gene.sequence;
        let geneHex = seq.length.toString(16).padStart(2, '0');
        for (const byte of seq) {
            geneHex += byte.toString(16).padStart(2, '0');
        }
        hexString += geneHex;
    }
    return hexString;
  }

  static fromHexString(hexString) {
    if (!hexString || hexString.length === 0) {
      return new Genotype([]);
    }

    const genes = [];
    let i = 0;
    while (i < hexString.length) {
        const len = parseInt(hexString.substring(i, i + 2), 16);
        i += 2;
        const seq = [];
        for (let j = 0; j < len; j++) {
            seq.push(parseInt(hexString.substring(i + j * 2, i + j * 2 + 2), 16));
        }
        genes.push(new Gene(len, seq));
        i += len * 2;
    }

    return new Genotype(genes);
  }
}

export class Gene {
  constructor(length, sequence) {
    this.sequence = sequence || this.randomSequence(length);
  }

  randomSequence(length) {
    const sequence = [];
    const opcodes = Object.values(Opcodes);

    while (sequence.length < length) {
      const opcode = opcodes[Math.floor(Math.random() * opcodes.length)];
      sequence.push(opcode);

      switch (opcode) {
        case Opcodes.SELECT:
          sequence.push(Math.floor(Math.random() * 10)); // propertyIndex
          sequence.push(Math.floor(Math.random() * 2)); // comparisonType
          sequence.push(Math.floor(Math.random() * 256)); // targetValue
          sequence.push(Math.floor(Math.random() * 2)); // registerIndex
          break;
        case Opcodes.SYNTHESIZE:
          sequence.push(Math.floor(Math.random() * 10) + 1); // size
          break;
        case Opcodes.BOND:
        case Opcodes.BREAK:
        case Opcodes.CLONE:
          // No operands
          break;
      }
    }

    return sequence.slice(0, length);
  }

  mutate(rate = 0.1) {
    for (let i = 0; i < this.sequence.length; i++) {
        if (Math.random() < rate) {
            // Mutate by replacing with a random value (0-255)
            this.sequence[i] = Math.floor(Math.random() * 256);
        }
    }
  }
}
