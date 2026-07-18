import { describe, expect, it } from 'vitest';
import { Chemical } from '../../src/flower/chemical.js';
import { generateContextContract } from '../../src/flower/contextChemistry.js';
import {
  CHEMICAL_MOTIF_FINGERPRINT_VERSION,
  buildChemicalMotifFingerprint,
  chemicalMotifFingerprintDistance,
  discoverChemicalMotifGroups,
  explainChemicalMotifDifference,
} from '../../src/flower/chemicalMotifFingerprint.js';

const ANALYSIS_ATOM = 3 | (8 << 2) | (1 << 6);
const LOW_FIELD_ATOM = 7 | (2 << 2) | (3 << 6);
const HIGH_FIELD_ATOM = 15 | (14 << 2) | (2 << 6);
const CORE_ATOM = 3 | (8 << 2) | (1 << 6);
const LEAF_A_ATOM = 0 | (2 << 2) | (0 << 6);
const LEAF_B_ATOM = 0 | (5 << 2) | (1 << 6);
const LEAF_C_ATOM = 0 | (9 << 2) | (2 << 6);
const LEAF_D_ATOM = 0 | (13 << 2) | (3 << 6);

function makeChemical(
  id: string,
  edges: Array<[number, number, number?]>,
  charges: number[] = [],
  atomTypes: number | number[] = ANALYSIS_ATOM,
  atomCount = Array.isArray(atomTypes) ? atomTypes.length : 4,
) {
  const chemical = new Chemical(id);
  chemical.nodes = Array.from({ length: atomCount }, (_, index) => ({
    id: index,
    atomId: `${id}-${index}`,
    type: Array.isArray(atomTypes) ? atomTypes[index] : atomTypes,
    charge: charges[index] || 0,
  }));
  chemical.topology = [];
  for (const [left, right, order = 0] of edges) {
    expect(chemical.addEdgeIncremental(left, right, order)).toBe(true);
  }
  return chemical;
}

function sourceFrom(chemical: Chemical, amount = 8) {
  return [{ chemical, amount }];
}

function expectVectorClose(left: number[], right: number[]) {
  expect(left.length).toBe(right.length);
  for (let index = 0; index < left.length; index++) {
    expect(left[index]).toBeCloseTo(right[index], 12);
  }
}

describe('chemical motif fingerprint', () => {
  it('emits a sparse coupled graph-field fingerprint without category output', () => {
    const fingerprint = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-ring', [[0, 1], [1, 2], [2, 3], [3, 0]]),
    ));

    expect(fingerprint.version).toBe(CHEMICAL_MOTIF_FINGERPRINT_VERSION);
    expect(fingerprint.vector).toHaveLength(512);
    expect(fingerprint.vector.every((value) => Number.isFinite(value))).toBe(true);
    expect(fingerprint.features.length).toBeGreaterThan(6);
    expect(fingerprint.features.some((feature) => feature.kind === 'motif.family')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind.startsWith('opportunity.'))).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'context.scale')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'molecule.topology')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'molecule.composition')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'molecule.field')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'atom.composition')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'atom.field')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'bond.field')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'topology.role')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'topology.distance')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'topology.spectrum')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'topology.centrality')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'topology.block')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'topology.ringSystem')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'topology.fieldCorrelation')).toBe(true);
    expect(fingerprint.features.some((feature) => feature.kind === 'topology.pathState')).toBe(true);
    expect(Object.keys(fingerprint).join(' ')).not.toMatch(/category|class/i);
  });

  it('is deterministic, source-order invariant, and duplicate-split invariant', () => {
    const chain = { chemical: makeChemical('motif-chain-a', [[0, 1], [1, 2], [2, 3]]), amount: 3 };
    const ring = { chemical: makeChemical('motif-ring-a', [[0, 1], [1, 2], [2, 3], [3, 0]]), amount: 5 };
    const source = [chain, ring];
    const split = [
      { ...chain, amount: 1 },
      { ...ring },
      { ...chain, amount: 2 },
    ];

    const baseline = buildChemicalMotifFingerprint(source);
    const repeated = buildChemicalMotifFingerprint(source);
    const reversed = buildChemicalMotifFingerprint([...source].reverse());
    const splitFingerprint = buildChemicalMotifFingerprint(split);

    expect(baseline.source.signature).toBe(repeated.source.signature);
    expect(baseline.source.signature).toBe(reversed.source.signature);
    expect(baseline.source.signature).toBe(splitFingerprint.source.signature);
    expect(repeated).toEqual(baseline);
    expect(reversed).toEqual(baseline);
    expect(splitFingerprint).toEqual(baseline);
    expectVectorClose(baseline.vector, repeated.vector);
    expectVectorClose(baseline.vector, reversed.vector);
    expectVectorClose(baseline.vector, splitFingerprint.vector);
    expect(chemicalMotifFingerprintDistance(baseline, splitFingerprint)).toBeCloseTo(0, 12);
  });

  it('keeps cached feature rankings exact across protocols and graph mutation', () => {
    const chain = makeChemical('motif-cache-chain', [[0, 1], [1, 2], [2, 3]]);
    const source = sourceFrom(chain, 7);
    for (const options of [
      { radii: [2, 1, 2], siteLimit: 1, pairLimit: 1 },
      { radii: [1, 2], siteLimit: 4, pairLimit: 64 },
      { radii: [2], siteLimit: 8, pairLimit: 64 },
    ]) {
      const full = buildChemicalMotifFingerprint(source, options);
      const repeated = buildChemicalMotifFingerprint(source, options);
      const ranking = buildChemicalMotifFingerprint(source, {
        ...options,
        featureRankingOnly: true,
        featureLimit: 24,
      });
      expect(repeated).toEqual(full);
      expect(ranking.features).toEqual(full.features.slice(0, 24));
      expect(ranking.featureCount).toBe(full.features.length);
    }

    const beforeMutation = buildChemicalMotifFingerprint(source);
    expect(chain.addEdgeIncremental(0, 3, 0)).toBe(true);
    const afterMutation = buildChemicalMotifFingerprint(source);
    expect(afterMutation).toEqual(buildChemicalMotifFingerprint(source));
    expect(afterMutation).not.toEqual(beforeMutation);

    const beforeDirectMutation = buildChemicalMotifFingerprint(source);
    chain.edges[0][2] = chain.edges[0][2] === 0 ? 1 : 0;
    const afterDirectMutation = buildChemicalMotifFingerprint(source);
    expect(afterDirectMutation).not.toEqual(beforeDirectMutation);
    chain.initTopology();
    expect(buildChemicalMotifFingerprint(source)).toEqual(afterDirectMutation);
  });

  it('separates topology when atom composition and quantity are matched', () => {
    const chain = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-chain-topology', [[0, 1], [1, 2], [2, 3]]),
    ));
    const ring = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-ring-topology', [[0, 1], [1, 2], [2, 3], [3, 0]]),
    ));
    const explanation = explainChemicalMotifDifference(chain, ring, { limit: 12 });

    expect(chemicalMotifFingerprintDistance(chain, ring)).toBeGreaterThan(0.2);
    expect(explanation.map((item) => item.description).join(' ')).toMatch(/cyclic|acyclic|ring/i);
  });

  it('separates energy and charge fields on the same topology', () => {
    const neutral = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-neutral-chain', [[0, 1], [1, 2], [2, 3]]),
    ));
    const charged = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-charged-chain', [[0, 1], [1, 2], [2, 3]], [1, -1, 1, -1]),
    ));
    const doubleBonded = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-double-chain', [[0, 1, 1], [1, 2, 1], [2, 3, 1]]),
    ));
    const chargedExplanation = explainChemicalMotifDifference(neutral, charged, { limit: 12 });
    const doubleExplanation = explainChemicalMotifDifference(neutral, doubleBonded, { limit: 12 });

    expect(chemicalMotifFingerprintDistance(neutral, charged)).toBeGreaterThan(0.2);
    expect(chemicalMotifFingerprintDistance(neutral, doubleBonded)).toBeGreaterThan(0.1);
    expect(chargedExplanation.map((item) => item.description).join(' ')).toMatch(/positive|negative|charge/i);
    expect(doubleExplanation.map((item) => item.key).join(' ')).toMatch(/order2|bond/i);
  });

  it('produces large sparse distances for large atom, topology, and field differences', () => {
    const base = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-large-base', [[0, 1], [1, 2], [2, 3]]),
    ));
    const atomShift = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-large-atom-shift', [[0, 1], [1, 2], [2, 3]], [], LOW_FIELD_ATOM),
    ));
    const mixedAtoms = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-large-mixed-atoms', [[0, 1], [1, 2], [2, 3]], [], [
        ANALYSIS_ATOM,
        LOW_FIELD_ATOM,
        HIGH_FIELD_ATOM,
        ANALYSIS_ATOM,
      ]),
    ));
    const disconnected = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-large-open-sites', []),
    ));
    const charged = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-large-charged', [[0, 1], [1, 2], [2, 3]], [1, -1, 1, -1]),
    ));
    const mixedExplanation = explainChemicalMotifDifference(base, mixedAtoms, { limit: 16 });

    expect(chemicalMotifFingerprintDistance(base, atomShift)).toBeGreaterThan(0.65);
    expect(chemicalMotifFingerprintDistance(base, mixedAtoms)).toBeGreaterThan(0.65);
    expect(chemicalMotifFingerprintDistance(base, disconnected)).toBeGreaterThan(0.65);
    expect(chemicalMotifFingerprintDistance(base, charged)).toBeGreaterThan(0.65);
    expect(mixedExplanation.map((item) => item.kind).join(' ')).toMatch(/molecule\.composition/);
    expect(mixedExplanation.map((item) => item.description).join(' ')).toMatch(/atom composition/);
  });

  it('captures graph-distance spectra and topology-role field placement', () => {
    const chain = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-spectrum-chain', [[0, 1], [1, 2], [2, 3]]),
    ));
    const star = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-spectrum-star', [[0, 1], [0, 2], [0, 3]]),
    ));
    const disconnected = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-spectrum-disconnected', []),
    ));
    const centerCharged = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-spectrum-center-charge', [[0, 1], [0, 2], [0, 3]], [1, 0, 0, 0]),
    ));
    const leafCharged = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-spectrum-leaf-charge', [[0, 1], [0, 2], [0, 3]], [0, 1, 0, 0]),
    ));
    const fieldPlacementExplanation = explainChemicalMotifDifference(centerCharged, leafCharged, { limit: 32 });

    expect(chemicalMotifFingerprintDistance(chain, star)).toBeGreaterThan(0.45);
    expect(chemicalMotifFingerprintDistance(chain, disconnected)).toBeGreaterThan(0.65);
    expect(chemicalMotifFingerprintDistance(centerCharged, leafCharged)).toBeGreaterThan(0.25);
    expect(centerCharged.features.some((feature) => feature.kind === 'topology.role')).toBe(true);
    expect(leafCharged.features.some((feature) => feature.kind === 'topology.role')).toBe(true);
    expect(centerCharged.features.some((feature) => feature.kind === 'topology.distance')).toBe(true);
    expect(leafCharged.features.some((feature) => feature.kind === 'topology.distance')).toBe(true);
    expect(fieldPlacementExplanation.map((item) => item.description).join(' ')).toMatch(/branch|terminal/);
  });

  it('captures graph spectral moments and radial field centrality', () => {
    const squareCycle = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-spectrum-square-cycle', [[0, 1], [1, 2], [2, 3], [3, 0]]),
    ));
    const triangleTail = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-spectrum-triangle-tail', [[0, 1], [1, 2], [2, 0], [2, 3]]),
    ));
    const innerChargedChain = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-centrality-inner-charge', [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]], [0, 0, 1, 0, 0, 0], ANALYSIS_ATOM, 6),
    ));
    const outerChargedChain = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-centrality-outer-charge', [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]], [0, 1, 0, 0, 0, 0], ANALYSIS_ATOM, 6),
    ));
    const topologyExplanation = explainChemicalMotifDifference(squareCycle, triangleTail, { limit: 32 });
    const centralityExplanation = explainChemicalMotifDifference(outerChargedChain, innerChargedChain, { limit: 32 });

    expect(chemicalMotifFingerprintDistance(squareCycle, triangleTail)).toBeGreaterThan(0.25);
    expect(chemicalMotifFingerprintDistance(outerChargedChain, innerChargedChain)).toBeGreaterThan(0.15);
    expect(topologyExplanation.map((item) => item.kind).join(' ')).toMatch(/topology\.spectrum/);
    expect(centralityExplanation.map((item) => item.kind).join(' ')).toMatch(/topology\.centrality/);
    expect(centralityExplanation.map((item) => item.description).join(' ')).toMatch(/inner|outer|core|fringe/);
  });

  it('captures block-cut articulation, bridge bonds, and ring systems', () => {
    const singleRing = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-block-single-ring', [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]], [], ANALYSIS_ATOM, 6),
    ));
    const bridgedRings = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-block-bridged-rings', [[0, 1], [1, 2], [2, 0], [2, 3], [3, 4], [4, 5], [5, 3]], [], ANALYSIS_ATOM, 6),
    ));
    const explanation = explainChemicalMotifDifference(singleRing, bridgedRings, { limit: 32 });

    expect(bridgedRings.features.some((feature) => feature.kind === 'topology.block')).toBe(true);
    expect(bridgedRings.features.some((feature) => feature.kind === 'topology.ringSystem')).toBe(true);
    expect(bridgedRings.features.some((feature) => feature.kind === 'topology.bridge')).toBe(true);
    expect(bridgedRings.features.some((feature) => feature.kind === 'topology.articulation')).toBe(true);
    expect(chemicalMotifFingerprintDistance(singleRing, bridgedRings)).toBeGreaterThan(0.35);
    expect(explanation.map((item) => item.kind).join(' ')).toMatch(/topology\.bridge|topology\.articulation|topology\.ringSystem/);
    expect(explanation.map((item) => item.description).join(' ')).toMatch(/bridge|articulation|ring-system/);
  });

  it('captures topology-field autocorrelation on the same ring topology', () => {
    const alternatingChargeRing = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-field-alternating-ring', [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]], [1, -1, 1, -1, 1, -1], ANALYSIS_ATOM, 6),
    ));
    const clusteredChargeRing = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-field-clustered-ring', [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]], [1, 1, 1, -1, -1, -1], ANALYSIS_ATOM, 6),
    ));
    const explanation = explainChemicalMotifDifference(alternatingChargeRing, clusteredChargeRing, { limit: 64 });

    expect(alternatingChargeRing.features.some((feature) => feature.kind === 'topology.fieldCorrelation')).toBe(true);
    expect(clusteredChargeRing.features.some((feature) => feature.kind === 'topology.fieldCorrelation')).toBe(true);
    expect(chemicalMotifFingerprintDistance(alternatingChargeRing, clusteredChargeRing)).toBeGreaterThan(0.4);
    expect(explanation.map((item) => item.kind).join(' ')).toMatch(/topology\.fieldCorrelation/);
    expect(explanation.map((item) => item.description).join(' ')).toMatch(/field autocorrelation|charge product|charge delta/);
  });

  it('captures shortest-path bond state on the same ring topology', () => {
    const adjacentHighOrderRing = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-path-adjacent-ring', [[0, 1, 1], [1, 2, 1], [2, 3], [3, 4], [4, 5], [5, 0]], [], ANALYSIS_ATOM, 6),
    ));
    const separatedHighOrderRing = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-path-separated-ring', [[0, 1, 1], [1, 2], [2, 3], [3, 4, 1], [4, 5], [5, 0]], [], ANALYSIS_ATOM, 6),
    ));
    const adjacentPathKeys = adjacentHighOrderRing.features
      .filter((feature) => feature.kind === 'topology.pathState')
      .map((feature) => feature.key);
    const separatedPathKeys = separatedHighOrderRing.features
      .filter((feature) => feature.kind === 'topology.pathState')
      .map((feature) => feature.key);
    const separatedPathDescriptions = separatedHighOrderRing.features
      .filter((feature) => feature.kind === 'topology.pathState')
      .map((feature) => feature.description)
      .join(' ');

    expect(adjacentPathKeys.length).toBeGreaterThan(0);
    expect(separatedPathKeys.length).toBeGreaterThan(0);
    expect(adjacentPathKeys.some((key) => !separatedPathKeys.includes(key))).toBe(true);
    expect(separatedPathKeys.some((key) => !adjacentPathKeys.includes(key))).toBe(true);
    expect(chemicalMotifFingerprintDistance(adjacentHighOrderRing, separatedHighOrderRing)).toBeGreaterThan(0.18);
    expect(separatedPathDescriptions).toMatch(/shortest path|bond order sequence/);
  });

  it('captures weak-bond fragments and repeated substructures without replacing the whole graph', () => {
    const repeatedSubstituents = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-fragment-repeated', [[0, 1], [0, 2], [0, 3], [0, 4]], [], [
        CORE_ATOM,
        LEAF_A_ATOM,
        LEAF_A_ATOM,
        LEAF_A_ATOM,
        LEAF_B_ATOM,
      ]),
    ));
    const asymmetricSubstituents = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-fragment-asymmetric', [[0, 1], [0, 2], [0, 3], [0, 4]], [], [
        CORE_ATOM,
        LEAF_A_ATOM,
        LEAF_B_ATOM,
        LEAF_C_ATOM,
        LEAF_D_ATOM,
      ]),
    ));
    const explanation = explainChemicalMotifDifference(asymmetricSubstituents, repeatedSubstituents, { limit: 32 });

    expect(repeatedSubstituents.features.some((feature) => feature.kind === 'molecule.topology')).toBe(true);
    expect(repeatedSubstituents.features.some((feature) => feature.kind === 'topology.fragment')).toBe(true);
    expect(repeatedSubstituents.features.some((feature) => feature.kind === 'motif.fragment')).toBe(true);
    expect(repeatedSubstituents.features.some((feature) => feature.kind === 'motif.fragment.local')).toBe(true);
    expect(repeatedSubstituents.features
      .filter((feature) => feature.kind === 'motif.fragment.local')
      .map((feature) => feature.description)
      .join(' ')).toMatch(/fragment-local motif/);
    expect(repeatedSubstituents.features.some((feature) => feature.kind === 'topology.repeat')).toBe(true);
    expect(chemicalMotifFingerprintDistance(asymmetricSubstituents, repeatedSubstituents)).toBeGreaterThan(0.1);
    expect(explanation.map((item) => item.kind).join(' ')).toMatch(/topology\.repeat|motif\.fragment/);
    expect(explanation.map((item) => item.description).join(' ')).toMatch(/repeated|fragment/);
  });

  it('records stereo-capable centers and double-bond candidates without assigning handed categories', () => {
    const chiralCenter = makeChemical('motif-stereo-center', [[0, 1], [0, 2], [0, 3], [0, 4]], [], [
      CORE_ATOM,
      LEAF_A_ATOM,
      LEAF_B_ATOM,
      LEAF_C_ATOM,
      LEAF_D_ATOM,
    ]);
    chiralCenter.nodes[0].chirality = 1;
    const stereoBond = makeChemical('motif-stereo-bond', [[0, 1, 1], [0, 2], [0, 3], [1, 4], [1, 5]], [], [
      CORE_ATOM,
      CORE_ATOM,
      LEAF_A_ATOM,
      LEAF_B_ATOM,
      LEAF_C_ATOM,
      LEAF_D_ATOM,
    ], 6);
    const fingerprint = buildChemicalMotifFingerprint([
      ...sourceFrom(chiralCenter),
      ...sourceFrom(stereoBond),
    ]);
    const stereoFeatures = fingerprint.features.filter((feature) => feature.kind === 'stereo.candidate');

    expect(stereoFeatures.some((feature) => feature.key.includes('stereo.candidate.center'))).toBe(true);
    expect(stereoFeatures.some((feature) => feature.key.includes('stereo.candidate.bond'))).toBe(true);
    expect(stereoFeatures.map((feature) => feature.description).join(' ')).toMatch(/stereo-capable/);
    expect(stereoFeatures.map((feature) => feature.description).join(' ')).toMatch(/chirality metadata/);
    expect(stereoFeatures.map((feature) => feature.key).join(' ')).not.toMatch(/category|class/i);
  });

  it('keeps absolute source supply visible instead of normalizing it away', () => {
    const chemical = makeChemical('motif-scale-chain', [[0, 1], [1, 2], [2, 3]]);
    const trace = buildChemicalMotifFingerprint(sourceFrom(chemical, 1));
    const abundant = buildChemicalMotifFingerprint(sourceFrom(chemical, 64));
    const explanation = explainChemicalMotifDifference(trace, abundant, { limit: 8 });

    expect(trace.source.totalQuantity).toBe(1);
    expect(abundant.source.totalQuantity).toBe(64);
    expect(chemicalMotifFingerprintDistance(trace, abundant)).toBeGreaterThan(0.08);
    expect(explanation.map((item) => item.description).join(' ')).toMatch(/supply|concentration/i);
  });

  it('ranks pair opportunities before applying the pair limit', () => {
    const ring = { chemical: makeChemical('motif-limited-ring', [[0, 1], [1, 2], [2, 3], [3, 0]]), amount: 1 };
    const open = { chemical: makeChemical('motif-limited-open', []), amount: 32 };
    const fingerprint = buildChemicalMotifFingerprint([ring, open], { pairLimit: 1 });
    const pairFeatures = fingerprint.features.filter((feature) => feature.kind.startsWith('opportunity.pair.'));

    expect(pairFeatures).toHaveLength(1);
    expect(pairFeatures[0].description).toMatch(/open neutral and open neutral/);
  });

  it('separates generated source contexts beyond fixed toy molecules', () => {
    const first = buildChemicalMotifFingerprint(generateContextContract(1009).species);
    const second = buildChemicalMotifFingerprint(generateContextContract(8928).species);
    const explanation = explainChemicalMotifDifference(first, second, { limit: 12 });

    expect(first.features.length).toBeGreaterThan(40);
    expect(second.features.length).toBeGreaterThan(40);
    expect(chemicalMotifFingerprintDistance(first, second)).toBeGreaterThan(0.1);
    expect(explanation.length).toBeGreaterThan(4);
  });

  it('can form deterministic provisional groups from sparse motif distances', () => {
    const chain = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-group-chain', [[0, 1], [1, 2], [2, 3]]),
    ));
    const chainCopy = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-group-chain-copy', [[0, 1], [1, 2], [2, 3]]),
    ));
    const ring = buildChemicalMotifFingerprint(sourceFrom(
      makeChemical('motif-group-ring', [[0, 1], [1, 2], [2, 3], [3, 0]]),
    ));
    const groups = discoverChemicalMotifGroups([ring, chainCopy, chain], { maxDistance: 0.05 });

    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.size).sort((a, b) => a - b)).toEqual([1, 2]);
    expect(groups.flatMap((group) => group.descriptionFeatures).length).toBeGreaterThan(0);
  });
});
