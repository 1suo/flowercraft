import { describe, expect, it } from 'vitest';
import { Chemical } from '../../src/flower/chemical.js';
import { generateContextContract } from '../../src/flower/contextChemistry.js';
import {
  CHEMICAL_CONTEXT_ANALYSIS_VERSION,
  CHEMICAL_CONTEXT_VECTOR_LABELS,
  analyzeChemicalContext,
  chemicalContextVectorDistance,
} from '../../src/flower/chemicalContextAnalysis.js';

function expectVectorClose(left, right) {
  expect(left.length).toBe(right.length);
  for (let index = 0; index < left.length; index++) {
    expect(left[index]).toBeCloseTo(right[index], 12);
  }
}

const ANALYSIS_ATOM = 3 | (8 << 2) | (1 << 6);

function makeChemical(id: string, edges: Array<[number, number, number?]>, charges: number[] = []) {
  const chemical = new Chemical(id);
  chemical.nodes = Array.from({ length: 4 }, (_, index) => ({
    id: index,
    atomId: `${id}-${index}`,
    type: ANALYSIS_ATOM,
    charge: charges[index] || 0,
  }));
  chemical.topology = [];
  for (const [left, right, order = 0] of edges) {
    expect(chemical.addEdgeIncremental(left, right, order)).toBe(true);
  }
  return chemical;
}

function vectorValue(analysis, label: string) {
  const index = analysis.vectorLabels.indexOf(label);
  expect(index).toBeGreaterThanOrEqual(0);
  return analysis.vector[index];
}

describe('chemical context procedural analysis', () => {
  it('emits a bounded procedural vector without category output', () => {
    const analysis = analyzeChemicalContext(generateContextContract('context-analysis-contract'));

    expect(analysis.version).toBe(CHEMICAL_CONTEXT_ANALYSIS_VERSION);
    expect(analysis.vectorLabels).toEqual([...CHEMICAL_CONTEXT_VECTOR_LABELS]);
    expect(analysis.vector).toHaveLength(CHEMICAL_CONTEXT_VECTOR_LABELS.length);
    expect(analysis.vector.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)).toBe(true);
    expect(Object.keys(analysis).join(' ')).not.toMatch(/category|class/i);
    expect(analysis.vectorLabels).toContain('topology.articulationFraction');
    expect(analysis.vectorLabels).toContain('motif.reactiveSiteFraction');
    expect(analysis.vectorLabels).toContain('energy.formalPotential');
    expect(analysis.vectorLabels).toContain('opportunity.sameSpeciesPairSynthesis');
  });

  it('is deterministic, source-order invariant, and duplicate-split invariant', () => {
    const contract = generateContextContract('context-analysis-invariance');
    const reversed = { ...contract, species: [...contract.species].reverse() };
    const split = {
      ...contract,
      species: contract.species.flatMap((item, index) => (
        index === 0
          ? [
            { ...item, quantity: item.quantity * 0.4, amount: item.amount * 0.4 },
            { ...item, quantity: item.quantity * 0.6, amount: item.amount * 0.6 },
          ]
          : [item]
      )),
    };

    const left = analyzeChemicalContext(contract);
    const right = analyzeChemicalContext(generateContextContract('context-analysis-invariance'));
    const reversedAnalysis = analyzeChemicalContext(reversed);
    const splitAnalysis = analyzeChemicalContext(split);

    expect(left.source.signature).toBe(right.source.signature);
    expect(left.source.signature).toBe(reversedAnalysis.source.signature);
    expect(left.source.signature).toBe(splitAnalysis.source.signature);
    expectVectorClose(left.vector, right.vector);
    expectVectorClose(left.vector, reversedAnalysis.vector);
    expectVectorClose(left.vector, splitAnalysis.vector);
  });

  it('separates different generated procedural contexts in vector space', () => {
    const left = analyzeChemicalContext(generateContextContract('context-analysis-left'));
    const right = analyzeChemicalContext(generateContextContract('context-analysis-right'));

    expect(left.source.signature).not.toBe(right.source.signature);
    expect(chemicalContextVectorDistance(left.vector, right.vector)).toBeGreaterThan(0.01);
  });

  it('separates graph topology when atom inventory and quantity are matched', () => {
    const chain = analyzeChemicalContext([
      { chemical: makeChemical('analysis-chain', [[0, 1], [1, 2], [2, 3]]), amount: 8 },
    ]);
    const ring = analyzeChemicalContext([
      { chemical: makeChemical('analysis-ring', [[0, 1], [1, 2], [2, 3], [3, 0]]), amount: 8 },
    ]);

    expect(vectorValue(chain, 'atom.massMean')).toBeCloseTo(vectorValue(ring, 'atom.massMean'), 12);
    expect(vectorValue(chain, 'quantity.totalScale')).toBeCloseTo(vectorValue(ring, 'quantity.totalScale'), 12);
    expect(vectorValue(chain, 'topology.articulationFraction')).toBeGreaterThan(vectorValue(ring, 'topology.articulationFraction') + 0.2);
    expect(vectorValue(ring, 'motif.cyclicSiteFraction')).toBeGreaterThan(vectorValue(chain, 'motif.cyclicSiteFraction') + 0.2);
    expect(chemicalContextVectorDistance(chain.vector, ring.vector)).toBeGreaterThan(0.04);
  });

  it('separates formal energy fields on the same atom graph shape', () => {
    const singleBonded = analyzeChemicalContext([
      { chemical: makeChemical('analysis-single-bonds', [[0, 1], [1, 2], [2, 3]]), amount: 4 },
    ]);
    const doubleBonded = analyzeChemicalContext([
      { chemical: makeChemical('analysis-double-bonds', [[0, 1, 1], [1, 2, 1], [2, 3, 1]]), amount: 4 },
    ]);
    const charged = analyzeChemicalContext([
      { chemical: makeChemical('analysis-charged-chain', [[0, 1], [1, 2], [2, 3]], [1, -1, 1, -1]), amount: 4 },
    ]);

    expect(vectorValue(doubleBonded, 'energy.bondStabilityMean'))
      .toBeGreaterThan(vectorValue(singleBonded, 'energy.bondStabilityMean'));
    expect(vectorValue(charged, 'energy.chargeSeparation'))
      .toBeGreaterThan(vectorValue(singleBonded, 'energy.chargeSeparation') + 0.2);
    expect(chemicalContextVectorDistance(singleBonded.vector, doubleBonded.vector)).toBeGreaterThan(0.02);
    expect(chemicalContextVectorDistance(singleBonded.vector, charged.vector)).toBeGreaterThan(0.04);
  });
});
