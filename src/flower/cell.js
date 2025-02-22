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
      auxin: 1.0,
      cytokinin: 1.0,
      anthocyanin: 0.0,
      carotenoid: 0.5,
      chlorophyll: 0.0,
      betalain: 1.0,
      flavonol: 1.0,
      metal_ions: 1.0,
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
      pH: 7.0,
    };
    this.environment = environment || {
      light: 1.1,
      temperature: 25,
    };
    this.position = position;

    this.vm = new GeneVM();
    this.modifyGraph = modifyGraph;
  }

  getColor() {
    // Extract pigment concentrations (default to 0 if undefined)
    const anthocyanin = this.chemicals.anthocyanin || 0;
    const carotenoid = this.chemicals.carotenoid || 0;
    const chlorophyll = this.chemicals.chlorophyll || 0;
    const betalain = this.chemicals.betalain || 0;
    const flavonol = this.chemicals.flavonol || 0;

    // Environmental factors
    const pH = this.epigenetics.pH || 7.5; // Neutral by default
    const metal = this.chemicals.metal_ions || 0; // Low by default
    const light = this.environment.light || 1; // Normal light level
    const temp = this.environment.temperature || 25; // Normal temp

    // **RGB Contribution from Pigments (0-1 range)**
    let r = 0,
      g = 0,
      b = 0;

    // Anthocyanin - color depends on pH & metals
    if (anthocyanin > 0) {
      if (pH < 6) {
        // Acidic → Red
        r += anthocyanin;
      } else if (pH > 7.5) {
        // Alkaline → Blue
        b += anthocyanin;
      } else {
        // Neutral → Purple
        r += anthocyanin * 0.5;
        b += anthocyanin * 0.5;
      }
    }

    // Carotenoid - produces yellow, orange, red
    r += carotenoid;
    g += carotenoid * 0.6; // Carotenoid has some green component

    // Betalain - similar to anthocyanin but more vivid
    if (betalain > 0) {
      r += betalain * 0.8;
      b += betalain * 0.4;
    }

    // Chlorophyll - Green influence (dominates if strong)
    if (chlorophyll > anthocyanin + carotenoid) {
      r *= 0.5;
      b *= 0.5;
      g += chlorophyll;
    }

    // Flavonol - Brightness enhancer
    const brightness = 1 + flavonol * 0.5;
    r *= brightness;
    g *= brightness;
    b *= brightness;

    // **Environmental Adjustments**
    // Metal ions deepen anthocyanin colors
    r *= 1 + metal * 0.2;
    b *= 1 + metal * 0.2;

    // High light boosts saturation
    const lightFactor = Math.min(1.5, 0.8 + light * 0.5);
    r *= lightFactor;
    g *= lightFactor;
    b *= lightFactor;

    // Temperature shifts color balance
    if (temp < 10) {
      // Cold → more blue
      b *= 1.2;
    } else if (temp > 30) {
      // Hot → more red
      r *= 1.2;
    }

    // Normalize values to max 1.0
    const maxChannel = Math.max(r, g, b, 1); // Avoid division by 0
    r /= maxChannel;
    g /= maxChannel;
    b /= maxChannel;

    return [r, g, b]; // Return array with 0-1 values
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
    this.metrics.age = 0;
    this.metrics.size /= 2;
    this.activeGeneIndex += 1;
    console.log("activeGeneIndex", this.activeGeneIndex);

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

    daughter.chemicals = {};
    for (let key in this.chemicals) {
      const treshold = Math.random() > 0.4;
      let amount = this.chemicals[key] * 0.2;
      daughter.chemicals[key] = treshold ? amount : Math.random();
      this.chemicals[key] -= daughter.chemicals[key];
    }

    return daughter;
  }

  // The main update cycle for the cell.
  update() {
    this.metrics.age++;
    this.chlorophyll *= this.environment.light;
    // if (this.metrics.age % 10 === 0) {
      this.executeGene();
    // }
    // this.updateActiveGenes();
  }
}
