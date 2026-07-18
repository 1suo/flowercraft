import { Chemical } from './chemical.js';
import { stableHashString, stableHashUint, structuralKeyOf } from './determinism.js';

export const CHEMICAL_MOTIF_FINGERPRINT_VERSION = 'fc-chemical-motif-fingerprint-9';

const EPSILON = 1e-9;
const DEFAULT_RADII = Object.freeze([1, 2]);
const DEFAULT_VECTOR_DIMENSIONS = 512;
const DEFAULT_SITE_LIMIT = 4;
const DEFAULT_PAIR_LIMIT = 96;
const WEAK_BOND_THRESHOLDS = Object.freeze([0.36, 0.58]);
const MAX_FRAGMENT_FEATURES = 16;
const MAX_FRAGMENT_CUT_FEATURES = 8;
const MAX_FRAGMENT_LOCAL_MOTIFS = 32;
const MAX_REPEAT_FEATURES = 8;
const MAX_BLOCK_FEATURES = 12;
const MAX_BRIDGE_FEATURES = 8;
const MAX_FIELD_DISTANCE_BUCKETS = 7;
const MAX_PATH_STATE_FEATURES = 48;
const MAX_PATH_STATE_DISTANCE = 6;
const CHEMICAL_GRAPH_INPUT_SNAPSHOTS = new WeakMap();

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

function graphInputMatches(snapshot, chemical) {
  const nodes = Array.isArray(chemical?.nodes) ? chemical.nodes : [];
  const edges = Array.isArray(chemical?.edges) ? chemical.edges : [];
  if (!snapshot || snapshot.nodes.length !== nodes.length || snapshot.edges.length !== edges.length) return false;
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index] || {};
    const cached = snapshot.nodes[index];
    if (!Object.is(cached[0], node.type)
      || !Object.is(cached[1], node.charge)
      || !Object.is(cached[2], node.chirality)) return false;
  }
  for (let index = 0; index < edges.length; index++) {
    const edge = edges[index] || [];
    const cached = snapshot.edges[index];
    if (!Object.is(cached[0], edge[0])
      || !Object.is(cached[1], edge[1])
      || !Object.is(cached[2], edge[2])) return false;
  }
  return true;
}

function retainGraphInputSnapshot(chemical) {
  CHEMICAL_GRAPH_INPUT_SNAPSHOTS.set(chemical, {
    nodes: (Array.isArray(chemical?.nodes) ? chemical.nodes : []).map((node) => [
      node?.type,
      node?.charge,
      node?.chirality,
    ]),
    edges: (Array.isArray(chemical?.edges) ? chemical.edges : []).map((edge) => [
      edge?.[0],
      edge?.[1],
      edge?.[2],
    ]),
  });
}

function ensureChemicalMotifGraph(chemical) {
  if (!chemical || typeof chemical !== 'object') return;
  try {
    const inputChanged = !graphInputMatches(CHEMICAL_GRAPH_INPUT_SNAPSHOTS.get(chemical), chemical);
    const topologyMissing = !chemical.topology || chemical.topology.length !== chemical.nodes?.length;
    if (inputChanged || topologyMissing) chemical.initTopology?.();
    if (inputChanged || topologyMissing || !CHEMICAL_GRAPH_INPUT_SNAPSHOTS.has(chemical)) {
      retainGraphInputSnapshot(chemical);
    }
  } catch {
    // Malformed custom inputs retain the fingerprint caller's empty-field fallback.
  }
}

function normalizeEntries(sourceOrContract = []) {
  const grouped = new Map();
  for (const item of sourceItems(sourceOrContract)) {
    const chemical = sourceChemicalOf(item);
    const quantity = sourceQuantityOf(item);
    if (!chemical || quantity <= EPSILON) continue;
    ensureChemicalMotifGraph(chemical);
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

export function getChemicalMotifFormalFields(chemical) {
  try {
    ensureChemicalMotifGraph(chemical);
    return chemical._computeFormalFields?.() || { nodes: [], edges: [] };
  } catch {
    return { nodes: [], edges: [] };
  }
}

const formalFieldsOf = getChemicalMotifFormalFields;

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

function graphViewWithoutEdges(fields, omittedEdgeKeys = new Set()) {
  const adjacency = Array.from({ length: fields.nodes?.length || 0 }, () => []);
  const edgeByKey = new Map();
  for (const edge of fields.edges || []) {
    if (!adjacency[edge.a] || !adjacency[edge.b]) continue;
    const key = edgeKey(edge.a, edge.b);
    edgeByKey.set(key, edge);
    if (omittedEdgeKeys.has(key)) continue;
    adjacency[edge.a].push(edge.b);
    adjacency[edge.b].push(edge.a);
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

function distanceBucket(distance) {
  return distance < 0 ? 'disconnected' : `d${Math.min(6, distance)}`;
}

function shortestPathSteps(view, distances, start, end) {
  const totalDistance = distances[start]?.[end] ?? -1;
  if (totalDistance <= 0 || totalDistance > MAX_PATH_STATE_DISTANCE) return [];
  let current = start;
  const steps = [];
  for (let remaining = totalDistance; remaining > 0; remaining--) {
    const next = (view.adjacency[current] || [])
      .filter((neighbor) => (distances[neighbor]?.[end] ?? -1) === remaining - 1)
      .sort((left, right) => left - right)[0];
    if (next === undefined) return [];
    const edge = view.edgeByKey.get(edgeKey(current, next));
    if (!edge) return [];
    steps.push({ edge, from: current, to: next });
    current = next;
  }
  return current === end ? steps : [];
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

function bondWeakness(edge) {
  const orderWeakness = 1 - Math.min(1, (edge.order || 1) / 3);
  return clamp01(
    0.34 * (1 - (edge.bondStability || 0))
    + 0.30 * (edge.bondStrain || 0)
    + 0.16 * orderWeakness
    + 0.12 * Math.max(0, -(edge.bondEnergy || 0))
    + 0.08 * Math.abs(edge.polarity || 0)
  );
}

function weakBondLabel(score) {
  if (score >= 0.66) return 'labile';
  if (score >= 0.5) return 'weak';
  return 'soft';
}

function componentsAfterCuts(adjacency, cutKeys) {
  const visited = new Set();
  const components = [];
  for (let index = 0; index < adjacency.length; index++) {
    if (visited.has(index)) continue;
    const stack = [index];
    const ids = [];
    visited.add(index);
    while (stack.length) {
      const current = stack.pop();
      ids.push(current);
      for (const next of adjacency[current] || []) {
        if (cutKeys.has(edgeKey(current, next)) || visited.has(next)) continue;
        visited.add(next);
        stack.push(next);
      }
    }
    components.push(ids.sort((left, right) => left - right));
  }
  return components.sort((left, right) => right.length - left.length || left[0] - right[0]);
}

function fragmentEdges(fields, ids, cutKeys = new Set()) {
  const idSet = new Set(ids);
  return (fields.edges || [])
    .filter((edge) => (
      idSet.has(edge.a) &&
      idSet.has(edge.b) &&
      !cutKeys.has(edgeKey(edge.a, edge.b))
    ))
    .sort((left, right) => (
      Math.min(left.a, left.b) - Math.min(right.a, right.b) ||
      Math.max(left.a, left.b) - Math.max(right.a, right.b)
    ));
}

function fragmentSignature(fields, ids, edges) {
  const idSet = new Set(ids);
  let colors = new Map(ids.map((id) => [id, compactNodeToken(fields.nodes[id], false, 0)]));
  for (let round = 0; round < 3; round++) {
    const nextColors = new Map();
    for (const id of ids) {
      const neighbors = edges
        .filter((edge) => edge.a === id || edge.b === id)
        .map((edge) => {
          const neighbor = edge.a === id ? edge.b : edge.a;
          if (!idSet.has(neighbor)) return null;
          return `${compactEdgeToken(edge)}>${colors.get(neighbor)}`;
        })
        .filter(Boolean)
        .sort();
      nextColors.set(id, stableHashString(`${colors.get(id)}|${neighbors.join(',')}`));
    }
    colors = nextColors;
  }
  const nodeColors = ids.map((id) => colors.get(id)).sort();
  const edgeTokens = edges.map((edge) => {
    const left = colors.get(edge.a);
    const right = colors.get(edge.b);
    return `${left < right ? left : right}-${left < right ? right : left}:${compactEdgeToken(edge)}`;
  }).sort();
  return stableHashString([
    `n${ids.length}`,
    nodeColors.join('|'),
    edgeTokens.join('|'),
  ].join('::'));
}

function fragmentAtomSummary(fields, ids) {
  const counts = new Map();
  for (const id of ids) {
    const node = fields.nodes[id];
    if (!node) continue;
    counts.set(node.type & 0xff, (counts.get(node.type & 0xff) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([type, count]) => `atom${type}x${count}`)
    .join('.');
}

function substituentSignature(fields, view, centerIndex, neighborIndex) {
  const visited = new Set([centerIndex, neighborIndex]);
  const stack = [neighborIndex];
  const ids = [];
  while (stack.length) {
    const current = stack.pop();
    ids.push(current);
    for (const next of view.adjacency[current] || []) {
      if (visited.has(next)) continue;
      visited.add(next);
      stack.push(next);
    }
  }
  const edges = fragmentEdges(fields, ids, new Set([edgeKey(centerIndex, neighborIndex)]));
  return fragmentSignature(fields, ids.sort((left, right) => left - right), edges);
}

function chiralityLabel(chirality) {
  if (chirality > 0) return 'declared-positive';
  if (chirality < 0) return 'declared-negative';
  return 'candidate-only';
}

function graphBlockAnalysis(fields, view) {
  const nodes = fields.nodes || [];
  const discovery = new Int32Array(nodes.length).fill(-1);
  const low = new Int32Array(nodes.length).fill(-1);
  const parent = new Int32Array(nodes.length).fill(-1);
  const edgeStack = [];
  const articulation = new Set();
  const bridgeKeys = new Set();
  const blocks = [];
  let time = 0;

  const popBlock = (stopKey) => {
    const edges = [];
    while (edgeStack.length) {
      const item = edgeStack.pop();
      edges.push(item.edge);
      if (item.key === stopKey) break;
    }
    if (!edges.length) return;
    const ids = [...new Set(edges.flatMap((edge) => [edge.a, edge.b]))].sort((left, right) => left - right);
    blocks.push({ ids, edges });
  };

  const visit = (current) => {
    discovery[current] = time;
    low[current] = time;
    time++;
    let childCount = 0;
    for (const next of view.adjacency[current] || []) {
      const key = edgeKey(current, next);
      const edge = view.edgeByKey.get(key);
      if (!edge) continue;
      if (discovery[next] === -1) {
        parent[next] = current;
        childCount++;
        edgeStack.push({ key, edge });
        visit(next);
        low[current] = Math.min(low[current], low[next]);
        if ((parent[current] === -1 && childCount > 1) || (parent[current] !== -1 && low[next] >= discovery[current])) {
          articulation.add(current);
          popBlock(key);
        } else if (parent[current] === -1 && low[next] >= discovery[current]) {
          popBlock(key);
        }
        if (low[next] > discovery[current]) bridgeKeys.add(key);
      } else if (next !== parent[current] && discovery[next] < discovery[current]) {
        edgeStack.push({ key, edge });
        low[current] = Math.min(low[current], discovery[next]);
      }
    }
  };

  for (let index = 0; index < nodes.length; index++) {
    if (discovery[index] !== -1) continue;
    visit(index);
    if (edgeStack.length) popBlock(edgeStack[edgeStack.length - 1].key);
    if (!(view.adjacency[index] || []).length) blocks.push({ ids: [index], edges: [] });
  }

  const bridges = [...bridgeKeys]
    .map((key) => view.edgeByKey.get(key))
    .filter(Boolean)
    .sort((left, right) => edgeKey(left.a, left.b).localeCompare(edgeKey(right.a, right.b)));
  return {
    articulation: [...articulation].sort((left, right) => left - right),
    bridges,
    blocks: blocks.sort((left, right) => right.ids.length - left.ids.length || left.ids[0] - right.ids[0]),
  };
}

function bridgeSideSizes(adjacency, bridge) {
  const cut = edgeKey(bridge.a, bridge.b);
  const visited = new Set([bridge.a]);
  const stack = [bridge.a];
  while (stack.length) {
    const current = stack.pop();
    for (const next of adjacency[current] || []) {
      if (edgeKey(current, next) === cut || visited.has(next)) continue;
      visited.add(next);
      stack.push(next);
    }
  }
  const left = visited.size;
  const right = Math.max(0, adjacency.length - left);
  return left < right ? [left, right] : [right, left];
}

function blockStats(fields, block) {
  const ids = block.ids || [];
  const edges = block.edges || [];
  const nodes = ids.map((id) => fields.nodes[id]).filter(Boolean);
  const components = ids.length ? 1 : 0;
  const cycleRank = Math.max(0, edges.length - ids.length + components);
  return {
    ids,
    edges,
    signature: fragmentSignature(fields, ids, edges),
    atomSummary: fragmentAtomSummary(fields, ids),
    cycleRank,
    meanCharge: average(nodes.map((node) => Math.abs(node.charge || 0))),
    meanStrain: average(edges.length ? edges.map((edge) => edge.bondStrain || 0) : nodes.map((node) => node.localBondStrain || 0)),
    meanStability: average(edges.map((edge) => edge.bondStability || 0)),
    meanEnergy: average(edges.map((edge) => edge.bondEnergy || 0)),
    cyclicFraction: average(nodes.map((node) => (node.cycle || 0) > 0 ? 1 : 0)),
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

function fragmentLocalMotifFeatures(motif, threshold, fragment, root, radius) {
  const scope = [
    `threshold${bin(threshold, 8)}`,
    `fragment${fragment.signature}`,
    `atoms${Math.min(31, fragment.ids.length)}`,
    `root${root?.type & 0xff}`,
    `r${radius}`,
  ].join(':');
  const prefix = `${weakBondLabel(threshold)} fragment-local motif ${fragment.atomSummary || 'empty'}`;
  return [
    {
      key: `motif.fragment.local.exact:${scope}:${motif.exact.key}`,
      kind: 'motif.fragment.local',
      description: `${prefix}: exact ${motif.exact.description}`,
      weight: motif.exact.weight * 0.85,
    },
    {
      key: `motif.fragment.local.family:${scope}:${motif.family.key}`,
      kind: 'motif.fragment.local',
      description: `${prefix}: family ${motif.family.description}`,
      weight: motif.family.weight * 0.85,
    },
  ];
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
    .slice(0, limit)
    .map((site) => ({ ...site, classKey: siteClass(site.node) }));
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

const FEATURE_SCALE_QUANTITY = 0;
const FEATURE_SCALE_MULTIPLY = 1;
const FEATURE_SCALE_DIVIDE = 2;
const MAX_CACHED_MOLECULE_ANALYSES = 128;
const MAX_CACHED_PROTOCOLS_PER_MOLECULE = 3;
const MOLECULE_FINGERPRINT_ANALYSIS_CACHE = new Map();
const PAIR_OPPORTUNITY_TEMPLATE_CACHE = new WeakMap();

function planQuantityFeature(plan, feature) {
  if (feature?.key) plan.push([feature, FEATURE_SCALE_QUANTITY, 1]);
}

function planMultipliedFeature(plan, feature, multiplier) {
  if (feature?.key) plan.push([feature, FEATURE_SCALE_MULTIPLY, multiplier]);
}

function planDividedFeature(plan, feature, divisor) {
  if (feature?.key) plan.push([feature, FEATURE_SCALE_DIVIDE, divisor]);
}

function replayMoleculeFeaturePlan(features, plan, quantity) {
  for (const [feature, operation, operand] of plan) {
    const amountScale = operation === FEATURE_SCALE_MULTIPLY
      ? quantity * operand
      : operation === FEATURE_SCALE_DIVIDE
        ? quantity / operand
        : quantity;
    addFeature(features, feature, amountScale);
  }
}

function addWeakFragmentFeatures(plan, fields, view, radii = DEFAULT_RADII) {
  const nodes = fields.nodes || [];
  const edges = fields.edges || [];
  if (nodes.length < 2 || edges.length === 0) return;

  const scoredEdges = edges
    .map((edge) => ({ edge, score: bondWeakness(edge) }))
    .sort((left, right) => right.score - left.score || edgeKey(left.edge.a, left.edge.b).localeCompare(edgeKey(right.edge.a, right.edge.b)));
  const atoms = nodes.length;

  for (const threshold of WEAK_BOND_THRESHOLDS) {
    const cuts = scoredEdges.filter((item) => item.score >= threshold);
    if (!cuts.length) continue;

    const cutKeys = new Set(cuts.map(({ edge }) => edgeKey(edge.a, edge.b)));
    const cutView = graphViewWithoutEdges(fields, cutKeys);
    const componentIds = componentsAfterCuts(view.adjacency, cutKeys);
    if (componentIds.length <= 1) continue;

    const fragments = componentIds.map((ids) => {
      const edgesInFragment = fragmentEdges(fields, ids, cutKeys);
      const signature = fragmentSignature(fields, ids, edgesInFragment);
      const fragmentNodes = ids.map((id) => fields.nodes[id]).filter(Boolean);
      const fragmentBondStrains = edgesInFragment.map((edge) => edge.bondStrain || 0);
      return {
        ids,
        edges: edgesInFragment,
        signature,
        atomSummary: fragmentAtomSummary(fields, ids),
        meanCharge: average(fragmentNodes.map((node) => Math.abs(node.charge || 0))),
        meanStrain: average(fragmentBondStrains.length ? fragmentBondStrains : fragmentNodes.map((node) => node.localBondStrain || 0)),
        meanExposure: average(fragmentNodes.map((node) => node.accessibility || 0)),
        cyclicFraction: average(fragmentNodes.map((node) => (node.cycle || 0) > 0 ? 1 : 0)),
      };
    });
    const largestFraction = Math.max(...fragments.map((fragment) => fragment.ids.length)) / atoms;
    const cutWeakness = average(cuts.map((item) => item.score));
    const cutStrain = average(cuts.map((item) => item.edge.bondStrain || 0));
    const cutStability = average(cuts.map((item) => item.edge.bondStability || 0));

    planQuantityFeature(plan, {
      key: [
        'topology.fragment.weak-cut',
        `threshold${bin(threshold, 8)}`,
        `fragments${Math.min(31, fragments.length)}`,
        `cuts${Math.min(31, cuts.length)}`,
        `largest${bin(largestFraction, 8)}`,
        `weak${bin(cutWeakness, 8)}`,
        `strain${bin(cutStrain, 8)}`,
        `stable${bin(cutStability, 8)}`,
      ].join(':'),
      kind: 'topology.fragment',
      description: `${weakBondLabel(cutWeakness)}-bond decomposition into ${fragments.length} fragments after ${cuts.length} cut candidates`,
      weight: 1.05 + 0.45 * cutWeakness + 0.20 * (1 - largestFraction),
    });

    const fragmentOf = new Map();
    fragments.forEach((fragment, index) => {
      for (const id of fragment.ids) fragmentOf.set(id, index);
    });

    fragments
      .slice(0, MAX_FRAGMENT_FEATURES)
      .forEach((fragment) => {
        const share = fragment.ids.length / atoms;
        planMultipliedFeature(plan, {
          key: [
            'motif.fragment.weak-cut',
            `threshold${bin(threshold, 8)}`,
            `hash${fragment.signature}`,
            `atoms${Math.min(31, fragment.ids.length)}`,
            `bonds${Math.min(31, fragment.edges.length)}`,
            `charge${bin(fragment.meanCharge, 8)}`,
            `strain${bin(fragment.meanStrain, 8)}`,
            `cyclic${bin(fragment.cyclicFraction, 8)}`,
            fragment.atomSummary,
          ].join(':'),
          kind: 'motif.fragment',
          description: `${weakBondLabel(threshold)}-bond fragment ${fragment.atomSummary || 'empty'} with ${fragment.ids.length} atoms/${fragment.edges.length} bonds`,
          weight: 0.75 + 0.35 * share + 0.20 * fragment.meanCharge + 0.15 * fragment.meanStrain,
        }, share);
      });

    let localMotifsEmitted = 0;
    for (const fragment of fragments.slice(0, MAX_FRAGMENT_FEATURES)) {
      if (localMotifsEmitted >= MAX_FRAGMENT_LOCAL_MOTIFS) break;
      const share = fragment.ids.length / atoms;
      for (const radius of radii) {
        if (localMotifsEmitted >= MAX_FRAGMENT_LOCAL_MOTIFS) break;
        for (const nodeIndex of fragment.ids) {
          if (localMotifsEmitted >= MAX_FRAGMENT_LOCAL_MOTIFS) break;
          const root = nodes[nodeIndex];
          const motif = rootedMotifFeature(fields, cutView, nodeIndex, radius);
          if (!motif) continue;
          for (const feature of fragmentLocalMotifFeatures(motif, threshold, fragment, root, radius)) {
            planMultipliedFeature(plan, feature, share);
          }
          localMotifsEmitted++;
        }
      }
    }

    cuts
      .slice(0, MAX_FRAGMENT_CUT_FEATURES)
      .forEach(({ edge, score }) => {
        const leftFragment = fragments[fragmentOf.get(edge.a)];
        const rightFragment = fragments[fragmentOf.get(edge.b)];
        const left = nodes[edge.a];
        const right = nodes[edge.b];
        planDividedFeature(plan, {
          key: [
            'topology.fragment.cut-boundary',
            `threshold${bin(threshold, 8)}`,
            `weak${bin(score, 8)}`,
            `order${edge.order || 0}`,
            `stable${bin(edge.bondStability || 0, 8)}`,
            `strain${bin(edge.bondStrain || 0, 8)}`,
            pairRole(`atom${left?.type & 0xff}`, `atom${right?.type & 0xff}`),
            `left${Math.min(31, leftFragment?.ids.length || 0)}`,
            `right${Math.min(31, rightFragment?.ids.length || 0)}`,
          ].join(':'),
          kind: 'topology.fragment',
          description: `${weakBondLabel(score)} ${chargeLabel(edge.polarity || 0)} cut boundary between ${leftFragment?.ids.length || 0}-atom and ${rightFragment?.ids.length || 0}-atom fragments`,
          weight: 0.55 + 0.45 * score,
        }, Math.max(1, cuts.length));
      });

    const repeatCounts = new Map();
    for (const fragment of fragments) {
      const existing = repeatCounts.get(fragment.signature) || { count: 0, fragment };
      existing.count++;
      repeatCounts.set(fragment.signature, existing);
    }
    [...repeatCounts.values()]
      .filter((repeat) => repeat.count > 1)
      .sort((left, right) => right.count - left.count || left.fragment.signature.localeCompare(right.fragment.signature))
      .slice(0, MAX_REPEAT_FEATURES)
      .forEach((repeat) => {
        const share = repeat.count * repeat.fragment.ids.length / atoms;
        planQuantityFeature(plan, {
          key: [
            'topology.repeat.fragment',
            `threshold${bin(threshold, 8)}`,
            `hash${repeat.fragment.signature}`,
            `count${Math.min(15, repeat.count)}`,
            `atoms${Math.min(31, repeat.fragment.ids.length)}`,
            `share${bin(share, 8)}`,
            repeat.fragment.atomSummary,
          ].join(':'),
          kind: 'topology.repeat',
          description: `repeated weak-bond fragment ${repeat.fragment.atomSummary || 'empty'} appears ${repeat.count} times`,
          weight: 0.85 + 0.20 * repeat.count + 0.25 * share,
        });
      });
  }
}

function addStereoCandidateFeatures(plan, chemical, fields, view) {
  const rawNodes = chemical?.nodes || [];
  const nodes = fields.nodes || [];
  for (const node of nodes) {
    const neighbors = view.adjacency[node.index] || [];
    if (neighbors.length < 3) continue;
    const signatures = neighbors.map((neighbor) => substituentSignature(fields, view, node.index, neighbor));
    const distinctSubstituents = new Set(signatures).size;
    if (distinctSubstituents < Math.min(3, neighbors.length)) continue;
    const chirality = Math.sign(rawNodes[node.index]?.chirality || 0);
    planDividedFeature(plan, {
      key: [
        'stereo.candidate.center',
        neighbors.length >= 4 ? 'tetrahedral' : 'implicit',
        chiralityLabel(chirality),
        `atom${node.type & 0xff}`,
        `degree${Math.min(7, neighbors.length)}`,
        `distinct${Math.min(7, distinctSubstituents)}`,
        `q${chargeLabel(node.charge || 0)}`,
        `free-${freeLabel(node.free || 0)}`,
        strainLabel(node.localBondStrain || 0),
      ].join(':'),
      kind: 'stereo.candidate',
      description: `${neighbors.length >= 4 ? 'tetrahedral' : 'implicit'} stereo-capable atom-${node.type & 0xff} center with ${distinctSubstituents} distinct substituent fields and ${chiralityLabel(chirality)} chirality metadata`,
      weight: (neighbors.length >= 4 ? 0.75 : 0.45)
        + 0.20 * Math.min(1, distinctSubstituents / 4)
        + (chirality ? 0.25 : 0),
    }, Math.max(1, nodes.length));
  }

  for (const edge of fields.edges || []) {
    if ((edge.order || 0) < 2) continue;
    const leftSubs = (view.adjacency[edge.a] || []).filter((id) => id !== edge.b);
    const rightSubs = (view.adjacency[edge.b] || []).filter((id) => id !== edge.a);
    if (leftSubs.length < 2 || rightSubs.length < 2) continue;
    const leftDistinct = new Set(leftSubs.map((id) => substituentSignature(fields, view, edge.a, id))).size;
    const rightDistinct = new Set(rightSubs.map((id) => substituentSignature(fields, view, edge.b, id))).size;
    if (leftDistinct < 2 || rightDistinct < 2) continue;
    const left = nodes[edge.a];
    const right = nodes[edge.b];
    planDividedFeature(plan, {
      key: [
        'stereo.candidate.bond',
        `order${edge.order || 0}`,
        pairRole(`atom${left?.type & 0xff}`, `atom${right?.type & 0xff}`),
        `leftDistinct${Math.min(7, leftDistinct)}`,
        `rightDistinct${Math.min(7, rightDistinct)}`,
        `polar${signedBin(edge.polarity || 0, 7)}`,
        `strain${bin(edge.bondStrain || 0, 8)}`,
      ].join(':'),
      kind: 'stereo.candidate',
      description: `double-bond stereo-capable boundary with ${leftDistinct}/${rightDistinct} distinct substituent fields`,
      weight: 0.55 + 0.15 * Math.min(3, edge.order || 0) + 0.10 * (1 - (edge.bondStrain || 0)),
    }, Math.max(1, fields.edges?.length || 1));
  }
}

function addBlockTopologyFeatures(plan, fields, view, centrality) {
  const nodes = fields.nodes || [];
  const edges = fields.edges || [];
  if (!nodes.length) return;
  const analysis = graphBlockAnalysis(fields, view);
  const blocks = analysis.blocks.map((block) => blockStats(fields, block));
  const cyclicBlocks = blocks.filter((block) => block.cycleRank > 0);
  const bridgeStrain = average(analysis.bridges.map((edge) => edge.bondStrain || 0));
  const bridgeStability = average(analysis.bridges.map((edge) => edge.bondStability || 0));
  const articulationCentrality = average(analysis.articulation.map((id) => centrality[id]?.score || 0));

  planQuantityFeature(plan, {
    key: [
      'topology.block.summary',
      `blocks${Math.min(31, blocks.length)}`,
      `rings${Math.min(15, cyclicBlocks.length)}`,
      `bridges${Math.min(31, analysis.bridges.length)}`,
      `articulation${Math.min(31, analysis.articulation.length)}`,
      `largest${bin((blocks[0]?.ids.length || 0) / Math.max(1, nodes.length), 8)}`,
      `bridgeStrain${bin(bridgeStrain, 8)}`,
      `artCore${bin(articulationCentrality, 8)}`,
    ].join(':'),
    kind: 'topology.block',
    description: `block-cut topology with ${blocks.length} blocks, ${analysis.articulation.length} articulation sites, ${analysis.bridges.length} bridges, and ${cyclicBlocks.length} cyclic blocks`,
    weight: 1.15
      + 0.12 * Math.min(4, blocks.length)
      + 0.18 * Math.min(4, analysis.bridges.length)
      + 0.18 * Math.min(4, cyclicBlocks.length),
  });

  blocks
    .slice(0, MAX_BLOCK_FEATURES)
    .forEach((block) => {
      const share = block.ids.length / Math.max(1, nodes.length);
      planMultipliedFeature(plan, {
        key: [
          'topology.block.system',
          `hash${block.signature}`,
          `atoms${Math.min(31, block.ids.length)}`,
          `bonds${Math.min(31, block.edges.length)}`,
          `cycleRank${Math.min(15, block.cycleRank)}`,
          `charge${bin(block.meanCharge, 8)}`,
          `strain${bin(block.meanStrain, 8)}`,
          `stable${bin(block.meanStability, 8)}`,
          block.atomSummary,
        ].join(':'),
        kind: 'topology.block',
        description: `${block.cycleRank > 0 ? 'cyclic' : 'acyclic'} graph block ${block.atomSummary || 'empty'} with ${block.ids.length} atoms/${block.edges.length} bonds`,
        weight: 0.78
          + 0.28 * share
          + 0.16 * Math.min(1, block.cycleRank / 3)
          + 0.12 * block.meanStrain,
      }, share);

      if (block.cycleRank <= 0) return;
      planMultipliedFeature(plan, {
        key: [
          'topology.ring-system.block',
          `hash${block.signature}`,
          `atoms${Math.min(31, block.ids.length)}`,
          `bonds${Math.min(31, block.edges.length)}`,
          `cycleRank${Math.min(15, block.cycleRank)}`,
          `cyclic${bin(block.cyclicFraction, 8)}`,
          `energy${signedBin(block.meanEnergy, 9)}`,
          `strain${bin(block.meanStrain, 8)}`,
          block.atomSummary,
        ].join(':'),
        kind: 'topology.ringSystem',
        description: `ring-system block ${block.atomSummary || 'empty'} with cycle rank ${block.cycleRank}, mean strain ${block.meanStrain.toFixed(3)}, and mean energy ${block.meanEnergy.toFixed(3)}`,
        weight: 0.90
          + 0.22 * Math.min(1, block.cycleRank / 3)
          + 0.14 * block.meanStrain
          + 0.10 * Math.max(0, -block.meanEnergy),
      }, share);
    });

  analysis.articulation
    .slice(0, MAX_BLOCK_FEATURES)
    .forEach((id) => {
      const node = nodes[id];
      if (!node) return;
      const degree = (view.adjacency[id] || []).length;
      const incidentBlocks = blocks.filter((block) => block.ids.includes(id)).length;
      const incidentBridges = analysis.bridges.filter((edge) => edge.a === id || edge.b === id).length;
      const radial = centrality[id] || radialCentrality([], nodes.length);
      planDividedFeature(plan, {
        key: [
          'topology.articulation.field',
          centralityLabel(radial.score),
          topologyRole(node, degree),
          `atom${node.type & 0xff}`,
          `blocks${Math.min(15, incidentBlocks)}`,
          `bridges${Math.min(15, incidentBridges)}`,
          `q${chargeLabel(node.charge || 0)}`,
          `free-${freeLabel(node.free || 0)}`,
          strainLabel(node.localBondStrain || 0),
        ].join(':'),
        kind: 'topology.articulation',
        description: `${centralityLabel(radial.score)} articulation ${topologyRole(node, degree)} atom-${node.type & 0xff} joining ${incidentBlocks} blocks and ${incidentBridges} bridges`,
        weight: 0.8
          + 0.20 * Math.min(1, incidentBlocks / 4)
          + 0.18 * Math.min(1, incidentBridges / 4)
          + 0.16 * radial.score
          + 0.12 * (node.localBondStrain || 0),
      }, Math.max(1, analysis.articulation.length));
    });

  analysis.bridges
    .slice(0, MAX_BRIDGE_FEATURES)
    .forEach((edge) => {
      const left = nodes[edge.a];
      const right = nodes[edge.b];
      const [smallSide, largeSide] = bridgeSideSizes(view.adjacency, edge);
      planDividedFeature(plan, {
        key: [
          'topology.bridge.field',
          `order${edge.order || 0}`,
          pairRole(topologyRole(left, (view.adjacency[edge.a] || []).length), topologyRole(right, (view.adjacency[edge.b] || []).length)),
          pairRole(`atom${left?.type & 0xff}`, `atom${right?.type & 0xff}`),
          `small${Math.min(31, smallSide)}`,
          `large${Math.min(31, largeSide)}`,
          `stable${bin(edge.bondStability || 0, 8)}`,
          `strain${bin(edge.bondStrain || 0, 8)}`,
          `energy${signedBin(edge.bondEnergy || 0, 9)}`,
          `polar${signedBin(edge.polarity || 0, 7)}`,
        ].join(':'),
        kind: 'topology.bridge',
        description: `bridge bond connecting ${smallSide}-atom and ${largeSide}-atom graph sides with ${strainLabel(edge.bondStrain || 0)} strain and ${chargeLabel(edge.polarity || 0)} polarity`,
        weight: 0.74
          + 0.15 * Math.min(3, edge.order || 0)
          + 0.18 * (edge.bondStrain || 0)
          + 0.16 * (1 - (edge.bondStability || 0)),
      }, Math.max(1, analysis.bridges.length));
    });
}

function addFieldCorrelationFeatures(plan, fields, distances) {
  const nodes = fields.nodes || [];
  if (nodes.length < 2) return;
  const buckets = new Map();
  const possiblePairs = Math.max(1, nodes.length * (nodes.length - 1) / 2);

  for (let leftIndex = 0; leftIndex < nodes.length; leftIndex++) {
    for (let rightIndex = leftIndex + 1; rightIndex < nodes.length; rightIndex++) {
      const left = nodes[leftIndex];
      const right = nodes[rightIndex];
      const label = distanceBucket(distances[left.index]?.[right.index] ?? -1);
      const bucket = buckets.get(label) || {
        label,
        count: 0,
        atomPairs: new Map(),
        chargeProducts: [],
        chargeDeltas: [],
        fieldDeltas: [],
        strainMeans: [],
        freeMax: [],
      };
      const atomPair = pairRole(`atom${left.type & 0xff}`, `atom${right.type & 0xff}`);
      bucket.count++;
      bucket.atomPairs.set(atomPair, (bucket.atomPairs.get(atomPair) || 0) + 1);
      bucket.chargeProducts.push((left.charge || 0) * (right.charge || 0));
      bucket.chargeDeltas.push(Math.abs((left.charge || 0) - (right.charge || 0)));
      bucket.fieldDeltas.push(Math.abs((left.polarityContext || 0) - (right.polarityContext || 0)));
      bucket.strainMeans.push(((left.localBondStrain || 0) + (right.localBondStrain || 0)) / 2);
      bucket.freeMax.push(Math.max(left.free || 0, right.free || 0));
      buckets.set(label, bucket);
    }
  }

  [...buckets.values()]
    .sort((left, right) => {
      const leftOrder = left.label === 'disconnected' ? 99 : Number(left.label.slice(1));
      const rightOrder = right.label === 'disconnected' ? 99 : Number(right.label.slice(1));
      return leftOrder - rightOrder || left.label.localeCompare(right.label);
    })
    .slice(0, MAX_FIELD_DISTANCE_BUCKETS)
    .forEach((bucket) => {
      const dominantAtomPair = [...bucket.atomPairs.entries()]
        .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0]?.[0] || 'none';
      const meanChargeProduct = average(bucket.chargeProducts);
      const meanChargeDelta = average(bucket.chargeDeltas);
      const meanFieldDelta = average(bucket.fieldDeltas);
      const meanStrain = average(bucket.strainMeans);
      const meanFree = average(bucket.freeMax);
      const share = bucket.count / possiblePairs;
      planMultipliedFeature(plan, {
        key: [
          'topology.field-correlation.distance',
          bucket.label,
          `pairs${Math.min(63, bucket.count)}`,
          `share${bin(share, 8)}`,
          `dominant${dominantAtomPair}`,
          `atomPairs${Math.min(15, bucket.atomPairs.size)}`,
          `qProduct${signedBin(meanChargeProduct, 9)}`,
          `qDelta${bin(meanChargeDelta, 8)}`,
          `fieldDelta${bin(meanFieldDelta, 8)}`,
          `strain${bin(meanStrain, 8)}`,
          `free${bin(meanFree, 8)}`,
        ].join(':'),
        kind: 'topology.fieldCorrelation',
        description: `${bucket.label} topology field autocorrelation over ${bucket.count} atom pairs with charge product ${meanChargeProduct.toFixed(3)}, charge delta ${meanChargeDelta.toFixed(3)}, field delta ${meanFieldDelta.toFixed(3)}, and strain ${meanStrain.toFixed(3)}`,
        weight: 0.72
          + 0.28 * share
          + 0.22 * Math.abs(meanChargeProduct)
          + 0.14 * meanChargeDelta
          + 0.12 * meanFieldDelta
          + 0.10 * meanStrain,
      }, share);
    });
}

function addPathStateFeatures(plan, fields, view, distances, roles) {
  const nodes = fields.nodes || [];
  if (nodes.length < 2) return;
  const possiblePairs = Math.max(1, nodes.length * (nodes.length - 1) / 2);
  const candidates = [];

  for (let leftIndex = 0; leftIndex < nodes.length; leftIndex++) {
    for (let rightIndex = leftIndex + 1; rightIndex < nodes.length; rightIndex++) {
      const left = nodes[leftIndex];
      const right = nodes[rightIndex];
      const distance = distances[left.index]?.[right.index] ?? -1;
      if (distance <= 0 || distance > MAX_PATH_STATE_DISTANCE) continue;
      const steps = shortestPathSteps(view, distances, left.index, right.index);
      if (steps.length !== distance) continue;

      const pathEdges = steps.map((step) => step.edge);
      const orderSequence = pathEdges.map((edge) => edge.order || 0).join('');
      const cyclicEdges = pathEdges.filter((edge) => edge.cyclic).length;
      const meanStrain = average(pathEdges.map((edge) => edge.bondStrain || 0));
      const maxStrain = Math.max(0, ...pathEdges.map((edge) => edge.bondStrain || 0));
      const meanStability = average(pathEdges.map((edge) => edge.bondStability || 0));
      const meanEnergy = average(pathEdges.map((edge) => edge.bondEnergy || 0));
      const energySpread = spread(pathEdges.map((edge) => edge.bondEnergy || 0));
      const signedPolarity = average(steps.map(({ edge, from }) => (edge.a === from ? edge.polarity || 0 : -(edge.polarity || 0))));
      const chargeProduct = (left.charge || 0) * (right.charge || 0);
      const leftRole = roles[left.index] || topologyRole(left, (view.adjacency[left.index] || []).length);
      const rightRole = roles[right.index] || topologyRole(right, (view.adjacency[right.index] || []).length);
      const weight = 0.62
        + 0.07 * distance
        + 0.18 * meanStrain
        + 0.14 * (1 - meanStability)
        + 0.12 * Math.abs(meanEnergy)
        + 0.12 * Math.abs(signedPolarity)
        + 0.10 * Math.abs(chargeProduct);
      const feature = {
        key: [
          'topology.path-state.shortest',
          distanceBucket(distance),
          pairRole(leftRole, rightRole),
          pairRole(`atom${left.type & 0xff}`, `atom${right.type & 0xff}`),
          `orders${orderSequence}`,
          `cyclic${Math.min(7, cyclicEdges)}`,
          `strain${bin(meanStrain, 8)}`,
          `maxStrain${bin(maxStrain, 8)}`,
          `stable${bin(meanStability, 8)}`,
          `energy${signedBin(meanEnergy, 9)}`,
          `energySpread${bin(energySpread, 8)}`,
          `polarity${signedBin(signedPolarity, 9)}`,
          `q${signedBin(chargeProduct, 7)}`,
        ].join(':'),
        kind: 'topology.pathState',
        description: `${distance}-bond shortest path ${leftRole}/${rightRole} ${pairRole(`atom-${left.type & 0xff}`, `atom-${right.type & 0xff}`)} with bond order sequence ${orderSequence}, mean strain ${meanStrain.toFixed(3)}, mean energy ${meanEnergy.toFixed(3)}, and polarity flow ${signedPolarity.toFixed(3)}`,
        weight,
      };
      candidates.push({
        feature,
        divisor: possiblePairs,
        score: weight
          * (1 + 0.08 * distance)
          * (1 + 0.22 * maxStrain + 0.18 * Math.abs(meanEnergy) + 0.16 * Math.abs(signedPolarity) + 0.12 * Math.abs(chargeProduct)),
      });
    }
  }

  candidates
    .sort((left, right) => right.score - left.score || left.feature.key.localeCompare(right.feature.key))
    .slice(0, MAX_PATH_STATE_FEATURES)
    .forEach((candidate) => planDividedFeature(plan, candidate.feature, candidate.divisor));
}

function addMoleculeGlobalFeatures(plan, chemical, fields, view, formalPotential) {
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

  planQuantityFeature(plan, {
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
  });

  planQuantityFeature(plan, {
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
  });

  planQuantityFeature(plan, {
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
  });

  addBlockTopologyFeatures(plan, fields, view, centrality);
  addFieldCorrelationFeatures(plan, fields, distances);
  addPathStateFeatures(plan, fields, view, distances, roles);
  addStereoCandidateFeatures(plan, chemical, fields, view);

  planQuantityFeature(plan, {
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
  });

  planQuantityFeature(plan, {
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
  });

  const atomDivisor = Math.max(1, atoms);
  for (const node of nodes) {
    const role = roles[node.index] || topologyRole(node, (view.adjacency[node.index] || []).length);
    const radial = centrality[node.index] || radialCentrality([], atoms);
    planDividedFeature(plan, {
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
    }, atomDivisor);
    planDividedFeature(plan, {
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
    }, atomDivisor);
    planDividedFeature(plan, {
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
    }, atomDivisor);
    planDividedFeature(plan, {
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
    }, atomDivisor);
  }

  const bondDivisor = Math.max(1, bonds);
  for (const edge of edges) {
    planDividedFeature(plan, {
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
    }, bondDivisor);
  }

  const pairDivisor = Math.max(1, atoms * (atoms - 1) / 2);
  for (let leftIndex = 0; leftIndex < nodes.length; leftIndex++) {
    for (let rightIndex = leftIndex + 1; rightIndex < nodes.length; rightIndex++) {
      const left = nodes[leftIndex];
      const right = nodes[rightIndex];
      const distance = distances[left.index]?.[right.index] ?? -1;
      const leftRole = roles[left.index] || topologyRole(left, (view.adjacency[left.index] || []).length);
      const rightRole = roles[right.index] || topologyRole(right, (view.adjacency[right.index] || []).length);
      const chargeProduct = (left.charge || 0) * (right.charge || 0);
      const fieldDelta = Math.abs((left.polarityContext || 0) - (right.polarityContext || 0));
      planDividedFeature(plan, {
        key: [
          'topology.distance.field',
          distanceBucket(distance),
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
      }, pairDivisor);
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

function addUnaryOpportunityFeatures(plan, fields, view) {
  for (const edge of fields.edges || []) {
    const left = fields.nodes[edge.a];
    const right = fields.nodes[edge.b];
    if (!left || !right) continue;
    const exposure = ((left.accessibility || 0) + (right.accessibility || 0)) / 2;
    const breakWeight = clamp01((0.55 * (edge.bondStrain || 0) + 0.45 * (1 - (edge.bondStability || 0))) * (0.45 + 0.55 * exposure));
    planQuantityFeature(plan, {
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
    });

    const chargeWeight = clamp01((edge.enDiff || 0) * (1 - (edge.bondStrain || 0)) * Math.max(Math.abs(left.charge || 0), Math.abs(right.charge || 0)));
    planQuantityFeature(plan, {
      key: [
        'opportunity.unary.charge-transfer',
        `en${bin(edge.enDiff || 0, 5)}`,
        `strain${bin(edge.bondStrain || 0, 5)}`,
        `q${signedBin((left.charge || 0) - (right.charge || 0), 7)}`,
      ].join(':'),
      kind: 'opportunity.unary',
      description: `charge-transfer opportunity across ${chargeLabel(left.charge || 0)}-${chargeLabel(right.charge || 0)} bond`,
      weight: chargeWeight,
    });
  }

  const sites = orderedSites(fields, DEFAULT_SITE_LIMIT + 2);
  const bonded = new Set((fields.edges || []).map((edge) => edgeKey(edge.a, edge.b)));
  let emitted = 0;
  for (let leftIndex = 0; leftIndex < sites.length; leftIndex++) {
    for (let rightIndex = leftIndex + 1; rightIndex < sites.length; rightIndex++) {
      const leftSite = sites[leftIndex];
      const rightSite = sites[rightIndex];
      const left = leftSite.node;
      const right = rightSite.node;
      if (bonded.has(edgeKey(left.index, right.index))) continue;
      if (!sameComponent(left.index, right.index, view.adjacency)) continue;
      const potential = sitePairPotential(left, right);
      planQuantityFeature(plan, {
        key: [
          'opportunity.unary.ring-closure',
          leftSite.classKey,
          rightSite.classKey,
          `fit${bin(potential, 5)}`,
        ].join(':'),
        kind: 'opportunity.unary',
        description: `ring-closure opportunity between ${freeLabel(left.free || 0)} ${chargeLabel(left.charge || 0)} and ${freeLabel(right.free || 0)} ${chargeLabel(right.charge || 0)} sites`,
        weight: potential,
      });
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

function pairOpportunityTemplate(leftEntry, leftSite, rightEntry, rightSite, mode) {
  let byRightSite = PAIR_OPPORTUNITY_TEMPLATE_CACHE.get(leftSite);
  if (!byRightSite) {
    byRightSite = new WeakMap();
    PAIR_OPPORTUNITY_TEMPLATE_CACHE.set(leftSite, byRightSite);
  }
  let byMode = byRightSite.get(rightSite);
  if (!byMode) {
    byMode = new Map();
    byRightSite.set(rightSite, byMode);
  }
  if (byMode.has(mode)) return byMode.get(mode);

  const left = leftSite.node;
  const right = rightSite.node;
  const potential = sitePairPotential(left, right);
  const template = potential > EPSILON
    ? {
      key: [
        `opportunity.pair.${mode}.synthesis`,
        leftSite.classKey,
        rightSite.classKey,
        `fit${bin(potential, 5)}`,
        `gradient${bin(Math.abs((leftEntry.formalPotential || 0) - (rightEntry.formalPotential || 0)), 5)}`,
      ].join(':'),
      kind: `opportunity.pair.${mode}`,
      description: `${mode}-species synthesis opportunity between ${freeLabel(left.free || 0)} ${chargeLabel(left.charge || 0)} and ${freeLabel(right.free || 0)} ${chargeLabel(right.charge || 0)} sites`,
      potential,
    }
    : null;
  byMode.set(mode, template);
  return template;
}

function pairOpportunityCandidate(
  leftEntry,
  leftSite,
  rightEntry,
  rightSite,
  mode,
  leftShare,
  rightShare,
  sameSpeciesAvailability,
  amountScale,
) {
  const template = pairOpportunityTemplate(leftEntry, leftSite, rightEntry, rightSite, mode);
  if (!template) return null;
  const quantityWeight = mode === 'same'
    ? leftShare * leftShare * sameSpeciesAvailability
    : 2 * leftShare * rightShare;
  const weight = template.potential * quantityWeight;
  return {
    key: template.key,
    kind: template.kind,
    description: template.description,
    weight,
    amountScale,
    score: weight * amountScale,
  };
}

function comparePairOpportunityCandidates(left, right) {
  return right.score - left.score || left.key.localeCompare(right.key);
}

function retainPairOpportunityCandidate(candidates, candidate, limit) {
  if (!candidate) return;
  if (
    candidates.length >= limit
    && comparePairOpportunityCandidates(candidate, candidates[candidates.length - 1]) >= 0
  ) return;
  let low = 0;
  let high = candidates.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (comparePairOpportunityCandidates(candidate, candidates[middle]) < 0) high = middle;
    else low = middle + 1;
  }
  candidates.splice(low, 0, candidate);
  if (candidates.length > limit) candidates.pop();
}

function addPairOpportunityFeatures(features, entryAnalyses, totalQuantity, pairLimit) {
  if (pairLimit <= 0 || totalQuantity <= EPSILON) return;
  const candidates = [];
  const amountScale = Math.max(EPSILON, totalQuantity);
  const shares = entryAnalyses.map((entry) => entry.quantity / amountScale);
  const sameSpeciesAvailability = entryAnalyses.map((entry) => (
    clamp01(entry.quantity / (entry.quantity + 2))
  ));
  for (let leftIndex = 0; leftIndex < entryAnalyses.length; leftIndex++) {
    const left = entryAnalyses[leftIndex];
    for (let siteA = 0; siteA < left.sites.length; siteA++) {
      for (let siteB = siteA; siteB < left.sites.length; siteB++) {
        retainPairOpportunityCandidate(candidates, pairOpportunityCandidate(
          left,
          left.sites[siteA],
          left,
          left.sites[siteB],
          'same',
          shares[leftIndex],
          shares[leftIndex],
          sameSpeciesAvailability[leftIndex],
          amountScale,
        ), pairLimit);
      }
    }
    for (let rightIndex = leftIndex + 1; rightIndex < entryAnalyses.length; rightIndex++) {
      const right = entryAnalyses[rightIndex];
      for (const leftSite of left.sites) {
        for (const rightSite of right.sites) {
          retainPairOpportunityCandidate(candidates, pairOpportunityCandidate(
            left,
            leftSite,
            right,
            rightSite,
            'distinct',
            shares[leftIndex],
            shares[rightIndex],
            sameSpeciesAvailability[leftIndex],
            amountScale,
          ), pairLimit);
        }
      }
    }
  }
  candidates.forEach((candidate) => addFeature(features, candidate, candidate.amountScale));
}

function moleculeFingerprintAnalysis(chemical, radii, siteLimit) {
  const fields = formalFieldsOf(chemical);
  const cacheKey = `r${radii.join(',')}|s${siteLimit}`;
  const cachedProtocols = MOLECULE_FINGERPRINT_ANALYSIS_CACHE.get(fields);
  const cached = cachedProtocols?.get(cacheKey);
  if (cached) {
    MOLECULE_FINGERPRINT_ANALYSIS_CACHE.delete(fields);
    MOLECULE_FINGERPRINT_ANALYSIS_CACHE.set(fields, cachedProtocols);
    return cached;
  }

  const view = graphView(fields);
  const formalPotential = (() => {
    try {
      return chemical._formalEnergy?.({ temperatureK: 298.15, availableEnergy: 0.55 }) || 0;
    } catch {
      return 0;
    }
  })();
  const featurePlan = [];
  addMoleculeGlobalFeatures(featurePlan, chemical, fields, view, formalPotential);
  addWeakFragmentFeatures(featurePlan, fields, view, radii);
  for (const radius of radii) {
    for (const node of fields.nodes || []) {
      const motif = rootedMotifFeature(fields, view, node.index, radius);
      if (!motif) continue;
      planQuantityFeature(featurePlan, motif.exact);
      planQuantityFeature(featurePlan, motif.family);
    }
  }
  addUnaryOpportunityFeatures(featurePlan, fields, view);

  const analysis = {
    fields,
    sites: orderedSites(fields, siteLimit),
    formalPotential,
    featurePlan,
  };
  const protocols = cachedProtocols || new Map();
  if (protocols.size >= MAX_CACHED_PROTOCOLS_PER_MOLECULE) {
    const oldestProtocol = protocols.keys().next().value;
    if (oldestProtocol !== undefined) protocols.delete(oldestProtocol);
  }
  protocols.set(cacheKey, analysis);
  if (!cachedProtocols && MOLECULE_FINGERPRINT_ANALYSIS_CACHE.size >= MAX_CACHED_MOLECULE_ANALYSES) {
    const oldestFields = MOLECULE_FINGERPRINT_ANALYSIS_CACHE.keys().next().value;
    if (oldestFields !== undefined) MOLECULE_FINGERPRINT_ANALYSIS_CACHE.delete(oldestFields);
  }
  MOLECULE_FINGERPRINT_ANALYSIS_CACHE.delete(fields);
  MOLECULE_FINGERPRINT_ANALYSIS_CACHE.set(fields, protocols);
  return analysis;
}

function compareNormalizedFeatures(left, right) {
  return right.weight - left.weight || left.key.localeCompare(right.key);
}

function normalizeFeatureMap(features, vectorDimensions, includeProjection = true, featureLimit = Infinity) {
  let total = 0;
  for (const feature of features.values()) total += feature.rawWeight;
  if (!includeProjection && Number.isFinite(featureLimit)) {
    const ranked = [];
    let featureCount = 0;
    for (const feature of features.values()) {
      const weight = total > EPSILON ? feature.rawWeight / total : 0;
      if (weight <= EPSILON) continue;
      featureCount++;
      const candidate = {
        key: feature.key,
        kind: feature.kind,
        description: feature.description,
        weight,
      };
      if (
        ranked.length >= featureLimit
        && compareNormalizedFeatures(candidate, ranked[ranked.length - 1]) >= 0
      ) continue;
      let low = 0;
      let high = ranked.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (compareNormalizedFeatures(candidate, ranked[middle]) < 0) high = middle;
        else low = middle + 1;
      }
      ranked.splice(low, 0, candidate);
      if (ranked.length > featureLimit) ranked.pop();
    }
    return {
      features: ranked,
      featureCount,
      featureWeights: null,
      vector: null,
    };
  }
  const normalized = [...features.values()]
    .map((feature) => ({
      key: feature.key,
      kind: feature.kind,
      description: feature.description,
      weight: total > EPSILON ? feature.rawWeight / total : 0,
    }))
    .filter((feature) => feature.weight > EPSILON)
    .sort(compareNormalizedFeatures);
  return {
    features: normalized,
    featureCount: normalized.length,
    featureWeights: includeProjection
      ? Object.fromEntries(normalized.map((feature) => [feature.key, feature.weight]))
      : null,
    vector: includeProjection ? sketchFeatures(normalized, vectorDimensions) : null,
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
    const analysis = moleculeFingerprintAnalysis(entry.chemical, radii, siteLimit);
    replayMoleculeFeaturePlan(features, analysis.featurePlan, entry.quantity);
    entryAnalyses.push({
      ...entry,
      fields: analysis.fields,
      sites: analysis.sites,
      formalPotential: analysis.formalPotential,
    });
  }

  addSupplyScaleFeatures(features, entryAnalyses, totalQuantity);
  addPairOpportunityFeatures(features, entryAnalyses, totalQuantity, pairLimit);
  const featureRankingOnly = options.featureRankingOnly === true;
  const featureLimit = featureRankingOnly
    ? Math.max(1, Math.min(256, Math.round(Number(options.featureLimit) || 24)))
    : Infinity;
  const normalized = normalizeFeatureMap(features, vectorDimensions, !featureRankingOnly, featureLimit);

  if (featureRankingOnly) {
    return {
      features: normalized.features,
      featureCount: normalized.featureCount,
    };
  }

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
      representation: 'sparse coupled molecule, atom, bond, block-cut, bridge, ring-system, topology-field correlation, topology-path-state, weak-fragment, repeat, stereo-candidate, graph-distance, topology-role, centrality, graph-spectrum, energy-decorated motif and opportunity spectrum',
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
