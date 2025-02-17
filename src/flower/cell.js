import { Gene } from './gene.js';

export class Cell {
  constructor() {
    this.id = crypto.randomUUID();
    this.chemicals = new Map([['auxin', 0], ['cytokinin', 0]]);
    this.activeGenes = new Set();
    this.hyperedges = new Map();
  }

  expressGenes(genotype) {
    this.activeGenes.clear();
    
    genotype.genes.forEach(gene => {
      if(this.evaluateGeneActivation(gene)) {
        this.activeGenes.add(gene);
        this.applyGeneEffects(gene);
      }
    });
  }

  evaluateGeneActivation(gene) {
    switch(gene.type) {
      case Gene.TYPES.REGULATORY:
        return this.chemicals.get('auxin') > gene.parameters.activationThreshold;
      case Gene.TYPES.HORMONAL:
        return Math.random() < gene.parameters.expressionStrength;
      default:
        return true;
    }
  }

  applyGeneEffects(gene) {
    if(gene.type === Gene.TYPES.HORMONAL) {
      const current = this.chemicals.get(gene.parameters.chemicalType) || 0;
      this.chemicals.set(gene.parameters.chemicalType, 
        current + gene.parameters.expressionStrength);
    }
  }
}
