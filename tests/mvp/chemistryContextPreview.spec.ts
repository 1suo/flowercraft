import { describe, expect, it } from 'vitest';
import { chemistryContextSourceFingerprint } from '../../src/components/ui/chemistryContext.js';
import { Chemical } from '../../src/flower/chemical.js';
import { contextSourceEcology } from '../../src/flower/chemicalEcology.js';

const generatedSource = (seed: number) => Array.from({ length: 12 }, (_, index) => {
  const chemical = new Chemical(`preview-${seed}-${index}`);
  chemical.generateRandom(2 + ((seed + index * 7) % 8), { seed: seed * 1009 + index * 97 });
  return { molecule: chemical.serialize(), amount: 2000 };
});

describe('chemistry context card projection', () => {
  it('binds each serialized source to a distinct 64-slot ecology fingerprint', () => {
    const leftSource = generatedSource(1);
    const rightSource = generatedSource(2);
    const left = Array.from(contextSourceEcology(leftSource));
    const right = Array.from(contextSourceEcology(rightSource));

    expect(left).toHaveLength(64);
    expect(right).toHaveLength(64);
    expect(chemistryContextSourceFingerprint({ source: leftSource }))
      .not.toBe(chemistryContextSourceFingerprint({ source: rightSource }));
    expect(left.filter((value, index) => Math.round(value * 100) !== Math.round(right[index] * 100)).length)
      .toBeGreaterThan(8);
    expect(Array.from(contextSourceEcology(leftSource))).toEqual(left);
  });

  it('is invariant to source order and duplicate splitting, and continuous in concentration', () => {
    const source = generatedSource(3).map((item, index) => ({ ...item, amount: 1 + index / 5 }));
    const baseline = Array.from(contextSourceEcology(source));
    const split = source.flatMap((item, index) => index === 0
      ? [{ ...item, amount: item.amount / 2 }, { ...item, amount: item.amount / 2 }]
      : [item]);
    const perturbed = Array.from(contextSourceEcology(source.map((item) => ({
      ...item,
      amount: item.amount * 1.001,
    }))));
    const rms = Math.sqrt(perturbed.reduce((sum, value, index) => (
      sum + (value - baseline[index]) ** 2
    ), 0) / baseline.length);

    expect(Array.from(contextSourceEcology([...source].reverse()))).toEqual(baseline);
    expect(Array.from(contextSourceEcology(split))).toEqual(baseline);
    expect(rms).toBeLessThan(0.001);
  });
});
