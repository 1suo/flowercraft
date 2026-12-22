import { Cell } from '../../src/flower/cell.js';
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
import { Gene, Genotype, isCanonicalGenotypeHex } from '../../src/flower/genotype.js';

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

  it('generates bounded inventories and derives optical response from graph structure', () => {
    const spectra = new Set();
    for (let seed = 0; seed < 64; seed++) {
      const ctx = generateAqueductContext(seed);
      let matter = 0;
      for (const { chemical, amount } of ctx.molecules) {
        matter += chemical.nodes.length * amount;
        for (const n of chemical.nodes) {
          expect(n.type).toBeGreaterThanOrEqual(256);
          expect(n.type).toBeLessThan(512);
          expect(chemical.bondOrderSum[n.id]).toBeLessThanOrEqual(elementInfo(n.type).valence);
        }
        spectra.add(chemical.optics.rgb.map(c => Math.round(c * 10)).join(','));
      }
      expect(matter).toBe(32);
      expect(ctx.molecules.length).toBeLessThanOrEqual(16);
      expect(serializeCanonicalContext(generateAqueductContext(seed))).toEqual(serializeCanonicalContext(ctx));
    }
    expect(spectra.size).toBeGreaterThan(40);
    const nodes = [{type: 259}, {type: 279}];
    const single = new Chemical({ nodes, edges: [[0, 1, 1]] });
    const double = new Chemical({ nodes, edges: [[0, 1, 2]] });
    expect(single.optics.rgb).not.toEqual(double.optics.rgb);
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
  const open = spring.molecules.flatMap(({ chemical },i) => chemical.freeValence ? [i] : []);
  const bridge = spring.molecules.findIndex(({ chemical }) => ChemicalRegistry.react(chemical, null, 'cleave'));
  for (const [a, b, mode] of [[open[0], open[0], 'condense'], [bridge, 0, 'cleave'], [open[0], open[1], 'condense']] as const) {
    const result = reactSpring(spring, a, b, mode);
    expect(result).toBeTruthy();
    expect(inventory(result!.context)).toEqual(initial);
    expect(result!.context.molecules).not.toEqual(spring.molecules);
  }
  expect(reactSpring(spring, -1, 0, 'condense')).toBeNull();
  expect(inventory(spring)).toEqual(initial);
});

it('prevents copy number mutations from bypassing protected opcodes', () => {
  const parent = Genotype.createArchetype('balanced', 17);
  for (let seed = 0; seed < 40; seed++) {
    const child = parent.mutate({ stride: 'wild', lockShape: true, rng: new DeterministicRng(seed) });
    expect(child.genes).toHaveLength(parent.genes.length);
  }
});

it('shares a single division budget across two daughters without creating material', () => {
  const parent = new Cell(1,{energy:.6,structuralMass:.54});
  const chemical = generateAqueductContext(0).molecules[0].chemical;
  parent.storeChemical(chemical,1.2);
  const cells = [parent,parent.spawnDaughter(2,2),parent.spawnDaughter(3,1,false)];
  for (const cell of cells) {
    expect(cell.energy).toBeCloseTo(.14);
    expect(cell.turgor).toBeCloseTo(.4*chemical.traits.mobility/(.4*chemical.traits.mobility+.18));
    expect(cell.structuralMass).toBeCloseTo(.18);
    expect(cell.totalChemicalAmount()).toBeCloseTo(.4);
  }
  expect(parent.storeChemical(chemical,20)).toBeCloseTo(11.6);
  const reservoir = new Map([[chemical.getStructuralKey(),{chemical,amount:1}]]);
  parent.absorbFromReservoir(reservoir);
  expect([...reservoir.values()][0].amount).toBe(1);
});

it('balances reaction products across intracellular and exported inventories', () => {
  const cell = new Cell(1);
  const reagent = new Chemical({nodes:[{type:511,charge:0}],edges:[]});
  cell.storeChemical(reagent,1);
  const sink = new Map();
  cell._runCatalyzedReaction('condense',1,sink);
  expect(sink.size).toBeGreaterThan(0);
  const sites = [...cell.chemicals.values(),...sink.values()]
    .reduce((n,e) => n + e.amount*e.chemical.nodes.length,0);
  expect(sites).toBeCloseTo(1);
});

it('conserves exact state-function reaction energy across bond formation and cleavage and exchanges saturated bridges', () => {
  const dimerA = new Chemical({ nodes: [{ type: 256 }, { type: 273 }], edges: [[0, 1, 1]] });
  const dimerB = new Chemical({ nodes: [{ type: 305 }, { type: 320 }], edges: [[0, 1, 1]] });
  const condensed = ChemicalRegistry.react(dimerA, dimerB, 'condense');
  expect(condensed?.products).toHaveLength(1);
  const cleaved = ChemicalRegistry.react(condensed!.products[0], null, 'cleave');
  expect(cleaved?.products).toHaveLength(2);
  expect(condensed!.energyDelta + cleaved!.energyDelta).toBeCloseTo(0, 4);

  // Fully valence-saturated 2-atom molecules (valence 1 sites: 256 & 272, 288 & 304) still undergo metathesis exchange
  const satA = new Chemical({ nodes: [{ type: 256 }, { type: 272 }], edges: [[0, 1, 1]] });
  const satB = new Chemical({ nodes: [{ type: 288 }, { type: 304 }], edges: [[0, 1, 1]] });
  expect(satA.freeValence).toBe(0);
  expect(satB.freeValence).toBe(0);
  const exchanged = ChemicalRegistry.react(satA, satB, 'chelate');
  expect(exchanged?.products).toHaveLength(2);
  expect(atomBag(exchanged!.products)).toEqual(atomBag([satA, satB]));
});

it('balances the energy of breaking and reforming a carbon bond', () => {
  const chain = new Chemical({
    nodes: Array.from({length: 5}, () => ({type: 'C'})),
    edges: [[0,1,1],[1,2,1],[2,3,1],[3,4,1]],
  });
  const split = ChemicalRegistry.react(chain, null, 'cleave')!;
  const joined = ChemicalRegistry.react(split.products[0], split.products[1], 'condense')!;
  expect(split.energyDelta).toBeLessThan(0);
  expect(joined.energyDelta + split.energyDelta).toBeCloseTo(0, 10);
});

it('keeps repressed tissue quiet regardless of age or generation', () => {
  const gene = new Genotype().getCompiledContracts()[0];
  const silent = { ...gene, promoter: new Float32Array(8).fill(1), repressor: new Float32Array(8) };
  const vm = new GeneVM();
  for (const age of [1, 21, 45]) {
    const intent = vm.execute([silent], new Float32Array(8), new Float32Array(4), age, 2, createEmptyIntent());
    expect(intent.primaryGene).toBe(-1);
    expect(intent.activation).toBe(0);
    expect(intent.rewriteFamily).toBe('none');
    expect(intent.reactionMode).toBe('none');
  }
});

it('decouples promoter/repressor/receptor profiles, supports catalyst-selective reactions, and upgrades pseudo-atom pi bonds', () => {
  const genome = Genotype.createArchetype('star-lotus', 42);
  const contracts = genome.getCompiledContracts();
  // Promoters and repressors must not be locked to repressor[(c+3)&7] === 1 - promoter[c]
  let decoupled = 0;
  for (const c of contracts) {
    expect(c.receptor).toHaveLength(8);
    for (let i = 0; i < 8; i++) {
      if (Math.abs(c.repressor[(i + 3) & 7] - (1 - c.promoter[i])) > 0.05) decoupled++;
    }
  }
  expect(decoupled).toBeGreaterThan(contracts.length * 4);

  // Adjacent open-valence pseudo-atoms can upgrade single -> double bonds via cyclize
  const dimer = new Chemical({ nodes: [{ type: 259 }, { type: 279 }], edges: [[0, 1, 1]] });
  expect(dimer.fingerprint).toHaveLength(8);
  const upgraded = ChemicalRegistry.react(dimer, null, 'cyclize', 1);
  expect(upgraded?.products).toHaveLength(1);
  expect(upgraded!.products[0].edges[0].order).toBe(2);
  expect(atomBag(upgraded!.products)).toEqual(atomBag([dimer]));

  // Catalyst bias selects distinct bridges/sites while strictly conserving stoichiometry
  const chain = new Chemical({
    nodes: [{ type: 259 }, { type: 319 }, { type: 263 }, { type: 303 }, { type: 271 }],
    edges: [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 4, 1]],
  });
  const cleaveKeys = new Set<string>();
  for (let bias = 0; bias < 4; bias++) {
    const res = ChemicalRegistry.react(chain, null, 'cleave', bias);
    expect(res?.products).toHaveLength(2);
    expect(atomBag(res!.products)).toEqual(atomBag([chain]));
    cleaveKeys.add(res!.products.map(p => p.getStructuralKey()).sort().join('+'));
  }
  expect(cleaveKeys.size).toBeGreaterThan(1);
});

it('prunes depleted reactant slots and applies cofactor catalysis and structural epigenetic retention', () => {
  const cell = new Cell(1, { energy: 0.9, structuralMass: 0.8 });
  const reagent = new Chemical({ nodes: [{ type: 259 }, { type: 279 }], edges: [[0, 1, 1]] });
  const key = reagent.getStructuralKey();
  cell.storeChemical(reagent, 0.09);
  // Drain reactant across repeated reactions until depleted; slot must be pruned rather than lingering at 0.
  for (let t = 0; t < 12; t++) cell._runCatalyzedReaction('cyclize', 1, new Map(), 0, 0);
  const leftover = cell.chemicals.get(key);
  if (leftover) expect(leftover.amount).toBeGreaterThan(1e-4);

  // Chemistry-driven lignification: rigid ringed polymers lignify & lock epigenetic fate,
  // while small mobile solutes with high turgor reversibly soften structuralMass.
  const mobileSolute = new Chemical({ nodes: [{ type: 256 }], edges: [] });
  const rigidPolymer = new Chemical({
    nodes: Array.from({ length: 6 }, () => ({ type: 259 })),
    edges: [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 0, 1], [0, 3, 1], [1, 4, 1]],
  });
  const soft = new Cell(2, { structuralMass: 0.45, epigenetic: [0.8, 0, 0, 0] });
  const rigid = new Cell(3, { structuralMass: 0.45, epigenetic: [0.8, 0, 0, 0] });
  soft.storeChemical(mobileSolute, 3.0);
  rigid.storeChemical(rigidPolymer, 3.0);
  const idleIntent = createEmptyIntent();
  for (let t = 0; t < 5; t++) {
    soft.metabolize(idleIntent);
    rigid.metabolize(idleIntent);
  }
  expect(rigid.lignification).toBeGreaterThan(soft.lignification);
  expect(rigid.epigenetic[0]).toBeGreaterThan(soft.epigenetic[0]);
  expect(rigid.structuralMass).toBeGreaterThan(0.45);
  expect(soft.structuralMass).toBeLessThan(0.45);
});

it('separates non-coding cis/active-site headers from coding opcodes and supports reversible rings, pi-reductions, and isomerization', () => {
  // 1. Coding mutations must not perturb non-coding cis-regulatory or active-site pockets
  const baseSeq = 'AAACAGAATCTC' + 'CATGCGTTACGAACGTTCGA'; // 6 cis words (12 nucs) + 10 coding words (20 nucs)
  const mutatedCodingSeq = 'AAACAGAATCTC' + 'GGGTTTCCCAAAGGTTCCAA';
  const c1 = Genotype.fromHexString(new Genotype([baseSeq]).toHexString()).getCompiledContracts()[0];
  const c2 = Genotype.fromHexString(new Genotype([mutatedCodingSeq]).toHexString()).getCompiledContracts()[0];
  expect(c1.cisLength).toBe(6);
  expect(c1.promoter).toEqual(c2.promoter);
  expect(c1.repressor).toEqual(c2.repressor);
  expect(c1.receptor).toEqual(c2.receptor);
  expect(c1.enzyme.s1).toEqual(c2.enzyme.s1);
  expect(c1.enzyme.s2).toEqual(c2.enzyme.s2);
  expect(c1.codingOpcodes).not.toEqual(c2.codingOpcodes);

  // 2. Reversible ring closure <-> ring opening with exact state-function energy cancellation
  const openChain = new Chemical({
    nodes: [{ type: 259 }, { type: 257 }, { type: 295 }], // middle atom valence 2 (saturated), ends open
    edges: [[0, 1, 1], [1, 2, 1]],
  });
  const closedRing = ChemicalRegistry.react(openChain, null, 'cyclize', c1.enzyme)!;
  expect(closedRing.products).toHaveLength(1);
  expect(closedRing.products[0].ringCount).toBe(1);
  const reopened = ChemicalRegistry.react(closedRing.products[0], null, 'open_ring', c1.enzyme)!;
  expect(reopened.products).toHaveLength(1);
  expect(reopened.products[0].ringCount).toBe(0);
  expect(atomBag(reopened.products)).toEqual(atomBag([openChain]));
  expect(closedRing.energyDelta + reopened.energyDelta).toBeCloseTo(0, 8);

  // 3. Reversible pi-bond upgrade <-> bond-order reduction
  const dimer = new Chemical({ nodes: [{ type: 259 }, { type: 279 }], edges: [[0, 1, 1]] });
  const piUp = ChemicalRegistry.react(dimer, null, 'cyclize', 1)!;
  expect(piUp.products[0].edges[0].order).toBe(2);
  const piDown = ChemicalRegistry.react(piUp.products[0], null, 'reduce')!;
  expect(piDown.products[0].edges[0].order).toBe(1);
  expect(piUp.energyDelta + piDown.energyDelta).toBeCloseTo(0, 8);

  // 4. Intramolecular 2-bond skeletal isomerization conserving all atoms & valences
  const branched = new Chemical({
    nodes: [{ type: 258 }, { type: 273 }, { type: 290 }, { type: 304 }],
    edges: [[0, 1, 1], [0, 2, 1], [2, 3, 1]],
  });
  const isomer = ChemicalRegistry.react(branched, null, 'exchange')!;
  expect(isomer).toBeTruthy();
  expect(isomer.products).toHaveLength(1);
  expect(isomer.products[0].getStructuralKey()).not.toBe(branched.getStructuralKey());
  expect(atomBag(isomer.products)).toEqual(atomBag([branched]));
});

it('executes native binary Gene nibbles without string materialization and backs Cell inventories with typed slots', () => {
  // Odd (5 opcodes) and even (8 opcodes) nibble genes round-trip through canonical hg01 without string parsing
  const oddOps = Uint8Array.from([0b0001, 0b1011, 0b1100, 0b0110, 0b1111]); // AT, CG, GA, TC, GG
  const evenOps = Uint8Array.from([0, 3, 5, 8, 10, 12, 14, 15]);
  const gOdd = Gene.fromOpcodes(oddOps);
  const gEven = Gene.fromOpcodes(evenOps);
  const gt = new Genotype([gOdd, gEven]);
  expect((gt.genes[0] as any)._sequence).toBeNull();
  const hex = gt.toHexString();
  expect(isCanonicalGenotypeHex(hex)).toBe(true);
  // Encoding + compiling contracts must never force lazy ATCG string allocation
  gt.getCompiledContracts();
  expect((gt.genes[0] as any)._sequence).toBeNull();
  const decoded = Genotype.fromHexString(hex);
  expect(Array.from(decoded.genes[0].opcodes)).toEqual(Array.from(oddOps));
  expect(Array.from(decoded.genes[1].opcodes)).toEqual(Array.from(evenOps));
  expect(decoded.genes[0].sequence).toBe('ATCGGATCGG');

  // Cell typed-array chemical slots expose a live Map-compatible facade
  const cell = new Cell(7);
  const m1 = ChemicalRegistry.register(new Chemical({ nodes: [{ type: 261 }, { type: 289 }], edges: [[0, 1, 1]] }));
  const m2 = ChemicalRegistry.register(new Chemical({ nodes: [{ type: 310 }, { type: 333 }, { type: 277 }], edges: [[0, 1, 1], [1, 2, 1]] }));
  expect(cell.storeChemical(m1, 1.5)).toBeCloseTo(1.5, 6);
  expect(cell.storeChemical(m2, 0.75)).toBeCloseTo(0.75, 6);
  expect((cell as any)._chemCount).toBe(2);
  expect((cell as any)._chemicalsFacade).toBeNull();
  expect(cell.chemicals.size).toBe(2);
  expect(cell.chemicals.get(m1.getStructuralKey())?.amount).toBeCloseTo(1.5, 6);
  expect(cell.chemicals.delete(m1.getStructuralKey())).toBe(true);
  expect(cell.chemicals.size).toBe(1);
});
