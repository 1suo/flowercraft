import { Gene } from './gene.js';

export class Genotype {
  constructor() {
    this.genes = new Map();
    this.mutationRate = 0.05;
  }

  addGene(gene) {
    this.genes.set(gene.id, gene);
  }

  createRandomGene() {
    const types = Object.values(Gene.TYPES);
    const type = types[Math.floor(Math.random() * types.length)];
    return new Gene(type, this.getRandomParameters(type));
  }

  getRandomParameters(type) {
    const params = {};
    switch(type) {
      case Gene.TYPES.REGULATORY:
        params.spatialContext = Math.random();
        break;
      case Gene.TYPES.HORMONAL:
        params.chemicalType = ['auxin', 'cytokinin'][Math.floor(Math.random() * 2)];
        break;
    }
    return params;
  }

  mutate() {
    this.genes.forEach(gene => {
      if(Math.random() < this.mutationRate) gene.mutate();
    });
  }
}
