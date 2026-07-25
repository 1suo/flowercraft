import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

import { config } from '../src/config.js';
import { Chemical, ChemicalRegistry } from '../src/flower/chemical.js';
import { Flower } from '../src/flower/flower.js';
import { Gene, Genotype } from '../src/flower/genotype.js';
import { PhysicsXPBD } from '../src/flower/physicsXPBD.js';
import { prepareTopologyHandoff } from '../src/flower/topologyHandoff.js';
import {
  analyzeMorphology,
  compactMorphology,
  developmentalConvergence,
} from './evolution/primitive-fit.mjs';
import {
  MapElitesArchive,
  evolutionConfigHash,
  mutationLane,
  retainProvisionalCandidates,
  readArchiveCheckpoint,
  selectProvisionalParent,
  writeArchiveCheckpoint,
} from './evolution/map-elites.mjs';
import { createTopologyEvolutionObjective } from './evolution/topology-objective.mjs';

const DEFAULT_OPTIONS = {
  seed: 20260530,
  population: 32,
  children: 64,
  rounds: Infinity,
  steps: 300,
  capCells: 850,
  targetVertices: 800,
  screeningVertices: 500,
  minimumVertices: 500,
  maxAge: 300,
  promotionLimit: 12,
  winners: 8,
  mutationGeneRateMin: 0.02,
  mutationGeneRateMax: 0.86,
  mutationOpcodeRateMin: 0.005,
  mutationOpcodeRateMax: 0.38,
  mutationSpanMin: 0.03,
  mutationSpanMax: 0.70,
  contextMutationRate: 0.34,
  contextAmountJitter: 0.70,
  contextMinCount: 6,
  contextMaxCount: 18,
  candidateArchiveLimit: 128,
  workers: 2,
  out: 'src/data/exampleGenotypes.json',
  statusOut: 'public/evolution/status.json',
  bestOut: 'public/evolution/best.json',
  controlIn: 'public/evolution/control.json',
  lockOut: '.tmp/evolution.pid',
  archiveOut: '.tmp/evolution-archive.json',
  freshStart: false,
  fromCurrentWinner: false,
  winnerIn: 'src/data/exampleGenotypes.json',
  minimumPartFaces: 24,
  minimumPartPercent: 2.5,
  minimumPartAreaPercent: 1.5,
  maximumPartPercent: 30,
  minimumFacesPerBoundaryEdge: 2.25,
  maximumParts: 24,
  minimumTipFaces: 24,
  minimumTipPercent: 1.5,
  minimumTipPersistencePercent: 10,
  minimumTopologyFitScore: 0.58,
  pathRatioTolerance: 1.25,
  branchingHalfScore: 2,
  minimumCutRingDiameter: 0.06,
  targetCutRingDiameter: 0.18,
  ringWeight: 0.05,
  keyVertexWeight: 0.55,
  pathWeight: 0.25,
  branchWeight: 0.15,
  fitnessPartWeight: 0.30,
  fitnessWeakWeight: 0.10,
  fitnessCoverageWeight: 0.10,
  fitnessTreeWeight: 0.10,
  fitnessBranchingWeight: 0.20,
  fitnessCutRingWeight: 0.20,
  minimumPromotionAreaPercent: 10,
  minimumArchiveAreaPercent: 75,
  minimumArchiveCanonicality: 0.18,
};

const OPTION_ALIASES = {
  generations: 'rounds',
  'max-cells': 'capCells',
  'target-vertices': 'targetVertices',
  'screening-vertices': 'screeningVertices',
  'minimum-vertices': 'minimumVertices',
  'max-age': 'maxAge',
  'promotion-limit': 'promotionLimit',
  'gene-rate-min': 'mutationGeneRateMin',
  'gene-rate-max': 'mutationGeneRateMax',
  'opcode-rate-min': 'mutationOpcodeRateMin',
  'opcode-rate-max': 'mutationOpcodeRateMax',
  'span-min': 'mutationSpanMin',
  'span-max': 'mutationSpanMax',
  'context-mutation-rate': 'contextMutationRate',
  'context-amount-jitter': 'contextAmountJitter',
  'context-min-count': 'contextMinCount',
  'context-max-count': 'contextMaxCount',
  'candidate-archive-limit': 'candidateArchiveLimit',
  'evaluation-workers': 'workers',
  'status-out': 'statusOut',
  'best-out': 'bestOut',
  'control-in': 'controlIn',
  'lock-out': 'lockOut',
  'archive-out': 'archiveOut',
  'fresh-start': 'freshStart',
  'from-current-winner': 'fromCurrentWinner',
  'winner-in': 'winnerIn',
  'minimum-part-faces': 'minimumPartFaces',
  'minimum-part-percent': 'minimumPartPercent',
  'minimum-part-area-percent': 'minimumPartAreaPercent',
  'maximum-part-percent': 'maximumPartPercent',
  'minimum-faces-per-boundary-edge': 'minimumFacesPerBoundaryEdge',
  'maximum-parts': 'maximumParts',
  'minimum-tip-faces': 'minimumTipFaces',
  'minimum-tip-percent': 'minimumTipPercent',
  'minimum-tip-persistence-percent': 'minimumTipPersistencePercent',
  'minimum-topology-fit-score': 'minimumTopologyFitScore',
  'path-ratio-tolerance': 'pathRatioTolerance',
  'branching-half-score': 'branchingHalfScore',
  'minimum-cut-ring-diameter': 'minimumCutRingDiameter',
  'target-cut-ring-diameter': 'targetCutRingDiameter',
  'ring-weight': 'ringWeight',
  'key-vertex-weight': 'keyVertexWeight',
  'path-weight': 'pathWeight',
  'branch-weight': 'branchWeight',
  'fitness-part-weight': 'fitnessPartWeight',
  'fitness-weak-weight': 'fitnessWeakWeight',
  'fitness-coverage-weight': 'fitnessCoverageWeight',
  'fitness-tree-weight': 'fitnessTreeWeight',
  'fitness-branching-weight': 'fitnessBranchingWeight',
  'fitness-cut-ring-weight': 'fitnessCutRingWeight',
  'minimum-promotion-area-percent': 'minimumPromotionAreaPercent',
  'minimum-archive-area-percent': 'minimumArchiveAreaPercent',
  'minimum-archive-canonicality': 'minimumArchiveCanonicality',
};

class EvolutionStopSignal extends Error {
  constructor() {
    super('Evolution stopped by control file');
    this.name = 'EvolutionStopSignal';
  }
}

function parseArgs(argv) {
  const options = { ...DEFAULT_OPTIONS };
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const [rawKey, rawValue = 'true'] = arg.slice(2).split('=');
    const key = OPTION_ALIASES[rawKey] || rawKey;
    if (!(key in options)) continue;
    if (typeof options[key] === 'boolean') {
      options[key] = !['0', 'false', 'no', 'off'].includes(String(rawValue).toLowerCase());
    } else if (typeof options[key] === 'number') {
      if (['infinite', 'infinity', 'forever'].includes(String(rawValue).toLowerCase())) {
        options[key] = Infinity;
        continue;
      }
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

export async function withSeed(seed, fn) {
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

function writeJson(path, data) {
  if (!path) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readPidFile(path) {
  if (!path || !existsSync(path)) return null;
  const pid = Number(readFileSync(path, 'utf8'));
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

function acquireRunLock(path) {
  if (!path) return () => {};
  mkdirSync(dirname(path), { recursive: true });
  const existingPid = readPidFile(path);
  if (existingPid === process.pid) {
    return () => {
      if (readPidFile(path) !== process.pid) return;
      try {
        unlinkSync(path);
      } catch {
        // Lock may already be gone after stop/cleanup.
      }
    };
  }
  if (pidAlive(existingPid)) {
    throw new Error(`Topology evaluator already running as pid ${existingPid}.`);
  }
  if (existingPid) {
    try {
      unlinkSync(path);
    } catch {
      // Ignore stale lock cleanup races.
    }
  }
  writeFileSync(path, `${process.pid}\n`);
  return () => {
    if (readPidFile(path) !== process.pid) return;
    try {
      unlinkSync(path);
    } catch {
      // Lock may already be gone after stop/cleanup.
    }
  };
}

function readControl(options) {
  const path = options.controlIn;
  if (!path || !existsSync(path)) return { command: 'run' };
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    const command = String(parsed?.command || 'run').toLowerCase();
    return { ...parsed, command };
  } catch {
    return { command: 'run' };
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function obeyEvolutionControl(options, runState = null) {
  let control = readControl(options);
  if (control.command === 'stop') throw new EvolutionStopSignal();
  if (control.command !== 'pause') return control;

  if (runState) {
    runState.status = 'paused';
    writeEvolutionStatus(options, runState);
  }

  while (control.command === 'pause') {
    await sleep(600);
    control = readControl(options);
    if (control.command === 'stop') throw new EvolutionStopSignal();
  }

  if (runState) {
    runState.status = 'running';
    writeEvolutionStatus(options, runState);
  }
  return control;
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

function buildGraphAnalysis(graph) {
  const vertices = graph.getAllVertices();
  const adjacency = new Map(vertices.map((vertex) => [vertex, new Set()]));
  const incidentCounts = new Map(vertices.map((vertex) => [vertex, 0]));
  const pairCounts = new Map();

  for (const edge of graph.edges) {
    const edgeVertices = edgeArray(edge);
    for (const vertex of edgeVertices) {
      incidentCounts.set(vertex, (incidentCounts.get(vertex) || 0) + 1);
      if (!adjacency.has(vertex)) adjacency.set(vertex, new Set());
    }
    for (let i = 0; i < edgeVertices.length; i++) {
      for (let j = i + 1; j < edgeVertices.length; j++) {
        const a = edgeVertices[i];
        const b = edgeVertices[j];
        adjacency.get(a)?.add(b);
        adjacency.get(b)?.add(a);
        inc(pairCounts, pairKey(a, b));
      }
    }
  }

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

  const topologies = new Map();
  for (const vertex of vertices) {
    const info = graph.getVertexInfo(vertex);
    const multiplicities = [...info.edgeTypes.values()];
    const topology = {
      distance: distances.get(vertex) ?? -1,
      degree: adjacency.get(vertex)?.size || info.neighbors.size,
      open: multiplicities.filter((count) => count === 1).length,
      closed: multiplicities.filter((count) => count === 2).length,
      overbound: multiplicities.filter((count) => count > 2).length,
      incident: incidentCounts.get(vertex) || 0,
    };
    topology.boundaryImbalance = Math.max(0, topology.open - topology.closed);
    topologies.set(vertex, topology);
  }

  let open = 0;
  let closed = 0;
  let overbound = 0;
  for (const count of pairCounts.values()) {
    if (count === 1) open++;
    else if (count === 2) closed++;
    else if (count > 2) overbound++;
  }

  return {
    vertices,
    adjacency,
    distances,
    topologies,
    pairCounts: { open, closed, overbound, total: pairCounts.size },
  };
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
  const analysis = buildGraphAnalysis(graph);
  const vertices = analysis.vertices;
  const distances = analysis.distances;
  const pairs = analysis.pairCounts;
  const signatures = new Map();
  const shells = new Map();
  const degrees = [];
  const openCounts = [];

  for (const vertex of vertices) {
    const topology = analysis.topologies.get(vertex);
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
    vertexIds: vertices,
    adjacency: analysis.adjacency,
    distances,
    topologies: analysis.topologies,
  };
  snapshot.architecture = surfaceArchitectureMetrics(graph, snapshot);
  return snapshot;
}

function vectorDistance(a, b) {
  if (!a || !b) return 0;
  return Math.sqrt(mean(a.map((value, index) => (value - b[index]) ** 2)));
}

function bandScore(value, low, high) {
  if (value < low) return clamp01(value / low);
  if (value > high) return clamp01(1 - (value - high) / high);
  return 1;
}

function normalizedFitnessWeights(options) {
  const read = (key) => Math.max(0, Math.min(3, Number(options[key]) || 0));
  return {
    bands: read('fitnessBandsWeight'),
    lobes: read('fitnessLobesWeight'),
    order: read('fitnessOrderWeight'),
    development: read('fitnessDevelopmentWeight'),
    colorGradient: read('fitnessColorGradientWeight'),
  };
}

function targetScore(value, target, tolerance) {
  return clamp01(1 - Math.abs(value - target) / Math.max(0.0001, tolerance));
}

function objectValueTotal(values) {
  return Object.values(values || {}).reduce((sum, value) => sum + Number(value || 0), 0);
}

function objectValueRatio(values, key) {
  const total = objectValueTotal(values);
  return total > 0 ? Number(values?.[key] || 0) / total : 0;
}

function bodyPlanMetrics(graph, finalSnapshot, snapshots) {
  const vertices = finalSnapshot.vertexIds || graph.getAllVertices();
  const distances = finalSnapshot.distances || rootDistances(graph);
  const adjacency = finalSnapshot.adjacency || buildAdjacency(graph);
  const faceIncidence = new Map(vertices.map((vertex) => [vertex, 0]));
  for (const edge of graph.edges) {
    const face = edgeArray(edge);
    if (face.length !== 3) continue;
    for (const vertex of face) faceIncidence.set(vertex, (faceIncidence.get(vertex) || 0) + 1);
  }

  const maxDistance = Math.max(0, ...[...distances.values()].filter((distance) => distance >= 0));
  let terminalCount = 0;
  let farTerminalCount = 0;
  let broadLobeCount = 0;
  let thinTipCount = 0;
  let skeletonLength = 0;
  let neckQualityTotal = 0;
  const faceIncidences = [];

  for (const vertex of vertices) {
    const distance = distances.get(vertex);
    if (!Number.isFinite(distance) || distance < 0) continue;
    const neighbors = [...(adjacency.get(vertex) || [])];
    const outward = neighbors.filter((neighbor) => distances.get(neighbor) === distance + 1);
    const inward = neighbors.filter((neighbor) => distances.get(neighbor) === distance - 1);
    const sameShell = neighbors.filter((neighbor) => distances.get(neighbor) === distance);
    const incidence = faceIncidence.get(vertex) || 0;
    faceIncidences.push(incidence);

    const terminal = outward.length === 0 && distance >= Math.max(3, maxDistance * 0.45);
    if (terminal) terminalCount++;
    if (terminal && distance >= maxDistance * 0.68) farTerminalCount++;
    if (terminal && incidence >= 5 && sameShell.length >= 2) {
      broadLobeCount++;
      const neck = inward.length
        ? mean(inward.map((neighbor) => clamp01((faceIncidence.get(neighbor) || 0) / 7)))
        : clamp01(incidence / 7);
      neckQualityTotal += neck;
    }
    if (terminal && incidence <= 3) thinTipCount++;
    if (outward.length === 1 && incidence <= 4) skeletonLength++;
  }

  const faceCount = finalSnapshot.architecture.faceCount || 0;
  const lobeCountScore = bandScore(broadLobeCount, 4, 9);
  const broadLobeShare = broadLobeCount / Math.max(1, terminalCount);
  const neckQuality = broadLobeCount ? neckQualityTotal / broadLobeCount : 0;
  const thinBranchPenalty = clamp01((thinTipCount + skeletonLength * 0.36) / Math.max(1, vertices.length * 0.12));
  const surfaceSkeletonRatio = saturationScore(faceCount / Math.max(1, skeletonLength), 7);
  const curvatureSpread = saturationScore(stdev(faceIncidences), 2.2);
  const extremeIncidenceShare = faceIncidences.filter((value) => value <= 2 || value >= 11).length / Math.max(1, faceIncidences.length);
  const curvatureCleanScore = clamp01(bandScore(curvatureSpread, 0.28, 0.92) * (1 - extremeIncidenceShare));
  const amoebaPenalty = clamp01(
    (1 - lobeCountScore) * 0.46
    + (1 - curvatureSpread) * 0.24
    + finalSnapshot.architecture.largestSurfaceRatio * 0.18
    + (1 - finalSnapshot.architecture.chunks.chunkDiversityScore) * 0.12,
  );
  const radialBalance = clamp01(
    bandScore(finalSnapshot.shellEntropy, 0.42, 0.92) * 0.45
    + bandScore(finalSnapshot.shellCount, 4, 16) * 0.28
    + bandScore(finalSnapshot.architecture.branching.rootFanout || 1, 1, 4) * 0.27,
  );
  const flatCounts = snapshots.map((snapshot) => snapshot.architecture.largestFlatSurfaceFaces || 0);
  const growthDrops = flatCounts.reduce((sum, value, index) => {
    if (index === 0) return sum;
    return sum + Math.max(0, flatCounts[index - 1] - value);
  }, 0);
  const growthRange = Math.max(1, Math.max(...flatCounts) - Math.min(...flatCounts));
  const growthFrontCoherence = clamp01(
    (1 - growthDrops / Math.max(1, Math.max(...flatCounts))) * 0.46
    + saturationScore(growthRange, 80) * 0.32
    + clamp01((flatCounts[flatCounts.length - 1] || 0) / Math.max(1, Math.max(...flatCounts))) * 0.22,
  );
  const bodyPlanScore = clamp01(
    lobeCountScore * 0.24
    + broadLobeShare * 0.15
    + neckQuality * 0.14
    + surfaceSkeletonRatio * 0.16
    + curvatureCleanScore * 0.12
    + radialBalance * 0.10
    + growthFrontCoherence * 0.09,
  ) * clamp01(1 - thinBranchPenalty * 0.92) * clamp01(1 - amoebaPenalty * 0.50);

  return {
    bodyPlanScore: round(bodyPlanScore),
    broadLobeCount,
    terminalCount,
    farTerminalCount,
    thinTipCount,
    skeletonLength,
    lobeCountScore: round(lobeCountScore),
    broadLobeShare: round(broadLobeShare),
    neckQuality: round(neckQuality),
    thinBranchPenalty: round(thinBranchPenalty),
    surfaceSkeletonRatio: round(surfaceSkeletonRatio),
    curvatureSpread: round(curvatureSpread),
    extremeIncidenceShare: round(extremeIncidenceShare),
    curvatureCleanScore: round(curvatureCleanScore),
    amoebaPenalty: round(amoebaPenalty),
    radialBalance: round(radialBalance),
    growthFrontCoherence: round(growthFrontCoherence),
  };
}

function connectednessMetrics(finalSnapshot) {
  const architecture = finalSnapshot.architecture;
  const rootReachRatio = finalSnapshot.reachable / Math.max(1, finalSnapshot.vertices);
  const surfaceComponentGate = clamp01(1 - Math.max(0, architecture.surfaceComponentCount - 1) * 0.08);
  const connectednessScore = clamp01(
    rootReachRatio * 0.42
    + architecture.connectedSurfaceGate * 0.32
    + architecture.largestSurfaceRatio * 0.16
    + surfaceComponentGate * 0.10,
  );

  return {
    connectednessScore: round(connectednessScore),
    rootReachRatio: round(rootReachRatio),
    connectedSurfaceGate: architecture.connectedSurfaceGate,
    largestSurfaceRatio: architecture.largestSurfaceRatio,
    surfaceComponentGate: round(surfaceComponentGate),
  };
}

function vertexCountMetrics(finalSnapshot, options) {
  const vertices = Math.max(0, Number(finalSnapshot.vertices) || 0);
  const capCells = Math.max(1, Number(options.capCells) || 1);
  const target = Math.max(48, Math.min(capCells * 0.72, 520));
  const minimumUsefulVertices = Math.max(36, Math.min(target * 0.52, capCells * 0.42));
  const capPenalty = vertices >= capCells ? 0.82 : 1;
  const vertexCountScore = clamp01(saturationScore(vertices, target * 0.48) * capPenalty);
  const smallVertexPenalty = clamp01((minimumUsefulVertices - vertices) / minimumUsefulVertices);

  return {
    vertexCountScore: round(vertexCountScore),
    smallVertexPenalty: round(smallVertexPenalty),
    vertices,
    targetVertices: round(target, 1),
    minimumUsefulVertices: round(minimumUsefulVertices, 1),
    capPenalty: round(capPenalty),
  };
}

function tissueMetrics(finalSnapshot) {
  const architecture = finalSnapshot.architecture;
  const largestRatioScore = clamp01(architecture.largestSurfaceRatio / 0.55);
  const componentCoherence = clamp01(1 - Math.max(0, architecture.surfaceComponentCount - 1) / 12);
  const debrisCleanScore = clamp01(1 - architecture.debrisRatio);
  const connectedSurfaceScore = architecture.connectedSurfaceGate;
  const tissueAreaScore = saturationScore(architecture.largestSurfaceFaces, 90);
  const closedBandScore = bandScore(finalSnapshot.closedRatio, 0.35, 0.85);
  const overboundCleanScore = clamp01(1 - finalSnapshot.overboundRatio * 8);
  const faceDensityScore = bandScore(architecture.faceDensity, 0.45, 1.6);
  const rawTissueScore = clamp01(
    connectedSurfaceScore * 0.28
    + tissueAreaScore * 0.20
    + largestRatioScore * 0.18
    + componentCoherence * 0.16
    + debrisCleanScore * 0.08
    + closedBandScore * 0.05
    + overboundCleanScore * 0.03
    + faceDensityScore * 0.02,
  );
  const tissueGate = clamp01(
    connectedSurfaceScore * 0.46
    + componentCoherence * 0.24
    + largestRatioScore * 0.20
    + debrisCleanScore * 0.10,
  );
  const tissueScore = clamp01(rawTissueScore * (0.25 + tissueGate * 0.75));

  return {
    tissueScore: round(tissueScore),
    tissueGate: round(tissueGate),
    connectedSurfaceScore,
    tissueAreaScore: round(tissueAreaScore),
    largestRatioScore: round(largestRatioScore),
    componentCoherence: round(componentCoherence),
    debrisCleanScore: round(debrisCleanScore),
    closedBandScore: round(closedBandScore),
    overboundCleanScore: round(overboundCleanScore),
    faceDensityScore: round(faceDensityScore),
  };
}

function tissue2dMetrics(finalSnapshot, snapshots, tissue) {
  const architecture = finalSnapshot.architecture;
  const typeAreas = architecture.chunks.typeAreas || {};
  const typeTotal = Math.max(1, objectValueTotal(typeAreas));
  const sheetFaceRatio = clamp01(
    ((typeAreas.sheet || 0) + (typeAreas.fold || 0) + (typeAreas.rim || 0)) / typeTotal,
  );
  const junctionPenalty = objectValueRatio(typeAreas, 'junction');
  const stemPenalty = objectValueRatio(typeAreas, 'stem');
  const faceGrowth = snapshots.length > 1
    ? Math.max(...snapshots.map((snapshot) => snapshot.architecture.faceCount))
      - Math.min(...snapshots.map((snapshot) => snapshot.architecture.faceCount))
    : architecture.faceCount;
  const largestFlatSurfaceFaces = architecture.largestFlatSurfaceFaces || 0;
  const flatSurfaceFaceCount = architecture.flatSurfaceFaceCount || 0;
  const largestFlatFaceGrowth = snapshots.length > 1
    ? Math.max(...snapshots.map((snapshot) => snapshot.architecture.largestFlatSurfaceFaces || 0))
      - Math.min(...snapshots.map((snapshot) => snapshot.architecture.largestFlatSurfaceFaces || 0))
    : largestFlatSurfaceFaces;

  const surfaceAreaScore = saturationScore(largestFlatSurfaceFaces, 260);
  const totalSurfaceScore = saturationScore(flatSurfaceFaceCount, 360);
  const sheetExpansionScore = saturationScore(largestFlatFaceGrowth, 140);
  const faceGrowthScore = saturationScore(faceGrowth, 180);
  const manifoldBandScore = clamp01(
    bandScore(finalSnapshot.closedRatio, 0.28, 0.82) * 0.44
    + bandScore(finalSnapshot.openRatio, 0.18, 0.70) * 0.24
    + tissue.overboundCleanScore * 0.32,
  );
  const expectedBoundaryFloor = Math.max(
    0.015,
    Math.min(0.12, 1.8 / Math.sqrt(Math.max(1, largestFlatSurfaceFaces))),
  );
  const boundaryInteriorScore = clamp01(
    bandScore(architecture.largestFlatOpenToInteriorRatio || 0, expectedBoundaryFloor, 1.20) * 0.62
    + (1 - (architecture.largestFlatOverboundEdgeRatio || 0)) * 0.38,
  );
  const sheetQualityScore = clamp01(
    sheetFaceRatio * 0.52
    + architecture.chunks.chunkDiversityScore * 0.20
    + (1 - junctionPenalty) * 0.18
    + (1 - stemPenalty) * 0.10,
  );
  const coherenceScore = clamp01(
    architecture.connectedSurfaceGate * 0.34
    + architecture.largestSurfaceRatio * 0.28
    + tissue.componentCoherence * 0.22
    + tissue.debrisCleanScore * 0.16,
  );
  const densityScore = bandScore(architecture.faceDensity, 0.55, 1.85);
  const rootCoverageScore = clamp01(finalSnapshot.reachable / Math.max(1, finalSnapshot.vertices));
  const tissue2dScore = largestFlatSurfaceFaces;
  const tissue2dGate = clamp01(
    coherenceScore * 0.33
    + manifoldBandScore * 0.23
    + boundaryInteriorScore * 0.18
    + surfaceAreaScore * 0.16
    + rootCoverageScore * 0.10,
  );

  return {
    tissue2dScore: round(tissue2dScore),
    tissue2dGate: round(tissue2dGate),
    surfaceAreaScore: round(surfaceAreaScore),
    totalSurfaceScore: round(totalSurfaceScore),
    coherenceScore: round(coherenceScore),
    sheetQualityScore: round(sheetQualityScore),
    manifoldBandScore: round(manifoldBandScore),
    boundaryInteriorScore: round(boundaryInteriorScore),
    expectedBoundaryFloor: round(expectedBoundaryFloor),
    sheetExpansionScore: round(sheetExpansionScore),
    faceGrowthScore: round(faceGrowthScore),
    densityScore: round(densityScore),
    rootCoverageScore: round(rootCoverageScore),
    sheetFaceRatio: round(sheetFaceRatio),
    junctionPenalty: round(junctionPenalty),
    stemPenalty: round(stemPenalty),
    faceCount: architecture.faceCount,
    largestSurfaceFaces: architecture.largestSurfaceFaces,
    flatSurfaceFaceCount,
    largestFlatSurfaceFaces,
    flatOpenEdges: architecture.flatOpenEdges || 0,
    flatInteriorEdges: architecture.flatInteriorEdges || 0,
    flatOverboundEdges: architecture.flatOverboundEdges || 0,
    flatOpenToInteriorRatio: architecture.flatOpenToInteriorRatio || 0,
    flatBoundaryRatio: architecture.flatBoundaryRatio || 0,
    flatOverboundEdgeRatio: architecture.flatOverboundEdgeRatio || 0,
    largestFlatOpenEdges: architecture.largestFlatOpenEdges || 0,
    largestFlatInteriorEdges: architecture.largestFlatInteriorEdges || 0,
    largestFlatOverboundEdges: architecture.largestFlatOverboundEdges || 0,
    largestFlatOpenToInteriorRatio: architecture.largestFlatOpenToInteriorRatio || 0,
    largestFlatBoundaryRatio: architecture.largestFlatBoundaryRatio || 0,
    largestFlatOverboundEdgeRatio: architecture.largestFlatOverboundEdgeRatio || 0,
    largestFlatFaceGrowth,
  };
}

function beautyCriteriaMetrics(finalSnapshot, snapshots, tissue, vertexCount, attachment, color, context) {
  const architecture = finalSnapshot.architecture;
  const branching = architecture.branching;
  const typeAreas = architecture.chunks.typeAreas || {};
  const typeTotal = Math.max(1, objectValueTotal(typeAreas));
  const rimRatio = objectValueRatio(typeAreas, 'rim');
  const sheetRatio = objectValueRatio(typeAreas, 'sheet');
  const foldRatio = objectValueRatio(typeAreas, 'fold');
  const junctionRatio = objectValueRatio(typeAreas, 'junction');
  const tissuePatchRatio = clamp01(((typeAreas.sheet || 0) + (typeAreas.fold || 0) + (typeAreas.rim || 0)) / typeTotal);
  const rootReachRatio = finalSnapshot.reachable / Math.max(1, finalSnapshot.vertices);
  const componentCoherence = tissue.componentCoherence;
  const closedBandScore = tissue.closedBandScore;
  const overboundCleanScore = tissue.overboundCleanScore;
  const densityBand = bandScore(architecture.faceDensity, 0.52, 1.55);
  const shellLayerScore = bandScore(finalSnapshot.shellCount, 4, 16);
  const significantLayerScore = saturationScore(finalSnapshot.shellCount, 6);
  const controlledBranching = clamp01(
    1
    - branching.earlyBranchingPenalty * 0.65
    - branching.bigBranchPenalty * 0.35,
  );
  const surfaceGrowth = snapshots.length > 1
    ? saturationScore(
      Math.max(...snapshots.map((snapshot) => snapshot.architecture.faceCount))
      - Math.min(...snapshots.map((snapshot) => snapshot.architecture.faceCount)),
      90,
    )
    : saturationScore(architecture.faceCount, 90);

  const criteria = {
    singleConnectedBody: clamp01(
      rootReachRatio * 0.60
      + architecture.largestSurfaceRatio * 0.24
      + (1 - architecture.debrisRatio) * 0.16,
    ),
    radialBalance: clamp01(
      finalSnapshot.shellEntropy * 0.36
      + shellLayerScore * 0.24
      + controlledBranching * 0.25
      + bandScore(branching.rootFanout || 1, 1, 4) * 0.15,
    ),
    layeredWhorls: clamp01(
      finalSnapshot.shellEntropy * 0.34
      + significantLayerScore * 0.24
      + closedBandScore * 0.20
      + architecture.chunks.chunkDiversityScore * 0.22,
    ),
    controlledBranching,
    branchHierarchy: branching.branchHierarchyScore,
    smoothCurvature: clamp01(
      overboundCleanScore * 0.34
      + closedBandScore * 0.24
      + bandScore(finalSnapshot.avgOpen, 0.35, 4.2) * 0.18
      + densityBand * 0.14
      + (1 - junctionRatio) * 0.10,
    ),
    surfaceContinuity: clamp01(
      architecture.connectedSurfaceGate * 0.46
      + architecture.largestSurfaceRatio * 0.30
      + componentCoherence * 0.24,
    ),
    lowSelfIntersection: clamp01(
      overboundCleanScore * 0.56
      + (1 - junctionRatio) * 0.30
      + clamp01(1 - finalSnapshot.overboundRatio * 12) * 0.14,
    ),
    goodVertexDensity: clamp01(vertexCount.vertexCountScore * (1 - vertexCount.smallVertexPenalty)),
    compactCoreOpenPerimeter: clamp01(
      branching.trunkScore * 0.32
      + saturationScore(finalSnapshot.maxDistance, 8) * 0.24
      + rimRatio * 0.18
      + densityBand * 0.16
      + surfaceGrowth * 0.10,
    ),
    alternatingGrowthDirections: clamp01(
      finalSnapshot.signatureEntropy * 0.34
      + finalSnapshot.shellEntropy * 0.22
      + architecture.chunks.chunkDiversityScore * 0.28
      + controlledBranching * 0.16,
    ),
    petalLikeAspectRatio: clamp01(
      tissuePatchRatio * 0.30
      + sheetRatio * 0.20
      + foldRatio * 0.18
      + densityBand * 0.17
      + bandScore(architecture.dominantChunkRatio || architecture.chunks.dominantChunkRatio, 0.18, 0.68) * 0.15,
    ),
    tipFormation: clamp01(
      branching.terminalTipScore * 0.52
      + rimRatio * 0.28
      + saturationScore(finalSnapshot.maxDistance, 8) * 0.20,
    ),
    attachmentCoherence: attachment.topologyAttachment,
    symmetryWithVariation: clamp01(
      bandScore(finalSnapshot.signatureEntropy, 0.42, 0.88) * 0.30
      + bandScore(finalSnapshot.shellEntropy, 0.40, 0.92) * 0.24
      + controlledBranching * 0.22
      + architecture.chunks.chunkDiversityScore * 0.24,
    ),
    branchToSurfaceRatio: clamp01(
      densityBand * 0.44
      + tissue.tissueAreaScore * 0.28
      + branching.trunkScore * 0.18
      + (1 - branching.bigBranchPenalty) * 0.10,
    ),
    surfaceComponentCount: componentCoherence,
    silhouetteRichness: clamp01(
      architecture.chunks.chunkDiversityScore * 0.34
      + architecture.chunks.typeEntropy * 0.24
      + rimRatio * 0.22
      + shellLayerScore * 0.20,
    ),
    colorRegionCoherence: clamp01(
      attachment.sameRoleCoherence * 0.42
      + bandScore(color.hueEntropy, 0.22, 0.88) * 0.22
      + color.saturationMean * 0.18
      + context.internalChemicalDiversity * 0.18,
    ),
    growthGradient: clamp01(
      saturationScore(attachment.shellSpread, 0.18) * 0.34
      + finalSnapshot.shellEntropy * 0.24
      + surfaceGrowth * 0.22
      + context.internalChemicalDiversity * 0.20,
    ),
  };

  const weights = {
    singleConnectedBody: 1.20,
    surfaceContinuity: 1.15,
    lowSelfIntersection: 1.10,
    controlledBranching: 1.05,
    branchHierarchy: 0.95,
    layeredWhorls: 0.92,
    radialBalance: 0.90,
    goodVertexDensity: 0.90,
    attachmentCoherence: 0.88,
    surfaceComponentCount: 0.88,
    compactCoreOpenPerimeter: 0.84,
    branchToSurfaceRatio: 0.82,
    tipFormation: 0.76,
    petalLikeAspectRatio: 0.74,
    smoothCurvature: 0.72,
    alternatingGrowthDirections: 0.68,
    symmetryWithVariation: 0.66,
    silhouetteRichness: 0.62,
    growthGradient: 0.55,
    colorRegionCoherence: 0.50,
  };
  const weightedTotal = Object.entries(weights)
    .reduce((sum, [key, weight]) => sum + (criteria[key] || 0) * weight, 0);
  const weightTotal = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
  const beautyCriteriaScore = clamp01(weightedTotal / Math.max(1, weightTotal));

  return {
    beautyCriteriaScore: round(beautyCriteriaScore),
    criteria: Object.fromEntries(
      Object.entries(criteria).map(([key, value]) => [key, round(value)]),
    ),
    proxies: {
      rimRatio: round(rimRatio),
      sheetRatio: round(sheetRatio),
      foldRatio: round(foldRatio),
      junctionRatio: round(junctionRatio),
      tissuePatchRatio: round(tissuePatchRatio),
      surfaceGrowth: round(surfaceGrowth),
      densityBand: round(densityBand),
      shellLayerScore: round(shellLayerScore),
    },
  };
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

function faceComponentEdgeIncidence(surface, faceIds) {
  const facesById = new Map(surface.faces.map((face) => [face.id, face]));
  const pairCounts = new Map();
  for (const faceId of faceIds) {
    const face = facesById.get(faceId);
    if (!face) continue;
    for (const key of face.pairs) inc(pairCounts, key);
  }

  let open = 0;
  let interior = 0;
  let overbound = 0;
  for (const count of pairCounts.values()) {
    if (count === 1) open++;
    else if (count === 2) interior++;
    else if (count > 2) overbound++;
  }

  const manifoldEdges = open + interior;
  return {
    open,
    interior,
    overbound,
    openToInteriorRatio: round(open / Math.max(1, interior)),
    boundaryRatio: round(open / Math.max(1, manifoldEdges)),
    overboundEdgeRatio: round(overbound / Math.max(1, pairCounts.size)),
  };
}

function flatSurfaceMetrics(surface) {
  const flatTypes = new Set(['sheet', 'fold', 'rim', 'edge']);
  const flatFaces = surface.faces.filter((face) => flatTypes.has(face.type));
  if (flatFaces.length === 0) {
    return {
      flatSurfaceFaceCount: 0,
      largestFlatSurfaceFaces: 0,
      flatSurfaceComponentCount: 0,
      largestFlatSurfaceRatio: 0,
      flatOpenEdges: 0,
      flatInteriorEdges: 0,
      flatOverboundEdges: 0,
      flatOpenToInteriorRatio: 0,
      flatBoundaryRatio: 0,
      flatOverboundEdgeRatio: 0,
      largestFlatOpenEdges: 0,
      largestFlatInteriorEdges: 0,
      largestFlatOverboundEdges: 0,
      largestFlatOpenToInteriorRatio: 0,
      largestFlatBoundaryRatio: 0,
      largestFlatOverboundEdgeRatio: 0,
    };
  }

  const components = connectedComponents(flatFaces.map((face) => face.id), surface.adjacency);
  const sortedComponents = components.sort((a, b) => b.length - a.length);
  const sizes = sortedComponents.map((component) => component.length);
  const largest = sizes[0] || 0;
  const wholeFlatEdgeIncidence = faceComponentEdgeIncidence(surface, flatFaces.map((face) => face.id));
  const largestEdgeIncidence = faceComponentEdgeIncidence(surface, sortedComponents[0] || []);
  return {
    flatSurfaceFaceCount: flatFaces.length,
    largestFlatSurfaceFaces: largest,
    flatSurfaceComponentCount: sizes.length,
    largestFlatSurfaceRatio: round(largest / Math.max(1, flatFaces.length)),
    flatOpenEdges: wholeFlatEdgeIncidence.open,
    flatInteriorEdges: wholeFlatEdgeIncidence.interior,
    flatOverboundEdges: wholeFlatEdgeIncidence.overbound,
    flatOpenToInteriorRatio: wholeFlatEdgeIncidence.openToInteriorRatio,
    flatBoundaryRatio: wholeFlatEdgeIncidence.boundaryRatio,
    flatOverboundEdgeRatio: wholeFlatEdgeIncidence.overboundEdgeRatio,
    largestFlatOpenEdges: largestEdgeIncidence.open,
    largestFlatInteriorEdges: largestEdgeIncidence.interior,
    largestFlatOverboundEdges: largestEdgeIncidence.overbound,
    largestFlatOpenToInteriorRatio: largestEdgeIncidence.openToInteriorRatio,
    largestFlatBoundaryRatio: largestEdgeIncidence.boundaryRatio,
    largestFlatOverboundEdgeRatio: largestEdgeIncidence.overboundEdgeRatio,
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

function branchingMetrics(graph, distances, snapshot = null) {
  const adjacency = snapshot?.adjacency || buildAdjacency(graph);
  const vertices = snapshot?.vertexIds || graph.getAllVertices();
  const outwardCounts = new Map();
  const childrenByVertex = new Map();
  let rootFanout = 0;
  let earlyVertices = 0;
  let earlyBranchVertices = 0;
  let earlyChildrenTotal = 0;
  let earlyMaxChildren = 0;
  let terminalVertices = 0;
  const siblingHierarchyScores = [];

  for (const vertex of vertices) {
    const distance = distances.get(vertex);
    if (!Number.isFinite(distance) || distance < 0) continue;
    const outward = [...(adjacency.get(vertex) || [])]
      .filter((neighbor) => distances.get(neighbor) === distance + 1);
    childrenByVertex.set(vertex, outward);
    outwardCounts.set(vertex, outward.length);
    if (outward.length === 0) terminalVertices++;

    if (distance === 0) rootFanout = outward.length;
    if (distance <= 3) {
      earlyVertices++;
      earlyChildrenTotal += outward.length;
      earlyMaxChildren = Math.max(earlyMaxChildren, outward.length);
      if (outward.length > 1) earlyBranchVertices++;
    }
  }

  const subtreeMemo = new Map();
  const subtreeSize = (vertex) => {
    if (subtreeMemo.has(vertex)) return subtreeMemo.get(vertex);
    let size = 1;
    for (const child of childrenByVertex.get(vertex) || []) {
      size += subtreeSize(child);
    }
    subtreeMemo.set(vertex, size);
    return size;
  };

  const reachableCount = [...distances.values()].filter((distance) => distance >= 0).length;
  const bigBranchThreshold = Math.max(24, Math.ceil(reachableCount * 0.12));
  const bigBranchRoots = [];
  let competingBigBranchCount = 0;

  for (const vertex of vertices) {
    const distance = distances.get(vertex);
    if (!Number.isFinite(distance) || distance < 0 || distance > 3) continue;
    const bigChildren = (childrenByVertex.get(vertex) || [])
      .map((child) => ({ vertex: child, size: subtreeSize(child) }))
      .filter((branch) => branch.size >= bigBranchThreshold)
      .sort((a, b) => b.size - a.size);
    const childSizes = (childrenByVertex.get(vertex) || [])
      .map((child) => subtreeSize(child))
      .sort((a, b) => b - a);
    if (childSizes.length >= 2) {
      const largest = Math.max(1, childSizes[0]);
      const second = childSizes[1];
      const dominance = clamp01((largest - second) / largest);
      const fanoutGate = clamp01(1 - Math.max(0, childSizes.length - 3) / 5);
      siblingHierarchyScores.push(clamp01(0.35 + dominance * 0.50 + fanoutGate * 0.15));
    }
    if (bigChildren.length <= 1) continue;
    competingBigBranchCount += bigChildren.length - 1;
    bigBranchRoots.push({
      vertex,
      distance,
      branches: bigChildren.slice(0, 6),
    });
  }

  const bigBranchPenalty = clamp01(competingBigBranchCount / 2.5);
  const earlyBranchRatio = earlyVertices ? earlyBranchVertices / earlyVertices : 0;
  const earlyAvgChildren = earlyVertices ? earlyChildrenTotal / earlyVertices : 0;
  const rootFanoutPenalty = clamp01(Math.max(0, rootFanout - 1) / 5);
  const earlyBranchRatioPenalty = clamp01(earlyBranchRatio / 0.35);
  const earlyAvgChildrenPenalty = clamp01(Math.max(0, earlyAvgChildren - 1.15) / 2);
  const earlyMaxChildrenPenalty = clamp01(Math.max(0, earlyMaxChildren - 3) / 6);
  const earlyBranchingPenalty = clamp01(
    rootFanoutPenalty * 0.42
    + earlyBranchRatioPenalty * 0.31
    + earlyAvgChildrenPenalty * 0.17
    + earlyMaxChildrenPenalty * 0.10,
  );
  const rootedDepth = Math.max(0, ...[...distances.values()].filter((distance) => distance >= 0));
  const trunkScore = clamp01((1 - earlyBranchingPenalty) * saturationScore(rootedDepth, 7));
  const terminalRatio = vertices.length ? terminalVertices / vertices.length : 0;
  const terminalTipScore = clamp01(bandScore(terminalRatio, 0.05, 0.32) * saturationScore(rootedDepth, 6));
  const branchHierarchyScore = siblingHierarchyScores.length
    ? clamp01(mean(siblingHierarchyScores) * (1 - bigBranchPenalty * 0.45))
    : clamp01(0.58 + trunkScore * 0.42);

  return {
    earlyBranchingPenalty: round(earlyBranchingPenalty),
    trunkScore: round(trunkScore),
    terminalRatio: round(terminalRatio),
    terminalTipScore: round(terminalTipScore),
    branchHierarchyScore: round(branchHierarchyScore),
    rootFanout,
    earlyBranchRatio: round(earlyBranchRatio),
    earlyAvgChildren: round(earlyAvgChildren),
    earlyMaxChildren,
    bigBranchThreshold,
    competingBigBranchCount,
    bigBranchPenalty: round(bigBranchPenalty),
    bigBranchRoots: bigBranchRoots.slice(0, 8),
  };
}

function graphRegularityMetrics(graph, distances, snapshot = null) {
  const adjacency = snapshot?.adjacency || buildAdjacency(graph);
  const vertices = snapshot?.vertexIds || graph.getAllVertices();
  const shells = new Map();
  const transitionPairs = new Map();

  for (const vertex of vertices) {
    const distance = distances.get(vertex);
    if (!Number.isFinite(distance) || distance < 0) continue;
    if (!shells.has(distance)) shells.set(distance, {
      vertices: [],
      degrees: [],
      outwardCounts: [],
      signatures: new Map(),
    });
    const neighbors = adjacency.get(vertex) || new Set();
    const outward = [...neighbors].filter((neighbor) => distances.get(neighbor) === distance + 1).length;
    const topology = snapshot?.topologies?.get(vertex) || vertexTopology(graph, distances, vertex);
    const shell = shells.get(distance);
    shell.vertices.push(vertex);
    shell.degrees.push(neighbors.size);
    shell.outwardCounts.push(outward);
    inc(shell.signatures, signatureFor(topology));
  }

  for (const edge of graph.edges) {
    const verticesInEdge = edgeArray(edge);
    for (let i = 0; i < verticesInEdge.length; i++) {
      for (let j = i + 1; j < verticesInEdge.length; j++) {
        const a = distances.get(verticesInEdge[i]);
        const b = distances.get(verticesInEdge[j]);
        if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0 || Math.abs(a - b) !== 1) continue;
        inc(transitionPairs, Math.min(a, b));
      }
    }
  }

  const shellIds = [...shells.keys()].sort((a, b) => a - b);
  if (shellIds.length < 3) {
    return {
      regularStructureScore: 0,
      degreeShellSmoothness: 0,
      branchShellSmoothness: 0,
      ringSizeSmoothness: 0,
      signatureCoherence: 0,
      shellCount: shellIds.length,
      avgShellDegreeNoise: 0,
      avgShellBranchNoise: 0,
      degreeDeltaRoughness: 0,
      ringDeltaRoughness: 0,
    };
  }

  const degreeMeans = shellIds.map((id) => mean(shells.get(id).degrees));
  const branchMeans = shellIds.map((id) => mean(shells.get(id).outwardCounts));
  const ringSizes = shellIds.slice(0, -1).map((id) => transitionPairs.get(id) || 0);
  const degreeDeltas = degreeMeans.slice(1).map((value, index) => value - degreeMeans[index]);
  const branchDeltas = branchMeans.slice(1).map((value, index) => value - branchMeans[index]);
  const ringDeltas = ringSizes.slice(1).map((value, index) => Math.log1p(value) - Math.log1p(ringSizes[index]));
  const shellDegreeNoise = mean(shellIds.map((id) => stdev(shells.get(id).degrees)));
  const shellBranchNoise = mean(shellIds.map((id) => stdev(shells.get(id).outwardCounts)));
  const signatureCoherence = mean(shellIds.map((id) => {
    const shell = shells.get(id);
    const dominant = Math.max(0, ...shell.signatures.values());
    return dominant / Math.max(1, shell.vertices.length);
  }));
  const degreeDeltaRoughness = stdev(degreeDeltas);
  const branchDeltaRoughness = stdev(branchDeltas);
  const ringDeltaRoughness = stdev(ringDeltas);
  const degreeShellSmoothness = clamp01(1 - (shellDegreeNoise * 0.25 + degreeDeltaRoughness * 0.42));
  const branchShellSmoothness = clamp01(1 - (shellBranchNoise * 0.32 + branchDeltaRoughness * 0.52));
  const ringSizeSmoothness = clamp01(1 - ringDeltaRoughness * 1.20);
  const regularStructureScore = clamp01(
    degreeShellSmoothness * 0.30
    + branchShellSmoothness * 0.25
    + ringSizeSmoothness * 0.25
    + signatureCoherence * 0.20,
  );

  return {
    regularStructureScore: round(regularStructureScore),
    degreeShellSmoothness: round(degreeShellSmoothness),
    branchShellSmoothness: round(branchShellSmoothness),
    ringSizeSmoothness: round(ringSizeSmoothness),
    signatureCoherence: round(signatureCoherence),
    shellCount: shellIds.length,
    avgShellDegreeNoise: round(shellDegreeNoise),
    avgShellBranchNoise: round(shellBranchNoise),
    degreeDeltaRoughness: round(degreeDeltaRoughness),
    ringDeltaRoughness: round(ringDeltaRoughness),
  };
}

function shellProfile(snapshot, bucketCount = null) {
  const shellIds = [...(snapshot.shells?.keys() || [])]
    .filter((distance) => Number.isFinite(distance) && distance >= 0)
    .sort((a, b) => a - b);
  if (!bucketCount) return shellIds.map((distance) => snapshot.shells.get(distance) || 0);

  const buckets = Array(bucketCount).fill(0);
  const maxDistance = Math.max(1, snapshot.maxDistance || 0);
  for (const distance of shellIds) {
    const index = Math.min(bucketCount - 1, Math.floor(distance / maxDistance * bucketCount));
    buckets[index] += snapshot.shells.get(distance) || 0;
  }
  const total = Math.max(1, buckets.reduce((sum, value) => sum + value, 0));
  return buckets.map((value) => value / total);
}

function bandArchitectureMetrics(finalSnapshot, options) {
  const sizes = shellProfile(finalSnapshot);
  const usable = sizes.slice(1).filter((value) => value > 0);
  const logs = usable.map((value) => Math.log1p(value));
  const deltas = logs.slice(1).map((value, index) => value - logs[index]);
  const secondDeltas = deltas.slice(1).map((value, index) => value - deltas[index]);
  const actualChangeRate = Math.abs(mean(deltas));
  const signedRate = mean(deltas);
  const actualDirection = clamp01(0.5 + signedRate / Math.max(0.08, actualChangeRate * 4)) * 2 - 1;
  const profileRoughness = mean(secondDeltas.map(Math.abs));
  const targetCount = Math.max(3, Math.min(24, Math.round(Number(options.bandCountTarget) || 10)));
  const targetDirection = Math.max(-1, Math.min(1, Number(options.bandSizeDirection) || 0));
  const targetChangeRate = Math.max(0, Math.min(0.8, Number(options.bandSizeChangeRate) || 0));
  const bandCountScore = targetScore(usable.length, targetCount, Math.max(3, targetCount * 0.55));
  const sizeDirectionScore = targetScore(actualDirection, targetDirection, 0.85);
  const sizeChangeRateScore = targetScore(actualChangeRate, targetChangeRate, Math.max(0.10, targetChangeRate * 0.85));
  const profileSmoothness = clamp01(1 - profileRoughness / 0.42);
  const withinBandCoherence = clamp01(
    finalSnapshot.architecture.regularity.degreeShellSmoothness * 0.52
    + finalSnapshot.architecture.regularity.signatureCoherence * 0.48,
  );
  const bandScore = clamp01(
    bandCountScore * 0.16
    + sizeDirectionScore * 0.21
    + sizeChangeRateScore * 0.18
    + profileSmoothness * 0.27
    + withinBandCoherence * 0.18,
  );

  return {
    bandScore: round(bandScore),
    actualBandCount: usable.length,
    targetBandCount: targetCount,
    bandCountScore: round(bandCountScore),
    actualSizeDirection: round(actualDirection),
    targetSizeDirection: round(targetDirection),
    sizeDirectionScore: round(sizeDirectionScore),
    actualSizeChangeRate: round(actualChangeRate),
    targetSizeChangeRate: round(targetChangeRate),
    sizeChangeRateScore: round(sizeChangeRateScore),
    profileRoughness: round(profileRoughness),
    profileSmoothness: round(profileSmoothness),
    withinBandCoherence: round(withinBandCoherence),
    shellSizes: usable,
  };
}

function lobeOrganizationMetrics(finalSnapshot, bodyPlan, options) {
  const vertices = finalSnapshot.vertexIds || [];
  const adjacency = finalSnapshot.adjacency || new Map();
  const distances = finalSnapshot.distances || new Map();
  const maxDistance = Math.max(1, finalSnapshot.maxDistance || 0);
  const tips = [];
  const branchesByShell = new Map();

  for (const vertex of vertices) {
    const distance = distances.get(vertex);
    if (!Number.isFinite(distance) || distance < 0) continue;
    const neighbors = [...(adjacency.get(vertex) || [])];
    const outward = neighbors.filter((neighbor) => distances.get(neighbor) === distance + 1).length;
    if (outward === 0 && distance >= maxDistance * 0.55) tips.push(vertex);
    if (outward > 1) inc(branchesByShell, distance, outward - 1);
  }

  const tipAdjacency = new Map(tips.map((tip) => [tip, new Set()]));
  const tipSet = new Set(tips);
  const tipsByNeighbor = new Map();
  for (const tip of tips) {
    for (const neighbor of adjacency.get(tip) || []) {
      if (tipSet.has(neighbor)) tipAdjacency.get(tip)?.add(neighbor);
      if (!tipsByNeighbor.has(neighbor)) tipsByNeighbor.set(neighbor, []);
      tipsByNeighbor.get(neighbor).push(tip);
    }
  }
  for (const nearbyTips of tipsByNeighbor.values()) {
    for (let i = 0; i < nearbyTips.length; i++) {
      for (let j = i + 1; j < nearbyTips.length; j++) {
        tipAdjacency.get(nearbyTips[i])?.add(nearbyTips[j]);
        tipAdjacency.get(nearbyTips[j])?.add(nearbyTips[i]);
      }
    }
  }

  const lobes = connectedComponents(tips, tipAdjacency);
  const lobeAreas = lobes.map((lobe) => {
    const region = new Set(lobe);
    for (const tip of lobe) {
      for (const neighbor of adjacency.get(tip) || []) {
        if ((distances.get(neighbor) || 0) >= maxDistance * 0.42) region.add(neighbor);
      }
    }
    return region.size;
  });
  const lobeDepths = lobes.map((lobe) => mean(lobe.map((tip) => distances.get(tip) || 0)));
  const balanceScore = lobeAreas.length > 1
    ? clamp01(1 - stdev(lobeAreas) / Math.max(1, mean(lobeAreas)))
    : 0.35;
  const depthBalanceScore = lobeDepths.length > 1
    ? clamp01(1 - stdev(lobeDepths) / Math.max(1, mean(lobeDepths)))
    : 0.35;
  const targetLobes = Math.max(1, Math.min(12, Math.round(Number(options.lobeCountTarget) || 5)));
  const lobeCountScore = targetScore(lobes.length, targetLobes, Math.max(2, targetLobes * 0.65));
  const branchCounts = [...branchesByShell.entries()].sort((a, b) => a[0] - b[0]);
  const branchTotal = branchCounts.reduce((sum, [, count]) => sum + count, 0);
  let strongestAdjacent = 0;
  for (let index = 0; index < branchCounts.length; index++) {
    const [shell, count] = branchCounts[index];
    const next = branchCounts[index + 1];
    strongestAdjacent = Math.max(strongestAdjacent, count + (next?.[0] === shell + 1 ? next[1] : 0));
  }
  const branchLocalization = branchTotal
    ? clamp01(strongestAdjacent / branchTotal) * saturationScore(branchTotal, 4)
    : 0;
  const thinTissueScore = clamp01(1 - bodyPlan.thinBranchPenalty);
  const lobeScore = clamp01(
    lobeCountScore * 0.28
    + balanceScore * 0.20
    + depthBalanceScore * 0.14
    + branchLocalization * 0.22
    + bodyPlan.neckQuality * 0.08
    + thinTissueScore * 0.08,
  );

  return {
    lobeScore: round(lobeScore),
    lobeCount: lobes.length,
    targetLobeCount: targetLobes,
    lobeCountScore: round(lobeCountScore),
    lobeAreaBalance: round(balanceScore),
    lobeDepthBalance: round(depthBalanceScore),
    branchLocalization: round(branchLocalization),
    branchEvents: branchTotal,
    thinTissueScore: round(thinTissueScore),
    lobeAreas,
  };
}

function developmentalOrderMetrics(snapshots) {
  if (snapshots.length < 2) {
    return { developmentScore: 0, growthSteadiness: 0, frontLocalization: 0, profileStability: 0 };
  }
  const increments = [];
  const frontScores = [];
  const profileChanges = [];
  for (let index = 1; index < snapshots.length; index++) {
    const previous = snapshots[index - 1];
    const current = snapshots[index];
    increments.push(Math.max(0, current.architecture.faceCount - previous.architecture.faceCount));
    const previousIds = new Set(previous.vertexIds || []);
    const newVertices = (current.vertexIds || []).filter((vertex) => !previousIds.has(vertex));
    const counts = Array(8).fill(0);
    for (const vertex of newVertices) {
      const distance = current.distances?.get(vertex);
      if (!Number.isFinite(distance) || distance < 0) continue;
      const band = Math.min(7, Math.floor(distance / Math.max(1, current.maxDistance) * 8));
      counts[band]++;
    }
    const total = counts.reduce((sum, value) => sum + value, 0);
    let strongestAdjacent = 0;
    for (let band = 0; band < counts.length; band++) {
      strongestAdjacent = Math.max(strongestAdjacent, counts[band] + (counts[band + 1] || 0));
    }
    frontScores.push(total ? strongestAdjacent / total : 0);
    const beforeProfile = shellProfile(previous, 8);
    const afterProfile = shellProfile(current, 8);
    profileChanges.push(mean(afterProfile.map((value, band) => Math.abs(value - beforeProfile[band]))));
  }
  const growthSteadiness = increments.some((value) => value > 0)
    ? clamp01(1 - stdev(increments) / Math.max(1, mean(increments)))
    : 0;
  const frontLocalization = mean(frontScores);
  const profileStability = clamp01(1 - mean(profileChanges) / 0.12);
  const developmentScore = clamp01(
    frontLocalization * 0.45
    + growthSteadiness * 0.30
    + profileStability * 0.25,
  );
  return {
    developmentScore: round(developmentScore),
    growthSteadiness: round(growthSteadiness),
    frontLocalization: round(frontLocalization),
    profileStability: round(profileStability),
    faceGrowthIncrements: increments,
  };
}

function bandColorMetrics(flower, finalSnapshot, options) {
  const byShell = new Map();
  for (const cell of flower.cells) {
    const distance = finalSnapshot.distances?.get(cell.id);
    if (!Number.isFinite(distance) || distance < 0) continue;
    const rgb = cell.getColor().metabolic || [0, 0, 0];
    if (!byShell.has(distance)) byShell.set(distance, []);
    byShell.get(distance).push(rgb);
  }
  const shellIds = [...byShell.keys()].sort((a, b) => a - b);
  const centers = shellIds.map((shell) => Array.from(
    { length: 3 },
    (_, channel) => mean(byShell.get(shell).map((rgb) => rgb[channel] || 0)),
  ));
  const withinSpread = mean(shellIds.map((shell, index) => mean(
    byShell.get(shell).map((rgb) => vectorDistance(rgb, centers[index])),
  )));
  const steps = centers.slice(1).map((center, index) => vectorDistance(center, centers[index]));
  const gradientStrength = centers.length > 1 ? vectorDistance(centers[0], centers[centers.length - 1]) : 0;
  const targetGradient = Math.max(0, Math.min(1, Number(options.colorGradientTarget) || 0));
  const gradientAmountScore = targetScore(gradientStrength, targetGradient, Math.max(0.18, targetGradient * 0.8));
  const gradientSmoothness = steps.length > 1
    ? clamp01(1 - stdev(steps) / Math.max(0.04, mean(steps) * 1.8))
    : 0;
  const bandCoherence = clamp01(1 - withinSpread / 0.30);
  const colorGradientScore = clamp01(
    gradientAmountScore * 0.38
    + gradientSmoothness * 0.34
    + bandCoherence * 0.28,
  );
  return {
    colorGradientScore: round(colorGradientScore),
    gradientStrength: round(gradientStrength),
    targetGradient: round(targetGradient),
    gradientAmountScore: round(gradientAmountScore),
    gradientSmoothness: round(gradientSmoothness),
    bandCoherence: round(bandCoherence),
    withinBandColorSpread: round(withinSpread),
  };
}

function surfaceArchitectureMetrics(graph, snapshot) {
  const surface = buildDualSurface(graph, snapshot.distances);
  const faceCount = surface.faces.length;
  const components = surfaceComponents(surface.faces, surface.adjacency);
  const flatSurface = flatSurfaceMetrics(surface);
  const chunks = chunkMetrics(surface);
  const branching = branchingMetrics(graph, snapshot.distances, snapshot);
  const regularity = graphRegularityMetrics(graph, snapshot.distances, snapshot);

  if (faceCount === 0) {
    return {
      connectedSurfaceScore: 0,
      connectedSurfaceGate: 0,
      faceCount: 0,
      largestSurfaceFaces: 0,
      largestSurfaceRatio: 0,
      flatSurfaceFaceCount: 0,
      largestFlatSurfaceFaces: 0,
      flatSurfaceComponentCount: 0,
      largestFlatSurfaceRatio: 0,
      surfaceComponentCount: 0,
      debrisRatio: 1,
      faceDensity: 0,
      chunks,
      branching,
      regularity,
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
    ...flatSurface,
    surfaceComponentCount: components.sizes.length,
    debrisRatio: round(debrisRatio),
    faceDensity: round(faceDensity),
    chunks,
    branching,
    regularity,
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
  const earlyBranchGate = clamp01(1 - architecture.branching.earlyBranchingPenalty * 0.92);
  const bigBranchPenalty = architecture.branching.bigBranchPenalty || 0;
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
      bigBranchPenalty: round(bigBranchPenalty),
      competingBigBranchCount: architecture.branching.competingBigBranchCount || 0,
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

function serializeContextChemical(chemical, amount) {
  return {
    molecule: chemical.serialize(),
    amount,
  };
}

function cloneContextSource(contextSource) {
  return (Array.isArray(contextSource) ? contextSource : [])
    .map((item) => ({
      molecule: JSON.parse(JSON.stringify(item.molecule)),
      amount: Math.max(1, Number(item.amount) || 1),
    }))
    .filter((item) => item.molecule);
}

function instantiateContextSource(contextSource) {
  return cloneContextSource(contextSource).map((item) => ({
    chemical: Chemical.fromSerialized(item.molecule),
    amount: item.amount,
  }));
}

function generateContextSource(options) {
  const minCount = Math.max(1, Math.round(options.contextMinCount));
  const maxCount = Math.max(minCount, Math.round(options.contextMaxCount));
  const count = minCount + Math.floor(Math.random() * (maxCount - minCount + 1));
  return Array.from({ length: count }, (_, index) => {
    const chemical = new Chemical(`evo_env_${index}`);
    chemical.generateRandom(2 + Math.floor(Math.random() * 8), {
      seed: Math.floor(Math.random() * 0x100000000),
    });
    const amount = options.defaultContextAmount || 2000;
    return serializeContextChemical(chemical, amount * (0.72 + Math.random() * 0.56));
  });
}

function randomContextItem(index, options) {
  const chemical = new Chemical(`evo_mut_${index}_${Math.floor(Math.random() * 1e9)}`);
  chemical.generateRandom(2 + Math.floor(Math.random() * 8), {
    seed: Math.floor(Math.random() * 0x100000000),
  });
  return serializeContextChemical(chemical, (options.defaultContextAmount || 2000) * (0.65 + Math.random() * 0.75));
}

function mutateContextSource(parentSource, options) {
  const mutationRate = clamp01(Number(options.contextMutationRate));
  const amountJitter = clamp01(Number(options.contextAmountJitter));
  const minCount = Math.max(1, Math.round(options.contextMinCount));
  const maxCount = Math.max(minCount, Math.round(options.contextMaxCount));
  let next = cloneContextSource(parentSource);
  if (!next.length) next = generateContextSource(options);

  next = next
    .map((item) => {
      if (Math.random() < mutationRate * 0.22 && next.length > minCount) return null;
      if (Math.random() < mutationRate * 0.35) return randomContextItem(next.length, options);
      const jitter = 1 + (Math.random() * 2 - 1) * amountJitter;
      return {
        molecule: item.molecule,
        amount: Math.max(1, item.amount * jitter),
      };
    })
    .filter(Boolean);

  if (Math.random() < mutationRate || next.length < minCount) {
    next.push(randomContextItem(next.length, options));
  }
  while (next.length < minCount) next.push(randomContextItem(next.length, options));
  while (next.length > maxCount) next.splice(Math.floor(Math.random() * next.length), 1);
  return next;
}

const FAST_RELAXATION = {
  substeps: 1,
  iterations: 6,
  finalEdgeIterations: 7,
  growthPatchPreRelaxSteps: 2,
  growthPatchSettleTicks: 6,
  collisionThickness: 0,
  maxCollisionVertices: 0,
  maxVertexFaceTests: 0,
  maxEdgeEdgeTests: 0,
  maxIntersectionRepairTests: 0,
  maxFinalIntersectionCleanupTests: 0,
  finalIntersectionCleanupPasses: 0,
  gravityStrength: 0,
  gravityPositionBias: 0,
};

function copyGraph(graph) {
  return {
    nodes: (graph.nodes || []).map((node) => ({ ...node })),
    links: (graph.links || []).map((link) => ({ ...link })),
    indices: [...(graph.indices || [])],
  };
}

function developmentalGraph(flower) {
  const graph = flower.getGraphData();
  for (const node of graph.nodes || []) {
    const cell = flower.cellsById.get(node.id);
    if (!cell) continue;
    const cellAge = Math.max(0, Number(cell.metrics?.age) || 0);
    node.birthAge = Math.max(0, flower.age - cellAge);
    node.cellAge = cellAge;
    node.generation = Math.max(0, Number(cell.generation) || 0);
  }
  return graph;
}

function maturityMilestones(targetVertices) {
  return [...new Set([128, 256, 512, targetVertices]
    .map((value) => Math.max(4, Math.round(value)))
    .filter((value) => value <= targetVertices))]
    .sort((left, right) => left - right);
}

function solvedGraph(prepared, physics) {
  return {
    nodes: physics.nodes.map((node) => ({ ...node })),
    links: prepared.links.map((link) => ({ ...link })),
    indices: [...prepared.indices],
  };
}

function relaxationTicks(index, count, full) {
  const fast = [3, 3, 5, 10];
  const verified = [4, 4, 6, 12];
  const profile = full ? verified : fast;
  const profileIndex = count <= 1 ? profile.length - 1 : Math.round(index * (profile.length - 1) / (count - 1));
  return profile[profileIndex];
}

function relaxGrowthSnapshots(rawSnapshots, full = false) {
  const physics = new PhysicsXPBD(full ? {} : FAST_RELAXATION);
  const relaxed = [];
  let previous = null;
  for (let index = 0; index < rawSnapshots.length; index++) {
    const snapshot = rawSnapshots[index];
    const prepared = prepareTopologyHandoff(snapshot.graph, previous).graph;
    physics.init(prepared.nodes, prepared.links, prepared.indices);
    physics.tick(relaxationTicks(index, rawSnapshots.length, full));
    previous = solvedGraph(prepared, physics);
    relaxed.push({ age: snapshot.age, milestone: snapshot.milestone, graph: copyGraph(previous) });
  }
  return relaxed;
}

function topologyObjectiveFromOptions(options) {
  return createTopologyEvolutionObjective({
    segmentation: {
      minimumRegionFaces: options.minimumPartFaces,
      minimumPartFaceRatio: options.minimumPartPercent / 100,
      minimumPartAreaRatio: options.minimumPartAreaPercent / 100,
      maximumPartFaceRatio: options.maximumPartPercent / 100,
      maximumPartAreaRatio: options.maximumPartPercent / 100,
      minimumFacesPerBoundaryEdge: options.minimumFacesPerBoundaryEdge,
      minimumRootFaceRatio: options.minimumPartPercent / 100,
      minimumTipFaces: options.minimumTipFaces,
      minimumTipFaceRatio: options.minimumTipPercent / 100,
      minimumTipAreaRatio: options.minimumTipPercent / 100,
      minimumTipPersistenceRatio: options.minimumTipPersistencePercent / 100,
      maximumParts: options.maximumParts,
      maximumPersistentTips: Math.max(1, Math.floor(options.maximumParts / 2)),
    },
    matching: {
      minimumTopologyFitScore: options.minimumTopologyFitScore,
      pathRatioTolerance: options.pathRatioTolerance,
      weights: {
        rings: options.ringWeight,
        keyVertices: options.keyVertexWeight,
        paths: options.pathWeight,
        branches: options.branchWeight,
      },
    },
    fitness: {
      minimumPromotionClassifiedAreaRatio: options.minimumPromotionAreaPercent / 100,
      minimumArchiveClassifiedAreaRatio: options.minimumArchiveAreaPercent / 100,
      minimumArchiveCanonicality: options.minimumArchiveCanonicality,
      branchingHalfScore: options.branchingHalfScore,
      minimumCutRingDiameter: options.minimumCutRingDiameter,
      targetCutRingDiameter: options.targetCutRingDiameter,
      weights: {
        partSimilarity: options.fitnessPartWeight,
        weakPartRobustness: options.fitnessWeakWeight,
        classifiedCoverage: options.fitnessCoverageWeight,
        treeMapping: options.fitnessTreeWeight,
        branchingSimplicity: options.fitnessBranchingWeight,
        cutRingThickness: options.fitnessCutRingWeight,
      },
    },
  });
}

function morphologyOptions(options, { full = false, convergence = 1, developmental = false } = {}) {
  const topologyObjective = options.topologyObjective || topologyObjectiveFromOptions(options);
  return {
    minimumVertices: developmental ? 0 : options.minimumVertices,
    maximumVertices: developmental ? Infinity : options.capCells,
    convergence,
    fitness: topologyObjective.fitness,
    checkIntersections: full && !developmental,
    geometryValidation: !developmental,
    geometryDiagnostics: !developmental,
    includeTopologyReference: !developmental,
    topologyFit: topologyObjective.matching,
    fit: {
      minimumFitScore: 0.55,
      minimumFitMargin: 0.03,
      referenceSamples: full ? 512 : 96,
      referenceRings: full ? 14 : 9,
      referenceSegments: full ? 20 : 12,
    },
    segmentation: topologyObjective.segmentation,
  };
}

function analyzeRelaxedGrowth(relaxed, options, full) {
  const developmental = relaxed.map((snapshot) => analyzeMorphology(
    snapshot.graph,
    morphologyOptions(options, { full: false, developmental: true }),
  ));
  const convergence = developmentalConvergence(developmental);
  const final = relaxed.at(-1);
  const morphology = analyzeMorphology(
    final.graph,
    morphologyOptions(options, { full, convergence }),
  );
  return { morphology, convergence };
}

export async function evaluateGenotype(
  genotype,
  options,
  id,
  contextSource = null,
  runState = null,
  { full = false } = {},
) {
  ChemicalRegistry.clear();
  const evaluationContextSource = cloneContextSource(contextSource?.length ? contextSource : generateContextSource(options));
  const flower = new Flower(genotype, {
    contextMode: 'autoinject',
    contextFluxRate: 0.08,
    defaultContextAmount: 2000,
    defaultContextCount: 12,
    contextSource: instantiateContextSource(evaluationContextSource),
  });
  const targetVertices = Math.max(options.minimumVertices, Math.round(options.targetVertices));
  const maximumVertices = Math.max(targetVertices, Math.round(options.capCells));
  const maximumAge = Math.max(1, Math.round(options.maxAge));
  const milestones = maturityMilestones(targetVertices);
  const rawSnapshots = [];
  const captured = new Set();

  for (let age = 1; age <= maximumAge; age++) {
    await obeyEvolutionControl(options, runState);
    const remaining = Math.max(0, maximumVertices - flower.cells.length);
    if (!remaining) break;
    await flower.grow({ maxNewCells: remaining });
    for (const milestone of milestones) {
      if (captured.has(milestone) || flower.cells.length < milestone) continue;
      rawSnapshots.push({ age: flower.age, milestone, graph: copyGraph(developmentalGraph(flower)) });
      captured.add(milestone);
    }
    if (flower.cells.length >= targetVertices) break;
  }

  if (!rawSnapshots.length || rawSnapshots.at(-1).age !== flower.age) {
    rawSnapshots.push({ age: flower.age, milestone: 'final', graph: copyGraph(developmentalGraph(flower)) });
  }
  const relaxed = relaxGrowthSnapshots(rawSnapshots, full);
  const analysis = analyzeRelaxedGrowth(relaxed, options, full);
  const targetReached = flower.cells.length >= targetVertices;
  const maturity = {
    targetVertices,
    minimumVertices: options.minimumVertices,
    maximumVertices,
    maximumAge,
    targetReached,
    stoppedBy: targetReached ? 'target' : flower.cells.length >= maximumVertices ? 'cap' : 'age',
    milestones: rawSnapshots.map((snapshot) => ({
      milestone: snapshot.milestone,
      age: snapshot.age,
      vertices: snapshot.graph.nodes.length,
      faces: snapshot.graph.indices.length / 3,
    })),
  };
  const morphology = compactMorphology({ ...analysis.morphology, maturity }, true);
  morphology.maturity = maturity;
  const provisionalScore = morphology.scores.selectionQuality;
  const score = full ? morphology.scores.quality : provisionalScore;
  const entry = {
    id,
    genotype,
    genotypeHex: genotype.toHexString(),
    contextSource: cloneContextSource(evaluationContextSource),
    score,
    provisionalScore,
    verified: full,
    verification: full
      ? morphology.integrity.archiveEligible ? 'full' : 'rejected'
      : 'provisional',
    maturity,
    morphology,
    capped: flower.cells.length >= maximumVertices,
    age: flower.age,
    cells: flower.cells.length,
    seeds: flower.seeds.length,
    pollen: flower.particles.length,
    genotypeSummary: summarizeGenotype(genotype),
    topology: {
      vertices: morphology.integrity.vertices,
      faces: morphology.integrity.faces,
      edges: morphology.integrity.edges,
      maxDistance: morphology.decomposition.maximumDistance,
    },
    trajectory: maturity.milestones,
  };
  return entry;
}

const EVALUATION_WORKER_URL = new URL('./evolution/topology-evaluation-worker.mjs', import.meta.url);

function evaluationWorkerCount(options) {
  return Math.max(1, Math.min(4, Math.round(Number(options.workers) || 1)));
}

function evaluateGenotypeInWorker(specification, options, activeWorkers) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(EVALUATION_WORKER_URL, {
      workerData: {
        genotypeHex: specification.candidate.genotype.toHexString(),
        contextSource: specification.contextSource,
        evaluationSeed: specification.evaluationSeed,
        full: specification.full === true,
        id: specification.id,
        options,
      },
    });
    activeWorkers.add(worker);
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      activeWorkers.delete(worker);
      void worker.terminate();
      callback(value);
    };
    worker.once('message', (message) => {
      if (message?.error) {
        const error = message.error.name === 'EvolutionStopSignal'
          ? new EvolutionStopSignal()
          : new Error(message.error.message || 'Topology evaluation worker failed');
        if (message.error.stack) error.stack = message.error.stack;
        finish(reject, error);
        return;
      }
      if (!message?.entry) {
        finish(reject, new Error('Topology evaluation worker returned no candidate'));
        return;
      }
      const entry = {
        ...message.entry,
        genotype: specification.candidate.genotype,
      };
      finish(resolve, entry);
    });
    worker.once('error', (error) => finish(reject, error));
    worker.once('exit', (code) => {
      activeWorkers.delete(worker);
      if (!settled) {
        finish(reject, new Error(
          code === 0
            ? 'Topology evaluation worker exited without a result'
            : `Topology evaluation worker exited with code ${code}`,
        ));
      }
    });
  });
}

async function evaluateCandidateBatch(
  specifications,
  options,
  runState,
  onEvaluated,
  statusOptions = options,
) {
  const workerCount = Math.min(evaluationWorkerCount(options), specifications.length);
  const activeWorkers = new Set();
  let nextIndex = 0;
  const evaluateNext = async () => {
    while (nextIndex < specifications.length) {
      await obeyEvolutionControl(statusOptions, runState);
      const specification = specifications[nextIndex++];
      runState.activeEvaluations += 1;
      writeEvolutionStatus(statusOptions, runState);
      const startedAt = Date.now();
      let entry;
      try {
        entry = workerCount === 1
          ? await withSeed(
            specification.evaluationSeed,
            () => evaluateGenotype(
              specification.candidate.genotype,
              options,
              specification.id,
              specification.contextSource,
              runState,
              { full: specification.full === true },
            ),
          )
          : await evaluateGenotypeInWorker(specification, options, activeWorkers);
      } finally {
        runState.activeEvaluations -= 1;
      }
      entry.evaluationSeed = specification.evaluationSeed;
      entry.evaluationDurationMs = Date.now() - startedAt;
      if (specification.full === true) {
        entry.verificationDurationMs = entry.evaluationDurationMs;
      } else {
        entry.screeningDurationMs = entry.evaluationDurationMs;
      }
      await onEvaluated(entry, specification);
    }
  };

  try {
    await Promise.all(Array.from({ length: workerCount }, () => evaluateNext()));
  } catch (error) {
    await Promise.allSettled([...activeWorkers].map((worker) => worker.terminate()));
    throw error;
  }
}

function generateInitialPopulation(size) {
  return Array.from({ length: size }, () => new Genotype());
}

function candidateFromSavedWinner(entry, sourcePath) {
  if (!entry?.genotypeHex) return null;
  return {
    genotype: Genotype.fromHexString(entry.genotypeHex),
    contextSource: cloneContextSource(entry.contextSource),
    sourcePath,
    sourceId: entry.id || entry.name || 'saved-winner',
    sourceScore: Number.isFinite(entry.score) ? entry.score : null,
  };
}

function loadCurrentWinnerCandidate(path) {
  if (!path || !existsSync(path)) return null;
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  const candidates = [];
  if (Array.isArray(parsed?.examples)) candidates.push(...parsed.examples);
  if (Array.isArray(parsed?.candidates)) candidates.push(...parsed.candidates);
  if (parsed?.champion) candidates.push(parsed.champion);
  if (parsed?.current) candidates.push(parsed.current);
  candidates.sort((a, b) => (Number(b?.score) || 0) - (Number(a?.score) || 0));
  for (const candidate of candidates) {
    const restored = candidateFromSavedWinner(candidate, path);
    if (restored) return restored;
  }
  return null;
}

function generateInitialCandidates(options, size) {
  const candidates = generateInitialPopulation(size).map((genotype) => ({
    genotype,
    contextSource: null,
    role: 'initial',
  }));
  if (options.fromCurrentWinner !== true) return candidates;

  const winner = loadCurrentWinnerCandidate(options.winnerIn);
  if (!winner) {
    console.warn(`from-current-winner requested, but no saved winner was found in ${options.winnerIn}`);
    return candidates;
  }

  candidates[0] = {
    genotype: winner.genotype,
    contextSource: winner.contextSource,
    role: 'winner',
    sourcePath: winner.sourcePath,
    sourceId: winner.sourceId,
    sourceScore: winner.sourceScore,
  };
  return candidates;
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

function mutateChampion(parent, parentContextSource, options) {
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
    contextSource: mutateContextSource(parentContextSource, options),
    mutation: {
      lane: options.mutationLane || 'broad',
      geneRate: round(geneRate),
      opcodeRate: round(opcodeRate),
      spanRatio: round(spanRatio),
      rangeStart: start,
      rangeEnd,
      span: rangeEnd - start,
    },
  };
}

function mutationLaneOptions(options, index, childCount) {
  const lane = mutationLane(index, childCount);
  if (lane === 'local') {
    return {
      ...options,
      mutationGeneRateMin: 0.010,
      mutationGeneRateMax: 0.090,
      mutationOpcodeRateMin: 0.002,
      mutationOpcodeRateMax: 0.040,
      mutationSpanMin: 0.015,
      mutationSpanMax: 0.120,
      contextMutationRate: Math.min(options.contextMutationRate, 0.10),
      contextAmountJitter: Math.min(options.contextAmountJitter, 0.18),
      mutationLane: 'local',
    };
  }
  if (lane === 'medium') {
    return {
      ...options,
      mutationGeneRateMin: 0.050,
      mutationGeneRateMax: 0.240,
      mutationOpcodeRateMin: 0.010,
      mutationOpcodeRateMax: 0.110,
      mutationSpanMin: 0.060,
      mutationSpanMax: 0.300,
      contextMutationRate: Math.min(options.contextMutationRate, 0.24),
      contextAmountJitter: Math.min(options.contextAmountJitter, 0.42),
      mutationLane: 'medium',
    };
  }
  if (lane === 'broad') {
    return {
      ...options,
      mutationGeneRateMin: 0.12,
      mutationGeneRateMax: 0.48,
      mutationOpcodeRateMin: 0.04,
      mutationOpcodeRateMax: 0.22,
      mutationSpanMin: 0.18,
      mutationSpanMax: 0.55,
      contextMutationRate: Math.min(options.contextMutationRate, 0.34),
      contextAmountJitter: Math.min(options.contextAmountJitter, 0.60),
      mutationLane: 'broad',
    };
  }
  return { ...options, mutationLane: 'fresh' };
}

function createChildCandidate(champion, archive, provisionalEntries, childOptions) {
  if (childOptions.mutationLane === 'fresh') {
    return {
      genotype: new Genotype(),
      contextSource: generateContextSource(childOptions),
      mutation: {
        lane: 'random',
        geneRate: 1,
        opcodeRate: 1,
        spanRatio: 1,
        rangeStart: 0,
        rangeEnd: null,
        span: null,
      },
    };
  }

  const archiveParent = archive.selectParent(childOptions.mutationLane);
  const provisionalParent = selectProvisionalParent(
    provisionalEntries,
    childOptions.mutationLane,
  );
  const parent = archiveParent
    ? (childOptions.mutationLane === 'local'
      || !provisionalParent
      || Math.random() < 0.65
        ? archiveParent
        : provisionalParent)
    : provisionalParent || champion;
  const child = mutateChampion(parent.genotype, parent.contextSource, childOptions);
  return {
    ...child,
    mutation: {
      ...child.mutation,
      parentId: parent.id,
      parentScore: parent.score,
    },
  };
}

function exportedMorphology(entry, includeOverlay) {
  if (!entry?.morphology) return null;
  const { overlay, ...morphology } = entry.morphology;
  return includeOverlay ? { ...morphology, overlay } : morphology;
}

function toExample(entry, index, options, includeOverlay = false) {
  return {
    id: `morphology-${options.seed}-${index + 1}`,
    name: `Morphology ${index + 1}`,
    genotypeHex: entry.genotypeHex,
    contextSource: entry.contextSource,
    score: entry.score,
    verified: entry.verified,
    mutation: entry.mutation,
    sourcePath: entry.sourcePath,
    sourceId: entry.sourceId,
    sourceScore: entry.sourceScore,
    evaluationSeed: entry.evaluationSeed,
    evaluationDurationMs: entry.evaluationDurationMs,
    screeningDurationMs: entry.screeningDurationMs,
    verificationDurationMs: entry.verificationDurationMs,
    cells: entry.cells,
    age: entry.age,
    seeds: entry.seeds,
    pollen: entry.pollen,
    genomeLength: entry.genotypeSummary.genomeLength,
    genes: entry.genotypeSummary.genes,
    morphology: exportedMorphology(entry, includeOverlay),
    legacyDiagnostics: entry.legacyDiagnostics,
  };
}

function compactCandidate(entry, rank = null) {
  return {
    rank,
    id: entry.id,
    generation: entry.generation,
    role: entry.role,
    mutation: entry.mutation,
    sourcePath: entry.sourcePath,
    sourceId: entry.sourceId,
    sourceScore: entry.sourceScore,
    evaluationSeed: entry.evaluationSeed,
    evaluationDurationMs: entry.evaluationDurationMs,
    screeningDurationMs: entry.screeningDurationMs,
    verificationDurationMs: entry.verificationDurationMs,
    index: entry.index,
    score: entry.score,
    provisionalScore: entry.provisionalScore,
    verified: entry.verified,
    verification: entry.verification,
    cells: entry.cells,
    age: entry.age,
    seeds: entry.seeds,
    pollen: entry.pollen,
    genotypeHex: entry.genotypeHex,
    contextSource: entry.contextSource,
    maturity: entry.maturity,
    morphology: exportedMorphology(entry, true),
  };
}

function goalSummary(options = DEFAULT_OPTIONS) {
  return [
    {
      id: 'targetVertices',
      label: 'Target vertices',
      weight: options.targetVertices,
      option: 'targetVertices',
      metrics: ['maturity.targetReached'],
    },
    {
      id: 'screeningVertices',
      label: 'Screening vertices',
      weight: options.screeningVertices,
      option: 'screeningVertices',
      metrics: ['maturity.targetVertices'],
    },
    {
      id: 'workers',
      label: 'Evaluation workers',
      weight: options.workers,
      option: 'workers',
      metrics: ['progress.workers'],
    },
    {
      id: 'maxAge',
      label: 'Maximum age',
      weight: options.maxAge,
      option: 'maxAge',
      metrics: ['maturity.stoppedBy'],
    },
    {
      id: 'minimumPartFaces',
      label: 'Minimum part faces',
      weight: options.minimumPartFaces,
      option: 'minimumPartFaces',
      metrics: ['decomposition.minimumPartFaces'],
    },
    {
      id: 'minimumPartPercent',
      label: 'Minimum part percent',
      weight: options.minimumPartPercent,
      option: 'minimumPartPercent',
      metrics: ['decomposition.minimumPartFaces'],
    },
    {
      id: 'minimumFacesPerBoundaryEdge',
      label: 'Opening ring support',
      weight: options.minimumFacesPerBoundaryEdge,
      option: 'minimumFacesPerBoundaryEdge',
      metrics: ['parts.topology.referenceSupported'],
    },
    {
      id: 'maximumPartPercent',
      label: 'Maximum supported part percent',
      weight: options.maximumPartPercent,
      option: 'maximumPartPercent',
      metrics: ['decomposition.largestPartFaceRatio', 'decomposition.oversizedParts'],
    },
    {
      id: 'maximumParts',
      label: 'Maximum parts',
      weight: options.maximumParts,
      option: 'maximumParts',
      metrics: ['decomposition.partCount'],
    },
    {
      id: 'minimumTipPersistencePercent',
      label: 'Tip persistence',
      weight: options.minimumTipPersistencePercent,
      option: 'minimumTipPersistencePercent',
      metrics: ['decomposition.minimumTipPersistence'],
    },
    {
      id: 'minimumTopologyFitScore',
      label: 'Topology fit gate',
      weight: options.minimumTopologyFitScore,
      option: 'minimumTopologyFitScore',
      metrics: ['parts.fitScore'],
    },
    {
      id: 'branchingHalfScore',
      label: 'Branching half-score',
      weight: options.branchingHalfScore,
      option: 'branchingHalfScore',
      metrics: ['branchingSimplicity', 'qualifiedTipCount', 'excessBranchCount'],
    },
    {
      id: 'minimumCutRingDiameter',
      label: 'Minimum cut-ring diameter',
      weight: options.minimumCutRingDiameter,
      option: 'minimumCutRingDiameter',
      metrics: ['cutRingThickness', 'minimumCutRingDiameter'],
    },
    {
      id: 'targetCutRingDiameter',
      label: 'Target cut-ring diameter',
      weight: options.targetCutRingDiameter,
      option: 'targetCutRingDiameter',
      metrics: ['cutRingThickness', 'lowerQuartileCutRingDiameter'],
    },
    {
      id: 'minimumPromotionAreaPercent',
      label: 'Promotion area',
      weight: options.minimumPromotionAreaPercent,
      option: 'minimumPromotionAreaPercent',
      metrics: ['classifiedAreaRatio'],
    },
    {
      id: 'minimumArchiveAreaPercent',
      label: 'Archive area',
      weight: options.minimumArchiveAreaPercent,
      option: 'minimumArchiveAreaPercent',
      metrics: ['classifiedAreaRatio'],
    },
    {
      id: 'canonicality',
      label: 'Topology primitive fit',
      metrics: ['topologyCanonicality', 'classifiedAreaRatio', 'areaWeightedFit', 'weakPartRobustness'],
    },
    {
      id: 'treeMapping',
      label: 'Tree mapping',
      metrics: ['treeMapping', 'combinatorialCleanliness', 'decomposition.tree.topologyValid'],
    },
  ];
}

function topEntries(entries, limit) {
  const top = [];
  const normalizedLimit = Math.max(0, Math.round(limit));
  if (normalizedLimit === 0) return top;

  for (const entry of entries) {
    let insertAt = top.findIndex((candidate) => entry.score > candidate.score);
    if (insertAt === -1) insertAt = top.length;
    if (insertAt >= normalizedLimit) continue;
    top.splice(insertAt, 0, entry);
    if (top.length > normalizedLimit) top.pop();
  }
  return top;
}

function writeEvolutionStatus(options, state) {
  const best = state.archive?.elites().slice(0, 8) || [];
  const elapsedMs = Date.now() - state.startedAt;
  const infinite = state.infinite || !Number.isFinite(state.totalPlanned);
  const totalPlanned = infinite ? null : Math.max(1, state.totalPlanned);
  const evaluated = state.evaluatedTotal ?? state.allEvaluated.length;
  writeJson(options.statusOut, {
    generatedAt: new Date().toISOString(),
    status: state.status,
    seed: options.seed,
    algorithm: 'topology-tree-map-elites-v5',
    goals: goalSummary(options),
    objective: options.topologyObjective || topologyObjectiveFromOptions(options),
    progress: {
      phase: state.phase,
      round: state.round,
      rounds: infinite ? null : state.rounds,
      infinite,
      evaluated,
      totalPlanned,
      percent: infinite ? null : round(evaluated / totalPlanned * 100, 1),
      elapsedMs,
      evaluationsPerMinute: round(evaluated / Math.max(1, elapsedMs) * 60000, 2),
      workers: state.workerCount || 1,
      activeEvaluations: state.activeEvaluations || 0,
    },
    current: state.current ? compactCandidate(state.current) : null,
    evaluating: state.evaluating ? compactCandidate(state.evaluating) : null,
    champion: state.champion ? compactCandidate(state.champion, 1) : null,
    best: best.map((entry, index) => compactCandidate(entry, index + 1)),
    archive: {
      occupiedNiches: state.archive?.size || 0,
      fullyVerified: best.length,
      provisional: state.provisionalCount || 0,
      promotionQueue: state.promotionQueue || 0,
    },
  });
}

function writeEvolutionBest(options, archive) {
  if (archive.size === 0) return;
  const best = archive.diverse(Math.max(8, options.winners));
  writeJson(options.bestOut, {
    generatedAt: new Date().toISOString(),
    goals: goalSummary(options),
    objective: options.topologyObjective || topologyObjectiveFromOptions(options),
    archive: { occupiedNiches: archive.size },
    examples: best.map((entry, index) => toExample(entry, index, options, true)),
  });
}

function pruneCandidateArchive(entries, options, champion) {
  const limit = Math.max(Math.max(32, options.winners * 8), Math.round(options.candidateArchiveLimit || 128));
  if (entries.length <= limit) return entries;
  const kept = retainProvisionalCandidates(entries, limit, champion);
  entries.length = 0;
  entries.push(...kept);
  return entries;
}

function buildEvaluationResult(options, archive, allEvaluated, run) {
  const winners = archive.diverse(options.winners);
  return {
    generatedAt: new Date().toISOString(),
    evaluatorVersion: 25,
    genotypeDefaults: {
      geneCount: config.genotype.defaults.geneCount,
      geneLength: config.genotype.defaults.geneLength,
    },
    run,
    examples: winners.map((entry, index) => toExample(entry, index, options)),
    archive: archive.snapshot().statistics,
    candidates: topEntries(allEvaluated, Math.max(options.winners, 20)).map((entry) => compactCandidate(entry)),
  };
}

function checkpointExamples(options, archive, allEvaluated, run) {
  if (!options.out || archive.size === 0) return null;
  allEvaluated.sort((a, b) => b.score - a.score);
  const result = buildEvaluationResult(options, archive, allEvaluated, run);
  writeJson(options.out, result);
  return result;
}

function promotionCandidates(entries, limit) {
  const eligible = entries
    .filter((entry) => !entry.verified && entry.morphology?.integrity?.promotionEligible)
    .sort((left, right) => right.provisionalScore - left.provisionalScore);
  const selected = [];
  const niches = new Set();
  if (eligible[0]) {
    selected.push(eligible[0]);
    niches.add(JSON.stringify(eligible[0].morphology.niche));
  }
  for (const entry of eligible.slice(1)) {
    const niche = JSON.stringify(entry.morphology.niche);
    if (niches.has(niche)) continue;
    selected.push(entry);
    niches.add(niche);
    if (selected.length >= limit) return selected;
  }
  for (const entry of eligible) {
    if (selected.includes(entry)) continue;
    selected.push(entry);
    if (selected.length >= limit) break;
  }
  return selected;
}

function hydrateCheckpointEntry(saved) {
  if (!saved?.genotypeHex || !saved?.morphology) return null;
  try {
    const genotype = Genotype.fromHexString(saved.genotypeHex);
    return {
      ...saved,
      genotype,
      genotypeSummary: summarizeGenotype(genotype),
      verified: true,
      verification: 'checkpoint',
    };
  } catch {
    return null;
  }
}

async function runEvaluation(options) {
  return withSeed(options.seed, async () => {
    const initialPopulation = Math.max(1, Math.round(options.population));
    const infinite = !Number.isFinite(Number(options.rounds));
    const rounds = infinite ? Infinity : Math.max(0, Math.round(options.rounds));
    const winnersRequested = Math.max(1, Math.round(options.winners));
    const minimumVertices = Math.max(4, Math.round(options.minimumVertices));
    const targetVertices = Math.max(minimumVertices, Math.round(options.targetVertices));
    const screeningVertices = Math.min(
      targetVertices,
      Math.max(4, Math.round(options.screeningVertices)),
    );
    const capCells = Math.max(targetVertices, Math.round(options.capCells));
    const maxAge = Math.max(1, Math.round(options.maxAge));
    const workers = evaluationWorkerCount(options);
    const topologyObjective = topologyObjectiveFromOptions(options);
    options = {
      ...options,
      population: initialPopulation,
      rounds,
      winners: winnersRequested,
      minimumVertices,
      targetVertices,
      screeningVertices,
      capCells,
      maxAge,
      workers,
      steps: maxAge,
      topologyObjective,
    };
    const screeningOptions = {
      ...options,
      minimumVertices: Math.min(minimumVertices, screeningVertices),
      targetVertices: screeningVertices,
    };
    const configHash = evolutionConfigHash({
      evaluatorVersion: 25,
      minimumVertices,
      targetVertices,
      screeningVertices,
      capCells,
      maxAge,
      topologyObjective,
      topologyFit: 'reference-ring-key-path-branch-v4',
      aggregateFitness: 'persistent-branch-cut-ring-v1',
      segmentation: 'persistent-balanced-reeb-tree-v7',
      referencePrimitive: 'isotropic-exact-loop-parametric-v8',
    });
    const archive = new MapElitesArchive(configHash);
    const checkpoint = options.freshStart
      ? { compatible: false, seeds: [] }
      : readArchiveCheckpoint(options.archiveOut, configHash);
    const population = generateInitialCandidates(options, initialPopulation);
    const allEvaluated = [];
    if (checkpoint.compatible) {
      for (const saved of checkpoint.seeds) {
        const restored = hydrateCheckpointEntry(saved);
        if (!restored) continue;
        archive.insert(restored);
        allEvaluated.push(restored);
      }
    } else {
      for (let index = 0; index < Math.min(population.length, checkpoint.seeds.length); index++) {
        const seed = candidateFromSavedWinner(checkpoint.seeds[index], options.archiveOut);
        if (seed) population[index] = { ...seed, role: 'archive-seed' };
      }
    }
    const childCount = Math.max(1, Math.round(options.children));
    const runState = {
      startedAt: Date.now(),
      status: 'running',
      phase: 'initial',
      round: 0,
      rounds,
      infinite,
      totalPlanned: infinite ? Infinity : initialPopulation + rounds * childCount,
      evaluatedTotal: 0,
      allEvaluated,
      archive,
      champion: archive.champion(),
      current: archive.champion(),
      evaluating: null,
      provisionalCount: 0,
      promotionQueue: 0,
      workerCount: workers,
      activeEvaluations: 0,
    };
    const mutation = normalizeMutationOptions(options);
    const buildRunMetadata = () => ({
      seed: options.seed,
      algorithm: 'topology-tree-map-elites-v5',
      configHash,
      infinite,
      initialPopulation,
      childrenPerRound: childCount,
      roundsCompleted: runState.round,
      rounds: infinite ? null : rounds,
      maturity: { minimumVertices, targetVertices, maximumVertices: capCells, maxAge },
      screening: { targetVertices: screeningVertices },
      promotionLimit: Math.max(1, Math.round(options.promotionLimit)),
      archiveNiches: archive.size,
      archiveRestored: checkpoint.compatible ? checkpoint.seeds.length : 0,
      archiveSeedsReevaluated: checkpoint.compatible ? 0 : checkpoint.seeds.length,
      winners: winnersRequested,
      totalEvaluations: runState.evaluatedTotal,
      uniqueCandidates: new Set(allEvaluated.map((entry) => entry.genotypeHex)).size,
      mutationGeneRateMin: mutation.geneRateMin,
      mutationGeneRateMax: mutation.geneRateMax,
      mutationOpcodeRateMin: mutation.opcodeRateMin,
      mutationOpcodeRateMax: mutation.opcodeRateMax,
      mutationSpanMin: mutation.minSpan,
      mutationSpanMax: mutation.maxSpan,
      contextMutationRate: clamp01(Number(options.contextMutationRate)),
      contextAmountJitter: clamp01(Number(options.contextAmountJitter)),
      contextMinCount: Math.max(1, Math.round(options.contextMinCount)),
      contextMaxCount: Math.max(1, Math.round(options.contextMaxCount)),
      candidateArchiveLimit: Math.max(32, Math.round(options.candidateArchiveLimit || 128)),
      evaluationWorkers: workers,
      freshStart: options.freshStart === true,
      fromCurrentWinner: options.fromCurrentWinner === true,
      winnerIn: options.fromCurrentWinner === true ? options.winnerIn : null,
      topologyObjective,
    });
    const updateCandidateCounts = () => {
      runState.provisionalCount = allEvaluated.filter((entry) => !entry.verified).length;
      runState.champion = archive.champion() || topEntries(allEvaluated, 1)[0] || null;
      runState.current = runState.champion;
    };
    const promote = async (entries) => {
      const queue = promotionCandidates(entries, Math.max(1, Math.round(options.promotionLimit)));
      runState.promotionQueue = queue.length;
      runState.phase = 'verification';
      writeEvolutionStatus(options, runState);
      const verificationSpecifications = queue.map((entry) => ({
        candidate: { genotype: entry.genotype },
        contextSource: entry.contextSource,
        evaluationSeed: entry.evaluationSeed,
        full: true,
        id: entry.id,
        sourceEntry: entry,
      }));
      await evaluateCandidateBatch(
        verificationSpecifications,
        options,
        runState,
        (verifiedEntry, specification) => {
          const entry = specification.sourceEntry;
          const provisionalScore = entry.provisionalScore;
          const screeningDurationMs = entry.evaluationDurationMs;
          Object.assign(entry, verifiedEntry);
          entry.provisionalScore = provisionalScore;
          entry.screeningDurationMs = screeningDurationMs;
          entry.verificationDurationMs = verifiedEntry.evaluationDurationMs;
          entry.evaluationDurationMs = screeningDurationMs + verifiedEntry.evaluationDurationMs;
          archive.insert(entry);
          runState.promotionQueue -= 1;
          runState.evaluating = entry;
          updateCandidateCounts();
          writeEvolutionStatus(options, runState);
        },
      );
      runState.phase = runState.round === 0 ? 'initial' : 'rounds';
      updateCandidateCounts();
    };
    writeEvolutionStatus(options, runState);

    try {
      const initialEvaluated = [];
      const initialSpecifications = population.map((candidate, index) => ({
        candidate,
        index,
        id: `initial:${index}`,
        contextSource: candidate.contextSource?.length
          ? candidate.contextSource
          : generateContextSource(options),
        evaluationSeed: Math.floor(Math.random() * 0x100000000),
      }));
      await evaluateCandidateBatch(
        initialSpecifications,
        screeningOptions,
        runState,
        (entry, specification) => {
          const { candidate, index } = specification;
          Object.assign(entry, {
            generation: 0,
            round: 0,
            index,
            role: candidate.role || 'initial',
            sourcePath: candidate.sourcePath,
            sourceId: candidate.sourceId,
            sourceScore: candidate.sourceScore,
          });
          initialEvaluated.push(entry);
          allEvaluated.push(entry);
          pruneCandidateArchive(allEvaluated, options, runState.champion);
          runState.evaluatedTotal += 1;
          runState.evaluating = entry;
          updateCandidateCounts();
          writeEvolutionStatus(options, runState);
        },
        options,
      );
      await promote(initialEvaluated);
      let champion = archive.champion() || topEntries(initialEvaluated, 1)[0];
      runState.champion = champion;
      runState.current = champion;
      runState.phase = 'rounds';
      writeEvolutionStatus(options, runState);
      checkpointExamples(options, archive, allEvaluated, buildRunMetadata());
      writeEvolutionBest(options, archive);
      writeArchiveCheckpoint(options.archiveOut, archive);
      console.log(
        `initial ${initialPopulation}: champion=${champion?.score || 0} archive=${archive.size} verified=${initialEvaluated.filter((entry) => entry.verified).length} cells=${champion?.cells || 0}`,
      );

      for (let roundIndex = 1; infinite || roundIndex <= rounds; roundIndex++) {
        runState.round = roundIndex;
        const evaluatedChildren = [];
        const childSpecifications = Array.from({ length: childCount }, (_, index) => {
          const childOptions = mutationLaneOptions(options, index, childCount);
          const child = createChildCandidate(champion, archive, allEvaluated, childOptions);
          return {
            candidate: child,
            index,
            id: `${roundIndex}:${index}`,
            contextSource: child.contextSource,
            evaluationSeed: Math.floor(Math.random() * 0x100000000),
          };
        });
        await evaluateCandidateBatch(
          childSpecifications,
          screeningOptions,
          runState,
          (entry, specification) => {
            const { candidate: child, index } = specification;
            Object.assign(entry, {
              generation: roundIndex,
              round: roundIndex,
              index,
              role: 'child',
              mutation: child.mutation,
            });
            evaluatedChildren.push(entry);
            allEvaluated.push(entry);
            pruneCandidateArchive(allEvaluated, options, runState.champion);
            runState.evaluatedTotal += 1;
            runState.evaluating = entry;
            updateCandidateCounts();
            writeEvolutionStatus(options, runState);
          },
          options,
        );
        const previousChampion = archive.champion();
        await promote(evaluatedChildren);
        champion = archive.champion() || topEntries(allEvaluated, 1)[0];
        runState.champion = champion;
        runState.current = champion;
        runState.evaluating = topEntries(evaluatedChildren, 1)[0] || null;
        pruneCandidateArchive(allEvaluated, options, champion);
        writeEvolutionStatus(options, runState);
        checkpointExamples(options, archive, allEvaluated, buildRunMetadata());
        writeEvolutionBest(options, archive);
        writeArchiveCheckpoint(options.archiveOut, archive);
        console.log(
          `round ${roundIndex}/${infinite ? 'infinity' : rounds}: champion=${champion?.score || 0} archive=${archive.size} promoted=${evaluatedChildren.filter((entry) => entry.verified).length}${archive.champion() !== previousChampion ? ' improved' : ''}`,
        );
      }

      allEvaluated.sort((a, b) => b.score - a.score);
      const result = buildEvaluationResult(options, archive, allEvaluated, buildRunMetadata());
      runState.status = 'complete';
      runState.phase = 'complete';
      runState.round = rounds;
      runState.champion = archive.champion() || allEvaluated[0] || null;
      runState.current = runState.champion;
      runState.evaluating = null;
      writeEvolutionStatus(options, runState);
      writeEvolutionBest(options, archive);
      writeArchiveCheckpoint(options.archiveOut, archive);
      return result;
    } catch (error) {
      if (!(error instanceof EvolutionStopSignal)) throw error;
      allEvaluated.sort((a, b) => b.score - a.score);
      const result = buildEvaluationResult(options, archive, allEvaluated, buildRunMetadata());
      runState.status = 'stopped';
      runState.phase = 'stopped';
      runState.champion = archive.champion() || runState.champion || null;
      runState.current = runState.champion;
      runState.evaluating = null;
      writeEvolutionStatus(options, runState);
      if (allEvaluated.length === 0) return null;
      checkpointExamples(options, archive, allEvaluated, buildRunMetadata());
      writeEvolutionBest(options, archive);
      writeArchiveCheckpoint(options.archiveOut, archive);
      return result;
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = parseArgs(process.argv.slice(2));
  const releaseLock = acquireRunLock(options.lockOut);
  try {
    const result = await runEvaluation(options);
    if (result?.examples?.length) {
      writeJson(options.out, result);
      console.log(`saved ${result.examples.length} morphology examples to ${options.out}`);
    } else if (result) {
      console.log('no fully verified morphology reached an archive niche; existing examples were preserved');
    }
  } finally {
    releaseLock();
  }
}
