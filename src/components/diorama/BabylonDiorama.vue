<template>
  <div
    ref="containerRef"
    class="relative h-full w-full overflow-hidden touch-none cursor-grab active:cursor-grabbing"
    @pointerdown="onPointerDown"
    @pointerup="onPointerUp"
  >
    <canvas ref="canvasRef" class="block h-full w-full hg-pixel-canvas" />

    <!-- Subtle diegetic target-planting banner when placing a newly bred offspring -->
    <div
      v-if="store.plantingCandidateSlot !== null"
      class="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 z-20 hg-tablet px-4 py-2 text-center"
    >
      <div class="text-[10px] font-bold uppercase tracking-widest text-cyan-300">
        Select Any Terrace Basin on the Ziggurat to Plant Offspring
      </div>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FLOWER_PREVIEW_MAX_BYTES, FLOWER_PREVIEW_QUALITIES, FLOWER_PREVIEW_SIZE } from '../../contracts/preview.js';
import { TERRACE_PLOTS } from '../../flower/terraceEcology.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { createPixelDitherPipeline } from './pixelPostShader.js';

const store = useStore();
const uiStore = useUiStore();

const containerRef = ref(null);
const canvasRef = ref(null);

let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let pixelPipeline = null;
let resizeObserver = null;
let animFrameId = 0;

// Dynamic scene handles
const pickableTargets = [];
const basinEntries = []; // { plotIndex, group, flowerMesh, bloomPoints, ringMesh, keeperGem, lastRevision }
let waterfallDroplets = null;
let dropletMeta = [];
let pollenParticles = null;
let pollenMeta = [];
let waterlineRing = null;
let fountainSurface = null;
let hologramGroup = null;
let hologramMesh = null;
let hologramCone = null;
let lastHologramKey = '';

let pointerDownPos = { x: 0, y: 0, time: 0 };
let simAccumulator = 0;
let lastFrameTime = performance.now();

function buildRadialFloorGlow() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / (size - 1)) * 2 - 1;
      const dy = (y / (size - 1)) * 2 - 1;
      const r = Math.hypot(dx, dy);
      const falloff = Math.max(0, 1 - r);
      const intensity = Math.pow(falloff, 2.2);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(18 + intensity * 26);
      data[idx + 1] = Math.round(32 + intensity * 82);
      data[idx + 2] = Math.round(48 + intensity * 118);
      data[idx + 3] = Math.round(intensity * 235);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(17.5, 17.5), mat);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = -1.18;
  return plane;
}

function buildBabylonZigguratArchitecture(root) {
  const ivoryMat = new THREE.MeshStandardMaterial({ color: 0xdbe6ef, roughness: 0.42, metalness: 0.12, flatShading: true });
  const darkSlateMat = new THREE.MeshStandardMaterial({ color: 0x152231, roughness: 0.65, metalness: 0.25, flatShading: true });
  const sandstoneMat = new THREE.MeshStandardMaterial({ color: 0xc58d56, roughness: 0.82, metalness: 0.05, flatShading: true });
  const terracottaMat = new THREE.MeshStandardMaterial({ color: 0x8e5336, roughness: 0.85, metalness: 0.06, flatShading: true });
  const lapisMat = new THREE.MeshStandardMaterial({ color: 0x1a4c84, roughness: 0.45, metalness: 0.18, flatShading: true });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xe3a83b, roughness: 0.36, metalness: 0.52, flatShading: true });
  const cyanGlowMat = new THREE.MeshBasicMaterial({ color: 0x4be3ff });

  // 1. Bio-Pod Pedestal Base (inspired by @dmitri_builds circular white/cyan pod base)
  const lowerFoot = new THREE.Mesh(new THREE.CylinderGeometry(3.35, 3.65, 0.34, 24), ivoryMat);
  lowerFoot.position.y = -1.0;
  root.add(lowerFoot);

  const ventNeck = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.95, 0.36, 20), darkSlateMat);
  ventNeck.position.y = -0.68;
  root.add(ventNeck);

  const cyanBaseVent = new THREE.Mesh(new THREE.TorusGeometry(3.12, 0.045, 8, 36), cyanGlowMat);
  cyanBaseVent.rotation.x = Math.PI / 2;
  cyanBaseVent.position.y = -0.82;
  root.add(cyanBaseVent);

  // Main pod base collar
  const podCollar = new THREE.Mesh(new THREE.CylinderGeometry(4.62, 4.48, 0.56, 32), ivoryMat);
  podCollar.position.y = -0.24;
  root.add(podCollar);

  // Front inset telemetry pill readout on the white base rim
  const readoutBox = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.24, 0.22), darkSlateMat);
  readoutBox.position.set(0, -0.24, 4.52);
  root.add(readoutBox);
  for (let i = -2; i <= 2; i++) {
    const led = new THREE.Mesh(
      new THREE.BoxGeometry(i === 0 ? 0.28 : 0.11, 0.08, 0.06),
      i === 2 ? new THREE.MeshBasicMaterial({ color: 0xffb833 }) : cyanGlowMat,
    );
    led.position.set(i * 0.24, -0.24, 4.62);
    root.add(led);
  }

  // 2. Tier 1: Lower Sanctuary Canal & Paludarium Water Basin
  const tier1Stone = new THREE.Mesh(new THREE.CylinderGeometry(4.36, 4.44, 0.48, 12), terracottaMat);
  tier1Stone.position.y = 0.20;
  root.add(tier1Stone);

  const tier1LapisBand = new THREE.Mesh(new THREE.CylinderGeometry(4.40, 4.40, 0.14, 12), lapisMat);
  tier1LapisBand.position.y = 0.34;
  root.add(tier1LapisBand);

  // Translucent Euphrates canal water filling the lower paludarium ring
  const canalWaterMat = new THREE.MeshPhongMaterial({
    color: 0x156e8c,
    emissive: 0x0a3348,
    transparent: true,
    opacity: 0.72,
    shininess: 90,
    flatShading: true,
  });
  const canalWater = new THREE.Mesh(new THREE.CylinderGeometry(4.32, 4.32, 0.26, 24), canalWaterMat);
  canalWater.position.y = 0.36;
  root.add(canalWater);

  // Luminous cyan waterline meniscus wrapping the glass chamber
  waterlineRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.44, 0.032, 8, 48),
    new THREE.MeshBasicMaterial({ color: 0x7ef3ff, transparent: true, opacity: 0.9 }),
  );
  waterlineRing.rotation.x = Math.PI / 2;
  waterlineRing.position.y = 0.50;
  root.add(waterlineRing);

  // Subtle translucent glass cylinder enclosing the Hanging Gardens microclimate
  const glassShellMat = new THREE.MeshPhongMaterial({
    color: 0x9adfff,
    transparent: true,
    opacity: 0.07,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const glassCylinder = new THREE.Mesh(new THREE.CylinderGeometry(4.46, 4.46, 4.65, 32, 1, true), glassShellMat);
  glassCylinder.position.y = 2.35;
  root.add(glassCylinder);

  // Crisp vertical glass sheen ribs
  for (const angle of [-0.65, 2.35]) {
    const rib = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 4.6, 6),
      new THREE.MeshBasicMaterial({ color: 0xbff4ff, transparent: true, opacity: 0.22 }),
    );
    rib.position.set(Math.cos(angle) * 4.44, 2.35, Math.sin(angle) * 4.44);
    root.add(rib);
  }

  // 3. Tier 2: Hanging Arcade Ziggurat Core & Colonnade Pillars
  const tier2Core = new THREE.Mesh(new THREE.CylinderGeometry(3.05, 3.28, 1.32, 10), sandstoneMat);
  tier2Core.position.y = 1.08;
  root.add(tier2Core);

  const tier2LapisInlay = new THREE.Mesh(new THREE.CylinderGeometry(3.12, 3.16, 0.22, 10), lapisMat);
  tier2LapisInlay.position.y = 1.56;
  root.add(tier2LapisInlay);

  const tier2GoldTrim = new THREE.Mesh(new THREE.CylinderGeometry(3.14, 3.14, 0.06, 10), goldMat);
  tier2GoldTrim.position.y = 1.70;
  root.add(tier2GoldTrim);

  // Carved Babylonian arcade columns around Tier 2 perimeter
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.24, 0.24), terracottaMat);
    col.position.set(Math.cos(a) * 3.16, 1.06, Math.sin(a) * 3.16);
    col.rotation.y = -a;
    root.add(col);
  }

  // 4. Tier 3: Crown Aqueduct Ziggurat & Summit Fountain Cistern
  const tier3Core = new THREE.Mesh(new THREE.CylinderGeometry(1.86, 2.08, 1.36, 8), sandstoneMat);
  tier3Core.position.y = 2.42;
  root.add(tier3Core);

  const tier3LapisCrown = new THREE.Mesh(new THREE.CylinderGeometry(1.92, 1.96, 0.22, 8), lapisMat);
  tier3LapisCrown.position.y = 2.96;
  root.add(tier3LapisCrown);

  const tier3GoldRim = new THREE.Mesh(new THREE.CylinderGeometry(1.94, 1.94, 0.06, 8), goldMat);
  tier3GoldRim.position.y = 3.09;
  root.add(tier3GoldRim);

  // Central Summit Aqueduct Fountain Basin
  const fountainRim = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.76, 0.26, 12), lapisMat);
  fountainRim.position.y = 3.22;
  root.add(fountainRim);

  fountainSurface = new THREE.Mesh(
    new THREE.CylinderGeometry(0.58, 0.58, 0.08, 12),
    new THREE.MeshBasicMaterial({ color: 0x4be3ff }),
  );
  fountainSurface.position.y = 3.34;
  root.add(fountainSurface);

  // 5. Three Carved Stone Aqueduct Waterfall Chutes (90°, 210°, 330°)
  const waterfallAngles = [Math.PI * 0.5, Math.PI * 1.166, Math.PI * 1.833];
  const waterStreamMat = new THREE.MeshBasicMaterial({
    color: 0x62ecff,
    transparent: true,
    opacity: 0.82,
  });

  for (const wa of waterfallAngles) {
    // Upper chute (Tier 3 -> Tier 2)
    const chuteUpper = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 1.15), lapisMat);
    chuteUpper.position.set(Math.cos(wa) * 1.35, 3.12, Math.sin(wa) * 1.35);
    chuteUpper.rotation.y = -wa + Math.PI / 2;
    root.add(chuteUpper);

    const fallUpper = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.38, 0.10), waterStreamMat);
    fallUpper.position.set(Math.cos(wa) * 1.98, 2.42, Math.sin(wa) * 1.98);
    fallUpper.rotation.y = -wa + Math.PI / 2;
    root.add(fallUpper);

    // Lower chute (Tier 2 -> Tier 1 Canal)
    const chuteMid = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 1.12), lapisMat);
    chuteMid.position.set(Math.cos(wa) * 2.55, 1.76, Math.sin(wa) * 2.55);
    chuteMid.rotation.y = -wa + Math.PI / 2;
    root.add(chuteMid);

    const fallLower = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.34, 0.10), waterStreamMat);
    fallLower.position.set(Math.cos(wa) * 3.22, 1.10, Math.sin(wa) * 3.22);
    fallLower.rotation.y = -wa + Math.PI / 2;
    root.add(fallLower);
  }

  // Animated waterfall pixel droplets
  const dropCount = 96;
  const dropPositions = new Float32Array(dropCount * 3);
  dropletMeta = [];
  for (let i = 0; i < dropCount; i++) {
    const wa = waterfallAngles[i % waterfallAngles.length];
    const upper = i % 2 === 0;
    const jitter = ((i % 7) - 3) * 0.035;
    dropletMeta.push({
      angle: wa + jitter,
      upper,
      t: (i / dropCount) % 1,
      speed: 0.65 + (i % 5) * 0.12,
    });
  }
  const dropGeo = new THREE.BufferGeometry();
  dropGeo.setAttribute('position', new THREE.BufferAttribute(dropPositions, 3));
  waterfallDroplets = new THREE.Points(
    dropGeo,
    new THREE.PointsMaterial({ color: 0xcfffff, size: 0.11, transparent: true, opacity: 0.9 }),
  );
  root.add(waterfallDroplets);

  // 6. Top Bio-Pod Lid Ring & Rotating Cyan Hologram Projector (echoing @dmitri_builds!)
  const topCapRing = new THREE.Mesh(new THREE.TorusGeometry(4.46, 0.13, 10, 48), ivoryMat);
  topCapRing.rotation.x = Math.PI / 2;
  topCapRing.position.y = 4.68;
  root.add(topCapRing);

  const emitterPad = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 1.35, 32),
    new THREE.MeshBasicMaterial({ color: 0x3ee6ff, side: THREE.DoubleSide, transparent: true, opacity: 0.35 }),
  );
  emitterPad.rotation.x = -Math.PI / 2;
  emitterPad.position.y = 4.70;
  root.add(emitterPad);

  const emitterInnerRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.025, 6, 32), cyanGlowMat);
  emitterInnerRing.rotation.x = Math.PI / 2;
  emitterInnerRing.position.y = 4.71;
  root.add(emitterInnerRing);

  // Faint upward dithered hologram cone + rotating selected-specimen hologram
  hologramGroup = new THREE.Group();
  hologramGroup.position.set(0, 4.76, 0);
  hologramCone = new THREE.Mesh(
    new THREE.ConeGeometry(1.15, 1.35, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x3ee6ff,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  hologramCone.position.y = 0.62;
  hologramCone.rotation.x = Math.PI;
  hologramGroup.add(hologramCone);
  root.add(hologramGroup);

  // 7. Ambient drifting golden/cyan pollen specks inside the chamber
  const moteCount = 44;
  const motePositions = new Float32Array(moteCount * 3);
  pollenMeta = [];
  for (let i = 0; i < moteCount; i++) {
    const a = (i / moteCount) * Math.PI * 2;
    const r = 0.8 + ((i * 17) % 30) * 0.11;
    const y = 0.7 + ((i * 23) % 34) * 0.10;
    pollenMeta.push({ a, r, y, phase: i * 0.7 });
    motePositions[i * 3] = Math.cos(a) * r;
    motePositions[i * 3 + 1] = y;
    motePositions[i * 3 + 2] = Math.sin(a) * r;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  pollenParticles = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({ color: 0x9ef7ff, size: 0.08, transparent: true, opacity: 0.7 }),
  );
  root.add(pollenParticles);
}

function buildTerracePlanterBasins(root) {
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd5a06a, roughness: 0.76, flatShading: true });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x261a14, roughness: 0.95, flatShading: true });

  for (const plot of TERRACE_PLOTS) {
    const group = new THREE.Group();
    group.position.set(plot.x, plot.y, plot.z);
    root.add(group);

    // Carved stone basin rim
    const basinRim = new THREE.Mesh(
      new THREE.CylinderGeometry(plot.ledgeRadius + 0.06, plot.ledgeRadius + 0.10, 0.16, 10),
      rimMat,
    );
    basinRim.position.y = -0.06;
    basinRim.userData = { plotIndex: plot.index };
    group.add(basinRim);
    pickableTargets.push(basinRim);

    // Rich dark Mesopotamian silt disk
    const soilDisk = new THREE.Mesh(
      new THREE.CylinderGeometry(plot.ledgeRadius, plot.ledgeRadius, 0.06, 10),
      soilMat,
    );
    soilDisk.position.y = 0.0;
    soilDisk.userData = { plotIndex: plot.index };
    group.add(soilDisk);
    pickableTargets.push(soilDisk);

    // Selection / status halo ring around the basin
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x4be3ff,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(plot.ledgeRadius + 0.08, plot.ledgeRadius + 0.16, 16),
      ringMat,
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.03;
    group.add(ringMesh);

    // Floating Royal Keeper crown diamond above protected plants
    const keeperGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.09, 0),
      new THREE.MeshBasicMaterial({ color: 0xffb833 }),
    );
    keeperGem.position.y = 1.25;
    keeperGem.visible = false;
    group.add(keeperGem);

    // Live closed-2-manifold botanical mesh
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

    // Glowing floral blossom points on mature corollas
    const bloomGeo = new THREE.BufferGeometry();
    const bloomMat = new THREE.PointsMaterial({
      size: 0.14,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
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
      keeperGem,
    });
  }
}

function syncMeshesFromEcosystem(timeSec) {
  const eco = store.ecosystemRef;
  if (!eco) return;

  // Tint summit fountain cistern by dominant aqueduct chromophore
  const topSwatch = store.aqueductSummary.swatches[0];
  if (fountainSurface && topSwatch) {
    fountainSurface.material.color.setRGB(
      0.25 + topSwatch.rgb[0] * 0.75,
      0.35 + topSwatch.rgb[1] * 0.65,
      0.45 + topSwatch.rgb[2] * 0.55,
    );
  }

  const isPlantingMode = store.plantingCandidateSlot !== null;

  for (let i = 0; i < basinEntries.length; i++) {
    const entry = basinEntries[i];
    const slot = eco.slots[entry.plotIndex];
    const isSelected = store.selectedPlotIndex === entry.plotIndex;
    const isMate = store.secondaryParentPlotIndex === entry.plotIndex;

    // Selection & planting ring highlights
    if (isPlantingMode) {
      entry.ringMesh.material.color.setHex(slot.flower ? 0xffb833 : 0x2dff9e);
      entry.ringMesh.material.opacity = 0.55 + Math.sin(timeSec * 6 + i) * 0.3;
    } else if (isSelected) {
      entry.ringMesh.material.color.setHex(0x4be3ff);
      entry.ringMesh.material.opacity = 0.92;
    } else if (isMate) {
      entry.ringMesh.material.color.setHex(0xff4d8d);
      entry.ringMesh.material.opacity = 0.85;
    } else {
      entry.ringMesh.material.opacity = slot.flower ? 0.10 : 0.04;
      entry.ringMesh.material.color.setHex(0x4be3ff);
    }

    if (!slot.flower) {
      entry.flowerMesh.visible = false;
      entry.bloomPoints.visible = false;
      entry.keeperGem.visible = false;
      continue;
    }

    // Gentle real-time breeze settle
    if (store.simSpeed > 0) {
      slot.flower.tickIdlePhysics(timeSec * 1.9 + i * 0.7, 0.32);
    }

    const buffers = slot.flower.toRenderBuffers();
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

    // Update keeper floating gem above plant crown
    entry.keeperGem.visible = Boolean(slot.pinned);
    if (slot.pinned) {
      const topY = (geo.boundingSphere?.center.y || 0.6) + (geo.boundingSphere?.radius || 0.4) + 0.22;
      entry.keeperGem.position.y = topY + Math.sin(timeSec * 2.6 + i) * 0.05;
      entry.keeperGem.rotation.y = timeSec * 1.8;
    }

    // Update glowing floral bloom points
    if (buffers.bloomAnchors.length > 0) {
      const bCount = buffers.bloomAnchors.length;
      const bPos = new Float32Array(bCount * 3);
      const bCol = new Float32Array(bCount * 3);
      for (let b = 0; b < bCount; b++) {
        const anc = buffers.bloomAnchors[b];
        bPos[b * 3] = anc.x;
        bPos[b * 3 + 1] = anc.y + 0.03;
        bPos[b * 3 + 2] = anc.z;
        bCol[b * 3] = Math.min(1, anc.r * 1.35 + 0.15);
        bCol[b * 3 + 1] = Math.min(1, anc.g * 1.35 + 0.12);
        bCol[b * 3 + 2] = Math.min(1, anc.b * 1.35 + 0.15);
      }
      entry.bloomPoints.geometry.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
      entry.bloomPoints.geometry.setAttribute('color', new THREE.BufferAttribute(bCol, 3));
      entry.bloomPoints.visible = true;
    } else {
      entry.bloomPoints.visible = false;
    }
  }

  // Update Top Rotating Cyan Hologram of Selected Specimen!
  if (hologramGroup) {
    hologramGroup.visible = uiStore.hologramEnabled;
    if (uiStore.hologramEnabled) {
      const selSlot = eco.slots[store.selectedPlotIndex];
      const selEntry = basinEntries[store.selectedPlotIndex];
      if (selSlot?.flower && selEntry?.flowerMesh.visible) {
        const holoKey = `${selSlot.flower.id}:${selSlot.flower.age}:${selSlot.flower.hypergraph.faceCount}`;
        if (holoKey !== lastHologramKey) {
          lastHologramKey = holoKey;
          if (hologramMesh) {
            hologramGroup.remove(hologramMesh);
            hologramMesh.geometry.dispose();
            hologramMesh.material.dispose();
          }
          const clonedGeo = selEntry.flowerMesh.geometry.clone();
          clonedGeo.computeBoundingBox();
          const box = clonedGeo.boundingBox;
          const span = Math.max(0.5, box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z);
          const scale = 0.88 / span;

          hologramMesh = new THREE.Mesh(
            clonedGeo,
            new THREE.MeshBasicMaterial({
              color: 0x4be3ff,
              wireframe: true,
              transparent: true,
              opacity: 0.62,
            }),
          );
          hologramMesh.scale.setScalar(scale);
          hologramMesh.position.y = 0.28 - box.min.y * scale;
          hologramGroup.add(hologramMesh);
        }
        if (hologramMesh) {
          hologramMesh.visible = true;
          hologramMesh.rotation.y = timeSec * 0.85;
        }
        if (hologramCone) hologramCone.visible = true;
      } else {
        if (hologramMesh) hologramMesh.visible = false;
        if (hologramCone) hologramCone.visible = false;
      }
    }
  }
}

function animateAmbientWaterAndParticles(dt, timeSec) {
  if (waterlineRing) {
    waterlineRing.material.opacity = 0.76 + Math.sin(timeSec * 3.1) * 0.16;
  }

  if (waterfallDroplets) {
    const posAttr = waterfallDroplets.geometry.getAttribute('position');
    const arr = posAttr.array;
    for (let i = 0; i < dropletMeta.length; i++) {
      const m = dropletMeta[i];
      m.t = (m.t + dt * m.speed) % 1;
      const r = m.upper ? 1.98 + m.t * 0.12 : 3.22 + m.t * 0.16;
      const y = m.upper ? 3.10 - m.t * 1.32 : 1.75 - m.t * 1.28;
      arr[i * 3] = Math.cos(m.angle) * r;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = Math.sin(m.angle) * r;
    }
    posAttr.needsUpdate = true;
  }

  if (pollenParticles) {
    const posAttr = pollenParticles.geometry.getAttribute('position');
    const arr = posAttr.array;
    for (let i = 0; i < pollenMeta.length; i++) {
      const m = pollenMeta[i];
      const a = m.a + timeSec * 0.08;
      arr[i * 3] = Math.cos(a) * m.r;
      arr[i * 3 + 1] = m.y + Math.sin(timeSec * 1.1 + m.phase) * 0.18;
      arr[i * 3 + 2] = Math.sin(a) * m.r;
    }
    posAttr.needsUpdate = true;
  }
}

function onPointerDown(event) {
  pointerDownPos = {
    x: event.clientX,
    y: event.clientY,
    time: performance.now(),
  };
}

function onPointerUp(event) {
  const dx = event.clientX - pointerDownPos.x;
  const dy = event.clientY - pointerDownPos.y;
  const elapsed = performance.now() - pointerDownPos.time;
  if (Math.hypot(dx, dy) > 7 || elapsed > 450) return;
  if (!containerRef.value || !camera) return;

  const rect = containerRef.value.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(pickableTargets, false);
  if (hits.length > 0) {
    const plotIndex = hits[0].object?.userData?.plotIndex;
    if (Number.isInteger(plotIndex)) {
      store.selectPlot(plotIndex);
    }
  }
}

/**
 * Captures a verified 256x256 <= 32 KiB WebP portrait of the selected plant for TON DNA Store v5 minting.
 */
async function captureSelectedPortraitBlob() {
  const selEntry = basinEntries[store.selectedPlotIndex];
  if (!selEntry || !selEntry.flowerMesh.visible) {
    throw new Error('Select a living specimen on the terraces before capturing its portrait.');
  }

  const size = FLOWER_PREVIEW_SIZE;
  const offRenderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  offRenderer.setSize(size, size, false);
  offRenderer.setClearColor(0x070d14, 1);

  const offScene = new THREE.Scene();
  offScene.add(new THREE.AmbientLight(0xd8ecff, 1.05));
  const key = new THREE.DirectionalLight(0xfff4d6, 1.45);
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

  // Offset framing slightly left on wide screens so the ziggurat balances the floating right-hand HUD tablet!
  if (w >= 960) {
    camera.setViewOffset(w, h, Math.round(w * 0.13), 0, w, h);
  } else {
    camera.clearViewOffset();
  }
  camera.updateProjectionMatrix();
  pixelPipeline.setSize(w, h, uiStore.pixelScale);
}

watch(
  () => uiStore.pixelScale,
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
  renderer.setClearColor(0x070d14, 1);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070d14);

  // Studio three-quarter perspective camera (~28° downward pitch, moderate/long focal length)
  camera = new THREE.PerspectiveCamera(36, w / h, 0.5, 55);
  camera.position.set(8.6, 7.2, 10.6);

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.85, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 6.5;
  controls.maxDistance = 22.0;
  controls.minPolarAngle = 0.36;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.update();

  // Moody self-lit Babylonian oasis lighting
  scene.add(new THREE.HemisphereLight(0xaad8ff, 0x1a2636, 0.88));
  const sunLight = new THREE.DirectionalLight(0xffe7ba, 1.45);
  sunLight.position.set(6, 11, 7);
  scene.add(sunLight);

  const cyanRimLight = new THREE.PointLight(0x3ee6ff, 1.6, 14);
  cyanRimLight.position.set(0, 4.2, 0);
  scene.add(cyanRimLight);

  const canalBounce = new THREE.PointLight(0x1ea4d9, 1.1, 12);
  canalBounce.position.set(-3.5, 0.9, 3.5);
  scene.add(canalBounce);

  const worldRoot = new THREE.Group();
  scene.add(worldRoot);
  worldRoot.add(buildRadialFloorGlow());
  buildBabylonZigguratArchitecture(worldRoot);
  buildTerracePlanterBasins(worldRoot);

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

    // Continuous ecological season advancement based on simSpeed
    if (store.simSpeed > 0 && store.authStatus === 'ready') {
      const interval = store.simSpeed >= 3 ? 0.28 : 1.05;
      simAccumulator += dt;
      if (simAccumulator >= interval) {
        simAccumulator = 0;
        store.stepEcosystemSeason(1);
      }
    }

    controls.update();
    animateAmbientWaterAndParticles(dt, timeSec);
    syncMeshesFromEcosystem(timeSec);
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
