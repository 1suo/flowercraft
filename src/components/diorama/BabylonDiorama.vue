<template>
  <div
    ref="containerRef"
    class="relative h-full w-full overflow-hidden touch-none cursor-grab active:cursor-grabbing"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
  >
    <canvas ref="canvasRef" class="block h-full w-full" />

    <!-- Subtle Editorial Hover Pill over Modular Tiles -->
    <div
      v-if="hoveredInfo"
      class="pointer-events-none fixed z-20 ed-surface rounded-full px-3 py-1 text-xs font-semibold"
      :style="{ left: `${hoverPos.x + 14}px`, top: `${hoverPos.y - 14}px` }"
    >
      <span class="font-bold" style="color: var(--ed-lapis)">{{ hoveredInfo.title }}</span>
      <span class="mx-1.5 opacity-40">·</span>
      <span style="color: var(--ed-text-muted)">{{ hoveredInfo.detail }}</span>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FLOWER_PREVIEW_MAX_BYTES, FLOWER_PREVIEW_QUALITIES, FLOWER_PREVIEW_SIZE } from '../../contracts/preview.js';
import { clamp01 } from '../../flower/determinism.js';
import { Flower } from '../../flower/flower.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { getBlockDef } from '../../world/blocks.js';

const store = useStore();
const uiStore = useUiStore();

const containerRef = ref(null);
const canvasRef = ref(null);
const hoveredInfo = ref(null);
const hoverPos = ref({ x: 0, y: 0 });

const TILE_SIZE = 1.32;
const TIER_HEIGHT = 0.84;
const BASE_FOUNDATION = 0.48;

let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let resizeObserver = null;
let animFrameId = 0;

let worldGroup = null;
let groundShadowPlane = null;
let ambientHemi = null;
let sunLight = null;
let fillLight = null;

let pickableMeshes = [];
let selectionFrameMesh = null;
let waterfallMeshes = [];
let foamParticles = null;
let foamMeta = [];
const flowerMeshByTile = new Map(); // tileIndex -> { mesh, bloomPoints, stateKey, locked }
let builtArchitectureSig = '';

let pointerDownPos = { x: 0, y: 0, time: 0 };
let simAccumulator = 0;
let lastFrameTime = performance.now();

function getThemePalette(isDark = false) {
  if (isDark) {
    // 02 // NEO-MESOPOTAMIAN LUXE (Obsidian & Brushed Gold)
    return {
      bg: 0x101318,
      stoneMain: 0x22262e,
      stoneCourse: 0x181b21,
      stoneCap: 0x2d323c,
      trimFrieze: 0xd8ad63,
      pillarStone: 0xdcc08a,
      soil: 0x2a2018,
      water: 0x3b9aa6,
      waterDeep: 0x226873,
      lockedPlate: 0x181c23,
      palmTrunk: 0x734c2d,
      palmLeaf: 0x3b7a44,
      selectRing: 0xe6b865,
      hemiSky: 0xffe8c2,
      hemiGround: 0x1a1e26,
      sunColor: 0xffe3b3,
    };
  }
  // 04 // SOLAR LITHIC (LIGHT — Warm Alabaster, Terracotta & Lapis)
  return {
    bg: 0xf5efe4,
    stoneMain: 0xe5d1b0,
    stoneCourse: 0xd4bc95,
    stoneCap: 0xf1e4cc,
    trimFrieze: 0xc57857,
    pillarStone: 0xf3e7d1,
    soil: 0x5c4430,
    water: 0x57b5be,
    waterDeep: 0x3d95a0,
    lockedPlate: 0xeae1d1,
    palmTrunk: 0x8c5e3b,
    palmLeaf: 0x458548,
    selectRing: 0x264b82,
    hemiSky: 0xfffcf5,
    hemiGround: 0xd8c3a3,
    sunColor: 0xfff5e4,
  };
}

/**
 * Creates a stylized Mesopotamian date-palm or oasis fern cluster for fertile Grove blocks.
 */
function createPalmCluster(pal, compact = false) {
  const group = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: pal.palmTrunk, roughness: 0.88 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: pal.palmLeaf,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });

  if (compact) {
    // Low corner oasis fern tuft alongside a planted procedural flower
    for (let f = 0; f < 5; f++) {
      const a = (f / 5) * Math.PI * 2;
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.24, 4), leafMat);
      blade.position.set(Math.cos(a) * 0.06, 0.10, Math.sin(a) * 0.06);
      blade.rotation.z = -Math.cos(a) * 0.55;
      blade.rotation.x = Math.sin(a) * 0.55;
      blade.castShadow = true;
      group.add(blade);
    }
    return group;
  }

  // Twin graceful date palms matching the reference illustration
  const trees = [
    { ox: -0.14, oz: -0.08, h: 0.82, leanX: -0.10, leanZ: -0.06 },
    { ox: 0.18, oz: 0.12, h: 0.62, leanX: 0.12, leanZ: 0.08 },
  ];

  for (const tr of trees) {
    const segs = 4;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const segH = tr.h / segs;
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038 * (1 - t0 * 0.3), 0.048 * (1 - t0 * 0.25), segH * 1.08, 7),
        trunkMat,
      );
      cyl.position.set(
        tr.ox + tr.leanX * t0 * t0,
        segH * (s + 0.5),
        tr.oz + tr.leanZ * t0 * t0,
      );
      cyl.castShadow = true;
      group.add(cyl);
    }

    const crownX = tr.ox + tr.leanX;
    const crownY = tr.h;
    const crownZ = tr.oz + tr.leanZ;
    const frondCount = 7;
    for (let f = 0; f < frondCount; f++) {
      const fa = (f / frondCount) * Math.PI * 2;
      const frondPivot = new THREE.Group();
      frondPivot.position.set(crownX, crownY, crownZ);
      frondPivot.rotation.y = fa;

      const frond = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.11), leafMat);
      frond.position.set(0.18, -0.03, 0);
      frond.rotation.z = -0.38;
      frond.castShadow = true;
      frondPivot.add(frond);
      group.add(frondPivot);
    }
  }

  return group;
}

/**
 * Rebuilds the modular 3D block world whenever tile architecture, locks, or theme changes.
 */
function disposeWorld() {
  if (!worldGroup) return;
  const resources = new Set();
  worldGroup.traverse(object => {
    if (object.geometry) resources.add(object.geometry);
    if (object.material) resources.add(object.material);
  });
  scene.remove(worldGroup);
  resources.forEach(resource => resource.dispose());
  worldGroup = null;
}

function rebuildModularArchitecture() {
  if (!scene) return;
  const eco = store.ecosystemRef;
  if (!eco) return;

  const isDark = uiStore.theme === 'dark';
  const pal = getThemePalette(isDark);

  renderer.setClearColor(pal.bg, 1);
  scene.background = new THREE.Color(pal.bg);
  if (ambientHemi) {
    ambientHemi.color.setHex(pal.hemiSky);
    ambientHemi.groundColor.setHex(pal.hemiGround);
  }
  if (sunLight) {
    sunLight.color.setHex(pal.sunColor);
  }

  disposeWorld();
  worldGroup = new THREE.Group();
  scene.add(worldGroup);

  pickableMeshes = [];
  waterfallMeshes = [];
  foamMeta = [];
  flowerMeshByTile.clear();

  const stoneMat = new THREE.MeshStandardMaterial({ color: pal.stoneMain, roughness: 0.82, metalness: 0.04 });
  const courseMat = new THREE.MeshStandardMaterial({ color: pal.stoneCourse, roughness: 0.86, metalness: 0.04 });
  const capMat = new THREE.MeshStandardMaterial({ color: pal.stoneCap, roughness: 0.75, metalness: 0.05 });
  const friezeMat = new THREE.MeshStandardMaterial({
    color: pal.trimFrieze,
    roughness: isDark ? 0.36 : 0.68,
    metalness: isDark ? 0.52 : 0.08,
  });
  const pillarMat = new THREE.MeshStandardMaterial({
    color: pal.pillarStone,
    roughness: 0.62,
    metalness: isDark ? 0.25 : 0.05,
  });
  const soilMat = new THREE.MeshStandardMaterial({ color: pal.soil, roughness: 0.96 });
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: pal.water,
    roughness: 0.18,
    metalness: 0.05,
    transparent: true,
    opacity: 0.84,
  });
  const dryChannelMat = new THREE.MeshStandardMaterial({ color: pal.stoneCourse, roughness: 0.9 });
  const lockedMat = new THREE.MeshStandardMaterial({
    color: pal.lockedPlate,
    roughness: 0.92,
    transparent: true,
    opacity: isDark ? 0.38 : 0.55,
  });
  const shrineGlowMat = new THREE.MeshBasicMaterial({ color: 0xffcf78 });

  const size = eco.size;
  const halfOffset = ((size - 1) * TILE_SIZE) * 0.5;

  for (const tile of eco.tiles) {
    const wx = tile.x * TILE_SIZE - halfOffset;
    const wz = tile.z * TILE_SIZE - halfOffset;
    const topY = BASE_FOUNDATION + tile.elevation * TIER_HEIGHT;

    const tileGroup = new THREE.Group();
    tileGroup.position.set(wx, 0, wz);
    worldGroup.add(tileGroup);

    // Locked Outer Expansion Parcel
    if (!tile.unlocked) {
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(TILE_SIZE * 0.92, 0.12, TILE_SIZE * 0.92),
        lockedMat,
      );
      plate.position.y = 0.06;
      plate.receiveShadow = true;
      plate.userData = { tileIndex: tile.index };
      tileGroup.add(plate);
      pickableMeshes.push(plate);
      continue;
    }

    // 1. Solid Carved Alabaster / Obsidian Foundation Column
    const bodyH = topY - 0.08;
    const foundation = new THREE.Mesh(
      new THREE.BoxGeometry(TILE_SIZE * 0.985, bodyH, TILE_SIZE * 0.985),
      stoneMat,
    );
    foundation.position.y = bodyH * 0.5;
    foundation.castShadow = true;
    foundation.receiveShadow = true;
    foundation.userData = { tileIndex: tile.index };
    tileGroup.add(foundation);
    pickableMeshes.push(foundation);

    // Horizontal ashlar stone seam courses on taller tiers
    for (let hBand = TIER_HEIGHT; hBand < bodyH - 0.15; hBand += TIER_HEIGHT) {
      const band = new THREE.Mesh(
        new THREE.BoxGeometry(TILE_SIZE * 0.995, 0.05, TILE_SIZE * 0.995),
        courseMat,
      );
      band.position.y = hBand;
      tileGroup.add(band);
    }

    // Terracotta / Brushed-Gold Frieze Cornice Band + Chamfered Stone Cap
    const friezeBand = new THREE.Mesh(
      new THREE.BoxGeometry(TILE_SIZE, 0.075, TILE_SIZE),
      friezeMat,
    );
    friezeBand.position.y = topY - 0.06;
    friezeBand.castShadow = true;
    friezeBand.receiveShadow = true;
    friezeBand.userData = { tileIndex: tile.index };
    tileGroup.add(friezeBand);
    pickableMeshes.push(friezeBand);

    const capDeck = new THREE.Mesh(
      new THREE.BoxGeometry(TILE_SIZE * 0.96, 0.05, TILE_SIZE * 0.96),
      capMat,
    );
    capDeck.position.y = topY - 0.01;
    capDeck.receiveShadow = true;
    capDeck.userData = { tileIndex: tile.index };
    tileGroup.add(capDeck);
    pickableMeshes.push(capDeck);

    const rotY = (2 - tile.facing) * (Math.PI / 2);

    // 2. Superstructure by Modular Block Type
    if (tile.blockType === 'pillar') {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.10, 0.46), friezeMat);
      plinth.position.y = topY + 0.05;
      plinth.castShadow = true;
      plinth.userData = { tileIndex: tile.index };
      tileGroup.add(plinth);

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.165, 0.92, 12), pillarMat);
      shaft.position.y = topY + 0.55;
      shaft.castShadow = true;
      shaft.userData = { tileIndex: tile.index };
      tileGroup.add(shaft);
      pickableMeshes.push(shaft);

      const capital = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.42), friezeMat);
      capital.position.y = topY + 1.05;
      capital.castShadow = true;
      tileGroup.add(capital);
    } else if (tile.blockType === 'pavilion') {
      // Four-column Royal Colonnade Pavilion (exact centerpiece from mockup!)
      const offsets = [-0.40, 0.40];
      for (const ox of offsets) {
        for (const oz of offsets) {
          const colBase = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.09, 10), friezeMat);
          colBase.position.set(ox, topY + 0.045, oz);
          tileGroup.add(colBase);

          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.115, 0.86, 10), pillarMat);
          col.position.set(ox, topY + 0.50, oz);
          col.castShadow = true;
          col.userData = { tileIndex: tile.index };
          tileGroup.add(col);
          pickableMeshes.push(col);
        }
      }

      const roofLower = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.11, 1.12), friezeMat);
      roofLower.position.y = topY + 0.98;
      roofLower.castShadow = true;
      roofLower.receiveShadow = true;
      roofLower.userData = { tileIndex: tile.index };
      tileGroup.add(roofLower);
      pickableMeshes.push(roofLower);

      const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.08, 1.02), capMat);
      roofCap.position.y = topY + 1.07;
      roofCap.castShadow = true;
      roofCap.receiveShadow = true;
      tileGroup.add(roofCap);
    } else if (tile.blockType === 'shrine') {
      // Summit Temple Spring Shrine (exact top-left temple from mockup!)
      const templeGroup = new THREE.Group();
      templeGroup.position.y = topY;
      templeGroup.rotation.y = rotY;
      tileGroup.add(templeGroup);

      const core = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.82, 0.76), stoneMat);
      core.position.y = 0.41;
      core.castShadow = true;
      core.userData = { tileIndex: tile.index };
      templeGroup.add(core);
      pickableMeshes.push(core);

      // Warm glowing doorway portal
      const portal = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.56, 0.80), shrineGlowMat);
      portal.position.y = 0.30;
      templeGroup.add(portal);

      for (const ox of [-0.44, 0.44]) {
        for (const oz of [-0.44, 0, 0.44]) {
          const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.88, 0.12), pillarMat);
          p.position.set(ox, 0.44, oz);
          p.castShadow = true;
          templeGroup.add(p);
        }
      }

      const entablature = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.16, 1.16), friezeMat);
      entablature.position.y = 0.95;
      entablature.castShadow = true;
      entablature.receiveShadow = true;
      templeGroup.add(entablature);

      const crown = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.10, 1.04), capMat);
      crown.position.y = 1.08;
      crown.castShadow = true;
      templeGroup.add(crown);

      // Spring water spout emerging from front base
      const spout = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.32), waterMat);
      spout.position.set(0, 0.04, 0.50);
      templeGroup.add(spout);
    } else if (tile.blockType === 'aqueduct' || tile.blockType === 'sluice') {
      // Carved stone water trough + dynamic N/E/S/W branches
      const hasWater = tile.waterFlow > 0.05;
      const centerPool = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.10, 0.56),
        hasWater ? waterMat : dryChannelMat,
      );
      centerPool.position.y = topY + 0.04;
      tileGroup.add(centerPool);

      const armDirs = [
        { idx: 0, ox: 0, oz: -0.40, sx: 0.50, sz: 0.54 },
        { idx: 1, ox: 0.40, oz: 0, sx: 0.54, sz: 0.50 },
        { idx: 2, ox: 0, oz: 0.40, sx: 0.50, sz: 0.54 },
        { idx: 3, ox: -0.40, oz: 0, sx: 0.54, sz: 0.50 },
      ];
      for (const arm of armDirs) {
        if (tile.waterConnections[arm.idx]) {
          const stream = new THREE.Mesh(
            new THREE.BoxGeometry(arm.sx, 0.10, arm.sz),
            hasWater ? waterMat : dryChannelMat,
          );
          stream.position.set(arm.ox, topY + 0.04, arm.oz);
          tileGroup.add(stream);
        } else {
          // Raised parapet curb wall sealing closed sides
          const wall = new THREE.Mesh(
            new THREE.BoxGeometry(
              arm.oz === 0 ? 0.12 : 0.76,
              0.18,
              arm.ox === 0 ? 0.12 : 0.76,
            ),
            friezeMat,
          );
          wall.position.set(arm.ox * 0.82, topY + 0.09, arm.oz * 0.82);
          wall.castShadow = true;
          tileGroup.add(wall);
        }
      }

      // Vertical Waterfall Cascade if dropping to a lower neighbor!
      if (hasWater && tile.waterfallDrop > 0) {
        const dropTiers = tile.waterfallDrop;
        const fallH = dropTiers * TIER_HEIGHT + 0.08;
        const sluiceGroup = new THREE.Group();
        sluiceGroup.position.y = topY;
        sluiceGroup.rotation.y = rotY;
        tileGroup.add(sluiceGroup);

        // Twin stone sluice cheeks framing the waterfall
        for (const side of [-0.30, 0.30]) {
          const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 0.24), friezeMat);
          cheek.position.set(side, 0.10, 0.58);
          cheek.castShadow = true;
          sluiceGroup.add(cheek);
        }

        const curtainMat = new THREE.MeshPhysicalMaterial({
          color: pal.water,
          roughness: 0.12,
          transparent: true,
          opacity: 0.86,
        });
        const curtain = new THREE.Mesh(new THREE.BoxGeometry(0.46, fallH, 0.10), curtainMat);
        curtain.position.set(0, -fallH * 0.5 + 0.06, 0.68);
        sluiceGroup.add(curtain);
        waterfallMeshes.push(curtain);

        // Seed splash foam particles along this waterfall
        for (let p = 0; p < 8; p++) {
          foamMeta.push({
            wx,
            wz,
            topY,
            fallH,
            facing: tile.facing,
            t: (p / 8) % 1,
            jitter: ((p % 5) - 2) * 0.08,
            speed: 0.65 + (p % 3) * 0.14,
          });
        }
      }
    } else if (tile.blockType === 'canal') {
      const hasWater = tile.waterFlow > 0.05;
      const pool = new THREE.Mesh(
        new THREE.BoxGeometry(TILE_SIZE * 0.88, 0.12, TILE_SIZE * 0.88),
        hasWater ? waterMat : dryChannelMat,
      );
      pool.position.y = topY + 0.03;
      pool.userData = { tileIndex: tile.index };
      tileGroup.add(pool);

      // Low parapet rims on edges that don't connect to another canal
      const rimOffsets = [
        { dir: 0, x: 0, z: -0.58, sx: TILE_SIZE, sz: 0.14 },
        { dir: 1, x: 0.58, z: 0, sx: 0.14, sz: TILE_SIZE },
        { dir: 2, x: 0, z: 0.58, sx: TILE_SIZE, sz: 0.14 },
        { dir: 3, x: -0.58, z: 0, sx: 0.14, sz: TILE_SIZE },
      ];
      for (const r of rimOffsets) {
        if (!tile.waterConnections[r.dir]) {
          const rim = new THREE.Mesh(new THREE.BoxGeometry(r.sx, 0.18, r.sz), friezeMat);
          rim.position.set(r.x, topY + 0.08, r.z);
          rim.castShadow = true;
          tileGroup.add(rim);
        }
      }
    } else if (tile.blockType === 'stair') {
      const stairGroup = new THREE.Group();
      stairGroup.position.y = topY;
      stairGroup.rotation.y = rotY;
      tileGroup.add(stairGroup);

      const steps = 6;
      for (let s = 0; s < steps; s++) {
        const frac = (s + 1) / steps;
        const stepMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.76, 0.14, 0.22),
          s % 2 === 0 ? capMat : stoneMat,
        );
        stepMesh.position.set(0, -frac * TIER_HEIGHT + 0.08, 0.22 + frac * 0.72);
        stepMesh.castShadow = true;
        stepMesh.receiveShadow = true;
        stepMesh.userData = { tileIndex: tile.index };
        stairGroup.add(stepMesh);
        pickableMeshes.push(stepMesh);
      }

      // Twin sloped balustrades matching the screenshot staircase!
      for (const side of [-0.44, 0.44]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.20, 1.05), friezeMat);
        rail.position.set(side, -TIER_HEIGHT * 0.42 + 0.12, 0.56);
        rail.rotation.x = 0.64;
        rail.castShadow = true;
        stairGroup.add(rail);
      }
    } else if (tile.blockType === 'grove') {
      // Recessed fertile garden soil bed framed by alabaster curbing
      const soil = new THREE.Mesh(new THREE.BoxGeometry(TILE_SIZE * 0.80, 0.07, TILE_SIZE * 0.80), soilMat);
      soil.position.y = topY + 0.025;
      soil.receiveShadow = true;
      soil.userData = { tileIndex: tile.index };
      tileGroup.add(soil);
      pickableMeshes.push(soil);

      const slot = eco.getSpecimenSlot(tile.index);
      if (slot?.flower) {
        // Mount live equilibrium-settled 3D procedural hypergraph Flower!
        const flwGeo = new THREE.BufferGeometry();
        const flwMat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.58,
          metalness: 0.04,
          side: THREE.DoubleSide,
          flatShading: true,
        });
        const flwMesh = new THREE.Mesh(flwGeo, flwMat);
        flwMesh.position.y = topY + 0.06;
        flwMesh.scale.setScalar(0.78);
        flwMesh.castShadow = true;
        flwMesh.receiveShadow = true;
        flwMesh.userData = { tileIndex: tile.index };
        tileGroup.add(flwMesh);
        pickableMeshes.push(flwMesh);

        const bloomGeo = new THREE.BufferGeometry();
        const bloomMat = new THREE.PointsMaterial({
          size: 8,
          sizeAttenuation: false,
          vertexColors: true,
          transparent: true,
          opacity: 0.92,
        });
        const bloomPts = new THREE.Points(bloomGeo, bloomMat);
        bloomPts.position.y = topY + 0.06;
        bloomPts.scale.setScalar(0.78);
        tileGroup.add(bloomPts);

        // Subtle corner oasis fern tuft
        const tuft = createPalmCluster(pal, true);
        tuft.position.set(-0.36, topY + 0.05, -0.36);
        tileGroup.add(tuft);

        flowerMeshByTile.set(tile.index, {
          mesh: flwMesh,
          bloomPoints: bloomPts,
          stateKey: '',
          locked: false,
        });
      } else {
        // Unplanted oasis grove renders signature Mesopotamian date palms!
        const palms = createPalmCluster(pal, false);
        palms.position.y = topY + 0.05;
        tileGroup.add(palms);
      }
    }
  }

  // Waterfall splash foam particle layer
  if (foamMeta.length > 0) {
    const fPos = new Float32Array(foamMeta.length * 3);
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    foamParticles = new THREE.Points(
      fGeo,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 5.5,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.85,
      }),
    );
    worldGroup.add(foamParticles);
  } else {
    foamParticles = null;
  }

  // Crisp Selection Outline Frame
  selectionFrameMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.84, 0.92, 4),
    new THREE.MeshBasicMaterial({
      color: pal.selectRing,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    }),
  );
  selectionFrameMesh.rotation.x = -Math.PI / 2;
  selectionFrameMesh.rotation.z = Math.PI / 4;
  worldGroup.add(selectionFrameMesh);
  if (store.pendingPlantNodeId) {
    for (const tile of eco.tiles.filter(t => eco.canPlant(t.index))) {
      const marker = selectionFrameMesh.clone();
      marker.position.set(tile.x * TILE_SIZE - halfOffset,
        BASE_FOUNDATION + tile.elevation * TIER_HEIGHT + 0.12, tile.z * TILE_SIZE - halfOffset);
      worldGroup.add(marker);
    }
  }
}

const architectureSignature = computed(() => {
  void store.simRevision;
  const eco = store.ecosystemRef;
  if (!eco) return '';
  const tileSig = eco.tiles
    .map((t) => {
      const hasFlw = eco.getSpecimenSlot(t.index)?.flower ? 1 : 0;
      return `${t.blockType}:${t.elevation}:${t.facing}:${t.unlocked ? 1 : 0}:${t.waterFlow > 0 ? 1 : 0}:${hasFlw}`;
    })
    .join('|');
  return `${Boolean(store.pendingPlantNodeId)}::${uiStore.theme}::${eco.seed}::${tileSig}`;
});

/**
 * Updates procedural flower vertex buffers ONLY during their 420ms growth unfold,
 * then locks them 100% still at static equilibrium (zero jitter!).
 */
function syncFlowerGeometries(nowMs) {
  const eco = store.ecosystemRef;
  if (!eco) return;

  const sig = architectureSignature.value;
  if (sig !== builtArchitectureSig) {
    builtArchitectureSig = sig;
    rebuildModularArchitecture();
  }

  // Position selection frame on active tile
  if (selectionFrameMesh) {
    const selTile = eco.tiles[store.selectedTileIndex];
    if (selTile) {
      const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
      const wx = selTile.x * TILE_SIZE - halfOffset;
      const wz = selTile.z * TILE_SIZE - halfOffset;
      const topY = selTile.unlocked
        ? BASE_FOUNDATION + selTile.elevation * TIER_HEIGHT + 0.12
        : 0.14;
      selectionFrameMesh.position.set(wx, topY, wz);
      selectionFrameMesh.visible = !store.pendingPlantNodeId;
    } else {
      selectionFrameMesh.visible = false;
    }
  }

  for (const [tileIndex, handle] of flowerMeshByTile.entries()) {
    const slot = eco.getSpecimenSlot(tileIndex);
    if (!slot?.flower) continue;

    const stateKey = `${slot.flower.id}:${slot.flower.age}:${slot.flower.hypergraph.topologyRevision}`;
    const elapsed = slot.flower.lastGrowAt > 0 ? nowMs - slot.flower.lastGrowAt : 1000;
    const lerp = clamp01(elapsed / 420);

    if (handle.stateKey === stateKey && handle.locked) continue;

    const buffers = slot.flower.toRenderBuffers(lerp);
    const geo = handle.mesh.geometry;
    const posAttr = geo.getAttribute('position');
    if (!posAttr || posAttr.array.length !== buffers.positions.length) {
      geo.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3));
    } else {
      posAttr.array.set(buffers.positions);
      posAttr.needsUpdate = true;
      const colAttr = geo.getAttribute('color');
      colAttr.array.set(buffers.colors);
      colAttr.needsUpdate = true;
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    if (buffers.bloomAnchors.length > 0) {
      const n = buffers.bloomAnchors.length;
      const bPos = new Float32Array(n * 3);
      const bCol = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = buffers.bloomAnchors[i];
        bPos[i * 3] = a.x;
        bPos[i * 3 + 1] = a.y + 0.04;
        bPos[i * 3 + 2] = a.z;
        bCol[i * 3] = Math.min(1, a.r * 1.25 + 0.15);
        bCol[i * 3 + 1] = Math.min(1, a.g * 1.25 + 0.12);
        bCol[i * 3 + 2] = Math.min(1, a.b * 1.25 + 0.15);
      }
      handle.bloomPoints.geometry.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
      handle.bloomPoints.geometry.setAttribute('color', new THREE.BufferAttribute(bCol, 3));
      handle.bloomPoints.visible = true;
    } else {
      handle.bloomPoints.visible = false;
    }

    handle.stateKey = stateKey;
    handle.locked = lerp >= 1.0;
  }
}

function animateWaterfallFoam(dt) {
  if (!foamParticles || !foamMeta.length) return;
  const posAttr = foamParticles.geometry.getAttribute('position');
  const arr = posAttr.array;

  for (let i = 0; i < foamMeta.length; i++) {
    const m = foamMeta[i];
    m.t = (m.t + dt * m.speed) % 1;
    let dx = 0;
    let dz = 0;
    const out = 0.70 + m.t * 0.06;
    if (m.facing === 0) { dx = m.jitter; dz = -out; }
    else if (m.facing === 1) { dx = out; dz = m.jitter; }
    else if (m.facing === 2) { dx = m.jitter; dz = out; }
    else { dx = -out; dz = m.jitter; }

    arr[i * 3] = m.wx + dx;
    arr[i * 3 + 1] = m.topY - m.t * m.fallH + 0.05;
    arr[i * 3 + 2] = m.wz + dz;
  }
  posAttr.needsUpdate = true;
}

function raycastTile(clientX, clientY) {
  if (!containerRef.value || !camera) return null;
  const rect = containerRef.value.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(pickableMeshes, false);
  if (hits.length > 0) {
    const idx = hits[0].object?.userData?.tileIndex;
    if (Number.isInteger(idx)) return idx;
  }
  return null;
}

function onPointerDown(event) {
  pointerDownPos = { x: event.clientX, y: event.clientY, time: performance.now() };
}

function onPointerMove(event) {
  if (event.pointerType === 'touch') return;
  const idx = raycastTile(event.clientX, event.clientY);
  if (idx === null) {
    hoveredInfo.value = null;
    return;
  }
  const tile = store.ecosystemRef.tiles[idx];
  const slot = store.ecosystemRef.getSpecimenSlot(idx);
  hoverPos.value = { x: event.clientX, y: event.clientY };

  if (!tile.unlocked) {
    hoveredInfo.value = {
      title: `Locked Parcel (${tile.x + 1},${tile.z + 1})`,
      detail: 'Click to inspect unlock cost',
    };
    return;
  }

  const def = getBlockDef(tile.blockType);
  hoveredInfo.value = {
    title: slot?.flower ? slot.flower.name : def.name,
    detail: `Tier ${tile.elevation + 1} · ${Math.round(tile.irrigation * 100)}% Water`,
  };
}

function onPointerUp(event) {
  const dx = event.clientX - pointerDownPos.x;
  const dy = event.clientY - pointerDownPos.y;
  const elapsed = performance.now() - pointerDownPos.time;
  if (Math.hypot(dx, dy) > 7 || elapsed > 450) return;

  const idx = raycastTile(event.clientX, event.clientY);
  if (idx !== null) {
    store.handleTileClick(idx);
  }
}

/**
 * Captures a verified 256x256 <= 32 KiB WebP portrait of any lineage for TON DNA Store v5 minting.
 */
async function captureLineagePortraitBlob(lineageRecord) {
  let flw = store.labFlowerRef;
  if (lineageRecord?.genotypeHex && lineageRecord.nodeId !== store.labActiveNodeId) {
    flw = new Flower({
      name: lineageRecord.name,
      genotype: lineageRecord.genotypeHex,
      context: lineageRecord.context || store.ecosystemRef.aqueductContext,
      generation: lineageRecord.generation || 0,
      ledgeRadius: 0.5,
    });
    flw.grow(16, { terraceLight: 0.9, terraceMoisture: 0.9, physicsStepsPerGrow: 8 });
  }
  if (!flw) throw new Error('Select a valid specimen before minting.');

  const size = FLOWER_PREVIEW_SIZE;
  const offRenderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  offRenderer.setSize(size, size, false);
  offRenderer.setClearColor(0xf5efe4, 1);

  const offScene = new THREE.Scene();
  offScene.add(new THREE.AmbientLight(0xfffaf0, 1.35));
  const key = new THREE.DirectionalLight(0xfff0d4, 1.6);
  key.position.set(3, 6, 4);
  offScene.add(key);

  const buffers = flw.toRenderBuffers(1.0);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.55,
    side: THREE.DoubleSide,
    flatShading: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  offScene.add(mesh);

  const sphere = geo.boundingSphere;
  const radius = Math.max(0.35, sphere?.radius || 0.6);
  const center = sphere?.center || new THREE.Vector3(0, 0.5, 0);

  const offCam = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
  const dist = radius * 3.1;
  offCam.position.set(center.x + dist * 0.72, center.y + dist * 0.48, center.z + dist * 0.72);
  offCam.lookAt(center);

  offRenderer.render(offScene, offCam);

  let blob = null;
  for (const quality of FLOWER_PREVIEW_QUALITIES) {
    blob = await new Promise((resolve) => offRenderer.domElement.toBlob(resolve, 'image/webp', quality));
    if (blob && blob.size <= FLOWER_PREVIEW_MAX_BYTES) break;
  }

  geo.dispose();
  mat.dispose();
  offRenderer.dispose();

  if (!blob || blob.size > FLOWER_PREVIEW_MAX_BYTES) {
    throw new Error(`Could not encode WebP portrait for ${lineageRecord?.name || 'specimen'}.`);
  }
  return blob;
}

defineExpose({
  captureLineagePortraitBlob,
});

function updateOrthographicFrustum() {
  if (!containerRef.value || !renderer || !camera) return;
  const w = Math.max(64, containerRef.value.clientWidth);
  const h = Math.max(64, containerRef.value.clientHeight);
  renderer.setSize(w, h, false);

  const aspect = w / h;
  const coreWidth = TILE_SIZE * 5 * Math.SQRT2;
  const frustumHalfHeight = Math.max(5.4, coreWidth * 0.52 / aspect);
  camera.left = -frustumHalfHeight * aspect;
  camera.right = frustumHalfHeight * aspect;
  camera.top = frustumHalfHeight;
  camera.bottom = -frustumHalfHeight;
  camera.updateProjectionMatrix();
}

onMounted(() => {
  const container = containerRef.value;
  const canvas = canvasRef.value;
  if (!container || !canvas) return;

  const pal = getThemePalette(uiStore.theme === 'dark');

  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.setClearColor(pal.bg, 1);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(pal.bg);

  // True 45° Isometric Orthographic Camera matching the Solar Lithic & Luxe mockups!
  camera = new THREE.OrthographicCamera(-6, 6, 6, -6, -30, 60);
  camera.position.set(13.5, 11.6, 13.5);
  camera.zoom = 1.0;

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.25, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minZoom = 0.45;
  controls.maxZoom = 2.4;
  controls.minPolarAngle = 0.38;
  controls.maxPolarAngle = Math.PI * 0.44;
  controls.update();

  // Sunlit Editorial Mesopotamian Lighting with Soft Architectural Shadows
  ambientHemi = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, 1.15);
  scene.add(ambientHemi);

  sunLight = new THREE.DirectionalLight(pal.sunColor, 1.85);
  sunLight.position.set(9, 16, 7);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 1024;
  sunLight.shadow.mapSize.height = 1024;
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 38;
  const d = 8.5;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0008;
  scene.add(sunLight);

  fillLight = new THREE.DirectionalLight(0xd9eef7, 0.45);
  fillLight.position.set(-8, 7, -6);
  scene.add(fillLight);

  groundShadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 26),
    new THREE.ShadowMaterial({ opacity: 0.11 }),
  );
  groundShadowPlane.rotation.x = -Math.PI / 2;
  groundShadowPlane.position.y = 0.0;
  groundShadowPlane.receiveShadow = true;
  scene.add(groundShadowPlane);

  updateOrthographicFrustum();
  syncFlowerGeometries(performance.now());

  resizeObserver = new ResizeObserver(() => updateOrthographicFrustum());
  resizeObserver.observe(container);

  lastFrameTime = performance.now();
  const loop = (now) => {
    animFrameId = requestAnimationFrame(loop);
    const dt = Math.min(0.08, (now - lastFrameTime) / 1000);
    lastFrameTime = now;

    if (store.simSpeed > 0 && store.authStatus === 'ready') {
      const interval = store.simSpeed >= 3 ? 1.0 : 2.4;
      simAccumulator += dt;
      if (simAccumulator >= interval) {
        simAccumulator = 0;
        store.stepSeason(1);
      }
    }

    if (uiStore.activeScreen === 'garden') {
      controls.update();
      animateWaterfallFoam(dt);
      syncFlowerGeometries(now);
      renderer.render(scene, camera);
    }
  };
  animFrameId = requestAnimationFrame(loop);
});

onBeforeUnmount(() => {
  if (animFrameId) cancelAnimationFrame(animFrameId);
  if (resizeObserver) resizeObserver.disconnect();
  if (controls) controls.dispose();
  disposeWorld();
  if (renderer) renderer.dispose();
});
</script>
