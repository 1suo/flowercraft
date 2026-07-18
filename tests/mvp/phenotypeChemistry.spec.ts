import { describe, expect, it } from 'vitest';
import { Cell } from '../../src/flower/cell.js';
import { Chemical } from '../../src/flower/chemical.js';
import { contextSourceFromContract, generateContextContract } from '../../src/flower/contextChemistry.js';
import { Flower } from '../../src/flower/flower.js';
import { Gene, Genotype } from '../../src/flower/genotype.js';

function descriptorFromBytes(bytes: number[]) {
  return bytes.reduce((descriptor, byte, index) => (
    descriptor | (BigInt(Math.max(0, Math.min(255, Math.round(byte)))) << BigInt(index * 8))
  ), 0n);
}

function testCell(activeGeneIndex = 0, generation = 0) {
  return new Cell(
    activeGeneIndex,
    new Genotype([]),
    { x: 0, y: 0 },
    { light: 1, temperature: 25 },
    () => ({ added: [], removed: [] }),
    activeGeneIndex,
    generation,
    () => [],
  );
}

function fakeChemical(id: string, patch: Record<number, number>) {
  const traits = new Float32Array(16);
  for (const [index, value] of Object.entries(patch)) traits[Number(index)] = value;
  return {
    id,
    getTraitVector: () => traits,
    getDescriptor: () => 0n,
    getStructuralKey: () => id,
  };
}

function generatedChemical(seed: string, size = 5) {
  const chemical = new Chemical(seed);
  chemical.generateRandom(size, { seed });
  return chemical;
}

function structuredChemical(id: string, edges: Array<[number, number, number?]>, charges: number[] = []) {
  const atomType = 3 | (8 << 2) | (1 << 6);
  const chemical = new Chemical(id);
  chemical.nodes = Array.from({ length: 4 }, (_, index) => ({
    id: index,
    atomId: `${id}-${index}`,
    type: atomType,
    charge: charges[index] || 0,
  }));
  chemical.topology = [];
  for (const [left, right, order = 0] of edges) chemical.addEdgeIncremental(left, right, order);
  return chemical;
}

function colorDistance(left: number[], right: number[]) {
  return Math.hypot(
    (left[0] || 0) - (right[0] || 0),
    (left[1] || 0) - (right[1] || 0),
    (left[2] || 0) - (right[2] || 0),
  );
}

function dominantChannel(rgb: number[]) {
  return rgb.indexOf(Math.max(...rgb));
}

function runtimeSource(seed: string) {
  return generateContextContract(seed).species.map((item) => ({
    chemical: Chemical.fromSerialized(item.molecule),
    amount: item.quantity,
  }));
}

function runtimeSourceFromEnvelope(seed: string) {
  return contextSourceFromContract(generateContextContract(seed)).map((item) => ({
    chemical: Chemical.fromSerialized(item.molecule),
    amount: item.amount,
    ...(item.context ? { context: item.context } : {}),
  }));
}

describe('phenotype chemistry runtime coupling', () => {
  it('normalizes oversized legacy context quantities as exterior availability', () => {
    const first = generatedChemical('legacy-source-a', 4);
    const second = generatedChemical('legacy-source-b', 5);
    const flower = new Flower(new Genotype([]), {
      contextSource: [
        { chemical: first, amount: 2000 },
        { chemical: second, amount: 1000 },
      ],
    });
    const amounts = [...flower.contextSource.values()].map((item) => item.amount).sort((a, b) => b - a);

    expect(amounts[0] + amounts[1]).toBeCloseTo(96, 10);
    expect(amounts[0] / amounts[1]).toBeCloseTo(2, 10);
    expect([...flower.exteriorChemicalsByCellId.values()][0].size).toBe(2);
  });

  it('preserves the generated atom-matter budget in the exterior field', () => {
    const flower = new Flower(new Genotype([]), {
      contextSource: runtimeSourceFromEnvelope('generated-envelope-runtime-budget'),
    });
    const total = [...flower.contextSource.values()].reduce(
      (sum, item) => sum + item.amount * item.chemical.nodes.length,
      0,
    );

    expect(total).toBeCloseTo(48, 10);
  });

  it('uses molecule-sensitive cell absorption instead of direct injection', () => {
    const cell = testCell();
    cell.descriptor = descriptorFromBytes([0, 0, 0, 128, 255, 255, 220, 0]);
    cell.getChemicalEcologyDescriptor();
    const mobile = fakeChemical('mobile-polar', { 0: 0.08, 1: 0.1, 2: 0.95, 4: 0.75, 6: 0.9, 12: 0.85 });
    const dense = fakeChemical('dense-rigid', { 0: 0.95, 1: 0.95, 2: 0.05, 4: 0.2, 6: 0.04, 12: 0.02 });
    const closed = testCell();
    closed.descriptor = 0n;

    expect(cell.getChemicalAbsorptionFactor(mobile)).toBeGreaterThan(cell.getChemicalAbsorptionFactor(dense) * 2);
    expect(closed.getChemicalAbsorptionFactor(mobile)).toBe(0);
  });

  it('uses chemical ecology plus descriptor state for membrane permeability', () => {
    const open = testCell();
    const closed = testCell();
    const membraneFormer = fakeChemical('membrane-former', { 2: 0.8, 4: 0.6, 6: 0.9, 12: 0.8 });
    open.descriptor = descriptorFromBytes([0, 0, 0, 128, 255, 220, 220, 0]);
    open.chemicalContext.set('membrane-former', { chemical: membraneFormer, amount: 5 });
    open.markChemistryChanged();
    open.updateDescriptor();
    closed.descriptor = descriptorFromBytes([0, 0, 0, 128, 255, 0, 220, 0]);

    expect(open.getEffectiveMembraneProperties().permeability).toBeGreaterThan(0.04);
    expect(closed.getEffectiveMembraneProperties().permeability).toBe(0);
  });

  it('transfers mobile molecules down concentration gradients', () => {
    const source = testCell(1);
    const target = testCell(2);
    source.descriptor = descriptorFromBytes([0, 0, 0, 128, 255, 255, 220, 0]);
    target.descriptor = descriptorFromBytes([0, 0, 0, 128, 255, 255, 220, 0]);
    const mobile = fakeChemical('mobile-transfer', { 0: 0.08, 1: 0.1, 2: 0.95, 4: 0.75, 6: 0.9, 7: 0.1, 12: 0.85 });
    const dense = fakeChemical('dense-transfer', { 0: 0.95, 1: 0.95, 2: 0.03, 4: 0.1, 6: 0.02, 7: 0.95, 12: 0.02 });
    source.chemicalContext.set('mobile-transfer', { chemical: mobile, amount: 8 });
    source.chemicalContext.set('dense-transfer', { chemical: dense, amount: 8 });
    source.markChemistryChanged();
    target.markChemistryChanged();
    source.updateDescriptor();
    target.updateDescriptor();

    const transferEvents = source.transferChemicalsToNeighbors([target]);

    expect(target.chemicalContext.get('mobile-transfer')?.amount || 0)
      .toBeGreaterThan((target.chemicalContext.get('dense-transfer')?.amount || 0) * 2);
    expect(transferEvents.length).toBeGreaterThan(0);
    expect(Math.min(...transferEvents.map((event) => event.intensity || 0))).toBeGreaterThanOrEqual(0.18);

    const before = target.chemicalContext.get('mobile-transfer')?.amount || 0;
    source.chemicalContext.set('mobile-transfer', { chemical: mobile, amount: 0.2 });
    target.chemicalContext.set('mobile-transfer', { chemical: mobile, amount: 8 });
    source.markChemistryChanged();
    target.markChemistryChanged();
    source.updateDescriptor();
    target.updateDescriptor();
    source.transferChemicalsToNeighbors([target]);

    expect(target.chemicalContext.get('mobile-transfer')?.amount || 0).toBeCloseTo(8, 6);
    expect(before).toBeGreaterThan(0);
  });

  it('keeps low-quantity generated contexts available after ordinary absorption', async () => {
    const flower = new Flower(new Genotype([]), {
      contextSource: runtimeSource('low-quantity-absorption'),
      contextFluxRate: 0.08,
    });

    await flower.grow({ maxNewCells: 0 });

    expect(flower.cells[0].chemicalContext.size).toBeGreaterThan(0);
    expect(flower.cells[0].metrics.chemicalMass).toBeGreaterThan(0.001);
  });

  it('reserves visible internal chemistry from growth payment', () => {
    const cell = testCell();
    cell.metrics.age = 8;
    const visible = fakeChemical('visible-reactive', { 0: 0.5, 2: 0.6, 3: 0.7, 5: 0.7, 6: 0.7, 7: 0.8, 10: 0.8, 12: 0.6, 14: 0.8, 15: 0.9 });
    cell.chemicalContext.set('visible-reactive', { chemical: visible, amount: 4 });

    const quote = cell.quoteGrowthPayment('');
    const consumed = cell.commitGrowthPayment(quote);

    expect(quote.affordable).toBe(true);
    expect(consumed).toBeGreaterThan(0);
    expect(cell.chemicalContext.get('visible-reactive')?.amount || 0)
      .toBeGreaterThanOrEqual(cell.getGrowthReserveAmount(visible, 4) - 0.000001);
  });

  it('does not collapse identical promoter candidates to the first gene everywhere', () => {
    const genotype = new Genotype(Array.from({ length: 8 }, () => new Gene(8, 'AAAAAAAA')));
    const selected = new Set(Array.from({ length: 8 }, (_, index) => {
      const cell = testCell(index, index);
      cell.genotype = genotype;
      return cell.selectExpressionGeneIndex();
    }));

    expect(selected.size).toBeGreaterThan(1);
  });

  it('addresses genes across chemical states instead of only global top promoters', () => {
    const alphabet = 'ATCG';
    const genotype = new Genotype(Array.from({ length: 32 }, (_, index) => new Gene(
      16,
      Array.from({ length: 16 }, (_, offset) => alphabet[(index + offset) % alphabet.length]).join(''),
    )));
    const selected = new Set();
    for (let index = 0; index < 16; index++) {
      const cell = testCell(index, index % 5);
      cell.genotype = genotype;
      cell.metrics.age = index;
      cell.descriptor = descriptorFromBytes([
        index * 17,
        255 - index * 11,
        index * 23,
        80 + index * 7,
        40 + index * 13,
        90 + index * 9,
        30 + index * 15,
        index * 5,
      ]);
      cell.chemicalContext.set(`chem-${index}`, {
        chemical: fakeChemical(`chem-${index}`, {
          0: (index % 7) / 7,
          2: ((index * 3) % 11) / 11,
          4: ((index * 5) % 13) / 13,
          5: ((index * 7) % 17) / 17,
          6: ((index * 2) % 9) / 9,
          12: ((index * 4) % 15) / 15,
        }),
        amount: 1 + index * 0.25,
      });
      cell.markChemistryChanged();
      cell.updateDescriptor();
      selected.add(cell.selectExpressionGeneIndex());
    }

    expect(selected.size).toBeGreaterThan(8);
  });

  it('weights render color toward optically active internal molecules over inert bulk', () => {
    const cell = testCell();
    const inertBulk = fakeChemical('inert-bulk', { 0: 0.7, 1: 0.8, 2: 0.05, 5: 0.02, 10: 0.05, 12: 0.02, 14: 0.02, 15: 0.05 });
    const visibleTrace = fakeChemical('visible-trace', { 0: 0.2, 1: 0.2, 2: 0.7, 5: 0.8, 10: 0.7, 12: 0.7, 14: 0.8, 15: 0.9 });
    const inertProjection = { specificity: 0.02, opacity: 0.05 };
    const visibleProjection = { specificity: 0.9, opacity: 0.9 };

    expect(cell.getMoleculeOpticalWeight(visibleTrace, 0.5, visibleProjection))
      .toBeGreaterThan(cell.getMoleculeOpticalWeight(inertBulk, 2, inertProjection));
  });

  it('uses local motif fingerprint as contrast signal without replacing molecule RGB', () => {
    const chain = structuredChemical('cell-motif-chain', [[0, 1], [1, 2], [2, 3]]);
    const chargedRing = structuredChemical('cell-motif-ring', [[0, 1], [1, 2], [2, 3], [3, 0]], [1, -1, 1, -1]);
    const chainDominant = testCell();
    const ringDominant = testCell();
    chainDominant.chemicalContext.set('chain', { chemical: chain, amount: 8 });
    chainDominant.chemicalContext.set('ring', { chemical: chargedRing, amount: 1 });
    ringDominant.chemicalContext.set('chain', { chemical: chain, amount: 1 });
    ringDominant.chemicalContext.set('ring', { chemical: chargedRing, amount: 8 });
    chainDominant.updateDescriptor();
    ringDominant.updateDescriptor();

    expect(chainDominant.getMotifFingerprintSignal().strength).toBeGreaterThan(0);
    expect(ringDominant.getMotifFingerprintSignal().strength).toBeGreaterThan(0);
    expect(colorDistance(chainDominant.getColor().metabolic, ringDominant.getColor().metabolic))
      .toBeGreaterThan(0.04);
    expect(dominantChannel(chainDominant.getColor().metabolic))
      .toBe(dominantChannel(chainDominant.getMoleculeRenderProjection().rgb));
    expect(dominantChannel(ringDominant.getColor().metabolic))
      .toBe(dominantChannel(ringDominant.getMoleculeRenderProjection().rgb));
  });

  it('keeps cell render color sensitive to pigment load, not only molecule proportions', () => {
    const pigment = {
      ...fakeChemical('cell-optical-depth-pigment', { 5: 0.9, 10: 0.8, 12: 0.8, 14: 0.9, 15: 0.9 }),
      getRenderProjection: () => ({
        rgb: [0.12, 0.42, 0.92],
        edgeRgb: [0.10, 0.48, 0.86],
        spectralAbsorption: Array.from({ length: 31 }, (_, index) => index < 12 ? 0.22 : 0.74),
        spectralScattering: Array.from({ length: 31 }, () => 0.36),
        edgeSpectralAbsorption: Array.from({ length: 31 }, (_, index) => index < 16 ? 0.28 : 0.68),
        edgeSpectralScattering: Array.from({ length: 31 }, () => 0.34),
        saturation: 0.86,
        specificity: 0.92,
        opacity: 0.88,
        edgeOpacity: 0.82,
        edgeDifferentiation: 0.4,
      }),
    };
    const dilute = testCell();
    const dense = testCell();
    dilute.chemicalContext.set('pigment', { chemical: pigment, amount: 2 });
    dense.chemicalContext.set('pigment', { chemical: pigment, amount: 80 });
    dilute.updateDescriptor();
    dense.updateDescriptor();

    expect(dense.getMoleculeRenderProjection().opticalDepth)
      .toBeGreaterThan(dilute.getMoleculeRenderProjection().opticalDepth);
    expect(colorDistance(dilute.getColor().metabolic, dense.getColor().metabolic))
      .toBeGreaterThan(0.05);
  });
});
