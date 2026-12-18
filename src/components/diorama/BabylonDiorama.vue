<template>
  <div
    ref="containerRef"
    class="relative h-full w-full overflow-hidden touch-none cursor-grab active:cursor-grabbing"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
  >
    <canvas ref="canvasRef" class="block h-full w-full hg-pixel-canvas" />

    <!-- Hover Tooltip on 3D Terrace Basins -->
    <div
      v-if="hoveredLabel"
      class="pointer-events-none fixed z-20 babylon-panel px-2.5 py-1 text-xs shadow-lg"
      :style="{ left: `${hoverPos.x + 14}px`, top: `${hoverPos.y - 12}px` }"
    >
      <span class="font-semibold text-amber-300">{{ hoveredLabel.terrace }}</span>
      <span class="mx-1 text-amber-200/40">·</span>
      <span class="text-[#f3ead8]">{{ hoveredLabel.plant }}</span>
    </div>

    <!-- Clear Banner When Choosing Where to Plant an Offspring -->
    <div
      v-if="store.plantingCandidateSlot !== null"
      class="pointer-events-auto absolute bottom-5 left-1/2 -translate-x-1/2 z-20 babylon-panel px-5 py-2.5 flex items-center gap-3"
    >
      <span class="text-sm font-semibold text-amber-200">
        Click any glowing stone basin on the Ziggurat to plant your new seedling
      </span>
      <button
        type="button"
        class="babylon-btn !py-1 !px-2.5 !text-xs"
        @click="store.plantingCandidateSlot = null"
      >
        Cancel
      </button>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FLOWER_PREVIEW_MAX_BYTES, FLOWER_PREVIEW_QUALITIES, FLOWER_PREVIEW_SIZE } from '../../contracts/preview.js';
import { clamp01 } from '../../flower/determinism.js';
import { TERRACE_PLOTS } from '../../flower/terraceEcology.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { createPixelDitherPipeline } from './pixelPostShader.js';

const store = useStore();
const uiStore = useUiStore();

const containerRef = ref(null);
const canvasRef = ref(null);
const hoveredLabel = ref(null);
const hoverPos = ref({ x: 0, y: 0 });

let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let pixelPipeline = null;
let resizeObserver = null;
let animFrameId = 0;

// Scene handles
const pickableTargets = [];
const basinEntries = [];
let waterfallDroplets = null;
let dropletMeta = [];
let brazierFlames = [];
let brazierLights = [];
let canalWaterMesh = null;
let springSurface = null;

let pointerDownPos = { x: 0, y: 0, time: 0 };
let simAccumulator = 0;
let lastFrameTime = performance.now();

function buildMesopotamianFloorGlow() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / (size - 1)) * 2 - 1;
      const dy = (y / (size - 1)) * 2 - 1;
      const r = Math.hypot(dx, dy);
      const falloff = Math.max(0, 1 - r);
      const intensity = Math.pow(falloff, 2.3);
      const idx = (y * size + x) * 4;
      // Warm torch-amber & deep Euphrates dusk floor pool
      data[idx] = Math.round(38 + intensity * 72);
      data[idx + 1] = Math.round(28 + intensity * 52);
      data[idx + 2] = Math.round(34 + intensity * 46);
      data[idx + 3] = Math.round(intensity * 235);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(18.5, 18.5),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = -0.82;
  return plane;
}

/**
 * Constructs an authentic Ancient Hanging Gardens of Babylon Stepped Ziggurat:
 * - Sun-baked mudbrick, carved ochre sandstone, and terracotta vaulted brick arcades
 * - Glazed Ishtar Gate lapis-lazuli blue tile friezes & gold rosette trim
 * - Crenellated Babylonian merlons, stepped ceremonial stairs, & 4 flickering bronze fire braziers
 * - Summit Lapis Spring feeding 3 stone aqueduct waterfalls into the Euphrates Lotus Canal
 */
function buildAncientBabylonZiggurat(root) {
  const limestoneMat = new THREE.MeshStandardMaterial({ color: 0xd9ad73, roughness: 0.84, metalness: 0.04, flatShading: true });
  const sandstoneMat = new THREE.MeshStandardMaterial({ color: 0xc5894e, roughness: 0.86, metalness: 0.05, flatShading: true });
  const mudbrickMat = new THREE.MeshStandardMaterial({ color: 0x995836, roughness: 0.88, metalness: 0.04, flatShading: true });
  const darkEarthMat = new THREE.MeshStandardMaterial({ color: 0x563220, roughness: 0.92, metalness: 0.04, flatShading: true });
  const lapisTileMat = new THREE.MeshStandardMaterial({ color: 0x1e4f91, roughness: 0.42, metalness: 0.16, flatShading: true });
  const turquoiseTileMat = new THREE.MeshStandardMaterial({ color: 0x25838a, roughness: 0.48, metalness: 0.14, flatShading: true });
  const goldFriezeMat = new THREE.MeshStandardMaterial({ color: 0xdfa239, roughness: 0.38, metalness: 0.48, flatShading: true });
  const cedarWoodMat = new THREE.MeshStandardMaterial({ color: 0x6b3a24, roughness: 0.85, metalness: 0.06, flatShading: true });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x8c6230, roughness: 0.45, metalness: 0.62, flatShading: true });

  // 1. Stepped Carved Stone Foundation Plinth
  const lowerPlinth = new THREE.Mesh(new THREE.CylinderGeometry(4.92, 5.15, 0.34, 8), darkEarthMat);
  lowerPlinth.rotation.y = Math.PI / 8;
  lowerPlinth.position.y = -0.62;
  root.add(lowerPlinth);

  const upperPlinth = new THREE.Mesh(new THREE.CylinderGeometry(4.68, 4.84, 0.42, 8), mudbrickMat);
  upperPlinth.rotation.y = Math.PI / 8;
  upperPlinth.position.y = -0.26;
  root.add(upperPlinth);

  // Ishtar Gate Glazed Lapis-Lazuli & Gold Relief Band around Foundation Wall
  const outerLapisWall = new THREE.Mesh(new THREE.CylinderGeometry(4.62, 4.66, 0.36, 8), lapisTileMat);
  outerLapisWall.rotation.y = Math.PI / 8;
  outerLapisWall.position.y = 0.12;
  root.add(outerLapisWall);

  const outerGoldBand = new THREE.Mesh(new THREE.CylinderGeometry(4.65, 4.65, 0.07, 8), goldFriezeMat);
  outerGoldBand.rotation.y = Math.PI / 8;
  outerGoldBand.position.y = 0.31;
  root.add(outerGoldBand);

  // Stepped Babylonian Merlon Crenellations around the outer canal parapet (8 corners)
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const mx = Math.cos(angle) * 4.46;
    const mz = Math.sin(angle) * 4.46;
    const merlonBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.42), limestoneMat);
    merlonBase.position.set(mx, 0.44, mz);
    merlonBase.rotation.y = -angle;
    root.add(merlonBase);

    const merlonCap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.24), limestoneMat);
    merlonCap.position.set(mx, 0.62, mz);
    merlonCap.rotation.y = -angle;
    root.add(merlonCap);
  }

  // 2. Tier 1: Tranquil Euphrates Lotus Canal Water Basin
  const canalWaterMat = new THREE.MeshPhongMaterial({
    color: 0x197582,
    emissive: 0x0a3038,
    transparent: true,
    opacity: 0.84,
    shininess: 85,
    flatShading: true,
  });
  canalWaterMesh = new THREE.Mesh(new THREE.CylinderGeometry(4.42, 4.42, 0.24, 16), canalWaterMat);
  canalWaterMesh.position.y = 0.28;
  root.add(canalWaterMesh);

  // 3. Tier 2: Vaulted Babylonian Brick Arcade & Hanging Terrace (y = 1.75)
  const tier2Base = new THREE.Mesh(new THREE.CylinderGeometry(3.08, 3.36, 1.38, 8), sandstoneMat);
  tier2Base.rotation.y = Math.PI / 8;
  tier2Base.position.y = 1.04;
  root.add(tier2Base);

  // Vaulted Brick Archways & Buttress Columns around all 8 faces of Tier 2
  for (let i = 0; i < 8; i++) {
    const faceAngle = (i / 8) * Math.PI * 2;
    const dist = 3.06;

    // Dark recessed archway niche giving deep architectural shadow
    const niche = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.88, 0.22), darkEarthMat);
    niche.position.set(Math.cos(faceAngle) * dist, 0.92, Math.sin(faceAngle) * dist);
    niche.rotation.y = -faceAngle + Math.PI / 2;
    root.add(niche);

    // Rounded arch keystone cap
    const archTop = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 8, 1, false, 0, Math.PI), mudbrickMat);
    archTop.position.set(Math.cos(faceAngle) * (dist + 0.02), 1.34, Math.sin(faceAngle) * (dist + 0.02));
    archTop.rotation.z = Math.PI / 2;
    archTop.rotation.y = -faceAngle;
    root.add(archTop);

    // Corner brick pilaster between arches
    const cornerAngle = faceAngle + Math.PI / 8;
    const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.34, 0.34), mudbrickMat);
    pilaster.position.set(Math.cos(cornerAngle) * 3.24, 1.04, Math.sin(cornerAngle) * 3.24);
    pilaster.rotation.y = -cornerAngle;
    root.add(pilaster);
  }

  // Tier 2 Glazed Lapis & Gold Cornice Ledge
  const tier2LapisFrieze = new THREE.Mesh(new THREE.CylinderGeometry(3.16, 3.20, 0.20, 8), lapisTileMat);
  tier2LapisFrieze.rotation.y = Math.PI / 8;
  tier2LapisFrieze.position.y = 1.58;
  root.add(tier2LapisFrieze);

  const tier2StoneDeck = new THREE.Mesh(new THREE.CylinderGeometry(3.22, 3.16, 0.12, 8), limestoneMat);
  tier2StoneDeck.rotation.y = Math.PI / 8;
  tier2StoneDeck.position.y = 1.72;
  root.add(tier2StoneDeck);

  // Ceremonial Stepped Stone Stairway on Front-Right Face (angle = 0)
  for (let step = 0; step < 6; step++) {
    const t = step / 5;
    const stair = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.28), limestoneMat);
    const r = 3.92 - t * 0.85;
    const y = 0.48 + t * 1.18;
    stair.position.set(r, y, 0);
    stair.rotation.y = Math.PI / 2;
    root.add(stair);
  }

  // 4. Tier 3: Upper Sun Terrace & Summit Temple Spring Sanctuary (y = 3.10)
  const tier3Core = new THREE.Mesh(new THREE.CylinderGeometry(1.88, 2.12, 1.34, 8), sandstoneMat);
  tier3Core.rotation.y = Math.PI / 8;
  tier3Core.position.y = 2.40;
  root.add(tier3Core);

  const tier3TurquoiseBand = new THREE.Mesh(new THREE.CylinderGeometry(1.94, 1.98, 0.18, 8), turquoiseTileMat);
  tier3TurquoiseBand.rotation.y = Math.PI / 8;
  tier3TurquoiseBand.position.y = 2.92;
  root.add(tier3TurquoiseBand);

  const tier3Deck = new THREE.Mesh(new THREE.CylinderGeometry(1.98, 1.94, 0.12, 8), limestoneMat);
  tier3Deck.rotation.y = Math.PI / 8;
  tier3Deck.position.y = 3.06;
  root.add(tier3Deck);

  // Open Cedar & Lapis Temple Pergola Pavilion over the Summit Spring
  for (let c = 0; c < 4; c++) {
    const ca = (c / 4) * Math.PI * 2 + Math.PI / 4;
    const px = Math.cos(ca) * 0.78;
    const pz = Math.sin(ca) * 0.78;

    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 1.05, 8), limestoneMat);
    pillar.position.set(px, 3.62, pz);
    root.add(pillar);

    const capital = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.10, 0.24), goldFriezeMat);
    capital.position.set(px, 4.16, pz);
    root.add(capital);
  }

  // Cedar wood cross-beams crowning the temple spring
  for (let b = -1; b <= 1; b++) {
    const beam1 = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.07, 0.09), cedarWoodMat);
    beam1.position.set(0, 4.24, b * 0.48);
    root.add(beam1);

    const beam2 = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 1.65), cedarWoodMat);
    beam2.position.set(b * 0.48, 4.30, 0);
    root.add(beam2);
  }

  // Summit Lapis Spring Basin
  const springBasin = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.70, 0.24, 8), lapisTileMat);
  springBasin.position.y = 3.20;
  root.add(springBasin);

  springSurface = new THREE.Mesh(
    new THREE.CylinderGeometry(0.52, 0.52, 0.08, 12),
    new THREE.MeshBasicMaterial({ color: 0x39b8c8 }),
  );
  springSurface.position.y = 3.31;
  root.add(springSurface);

  // 5. Four Bronze Corner Fire Braziers with Warm Flickering Torchlight!
  brazierFlames = [];
  for (let b = 0; b < 4; b++) {
    const ba = (b / 4) * Math.PI * 2 + Math.PI / 4;
    const bx = Math.cos(ba) * 2.92;
    const bz = Math.sin(ba) * 2.92;

    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.26, 6), bronzeMat);
    stand.position.set(bx, 1.90, bz);
    root.add(stand);

    const flame = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.12, 0),
      new THREE.MeshBasicMaterial({ color: 0xffb638 }),
    );
    flame.position.set(bx, 2.10, bz);
    root.add(flame);
    brazierFlames.push(flame);
  }

  // 6. Three Carved Stone & Lapis Aqueduct Waterfall Channels (90°, 210°, 330°)
  const waterfallAngles = [Math.PI * 0.5, Math.PI * 1.166, Math.PI * 1.833];
  const waterCascadeMat = new THREE.MeshPhongMaterial({
    color: 0x4fc6d6,
    emissive: 0x165563,
    transparent: true,
    opacity: 0.82,
    flatShading: true,
  });

  for (const wa of waterfallAngles) {
    // Upper stone aqueduct channel (Tier 3 -> Tier 2)
    const chuteUpper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 1.15), limestoneMat);
    chuteUpper.position.set(Math.cos(wa) * 1.35, 3.10, Math.sin(wa) * 1.35);
    chuteUpper.rotation.y = -wa + Math.PI / 2;
    root.add(chuteUpper);

    const fallUpper = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.34, 0.10), waterCascadeMat);
    fallUpper.position.set(Math.cos(wa) * 1.98, 2.40, Math.sin(wa) * 1.98);
    fallUpper.rotation.y = -wa + Math.PI / 2;
    root.add(fallUpper);

    // Lower stone aqueduct channel (Tier 2 -> Tier 1 Canal)
    const chuteMid = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.15, 1.12), limestoneMat);
    chuteMid.position.set(Math.cos(wa) * 2.55, 1.75, Math.sin(wa) * 2.55);
    chuteMid.rotation.y = -wa + Math.PI / 2;
    root.add(chuteMid);

    const fallLower = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.36, 0.10), waterCascadeMat);
    fallLower.position.set(Math.cos(wa) * 3.22, 1.06, Math.sin(wa) * 3.22);
    fallLower.rotation.y = -wa + Math.PI / 2;
    root.add(fallLower);
  }

  // Gentle sparkling waterfall foam droplets
  const dropCount = 72;
  const dropPositions = new Float32Array(dropCount * 3);
  dropletMeta = [];
  for (let i = 0; i < dropCount; i++) {
    const wa = waterfallAngles[i % waterfallAngles.length];
    const upper = i % 2 === 0;
    const jitter = ((i % 5) - 2) * 0.032;
    dropletMeta.push({
      angle: wa + jitter,
      upper,
      t: (i / dropCount) % 1,
      speed: 0.55 + (i % 4) * 0.1,
    });
  }
  const dropGeo = new THREE.BufferGeometry();
  dropGeo.setAttribute('position', new THREE.BufferAttribute(dropPositions, 3));
  waterfallDroplets = new THREE.Points(
    dropGeo,
    new THREE.PointsMaterial({ color: 0xd9fbff, size: 0.10, transparent: true, opacity: 0.85 }),
  );
  root.add(waterfallDroplets);
}

function buildTerraceStonePlanters(root) {
  const carvedBasinMat = new THREE.MeshStandardMaterial({ color: 0xd8a56c, roughness: 0.78, flatShading: true });
  const fertileSiltMat = new THREE.MeshStandardMaterial({ color: 0x302016, roughness: 0.96, flatShading: true });

  for (const plot of TERRACE_PLOTS) {
    const group = new THREE.Group();
    group.position.set(plot.x, plot.y, plot.z);
    root.add(group);

    const basinRim = new THREE.Mesh(
      new THREE.CylinderGeometry(plot.ledgeRadius + 0.07, plot.ledgeRadius + 0.11, 0.18, 8),
      carvedBasinMat,
    );
    basinRim.position.y = -0.06;
    basinRim.userData = { plotIndex: plot.index };
    group.add(basinRim);
    pickableTargets.push(basinRim);

    const siltDisk = new THREE.Mesh(
      new THREE.CylinderGeometry(plot.ledgeRadius, plot.ledgeRadius, 0.07, 8),
      fertileSiltMat,
    );
    siltDisk.position.y = 0.0;
    siltDisk.userData = { plotIndex: plot.index };
    group.add(siltDisk);
    pickableTargets.push(siltDisk);

    // Warm Babylonian Gold carved selection border
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xdfa239,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(plot.ledgeRadius + 0.08, plot.ledgeRadius + 0.17, 16),
      ringMat,
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.035;
    group.add(ringMesh);

    // Carved gold Royal Keeper emblem beside protected plants
    const keeperEmblem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.085, 0),
      new THREE.MeshStandardMaterial({ color: 0xf2b949, emissive: 0x5c3c08, roughness: 0.3, metalness: 0.6, flatShading: true }),
    );
    keeperEmblem.position.set(plot.ledgeRadius + 0.02, 0.14, 0);
    keeperEmblem.visible = false;
    group.add(keeperEmblem);

    // Settled 2-manifold plant mesh
    const flowerGeo = new THREE.BufferGeometry();
    const flowerMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      flatShading: true,
    });
    const flowerMesh = new THREE.Mesh(flowerGeo, flowerMat);
    flowerMesh.visible = false;
    flowerMesh.userData = { plotIndex: plot.index };
    group.add(flowerMesh);
    pickableTargets.push(flowerMesh);

    // Subtle floral blossom pollen highlights
    const bloomGeo = new THREE.BufferGeometry();
    const bloomMat = new THREE.PointsMaterial({
      size: 0.13,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
    });
    const bloomPoints = new THREE.Points(bloomGeo, bloomMat);
    bloomPoints.visible = false;
    group.add(bloomPoints);

    basinEntries.push({
      plotIndex: plot.index,
      group,
      flowerMesh,
      bloomPoints,
      ringMesh,
      keeperEmblem,
      syncedKey: '',
      settledLocked: false,
    });
  }
}

/**
 * Updates 3D plant meshes ONLY when growing or changed — once `growthLerp === 1.0`,
 * vertex buffers stay 100% locked at static equilibrium (zero jitter, zero pixel flicker!).
 */
function syncPlantMeshes(nowMs, timeSec) {
  const eco = store.ecosystemRef;
  if (!eco) return;

  const topSwatch = store.aqueductSummary.swatches[0];
  if (springSurface && topSwatch) {
    springSurface.material.color.setRGB(
      0.22 + topSwatch.rgb[0] * 0.65,
      0.42 + topSwatch.rgb[1] * 0.55,
      0.52 + topSwatch.rgb[2] * 0.48,
    );
  }

  const isPlantingMode = store.plantingCandidateSlot !== null;

  for (let i = 0; i < basinEntries.length; i++) {
    const entry = basinEntries[i];
    const slot = eco.slots[entry.plotIndex];
    const isSelected = store.selectedPlotIndex === entry.plotIndex;
    const isMate = store.secondaryParentPlotIndex === entry.plotIndex;

    if (isPlantingMode) {
      entry.ringMesh.material.color.setHex(slot.flower ? 0xdfa239 : 0x3eb489);
      entry.ringMesh.material.opacity = 0.6 + Math.sin(timeSec * 4.5 + i) * 0.25;
    } else if (isSelected) {
      entry.ringMesh.material.color.setHex(0xf0b849);
      entry.ringMesh.material.opacity = 0.95;
    } else if (isMate) {
      entry.ringMesh.material.color.setHex(0xe14b6e);
      entry.ringMesh.material.opacity = 0.85;
    } else {
      entry.ringMesh.material.color.setHex(0xc5894e);
      entry.ringMesh.material.opacity = slot.flower ? 0.14 : 0.06;
    }

    if (!slot.flower) {
      entry.flowerMesh.visible = false;
      entry.bloomPoints.visible = false;
      entry.keeperEmblem.visible = false;
      entry.syncedKey = '';
      entry.settledLocked = false;
      continue;
    }

    entry.keeperEmblem.visible = Boolean(slot.pinned);

    const stateKey = `${slot.flower.id}:${slot.flower.age}:${slot.flower.hypergraph.topologyRevision}:${store.simRevision}`;
    const elapsedSinceGrow = slot.flower.lastGrowAt > 0 ? nowMs - slot.flower.lastGrowAt : 1000;
    const lerp = clamp01(elapsedSinceGrow / 420);

    // If this exact biological state already finished its 420ms growth unfold, keep VBOs completely still!
    if (entry.syncedKey === stateKey && entry.settledLocked) {
      continue;
    }

    const buffers = slot.flower.toRenderBuffers(lerp);
    const geo = entry.flowerMesh.geometry;

    const existingPos = geo.getAttribute('position');
    if (!existingPos || existingPos.array.length !== buffers.positions.length) {
      geo.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3));
    } else {
      existingPos.array.set(buffers.positions);
      existingPos.needsUpdate = true;
      const existingCol = geo.getAttribute('color');
      existingCol.array.set(buffers.colors);
      existingCol.needsUpdate = true;
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    entry.flowerMesh.visible = true;

    if (buffers.bloomAnchors.length > 0) {
      const bCount = buffers.bloomAnchors.length;
      const bPos = new Float32Array(bCount * 3);
      const bCol = new Float32Array(bCount * 3);
      for (let b = 0; b < bCount; b++) {
        const anc = buffers.bloomAnchors[b];
        bPos[b * 3] = anc.x;
        bPos[b * 3 + 1] = anc.y + 0.03;
        bPos[b * 3 + 2] = anc.z;
        bCol[b * 3] = Math.min(1, anc.r * 1.3 + 0.14);
        bCol[b * 3 + 1] = Math.min(1, anc.g * 1.3 + 0.12);
        bCol[b * 3 + 2] = Math.min(1, anc.b * 1.3 + 0.14);
      }
      entry.bloomPoints.geometry.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
      entry.bloomPoints.geometry.setAttribute('color', new THREE.BufferAttribute(bCol, 3));
      entry.bloomPoints.visible = true;
    } else {
      entry.bloomPoints.visible = false;
    }

    entry.syncedKey = stateKey;
    entry.settledLocked = lerp >= 1.0;
  }
}

function animateWaterAndBraziers(dt, timeSec) {
  if (waterfallDroplets) {
    const posAttr = waterfallDroplets.geometry.getAttribute('position');
    const arr = posAttr.array;
    for (let i = 0; i < dropletMeta.length; i++) {
      const m = dropletMeta[i];
      m.t = (m.t + dt * m.speed) % 1;
      const r = m.upper ? 1.98 + m.t * 0.10 : 3.22 + m.t * 0.14;
      const y = m.upper ? 3.08 - m.t * 1.30 : 1.73 - m.t * 1.28;
      arr[i * 3] = Math.cos(m.angle) * r;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = Math.sin(m.angle) * r;
    }
    posAttr.needsUpdate = true;
  }

  for (let i = 0; i < brazierFlames.length; i++) {
    const flame = brazierFlames[i];
    const flicker = 0.92 + Math.sin(timeSec * 7.5 + i * 2.1) * 0.12;
    flame.scale.set(1, flicker, 1);
    flame.rotation.y = timeSec * 1.2 + i;
  }
  for (let i = 0; i < brazierLights.length; i++) {
    brazierLights[i].intensity = 1.05 + Math.sin(timeSec * 6.2 + i * 1.7) * 0.14;
  }
}

function raycastPlot(clientX, clientY) {
  if (!containerRef.value || !camera) return null;
  const rect = containerRef.value.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(pickableTargets, false);
  if (hits.length > 0) {
    const idx = hits[0].object?.userData?.plotIndex;
    if (Number.isInteger(idx)) return idx;
  }
  return null;
}

function onPointerDown(event) {
  pointerDownPos = { x: event.clientX, y: event.clientY, time: performance.now() };
}

function onPointerMove(event) {
  const idx = raycastPlot(event.clientX, event.clientY);
  if (idx === null) {
    hoveredLabel.value = null;
    return;
  }
  const plot = TERRACE_PLOTS[idx];
  const slot = store.ecosystemRef.slots[idx];
  hoverPos.value = { x: event.clientX, y: event.clientY };
  hoveredLabel.value = {
    terrace: `${plot.tierName} (Plot ${idx + 1})`,
    plant: slot?.flower ? `${slot.flower.name} · Gen ${slot.flower.generation}` : 'Empty Stone Basin — Click to Plant',
  };
}

function onPointerUp(event) {
  const dx = event.clientX - pointerDownPos.x;
  const dy = event.clientY - pointerDownPos.y;
  const elapsed = performance.now() - pointerDownPos.time;
  if (Math.hypot(dx, dy) > 7 || elapsed > 450) return;

  const idx = raycastPlot(event.clientX, event.clientY);
  if (idx !== null) {
    store.selectPlot(idx);
    if (uiStore.activeScreen !== 'gardens') {
      uiStore.setScreen('gardens');
    }
  }
}

async function captureSelectedPortraitBlob() {
  const selEntry = basinEntries[store.selectedPlotIndex];
  if (!selEntry || !selEntry.flowerMesh.visible) {
    throw new Error('Select a living specimen on the terraces before capturing its portrait.');
  }

  const size = FLOWER_PREVIEW_SIZE;
  const offRenderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  offRenderer.setSize(size, size, false);
  offRenderer.setClearColor(0x140f18, 1);

  const offScene = new THREE.Scene();
  offScene.add(new THREE.AmbientLight(0xffe8c8, 1.1));
  const key = new THREE.DirectionalLight(0xffdfb0, 1.5);
  key.position.set(3, 5, 4);
  offScene.add(key);

  const meshClone = new THREE.Mesh(
    selEntry.flowerMesh.geometry.clone(),
    selEntry.flowerMesh.material.clone(),
  );
  meshClone.geometry.computeBoundingSphere();
  const sphere = meshClone.geometry.boundingSphere;
  const radius = Math.max(0.35, sphere?.radius || 0.6);
  const center = sphere?.center || new THREE.Vector3(0, 0.5, 0);
  offScene.add(meshClone);

  const offCam = new THREE.PerspectiveCamera(36, 1, 0.1, 30);
  const dist = radius * 3.1;
  offCam.position.set(center.x + dist * 0.72, center.y + dist * 0.48, center.z + dist * 0.72);
  offCam.lookAt(center);

  offRenderer.render(offScene, offCam);

  let blob = null;
  for (const quality of FLOWER_PREVIEW_QUALITIES) {
    blob = await new Promise((resolve) => offRenderer.domElement.toBlob(resolve, 'image/webp', quality));
    if (blob && blob.size <= FLOWER_PREVIEW_MAX_BYTES) break;
  }

  meshClone.geometry.dispose();
  meshClone.material.dispose();
  offRenderer.dispose();

  if (!blob || blob.size > FLOWER_PREVIEW_MAX_BYTES) {
    throw new Error('Could not encode WebP preview within 32 KiB limit.');
  }
  return blob;
}

defineExpose({
  captureSelectedPortraitBlob,
});

function handleResize() {
  if (!containerRef.value || !renderer || !camera || !pixelPipeline) return;
  const w = Math.max(64, containerRef.value.clientWidth);
  const h = Math.max(64, containerRef.value.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;

  if (w >= 1024 && uiStore.activeScreen === 'gardens') {
    camera.setViewOffset(w, h, Math.round(w * 0.14), 0, w, h);
  } else {
    camera.clearViewOffset();
  }
  camera.updateProjectionMatrix();
  pixelPipeline.setSize(w, h, uiStore.pixelScale);
}

watch(
  () => [uiStore.pixelScale, uiStore.activeScreen],
  () => handleResize(),
);

onMounted(() => {
  const container = containerRef.value;
  const canvas = canvasRef.value;
  if (!container || !canvas) return;

  const w = Math.max(64, container.clientWidth);
  const h = Math.max(64, container.clientHeight);

  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  renderer.setClearColor(0x110d14, 1);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x110d14);

  camera = new THREE.PerspectiveCamera(35, w / h, 0.5, 55);
  camera.position.set(8.8, 7.1, 10.4);

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.75, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.enablePan = false;
  controls.minDistance = 6.2;
  controls.maxDistance = 21.0;
  controls.minPolarAngle = 0.36;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.update();

  // Warm Golden-Hour Mesopotamian Sunlight + Torch Braziers + Euphrates Water Bounce
  scene.add(new THREE.HemisphereLight(0xffe3bd, 0x261e2e, 0.92));

  const babylonSun = new THREE.DirectionalLight(0xffdca8, 1.55);
  babylonSun.position.set(7, 12, 8);
  scene.add(babylonSun);

  brazierLights = [];
  const torchLight1 = new THREE.PointLight(0xffa438, 1.15, 11);
  torchLight1.position.set(2.8, 2.5, 2.8);
  scene.add(torchLight1);
  brazierLights.push(torchLight1);

  const torchLight2 = new THREE.PointLight(0xffa438, 1.15, 11);
  torchLight2.position.set(-2.8, 2.5, -2.8);
  scene.add(torchLight2);
  brazierLights.push(torchLight2);

  const riverFill = new THREE.PointLight(0x2ba0ad, 0.85, 13);
  riverFill.position.set(-3.8, 1.0, 3.8);
  scene.add(riverFill);

  const worldRoot = new THREE.Group();
  scene.add(worldRoot);
  worldRoot.add(buildMesopotamianFloorGlow());
  buildAncientBabylonZiggurat(worldRoot);
  buildTerraceStonePlanters(worldRoot);

  pixelPipeline = createPixelDitherPipeline(renderer, w, h, uiStore.pixelScale);
  handleResize();

  resizeObserver = new ResizeObserver(() => handleResize());
  resizeObserver.observe(container);

  lastFrameTime = performance.now();
  const loop = (now) => {
    animFrameId = requestAnimationFrame(loop);
    const dt = Math.min(0.08, (now - lastFrameTime) / 1000);
    lastFrameTime = now;
    const timeSec = now * 0.001;

    // Only advance seasons automatically when the player explicitly turns Auto-Grow ON
    if (store.simSpeed > 0 && store.authStatus === 'ready') {
      const interval = store.simSpeed >= 3 ? 0.9 : 2.2;
      simAccumulator += dt;
      if (simAccumulator >= interval) {
        simAccumulator = 0;
        store.stepEcosystemSeason(1);
      }
    }

    controls.update();
    animateWaterAndBraziers(dt, timeSec);
    syncPlantMeshes(now, timeSec);
    pixelPipeline.render(scene, camera, uiStore.ditherStrength);
  };
  animFrameId = requestAnimationFrame(loop);
});

onBeforeUnmount(() => {
  if (animFrameId) cancelAnimationFrame(animFrameId);
  if (resizeObserver) resizeObserver.disconnect();
  if (controls) controls.dispose();
  if (pixelPipeline) pixelPipeline.dispose();
  if (renderer) renderer.dispose();
});
</script>
