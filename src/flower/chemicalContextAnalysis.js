import { Chemical } from './chemical.js';
import { stableHashString, structuralKeyOf } from './determinism.js';

export const CHEMICAL_CONTEXT_ANALYSIS_VERSION = 'fc-chemical-context-analysis-1';

export const CHEMICAL_CONTEXT_VECTOR_LABELS = Object.freeze([
  'quantity.speciesRichness',
  'quantity.totalScale',
  'quantity.entropy',
  'quantity.dominance',
  'quantity.spread',
  'inventory.initialTypeRichness',
  'inventory.sourceTypeRichness',
  'inventory.sourceTypeEntropy',
  'inventory.usedFraction',
  'inventory.residualFraction',
  'inventory.residualTypeEntropy',
  'atom.massMean',
  'atom.valenceMean',
  'atom.electronegativityMean',
  'atom.radiusMean',
  'atom.chargeBalance',
  'atom.chargeMagnitude',
  'graph.sizeMean',
  'graph.sizeSpread',
  'graph.bondCapacityUse',
  'graph.bondOrderMean',
  'graph.freeValenceFraction',
  'graph.cycleRank',
  'graph.branchFraction',
  'graph.polarBondFraction',
  'trait.mass',
  'trait.mobility',
  'trait.energy',
  'trait.field',
  'trait.reactivity',
  'trait.permeability',
  'trait.persistence',
]);

const EPSILON = 1e-9;

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function saturate(value, k = 1) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return clamp01(value / (value + Math.max(EPSILON, k)));
}

function logScale(value, max = 256) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return clamp01(Math.log1p(value) / Math.log1p(max));
}

function sourceItems(sourceOrContract = []) {
  if (Array.isArray(sourceOrContract)) return sourceOrContract;
  return sourceOrContract?.species || sourceOrContract?.source || [];
}

function sourceChemicalOf(item) {
  if (item?.chemical?.getTraitVector) return item.chemical;
  const serialized = item?.molecule || item?.chemical || item;
  if (!serialized) return null;
  if (serialized?.nodes || serialized?.notation) return Chemical.fromSerialized(serialized);
  return null;
}

function sourceQuantityOf(item) {
  const quantity = Number(item?.quantity ?? item?.amount);
  return Number.isFinite(quantity) && quantity > EPSILON ? quantity : 0;
}

function normalizeEntries(sourceOrContract = []) {
  const grouped = new Map();
  for (const item of sourceItems(sourceOrContract)) {
    const chemical = sourceChemicalOf(item);
    const quantity = sourceQuantityOf(item);
    if (!chemical || quantity <= EPSILON) continue;
    const key = structuralKeyOf(chemical);
    const existing = grouped.get(key);
    if (existing) existing.quantity += quantity;
    else grouped.set(key, { key, chemical, quantity });
  }
  return [...grouped.values()].sort((left, right) => left.key.localeCompare(right.key));
}

function inventoryFromList(list = []) {
  const inventory = new Float64Array(256);
  for (const item of Array.isArray(list) ? list : []) {
    const type = Math.max(0, Math.min(255, Math.round(Number(item?.type) || 0)));
    const quantity = Math.max(0, Number(item?.quantity) || 0);
    inventory[type] += quantity;
  }
  return inventory;
}

function sourceInventory(entries) {
  const inventory = new Float64Array(256);
  for (const entry of entries) {
    for (const node of entry.chemical.nodes || []) {
      inventory[node.type & 0xff] += entry.quantity;
    }
  }
  return inventory;
}

function inventoryTotal(inventory) {
  return inventory.reduce((sum, quantity) => sum + Math.max(0, quantity), 0);
}

function inventoryTypeCount(inventory) {
  return inventory.reduce((count, quantity) => count + (quantity > EPSILON ? 1 : 0), 0);
}

function entropyOfWeights(weights) {
  const positive = weights.filter((value) => value > EPSILON);
  const total = positive.reduce((sum, value) => sum + value, 0);
  if (positive.length <= 1 || total <= EPSILON) return 0;
  let entropy = 0;
  for (const value of positive) {
    const p = value / total;
    entropy -= p * Math.log(p);
  }
  return clamp01(entropy / Math.log(positive.length));
}

function mean(values) {
  return values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;
}

function coefficientOfVariation(values) {
  const positive = values.filter((value) => value > EPSILON);
  if (positive.length <= 1) return 0;
  const avg = mean(positive);
  if (avg <= EPSILON) return 0;
  const variance = mean(positive.map((value) => (value - avg) ** 2));
  return saturate(Math.sqrt(variance) / avg, 1);
}

function connectedComponents(chemical) {
  const count = chemical.nodes?.length || 0;
  if (count === 0) return 0;
  const adjacency = Array.from({ length: count }, () => []);
  for (const [left, right] of chemical.edges || []) {
    if (adjacency[left] && adjacency[right]) {
      adjacency[left].push(right);
      adjacency[right].push(left);
    }
  }
  const visited = new Set();
  let components = 0;
  for (let start = 0; start < count; start++) {
    if (visited.has(start)) continue;
    components++;
    const stack = [start];
    visited.add(start);
    while (stack.length) {
      const current = stack.pop();
      for (const next of adjacency[current]) {
        if (visited.has(next)) continue;
        visited.add(next);
        stack.push(next);
      }
    }
  }
  return components;
}

function moleculeStats(entry) {
  const chemical = entry.chemical;
  const nodes = chemical.nodes || [];
  const edges = chemical.edges || [];
  const degrees = new Uint16Array(nodes.length);
  let valenceTotal = 0;
  let usedValenceTotal = 0;
  let massTotal = 0;
  let enTotal = 0;
  let radiusTotal = 0;
  let chargeTotal = 0;
  let chargeAbsTotal = 0;
  let polarBondTotal = 0;
  let bondOrderTotal = 0;

  for (const node of nodes) {
    valenceTotal += Chemical.extractValence(node.type);
    massTotal += Chemical.extractMass(node.type);
    enTotal += Chemical.extractEN(node.type);
    radiusTotal += Chemical.extractRadius(node.type);
    chargeTotal += Math.max(-3, Math.min(3, Math.round(node.charge || 0)));
    chargeAbsTotal += Math.abs(Math.max(-3, Math.min(3, Math.round(node.charge || 0))));
  }

  for (const edge of edges) {
    const left = nodes[edge[0]];
    const right = nodes[edge[1]];
    const order = 1 + Math.max(0, Number(edge[2]) || 0);
    if (degrees[edge[0]] !== undefined) degrees[edge[0]] += order;
    if (degrees[edge[1]] !== undefined) degrees[edge[1]] += order;
    usedValenceTotal += order * 2;
    bondOrderTotal += order;
    if (left && right) polarBondTotal += Math.abs(Chemical.extractEN(left.type) - Chemical.extractEN(right.type));
  }

  const nodeCount = Math.max(1, nodes.length);
  const components = connectedComponents(chemical);
  const cycleRank = Math.max(0, edges.length - nodes.length + components);
  const branchCount = Array.from(degrees).filter((degree) => degree >= 3).length;
  const traits = chemical.getTraitVector();
  return {
    nodeCount: nodes.length,
    edgeCount: edges.length,
    massMean: massTotal / nodeCount,
    valenceMean: valenceTotal / nodeCount,
    enMean: enTotal / nodeCount,
    radiusMean: radiusTotal / nodeCount,
    chargeMean: chargeTotal / nodeCount,
    chargeAbsMean: chargeAbsTotal / nodeCount,
    bondCapacityUse: valenceTotal > EPSILON ? usedValenceTotal / valenceTotal : 0,
    bondOrderMean: edges.length ? bondOrderTotal / edges.length : 0,
    freeValenceFraction: valenceTotal > EPSILON ? Math.max(0, valenceTotal - usedValenceTotal) / valenceTotal : 0,
    cycleRank: cycleRank / nodeCount,
    branchFraction: branchCount / nodeCount,
    polarBondFraction: edges.length ? polarBondTotal / edges.length : 0,
    traits,
  };
}

function weightedMean(entries, valueOf) {
  const total = entries.reduce((sum, entry) => sum + entry.quantity, 0);
  if (total <= EPSILON) return 0;
  return entries.reduce((sum, entry) => sum + entry.quantity * valueOf(entry), 0) / total;
}

function contextGeneration(sourceOrContract) {
  const generation = sourceOrContract?.generation || {};
  return {
    initialInventory: inventoryFromList(generation.initialInventory),
    residualInventory: inventoryFromList(generation.residualInventory),
    seed: generation.seed,
    speciationLaw: generation.speciationLaw,
  };
}

function vectorSignature(entries) {
  return stableHashString(entries
    .map((entry) => `${entry.key}:${Math.round(entry.quantity * 1_000_000)}`)
    .join('|'));
}

export function analyzeChemicalContext(sourceOrContract = []) {
  const entries = normalizeEntries(sourceOrContract);
  const quantities = entries.map((entry) => entry.quantity);
  const totalQuantity = quantities.reduce((sum, quantity) => sum + quantity, 0);
  const sourceAtomInventory = sourceInventory(entries);
  const sourceAtomTotal = inventoryTotal(sourceAtomInventory);
  const generation = contextGeneration(sourceOrContract);
  const residualTotal = inventoryTotal(generation.residualInventory);
  const generationInitialTotal = inventoryTotal(generation.initialInventory);
  const initialInventory = generationInitialTotal > EPSILON
    ? generation.initialInventory
    : sourceAtomInventory.map((quantity, index) => quantity + generation.residualInventory[index]);
  const initialTotal = Math.max(EPSILON, inventoryTotal(initialInventory));
  const stats = entries.map(moleculeStats);
  const valueOf = (key) => weightedMean(entries, (entry) => stats[entries.indexOf(entry)]?.[key] || 0);
  const traitOf = (index) => weightedMean(entries, (entry) => {
    const stat = stats[entries.indexOf(entry)];
    return stat?.traits?.[index] || 0;
  });
  const maxShare = totalQuantity > EPSILON
    ? Math.max(0, ...quantities.map((quantity) => quantity / totalQuantity))
    : 0;
  const vector = [
    clamp01((entries.length - 1) / 15),
    logScale(totalQuantity, 256),
    entropyOfWeights(quantities),
    clamp01(maxShare),
    coefficientOfVariation(quantities),
    clamp01((inventoryTypeCount(initialInventory) - 1) / 31),
    clamp01((inventoryTypeCount(sourceAtomInventory) - 1) / 31),
    entropyOfWeights([...sourceAtomInventory]),
    clamp01(sourceAtomTotal / initialTotal),
    clamp01(residualTotal / initialTotal),
    entropyOfWeights([...generation.residualInventory]),
    saturate(valueOf('massMean'), 4),
    saturate(valueOf('valenceMean'), 4),
    saturate(valueOf('enMean'), 4),
    saturate(valueOf('radiusMean'), 3),
    clamp01(0.5 + valueOf('chargeMean') / 6),
    clamp01(valueOf('chargeAbsMean') / 3),
    saturate(valueOf('nodeCount'), 8),
    coefficientOfVariation(stats.map((stat) => stat.nodeCount)),
    clamp01(valueOf('bondCapacityUse')),
    clamp01(valueOf('bondOrderMean') / 3),
    clamp01(valueOf('freeValenceFraction')),
    saturate(valueOf('cycleRank'), 1),
    clamp01(valueOf('branchFraction')),
    saturate(valueOf('polarBondFraction'), 3),
    clamp01(traitOf(0)),
    clamp01(traitOf(2)),
    clamp01(traitOf(3)),
    clamp01(traitOf(4)),
    clamp01(traitOf(5)),
    clamp01(traitOf(6)),
    clamp01(traitOf(7)),
  ].map(clamp01);

  return {
    version: CHEMICAL_CONTEXT_ANALYSIS_VERSION,
    source: {
      species: entries.length,
      totalQuantity,
      signature: vectorSignature(entries),
    },
    generation: {
      hasInventoryLedger: generationInitialTotal > EPSILON,
      seed: generation.seed,
      speciationLaw: generation.speciationLaw,
    },
    vectorLabels: [...CHEMICAL_CONTEXT_VECTOR_LABELS],
    vector,
  };
}

export function chemicalContextVectorDistance(leftVector = [], rightVector = []) {
  const length = Math.max(leftVector.length, rightVector.length);
  if (!length) return 0;
  let squared = 0;
  for (let index = 0; index < length; index++) {
    const delta = (Number(leftVector[index]) || 0) - (Number(rightVector[index]) || 0);
    squared += delta * delta;
  }
  return Math.sqrt(squared / length);
}
