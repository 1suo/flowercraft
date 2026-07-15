import { describe, expect, it } from 'vitest';
import { chemistryContextSourceFingerprint } from '../../src/components/ui/chemistryContext.js';
import { Chemical } from '../../src/flower/chemical.js';
import {
  CHEMICAL_CONTEXT_PREVIEW_FAMILIES,
  CHEMICAL_CONTEXT_PREVIEW_VERSION,
  chemicalContextPreviewCells,
  chemicalContextPreviewVector,
} from '../../src/flower/chemicalContextPreview.js';

const generatedSource = (seed: number) => Array.from({ length: 12 }, (_, index) => {
  const chemical = new Chemical(`preview-${seed}-${index}`);
  chemical.generateRandom(2 + ((seed + index * 7) % 8), { seed: seed * 1009 + index * 97 });
  const amount = 0.5 + (10 ** (((seed + index * 11) % 9) / 3));
  return { molecule: chemical.serialize(), amount };
});

describe('chemistry context motif preview', () => {
  it('binds each serialized source to a distinct 64-cell motif preview', () => {
    const leftSource = generatedSource(1);
    const rightSource = generatedSource(2);
    const left = Array.from(chemicalContextPreviewVector(leftSource));
    const right = Array.from(chemicalContextPreviewVector(rightSource));
    const cells = chemicalContextPreviewCells(leftSource);

    expect(left).toHaveLength(64);
    expect(right).toHaveLength(64);
    expect(CHEMICAL_CONTEXT_PREVIEW_VERSION).toBe('fc-chemical-context-preview-2');
    expect(CHEMICAL_CONTEXT_PREVIEW_FAMILIES).toHaveLength(64);
    expect(cells).toHaveLength(64);
    expect(new Set(cells.map((cell) => cell.family)).size).toBeGreaterThan(2);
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

  it('separates topology and charge through motif features', () => {
    const neutralChain = new Chemical('preview-neutral-chain');
    neutralChain.nodes = Array.from({ length: 4 }, (_, index) => ({
      id: index,
      atomId: `neutral-${index}`,
      type: 3 | (8 << 2) | (1 << 6),
      charge: 0,
    }));
    neutralChain.addEdgeIncremental(0, 1, 0);
    neutralChain.addEdgeIncremental(1, 2, 0);
    neutralChain.addEdgeIncremental(2, 3, 0);

    const chargedRing = new Chemical('preview-charged-ring');
    chargedRing.nodes = Array.from({ length: 4 }, (_, index) => ({
      id: index,
      atomId: `charged-${index}`,
      type: 3 | (8 << 2) | (1 << 6),
      charge: index % 2 === 0 ? 1 : -1,
    }));
    chargedRing.addEdgeIncremental(0, 1, 0);
    chargedRing.addEdgeIncremental(1, 2, 0);
    chargedRing.addEdgeIncremental(2, 3, 0);
    chargedRing.addEdgeIncremental(3, 0, 0);

    const chain = chemicalContextPreviewCells([{ molecule: neutralChain.serialize(), amount: 8 }]);
    const ring = chemicalContextPreviewCells([{ molecule: chargedRing.serialize(), amount: 8 }]);
    const differingCells = chain.filter((cell, index) => (
      Math.round(cell.value * 100) !== Math.round(ring[index].value * 100)
      || cell.family !== ring[index].family
    ));

    expect(differingCells.length).toBeGreaterThan(20);
    expect(ring.some((cell) => cell.family === 'field')).toBe(true);
    expect(ring.some((cell) => cell.family === 'structure' || cell.family === 'motif')).toBe(true);
  });
});
