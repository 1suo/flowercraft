import { describe, expect, it } from 'vitest';
import { Flower } from '../../src/flower/flower';
import { Gene, Genotype } from '../../src/flower/genotype';
import { exportFlowerSnapshot, hydrateFlowerSnapshot, validateSpecimenRecord } from '../../src/flower/specimenSnapshot';

describe('complete specimen snapshot contract', () => {
  it('hydrates biology without replay and preserves the next transition', async () => {
    const flower = new Flower(new Genotype([new Gene(8, 'GAGAAGGA')]));
    await flower.grow();
    const snapshot = exportFlowerSnapshot(flower);
    const restored = hydrateFlowerSnapshot(snapshot);

    expect(restored.age).toBe(flower.age);
    expect(restored.graph.snapshot()).toEqual(flower.graph.snapshot());
    expect(exportFlowerSnapshot(restored)).toEqual(snapshot);

    await flower.grow();
    await restored.grow();
    expect(exportFlowerSnapshot(restored)).toEqual(exportFlowerSnapshot(flower));
  });

  it('rejects relaxation that is not keyed to every biological cell', () => {
    const biology = exportFlowerSnapshot(new Flower(new Genotype([])));
    expect(() => validateSpecimenRecord({ version: 1, biology, relaxation: { topology: '', nodes: [] } })).toThrow(/relaxation/);
  });
});
