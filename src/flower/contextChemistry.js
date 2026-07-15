import { Chemical } from './chemical.js';
import { DeterministicRng, stableHashString, structuralKeyOf } from './determinism.js';

export const CONTEXT_CHEMISTRY_VERSION = 'fc-context-2';
export const CONTEXT_SPECIES_LIMIT = 16;

const MIN_QUANTITY = 0.25;

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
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
    mode: 'autoinject',
    fluxRate: Number.isFinite(options.fluxRate) ? clamp01(options.fluxRate) : 0.08,
    species,
    generation: {
      seed: String(seed),
      speciationLaw: 'bond-stability-v1',
      initialInventory: compactInventory(initialInventory),
      residualInventory: compactInventory(residual),
    },
  };
}

export function contextSpecies(sourceOrContract = []) {
  if (Array.isArray(sourceOrContract)) return sourceOrContract;
  return sourceOrContract?.species || sourceOrContract?.source || [];
}

export function contextSourceFromContract(contract) {
  const metadata = {
    version: contract?.version || CONTEXT_CHEMISTRY_VERSION,
    mode: String(contract?.mode || 'autoinject'),
    fluxRate: clamp01(Number(contract?.fluxRate) || 0),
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
    mode: String(metadata.mode || 'autoinject'),
    fluxRate: clamp01(Number(metadata.fluxRate) || 0),
    species,
  };
}
