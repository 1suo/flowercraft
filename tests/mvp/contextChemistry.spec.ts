import { describe, expect, it } from 'vitest';
import {
  atomInventoryOf,
  contextContractFromSource,
  contextSourceFromContract,
  generateContextContract,
} from '../../src/flower/contextChemistry.js';
import { Cell } from '../../src/flower/cell.js';
import { Chemical } from '../../src/flower/chemical.js';
import { CONTEXT_MODES, Flower } from '../../src/flower/flower.js';
import { Genotype } from '../../src/flower/genotype.js';

function addTestCell(flower, id) {
  const cell = new Cell(
    id,
    flower.genotype,
    { x: 0, y: 0 },
    { light: 1, temperature: 25 },
    flower.modifyGraph.bind(flower),
    0,
    0,
    flower.getTopologyContextBytes.bind(flower),
  );
  flower.cells.push(cell);
  flower.cellsById.set(id, cell);
  flower._seedExteriorReservoir(id);
  flower._syncExternalChemicalsFromExterior();
  return cell;
}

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

  it('replenishes every reservoir species at its exposure-scaled proportional flux', () => {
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
    const cell = flower.cells[0];
    const reservoir = flower.exteriorChemicalsByCellId.get(cell.id);
    reservoir.get(id).amount = 0;
    const exposure = flower.getEnvironmentExposure(cell);

    flower.maintainExternalContext();

    expect(reservoir.get(id).amount)
      .toBeCloseTo(source.amount * contract.fluxRate * exposure, 10);
    expect(flower.externalChemicals.get(id).amount)
      .toBeCloseTo(source.amount * contract.fluxRate * exposure, 10);
  });

  it('absorbs from per-cell exterior reservoirs instead of one shared global pool', () => {
    const [species] = generateContextContract('local-exterior-reservoir').species;
    const contextSource = [{ chemical: Chemical.fromSerialized(species.molecule), amount: 10 }];
    const flower = new Flower(new Genotype(), {
      contextSource,
      contextMode: CONTEXT_MODES.MANUAL,
    });
    const root = flower.cells[0];
    const neighbor = addTestCell(flower, 1);
    root.descriptor = 255n << 40n;
    neighbor.descriptor = 0n;

    const [id] = flower.contextSource.keys();
    const rootReservoir = flower.exteriorChemicalsByCellId.get(root.id);
    const neighborReservoir = flower.exteriorChemicalsByCellId.get(neighbor.id);
    rootReservoir.get(id).amount = 10;
    neighborReservoir.get(id).amount = 10;
    const absorbed = 10 * root.getChemicalAbsorptionFactor(contextSource[0].chemical) * 0.5;

    flower.absorbExternalChemistry(0.5);

    expect(rootReservoir.get(id).amount).toBeCloseTo(10 - absorbed, 10);
    expect(neighborReservoir.get(id).amount).toBeCloseTo(10, 10);
    expect(flower.externalChemicals.get(id).amount).toBeCloseTo((20 - absorbed) / 2, 10);
  });

  it('refills each local exterior reservoir independently by exposure in autoinject mode', () => {
    const [species] = generateContextContract('local-autoinject-reservoir').species;
    const contextSource = [{ chemical: Chemical.fromSerialized(species.molecule), amount: 12 }];
    const flower = new Flower(new Genotype(), {
      contextSource,
      contextMode: CONTEXT_MODES.AUTOINJECT,
      contextFluxRate: 0.25,
    });
    addTestCell(flower, 1);

    const [id] = flower.contextSource.keys();
    const expected = new Map();
    for (const cell of flower.cells) {
      const reservoir = flower.exteriorChemicalsByCellId.get(cell.id);
      reservoir.get(id).amount = 0;
      expected.set(cell.id, 12 * 0.25 * flower.getEnvironmentExposure(cell));
    }

    flower.maintainExternalContext();

    let total = 0;
    for (const cell of flower.cells) {
      const amount = flower.exteriorChemicalsByCellId.get(cell.id).get(id).amount;
      expect(amount).toBeCloseTo(expected.get(cell.id), 10);
      total += amount;
    }
    expect(flower.externalChemicals.get(id).amount).toBeCloseTo(total / flower.cells.length, 10);
  });
});
