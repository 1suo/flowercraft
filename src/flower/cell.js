import { GeneVM } from "./genevm";

export class Cell {
  constructor(
    id,
    genotype,
    position,
    environment,
    modifyGraph,
    activeGeneIndex
  ) {
    this.id = id;
    this.genotype = genotype;
    this.activeGeneIndex = activeGeneIndex || 0;
    this.chemicals = {
      auxin: 0.0,
      cytokinin: 0.0,
      pigment: 0.0,
      growth: 0.0,
    };
    this.metrics = {
      age: 0,
      organ: null,
      growthStage: 0,
      size: 0.0,
    };
    this.epigenetics = {
      chromatinState: {},
      methylation: null,
    };
    this.environment = environment || {
      light: 1.0,
      temperature: 25,
    };
    this.position = position;

    this.vm = new GeneVM();
    this.modifyGraph = modifyGraph;
  }

  // Update the list of active genes based on current cell state.
  // For a realistic simulation, this could be based on epigenetic marks,
  // chemical gradients, and the cell's developmental phase.
  updateActiveGenes() {
    // Example: filter genotype genes based on a condition function provided by each gene.
    this.activeGeneIndices = this.genotype.genes.reduce(
      (active, gene, index) => {
        // Each gene may define its own isActive method.
        if (typeof gene.isActive === "function" && gene.isActive(this)) {
          active.push(index);
        }
        return active;
      },
      []
    );
  }

  executeGene() {
    if (this.activeGeneIndex >= this.genotype.genes.length) {
      return;
    }
    const gene = this.genotype.genes[this.activeGeneIndex];
    if (gene) {
      this.vm.sequence = gene.sequence;
      this.vm.run(this);
    }
  }

  divide(newId) {
    let daughter = new Cell(
      newId,
      this.genotype,
      this.position,
      this.environment,
      this.modifyGraph,
      this.activeGeneIndex + 1
    );
    daughter.metrics.size = this.metrics.size / 2;
    daughter.metrics.age = 0;
    daughter.metrics.organ = this.metrics.organ;
    this.metrics.age = 0;
    this.metrics.size /= 2;
    this.activeGeneIndex += 1;
    return daughter;
  }

  // The main update cycle for the cell.
  update() {
    this.metrics.age++;
    this.executeGene();
    // this.updateActiveGenes();
  }
}
