import { Chemical } from './chemical.js';
import { stableHashString, stableHashUint, structuralKeyOf } from './determinism.js';

export const CHEMICAL_MOTIF_FINGERPRINT_VERSION = 'fc-chemical-motif-fingerprint-5';

const EPSILON = 1e-9;
const DEFAULT_RADII = Object.freeze([1, 2]);
const DEFAULT_VECTOR_DIMENSIONS = 512;
const DEFAULT_SITE_LIMIT = 4;
const DEFAULT_PAIR_LIMIT = 96;

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampSigned(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

function bin(value, bins = 4) {
  return Math.max(0, Math.min(bins - 1, Math.floor(clamp01(value) * bins)));
}

function signedBin(value, bins = 5) {
  return Math.max(0, Math.min(bins - 1, Math.floor(((clampSigned(value) + 1) / 2) * bins)));
}

function saturatingBin(value, scale = 1, bins = 8) {
  const normalized = Math.max(0, Number(value) || 0) / (Math.max(EPSILON, scale) + Math.max(0, Number(value) || 0));
  return bin(normalized, bins);
}

function logQuantityBin(quantity, bins = 16) {
  if (!Number.isFinite(quantity) || quantity <= EPSILON) return 0;
  return bin(Math.log2(quantity + 1) / 8, bins);
}

function average(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + (Number(value) || 0), 0) / values.length;
}

function spread(values) {
  if (values.length < 2) return 0;
  const avg = average(values);
  return Math.sqrt(average(values.map((value) => ((Number(value) || 0) - avg) ** 2)));
}

function sourceItems(sourceOrContract = []) {
  if (Array.isArray(sourceOrContract)) return sourceOrContract;
  return sourceOrContract?.species || sourceOrContract?.source || [];
}

function sourceChemicalOf(item) {
  if (item?.chemical?._computeFormalFields) return item.chemical;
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

function sourceSignature(entries) {
  return stableHashString(entries
    .map((entry) => `${entry.key}:${Math.round(entry.quantity * 1_000_000)}`)
    .join('|'));
}

function formalFieldsOf(chemical) {
  try {
    chemical.initTopology?.();
    return chemical._computeFormalFields?.() || { nodes: [], edges: [] };
  } catch {
    return { nodes: [], edges: [] };
  }
}

function edgeKey(left, right) {
  return left < right ? `${left}:${right}` : `${right}:${left}`;
}

function graphView(fields) {
  const adjacency = Array.from({ length: fields.nodes?.length || 0 }, () => []);
  const edgeByKey = new Map();
  for (const edge of fields.edges || []) {
    if (!adjacency[edge.a] || !adjacency[edge.b]) continue;
    adjacency[edge.a].push(edge.b);
    adjacency[edge.b].push(edge.a);
    edgeByKey.set(edgeKey(edge.a, edge.b), edge);
  }
  for (const neighbors of adjacency) neighbors.sort((a, b) => a - b);
  return { adjacency, edgeByKey };
}

function componentCount(adjacency) {
  const visited = new Set();
  let count = 0;
  for (let index = 0; index < adjacency.length; index++) {
    if (visited.has(index)) continue;
    count++;
    const stack = [index];
    visited.add(index);
    while (stack.length) {
      const current = stack.pop();
      for (const next of adjacency[current] || []) {
        if (visited.has(next)) continue;
        visited.add(next);
        stack.push(next);
      }
    }
  }
  return count;
}

function topologyRole(node, degree) {
  if (degree <= 0) return 'isolated';
  if ((node.cycle || 0) > 0 && degree >= 3) return 'cyclic-branch';
  if ((node.cycle || 0) > 0) return 'cyclic';
  if (degree >= 3) return 'branch';
  if (degree === 1) return 'terminal';
  return 'chain';
}

function pairRole(left, right) {
  return left < right ? `${left}-${right}` : `${right}-${left}`;
}

function centralityLabel(score) {
  if (score >= 0.7) return 'core';
  if (score >= 0.55) return 'inner';
  if (score >= 0.35) return 'outer';
  return 'fringe';
}

function graphDistanceMatrix(adjacency) {
  return adjacency.map((neighbors, start) => {
    const distance = new Int16Array(adjacency.length).fill(-1);
    const queue = [start];
    distance[start] = 0;
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head];
      for (const next of adjacency[current] || []) {
        if (distance[next] !== -1) continue;
        distance[next] = distance[current] + 1;
        queue.push(next);
      }
    }
    return distance;
  });
}

function radialCentrality(distances, atoms) {
  const finite = Array.from(distances || []).filter((distance) => distance > 0);
  if (!finite.length) return { score: 0, eccentricity: 0, meanDistance: 0, reachable: 0 };
  const reachable = finite.length / Math.max(1, atoms - 1);
  const meanDistance = average(finite);
  const eccentricity = Math.max(...finite);
  return {
    score: clamp01(reachable * (1 - meanDistance / Math.max(1, atoms - 1))),
    eccentricity,
    meanDistance,
    reachable,
  };
}

function edgeSpectralWeight(edge) {
  return Math.max(0.25, edge.order || 1)
    * (0.65 + 0.35 * (edge.bondStability || 0))
    * (1 + 0.20 * Math.abs(edge.polarity || 0))
    * (1 + 0.15 * (edge.bondStrain || 0));
}

function graphSpectralMoments(fields, view) {
  const nodes = fields.nodes || [];
  const weightedDegree = Array.from({ length: nodes.length }, () => 0);
  const edgeWeightByKey = new Map();
  let walk2 = 0;
  for (const edge of fields.edges || []) {
    const weight = edgeSpectralWeight(edge);
    edgeWeightByKey.set(edgeKey(edge.a, edge.b), weight);
    weightedDegree[edge.a] = (weightedDegree[edge.a] || 0) + weight;
    weightedDegree[edge.b] = (weightedDegree[edge.b] || 0) + weight;
    walk2 += 2 * weight * weight;
  }

  let triangleWalk3 = 0;
  for (let a = 0; a < nodes.length; a++) {
    for (const b of view.adjacency[a] || []) {
      if (b <= a) continue;
      for (const c of view.adjacency[b] || []) {
        if (c <= b) continue;
        const ab = edgeWeightByKey.get(edgeKey(a, b));
        const bc = edgeWeightByKey.get(edgeKey(b, c));
        const ac = edgeWeightByKey.get(edgeKey(a, c));
        if (ab && bc && ac) triangleWalk3 += 6 * ab * bc * ac;
      }
    }
  }

  return {
    weightedDegree,
    walk2,
    triangleWalk3,
    weightedDegreeMean: average(weightedDegree),
    weightedDegreeSpread: spread(weightedDegree),
  };
}

function chargeLabel(charge) {
  if (charge < -0.2) return 'negative';
  if (charge > 0.2) return 'positive';
  return 'neutral';
}

function freeLabel(free) {
  if (free > 0.66) return 'open';
  if (free > 0.25) return 'partial';
  return 'saturated';
}

function strainLabel(strain) {
  if (strain > 0.5) return 'strained';
  if (strain > 0.25) return 'tensed';
  return 'relaxed';
}

function exposureLabel(accessibility) {
  if (accessibility > 0.66) return 'exposed';
  if (accessibility > 0.33) return 'surface';
  return 'buried';
}

function siteClass(node) {
  return [
    `atom${node.type & 0xff}`,
    `v${node.valence || 0}`,
    `en${bin(node.enN || 0, 5)}`,
    `q${chargeLabel(node.charge || 0)}`,
    `free-${freeLabel(node.free || 0)}`,
    strainLabel(node.localBondStrain || 0),
    exposureLabel(node.accessibility || 0),
    (node.cycle || 0) > 0 ? 'cyclic' : 'acyclic',
    (node.branch || 0) > 0 ? 'branched' : 'linear',
  ].join('.');
}

function compactNodeToken(node, root = false, distance = 0) {
  return [
    root ? 'root' : `d${distance}`,
    `a${node.type & 0xff}`,
    `v${node.valence || 0}`,
    `en${bin(node.enN || 0, 6)}`,
    `r${bin(node.rN || 0, 4)}`,
    `q${signedBin(node.charge || 0, 7)}`,
    `free${bin(node.free || 0, 5)}`,
    `use${bin(node.satVal || 0, 5)}`,
    `x${bin(node.accessibility || 0, 5)}`,
    `strain${bin(node.localBondStrain || 0, 5)}`,
    `branch${bin(node.branch || 0, 4)}`,
    `cycle${bin(node.cycle || 0, 4)}`,
  ].join(':');
}

function compactEdgeToken(edge) {
  return [
    `o${edge.order || 0}`,
    `p${signedBin(edge.polarity || 0, 7)}`,
    `s${bin(edge.bondStrain || 0, 5)}`,
    `stable${bin(edge.bondStability || 0, 5)}`,
    `e${signedBin(edge.bondEnergy || 0, 7)}`,
    edge.cyclic ? 'cyclic' : 'acyclic',
  ].join(':');
}

function collectNeighborhood(rootIndex, radius, adjacency) {
  const distance = new Int16Array(adjacency.length).fill(-1);
  const queue = [rootIndex];
  distance[rootIndex] = 0;
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    if (distance[current] >= radius) continue;
    for (const next of adjacency[current] || []) {
      if (distance[next] !== -1) continue;
      distance[next] = distance[current] + 1;
      queue.push(next);
    }
  }
  return { ids: queue.filter((id) => distance[id] >= 0 && distance[id] <= radius), distance };
}

function rootedMotifFeature(fields, view, rootIndex, radius) {
  const root = fields.nodes[rootIndex];
  if (!root) return null;
  const { ids, distance } = collectNeighborhood(rootIndex, radius, view.adjacency);
  const idSet = new Set(ids);
  let colors = new Map(ids.map((id) => [
    id,
    compactNodeToken(fields.nodes[id], id === rootIndex, distance[id]),
  ]));

  for (let round = 0; round < radius + 2; round++) {
    const nextColors = new Map();
    for (const id of ids) {
      const neighbors = (view.adjacency[id] || [])
        .filter((neighbor) => idSet.has(neighbor))
        .map((neighbor) => {
          const edge = view.edgeByKey.get(edgeKey(id, neighbor));
          return `${compactEdgeToken(edge)}>${colors.get(neighbor)}`;
        })
        .sort();
      nextColors.set(id, stableHashString(`${colors.get(id)}|${neighbors.join(',')}`));
    }
    colors = nextColors;
  }

  const nodeColors = ids.map((id) => colors.get(id)).sort();
  const edgeTokens = [];
  let polarEdges = 0;
  let strainedEdges = 0;
  let maxOrder = 0;
  for (const edge of fields.edges || []) {
    if (!idSet.has(edge.a) || !idSet.has(edge.b)) continue;
    const left = colors.get(edge.a);
    const right = colors.get(edge.b);
    edgeTokens.push(`${left < right ? left : right}-${left < right ? right : left}:${compactEdgeToken(edge)}`);
    maxOrder = Math.max(maxOrder, edge.order || 0);
    if (Math.abs(edge.polarity || 0) > 0.35) polarEdges++;
    if ((edge.bondStrain || 0) > 0.35) strainedEdges++;
  }
  edgeTokens.sort();

  const localEdgeCount = edgeTokens.length;
  const exactHash = stableHashString([
    `r${radius}`,
    colors.get(rootIndex),
    nodeColors.join('|'),
    edgeTokens.join('|'),
  ].join('::'));
  const familyKey = [
    `motif.family.r${radius}`,
    siteClass(root),
    `n${Math.min(8, ids.length)}`,
    `e${Math.min(8, localEdgeCount)}`,
    `order${Math.min(3, maxOrder)}`,
    `polar${Math.min(4, polarEdges)}`,
    `strained${Math.min(4, strainedEdges)}`,
  ].join(':');
  const exactKey = `motif.exact.r${radius}:${exactHash}`;
  const description = `${radius}-hop ${chargeLabel(root.charge || 0)} ${freeLabel(root.free || 0)} ${strainLabel(root.localBondStrain || 0)} ${exposureLabel(root.accessibility || 0)} ${root.cycle > 0 ? 'cyclic' : 'acyclic'} ${root.branch > 0 ? 'branched' : 'linear'} atom-${root.type & 0xff} site over ${ids.length} atoms/${localEdgeCount} bonds with max order-${maxOrder}`;
  const weight = 1
    + 0.35 * (root.accessibility || 0)
    + 0.30 * (root.free || 0)
    + 0.25 * (root.localBondStrain || 0)
    + 0.10 * Math.abs(root.charge || 0);

  return {
    exact: { key: exactKey, kind: 'motif.exact', description, weight },
    family: { key: familyKey, kind: 'motif.family', description, weight: weight * 0.7 },
  };
}

function siteScore(node) {
  return clamp01(
    0.42 * (node.free || 0)
    + 0.28 * (node.accessibility || 0)
    + 0.16 * Math.abs(node.charge || 0)
    + 0.14 * (node.localBondStrain || 0)
  );
}

function orderedSites(fields, limit) {
  return (fields.nodes || [])
    .filter((node) => (node.freeRaw || 0) >= 1 || (node.free || 0) > 0.18 || Math.abs(node.charge || 0) > 0.25)
    .map((node) => ({ node, score: siteScore(node) }))
    .filter((site) => site.score > EPSILON)
    .sort((left, right) => right.score - left.score || left.node.index - right.node.index)
    .slice(0, limit);
}

function sitePairPotential(left, right) {
  const freeFit = Math.min(left.free || 0, right.free || 0);
  const accessFit = Math.min(left.accessibility || 0, right.accessibility || 0);
  const chargeAffinity = clamp01((-(left.charge || 0) * (right.charge || 0) + 1) / 2);
  const fieldMatch = clamp01(1 - Math.abs(Math.abs(left.polarityContext || 0) - Math.abs(right.polarityContext || 0)));
  const strainDrive = clamp01(((left.localBondStrain || 0) + (right.localBondStrain || 0)) / 2);
  return clamp01((0.45 * freeFit + 0.30 * accessFit + 0.25 * strainDrive) * (0.65 * chargeAffinity + 0.35 * fieldMatch));
}

function addFeature(features, feature, amountScale = 1) {
  if (!feature?.key) return;
  const weight = Math.max(0, Number(feature.weight) || 0) * Math.max(0, amountScale);
  if (weight <= EPSILON) return;
  const existing = features.get(feature.key);
  if (existing) {
    existing.rawWeight += weight;
  } else {
    features.set(feature.key, {
      key: feature.key,
      kind: feature.kind || 'feature',
      description: feature.description || feature.key,
      rawWeight: weight,
    });
  }
}

function addMoleculeGlobalFeatures(features, entry, fields, view, formalPotential) {
  const nodes = fields.nodes || [];
  const edges = fields.edges || [];
  if (!nodes.length) return;
  const degrees = nodes.map((node) => (view.adjacency[node.index] || []).length);
  const components = componentCount(view.adjacency);
  const atoms = nodes.length;
  const bonds = edges.length;
  const possibleEdges = Math.max(1, atoms * (atoms - 1) / 2);
  const cycleRank = Math.max(0, bonds - atoms + components);
  const terminalFraction = degrees.filter((degree) => degree <= 1).length / atoms;
  const branchFraction = degrees.filter((degree) => degree >= 3).length / atoms;
  const isolatedFraction = degrees.filter((degree) => degree === 0).length / atoms;
  const cyclicFraction = nodes.filter((node) => (node.cycle || 0) > 0).length / atoms;
  const chargeValues = nodes.map((node) => node.charge || 0);
  const positiveCharge = chargeValues.reduce((sum, charge) => sum + Math.max(0, charge), 0);
  const negativeCharge = chargeValues.reduce((sum, charge) => sum + Math.max(0, -charge), 0);
  const chargeSeparation = Math.min(1, Math.min(positiveCharge, negativeCharge));
  const localStrains = nodes.map((node) => node.localBondStrain || 0);
  const polarityContext = nodes.map((node) => node.polarityContext || 0);
  const bondStabilities = edges.map((edge) => edge.bondStability || 0);
  const bondStrains = edges.map((edge) => edge.bondStrain || 0);
  const bondEnergies = edges.map((edge) => edge.bondEnergy || 0);
  const atomCounts = new Map();
  for (const node of nodes) atomCounts.set(node.type & 0xff, (atomCounts.get(node.type & 0xff) || 0) + 1);
  const atomComposition = [...atomCounts.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([type, count]) => `atom${type}x${count}`);
  const roles = nodes.map((node) => topologyRole(node, degrees[node.index] || 0));
  const distances = graphDistanceMatrix(view.adjacency);
  const centrality = nodes.map((node) => radialCentrality(distances[node.index], atoms));
  const centralityScores = centrality.map((item) => item.score);
  const centralCharge = average(nodes.map((node, index) => Math.abs(node.charge || 0) * centralityScores[index]));
  const peripheralCharge = average(nodes.map((node, index) => Math.abs(node.charge || 0) * (1 - centralityScores[index])));
  const centralStrain = average(nodes.map((node, index) => (node.localBondStrain || 0) * centralityScores[index]));
  const peripheralStrain = average(nodes.map((node, index) => (node.localBondStrain || 0) * (1 - centralityScores[index])));
  const spectral = graphSpectralMoments(fields, view);

  addFeature(features, {
    key: [
      'molecule.topology',
      `atoms${Math.min(63, atoms)}`,
      `bonds${Math.min(63, bonds)}`,
      `components${Math.min(15, components)}`,
      `cycleRank${Math.min(15, cycleRank)}`,
      `density${bin(bonds / possibleEdges, 8)}`,
      `degreeSpread${bin(spread(degrees) / 4, 8)}`,
      `terminal${bin(terminalFraction, 8)}`,
      `branch${bin(branchFraction, 8)}`,
      `isolated${bin(isolatedFraction, 8)}`,
      `cyclic${bin(cyclicFraction, 8)}`,
    ].join(':'),
    kind: 'molecule.topology',
    description: `whole-molecule topology with ${atoms} atoms, ${bonds} bonds, ${components} components, cycle rank ${cycleRank}`,
    weight: 1.8,
  }, entry.quantity);

  addFeature(features, {
    key: [
      'topology.spectrum.moments',
      `atoms${Math.min(63, atoms)}`,
      `components${Math.min(15, components)}`,
      `walk2${saturatingBin(spectral.walk2, Math.max(1, atoms * 2), 10)}`,
      `triangle3${saturatingBin(spectral.triangleWalk3, Math.max(1, atoms * 3), 10)}`,
      `wDegreeMean${saturatingBin(spectral.weightedDegreeMean, 3, 10)}`,
      `wDegreeSpread${saturatingBin(spectral.weightedDegreeSpread, 2, 10)}`,
      `cycleRank${Math.min(15, cycleRank)}`,
    ].join(':'),
    kind: 'topology.spectrum',
    description: `weighted graph walk spectrum with walk-2 ${(spectral.walk2 || 0).toFixed(3)}, triangle walk-3 ${(spectral.triangleWalk3 || 0).toFixed(3)}, and weighted degree spread ${(spectral.weightedDegreeSpread || 0).toFixed(3)}`,
    weight: 1.25 + 0.20 * clamp01(cycleRank / Math.max(1, atoms)) + 0.15 * clamp01(spectral.weightedDegreeSpread / 3),
  }, entry.quantity);

  addFeature(features, {
    key: [
      'topology.centrality.summary',
      `spread${bin(spread(centralityScores), 8)}`,
      `coreCharge${bin(centralCharge, 8)}`,
      `rimCharge${bin(peripheralCharge, 8)}`,
      `coreStrain${bin(centralStrain, 8)}`,
      `rimStrain${bin(peripheralStrain, 8)}`,
      `meanDistance${bin(average(centrality.map((item) => item.meanDistance / Math.max(1, atoms - 1))), 8)}`,
    ].join(':'),
    kind: 'topology.centrality',
    description: `radial field placement with central charge ${centralCharge.toFixed(3)}, peripheral charge ${peripheralCharge.toFixed(3)}, and centrality spread ${spread(centralityScores).toFixed(3)}`,
    weight: 1.15
      + 0.25 * Math.abs(centralCharge - peripheralCharge)
      + 0.15 * Math.abs(centralStrain - peripheralStrain),
  }, entry.quantity);

  addFeature(features, {
    key: [
      'molecule.composition',
      ...atomComposition,
      `valenceMean${bin(average(nodes.map((node) => (node.valence || 0) / 4)), 8)}`,
      `enMean${bin(average(nodes.map((node) => node.enN || 0)), 8)}`,
      `radiusMean${bin(average(nodes.map((node) => node.rN || 0)), 8)}`,
    ].join(':'),
    kind: 'molecule.composition',
    description: `whole-molecule atom composition ${atomComposition.join(', ')}`,
    weight: 1.6,
  }, entry.quantity);

  addFeature(features, {
    key: [
      'molecule.field',
      `formalEnergy${signedBin(formalPotential || 0, 11)}`,
      `chargeMean${signedBin(average(chargeValues), 9)}`,
      `chargeAbs${bin(average(chargeValues.map(Math.abs)), 8)}`,
      `chargeSep${bin(chargeSeparation, 8)}`,
      `polaritySpread${bin(spread(polarityContext), 8)}`,
      `strainMean${bin(average(localStrains), 8)}`,
      `bondStrain${bin(average(bondStrains), 8)}`,
      `bondStable${bin(average(bondStabilities), 8)}`,
      `bondEnergy${signedBin(average(bondEnergies), 11)}`,
      `bondEnergySpread${bin(spread(bondEnergies), 8)}`,
    ].join(':'),
    kind: 'molecule.field',
    description: `whole-molecule field/energy state with formal potential ${(formalPotential || 0).toFixed(3)}, charge separation ${chargeSeparation.toFixed(3)}, and mean strain ${average(localStrains).toFixed(3)}`,
    weight: 1.55 + 0.35 * chargeSeparation + 0.25 * average(localStrains),
  }, entry.quantity);

  const atomScale = entry.quantity / Math.max(1, atoms);
  for (const node of nodes) {
    const role = roles[node.index] || topologyRole(node, (view.adjacency[node.index] || []).length);
    const radial = centrality[node.index] || radialCentrality([], atoms);
    addFeature(features, {
      key: [
        'atom.composition',
        `atom${node.type & 0xff}`,
        `valence${node.valence || 0}`,
        `en${bin(node.enN || 0, 8)}`,
        `radius${bin(node.rN || 0, 8)}`,
      ].join(':'),
      kind: 'atom.composition',
      description: `atom-${node.type & 0xff} composition with valence ${node.valence || 0}`,
      weight: 0.9,
    }, atomScale);
    addFeature(features, {
      key: [
        'atom.field',
        `atom${node.type & 0xff}`,
        `q${chargeLabel(node.charge || 0)}`,
        `free-${freeLabel(node.free || 0)}`,
        strainLabel(node.localBondStrain || 0),
        exposureLabel(node.accessibility || 0),
        (node.cycle || 0) > 0 ? 'cyclic' : 'acyclic',
        (node.branch || 0) > 0 ? 'branched' : 'linear',
        `polarity${signedBin(node.polarityContext || 0, 9)}`,
      ].join(':'),
      kind: 'atom.field',
      description: `atom-${node.type & 0xff} ${chargeLabel(node.charge || 0)} ${freeLabel(node.free || 0)} ${exposureLabel(node.accessibility || 0)} field site`,
      weight: 0.55
        + 0.20 * Math.abs(node.charge || 0)
        + 0.15 * (node.free || 0)
        + 0.10 * (node.accessibility || 0),
    }, atomScale);
    addFeature(features, {
      key: [
        'topology.role.field',
        role,
        `atom${node.type & 0xff}`,
        `q${chargeLabel(node.charge || 0)}`,
        `free-${freeLabel(node.free || 0)}`,
        exposureLabel(node.accessibility || 0),
        strainLabel(node.localBondStrain || 0),
        `polarity${signedBin(node.polarityContext || 0, 9)}`,
      ].join(':'),
      kind: 'topology.role',
      description: `${role} topology role carrying atom-${node.type & 0xff} ${chargeLabel(node.charge || 0)} ${freeLabel(node.free || 0)} ${exposureLabel(node.accessibility || 0)} field`,
      weight: 0.75
        + 0.20 * Math.abs(node.charge || 0)
        + 0.15 * (node.free || 0)
        + 0.10 * (node.localBondStrain || 0),
    }, atomScale);
    addFeature(features, {
      key: [
        'topology.centrality.field',
        centralityLabel(radial.score),
        `centrality${bin(radial.score, 8)}`,
        `ecc${bin(radial.eccentricity / Math.max(1, atoms - 1), 8)}`,
        role,
        `atom${node.type & 0xff}`,
        `q${chargeLabel(node.charge || 0)}`,
        `free-${freeLabel(node.free || 0)}`,
        strainLabel(node.localBondStrain || 0),
        `polarity${signedBin(node.polarityContext || 0, 9)}`,
      ].join(':'),
      kind: 'topology.centrality',
      description: `${centralityLabel(radial.score)} ${role} atom-${node.type & 0xff} radial field with ${chargeLabel(node.charge || 0)} charge and eccentricity ${radial.eccentricity}`,
      weight: 0.70
        + 0.18 * radial.score
        + 0.20 * Math.abs(node.charge || 0)
        + 0.12 * (node.localBondStrain || 0),
    }, atomScale);
  }

  const bondScale = entry.quantity / Math.max(1, bonds);
  for (const edge of edges) {
    addFeature(features, {
      key: [
        'bond.field',
        `order${edge.order || 0}`,
        `polar${signedBin(edge.polarity || 0, 9)}`,
        `strain${bin(edge.bondStrain || 0, 8)}`,
        `stable${bin(edge.bondStability || 0, 8)}`,
        `energy${signedBin(edge.bondEnergy || 0, 11)}`,
        edge.cyclic ? 'cyclic' : 'acyclic',
      ].join(':'),
      kind: 'bond.field',
      description: `order-${edge.order || 0} ${edge.cyclic ? 'cyclic' : 'acyclic'} bond field with ${strainLabel(edge.bondStrain || 0)} strain and ${chargeLabel(edge.polarity || 0)} polarity`,
      weight: 0.8
        + 0.10 * Math.min(3, edge.order || 0)
        + 0.15 * Math.abs(edge.polarity || 0)
        + 0.15 * (edge.bondStrain || 0),
    }, bondScale);
  }

  const pairScale = entry.quantity / Math.max(1, atoms * (atoms - 1) / 2);
  for (let leftIndex = 0; leftIndex < nodes.length; leftIndex++) {
    for (let rightIndex = leftIndex + 1; rightIndex < nodes.length; rightIndex++) {
      const left = nodes[leftIndex];
      const right = nodes[rightIndex];
      const distance = distances[left.index]?.[right.index] ?? -1;
      const leftRole = roles[left.index] || topologyRole(left, (view.adjacency[left.index] || []).length);
      const rightRole = roles[right.index] || topologyRole(right, (view.adjacency[right.index] || []).length);
      const chargeProduct = (left.charge || 0) * (right.charge || 0);
      const fieldDelta = Math.abs((left.polarityContext || 0) - (right.polarityContext || 0));
      addFeature(features, {
        key: [
          'topology.distance.field',
          distance < 0 ? 'disconnected' : `d${Math.min(6, distance)}`,
          pairRole(leftRole, rightRole),
          pairRole(`atom${left.type & 0xff}`, `atom${right.type & 0xff}`),
          `q${signedBin(chargeProduct, 7)}`,
          `free${bin(Math.max(left.free || 0, right.free || 0), 6)}`,
          `fieldDelta${bin(fieldDelta, 8)}`,
          `strain${bin(((left.localBondStrain || 0) + (right.localBondStrain || 0)) / 2, 8)}`,
        ].join(':'),
        kind: 'topology.distance',
        description: `${distance < 0 ? 'disconnected' : `${distance}-bond`} ${leftRole}/${rightRole} pair with ${chargeLabel(left.charge || 0)}-${chargeLabel(right.charge || 0)} field placement`,
        weight: 0.5
          + 0.18 * Math.min(1, Math.max(0, distance < 0 ? 1 : distance / Math.max(1, atoms - 1)))
          + 0.18 * Math.abs(chargeProduct)
          + 0.14 * clamp01(fieldDelta),
      }, pairScale);
    }
  }
}

function addSupplyScaleFeatures(features, entryAnalyses, totalQuantity) {
  if (totalQuantity <= EPSILON || entryAnalyses.length === 0) return;
  const species = entryAnalyses.length;
  const shares = entryAnalyses.map((entry) => entry.quantity / totalQuantity);
  const entropy = -shares.reduce((sum, share) => (
    share > EPSILON ? sum + share * Math.log2(share) : sum
  ), 0) / Math.max(EPSILON, Math.log2(Math.max(2, species)));
  addFeature(features, {
    key: [
      'context.scale.total',
      `q${logQuantityBin(totalQuantity, 20)}`,
      `sat${bin(totalQuantity / (totalQuantity + 8), 8)}`,
      `species${Math.min(31, species)}`,
    ].join(':'),
    kind: 'context.scale',
    description: `total source supply ${totalQuantity.toFixed(3)} across ${species} species`,
    weight: 2.4,
  }, totalQuantity);
  addFeature(features, {
    key: [
      'context.scale.mixture',
      `entropy${bin(entropy, 8)}`,
      `mean${logQuantityBin(totalQuantity / species, 16)}`,
    ].join(':'),
    kind: 'context.scale',
    description: `source concentration spread with ${entropy.toFixed(3)} normalized supply entropy`,
    weight: 1.1,
  }, totalQuantity);

  for (const entry of entryAnalyses) {
    const share = entry.quantity / totalQuantity;
    const atoms = entry.fields?.nodes?.length || 0;
    const bonds = entry.fields?.edges?.length || 0;
    addFeature(features, {
      key: [
        'context.scale.species',
        `q${logQuantityBin(entry.quantity, 20)}`,
        `share${bin(share, 10)}`,
        `atoms${Math.min(31, atoms)}`,
        `bonds${Math.min(31, bonds)}`,
        `energy${signedBin(entry.formalPotential || 0, 9)}`,
      ].join(':'),
      kind: 'context.scale',
      description: `species supply ${entry.quantity.toFixed(3)} (${(share * 100).toFixed(1)}%) over ${atoms} atoms/${bonds} bonds`,
      weight: 0.45 + 0.55 * share,
    }, entry.quantity);
  }
}

function addUnaryOpportunityFeatures(features, entry, fields, view) {
  const scale = entry.quantity;
  for (const edge of fields.edges || []) {
    const left = fields.nodes[edge.a];
    const right = fields.nodes[edge.b];
    if (!left || !right) continue;
    const exposure = ((left.accessibility || 0) + (right.accessibility || 0)) / 2;
    const breakWeight = clamp01((0.55 * (edge.bondStrain || 0) + 0.45 * (1 - (edge.bondStability || 0))) * (0.45 + 0.55 * exposure));
    addFeature(features, {
      key: [
        'opportunity.unary.break',
        `order${edge.order || 0}`,
        `strain${bin(edge.bondStrain || 0, 5)}`,
        `stable${bin(edge.bondStability || 0, 5)}`,
        `polar${signedBin(edge.polarity || 0, 7)}`,
        edge.cyclic ? 'cyclic' : 'acyclic',
      ].join(':'),
      kind: 'opportunity.unary',
      description: `break opportunity on order-${edge.order || 0} ${strainLabel(edge.bondStrain || 0)} ${edge.cyclic ? 'cyclic' : 'acyclic'} bond`,
      weight: breakWeight,
    }, scale);

    const chargeWeight = clamp01((edge.enDiff || 0) * (1 - (edge.bondStrain || 0)) * Math.max(Math.abs(left.charge || 0), Math.abs(right.charge || 0)));
    addFeature(features, {
      key: [
        'opportunity.unary.charge-transfer',
        `en${bin(edge.enDiff || 0, 5)}`,
        `strain${bin(edge.bondStrain || 0, 5)}`,
        `q${signedBin((left.charge || 0) - (right.charge || 0), 7)}`,
      ].join(':'),
      kind: 'opportunity.unary',
      description: `charge-transfer opportunity across ${chargeLabel(left.charge || 0)}-${chargeLabel(right.charge || 0)} bond`,
      weight: chargeWeight,
    }, scale);
  }

  const sites = orderedSites(fields, DEFAULT_SITE_LIMIT + 2);
  const bonded = new Set((fields.edges || []).map((edge) => edgeKey(edge.a, edge.b)));
  let emitted = 0;
  for (let leftIndex = 0; leftIndex < sites.length; leftIndex++) {
    for (let rightIndex = leftIndex + 1; rightIndex < sites.length; rightIndex++) {
      const left = sites[leftIndex].node;
      const right = sites[rightIndex].node;
      if (bonded.has(edgeKey(left.index, right.index))) continue;
      if (!sameComponent(left.index, right.index, view.adjacency)) continue;
      const potential = sitePairPotential(left, right);
      addFeature(features, {
        key: [
          'opportunity.unary.ring-closure',
          siteClass(left),
          siteClass(right),
          `fit${bin(potential, 5)}`,
        ].join(':'),
        kind: 'opportunity.unary',
        description: `ring-closure opportunity between ${freeLabel(left.free || 0)} ${chargeLabel(left.charge || 0)} and ${freeLabel(right.free || 0)} ${chargeLabel(right.charge || 0)} sites`,
        weight: potential,
      }, scale);
      emitted++;
      if (emitted >= DEFAULT_PAIR_LIMIT) return;
    }
  }
}

function sameComponent(left, right, adjacency) {
  const visited = new Set([left]);
  const stack = [left];
  while (stack.length) {
    const current = stack.pop();
    if (current === right) return true;
    for (const next of adjacency[current] || []) {
      if (visited.has(next)) continue;
      visited.add(next);
      stack.push(next);
    }
  }
  return false;
}

function pairOpportunityCandidate(leftEntry, leftSite, rightEntry, rightSite, mode, totalQuantity) {
  const left = leftSite.node;
  const right = rightSite.node;
  const potential = sitePairPotential(left, right);
  if (potential <= EPSILON) return null;
  const leftShare = leftEntry.quantity / Math.max(EPSILON, totalQuantity);
  const rightShare = rightEntry.quantity / Math.max(EPSILON, totalQuantity);
  const quantityWeight = mode === 'same'
    ? leftShare * leftShare * clamp01(leftEntry.quantity / (leftEntry.quantity + 2))
    : 2 * leftShare * rightShare;
  const feature = {
    key: [
      `opportunity.pair.${mode}.synthesis`,
      siteClass(left),
      siteClass(right),
      `fit${bin(potential, 5)}`,
      `gradient${bin(Math.abs((leftEntry.formalPotential || 0) - (rightEntry.formalPotential || 0)), 5)}`,
    ].join(':'),
    kind: `opportunity.pair.${mode}`,
    description: `${mode}-species synthesis opportunity between ${freeLabel(left.free || 0)} ${chargeLabel(left.charge || 0)} and ${freeLabel(right.free || 0)} ${chargeLabel(right.charge || 0)} sites`,
    weight: potential * quantityWeight,
  };
  const amountScale = Math.max(EPSILON, totalQuantity);
  return {
    feature,
    amountScale,
    score: feature.weight * amountScale,
  };
}

function addPairOpportunityFeatures(features, entryAnalyses, totalQuantity, siteLimit, pairLimit) {
  if (pairLimit <= 0 || totalQuantity <= EPSILON) return;
  const candidates = [];
  for (let leftIndex = 0; leftIndex < entryAnalyses.length; leftIndex++) {
    const left = entryAnalyses[leftIndex];
    for (let siteA = 0; siteA < left.sites.length; siteA++) {
      for (let siteB = siteA; siteB < left.sites.length; siteB++) {
        const candidate = pairOpportunityCandidate(left, left.sites[siteA], left, left.sites[siteB], 'same', totalQuantity);
        if (candidate) candidates.push(candidate);
      }
    }
    for (let rightIndex = leftIndex + 1; rightIndex < entryAnalyses.length; rightIndex++) {
      const right = entryAnalyses[rightIndex];
      for (const leftSite of left.sites.slice(0, siteLimit)) {
        for (const rightSite of right.sites.slice(0, siteLimit)) {
          const candidate = pairOpportunityCandidate(left, leftSite, right, rightSite, 'distinct', totalQuantity);
          if (candidate) candidates.push(candidate);
        }
      }
    }
  }
  candidates
    .sort((left, right) => right.score - left.score || left.feature.key.localeCompare(right.feature.key))
    .slice(0, pairLimit)
    .forEach((candidate) => addFeature(features, candidate.feature, candidate.amountScale));
}

function normalizeFeatureMap(features, vectorDimensions) {
  const total = [...features.values()].reduce((sum, feature) => sum + feature.rawWeight, 0);
  const normalized = [...features.values()]
    .map((feature) => ({
      key: feature.key,
      kind: feature.kind,
      description: feature.description,
      weight: total > EPSILON ? feature.rawWeight / total : 0,
    }))
    .filter((feature) => feature.weight > EPSILON)
    .sort((left, right) => right.weight - left.weight || left.key.localeCompare(right.key));
  return {
    features: normalized,
    featureWeights: Object.fromEntries(normalized.map((feature) => [feature.key, feature.weight])),
    vector: sketchFeatures(normalized, vectorDimensions),
  };
}

function sketchFeatures(features, dimensions) {
  const vector = new Float64Array(dimensions);
  for (const feature of features) {
    const index = stableHashUint(feature.key) % dimensions;
    vector[index] += feature.weight;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return Array.from(vector, (value) => (norm > EPSILON ? value / norm : 0));
}

function fingerprintFromWeights(featureWeights) {
  if (Array.isArray(featureWeights)) return { featureWeights: Object.fromEntries(featureWeights.map((value, index) => [String(index), Number(value) || 0])) };
  return featureWeights?.featureWeights ? featureWeights : { featureWeights: featureWeights || {} };
}

function sparseCentroid(fingerprints) {
  const weights = new Map();
  for (const fingerprint of fingerprints) {
    for (const [key, value] of Object.entries(fingerprint.featureWeights || {})) {
      weights.set(key, (weights.get(key) || 0) + value / Math.max(1, fingerprints.length));
    }
  }
  return { featureWeights: Object.fromEntries([...weights.entries()].sort(([left], [right]) => left.localeCompare(right))) };
}

export function buildChemicalMotifFingerprint(sourceOrContract = [], options = {}) {
  const radii = (options.radii?.length ? options.radii : DEFAULT_RADII)
    .map((radius) => Math.max(1, Math.min(3, Math.round(Number(radius) || 1))));
  const siteLimit = Math.max(1, Math.min(8, Math.round(Number(options.siteLimit) || DEFAULT_SITE_LIMIT)));
  const pairLimit = Math.max(0, Math.min(256, Math.round(Number(options.pairLimit) || DEFAULT_PAIR_LIMIT)));
  const vectorDimensions = Math.max(16, Math.min(2048, Math.round(Number(options.vectorDimensions) || DEFAULT_VECTOR_DIMENSIONS)));
  const entries = normalizeEntries(sourceOrContract);
  const features = new Map();
  const entryAnalyses = [];
  const totalQuantity = entries.reduce((sum, entry) => sum + entry.quantity, 0);

  for (const entry of entries) {
    const fields = formalFieldsOf(entry.chemical);
    const view = graphView(fields);
    const formalPotential = (() => {
      try {
        return entry.chemical._formalEnergy?.({ temperatureK: 298.15, availableEnergy: 0.55 }) || 0;
      } catch {
        return 0;
      }
    })();
    addMoleculeGlobalFeatures(features, entry, fields, view, formalPotential);
    for (const radius of radii) {
      for (const node of fields.nodes || []) {
        const motif = rootedMotifFeature(fields, view, node.index, radius);
        if (!motif) continue;
        addFeature(features, motif.exact, entry.quantity);
        addFeature(features, motif.family, entry.quantity);
      }
    }
    addUnaryOpportunityFeatures(features, entry, fields, view);
    entryAnalyses.push({
      ...entry,
      fields,
      sites: orderedSites(fields, siteLimit),
      formalPotential,
    });
  }

  addSupplyScaleFeatures(features, entryAnalyses, totalQuantity);
  addPairOpportunityFeatures(features, entryAnalyses, totalQuantity, siteLimit, pairLimit);
  const normalized = normalizeFeatureMap(features, vectorDimensions);

  return {
    version: CHEMICAL_MOTIF_FINGERPRINT_VERSION,
    source: {
      species: entries.length,
      totalQuantity,
      signature: sourceSignature(entries),
    },
    protocol: {
      radii,
      siteLimit,
      pairLimit,
      vectorDimensions,
      representation: 'sparse coupled molecule, atom, bond, graph-distance, topology-role, centrality, graph-spectrum, energy-decorated motif and opportunity spectrum',
    },
    vectorLabels: Array.from({ length: vectorDimensions }, (_, index) => `motifSketch.${index}`),
    vector: normalized.vector,
    features: normalized.features,
    featureWeights: normalized.featureWeights,
  };
}

export function chemicalMotifFingerprintDistance(left, right) {
  const leftWeights = fingerprintFromWeights(left).featureWeights;
  const rightWeights = fingerprintFromWeights(right).featureWeights;
  const keys = new Set([...Object.keys(leftWeights), ...Object.keys(rightWeights)]);
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (const key of keys) {
    const leftValue = Number(leftWeights[key]) || 0;
    const rightValue = Number(rightWeights[key]) || 0;
    dot += leftValue * rightValue;
    leftNorm += leftValue * leftValue;
    rightNorm += rightValue * rightValue;
  }
  if (leftNorm <= EPSILON && rightNorm <= EPSILON) return 0;
  if (leftNorm <= EPSILON || rightNorm <= EPSILON) return 1;
  return clamp01(1 - dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm)));
}

export function explainChemicalMotifDifference(left, right, options = {}) {
  const limit = Math.max(1, Math.min(32, Math.round(Number(options.limit) || 8)));
  const leftFeatureMap = new Map((left.features || []).map((feature) => [feature.key, feature]));
  const rightFeatureMap = new Map((right.features || []).map((feature) => [feature.key, feature]));
  const leftWeights = fingerprintFromWeights(left).featureWeights;
  const rightWeights = fingerprintFromWeights(right).featureWeights;
  const keys = new Set([...Object.keys(leftWeights), ...Object.keys(rightWeights)]);
  return [...keys].map((key) => {
    const delta = (Number(rightWeights[key]) || 0) - (Number(leftWeights[key]) || 0);
    const feature = rightFeatureMap.get(key) || leftFeatureMap.get(key);
    return {
      key,
      kind: feature?.kind || 'feature',
      description: feature?.description || key,
      delta,
      direction: delta >= 0 ? 'right' : 'left',
      magnitude: Math.abs(delta),
    };
  })
    .filter((item) => item.magnitude > EPSILON)
    .sort((a, b) => b.magnitude - a.magnitude || a.key.localeCompare(b.key))
    .slice(0, limit);
}

export function discoverChemicalMotifGroups(fingerprints = [], options = {}) {
  const maxDistance = Number.isFinite(options.maxDistance) ? Math.max(0, Number(options.maxDistance)) : 0.35;
  const sorted = [...fingerprints].sort((left, right) => (
    String(left?.source?.signature || '').localeCompare(String(right?.source?.signature || ''))
  ));
  const groups = [];
  for (const fingerprint of sorted) {
    let best = null;
    for (const group of groups) {
      const distance = chemicalMotifFingerprintDistance(fingerprint, group.centroid);
      if (!best || distance < best.distance) best = { group, distance };
    }
    if (!best || best.distance > maxDistance) {
      groups.push({
        id: `motif-group-${groups.length}`,
        members: [fingerprint],
        centroid: sparseCentroid([fingerprint]),
      });
    } else {
      best.group.members.push(fingerprint);
      best.group.centroid = sparseCentroid(best.group.members);
    }
  }
  return groups.map((group, index) => {
    const centroidFeatures = Object.entries(group.centroid.featureWeights)
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
      .slice(0, 8);
    return {
      id: `motif-group-${index}`,
      size: group.members.length,
      memberSignatures: group.members.map((member) => member.source?.signature),
      centroid: group.centroid,
      descriptionFeatures: centroidFeatures.map(([key, weight]) => ({ key, weight })),
    };
  });
}
