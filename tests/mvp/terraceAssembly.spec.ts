import { describe, it, expect } from 'vitest';
import { MeshStandardMaterial } from 'three';
import { terraceMesh, BASE_FOUNDATION, TIER_HEIGHT, TILE_SIZE } from '../../src/components/diorama/terraceMesh.js';
import { CARDINAL_DIRS, generateModularWorld, recomputeWorldHydrology } from '../../src/world/wfcGenerator.js';

const palette = Object.fromEntries(['stoneMain','stoneCourse','trimFrieze','stoneCap','pillarStone',
  'water','soil','palmTrunk','palmLeaf'].map(key => [key,0x999999]));

describe('Channel constraints and parametric architecture', () => {
  it('builds reciprocal live junctions with finite geometry across roof and channel variations', () => {
    const material = new MeshStandardMaterial();
    const finishes = new Set<number>();
    const junctions = new Set<number>();
    for (const seed of [0,1,7,9,2026]) {
      const verticalWorld = generateModularWorld({ seed, vertical: true, initialUnlockedRadius: 2 });
      expect(Array.isArray(verticalWorld.voxels) && verticalWorld.voxels.length > 0).toBe(true);
      const voxelByKey = new Map(verticalWorld.voxels.map((v: any) => [`${v.x},${v.y},${v.z}`, v]));
      for (const v of verticalWorld.voxels) {
        expect((v.conn6 | v.cap6) === 0x3f && (v.conn6 & v.cap6) === 0).toBe(true);
        // Verify reciprocal 6-axis connections across all 6 directions.
        const dirs = [
          [0, 0, -1, 1, 4], [1, 0, 0, 2, 8], [0, 0, 1, 4, 1], [-1, 0, 0, 8, 2],
          [0, 1, 0, 16, 32], [0, -1, 0, 32, 16],
        ];
        for (const [dx, dy, dz, bit, opp] of dirs) {
          const nb: any = voxelByKey.get(`${v.x + dx},${v.y + dy},${v.z + dz}`);
          if (nb) {
            expect(Boolean(v.conn6 & bit)).toBe(true);
            expect(Boolean(nb.conn6 & opp)).toBe(true);
          }
        }
      }
      for (const t of verticalWorld.tiles.filter(t => t.unlocked)) {
        const { geometry } = terraceMesh(verticalWorld, t, palette, false, material);
        expect(geometry.attributes.position.array.every(Number.isFinite)).toBe(true);
        geometry.dispose();
      }
      const world = generateModularWorld({ seed, initialUnlockedRadius: 2 });
      for (const t of world.tiles.filter(t => t.unlocked)) {
        const ports = t.waterConnections;
        junctions.add(ports.filter(Boolean).length);
        if (['aqueduct','sluice','canal'].includes(t.blockType)) expect(t.waterFlow).toBeGreaterThan(0);
        for (const d of CARDINAL_DIRS) {
          if (ports[d.dir]) expect(world.tiles[t.index + d.dx + d.dz*world.size].waterConnections[d.opp]).toBe(true);
        }
        const { geometry } = terraceMesh(world,t,palette,false,material);
        const { position, surface, color, normal } = geometry.attributes;
        expect(surface.itemSize).toBe(3);
        expect(surface.array.every(Number.isFinite)).toBe(true);
        expect(position.count).toBe(surface.count);
        expect(position.count).toBe(color.count);
        expect(position.array.every(Number.isFinite)).toBe(true);
        expect(color.array.every(Number.isFinite)).toBe(true);
        let reach = 0, waterNormal = 1, cascadeNormal = 1, plazaNormal = 1;
        const top = BASE_FOUNDATION + t.elevation * TIER_HEIGHT;
        for (let i=0;i<surface.count;i++) {
          const tag = surface.getX(i);
          finishes.add(tag);
          if (tag !== 2) reach = Math.max(reach, Math.abs(position.getX(i)), Math.abs(position.getZ(i)));
          if (tag === 1) waterNormal = Math.min(waterNormal, normal.getY(i));
          if (tag === 2) cascadeNormal = Math.min(cascadeNormal, normal.getY(i));
          if (t.blockType === 'plaza' && Math.abs(position.getY(i)-top) < .003 && Math.abs(normal.getY(i)) > .5) {
            plazaNormal = Math.min(plazaNormal, normal.getY(i));
          }
        }
        expect(reach).toBeLessThanOrEqual(TILE_SIZE/2 + .0001);
        expect(waterNormal).toBeGreaterThan(.95);
        expect(cascadeNormal).toBeGreaterThan(0);
        expect(plazaNormal).toBeGreaterThan(.95);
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

it('seats a bridge only across a live straight channel with two level landings', () => {
  const world = generateModularWorld({ seed: 1 });
  for (const t of world.tiles) Object.assign(t,{blockType:'plaza',elevation:1});
  world.tiles[17].blockType='shrine';
  world.tiles[24].blockType='aqueduct';
  world.tiles[31].blockType='canal';
  world.tiles[31].elevation=0;
  const material = new MeshStandardMaterial();
  function vertices(tag:number) {
    recomputeWorldHydrology(world);
    const { geometry } = terraceMesh(world,world.tiles[24],palette,false,material);
    const { surface, position } = geometry.attributes;
    const points = [];
    for(let i=0;i<position.count;i++) {
      if(surface.getX(i) === tag) points.push([position.getX(i),position.getY(i),position.getZ(i)]);
    }
    geometry.dispose();
    return points;
  }
  const deck = vertices(4);
  expect(deck.length).toBeGreaterThan(0);
  expect(Math.min(...deck.map(p=>p[1]))).toBeCloseTo(BASE_FOUNDATION+TIER_HEIGHT+.004);
  expect(Math.max(...deck.map(p=>Math.abs(p[0])))).toBeLessThan(TILE_SIZE/2);
  const fall = vertices(2);
  const level = Math.max(...vertices(1).map(p=>p[1]));
  expect(Math.max(...fall.map(p=>p[1]))).toBeCloseTo(level);
  expect(Math.min(...fall.map(p=>p[1]))).toBeCloseTo(level-TIER_HEIGHT);
  expect(Math.min(...fall.map(p=>p[2]))).toBeCloseTo(TILE_SIZE/2);
  world.tiles[23].elevation=0;
  expect(vertices(4)).toHaveLength(0);
  world.tiles[17].blockType='plaza';
  expect(vertices(1)).toHaveLength(0);
  expect(vertices(2)).toHaveLength(0);
  material.dispose();
});

it('matches a generated bridge to both grove openings and preserves clearance under the upstream fall', () => {
  const world = generateModularWorld({ seed: 5, initialUnlockedRadius: 2 });
  const tile = world.tiles[30];
  const material = new MeshStandardMaterial();
  const build = (t: typeof tile) => terraceMesh(world,t,palette,false,material).geometry;
  const bridge = build(tile);
  const { surface, position } = bridge.attributes;
  const axis = tile.waterConnections[0] ? 2 : 0;
  let depth = 0;
  for (let i=0; i<position.count; i++) {
    if (surface.getX(i) === 4) depth = Math.max(depth, Math.abs(position.array[3*i+axis]));
  }
  expect(depth).toBeGreaterThan(0);
  for (const d of CARDINAL_DIRS) {
    const n = world.tiles[tile.index+d.dx+world.size*d.dz];
    const g = build(n);
    const {position:p,surface:s} = g.attributes;
    if (!tile.waterConnections[d.dir]) {
      expect(n.blockType).toBe('grove');
      let sill = false;
      for (let i=0; i<p.count; i++) {
        const along = -p.getX(i)*d.dx-p.getZ(i)*d.dz;
        const across = p.getX(i)*d.dz-p.getZ(i)*d.dx;
        if (along > .65 && Math.abs(Math.abs(across)-depth)<.001) sill = true;
      }
      expect(sill).toBe(true);
    } else if (n.elevation > tile.elevation) {
      for (let i=0; i<p.count; i++) {
        if (s.getX(i) === 2 && s.getY(i) === 1) {
          expect(TILE_SIZE-Math.abs(p.array[i*3+axis])).toBeGreaterThan(depth);
        }
      }
    }
    g.dispose();
  }
  bridge.dispose();
  material.dispose();
});
