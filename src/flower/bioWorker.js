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
      } else if (data.molecule) {
        const chem = Chemical.fromSerialized(data.molecule);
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
      const ctxTarget = data.target || 'env';
      console.log(`[bioWorker] Replacing context for ${ctxTarget} with`, data.molecules?.length, 'molecules');
      
      // If replacing environment, we recreate the flower to start fresh
      if (ctxTarget === 'env') {
        const genotypeCtx = flower.genotype;
        flower = new Flower(genotypeCtx);
        // Clear default constructor soup if we are replacing it
        flower.externalChemicals.clear();
      }

      // Inject molecules from saved context
      if (data.molecules && data.molecules.length > 0) {
        data.molecules.forEach(molData => {
          const chem = Chemical.fromSerialized(molData.molecule || molData);
          if (chem) {
            const registered = ChemicalRegistry.register(chem);
            const amt = molData.amount || 1.0;
            
            if (ctxTarget === 'env') {
              flower.externalChemicals.set(registered.id, { chemical: registered, amount: amt });
            } else if (ctxTarget === 'root') {
              const root = flower.cells[0];
              if (root) {
                // Clear root inventory first if this is a "replace"
                if (molData === data.molecules[0]) root.chemicalContext.clear();
                root.chemicalContext.set(registered.id, { chemical: registered, amount: amt });
                root.updateDescriptor();
              }
            }
          }
        });
      }
      
      // Trigger initial growth
      console.log('[bioWorker] Starting initial growth');
      await flower.grow();
      sendUpdate();
      break;
  }
};

function serializeChemicalItem(id, item) {
  const molecule = item.chemical.serialize();
  return [
    id,
    {
      molecule,
      notation: molecule.notation,
      amount: item.amount,
      id: id,
      name: item.chemical.name
    }
  ];
}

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

  const externalChems = Array.from(flower.externalChemicals.entries())
    .map(([id, item]) => serializeChemicalItem(id, item));

  const rootCell = flower.cells[0];
  const rootChems = rootCell
    ? Array.from(rootCell.chemicalContext.entries()).map(([id, item]) => serializeChemicalItem(id, item))
    : [];

  const maxGeneIdx = flower.cells.reduce((max, c) => Math.max(max, c.activeGeneIndex), 0);

  self.postMessage({
    type: "update",
    data: {
      graphData,
      cellsData,
      externalChems,
      rootChems,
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
