import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { config } from '../src/config.js';
import { ChemicalRegistry } from '../src/flower/chemical.js';
import { Flower } from '../src/flower/flower.js';
import { Gene, Genotype } from '../src/flower/genotype.js';

const DEFAULT_OPTIONS = {
  seed: 20260530,
  population: 32,
  children: 32,
  rounds: 64,
  steps: 50,
  snapshotEvery: 10,
  capCells: 900,
  winners: 8,
  mutationGeneRateMin: 0.10,
  mutationGeneRateMax: 0.62,
  mutationOpcodeRateMin: 0.03,
  mutationOpcodeRateMax: 0.24,
  mutationSpanMin: 0.08,
  mutationSpanMax: 0.32,
  maxPerTopologyClass: 2,
  out: 'src/data/exampleGenotypes.json',
};

const DESCRIPTOR_COUNT = 8;
const OPTION_ALIASES = {
  generations: 'rounds',
  'max-cells': 'capCells',
  'gene-rate-min': 'mutationGeneRateMin',
  'gene-rate-max': 'mutationGeneRateMax',
  'opcode-rate-min': 'mutationOpcodeRateMin',
  'opcode-rate-max': 'mutationOpcodeRateMax',
  'span-min': 'mutationSpanMin',
  'span-max': 'mutationSpanMax',
  'snapshot-every': 'snapshotEvery',
  'max-per-topology-class': 'maxPerTopologyClass',
};

function parseArgs(argv) {
  const options = { ...DEFAULT_OPTIONS };
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const [rawKey, rawValue = 'true'] = arg.slice(2).split('=');
    const key = OPTION_ALIASES[rawKey] || rawKey;
    if (!(key in options)) continue;
    if (typeof options[key] === 'number') {
      const value = Number(rawValue);
      if (Number.isFinite(value)) options[key] = value;
    } else {
      options[key] = rawValue;
    }
  }
  return options;
}

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

async function withSeed(seed, fn) {
  const originalRandom = Math.random;
  Math.random = seededRandom(seed);
  ChemicalRegistry.clear();
  try {
    return await fn();
  } finally {
    Math.random = originalRandom;
  }
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function mean(values) {
  return values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;
}

function stdev(values) {
  if (values.length <= 1) return 0;
  const avg = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - avg) ** 2)));
}

function round(value, digits = 4) {
  return Number.isFinite(value) ? +value.toFixed(digits) : 0;
}

function saturationScore(value, scale) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return clamp01(1 - Math.exp(-value / Math.max(1, scale)));
}

function inc(map, key, amount = 1) {
  map.set(key, (map.get(key) || 0) + amount);
}

function entropy(counts) {
  const values = [...counts.values()];
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0 || values.length <= 1) return 0;
  const h = values.reduce((sum, value) => {
    const p = value / total;
    return sum - p * Math.log2(p);
  }, 0);
  return h / Math.log2(values.length);
}

function edgeArray(edge) {
  return Array.isArray(edge) ? edge : Array.from(edge);
}

function pairKey(a, b) {
  return `${Math.min(a, b)}-${Math.max(a, b)}`;
}

function combinations(vertices) {
  const pairs = [];
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      pairs.push(pairKey(vertices[i], vertices[j]));
    }
  }
  return pairs;
}

function buildAdjacency(graph) {
  const adjacency = new Map(graph.getAllVertices().map((vertex) => [vertex, new Set()]));
  for (const edge of graph.edges) {
    const vertices = edgeArray(edge);
    for (let i = 0; i < vertices.length; i++) {
      for (let j = i + 1; j < vertices.length; j++) {
        adjacency.get(vertices[i])?.add(vertices[j]);
        adjacency.get(vertices[j])?.add(vertices[i]);
      }
    }
  }
  return adjacency;
}

function rootDistances(graph) {
  const adjacency = buildAdjacency(graph);
  const distances = new Map([[0, 0]]);
  const queue = [0];

  while (queue.length > 0) {
    const current = queue.shift();
    const nextDistance = distances.get(current) + 1;
    for (const neighbor of adjacency.get(current) || []) {
      if (distances.has(neighbor)) continue;
      distances.set(neighbor, nextDistance);
      queue.push(neighbor);
    }
  }

  return distances;
}

function pairStats(graph) {
  const pairCounts = new Map();
  for (const edge of graph.edges) {
    const vertices = edgeArray(edge);
    for (let i = 0; i < vertices.length; i++) {
      for (let j = i + 1; j < vertices.length; j++) {
        inc(pairCounts, pairKey(vertices[i], vertices[j]));
      }
    }
  }

  let open = 0;
  let closed = 0;
  let overbound = 0;
  for (const count of pairCounts.values()) {
    if (count === 1) open++;
    else if (count === 2) closed++;
    else if (count > 2) overbound++;
  }

  return { open, closed, overbound, total: pairCounts.size };
}

function vertexTopology(graph, distances, vertex) {
  const info = graph.getVertexInfo(vertex);
  const multiplicities = [...info.edgeTypes.values()];
  const open = multiplicities.filter((count) => count === 1).length;
  const closed = multiplicities.filter((count) => count === 2).length;
  const overbound = multiplicities.filter((count) => count > 2).length;
  let incident = 0;

  for (const edge of graph.edges) {
    if (edgeArray(edge).includes(vertex)) incident++;
  }

  return {
    distance: distances.get(vertex) ?? -1,
    degree: info.neighbors.size,
    open,
    closed,
    overbound,
    incident,
    boundaryImbalance: Math.max(0, open - closed),
  };
}

function signatureFor(topology) {
  return [
    `d${Math.min(12, topology.distance)}`,
    `n${Math.min(8, topology.degree)}`,
    `o${Math.min(8, topology.open)}`,
    `c${Math.min(8, topology.closed)}`,
    `x${Math.min(4, topology.overbound)}`,
    `h${Math.min(8, topology.incident)}`,
  ].join('/');
}

function collectTopologySnapshot(flower) {
  const graph = flower.graph;
  const vertices = graph.getAllVertices();
  const distances = rootDistances(graph);
  const pairs = pairStats(graph);
  const signatures = new Map();
  const shells = new Map();
  const degrees = [];
  const openCounts = [];

  for (const vertex of vertices) {
    const topology = vertexTopology(graph, distances, vertex);
    inc(signatures, signatureFor(topology));
    inc(shells, topology.distance);
    degrees.push(topology.degree);
    openCounts.push(topology.open);
  }

  const reachable = [...distances.values()].filter((distance) => distance >= 0);
  const maxDegree = degrees.length ? Math.max(...degrees) : 0;
  const maxDistance = reachable.length ? Math.max(...reachable) : 0;
  const pairTotal = Math.max(1, pairs.total);

  const snapshot = {
    age: flower.age,
    vertices: vertices.length,
    hyperedges: graph.edges.size,
    reachable: reachable.length,
    maxDistance,
    avgDegree: mean(degrees),
    maxDegree,
    avgOpen: mean(openCounts),
    openRatio: pairs.open / pairTotal,
    closedRatio: pairs.closed / pairTotal,
    overboundRatio: pairs.overbound / pairTotal,
    signatureEntropy: entropy(signatures),
    signatureClasses: signatures.size,
    shellEntropy: entropy(shells),
    shellCount: shells.size,
    signatures,
    shells,
    distances,
  };
  snapshot.architecture = surfaceArchitectureMetrics(graph, snapshot);
  return snapshot;
}

function descriptorVector(cell) {
  return Array.from({ length: DESCRIPTOR_COUNT }, (_, index) => cell.getDescriptorByte(index) / 255);
}

function vectorDistance(a, b) {
  if (!a || !b) return 0;
  return Math.sqrt(mean(a.map((value, index) => (value - b[index]) ** 2)));
}

function centroid(vectors) {
  if (vectors.length === 0) return Array(DESCRIPTOR_COUNT).fill(0);
  return Array.from({ length: DESCRIPTOR_COUNT }, (_, index) => mean(vectors.map((vector) => vector[index])));
}

function cellAttachmentMetrics(flower, snapshot) {
  const byShell = new Map();
  const boundary = [];
  const interior = [];
  const bySignature = new Map();

  for (const cell of flower.cells) {
    const topology = vertexTopology(flower.graph, snapshot.distances, cell.id);
    const vector = descriptorVector(cell);
    if (!byShell.has(topology.distance)) byShell.set(topology.distance, []);
    byShell.get(topology.distance).push(vector);
    if (topology.open > topology.closed) boundary.push(vector);
    else interior.push(vector);

    const signature = signatureFor(topology);
    if (!bySignature.has(signature)) bySignature.set(signature, []);
    bySignature.get(signature).push(vector);
  }

  const shellCentroids = [...byShell.values()].map(centroid);
  const shellSpread = mean(
    Array.from({ length: DESCRIPTOR_COUNT }, (_, index) => stdev(shellCentroids.map((vector) => vector[index]))),
  );
  const boundaryContrast = vectorDistance(centroid(boundary), centroid(interior));
  const withinSignatureSpread = mean(
    [...bySignature.values()]
      .filter((vectors) => vectors.length >= 3)
      .map((vectors) => mean(Array.from({ length: DESCRIPTOR_COUNT }, (_, index) => stdev(vectors.map((vector) => vector[index]))))),
  );
  const sameRoleCoherence = clamp01(1 - withinSignatureSpread / 0.34);
  const topologyAttachment = clamp01(shellSpread * 1.7 + boundaryContrast * 1.4 + sameRoleCoherence * 0.22);

  return {
    shellSpread: round(shellSpread),
    boundaryContrast: round(boundaryContrast),
    sameRoleCoherence: round(sameRoleCoherence),
    topologyAttachment: round(topologyAttachment),
  };
}

function bandScore(value, low, high) {
  if (value < low) return clamp01(value / low);
  if (value > high) return clamp01(1 - (value - high) / high);
  return 1;
}

function connectedComponents(ids, adjacency, canTraverse = () => true) {
  const idSet = new Set(ids);
  const visited = new Set();
  const components = [];

  for (const id of ids) {
    if (visited.has(id)) continue;
    const queue = [id];
    const component = [];
    visited.add(id);

    while (queue.length) {
      const current = queue.shift();
      component.push(current);
      for (const next of adjacency.get(current) || []) {
        if (!idSet.has(next) || visited.has(next) || !canTraverse(current, next)) continue;
        visited.add(next);
        queue.push(next);
      }
    }

    components.push(component);
  }

  return components;
}

function classifyFace(face, pairToFaces, dualDegree) {
  let boundaryPairs = 0;
  let overboundPairs = 0;
  for (const key of face.pairs) {
    const count = pairToFaces.get(key)?.length || 0;
    if (count <= 1) boundaryPairs++;
    else if (count > 2) overboundPairs++;
  }

  const shellSpan = face.maxDistance - face.minDistance;
  if (overboundPairs > 0 || dualDegree > face.pairs.length) return 'junction';
  if (face.avgDistance <= 2.5 && dualDegree <= 2) return 'stem';
  if (boundaryPairs >= Math.max(2, face.pairs.length - 1)) return 'rim';
  if (shellSpan >= 3) return 'fold';
  if (boundaryPairs === 1) return 'edge';
  return 'sheet';
}

function buildDualSurface(graph, distances) {
  const faces = [];
  const pairToFaces = new Map();

  for (const edge of graph.edges) {
    const vertices = edgeArray(edge);
    if (vertices.length < 3) continue;
    const distanceValues = vertices.map((vertex) => distances.get(vertex) ?? -1);
    const reachableDistances = distanceValues.filter((distance) => distance >= 0);
    const face = {
      id: faces.length,
      vertices,
      pairs: combinations(vertices),
      minDistance: reachableDistances.length ? Math.min(...reachableDistances) : -1,
      maxDistance: reachableDistances.length ? Math.max(...reachableDistances) : -1,
      avgDistance: reachableDistances.length ? mean(reachableDistances) : -1,
      type: 'sheet',
    };
    faces.push(face);
    for (const key of face.pairs) {
      if (!pairToFaces.has(key)) pairToFaces.set(key, []);
      pairToFaces.get(key).push(face.id);
    }
  }

  const adjacency = new Map(faces.map((face) => [face.id, new Set()]));
  for (const faceIds of pairToFaces.values()) {
    if (faceIds.length <= 1) continue;
    for (let i = 0; i < faceIds.length; i++) {
      for (let j = i + 1; j < faceIds.length; j++) {
        adjacency.get(faceIds[i])?.add(faceIds[j]);
        adjacency.get(faceIds[j])?.add(faceIds[i]);
      }
    }
  }

  for (const face of faces) {
    face.type = classifyFace(face, pairToFaces, adjacency.get(face.id)?.size || 0);
  }

  return { faces, pairToFaces, adjacency };
}

function surfaceComponents(faces, adjacency) {
  const components = connectedComponents(faces.map((face) => face.id), adjacency);
  const sizes = components.map((component) => component.length).sort((a, b) => b - a);
  return {
    components,
    sizes,
    largest: sizes[0] || 0,
  };
}

function chunkMetrics(surface) {
  const faceCount = surface.faces.length;
  if (faceCount === 0) {
    return {
      chunkDiversityScore: 0,
      significantChunkCount: 0,
      significantTypeCount: 0,
      chunkNoiseRatio: 1,
      typeEntropy: 0,
      dominantChunkRatio: 0,
      typeAreas: {},
      chunks: [],
    };
  }

  const faceById = new Map(surface.faces.map((face) => [face.id, face]));
  const chunks = connectedComponents(
    surface.faces.map((face) => face.id),
    surface.adjacency,
    (a, b) => faceById.get(a)?.type === faceById.get(b)?.type,
  ).map((ids) => ({
    type: faceById.get(ids[0])?.type || 'unknown',
    size: ids.length,
  })).sort((a, b) => b.size - a.size);

  const significantThreshold = Math.max(8, Math.ceil(faceCount * 0.025));
  const significant = chunks.filter((chunk) => chunk.size >= significantThreshold);
  const typeAreas = new Map();
  for (const chunk of significant) {
    inc(typeAreas, chunk.type, chunk.size);
  }

  const significantArea = significant.reduce((sum, chunk) => sum + chunk.size, 0);
  const chunkNoiseRatio = clamp01((faceCount - significantArea) / Math.max(1, faceCount));
  const dominantChunkRatio = chunks[0] ? chunks[0].size / faceCount : 0;
  const typeCountScore = clamp01(typeAreas.size / 4);
  const typeEntropyScore = entropy(typeAreas);
  const significantAreaScore = clamp01(significantArea / Math.max(1, faceCount));
  const dominanceGate = clamp01(1 - Math.max(0, dominantChunkRatio - 0.72) / 0.28);
  const noiseGate = clamp01(1 - chunkNoiseRatio * 0.65);
  const chunkDiversityScore = clamp01(
    (typeCountScore * 0.45 + typeEntropyScore * 0.35 + significantAreaScore * 0.20)
    * dominanceGate
    * noiseGate,
  );

  return {
    chunkDiversityScore: round(chunkDiversityScore),
    significantChunkCount: significant.length,
    significantTypeCount: typeAreas.size,
    chunkNoiseRatio: round(chunkNoiseRatio),
    typeEntropy: round(typeEntropyScore),
    dominantChunkRatio: round(dominantChunkRatio),
    typeAreas: Object.fromEntries([...typeAreas.entries()].sort()),
    chunks: chunks.slice(0, 12),
  };
}

function branchingMetrics(graph, distances) {
  const adjacency = buildAdjacency(graph);
  const vertices = graph.getAllVertices();
  const outwardCounts = new Map();
  let rootFanout = 0;
  let earlyVertices = 0;
  let earlyBranchVertices = 0;
  let earlyChildrenTotal = 0;
  let earlyMaxChildren = 0;

  for (const vertex of vertices) {
    const distance = distances.get(vertex);
    if (!Number.isFinite(distance) || distance < 0) continue;
    const outward = [...(adjacency.get(vertex) || [])]
      .filter((neighbor) => distances.get(neighbor) === distance + 1)
      .length;
    outwardCounts.set(vertex, outward);

    if (distance === 0) rootFanout = outward;
    if (distance <= 3) {
      earlyVertices++;
      earlyChildrenTotal += outward;
      earlyMaxChildren = Math.max(earlyMaxChildren, outward);
      if (outward > 1) earlyBranchVertices++;
    }
  }

  const earlyBranchRatio = earlyVertices ? earlyBranchVertices / earlyVertices : 0;
  const earlyAvgChildren = earlyVertices ? earlyChildrenTotal / earlyVertices : 0;
  const rootFanoutPenalty = clamp01(Math.max(0, rootFanout - 1) / 5);
  const earlyBranchRatioPenalty = clamp01(earlyBranchRatio / 0.35);
  const earlyAvgChildrenPenalty = clamp01(Math.max(0, earlyAvgChildren - 1.15) / 2);
  const earlyMaxChildrenPenalty = clamp01(Math.max(0, earlyMaxChildren - 3) / 6);
  const earlyBranchingPenalty = clamp01(
    rootFanoutPenalty * 0.35
    + earlyBranchRatioPenalty * 0.30
    + earlyAvgChildrenPenalty * 0.20
    + earlyMaxChildrenPenalty * 0.15,
  );
  const rootedDepth = Math.max(0, ...[...distances.values()].filter((distance) => distance >= 0));
  const trunkScore = clamp01((1 - earlyBranchingPenalty) * saturationScore(rootedDepth, 7));

  return {
    earlyBranchingPenalty: round(earlyBranchingPenalty),
    trunkScore: round(trunkScore),
    rootFanout,
    earlyBranchRatio: round(earlyBranchRatio),
    earlyAvgChildren: round(earlyAvgChildren),
    earlyMaxChildren,
  };
}

function surfaceArchitectureMetrics(graph, snapshot) {
  const surface = buildDualSurface(graph, snapshot.distances);
  const faceCount = surface.faces.length;
  const components = surfaceComponents(surface.faces, surface.adjacency);
  const chunks = chunkMetrics(surface);
  const branching = branchingMetrics(graph, snapshot.distances);

  if (faceCount === 0) {
    return {
      connectedSurfaceScore: 0,
      connectedSurfaceGate: 0,
      faceCount: 0,
      largestSurfaceFaces: 0,
      largestSurfaceRatio: 0,
      surfaceComponentCount: 0,
      debrisRatio: 1,
      faceDensity: 0,
      chunks,
      branching,
    };
  }

  const largestSurfaceRatio = components.largest / faceCount;
  const smallSurfaceFaces = components.sizes
    .filter((size) => size < Math.max(4, faceCount * 0.025))
    .reduce((sum, size) => sum + size, 0);
  const debrisRatio = clamp01(smallSurfaceFaces / faceCount);
  const faceDensity = faceCount / Math.max(1, snapshot.vertices);
  const surfaceScaleScore = saturationScore(components.largest, 140);
  const connectedSurfaceScore = clamp01(
    surfaceScaleScore
    * (0.62 + largestSurfaceRatio * 0.26 + bandScore(faceDensity, 0.45, 1.9) * 0.12)
    * clamp01(1 - Math.max(0, components.sizes.length - 1) * 0.035)
  );
  const connectedSurfaceGate = clamp01(connectedSurfaceScore * (1 - debrisRatio * 0.55));

  return {
    connectedSurfaceScore: round(connectedSurfaceScore),
    connectedSurfaceGate: round(connectedSurfaceGate),
    faceCount,
    largestSurfaceFaces: components.largest,
    largestSurfaceRatio: round(largestSurfaceRatio),
    surfaceComponentCount: components.sizes.length,
    debrisRatio: round(debrisRatio),
    faceDensity: round(faceDensity),
    chunks,
    branching,
  };
}

function scoreTopology(finalSnapshot, snapshots, capped) {
  const architecture = finalSnapshot.architecture;
  const counts = snapshots.map((snapshot) => snapshot.vertices);
  const faceCounts = snapshots.map((snapshot) => snapshot.architecture.faceCount);
  const growthContinuityScore = clamp01(
    saturationScore(Math.max(...counts) - Math.min(...counts), 180) * 0.55
    + saturationScore(Math.max(...faceCounts) - Math.min(...faceCounts), 120) * 0.45,
  );
  const overboundGate = clamp01(1 - finalSnapshot.overboundRatio * 5);
  const capGate = capped ? 0.78 : 1;
  const debrisGate = clamp01(1 - architecture.debrisRatio * 0.60);
  const earlyBranchGate = clamp01(1 - architecture.branching.earlyBranchingPenalty * 0.75);
  const rootConnectivityGate = clamp01(finalSnapshot.reachable / Math.max(1, finalSnapshot.vertices));
  const rankScore = clamp01(
    architecture.connectedSurfaceGate * 0.55
    + architecture.chunks.chunkDiversityScore * 0.30
    + architecture.branching.trunkScore * 0.10
    + growthContinuityScore * 0.05,
  );
  const topologyScore = clamp01(rankScore * rootConnectivityGate * earlyBranchGate * debrisGate * overboundGate * capGate);

  return {
    topologyScore: round(topologyScore),
    parts: {
      connectedSurfaceGate: architecture.connectedSurfaceGate,
      chunkDiversityScore: architecture.chunks.chunkDiversityScore,
      trunkScore: architecture.branching.trunkScore,
      growthContinuityScore: round(growthContinuityScore),
      rootConnectivityGate: round(rootConnectivityGate),
      earlyBranchGate: round(earlyBranchGate),
      debrisGate: round(debrisGate),
      overboundGate: round(overboundGate),
      capGate: round(capGate),
      rankScore: round(rankScore),
    },
    architecture,
  };
}

function summarizeGenotype(genotype) {
  const lengths = genotype.genes.map((gene) => gene.sequence.length);
  if (lengths.length === 0) {
    return {
      genes: 0,
      genomeLength: 0,
      minGeneLength: 0,
      maxGeneLength: 0,
      avgGeneLength: 0,
    };
  }
  return {
    genes: genotype.genes.length,
    genomeLength: genotype.getLinearLength(),
    minGeneLength: Math.min(...lengths),
    maxGeneLength: Math.max(...lengths),
    avgGeneLength: round(mean(lengths), 1),
  };
}

async function evaluateGenotype(genotype, options, id) {
  ChemicalRegistry.clear();
  const flower = new Flower(genotype, {
    contextMode: 'autoinject',
    contextFluxRate: 0.08,
    defaultContextAmount: 2000,
    defaultContextCount: 12,
  });
  const snapshots = [];
  let capped = false;

  for (let step = 1; step <= options.steps; step++) {
    await flower.grow();
    if (step % options.snapshotEvery === 0 || step === options.steps) {
      snapshots.push(collectTopologySnapshot(flower));
    }
    if (flower.cells.length >= options.capCells) {
      capped = true;
      break;
    }
  }

  if (snapshots.length === 0) snapshots.push(collectTopologySnapshot(flower));
  const finalSnapshot = snapshots[snapshots.length - 1];
  const topology = scoreTopology(finalSnapshot, snapshots, capped);
  const attachment = cellAttachmentMetrics(flower, finalSnapshot);
  const score = clamp01(topology.topologyScore * (0.94 + attachment.topologyAttachment * 0.06));

  return {
    id,
    genotype,
    genotypeHex: genotype.toHexString(),
    score: round(score),
    topologyScore: topology.topologyScore,
    attachmentScore: attachment.topologyAttachment,
    capped,
    age: flower.age,
    cells: flower.cells.length,
    seeds: flower.seeds.length,
    pollen: flower.particles.length,
    genotypeSummary: summarizeGenotype(genotype),
    topology: {
      vertices: finalSnapshot.vertices,
      hyperedges: finalSnapshot.hyperedges,
      maxDistance: finalSnapshot.maxDistance,
      avgDegree: round(finalSnapshot.avgDegree),
      maxDegree: finalSnapshot.maxDegree,
      openRatio: round(finalSnapshot.openRatio),
      closedRatio: round(finalSnapshot.closedRatio),
      overboundRatio: round(finalSnapshot.overboundRatio),
      signatureEntropy: round(finalSnapshot.signatureEntropy),
      signatureClasses: finalSnapshot.signatureClasses,
      shellEntropy: round(finalSnapshot.shellEntropy),
      shellCount: finalSnapshot.shellCount,
      architecture: finalSnapshot.architecture,
    },
    topologyParts: topology.parts,
    cellAttachment: attachment,
    trajectory: snapshots.map((snapshot) => ({
      age: snapshot.age,
      vertices: snapshot.vertices,
      hyperedges: snapshot.hyperedges,
      maxDistance: snapshot.maxDistance,
      openRatio: round(snapshot.openRatio),
      signatureEntropy: round(snapshot.signatureEntropy),
      shellCount: snapshot.shellCount,
      faceCount: snapshot.architecture.faceCount,
      largestSurfaceRatio: snapshot.architecture.largestSurfaceRatio,
      chunkDiversityScore: snapshot.architecture.chunks.chunkDiversityScore,
      earlyBranchingPenalty: snapshot.architecture.branching.earlyBranchingPenalty,
    })),
  };
}

function generateInitialPopulation(size) {
  return Array.from({ length: size }, () => new Genotype());
}

function normalizeMutationOptions(options) {
  const normalizeRange = (minValue, maxValue) => {
    const low = clamp01(Math.min(minValue, maxValue));
    const high = clamp01(Math.max(minValue, maxValue));
    return [low, Math.max(low, high)];
  };
  const [geneRateMin, geneRateMax] = normalizeRange(options.mutationGeneRateMin, options.mutationGeneRateMax);
  const [opcodeRateMin, opcodeRateMax] = normalizeRange(options.mutationOpcodeRateMin, options.mutationOpcodeRateMax);
  const [minSpan, maxSpan] = normalizeRange(options.mutationSpanMin, options.mutationSpanMax);

  return {
    geneRateMin,
    geneRateMax,
    opcodeRateMin,
    opcodeRateMax,
    minSpan,
    maxSpan,
  };
}

function mutateChampion(parent, options) {
  const mutation = normalizeMutationOptions(options);
  const genomeLength = parent.getLinearLength();
  const geneRate = mutation.geneRateMin + Math.random() * (mutation.geneRateMax - mutation.geneRateMin);
  const opcodeRate = mutation.opcodeRateMin + Math.random() * (mutation.opcodeRateMax - mutation.opcodeRateMin);
  const spanRatio = mutation.minSpan + Math.random() * (mutation.maxSpan - mutation.minSpan);
  const span = Math.max(16, Math.floor(genomeLength * spanRatio));
  const start = Math.floor(Math.random() * Math.max(1, genomeLength - span + 1));
  const rangeEnd = Math.min(genomeLength, start + span);
  const genotype = parent.mutate(geneRate, opcodeRate, {
    rangeStart: start,
    rangeEnd,
  });
  return {
    genotype,
    mutation: {
      geneRate: round(geneRate),
      opcodeRate: round(opcodeRate),
      spanRatio: round(spanRatio),
      rangeStart: start,
      rangeEnd,
      span: rangeEnd - start,
    },
  };
}

function topologyDiversityKey(entry) {
  const topology = entry.topology;
  const architecture = topology.architecture;
  return [
    `f${Math.floor(Math.min(1200, architecture.faceCount) / 100)}`,
    `l${Math.floor(architecture.largestSurfaceRatio * 6)}`,
    `t${architecture.chunks.significantTypeCount}`,
    `b${Math.floor(architecture.branching.earlyBranchingPenalty * 5)}`,
    `d${Math.min(16, topology.maxDistance)}`,
  ].join('/');
}

function selectUniqueWinners(evaluated, options) {
  const sorted = [...evaluated].sort((a, b) => b.score - a.score);
  const selected = [];
  const seenGenotypes = new Set();
  const topologyClassCounts = new Map();
  const maxPerClass = Math.max(1, Math.round(options.maxPerTopologyClass));

  for (const entry of sorted) {
    if (seenGenotypes.has(entry.genotypeHex)) continue;
    const key = topologyDiversityKey(entry);
    if ((topologyClassCounts.get(key) || 0) >= maxPerClass) continue;

    selected.push(entry);
    seenGenotypes.add(entry.genotypeHex);
    inc(topologyClassCounts, key);
    if (selected.length >= options.winners) return selected;
  }

  for (const entry of sorted) {
    if (seenGenotypes.has(entry.genotypeHex)) continue;
    selected.push(entry);
    seenGenotypes.add(entry.genotypeHex);
    if (selected.length >= options.winners) break;
  }

  return selected;
}

function toExample(entry, index, options) {
  return {
    id: `topology-${options.seed}-${index + 1}`,
    name: `Topology ${index + 1}`,
    genotypeHex: entry.genotypeHex,
    score: entry.score,
    topologyScore: entry.topologyScore,
    attachmentScore: entry.attachmentScore,
    mutation: entry.mutation,
    cells: entry.cells,
    age: entry.age,
    seeds: entry.seeds,
    pollen: entry.pollen,
    genomeLength: entry.genotypeSummary.genomeLength,
    genes: entry.genotypeSummary.genes,
    metrics: {
      topology: entry.topology,
      topologyParts: entry.topologyParts,
      cellAttachment: entry.cellAttachment,
      trajectory: entry.trajectory,
    },
  };
}

async function runEvaluation(options) {
  return withSeed(options.seed, async () => {
    const initialPopulation = Math.max(1, Math.round(options.population));
    const rounds = Math.max(0, Math.round(options.rounds));
    const winnersRequested = Math.max(1, Math.round(options.winners));
    options = { ...options, population: initialPopulation, rounds, winners: winnersRequested };

    const population = generateInitialPopulation(initialPopulation);
    const allEvaluated = [];
    const childCount = Math.max(1, Math.round(options.children));

    const initialEvaluated = [];
    for (let index = 0; index < population.length; index++) {
      const entry = await evaluateGenotype(population[index], options, `initial:${index}`);
      initialEvaluated.push({ ...entry, generation: 0, round: 0, index, role: 'initial' });
    }
    initialEvaluated.sort((a, b) => b.score - a.score);
    allEvaluated.push(...initialEvaluated);

    let champion = initialEvaluated[0];
    console.log(
      `initial ${initialPopulation}: champion=${champion.score} topology=${champion.topologyScore} cells=${champion.cells} depth=${champion.topology.maxDistance}`,
    );

    for (let roundIndex = 1; roundIndex <= rounds; roundIndex++) {
      const evaluatedChildren = [];
      for (let index = 0; index < childCount; index++) {
        const child = mutateChampion(champion.genotype, options);
        const entry = await evaluateGenotype(child.genotype, options, `${roundIndex}:${index}`);
        evaluatedChildren.push({
          ...entry,
          generation: roundIndex,
          round: roundIndex,
          index,
          role: 'child',
          mutation: child.mutation,
        });
      }
      evaluatedChildren.sort((a, b) => b.score - a.score);
      allEvaluated.push(...evaluatedChildren);

      const previousChampion = champion;
      const bestChild = evaluatedChildren[0];
      champion = [champion, bestChild].sort((a, b) => b.score - a.score)[0];
      const improved = champion !== previousChampion;
      console.log(
        `round ${roundIndex}/${rounds}: child=${bestChild.score} champion=${champion.score} topology=${champion.topologyScore} cells=${champion.cells} depth=${champion.topology.maxDistance}${improved ? ' improved' : ''}`,
      );
    }

    allEvaluated.sort((a, b) => b.score - a.score);
    const winners = selectUniqueWinners(allEvaluated, options);
    const uniqueCandidateCount = new Set(allEvaluated.map((entry) => entry.genotypeHex)).size;
    const mutation = normalizeMutationOptions(options);
    const run = {
      seed: options.seed,
      algorithm: 'champion-plus-children',
      initialPopulation,
      childrenPerRound: childCount,
      rounds,
      steps: options.steps,
      snapshotEvery: options.snapshotEvery,
      maxCells: options.capCells,
      winners: winnersRequested,
      totalEvaluations: allEvaluated.length,
      uniqueCandidates: uniqueCandidateCount,
      mutationGeneRateMin: mutation.geneRateMin,
      mutationGeneRateMax: mutation.geneRateMax,
      mutationOpcodeRateMin: mutation.opcodeRateMin,
      mutationOpcodeRateMax: mutation.opcodeRateMax,
      mutationSpanMin: mutation.minSpan,
      mutationSpanMax: mutation.maxSpan,
      maxPerTopologyClass: Math.max(1, Math.round(options.maxPerTopologyClass)),
    };
    return {
      generatedAt: new Date().toISOString(),
      evaluatorVersion: 3,
      genotypeDefaults: {
        geneCount: config.genotype.defaults.geneCount,
        geneLength: config.genotype.defaults.geneLength,
      },
      run,
      examples: winners.map((entry, index) => toExample(entry, index, options)),
      candidates: allEvaluated.slice(0, Math.max(options.winners, 20)).map((entry) => ({
        id: entry.id,
        generation: entry.generation,
        role: entry.role,
        mutation: entry.mutation,
        index: entry.index,
        score: entry.score,
        topologyScore: entry.topologyScore,
        attachmentScore: entry.attachmentScore,
        cells: entry.cells,
        age: entry.age,
        topology: entry.topology,
        cellAttachment: entry.cellAttachment,
      })),
    };
  });
}

const options = parseArgs(process.argv.slice(2));
const result = await runEvaluation(options);
mkdirSync(dirname(options.out), { recursive: true });
writeFileSync(options.out, `${JSON.stringify(result, null, 2)}\n`);
console.log(`saved ${result.examples.length} topology examples to ${options.out}`);
