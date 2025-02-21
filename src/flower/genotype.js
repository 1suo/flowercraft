import { Gene } from './gene.js';

export class Genotype {
  constructor() {
    this.genes = this.generateRandomGenes()
    this.regulatoryNetwork = new GeneNetwork(this.genes)
  }

  generateRandomGenes() {
    const numGenes = 100 + Math.floor(Math.random() * 400) // 100 to 500 genes
    const genes = []

    for (let i = 0; i < numGenes; i++) {
      const sequence = this.randomDNASequence(10 + Math.floor(Math.random() * 50)) // Variable length
      genes.push(new Gene(sequence))
    }

    return genes
  }

  randomDNASequence(length) {
    const bases = ['A', 'T', 'G', 'C']
    return Array.from({ length }, () => bases[Math.floor(Math.random() * 4)]).join('')
  }
}
