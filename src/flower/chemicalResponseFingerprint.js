import { Chemical, ChemicalRegistry } from './chemical.js';
import { stableHashString, stableHashUint, structuralKeyOf } from './determinism.js';

export const CHEMICAL_RESPONSE_FINGERPRINT_VERSION = 'fc-chemical-response-fingerprint-1';

export const CHEMICAL_RESPONSE_OPERATORS = Object.freeze([
  'BOND_FORM',
  'SYNTHESIS',
  'EXCHANGE',
  'CHARGE_TRANSFER',
  'BOND_BREAK',
  'FRAGMENTATION',
  'NO_OP',
]);

export const CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS = Object.freeze({
  assumedVolumes: Object.freeze([16, 64]),
  totalConcentrations: Object.freeze([0.25, 1]),
  probeConcentration: 0.25,
  reactionSteps: 6,
  availableEnergy: 0.55,
  reactionCandidateLimit: 48,
});

const EPSILON = 1e-9;

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function sourceChemicalOf(item) {
  if (item?.chemical) return item.chemical;
  if (item?.molecule) return Chemical.fromSerialized(item.molecule);
  if (item?.nodes && item?.edges) return Chemical.fromSerialized(item);
  if (item?.notation) return Chemical.fromNotation(item.notation);
  return null;
}

function sourceQuantityOf(item) {
  const quantity = Number(item?.quantity ?? item?.amount);
  return Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
}

function normalizeSourceEntries(source = []) {
  const entries = new Map();
  for (const item of Array.isArray(source) ? source : []) {
    const chemical = sourceChemicalOf(item);
    const quantity = sourceQuantityOf(item);
    if (!chemical || quantity <= EPSILON) continue;
    const registered = ChemicalRegistry.register(chemical);
    const key = structuralKeyOf(registered);
    const existing = entries.get(key);
    if (existing) existing.quantity += quantity;
    else entries.set(key, { key, chemical: registered, quantity });
  }
  return [...entries.values()].sort((left, right) => left.key.localeCompare(right.key));
}

function cloneEntries(entries) {
  return entries.map((entry) => ({
    key: entry.key,
    chemical: entry.chemical,
    quantity: entry.quantity,
  }));
}

function sourceSignature(entries) {
  return entries
    .map((entry) => `${entry.key}:${Math.round(entry.quantity * 1_000_000)}`)
    .join('|');
}

function scaleSourceToConcentration(source, assumedVolume, totalConcentration) {
  const entries = normalizeSourceEntries(source);
  const totalQuantity = entries.reduce((sum, entry) => sum + entry.quantity, 0);
  if (totalQuantity <= EPSILON) return [];
  const targetQuantity = Math.max(EPSILON, assumedVolume * totalConcentration);
  return entries.map((entry) => ({
    molecule: entry.chemical.serialize(),
    quantity: (entry.quantity / totalQuantity) * targetQuantity,
  }));
}

function stateVector(entries) {
  const bondOrders = new Float64Array(3);
  const charges = new Float64Array(7);
  const degrees = new Float64Array(7);
  const sizes = new Float64Array(9);
  for (const entry of entries) {
    const quantity = Math.max(0, Number(entry.quantity) || 0);
    const chemical = entry.chemical;
    if (!quantity || !chemical) continue;
    sizes[Math.min(8, Math.max(0, chemical.nodes.length - 1))] += quantity;
    const degree = new Uint8Array(chemical.nodes.length);
    for (const edge of chemical.edges) {
      bondOrders[Math.min(2, Math.max(0, Number(edge[2]) || 0))] += quantity;
      if (degree[edge[0]] !== undefined) degree[edge[0]]++;
      if (degree[edge[1]] !== undefined) degree[edge[1]]++;
    }
    for (let index = 0; index < chemical.nodes.length; index++) {
      charges[Math.min(6, Math.max(0, Math.round(chemical.nodes[index].charge || 0) + 3))] += quantity;
      degrees[Math.min(6, degree[index] || 0)] += quantity;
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

function addProduct(entries, product, quantity) {
  if (!product || quantity <= EPSILON) return;
  const registered = ChemicalRegistry.register(product);
  const key = structuralKeyOf(registered);
  const existing = entries.find((entry) => entry.key === key);
  if (existing) existing.quantity += quantity;
  else entries.push({ key, chemical: registered, quantity });
}

function cleanupEntries(entries) {
  for (let index = entries.length - 1; index >= 0; index--) {
    if (entries[index].quantity <= EPSILON) entries.splice(index, 1);
  }
  entries.sort((left, right) => left.key.localeCompare(right.key));
}

function selectReaction(entries, assumedVolume, availableEnergy, reactionCandidateLimit) {
  const candidates = [];
  const distinctPairs = [];
  const environment = { temperatureK: 298.15, availableEnergy };
  const pairLimit = Math.max(0, Math.round(Number(reactionCandidateLimit) || CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS.reactionCandidateLimit));
  for (let leftIndex = 0; leftIndex < entries.length; leftIndex++) {
    const left = entries[leftIndex];
    const leftConcentration = left.quantity / Math.max(EPSILON, assumedVolume);
    candidates.push({ leftIndex, rightIndex: null, sameSpecies: false, leftConcentration });
    if (left.quantity >= 2 * EPSILON) {
      candidates.push({
        leftIndex,
        rightIndex: leftIndex,
        sameSpecies: true,
        leftConcentration,
        rightConcentration: leftConcentration,
      });
    }
    for (let rightIndex = leftIndex + 1; rightIndex < entries.length; rightIndex++) {
      distinctPairs.push({
        leftIndex,
        rightIndex,
        sameSpecies: false,
        leftConcentration,
        rightConcentration: entries[rightIndex].quantity / Math.max(EPSILON, assumedVolume),
        pairKey: `${left.key}|${entries[rightIndex].key}`,
      });
    }
  }
  distinctPairs
    .sort((left, right) => (
      stableHashUint(left.pairKey) - stableHashUint(right.pairKey) ||
      left.pairKey.localeCompare(right.pairKey)
    ))
    .slice(0, pairLimit)
    .forEach((pair) => candidates.push(pair));

  const evaluated = [];
  for (const candidate of candidates) {
    const left = entries[candidate.leftIndex];
    const right = candidate.rightIndex === null ? null : entries[candidate.rightIndex];
    const result = left.chemical.interactionWith(right?.chemical || null, environment);
    const transition = result.transitions.find((item) => item.operator !== 'NO_OP' && item.type !== 'noop');
    if (!transition) continue;
    const concentrationProduct = candidate.rightIndex === null
      ? candidate.leftConcentration
      : candidate.leftConcentration * candidate.rightConcentration;
    const concentrationWeight = concentrationProduct / (concentrationProduct + 0.05);
    const drive = clamp01((1 - (transition.activation || 0)) * (transition.compatibility || 0) * concentrationWeight);
    if (drive <= EPSILON) continue;
    const availableQuantity = candidate.sameSpecies
      ? left.quantity / 2
      : Math.min(left.quantity, right?.quantity ?? left.quantity);
    const extent = Math.min(availableQuantity, Math.max(EPSILON, availableQuantity * drive * 0.25));
    const materialized = left.chemical._materializeTransition(transition, right?.chemical || null);
    if (!materialized?.products?.length) continue;
    evaluated.push({
      ...candidate,
      transition,
      materialized,
      extent,
      drive,
    });
  }

  evaluated.sort((left, right) => (
    right.drive - left.drive ||
    (left.transition.activation || 0) - (right.transition.activation || 0) ||
    (left.transition.deltaE || 0) - (right.transition.deltaE || 0) ||
    CHEMICAL_RESPONSE_OPERATORS.indexOf(left.transition.operator) - CHEMICAL_RESPONSE_OPERATORS.indexOf(right.transition.operator) ||
    String(left.transition.tieKey).localeCompare(String(right.transition.tieKey))
  ));
  return evaluated[0] || null;
}

export function simulateChemicalResponse(source = [], options = {}) {
  const assumedVolume = Math.max(EPSILON, Number(options.assumedVolume) || CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS.assumedVolumes[0]);
  const reactionSteps = Math.max(1, Math.round(Number(options.reactionSteps) || CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS.reactionSteps));
  const availableEnergy = Number.isFinite(options.availableEnergy)
    ? Number(options.availableEnergy)
    : CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS.availableEnergy;
  const reactionCandidateLimit = Math.max(0, Math.round(
    Number(options.reactionCandidateLimit) || CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS.reactionCandidateLimit,
  ));
  const entries = cloneEntries(normalizeSourceEntries(source));
  const initialState = stateVector(entries);
  const initialSpecies = entries.length;
  const initialQuantity = entries.reduce((sum, entry) => sum + entry.quantity, 0) || 1;
  const operators = new Map();
  const activation = [];
  const deltaEnergy = [];
  const extents = [];

  for (let step = 0; step < reactionSteps; step++) {
    const selected = selectReaction(entries, assumedVolume, availableEnergy, reactionCandidateLimit);
    if (!selected) {
      operators.set('NO_OP', (operators.get('NO_OP') || 0) + 1);
      continue;
    }

    const left = entries[selected.leftIndex];
    const right = selected.rightIndex === null ? null : entries[selected.rightIndex];
    left.quantity -= selected.extent;
    if (selected.sameSpecies) left.quantity -= selected.extent;
    else if (right) right.quantity -= selected.extent;

    for (const product of selected.materialized.products.flatMap((item) => item.splitIntoFragments())) {
      addProduct(entries, product, selected.extent);
    }
    cleanupEntries(entries);
    operators.set(selected.transition.operator, (operators.get(selected.transition.operator) || 0) + 1);
    activation.push(selected.transition.activation || 0);
    deltaEnergy.push(selected.transition.deltaE || 0);
    extents.push(selected.extent);
  }

  const finalState = stateVector(entries);
  const finalQuantity = entries.reduce((sum, entry) => sum + entry.quantity, 0);
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  return [
    ...CHEMICAL_RESPONSE_OPERATORS.map((operator) => (operators.get(operator) || 0) / reactionSteps),
    activation.length / reactionSteps,
    mean(activation),
    mean(deltaEnergy),
    mean(extents) / initialQuantity,
    (entries.length - initialSpecies) / Math.max(1, initialSpecies),
    (finalQuantity - initialQuantity) / initialQuantity,
    ...finalState.map((value, index) => value - initialState[index]),
  ];
}

export function controlledChemicalContrast(exposed, sourceControl, probeControl, emptyControl) {
  return exposed.map((value, index) => (
    (Number(value) || 0)
    - (Number(sourceControl[index]) || 0)
    - (Number(probeControl[index]) || 0)
    + (Number(emptyControl[index]) || 0)
  ));
}

export function createChemicalResponseProbePanel(count = 4, options = {}) {
  const offset = Number(options.offset) || 0;
  return Array.from({ length: count }, (_, index) => {
    const probeIndex = offset + index;
    const chemical = new Chemical(`response-probe-${probeIndex}`);
    chemical.generateRandom(3 + ((probeIndex * 5) % 7), { seed: 0x9f4a + probeIndex * 4099 });
    const molecule = chemical.serialize();
    return {
      id: `probe-${probeIndex}`,
      molecule,
    };
  });
}

export function chemicalResponseFingerprint(source = [], options = {}) {
  const assumedVolumes = options.assumedVolumes || CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS.assumedVolumes;
  const totalConcentrations = options.totalConcentrations || CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS.totalConcentrations;
  const probeConcentration = Number.isFinite(options.probeConcentration)
    ? Number(options.probeConcentration)
    : CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS.probeConcentration;
  const reactionSteps = Math.max(1, Math.round(Number(options.reactionSteps) || CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS.reactionSteps));
  const availableEnergy = Number.isFinite(options.availableEnergy)
    ? Number(options.availableEnergy)
    : CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS.availableEnergy;
  const reactionCandidateLimit = Math.max(0, Math.round(
    Number(options.reactionCandidateLimit) || CHEMICAL_RESPONSE_FINGERPRINT_DEFAULTS.reactionCandidateLimit,
  ));
  const probes = (options.probes?.length ? options.probes : createChemicalResponseProbePanel())
    .map((probe, index) => ({
      id: probe.id || `probe-${index}`,
      molecule: probe.molecule || probe,
    }));
  const canonicalSource = normalizeSourceEntries(source);
  const vector = [];

  for (const assumedVolume of assumedVolumes) {
    const responseOptions = { assumedVolume, reactionSteps, availableEnergy, reactionCandidateLimit };
    const emptyControl = simulateChemicalResponse([], responseOptions);
    const probeControls = probes.map((probe) => {
      const probeQuantity = Math.max(EPSILON, assumedVolume * probeConcentration);
      const probeSource = [{ molecule: probe.molecule, quantity: probeQuantity }];
      return {
        probeSource,
        probeControl: simulateChemicalResponse(probeSource, responseOptions),
      };
    });
    for (const totalConcentration of totalConcentrations) {
      const scaledSource = scaleSourceToConcentration(source, assumedVolume, totalConcentration);
      const sourceControl = simulateChemicalResponse(scaledSource, responseOptions);
      for (const { probeSource, probeControl } of probeControls) {
        const exposed = simulateChemicalResponse([...scaledSource, ...probeSource], responseOptions);
        vector.push(...controlledChemicalContrast(exposed, sourceControl, probeControl, emptyControl));
      }
    }
  }

  return {
    version: CHEMICAL_RESPONSE_FINGERPRINT_VERSION,
    source: {
      species: canonicalSource.length,
      signature: stableHashString(sourceSignature(canonicalSource)),
    },
    protocol: {
      assumedVolumes: [...assumedVolumes],
      totalConcentrations: [...totalConcentrations],
      probeConcentration,
      reactionSteps,
      availableEnergy,
      reactionCandidateLimit,
      probes: probes.map((probe) => probe.id),
      contrast: 'exposed minus source-only control minus perturbant-only control plus empty-system baseline',
    },
    responseSignals: [
      ...CHEMICAL_RESPONSE_OPERATORS.map((operator) => `operator.${operator}`),
      'reaction.successFraction',
      'reaction.meanActivation',
      'reaction.meanDeltaEnergy',
      'reaction.meanExtentFraction',
      'state.speciesCountDelta',
      'state.totalQuantityDelta',
      'state.bondOrderDelta',
      'state.chargeDelta',
      'state.degreeDelta',
      'state.sizeDelta',
    ],
    vector,
  };
}
