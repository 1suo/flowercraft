import { createPinia, setActivePinia } from 'pinia';
import { DoubleSide, Raycaster, Group, Mesh, MeshStandardMaterial, OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { useStore } from '../../src/store/index.js';
import { generateModularWorld } from '../../src/world/wfcGenerator.js';
import {
  BASE_FOUNDATION, TIER_HEIGHT, CLOUD_Y, TILE_SIZE, collectEdgeSpillways, collectLitWindows, computeTileFlows, terraceMesh,
} from '../../src/components/diorama/terraceMesh.js';
import { createGardenWaterSystem } from '../../src/components/diorama/waterSystem.js';
import { createSkyAtmosphere, skySunPositions } from '../../src/components/diorama/skyAtmosphere.js';

describe('Terrace rendering and direct editing', () => {
  it('joins a sluice to the plaza without a transverse step or a hole in the perimeter', () => {
    const world = generateModularWorld({ seed: 781 });
    const material = new MeshStandardMaterial({ side: DoubleSide });
    const palette = Object.fromEntries(['stoneMain','stoneCourse','trimFrieze','stoneCap','pillarStone',
      'water','soil','palmTrunk','palmLeaf'].map(key => [key,0x999999]));
    const sluice = world.tiles.find(t => t.x === 2 && t.z === 3);
    const plaza = world.tiles.find(t => t.x === 2 && t.z === 4);
    expect([sluice.blockType,plaza.blockType]).toEqual(['sluice','plaza']);
    const top = BASE_FOUNDATION + sluice.elevation*TIER_HEIGHT;
    for (const tile of [sluice,plaza]) {
      const mesh = terraceMesh(world,tile,palette,false,material,{ skipWater:true });
      const height = (x:number,z:number) => new Raycaster(
        new Vector3(x,top+1,z),new Vector3(0,-1,0),
      ).intersectObject(mesh)[0]?.point.y;
      const sign = tile === sluice ? 1 : -1;
      for (const distance of [.555,.605,.65]) {
        expect(height(-.60,sign*distance)).toBeCloseTo(top+.10,4);
        expect(height(-.42,sign*distance)).toBeCloseTo(top,2);
      }
      mesh.geometry.dispose();
    }
    material.dispose();
  });

  it('samples a brush without spending and keeps each layout cloud through Apply', () => {
    setActivePinia(createPinia());
    const store = useStore();
    const stone = store.resources.stone;
    store.selectBuildTool('raise');
    const shrine = store.ecosystemRef.tiles.find(t => t.unlocked && t.blockType === 'shrine');
    expect(store.pickBuildBlock(shrine.index)).toBe(true);
    expect(store.pickBuildBlock(shrine.index)).toBe(true);
    expect(store.activeBuildTool).toBe('shrine');
    expect(store.resources.stone).toBe(stone);
    const profile = eco => {
      const sky = createSkyAtmosphere(eco,{ value: 0 });
      const wind = sky.group.getObjectByName('CitadelCloud').material.uniforms.windProfile.value.toArray();
      sky.dispose();
      return wind;
    };
    store.previewLayout(781);
    const first = profile(store.layoutPreview);
    expect(store.pickBuildBlock(shrine.index)).toBe(false);
    store.previewLayout(2026);
    const second = profile(store.layoutPreview);
    expect(second).not.toEqual(first);
    store.generateNewProceduralWorld();
    expect(profile(store.ecosystemRef)).toEqual(second);
  });

  it('only places halos on columns with a matching luminous pane or portal', () => {
    const material = new MeshStandardMaterial();
    const palette = Object.fromEntries(['stoneMain','stoneCourse','trimFrieze','stoneCap','pillarStone',
      'water','soil','palmTrunk','palmLeaf'].map(key => [key,0x999999]));
    for (const vertical of [true,false]) {
      const world = generateModularWorld({ seed: 2026, vertical, initialUnlockedRadius: 2 });
      const live = new Set<string>();
      for (const tile of world.tiles.filter(t => t.unlocked)) {
        const mesh = terraceMesh(world, tile, palette, false, material, { skipWater: true });
        expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
        const { geometry } = mesh;
        const surface = geometry.attributes.surface;
        for (let i = 0; i < surface.count; i++) {
          if (surface.getX(i) === 5 && surface.getY(i) === 1) {
            live.add([tile.x, tile.z, surface.getZ(i)].join());
          }
        }
        geometry.dispose();
      }
      const grid = (coord: number) => Math.round(coord / TILE_SIZE + (world.size - 1) / 2);
      const windows = collectLitWindows(world);
      expect(windows.some(w => w.isPortal)).toBe(true);
      for (const w of windows) expect(live.has([grid(w.x), grid(w.z), Math.fround(w.phase)].join())).toBe(true);
    }
    material.dispose();
  });

  it('keeps only the ten most recent edits', () => {
    setActivePinia(createPinia());
    const store = useStore();
    store.selectBuildTool('rotate');
    const bed = store.ecosystemRef.tiles.find(t => t.unlocked && t.blockType === 'grove');
    for (let i = 0; i < 11; i++) expect(store.rotateTileAt(bed.index)).toBe(true);
    for (let i = 0; i < 10; i++) expect(store.undoLastBuild()).toBe(true);
    expect(store.undoLastBuild()).toBe(false);
  });

  it('shares a nonzero current at equal-pressure ports', () => {
    const tiles = ['aqueduct', 'canal'].map((blockType, index) => ({
      index, x: index, z: 0, unlocked: true, elevation: 1, blockType, waterFlow: 0.35,
      waterConnections: [false, index === 0, false, index === 1],
    }));
    const world = { size: 2, tiles };
    const east = computeTileFlows(world, tiles[0]).portFlows[1];
    const west = computeTileFlows(world, tiles[1]).portFlows[3];
    expect(Math.abs(east[0])).toBeGreaterThan(0);
    expect(east[0]).toBe(west[0]);
  });

  it('follows a spring toward decreasing indices when pressure is saturated', () => {
    const tiles = ['canal','sluice','shrine'].map((blockType,index) => ({
      index, x: index, z: 0, unlocked: true, elevation: 0, blockType,
      waterFlow: index === 2 ? 1 : 0.35,
      waterConnections: [false, index < 2, false, index > 0],
    }));
    expect(computeTileFlows({ size: 3, tiles }, tiles[1]).portFlows[3][0]).toBeLessThan(0);
  });

  it('relights the same cloud volume with the terrace sun and releases its texture', () => {
    const sky = createSkyAtmosphere(generateModularWorld({ seed: 2026 }), { value: 0 });
    const uniforms = sky.group.getObjectByName('CitadelCloud').material.uniforms;
    const texture = uniforms.field.value;
    let disposed = false;
    texture.addEventListener('dispose', () => { disposed = true; });
    try {
      expect(texture.isData3DTexture).toBe(true);
      const { data, width, height, depth } = texture.image;
      const center = width * height * Math.floor(depth / 2);
      const row = (y: number) => data.subarray(center + width*y, center + width*(y+1));
      expect(Math.max(...row(0))).toBe(0);
      expect(Math.max(...row(Math.floor(height * 0.4)))).toBeGreaterThan(100);
      expect(Math.max(...row(Math.floor(height * 0.65)))).toBeGreaterThan(100);
      for (const [phase, direction] of Object.entries(skySunPositions)) {
        sky.setTimeOfDay(phase, phase === 'night');
        expect(uniforms.sun.value.distanceTo(new Vector3().fromArray(direction).normalize())).toBeLessThan(1e-6);
        expect(uniforms.field.value === texture).toBe(true);
      }
    } finally {
      sky.dispose();
    }
    expect(disposed).toBe(true);
  });

  it('reuses terrace depth during cloud drift and refreshes it for camera and building motion', () => {
    const time = { value: 0 };
    const sky = createSkyAtmosphere(generateModularWorld({ seed: 2026 }), time);
    const garden = new Group();
    const stone = new Mesh();
    stone.userData.terrace = true;
    garden.add(stone);
    const camera = new OrthographicCamera(-6,6,6,-6,-30,60);
    const heights: number[] = [];
    let width = 300;
    const renderer = {
      getDrawingBufferSize: size => size.set(width,500),
      getRenderTarget: () => null,
      setRenderTarget: () => {},
      shadowMap: { needsUpdate: true },
      render(scene) {
        heights.push(scene.children[0].matrix.elements[13]);
        this.shadowMap.needsUpdate = false;
      },
    };
    try {
      sky.prepareDepth(renderer,camera,garden);
      time.value += 2;
      sky.prepareDepth(renderer,camera,garden);
      expect(heights).toEqual([0]);
      camera.position.x += 1;
      sky.prepareDepth(renderer,camera,garden);
      stone.position.y = 0.25;
      sky.prepareDepth(renderer,camera,garden,true);
      width += 100;
      sky.prepareDepth(renderer,camera,garden);
      expect(heights).toEqual([0,0,0.25,0.25]);
      expect(renderer.shadowMap.needsUpdate).toBe(true);
    } finally {
      sky.dispose();
      stone.geometry.dispose();
      stone.material.dispose();
    }
  });

  it('joins each spillway to its horizontal lip and reaches the cloud in every light', () => {
    const world = generateModularWorld({ seed: 2026 });
    const time = { value: 0 };
    const water = createGardenWaterSystem(world, time);
    const sky = createSkyAtmosphere(world, time);
    try {
      const outlets = collectEdgeSpillways(world);
      expect(outlets.length).toBeGreaterThan(0);
      const sheet = water.group.children.find(m => m.geometry.attributes.aFlow);
      const pos = sheet.geometry.attributes.position;
      const falls = water.group.getObjectByName('SkyEdgeCloudWaterfalls').geometry;
      falls.computeBoundingBox();
      expect(falls.boundingBox.min.y).toBeCloseTo(CLOUD_Y);
      for (const outlet of outlets) {
        expect(outlet.topY - outlet.drop).toBeCloseTo(CLOUD_Y);
        let joined = false;
        for (let i = 0; i < pos.count; i++) {
          if (Math.hypot(pos.getX(i)-outlet.x, pos.getY(i)-outlet.topY, pos.getZ(i)-outlet.z) < 1e-5) {
            const flow = sheet.geometry.attributes.aFlow;
            joined = flow.getX(i)*outlet.dx + flow.getY(i)*outlet.dz > 0;
            if (joined) break;
          }
        }
        expect(joined).toBe(true);
      }
      for (const phase of ['dawn','noon','sunset','night']) {
        for (const dark of [true,false]) {
          sky.setTimeOfDay(phase,dark);
          water.setTimeOfDay(phase,dark);
          expect(sky.group.getObjectByName('CitadelCloud').position.y).toBe(CLOUD_Y);
        }
      }
    } finally {
      water.dispose();
      sky.dispose();
    }
  });

  it('protects the last shrine, refunds a break, lowers a plaza and undoes both edits', () => {
    setActivePinia(createPinia());
    const store = useStore();
    store.selectBuildTool('aqueduct');
    const initial = store.resources.stone;
    const shrine = store.ecosystemRef.tiles.find(t => t.unlocked && t.blockType === 'shrine');
    expect(store.breakOrLower(shrine.index)).toBe(false);
    const bed = store.ecosystemRef.tiles.find(t => t.unlocked && t.blockType === 'grove' && t.elevation > 0);
    const { index, elevation } = bed;
    expect(store.breakOrLower(index)).toBe(true);
    expect(store.resources.stone).toBe(initial + 12);
    expect(store.breakOrLower(index)).toBe(true);
    expect(store.ecosystemRef.tiles[index].elevation).toBe(elevation - 1);
    expect(store.undoLastBuild()).toBe(true);
    expect(store.undoLastBuild()).toBe(true);
    expect(store.resources.stone).toBe(initial);
    expect(store.ecosystemRef.tiles[index].blockType).toBe('grove');
    expect(store.activeBuildTool).toBe('aqueduct');
    store.sowFounderOnTile(store.founderCatalog[0].seedKey, index);
    store.selectBuildTool('canal');
    expect(store.breakOrLower(index)).toBe(false);
    expect(store.ecosystemRef.getSpecimenSlot(index)?.flower).toBeTruthy();
  });
});
