import { ChemVM } from "./ChemVM.js";
import { Chemical, ChemicalRegistry } from "./chemical.js";

export class Cell {
  constructor(
    id,
    genotype,
    position,
    environment,
    modifyGraph,
    activeGeneIndex,
  ) {
    this.id = id;
    this.genotype = genotype;
    this.activeGeneIndex = activeGeneIndex || 0;

    this.chemicalContext = new Map();
    // Initialize with a few random chemicals, registered in flyweight registry
    for (let i = 0; i < 5; i++) { // Reduced from 100 for more realistic startup
      const chem = new Chemical(`chem_${this.id}_${i}`);
      chem.generateRandom(Math.floor(Math.random() * 5) + 2);
      const registered = ChemicalRegistry.register(chem);
      this.chemicalContext.set(registered.id, {
        chemical: registered,
        amount: Math.random(),
      });
    }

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
      light: Math.random() + 0.5,
      temperature: Math.random() * 30 + 10,
    };
    this.position = position;

    this.modifyGraph = modifyGraph;
  }

  _computeAggregateChemicalProperties() {
    // Cache aggregate properties for ALL chemicals at once
    if (this._chemPropsCache && this.metrics.age === this._chemPropsCacheAge) {
      return this._chemPropsCache;
    }

    let totalAmount = 0;
    let weightedStiffness = 0;
    let weightedFluidity = 0;
    let weightedEnergy = 0;
    let weightedSignal = 0;
    let weightedReactivity = 0;
    let weightedPermeability = 0;
    let weightedStability = 0;

    for (const item of this.chemicalContext.values()) {
      const d = item.chemical.getDescriptor();
      const w = item.amount;

      totalAmount += w;
      
      // Extraction from 64-bit descriptor: O(1) bitwise ops
      weightedStiffness    += (Number((d >> 8n)  & 0xFFn) / 255) * w;
      weightedFluidity     += (Number((d >> 16n) & 0xFFn) / 255) * w;
      weightedEnergy       += (Number((d >> 24n) & 0xFFn) / 255) * w;
      weightedSignal       += (Number((d >> 32n) & 0xFFn) / 255) * w;
      weightedReactivity   += (Number((d >> 40n) & 0xFFn) / 255) * w;
      weightedPermeability += (Number((d >> 48n) & 0xFFn) / 255) * w;
      weightedStability    += (Number((d >> 56n) & 0xFFn) / 255) * w;
    }

    if (totalAmount === 0) totalAmount = 1;

    this._chemPropsCache = {
      totalAmount,
      avgStiffness:    weightedStiffness / totalAmount,
      avgFluidity:     weightedFluidity / totalAmount,
      avgEnergy:       weightedEnergy / totalAmount,
      avgSignal:       weightedSignal / totalAmount,
      avgReactivity:   weightedReactivity / totalAmount,
      avgPermeability: weightedPermeability / totalAmount,
      avgStability:    weightedStability / totalAmount,
      chemCount: this.chemicalContext.size,
    };
    this._chemPropsCacheAge = this.metrics.age;

    return this._chemPropsCache;
  }

  // Enhanced getColor with more chemical involvement and variability
  getColor() {
    const agg = this._computeAggregateChemicalProperties();

    // R: Reactivity + Stability imbalance
    const r = agg.avgReactivity * 0.6 + (1 - agg.avgStability) * 0.4;
    // G: Energy Density + signaling potential
    const g = agg.avgEnergy * 0.7 + agg.avgSignal * 0.3;
    // B: Fluidity + signal complexity
    const b = agg.avgFluidity * 0.6 + agg.avgSignal * 0.4;
    const a = 1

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
      [],
    );
  }

  executeGene() {
    /*
    if (this.activeGeneIndex >= this.genotype.genes.length) return;
    const gene = this.genotype.genes[this.activeGeneIndex];
    if (gene) this.vm.run(gene);
    */
  }

  divide(newId) {
    this.metrics.age = 0;
    this.metrics.size /= 2;
    this.activeGeneIndex++;

    const daughter = new Cell(
      newId,
      this.genotype,
      this.position, // Position should be updated by the caller
      this.environment,
      this.modifyGraph,
      this.activeGeneIndex + 1,
    );

    daughter.metrics.size = this.metrics.size;
    daughter.chemicalContext = new Map();

    for (const [id, item] of this.chemicalContext.entries()) {
      const parentAmount = item.amount / 2;
      const daughterAmount = item.amount / 2;
      item.amount = parentAmount;

      // Share identical instances via Registry
      const registeredChem = ChemicalRegistry.register(item.chemical);
      daughter.chemicalContext.set(registeredChem.id, {
        chemical: registeredChem,
        amount: daughterAmount,
      });
    }

    daughter.epigenetics = { ...this.epigenetics };

    return daughter;
  }

  executeCellAction(encodedAction) {
    // TODO: This is probably deprecated
    /*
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
    */
  }

  update() {
    this.metrics.age++;

    // Execute ChemVM for synthesis
    const vm = new ChemVM(this.chemicalContext);
    const gene =
      this.genotype.genes[this.activeGeneIndex % this.genotype.genes.length];
    if (gene) {
      vm.loadGene(gene.sequence);
      // vm.run();
    }

    // Size increase based on chemical amount (use cached aggregates)
    const agg = this._computeAggregateChemicalProperties();
    this.metrics.size += agg.totalAmount * 0.01;

    // Check division trigger
    if (this.shouldDivide()) {
      // Use cached aggregates instead of recomputing
      const match = `${Math.floor(agg.avgReactivity * 9)},${Math.max(
        0,
        Math.floor(agg.chemCount / 3) - 10,
      )}`;
      const action = [
        agg.avgReactivity > 0.5 ? 1 : 0,
        agg.avgReactivity > 0.6 ? 1 : 0,
        agg.chemCount > 5 ? 1 : 0,
        0,
        0,
        0,
      ].join("");

      // Call modifyGraph (triggers hypergraph rewrite & daughter creation)
      this.modifyGraph({
        type: "applyProceduralRule",
        args: { id: this.id, match, action },
      });
    }

    // Apoptosis
    if (
      this.metrics.size === 0 ||
      this.activeGeneIndex >= this.genotype.genes.length
    ) {
      console.log(`Cell ${this.id} underwent apoptosis`);
    }
  }

  apoptosis() {
    this.metrics.size = 0;
    this.activeGeneIndex = this.genotype.genes.length;
    console.log(`Cell ${this.id} underwent apoptosis`);
  }

  absorbChemicals(externalChemicals, rate) {
    if (!externalChemicals) return;

    for (const [id, externalItem] of externalChemicals.entries()) {
      const d = externalItem.chemical.getDescriptor();
      const permeability = Number((d >> 48n) & 0xFFn) / 255;
      const amountToAbsorb = externalItem.amount * permeability * rate;

      if (amountToAbsorb > 0) {
        const existingItem = this.chemicalContext.get(id);
        if (existingItem) {
          existingItem.amount += amountToAbsorb;
        } else {
          // Re-use registered instance instead of manual clone
          const registered = ChemicalRegistry.register(externalItem.chemical);
          this.chemicalContext.set(id, {
            chemical: registered,
            amount: amountToAbsorb,
          });
        }
        externalItem.amount -= amountToAbsorb;
      }
    }
  }

  signalNeighbors(neighbors) {
    if (!neighbors || neighbors.length === 0) return;

    for (const [id, item] of this.chemicalContext.entries()) {
      const d = item.chemical.getDescriptor();
      const signalStrength = Number((d >> 56n) & 0xFFn) / 255; // Using diffusibility as signalStrength for now
      const diffusibility = signalStrength;

      if (signalStrength > 0.5) {
        const amountToTransfer = item.amount * diffusibility * 0.1;
        if (amountToTransfer > 0) {
          item.amount -= amountToTransfer;
          const amountPerNeighbor = amountToTransfer / neighbors.length;
          
          // Optimization: create transfer map once
          const transferMap = new Map();
          transferMap.set(id, {
            chemical: item.chemical,
            amount: amountPerNeighbor,
          });

          for (const neighbor of neighbors) {
            neighbor.absorbChemicals(transferMap, 1.0);
          }
        }
      }
    }
  }

  computeType() {
    const agg = this._computeAggregateChemicalProperties();

    // Generate a type hash from the average properties
    const hash = [
      agg.avgReactivity,
      agg.avgPolarity,
      agg.avgPH,
      agg.avgStability,
      agg.avgSignalStrength,
      agg.avgViscosity,
    ]
      .map((v) => Math.round(v * 10))
      .join("");

    return `type${hash}`;
  }

  shouldDivide() {
    const agg = this._computeAggregateChemicalProperties();
    return (
      agg.totalAmount > 1.5 &&
      agg.avgReactivity > 0.4 &&
      agg.avgReactivity < 0.7
    );
  }

  getDivisionPattern() {
    const agg = this._computeAggregateChemicalProperties();

    if (agg.avgReactivity > 0.6) {
      return { type: "radial" }; // Grow outwards
    } else {
      return { type: "vertical" }; // Grow upwards
    }
  }

  static interactionMap = {
    auxin: { requires: "ATP", effect: 0.1 },
    chlorophyll: { requires: "light", effect: 0.1 },
    betalain: { requires: "metal_ions", effect: 0.1 },
    metal_ions: { requires: "ATP", effect: 0.1 },
  };
}
