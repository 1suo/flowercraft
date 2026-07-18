import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import {
  atomInventoryOf,
  CONTEXT_MATTER_BASIS,
  CONTEXT_SOURCE_ENTRY_LIMIT,
  contextContractFromSource,
  contextSourceFromContract,
  generateContextContract,
} from '../../src/flower/contextChemistry.js';
import { Cell } from '../../src/flower/cell.js';
import { Chemical, ChemicalRegistry } from '../../src/flower/chemical.js';
import { structuralKeyOf } from '../../src/flower/determinism.js';
import { CONTEXT_MODES, Flower } from '../../src/flower/flower.js';
import { Genotype } from '../../src/flower/genotype.js';
import { useFlowerStore } from '../../src/store/flowerStore.js';

function atomMatterOf(source) {
  return source.reduce(
    (sum, item) => sum + Number(item.quantity ?? item.amount) * item.molecule.nodes.length,
    0,
  );
}

function runtimeSourceOf(contract) {
  return contextSourceFromContract(contract).map((item) => ({
    chemical: Chemical.fromSerialized(item.molecule),
    amount: item.amount,
    quantity: item.quantity,
    ...(item.context ? { context: item.context } : {}),
  }));
}

function expectConnectedValenceValid(serialized) {
  const chemical = Chemical.fromSerialized(serialized);
  const adjacency = chemical.nodes.map(() => []);
  const usedValence = chemical.nodes.map(() => 0);
  for (const edge of chemical.edges) {
    const [left, right, type] = Array.isArray(edge)
      ? edge
      : [edge.a, edge.b, edge.type];
    adjacency[left].push(right);
    adjacency[right].push(left);
    usedValence[left] += (type || 0) + 1;
    usedValence[right] += (type || 0) + 1;
  }
  const visited = new Set([0]);
  const queue = [0];
  while (queue.length) {
    const current = queue.shift();
    if (current === undefined) break;
    for (const neighbor of adjacency[current] || []) {
      if (visited.has(neighbor)) continue;
      visited.add(neighbor);
      queue.push(neighbor);
    }
  }
  expect(visited.size).toBe(chemical.nodes.length);
  chemical.nodes.forEach((node, index) => {
    expect(usedValence[index]).toBeLessThanOrEqual(Chemical.extractValence(node.type));
  });
}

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
  it('replays deterministically and spends the exact atom-matter budget', () => {
    for (const totalMatter of [1, 11, 47, 63]) {
      const contract = generateContextContract('inventory-ledger', { totalMatter });
      expect(generateContextContract('inventory-ledger', { totalMatter })).toEqual(contract);
      expect(contract.matterBasis).toBe(CONTEXT_MATTER_BASIS);
      expect(contract.totalMatter).toBe(totalMatter);
      expect(contract.species.length).toBeGreaterThan(0);
      expect(contract.species.length).toBeLessThanOrEqual(CONTEXT_SOURCE_ENTRY_LIMIT);
      expect(contract.generation.residualInventory).toEqual([]);

      const used = atomInventoryOf(contract);
      const usedTotal = atomMatterOf(contract.species);
      expect(usedTotal).toBe(totalMatter);
      for (const item of contract.generation.initialInventory) {
        expect(used[item.type]).toBe(item.quantity);
      }
    }
    expect(() => generateContextContract('invalid-budget', { totalMatter: 65 }))
      .toThrow(/totalMatter must be an integer from 1 to 64/);
    expect(() => generateContextContract('fractional-budget', { totalMatter: 1.5 }))
      .toThrow(/totalMatter must be an integer from 1 to 64/);
    expect(() => generateContextContract('rounded-overflow', { totalMatter: 64.1 }))
      .toThrow(/totalMatter must be an integer from 1 to 64/);
    expect(() => generateContextContract('string-budget', { totalMatter: '48' }))
      .toThrow(/totalMatter must be an integer from 1 to 64/);
  });

  it('chooses one atom palette per run and builds varied connected graph sizes from it', () => {
    const contract = generateContextContract('inventory-ledger');
    const other = generateContextContract('different-inventory-ledger');
    const palette = new Set(contract.generation.atomTypes);
    const keys = contract.species.map((item) => structuralKeyOf(Chemical.fromSerialized(item.molecule)));
    const sizes = contract.species.map((item) => item.molecule.nodes.length);

    expect(contract.generation.atomTypes).not.toEqual(other.generation.atomTypes);
    expect(generateContextContract('inventory-ledger', { speciesLimit: 1 }).generation.atomTypes)
      .toEqual(contract.generation.atomTypes);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(sizes).size).toBeGreaterThan(1);
    expect(sizes.some((size) => size > 2)).toBe(true);
    for (const item of contract.species) {
      expect(item.quantity).toBeGreaterThan(0);
      expect(item.molecule.nodes.length).toBeGreaterThanOrEqual(1);
      expect(item.molecule.nodes.length).toBeLessThanOrEqual(10);
      for (const node of item.molecule.nodes) expect(palette.has(node.type)).toBe(true);
      expectConnectedValenceValid(item.molecule);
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
    expect(restored.matterBasis).toBe(contract.matterBasis);
    expect(restored.totalMatter).toBe(contract.totalMatter);
    expect(restored.species).toEqual(contract.species);
    expect(Object.keys(envelope).sort()).toEqual([
      'fluxRate',
      'matterBasis',
      'mode',
      'version',
    ]);
  });

  it('preserves the exact generated matter budget when constructing the runtime field', () => {
    const contract = generateContextContract('runtime-matter-ledger', { totalMatter: 63 });
    const flower = new Flower(new Genotype(), { contextSource: runtimeSourceOf(contract) });
    const runtimeMatter = [...flower.contextSource.values()].reduce(
      (sum, item) => sum + item.amount * item.chemical.nodes.length,
      0,
    );

    expect(runtimeMatter).toBe(63);
  });

  it('aggregates isomorphic source rows without losing their atom matter at runtime', () => {
    ChemicalRegistry.clear();
    const contract = generateContextContract('duplicate-structure-ledger');
    const source = runtimeSourceOf(contract);
    const original = source.find((item) => item.chemical.nodes.length >= 2) || source[0];
    const duplicate = Chemical.fromSerialized(original.chemical.serialize());
    duplicate.id = `${duplicate.id}_duplicate`;
    const duplicateAmount = 0.5;
    const expectedMatter = contract.totalMatter + duplicate.nodes.length * duplicateAmount;

    const flower = new Flower(new Genotype(), {
      contextSource: [...source, { chemical: duplicate, amount: duplicateAmount, quantity: duplicateAmount }],
    });
    const runtimeMatter = [...flower.contextSource.values()].reduce(
      (sum, item) => sum + item.amount * item.chemical.nodes.length,
      0,
    );

    expect(flower.contextSource.size).toBe(contract.species.length);
    expect(runtimeMatter).toBe(expectedMatter);
    ChemicalRegistry.clear();
  });

  it('keeps legacy fc-context-2 quantity scaling and replay settings compatible', () => {
    const contract = generateContextContract('legacy-generated-envelope', { totalMatter: 11 });
    const source = contextSourceFromContract(contract);
    source[0].context = { version: 'fc-context-2', mode: 'manual', fluxRate: 0.37 };
    const flower = new Flower(new Genotype(), { contextSource: runtimeSourceOf({ ...contract, version: 'fc-context-2', matterBasis: undefined }) });

    expect([...flower.contextSource.values()].reduce((sum, item) => sum + item.amount, 0)).toBeCloseTo(48, 10);

    setActivePinia(createPinia());
    const store = useFlowerStore();
    store.setEnvironmentContextSource(source, 'saved');
    expect(store.contextMode).toBe('manual');
    expect(store.contextFluxRate).toBe(0.37);
  });

  it('routes Lab randomization through exact, independently sampled palettes', () => {
    setActivePinia(createPinia());
    const uuid = vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000001')
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000002');
    const store = useFlowerStore();

    const first = store.regenerateEnvironmentContextSource();
    const second = store.regenerateEnvironmentContextSource();
    const firstContract = contextContractFromSource(first);
    const secondContract = contextContractFromSource(second);
    const paletteOf = (source) => [...new Set(source.flatMap((item) => (
      item.molecule.nodes.map((node) => node.type)
    )))].sort((left, right) => left - right);

    expect(atomMatterOf(first)).toBe(48);
    expect(atomMatterOf(second)).toBe(48);
    expect(firstContract.totalMatter).toBe(48);
    expect(secondContract.totalMatter).toBe(48);
    expect(paletteOf(first)).not.toEqual(paletteOf(second));
    uuid.mockRestore();
  });

  it('re-homes generated amount semantics when the metadata-bearing editor row is removed', () => {
    setActivePinia(createPinia());
    const store = useFlowerStore();
    const source = contextSourceFromContract(generateContextContract('edited-envelope'));
    store.setEnvironmentContextSource(source, 'generated');
    store.setEnvironmentContextSource(source.slice(1), 'editor');
    const edited = store.environmentContextSource;
    const restored = contextContractFromSource(edited);

    expect(edited[0].context).toMatchObject({
      version: 'fc-context-3',
      matterBasis: CONTEXT_MATTER_BASIS,
    });
    expect(restored.totalMatter).toBe(atomMatterOf(edited));
    const flower = new Flower(new Genotype(), { contextSource: runtimeSourceOf(restored) });
    const runtimeMatter = [...flower.contextSource.values()].reduce(
      (sum, item) => sum + item.amount * item.chemical.nodes.length,
      0,
    );
    expect(runtimeMatter).toBe(restored.totalMatter);
  });

  it('can load a champion genotype without replacing a fresh persistable environment', async () => {
    setActivePinia(createPinia());
    const championContext = contextSourceFromContract(generateContextContract('champion-context'));
    const championHex = new Genotype().toHexString();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      current: { genotypeHex: championHex, contextSource: championContext },
    })));
    vi.stubGlobal('fetch', fetchMock);

    const retainedStore = useFlowerStore();
    retainedStore.createFlower(new Genotype());
    const retainedEnvironment = retainedStore.environmentContextSource;
    await retainedStore.loadCurrentChampionDefault({ adoptContext: false });
    expect(retainedStore.activeGenotypeSource).toBe('live-champion');
    expect(retainedStore.environmentContextSource).toEqual(retainedEnvironment);

    setActivePinia(createPinia());
    const adoptingStore = useFlowerStore();
    await adoptingStore.loadCurrentChampionDefault();
    expect(adoptingStore.environmentContextSource).toEqual(championContext);

    vi.unstubAllGlobals();
  });

  it('merges an equivalent editor molecule into its canonical source row', () => {
    setActivePinia(createPinia());
    const store = useFlowerStore();
    const source = contextSourceFromContract(generateContextContract('edited-duplicate-structure'));
    store.setEnvironmentContextSource(source, 'generated');
    const duplicateAmount = 0.25;
    const duplicate = {
      molecule: { ...structuredClone(source[0].molecule), id: `${source[0].molecule.id}_copy` },
      amount: duplicateAmount,
      quantity: duplicateAmount,
    };

    const edited = store.setEnvironmentContextSource([...source, duplicate], 'editor');
    const restored = contextContractFromSource(edited);

    expect(edited).toHaveLength(source.length);
    expect(edited[0].amount).toBe(source[0].amount + duplicateAmount);
    expect(restored.totalMatter).toBe(48 + source[0].molecule.nodes.length * duplicateAmount);
  });

  it('rejects an edited v3 source that exceeds the atom-matter cap without replacing the active source', () => {
    setActivePinia(createPinia());
    const store = useFlowerStore();
    const source = contextSourceFromContract(generateContextContract('edited-matter-cap'));
    store.setEnvironmentContextSource(source, 'generated');
    const before = store.environmentContextSource;
    const extra = new Chemical('editor_cap_extra');
    extra.nodes = Array.from({ length: 10 }, (_, id) => ({
      atomId: id,
      id,
      type: 3,
      charge: 0,
      x: 0,
      y: 0,
      z: 0,
    }));
    extra.edges = Array.from({ length: 9 }, (_, id) => [id, id + 1, 0]);
    extra.initTopology();

    expect(() => store.setEnvironmentContextSource([
      ...source,
      { molecule: extra.serialize(), amount: 2, quantity: 2 },
    ], 'editor')).toThrow(/atom matter/);
    expect(store.environmentContextSource).toEqual(before);

    expect(() => new Flower(new Genotype(), {
      contextSource: runtimeSourceOf({
        ...contextContractFromSource(source),
        species: [
          ...contextContractFromSource(source).species,
          { molecule: extra.serialize(), amount: 2, quantity: 2 },
        ],
      }),
    })).toThrow(/64-unit limit/);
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
