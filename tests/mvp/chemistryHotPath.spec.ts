import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import exampleGenotypes from '../../src/data/exampleGenotypes.json';
import { Chemical, ChemicalRegistry } from '../../src/flower/chemical.js';
import { buildChemicalMotifFingerprint } from '../../src/flower/chemicalMotifFingerprint.js';
import { Flower } from '../../src/flower/flower.js';
import { Gene, Genotype } from '../../src/flower/genotype.js';
import { exportFlowerSnapshot } from '../../src/flower/specimenSnapshot.js';

const MECHANICS_CHECK_TICKS = 16;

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

  it('preserves deterministic mechanics and color invariants across every tick', async () => {
    const example = exampleGenotypes.examples[0];
    const buildRun = async () => {
      ChemicalRegistry.clear();
      const contextSource = (example.contextSource || []).map((item: any) => ({
        chemical: Chemical.fromSerialized(item.molecule),
        amount: item.amount,
      }));
      const flower = new Flower(Genotype.fromHexString(example.genotypeHex), {
        contextMode: 'autoinject',
        contextFluxRate: 0.08,
        contextSource,
      });
      let sawReaction = false;
      let sawTransfer = false;
      let sawDivision = false;
      const tickHashes: string[] = [];

      for (let tick = 1; tick <= MECHANICS_CHECK_TICKS; tick++) {
        const result = await flower.grow();
        tickHashes.push(mechanicsHash(exportFlowerSnapshot(flower), result));
        if (tick === 1 || tick === 8 || tick === 16) {
          for (const cell of flower.cells) {
            const view = cell.getChemistryView();
            const fullColor = cell.getColor(view);
            const { renderTraits: _renderTraits, ...visibleColor } = fullColor;
            expect(fullColor).toEqual(cell.getColor());
            expect(cell.getColor(view, { includeRenderTraits: false })).toEqual(visibleColor);
          }
        }
        sawReaction ||= flower.cells.some((cell) => Boolean(cell.lastReaction));
        sawTransfer ||= flower.transferEvents.length > 0;
        sawDivision ||= flower.cells.length > 1;
      }

      const source = flower.cells[0]._getOrderedChemicalEntries()
        .map(([, item]) => ({
          chemical: item.chemical,
          amount: Number(item.amount) || 0,
        }))
        .filter((item) => item.amount > 0.001);
      const fingerprintHash = createHash('sha256')
        .update(JSON.stringify(buildChemicalMotifFingerprint(source, {
          vectorDimensions: 64,
          pairLimit: 64,
        })))
        .digest('hex');

      return { sawReaction, sawTransfer, sawDivision, tickHashes, fingerprintHash };
    };

    const first = await buildRun();
    const second = await buildRun();
    expect(first.tickHashes).toEqual(second.tickHashes);
    expect(first.fingerprintHash).toBe(second.fingerprintHash);
    expect(first.sawReaction).toBe(true);
    expect(first.sawTransfer).toBe(true);
    expect(first.sawDivision).toBe(true);
  });
});
