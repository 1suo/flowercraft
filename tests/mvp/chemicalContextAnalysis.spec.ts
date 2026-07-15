import { describe, expect, it } from 'vitest';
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

describe('chemical context procedural analysis', () => {
  it('emits a bounded procedural vector without category output', () => {
    const analysis = analyzeChemicalContext(generateContextContract('context-analysis-contract'));

    expect(analysis.version).toBe(CHEMICAL_CONTEXT_ANALYSIS_VERSION);
    expect(analysis.vectorLabels).toEqual([...CHEMICAL_CONTEXT_VECTOR_LABELS]);
    expect(analysis.vector).toHaveLength(CHEMICAL_CONTEXT_VECTOR_LABELS.length);
    expect(analysis.vector.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)).toBe(true);
    expect(Object.keys(analysis).join(' ')).not.toMatch(/category|class/i);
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
});
