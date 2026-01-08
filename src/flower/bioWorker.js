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
        await flower.grow();
      }
      sendUpdate();
      break;
      
    case "getCell":
      if (!flower) return;
      const cell = flower.cellsById.get(data.cellId);
      if (cell) {
        self.postMessage({
          type: "cellData",
          data: cell.toJSON()
        });
      }
      break;

    case "inject":
      if (!flower) return;
      const target = data.target || 'env';
      const amount = data.amount || 1.0;
      
      const injectTo = (chem, amt) => {
        const registered = ChemicalRegistry.register(chem);
        if (target === 'env') {
          const existing = flower.externalChemicals.get(registered.id);
          if (existing) existing.amount += amt;
          else flower.externalChemicals.set(registered.id, { chemical: registered, amount: amt });
        } else if (target === 'root') {
          const root = flower.cells[0];
          if (root) {
            const existing = root.chemicalContext.get(registered.id);
            if (existing) existing.amount += amt;
            else root.chemicalContext.set(registered.id, { chemical: registered, amount: amt });
            root.updateDescriptor();
          }
        }
      };

      if (data.chemId) {
        // Specific chemical (must find it first in registry or external)
        const chem = ChemicalRegistry.get(data.chemId) || (flower.externalChemicals.get(data.chemId)?.chemical);
        if (chem) injectTo(chem, amount);
      } else if (data.notation) {
        // Injection by notation
        const chem = Chemical.fromNotation(data.notation);
        if (chem) injectTo(chem, amount);
      } else {
        // Random chemicals
        for (let i = 0; i < (data.count || 1); i++) {
          const chem = new Chemical(`injected_${Date.now()}_${i}`);
          chem.generateRandom(2 + Math.floor(Math.random() * 6));
          injectTo(chem, amount);
        }
      }
      sendUpdate();
      break;
      
    case "replaceContext":
      if (!flower) return;
      console.log('[bioWorker] Replacing context with', data.molecules?.length, 'molecules');
      // Clear and replace entire chemical context, then regenerate flower
      const genotypeCtx = flower.genotype;
      flower = new Flower(genotypeCtx);
      
      // Inject molecules from saved context
      if (data.molecules && data.molecules.length > 0) {
        data.molecules.forEach(molData => {
          const chem = Chemical.fromNotation(molData.notation);
          if (chem) {
            const registered = ChemicalRegistry.register(chem);
            flower.externalChemicals.set(registered.id, { 
              chemical: registered, 
              amount: molData.amount || 1.0
            });
            console.log('[bioWorker] Added', molData.notation, 'to external chemicals');
          }
        });
      }
      
      // Trigger initial growth
      console.log('[bioWorker] Starting initial growth');
      await flower.grow();
      console.log('[bioWorker] Growth complete, sending update');
      sendUpdate();
      break;
  }
};

function sendUpdate() {
  if (!flower) return;

  const graphData = flower.getGraphData();
  // Only send minimal data for rendering
  const cellsData = flower.cells.map(c => {
    const phys = c.getPhysicalBody();
    return {
      id: c.id,
      color: c.getColor(),
      activeGeneIndex: c.activeGeneIndex,
      mass: phys.mass,
      stiffness: phys.stiffness,
      radius: phys.radius
    };
  });

  const externalChems = Array.from(flower.externalChemicals.entries()).map(([id, item]) => [
    id,
    {
      notation: item.chemical.generateRationalNotation(0),
      amount: item.amount,
      chemical: item.chemical, // Still send chemical object if possible, or notation for reconstruction
      id: id,
      name: item.chemical.name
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
        cellCount: flower.cells.length,
        population: flower.cells.length,
        maxNodes: flower.graph.MAX_VERTICES,
        geneProgress: flower.genotype.genes.length > 0 ? (maxGeneIdx / flower.genotype.genes.length * 100).toFixed(1) : 0
      }
    }
  });
}
