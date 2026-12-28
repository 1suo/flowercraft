import { describe, expect, it } from 'vitest';
import { DoubleSide, MeshStandardMaterial, Raycaster, Vector3 } from 'three';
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
import { EdenicaModularEcosystem } from '../../src/world/modularEcosystem.js';
import { BLOCK_TYPES } from '../../src/world/blocks.js';
import { terraceMesh, TILE_SIZE, BASE_FOUNDATION, TIER_HEIGHT } from '../../src/components/diorama/terraceMesh.js';

const palette = Object.fromEntries(
  ['stoneMain', 'stoneCourse', 'trimFrieze', 'stoneCap', 'pillarStone', 'water', 'soil', 'palmTrunk', 'palmLeaf']
    .map((key) => [key, 0x999999]),
);

describe('Rich 3D WFC Socket Connectivity, Convergence, and Geometry', () => {
  it('verifies strict Profile Contract symmetry, OPEN_AIR enforcement, arcade->column dictation, chiral stair-corner rules, and 3D diagonal laws across all 45x45x6 (12,150) directed pairs', () => {
    const n = WFC_PROTOS.length;
    expect(n).toBe(45);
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
            // 6. Safety zone: stair downhill entry faces MUST be empty AIR.
            if (pa.module === 'stair' && d.dir === ((pa.facing + 2) & 3)) {
              expect(pb.module).toBe('air');
            }
            if (pa.module === 'stair_outer' && (d.dir === ((pa.facing + 2) & 3) || d.dir === ((pa.facing + 3) & 3))) {
              expect(pb.module).toBe('air');
            }
            // 6b. Chiral stair-slope matching: STAIR_SLOPE_CW pairs ONLY with STAIR_SLOPE_CCW among stairs (never reversed slopes).
            if (pa.sockets[d.dir] === PROFILE.STAIR_SLOPE_CW && pb.blockClass === 'stair') {
              expect(pb.sockets[d.opp]).toBe(PROFILE.STAIR_SLOPE_CCW);
            }
            if (pa.sockets[d.dir] === PROFILE.STAIR_SLOPE_CCW && pb.blockClass === 'stair') {
              expect(pb.sockets[d.opp]).toBe(PROFILE.STAIR_SLOPE_CW);
            }
            // 7. Safety zone: balcony, bridge, platform, stairs, buttress, loggia MUST have empty AIR above (+Y).
            if (d.dir === 4 && ['balcony', 'bridge', 'platform', 'stair', 'stair_inner', 'stair_outer', 'buttress', 'loggia'].includes(pa.module)) {
              expect(pb.module).toBe('air');
            }
          }
        }
      }
    }
    expect(checked).toBe(n * n * 6);
    expect(socketsCompatible(PROFILE.WALL_MOUNT, PROFILE.ARCH_PASS)).toBe(false);
    expect(socketsCompatible(PROFILE.DECK_SPAN, PROFILE.STAIR_SIDE)).toBe(false);
    expect(socketsCompatible(PROFILE.DECK_SPAN, PROFILE.STAIR_SLOPE_CW)).toBe(false);
    expect(socketsCompatible(PROFILE.DECK_SPAN, PROFILE.STAIR_SLOPE_CCW)).toBe(false);
    expect(socketsCompatible(PROFILE.STAIR_SLOPE_CW, PROFILE.STAIR_SLOPE_CCW)).toBe(true);
    expect(socketsCompatible(PROFILE.STAIR_SLOPE_CW, PROFILE.STAIR_SLOPE_CW)).toBe(false);
    expect(socketsCompatible(PROFILE.STAIR_SLOPE_CCW, PROFILE.STAIR_SLOPE_CCW)).toBe(false);
    expect(socketsCompatible(PROFILE.DECK_SPAN, PROFILE.STAIR_UP)).toBe(true);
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
    // 9. Verify valid mitered outer-corner wraparound trio & valid inner-corner stair converge cleanly,
    //    while mismatched chiral stair slopes (opposite directions side by side) are strictly rejected!
    const validOuterTrio = [
      // Ground floor support y=0
      { x: 2, y: 0, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 3, y: 0, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 4, y: 0, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 2, y: 0, z: 3, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 3, y: 0, z: 3, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 4, y: 0, z: 3, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 2, y: 0, z: 4, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 3, y: 0, z: 4, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 1, y: 0, z: 3, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 1, y: 0, z: 4, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 2, y: 0, z: 5, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 3, y: 0, z: 5, protoId: 'wall', module: 'wall', facing: 0 },
      // Upper corner terrace at (3,1,3) + perpendicular stairs (2,1,3)->E, (3,1,4)->N + outer corner (2,1,4)
      { x: 3, y: 1, z: 3, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 2, y: 1, z: 3, protoId: 'stair_1', module: 'stair', facing: 1 },
      { x: 3, y: 1, z: 4, protoId: 'stair_0', module: 'stair', facing: 0 },
      { x: 2, y: 1, z: 4, protoId: 'stair_outer_0', module: 'stair_outer', facing: 0 },
    ];
    expect(verify3DWfcConvergence(validOuterTrio)).toEqual([]);

    const validInnerCorner = [
      { x: 2, y: 0, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 3, y: 0, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 2, y: 0, z: 3, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 3, y: 0, z: 3, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 1, y: 0, z: 3, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 2, y: 0, z: 4, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 1, y: 0, z: 4, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 2, y: 1, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 3, y: 1, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 3, y: 1, z: 3, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 2, y: 1, z: 3, protoId: 'stair_inner_0', module: 'stair_inner', facing: 0 },
    ];
    expect(verify3DWfcConvergence(validInnerCorner)).toEqual([]);

    // Grand concave L-staircase: straight stair_0 (W) + stair_inner_0 + straight stair_1 (S)
    const validInnerGrandL = [
      ...validInnerCorner,
      { x: 1, y: 0, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 3, y: 0, z: 4, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 1, y: 1, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 3, y: 1, z: 4, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 1, y: 1, z: 3, protoId: 'stair_0', module: 'stair', facing: 0 },
      { x: 2, y: 1, z: 4, protoId: 'stair_1', module: 'stair', facing: 1 },
    ];
    expect(verify3DWfcConvergence(validInnerGrandL)).toEqual([]);

    const mismatchedSlopes = [
      { x: 2, y: 0, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 3, y: 0, z: 2, protoId: 'wall', module: 'wall', facing: 0 },
      { x: 2, y: 1, z: 2, protoId: 'stair_0', module: 'stair', facing: 0 },
      { x: 3, y: 1, z: 2, protoId: 'stair_2', module: 'stair', facing: 2 },
    ];
    expect(verify3DWfcConvergence(mismatchedSlopes).some((v) => v.reason === 'incompatible_profile_pair')).toBe(true);
  });

  it('handles every possible 6-axis conn6/cap6 bitmask (64) across all 11 modules (704) and all playable block types in 3D geometry', () => {
    const material = new MeshStandardMaterial();
    const modules = ['wall', 'column', 'balcony', 'buttress', 'arcade', 'bridge', 'platform', 'loggia', 'stair', 'stair_inner', 'stair_outer'] as const;
    const blockTypes = Object.keys(BLOCK_TYPES);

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

    // Exhaustive 64 masks x 11 modules = 704 3D neighborhood combinations
    for (const mod of modules) {
      for (let conn6 = 0; conn6 < 64; conn6++) {
        assertCleanMesh(makeTestWorld(mod, conn6, mod.startsWith('stair') ? 'stair' : 'plaza'));
      }
    }

    // Exhaustive module and playable block combinations
    for (const mod of modules) {
      for (const bt of blockTypes) {
        assertCleanMesh(makeTestWorld(mod, 0b101010, bt));
      }
    }

    material.side = DoubleSide;
    const top = BASE_FOUNDATION + 3 * TIER_HEIGHT;
    for (const d of DIRS_3D.slice(0, 4)) {
      const deck = makeTestWorld('platform', 15 ^ d.bit, 'plaza');
      const height = (distance: number) => {
        const mesh = terraceMesh(deck, deck.tiles[24], palette, false, material);
        const ray = new Raycaster(new Vector3(d.dx * distance, top + 1, d.dz * distance), new Vector3(0, -1, 0));
        const hit = ray.intersectObject(mesh)[0];
        mesh.geometry.dispose();
        return hit?.point.y;
      };
      expect(height(-TILE_SIZE / 2 + 0.01)).toBeCloseTo(top - 0.004, 4);
      expect(height(0.52)).toBeGreaterThan(top + 0.1);
      expect(height(0.63)).toBeLessThan(top);
      deck.voxels.push({ x: 3 + d.dx, y: 4, z: 3 + d.dz, module: 'stair', kind: 'stair',
        facing: d.dir, conn6: d.bit, cap6: 63 ^ d.bit });
      expect(height(0.52)).toBeLessThan(top);
    }

    material.dispose();
  });

  it('checks both masks against occupancy and supports short courts', () => {
    const { voxels } = generate3DWfcStructure({ seed: 1, levels: 3 });
    expect(verify3DWfcConvergence(voxels)).toEqual([]);
    voxels[0].conn6 ^= 1;
    voxels[0].cap6 ^= 1;
    expect(verify3DWfcConvergence(voxels)).toContainEqual(expect.objectContaining({ reason: 'incorrect_face_masks' }));
  });

  it('restores solved columns across seeds and clears them for low relief', () => {
    const garden = new EdenicaModularEcosystem({ seed: 42, vertical: true, initialUnlockedRadius: 2 });
    const copy = new EdenicaModularEcosystem();
    const snapshot = JSON.parse(JSON.stringify(garden.toSnapshot()));
    const faces = (eco: any) => eco.world.voxels.map((v: any) =>
      [v.x, v.y, v.z, v.protoId, v.facing, v.conn6, v.cap6].join(':')).sort();
    for (const legacy of [false, true]) {
      if (legacy) for (const t of snapshot.tiles) delete t.voxelColumn;
      expect(copy.hydrateFromSnapshot(snapshot)).toBe(true);
      expect(faces(copy)).toEqual(faces(garden));
      expect(copy.tiles.map(t => t.voxelKind)).toEqual(garden.tiles.map(t => t.voxelKind));
    }
    copy.hydrateFromSnapshot(new EdenicaModularEcosystem().toSnapshot());
    expect(copy.world.voxels).toBeUndefined();
    expect(copy.tiles.some(t => t.voxelKind)).toBe(false);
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
        if (v.module === 'platform' || v.module === 'balcony') {
          expect(v.conn6).toBe(v.mountMask);
          for (const d of DIRS_3D.slice(0, 4)) {
            if (!(v.mountMask & d.bit)) continue;
            const neighbor: any = byKey.get(`${v.x + d.dx},${v.y},${v.z + d.dz}`);
            if (v.module === 'balcony') expect(neighbor.module).toBe('wall');
            else if (neighbor.module === 'stair') expect(neighbor.facing).toBe(d.opp);
            else expect(['wall', 'platform']).toContain(neighbor.module);
          }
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

  it('keeps arcade and column bays balanced against walls and hanging decks across parcel layouts', () => {
    const parcels5x5 = new Set<number>();
    for (let z = 1; z <= 5; z++) {
      for (let x = 1; x <= 5; x++) parcels5x5.add(z * 7 + x);
    }
    let totalOwned = 0;
    let totalArcadeCol = 0;
    let totalPlayable = 0;
    let totalHangingPlayable = 0;

    for (let seed = 1; seed <= 15; seed++) {
      const world = generateModularWorld({ seed, parcels: parcels5x5 });
      expect(verify3DWfcConvergence(world.voxels)).toEqual([]);
      for (const v of world.voxels as any[]) {
        totalOwned++;
        if (v.module === 'arcade' || v.module === 'column') totalArcadeCol++;
      }
      for (const t of world.tiles as any[]) {
        if (!t.unlocked) continue;
        totalPlayable++;
        if (t.voxelKind === 'platform' || t.voxelKind === 'balcony') totalHangingPlayable++;
      }
    }

    expect(totalArcadeCol / totalOwned).toBeLessThan(0.32);
    expect(totalHangingPlayable / totalPlayable).toBeGreaterThan(0.15);

    // Every hanging deck/loggia has >= 2-block headroom (zero dead crawlspace pancakes)
    // and no arcade forms a y -> y+2 sandwich in the same column.
    for (const seed of [2, 15, 51, 2026]) {
      const world = generateModularWorld({ seed, parcels: parcels5x5 });
      const byKey = new Map((world.voxels as any[]).map((v) => [`${v.x},${v.y},${v.z}`, v]));
      for (const v of world.voxels as any[]) {
        if (v.module === 'platform' || v.module === 'balcony' || v.module === 'loggia') {
          expect(byKey.has(`${v.x},${v.y + 1},${v.z}`)).toBe(false);
          expect(byKey.has(`${v.x},${v.y + 2},${v.z}`)).toBe(false);
        }
        if (v.module === 'arcade') {
          expect(byKey.get(`${v.x},${v.y + 2},${v.z}`)?.module).not.toBe('arcade');
        }
      }
    }

    // Adjusting noiseScale on the same seed changes 3D fBm frequency cleanly with zero violations.
    const broadWorld = generateModularWorld({ seed: 51, parcels: parcels5x5, noiseScale: 0 });
    const intricateWorld = generateModularWorld({ seed: 51, parcels: parcels5x5, noiseScale: 1 });
    expect(verify3DWfcConvergence(broadWorld.voxels)).toEqual([]);
    expect(verify3DWfcConvergence(intricateWorld.voxels)).toEqual([]);
    const sig = (w: any) => w.voxels.map((v: any) => `${v.x},${v.y},${v.z}:${v.module}`).join('|');
    expect(sig(broadWorld)).not.toBe(sig(intricateWorld));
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

  it('produces unmistakably distinct architectural silhouettes across all six castle forms with zero violations', () => {
    const parcels5x5 = new Set<number>();
    for (let z = 1; z <= 5; z++) {
      for (let x = 1; x <= 5; x++) parcels5x5.add(z * 7 + x);
    }
    const gen = (archetype: string) => generateModularWorld({
      seed: 2026,
      parcels: parcels5x5,
      minimumGroves: 2,
      locationId: 'solar_lithic',
      archetype,
      heightPreset: 'balanced',
    });
    const topGrid = (w: any) => {
      const m = new Map<string, number>();
      for (const v of w.voxels) {
        const k = `${v.x},${v.z}`;
        m.set(k, Math.max(m.get(k) ?? -1, v.y));
      }
      return (x: number, z: number) => m.get(`${x},${z}`) ?? 0;
    };
    const meanOf = (fn: (x: number, z: number) => number, coords: Array<[number, number]>) =>
      coords.reduce((s, [x, z]) => s + fn(x, z), 0) / coords.length;

    const zig = gen('imperial_ziggurat');
    const clo = gen('cloister');
    const twin = gen('twin_peaks');
    const amph = gen('solar_amphitheater');
    const sp = gen('cloud_spires');
    const oas = gen('hanging_oasis');

    for (const w of [zig, clo, twin, amph, sp, oas]) {
      expect(verify3DWfcConvergence(w.voxels)).toEqual([]);
      expect(w.voxels.some((v: any) => v.module === 'stair' && v.y === 0)).toBe(false);
      const wet = w.tiles.filter((t: any) => t.unlocked && t.waterFlow > 0 && ['shrine', 'aqueduct', 'sluice', 'canal'].includes(t.blockType));
      expect(wet.length).toBeGreaterThanOrEqual(2);
    }

    const inner3x3: Array<[number, number]> = [];
    const outerRing: Array<[number, number]> = [];
    for (let z = 1; z <= 5; z++) {
      for (let x = 1; x <= 5; x++) {
        if (x >= 2 && x <= 4 && z >= 2 && z <= 4) inner3x3.push([x, z]);
        else outerRing.push([x, z]);
      }
    }

    // Ziggurat: center & inner step ring clearly tower over the outer perimeter
    const zigH = topGrid(zig);
    expect(zigH(3, 3)).toBeGreaterThan(meanOf(zigH, outerRing) + 2.5);
    expect(meanOf(zigH, inner3x3)).toBeGreaterThan(meanOf(zigH, outerRing) + 1.2);

    // Cloister: tall perimeter ring clearly encloses a low sunken central courtyard
    const cloH = topGrid(clo);
    expect(meanOf(cloH, outerRing)).toBeGreaterThan(meanOf(cloH, inner3x3) + 1.5);

    // Twin Peaks: left and right wings tower over the carved central diagonal canyon (x === z)
    const twinH = topGrid(twin);
    const canyon: Array<[number, number]> = [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]];
    const wings: Array<[number, number]> = [[1, 4], [1, 5], [2, 4], [4, 1], [5, 1], [5, 2]];
    expect(meanOf(twinH, wings)).toBeGreaterThan(meanOf(twinH, canyon) + 1.5);

    // Amphitheater: high back rim (-X/-Z) steps down cleanly to a low open front bowl (+X/+Z)
    const amphH = topGrid(amph);
    const backRim: Array<[number, number]> = [[1, 1], [2, 1], [3, 1], [1, 2], [1, 3]];
    const frontBowl: Array<[number, number]> = [[3, 3], [4, 3], [3, 4], [4, 4], [5, 4], [4, 5], [5, 5]];
    expect(meanOf(amphH, backRim)).toBeGreaterThan(meanOf(amphH, frontBowl) + 2.0);

    // Cloud Spires: isolated tall spires rising sharply above mostly low misty plinths
    const spHeights: number[] = [];
    const spH = topGrid(sp);
    for (let z = 1; z <= 5; z++) for (let x = 1; x <= 5; x++) spHeights.push(spH(x, z));
    const lowPlinthCount = spHeights.filter((h) => h <= 1).length;
    expect(Math.max(...spHeights)).toBeGreaterThanOrEqual(4);
    expect(lowPlinthCount).toBeGreaterThanOrEqual(16);

    // Hanging Oasis: features true stacked overhanging garden layers
    expect(oas.tiles.some((t: any) => t.unlocked && t.isUpperLayer)).toBe(true);

    // Corner stairs: verify BOTH inner and outer corner stairs generate cleanly across seeds & forms
    let innerCount = 0;
    let outerCount = 0;
    for (const s of [42, 781, 2026, 693728, 12345]) {
      for (const a of ['imperial_ziggurat', 'cloister', 'solar_amphitheater', 'twin_peaks', 'hanging_oasis']) {
        const w = generateModularWorld({ seed: s, parcels: parcels5x5, minimumGroves: 2, locationId: 'solar_lithic', archetype: a, heightPreset: 'balanced' });
        expect(verify3DWfcConvergence(w.voxels)).toEqual([]);
        for (const v of w.voxels as any[]) {
          if (v.module === 'stair_inner') innerCount++;
          if (v.module === 'stair_outer') outerCount++;
        }
      }
    }
    expect(innerCount).toBeGreaterThan(0);
    expect(outerCount).toBeGreaterThan(0);

    // 3D Noise & Floating Island controls: changing noiseScale/noiseStrength/floatingAiriness
    // deterministically reshapes geometry with 0 WFC violations while preserving floating multi-layer decks!
    const grounded = generateModularWorld({
      seed: 2026, parcels: parcels5x5, minimumGroves: 2, locationId: 'solar_lithic',
      archetype: 'imperial_ziggurat', heightPreset: 'balanced',
      noiseScale: 0.2, noiseStrength: 0.25, floatingAiriness: 0.15,
    });
    const floating = generateModularWorld({
      seed: 2026, parcels: parcels5x5, minimumGroves: 2, locationId: 'solar_lithic',
      archetype: 'imperial_ziggurat', heightPreset: 'balanced',
      noiseScale: 0.85, noiseStrength: 0.85, floatingAiriness: 0.90,
    });
    expect(verify3DWfcConvergence(grounded.voxels)).toEqual([]);
    expect(verify3DWfcConvergence(floating.voxels)).toEqual([]);
    const sig = (w: any) => w.voxels.map((v: any) => `${v.x},${v.y},${v.z}:${v.protoId}`).join('|');
    expect(sig(floating)).not.toBe(sig(grounded));
    expect(floating.tiles.some((t: any) => t.unlocked && t.isUpperLayer)).toBe(true);
  });
});
