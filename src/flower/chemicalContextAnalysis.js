import { Chemical } from './chemical.js';
import { stableHashString, structuralKeyOf } from './determinism.js';

export const CHEMICAL_CONTEXT_ANALYSIS_VERSION = 'fc-chemical-context-analysis-2';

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
  'topology.edgeDensity',
  'topology.degreeEntropy',
  'topology.degreeSpread',
  'topology.terminalFraction',
  'topology.articulationFraction',
  'topology.bridgeFraction',
  'topology.triangleFraction',
  'topology.componentFragmentation',
  'motif.exposedSiteFraction',
  'motif.reactiveSiteFraction',
  'motif.strainedSiteFraction',
  'motif.polarSiteFraction',
  'motif.cyclicSiteFraction',
  'motif.entropy',
  'motif.dominance',
  'motif.localDiversity',
  'energy.formalPotential',
  'energy.bondStabilityMean',
  'energy.bondStrainMean',
  'energy.positiveBondEnergyMean',
  'energy.bondEnergySpread',
  'energy.fieldVariance',
  'energy.chargeSeparation',
  'energy.frontierTension',
  'opportunity.unaryBreakPotential',
  'opportunity.unaryChargeTransfer',
  'opportunity.unaryRingClosure',
  'opportunity.distinctPairSynthesis',
  'opportunity.distinctPairPolarity',
  'opportunity.distinctPairEnergyGradient',
  'opportunity.sameSpeciesPairSynthesis',
  'opportunity.sameSpeciesPairPolarity',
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

function varianceOf(values) {
  if (!values.length) return 0;
  const avg = mean(values);
  return mean(values.map((value) => (value - avg) ** 2));
}

function edgeOrder(edge) {
  return 1 + Math.max(0, Number(edge?.[2]) || 0);
}

function coefficientOfVariation(values) {
  const positive = values.filter((value) => value > EPSILON);
  if (positive.length <= 1) return 0;
  const avg = mean(positive);
  if (avg <= EPSILON) return 0;
  const variance = mean(positive.map((value) => (value - avg) ** 2));
  return saturate(Math.sqrt(variance) / avg, 1);
}

function signedSpread(values) {
  if (values.length <= 1) return 0;
  return saturate(Math.sqrt(varianceOf(values)), 0.5);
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

function graphTopologyStats(nodeCount, edges = []) {
  if (nodeCount <= 0) {
    return {
      edgeDensity: 0,
      degreeEntropy: 0,
      degreeSpread: 0,
      terminalFraction: 0,
      articulationFraction: 0,
      bridgeFraction: 0,
      triangleFraction: 0,
      componentFragmentation: 0,
      componentIds: [],
    };
  }

  const adjacency = Array.from({ length: nodeCount }, () => new Set());
  const edgeKeys = new Set();
  for (const edge of edges) {
    const left = Number(edge?.[0]);
    const right = Number(edge?.[1]);
    if (!Number.isInteger(left) || !Number.isInteger(right) || left === right) continue;
    if (left < 0 || right < 0 || left >= nodeCount || right >= nodeCount) continue;
    const key = left < right ? `${left}:${right}` : `${right}:${left}`;
    if (edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    adjacency[left].add(right);
    adjacency[right].add(left);
  }

  const degree = adjacency.map((neighbors) => neighbors.size);
  const possibleEdges = nodeCount * (nodeCount - 1) / 2;
  const possibleTriangles = nodeCount * (nodeCount - 1) * (nodeCount - 2) / 6;
  let triangles = 0;
  if (nodeCount <= 64) {
    for (let a = 0; a < nodeCount; a++) {
      for (let b = a + 1; b < nodeCount; b++) {
        if (!adjacency[a].has(b)) continue;
        for (let c = b + 1; c < nodeCount; c++) {
          if (adjacency[a].has(c) && adjacency[b].has(c)) triangles++;
        }
      }
    }
  }

  const discovery = new Int32Array(nodeCount).fill(-1);
  const low = new Int32Array(nodeCount).fill(-1);
  const componentIds = new Int32Array(nodeCount).fill(-1);
  const articulations = new Set();
  let bridgeCount = 0;
  let time = 0;
  let component = 0;

  const visit = (node, parent) => {
    discovery[node] = time;
    low[node] = time;
    time++;
    componentIds[node] = component;
    let children = 0;
    for (const next of adjacency[node]) {
      if (next === parent) continue;
      if (discovery[next] === -1) {
        children++;
        visit(next, node);
        low[node] = Math.min(low[node], low[next]);
        if (parent !== -1 && low[next] >= discovery[node]) articulations.add(node);
        if (low[next] > discovery[node]) bridgeCount++;
      } else {
        low[node] = Math.min(low[node], discovery[next]);
      }
    }
    if (parent === -1 && children > 1) articulations.add(node);
  };

  for (let node = 0; node < nodeCount; node++) {
    if (discovery[node] !== -1) continue;
    visit(node, -1);
    component++;
  }

  return {
    edgeDensity: possibleEdges > 0 ? edgeKeys.size / possibleEdges : 0,
    degreeEntropy: entropyOfWeights(degree),
    degreeSpread: coefficientOfVariation(degree),
    terminalFraction: degree.filter((value) => value === 1).length / nodeCount,
    articulationFraction: articulations.size / nodeCount,
    bridgeFraction: edgeKeys.size ? bridgeCount / edgeKeys.size : 0,
    triangleFraction: possibleTriangles > 0 ? triangles / possibleTriangles : 0,
    componentFragmentation: saturate(Math.max(0, component - 1), 3),
    componentIds: Array.from(componentIds),
  };
}

function localStateDiversity(nodes = []) {
  const bins = new Map();
  for (const node of nodes) {
    const key = [
      Math.min(3, Math.floor((node.degree || 0))),
      Math.min(3, Math.floor((node.free || 0) * 4)),
      Math.min(3, Math.floor((node.localBondStrain || 0) * 4)),
      (node.charge || 0) < -0.2 ? -1 : (node.charge || 0) > 0.2 ? 1 : 0,
      (node.cycle || 0) > 0 ? 1 : 0,
    ].join(':');
    bins.set(key, (bins.get(key) || 0) + 1);
  }
  return entropyOfWeights([...bins.values()]);
}

function sitePairPotential(left, right) {
  const freeFit = Math.min(left?.free || 0, right?.free || 0);
  const accessFit = Math.min(left?.accessibility || 0, right?.accessibility || 0);
  const chargeAffinity = clamp01((-(left?.charge || 0) * (right?.charge || 0) + 1) / 2);
  const polarityAffinity = clamp01(1 - Math.abs(Math.abs(left?.polarityContext || 0) - Math.abs(right?.polarityContext || 0)));
  return clamp01((0.55 * freeFit + 0.45 * accessFit) * (0.65 * chargeAffinity + 0.35 * polarityAffinity));
}

function internalOpportunityStats(nodes = [], edges = [], topology = { componentIds: [] }) {
  const bonded = new Set(edges.map((edge) => {
    const left = Number(edge?.[0]);
    const right = Number(edge?.[1]);
    return left < right ? `${left}:${right}` : `${right}:${left}`;
  }));
  let ringClosureTotal = 0;
  let ringClosureCount = 0;
  for (let left = 0; left < nodes.length; left++) {
    if ((nodes[left]?.freeRaw || 0) < 1) continue;
    for (let right = left + 1; right < nodes.length; right++) {
      if ((nodes[right]?.freeRaw || 0) < 1) continue;
      const key = `${left}:${right}`;
      if (bonded.has(key)) continue;
      if (topology.componentIds[left] !== topology.componentIds[right]) continue;
      ringClosureTotal += sitePairPotential(nodes[left], nodes[right]);
      ringClosureCount++;
    }
  }
  return {
    unaryRingClosure: ringClosureCount ? ringClosureTotal / ringClosureCount : 0,
  };
}

function formalFieldsOf(chemical) {
  try {
    chemical.initTopology?.();
    return chemical._computeFormalFields?.() || { nodes: [], edges: [], cycleRankNorm: 0, compactness: 0, components: 0 };
  } catch {
    return { nodes: [], edges: [], cycleRankNorm: 0, compactness: 0, components: 0 };
  }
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
    const order = edgeOrder(edge);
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
  const fields = formalFieldsOf(chemical);
  const fieldNodes = fields.nodes || [];
  const fieldEdges = fields.edges || [];
  const topology = graphTopologyStats(nodes.length, edges);
  const internalOpportunity = internalOpportunityStats(fieldNodes, edges, topology);
  const meanFree = mean(fieldNodes.map((node) => node.free || 0));
  const meanStrain = mean(fieldEdges.map((edge) => edge.bondStrain || 0));
  const meanChargeMagnitude = mean(fieldNodes.map((node) => Math.abs(node.charge || 0)));
  const freeSiteStrength = mean(fieldNodes.map((node) => (node.free || 0) * (node.accessibility || 0)));
  const positiveSiteStrength = mean(fieldNodes.map((node) => Math.max(0, node.charge || 0) * (node.free || 0) * (node.accessibility || 0)));
  const negativeSiteStrength = mean(fieldNodes.map((node) => Math.max(0, -(node.charge || 0)) * (node.free || 0) * (node.accessibility || 0)));
  const bondStabilityValues = fieldEdges.map((edge) => edge.bondStability || 0);
  const bondStrainValues = fieldEdges.map((edge) => edge.bondStrain || 0);
  const bondEnergyValues = fieldEdges.map((edge) => edge.bondEnergy || 0);
  const formalPotential = (() => {
    try {
      return chemical._formalEnergy?.({ temperatureK: 298.15, availableEnergy: 0.65 }) || 0;
    } catch {
      return 0;
    }
  })();
  const unaryBreakPotential = mean(fieldEdges.map((edge) => (
    (0.55 * (edge.bondStrain || 0) + 0.45 * (1 - (edge.bondStability || 0)))
    * (0.5 + 0.5 * mean([
      fieldNodes[edge.a]?.accessibility || 0,
      fieldNodes[edge.b]?.accessibility || 0,
    ]))
  )));
  const unaryChargeTransfer = mean(fieldEdges.map((edge) => (
    (edge.enDiff || 0)
    * (1 - (edge.bondStrain || 0))
    * (0.5 + 0.5 * Math.max(
      Math.abs(fieldNodes[edge.a]?.charge || 0),
      Math.abs(fieldNodes[edge.b]?.charge || 0),
    ))
  )));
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
    ...topology,
    exposedSiteFraction: fieldNodes.length ? fieldNodes.filter((node) => (node.accessibility || 0) > 0.35).length / fieldNodes.length : 0,
    reactiveSiteFraction: fieldNodes.length ? fieldNodes.filter((node) => (node.accessibility || 0) > 0.35 && (node.free || 0) > 0.2).length / fieldNodes.length : 0,
    strainedSiteFraction: fieldNodes.length ? fieldNodes.filter((node) => (node.localBondStrain || 0) > 0.35).length / fieldNodes.length : 0,
    polarSiteFraction: fieldNodes.length ? fieldNodes.filter((node) => Math.abs(node.charge || 0) > 0.25).length / fieldNodes.length : 0,
    cyclicSiteFraction: fieldNodes.length ? fieldNodes.filter((node) => (node.cycle || 0) > 0).length / fieldNodes.length : 0,
    motifEntropy: traits[10] || 0,
    motifDominance: traits[11] || 0,
    localDiversity: localStateDiversity(fieldNodes),
    formalPotential,
    bondStabilityMean: mean(bondStabilityValues),
    bondStrainMean: mean(bondStrainValues),
    positiveBondEnergyMean: mean(bondEnergyValues.map((value) => Math.max(0, value))),
    bondEnergySpread: signedSpread(bondEnergyValues),
    fieldVariance: clamp01(Math.sqrt(varianceOf(fieldNodes.map((node) => node.enN || 0))) * 2),
    chargeSeparation: meanChargeMagnitude,
    frontierTension: clamp01(0.45 * meanFree + 0.35 * meanStrain + 0.2 * meanChargeMagnitude),
    unaryBreakPotential,
    unaryChargeTransfer,
    unaryRingClosure: internalOpportunity.unaryRingClosure,
    freeSiteStrength,
    positiveSiteStrength,
    negativeSiteStrength,
  };
}

function pairOpportunity(left, right) {
  const freeComplement = Math.sqrt(Math.max(0, left.freeSiteStrength || 0) * Math.max(0, right.freeSiteStrength || 0));
  const polarityComplement = saturate(
    (Math.max(0, left.positiveSiteStrength || 0) * Math.max(0, right.negativeSiteStrength || 0))
    + (Math.max(0, right.positiveSiteStrength || 0) * Math.max(0, left.negativeSiteStrength || 0)),
    0.08
  );
  const energyGradient = Math.abs((left.formalPotential || 0) - (right.formalPotential || 0));
  return {
    synthesis: clamp01(freeComplement * (0.65 + 0.35 * polarityComplement)),
    polarity: polarityComplement,
    energyGradient,
  };
}

function contextOpportunityStats(entries, stats) {
  const totalQuantity = entries.reduce((sum, entry) => sum + entry.quantity, 0);
  if (totalQuantity <= EPSILON) {
    return {
      distinctPairSynthesis: 0,
      distinctPairPolarity: 0,
      distinctPairEnergyGradient: 0,
      sameSpeciesPairSynthesis: 0,
      sameSpeciesPairPolarity: 0,
    };
  }

  let distinctPairSynthesis = 0;
  let distinctPairPolarity = 0;
  let distinctPairEnergyGradient = 0;
  let sameSpeciesPairSynthesis = 0;
  let sameSpeciesPairPolarity = 0;

  for (let left = 0; left < entries.length; left++) {
    const leftShare = entries[left].quantity / totalQuantity;
    const same = pairOpportunity(stats[left], stats[left]);
    const sameWeight = leftShare * leftShare * saturate(entries[left].quantity, 2);
    sameSpeciesPairSynthesis += sameWeight * same.synthesis;
    sameSpeciesPairPolarity += sameWeight * same.polarity;
    for (let right = left + 1; right < entries.length; right++) {
      const rightShare = entries[right].quantity / totalQuantity;
      const weight = 2 * leftShare * rightShare;
      const pair = pairOpportunity(stats[left], stats[right]);
      distinctPairSynthesis += weight * pair.synthesis;
      distinctPairPolarity += weight * pair.polarity;
      distinctPairEnergyGradient += weight * pair.energyGradient;
    }
  }

  return {
    distinctPairSynthesis: clamp01(distinctPairSynthesis),
    distinctPairPolarity: clamp01(distinctPairPolarity),
    distinctPairEnergyGradient: clamp01(distinctPairEnergyGradient),
    sameSpeciesPairSynthesis: clamp01(sameSpeciesPairSynthesis),
    sameSpeciesPairPolarity: clamp01(sameSpeciesPairPolarity),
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
  const opportunities = contextOpportunityStats(entries, stats);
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
    clamp01(valueOf('edgeDensity')),
    clamp01(valueOf('degreeEntropy')),
    clamp01(valueOf('degreeSpread')),
    clamp01(valueOf('terminalFraction')),
    clamp01(valueOf('articulationFraction')),
    clamp01(valueOf('bridgeFraction')),
    saturate(valueOf('triangleFraction'), 0.25),
    clamp01(valueOf('componentFragmentation')),
    clamp01(valueOf('exposedSiteFraction')),
    clamp01(valueOf('reactiveSiteFraction')),
    clamp01(valueOf('strainedSiteFraction')),
    clamp01(valueOf('polarSiteFraction')),
    clamp01(valueOf('cyclicSiteFraction')),
    clamp01(valueOf('motifEntropy')),
    clamp01(valueOf('motifDominance')),
    clamp01(valueOf('localDiversity')),
    clamp01(valueOf('formalPotential')),
    clamp01(valueOf('bondStabilityMean')),
    clamp01(valueOf('bondStrainMean')),
    clamp01(valueOf('positiveBondEnergyMean')),
    clamp01(valueOf('bondEnergySpread')),
    clamp01(valueOf('fieldVariance')),
    clamp01(valueOf('chargeSeparation')),
    clamp01(valueOf('frontierTension')),
    clamp01(valueOf('unaryBreakPotential')),
    clamp01(valueOf('unaryChargeTransfer')),
    clamp01(valueOf('unaryRingClosure')),
    clamp01(opportunities.distinctPairSynthesis),
    clamp01(opportunities.distinctPairPolarity),
    clamp01(opportunities.distinctPairEnergyGradient),
    clamp01(opportunities.sameSpeciesPairSynthesis),
    clamp01(opportunities.sameSpeciesPairPolarity),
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
