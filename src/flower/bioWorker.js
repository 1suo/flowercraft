import { Flower } from "./flower.js";
import { Genotype } from "./genotype.js";
import { Chemical, ChemicalRegistry } from "./chemical.js";

let flower = null;

self.onmessage = async (event) => {
  const { type, data } = event.data;

  switch (type) {
    case "init":
      const genotype = Genotype.fromHexString(data.genotypeHex);
      flower = new Flower(genotype);
      sendUpdate();
      break;

    case "grow":
      if (!flower) return;
      const steps = data.steps || 1;
      for (let i = 0; i < steps; i++) {
        flower.grow();
      }
      sendUpdate();
      break;

    case "inject":
      if (!flower) return;
      for (let i = 0; i < data.count; i++) {
        const chem = new Chemical(`injected_${Date.now()}_${i}`);
        chem.generateRandom(2 + Math.floor(Math.random() * 6));
        const registered = ChemicalRegistry.register(chem);
        const existing = flower.externalChemicals.get(registered.id);
        if (existing) existing.amount += data.amount;
        else flower.externalChemicals.set(registered.id, { chemical: registered, amount: data.amount });
      }
      sendUpdate();
      break;
  }
};

function sendUpdate() {
  if (!flower) return;

  const graphData = flower.getGraphData();
  const cellsData = flower.cells.map(c => ({
    id: c.id,
    color: c.getColor(),
    size: c.metrics.size,
    activeGeneIndex: c.activeGeneIndex,
    chemicalContext: Array.from(c.chemicalContext.entries()).map(([id, item]) => [
      id, 
      { 
        notation: item.chemical.generateRationalNotation(0), 
        amount: item.amount 
      }
    ])
  }));

  const externalChems = Array.from(flower.externalChemicals.entries()).map(([id, item]) => [
    id,
    {
      notation: item.chemical.generateRationalNotation(0),
      amount: item.amount
    }
  ]);

  const maxGeneIdx = flower.cells.reduce((max, c) => Math.max(max, c.activeGeneIndex), 0);

  self.postMessage({
    type: "update",
    data: {
      graphData,
      cellsData,
      externalChems,
      stats: {
        age: flower.age,
        population: flower.cells.length,
        maxNodes: flower.graph.MAX_VERTICES,
        geneProgress: flower.genotype.genes.length > 0 ? (maxGeneIdx / flower.genotype.genes.length * 100).toFixed(1) : 0
      }
    }
  });
}
