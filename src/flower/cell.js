import { GeneVM } from "./genevm.js";

export class Cell {
  constructor(id, genotype, position, environment, modifyGraph, activeGeneIndex) {
    this.id = id;
    this.genotype = genotype;
    this.activeGeneIndex = activeGeneIndex || 0;

    // Chemicals with initial values (0-1 range where applicable)
    this.chemicals = {
      auxin: 1.0,
      cytokinin: 1.0,
      anthocyanin: 0.0,
      carotenoid: 0.5,
      chlorophyll: 0.0,
      betalain: 1.0,
      flavonol: 1.0,
      metal_ions: 1.0,
      ATP: 1.0, // Added ATP as an energy resource
    };

    this.metrics = {
      age: 0,
      organ: null,
      growthStage: 0,
      size: 0.0,
    };

    this.epigenetics = {
      chromatinState: {},
      methylation: 0.0, // Initialized as a float (0-1 range)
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

  // Calculate RGB color based on pigments and environmental factors
  getColor() {
    const { anthocyanin, carotenoid, chlorophyll, betalain, flavonol, metal_ions } = this.chemicals;
    const { pH } = this.epigenetics;
    const { light, temperature } = this.environment;

    let r = 0.5, g = 0.5, b = 0.5;

    // Anthocyanin: pH-dependent color
    if (anthocyanin > 0) {
      if (pH < 6) r += anthocyanin;           // Red in acidic
      else if (pH > 7.5) b += anthocyanin;    // Blue in alkaline
      else { r += anthocyanin * 0.5; b += anthocyanin * 0.5; } // Purple in neutral
    }

    // Carotenoid: Yellow-orange
    r += carotenoid;
    g += carotenoid * 0.6;

    // Betalain: Vivid red-purple
    if (betalain > 0) {
      r += betalain * 0.8;
      b += betalain * 0.4;
    }

    // Chlorophyll: Green dominance
    if (chlorophyll > anthocyanin + carotenoid) {
      r *= 0.5;
      b *= 0.5;
      g += chlorophyll;
    }

    // Flavonol: Brightness boost
    const brightness = 1 + flavonol * 0.5;
    r *= brightness;
    g *= brightness;
    b *= brightness;

    // Environmental adjustments
    r *= 1 + metal_ions * 0.2; // Metal ions deepen reds
    b *= 1 + metal_ions * 0.2; // and blues
    const lightFactor = Math.min(1.5, 0.8 + light * 0.5);
    r *= lightFactor;
    g *= lightFactor;
    b *= lightFactor;
    if (temperature < 10) b *= 1.2;        // Cold → blue shift
    else if (temperature > 30) r *= 1.2;   // Hot → red shift

    // Normalize to 0-1
    const maxChannel = Math.max(r, g, b, 1);
    return [r / maxChannel, g / maxChannel, b / maxChannel];
  }

  // Update active genes (unchanged for now, but simplified)
  updateActiveGenes() {
    this.activeGeneIndices = this.genotype.genes.reduce((active, gene, index) => {
      if (typeof gene.isActive === "function" && gene.isActive(this)) {
        active.push(index);
      }
      return active;
    }, []);
  }

  // Execute the current gene
  executeGene() {
    if (this.activeGeneIndex >= this.genotype.genes.length) return;
    const gene = this.genotype.genes[this.activeGeneIndex];
    if (gene) this.vm.run(gene);
  }

  // Cell division with chemical distribution
  divide(newId) {
    this.metrics.age = 0;
    this.metrics.size /= 2;
    this.activeGeneIndex++;

    const daughter = new Cell(
      newId,
      this.genotype,
      this.position,
      this.environment,
      this.modifyGraph,
      this.activeGeneIndex + 1
    );

    daughter.metrics.size = this.metrics.size;
    daughter.metrics.age = 0;
    daughter.metrics.organ = this.metrics.organ;

    daughter.chemicals = {};
    for (let key in this.chemicals) {
      const amount = this.chemicals[key] * Math.random() * 0.8;
      daughter.chemicals[key] = amount;
      // this.chemicals[key] -= amount;
    }

    return daughter;
  }

  // Execute cell action based on encodedAction (2-bit string from getEncodedCellAction)
  executeCellAction(encodedAction) {
    const A = parseInt(encodedAction[0]); // Amount (0-1 mapped to - 0.5 )
    const B = parseInt(encodedAction[1]); // Target (0-3)

    // Map target based on B (chemical or action)
    const targets = [
      "chemicals.auxin",
      "chemicals.chlorophyll",
      "chemicals.betalain",
      "chemicals.metal_ions"
    ];
    const target = B <= 3 ? targets[B] : null;

    if (!target && B > 3) {
      // Special actions for B > 3
      // if (B === 8 && A) this.divide(Math.max(...this.getAllVertices()) + 1);
      // if (B === 9 && A) this.apoptosis(); // Define apoptosis below
      return B === 8 || B === 9;
    }

    if (!target) return false;

    const interaction = Cell.interactionMap[target.split(".")[1]];
    if (!interaction || (interaction.requires && this.chemicals[interaction.requires] <= 0)) {
      return false;
    }

    // Apply effect based on A (0 = decrease, 1 = increase)
    const effect = interaction.effect * (A - 0.5) * Math.random() * 10;
    if (A === 1) {
      this.chemicals[target.split(".")[1]] = Math.min(1.0, this.chemicals[target.split(".")[1]] + effect);
      if (interaction.requires) this.chemicals[interaction.requires] -= 0.1; // Consume resource
    } else {
      this.chemicals[target.split(".")[1]] = Math.max(0.0, this.chemicals[target.split(".")[1]] - effect);
    }

    return true;
  }

  // Main update cycle
  update() {
    this.metrics.age++;
    this.metrics.size += 0.01; // Gradual growth

    // Chemical updates based on environment and epigenetics
    const { light, temperature } = this.environment;
    const { pH, methylation } = this.epigenetics;

    // Photosynthesis: Light boosts chlorophyll and ATP
    if (light > 0.5) {
      this.chemicals.chlorophyll = Math.min(1.0, this.chemicals.chlorophyll + light * 0.002);
      this.chemicals.ATP = Math.min(1.0, this.chemicals.ATP + light * 0.03);
    }

    // Temperature affects auxin and cytokinin
    if (temperature > 23) {
      this.chemicals.auxin = Math.min(1.0, this.chemicals.auxin + 0.02); // Heat boosts auxin
      this.chemicals.cytokinin -= 0.01; // Cytokinin degrades
    } else if (temperature < 15) {
      this.chemicals.cytokinin = Math.min(1.0, this.chemicals.cytokinin + 0.02); // Cold boosts cytokinin
    }

    // pH influences anthocyanin and betalain
    if (pH < 6.5) this.chemicals.anthocyanin = Math.min(1.0, this.chemicals.anthocyanin + 0.03); // Acidic
    if (pH > 7.5) this.chemicals.betalain = Math.min(1.0, this.chemicals.betalain + 0.03);       // Alkaline

    // Methylation suppresses flavonol production
    this.chemicals.flavonol = Math.max(0.0, this.chemicals.flavonol - methylation * 0.02);

    // ATP decay over time
    this.chemicals.ATP = Math.max(0.0, this.chemicals.ATP - 0.01);

    // Execute gene periodically (e.g., every 10 ticks)
    if (this.metrics.age % 1 === 0) {
      this.executeGene();
    }
  }

  // Placeholder for apoptosis (cell death)
  apoptosis() {
    this.metrics.size = 0;
    this.activeGeneIndex = this.genotype.genes.length; // Stop execution
    console.log(`Cell ${this.id} underwent apoptosis`);
  }

  // Static interaction map for executeCellAction
  static interactionMap = {
    auxin: { requires: "ATP", effect: 0.1 },
    chlorophyll: { requires: "light", effect: 0.1 },
    betalain: { requires: "metal_ions", effect: 0.1 },
    metal_ions: { requires: "ATP", effect: 0.1 }, // Assume ATP for uptake
  };
}
