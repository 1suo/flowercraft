import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { Chemical, ChemicalRegistry, elementInfo } from '../src/flower/chemical.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  deserializeCanonicalContext,
  generateAqueductContext,
  serializeCanonicalContext,
} from '../src/flower/contextChemistry.js';
import { DeterministicRng } from '../src/flower/determinism.js';
import { Flower } from '../src/flower/flower.js';
import { Genotype, isCanonicalGenotypeHex } from '../src/flower/genotype.js';
import { screenDiverseMutationBatch } from '../src/flower/phenotypeSelection.js';
import { HangingGardensEcosystem } from '../src/flower/terraceEcology.js';

function countAtomsAndCharge(chemicals) {
  const atoms = new Map();
  let charge = 0;
  for (const chem of chemicals) {
    for (const node of chem.nodes) {
      const sym = elementInfo(node.type).symbol;
      atoms.set(sym, (atoms.get(sym) || 0) + 1);
      charge += node.charge;
    }
  }
  return { atoms, charge };
}

function assertSameStoichiometry(reactants, products, label) {
  const r = countAtomsAndCharge(reactants);
  const p = countAtomsAndCharge(products);
  assert.equal(p.charge, r.charge, `${label}: formal charge must be strictly conserved`);
  assert.equal(p.atoms.size, r.atoms.size, `${label}: distinct element set must match`);
  for (const [sym, count] of r.atoms.entries()) {
    assert.equal(p.atoms.get(sym), count, `${label}: atom count for ${sym} must be conserved`);
  }
}

// 1. Weisfeiler-Lehman Molecular Canonicalization Invariance
{
  const molA = new Chemical({
    nodes: [
      { id: 0, type: 'Mg', charge: 0 },
      { id: 1, type: 'N', charge: 0 },
      { id: 2, type: 'C', charge: 0 },
      { id: 3, type: 'O', charge: 0 },
    ],
    edges: [[0, 1, 1], [1, 2, 2], [2, 3, 1]],
  });
  const molPermuted = new Chemical({
    nodes: [
      { id: 0, type: 'O', charge: 0 },
      { id: 1, type: 'C', charge: 0 },
      { id: 2, type: 'N', charge: 0 },
      { id: 3, type: 'Mg', charge: 0 },
    ],
    edges: [[3, 2, 1], [2, 1, 2], [1, 0, 1]],
  });
  assert.equal(
    molA.getStructuralKey(),
    molPermuted.getStructuralKey(),
    'Permuted isomorphic molecular graphs must share the exact canonical structural key',
  );
}

// 2. Reaction Kernel Strict Atom & Charge Conservation + Distinct Graph-Orbital Chromophores
{
  const presetMols = BABYLON_AQUEDUCT_PRESETS.flatMap((p) => p.molecules.map((m) => m.chemical));
  let verifiedReactions = 0;
  for (const mode of ['condense', 'cyclize', 'chelate', 'cleave']) {
    for (let i = 0; i < presetMols.length; i++) {
      const a = presetMols[i];
      const b = presetMols[(i + 1) % presetMols.length];
      const isUnary = mode === 'cyclize' || mode === 'cleave';
      const res = ChemicalRegistry.react(a, isUnary ? null : b, mode);
      if (res && res.products?.length) {
        verifiedReactions++;
        assertSameStoichiometry(isUnary ? [a] : [a, b], res.products, `reaction:${mode}`);
      }
    }
  }
  assert.ok(verifiedReactions >= 6, 'Reaction kernel must execute multiple stoichiometry-conserving pathways');

  const brewed = generateAqueductContext(4242);
  const canonicalJson = serializeCanonicalContext(brewed);
  const roundTripped = deserializeCanonicalContext(canonicalJson);
  assert.equal(serializeCanonicalContext(roundTripped), canonicalJson, 'Canonical hg-chem-1 JSON must be idempotent');
}

// 3. Genotype `hg01` Serialization, Trait Locks, and Homologous Crossover
{
  const gA = Genotype.createArchetype('star-lotus', 101);
  const gB = Genotype.createArchetype('hanging-vine', 202);
  const hexA = gA.toHexString();
  assert.ok(hexA.startsWith('hg01'), 'Genotype must encode with hg01 header');
  assert.ok(isCanonicalGenotypeHex(hexA), 'Encoded genotype must validate as canonical hg01');
  assert.equal(Genotype.fromHexString(hexA).toHexString(), hexA, 'Genotype round-trip hex must match');

  const child = Genotype.crossover(gA, gB, new DeterministicRng(99)).mutate({
    stride: 'explore',
    lockShape: true,
    rng: new DeterministicRng(100),
  });
  assert.ok(isCanonicalGenotypeHex(child.toHexString()), 'Crossed + mutated child must encode canonically');
}

// 4. Closed Orientable 2-Manifold Hypergraph (Euler V - E + F = 2) & Cascade XPBD Invariants
{
  const archetypes = ['star-lotus', 'hanging-vine', 'arch-palm', 'lapis-fern', 'balanced'];
  for (const arch of archetypes) {
    const flw = new Flower({
      genotype: Genotype.createArchetype(arch, 777),
      context: BABYLON_AQUEDUCT_PRESETS[0],
    });
    flw.grow(28, { terraceLight: 0.9, terraceMoisture: 0.92, physicsStepsPerGrow: 3 });

    const manifold = flw.hypergraph.validateManifold();
    assert.equal(manifold.valid, true, `Archetype ${arch} violated closed 2-manifold invariant: ${manifold.reason}`);
    assert.equal(manifold.euler, 2, `Archetype ${arch} must preserve spherical Euler characteristic 2`);
    assert.ok(flw.cells.size > 4, `Archetype ${arch} must undergo emergent cell division`);

    const snap = flw.toSnapshot({ includeCoordinates: true });
    const hydrated = Flower.fromSnapshot(snap);
    assert.equal(hydrated.cells.size, flw.cells.size, 'Snapshot hydration must preserve exact cell count');
    assert.equal(hydrated.hypergraph.validateManifold().valid, true, 'Hydrated snapshot must remain a valid 2-manifold');
  }
}

// 5. Hanging Gardens Ecosystem & Artificial Selection Funnel
{
  const eco = new HangingGardensEcosystem({ seed: 2026 });
  eco.populateFounderSanctuary({ initialAge: 14 });
  assert.equal(eco.getEcosystemStats().occupiedCount, 6, 'Founder sanctuary must initialize 6 terrace specimens');

  for (let s = 0; s < 9; s++) {
    eco.stepSeason();
  }
  assert.ok(eco.getEcosystemStats().occupiedCount >= 7, 'Natural cross-pollination must disperse seedlings into empty terrace basins');

  const primary = eco.slots.find((s) => s.flower).flower;
  const batch = screenDiverseMutationBatch({
    primaryParentGenotype: primary.genotype,
    context: eco.aqueductContext,
    batchSize: 4,
    previewAge: 18,
    seed: 1234,
  });
  assert.equal(batch.length, 4, 'Artificial selection funnel must emit 4 diverse offspring');
}

// 6. Vercel Hobby Serverless Function Ceiling (<= 12 top-level functions)
{
  const apiFunctions = readdirSync(new URL('../api', import.meta.url))
    .filter((name) => name.endsWith('.ts'));
  assert.ok(
    apiFunctions.length <= 12,
    `Top-level api/*.ts count (${apiFunctions.length}) exceeds Vercel Hobby 12-function limit`,
  );
}

console.log('core invariants passed');
