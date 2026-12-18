import { describe, it, expect } from 'vitest';
import { MeshStandardMaterial } from 'three';
import { terraceMesh } from '../../src/components/diorama/terraceMesh.js';
import { CARDINAL_DIRS, generateModularWorld, recomputeWorldHydrology } from '../../src/world/wfcGenerator.js';

describe('Channel constraints and parametric architecture', () => {
  it('builds reciprocal live junctions with finite geometry across roof and channel variations', () => {
    const material = new MeshStandardMaterial();
    const finishes = new Set<number>();
    const junctions = new Set<number>();
    const palette = Object.fromEntries(['stoneMain','stoneCourse','trimFrieze','stoneCap','pillarStone',
      'water','waterDeep','soil','palmTrunk','palmLeaf'].map(key => [key,0x999999]));
    for (const seed of [0,1,7,9,2026]) {
      const world = generateModularWorld({ seed });
      for (const t of world.tiles.filter(t => t.unlocked)) {
        const ports = t.waterConnections;
        junctions.add(ports.filter(Boolean).length);
        if (['aqueduct','sluice','canal'].includes(t.blockType)) expect(t.waterFlow).toBeGreaterThan(0);
        for (const d of CARDINAL_DIRS) {
          if (ports[d.dir]) expect(world.tiles[t.index + d.dx + d.dz*world.size].waterConnections[d.opp]).toBe(true);
        }
        const { geometry } = terraceMesh(world,t,palette,false,material,[]);
        const { position, surface, color } = geometry.attributes;
        expect(position.count).toBe(surface.count);
        expect(position.count).toBe(color.count);
        expect(position.array.every(Number.isFinite)).toBe(true);
        expect(color.array.every(Number.isFinite)).toBe(true);
        for (let i=0;i<surface.count;i+=3) finishes.add(surface.getX(i));
        geometry.dispose();
      }
    }
    expect(junctions.has(3) && junctions.has(4)).toBe(true);
    expect(finishes.size).toBe(8);
    material.dispose();
  });

  it('cuts metabolite delivery when a channel is severed even between nearby beds', () => {
    const world = generateModularWorld({seed:0});
    for (const t of world.tiles) Object.assign(t,{blockType:'plaza',elevation:0});
    for (const [index,blockType,elevation] of [
      [16,'shrine',2],[23,'aqueduct',2],[24,'sluice',1],[25,'canal',0],
      [30,'grove',2],[32,'grove',0],
    ] as const) Object.assign(world.tiles[index],{blockType,elevation});
    recomputeWorldHydrology(world);
    expect(world.tiles[32].upstreamIndices).toEqual([30]);
    world.tiles[24].blockType='plaza';
    recomputeWorldHydrology(world);
    expect(world.tiles[32].upstreamIndices).toEqual([]);
  });
});
