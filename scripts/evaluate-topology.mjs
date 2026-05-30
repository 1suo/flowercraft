import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { config } from '../src/config.js';
import { ChemicalRegistry } from '../src/flower/chemical.js';
import { Flower } from '../src/flower/flower.js';
import { Gene, Genotype } from '../src/flower/genotype.js';

const DEFAULT_OPTIONS = {
  seed: 20260530,
  population: 10,
  generations: 2,
  steps: 50,
  snapshotEvery: 10,
  capCells: 900,
  winners: 6,
  out: 'src/data/exampleGenotypes.json',
};

const DESCRIPTOR_COUNT = 8;
const OPTION_ALIASES = {
  'max-cells': 'capCells',
  'snapshot-every': 'snapshotEvery',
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
        const a = Math.min(vertices[i], vertices[j]);
        const b = Math.max(vertices[i], vertices[j]);
        inc(pairCounts, `${a}-${b}`);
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

  return {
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

function scoreTopology(finalSnapshot, snapshots, capped) {
  const vertices = finalSnapshot.vertices;
  const sizeScore = bandScore(vertices, 80, 820);
  const depthScore = clamp01(finalSnapshot.maxDistance / 14);
  const shellScore = clamp01(finalSnapshot.shellCount / 10);
  const entropyScore = clamp01(finalSnapshot.signatureEntropy);
  const boundaryScore = bandScore(finalSnapshot.openRatio, 0.18, 0.72);
  const closureScore = bandScore(finalSnapshot.closedRatio, 0.03, 0.62);
  const overboundScore = clamp01(1 - finalSnapshot.overboundRatio * 8);
  const starPenalty = clamp01((finalSnapshot.maxDegree / Math.max(1, vertices)) / 0.22);
  const chainPenalty = finalSnapshot.maxDistance > vertices * 0.42 && finalSnapshot.avgDegree < 2.05 ? 0.75 : 0;
  const capPenalty = capped ? 0.3 : 0;
  const counts = snapshots.map((snapshot) => snapshot.vertices);
  const entropyTrajectory = snapshots.map((snapshot) => snapshot.signatureEntropy);
  const growthVariation = clamp01(stdev(counts) / Math.max(1, mean(counts)));
  const entropyMotion = clamp01(stdev(entropyTrajectory) * 3.2);
  const trajectoryScore = clamp01(growthVariation * 0.55 + entropyMotion * 0.45);

  const raw =
    sizeScore * 0.14
    + depthScore * 0.13
    + shellScore * 0.10
    + entropyScore * 0.19
    + boundaryScore * 0.14
    + closureScore * 0.08
    + overboundScore * 0.08
    + trajectoryScore * 0.14;
  const degeneracyPenalty = clamp01(starPenalty + chainPenalty + capPenalty);

  return {
    topologyScore: round(clamp01(raw * (1 - degeneracyPenalty * 0.55))),
    parts: {
      sizeScore: round(sizeScore),
      depthScore: round(depthScore),
      shellScore: round(shellScore),
      entropyScore: round(entropyScore),
      boundaryScore: round(boundaryScore),
      closureScore: round(closureScore),
      overboundScore: round(overboundScore),
      trajectoryScore: round(trajectoryScore),
      degeneracyPenalty: round(degeneracyPenalty),
    },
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
  const score = clamp01(topology.topologyScore * 0.82 + attachment.topologyAttachment * 0.18);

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
    })),
  };
}

function generateInitialPopulation(size) {
  return Array.from({ length: size }, () => new Genotype());
}

function breedNextPopulation(evaluated, options) {
  const elites = evaluated.slice(0, Math.max(2, Math.min(options.winners, evaluated.length)));
  const next = elites.map((entry) => entry.genotype);

  while (next.length < options.population) {
    const parent = elites[Math.floor(Math.random() * elites.length)].genotype;
    const genomeLength = parent.getLinearLength();
    const span = Math.max(16, Math.floor(genomeLength * (0.18 + Math.random() * 0.34)));
    const start = Math.floor(Math.random() * Math.max(1, genomeLength - span));
    next.push(parent.mutate(0.45, 0.16, {
      rangeStart: start,
      rangeEnd: start + span,
    }));
  }

  return next;
}

function toExample(entry, index, options) {
  return {
    id: `topology-${options.seed}-${index + 1}`,
    name: `Topology ${index + 1}`,
    genotypeHex: entry.genotypeHex,
    score: entry.score,
    topologyScore: entry.topologyScore,
    attachmentScore: entry.attachmentScore,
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
    let population = generateInitialPopulation(options.population);
    let evaluated = [];
    const allEvaluated = [];

    for (let generation = 0; generation < options.generations; generation++) {
      evaluated = [];
      for (let index = 0; index < population.length; index++) {
        const entry = await evaluateGenotype(population[index], options, `${generation}:${index}`);
        evaluated.push({ ...entry, generation, index });
      }
      evaluated.sort((a, b) => b.score - a.score);
      allEvaluated.push(...evaluated);
      const best = evaluated[0];
      console.log(
        `generation ${generation + 1}/${options.generations}: best=${best.score} topology=${best.topologyScore} cells=${best.cells} depth=${best.topology.maxDistance}`,
      );
      if (generation < options.generations - 1) {
        population = breedNextPopulation(evaluated, options);
      }
    }

    allEvaluated.sort((a, b) => b.score - a.score);
    const winners = allEvaluated.slice(0, options.winners);
    const run = {
      seed: options.seed,
      population: options.population,
      generations: options.generations,
      steps: options.steps,
      snapshotEvery: options.snapshotEvery,
      maxCells: options.capCells,
      winners: options.winners,
    };
    return {
      generatedAt: new Date().toISOString(),
      evaluatorVersion: 1,
      genotypeDefaults: {
        geneCount: config.genotype.defaults.geneCount,
        geneLength: config.genotype.defaults.geneLength,
      },
      run,
      examples: winners.map((entry, index) => toExample(entry, index, options)),
      candidates: allEvaluated.slice(0, Math.max(options.winners, 20)).map((entry) => ({
        id: entry.id,
        generation: entry.generation,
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
