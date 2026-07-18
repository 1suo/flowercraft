import { Chemical } from './chemical.js';
import { DeterministicRng, stableHashString, structuralKeyOf } from './determinism.js';

export const CONTEXT_CHEMISTRY_VERSION = 'fc-context-3';
export const CONTEXT_SOURCE_ENTRY_LIMIT = 64;
export const CONTEXT_MATTER_BASIS = 'atom-count-v1';
export const DEFAULT_CONTEXT_TOTAL_MATTER = 48;
export const MAX_CONTEXT_TOTAL_MATTER = 64;

const MAX_MOLECULE_BATCH_QUANTITY = 4;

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

function normalizedTotalMatter(value) {
  if (value === undefined) return DEFAULT_CONTEXT_TOTAL_MATTER;
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_CONTEXT_TOTAL_MATTER) {
    throw new RangeError(`totalMatter must be an integer from 1 to ${MAX_CONTEXT_TOTAL_MATTER}`);
  }
  return value;
}

function sparseInventory(rng, totalMatter) {
  const typeCount = Math.min(totalMatter, 4 + Math.floor(rng.next() * 5));
  const types = new Set();
  while (types.size < typeCount) types.add(Math.floor(rng.next() * 256));
  const weighted = [...types].map((type) => ({ type, weight: 10 ** (rng.next() * 1.5) }));
  const inventory = new Float64Array(256);
  for (const item of weighted) inventory[item.type] = 1;
  for (let allocated = typeCount; allocated < totalMatter; allocated++) {
    const selected = weightedChoice(weighted, (item) => item.weight, rng);
    inventory[selected.type]++;
  }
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
      if (residual[type] >= atomCounts[type] + 1) availableTypes.push(type);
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
  const totalMatter = normalizedTotalMatter(options.totalMatter);
  const initialInventory = sparseInventory(rng, totalMatter);
  const residual = Float64Array.from(initialInventory);
  const palette = Array.from(initialInventory, (quantity, type) => ({ type, quantity }))
    .filter((item) => item.quantity > 0);
  const speciesByStructure = new Map();

  const addSpecies = (chemical, quantity) => {
    const key = structuralKeyOf(chemical);
    const existing = speciesByStructure.get(key);
    if (existing) existing.quantity += quantity;
    else speciesByStructure.set(key, { chemical, quantity });
  };

  // Every proposal consumes one complete molecule from the residual atom
  // inventory. Species count is an outcome: only structurally identical graphs
  // are aggregated, and the 64-atom input bound guarantees the serialized API
  // limit cannot bind or influence palette/speciation choices.
  let remainingMatter = totalMatter;
  let serial = 0;
  while (remainingMatter > 0) {
    const built = buildMolecule(residual, rng, serial, rng.next());
    if (!built) throw new Error('Unable to construct a molecule from remaining context inventory');
    let affordableQuantity = Infinity;
    for (let type = 0; type < built.atomCounts.length; type++) {
      if (built.atomCounts[type] > 0) {
        affordableQuantity = Math.min(
          affordableQuantity,
          Math.floor(residual[type] / built.atomCounts[type]),
        );
      }
    }
    const quantity = Math.min(
      affordableQuantity,
      1 + Math.floor(rng.next() * MAX_MOLECULE_BATCH_QUANTITY),
    );
    if (!Number.isFinite(quantity) || quantity < 1) {
      throw new Error('Unable to allocate a positive molecule quantity from remaining context inventory');
    }
    for (let type = 0; type < built.atomCounts.length; type++) {
      if (built.atomCounts[type] > 0) residual[type] -= built.atomCounts[type] * quantity;
    }
    addSpecies(built.chemical, quantity);
    remainingMatter -= built.chemical.nodes.length * quantity;
    serial++;
  }

  const species = [...speciesByStructure.entries()]
    .sort((left, right) => left[0].localeCompare(right[0]))
    .map(([, item]) => ({
      molecule: item.chemical.serialize(),
      quantity: item.quantity,
      amount: item.quantity,
    }));
  if (species.length > CONTEXT_SOURCE_ENTRY_LIMIT) {
    throw new Error(`Generated context exceeds ${CONTEXT_SOURCE_ENTRY_LIMIT} serialized species`);
  }

  const compactInventory = (inventory) => Array.from(inventory, (quantity, type) => ({ type, quantity }))
    .filter((item) => item.quantity > 1e-9)
    .map((item) => ({ type: item.type, quantity: +item.quantity.toFixed(6) }));
  return {
    version: CONTEXT_CHEMISTRY_VERSION,
    mode: 'autoinject',
    fluxRate: Number.isFinite(options.fluxRate) ? clamp01(options.fluxRate) : 0.08,
    matterBasis: CONTEXT_MATTER_BASIS,
    totalMatter,
    species,
    generation: {
      seed: String(seed),
      speciationLaw: 'unit-residual-debit-v3',
      atomTypes: palette.map((item) => item.type),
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
    ...(contract?.matterBasis === CONTEXT_MATTER_BASIS
      ? { matterBasis: CONTEXT_MATTER_BASIS }
      : {}),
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
  const version = metadata.version || 'fc-context-1';
  const hasExactMatterEnvelope = version === CONTEXT_CHEMISTRY_VERSION;
  const totalMatter = hasExactMatterEnvelope
    ? Array.from(atomInventoryOf(species)).reduce((sum, quantity) => sum + quantity, 0)
    : null;
  if (hasExactMatterEnvelope && metadata.matterBasis !== CONTEXT_MATTER_BASIS) {
    throw new RangeError(`${CONTEXT_CHEMISTRY_VERSION} requires ${CONTEXT_MATTER_BASIS} matter accounting`);
  }
  if (hasExactMatterEnvelope && (
    !Number.isFinite(totalMatter)
    || totalMatter <= 0
    || totalMatter > MAX_CONTEXT_TOTAL_MATTER
  )) {
    throw new RangeError(
      `${CONTEXT_CHEMISTRY_VERSION} context atom matter must be positive and at most ${MAX_CONTEXT_TOTAL_MATTER}`,
    );
  }
  return {
    version,
    mode: String(metadata.mode || 'autoinject'),
    fluxRate: clamp01(Number(metadata.fluxRate) || 0),
    ...(hasExactMatterEnvelope
      ? {
        matterBasis: CONTEXT_MATTER_BASIS,
        totalMatter,
      }
      : {}),
    species,
  };
}

export function isContextChemistryVersion(version) {
  return version === 'fc-context-2' || version === CONTEXT_CHEMISTRY_VERSION;
}
