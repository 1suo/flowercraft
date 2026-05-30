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
  mutationGeneRate: 0.42,
  mutationOpcodeRate: 0.14,
  mutationSpanMin: 0.08,
  mutationSpanMax: 0.32,
  maxPerTopologyClass: 2,
  out: 'src/data/exampleGenotypes.json',
};

const DESCRIPTOR_COUNT = 8;
const OPTION_ALIASES = {
  generations: 'rounds',
  'max-cells': 'capCells',
  'gene-rate': 'mutationGeneRate',
  'opcode-rate': 'mutationOpcodeRate',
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

function normalizeMutationOptions(options) {
  const minSpan = clamp01(Math.min(options.mutationSpanMin, options.mutationSpanMax));
  const maxSpan = clamp01(Math.max(options.mutationSpanMin, options.mutationSpanMax));
  return {
    geneRate: clamp01(options.mutationGeneRate),
    opcodeRate: clamp01(options.mutationOpcodeRate),
    minSpan,
    maxSpan: Math.max(minSpan, maxSpan),
  };
}

function mutateChampion(parent, options) {
  const mutation = normalizeMutationOptions(options);
  const genomeLength = parent.getLinearLength();
  const spanRatio = mutation.minSpan + Math.random() * (mutation.maxSpan - mutation.minSpan);
  const span = Math.max(16, Math.floor(genomeLength * spanRatio));
  const start = Math.floor(Math.random() * Math.max(1, genomeLength - span + 1));
  return parent.mutate(mutation.geneRate, mutation.opcodeRate, {
    rangeStart: start,
    rangeEnd: Math.min(genomeLength, start + span),
  });
}

function topologyDiversityKey(entry) {
  const topology = entry.topology;
  return [
    `d${Math.min(16, topology.maxDistance)}`,
    `s${Math.min(16, topology.shellCount)}`,
    `c${Math.floor(Math.min(1200, entry.cells) / 100)}`,
    `o${Math.floor(topology.openRatio * 8)}`,
    `k${Math.floor(topology.closedRatio * 8)}`,
    `e${Math.floor(topology.signatureEntropy * 8)}`,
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
        const entry = await evaluateGenotype(child, options, `${roundIndex}:${index}`);
        evaluatedChildren.push({ ...entry, generation: roundIndex, round: roundIndex, index, role: 'child' });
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
      mutationGeneRate: mutation.geneRate,
      mutationOpcodeRate: mutation.opcodeRate,
      mutationSpanMin: mutation.minSpan,
      mutationSpanMax: mutation.maxSpan,
      maxPerTopologyClass: Math.max(1, Math.round(options.maxPerTopologyClass)),
    };
    return {
      generatedAt: new Date().toISOString(),
      evaluatorVersion: 2,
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
