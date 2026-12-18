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

import { terraceMesh, TILE_SIZE, TIER_HEIGHT, BASE_FOUNDATION } from './terraceMesh.js';

import { terraceMaterial } from './terraceMaterial.js';

const seasonTime = { value: 0 };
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
let foamParticles = null;
let foamMeta = [];
const flowerMeshByTile = new Map(); // tileIndex -> { mesh, bloomPoints, stateKey, locked }
let builtArchitectureSig = '';
let targetGroup;
let builtTargetSig = '';

let pointerDownPos = { x: 0, y: 0, time: 0 };
let simAccumulator = 0;
let lastFrameTime = performance.now();

function getThemePalette(isDark = false) {
  if (isDark) {
    // 02 // NEO-MESOPOTAMIAN LUXE (Obsidian & Brushed Gold)
    return {
      bg: 0x171b22,
      stoneMain: 0x444854,
      stoneCourse: 0x32353e,
      stoneCap: 0x65626a,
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
    water: 0x49b8b8,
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
  const eco = store.layoutPreview || store.ecosystemRef;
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
  foamMeta = [];
  flowerMeshByTile.clear();

  const surface = terraceMaterial(seasonTime, eco.seed);
  const lockedMat = new THREE.MeshBasicMaterial({ color: pal.lockedPlate, transparent: true,
    opacity: store.activeBuildTool === 'expand' || store.cjmState.activeChapter?.step === 5 || !store.cjmState.activeChapter ? 0.6 : 0, depthWrite: false });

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
      if (!lockedMat.opacity) continue;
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

    const falls = [];
    const mesh = terraceMesh(eco, tile, pal, Boolean(eco.getSpecimenSlot(tile.index)?.flower), surface, falls);
    tileGroup.add(mesh);
    pickableMeshes.push(mesh);
    for (const { dir, y, drop } of falls) {
      for (let p = 0; p < 12; p++) {
        foamMeta.push({ wx, wz, topY: y, fallH: drop, facing: dir,
          t: p / 12, jitter: ((p * 7) % 12 - 5.5) * 0.048, speed: 0.84 + p * 0.04 });
      }
    }

    if (tile.blockType === 'grove') {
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
        flwMesh.scale.setScalar(0.68);
        flwMesh.castShadow = true;
        flwMesh.receiveShadow = true;
        flwMesh.userData = { tileIndex: tile.index };
        tileGroup.add(flwMesh);
        pickableMeshes.push(flwMesh);

        const bloomGeo = new THREE.BufferGeometry();
        const bloomMat = new THREE.PointsMaterial({
          size: 2,
          sizeAttenuation: false,
          vertexColors: true,
          transparent: true,
          opacity: 0.92,
        });
        const bloomPts = new THREE.Points(bloomGeo, bloomMat);
        bloomPts.position.y = topY + 0.06;
        bloomPts.scale.setScalar(0.68);
        tileGroup.add(bloomPts);

        flowerMeshByTile.set(tile.index, {
          mesh: flwMesh,
          bloomPoints: bloomPts,
          stateKey: '',
          locked: false,
        });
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
        size: 1.8,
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
  targetGroup = new THREE.Group();
  worldGroup.add(targetGroup);
  builtTargetSig = '';
}

function updateTargets(eco) {
  const sig = store.pendingPlantNodeId ? 'plant' : store.activeBuildTool || 'idle';
  if (sig === builtTargetSig) return;
  builtTargetSig = sig;
  targetGroup.clear();
  const halfOffset = ((eco.size - 1) * TILE_SIZE) * .5;
  if (store.pendingPlantNodeId || (store.activeBuildTool && store.activeBuildTool !== 'expand')) {
    const targets = eco.tiles.filter(t => store.pendingPlantNodeId
      ? eco.canPlant(t.index) : t.unlocked && t.blockType === 'plaza');
    for (const tile of targets) {
      const marker = selectionFrameMesh.clone();
      marker.position.set(tile.x * TILE_SIZE - halfOffset,
        BASE_FOUNDATION + tile.elevation * TIER_HEIGHT + 0.12, tile.z * TILE_SIZE - halfOffset);
      marker.visible = true;
      targetGroup.add(marker);
    }
  }
}

const architectureSignature = computed(() => {
  void store.simRevision;
  const eco = store.layoutPreview || store.ecosystemRef;
  if (!eco) return '';
  const tileSig = eco.tiles
    .map((t) => {
      const hasFlw = eco.getSpecimenSlot(t.index)?.flower ? 1 : 0;
      return `${t.blockType}:${t.elevation}:${t.facing}:${t.unlocked ? 1 : 0}:${t.waterFlow > 0 ? 1 : 0}:${hasFlw}`;
    })
    .join('|');
  const showOuter = store.activeBuildTool === 'expand' || store.cjmState.activeChapter?.step === 5 || !store.cjmState.activeChapter;
  return `${showOuter}::${uiStore.theme}::${eco.seed}::${tileSig}`;
});

/**
 * Updates procedural flower vertex buffers ONLY during their 420ms growth unfold,
 * then locks them 100% still at static equilibrium (zero jitter!).
 */
function syncFlowerGeometries(nowMs) {
  const eco = store.layoutPreview || store.ecosystemRef;
  if (!eco) return;

  const sig = architectureSignature.value;
  if (sig !== builtArchitectureSig) {
    builtArchitectureSig = sig;
    rebuildModularArchitecture();
  }

  updateTargets(eco);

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
      selectionFrameMesh.visible = store.inspectorOpen && !store.layoutPreview;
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
    const out = 0.625 + m.t * 0.235;
    if (m.facing === 0) { dx = m.jitter; dz = -out; }
    else if (m.facing === 1) { dx = out; dz = m.jitter; }
    else if (m.facing === 2) { dx = m.jitter; dz = out; }
    else { dx = -out; dz = m.jitter; }

    arr[i * 3] = m.wx + dx;
    arr[i * 3 + 1] = m.topY - m.t * m.t * m.fallH + 0.01;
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
  if (store.layoutPreview || event.pointerType === 'touch') return;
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
  if (store.layoutPreview) return;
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
  const frustumHalfHeight = Math.max(5.3, coreWidth * 0.515 / aspect);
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
  camera.position.set(13.5, 13.4, 13.5);
  camera.zoom = 1.0;

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 2.27, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minZoom = 0.45;
  controls.maxZoom = 2.4;
  controls.minPolarAngle = 0.38;
  controls.maxPolarAngle = Math.PI * 0.44;
  controls.update();

  // Sunlit Editorial Mesopotamian Lighting with Soft Architectural Shadows
  ambientHemi = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, 1.35);
  scene.add(ambientHemi);

  sunLight = new THREE.DirectionalLight(pal.sunColor, 2.45);
  sunLight.position.set(-5, 12, 9);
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
    new THREE.ShadowMaterial({ opacity: 0.20 }),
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

    if (!store.layoutPreview && store.simSpeed > 0 && store.authStatus === 'ready') {
      const interval = store.simSpeed >= 3 ? 1.0 : 2.4;
      simAccumulator += dt;
      if (simAccumulator >= interval) {
        simAccumulator = 0;
        store.stepSeason(1);
      }
    }

    if (uiStore.activeScreen === 'garden') {
      controls.update();
      seasonTime.value += dt;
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
