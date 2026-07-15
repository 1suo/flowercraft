import { Chemical } from './chemical.js';
import { Cell } from './cell.js';
import { DeterministicRng, stableHashString, structuralKeyOf } from './determinism.js';

export const CONTEXT_CHEMISTRY_VERSION = 'fc-context-2';
export const CONTEXT_PROBE_VERSION = 'fc-probes-1';
export const CONTEXT_SPECIES_LIMIT = 16;
export const CONTEXT_VOLUME = 1;

const MIN_QUANTITY = 0.25;
const OPERATORS = [
  'BOND_FORM',
  'SYNTHESIS',
  'EXCHANGE',
  'CHARGE_TRANSFER',
  'BOND_BREAK',
  'FRAGMENTATION',
  'NO_OP',
];
const PROBE_DEFINITIONS = Object.freeze([
  { id: 'p0', atoms: [[1, 0, 0, 1]], edges: [] },
  { id: 'p1', atoms: [[1, 255, 255, -1]], edges: [] },
  { id: 'p2', atoms: [[4, 0, 64, 0], [1, 255, 192, 0]], edges: [[0, 1, 0]] },
  { id: 'p3', atoms: [[4, 255, 192, 0], [1, 0, 64, 0]], edges: [[0, 1, 0]] },
  { id: 'p4', atoms: [[2, 64, 64, 0], [2, 128, 128, 0], [2, 224, 192, 0]], edges: [[0, 1, 0], [1, 2, 0], [2, 0, 0]] },
  { id: 'p5', atoms: [[4, 32, 192, 1], [4, 224, 64, -1]], edges: [[0, 1, 1]] },
  { id: 'p6', atoms: [[3, 16, 64, 0], [2, 96, 128, 0], [2, 176, 192, 0], [1, 240, 255, 0]], edges: [[0, 1, 0], [1, 2, 0], [2, 3, 0]] },
  { id: 'p7', atoms: [[4, 128, 128, 0], [1, 0, 64, 0], [1, 80, 64, 0], [1, 176, 192, 0], [1, 255, 255, 0]], edges: [[0, 1, 0], [0, 2, 0], [0, 3, 0], [0, 4, 0]] },
]);
const fingerprintCache = new Map();

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampSigned(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

function weightedChoice(items, weightOf, rng) {
  const total = items.reduce((sum, item) => sum + Math.max(0, weightOf(item)), 0);
  if (total <= 0) return items[0];
  let cursor = rng.next() * total;
  for (const item of items) {
    cursor -= Math.max(0, weightOf(item));
    if (cursor <= 0) return item;
  }
  return items[items.length - 1];
}

function normalizeSource(sourceOrContract = []) {
  const source = Array.isArray(sourceOrContract)
    ? sourceOrContract
    : sourceOrContract?.species || sourceOrContract?.source || [];
  const entriesByStructure = new Map();
  for (const item of source) {
    const quantity = Math.max(0, Number(item?.quantity ?? item?.amount) || 0);
    if (quantity <= 0) continue;
    try {
      const serialized = item?.molecule || item?.chemical || item;
      const chemical = typeof serialized?.interactionWith === 'function'
        ? serialized
        : Chemical.fromSerialized(serialized);
      const key = structuralKeyOf(chemical);
      const existing = entriesByStructure.get(key);
      if (existing) existing.quantity += quantity;
      else entriesByStructure.set(key, { chemical, quantity });
    } catch {
      // Invalid persisted species do not make the remaining context unreadable.
    }
  }
  return [...entriesByStructure.values()]
    .sort((left, right) => structuralKeyOf(left.chemical).localeCompare(structuralKeyOf(right.chemical)));
}

function sparseInventory(rng) {
  const typeCount = 5 + Math.floor(rng.next() * 8);
  const types = new Set();
  while (types.size < typeCount) types.add(Math.floor(rng.next() * 256));
  const weighted = [...types].map((type) => ({ type, weight: 10 ** (rng.next() * 1.5) }));
  const weightTotal = weighted.reduce((sum, item) => sum + item.weight, 0);
  const atomTotal = 48 * (2 ** (rng.next() * 2));
  const inventory = new Float64Array(256);
  for (const item of weighted) inventory[item.type] = atomTotal * item.weight / weightTotal;
  return inventory;
}

function buildMolecule(residual, rng, serial, speciationDrive) {
  const desiredSize = 2 + Math.floor((rng.next() ** 1.4) * 9);
  const nodes = [];
  const edges = [];
  const usedValence = [];
  const atomCounts = new Uint16Array(256);

  for (let index = 0; index < desiredSize; index++) {
    const availableTypes = [];
    for (let type = 0; type < residual.length; type++) {
      if (residual[type] >= (atomCounts[type] + 1) * MIN_QUANTITY) availableTypes.push(type);
    }
    if (!availableTypes.length) break;
    const anchors = nodes
      .map((node, nodeIndex) => ({ nodeIndex, free: Chemical.extractValence(node.type) - usedValence[nodeIndex] }))
      .filter((item) => item.free > 0);
    if (index > 0 && !anchors.length) break;

    const type = weightedChoice(availableTypes, (candidate) => (
      Math.sqrt(residual[candidate]) / Math.max(1, (atomCounts[candidate] + 1) ** 1.5)
    ), rng);
    nodes.push({ atomId: index, id: index, type, charge: 0, x: 0, y: 0, z: 0 });
    atomCounts[type]++;
    usedValence.push(0);
    if (index > 0) {
      const anchor = weightedChoice(anchors, (item) => item.free, rng);
      const free = Math.min(anchor.free, Chemical.extractValence(type));
      const order = free > 1 && rng.next() < 0.28
        ? 1 + Math.floor(rng.next() * Math.min(3, free))
        : 1;
      edges.push([anchor.nodeIndex, index, order - 1]);
      usedValence[anchor.nodeIndex] += order;
      usedValence[index] += order;
    }
  }

  if (!nodes.length) return null;
  if (nodes.length > 1 && rng.next() < 0.42) {
    const ordered = nodes
      .map((node, index) => ({ index, en: Chemical.extractEN(node.type) }))
      .sort((left, right) => left.en - right.en || left.index - right.index);
    const positive = ordered[0]?.index;
    const negative = ordered[ordered.length - 1]?.index;
    if (positive !== negative) {
      nodes[positive].charge = 1;
      nodes[negative].charge = -1;
    }
  }

  const chemical = new Chemical(`ctx_${serial}`);
  chemical.nodes = nodes;
  chemical.edges = edges;
  chemical.initTopology();
  const formationThreshold = 0.34 - clamp01(speciationDrive) * 0.18;
  for (let pass = 0; pass < nodes.length * 2; pass++) {
    const candidates = [];
    for (let left = 0; left < nodes.length; left++) {
      if ((chemical.topology[left]?.freeValence || 0) < 1) continue;
      for (let right = left + 1; right < nodes.length; right++) {
        if ((chemical.topology[right]?.freeValence || 0) < 1) continue;
        if (chemical.topology[left]?.adj?.has(right)) continue;
        const stability = Chemical.bondEnergy(nodes[left], nodes[right], 0);
        const score = stability + rng.next() * 0.015;
        if (score >= formationThreshold) candidates.push({ left, right, score });
      }
    }
    candidates.sort((left, right) => right.score - left.score
      || left.left - right.left || left.right - right.right);
    const selected = candidates[0];
    if (!selected || !chemical.addEdgeIncremental(selected.left, selected.right, 0)) break;
  }
  chemical.id = `ctx_${stableHashString(structuralKeyOf(chemical))}`;
  return { chemical, atomCounts };
}

export function atomInventoryOf(sourceOrContract = []) {
  const inventory = new Float64Array(256);
  for (const { chemical, quantity } of normalizeSource(sourceOrContract)) {
    for (const node of chemical.nodes) inventory[node.type & 0xff] += quantity;
  }
  return inventory;
}

export function generateContextContract(seed, options = {}) {
  const rng = new DeterministicRng(`context:${seed}`);
  const initialInventory = sparseInventory(rng);
  const residual = Float64Array.from(initialInventory);
  const candidates = [];
  const structuralKeys = new Set();
  const speciesLimit = Math.max(1, Math.min(
    CONTEXT_SPECIES_LIMIT,
    Math.round(options.speciesLimit || CONTEXT_SPECIES_LIMIT),
  ));

  for (let attempt = 0; attempt < speciesLimit * 10 && candidates.length < speciesLimit; attempt++) {
    const built = buildMolecule(initialInventory, rng, attempt, rng.next());
    if (!built) break;
    const key = structuralKeyOf(built.chemical);
    if (structuralKeys.has(key)) continue;
    structuralKeys.add(key);
    candidates.push({ ...built, weight: 10 ** (rng.next() * 2) });
  }

  let allocatedCandidates = candidates;
  let allocationScale = 0;
  while (allocatedCandidates.length) {
    const requestedInventory = new Float64Array(256);
    for (const candidate of allocatedCandidates) {
      for (let type = 0; type < candidate.atomCounts.length; type++) {
        requestedInventory[type] += candidate.atomCounts[type] * candidate.weight;
      }
    }
    allocationScale = Infinity;
    for (let type = 0; type < requestedInventory.length; type++) {
      if (requestedInventory[type] > 0) {
        allocationScale = Math.min(allocationScale, initialInventory[type] / requestedInventory[type]);
      }
    }
    allocationScale = Number.isFinite(allocationScale) ? allocationScale * 0.94 : 0;
    const viable = allocatedCandidates.filter((candidate) => candidate.weight * allocationScale >= MIN_QUANTITY);
    if (viable.length === allocatedCandidates.length) break;
    allocatedCandidates = viable.length
      ? viable
      : [allocatedCandidates.slice().sort((left, right) => right.weight - left.weight)[0]];
  }
  const species = [];
  for (const candidate of allocatedCandidates) {
    const quantity = Math.floor(candidate.weight * allocationScale * 1e6) / 1e6;
    if (quantity < MIN_QUANTITY) continue;
    for (let type = 0; type < candidate.atomCounts.length; type++) {
      if (candidate.atomCounts[type]) residual[type] -= quantity * candidate.atomCounts[type];
    }
    species.push({ molecule: candidate.chemical.serialize(), quantity, amount: quantity });
  }

  const compactInventory = (inventory) => Array.from(inventory, (quantity, type) => ({ type, quantity }))
    .filter((item) => item.quantity > 1e-9)
    .map((item) => ({ type: item.type, quantity: +item.quantity.toFixed(6) }));
  return {
    version: CONTEXT_CHEMISTRY_VERSION,
    seed: String(seed),
    volume: CONTEXT_VOLUME,
    mode: 'autoinject',
    fluxRate: Number.isFinite(options.fluxRate) ? clamp01(options.fluxRate) : 0.08,
    speciationLaw: 'bond-stability-v1',
    species,
    initialInventory: compactInventory(initialInventory),
    residualInventory: compactInventory(residual),
    formalCharge: 0,
  };
}

function fixedProbes() {
  return PROBE_DEFINITIONS.map((definition) => {
    const chemical = new Chemical(`probe_${definition.id}`);
    chemical.nodes = definition.atoms.map(([valence, enByte, radiusByte, charge], index) => ({
      atomId: index,
      id: index,
      type: Chemical.composeAtomType({ valence, enByte, radiusByte }),
      charge,
      x: 0,
      y: 0,
      z: 0,
    }));
    chemical.edges = definition.edges.map((edge) => [...edge]);
    chemical.initTopology();
    return { ...definition, chemical };
  });
}

function trajectoryResponse(entries, probe = null, steps = 12) {
  const cell = new Cell(
    0,
    null,
    { x: 0, y: 0 },
    { light: 1, temperature: 25 },
    () => ({ success: false }),
    0,
    0,
    () => new Array(8).fill(0),
  );
  const sourceLimit = CONTEXT_SPECIES_LIMIT - 1;
  const source = entries
    .slice()
    .sort((left, right) => right.quantity - left.quantity
      || structuralKeyOf(left.chemical).localeCompare(structuralKeyOf(right.chemical)))
    .slice(0, sourceLimit);
  for (const entry of source) cell.storeChemical(entry.chemical, entry.quantity);
  if (probe) cell.storeChemical(probe, 2);

  const counts = new Map();
  const activation = [];
  const deltaEnergy = [];
  const extent = [];
  for (let step = 0; step < steps; step++) {
    cell.metrics.age = step * 6;
    const reaction = cell.requestReaction(null);
    const operator = reaction?.operator || 'NO_OP';
    counts.set(operator, (counts.get(operator) || 0) + 1);
    if (!reaction) continue;
    activation.push(reaction.activation || 0);
    deltaEnergy.push(reaction.deltaE || 0);
    extent.push(reaction.extent || 0);
  }
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  return [
    ...OPERATORS.map((operator) => (counts.get(operator) || 0) / steps),
    activation.length / steps,
    clamp01(mean(activation)),
    clampSigned(mean(deltaEnergy)),
    clamp01(mean(extent)),
  ];
}

export function contextReactionFingerprint(sourceOrContract = []) {
  const entries = normalizeSource(sourceOrContract);
  const metadata = contextSpecies(sourceOrContract).find((item) => item?.context)?.context;
  const volume = Math.max(
    1e-9,
    Number(sourceOrContract?.volume ?? metadata?.volume) || CONTEXT_VOLUME,
  );
  const totalQuantity = entries.reduce((sum, entry) => sum + entry.quantity, 0);
  const sourceHash = stableHashString(entries
    .map((entry) => `${structuralKeyOf(entry.chemical)}:${entry.quantity.toFixed(6)}`)
    .sort()
    .join('|'));
  const cacheKey = `${CONTEXT_PROBE_VERSION}:${volume}:${sourceHash}`;
  if (fingerprintCache.has(cacheKey)) return fingerprintCache.get(cacheKey);
  const concentrations = entries.map((entry) => entry.quantity / volume);
  const baseline = trajectoryResponse(entries);
  const probeBlocks = [];
  for (const probe of fixedProbes()) {
    const exposed = trajectoryResponse(entries, probe.chemical);
    const delta = exposed.map((value, index) => value - baseline[index]);
    probeBlocks.push({
      id: probe.id,
      vector: delta,
      response: exposed,
      preview: [
        clamp01(exposed[7]),
        clamp01(0.5 + (exposed[0] + exposed[1] - exposed[4] - exposed[5]) / 2),
        clamp01(exposed[2] + exposed[3]),
        clamp01(0.5 - exposed[9] / 2),
      ],
    });
  }

  const vector = [
    totalQuantity / (totalQuantity + 32),
    entries.length / CONTEXT_SPECIES_LIMIT,
    concentrations.length ? Math.min(...concentrations) / (Math.min(...concentrations) + 8) : 0,
    concentrations.length ? Math.max(...concentrations) / (Math.max(...concentrations) + 8) : 0,
    ...baseline,
    ...probeBlocks.flatMap((block) => block.vector),
  ];
  const fingerprint = {
    version: CONTEXT_PROBE_VERSION,
    vector,
    probes: probeBlocks,
    sourceHash,
  };
  fingerprintCache.set(cacheKey, fingerprint);
  if (fingerprintCache.size > 128) fingerprintCache.delete(fingerprintCache.keys().next().value);
  return fingerprint;
}

export function contextResponseClass(fingerprint) {
  const totals = new Float64Array(6);
  for (const block of (fingerprint?.probes || []).slice(0, 4)) {
    const response = block.response || block.vector || [];
    for (let index = 0; index < totals.length; index++) totals[index] += Math.max(0, response[index] || 0);
  }
  const ordered = [...totals]
    .map((value, index) => ({ value, index }))
    .sort((left, right) => right.value - left.value || left.index - right.index);
  const dominant = ordered[0].index;
  const labels = ['Joining', 'Merging', 'Exchanging', 'Charge-shifting', 'Cleaving', 'Fragmenting'];
  const strength = ordered[0].value || 0;
  const margin = strength - (ordered[1]?.value || 0);
  if (strength <= 0.04) return { id: 'quiet', label: 'Quiet', confidence: clamp01(1 - strength * 4) };
  if (margin <= 0.04) return { id: 'mixed', label: 'Mixed', confidence: clamp01(margin * 4) };
  return {
    id: OPERATORS[dominant].toLowerCase(),
    label: labels[dominant],
    confidence: clamp01(margin / 4),
  };
}

export function contextSpecies(sourceOrContract = []) {
  if (Array.isArray(sourceOrContract)) return sourceOrContract;
  return sourceOrContract?.species || sourceOrContract?.source || [];
}

export function contextSourceFromContract(contract) {
  const metadata = {
    version: contract?.version || CONTEXT_CHEMISTRY_VERSION,
    seed: String(contract?.seed || ''),
    volume: Math.max(1e-9, Number(contract?.volume) || CONTEXT_VOLUME),
    mode: String(contract?.mode || 'autoinject'),
    fluxRate: clamp01(Number(contract?.fluxRate) || 0),
    speciationLaw: String(contract?.speciationLaw || ''),
    formalCharge: Number(contract?.formalCharge) || 0,
    initialInventory: contract?.initialInventory || [],
    residualInventory: contract?.residualInventory || [],
  };
  return contextSpecies(contract).map((item, index) => ({
    molecule: item.molecule || item.chemical || item,
    amount: Math.max(0, Number(item.quantity ?? item.amount) || 0),
    quantity: Math.max(0, Number(item.quantity ?? item.amount) || 0),
    ...(index === 0 ? { context: metadata } : {}),
  }));
}

export function contextContractFromSource(source = []) {
  const species = contextSpecies(source).map((item) => ({
    molecule: item.molecule || item.chemical || item,
    amount: Math.max(0, Number(item.quantity ?? item.amount) || 0),
    quantity: Math.max(0, Number(item.quantity ?? item.amount) || 0),
  }));
  const metadata = contextSpecies(source).find((item) => item?.context)?.context || {};
  return {
    version: metadata.version || 'fc-context-1',
    seed: String(metadata.seed || ''),
    volume: Math.max(1e-9, Number(metadata.volume) || CONTEXT_VOLUME),
    mode: String(metadata.mode || 'autoinject'),
    fluxRate: clamp01(Number(metadata.fluxRate) || 0),
    speciationLaw: String(metadata.speciationLaw || 'legacy-explicit-species'),
    formalCharge: Number(metadata.formalCharge) || 0,
    initialInventory: metadata.initialInventory || Array.from(atomInventoryOf(species), (quantity, type) => ({ type, quantity }))
      .filter((item) => item.quantity > 1e-9),
    residualInventory: metadata.residualInventory || [],
    fingerprint: metadata.fingerprint || null,
    responseClass: metadata.responseClass || null,
    species,
  };
}
