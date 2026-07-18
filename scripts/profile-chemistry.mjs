import { performance } from 'node:perf_hooks';

import { Flower, CONTEXT_MODES } from '../src/flower/flower.js';
import { Cell } from '../src/flower/cell.js';
import { Chemical, ChemicalRegistry } from '../src/flower/chemical.js';
import { Gene, Genotype } from '../src/flower/genotype.js';
import { GeneVM } from '../src/flower/genevm.js';
import { Hypergraph } from '../src/flower/hypergraph.js';

let activeProfiler = null;

class Profiler {
  constructor(name) {
    this.name = name;
    this.records = new Map();
    this.stack = [];
  }

  start(name) {
    const frame = { name, start: performance.now(), child: 0 };
    this.stack.push(frame);
    return frame;
  }

  end(frame) {
    const elapsed = performance.now() - frame.start;
    const current = this.stack.pop();
    if (current !== frame) {
      throw new Error(`Profiler stack mismatch: expected ${frame.name}`);
    }

    const record = this.records.get(frame.name) || {
      name: frame.name,
      count: 0,
      total: 0,
      self: 0,
    };
    record.count += 1;
    record.total += elapsed;
    record.self += Math.max(0, elapsed - frame.child);
    this.records.set(frame.name, record);

    const parent = this.stack[this.stack.length - 1];
    if (parent) parent.child += elapsed;
  }

  measure(name, fn) {
    const frame = this.start(name);
    try {
      return fn();
    } finally {
      this.end(frame);
    }
  }

  rows() {
    return [...this.records.values()].sort((a, b) => b.self - a.self);
  }
}

function wrapMethod(target, method, name) {
  const original = target[method];
  if (typeof original !== 'function') return;

  target[method] = function profiledMethod(...args) {
    const profiler = activeProfiler;
    if (!profiler) return original.apply(this, args);

    const frame = profiler.start(name);
    try {
      const result = original.apply(this, args);
      profiler.end(frame);
      return result;
    } catch (error) {
      profiler.end(frame);
      throw error;
    }
  };
}

function installInstrumentation() {
  wrapMethod(Flower.prototype, 'maintainExternalContext', 'flower.context.maintain');
  wrapMethod(Flower.prototype, 'modifyGraph', 'flower.graph.modify');
  wrapMethod(Flower.prototype, '_getNeighborIds', 'flower.graph.neighborIds');
  wrapMethod(Flower.prototype, 'getGraphData', 'flower.graphData');

  wrapMethod(Cell.prototype, 'absorbChemicals', 'cell.absorb');
  wrapMethod(Cell.prototype, 'absorbChemical', 'cell.absorbChemical');
  wrapMethod(Cell.prototype, 'transferChemicalsToNeighbors', 'cell.transfer');
  wrapMethod(Cell.prototype, 'tick', 'cell.tick');
  wrapMethod(Cell.prototype, 'updateDescriptor', 'cell.descriptor');
  wrapMethod(Cell.prototype, 'getChemicalEcologyDescriptor', 'cell.ecology');
  wrapMethod(Cell.prototype, 'getColor', 'cell.color');
  wrapMethod(Cell.prototype, 'getMoleculeRenderProjection', 'cell.renderProjection');
  wrapMethod(Cell.prototype, 'getMotifFingerprintSignal', 'cell.motifFingerprint');
  wrapMethod(Cell.prototype, 'recordHistorySnapshot', 'cell.history');
  wrapMethod(Cell.prototype, 'reactInternal', 'cell.reactInternal');
  wrapMethod(Cell.prototype, 'requestReaction', 'cell.requestReaction');
  wrapMethod(Cell.prototype, 'executeChemistryAction', 'cell.vmChemistryAction');
  wrapMethod(Cell.prototype, 'divide', 'cell.divide');

  wrapMethod(GeneVM.prototype, 'run', 'genevm.run');

  wrapMethod(ChemicalRegistry, 'register', 'chemical.registry.register');

  wrapMethod(Chemical.prototype, 'getDescriptor', 'chemical.descriptor');
  wrapMethod(Chemical.prototype, '_computeFormalFields', 'chemical.formalFields');
  wrapMethod(Chemical.prototype, 'getTraitVector', 'chemical.traitVector');
  wrapMethod(Chemical.prototype, 'getMotifSpectrum', 'chemical.motifSpectrum');
  wrapMethod(Chemical.prototype, 'getSiteDescriptors', 'chemical.siteDescriptors');
  wrapMethod(Chemical.prototype, '_enumerateInteractionCandidates', 'chemical.enumerateCandidates');
  wrapMethod(Chemical.prototype, 'evaluateTransitionCandidate', 'chemical.evaluateCandidate');
  wrapMethod(Chemical.prototype, 'deriveMolecularProperties', 'chemical.fullProperties');
  wrapMethod(Chemical.prototype, '_computeCoreProperties', 'chemical.coreProperties');
  wrapMethod(Chemical.prototype, 'generateRationalNotation', 'chemical.notation');
  wrapMethod(Chemical.prototype, 'serialize', 'chemical.serialize');
  wrapMethod(Chemical.prototype, 'reactWith', 'chemical.reactWith');
  wrapMethod(Chemical.prototype, '_findAllTransitions', 'chemical.findTransitions');
  wrapMethod(Chemical.prototype, '_applyTransitions', 'chemical.applyTransitions');
  wrapMethod(Chemical.prototype, '_handleBreaking', 'chemical.handleBreaking');
  wrapMethod(Chemical.prototype, '_handleFormations', 'chemical.handleFormations');
  wrapMethod(Chemical.prototype, 'splitIntoFragments', 'chemical.splitFragments');
  wrapMethod(Chemical.prototype, 'generateRandom', 'chemical.generateRandom');

  wrapMethod(Hypergraph.prototype, 'applyProceduralRule', 'hypergraph.applyRule');
  wrapMethod(Hypergraph.prototype, 'executeAction', 'hypergraph.executeAction');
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

function inertGenotype() {
  return new Genotype([new Gene(2, 'GT')]);
}

function makeChemicalPool(count, nodeBase = 4) {
  const pool = [];
  for (let i = 0; i < count; i++) {
    const chemical = new Chemical(`profile_chem_${count}_${i}`);
    chemical.generateRandom(nodeBase + (i % 6));
    pool.push(ChemicalRegistry.register(chemical));
  }
  return pool;
}

function buildSyntheticFlower({ cells, chemicalsPerCell, contextCount = 12, amount = 80 }) {
  const genotype = inertGenotype();
  const flower = new Flower(genotype, {
    contextMode: CONTEXT_MODES.AUTOINJECT,
    contextFluxRate: 0.08,
    defaultContextAmount: 2000,
    defaultContextCount: contextCount,
  });

  const pool = makeChemicalPool(Math.max(contextCount, chemicalsPerCell * 4), 3);
  flower.replaceExternalContext(
    pool.slice(0, contextCount).map((chemical) => ({ chemical, amount: 200000 })),
    true,
  );

  flower.graph = new Hypergraph();
  flower.graph.edges = new Set();
  flower.graph.vertexInfo = new Map();
  flower.cells = [];
  flower.cellsById.clear();

  for (let i = 0; i < cells; i++) {
    const cell = new Cell(
      i,
      genotype,
      { x: 0, y: 0 },
      { light: 1, temperature: 25 },
      flower.modifyGraph.bind(flower),
      0,
    );
    cell.chemicalContext = new Map();

    for (let j = 0; j < chemicalsPerCell; j++) {
      const chemical = pool[(i + j) % pool.length];
      cell.chemicalContext.set(chemical.id, {
        chemical,
        amount: amount + ((i + j) % 7),
      });
    }

    cell.markChemistryChanged();
    cell.updateDescriptor();
    flower.cells.push(cell);
    flower.cellsById.set(cell.id, cell);

    if (i === 0) {
      flower.graph.addEdge([0]);
    } else {
      flower.graph.addEdge([i - 1, i]);
      if (i > 1) flower.graph.addEdge([i - 2, i - 1, i]);
    }
  }

  flower.cells.forEach((cell) => cell.invalidateNeighborCache());
  return flower;
}

function buildOrganicFlower() {
  return new Flower(new Genotype(), {
    contextMode: CONTEXT_MODES.AUTOINJECT,
    contextFluxRate: 0.08,
    defaultContextAmount: 2000,
    defaultContextCount: 12,
  });
}

function populationStats(flower) {
  const cells = flower.cells;
  const counts = cells.map((cell) => cell.chemicalContext.size);
  const uniqueChemicals = new Set();
  let totalEntries = 0;
  let totalAmount = 0;
  let reactive = 0;
  let transferring = 0;
  let permeability = 0;

  for (const cell of cells) {
    totalEntries += cell.chemicalContext.size;
    totalAmount += cell.metrics.mass || 0;
    if (cell.getDescriptorByte(2) / 255 > 0.1) reactive++;
    if (cell.getDescriptorByte(4) / 255 > 0.1) transferring++;
    permeability += cell.getDescriptorByte(5) / 255;
    for (const id of cell.chemicalContext.keys()) uniqueChemicals.add(id);
  }

  return {
    age: flower.age,
    cells: cells.length,
    avgChemicals: cells.length ? totalEntries / cells.length : 0,
    maxChemicals: counts.length ? Math.max(...counts) : 0,
    uniqueChemicals: uniqueChemicals.size,
    totalEntries,
    totalAmount,
    reactivePct: cells.length ? (reactive / cells.length) * 100 : 0,
    transferPct: cells.length ? (transferring / cells.length) * 100 : 0,
    avgPermeability: cells.length ? permeability / cells.length : 0,
  };
}

function projectWorkerCells(flower) {
  for (const cell of flower.cells) {
    const view = cell.getChemistryView();
    cell.getPhysicalBody();
    cell.getColor(view, { includeRenderTraits: false });
  }
}

async function prepareScenario(scenario, includeWorkerProjection = false) {
  const flower = scenario.synthetic
    ? buildSyntheticFlower(scenario.synthetic)
    : buildOrganicFlower();

  for (let i = 0; i < (scenario.warmupSteps || 0); i++) {
    await flower.grow();
    if (includeWorkerProjection) projectWorkerCells(flower);
    if (flower.cells.length > (scenario.maxWarmupCells || 5000)) break;
  }
  populationStats(flower);
  return flower;
}

async function measureFreshBaseline(scenario, includeWorkerProjection = false) {
  return withSeed(scenario.seed, async () => {
    const flower = await prepareScenario(scenario, includeWorkerProjection);
    const started = performance.now();
    for (let i = 0; i < scenario.profileSteps; i++) {
      await flower.grow();
      if (includeWorkerProjection) projectWorkerCells(flower);
    }
    return (performance.now() - started) / scenario.profileSteps;
  });
}

async function runScenario(scenario) {
  const profiled = await withSeed(scenario.seed, async () => {
    const flower = await prepareScenario(scenario);

    const before = populationStats(flower);
    const profiler = new Profiler(scenario.name);
    try {
      activeProfiler = profiler;
      const totalFrame = profiler.start('profile.total');
      for (let i = 0; i < scenario.profileSteps; i++) {
        await profiler.measure('flower.grow', () => flower.grow());
      }
      profiler.end(totalFrame);
    } finally {
      activeProfiler = null;
    }

    const after = populationStats(flower);
    const total = profiler.records.get('profile.total')?.total || 0;
    return {
      before,
      after,
      totalMs: total,
      msPerStep: total / scenario.profileSteps,
      msPerThousandCells:
        before.cells > 0 ? total / scenario.profileSteps / (before.cells / 1000) : 0,
      rows: profiler.rows(),
    };
  });

  return {
    scenario,
    ...profiled,
    baselineMsPerStep: await measureFreshBaseline(scenario),
    workerMsPerStep: await measureFreshBaseline(scenario, true),
  };
}

function fmt(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : '0.00';
}

function printScenario(result) {
  const { scenario, before, after, rows, totalMs, msPerStep, baselineMsPerStep, workerMsPerStep, msPerThousandCells } = result;
  const projectionOverheadMsPerStep = Math.max(0, workerMsPerStep - baselineMsPerStep);
  console.log(`\n## ${scenario.name}`);
  console.log(`steps=${scenario.profileSteps} age=${before.age}->${after.age} cells=${before.cells}->${after.cells}`);
  console.log(`avgChem=${fmt(before.avgChemicals)} maxChem=${before.maxChemicals} uniqueChem=${before.uniqueChemicals} reactive=${fmt(before.reactivePct, 1)}% transfer=${fmt(before.transferPct, 1)}% permeability=${fmt(before.avgPermeability, 3)}`);
  console.log(`totalMs=${fmt(totalMs)} instrumentedMsPerStep=${fmt(msPerStep)} baselineGrowMsPerStep=${fmt(baselineMsPerStep)} growAndProjectMsPerStep=${fmt(workerMsPerStep)} projectionOverheadMsPerStep=${fmt(projectionOverheadMsPerStep)} msPer1kCells=${fmt(msPerThousandCells)}`);
  console.log('| process | self ms | incl ms | calls | avg incl us | total % |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: |');

  for (const row of rows.slice(0, 18)) {
    console.log(`| ${row.name} | ${fmt(row.self)} | ${fmt(row.total)} | ${row.count} | ${fmt((row.total / row.count) * 1000, 1)} | ${fmt((row.self / totalMs) * 100, 1)} |`);
  }
}

installInstrumentation();

const scenarios = [
  {
    name: 'organic-default-age-60',
    seed: 0x1234,
    warmupSteps: 40,
    profileSteps: 20,
    maxWarmupCells: 5000,
  },
  {
    name: 'synthetic-1000-cells-4-chemicals',
    seed: 0x2004,
    profileSteps: 3,
    synthetic: { cells: 1000, chemicalsPerCell: 4 },
  },
  {
    name: 'synthetic-1000-cells-8-chemicals',
    seed: 0x2008,
    profileSteps: 3,
    synthetic: { cells: 1000, chemicalsPerCell: 8 },
  },
  {
    name: 'synthetic-1000-cells-16-chemicals',
    seed: 0x2016,
    profileSteps: 3,
    synthetic: { cells: 1000, chemicalsPerCell: 16 },
  },
  {
    name: 'synthetic-5000-cells-16-chemicals',
    seed: 0x5016,
    profileSteps: 1,
    synthetic: { cells: 5000, chemicalsPerCell: 16 },
  },
];

for (const scenario of scenarios) {
  const result = await runScenario(scenario);
  printScenario(result);
}
