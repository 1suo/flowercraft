import { describe, expect, it } from 'vitest';
import { BABYLON_AQUEDUCT_PRESETS } from '../../src/flower/contextChemistry.js';
import { Flower } from '../../src/flower/flower.js';
import { Genotype } from '../../src/flower/genotype.js';
import { Hypergraph } from '../../src/flower/hypergraph.js';

describe('Closed 2-Manifold Mesh Hypergraph & SoA XPBD Physics', () => {
  it('preserves spherical Euler characteristic (V - E + F = 2) and closed half-edges across all rewrite families', () => {
    const hg = new Hypergraph({ maxVertices: 80 });
    expect(hg.validateManifold()).toEqual({ valid: true, V: 4, E: 6, F: 4, euler: 2 });

    const families = ['tip-extrude', 'ridge-split', 'petal-fan'] as const;
    for (let step = 0; step < 24; step++) {
      const vertices = [...hg.vertexSet].filter((v) => v !== 0);
      const target = vertices[step % vertices.length];
      hg.applyRewrite(target, families[step % families.length], (step % 5) / 5);
      const check = hg.validateManifold();
      expect(check.valid).toBe(true);
      expect(check.euler).toBe(2);
    }
    expect(hg.vertexCount).toBeGreaterThan(20);
  });

  it('grows full organisms, drapes hanging vines over terrace ledges, and round-trips snapshots', () => {
    const vine = new Flower({
      genotype: Genotype.createArchetype('hanging-vine', 3317),
      context: BABYLON_AQUEDUCT_PRESETS[0],
      ledgeRadius: 0.42,
    });
    vine.grow(26, { terraceLight: 0.72, terraceMoisture: 0.95, physicsStepsPerGrow: 4 });

    const manifold = vine.hypergraph.validateManifold();
    expect(manifold.valid).toBe(true);
    expect(manifold.euler).toBe(2);

    const buffers = vine.toRenderBuffers();
    expect(buffers.faceCount).toBe(vine.hypergraph.faceCount);
    expect(buffers.positions.length).toBe(buffers.faceCount * 9);

    const snapshot = vine.toSnapshot({ includeCoordinates: true });
    const restored = Flower.fromSnapshot(snapshot, { ledgeRadius: 0.42 });
    expect(restored.cells.size).toBe(vine.cells.size);
    expect(restored.age).toBe(vine.age);
    expect(restored.hypergraph.validateManifold().valid).toBe(true);
  });
});
