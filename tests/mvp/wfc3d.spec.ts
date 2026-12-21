import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial } from 'three';
import {
  COMPAT_TABLE,
  DIRS_3D,
  generate3DWfcStructure,
  PROFILE,
  socketsCompatible,
  verify3DWfcConvergence,
  WFC_PROTOS,
} from '../../src/world/wfc3d.js';
import { generateModularWorld } from '../../src/world/wfcGenerator.js';
import { terraceMesh, TILE_SIZE } from '../../src/components/diorama/terraceMesh.js';

const palette = Object.fromEntries(
  ['stoneMain', 'stoneCourse', 'trimFrieze', 'stoneCap', 'pillarStone', 'water', 'soil', 'palmTrunk', 'palmLeaf']
    .map((key) => [key, 0x999999]),
);

describe('Rich 3D WFC Socket Connectivity, Convergence, and Geometry', () => {
  it('verifies strict Profile Contract symmetry, OPEN_AIR enforcement, arcade->column dictation, and 3D diagonal laws across all 37x37x6 (8,214) directed pairs', () => {
    const n = WFC_PROTOS.length;
    expect(n).toBe(37);
    let checked = 0;

    for (let a = 0; a < n; a++) {
      const pa = WFC_PROTOS[a];
      for (const d of DIRS_3D) {
        for (let b = 0; b < n; b++) {
          const pb = WFC_PROTOS[b];
          checked++;
          const ab = COMPAT_TABLE[a][d.dir].has(b);
          const ba = COMPAT_TABLE[b][d.opp].has(a);
          // 1. Every directed pair in the 6-axis compatibility table MUST be strictly symmetric.
          expect(ab).toBe(ba);
          if (ab) {
            expect(socketsCompatible(pa.sockets[d.dir], pb.sockets[d.opp])).toBe(true);
            // 2. OPEN_AIR face can ONLY face EMPTY air (never silently touch a wall/arcade/block!).
            if (pa.sockets[d.dir] === PROFILE.OPEN_AIR) {
              expect(pb.module).toBe('air');
            }
            // 3. WALL_MOUNT face (balcony, corner balcony) can ONLY connect to solid wall (never arcade/air).
            if (pa.sockets[d.dir] === PROFILE.WALL_MOUNT) {
              expect(pb.module).toBe('wall');
            }
            // 4. Top-down arcade -> column dictation: a column's +Y can ONLY be arcade or another column (NEVER air/wall!).
            if (d.dir === 4 && pa.module === 'column') {
              expect(['arcade', 'column']).toContain(pb.module);
            }
            // 5. No arcade-on-arcade vertical stacks.
            if ((d.dir === 4 || d.dir === 5) && pa.module === 'arcade') {
              expect(pb.module).not.toBe('arcade');
            }
            // 6. Safety zone: stair downhill entry face MUST be empty AIR.
            if (pa.module === 'stair' && d.dir === ((pa.facing + 2) & 3)) {
              expect(pb.module).toBe('air');
            }
            // 7. Safety zone: balcony, bridge, platform, stair, buttress, loggia MUST have empty AIR above (+Y).
            if (d.dir === 4 && ['balcony', 'bridge', 'platform', 'stair', 'buttress', 'loggia'].includes(pa.module)) {
              expect(pb.module).toBe('air');
            }
          }
        }
      }
    }
    expect(checked).toBe(n * n * 6);
    expect(socketsCompatible(PROFILE.WALL_MOUNT, PROFILE.ARCH_PASS)).toBe(false);
    expect(socketsCompatible(PROFILE.DECK_SPAN, PROFILE.ARCH_PASS)).toBe(false);
    expect(socketsCompatible(PROFILE.WALL_MOUNT, PROFILE.SOLID_WALL)).toBe(true);
    expect(socketsCompatible(PROFILE.OPEN_AIR, PROFILE.SOLID_WALL)).toBe(false);
    expect(socketsCompatible(PROFILE.OPEN_AIR, PROFILE.EMPTY)).toBe(true);
    expect(socketsCompatible(PROFILE.COLUMN_SHAFT, PROFILE.COLUMN_TOP)).toBe(true);
    expect(socketsCompatible(PROFILE.COLUMN_SHAFT, PROFILE.EMPTY)).toBe(false);

    // 8. Verify 3D diagonal pattern checker rejects a stair whose uphill landing (dx, +1, dz) is blocked by a wall.
    const blockedStair = [
      { x: 2, y: 0, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 2, y: 1, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 2, y: 0, z: 3, protoId: 'stair_0', module: 'stair', facing: 0 },
    ];
    const diagViolations = verify3DWfcConvergence(blockedStair);
    expect(diagViolations.some((v) => v.reason === 'diagonal_pattern_violation' && v.rule === 'uphill_landing_clear')).toBe(true);
  });

  it('handles every possible 6-axis conn6/cap6 bitmask (64) across all 9 modules (576) and all 8 playable blockTypes (72) in 3D geometry', () => {
    const material = new MeshStandardMaterial();
    const modules = ['wall', 'column', 'balcony', 'buttress', 'arcade', 'bridge', 'platform', 'loggia', 'stair'] as const;
    const blockTypes = ['plaza', 'grove', 'shrine', 'aqueduct', 'sluice', 'canal', 'pavilion', 'pillar'] as const;

    const makeTestWorld = (mod: string, conn6: number, blockType: string) => {
      const cap6 = (~conn6) & 0x3f;
      const tile: any = {
        index: 24,
        x: 3,
        z: 3,
        elevation: 3,
        unlocked: true,
        blockType,
        facing: 1,
        voxelKind: mod,
        conn6,
        cap6,
        waterFlow: ['shrine', 'aqueduct', 'sluice', 'canal'].includes(blockType) ? 1 : 0,
        waterConnections: [false, false, false, false],
        waterfallDrop: 0,
      };
      const tiles = Array.from({ length: 49 }, (_, idx) => (idx === 24 ? tile : {
        index: idx,
        x: idx % 7,
        z: Math.floor(idx / 7),
        elevation: 0,
        unlocked: false,
        blockType: 'plaza',
        facing: 0,
        waterFlow: 0,
        waterConnections: [false, false, false, false],
      }));
      return {
        version: 'edenica-world-1',
        seed: 2026,
        size: 7,
        vertical: true,
        tiles,
        voxels: [{ x: 3, y: 3, z: 3, kind: mod, module: mod, facing: 1, conn6, cap6 }],
      };
    };

    const assertCleanMesh = (world: any) => {
      const { geometry } = terraceMesh(world, world.tiles[24], palette, false, material);
      const { position, surface, normal, color } = geometry.attributes;
      expect(position.count).toBeGreaterThan(0);
      expect(position.array.every(Number.isFinite)).toBe(true);
      expect(normal.array.every(Number.isFinite)).toBe(true);
      expect(color.array.every(Number.isFinite)).toBe(true);
      let reach = 0;
      for (let i = 0; i < surface.count; i++) {
        if (surface.getX(i) !== 2) {
          reach = Math.max(reach, Math.abs(position.getX(i)), Math.abs(position.getZ(i)));
        }
      }
      expect(reach).toBeLessThanOrEqual(TILE_SIZE / 2 + 0.001);
      geometry.dispose();
    };

    // Exhaustive 64 masks x 7 modules = 448 3D neighborhood combinations
    for (const mod of modules) {
      for (let conn6 = 0; conn6 < 64; conn6++) {
        assertCleanMesh(makeTestWorld(mod, conn6, mod === 'stair' ? 'stair' : 'plaza'));
      }
    }

    // Exhaustive 7 modules x 8 playable blockTypes = 56 combinations
    for (const mod of modules) {
      for (const bt of blockTypes) {
        assertCleanMesh(makeTestWorld(mod, 0b101010, bt));
      }
    }

    material.dispose();
  });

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
          expect(end0 && ['wall', 'bridge', 'platform'].includes(end0.module)).toBe(true);
          expect(end1 && ['wall', 'bridge', 'platform'].includes(end1.module)).toBe(true);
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
    expect(moduleTotals.column).toBeGreaterThan(150);
    expect(moduleTotals.arcade).toBeGreaterThan(100);
    expect(moduleTotals.platform).toBeGreaterThan(80);
    expect(moduleTotals.balcony).toBeGreaterThan(60);
    expect(moduleTotals.stair).toBeGreaterThan(25);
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

      // Every 3D voxel must be owned by EXACTLY ONE unlocked tile (zero dropped, zero double-drawn)
      // and every 3D staircase must land on open walkable plaza tiles with >= 2-block headroom.
      const renderCount = new Map<string, number>();
      for (const v of world.voxels as any[]) renderCount.set(`${v.x},${v.y},${v.z}`, 0);
      for (const tile of world.tiles as any[]) {
        if (!tile.unlocked) continue;
        const colTiles = (world.tiles as any[])
          .filter((t) => t?.unlocked && t.x === tile.x && t.z === tile.z)
          .sort((a, b) => a.elevation - b.elevation);
        const myPos = colTiles.findIndex((t) => t.index === tile.index);
        const lowerBound = myPos === 0 ? -Infinity : colTiles[myPos - 1].elevation;
        const isHighestTile = myPos === colTiles.length - 1;
        for (const v of world.voxels as any[]) {
          if (v.x !== tile.x || v.z !== tile.z || v.y <= lowerBound) continue;
          if (!isHighestTile && v.y > tile.elevation) continue;
          const k = `${v.x},${v.y},${v.z}`;
          renderCount.set(k, (renderCount.get(k) || 0) + 1);
        }
      }
      for (const cnt of renderCount.values()) {
        expect(cnt).toBe(1);
      }

      const vByKey = new Map((world.voxels as any[]).map((v) => [`${v.x},${v.y},${v.z}`, v]));
      for (const v of (world.voxels as any[]).filter((x) => x.module === 'stair')) {
        const d = DIRS_3D[v.facing & 3];
        const upTile = (world.tiles as any[]).find((t) => t.unlocked && t.x === v.x + d.dx && t.z === v.z + d.dz && t.elevation === v.y);
        expect(upTile?.blockType).toBe('plaza');
        expect(vByKey.has(`${v.x + d.dx},${v.y + 2},${v.z + d.dz}`)).toBe(false);
        if (v.y > 0) {
          const downTile = (world.tiles as any[]).find((t) => t.unlocked && t.x === v.x - d.dx && t.z === v.z - d.dz && t.elevation === v.y - 1);
          expect(downTile?.blockType).toBe('plaza');
        }
      }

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
