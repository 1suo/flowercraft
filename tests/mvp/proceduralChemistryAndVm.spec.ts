import { describe, expect, it } from 'vitest';
import { Chemical, ChemicalRegistry, elementInfo } from '../../src/flower/chemical.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  deserializeCanonicalContext,
  generateAqueductContext,
  mutateContextChemistry,
  normalizeContext,
  reactSpring,
  serializeCanonicalContext,
} from '../../src/flower/contextChemistry.js';
import { DeterministicRng } from '../../src/flower/determinism.js';
import { createEmptyIntent, evaluatePromoterContract, GeneVM } from '../../src/flower/genevm.js';
import { Genotype, isCanonicalGenotypeHex } from '../../src/flower/genotype.js';

function atomBag(chemicals: Chemical[]) {
  const counts: Record<string, number> = {};
  let charge = 0;
  for (const c of chemicals) {
    for (const n of c.nodes) {
      const sym = elementInfo(n.type).symbol;
      counts[sym] = (counts[sym] || 0) + 1;
      charge += n.charge;
    }
  }
  return { counts, charge };
}

describe('Procedural Molecular-Graph Chemistry & GeneVM', () => {
  it('assigns identical canonical structural keys to permuted isomorphic molecular graphs', () => {
    const a = new Chemical({
      nodes: [{ type: 'Cu' }, { type: 'N' }, { type: 'C' }, { type: 'S' }],
      edges: [[0, 1, 1], [1, 2, 2], [2, 3, 1]],
    });
    const b = new Chemical({
      nodes: [{ type: 'S' }, { type: 'C' }, { type: 'N' }, { type: 'Cu' }],
      edges: [[0, 1, 1], [1, 2, 2], [2, 3, 1]],
    });
    expect(a.getStructuralKey()).toBe(b.getStructuralKey());
  });

  it('strictly conserves elemental atom counts and formal charges across all reaction modes', () => {
    const molecules = BABYLON_AQUEDUCT_PRESETS.flatMap((p) => p.molecules.map((m) => m.chemical));
    let reactionCount = 0;

    for (const mode of ['condense', 'cyclize', 'chelate', 'cleave'] as const) {
      for (let i = 0; i < molecules.length; i++) {
        const m1 = molecules[i];
        const m2 = molecules[(i + 2) % molecules.length];
        const unary = mode === 'cyclize' || mode === 'cleave';
        const res = ChemicalRegistry.react(m1, unary ? null : m2, mode);
        if (!res) continue;
        reactionCount++;
        const before = atomBag(unary ? [m1] : [m1, m2]);
        const after = atomBag(res.products);
        expect(after.charge).toBe(before.charge);
        expect(after.counts).toEqual(before.counts);
      }
    }
    expect(reactionCount).toBeGreaterThanOrEqual(6);
  });

  it('derives distinct graph-orbital chromophore RGB profiles from molecular coordination and conjugation', () => {
    const presetMap = new Map(
      BABYLON_AQUEDUCT_PRESETS.flatMap((p) => p.molecules.map((m) => [m.chemical.id, m.chemical])),
    );
    const chlorin = presetMap.get('mol_mg_chlorin')!;
    const flavylium = presetMap.get('mol_flavylium')!;
    const lapis = presetMap.get('mol_cu_lapis')!;

    // Mg-chlorin reflects peak green
    expect(chlorin.optics.rgb[1]).toBeGreaterThan(chlorin.optics.rgb[0]);
    expect(chlorin.optics.rgb[1]).toBeGreaterThan(chlorin.optics.rgb[2]);

    // Flavylium O+ ring reflects peak red/magenta (absorbs green)
    expect(flavylium.optics.rgb[0]).toBeGreaterThan(flavylium.optics.rgb[1]);

    // Cu-lapis reflects peak cyan/blue (absorbs red)
    expect(lapis.optics.rgb[2]).toBeGreaterThan(lapis.optics.rgb[0]);
  });

  it('canonically serializes, brews, and drifts hg-chem-1 aqueduct contexts', () => {
    const brewed = generateAqueductContext(7788);
    const serialized = serializeCanonicalContext(brewed);
    const parsed = deserializeCanonicalContext(serialized);
    expect(serializeCanonicalContext(parsed)).toBe(serialized);

    const drifted = mutateContextChemistry(brewed, 99, 0.3);
    expect(drifted.molecules.length).toBeGreaterThanOrEqual(brewed.molecules.length);
  });

  it('compiles hg01 genotypes, respects trait locks, recombines via homologous crossover, and executes GeneVM', () => {
    const parentA = Genotype.createArchetype('star-lotus', 11);
    const parentB = Genotype.createArchetype('hanging-vine', 22);
    const hex = parentA.toHexString();
    expect(isCanonicalGenotypeHex(hex)).toBe(true);
    expect(Genotype.fromHexString(hex).toHexString()).toBe(hex);

    const child = Genotype.crossover(parentA, parentB, new DeterministicRng(33)).mutate({
      stride: 'wild',
      lockColor: true,
      rng: new DeterministicRng(44),
    });
    expect(isCanonicalGenotypeHex(child.toHexString())).toBe(true);

    const contracts = child.getCompiledContracts();
    const state8 = new Float32Array([0.9, 0.85, 0.7, 0.4, 0.6, 0.8, 0.3, 0.5]);
    const act = evaluatePromoterContract(contracts[0], state8);
    expect(act).toBeGreaterThanOrEqual(0);
    expect(act).toBeLessThanOrEqual(1);

    const vm = new GeneVM();
    const intent = vm.execute(contracts, state8, new Float32Array(4), 5, 1, createEmptyIntent());
    expect(intent.permeability).toBeGreaterThan(0);
    expect(intent.edgeScale).toBeGreaterThanOrEqual(0.7);
  });
});

it('balances the whole spring for self-coupling, cleavage and distinct reactants', () => {
  const spring = normalizeContext(BABYLON_AQUEDUCT_PRESETS[0]);
  const inventory = (ctx: typeof spring) => {
    const totals: Record<string, number> = { charge: 0 };
    for (const { chemical, amount } of ctx.molecules) {
      const units = Math.round(amount * 10000);
      for (const node of chemical.nodes) {
        totals[node.type] = (totals[node.type] || 0) + units;
        totals.charge += node.charge * units;
      }
    }
    return totals;
  };
  const initial = inventory(spring);
  const water = spring.molecules.findIndex(m => m.chemical.formula === 'H2O');
  const silicate = spring.molecules.findIndex(m => m.chemical.formula.includes('Si'));
  for (const [a, b, mode] of [[water, water, 'condense'], [silicate, water, 'cleave'], [water, silicate, 'condense']] as const) {
    const result = reactSpring(spring, a, b, mode);
    expect(result).toBeTruthy();
    expect(inventory(result!.context)).toEqual(initial);
    expect(result!.context.molecules).not.toEqual(spring.molecules);
  }
  expect(reactSpring(spring, -1, water, 'condense')).toBeNull();
  expect(inventory(spring)).toEqual(initial);
});

it('prevents copy number mutations from bypassing protected opcodes', () => {
  const parent = Genotype.createArchetype('balanced', 17);
  for (let seed = 0; seed < 40; seed++) {
    const child = parent.mutate({ stride: 'wild', lockShape: true, rng: new DeterministicRng(seed) });
    expect(child.genes).toHaveLength(parent.genes.length);
  }
});
