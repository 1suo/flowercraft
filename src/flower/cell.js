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

    this.vm = new GeneVM(this);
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
      this.vm.run(gene);
    }
  }

  divide(newId) {
    this.metrics.age = 0;
    this.metrics.size /= 2;
    this.activeGeneIndex += 1;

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
      const treshold = Math.random() > 0.8;
      let amount = this.chemicals[key] * 0.5;
      daughter.chemicals[key] = treshold ? amount : Math.random();
      this.chemicals[key] -= amount;
    }

    return daughter;
  }

  executeCellAction(encodedAction) {
    let A = parseInt(encodedAction[0]); // Target
    let B = parseInt(encodedAction[1]); // Action

    let target;
    
    // Map target type
    switch (A) {
        case 1: target = "chemicals.auxin"; break;
        case 2: target = "epigenetics.methylation"; break;
        case 3: target = "metrics.growthStage"; break;
        case 4: target = "metrics.organ"; break;
        case 5: target = "cellDivision"; break;
        case 6: target = "apoptosis"; break;
        case 7: target = "chemicals.chlorophyll"; break;
        case 8: target = "chemicals.betalain"; break;
        case 9: target = "chemicals.metal_ions"; break;
    }

    if (!target) return false;

    let interaction = interactionMap[target.split(".")[1]];
    if (!interaction) return false;

    let required = interaction.requires;
    let effect = interaction.effect;

    // Check if required resource is available
    if (required && this.chemicals[required] <= 0) return false;

    // Apply action
    switch (B) {
        case 1: this.chemicals[target] += effect; break;
        case 2: this.chemicals[target] = Math.max(0, this[target] - effect); break;
        case 3: this.chemicals[target] = 1.0; break;
        case 4: this.blockResource(target); break;
        case 5: this.chemicals[target] = "leaf"; break; // Example differentiation
        case 6: this.storeForLater(target); break;
        case 7: this.signalNeighbors(target); break;
        case 8: this.transferToNeighbor(target); break;
        case 9: this.convertResource(target, required); break;
    }

    return true;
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

  static interactionMap = {
    auxin: { requires: "ATP", effect: +0.1 },
    methylation: { requires: "cytokinin", effect: -0.1 },
    growthStage: { requires: "auxin", effect: +1 },
    differentiation: { requires: "hormones", effect: "organ change" },
    cellDivision: { requires: "ATP", effect: "new cell" },
    apoptosis: { requires: "low auxin", effect: "cell death" },
    chlorophyll: { requires: "light", effect: +0.1 },
    betalain: { requires: "metal ions", effect: +0.1 },
    metalIons: { requires: "soil nutrients", effect: +0.1 },
  };
}
