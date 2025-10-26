import { ChemVM } from "./ChemVM.js";
import { Chemical } from "./chemical.js";

export class Cell {
  constructor(
    id,
    genotype,
    position,
    environment,
    modifyGraph,
    activeGeneIndex,
  ) {
    console.log("this", this);
    this.id = id;
    this.genotype = genotype;
    this.activeGeneIndex = activeGeneIndex || 0;

    this.chemicalContext = new Map();
    // Initialize with a few random chemicals
    for (let i = 0; i < 100; i++) {
      const chem = new Chemical(`chem_${this.id}_${i}`);
      chem.generateRandom(Math.floor(Math.random() * 5) + 2);
      this.chemicalContext.set(chem.id, {
        chemical: chem,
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
    let weightedReactivity = 0;
    let weightedPolarity = 0;
    let weightedStability = 0;
    let weightedPH = 0;
    let weightedViscosity = 0;
    let weightedPermeability = 0;
    let weightedDiffusibility = 0;
    let weightedSignalStrength = 0;

    for (const item of this.chemicalContext.values()) {
      const props = item.chemical.deriveMolecularProperties();
      const w = item.amount;

      totalAmount += w;
      weightedReactivity += (props.reactivity || 0) * w;
      weightedPolarity += (props.polarity || 0) * w;
      weightedStability += (props.stability || 0) * w;
      weightedPH += (props.pHAnalogue || 0.5) * w;
      weightedViscosity += (props.viscosity || 0) * w;
      weightedPermeability += (props.permeability || 0) * w;
      weightedDiffusibility += (props.diffusibility || 0) * w;
      weightedSignalStrength += (props.signalStrength || 0) * w;
    }

    if (totalAmount === 0) totalAmount = 1;

    this._chemPropsCache = {
      totalAmount,
      avgReactivity: weightedReactivity / totalAmount,
      avgPolarity: weightedPolarity / totalAmount,
      avgStability: weightedStability / totalAmount,
      avgPH: weightedPH / totalAmount,
      avgViscosity: weightedViscosity / totalAmount,
      avgPermeability: weightedPermeability / totalAmount,
      avgDiffusibility: weightedDiffusibility / totalAmount,
      avgSignalStrength: weightedSignalStrength / totalAmount,
      chemCount: this.chemicalContext.size,
    };
    this._chemPropsCacheAge = this.metrics.age;

    return this._chemPropsCache;
  }

  // Enhanced getColor with more chemical involvement and variability
  getColor() {
    const agg = this._computeAggregateChemicalProperties();

    const r = agg.avgReactivity * 0.7 + (1 - agg.avgStability) * 0.3;
    const g = (1 - Math.abs(agg.avgPH - 0.5) * 2) * 0.8; // Green for neutral pH
    const b = agg.avgPolarity * 0.6 + agg.avgViscosity * 0.4;
    // const a = Math.min(1, agg.totalAmount * 0.5 + this.metrics.size * 0.5);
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
    // TODO: Rewrite to use ChemVM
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

      const daughterChemical = item.chemical.clone();
      daughter.chemicalContext.set(daughterChemical.id, {
        chemical: daughterChemical,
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
      const props = externalItem.chemical.deriveMolecularProperties();
      const amountToAbsorb = externalItem.amount * props.permeability * rate;

      if (amountToAbsorb > 0) {
        const existingItem = this.chemicalContext.get(id);
        if (existingItem) {
          existingItem.amount += amountToAbsorb;
        } else {
          this.chemicalContext.set(id, {
            chemical: externalItem.chemical.clone(),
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
      const props = item.chemical.deriveMolecularProperties();
      if (props.signalStrength > 0.5) {
        const amountToTransfer = item.amount * props.diffusibility * 0.1; // 0.1 is a scaling factor
        if (amountToTransfer > 0) {
          item.amount -= amountToTransfer;
          const amountPerNeighbor = amountToTransfer / neighbors.length;
          for (const neighbor of neighbors) {
            // Create a map for each neighbor to absorb
            const transferMap = new Map();
            transferMap.set(id, {
              chemical: item.chemical,
              amount: amountPerNeighbor,
            });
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
