import { Gene } from "./gene.js";
import { GeneType, ExpressionPatternTemplates } from "./geneConstants.js";

export class DNA {
  constructor() {
    this.genes = new Map();
    this.createInitialGenes();
  }

  addGene(name, gene) {
    this.genes.set(name, gene);
  }

  getGene(name) {
    return this.genes.get(name);
  }

  removeGene(name) {
    this.genes.delete(name);
  }

  createInitialGenes() {
    let geneNames = ["APETALA1", "APETALA2", "PISTILLATA", "AGAMOUS"];
    geneNames.forEach((name) => {
      let gene = this.createRandomGene(name);
      this.addGene(name, gene);
    });
  }

  mutate() {
    if (Math.random() < 0.1) {
      // 10% chance to mutate
      let geneNames = Array.from(this.genes.keys());
      let geneToMutate =
        geneNames[Math.floor(Math.random() * geneNames.length)];
      let gene = this.genes.get(geneToMutate).mutate();
      this.genes.set(geneToMutate, gene);
    } else if (Math.random() < 0.01) {
      // 1% chance to add a new gene
      // Logic to add a new gene, possibly from a predefined set or random generation
      let newGene = this.createRandomGene();
      this.addGene(newGene.name, newGene);
    }
  }
}
