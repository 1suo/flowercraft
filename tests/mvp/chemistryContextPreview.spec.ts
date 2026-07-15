import { describe, expect, it } from 'vitest';
import { chemistryContextSourceFingerprint } from '../../src/components/ui/chemistryContext.js';
import { Chemical } from '../../src/flower/chemical.js';
import {
  CHEMICAL_CONTEXT_PREVIEW_FAMILIES,
  CHEMICAL_CONTEXT_PREVIEW_VERSION,
  chemicalContextPreviewVector,
} from '../../src/flower/chemicalContextPreview.js';

const generatedSource = (seed: number) => Array.from({ length: 12 }, (_, index) => {
  const chemical = new Chemical(`preview-${seed}-${index}`);
  chemical.generateRandom(2 + ((seed + index * 7) % 8), { seed: seed * 1009 + index * 97 });
  const amount = 0.5 + (10 ** (((seed + index * 11) % 9) / 3));
  return { molecule: chemical.serialize(), amount };
});

describe('chemistry context card projection', () => {
  it('binds each serialized source to a distinct 64-cell source preview', () => {
    const leftSource = generatedSource(1);
    const rightSource = generatedSource(2);
    const left = Array.from(chemicalContextPreviewVector(leftSource));
    const right = Array.from(chemicalContextPreviewVector(rightSource));

    expect(left).toHaveLength(64);
    expect(right).toHaveLength(64);
    expect(CHEMICAL_CONTEXT_PREVIEW_VERSION).toBe('fc-chemical-context-preview-1');
    expect(CHEMICAL_CONTEXT_PREVIEW_FAMILIES).toHaveLength(64);
    expect(chemistryContextSourceFingerprint({ source: leftSource }))
      .not.toBe(chemistryContextSourceFingerprint({ source: rightSource }));
    expect(left.filter((value, index) => Math.round(value * 100) !== Math.round(right[index] * 100)).length)
      .toBeGreaterThan(20);
    expect(Array.from(chemicalContextPreviewVector(leftSource))).toEqual(left);
  });

  it('is invariant to source order and duplicate splitting, and continuous in concentration', () => {
    const source = generatedSource(3).map((item, index) => ({ ...item, amount: 1 + index / 5 }));
    const baseline = Array.from(chemicalContextPreviewVector(source));
    const split = source.flatMap((item, index) => index === 0
      ? [{ ...item, amount: item.amount / 2 }, { ...item, amount: item.amount / 2 }]
      : [item]);
    const perturbed = Array.from(chemicalContextPreviewVector(source.map((item) => ({
      ...item,
      amount: item.amount * 1.001,
    }))));
    const rms = Math.sqrt(perturbed.reduce((sum, value, index) => (
      sum + (value - baseline[index]) ** 2
    ), 0) / baseline.length);

    expect(Array.from(chemicalContextPreviewVector([...source].reverse()))).toEqual(baseline);
    expect(Array.from(chemicalContextPreviewVector(split))).toEqual(baseline);
    expect(rms).toBeLessThan(0.001);
  });
});
