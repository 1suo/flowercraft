import { describe, expect, it } from 'vitest';
import { decodeBakedMesh, encodeBakedMesh, validateBakedMesh } from '../../src/flower/bakedMesh';

describe('baked garden mesh codec', () => {
  it('round-trips geometry with bounded quantization error', () => {
    const baked = encodeBakedMesh({
      positions: [-4.25, 0, 1, 5.75, 0.5, -2, 0, 8.5, 3],
      colors: [1, 0.2, 0, 0, 0.8, 0.3, 0.1, 0.2, 1],
      alphas: [1, 0.75, 0.5],
      edgeColors: [0, 1, 0.2, 0.4, 0.2, 1, 1, 0.6, 0],
      edgeAlphas: [0.4, 0.6, 0.8],
      indices: [0, 1, 2],
    });
    const decoded = decodeBakedMesh(baked);
    expect(decoded.vertexCount).toBe(3);
    expect(decoded.triangleCount).toBe(1);
    expect(decoded.indices).toEqual(new Uint16Array([0, 1, 2]));
    decoded.positions.forEach((value, index) => expect(value).toBeCloseTo([-4.25, 0, 1, 5.75, 0.5, -2, 0, 8.5, 3][index], 3));
    expect(decoded.colors[0]).toBeCloseTo(1, 2);
    expect(decoded.alphas[2]).toBeCloseTo(0.5, 2);
    expect(decoded.edgeColors[1]).toBeCloseTo(1, 2);
    expect(decoded.edgeAlphas[2]).toBeCloseTo(0.8, 2);
  });

  it('uses face appearance for edges in legacy baked meshes', () => {
    const baked = encodeBakedMesh({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], colors: [1, 0, 0, 0, 1, 0, 0, 0, 1], indices: [0, 1, 2] });
    const decoded = decodeBakedMesh({ ...baked, edgeColors: null });
    expect(decoded.edgeColors).toEqual(decoded.colors);
    expect(decoded.edgeAlphas).toEqual(decoded.alphas);
  });

  it('rejects mismatched or out-of-range payloads', () => {
    const baked = encodeBakedMesh({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] });
    expect(() => validateBakedMesh({ ...baked, vertexCount: 4 })).toThrow(/lengths/);
    expect(() => encodeBakedMesh({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 3] })).toThrow(/indices/);
  });
});
