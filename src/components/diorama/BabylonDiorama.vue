<template>
  <div
    ref="containerRef"
    class="relative h-full w-full overflow-hidden touch-none cursor-grab active:cursor-grabbing"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
  >
    <canvas ref="canvasRef" class="block h-full w-full" />

    <!-- Subtle Hover Pill over Modular Tiles -->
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
import { GARDEN_FLOWER_SCALE } from '../../world/modularEcosystem.js';
import { terraceMaterial } from './terraceMaterial.js';
import { BASE_FOUNDATION, terraceMesh, TIER_HEIGHT, TILE_SIZE } from './terraceMesh.js';

const store = useStore();
const uiStore = useUiStore();

const containerRef = ref(null);
const canvasRef = ref(null);
const hoveredInfo = ref(null);
const hoverPos = ref({ x: 0, y: 0 });

const seasonTime = { value: 0 };
const sharedRaycaster = new THREE.Raycaster();
const sharedNdc = new THREE.Vector2();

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

let tilePickMeshes = [];
let clickPickMeshes = [];
let selectionFrameMesh = null;
const flowerMeshByTile = new Map();
let builtArchitectureSig = '';
let targetGroup = null;
let builtTargetSig = '';

let pointerDownPos = { x: 0, y: 0, time: 0 };
let isPointerDown = false;
let simAccumulator = 0;
let lastFrameTime = performance.now();

function getThemePalette(isDark = false) {
  if (isDark) {
    return {
      bg: 0x151920,
      stoneMain: 0x454a56,
      stoneCourse: 0x333741,
      stoneCap: 0x626069,
      trimFrieze: 0xd5a95e,
      pillarStone: 0xdcc28e,
      soil: 0x2a2018,
      water: 0x278394,
      lockedPlate: 0x1c212a,
      palmTrunk: 0x734c2d,
      palmLeaf: 0x3b7a44,
      selectRing: 0xe6b865,
      hemiSky: 0xffe8c2,
      hemiGround: 0x1a1e26,
      sunColor: 0xffe3b3,
    };
  }
  return {
    bg: 0xf5efe4,
    stoneMain: 0xe5d1b0,
    stoneCourse: 0xd2b990,
    stoneCap: 0xf2e6cf,
    trimFrieze: 0xc47353,
    pillarStone: 0xf4e9d4,
    soil: 0x58402c,
    water: 0x2d8d9c,
    lockedPlate: 0xeae1d1,
    palmTrunk: 0x8a5c3a,
    palmLeaf: 0x448347,
    selectRing: 0x264b82,
    hemiSky: 0xfffcf5,
    hemiGround: 0xd8c3a3,
    sunColor: 0xfff5e4,
  };
}

function disposeWorld() {
  if (!worldGroup) return;
  const resources = new Set();
  worldGroup.traverse((object) => {
    if (object.geometry) resources.add(object.geometry);
    if (object.material) resources.add(object.material);
  });
  scene.remove(worldGroup);
  resources.forEach((resource) => resource.dispose());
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

  tilePickMeshes = [];
  clickPickMeshes = [];
  flowerMeshByTile.clear();

  // Shared materials & helper geometries across all 49 parcels (minimal GPU state & memory churn)
  const surface = terraceMaterial(seasonTime, eco.seed);
  const showOuter = store.activeBuildTool === 'expand'
    || store.cjmState.activeChapter?.step === 5
    || !store.cjmState.activeChapter;
  const lockedMat = new THREE.MeshBasicMaterial({
    color: pal.lockedPlate,
    transparent: true,
    opacity: showOuter ? 0.58 : 0,
    depthWrite: false,
  });
  const sharedLockedGeo = showOuter
    ? new THREE.BoxGeometry(TILE_SIZE * 0.92, 0.10, TILE_SIZE * 0.92)
    : null;
  const sharedFlowerMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.04,
    side: THREE.DoubleSide,
    flatShading: true,
  });
  const sharedBloomMat = new THREE.PointsMaterial({
    size: 2,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
  });

  const size = eco.size;
  const halfOffset = ((size - 1) * TILE_SIZE) * 0.5;

  // Batch all unlocked parcel geometry into ONE merged courtMesh (1 main draw call + 1 shadow draw call!)
  // and all visible locked outer plates into ONE merged lockedMesh, with O(1) triangle -> tileIndex lookup.
  const courtChunks = [];
  let totalCourtVerts = 0;
  const lockedTiles = [];

  for (const tile of eco.tiles) {
    const wx = tile.x * TILE_SIZE - halfOffset;
    const wz = tile.z * TILE_SIZE - halfOffset;
    const topY = BASE_FOUNDATION + tile.elevation * TIER_HEIGHT;

    if (!tile.unlocked) {
      if (showOuter) lockedTiles.push({ tileIndex: tile.index, wx, wz });
      continue;
    }

    const slot = eco.getSpecimenSlot(tile.index);
    const hasFlower = Boolean(slot?.flower);
    const parcelMesh = terraceMesh(eco, tile, pal, hasFlower, surface);
    const geo = parcelMesh.geometry;
    const vCount = geo.attributes.position.count;
    courtChunks.push({ tileIndex: tile.index, wx, wz, geo, vCount });
    totalCourtVerts += vCount;

    if (tile.blockType === 'grove' && hasFlower) {
      const flwGeo = new THREE.BufferGeometry();
      const flwMesh = new THREE.Mesh(flwGeo, sharedFlowerMat);
      flwMesh.position.set(wx, topY + 0.045, wz);
      flwMesh.scale.setScalar(GARDEN_FLOWER_SCALE);
      flwMesh.castShadow = true;
      flwMesh.receiveShadow = true;
      flwMesh.userData = { tileIndex: tile.index };
      worldGroup.add(flwMesh);
      clickPickMeshes.push(flwMesh);

      const bloomGeo = new THREE.BufferGeometry();
      const bloomPts = new THREE.Points(bloomGeo, sharedBloomMat);
      bloomPts.position.set(wx, topY + 0.045, wz);
      bloomPts.scale.setScalar(GARDEN_FLOWER_SCALE);
      bloomPts.visible = false;
      worldGroup.add(bloomPts);

      flowerMeshByTile.set(tile.index, {
        mesh: flwMesh,
        bloomPoints: bloomPts,
        stateKey: '',
        locked: false,
      });
    }
  }

  if (totalCourtVerts > 0) {
    const mergedPos = new Float32Array(totalCourtVerts * 3);
    const mergedNrm = new Float32Array(totalCourtVerts * 3);
    const mergedCol = new Float32Array(totalCourtVerts * 3);
    const mergedSrf = new Float32Array(totalCourtVerts * 2);
    const tileByTriangle = new Uint8Array(totalCourtVerts / 3);

    let vOffset = 0;
    for (const chunk of courtChunks) {
      const pArr = chunk.geo.attributes.position.array;
      const nArr = chunk.geo.attributes.normal.array;
      const cArr = chunk.geo.attributes.color.array;
      const sArr = chunk.geo.attributes.surface.array;

      for (let i = 0; i < chunk.vCount; i++) {
        const p3 = (vOffset + i) * 3;
        const src3 = i * 3;
        mergedPos[p3] = pArr[src3] + chunk.wx;
        mergedPos[p3 + 1] = pArr[src3 + 1];
        mergedPos[p3 + 2] = pArr[src3 + 2] + chunk.wz;
      }
      mergedNrm.set(nArr, vOffset * 3);
      mergedCol.set(cArr, vOffset * 3);
      mergedSrf.set(sArr, vOffset * 2);

      const triStart = vOffset / 3;
      const triCount = chunk.vCount / 3;
      tileByTriangle.fill(chunk.tileIndex, triStart, triStart + triCount);
      vOffset += chunk.vCount;
      chunk.geo.dispose();
    }

    const courtGeo = new THREE.BufferGeometry();
    courtGeo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
    courtGeo.setAttribute('normal', new THREE.BufferAttribute(mergedNrm, 3));
    courtGeo.setAttribute('color', new THREE.BufferAttribute(mergedCol, 3));
    courtGeo.setAttribute('surface', new THREE.BufferAttribute(mergedSrf, 2));
    courtGeo.computeBoundingSphere();

    const courtMesh = new THREE.Mesh(courtGeo, surface);
    courtMesh.castShadow = true;
    courtMesh.receiveShadow = true;
    courtMesh.userData = { tileByTriangle };
    worldGroup.add(courtMesh);
    tilePickMeshes.push(courtMesh);
    clickPickMeshes.push(courtMesh);
  }

  if (showOuter && sharedLockedGeo && lockedTiles.length > 0) {
    const nonIndexedBox = sharedLockedGeo.toNonIndexed();
    sharedLockedGeo.dispose();
    const boxPos = nonIndexedBox.attributes.position.array;
    const boxVerts = nonIndexedBox.attributes.position.count;
    const boxTris = boxVerts / 3;
    const totalLockedVerts = lockedTiles.length * boxVerts;
    const lPos = new Float32Array(totalLockedVerts * 3);
    const lTileByTri = new Uint8Array(lockedTiles.length * boxTris);

    for (let k = 0; k < lockedTiles.length; k++) {
      const { tileIndex, wx, wz } = lockedTiles[k];
      const base = k * boxVerts * 3;
      for (let i = 0; i < boxVerts; i++) {
        lPos[base + i * 3] = boxPos[i * 3] + wx;
        lPos[base + i * 3 + 1] = boxPos[i * 3 + 1] + 0.05;
        lPos[base + i * 3 + 2] = boxPos[i * 3 + 2] + wz;
      }
      lTileByTri.fill(tileIndex, k * boxTris, (k + 1) * boxTris);
    }
    nonIndexedBox.dispose();

    const lockedGeo = new THREE.BufferGeometry();
    lockedGeo.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
    lockedGeo.computeBoundingSphere();
    const lockedMesh = new THREE.Mesh(lockedGeo, lockedMat);
    lockedMesh.userData = { tileByTriangle: lTileByTri };
    worldGroup.add(lockedMesh);
    tilePickMeshes.push(lockedMesh);
    clickPickMeshes.push(lockedMesh);
  } else if (sharedLockedGeo) {
    sharedLockedGeo.dispose();
  }

  selectionFrameMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.84, 0.91, 4),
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
  targetGroup.traverse((obj) => {
    if (obj.isInstancedMesh) obj.dispose();
  });
  targetGroup.clear();
  const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
  if (store.pendingPlantNodeId || (store.activeBuildTool && store.activeBuildTool !== 'expand')) {
    const targets = eco.tiles.filter((t) => (
      store.pendingPlantNodeId
        ? eco.canPlant(t.index)
        : t.unlocked && t.blockType === 'plaza'
    ));
    if (targets.length > 0 && selectionFrameMesh) {
      const instanced = new THREE.InstancedMesh(
        selectionFrameMesh.geometry,
        selectionFrameMesh.material,
        targets.length,
      );
      const dummy = new THREE.Object3D();
      dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
      targets.forEach((tile, idx) => {
        dummy.position.set(
          tile.x * TILE_SIZE - halfOffset,
          BASE_FOUNDATION + tile.elevation * TIER_HEIGHT + 0.10,
          tile.z * TILE_SIZE - halfOffset,
        );
        dummy.updateMatrix();
        instanced.setMatrixAt(idx, dummy.matrix);
      });
      instanced.instanceMatrix.needsUpdate = true;
      targetGroup.add(instanced);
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
  const showOuter = store.activeBuildTool === 'expand'
    || store.cjmState.activeChapter?.step === 5
    || !store.cjmState.activeChapter;
  return `${showOuter}::${uiStore.theme}::${eco.seed}::${tileSig}`;
});

function syncFlowerGeometries(nowMs) {
  const eco = store.layoutPreview || store.ecosystemRef;
  if (!eco) return;

  const sig = architectureSignature.value;
  if (sig !== builtArchitectureSig) {
    builtArchitectureSig = sig;
    rebuildModularArchitecture();
  }

  updateTargets(eco);

  if (selectionFrameMesh) {
    const selTile = eco.tiles[store.selectedTileIndex];
    if (selTile) {
      const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
      const wx = selTile.x * TILE_SIZE - halfOffset;
      const wz = selTile.z * TILE_SIZE - halfOffset;
      const topY = selTile.unlocked
        ? BASE_FOUNDATION + selTile.elevation * TIER_HEIGHT + 0.10
        : 0.12;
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

    const nBloom = buffers.bloomAnchors.length;
    if (nBloom > 0) {
      const bGeo = handle.bloomPoints.geometry;
      const existingPos = bGeo.getAttribute('position');
      const bPos = existingPos && existingPos.array.length === nBloom * 3
        ? existingPos.array
        : new Float32Array(nBloom * 3);
      const existingCol = bGeo.getAttribute('color');
      const bCol = existingCol && existingCol.array.length === nBloom * 3
        ? existingCol.array
        : new Float32Array(nBloom * 3);

      for (let i = 0; i < nBloom; i++) {
        const a = buffers.bloomAnchors[i];
        bPos[i * 3] = a.x;
        bPos[i * 3 + 1] = a.y + 0.035;
        bPos[i * 3 + 2] = a.z;
        bCol[i * 3] = Math.min(1, a.r * 1.25 + 0.15);
        bCol[i * 3 + 1] = Math.min(1, a.g * 1.25 + 0.12);
        bCol[i * 3 + 2] = Math.min(1, a.b * 1.25 + 0.15);
      }

      if (!existingPos || existingPos.array !== bPos) {
        bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
        bGeo.setAttribute('color', new THREE.BufferAttribute(bCol, 3));
      } else {
        existingPos.needsUpdate = true;
        existingCol.needsUpdate = true;
      }
      handle.bloomPoints.visible = true;
    } else {
      handle.bloomPoints.visible = false;
    }

    handle.stateKey = stateKey;
    handle.locked = lerp >= 1.0;
  }
}

function raycastTile(clientX, clientY, includeFlowers = true) {
  if (!containerRef.value || !camera) return null;
  const rect = containerRef.value.getBoundingClientRect();
  sharedNdc.set(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  sharedRaycaster.setFromCamera(sharedNdc, camera);
  const targets = includeFlowers ? clickPickMeshes : tilePickMeshes;
  const hits = sharedRaycaster.intersectObjects(targets, false);
  if (hits.length > 0) {
    const hit = hits[0];
    const ud = hit.object?.userData;
    if (ud?.tileByTriangle && Number.isInteger(hit.faceIndex)) {
      return ud.tileByTriangle[hit.faceIndex];
    }
    if (Number.isInteger(ud?.tileIndex)) return ud.tileIndex;
  }
  return null;
}

function onPointerDown(event) {
  isPointerDown = true;
  pointerDownPos = { x: event.clientX, y: event.clientY, time: performance.now() };
}

function onPointerMove(event) {
  if (isPointerDown || store.layoutPreview || event.pointerType === 'touch') {
    if (isPointerDown && hoveredInfo.value) hoveredInfo.value = null;
    return;
  }
  const idx = raycastTile(event.clientX, event.clientY, false);
  if (idx === null) {
    hoveredInfo.value = null;
    return;
  }
  const tile = store.ecosystemRef.tiles[idx];
  const slot = store.ecosystemRef.getSpecimenSlot(idx);
  hoverPos.value = { x: event.clientX, y: event.clientY };

  if (!tile.unlocked) {
    hoveredInfo.value = {
      title: `Outer Parcel (${tile.x + 1},${tile.z + 1})`,
      detail: 'Tap to inspect unlock cost',
    };
    return;
  }

  const def = getBlockDef(tile.blockType);
  hoveredInfo.value = {
    title: slot?.flower ? slot.flower.name : def.name,
    detail: `Tier ${tile.elevation + 1} · ${Math.round(tile.irrigation * 100)}% water`,
  };
}

function onPointerUp(event) {
  isPointerDown = false;
  if (store.layoutPreview) return;
  const dx = event.clientX - pointerDownPos.x;
  const dy = event.clientY - pointerDownPos.y;
  const elapsed = performance.now() - pointerDownPos.time;
  if (Math.hypot(dx, dy) > 7 || elapsed > 450) return;

  const idx = raycastTile(event.clientX, event.clientY, true);
  if (idx !== null) {
    store.handleTileClick(idx);
  }
}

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
  const frustumHalfHeight = Math.max(5.5, (coreWidth * 0.54) / aspect);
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
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(pal.bg, 1);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(pal.bg);

  camera = new THREE.OrthographicCamera(-6, 6, 6, -6, -30, 60);
  camera.position.set(13.5, 13.4, 13.5);
  camera.zoom = 1.0;

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.85, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minZoom = 0.45;
  controls.maxZoom = 2.4;
  controls.minPolarAngle = 0.38;
  controls.maxPolarAngle = Math.PI * 0.44;
  controls.update();

  ambientHemi = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, 1.32);
  scene.add(ambientHemi);

  sunLight = new THREE.DirectionalLight(pal.sunColor, 2.38);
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
  sunLight.shadow.bias = -0.0006;
  scene.add(sunLight);

  fillLight = new THREE.DirectionalLight(0xd9eef7, 0.45);
  fillLight.position.set(-8, 7, -6);
  scene.add(fillLight);

  groundShadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 26),
    new THREE.ShadowMaterial({ opacity: 0.18 }),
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
