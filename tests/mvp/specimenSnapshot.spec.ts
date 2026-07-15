import { describe, expect, it } from 'vitest';
import { Flower } from '../../src/flower/flower';
import { Cell } from '../../src/flower/cell';
import { Gene, Genotype } from '../../src/flower/genotype';
import { relaxSpecimenRecord } from '../../src/flower/specimenRelaxationWorker';
import { growGardenSpecimen } from '../../src/flower/gardenGrowthWorker';
import {
  createGardenSeedSnapshot,
  exportFlowerSnapshot,
  hydrateFlowerSnapshot,
  toServerSpecimenRecord,
  validateServerSpecimenRecord,
  validateSpecimenRecord,
} from '../../src/flower/specimenSnapshot';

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

  it('derives an age-zero Garden state without changing the retained target', async () => {
    const flower = new Flower(new Genotype([new Gene(8, 'GAGAAGGA')]));
    await flower.grow();
    await flower.grow();
    const target = exportFlowerSnapshot(flower);
    const garden = createGardenSeedSnapshot(target);

    expect(garden.age).toBe(0);
    expect(garden.genotypeHex).toBe(target.genotypeHex);
    expect(garden.contextSource).toEqual(target.contextSource);
    expect(target.age).toBe(2);
  });

  it('persists depleted exterior reservoirs by cell id', () => {
    const flower = new Flower(new Genotype([]));
    const [id] = flower.contextSource.keys();
    flower.exteriorChemicalsByCellId.get(0).get(id).amount = 17;
    flower._syncExternalChemicalsFromExterior();
    const snapshot = exportFlowerSnapshot(flower);
    const restored = hydrateFlowerSnapshot(snapshot);

    expect(restored.exteriorChemicalsByCellId.get(0).get(id).amount).toBe(17);
    expect(exportFlowerSnapshot(restored)).toEqual(snapshot);
  });

  it('keeps pre-surface Garden growth valid before a mesh can be baked', async () => {
    const target = exportFlowerSnapshot(new Flower(new Genotype([])));
    const result = await growGardenSpecimen(target, 0, true);

    expect(result.specimen.biology.age).toBe(0);
    expect(result.specimen.bakedMesh).toBeUndefined();
    expect(result.pollen).toBe(0);
    expect(result.seeds).toBe(0);
  });

  it('awaits each Garden growth transition before exporting the snapshot', async () => {
    const target = exportFlowerSnapshot(new Flower(new Genotype([])));
    const result = await growGardenSpecimen(target, 2, false);

    expect(result.steps).toBe(2);
    expect(result.specimen.biology.age).toBe(2);
  });

  it('rejects relaxation that is not keyed to every biological cell', () => {
    const biology = exportFlowerSnapshot(new Flower(new Genotype([])));
    expect(() => validateSpecimenRecord({ version: 1, biology, relaxation: { topology: '', nodes: [] } })).toThrow(/relaxation/);
  });

  it('separates server biological topology from local relaxed coordinates', () => {
    const biology = exportFlowerSnapshot(new Flower(new Genotype([])));
    const local = {
      version: 1,
      biology,
      relaxation: {
        topology: 'local-topology',
        nodes: biology.cells.map((cell) => ({ id: cell.id, x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0 })),
      },
      bakedMesh: { positions: 'local-only' },
    };
    const server = toServerSpecimenRecord(local);

    expect(server).toEqual({ version: 1, biology });
    expect(() => validateServerSpecimenRecord(server)).not.toThrow();
    expect(() => validateServerSpecimenRecord(local)).toThrow(/cannot contain relaxed coordinates/);
  });

  it('reconstructs a local relaxed mesh from server topology', () => {
    const flower = new Flower(new Genotype([]));
    flower.graph.restore([[0, 1, 2], [0, 3, 1], [1, 3, 2], [0, 2, 3]]);
    for (let id = 1; id < 4; id++) {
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
    }
    const biology = exportFlowerSnapshot(flower);
    const local = relaxSpecimenRecord(biology, 1);

    expect(() => validateSpecimenRecord(local)).not.toThrow();
    expect(local.bakedMesh.vertexCount).toBe(4);
    expect(local.bakedMesh.triangleCount).toBe(4);
  });
});
