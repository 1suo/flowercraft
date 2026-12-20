import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial } from 'three';
import {
  DIRS_3D,
  generate3DWfcStructure,
  verify3DWfcConvergence,
} from '../../src/world/wfc3d.js';
import { generateModularWorld } from '../../src/world/wfcGenerator.js';
import { terraceMesh, TILE_SIZE } from '../../src/components/diorama/terraceMesh.js';

const palette = Object.fromEntries(
  ['stoneMain', 'stoneCourse', 'trimFrieze', 'stoneCap', 'pillarStone', 'water', 'soil', 'palmTrunk', 'palmLeaf']
    .map((key) => [key, 0x999999]),
);

describe('Rich 3D WFC Socket Connectivity, Convergence, and Geometry', () => {
  it('converges strictly with zero 6-face socket violations and one connected component across 30 seeds', () => {
    const moduleTotals: Record<string, number> = {};
    let multiLayerSeeds = 0;

    for (let seed = 1; seed <= 30; seed++) {
      const res = generate3DWfcStructure({ seed, size: 7, start: 1, end: 5 });
      expect(res.voxels.length).toBeGreaterThan(10);
      expect(res.playableSurfaces.length).toBeGreaterThan(4);

      // 1. Strict 6-face socket compatibility audit: ZERO violations allowed.
      const violations = verify3DWfcConvergence(res.voxels);
      expect(violations).toEqual([]);

      // 2. Verify single 6-connected component (no detached floating chunks).
      const byKey = new Map(res.voxels.map((v: any) => [`${v.x},${v.y},${v.z}`, v]));
      const visited = new Set<string>();
      const startKey = `${res.voxels[0].x},${res.voxels[0].y},${res.voxels[0].z}`;
      const queue = [res.voxels[0]];
      visited.add(startKey);
      for (let h = 0; h < queue.length; h++) {
        const cur: any = queue[h];
        for (const d of DIRS_3D) {
          const k = `${cur.x + d.dx},${cur.y + d.dy},${cur.z + d.dz}`;
          const nb = byKey.get(k);
          if (nb && !visited.has(k)) {
            visited.add(k);
            queue.push(nb);
          }
        }
      }
      expect(visited.size).toBe(res.voxels.length);

      // 3. Verify architectural laws:
      //    - Every balcony mounts ONLY onto a solid wall (never arcade/air).
      //    - No arcade stacks vertically on another arcade.
      //    - Exact reciprocal conn6 & cap6 masks.
      const cols = new Set<string>();
      let hasStackedCol = false;
      for (const v of res.voxels as any[]) {
        moduleTotals[v.module] = (moduleTotals[v.module] || 0) + 1;
        expect((v.conn6 | v.cap6) === 0x3f && (v.conn6 & v.cap6) === 0).toBe(true);

        if (v.module === 'balcony') {
          const d = DIRS_3D[v.facing];
          const mount: any = byKey.get(`${v.x + d.dx},${v.y + d.dy},${v.z + d.dz}`);
          expect(mount?.module).toBe('wall');
          expect(byKey.get(`${v.x},${v.y - 1},${v.z}`)).toBeUndefined();
        }
        if (v.module === 'arcade') {
          const below: any = byKey.get(`${v.x},${v.y - 1},${v.z}`);
          expect(below?.module).not.toBe('arcade');
        }
        if (v.module === 'bridge') {
          const d0 = DIRS_3D[v.facing];
          const d1 = DIRS_3D[v.facing + 2];
          const end0: any = byKey.get(`${v.x + d0.dx},${v.y},${v.z + d0.dz}`);
          const end1: any = byKey.get(`${v.x + d1.dx},${v.y},${v.z + d1.dz}`);
          expect(end0 && (end0.module === 'wall' || end0.module === 'bridge')).toBe(true);
          expect(end1 && (end1.module === 'wall' || end1.module === 'bridge')).toBe(true);
          expect(byKey.get(`${v.x},${v.y - 1},${v.z}`)).toBeUndefined();
        }
      }

      for (const s of res.playableSurfaces as any[]) {
        const ck = `${s.x},${s.z}`;
        if (cols.has(ck)) hasStackedCol = true;
        cols.add(ck);
      }
      if (hasStackedCol) multiLayerSeeds++;
    }

    // 4. Verify genuine rich architectural diversity across all 7 module families!
    expect(moduleTotals.wall).toBeGreaterThan(200);
    expect(moduleTotals.balcony).toBeGreaterThan(80);
    expect(moduleTotals.buttress).toBeGreaterThan(15);
    expect(moduleTotals.arcade).toBeGreaterThan(15);
    expect(moduleTotals.loggia).toBeGreaterThan(15);
    expect(moduleTotals.stair).toBeGreaterThan(15);
    expect(moduleTotals.bridge).toBeGreaterThan(5);
    expect(multiLayerSeeds).toBeGreaterThan(15);
  });

  it('builds finite, in-bounds 3D geometry, preserves pure 3D WFC convergence, and connects summit-to-basin hydrology', () => {
    const material = new MeshStandardMaterial();
    let totalWaterTiles = 0;
    const seeds = [1, 7, 42, 2026, 431329];
    for (const seed of seeds) {
      const world = generateModularWorld({ seed, vertical: true, initialUnlockedRadius: 2 });
      // Final generated world.voxels MUST have ZERO 6-face socket violations (no post-WFC elevation teleports!).
      expect(verify3DWfcConvergence(world.voxels)).toEqual([]);

      const wet = world.tiles.filter((t: any) => t.unlocked && ['shrine', 'sluice', 'aqueduct', 'canal'].includes(t.blockType));
      totalWaterTiles += wet.length;
      expect(wet.find((t: any) => t.blockType === 'shrine')?.elevation).toBe(7);
      expect(wet.some((t: any) => t.elevation === 0)).toBe(true);
      expect(wet.every((t: any) => t.waterFlow > 0)).toBe(true);

      for (const t of world.tiles.filter((tile: any) => tile.unlocked)) {
        const { geometry } = terraceMesh(world, t, palette, false, material);
        const { position, surface } = geometry.attributes;
        expect(position.count).toBeGreaterThan(0);
        expect(position.array.every(Number.isFinite)).toBe(true);
        let reach = 0;
        for (let i = 0; i < surface.count; i++) {
          if (surface.getX(i) !== 2) {
            reach = Math.max(reach, Math.abs(position.getX(i)), Math.abs(position.getZ(i)));
          }
        }
        expect(reach).toBeLessThanOrEqual(TILE_SIZE / 2 + 0.001);
        geometry.dispose();
      }
    }
    material.dispose();
  });
});
