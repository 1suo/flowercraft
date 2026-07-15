import { describe, expect, it } from 'vitest';
import {
  atomInventoryOf,
  contextContractFromSource,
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
    const residual = new Map(contract.generation.residualInventory.map((item) => [item.type, item.quantity]));
    for (const item of contract.generation.initialInventory) {
      expect((used[item.type] || 0) + (residual.get(item.type) || 0)).toBeCloseTo(item.quantity, 5);
    }
  });

  it('persists only fields consumed by runtime replay', () => {
    const contract = generateContextContract('persisted-envelope');
    const source = contextSourceFromContract(contract);
    const restored = contextContractFromSource(JSON.parse(JSON.stringify(source)));
    const envelope = source.find((item) => item.context)?.context;

    expect(restored.version).toBe(contract.version);
    expect(restored.mode).toBe(contract.mode);
    expect(restored.fluxRate).toBe(contract.fluxRate);
    expect(restored.species).toEqual(contract.species);
    expect(Object.keys(envelope).sort()).toEqual(['fluxRate', 'mode', 'version']);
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
