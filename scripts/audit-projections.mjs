import { Flower } from '../src/flower/flower.js';
import { Chemical, ChemicalRegistry } from '../src/flower/chemical.js';
import { compileGeneContract, Gene, Genotype } from '../src/flower/genotype.js';
import { GeneVM } from '../src/flower/genevm.js';
import { constrainEdgeLengths } from '../src/flower/edgeConstraints.js';
import { PHYSICS_CONFIG } from '../src/flower/physicsConfig.js';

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
    const archetypes = new Map();
    const chemicals = [];

    for (let i = 0; i < count; i++) {
      const chemical = buildRandomChemical(i);
      chemicals.push(chemical);
      const molecular = chemical.deriveMolecularProperties();
      for (const key of Object.keys(props)) props[key].push(molecular[key] || 0);
      inc(archetypes, molecular.archetype || 'unknown');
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
      archetypes: sortedCounts(archetypes),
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
  const dominantArchetype = dominantShare(report.chemicalSample.archetypes);
  if (dominantArchetype?.pct > 60) {
    findings.push({
      area: 'chemistry',
      signal: 'generated context archetype skew',
      detail: `${dominantArchetype.key} is ${dominantArchetype.pct}% of sampled generated molecules`,
    });
  }

  const staticGc = dominantShare(report.geneSample.gcReads);
  if (staticGc?.pct > 70) {
    findings.push({
      area: 'genotype-vm',
      signal: 'descriptor sensing skew in generated gene execution',
      detail: `GC reads ${staticGc.key} ${staticGc.pct}% of the time in generated-gene probes`,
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
    contextPaletteAudit: await contextPaletteAudit(),
    syntheticProjectionCapAudit: syntheticProjectionCapAudit(),
  };
  report.findings = buildFindings(report);

  console.log(JSON.stringify(report, null, 2));
}

await main();
