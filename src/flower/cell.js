import { GeneVM } from "./genevm.js";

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
      auxin: Math.random(),
      cytokinin: Math.random(),
      anthocyanin: Math.random(),
      carotenoid: Math.random(),
      chlorophyll: Math.random(),
      betalain: Math.random(),
      flavonol: Math.random(),
      metal_ions: Math.random(),
      ATP: 1.0,
    };

    this.metrics = {
      age: 0,
      organ: null,
      growthStage: 0,
      size: 0.1,
    };

    this.epigenetics = {
      chromatinState: {},
      methylation: Math.random(),
      pH: 8.0,
    };

    this.environment = environment || {
      light: Math.random()+0.5,
      temperature: Math.random()*30+10,
    };
    this.position = position;

    this.vm = new GeneVM(this);
    this.modifyGraph = modifyGraph;
  }

  // Enhanced getColor with more chemical involvement and variability
  getColor() {
    const {
      auxin,
      cytokinin,
      anthocyanin,
      carotenoid,
      chlorophyll,
      betalain,
      flavonol,
      metal_ions,
      ATP,
    } = this.chemicals;
    const { pH, methylation } = this.epigenetics;
    const { light, temperature } = this.environment;

    // Start with a variable baseline (0.1-0.5 range for subtle diversity)
    let r = 0.3;
    let g = 0.3;
    let b = 0.3;

    // Pigment contributions with interactions
    if (anthocyanin > 0) {
      const metalBoost = 1 + metal_ions * 0.3;
      if (pH < 6) r += anthocyanin * metalBoost; // Red in acidic
      else if (pH > 7.5) b += anthocyanin * metalBoost; // Blue in alkaline
      else {
        r += anthocyanin * 0.3 * metalBoost;
        b += anthocyanin * 0.3 * metalBoost;
      } // Purple
    }

    const carotenoidEffect = carotenoid * (1 - cytokinin * 0.5);
    r += carotenoidEffect;
    g += carotenoidEffect * 0.7;

    if (betalain > 0) {
      const atpBoost = 1 + ATP * 0.2;
      r += betalain * 0.9 * atpBoost;
      b += betalain * 0.5 * atpBoost;
    }

    const chlorophyllEffect =
      chlorophyll * (1 - auxin * 0.4) * (1 + light * 0.3);
    if (chlorophyllEffect > anthocyanin + carotenoid) {
      r *= 0.6;
      b *= 0.6;
    }
    g += chlorophyllEffect * 0.5;

    const flavonolEffect = flavonol * (1 - methylation * 0.3);
    r += flavonolEffect * 0.3;
    g += flavonolEffect * 0.3;
    const brightness = 0.8 + flavonolEffect * 0.2 ;
    r *= brightness;
    g *= brightness;
    b *= brightness;

    r += auxin * 0.2 * (temperature > 25 ? 1.2 : 1.0);
    b += cytokinin * 0.2 * (temperature < 15 ? 1.2 : 1.0);

    const energyFactor = 1 + ATP * 0.4;
    r *= energyFactor;
    g *= energyFactor;
    b *= energyFactor;

    const lightFactor = Math.min(1.5, 0.8 + light * 0.5);
    r *= lightFactor;
    g *= lightFactor;
    b *= lightFactor;

    if (temperature < 10) b *= 1.3;
    else if (temperature > 30) r *= 1.3;

    // Calculate opacity (0-1 range initially)
    // Factors: health (ATP), activity (auxin/cytokinin), age (methylation), light exposure
    let a = 0.5; // Initial alpha baseline
    a += ATP * 0.5; // Higher energy → more opaque
    a += (auxin + cytokinin) * 0.5; // Growth activity → more opaque
    a *= 1 - methylation * 0.1; // Methylation (aging) → more translucent
    a *= 1 + this.metrics.size * 2
    a *= 0.5 + light * 0.5; // More light → more opaque (active tissue)
    a = 0.4 + (a / Math.max(a, 1)) * 0.6; // Scale 0-1 to 0.2-1.0

    // Normalize RGB to 0-1
    const maxChannel = Math.max(r, g, b, 1);
    r = r / maxChannel;
    g = g / maxChannel;
    b = b / maxChannel;

    const ageEffect = Math.pow(Math.min( this.metrics.age / 20 , 1 ), 2); //TODO replace with longevity 
    const avg = ( r + g + b) / 3;
    r -= (r-avg) * ageEffect / 2;
    g -= (g-avg) * ageEffect / 2;
    b -= (b-avg) * ageEffect;


    return [r, g, b, a];
  }
  // Unchanged methods (for brevity)
  updateActiveGenes() {
    this.activeGeneIndices = this.genotype.genes.reduce(
      (active, gene, index) => {
        if (typeof gene.isActive === "function" && gene.isActive(this)) {
          active.push(index);
        }
        return active;
      },
      []
    );
  }

  executeGene() {
    if (this.activeGeneIndex >= this.genotype.genes.length) return;
    const gene = this.genotype.genes[this.activeGeneIndex];
    if (gene) this.vm.run(gene);
  }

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
    }
    
    daughter.environment = this.environment;
    daughter.epigenetics = this.epigenetics;

    return daughter;
  }

  executeCellAction(encodedAction) {
    const A = parseInt(encodedAction[0]);
    const B = parseInt(encodedAction[1]);

    const targets = [
      "chemicals.auxin",
      "chemicals.chlorophyll",
      "chemicals.betalain",
      "chemicals.metal_ions",
    ];
    const target = B <= 3 ? targets[B] : null;

    if (!target && B > 3) {
      return B === 8 || B === 9;
    }

    if (!target) return false;

    const interaction = Cell.interactionMap[target.split(".")[1]];
    if (
      !interaction ||
      (interaction.requires && this.chemicals[interaction.requires] <= 0)
    ) {
      return false;
    }

    const effect = interaction.effect * (A - 0.5) * Math.random() * 10;
    if (A === 1) {
      this.chemicals[target.split(".")[1]] = Math.min(
        1.0,
        this.chemicals[target.split(".")[1]] + effect
      );
      if (interaction.requires) this.chemicals[interaction.requires] -= 0.1;
    } else {
      this.chemicals[target.split(".")[1]] = Math.max(
        0.0,
        this.chemicals[target.split(".")[1]] - effect
      );
    }

    return true;
  }

  update() {
    this.metrics.age++;
    this.metrics.size += this.chemicals.auxin * 0.2;

    const { light, temperature } = this.environment;
    const { pH, methylation } = this.epigenetics;

    if (light > 0.5) {
      this.chemicals.chlorophyll = Math.min(
        1.0,
        this.chemicals.chlorophyll + light * 0.002
      );
      this.chemicals.ATP = Math.min(1.0, this.chemicals.ATP + light * 0.03);
    }

    if (temperature > 23) {
      this.chemicals.auxin = Math.min(1.0, this.chemicals.auxin + 0.02);
      this.chemicals.cytokinin -= 0.01;
    } else if (temperature < 15) {
      this.chemicals.cytokinin = Math.min(1.0, this.chemicals.cytokinin + 0.02);
    }

    if (pH < 6.5)
      this.chemicals.anthocyanin = Math.min(
        1.0,
        this.chemicals.anthocyanin + 0.03
      );
    if (pH > 7.5)
      this.chemicals.betalain = Math.min(1.0, this.chemicals.betalain + 0.03);

    this.chemicals.flavonol = Math.max(
      0.0,
      this.chemicals.flavonol - methylation * 0.02
    );
    this.chemicals.ATP = Math.max(0.0, this.chemicals.ATP - 0.01);

    if (this.metrics.age % 1 === 0) {
      this.executeGene();
    }
  }

  apoptosis() {
    this.metrics.size = 0;
    this.activeGeneIndex = this.genotype.genes.length;
    console.log(`Cell ${this.id} underwent apoptosis`);
  }

  static interactionMap = {
    auxin: { requires: "ATP", effect: 0.1 },
    chlorophyll: { requires: "light", effect: 0.1 },
    betalain: { requires: "metal_ions", effect: 0.1 },
    metal_ions: { requires: "ATP", effect: 0.1 },
  };
}
