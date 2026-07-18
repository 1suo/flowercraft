import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { Chemical, ChemicalRegistry } from '../../src/flower/chemical.js';
import { buildChemicalMotifFingerprint } from '../../src/flower/chemicalMotifFingerprint.js';
import { Flower } from '../../src/flower/flower.js';
import { Gene, Genotype } from '../../src/flower/genotype.js';
import { exportFlowerSnapshot } from '../../src/flower/specimenSnapshot.js';

const EXPECTED_MECHANICS_HASHES = [
  'b6696b509fd99f86fcfd6db8efbd31d3230907eb9d9fbe75e69e225f46f12258',
  '53c4e78b93d46e29ced7bc60e90e5afd8659c1179ee6d76d1331a2851f0bef17',
  'a54a2e504f45ee5a2ca3e6a43fbfaa039072d63c7653717a9006d4badd0b4f17',
  'dff1b9eeee0d0dac03148e2530154845bbf75a1719d25b74161c85a7222b0c61',
  '0f5684583aea64c2e386ad94e9f13d5206435497adc1941299cd4ee7671ba476',
  'e0f35210863231ea7f7ce2f63b1303e4d848b091ded897afaa10b9d673081c31',
  '7cc0e814fb6a843807bad87aa6e59d4f4da872550a333be1f8bbc3d4e49d806e',
  '523fa7e5d542f324b4d65023e0e2867d6f2590b98bb7ba4007f4b115bd3824de',
  'f5c72582c34b3e0537f7831f1682d30d8ee534de2aa1d4a50ce861dfee77f54f',
  'c1efc822e8e52f4d6fded9dc1b6d25c3079c23a9f0b5e8337ec2e34d7d9072f9',
  '7374ef149dc1cf275c21db446d5dd1dd929b53644a6332759e124aef7f4f3b87',
  'ac71fffa6871197b53e64580eed6bc4c81b2c388da524e064068f9acdaa5dc38',
  '6582e10f0152e694e641b6557bd4828cd9f423ee4a9bee40c51301f36e598634',
  'ad458c3dae4d382a2923f4af1c678e881a5a15ce79c76db535aa15ac542a8228',
  '6f3fef7eb21ad78a332b34bd67c80e707b84aaa528fe5394c840d715495e3a58',
  'b8843e7c4987bdfa639c6403b8e7aa8d35a9a5746a1a5a9960284377062435c6',
];

const EXPECTED_MOTIF_SIGNAL_HASHES = new Map([
  [1, '662e1d307b91df3eb51f14576bf06656a0901009185360788df85b1b88e3e746'],
  [8, '69ab6624b09daa5d724f328b752f56d4aa8e816159462fa6e4a80c3081715dbd'],
  [16, '84bf8aae8e355ace1390907cb22f83b353f9c0a2129b443cb021a332888072f6'],
]);
const EXPECTED_TICK_16_FINGERPRINT_HASH = '441a0b1385199ef23797ef048330bcbb9074de96b8c422d8b390b8623be7a2f0';

function mechanicsHash(snapshot: ReturnType<typeof exportFlowerSnapshot>, result: unknown) {
  return createHash('sha256')
    .update(JSON.stringify({ snapshot, result }))
    .digest('hex');
}

describe('chemistry hot-path mechanics', () => {
  it('preserves absorption for reservoir species outside the precomputed plan', () => {
    ChemicalRegistry.clear();
    const firstChemical = new Chemical('absorption-a');
    const secondChemical = new Chemical('absorption-b');
    firstChemical.generateRandom(5, { seed: 901 });
    secondChemical.generateRandom(7, { seed: 902 });
    const [unplannedChemical, plannedChemical] = [firstChemical, secondChemical]
      .sort((left, right) => left.getStructuralKey().localeCompare(right.getStructuralKey()));
    const genotype = new Genotype([new Gene(6, 'TGTGGA')]);
    const referenceCell = new Flower(genotype).cells[0];
    const plannedCell = new Flower(genotype).cells[0];
    const referenceSource = new Map([
      [plannedChemical.id, { chemical: plannedChemical, amount: 12 }],
      [unplannedChemical.id, { chemical: unplannedChemical, amount: 9 }],
    ]);
    const plannedSource = new Map([
      [plannedChemical.id, { chemical: plannedChemical, amount: 12 }],
      [unplannedChemical.id, { chemical: unplannedChemical, amount: 9 }],
    ]);
    const membrane = { permeability: 0.8, transfer: 0.6, field: 0.4 };
    const traits = plannedChemical.getTraitVector();
    const mobility = traits[2] || 0;
    const moleculePermeability = traits[6] || 0;
    const orderedChemicals = [{
      id: plannedChemical.id,
      chemical: plannedChemical,
      traits,
      absorptionProfile: {
        mobility,
        moleculeField: traits[4] || 0,
        moleculePermeability,
        moleculeAccess: Math.max(0, Math.min(1,
          0.34 * moleculePermeability
          + 0.24 * mobility
          + 0.16 * (1 - (traits[0] || 0))
          + 0.12 * (1 - (traits[1] || 0))
          + 0.14 * (traits[12] || 0),
        )),
      },
      registeredChemical: ChemicalRegistry.isCanonical(plannedChemical) ? plannedChemical : null,
    }];

    referenceCell.absorbChemicals(referenceSource, 0.2, { membrane });
    plannedCell.absorbChemicals(plannedSource, 0.2, {
      membrane,
      orderedChemicals,
      orderedChemicalIds: new Set([plannedChemical.id]),
    });

    expect([...plannedCell.chemicalContext.entries()]).toEqual([...referenceCell.chemicalContext.entries()]);
    expect([...plannedSource.entries()]).toEqual([...referenceSource.entries()]);
    expect(plannedCell.chemicalContext.has(unplannedChemical.id)).toBe(true);
  });

  it('keeps the cell descriptor fallback for chemicals without a trait-vector API', () => {
    ChemicalRegistry.clear();
    const descriptorOnlyChemical = new Chemical('descriptor-only-absorption');
    descriptorOnlyChemical.generateRandom(6, { seed: 903 });
    Object.defineProperty(descriptorOnlyChemical, 'getTraitVector', { value: undefined });
    const genotype = new Genotype([new Gene(6, 'TGTGGA')]);
    const referenceCell = new Flower(genotype).cells[0];
    const plannedCell = new Flower(genotype).cells[0];
    const planner = new Flower(genotype);
    planner.contextSource = new Map([[
      descriptorOnlyChemical.id,
      { chemical: descriptorOnlyChemical, amount: 10 },
    ]]);
    planner.externalChemicals = new Map();
    const plan = planner._orderedExteriorChemicals();
    const referenceSource = new Map([[
      descriptorOnlyChemical.id,
      { chemical: descriptorOnlyChemical, amount: 10 },
    ]]);
    const plannedSource = new Map([[
      descriptorOnlyChemical.id,
      { chemical: descriptorOnlyChemical, amount: 10 },
    ]]);
    const membrane = { permeability: 0.8, transfer: 0.6, field: 0.4 };

    expect(plan.entries[0].traits).toBeNull();
    expect(plan.entries[0].absorptionProfile).toBeNull();
    referenceCell.absorbChemicals(referenceSource, 0.2, { membrane });
    plannedCell.absorbChemicals(plannedSource, 0.2, {
      membrane,
      orderedChemicals: plan.entries,
      orderedChemicalIds: plan.ids,
      orderedChemicalById: plan.byId,
    });

    expect([...plannedCell.chemicalContext.entries()]).toEqual([...referenceCell.chemicalContext.entries()]);
    expect([...plannedSource.entries()]).toEqual([...referenceSource.entries()]);
  });

  it('preserves the exact pre-optimization state after every tick', async () => {
    ChemicalRegistry.clear();
    const contextSource = [800, 500, 300, 200].map((amount, index) => {
      const chemical = new Chemical(`chemistry-equivalence-${index}`);
      chemical.generateRandom(4 + index, { seed: 12345 + index * 101 });
      return { chemical, amount };
    });
    const flower = new Flower(new Genotype([
      new Gene(6, 'TGTGGA'),
      new Gene(6, 'TGGAGA'),
      new Gene(2, 'GG'),
    ]), {
      contextMode: 'autoinject',
      contextFluxRate: 0.08,
      contextSource,
    });
    let sawReaction = false;
    let sawTransfer = false;
    let sawDivision = false;

    for (let tick = 1; tick <= EXPECTED_MECHANICS_HASHES.length; tick++) {
      const expectedHash = EXPECTED_MECHANICS_HASHES[tick - 1];
      const result = await flower.grow();
      expect(mechanicsHash(exportFlowerSnapshot(flower), result)).toBe(expectedHash);
      if (EXPECTED_MOTIF_SIGNAL_HASHES.has(tick)) {
        const motifSignals = flower.cells.map((cell) => ({
          id: cell.id,
          motif: cell.getMotifFingerprintSignal(),
        }));
        const motifSignalHash = createHash('sha256')
          .update(JSON.stringify(motifSignals))
          .digest('hex');
        expect(motifSignalHash).toBe(EXPECTED_MOTIF_SIGNAL_HASHES.get(tick));
        for (const cell of flower.cells) {
          const view = cell.getChemistryView();
          const fullColor = cell.getColor(view);
          const { renderTraits: _renderTraits, ...visibleColor } = fullColor;
          expect(fullColor).toEqual(cell.getColor());
          expect(cell.getColor(view, { includeRenderTraits: false })).toEqual(visibleColor);
        }
      }
      if (tick === 16) {
        const source = flower.cells[0]._getOrderedChemicalEntries()
          .map(([, item]) => ({
            chemical: item.chemical,
            amount: Number(item.amount) || 0,
          }))
          .filter((item) => item.amount > 0.001);
        const fingerprint = buildChemicalMotifFingerprint(source, {
          vectorDimensions: 64,
          pairLimit: 64,
        });
        const fingerprintHash = createHash('sha256')
          .update(JSON.stringify(fingerprint))
          .digest('hex');
        expect(fingerprintHash).toBe(EXPECTED_TICK_16_FINGERPRINT_HASH);
      }
      sawReaction ||= flower.cells.some((cell) => Boolean(cell.lastReaction));
      sawTransfer ||= flower.transferEvents.length > 0;
      sawDivision ||= flower.cells.length > 1;
    }

    expect(sawReaction).toBe(true);
    expect(sawTransfer).toBe(true);
    expect(sawDivision).toBe(true);
  });
});
