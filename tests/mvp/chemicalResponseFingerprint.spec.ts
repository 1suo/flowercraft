import { describe, expect, it } from 'vitest';
import { generateContextContract } from '../../src/flower/contextChemistry.js';
import {
  CHEMICAL_RESPONSE_FINGERPRINT_VERSION,
  chemicalResponseFingerprint,
  createChemicalResponseProbePanel,
} from '../../src/flower/chemicalResponseFingerprint.js';

function sourceFor(seed) {
  return generateContextContract(seed).species.map((item) => ({
    molecule: item.molecule,
    amount: item.quantity,
  }));
}

function expectVectorClose(left, right) {
  expect(left.length).toBe(right.length);
  for (let index = 0; index < left.length; index++) {
    expect(left[index]).toBeCloseTo(right[index], 12);
  }
}

function fingerprint(source) {
  return chemicalResponseFingerprint(source, {
    probes: createChemicalResponseProbePanel(3),
    assumedVolumes: [16],
    totalConcentrations: [1],
    probeConcentration: 0.25,
    reactionSteps: 4,
  });
}

describe('chemical response fingerprint', () => {
  it('computes a paired-control chemistry response without category output', () => {
    const result = fingerprint(sourceFor('fingerprint-contract'));

    expect(result.version).toBe(CHEMICAL_RESPONSE_FINGERPRINT_VERSION);
    expect(result.protocol.contrast).toBe('exposed minus source-only control minus perturbant-only control plus empty-system baseline');
    expect(result.protocol.probes).toEqual(['probe-0', 'probe-1', 'probe-2']);
    expect(result.vector.length).toBeGreaterThan(0);
    expect(Object.keys(result).join(' ')).not.toMatch(/category|class|label/i);
  });

  it('is invariant to source ordering', () => {
    const source = sourceFor('fingerprint-order');
    const left = fingerprint(source);
    const right = fingerprint([...source].reverse());

    expect(left.source.signature).toBe(right.source.signature);
    expectVectorClose(left.vector, right.vector);
  });

  it('is invariant to splitting one species into duplicate entries', () => {
    const source = sourceFor('fingerprint-split');
    const split = source.flatMap((item, index) => (
      index === 0
        ? [
          { ...item, amount: item.amount * 0.35 },
          { ...item, amount: item.amount * 0.65 },
        ]
        : [item]
    ));

    const left = fingerprint(source);
    const right = fingerprint(split);

    expect(left.source.signature).toBe(right.source.signature);
    expectVectorClose(left.vector, right.vector);
  });
});
