import { performance } from 'node:perf_hooks';

import { Cell } from '../src/flower/cell.js';
import { Chemical, ChemicalRegistry } from '../src/flower/chemical.js';
import { contextSourceFromContract, generateContextContract } from '../src/flower/contextChemistry.js';
import { Flower, CONTEXT_MODES } from '../src/flower/flower.js';
import { Genotype } from '../src/flower/genotype.js';
import { structuralKeyOf } from '../src/flower/determinism.js';

const REACTION_MOLECULE_LIMIT = 4;
const REACTION_TRANSITION_LIMIT = 4;
const REACTION_INTERACTION_LIMIT = 3;
const EXACT_EVALUATION_LIMIT = 4;
const MIN_QUANTITY = 0.000001;

const FAMILY_ORDER = ['unary', 'distinctPair', 'sameSpecies'];
const OPERATOR_ORDER = [
  'BOND_FORM',
  'SYNTHESIS',
  'EXCHANGE',
  'CHARGE_TRANSFER',
  'BOND_BREAK',
  'FRAGMENTATION',
  'NO_OP',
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

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function q8(value) {
  return Math.round(clamp01(value) * 255);
}

function q8Signed(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.max(-1, Math.min(1, value)) * 127);
}

function round(value, digits = 3) {
  return Number.isFinite(value) ? +value.toFixed(digits) : 0;
}

function pct(part, total, digits = 1) {
  return total ? +((part / total) * 100).toFixed(digits) : 0;
}

function quantile(values, q) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)));
  return sorted[index];
}

function summarize(values, digits = 3) {
  if (!values.length) return null;
  const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    min: round(quantile(values, 0), digits),
    p10: round(quantile(values, 0.1), digits),
    p50: round(quantile(values, 0.5), digits),
    p90: round(quantile(values, 0.9), digits),
    max: round(quantile(values, 1), digits),
    avg: round(avg, digits),
  };
}

function makeCounter() {
  return {
    attempts: 0,
    offeredInteractions: 0,
    retainedInteractions: 0,
    generated: 0,
    retained: 0,
    exactEvaluated: 0,
    legal: 0,
    selected: 0,
    rejected: {},
    operators: Object.fromEntries(OPERATOR_ORDER.map((operator) => [operator, {
      generated: 0,
      retained: 0,
      exactEvaluated: 0,
      legal: 0,
      selected: 0,
    }])),
  };
}

function bump(object, key, amount = 1) {
  object[key] = (object[key] || 0) + amount;
}

function bumpOperator(family, operator, field, amount = 1) {
  if (!family.operators[operator]) {
    family.operators[operator] = {
      generated: 0,
      retained: 0,
      exactEvaluated: 0,
      legal: 0,
      selected: 0,
    };
  }
  family.operators[operator][field] += amount;
}

function addStage(family, field, candidate) {
  family[field] += 1;
  bumpOperator(family, candidate.transition.operator || 'NO_OP', field);
}

function sortTransitionsForRuntime(transitions) {
  return transitions.slice().sort((a, b) => (
    a.barrier - b.barrier ||
    (b.compatibility || 0) - (a.compatibility || 0) ||
    String(a.tieKey || '').localeCompare(String(b.tieKey || ''))
  ));
}

function sortEvaluatedForRuntime(candidates) {
  return candidates.slice().sort((a, b) => (
    b.score - a.score ||
    String(a.transition.tieKey || '').localeCompare(String(b.transition.tieKey || ''))
  ));
}

function scoreCandidate(left, right, transition) {
  const order = (transition.bondType || 0) + 1;
  return (1 - transition.activation) * 0.42
    + (transition.compatibility || 0) * 0.28
    + left.affinity * 0.18
    + (right?.affinity || left.affinity) * 0.12
    + 0.08
    + (1 - Math.abs(order - 1) * 0.08) * 0.04;
}

function interactionTieKey(pair) {
  return structuralKeyOf(pair.left.item.chemical);
}

function runtimeInteractionPairs(molecules) {
  const pairs = molecules.slice(0, 2).map((molecule) => ({
    family: 'unary',
    left: molecule,
    right: null,
    offeredByRuntime: true,
    score: molecule.score,
  }));
  for (let left = 0; left < molecules.length; left++) {
    for (let right = left + 1; right < molecules.length; right++) {
      pairs.push({
        family: 'distinctPair',
        left: molecules[left],
        right: molecules[right],
        offeredByRuntime: true,
        score: molecules[left].score + molecules[right].score,
      });
    }
  }
  return pairs.sort((a, b) => b.score - a.score || interactionTieKey(a).localeCompare(interactionTieKey(b)));
}

function sameSpeciesPairs(molecules) {
  return molecules
    .filter((molecule) => molecule.item.amount >= 2 * MIN_QUANTITY)
    .map((molecule) => ({
      family: 'sameSpecies',
      left: molecule,
      right: {
        ...molecule,
        item: {
          ...molecule.item,
          chemical: molecule.item.chemical.clone(),
        },
      },
      offeredByRuntime: false,
      score: molecule.score * 2,
    }));
}

function reactionEnvironment(cell) {
  return cell.getReactionEnvironment(null);
}

function diagnoseTransition(left, transition, right, env, metrics) {
  metrics.exactEvaluationCalls += 1;
  const materialized = left._materializeTransition(transition, right);
  metrics.productMaterializationCalls += 1;
  if (!materialized) return { legal: false, reason: 'materialization-null' };

  const initialAtoms = left.nodes.length + (right?.nodes?.length || 0);
  const initialCharge = left._formalChargeTotal() + (right?._formalChargeTotal?.() || 0);
  const productAtoms = materialized.products.reduce((sum, product) => sum + product.nodes.length, 0);
  const productCharge = materialized.products.reduce((sum, product) => sum + product._formalChargeTotal(), 0);
  metrics.materializedProducts += materialized.products.length;
  if (productAtoms !== initialAtoms) return { legal: false, reason: 'atom-conservation' };
  if (productCharge !== initialCharge) return { legal: false, reason: 'charge-conservation' };

  const reactantEnergy = left._formalEnergy(env) + (right?._formalEnergy?.(env) || 0);
  const productEnergy = materialized.products.reduce((sum, product) => sum + product._formalEnergy(env), 0);
  const deltaE = Math.max(-1, Math.min(1, productEnergy - reactantEnergy));
  const activation = clamp01(transition.barrier + Math.max(0, deltaE) - (env.catalyticDrive || env.catalyticHelp || 0));
  if (activation > env.availableEnergy) return { legal: false, reason: 'activation-energy' };
  return {
    legal: true,
    transition: { ...transition, deltaE, activation },
    materialized,
  };
}

function auditCellReactionKernel(cell) {
  const started = performance.now();
  const env = reactionEnvironment(cell);
  const molecules = cell.getReactionMoleculeCandidates(null);
  const metrics = {
    moleculeCandidates: molecules.length,
    sourceSpecies: cell.chemicalContext.size,
    exactEvaluationCalls: 0,
    productMaterializationCalls: 0,
    materializedProducts: 0,
    graphWork: {
      enumeratedInteractions: 0,
      exactEvaluatedInteractions: 0,
      reactantNodeVisits: 0,
      reactantEdgeVisits: 0,
    },
  };
  const families = Object.fromEntries(FAMILY_ORDER.map((family) => [family, makeCounter()]));
  const allPairs = [...runtimeInteractionPairs(molecules), ...sameSpeciesPairs(molecules)];
  const runtimeRetainedPairs = new Set(runtimeInteractionPairs(molecules)
    .slice(0, REACTION_INTERACTION_LIMIT)
    .map((pair) => `${pair.family}:${pair.left.id}:${pair.right?.id || ''}`));
  const exactCandidates = [];

  for (const pair of allPairs) {
    const pairKey = `${pair.family}:${pair.left.id}:${pair.right?.id || ''}`;
    const family = families[pair.family];
    family.attempts += 1;
    const isOffered = pair.offeredByRuntime;
    if (isOffered) family.offeredInteractions += 1;
    else bump(family.rejected, 'not-offered-by-runtime');

    const isRetainedInteraction = runtimeRetainedPairs.has(pairKey);
    if (isRetainedInteraction) family.retainedInteractions += 1;
    else if (isOffered) bump(family.rejected, 'interaction-limit');

    const leftChemical = pair.left.item.chemical;
    const rightChemical = pair.right?.item?.chemical || null;
    const beforeEnumerate = performance.now();
    const transitions = sortTransitionsForRuntime(
      leftChemical._enumerateInteractionCandidates(rightChemical, env),
    ).filter((transition) => transition.operator !== 'NO_OP');
    metrics.graphWork.enumeratedInteractions += 1;
    metrics.graphWork.reactantNodeVisits += leftChemical.nodes.length + (rightChemical?.nodes?.length || 0);
    metrics.graphWork.reactantEdgeVisits += leftChemical.edges.length + (rightChemical?.edges?.length || 0);
    metrics.enumerationMs = (metrics.enumerationMs || 0) + performance.now() - beforeEnumerate;

    for (const transition of transitions) {
      const candidate = {
        ...pair,
        transition,
        score: scoreCandidate(pair.left, pair.right, transition),
      };
      addStage(family, 'generated', candidate);
    }

    const retainedTransitions = transitions.slice(0, REACTION_TRANSITION_LIMIT);
    const prunedTransitionCount = Math.max(0, transitions.length - retainedTransitions.length);
    if (prunedTransitionCount) bump(family.rejected, 'transition-limit', prunedTransitionCount);

    for (const transition of retainedTransitions) {
      const candidate = {
        ...pair,
        transition,
        score: scoreCandidate(pair.left, pair.right, transition),
      };
      addStage(family, 'retained', candidate);
      if (isRetainedInteraction) exactCandidates.push(candidate);
      else bump(family.rejected, isOffered ? 'not-exact-evaluated' : 'not-offered-by-runtime');
    }
  }

  const exactEvaluated = sortEvaluatedForRuntime(exactCandidates).slice(0, EXACT_EVALUATION_LIMIT);
  const exactEvaluatedSet = new Set(exactEvaluated.map((candidate) => `${candidate.family}:${candidate.left.id}:${candidate.right?.id || ''}:${candidate.transition.tieKey}`));
  for (const candidate of exactCandidates) {
    const key = `${candidate.family}:${candidate.left.id}:${candidate.right?.id || ''}:${candidate.transition.tieKey}`;
    if (!exactEvaluatedSet.has(key)) bump(families[candidate.family].rejected, 'exact-evaluation-limit');
  }

  const legal = [];
  for (const candidate of exactEvaluated) {
    const family = families[candidate.family];
    addStage(family, 'exactEvaluated', candidate);
    metrics.graphWork.exactEvaluatedInteractions += 1;
    const beforeEvaluate = performance.now();
    const result = diagnoseTransition(
      candidate.left.item.chemical,
      candidate.transition,
      candidate.right?.item?.chemical || null,
      env,
      metrics,
    );
    metrics.exactEvaluationMs = (metrics.exactEvaluationMs || 0) + performance.now() - beforeEvaluate;
    if (!result.legal) {
      bump(family.rejected, result.reason);
      continue;
    }
    const evaluated = {
      ...candidate,
      transition: result.transition,
      materialized: result.materialized,
      score: candidate.score + (1 - result.transition.activation) * 0.24 - Math.max(0, result.transition.deltaE) * 0.18,
    };
    addStage(family, 'legal', evaluated);
    legal.push(evaluated);
  }

  const selected = sortEvaluatedForRuntime(legal)[0];
  let selectedOutcome = 'none';
  if (selected) {
    const family = families[selected.family];
    const maxExtent = 0.25 + 0.25 * 0.75;
    const extent = Math.min(selected.left.item.amount, selected.right?.item?.amount ?? Infinity, maxExtent);
    if (extent <= MIN_QUANTITY) {
      selectedOutcome = 'no-extent';
      bump(family.rejected, 'no-extent');
    } else if (
      !selected.materialized ||
      (!selected.materialized.bondsFormed && !selected.materialized.bondsBroken && !selected.materialized.chargeTransferred)
    ) {
      selectedOutcome = 'materialized-no-change';
      bump(family.rejected, 'materialized-no-change');
    } else {
      selectedOutcome = selected.family;
      addStage(family, 'selected', selected);
    }
  }

  metrics.totalMs = performance.now() - started;
  return {
    sourceSpecies: cell.chemicalContext.size,
    moleculeCandidates: molecules.length,
    selectedOutcome,
    families,
    metrics: {
      ...metrics,
      enumerationMs: round(metrics.enumerationMs || 0, 4),
      exactEvaluationMs: round(metrics.exactEvaluationMs || 0, 4),
      totalMs: round(metrics.totalMs, 4),
    },
  };
}

function mergeCounters(target, source) {
  target.attempts += source.attempts;
  target.offeredInteractions += source.offeredInteractions;
  target.retainedInteractions += source.retainedInteractions;
  target.generated += source.generated;
  target.retained += source.retained;
  target.exactEvaluated += source.exactEvaluated;
  target.legal += source.legal;
  target.selected += source.selected;
  for (const [reason, count] of Object.entries(source.rejected)) bump(target.rejected, reason, count);
  for (const [operator, counts] of Object.entries(source.operators)) {
    for (const [field, count] of Object.entries(counts)) {
      if (typeof count === 'number') bumpOperator(target, operator, field, count);
    }
  }
}

function collapseBoundary(family) {
  if (family.generated === 0) return 'no-generated-opportunity';
  if (family.offeredInteractions === 0) return 'pairing-not-offered';
  if (family.retainedInteractions === 0) return 'interaction-limit';
  if (family.retained === 0) return 'transition-limit';
  if (family.exactEvaluated === 0) return 'exact-evaluation-limit';
  if (family.legal === 0) return 'exact-evaluation-rejection';
  if (family.selected === 0) return 'selection-displaced';
  return 'selected';
}

function summarizeScenario(name, cellReports) {
  const families = Object.fromEntries(FAMILY_ORDER.map((family) => [family, makeCounter()]));
  const selectedOutcomes = {};
  const metrics = {
    sourceSpecies: [],
    moleculeCandidates: [],
    enumerationMs: [],
    exactEvaluationMs: [],
    totalMs: [],
    exactEvaluationCalls: 0,
    productMaterializationCalls: 0,
    materializedProducts: 0,
    graphWork: {
      enumeratedInteractions: 0,
      exactEvaluatedInteractions: 0,
      reactantNodeVisits: 0,
      reactantEdgeVisits: 0,
    },
  };

  for (const report of cellReports) {
    bump(selectedOutcomes, report.selectedOutcome);
    metrics.sourceSpecies.push(report.sourceSpecies);
    metrics.moleculeCandidates.push(report.moleculeCandidates);
    metrics.enumerationMs.push(report.metrics.enumerationMs || 0);
    metrics.exactEvaluationMs.push(report.metrics.exactEvaluationMs || 0);
    metrics.totalMs.push(report.metrics.totalMs || 0);
    metrics.exactEvaluationCalls += report.metrics.exactEvaluationCalls || 0;
    metrics.productMaterializationCalls += report.metrics.productMaterializationCalls || 0;
    metrics.materializedProducts += report.metrics.materializedProducts || 0;
    for (const [key, value] of Object.entries(report.metrics.graphWork || {})) {
      metrics.graphWork[key] += value || 0;
    }
    for (const family of FAMILY_ORDER) mergeCounters(families[family], report.families[family]);
  }

  return {
    name,
    sampledCells: cellReports.length,
    selectedOutcomes,
    collapseBoundary: Object.fromEntries(FAMILY_ORDER.map((family) => [family, collapseBoundary(families[family])])),
    families: Object.fromEntries(FAMILY_ORDER.map((family) => {
      const value = families[family];
      return [family, {
        ...value,
        generatedToExactEvaluatedPct: pct(value.exactEvaluated, value.generated),
        generatedToSelectedPct: pct(value.selected, value.generated),
      }];
    })),
    metrics: {
      sourceSpecies: summarize(metrics.sourceSpecies, 1),
      moleculeCandidates: summarize(metrics.moleculeCandidates, 1),
      timeMs: {
        enumerate: summarize(metrics.enumerationMs, 4),
        exactEvaluate: summarize(metrics.exactEvaluationMs, 4),
        total: summarize(metrics.totalMs, 4),
      },
      exactEvaluationCalls: metrics.exactEvaluationCalls,
      productMaterializationCalls: metrics.productMaterializationCalls,
      materializedProducts: metrics.materializedProducts,
      graphWork: metrics.graphWork,
    },
  };
}

function buildCellFromSource(source) {
  const cell = new Cell(
    0,
    new Genotype(),
    { x: 0, y: 0 },
    { light: 1, temperature: 25 },
    () => ({ success: false }),
    0,
    0,
    () => new Array(8).fill(0),
  );
  cell.chemicalContext = new Map();
  for (const item of source) {
    const chemical = item.chemical || Chemical.fromSerialized(item.molecule);
    cell.storeChemical(chemical, item.amount ?? item.quantity ?? 0);
  }
  cell.updateDescriptor(true);
  return cell;
}

function liveSourceFromContract(contract) {
  return contextSourceFromContract(contract).map((item) => ({
    chemical: Chemical.fromSerialized(item.molecule),
    amount: item.amount ?? item.quantity ?? 0,
  }));
}

async function sourceContextScenario() {
  return withSeed(0xced51eed, async () => {
    const reports = [];
    for (let index = 0; index < 16; index++) {
      ChemicalRegistry.clear();
      const contract = generateContextContract(3001 + index * 3571);
      const source = liveSourceFromContract(contract);
      reports.push(auditCellReactionKernel(buildCellFromSource(source)));
    }
    return summarizeScenario('inventory-v2-source-contexts', reports);
  });
}

async function organicGrowthScenario() {
  return withSeed(0x9a12d5, async () => {
    const reports = [];
    for (let seedIndex = 0; seedIndex < 4; seedIndex++) {
      ChemicalRegistry.clear();
      const contract = generateContextContract(6007 + seedIndex * 4211);
      const flower = new Flower(new Genotype(), {
        contextSource: liveSourceFromContract(contract),
        contextMode: CONTEXT_MODES.AUTOINJECT,
        contextFluxRate: 0.08,
      });
      for (let step = 0; step < 24; step++) flower.grow();
      const cells = flower.cells
        .filter((cell) => cell.chemicalContext.size > 0)
        .slice(0, 16);
      for (const cell of cells) reports.push(auditCellReactionKernel(cell));
    }
    return summarizeScenario('organic-age-24-cells', reports);
  });
}

function verdict(scenarios) {
  const sameSpeciesGenerated = scenarios.reduce((sum, scenario) => sum + scenario.families.sameSpecies.generated, 0);
  const sameSpeciesSelected = scenarios.reduce((sum, scenario) => sum + scenario.families.sameSpecies.selected, 0);
  const distinctGenerated = scenarios.reduce((sum, scenario) => sum + scenario.families.distinctPair.generated, 0);
  const distinctSelected = scenarios.reduce((sum, scenario) => sum + scenario.families.distinctPair.selected, 0);
  const unarySelected = scenarios.reduce((sum, scenario) => sum + scenario.families.unary.selected, 0);
  const selectedTotal = unarySelected + distinctSelected + sameSpeciesSelected;
  return {
    stableCategorizationReady: false,
    chemistryKernelQualified: false,
    firstObservedCollapse: sameSpeciesGenerated > 0 && sameSpeciesSelected === 0
      ? 'same-species opportunities exist in diagnostics but are not offered by runtime pairing'
      : distinctGenerated > 0 && distinctSelected === 0
        ? 'distinct-pair opportunities exist but do not survive runtime selection'
        : selectedTotal === 0
          ? 'no audited family reaches selected materialized reaction'
          : 'selection is active, but kernel still needs stoichiometry, energy, and kinetics qualification',
  };
}

const scenarios = [
  await sourceContextScenario(),
  await organicGrowthScenario(),
];

console.log(JSON.stringify({
  generatedAt: new Date().toISOString(),
  audit: 'chemistry-kernel-opportunity-v1',
  controls: {
    note: 'Diagnostic only. It mirrors current Cell.requestReaction staging and adds a cloned same-species probe without changing runtime mechanics.',
    energyBoundary: 'Cell.getReactionEnvironment(null)',
    moleculeLimit: REACTION_MOLECULE_LIMIT,
    interactionLimit: REACTION_INTERACTION_LIMIT,
    transitionLimitPerInteraction: REACTION_TRANSITION_LIMIT,
    exactEvaluationLimit: EXACT_EVALUATION_LIMIT,
    sameSpeciesProbe: 'uses a cloned second molecule when stored quantity can supply two units; current runtime never offers this pair',
  },
  scenarios,
  verdict: verdict(scenarios),
}, null, 2));
