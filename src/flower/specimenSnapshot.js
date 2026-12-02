import { Cell } from './cell.js';
import { Chemical, ChemicalRegistry } from './chemical.js';
import { Flower } from './flower.js';
import { Genotype } from './genotype.js';

export const SPECIMEN_SNAPSHOT_VERSION = 1;
export const MORPHOGENESIS_ENGINE_VERSION = 2;
const MAX_CELLS = 30_000;
const MAX_EDGES = 60_000;
const MAX_MOLECULES = 120_000;

const clone = (value) => JSON.parse(JSON.stringify(value));

function serializeChemicalMap(map, registerMolecule) {
  return Array.from(map.entries()).map(([id, item]) => [id, {
    amount: Number(item.amount) || 0,
    moleculeId: registerMolecule(item.chemical),
  }]);
}

function deserializeChemicalMap(entries, molecules) {
  const result = new Map();
  for (const [savedId, item] of Array.isArray(entries) ? entries : []) {
    const serialized = item?.molecule || molecules?.[item?.moleculeId];
    if (!serialized || !Number.isFinite(Number(item.amount))) continue;
    const chemical = ChemicalRegistry.register(Chemical.fromSerialized(serialized));
    result.set(savedId || chemical.id, { chemical, amount: Number(item.amount) });
  }
  return result;
}

function serializeExteriorReservoirs(reservoirs, registerMolecule) {
  return Array.from(reservoirs.entries()).map(([cellId, chemicals]) => ({
    cellId,
    chemicals: serializeChemicalMap(chemicals, registerMolecule),
  }));
}

function deserializeExteriorReservoirs(entries, molecules) {
  const result = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const cellId = Number(entry?.cellId);
    if (!Number.isInteger(cellId) || cellId < 0) continue;
    result.set(cellId, deserializeChemicalMap(entry.chemicals, molecules));
  }
  return result;
}

function serializeCell(cell, registerMolecule) {
  return {
    id: cell.id,
    generation: cell.generation,
    activeGeneIndex: cell.activeGeneIndex,
    expressionCursor: cell.expressionCursor,
    lastExpressionGeneIndex: cell.lastExpressionGeneIndex,
    descriptor: BigInt.asUintN(64, cell.descriptor).toString(16),
    metrics: clone(cell.metrics),
    structuralMass: cell.structuralMass,
    position: clone(cell.position),
    environment: clone(cell.environment),
    synthesisSerial: cell.synthesisSerial,
    pollenAccumulator: cell.pollenAccumulator,
    seedAccumulator: cell.seedAccumulator,
    lastSeedAge: Number.isFinite(cell.lastSeedAge) ? cell.lastSeedAge : null,
    lastReactionAge: Number.isFinite(cell.lastReactionAge) ? cell.lastReactionAge : null,
    lastReactionAttemptAge: Number.isFinite(cell.lastReactionAttemptAge) ? cell.lastReactionAttemptAge : null,
    lastExecution: cell.lastExecution ? clone(cell.lastExecution) : null,
    lastRegulation: cell.lastRegulation ? clone(cell.lastRegulation) : null,
    lastReaction: cell.lastReaction ? clone(cell.lastReaction) : null,
    epigenetic: Array.from(cell.epigenetic || []),
    polarity: clone(cell.polarity || { x: 0, y: 1, z: 0 }),
    membraneGate: Number.isFinite(cell.membraneGate) ? cell.membraneGate : 1,
    polarTransportBias: Number.isFinite(cell.polarTransportBias) ? cell.polarTransportBias : 0,
    boundaryExposure: clone(cell.boundaryExposure || { root: 1, canopy: 0.5, surface: 0.5 }),
    morphogenesis: clone(cell.morphogenesis || { restScale: 1, anisotropy: 0, curvature: 0, divisionAngle: 0 }),
    chemicalContext: serializeChemicalMap(cell.chemicalContext, registerMolecule),
  };
}

export function validateSpecimenSnapshot(value) {
  if (!value || value.version !== SPECIMEN_SNAPSHOT_VERSION) throw new Error('Unsupported specimen snapshot version.');
  if (typeof value.genotypeHex !== 'string' || !value.genotypeHex) throw new Error('Specimen genotype is missing.');
  if (!Array.isArray(value.cells) || !value.cells.length || value.cells.length > MAX_CELLS) throw new Error('Specimen cell count is invalid.');
  if (!Array.isArray(value.graph?.edges) || value.graph.edges.length > MAX_EDGES) throw new Error('Specimen topology is invalid.');
  if (!value.molecules || typeof value.molecules !== 'object' || Object.keys(value.molecules).length > MAX_MOLECULES) throw new Error('Specimen molecule table is invalid.');
  const ids = new Set();
  for (const cell of value.cells) {
    if (!Number.isInteger(cell?.id) || cell.id < 0 || ids.has(cell.id)) throw new Error('Specimen cell ids are invalid.');
    ids.add(cell.id);
  }
  for (const edge of value.graph.edges) {
    if (!Array.isArray(edge) || !edge.length || edge.some((id) => !ids.has(id))) throw new Error('Specimen topology references an unknown cell.');
  }
  for (const entry of Array.isArray(value.exteriorChemicalsByCellId) ? value.exteriorChemicalsByCellId : []) {
    if (!Number.isInteger(entry?.cellId) || !ids.has(entry.cellId)) throw new Error('Specimen exterior chemistry references an unknown cell.');
    if (!Array.isArray(entry.chemicals)) throw new Error('Specimen exterior chemistry is invalid.');
  }
  return value;
}

export function validateSpecimenRecord(value) {
  if (!value || value.version !== SPECIMEN_SNAPSHOT_VERSION) throw new Error('Unsupported specimen record version.');
  const biology = validateSpecimenSnapshot(value.biology);
  const cellIds = new Set(biology.cells.map((cell) => cell.id));
  if (typeof value.relaxation?.topology !== 'string' || !Array.isArray(value.relaxation?.nodes) || !value.relaxation.nodes.length) throw new Error('Specimen relaxation is incomplete.');
  for (const node of value.relaxation.nodes) {
    if (!cellIds.has(node.id) || ![node.x, node.y, node.z, node.vx, node.vy, node.vz].every((item) => Number.isFinite(Number(item)))) {
      throw new Error('Specimen relaxation is invalid.');
    }
  }
  return value;
}

export function validateServerSpecimenRecord(value) {
  if (!value || value.version !== SPECIMEN_SNAPSHOT_VERSION) throw new Error('Unsupported specimen record version.');
  if (Object.prototype.hasOwnProperty.call(value, 'relaxation') || Object.prototype.hasOwnProperty.call(value, 'bakedMesh')) {
    throw new Error('Server specimen records cannot contain relaxed coordinates.');
  }
  validateSpecimenSnapshot(value.biology);
  return value;
}

export function toServerSpecimenRecord(value) {
  const biology = validateSpecimenSnapshot(value?.biology);
  return {
    version: SPECIMEN_SNAPSHOT_VERSION,
    biology: clone(biology),
  };
}

export function exportFlowerSnapshot(flower) {
  flower._syncExternalChemicalsFromExterior?.();
  const molecules = {};
  const registerMolecule = (chemical) => {
    const id = chemical?.id || chemical?.getStructuralKey?.();
    if (!id) throw new Error('Specimen chemical identity is missing.');
    if (!molecules[id]) molecules[id] = chemical.serialize();
    return id;
  };
  const particles = flower.particles.map((particle) => {
    const { chemical, ...state } = particle;
    return { ...clone(state), moleculeId: chemical ? registerMolecule(chemical) : null };
  });
  return validateSpecimenSnapshot({
    version: SPECIMEN_SNAPSHOT_VERSION,
    morphogenesisVersion: MORPHOGENESIS_ENGINE_VERSION,
    genotypeHex: flower.genotype.toHexString(),
    age: flower.age,
    contextMode: flower.contextMode,
    contextFluxRate: flower.contextFluxRate,
    defaultContextAmount: flower.defaultContextAmount,
    defaultContextCount: flower.defaultContextCount,
    usesGeneratedDefaultContext: flower.usesGeneratedDefaultContext,
    molecules,
    externalChemicals: serializeChemicalMap(flower.externalChemicals, registerMolecule),
    contextSource: serializeChemicalMap(flower.contextSource, registerMolecule),
    exteriorChemicalsByCellId: serializeExteriorReservoirs(flower.exteriorChemicalsByCellId || new Map(), registerMolecule),
    graph: {
      edges: flower.graph.snapshot(),
      maxVertexId: flower.graph.maxVertexId,
      rootFrameVertexIds: [...flower.graph.rootFrameVertexIds],
    },
    cells: flower.cells.map((cell) => serializeCell(cell, registerMolecule)),
    expressedGeneIndices: [...flower.expressedGeneIndices],
    particles,
    seeds: clone(flower.seeds),
    nextParticleId: flower.nextParticleId,
    nextSeedId: flower.nextSeedId,
  });
}

export function hydrateFlowerSnapshot(input) {
  const snapshot = validateSpecimenSnapshot(input);
  const genotype = Genotype.fromHexString(snapshot.genotypeHex);
  const flower = new Flower(genotype, {
    contextMode: snapshot.contextMode,
    contextFluxRate: snapshot.contextFluxRate,
    defaultContextAmount: snapshot.defaultContextAmount,
    defaultContextCount: snapshot.defaultContextCount,
  });
  flower.graph.restore(snapshot.graph.edges);
  flower.graph.maxVertexId = Math.max(flower.graph.maxVertexId, Number(snapshot.graph.maxVertexId) || 0);
  flower.graph.rootFrameVertexIds = Array.isArray(snapshot.graph.rootFrameVertexIds) ? [...snapshot.graph.rootFrameVertexIds] : [0];
  flower.cells = snapshot.cells.map((saved) => {
    const cell = new Cell(
      saved.id,
      genotype,
      clone(saved.position || { x: 0, y: 0 }),
      clone(saved.environment || { light: 1, temperature: 25 }),
      flower.modifyGraph.bind(flower),
      saved.activeGeneIndex,
      saved.generation,
      flower.getTopologyContextBytes.bind(flower),
    );
    cell.expressionCursor = Number(saved.expressionCursor) || 0;
    cell.lastExpressionGeneIndex = Number.isInteger(saved.lastExpressionGeneIndex) ? saved.lastExpressionGeneIndex : null;
    cell.metrics = clone(saved.metrics || { age: snapshot.age, mass: 0 });
    cell.structuralMass = Number(saved.structuralMass) || 0;
    cell.synthesisSerial = Number(saved.synthesisSerial) || 0;
    cell.pollenAccumulator = Number(saved.pollenAccumulator) || 0;
    cell.seedAccumulator = Number(saved.seedAccumulator) || 0;
    cell.lastSeedAge = saved.lastSeedAge === null ? -Infinity : Number(saved.lastSeedAge);
    cell.lastReactionAge = saved.lastReactionAge === null ? undefined : Number(saved.lastReactionAge);
    cell.lastReactionAttemptAge = saved.lastReactionAttemptAge === null ? undefined : Number(saved.lastReactionAttemptAge);
    cell.lastExecution = saved.lastExecution ? clone(saved.lastExecution) : null;
    cell.lastRegulation = saved.lastRegulation ? clone(saved.lastRegulation) : null;
    cell.lastReaction = saved.lastReaction ? clone(saved.lastReaction) : null;
    if (Array.isArray(saved.epigenetic)) {
      for (let i = 0; i < cell.epigenetic.length && i < saved.epigenetic.length; i++) {
        cell.epigenetic[i] = Number(saved.epigenetic[i]) || 0;
      }
    }
    if (saved.polarity && typeof saved.polarity === 'object') {
      cell.polarity = {
        x: Number(saved.polarity.x) || 0,
        y: Number.isFinite(Number(saved.polarity.y)) ? Number(saved.polarity.y) : 1,
        z: Number(saved.polarity.z) || 0,
      };
    }
    if (Number.isFinite(Number(saved.membraneGate))) {
      cell.membraneGate = Number(saved.membraneGate);
    }
    if (Number.isFinite(Number(saved.polarTransportBias))) {
      cell.polarTransportBias = Number(saved.polarTransportBias);
    }
    if (saved.boundaryExposure && typeof saved.boundaryExposure === 'object') {
      cell.boundaryExposure = clone(saved.boundaryExposure);
    }
    if (saved.morphogenesis && typeof saved.morphogenesis === 'object') {
      cell.morphogenesis = clone(saved.morphogenesis);
    }
    cell.chemicalContext = deserializeChemicalMap(saved.chemicalContext, snapshot.molecules);
    cell._chemistryRevision++;
    cell.descriptor = BigInt(`0x${saved.descriptor || '0'}`);
    return cell;
  });
  flower.cellsById = new Map(flower.cells.map((cell) => [cell.id, cell]));
  flower.age = Math.max(0, Number(snapshot.age) || 0);
  flower.externalChemicals = deserializeChemicalMap(snapshot.externalChemicals, snapshot.molecules);
  flower.contextSource = deserializeChemicalMap(snapshot.contextSource, snapshot.molecules);
  flower.exteriorChemicalsByCellId = deserializeExteriorReservoirs(snapshot.exteriorChemicalsByCellId, snapshot.molecules);
  const fallbackExterior = flower.externalChemicals.size ? flower.externalChemicals : flower.contextSource;
  for (const cell of flower.cells) {
    if (!flower.exteriorChemicalsByCellId.has(cell.id)) flower._seedExteriorReservoir(cell.id, fallbackExterior);
  }
  flower._syncExternalChemicalsFromExterior();
  flower.usesGeneratedDefaultContext = Boolean(snapshot.usesGeneratedDefaultContext);
  flower.expressedGeneIndices = new Set(snapshot.expressedGeneIndices || []);
  flower.particles = (snapshot.particles || []).map((particle) => ({
    ...clone(particle),
    chemical: (particle.chemical || snapshot.molecules?.[particle.moleculeId])
      ? ChemicalRegistry.register(Chemical.fromSerialized(particle.chemical || snapshot.molecules[particle.moleculeId]))
      : null,
  }));
  flower.seeds = clone(snapshot.seeds || []);
  flower.nextParticleId = Math.max(0, Number(snapshot.nextParticleId) || 0);
  flower.nextSeedId = Math.max(0, Number(snapshot.nextSeedId) || 0);
  flower.topologyContextCache.clear();
  flower._refreshIdentity();
  return flower;
}

export function createGardenSeedSnapshot(input) {
  const snapshot = validateSpecimenSnapshot(input);
  const genotype = Genotype.fromHexString(snapshot.genotypeHex);
  const source = deserializeChemicalMap(snapshot.contextSource, snapshot.molecules);
  const flower = new Flower(genotype, {
    contextMode: snapshot.contextMode,
    contextFluxRate: snapshot.contextFluxRate,
    defaultContextAmount: snapshot.defaultContextAmount,
    defaultContextCount: snapshot.defaultContextCount,
    preserveContextAmounts: true,
    contextSource: [...source.values()].map(({ chemical, amount }) => ({ chemical, amount })),
  });
  flower.usesGeneratedDefaultContext = Boolean(snapshot.usesGeneratedDefaultContext);
  flower._refreshIdentity();
  return exportFlowerSnapshot(flower);
}
