import { Flower } from "./flower.js";
import { Genotype } from "./genotype.js";
import { Chemical, ChemicalRegistry } from "./chemical.js";
import { exportFlowerSnapshot, hydrateFlowerSnapshot } from './specimenSnapshot.js';

let flower = null;

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

function deserializeContextItems(items = []) {
  const list = Array.isArray(items) ? items : [];
  return list
    .map((item) => {
      const chemical = item.chemical
        || (item.molecule ? Chemical.fromSerialized(item.molecule) : null)
        || (item.notation ? Chemical.fromNotation(item.notation) : null);
      return chemical ? {
        chemical,
        amount: item.amount || 1,
        ...(item.context && typeof item.context === 'object' ? { context: item.context } : {}),
      } : null;
    })
    .filter(Boolean);
}

async function growAndStreamUpdates(steps, maxNewCells = null, streamUpdates = true) {
  const normalizedSteps = Math.max(0, Math.round(Number(steps) || 0));
  const hasMaxNewCells = maxNewCells !== null && maxNewCells !== undefined && maxNewCells !== '';
  const normalizedMaxNewCells = hasMaxNewCells && Number.isFinite(Number(maxNewCells))
    ? Math.max(0, Math.round(Number(maxNewCells)))
    : null;
  const startingCells = flower?.cells?.length || 0;
  let capacityBlockedRequired = 0;
  if (!flower || normalizedSteps <= 0) {
    sendUpdate();
    self.postMessage({ type: 'growComplete', data: { age: flower?.age || 0, cellCount: flower?.cells?.length || 0, actualCells: 0 } });
    return;
  }

  for (let i = 0; i < normalizedSteps; i++) {
    const actualCells = flower.cells.length - startingCells;
    const remainingCells = normalizedMaxNewCells === null ? null : normalizedMaxNewCells - actualCells;
    if (remainingCells !== null && remainingCells <= 0) break;
    const growth = await flower.grow(remainingCells === null ? undefined : { maxNewCells: remainingCells });
    capacityBlockedRequired = Math.max(capacityBlockedRequired, Number(growth?.capacityBlockedRequired) || 0);
    if (streamUpdates) {
      sendUpdate();
      await nextTask();
    }
  }
  if (!streamUpdates) {
    sendUpdate();
  }
  self.postMessage({
    type: 'growComplete',
    data: { age: flower.age, cellCount: flower.cells.length, actualCells: Math.max(0, flower.cells.length - startingCells), capacityBlockedRequired },
  });
}

self.onmessage = async (event) => {
  const { type, data } = event.data;

  switch (type) {
    case "initSnapshot":
      flower = hydrateFlowerSnapshot(data.snapshot);
      sendUpdate();
      self.postMessage({ type: 'growComplete', data: { age: flower.age, cellCount: flower.cells.length, actualCells: 0 } });
      break;

    case "getSnapshot":
      if (!flower) return;
      self.postMessage({ type: 'snapshot', data: { requestId: data.requestId, snapshot: exportFlowerSnapshot(flower), graphData: flower.getGraphData() } });
      break;

    case "init":
      const genotype = Genotype.fromHexString(data.genotypeHex);
      flower = new Flower(genotype, {
        contextMode: data.contextMode,
        contextFluxRate: data.contextFluxRate,
        defaultContextAmount: data.defaultContextAmount,
        defaultContextCount: data.defaultContextCount,
        contextSource: deserializeContextItems(data.contextSource),
      });
      const initialGrowSteps = Math.max(0, Math.round(Number(data.initialGrowSteps) || 0));
      const initStreamUpdates = data.streamUpdates !== false;
      if (initialGrowSteps > 0 && initStreamUpdates) sendUpdate();
      await growAndStreamUpdates(initialGrowSteps, null, initStreamUpdates);
      break;

    case "setContextSettings":
      if (!flower) return;
      flower.setContextSettings(data);
      sendUpdate();
      break;

    case "grow":
      if (!flower) return;
      const steps = data.steps || 1;
      const streamUpdates = data.streamUpdates !== false;
      await growAndStreamUpdates(steps, data.maxNewCells, streamUpdates);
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
          flower.addExternalChemical(registered, amt, Boolean(data.updateSource));
        } else if (target === 'root') {
          const root = flower.cells[0];
          if (root) {
            root.storeChemical(registered, amt);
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

      // Inject molecules from saved context
      const contextItems = deserializeContextItems(data.molecules || []);
      if (ctxTarget === 'env') {
        flower.replaceExternalContext(contextItems);
      } else if (ctxTarget === 'root') {
        const root = flower.cells[0];
        if (root) {
          root.chemicalContext.clear();
          for (const item of contextItems) {
            root.storeChemical(item.chemical, item.amount);
          }
          root.updateDescriptor();
        }
      }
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

function serializePollenParticle(particle) {
  return {
    id: particle.id,
    sourceCellId: particle.sourceCellId,
    moleculeId: particle.moleculeId,
    amount: particle.amount,
    affinity: particle.affinity,
    age: particle.age,
    ttl: particle.ttl,
    offset: particle.offset,
    velocity: particle.velocity,
    color: particle.color,
  };
}

function serializeSeed(seed) {
  return {
    id: seed.id,
    parentFlowerId: seed.parentFlowerId,
    sourceCellId: seed.sourceCellId,
    ageCreated: seed.ageCreated,
    genotypeHex: seed.genotypeHex,
    descriptor: seed.descriptor,
    bloomStrength: seed.bloomStrength,
    reproductivePotential: seed.reproductivePotential,
    offset: seed.offset,
    color: seed.color,
    chemicalContext: seed.chemicalContext,
  };
}

function serializeTransferEvent(event) {
  return {
    sourceCellId: event.sourceCellId,
    targetCellId: event.targetCellId,
    moleculeId: event.moleculeId,
    amount: event.amount,
    intensity: event.intensity,
  };
}

function sendUpdate() {
  if (!flower) return;

  const graphData = flower.getGraphData();
  // Only send minimal data for rendering
  const cellsData = flower.cells.map(c => {
    const chemistryView = c.getChemistryView();
    const phys = c.getPhysicalBody();
    return {
      id: c.id,
      color: c.getColor(chemistryView, { includeRenderTraits: false }),
      chemistryView,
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
      particlesData: flower.particles.map(serializePollenParticle),
      seedsData: flower.seeds.map(serializeSeed),
      transferEvents: (flower.transferEvents || []).map(serializeTransferEvent),
      stats: {
        age: flower.age,
        cellCount: flower.cells.length,
        pollenCount: flower.particles.length,
        seedCount: flower.seeds.length,
        population: flower.cells.length,
        maxNodes: flower.graph.MAX_VERTICES,
        geneProgress: flower.genotype.genes.length > 0 ? (maxGeneIdx / flower.genotype.genes.length * 100).toFixed(1) : 0,
        expressionProgress: flower.getExpressionProgress(),
        expressedGeneCount: flower.expressedGeneIndices.size,
        contextMode: flower.contextMode,
        contextFluxRate: flower.contextFluxRate
      }
    }
  });
}
