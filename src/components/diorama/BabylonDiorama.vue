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
import { Flower } from '../../flower/flower.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { getBlockDef } from '../../world/blocks.js';
import { PLANT_WORLD_SCALE } from '../../world/environmentColliders.js';

import { createIdleCompute } from '../../flower/idleCompute.js';
let computeOwner;
const compute = createIdleCompute();
// Background relaxation: one solver step every second frame; sleeps below
// 6e-5 sim units/step (scaled for 0.08 edge length) once settled.
const BACKGROUND_RELAX = { maxSteps: 1, sleepSpeed: 6e-5 };
const BACKGROUND_RELAX_INTERVAL = 2;
let relaxFrame = 0;
let shadowDirty = true;
let shadowPending = false;
let lastShadowMs = 0;
let lastHoverRayMs = 0;
let renderScale = null;
let beeMesh = null;
const MAX_BEES = 32;
const beeDummy = new THREE.Object3D();
const beeColor = new THREE.Color();
const beeA = new THREE.Vector3();
const beeB = new THREE.Vector3();
const beePos = new THREE.Vector3();

function tileWorldTop(eco, tileIndex, yOffset = 0.06, out = new THREE.Vector3()) {
  const tile = eco.tiles[tileIndex];
  if (!tile) return out.set(0, 1, 0);
  const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
  return out.set(
    tile.x * TILE_SIZE - halfOffset,
    BASE_FOUNDATION + tile.elevation * TIER_HEIGHT + yOffset,
    tile.z * TILE_SIZE - halfOffset,
  );
}

function stopWorldPos(eco, stop, out = new THREE.Vector3()) {
  const handle = flowerMeshByTile.get(stop.tileIndex);
  const phys = handle?.flower?.physics;
  if (handle?.mesh && phys) {
    const idx = phys._idToIdx ? phys._idToIdx[stop.vertexId] : -1;
    if (idx >= 0 && idx < phys.count) {
      out.set(phys.px[idx], phys.py[idx], phys.pz[idx]);
      return handle.mesh.localToWorld(out);
    }
  }
  return tileWorldTop(eco, stop.tileIndex, 0.35, out);
}

function updateBees(nowSec) {
  if (!beeMesh) return;
  const eco = store.layoutPreview || store.ecosystemRef;
  const flights = eco?.pollinatorFlights;
  if (!eco || !Array.isArray(flights) || flights.length === 0) {
    beeMesh.count = 0;
    return;
  }
  const n = Math.min(MAX_BEES, flights.length);
  beeMesh.count = n;
  for (let i = 0; i < n; i++) {
    const fl = flights[i];
    const segs = 1 + fl.stops.length; // hive -> s0 -> ... -> hive
    const phase = (nowSec * 0.28 + i * 0.31) % 1;
    const scaled = phase * segs;
    const seg = Math.min(segs - 1, Math.floor(scaled));
    const u = scaled - seg;
    if (seg === 0) tileWorldTop(eco, fl.hiveTile, 0.48, beeA);
    else stopWorldPos(eco, fl.stops[seg - 1], beeA);
    if (seg === segs - 1) tileWorldTop(eco, fl.hiveTile, 0.48, beeB);
    else stopWorldPos(eco, fl.stops[seg], beeB);

    beePos.lerpVectors(beeA, beeB, u);
    beePos.y += Math.sin(u * Math.PI) * 0.42 + Math.sin(nowSec * 14 + i * 2.1) * 0.03;
    beeDummy.position.copy(beePos);
    beeDummy.lookAt(beeB);
    const wingPulse = 0.85 + Math.abs(Math.sin(nowSec * 36 + i)) * 0.35;
    beeDummy.scale.set(wingPulse, 0.7, 1.2);
    beeDummy.updateMatrix();
    beeMesh.setMatrixAt(i, beeDummy.matrix);

    const rgb = fl.color || [0.95, 0.74, 0.22];
    beeColor.setRGB(
      Math.min(1, rgb[0] * 0.8 + 0.25),
      Math.min(1, rgb[1] * 0.8 + 0.18),
      Math.min(1, rgb[2] * 0.6 + 0.08),
    );
    beeMesh.setColorAt(i, beeColor);
  }
  beeMesh.instanceMatrix.needsUpdate = true;
  if (beeMesh.instanceColor) beeMesh.instanceColor.needsUpdate = true;
}

// Unfold each growth step over (almost) the whole automatic season interval
// used by the frame loop, so consecutive steps blend into continuous motion.
function growthIntervalMs() {
  const sec = secondsPerSeason(store.simSpeed);
  return (Number.isFinite(sec) ? sec : 2.4) * 950;
}
const store = useStore();
const uiStore = useUiStore();

const containerRef = ref(null);
const canvasRef = ref(null);
const hoveredInfo = ref(null);
const hoverPos = ref({ x: 0, y: 0 });

import { terraceMesh, TILE_SIZE, TIER_HEIGHT, BASE_FOUNDATION } from './terraceMesh.js';

import { createRenderScale } from './renderScale.js';
import { secondsPerSeason } from '../../contracts/simSpeed.js';
import { displaySmoothing, growthEase, growthProgress, updateTissuePositions } from './tissueMotion.js';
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
const plantScale = PLANT_WORLD_SCALE;
const flowerMeshByTile = new Map(); // tileIndex -> { flower, mesh, bloomPoints, stateKey, unfolded, fast }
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
      water: 0x165873,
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
    water: 0x197e93,
    lockedPlate: 0xeae1d1,
    palmTrunk: 0x8c5e3b,
    palmLeaf: 0x458548,
    selectRing: 0x264b82,
    hemiSky: 0xfffcf5,
    hemiGround: 0xd8c3a3,
    sunColor: 0xfff5e4,
  };
}

function disposeFlowerHandle(handle) {
  if (!handle) return;
  handle.mesh?.removeFromParent();
  handle.bloomPoints?.removeFromParent();
  handle.mesh?.geometry?.dispose();
  handle.mesh?.material?.dispose();
  handle.bloomPoints?.geometry?.dispose();
  handle.bloomPoints?.material?.dispose();
}

function disposeAllFlowerHandles() {
  for (const handle of flowerMeshByTile.values()) {
    disposeFlowerHandle(handle);
  }
  flowerMeshByTile.clear();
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

  // Detach live flower meshes before disposing masonry so surviving organisms
  // retain their vertex buffers, camera focus identity, and unfolding state.
  const previousByFlower = new Map();
  for (const handle of flowerMeshByTile.values()) {
    handle.mesh?.removeFromParent();
    handle.bloomPoints?.removeFromParent();
    if (handle.flower && !previousByFlower.has(handle.flower)) {
      previousByFlower.set(handle.flower, handle);
    } else {
      disposeFlowerHandle(handle);
    }
  }
  flowerMeshByTile.clear();

  disposeWorld();
  updateOrthographicFrustum();
  worldGroup = new THREE.Group();
  scene.add(worldGroup);

  pickableMeshes = [];

  const surface = terraceMaterial(seasonTime, eco.seed);
  const showPlots = store.layoutPreview || store.activeBuildTool || store.cjmState.activeChapter?.step === 5;
  const batch = store.activeBuildTool === 'expand' ? store.expansionPlan.indices : [];
  const lockedMat = new THREE.MeshLambertMaterial({
    color: isDark ? 0x6a777d : 0xb5a98f, transparent: true, opacity: store.layoutPreview ? 0.14 : 0.32, depthWrite: false,
  });
  const batchMat = new THREE.MeshLambertMaterial({
    color: isDark ? 0x6ec4b5 : 0x428e80, transparent: true, opacity: 0.72, depthWrite: false,
  });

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
      if (!showPlots) continue;
      const height = store.activeBuildTool ? topY : 0.12;
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(TILE_SIZE * 0.92, height, TILE_SIZE * 0.92),
        batch.includes(tile.index) ? batchMat : lockedMat,
      );
      plate.position.y = height / 2;
      plate.receiveShadow = true;
      plate.userData = { tileIndex: tile.index };
      tileGroup.add(plate);
      pickableMeshes.push(plate);
      continue;
    }

    const mesh = terraceMesh(eco, tile, pal, Boolean(eco.getSpecimenSlot(tile.index)?.flower), surface);
    tileGroup.add(mesh);
    pickableMeshes.push(mesh);
    if (tile.blockType === 'grove') {
      const slot = eco.getSpecimenSlot(tile.index);
      if (slot?.flower) {
        const reused = previousByFlower.get(slot.flower);
        if (reused) {
          previousByFlower.delete(slot.flower);
          reused.mesh.position.y = topY + 0.06;
          reused.mesh.userData.tileIndex = tile.index;
          reused.bloomPoints.position.y = topY + 0.06;
          tileGroup.add(reused.mesh);
          pickableMeshes.push(reused.mesh);
          tileGroup.add(reused.bloomPoints);
          flowerMeshByTile.set(tile.index, reused);
        } else {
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
          flwMesh.scale.setScalar(plantScale);
          flwMesh.castShadow = true;
          flwMesh.receiveShadow = true;
          flwMesh.frustumCulled = false;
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
          bloomPts.scale.setScalar(plantScale);
          tileGroup.add(bloomPts);

          flowerMeshByTile.set(tile.index, {
            flower: slot.flower,
            mesh: flwMesh,
            bloomPoints: bloomPts,
            stateKey: '',
            unfolded: false,
          });
        }
      }
    }
  }

  for (const retired of previousByFlower.values()) {
    disposeFlowerHandle(retired);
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
  shadowDirty = true;
}

function updateTargets(eco) {
  const shrineKey = store.controllingShrine ? `shrine:${store.selectedTileIndex}:${store.simRevision}` : '';
  const sig = store.pendingPlantNodeId ? 'plant' : shrineKey || store.activeBuildTool || 'idle';
  if (sig === builtTargetSig) return;
  builtTargetSig = sig;
  targetGroup.clear();
  const halfOffset = ((eco.size - 1) * TILE_SIZE) * .5;
  if (store.controllingShrine) {
    const fedGroves = eco.getShrineFedGroves ? eco.getShrineFedGroves(store.selectedTileIndex) : [];
    for (const tile of fedGroves) {
      const marker = selectionFrameMesh.clone();
      marker.position.set(tile.x * TILE_SIZE - halfOffset,
        BASE_FOUNDATION + tile.elevation * TIER_HEIGHT + 0.12, tile.z * TILE_SIZE - halfOffset);
      marker.visible = true;
      targetGroup.add(marker);
    }
    return;
  }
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
      return `${t.blockType}:${t.elevation}:${t.facing}:${t.unlocked ? 1 : 0}:${t.waterFlow > 0 ? 1 : 0}:${t.waterConnections.join('')}:${hasFlw}`;
    })
    .join('|');
  const showOuter = Boolean(store.layoutPreview || store.activeBuildTool || store.cjmState.activeChapter?.step === 5);
  const batch = store.activeBuildTool === 'expand' ? store.expansionPlan.indices.join(',') : '';
  return `${showOuter}:${batch}:${!!store.layoutPreview}:${!!store.activeBuildTool}::${uiStore.theme}::${eco.seed}::${tileSig}`;
});

/**
 * Reuse attributes between changes to tissue topology and color.
 */
function syncFlowerGeometries(nowMs, dt = 0) {
  const eco = store.layoutPreview || store.ecosystemRef;
  if (!eco) return;

  const sig = architectureSignature.value;
  if (sig !== builtArchitectureSig) {
    builtArchitectureSig = sig;
    rebuildModularArchitecture();
  }

  updateTargets(eco);
  relaxFrame++;
  let selected = store.caring ? eco.getSpecimenSlot(store.selectedTileIndex)?.flower : null;
  if (!selected && globalThis.navigator?.gpu && !compute.isDisabled) {
    // Keep existing WebGPU owner sticky while it is still planted and awake so staggered
    // multi-plant seasons never thrash worker buffers or terminate the GPU device.
    let keepCurrent = false;
    if (computeOwner && !computeOwner.physics.sleeping && computeOwner.physics.count > 511) {
      for (const slot of eco.specimensByTile.values()) {
        if (slot?.flower === computeOwner) { keepCurrent = true; break; }
      }
    }
    if (keepCurrent) {
      selected = computeOwner;
    } else {
      let bestVerts = 511;
      for (const slot of eco.specimensByTile.values()) {
        const flw = slot?.flower;
        if (flw && !flw.physics.sleeping && flw.physics.count > bestVerts) {
          bestVerts = flw.physics.count;
          selected = flw;
        }
      }
    }
  }
  if (selected && computeOwner !== selected) {
    // Release previous owner without terminating the persistent WebGPU worker/pipeline.
    compute.releaseOwner?.();
    computeOwner = selected;
  } else if (!selected && store.caring && computeOwner) {
    compute.releaseOwner?.();
    computeOwner = null;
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
      selectionFrameMesh.visible = (store.inspectorOpen || store.controllingShrine) && !store.layoutPreview;
    } else {
      selectionFrameMesh.visible = false;
    }
  }

  for (const [tileIndex, handle] of flowerMeshByTile.entries()) {
    const slot = eco.getSpecimenSlot(tileIndex);
    if (!slot?.flower) continue;
    if (handle.flower !== slot.flower) {
      handle.flower = slot.flower;
      handle.stateKey = '';
      handle.unfolded = false;
    }

    const stateKey = `${store.lastCare?.index === tileIndex ? store.lastCare.time : 0}:${slot.flower.id}:${slot.flower.age}:${slot.flower.hypergraph.topologyRevision}`;
    if (handle.stateKey !== stateKey) handle.growMs = growthIntervalMs();
    const lerp = growthProgress(slot.flower, nowMs, handle.growMs);
    const focused = store.caring && store.selectedTileIndex === tileIndex;
    // Background beds are small on screen: relax them at a third of the rate
    // (one solver step every third frame, staggered by bed) and let them sleep
    // at a coarser speed. Same trajectory and equilibrium, just slower.
    const seasonSec = secondsPerSeason(store.simSpeed);
    const activeRate = Number.isFinite(seasonSec) && seasonSec > 0 ? Math.max(1, 2.4 / seasonSec) : 1;
    let moved = false;
    handle.relaxDt = (handle.relaxDt || 0) + dt;
    if (focused || (slot.flower === computeOwner && compute.isReady)) {
      moved = slot.flower.physics.relax(handle.relaxDt, compute, { rate: activeRate });
      handle.relaxDt = 0;
    } else if ((relaxFrame + tileIndex) % BACKGROUND_RELAX_INTERVAL === 0) {
      moved = slot.flower.physics.relax(handle.relaxDt, undefined, { ...BACKGROUND_RELAX, rate: activeRate });
      handle.relaxDt = 0;
    }
    if (handle.stateKey === stateKey) {
      // Keep easing a few frames after motion stops so the low-pass settles.
      if (moved || !handle.unfolded) handle.easeFrames = 30;
      if (handle.easeFrames > 0) {
        handle.easeFrames--;
        updateTissuePositions(slot.flower.physics, handle.mesh, handle.bloomPoints, .04, lerp, displaySmoothing(dt, activeRate));
      }
      handle.unfolded = lerp >= 1;
      continue;
    }

    let geo = handle.mesh.geometry;
    const posAttr = geo.getAttribute('position');
    const colAttr = geo.getAttribute('color');
    const idxAttr = geo.getIndex();
    const vFloats = Math.max(12, slot.flower.hypergraph.vertexCount * 3);
    const indexCount = slot.flower.hypergraph.faceCount * 3;
    const topologyRev = slot.flower.hypergraph.topologyRevision;
    const canReuse = Boolean(
      posAttr && colAttr && idxAttr
      && posAttr.array.length >= vFloats
      && idxAttr.array.length >= indexCount,
    );
    let targetPos = canReuse ? posAttr.array : null;
    let targetCol = canReuse ? colAttr.array : null;
    let targetIdx = canReuse ? idxAttr.array : null;
    if (!canReuse) {
      let vCap = Math.max(192, posAttr ? posAttr.array.length : 192);
      while (vCap < vFloats) vCap *= 2;
      let iCap = Math.max(384, idxAttr ? idxAttr.array.length : 384);
      while (iCap < indexCount) iCap *= 2;
      targetPos = new Float32Array(vCap);
      targetCol = new Float32Array(vCap);
      targetIdx = new Uint16Array(iCap);
    }
    const buffers = slot.flower.toIndexedRenderBuffers(lerp, {
      positions: targetPos,
      colors: targetCol,
      indices: targetIdx,
      skipPositions: true,
    });
    const activeVFloats = buffers.vertexCount * 3;
    const activeIndices = buffers.indexCount;
    slot.flower.physics.displayProgress = growthEase(lerp);
    if (!canReuse) {
      // Power-of-2 capacity growth over DynamicDraw indexed vertex + index buffers.
      const nextGeo = new THREE.BufferGeometry();
      const nextPosAttr = new THREE.BufferAttribute(targetPos, 3).setUsage(THREE.DynamicDrawUsage);
      const nextColAttr = new THREE.BufferAttribute(targetCol, 3).setUsage(THREE.DynamicDrawUsage);
      const nextIdxAttr = new THREE.BufferAttribute(targetIdx, 1).setUsage(THREE.DynamicDrawUsage);
      nextGeo.setAttribute('position', nextPosAttr);
      nextGeo.setAttribute('color', nextColAttr);
      nextGeo.setIndex(nextIdxAttr);
      nextGeo.setDrawRange(0, activeIndices);
      handle.mesh.geometry = nextGeo;
      handle.indexTopologyRev = topologyRev;
      geo.dispose();
      geo = nextGeo;
      shadowPending = true;
    } else {
      geo.setDrawRange(0, activeIndices);
      if (activeVFloats < colAttr.array.length && colAttr.clearUpdateRanges) {
        colAttr.clearUpdateRanges();
        colAttr.addUpdateRange(0, activeVFloats);
      }
      colAttr.needsUpdate = true;
      if (handle.indexTopologyRev !== topologyRev) {
        if (activeIndices < idxAttr.array.length && idxAttr.clearUpdateRanges) {
          idxAttr.clearUpdateRanges();
          idxAttr.addUpdateRange(0, activeIndices);
        }
        idxAttr.needsUpdate = true;
        handle.indexTopologyRev = topologyRev;
      }
      shadowPending = true;
    }

    if (buffers.bloomAnchors.length > 0) {
      const n = buffers.bloomAnchors.length;
      const bGeo = handle.bloomPoints.geometry;
      const bPosAttr = bGeo.getAttribute('position');
      const bColAttr = bGeo.getAttribute('color');
      const reuse = bPosAttr && bColAttr && bPosAttr.array.length === n * 3;
      const bPos = reuse ? bPosAttr.array : new Float32Array(n * 3);
      const bCol = reuse ? bColAttr.array : new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = buffers.bloomAnchors[i];
        bPos[i * 3] = a.x;
        bPos[i * 3 + 1] = a.y + 0.04;
        bPos[i * 3 + 2] = a.z;
        bCol[i * 3] = Math.min(1, a.r * 1.25 + 0.15);
        bCol[i * 3 + 1] = Math.min(1, a.g * 1.25 + 0.12);
        bCol[i * 3 + 2] = Math.min(1, a.b * 1.25 + 0.15);
      }
      if (!reuse) {
        bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
        bGeo.setAttribute('color', new THREE.BufferAttribute(bCol, 3));
      } else {
        bPosAttr.needsUpdate = true;
        bColAttr.needsUpdate = true;
      }
      bGeo.computeBoundingSphere();
      handle.bloomPoints.userData.indices = buffers.bloomAnchors.map(a => a.index);
      handle.bloomPoints.visible = true;
    } else {
      handle.bloomPoints.visible = false;
    }

    // Draw through the per-vertex low-pass so divisions stay continuous.
    updateTissuePositions(slot.flower.physics, handle.mesh, handle.bloomPoints, .04, lerp, displaySmoothing(dt, activeRate));
    handle.easeFrames = 30;
    handle.stateKey = stateKey;
    handle.unfolded = lerp >= 1.0;
  }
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
  if (store.caring || store.controllingShrine || store.layoutPreview || event.pointerType === 'touch') return;
  const now = performance.now();
  if (now - lastHoverRayMs < 80) {
    if (hoveredInfo.value) hoverPos.value = { x: event.clientX, y: event.clientY };
    return;
  }
  lastHoverRayMs = now;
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
  const isShrine = tile.blockType === 'shrine';
  hoveredInfo.value = {
    title: slot?.flower
      ? slot.flower.name
      : isShrine
        ? `${def.name} · ${store.ecosystemRef.getShrineContext(idx).title}`
        : def.name,
    detail: isShrine
      ? `Tier ${tile.elevation + 1} · Tap to control spring chemistry`
      : `Tier ${tile.elevation + 1} · ${Math.round(tile.irrigation * 100)}% Water`,
  };
}

function onPointerUp(event) {
  if (store.layoutPreview) return;
  const dx = event.clientX - pointerDownPos.x;
  const dy = event.clientY - pointerDownPos.y;
  const elapsed = performance.now() - pointerDownPos.time;
  if (Math.hypot(dx, dy) > 7 || elapsed > 450) return;

  const idx = raycastTile(event.clientX, event.clientY);
  const hitTile = idx !== null ? store.tilesView[idx] : null;
  if ((store.caring || store.controllingShrine) && (!hitTile || (!hitTile.hasFlower && hitTile.blockType !== 'shrine'))) {
    store.gardenView = 'garden';
  } else if (idx !== null) {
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

  const offCam = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 30);
  offCam.position.set(2, 1.5, 2);
  offCam.lookAt(0, .38, 0);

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

// Keep the same scene, orbit and live tissue when moving between beds.
let overview, focusKey, flight, overviewHeight = 2.27;
const shift = new THREE.Vector3();
function updateFocus(dt) {
  const view = store.layoutPreview || store.ecosystemRef;
  if (!view) return;
  const mesh = store.caring && flowerMeshByTile.get(store.selectedTileIndex)?.mesh;
  const shrineTile = !mesh && store.controllingShrine ? view.tiles[store.selectedTileIndex] : null;
  const key = mesh
    ? mesh.uuid
    : shrineTile
      ? `shrine:${shrineTile.index}:${shrineTile.elevation}:${builtArchitectureSig}`
      : builtArchitectureSig;
  if (key !== focusKey) {
    focusKey = key;
    hoveredInfo.value = null;
    if (mesh) {
      overview ??= { target:controls.target.clone(), zoom:camera.zoom };
      const sphere = mesh.geometry.boundingSphere;
      const center = mesh.localToWorld(sphere.center.clone());
      const radius = Math.max(.54,sphere.radius*plantScale);
      flight = { target:center, zoom:Math.min(controls.maxZoom, .76*Math.min(camera.right,camera.top)/radius) };
    } else if (shrineTile) {
      overview ??= { target:controls.target.clone(), zoom:camera.zoom };
      const halfOffset = ((view.size - 1) * TILE_SIZE) * 0.5;
      const topY = BASE_FOUNDATION + shrineTile.elevation * TIER_HEIGHT;
      const center = new THREE.Vector3(
        shrineTile.x * TILE_SIZE - halfOffset,
        topY + 0.62,
        shrineTile.z * TILE_SIZE - halfOffset,
      );
      const radius = 1.45;
      flight = { target:center, zoom:Math.min(controls.maxZoom, .76*Math.min(camera.right,camera.top)/radius) };
    } else {
      const highest = Math.max(...view.tiles.filter(t=>t.unlocked).map(t=>t.elevation));
      const height = 2.27 + Math.max(0,highest-3)*TIER_HEIGHT*.5;
      const dest = overview || { target:controls.target.clone(), zoom:camera.zoom };
      dest.target.y += height-overviewHeight;
      overviewHeight=height;
      flight=dest;
      overview=null;
    }
  }
  if (!flight) return;
  const t=1-Math.exp(-dt*12);
  shift.subVectors(flight.target,controls.target);
  if (shift.lengthSq()<.00001 && Math.abs(camera.zoom-flight.zoom)<.005) {
    camera.zoom=flight.zoom;
    flight=null;
  } else {
    shift.multiplyScalar(t);
    camera.zoom += (flight.zoom-camera.zoom)*t;
  }
  camera.position.add(shift);
  controls.target.add(shift);
  camera.updateProjectionMatrix();
}

// Resolution-only change: keep the camera frustum and focus flight untouched.
function applyRenderScale() {
  if (!containerRef.value || !renderer) return;
  renderer.setPixelRatio(renderScale.ratio);
  renderer.setSize(Math.max(64, containerRef.value.clientWidth), Math.max(64, containerRef.value.clientHeight), false);
}

function updateOrthographicFrustum() {
  if (!containerRef.value || !renderer || !camera) return;
  const w = Math.max(64, containerRef.value.clientWidth);
  const h = Math.max(64, containerRef.value.clientHeight);
  renderer.setSize(w, h, false);

  const aspect = w / h;
  const garden = store.layoutPreview || store.ecosystemRef;
  const outer = store.layoutPreview || store.activeBuildTool || store.cjmState.activeChapter?.step === 5
    || garden?.tiles.some(t => t.unlocked && (t.x === 0 || t.z === 0 || t.x === 6 || t.z === 6));
  const compact = !outer && garden?.tiles.every(t => !t.unlocked ||
    (Math.abs(t.x - 3) <= 1 && Math.abs(t.z - 3) <= 1));
  const coreWidth = TILE_SIZE * (outer ? 7 : compact ? 3.45 : 5) * Math.SQRT2;
  const isVert = Boolean((store.layoutPreview || store.ecosystemRef)?.world?.vertical);
  const frustumHalfHeight = isVert
    ? Math.max(6.4, coreWidth * 0.56 / aspect)
    : Math.max(compact ? 4.25 : 5.3, coreWidth * 0.515 / aspect);
  if (store.caring || store.controllingShrine) focusKey = undefined;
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

  renderScale = createRenderScale(window.devicePixelRatio || 1, globalThis.location?.search || '');
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: renderScale.antialias,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(renderScale.ratio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.setClearColor(pal.bg, 1);

  // Dev-only handle for in-page render profiling (scripts/README.md).
  if (import.meta.env.DEV) globalThis.__edenicaGarden = { renderer, THREE, get scene() { return scene; }, get camera() { return camera; } };

  scene = new THREE.Scene();
  scene.background = new THREE.Color(pal.bg);

  // True 45° Isometric Orthographic Camera matching the Solar Lithic & Luxe mockups!
  camera = new THREE.OrthographicCamera(-6, 6, 6, -6, -30, 60);
  camera.position.set(13.5, 13.4, 13.5);
  camera.zoom = 1.0;

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 2.27, 0);
  controls.addEventListener('start', () => { flight=null; });
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minZoom = 0.45;
  controls.maxZoom = 18;
  controls.minPolarAngle = 0.38;
  controls.maxPolarAngle = Math.PI * 0.44;
  controls.update();

  // Sunlit Editorial Mesopotamian Lighting with Soft Architectural Shadows
  ambientHemi = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, 1.35);
  scene.add(ambientHemi);

  sunLight = new THREE.DirectionalLight(pal.sunColor, 2.45);
  sunLight.position.set(-5, 12, 9);
  sunLight.castShadow = true;
  const shadowRes = globalThis.matchMedia?.('(pointer: coarse)')?.matches ? 512 : 1024;
  sunLight.shadow.mapSize.width = shadowRes;
  sunLight.shadow.mapSize.height = shadowRes;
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

  beeMesh = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.055, 0),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    MAX_BEES,
  );
  beeMesh.count = 0;
  beeMesh.frustumCulled = false;
  scene.add(beeMesh);

  updateOrthographicFrustum();
  syncFlowerGeometries(performance.now());

  resizeObserver = new ResizeObserver(() => updateOrthographicFrustum());
  resizeObserver.observe(container);

  lastFrameTime = performance.now();
  const loop = (now) => {
    animFrameId = requestAnimationFrame(loop);
    const rawSec = Math.max(0, (now - lastFrameTime) / 1000);
    const dt = Math.min(0.08, rawSec);
    lastFrameTime = now;

    if (!store.layoutPreview && store.authStatus === 'ready') {
      if (rawSec >= 5.0 && store.simSpeed > 0) {
        simAccumulator = 0;
        store.advanceOfflineSeasons(rawSec * 1000, { notify: rawSec >= 12.0, dedupe: true });
      } else if (store.hasPendingAutoSeason()) {
        store.stepAutoSeasonFrame();
      } else if (store.simSpeed > 0) {
        const interval = secondsPerSeason(store.simSpeed);
        simAccumulator += dt;
        if (simAccumulator >= interval) {
          simAccumulator = Math.min(simAccumulator - interval, interval);
          store.stepAutoSeasonFrame();
        }
      }
    }

    if (uiStore.activeScreen === 'garden') {
      if (renderScale.observe(rawSec, now)) applyRenderScale();
      seasonTime.value += dt;
      syncFlowerGeometries(now, dt);
      updateBees(now / 1000);
      updateFocus(dt);
      controls.update();
      if (shadowDirty || (shadowPending && now - lastShadowMs >= 240)) {
        renderer.shadowMap.needsUpdate = true;
        shadowDirty = false;
        shadowPending = false;
        lastShadowMs = now;
      }
      renderer.render(scene, camera);
    }
  };
  animFrameId = requestAnimationFrame(loop);
});

onBeforeUnmount(() => {
  if (animFrameId) cancelAnimationFrame(animFrameId);
  if (resizeObserver) resizeObserver.disconnect();
  compute.dispose();
  if (controls) controls.dispose();
  disposeAllFlowerHandles();
  if (beeMesh) {
    beeMesh.geometry.dispose();
    beeMesh.material.dispose();
    beeMesh = null;
  }
  disposeWorld();
  if (renderer) renderer.dispose();
});
</script>
