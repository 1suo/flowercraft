import { Flower } from '../src/flower/flower.js';
import { Cell } from '../src/flower/cell.js';
import { Chemical, ChemicalRegistry } from '../src/flower/chemical.js';
import { compileGeneContract, Gene, Genotype } from '../src/flower/genotype.js';
import { GeneVM } from '../src/flower/genevm.js';
import { constrainEdgeLengths } from '../src/flower/edgeConstraints.js';
import { PHYSICS_CONFIG } from '../src/flower/physicsConfig.js';
import {
  generateContextContract,
} from '../src/flower/contextChemistry.js';

const DESCRIPTOR_LABELS = [
  'stiffness',
  'fluidity',
  'reactivity',
  'energy',
  'signal',
  'permeability',
  'stability',
  'mass',
];

const TOPOLOGY_LABELS = [
  'topology.neighbors',
  'topology.openPairs',
  'topology.closedPairs',
  'topology.overboundPairs',
  'topology.localPairs',
  'topology.openRatio',
  'topology.closedRatio',
  'topology.boundaryImbalance',
];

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

function inc(map, key, amount = 1) {
  map.set(key, (map.get(key) || 0) + amount);
}

function topEntries(map, limit = 12) {
  return Object.fromEntries(
    [...map.entries()]
      .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
      .slice(0, limit),
  );
}

function sortedCounts(map) {
  return Object.fromEntries([...map.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
}

function quantile(values, q) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)))];
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizeObserved(value, low, high, fallback = 0.5) {
  if (high - low < 0.0001) return fallback;
  return clamp01((value - low) / (high - low));
}

function summarize(values, digits = 3) {
  if (values.length === 0) return null;
  const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
  const round = (value) => +value.toFixed(digits);
  return {
    min: round(quantile(values, 0)),
    p10: round(quantile(values, 0.1)),
    p50: round(quantile(values, 0.5)),
    p90: round(quantile(values, 0.9)),
    max: round(quantile(values, 1)),
    avg: round(avg),
  };
}

function pct(part, total, digits = 1) {
  if (!total) return 0;
  return +((part / total) * 100).toFixed(digits);
}

function correlation(pairs) {
  if (pairs.length < 3) return 0;
  const meanX = pairs.reduce((sum, pair) => sum + pair[0], 0) / pairs.length;
  const meanY = pairs.reduce((sum, pair) => sum + pair[1], 0) / pairs.length;
  let numerator = 0;
  let denomX = 0;
  let denomY = 0;
  for (const [x, y] of pairs) {
    const dx = x - meanX;
    const dy = y - meanY;
    numerator += dx * dy;
    denomX += dx * dx;
    denomY += dy * dy;
  }
  if (denomX <= 0 || denomY <= 0) return 0;
  return numerator / Math.sqrt(denomX * denomY);
}

function rgbToHue([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta <= 0.000001) return 0;
  if (max === r) return ((((g - b) / delta) % 6 + 6) % 6) / 6;
  if (max === g) return ((b - r) / delta + 2) / 6;
  return ((r - g) / delta + 4) / 6;
}

function rgbDistance(a, b) {
  return Math.hypot((a[0] || 0) - (b[0] || 0), (a[1] || 0) - (b[1] || 0), (a[2] || 0) - (b[2] || 0));
}

function rootDistances(graphData) {
  const distances = new Map([[0, 0]]);
  const adjacency = new Map();
  for (const node of graphData?.nodes || []) adjacency.set(node.id, []);
  for (const link of graphData?.links || []) {
    const source = typeof link.source === 'object' ? link.source.id : link.source;
    const target = typeof link.target === 'object' ? link.target.id : link.target;
    if (!adjacency.has(source) || !adjacency.has(target)) continue;
    adjacency.get(source).push(target);
    adjacency.get(target).push(source);
  }
  const queue = [0];
  for (let i = 0; i < queue.length; i++) {
    const vertex = queue[i];
    const nextDistance = distances.get(vertex) + 1;
    for (const neighbor of adjacency.get(vertex) || []) {
      if (distances.has(neighbor)) continue;
      distances.set(neighbor, nextDistance);
      queue.push(neighbor);
    }
  }
  return distances;
}

function descriptorBytes(cell) {
  return DESCRIPTOR_LABELS.map((_, index) => cell.getDescriptorByte(index));
}

function descriptorSummary(cells) {
  const byLabel = {};
  for (let i = 0; i < DESCRIPTOR_LABELS.length; i++) {
    byLabel[DESCRIPTOR_LABELS[i]] = summarize(cells.map((cell) => cell.getDescriptorByte(i)), 1);
  }
  return byLabel;
}

function colorSummary(cells, graphData = null) {
  const channels = {
    metabolicR: [],
    metabolicG: [],
    metabolicB: [],
    metabolicValue: [],
    metabolicSaturation: [],
    structuralR: [],
    structuralG: [],
    structuralB: [],
    stability: [],
    alpha: [],
    edgeAlpha: [],
    edgeDifferentiation: [],
    faceEdgeDistance: [],
  };
  const distances = rootDistances(graphData);
  const valueDistancePairs = [];
  const hueDistancePairs = [];
  const colorEntries = cells.map((cell) => ({ cell, color: cell.getColor() }));
  for (const { cell, color } of colorEntries) {
    const metabolic = color.metabolic.map((channel) => clamp01(channel));
    const metabolicMax = Math.max(...metabolic);
    const metabolicMin = Math.min(...metabolic);
    channels.metabolicR.push(metabolic[0]);
    channels.metabolicG.push(metabolic[1]);
    channels.metabolicB.push(metabolic[2]);
    channels.metabolicValue.push(metabolicMax);
    channels.metabolicSaturation.push(metabolicMax > 0 ? (metabolicMax - metabolicMin) / metabolicMax : 0);
    channels.structuralR.push(color.structural[0]);
    channels.structuralG.push(color.structural[1]);
    channels.structuralB.push(color.structural[2]);
    channels.stability.push(color.stability);
    channels.alpha.push(color.alpha);
    channels.edgeAlpha.push(color.edgeAlpha ?? color.alpha);
    channels.edgeDifferentiation.push(color.renderTraits?.moleculeProjection?.edgeDifferentiation || 0);
    channels.faceEdgeDistance.push(rgbDistance(metabolic, color.structural || metabolic));
    if (distances.has(cell.id)) {
      valueDistancePairs.push([distances.get(cell.id), metabolicMax]);
      hueDistancePairs.push([distances.get(cell.id), rgbToHue(metabolic)]);
    }
  }

  return {
    ...Object.fromEntries(Object.entries(channels).map(([key, values]) => [key, summarize(values)])),
    metabolicRootValueCorrelation: +correlation(valueDistancePairs).toFixed(3),
    metabolicHueRootCorrelation: +correlation(hueDistancePairs).toFixed(3),
  };
}

function colorDominanceSummary(cells) {
  const metabolic = new Map();
  const structural = new Map();
  let translucent = 0;
  let semiTransparent = 0;
  let opaque = 0;
  const colorEntries = cells.map((cell) => ({ cell, color: cell.getColor() }));
  for (const { color } of colorEntries) {
    const metabolicColor = color.metabolic.map((channel) => clamp01(channel));
    const sortedMetabolic = metabolicColor
      .map((value, index) => ({ value, label: ['red', 'green', 'blue'][index] }))
      .sort((a, b) => b.value - a.value);
    inc(metabolic, sortedMetabolic[0].value - sortedMetabolic[1].value < 0.03 ? 'mixed' : sortedMetabolic[0].label);
    const sortedStructural = color.structural
      .map((value, index) => ({ value, label: ['red', 'green', 'blue'][index] }))
      .sort((a, b) => b.value - a.value);
    inc(structural, sortedStructural[0].value - sortedStructural[1].value < 0.03 ? 'mixed' : sortedStructural[0].label);
    if (color.alpha < 0.35) translucent++;
    if (color.alpha < 0.75) semiTransparent++;
    if (color.alpha > 0.9) opaque++;
  }

  const total = Math.max(1, cells.length);
  return {
    metabolic: Object.fromEntries([...metabolic.entries()].map(([key, value]) => [key, pct(value, total)])),
    structural: Object.fromEntries([...structural.entries()].map(([key, value]) => [key, pct(value, total)])),
    translucentPct: pct(translucent, total),
    semiTransparentPct: pct(semiTransparent, total),
    opaquePct: pct(opaque, total),
  };
}

function edgeArray(edge) {
  return Array.isArray(edge) ? edge : Array.from(edge);
}

function edgeKey(edge) {
  return edgeArray(edge).slice().sort((a, b) => a - b).join('-');
}

function graphStats(graph) {
  const arity = new Map();
  const pairCounts = new Map();

  for (const edge of graph.edges) {
    const arr = edgeArray(edge);
    inc(arity, arr.length);
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const a = Math.min(arr[i], arr[j]);
        const b = Math.max(arr[i], arr[j]);
        inc(pairCounts, `${a}-${b}`);
      }
    }
  }

  let openPairs = 0;
  let closedPairs = 0;
  let overboundPairs = 0;
  for (const count of pairCounts.values()) {
    if (count === 1) openPairs++;
    else if (count === 2) closedPairs++;
    else if (count > 2) overboundPairs++;
  }

  return {
    vertices: graph.getAllVertices().length,
    hyperedges: graph.edges.size,
    arity: sortedCounts(arity),
    openPairs,
    closedPairs,
    overboundPairs,
  };
}

function tissueSignature(graph, vertex) {
  const info = graph.getVertexInfo(vertex);
  const pairMultiplicities = [...info.edgeTypes.values()];
  const incidentArities = [];

  for (const edge of graph.edges) {
    const arr = edgeArray(edge);
    if (arr.includes(vertex)) incidentArities.push(arr.length);
  }

  const arityCounts = new Map();
  for (const arity of incidentArities) inc(arityCounts, arity);
  const dominantArity = [...arityCounts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] || 0;

  const open = pairMultiplicities.filter((count) => count === 1).length;
  const closed = pairMultiplicities.filter((count) => count === 2).length;
  const overbound = pairMultiplicities.filter((count) => count > 2).length;
  const boundaryImbalance = Math.max(0, open - closed);

  return {
    neighbors: info.neighbors.size,
    open,
    closed,
    overbound,
    incidentHyperedges: incidentArities.length,
    dominantArity,
    boundaryImbalance,
  };
}

function tissueSignatureKey(signature) {
  return [
    `n${signature.neighbors}`,
    `o${signature.open}`,
    `c${signature.closed}`,
    `x${signature.overbound}`,
    `h${signature.incidentHyperedges}`,
    `a${signature.dominantArity}`,
    `b${signature.boundaryImbalance}`,
  ].join('/');
}

function collectTissueSignatures(graph) {
  const signatures = new Map();
  for (const vertex of graph.getAllVertices()) {
    inc(signatures, tissueSignatureKey(tissueSignature(graph, vertex)));
  }
  return signatures;
}

function classifyRewrite(result, before, after) {
  const added = result?.added?.length || 0;
  const removed = result?.removed?.length || 0;
  const dV = after.vertices - before.vertices;
  const dH = after.hyperedges - before.hyperedges;
  const dOpen = after.openPairs - before.openPairs;

  if (added === 0 && removed === 0 && dV === 0 && dH === 0 && dOpen === 0) return 'no-op';
  if (removed > 0 && dV < 0) return 'remove/prune';
  if (removed > 0) return 'merge/remove';
  if (added >= 2 && dH <= 1) return 'add-branch';
  if (added > 0 && dH > added) return 'connect-open';
  if (added > 0 && dH > 0) return 'add-growth';
  if (dH > 0) return 'stitch/subdivide';
  return 'changed';
}

function installAuditInstrumentation(audit) {
  const originals = {
    run: GeneVM.prototype.run,
    executeOpcode: GeneVM.prototype.executeOpcode,
    modifyGraph: Flower.prototype.modifyGraph,
  };

  GeneVM.prototype.run = function auditedRun(gene, contract = null) {
    const geneCount = this.cell?.genotype?.genes?.length || 0;
    const geneIndex = Number.isInteger(this.cell?.lastExpressionGeneIndex)
      ? this.cell.lastExpressionGeneIndex
      : geneCount > 0
        ? Math.abs(Math.floor(this.cell?.expressionCursor || this.cell?.activeGeneIndex || 0)) % geneCount
        : this.cell?.activeGeneIndex || 0;
    const previousRun = audit.expression.currentRun;

    inc(audit.expression.geneRuns, geneIndex);
    audit.expression.staticOpcodesPerRun.push(Math.floor((gene?.sequence?.length || 0) / 2));
    audit.expression.currentRun = { opcodes: 0, effects: 0 };

    try {
      return originals.run.apply(this, [gene, contract]);
    } finally {
      audit.expression.instructionsPerRun.push(audit.expression.currentRun.opcodes);
      audit.expression.effectsPerRun.push(audit.expression.currentRun.effects);
      audit.expression.currentRun = previousRun;
    }
  };

  GeneVM.prototype.executeOpcode = function auditedExecuteOpcode(opcode) {
    inc(audit.vm.opcodes, opcode);
    if (audit.expression.currentRun) {
      audit.expression.currentRun.opcodes++;
      if (opcode === 'GA' || opcode === 'GG') {
        audit.expression.currentRun.effects++;
      }
    }

    if (opcode === 'GC') {
      const index = Math.floor(Math.abs(this.reg.X)) % 8;
      if (this.reg.F) {
        inc(audit.vm.gcReads, TOPOLOGY_LABELS[index] || `topology.${index}`);
        audit.vm.gcValues.push(this.cell.getTopologyByte?.(index) || 0);
      } else {
        const lobeIndex = index % 4;
        inc(audit.vm.gcReads, `receptor.lobe${lobeIndex}`);
        audit.vm.gcValues.push(Math.round(255 * (this.cell.evaluateChemicalReceptor?.(this.currentContract, lobeIndex) || 0)));
      }
    } else if (opcode === 'GA') {
      const lobeIndex = Math.floor(Math.abs(this.reg.X)) % 4;
      const bias = this.reg.F ? 'form' : 'break';
      const order = 1 + Math.min(2, Math.floor(Math.max(0, Math.min(1, this.reg.R)) * 3));
      inc(audit.vm.gaActions, `${bias}.lobe${lobeIndex}.order${order}`);
    } else if (opcode === 'GG') {
      inc(audit.vm.ggMatches, this.getMatch());
      inc(audit.vm.ggActions, this.getAction());
    }

    return originals.executeOpcode.apply(this, [opcode]);
  };

  Flower.prototype.modifyGraph = function auditedModifyGraph(data) {
    if (data?.type !== 'applyProceduralRule') {
      return originals.modifyGraph.apply(this, [data]);
    }

    const before = graphStats(this.graph);
    const local = tissueSignature(this.graph, data.args.id);
    inc(audit.hypergraph.requestedLocalSignatures, tissueSignatureKey(local));

    const result = originals.modifyGraph.apply(this, [data]);
    const after = graphStats(this.graph);
    const rewriteClass = classifyRewrite(result, before, after);

    inc(audit.hypergraph.rewriteClasses, rewriteClass);
    if ((result?.added?.length || 0) > 0 || (result?.removed?.length || 0) > 0 || before.hyperedges !== after.hyperedges) {
      inc(audit.hypergraph.accepted, `${data.args.match}/${data.args.action}`);
    } else {
      inc(audit.hypergraph.rejected, `${data.args.match}/${data.args.action}`);
    }

    audit.hypergraph.deltas.push({
      dVertices: after.vertices - before.vertices,
      dHyperedges: after.hyperedges - before.hyperedges,
      dOpenPairs: after.openPairs - before.openPairs,
      dClosedPairs: after.closedPairs - before.closedPairs,
      dOverboundPairs: after.overboundPairs - before.overboundPairs,
    });

    return result;
  };

  return () => {
    GeneVM.prototype.run = originals.run;
    GeneVM.prototype.executeOpcode = originals.executeOpcode;
    Flower.prototype.modifyGraph = originals.modifyGraph;
  };
}

function createAuditBucket() {
  return {
    vm: {
      opcodes: new Map(),
      gcReads: new Map(),
      gcValues: [],
      gaActions: new Map(),
      ggMatches: new Map(),
      ggActions: new Map(),
    },
    expression: {
      geneRuns: new Map(),
      staticOpcodesPerRun: [],
      instructionsPerRun: [],
      effectsPerRun: [],
      currentRun: null,
    },
    hypergraph: {
      requestedLocalSignatures: new Map(),
      rewriteClasses: new Map(),
      accepted: new Map(),
      rejected: new Map(),
      deltas: [],
    },
  };
}

function activeGeneSummary(flower) {
  const activeGenes = new Map();
  for (const cell of flower.cells) {
    inc(activeGenes, cell.activeGeneIndex);
  }

  const geneIndices = flower.cells.map((cell) => cell.activeGeneIndex);
  const geneCount = flower.genotype?.genes?.length || 0;
  const uniqueActive = activeGenes.size;

  return {
    geneCount,
    uniqueActive,
    activeCoveragePct: pct(uniqueActive, geneCount),
    min: geneIndices.length ? Math.min(...geneIndices) : 0,
    max: geneIndices.length ? Math.max(...geneIndices) : 0,
    histogram: topEntries(activeGenes, 16),
  };
}

function buildOrganicFlower() {
  return new Flower(new Genotype(), {
    contextMode: 'autoinject',
    contextFluxRate: 0.08,
    defaultContextAmount: 2000,
    defaultContextCount: 12,
  });
}

function buildGeneratedContext(seed, count = 12) {
  return Array.from({ length: count }, (_, index) => {
    const chemical = new Chemical(`audit-context-${seed}-${index}`);
    chemical.generateRandom(4 + ((seed + index) % 9), { seed: seed * 100 + index });
    return { chemical, amount: 2000 };
  });
}

const CONVERGENCE_OPERATORS = [
  'BOND_FORM',
  'SYNTHESIS',
  'EXCHANGE',
  'CHARGE_TRANSFER',
  'BOND_BREAK',
  'FRAGMENTATION',
  'NO_OP',
];

const CONVERGENCE_CONTEXT_VARIANTS = [
  {
    id: 'current-12-equal-2000-autoinject',
    species: 12,
    amountMode: 'equal',
    amountPerSpecies: 2000,
    contextMode: 'autoinject',
  },
  {
    id: '12-equal-total32-autoinject',
    species: 12,
    amountMode: 'equal',
    totalAmount: 32,
    contextMode: 'autoinject',
  },
  {
    id: '12-equal-total32-endless',
    species: 12,
    amountMode: 'equal',
    totalAmount: 32,
    contextMode: 'endless',
  },
  {
    id: '12-proportional-total32-endless',
    species: 12,
    amountMode: 'proportional',
    totalAmount: 32,
    contextMode: 'endless',
  },
  {
    id: '4-proportional-total32-autoinject',
    species: 4,
    amountMode: 'proportional',
    totalAmount: 32,
    contextMode: 'autoinject',
  },
  {
    id: '4-proportional-total32-endless',
    species: 4,
    amountMode: 'proportional',
    totalAmount: 32,
    contextMode: 'endless',
  },
  {
    id: 'inventory-flux-v2-autoinject',
    generator: 'inventory-v2',
    contextMode: 'autoinject',
  },
];

const RESPONSE_GEOMETRY_VERSION = 'fc-response-geometry-1';
const RESPONSE_GEOMETRY_CONTROL = Object.freeze({
  volumes: [16, 64],
  totalConcentrations: [0.25, 1],
  perturbantConcentration: 0.25,
  trajectorySteps: 6,
  calibrationPerturbants: 4,
  heldOutPerturbants: 2,
});

function cosineSimilarity(left, right) {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index++) {
    const a = Number(left[index]) || 0;
    const b = Number(right[index]) || 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  if (leftNorm <= 1e-12 && rightNorm <= 1e-12) return 1;
  if (leftNorm <= 1e-12 || rightNorm <= 1e-12) return 0;
  return dot / Math.sqrt(leftNorm * rightNorm);
}

function effectiveRank(vectors) {
  if (vectors.length < 2 || !vectors[0]?.length) return 0;
  const dimensions = vectors[0].length;
  const means = Array.from({ length: dimensions }, (_, dimension) => (
    vectors.reduce((sum, vector) => sum + (Number(vector[dimension]) || 0), 0) / vectors.length
  ));
  const covariance = Array.from({ length: dimensions }, () => new Float64Array(dimensions));
  for (const vector of vectors) {
    for (let left = 0; left < dimensions; left++) {
      const a = (Number(vector[left]) || 0) - means[left];
      for (let right = 0; right < dimensions; right++) {
        covariance[left][right] += a * ((Number(vector[right]) || 0) - means[right]);
      }
    }
  }
  const denominator = Math.max(1, vectors.length - 1);
  let trace = 0;
  let squaredNorm = 0;
  for (let left = 0; left < dimensions; left++) {
    for (let right = 0; right < dimensions; right++) {
      const value = covariance[left][right] / denominator;
      squaredNorm += value * value;
      if (left === right) trace += value;
    }
  }
  return squaredNorm > 1e-18 ? (trace * trace) / squaredNorm : 0;
}

function vectorDispersion(vectors) {
  const cosine = [];
  const rmsDistance = [];
  for (let left = 0; left < vectors.length; left++) {
    for (let right = left + 1; right < vectors.length; right++) {
      cosine.push(cosineSimilarity(vectors[left], vectors[right]));
      const dimensions = Math.max(1, vectors[left].length, vectors[right].length);
      let squared = 0;
      for (let index = 0; index < dimensions; index++) {
        const delta = (Number(vectors[left][index]) || 0) - (Number(vectors[right][index]) || 0);
        squared += delta * delta;
      }
      rmsDistance.push(Math.sqrt(squared / dimensions));
    }
  }
  return {
    samples: vectors.length,
    dimensions: vectors[0]?.length || 0,
    effectiveRank: +effectiveRank(vectors).toFixed(3),
    cosine: summarize(cosine, 4),
    rmsDistance: summarize(rmsDistance, 4),
  };
}

function pairwiseRmsDistances(vectors) {
  const distances = [];
  for (let left = 0; left < vectors.length; left++) {
    for (let right = left + 1; right < vectors.length; right++) {
      const dimensions = Math.max(1, vectors[left].length, vectors[right].length);
      let squared = 0;
      for (let index = 0; index < dimensions; index++) {
        const delta = (Number(vectors[left][index]) || 0) - (Number(vectors[right][index]) || 0);
        squared += delta * delta;
      }
      distances.push(Math.sqrt(squared / dimensions));
    }
  }
  return distances;
}

function ranks(values) {
  const ordered = values
    .map((value, index) => ({ value, index }))
    .sort((left, right) => left.value - right.value || left.index - right.index);
  const result = new Float64Array(values.length);
  for (let start = 0; start < ordered.length;) {
    let end = start + 1;
    while (end < ordered.length && Math.abs(ordered[end].value - ordered[start].value) <= 1e-12) end++;
    const rank = (start + end - 1) / 2;
    for (let index = start; index < end; index++) result[ordered[index].index] = rank;
    start = end;
  }
  return [...result];
}

function distanceRankCorrelation(reference, projection) {
  const sampleCount = Math.min(reference.length, projection.length);
  const referenceDistances = pairwiseRmsDistances(reference.slice(0, sampleCount));
  const projectionDistances = pairwiseRmsDistances(projection.slice(0, sampleCount));
  if (referenceDistances.length < 3) return 0;
  const referenceRanks = ranks(referenceDistances);
  const projectionRanks = ranks(projectionDistances);
  return +correlation(referenceRanks.map((value, index) => [
    value,
    projectionRanks[index],
  ])).toFixed(3);
}

function buildConvergenceContext(seed, variant) {
  if (variant.generator === 'inventory-v2') return generateContextContract(seed).species;
  const random = seededRandom((seed ^ 0x9e3779b9) >>> 0);
  const chemicals = Array.from({ length: variant.species }, (_, index) => {
    const chemical = new Chemical(`convergence-${variant.id}-${seed}-${index}`);
    const moleculeSeed = Math.floor(random() * 0xffffffff) >>> 0;
    chemical.generateRandom(2 + Math.floor(random() * 8), { seed: moleculeSeed });
    return chemical;
  });
  const rawWeights = chemicals.map(() => (
    variant.amountMode === 'proportional' ? 10 ** (random() * 2) : 1
  ));
  const rawTotal = rawWeights.reduce((sum, weight) => sum + weight, 0);
  return chemicals.map((chemical, index) => ({
    molecule: chemical.serialize(),
    amount: variant.amountPerSpecies
      ?? ((variant.totalAmount || 1) * rawWeights[index]) / rawTotal,
  }));
}

function instantiateContext(source) {
  return source.map((item) => ({
    chemical: Chemical.fromSerialized(item.molecule),
    amount: item.amount,
  }));
}

function makeConvergenceCell(source, genotype) {
  ChemicalRegistry.clear();
  const cell = new Cell(
    0,
    genotype,
    { x: 0, y: 0 },
    { light: 1, temperature: 25 },
    () => ({ success: false }),
    0,
    0,
    () => new Array(8).fill(0),
  );
  for (const item of instantiateContext(source)) cell.storeChemical(item.chemical, item.amount);
  cell.updateDescriptor(true);
  return cell;
}

function weightedTraitMoments(source) {
  const entries = instantiateContext(source);
  const totalAmount = entries.reduce((sum, entry) => sum + entry.amount, 0) || 1;
  const means = new Float64Array(16);
  const deviations = new Float64Array(16);
  for (const entry of entries) {
    const weight = entry.amount / totalAmount;
    const traits = entry.chemical.getTraitVector();
    for (let index = 0; index < 16; index++) means[index] += (traits[index] || 0) * weight;
  }
  for (const entry of entries) {
    const weight = entry.amount / totalAmount;
    const traits = entry.chemical.getTraitVector();
    for (let index = 0; index < 16; index++) {
      const delta = (traits[index] || 0) - means[index];
      deviations[index] += delta * delta * weight;
    }
  }
  return [...means, ...deviations].map((value) => Number(value) || 0);
}

function kernelResponseVector(cell, availableEnergy) {
  const entries = [...cell.chemicalContext.values()]
    .filter((item) => item?.chemical && item.amount > 0)
    .sort((left, right) => String(left.chemical.id).localeCompare(String(right.chemical.id)));
  const interactions = entries.map((entry) => [entry.chemical, null]);
  for (let left = 0; left < entries.length; left++) {
    for (let right = left + 1; right < entries.length; right++) {
      interactions.push([entries[left].chemical, entries[right].chemical]);
    }
  }
  const counts = new Map();
  const compatibility = [];
  const barrier = [];
  const deltaEnergy = [];
  const baseEnvironment = cell.getReactionEnvironment(null);
  const environment = Number.isFinite(availableEnergy)
    ? { ...baseEnvironment, availableEnergy }
    : baseEnvironment;
  for (const [left, right] of interactions.slice(0, 32)) {
    const result = left.interactionWith(right, environment);
    inc(counts, result.transitionKind || 'NO_OP');
    compatibility.push(result.compatibility || 0);
    barrier.push(result.barrier || 0);
    deltaEnergy.push(result.deltaE || 0);
  }
  const total = Math.max(1, compatibility.length);
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  return {
    vector: [
      ...CONVERGENCE_OPERATORS.map((operator) => (counts.get(operator) || 0) / total),
      mean(compatibility),
      mean(barrier),
      (mean(deltaEnergy) + 1) / 2,
    ],
    legalPct: pct(total - (counts.get('NO_OP') || 0), total),
    operators: sortedCounts(counts),
    compatibility: summarize(compatibility, 4),
    barrier: summarize(barrier, 4),
    deltaEnergy: summarize(deltaEnergy, 4),
  };
}

function structuralStateVector(cell) {
  const bondOrders = new Float64Array(3);
  const charges = new Float64Array(7);
  const degrees = new Float64Array(7);
  const sizes = new Float64Array(9);
  for (const item of cell.chemicalContext.values()) {
    const amount = Math.max(0, Number(item?.amount) || 0);
    const chemical = item?.chemical;
    if (!amount || !chemical) continue;
    sizes[Math.min(8, Math.max(0, chemical.nodes.length - 1))] += amount;
    const degree = new Uint8Array(chemical.nodes.length);
    for (const edge of chemical.edges) {
      bondOrders[Math.min(2, Math.max(0, Number(edge[2]) || 0))] += amount;
      if (degree[edge[0]] !== undefined) degree[edge[0]]++;
      if (degree[edge[1]] !== undefined) degree[edge[1]]++;
    }
    for (let index = 0; index < chemical.nodes.length; index++) {
      charges[Math.min(6, Math.max(0, Math.round(chemical.nodes[index].charge || 0) + 3))] += amount;
      degrees[Math.min(6, degree[index] || 0)] += amount;
    }
  }
  const normalized = (values) => {
    const total = values.reduce((sum, value) => sum + value, 0) || 1;
    return [...values].map((value) => value / total);
  };
  return [
    ...normalized(bondOrders),
    ...normalized(charges),
    ...normalized(degrees),
    ...normalized(sizes),
  ];
}

function reactionTrajectoryVector(cell, steps = 12) {
  const counts = new Map();
  const activation = [];
  const deltaEnergy = [];
  const extent = [];
  const initialStructure = structuralStateVector(cell);
  for (let step = 0; step < steps; step++) {
    cell.metrics.age = step * 6;
    const reaction = cell.requestReaction(null);
    inc(counts, reaction?.operator || 'NO_OP');
    if (!reaction) continue;
    activation.push(reaction.activation || 0);
    deltaEnergy.push(reaction.deltaE || 0);
    extent.push(reaction.extent || 0);
  }
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const finalStructure = structuralStateVector(cell);
  return {
    vector: [
      ...CONVERGENCE_OPERATORS.map((operator) => (counts.get(operator) || 0) / steps),
      activation.length / steps,
      mean(activation),
      (mean(deltaEnergy) + 1) / 2,
      clamp01(mean(extent)),
      clamp01(cell.chemicalContext.size / Cell.CHEMICAL_CAPACITY),
      ...finalStructure.map((value, index) => value - initialStructure[index]),
    ],
    successfulPct: pct(activation.length, steps),
    operators: sortedCounts(counts),
  };
}

function subtractVectors(vector, ...controls) {
  return vector.map((value, index) => (
    (Number(value) || 0) - controls.reduce((sum, control) => sum + (Number(control[index]) || 0), 0)
  ));
}

function scaleSourceToGeometry(source, volume, totalConcentration) {
  const entries = instantiateContext(source);
  const totalAmount = entries.reduce((sum, entry) => sum + Math.max(0, entry.amount), 0) || 1;
  const targetAmount = Math.max(0.000001, volume * totalConcentration);
  return entries.map((entry) => {
    const amount = (Math.max(0, entry.amount) / totalAmount) * targetAmount;
    return {
      molecule: entry.chemical.serialize(),
      amount,
      quantity: amount,
    };
  });
}

function geometryPerturbants(count, offset = 0) {
  return Array.from({ length: count }, (_, index) => {
    const chemical = new Chemical(`response-geometry-${offset + index}`);
    chemical.generateRandom(3 + ((offset + index * 5) % 7), { seed: 0x9f4a + (offset + index) * 4099 });
    return chemical.serialize();
  });
}

function trajectoryForGeometry(source, genotype, steps) {
  return reactionTrajectoryVector(makeConvergenceCell(source, genotype), steps).vector;
}

function controlledResponseVector(source, genotype, perturbants) {
  const vector = [];
  const steps = RESPONSE_GEOMETRY_CONTROL.trajectorySteps;
  for (const volume of RESPONSE_GEOMETRY_CONTROL.volumes) {
    for (const totalConcentration of RESPONSE_GEOMETRY_CONTROL.totalConcentrations) {
      const scaledSource = scaleSourceToGeometry(source, volume, totalConcentration);
      const sourceControl = trajectoryForGeometry(scaledSource, genotype, steps);
      for (const perturbant of perturbants) {
        const perturbantAmount = Math.max(0.000001, volume * RESPONSE_GEOMETRY_CONTROL.perturbantConcentration);
        const perturbantSource = [{ molecule: perturbant, amount: perturbantAmount, quantity: perturbantAmount }];
        const perturbantControl = trajectoryForGeometry(perturbantSource, genotype, steps);
        const exposed = trajectoryForGeometry([...scaledSource, ...perturbantSource], genotype, steps);
        vector.push(...subtractVectors(exposed, sourceControl, perturbantControl));
      }
    }
  }
  return vector;
}

function dbscan(vectors, epsilon, minPoints = 3) {
  const labels = new Array(vectors.length).fill(undefined);
  const neighbors = vectors.map((vector) => vectors
    .map((candidate, index) => ({ index, distance: pairDistance(vector, candidate) }))
    .filter((entry) => entry.distance <= epsilon)
    .map((entry) => entry.index));
  let clusterId = 0;

  for (let point = 0; point < vectors.length; point++) {
    if (labels[point] !== undefined) continue;
    if (neighbors[point].length < minPoints) {
      labels[point] = -1;
      continue;
    }
    labels[point] = clusterId;
    const queue = neighbors[point].filter((index) => index !== point);
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const candidate = queue[cursor];
      if (labels[candidate] === -1) labels[candidate] = clusterId;
      if (labels[candidate] !== undefined) continue;
      labels[candidate] = clusterId;
      if (neighbors[candidate].length >= minPoints) {
        for (const next of neighbors[candidate]) {
          if (!queue.includes(next)) queue.push(next);
        }
      }
    }
    clusterId++;
  }

  return labels.map((label) => label ?? -1);
}

function pairDistance(left, right) {
  const dimensions = Math.max(1, left.length, right.length);
  let squared = 0;
  for (let index = 0; index < dimensions; index++) {
    const delta = (Number(left[index]) || 0) - (Number(right[index]) || 0);
    squared += delta * delta;
  }
  return Math.sqrt(squared / dimensions);
}

function centroid(vectors) {
  if (!vectors.length) return [];
  return Array.from({ length: vectors[0].length }, (_, dimension) => (
    vectors.reduce((sum, vector) => sum + (Number(vector[dimension]) || 0), 0) / vectors.length
  ));
}

function clusterSummary(vectors, labels, sampleIds) {
  const clusterIds = [...new Set(labels.filter((label) => label >= 0))].sort((a, b) => a - b);
  const centroids = new Map(clusterIds.map((id) => [
    id,
    centroid(vectors.filter((_, index) => labels[index] === id)),
  ]));
  const uncertainty = [];
  for (let index = 0; index < vectors.length; index++) {
    const label = labels[index];
    if (label < 0) {
      uncertainty.push(1);
      continue;
    }
    if (clusterIds.length < 2) {
      uncertainty.push(0);
      continue;
    }
    const own = pairDistance(vectors[index], centroids.get(label));
    const nearestOther = Math.min(...clusterIds
      .filter((id) => id !== label)
      .map((id) => pairDistance(vectors[index], centroids.get(id))));
    uncertainty.push(clamp01(1 - (nearestOther - own) / Math.max(1e-9, nearestOther)));
  }
  return {
    clusterCount: clusterIds.length,
    noiseCount: labels.filter((label) => label < 0).length,
    clusters: clusterIds.map((id) => ({
      id,
      size: labels.filter((label) => label === id).length,
      samples: sampleIds.filter((_, index) => labels[index] === id),
    })),
    uncertainty: summarize(uncertainty, 3),
  };
}

function responseStructure(vectors, sampleIds) {
  const pairDistances = pairwiseRmsDistances(vectors);
  const k = Math.min(3, Math.max(1, vectors.length - 1));
  const knnDistances = vectors.map((vector, index) => vectors
    .map((candidate, candidateIndex) => candidateIndex === index ? Infinity : pairDistance(vector, candidate))
    .sort((a, b) => a - b)[k - 1] || 0);
  const epsilons = [0.2, 0.3, 0.4].map((q) => quantile(pairDistances, q));
  const clusterCandidates = epsilons.map((epsilon) => ({
    epsilon: +epsilon.toFixed(5),
    ...clusterSummary(vectors, dbscan(vectors, epsilon), sampleIds),
  }));
  const q75 = quantile(knnDistances, 0.75);
  const q25 = quantile(knnDistances, 0.25);
  const noveltyThreshold = Math.max(quantile(knnDistances, 0.9), q75 + (q75 - q25) * 1.5);
  return {
    samples: vectors.length,
    dimensions: vectors[0]?.length || 0,
    continuous: vectorDispersion(vectors),
    localDensity: summarize(knnDistances, 5),
    noveltyThreshold: +noveltyThreshold.toFixed(5),
    novelSamples: sampleIds.filter((_, index) => knnDistances[index] > noveltyThreshold),
    clusterCandidates,
  };
}

function projectionResponse(source, genotype, contract) {
  const cell = makeConvergenceCell(source, genotype);
  const ecology = Array.from(cell.getChemicalEcologyDescriptor(true));
  cell.updateDescriptor(true);
  return {
    cell,
    c64: ecology,
    descriptor8: descriptorBytes(cell).map((value) => value / 255),
    receptors: Array.from({ length: 4 }, (_, index) => cell.evaluateChemicalReceptor(contract, index)),
    amountSaturation: summarize(source.map((item) => item.amount / (item.amount + 8)), 4),
  };
}

function fixedGenotypeBehavior(source, genotypeHex, contract, contextMode, steps = 24) {
  ChemicalRegistry.clear();
  const flower = new Flower(Genotype.fromHexString(genotypeHex), {
    contextSource: instantiateContext(source),
    contextMode,
    contextFluxRate: 0.08,
  });
  for (let step = 0; step < steps; step++) flower.grow();
  const graph = flower.getGraphData();
  const descriptorMeans = Array.from({ length: 8 }, (_, index) => (
    flower.cells.reduce((sum, cell) => sum + cell.getDescriptorByte(index) / 255, 0)
      / Math.max(1, flower.cells.length)
  ));
  const receptorMeans = Array.from({ length: 4 }, (_, index) => (
    flower.cells.reduce((sum, cell) => sum + cell.evaluateChemicalReceptor(contract, index), 0)
      / Math.max(1, flower.cells.length)
  ));
  const reactedCells = flower.cells.filter((cell) => cell.lastReaction).length;
  return [
    clamp01(flower.cells.length / 128),
    clamp01((graph.links?.length || 0) / 384),
    clamp01((graph.indices?.length || 0) / (256 * 3)),
    clamp01(reactedCells / Math.max(1, flower.cells.length)),
    ...descriptorMeans,
    ...receptorMeans,
  ];
}

async function chemistryConvergenceAudit() {
  return withSeed(0xc011a95e, async () => {
    const genotype = new Genotype();
    const genotypeHex = genotype.toHexString();
    const contract = compileGeneContract(genotype.genes[0], 0);
    const seeds = Array.from({ length: 12 }, (_, index) => 1009 + index * 7919);
    const variants = [];
    const moleculeTraits = [];

    for (const variant of CONVERGENCE_CONTEXT_VARIANTS) {
      const layers = {
        traitMoments: [],
        permissiveKernel: [],
        runtimeKernel: [],
        runtimeTrajectory: [],
        c64: [],
        descriptor8: [],
        receptors: [],
        fixedGenotype: [],
      };
      const legalPct = { permissive: [], runtime: [], trajectory: [] };
      const amountSaturation = [];

      for (let index = 0; index < seeds.length; index++) {
        const source = buildConvergenceContext(seeds[index], variant);
        if (variant === CONVERGENCE_CONTEXT_VARIANTS[0]) {
          for (const item of instantiateContext(source)) moleculeTraits.push(item.chemical.getTraitVector());
        }
        layers.traitMoments.push(weightedTraitMoments(source));
        const projection = projectionResponse(source, genotype, contract);
        layers.c64.push(projection.c64);
        layers.descriptor8.push(projection.descriptor8);
        layers.receptors.push(projection.receptors);
        amountSaturation.push(...source.map((item) => item.amount / (item.amount + 8)));

        const permissiveKernel = kernelResponseVector(projection.cell, 1);
        const runtimeKernel = kernelResponseVector(projection.cell);
        const trajectory = reactionTrajectoryVector(makeConvergenceCell(source, genotype));
        layers.permissiveKernel.push(permissiveKernel.vector);
        layers.runtimeKernel.push(runtimeKernel.vector);
        layers.runtimeTrajectory.push(trajectory.vector);
        legalPct.permissive.push(permissiveKernel.legalPct);
        legalPct.runtime.push(runtimeKernel.legalPct);
        legalPct.trajectory.push(trajectory.successfulPct);

        if (index < 6) {
          layers.fixedGenotype.push(fixedGenotypeBehavior(
            source,
            genotypeHex,
            contract,
            variant.contextMode,
          ));
        }
      }

      variants.push({
        id: variant.id,
        species: variant.species,
        contextMode: variant.contextMode,
        amountSaturation: summarize(amountSaturation, 4),
        legalReactionPct: Object.fromEntries(
          Object.entries(legalPct).map(([key, values]) => [key, summarize(values, 2)]),
        ),
        levels: {
          descriptor8: summarize(layers.descriptor8.flat(), 4),
          receptors: summarize(layers.receptors.flat(), 4),
        },
        responseDistanceCorrelation: {
          c64: distanceRankCorrelation(layers.runtimeTrajectory, layers.c64),
          descriptor8: distanceRankCorrelation(layers.runtimeTrajectory, layers.descriptor8),
          receptors: distanceRankCorrelation(layers.runtimeTrajectory, layers.receptors),
          fixedGenotype: distanceRankCorrelation(layers.runtimeTrajectory, layers.fixedGenotype),
        },
        layers: Object.fromEntries(
          Object.entries(layers).map(([key, vectors]) => [key, vectorDispersion(vectors)]),
        ),
      });
    }

    return {
      moleculeTraits: vectorDispersion(moleculeTraits),
      variants,
    };
  });
}

async function responseGeometryAudit() {
  return withSeed(0x6e0a37, async () => {
    const genotype = new Genotype();
    const sampleSeeds = Array.from({ length: 16 }, (_, index) => 2003 + index * 3571);
    const calibrationPerturbants = geometryPerturbants(RESPONSE_GEOMETRY_CONTROL.calibrationPerturbants, 0);
    const heldOutPerturbants = geometryPerturbants(RESPONSE_GEOMETRY_CONTROL.heldOutPerturbants, 100);
    const calibrationVectors = [];
    const heldOutVectors = [];
    const sampleIds = [];

    for (const seed of sampleSeeds) {
      const source = buildConvergenceContext(seed, { generator: 'inventory-v2' });
      sampleIds.push(`context-${seed}`);
      calibrationVectors.push(controlledResponseVector(source, genotype, calibrationPerturbants));
      heldOutVectors.push(controlledResponseVector(source, genotype, heldOutPerturbants));
    }

    return {
      version: RESPONSE_GEOMETRY_VERSION,
      controls: {
        volumes: RESPONSE_GEOMETRY_CONTROL.volumes,
        totalConcentrations: RESPONSE_GEOMETRY_CONTROL.totalConcentrations,
        perturbantConcentration: RESPONSE_GEOMETRY_CONTROL.perturbantConcentration,
        trajectorySteps: RESPONSE_GEOMETRY_CONTROL.trajectorySteps,
        contrast: 'exposed minus source-only control minus perturbant-only control at matching volume and concentration',
        calibrationPerturbants: calibrationPerturbants.length,
        heldOutPerturbants: heldOutPerturbants.length,
      },
      calibration: responseStructure(calibrationVectors, sampleIds),
      heldOut: responseStructure(heldOutVectors, sampleIds),
      calibrationHeldOutDistanceCorrelation: distanceRankCorrelation(calibrationVectors, heldOutVectors),
    };
  });
}

async function contextPaletteAudit() {
  return withSeed(0x51ade, async () => {
    const seeds = [11, 22, 33, 44, 55, 66, 77, 88, 99, 111, 222, 333];
    const genotypeHex = new Genotype().toHexString();
    const palettes = seeds.map((seed) => {
      ChemicalRegistry.clear();
      const flower = new Flower(Genotype.fromHexString(genotypeHex), {
        contextSource: buildGeneratedContext(seed),
        contextMode: 'autoinject',
        contextFluxRate: 0.08,
      });
      for (let step = 0; step < 24; step++) flower.grow();
      const total = Math.max(1, flower.cells.length);
      const color = flower.cells.reduce((sum, cell) => {
        const metabolic = cell.getColor().metabolic;
        sum[0] += metabolic[0] || 0;
        sum[1] += metabolic[1] || 0;
        sum[2] += metabolic[2] || 0;
        return sum;
      }, [0, 0, 0]).map((channel) => channel / total);
      const dominant = color.indexOf(Math.max(...color));
      const value = Math.max(...color);
      const minimum = Math.min(...color);
      return {
        seed,
        cells: flower.cells.length,
        color: color.map((channel) => +channel.toFixed(3)),
        hue: +rgbToHue(color).toFixed(3),
        saturation: +(value > 0 ? (value - minimum) / value : 0).toFixed(3),
        value: +value.toFixed(3),
        dominant: ['red', 'green', 'blue'][dominant],
      };
    });
    let minDistance = Infinity;
    for (let i = 0; i < palettes.length; i++) {
      for (let j = i + 1; j < palettes.length; j++) {
        minDistance = Math.min(minDistance, rgbDistance(palettes[i].color, palettes[j].color));
      }
    }
    return {
      palettes,
      uniqueDominantChannels: new Set(palettes.map((entry) => entry.dominant)).size,
      minColorDistance: +minDistance.toFixed(3),
      hueSectors: [...new Set(palettes.map((entry) => Math.floor(entry.hue * 12) % 12))].sort((a, b) => a - b),
      saturation: summarize(palettes.map((entry) => entry.saturation)),
      value: summarize(palettes.map((entry) => entry.value)),
    };
  });
}

async function runFlowerScenario({ name, seed, warmupSteps, auditSteps, maxCells = 750 }) {
  return withSeed(seed, async () => {
    const audit = createAuditBucket();
    const restore = installAuditInstrumentation(audit);
    const flower = buildOrganicFlower();

    try {
      for (let i = 0; i < warmupSteps; i++) {
        await flower.grow();
        if (flower.cells.length > maxCells) break;
      }
      for (let i = 0; i < auditSteps; i++) {
        await flower.grow();
        if (flower.cells.length > maxCells) break;
      }
    } finally {
      restore();
    }

    const graphData = flower.getGraphData();
    const tissueSignatures = collectTissueSignatures(flower.graph);

    return {
      name,
      seed,
      age: flower.age,
      cells: flower.cells.length,
      cappedAt: flower.cells.length > maxCells ? maxCells : null,
      descriptors: descriptorSummary(flower.cells),
      descriptorCollapse: collapseStats(flower.cells),
      colors: colorSummary(flower.cells, graphData),
      colorDominance: colorDominanceSummary(flower.cells),
      graph: graphStats(flower.graph),
      projection: {
        nodes: graphData.nodes.length,
        links: graphData.links.length,
        triangles: graphData.indices.length / 3,
      },
      tissueSignatures: topEntries(tissueSignatures, 16),
      vm: {
        opcodes: topEntries(audit.vm.opcodes, 16),
        gcReads: sortedCounts(audit.vm.gcReads),
        gcValues: summarize(audit.vm.gcValues, 1),
        gaActions: sortedCounts(audit.vm.gaActions),
        ggMatches: topEntries(audit.vm.ggMatches, 16),
        ggActions: topEntries(audit.vm.ggActions, 16),
      },
      expression: {
        expressionProgressPct: +flower.getExpressionProgress().toFixed(1),
        activeGenes: activeGeneSummary(flower),
        executedGeneRuns: topEntries(audit.expression.geneRuns, 16),
        staticOpcodesPerRun: summarize(audit.expression.staticOpcodesPerRun, 1),
        instructionsPerRun: summarize(audit.expression.instructionsPerRun, 1),
        effectsPerRun: summarize(audit.expression.effectsPerRun, 1),
        effectlessRunPct: pct(
          audit.expression.effectsPerRun.filter((count) => count === 0).length,
          audit.expression.effectsPerRun.length,
        ),
      },
      hypergraph: {
        requestedLocalSignatures: topEntries(audit.hypergraph.requestedLocalSignatures, 16),
        rewriteClasses: sortedCounts(audit.hypergraph.rewriteClasses),
        accepted: topEntries(audit.hypergraph.accepted, 12),
        rejected: topEntries(audit.hypergraph.rejected, 12),
        deltas: summarizeDeltas(audit.hypergraph.deltas),
      },
      growthControl: growthControlSummary(flower, audit),
    };
  });
}

function collapseStats(cells) {
  const denominator = Math.max(1, cells.length);
  return Object.fromEntries(
    DESCRIPTOR_LABELS.map((label, index) => {
      const active = cells.filter((cell) => cell.getDescriptorByte(index) / 255 > 0.1).length;
      const saturated = cells.filter((cell) => cell.getDescriptorByte(index) / 255 > 0.8).length;
      return [label, {
        activePct: +((active / denominator) * 100).toFixed(1),
        saturatedPct: +((saturated / denominator) * 100).toFixed(1),
      }];
    }),
  );
}

function summarizeDeltas(deltas) {
  if (deltas.length === 0) return {};
  const fields = ['dVertices', 'dHyperedges', 'dOpenPairs', 'dClosedPairs', 'dOverboundPairs'];
  return Object.fromEntries(fields.map((field) => [field, summarize(deltas.map((delta) => delta[field]), 2)]));
}

function sumObjectValues(object) {
  return Object.values(object || {}).reduce((sum, value) => sum + value, 0);
}

function growthControlSummary(flower, audit) {
  const ggRequests = sumObjectValues(sortedCounts(audit.vm.ggMatches));
  const rewriteAttempts = audit.hypergraph.deltas.length;
  const accepted = rewriteAttempts - (audit.hypergraph.rewriteClasses.get('no-op') || 0);
  return {
    ggRequests,
    rewriteAttempts,
    gatedRewritePct: pct(ggRequests - rewriteAttempts, ggRequests),
    acceptedRewritePct: pct(accepted, rewriteAttempts),
    growthPotential: summarize(flower.cells.map((cell) => cell.getGrowthPotential()), 3),
  };
}

function traceGeneratedGenes({ seed, count = 1000, descriptorProfile }) {
  return withSeed(seed, async () => {
    const opcodes = new Map();
    const executedOpcodes = new Map();
    const finalOpcodes = new Map();
    const actionCounts = new Map();
    const instructionsPerGene = [];
    const matches = new Map();
    const actions = new Map();
    const gaActions = new Map();
    const gcReads = new Map();
    const gcValues = [];

    for (let i = 0; i < count; i++) {
      const gene = new Gene(34);
      const ops = gene.sequence.match(/../g) || [];
      for (const op of ops) inc(opcodes, op);
      inc(finalOpcodes, ops[ops.length - 1] || 'none');

      let effects = 0;
      const contract = compileGeneContract(gene, i);
      const fakeCell = {
        id: 0,
        getDescriptorByte(index) {
          return descriptorProfile[index] || 0;
        },
        getTopologyByte(index) {
          return descriptorProfile[8 + index] || 0;
        },
        evaluateChemicalReceptor(activeContract, lobeIndex) {
          const lobe = activeContract?.receptorLobes?.[Math.abs(Math.floor(lobeIndex)) % 4];
          if (!lobe) return 0;
          const distance = lobe.target.reduce((sum, target, index) => {
            const observed = (descriptorProfile[index] || 0) / 255;
            return sum + (target - observed) ** 2;
          }, 0) / Math.max(1, lobe.target.length);
          const bandwidth = Math.max(0.04, activeContract.receptorBandwidth || 0.2);
          return Math.exp(-distance / (2 * bandwidth * bandwidth));
        },
        modifyGraph(payload) {
          effects++;
          inc(matches, payload.args.match);
          inc(actions, payload.args.action);
        },
        requestReaction(request) {
          effects++;
          const bias = request.bondDeltaBias > 0 ? 'form' : 'break';
          inc(gaActions, `${bias}.lobe${request.lobeIndex}.order${request.bondOrderPreference}`);
        },
      };

      const vm = new GeneVM(fakeCell);
      let executed = 0;
      const originalExecute = vm.executeOpcode.bind(vm);
      vm.executeOpcode = (opcode) => {
        executed++;
        inc(executedOpcodes, opcode);
        if (opcode === 'GC') {
          const index = Math.floor(Math.abs(vm.reg.X)) % 8;
          if (vm.reg.F) {
            inc(gcReads, TOPOLOGY_LABELS[index] || `topology.${index}`);
            gcValues.push(fakeCell.getTopologyByte(index));
          } else {
            const lobeIndex = index % 4;
            inc(gcReads, `receptor.lobe${lobeIndex}`);
            gcValues.push(Math.round(255 * fakeCell.evaluateChemicalReceptor(contract, lobeIndex)));
          }
        }
        return originalExecute(opcode);
      };
      vm.run(gene, contract);
      instructionsPerGene.push(executed);
      inc(actionCounts, effects);
    }

    return {
      seed,
      sampledGenes: count,
      opcodes: sortedCounts(opcodes),
      executedOpcodes: sortedCounts(executedOpcodes),
      finalOpcodes: sortedCounts(finalOpcodes),
      instructionsPerGene: summarize(instructionsPerGene, 1),
      effectsPerGene: sortedCounts(actionCounts),
      effectlessPct: pct([...actionCounts.entries()].find(([effects]) => effects === 0)?.[1] || 0, count),
      gcReads: sortedCounts(gcReads),
      gcValues: summarize(gcValues, 1),
      ggMatches: topEntries(matches, 16),
      ggActions: topEntries(actions, 16),
      gaActions: sortedCounts(gaActions),
    };
  });
}

function collectChemicalPropertySample({ seed, count = 1000 }) {
  return withSeed(seed, async () => {
    const props = {
      reactivity: [],
      stiffness: [],
      polarity: [],
      stability: [],
      penetrability: [],
      signalPotential: [],
      energyDensity: [],
    };
    const traitLabels = [
      'mass', 'rigidity', 'mobility', 'energy', 'field', 'reactivity', 'permeability', 'persistence',
      'freeValence', 'strain', 'motifEntropy', 'motifDominance', 'exposedPolarity', 'neutrality',
      'reactiveSites', 'opticalDensity',
    ];
    const formalTraits = Object.fromEntries(traitLabels.map((label) => [label, []]));
    const optical = { hue: [], saturation: [], value: [], edgeDifferentiation: [] };
    const hueBins = new Map();
    const absorptionBands = Array.from({ length: 6 }, () => []);
    const atomTypes = new Set();
    const valences = new Set();
    const electronegativities = new Set();
    const radii = new Set();
    const bondOrders = new Set();
    const charges = new Set();
    const chiralities = new Set();
    const candidateOperators = new Map();
    const selectedOperators = new Map();
    const chemicals = [];

    for (let i = 0; i < count; i++) {
      const chemical = buildRandomChemical(i);
      chemicals.push(chemical);
      const molecular = chemical.deriveMolecularProperties();
      for (const key of Object.keys(props)) props[key].push(molecular[key] || 0);
      const traits = chemical.getTraitVector();
      traitLabels.forEach((label, index) => formalTraits[label].push(traits[index] || 0));
      const projection = chemical.getRenderProjection();
      optical.hue.push(projection.hue || 0);
      optical.saturation.push(projection.saturation || 0);
      optical.value.push(projection.value || 0);
      optical.edgeDifferentiation.push(projection.edgeDifferentiation || 0);
      if ((projection.saturation || 0) > 0.1) inc(hueBins, Math.min(11, Math.floor((projection.hue || 0) * 12)));
      projection.absorptionBands.forEach((value, index) => absorptionBands[index].push(value || 0));
      for (const node of chemical.nodes) {
        atomTypes.add(node.type);
        valences.add(Chemical.extractValence(node.type));
        electronegativities.add(Chemical.extractEN(node.type));
        radii.add(Chemical.extractRadius(node.type));
        charges.add(node.charge || 0);
        chiralities.add(node.chirality || 0);
      }
      for (const edge of chemical.edges) bondOrders.add(1 + (edge[2] || 0));
    }

    const environment = { temperatureK: 298.15, availableEnergy: 0.5 };
    const pairCount = Math.min(128, Math.max(0, chemicals.length - 1));
    for (let i = 0; i < pairCount; i++) {
      const left = chemicals[i];
      const right = chemicals[(i * 17 + 1) % chemicals.length];
      const candidates = left._enumerateInteractionCandidates(right, environment);
      for (const operator of new Set(candidates.map((candidate) => candidate.operator))) {
        inc(candidateOperators, operator);
      }
      if (i < 32) inc(selectedOperators, left.interactionWith(right, environment).transitionKind);
    }

    const traitCorrelations = [];
    for (let left = 0; left < traitLabels.length; left++) {
      for (let right = left + 1; right < traitLabels.length; right++) {
        const value = correlation(formalTraits[traitLabels[left]].map((sample, index) => [
          sample,
          formalTraits[traitLabels[right]][index],
        ]));
        if (Math.abs(value) >= 0.85) traitCorrelations.push({
          left: traitLabels[left],
          right: traitLabels[right],
          correlation: +value.toFixed(3),
        });
      }
    }
    traitCorrelations.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
    const transitions = chemicals.flatMap((chemical) => chemical.getRenderProjection().spectralParameters?.transitions || []);
    const visibleTransitions = transitions.filter((transition) => transition.gap >= 1239.841984 / 700 && transition.gap <= 1239.841984 / 400);
    const transparentMolecules = chemicals.filter((chemical) => (
      !(chemical.getRenderProjection().spectralParameters?.transitions || []).some((transition) => (
        transition.gap >= 1239.841984 / 700 && transition.gap <= 1239.841984 / 400
      ))
    )).length;

    return {
      seed,
      sampledChemicals: count,
      properties: Object.fromEntries(Object.entries(props).map(([key, values]) => [key, summarize(values)])),
      formalTraits: Object.fromEntries(Object.entries(formalTraits).map(([key, values]) => [key, summarize(values)])),
      optical: Object.fromEntries(Object.entries(optical).map(([key, values]) => [key, summarize(values)])),
      hueSectors: Object.fromEntries(Array.from({ length: 12 }, (_, index) => [index, hueBins.get(index) || 0])),
      highTraitCorrelations: traitCorrelations,
      orbitalSpectrum: {
        transitions: transitions.length,
        visibleTransitions: visibleTransitions.length,
        transparentMolecules,
        gapEv: summarize(transitions.map((transition) => transition.gap), 3),
        oscillatorStrength: summarize(transitions.map((transition) => transition.oscillatorStrength), 3),
      },
      absorptionBands: absorptionBands.map((values, index) => ({ index, ...summarize(values) })),
      reachability: {
        uniqueAtomTypes: atomTypes.size,
        valences: [...valences].sort((a, b) => a - b),
        electronegativity: summarize([...electronegativities]),
        radius: summarize([...radii]),
        bondOrders: [...bondOrders].sort((a, b) => a - b),
        charges: [...charges].sort((a, b) => a - b),
        chiralities: [...chiralities].sort((a, b) => a - b),
      },
      reactionOperators: {
        candidatePairPresence: sortedCounts(candidateOperators),
        selected: sortedCounts(selectedOperators),
      },
    };
  });
}

function buildRandomChemical(index) {
  const chemical = new Chemical(`audit_generated_${index}`);
  chemical.generateRandom(2 + Math.floor(Math.random() * 8));
  return ChemicalRegistry.register(chemical);
}

function syntheticProjectionCapAudit({
  linkDistance = PHYSICS_CONFIG.linkDistance,
  minLength = PHYSICS_CONFIG.minRelaxedEdgeLength,
  maxLength = PHYSICS_CONFIG.maxRelaxedEdgeLength,
  tolerance = PHYSICS_CONFIG.edgeConstraintTolerance,
} = {}) {
  const graphData = {
    nodes: [
      { id: 0, x: 0, y: 0, z: 0 },
      { id: 1, x: linkDistance, y: 0, z: 0 },
      { id: 2, x: linkDistance * 2.5, y: 0, z: 0 },
      { id: 3, x: 0, y: linkDistance * 3, z: 0 },
    ],
    links: [
      { source: 0, target: 1 },
      { source: 1, target: 2 },
      { source: 0, target: 3 },
    ],
    indices: [0, 1, 2],
  };
  const nodesById = new Map(graphData.nodes.map((node) => [node.id, node]));
  const lengths = graphData.links.map((link) => {
    const a = nodesById.get(link.source);
    const b = nodesById.get(link.target);
    return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0), (a.z || 0) - (b.z || 0));
  });
  const segmentLengths = lengths.flatMap((length) => {
    const segments = Math.max(1, Math.ceil(length / maxLength));
    return Array.from({ length: segments }, () => length / segments);
  });
  const relaxedNodes = graphData.nodes.map((node) => ({ ...node }));
  const relaxation = constrainEdgeLengths(relaxedNodes, graphData.links, { minLength, maxLength });
  const relaxedNodesById = new Map(relaxedNodes.map((node) => [node.id, node]));
  const relaxedLengths = graphData.links.map((link) => {
    const a = relaxedNodesById.get(link.source);
    const b = relaxedNodesById.get(link.target);
    return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0), (a.z || 0) - (b.z || 0));
  });
  return {
    minLength,
    maxLength,
    edgeLengths: summarize(lengths, 2),
    outsideBand: lengths.filter((length) => length < minLength || length > maxLength).length,
    displaySegmentsNeeded: lengths.reduce((sum, length) => sum + Math.max(1, Math.ceil(length / maxLength)), 0),
    maxDisplaySegmentLength: summarize(segmentLengths, 2)?.max || 0,
    relaxation,
    relaxedEdgeLengths: summarize(relaxedLengths, 2),
    capSatisfied: segmentLengths.every((length) => length <= maxLength),
    relaxationBandSatisfied: relaxedLengths.every(
      (length) => length >= minLength - tolerance && length <= maxLength + tolerance,
    ),
  };
}

function dominantShare(counts) {
  const entries = Object.entries(counts || {});
  const total = entries.reduce((sum, [, value]) => sum + value, 0);
  if (total === 0) return null;
  const [key, value] = entries.sort((a, b) => b[1] - a[1])[0];
  return { key, value, pct: pct(value, total) };
}

function buildFindings(report) {
  const findings = [];
  const convergence = report.chemistryConvergenceAudit;
  const currentContext = convergence?.variants?.find((variant) => variant.id.startsWith('current-'));
  if (convergence?.moleculeTraits?.effectiveRank < 4) {
    findings.push({
      area: 'chemistry-convergence',
      signal: 'H2 formal molecule traits are low-rank',
      detail: `effective rank is ${convergence.moleculeTraits.effectiveRank} across 16 traits`,
    });
  }
  if (currentContext?.layers?.traitMoments?.cosine?.avg > 0.99) {
    findings.push({
      area: 'chemistry-convergence',
      signal: 'H1 equal-species generation averages contexts together',
      detail: `mean context trait cosine is ${currentContext.layers.traitMoments.cosine.avg}`,
    });
  }
  if (currentContext?.amountSaturation?.min > 0.95) {
    findings.push({
      area: 'chemistry-convergence',
      signal: 'H3 context amounts saturate reaction and receptor scoring',
      detail: `amount/(amount+8) is ${currentContext.amountSaturation.min}-${currentContext.amountSaturation.max}`,
    });
  }
  if (currentContext?.layers?.runtimeTrajectory?.effectiveRank < 2) {
    findings.push({
      area: 'chemistry-convergence',
      signal: 'H4 selected reaction trajectories are low-rank',
      detail: `effective rank is ${currentContext.layers.runtimeTrajectory.effectiveRank}`,
    });
  }
  if (currentContext?.levels?.receptors?.min === currentContext?.levels?.receptors?.max) {
    findings.push({
      area: 'chemistry-convergence',
      signal: 'H5 receptor projection erases generated-context differences',
      detail: `all fixed-contract receptor outputs are ${currentContext.levels.receptors.min}`,
    });
  }
  if (Math.abs(currentContext?.responseDistanceCorrelation?.c64 || 0) < 0.2) {
    findings.push({
      area: 'chemistry-convergence',
      signal: 'H5 C64 distance does not track reaction-trajectory distance',
      detail: `Spearman correlation is ${currentContext?.responseDistanceCorrelation?.c64 || 0}`,
    });
  }
  for (const [trait, summary] of Object.entries(report.chemicalSample.formalTraits || {})) {
    if (!summary || summary.p90 - summary.p10 >= 0.05) continue;
    findings.push({
      area: 'chemistry',
      signal: 'formal trait distribution collapse',
      detail: `${trait} p10-p90 range is ${summary.p10}-${summary.p90}`,
    });
  }
  const missingHueSectors = Object.entries(report.chemicalSample.hueSectors || {})
    .filter(([, count]) => count <= 0)
    .map(([sector]) => sector);
  if (missingHueSectors.length) {
    findings.push({
      area: 'molecular-spectrum',
      signal: 'chemical population does not cover visible hue sectors',
      detail: `missing 12-sector bins ${missingHueSectors.join(', ')}`,
    });
  }
  const molecularSaturation = report.chemicalSample.optical?.saturation;
  if (molecularSaturation && molecularSaturation.p90 < 0.65) {
    findings.push({
      area: 'molecular-spectrum',
      signal: 'chemical population lacks rich chroma',
      detail: `p90 saturation is ${molecularSaturation.p90}`,
    });
  }
  const edgeDifferentiation = report.chemicalSample.optical?.edgeDifferentiation;
  if (edgeDifferentiation && (edgeDifferentiation.min > 0.05 || edgeDifferentiation.max < 0.35)) {
    findings.push({
      area: 'molecular-spectrum',
      signal: 'edge differentiation range is compressed',
      detail: `endpoint range is ${edgeDifferentiation.min}-${edgeDifferentiation.max}`,
    });
  }
  const reachability = report.chemicalSample.reachability || {};
  const missingReachability = [];
  if ((reachability.valences || []).length < 4) missingReachability.push('valence');
  if ((reachability.bondOrders || []).length < 3) missingReachability.push('bond order');
  if (!(reachability.charges || []).includes(-1) || !(reachability.charges || []).includes(1)) missingReachability.push('formal charge');
  if (missingReachability.length) {
    findings.push({
      area: 'chemistry',
      signal: 'generated structural field not fully reachable',
      detail: `missing sampled ${missingReachability.join(', ')}`,
    });
  }
  const expectedOperators = ['BOND_FORM', 'SYNTHESIS', 'EXCHANGE', 'CHARGE_TRANSFER', 'BOND_BREAK', 'FRAGMENTATION'];
  const candidateOperators = report.chemicalSample.reactionOperators?.candidatePairPresence || {};
  const missingOperators = expectedOperators.filter((operator) => !candidateOperators[operator]);
  if (missingOperators.length) {
    findings.push({
      area: 'chemistry',
      signal: 'reaction operator unreachable in sample',
      detail: missingOperators.join(', '),
    });
  }
  const staticGc = dominantShare(report.geneSample.gcReads);
  if (staticGc?.pct > 70) {
    findings.push({
      area: 'genotype-vm',
      signal: 'descriptor sensing skew in generated gene execution',
      detail: `GC reads ${staticGc.key} ${staticGc.pct}% of the time in generated-gene samples`,
    });
  }

  for (const scenario of report.scenarios) {
    if (scenario.cappedAt) {
      findings.push({
        area: 'growth-envelope',
        scenario: scenario.name,
        signal: 'audit cell cap reached',
        detail: `scenario exceeded ${scenario.cappedAt} cells by age ${scenario.age}`,
      });
    }

    const structuralDominance = dominantShare(scenario.colorDominance?.structural || {});
    if (scenario.cells >= 24 && structuralDominance?.pct > 75) {
      findings.push({
        area: 'cell-color',
        scenario: scenario.name,
        signal: 'structural color channel collapse',
        detail: `${structuralDominance.key} is dominant for ${structuralDominance.pct}% of cells`,
      });
    }

    const alpha = scenario.colors.alpha;
    if (scenario.cells >= 24 && alpha && alpha.p10 > 0.92) {
      findings.push({
        area: 'cell-color',
        scenario: scenario.name,
        signal: 'face opacity too high',
        detail: `face alpha p10 is ${alpha.p10}`,
      });
    }

    if (alpha && alpha.p90 < 0.65) {
      findings.push({
        area: 'cell-color',
        scenario: scenario.name,
        signal: 'face opacity too low',
        detail: `face alpha p90 is ${alpha.p90}`,
      });
    }

    if (scenario.cells >= 24 && alpha && alpha.max - alpha.min < 0.15) {
      findings.push({
        area: 'cell-color',
        scenario: scenario.name,
        signal: 'opacity range collapse',
        detail: `alpha range is only ${(alpha.max - alpha.min).toFixed(3)}`,
      });
    }

    const saturation = scenario.colors.metabolicSaturation;
    if (scenario.cells >= 24 && saturation && saturation.p90 < 0.28) {
      findings.push({
        area: 'cell-color',
        scenario: scenario.name,
        signal: 'metabolic saturation collapse',
        detail: `p90 saturation is ${saturation.p90}`,
      });
    }

    const value = scenario.colors.metabolicValue;
    if (value && value.p50 > 0.95) {
      findings.push({
        area: 'cell-color',
        scenario: scenario.name,
        signal: 'metabolic value clipping',
        detail: `median metabolic value is ${value.p50}`,
      });
    }
    if (scenario.cells >= 24 && value && value.p90 - value.p10 < 0.18) {
      findings.push({
        area: 'cell-color',
        scenario: scenario.name,
        signal: 'metabolic value range collapse',
        detail: `value p10-p90 range is ${value.p10}-${value.p90}`,
      });
    }

    const rootValueCorrelation = Math.abs(scenario.colors.metabolicRootValueCorrelation || 0);
    if (scenario.cells >= 24 && rootValueCorrelation > 0.55) {
      findings.push({
        area: 'cell-color',
        scenario: scenario.name,
        signal: 'metabolic value follows root distance',
        detail: `abs correlation is ${rootValueCorrelation}`,
      });
    }

    const rootHueCorrelation = Math.abs(scenario.colors.metabolicHueRootCorrelation || 0);
    if (scenario.cells >= 24 && rootHueCorrelation > 0.45) {
      findings.push({
        area: 'cell-color',
        scenario: scenario.name,
        signal: 'metabolic hue follows root distance',
        detail: `abs correlation is ${rootHueCorrelation}`,
      });
    }

    const edgeAlpha = scenario.colors.edgeAlpha;
    if (scenario.cells >= 24 && edgeAlpha && edgeAlpha.p10 > 0.96) {
      findings.push({
        area: 'cell-color',
        scenario: scenario.name,
        signal: 'edge opacity too high',
        detail: `edge alpha median is ${edgeAlpha.p50}`,
      });
    }
    if (edgeAlpha && edgeAlpha.p50 < 0.12) {
      findings.push({
        area: 'cell-color',
        scenario: scenario.name,
        signal: 'edge opacity too low',
        detail: `edge alpha median is ${edgeAlpha.p50}`,
      });
    }

    const liveGc = dominantShare(scenario.vm.gcReads);
    if (liveGc?.pct > 80) {
      findings.push({
        area: 'vm-cell',
        scenario: scenario.name,
        signal: 'live descriptor sensing collapse',
        detail: `GC reads ${liveGc.key} ${liveGc.pct}% of the time during growth`,
      });
    }

    const energy = scenario.descriptorCollapse.energy;
    if (energy?.saturatedPct > 95) {
      findings.push({
        area: 'chemistry-cell',
        scenario: scenario.name,
        signal: 'energy descriptor saturation',
        detail: `${energy.saturatedPct}% of cells have energy above 80% of byte range`,
      });
    }

    const totalRewrites = Object.values(scenario.hypergraph.rewriteClasses).reduce((sum, value) => sum + value, 0);
    const noOpPct = pct(scenario.hypergraph.rewriteClasses['no-op'] || 0, totalRewrites);
    if (noOpPct > 80) {
      findings.push({
        area: 'vm-hypergraph',
        scenario: scenario.name,
        signal: 'rewrite request rejection/no-op dominance',
        detail: `${noOpPct}% of procedural rewrite requests produce no topology delta`,
      });
    }

    if (scenario.expression.expressionProgressPct < 15) {
      findings.push({
        area: 'genotype-expression',
        scenario: scenario.name,
        signal: 'low executed-gene coverage',
        detail: `${scenario.expression.expressionProgressPct}% of genotype genes executed by age ${scenario.age}`,
      });
    }
  }

  if (!report.syntheticProjectionCapAudit.capSatisfied) {
    findings.push({
      area: 'renderer-projection',
      signal: 'visible edge cap would alter displayed graph segments',
      detail: `${report.syntheticProjectionCapAudit.outsideBand} synthetic edge is outside band; ${report.syntheticProjectionCapAudit.displaySegmentsNeeded} display segments would be needed`,
    });
  }

  if (!report.syntheticProjectionCapAudit.relaxationBandSatisfied) {
    findings.push({
      area: 'physics-projection',
      signal: 'relaxed edge band failed',
      detail: `relaxed synthetic edge range is ${report.syntheticProjectionCapAudit.relaxedEdgeLengths.min}-${report.syntheticProjectionCapAudit.relaxedEdgeLengths.max}`,
    });
  }

  if (report.contextPaletteAudit?.uniqueDominantChannels < 3 || report.contextPaletteAudit?.hueSectors?.length < 3) {
    findings.push({
      area: 'cell-color',
      signal: 'generated chemical contexts share color bias',
      detail: `${report.contextPaletteAudit.uniqueDominantChannels} dominant channels across ${report.contextPaletteAudit.hueSectors?.length || 0} hue sectors`,
    });
  }
  const contextSaturation = report.contextPaletteAudit?.saturation;
  const contextValue = report.contextPaletteAudit?.value;
  if (contextSaturation && (
    contextSaturation.max - contextSaturation.min < 0.15
    || contextSaturation.p90 < 0.40
    || contextSaturation.max < 0.60
  )) {
    findings.push({
      area: 'cell-color',
      signal: 'cell-mixture saturation range is compressed',
      detail: `generated-context saturation min/p90/max is ${contextSaturation.min}/${contextSaturation.p90}/${contextSaturation.max}`,
    });
  }
  if (contextValue && (
    contextValue.max - contextValue.min < 0.30
    || contextValue.min > 0.40
    || contextValue.max < 0.85
  )) {
    findings.push({
      area: 'cell-color',
      signal: 'cell-mixture value range is compressed',
      detail: `generated-context value min/p50/max is ${contextValue.min}/${contextValue.p50}/${contextValue.max}`,
    });
  }

  return findings;
}

async function main() {
  const chemicalSample = await collectChemicalPropertySample({ seed: 0xc0ffee, count: 1000 });
  const geneSample = await traceGeneratedGenes({
    seed: 0x600d,
    count: 1000,
    descriptorProfile: [96, 210, 128, 180, 180, 220, 120, 255, 48, 64, 128, 0, 96, 80, 160, 32],
  });
  const scenarios = [
    await runFlowerScenario({ name: 'organic-age-30', seed: 0x1234, warmupSteps: 20, auditSteps: 10 }),
    await runFlowerScenario({ name: 'organic-age-60', seed: 0x1234, warmupSteps: 50, auditSteps: 10 }),
  ];

  const report = {
    generatedAt: new Date().toISOString(),
    chemicalSample,
    geneSample,
    scenarios,
    chemistryConvergenceAudit: await chemistryConvergenceAudit(),
    responseGeometryAudit: await responseGeometryAudit(),
    contextPaletteAudit: await contextPaletteAudit(),
    syntheticProjectionCapAudit: syntheticProjectionCapAudit(),
  };
  report.findings = buildFindings(report);

  console.log(JSON.stringify(report, null, 2));
}

await main();
