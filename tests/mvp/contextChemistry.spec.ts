import { describe, expect, it } from 'vitest';
import {
  atomInventoryOf,
  contextContractFromSource,
  contextReactionFingerprint,
  contextResponseClass,
  contextSourceFromContract,
  generateContextContract,
} from '../../src/flower/contextChemistry.js';
import { Chemical } from '../../src/flower/chemical.js';
import { Flower } from '../../src/flower/flower.js';
import { Genotype } from '../../src/flower/genotype.js';

describe('generated chemistry context contract', () => {
  it('replays deterministically and balances its per-atom inventory', () => {
    const contract = generateContextContract('inventory-ledger');
    expect(generateContextContract('inventory-ledger')).toEqual(contract);
    expect(contract.species.length).toBeGreaterThan(0);
    expect(contract.species.length).toBeLessThanOrEqual(16);

    const used = atomInventoryOf(contract);
    const residual = new Map(contract.residualInventory.map((item) => [item.type, item.quantity]));
    for (const item of contract.initialInventory) {
      expect((used[item.type] || 0) + (residual.get(item.type) || 0)).toBeCloseTo(item.quantity, 5);
    }
  });

  it('round-trips versioned replay metadata through the persisted array contract', () => {
    const contract = generateContextContract('persisted-envelope');
    const source = contextSourceFromContract(contract);
    const restored = contextContractFromSource(JSON.parse(JSON.stringify(source)));

    expect(restored.version).toBe(contract.version);
    expect(restored.volume).toBe(contract.volume);
    expect(restored.fluxRate).toBe(contract.fluxRate);
    expect(restored.speciationLaw).toBe(contract.speciationLaw);
    expect(restored.initialInventory).toEqual(contract.initialInventory);
    expect(restored.species).toEqual(contract.species);
  });

  it('replenishes every reservoir species at its declared proportional flux', () => {
    const contract = generateContextContract('proportional-flux');
    const contextSource = contract.species.map((item) => ({
      chemical: Chemical.fromSerialized(item.molecule),
      amount: item.quantity,
    }));
    const flower = new Flower(new Genotype(), {
      contextSource,
      contextMode: contract.mode,
      contextFluxRate: contract.fluxRate,
    });
    const [id, source] = [...flower.contextSource.entries()]
      .sort((left, right) => left[1].amount - right[1].amount)[0];
    flower.externalChemicals.get(id).amount = 0;

    flower.maintainExternalContext();

    expect(flower.externalChemicals.get(id).amount)
      .toBeCloseTo(source.amount * contract.fluxRate, 10);
  });
});

describe('paired reaction fingerprint', () => {
  it('is deterministic and invariant to species order and duplicate splitting', () => {
    const source = contextSourceFromContract(generateContextContract('fingerprint-invariance'));
    const original = contextReactionFingerprint(source);
    const reordered = contextReactionFingerprint([...source].reverse());
    const split = source.flatMap((item, index) => index === 0
      ? [{ ...item, amount: item.amount / 2, quantity: item.quantity / 2 }, { ...item, context: undefined, amount: item.amount / 2, quantity: item.quantity / 2 }]
      : [item]);

    expect(reordered).toEqual(original);
    expect(contextReactionFingerprint(split)).toEqual(original);
  });

  it('separates generated contexts and derives response classes from measured probes', () => {
    const left = contextReactionFingerprint(generateContextContract('fingerprint-left'));
    const right = contextReactionFingerprint(generateContextContract('fingerprint-right'));
    expect(left.vector).toHaveLength(103);
    expect(left.probes).toHaveLength(8);
    expect(left.vector).not.toEqual(right.vector);
    expect(contextResponseClass(left).label).toMatch(/^(Joining|Merging|Exchanging|Charge-shifting|Cleaving|Fragmenting|Quiet|Mixed)$/);
  });
});
