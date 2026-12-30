<template>
  <div
    ref="containerRef"
    class="relative h-full w-full overflow-hidden touch-none"
    :class="hoverCursorClass"
    :style="canvasBackdropStyle"
    @contextmenu="onContextMenu"
    @pointerdown.capture="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointerleave="onPointerLeave"
  >
    <canvas ref="canvasRef" class="block h-full w-full" />

    <!-- Subtle Editorial 2-Line Hover Pill over Modular Tiles -->
    <div
      v-if="hoveredInfo"
      class="pointer-events-none fixed z-20 ed-surface rounded-2xl px-3 py-1.5 text-[11px] sm:text-xs font-semibold max-w-[min(340px,calc(100vw-24px))] shadow-sm flex flex-col gap-0.5 leading-snug"
      :style="hoverPillStyle"
    >
      <div class="flex flex-wrap items-center gap-x-1.5">
        <span
          class="font-bold"
          :style="{ color: hoveredInfo.tone === 'blocked' ? '#c84b3a' : 'var(--ed-lapis)' }"
        >{{ hoveredInfo.title }}</span>
        <span class="opacity-40">·</span>
        <span style="color: var(--ed-text-muted)">{{ hoveredInfo.detail }}</span>
      </div>
      <div
        v-if="hoveredInfo.waterHint"
        class="inline-flex items-center self-start rounded-full px-2 py-0.5 text-[10px] sm:text-[11px] font-bold tracking-tight"
        :style="waterHintBadgeStyle"
      >
        💧 {{ hoveredInfo.waterHint }}
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FLOWER_PREVIEW_MAX_BYTES, FLOWER_PREVIEW_QUALITIES, FLOWER_PREVIEW_SIZE } from '../../contracts/preview.js';
import { Flower } from '../../flower/flower.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { getBlockDef, MAX_ELEVATION } from '../../world/blocks.js';
import { PLANT_WORLD_SCALE } from '../../world/environmentColliders.js';
import { createPlantMaterial, createPlantBloomMaterial, syncBloomPointsGeometry } from './plantMaterial.js';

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
const hoverPillStyle = computed(() => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const top = Math.max(96, Math.min(vh - 144, hoverPos.value.y - 74));
  if (vw < 520) {
    // Narrow windows with a mouse still need the target and both hint lines visible.
    return { position: 'absolute', left: '50%', bottom: '6px', width: 'calc(100% - 24px)', transform: 'translateX(-50%)' };
  }
  const left = hoverPos.value.x > vw - 356 ? Math.max(12, hoverPos.value.x - 354) : hoverPos.value.x + 14;
  return { left: `${left}px`, top: `${top}px` };
});
const waterHintBadgeStyle = computed(() => {
  const isDark = uiStore.theme === 'dark';
  const tone = hoveredInfo.value?.waterHintTone;
  if (tone === 'warn') {
    return isDark
      ? { background: 'rgba(245, 158, 11, 0.20)', color: '#fbbf24' }
      : { background: 'rgba(217, 119, 6, 0.14)', color: '#b45309' };
  }
  return isDark
    ? { background: 'rgba(45, 212, 191, 0.18)', color: '#5eead4' }
    : { background: 'rgba(13, 148, 136, 0.13)', color: '#0f766e' };
});
const canvasBackdropStyle = computed(() => {
  const tod = uiStore.timeOfDay || 'noon';
  const isDark = uiStore.theme === 'dark';
  if (tod === 'dawn') {
    return { background: isDark ? '#1b1929' : '#f3dace' };
  }
  if (tod === 'sunset') {
    return { background: isDark ? '#1d1427' : '#eac0a2' };
  }
  if (tod === 'night') {
    return { background: isDark ? '#0a0f1d' : '#101628' };
  }
  return { background: isDark ? '#171b22' : '#f5efe4' };
});
const hoverCursor = ref('grab');
const hoverCursorClass = computed(() => (
  hoverCursor.value === 'pointer'
    ? 'cursor-pointer'
    : hoverCursor.value === 'not-allowed'
      ? 'cursor-not-allowed'
      : 'cursor-grab active:cursor-grabbing'
));

import { terraceMesh, TILE_SIZE, TIER_HEIGHT, BASE_FOUNDATION } from './terraceMesh.js';

import { createRenderScale } from './renderScale.js';
import { secondsPerSeason } from '../../contracts/simSpeed.js';
import { displaySmoothing, growthEase, growthProgress, updateTissuePositions } from './tissueMotion.js';
import { terraceMaterial } from './terraceMaterial.js';
import { createGardenWaterSystem } from './waterSystem.js';
import { createSkyAtmosphere, skySunPositions } from './skyAtmosphere.js';
import {
  playBlockPlace,
  playSculpt,
  playClear,
  playUndo,
  setAmbience,
  disposeSoundscape,
  unlockAudio,
} from './soundscape.js';

const DIRECT_SCULPT_BRUSHES = new Set(['raise', 'lower', 'rotate', 'clear']);
const PLOT_Y = 0.35;
const UNLOCKED_ONLY_TOOLS = new Set(['raise', 'lower', 'rotate', 'clear', 'skybridge']);
const HYDRO_PREVIEW_BLOCKS = new Set(['aqueduct', 'canal', 'sluice', 'grove']);
const CONDUCTIVE_BLOCKS = new Set(['shrine', 'aqueduct', 'sluice', 'canal']);
const SKYBRIDGE_DEFAULT_COST = { stone: 45, pollen: 0 };

function isDirectSculptBrush(tool) {
  return Boolean(tool && DIRECT_SCULPT_BRUSHES.has(tool));
}

function isUnlockedOnlyTool(tool) {
  return Boolean(tool && UNLOCKED_ONLY_TOOLS.has(tool));
}

function isPaintableTool(tool) {
  return Boolean(tool && tool !== 'expand' && tool !== 'rotate' && tool !== 'skybridge');
}

function currentTimeOfDay() {
  return uiStore.timeOfDay || 'noon';
}

const STIMULUS_BY_TOD = (() => {
  const normXZ = (arr, lightLevel) => {
    const len = Math.hypot(arr[0], arr[2]) || 1;
    return Object.freeze({
      lightX: Number((arr[0] / len).toFixed(4)),
      lightZ: Number((arr[2] / len).toFixed(4)),
      lightLevel,
    });
  };
  return Object.freeze({
    noon: Object.freeze({ lightX: 0, lightZ: 0, lightLevel: 0.85 }),
    dawn: normXZ(skySunPositions.dawn, 0.72),
    sunset: normXZ(skySunPositions.sunset, 0.72),
    night: Object.freeze({ lightX: 0, lightZ: 0, lightLevel: 0.24 }),
  });
})();

function currentSoundEnabled() {
  return uiStore.soundEnabled !== false;
}

function isSoleUnlockedShrine(eco, tile) {
  return tile?.blockType === 'shrine'
    && !eco.tiles.some(t => t !== tile && t.unlocked && t.blockType === 'shrine');
}

const seasonTime = { value: 0 };
const hoverNdc = new THREE.Vector2();
const hoverRaycaster = new THREE.Raycaster();
let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let resizeObserver = null;
let animFrameId = 0;

let worldGroup = null;
let waterSystem = null;
let skyAtmosphere = null;
let surfaceMaterial = null;
let sharedPlantMaterial = null;
let sharedPlantBloomMaterial = null;
let currentWaterfallCount = 0;
let ambientHemi = null;
let sunLight = null;
let fillLight = null;
let rimLight = null;

let pickableMeshes = [];
const tileGroupByIndex = new Map();
const activePopAnims = new Map();
const pendingRipples = [];
let dustSystem = null;
let lastHandledBuildSeq = 0;
let isPaintingStroke = false;
const paintedTilesInStroke = new Set();
let lastPaintRayMs = 0;
let selectionFrameMesh = null;
let targetFrameGeo = null;
let targetPadGeo = null;
let targetFrameMat = null;
let targetPadMat = null;
let targetBaseOpacity = { frame: 0.85, pad: 0.14 };
let hoverRig = null;
let hoveredTileIndex = -1;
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
      hemiSky: 0xffe6bd,
      hemiGround: 0x223846,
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
    hemiSky: 0xfffdf7,
    hemiGround: 0xf0e0c6,
    sunColor: 0xfff5e4,
  };
}

function disposeFlowerHandle(handle) {
  if (!handle) return;
  handle.mesh?.removeFromParent();
  handle.bloomPoints?.removeFromParent();
  handle.mesh?.geometry?.dispose();
  if (handle.mesh?.material && handle.mesh.material !== sharedPlantMaterial) {
    handle.mesh.material.dispose();
  }
  handle.bloomPoints?.geometry?.dispose();
  if (handle.bloomPoints?.material && handle.bloomPoints.material !== sharedPlantBloomMaterial) {
    handle.bloomPoints.material.dispose();
  }
}

function disposeAllFlowerHandles() {
  for (const handle of flowerMeshByTile.values()) {
    disposeFlowerHandle(handle);
  }
  flowerMeshByTile.clear();
}

function getTimeOfDayLighting(tod = 'noon', isDark = false) {
  const mode = tod || 'noon';
  if (mode === 'dawn') {
    return {
      bg: isDark ? 0x1b1929 : 0xf3dace,
      hemiSky: isDark ? 0x9b7fa6 : 0xffe4d6,
      hemiGround: isDark ? 0x261f36 : 0xd9a896,
      hemiIntensity: isDark ? 0.84 : 0.90,
      sunColor: 0xffd1a4,
      sunIntensity: isDark ? 2.65 : 2.95,
      sunPos: skySunPositions.dawn,
      fillColor: isDark ? 0x6f68a6 : 0xe5c8df,
      fillIntensity: isDark ? 0.50 : 0.54,
      rimColor: 0xffb386,
      rimIntensity: isDark ? 0.54 : 0.48,
      exposure: isDark ? 1.04 : 1.06,
    };
  }
  if (mode === 'sunset') {
    return {
      bg: isDark ? 0x1d1427 : 0xeac0a2,
      hemiSky: isDark ? 0x8c5674 : 0xffcaa0,
      hemiGround: isDark ? 0x24172f : 0x8e5c72,
      hemiIntensity: isDark ? 0.82 : 0.87,
      sunColor: 0xffa660,
      sunIntensity: isDark ? 3.05 : 3.48,
      sunPos: skySunPositions.sunset,
      fillColor: isDark ? 0x614485 : 0xc08ab5,
      fillIntensity: isDark ? 0.52 : 0.50,
      rimColor: 0xff945c,
      rimIntensity: isDark ? 0.62 : 0.56,
      exposure: isDark ? 1.06 : 1.05,
    };
  }
  if (mode === 'night') {
    return {
      bg: isDark ? 0x0a0f1d : 0x101628,
      hemiSky: 0x879fcf,
      hemiGround: 0x414766,
      hemiIntensity: 0.98,
      sunColor: 0x94baf0,
      sunIntensity: 1.82,
      sunPos: skySunPositions.night,
      fillColor: 0x6888bd,
      fillIntensity: 0.54,
      rimColor: 0x7aaae8,
      rimIntensity: 0.52,
      exposure: 1.02,
    };
  }
  // 'noon'
  return {
    bg: isDark ? 0x171b22 : 0xf5efe4,
    hemiSky: isDark ? 0xffe6bd : 0xfffdf7,
    hemiGround: isDark ? 0x223846 : 0xf0e0c6,
    hemiIntensity: 0.94,
    sunColor: isDark ? 0xffe3b3 : 0xfff5e4,
    sunIntensity: 3.05,
    sunPos: skySunPositions.noon,
    fillColor: isDark ? 0x6ea8c9 : 0xd6eef8,
    fillIntensity: isDark ? 0.52 : 0.48,
    rimColor: isDark ? 0x7bc5dc : 0xffe9c7,
    rimIntensity: isDark ? 0.44 : 0.36,
    exposure: 1.06,
  };
}

function applyTimeOfDayLighting() {
  const isDark = uiStore.theme === 'dark';
  const tod = currentTimeOfDay();
  const cfg = getTimeOfDayLighting(tod, isDark);

  if (renderer) {
    renderer.setClearColor(cfg.bg, 1);
    renderer.toneMappingExposure = cfg.exposure;
  }
  if (scene) {
    if (!scene.background) scene.background = new THREE.Color(cfg.bg);
    else scene.background.setHex(cfg.bg);
  }
  if (ambientHemi) {
    ambientHemi.color.setHex(cfg.hemiSky);
    ambientHemi.groundColor.setHex(cfg.hemiGround);
    ambientHemi.intensity = cfg.hemiIntensity;
  }
  if (sunLight) {
    sunLight.color.setHex(cfg.sunColor);
    sunLight.intensity = cfg.sunIntensity;
    sunLight.position.set(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]);
  }
  if (fillLight) {
    fillLight.color.setHex(cfg.fillColor);
    fillLight.intensity = cfg.fillIntensity;
  }
  if (rimLight) {
    rimLight.color.setHex(cfg.rimColor);
    rimLight.intensity = cfg.rimIntensity;
  }
  surfaceMaterial?.userData?.setTimeOfDay?.(tod, isDark);
  sharedPlantMaterial?.userData?.setTimeOfDay?.(tod, isDark, cfg.sunPos);
  sharedPlantBloomMaterial?.userData?.setTimeOfDay?.(tod, isDark);
  waterSystem?.setTimeOfDay?.(tod, isDark);
  skyAtmosphere?.setTimeOfDay?.(tod, isDark);
  shadowDirty = true;
}

function syncSoundscapeAmbience() {
  const activeCount = uiStore.activeScreen === 'garden' ? currentWaterfallCount : 0;
  setAmbience(activeCount, currentSoundEnabled());
}

const MAX_DUST_PARTICLES = 96;
function createStoneDustSystem() {
  const posArr = new Float32Array(MAX_DUST_PARTICLES * 3);
  const velArr = new Float32Array(MAX_DUST_PARTICLES * 3);
  const burstArr = new Float32Array(MAX_DUST_PARTICLES * 4);
  for (let i = 0; i < MAX_DUST_PARTICLES; i++) {
    burstArr[i * 4] = -999; // startTime
    burstArr[i * 4 + 1] = 0.6; // life
    burstArr[i * 4 + 2] = 10.0; // size
    burstArr[i * 4 + 3] = 0.0; // isWater
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(posArr, 3).setUsage(THREE.DynamicDrawUsage);
  const velAttr = new THREE.BufferAttribute(velArr, 3).setUsage(THREE.DynamicDrawUsage);
  const burstAttr = new THREE.BufferAttribute(burstArr, 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aVel', velAttr);
  geo.setAttribute('aBurst', burstAttr);

  const pointScaleUniform = { value: 1.0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: seasonTime,
      uPointScale: pointScaleUniform,
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPointScale;
      attribute vec3 aVel;
      attribute vec4 aBurst; // x: startTime, y: life, z: baseSize, w: isWater

      varying float vAlpha;
      varying float vIsWater;

      void main() {
        float age = uTime - aBurst.x;
        float life = max(0.05, aBurst.y);
        if (age < 0.0 || age > life) {
          vAlpha = 0.0;
          vIsWater = aBurst.w;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        float u = age / life;
        // Dragged radial puff expanding outward & rising gently
        float drag = 1.0 - 0.55 * u;
        vec3 pos = position + aVel * (age * drag);
        pos.y += (aBurst.w > 0.5 ? -0.95 : 0.12) * age * age;
        vAlpha = smoothstep(0.0, 0.14, u) * (1.0 - smoothstep(0.32, 1.0, u)) * 0.72;
        vIsWater = aBurst.w;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        float grow = mix(0.65, 1.85, u);
        gl_PointSize = clamp(aBurst.z * grow * uPointScale, 2.0, 38.0);
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vIsWater;
      void main() {
        if (vAlpha < 0.008) discard;
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float puff = exp(-d * d * 12.0) * smoothstep(0.5, 0.06, d);
        vec3 stoneCol = vec3(0.92, 0.85, 0.73);
        vec3 aquaCol = vec3(0.62, 0.94, 0.98);
        vec3 col = mix(stoneCol, aquaCol, vIsWater);
        gl_FragColor = vec4(col, puff * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'BuildStoneDustBurst';
  points.renderOrder = 6;
  points.frustumCulled = false;

  return {
    points,
    geo,
    mat,
    posAttr,
    velAttr,
    burstAttr,
    pointScaleUniform,
    cursor: 0,
  };
}

function spawnStoneDustBurst(wx, wy, wz, isWater = false) {
  if (!dustSystem) return;
  const count = 18;
  const now = seasonTime.value;
  for (let i = 0; i < count; i++) {
    const slot = dustSystem.cursor;
    dustSystem.cursor = (dustSystem.cursor + 1) % MAX_DUST_PARTICLES;
    const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
    const r0 = 0.14 + Math.random() * 0.34;
    const spd = 0.42 + Math.random() * 0.62;
    const up = isWater ? (0.68 + Math.random() * 0.62) : (0.28 + Math.random() * 0.44);

    dustSystem.posAttr.setXYZ(slot, wx + Math.cos(angle) * r0, wy + Math.random() * 0.06, wz + Math.sin(angle) * r0);
    dustSystem.velAttr.setXYZ(slot, Math.cos(angle) * spd, up, Math.sin(angle) * spd);
    dustSystem.burstAttr.setXYZW(
      slot,
      now,
      0.48 + Math.random() * 0.34,
      isWater ? (8.5 + Math.random() * 6.5) : (12.5 + Math.random() * 8.5),
      isWater ? 1.0 : 0.0,
    );
  }
  dustSystem.posAttr.needsUpdate = true;
  dustSystem.velAttr.needsUpdate = true;
  dustSystem.burstAttr.needsUpdate = true;
}

function disposeWorld() {
  if (waterSystem) {
    waterSystem.dispose();
    waterSystem = null;
  }
  if (skyAtmosphere) {
    skyAtmosphere.dispose();
    skyAtmosphere = null;
  }
  if (!worldGroup) return;
  const resources = new Set();
  worldGroup.traverse(object => {
    if (object.geometry) resources.add(object.geometry);
    if (object.material) {
      if (Array.isArray(object.material)) {
        object.material.forEach(m => m && resources.add(m));
      } else {
        resources.add(object.material);
      }
    }
  });
  if (targetFrameGeo) resources.add(targetFrameGeo);
  if (targetPadGeo) resources.add(targetPadGeo);
  if (targetFrameMat) resources.add(targetFrameMat);
  if (targetPadMat) resources.add(targetPadMat);
  scene.remove(worldGroup);
  resources.forEach(resource => resource.dispose());
  worldGroup = null;
  targetGroup = null;
  surfaceMaterial = null;
  tileGroupByIndex.clear();
  selectionFrameMesh = null;
  targetFrameGeo = null;
  targetPadGeo = null;
  targetFrameMat = null;
  targetPadMat = null;
  hoverRig = null;
}

function buildHoverPreviewSilhouettes(pal, isDark) {
  const root = new THREE.Group();
  root.visible = false;

  const accentFillMat = new THREE.MeshBasicMaterial({
    color: pal.selectRing,
    transparent: true,
    opacity: isDark ? 0.22 : 0.18,
    depthWrite: false,
  });
  const accentEdgeMat = new THREE.LineBasicMaterial({
    color: pal.selectRing,
    transparent: true,
    opacity: isDark ? 0.90 : 0.84,
  });
  const waterFillMat = new THREE.MeshBasicMaterial({
    color: isDark ? 0x3ecae0 : 0x16a4be,
    transparent: true,
    opacity: isDark ? 0.42 : 0.36,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const foliageFillMat = new THREE.MeshBasicMaterial({
    color: isDark ? 0x4fd996 : 0x269e66,
    transparent: true,
    opacity: isDark ? 0.36 : 0.30,
    depthWrite: false,
  });

  const addPart = (parent, geo, mat = accentFillMat, x = 0, y = 0, z = 0, addEdges = true) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    if (addEdges) {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), accentEdgeMat);
      edges.position.set(x, y, z);
      parent.add(edges);
    }
    return mesh;
  };

  const shapes = {};

  // 1. Water channel silhouette (`aqueduct`, `sluice`)
  const channelGrp = new THREE.Group();
  addPart(channelGrp, new THREE.BoxGeometry(0.28, 0.22, 1.18), accentFillMat, -0.45, 0.11, 0);
  addPart(channelGrp, new THREE.BoxGeometry(0.28, 0.22, 1.18), accentFillMat, 0.45, 0.11, 0);
  addPart(channelGrp, new THREE.BoxGeometry(0.60, 0.12, 1.18), waterFillMat, 0, 0.08, 0, false);
  shapes.channel = channelGrp;

  // 2. Courtyard canal basin silhouette (`canal`)
  const canalGrp = new THREE.Group();
  addPart(canalGrp, new THREE.BoxGeometry(1.18, 0.18, 0.12), accentFillMat, 0, 0.09, -0.53);
  addPart(canalGrp, new THREE.BoxGeometry(1.18, 0.18, 0.12), accentFillMat, 0, 0.09, 0.53);
  addPart(canalGrp, new THREE.BoxGeometry(0.12, 0.18, 0.94), accentFillMat, -0.53, 0.09, 0);
  addPart(canalGrp, new THREE.BoxGeometry(0.12, 0.18, 0.94), accentFillMat, 0.53, 0.09, 0);
  const canalWater = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.94), waterFillMat);
  canalWater.rotation.x = -Math.PI / 2;
  canalWater.position.y = 0.10;
  canalGrp.add(canalWater);
  shapes.canal = canalGrp;

  // 3. Botanical grove planter silhouette (`grove`, `plant`)
  const groveGrp = new THREE.Group();
  addPart(groveGrp, new THREE.BoxGeometry(1.10, 0.14, 0.10), accentFillMat, 0, 0.07, -0.50);
  addPart(groveGrp, new THREE.BoxGeometry(1.10, 0.14, 0.10), accentFillMat, 0, 0.07, 0.50);
  addPart(groveGrp, new THREE.BoxGeometry(0.10, 0.14, 0.90), accentFillMat, -0.50, 0.07, 0);
  addPart(groveGrp, new THREE.BoxGeometry(0.10, 0.14, 0.90), accentFillMat, 0.50, 0.07, 0);
  addPart(groveGrp, new THREE.BoxGeometry(0.90, 0.08, 0.90), foliageFillMat, 0, 0.05, 0, false);
  const crown = addPart(groveGrp, new THREE.OctahedronGeometry(0.24, 0), foliageFillMat, 0, 0.34, 0, true);
  crown.scale.set(1.0, 1.25, 1.0);
  shapes.grove = groveGrp;

  // 4. Spring Shrine sanctuary silhouette (`shrine`)
  const shrineGrp = new THREE.Group();
  addPart(shrineGrp, new THREE.BoxGeometry(1.14, 0.12, 1.14), accentFillMat, 0, 0.06, 0);
  for (const sx of [-0.42, 0.42]) {
    for (const sz of [-0.42, 0.42]) {
      addPart(shrineGrp, new THREE.BoxGeometry(0.13, 0.88, 0.13), accentFillMat, sx, 0.56, sz);
    }
  }
  addPart(shrineGrp, new THREE.BoxGeometry(0.46, 0.72, 0.46), accentFillMat, 0, 0.48, 0);
  addPart(shrineGrp, new THREE.BoxGeometry(1.10, 0.22, 1.10), accentFillMat, 0, 1.11, 0);
  addPart(shrineGrp, new THREE.BoxGeometry(0.38, 0.08, 0.44), waterFillMat, 0, 0.18, 0.42, false);
  shapes.shrine = shrineGrp;

  // 5. Colonnade Pavilion silhouette (`pavilion`)
  const pavGrp = new THREE.Group();
  addPart(pavGrp, new THREE.BoxGeometry(1.14, 0.10, 1.14), accentFillMat, 0, 0.05, 0);
  for (const sx of [-0.44, 0.44]) {
    for (const sz of [-0.44, 0.44]) {
      addPart(pavGrp, new THREE.BoxGeometry(0.11, 0.88, 0.11), accentFillMat, sx, 0.54, sz);
    }
  }
  addPart(pavGrp, new THREE.BoxGeometry(1.12, 0.16, 1.12), accentFillMat, 0, 1.06, 0);
  shapes.pavilion = pavGrp;

  // 6. Monumental Pillar silhouette (`pillar`)
  const pillarGrp = new THREE.Group();
  addPart(pillarGrp, new THREE.BoxGeometry(0.56, 0.12, 0.56), accentFillMat, 0, 0.06, 0);
  addPart(pillarGrp, new THREE.CylinderGeometry(0.11, 0.15, 0.82, 8), accentFillMat, 0, 0.53, 0);
  addPart(pillarGrp, new THREE.BoxGeometry(0.38, 0.12, 0.38), accentFillMat, 0, 1.00, 0);
  shapes.pillar = pillarGrp;

  // 7. Stepped Staircase silhouette (`stair`)
  const stairGrp = new THREE.Group();
  const steps = 5;
  for (let s = 0; s < steps; s++) {
    const h = 0.10 + (s + 1) * 0.11;
    const z = -0.46 + s * 0.23;
    addPart(stairGrp, new THREE.BoxGeometry(0.96, h, 0.22), accentFillMat, 0, h * 0.5, z);
  }
  shapes.stair = stairGrp;

  // 8. Cedar Apiary silhouette (`apiary`)
  const apiaryGrp = new THREE.Group();
  addPart(apiaryGrp, new THREE.BoxGeometry(0.76, 0.10, 0.76), accentFillMat, 0, 0.05, 0);
  addPart(apiaryGrp, new THREE.BoxGeometry(0.48, 0.44, 0.48), accentFillMat, 0, 0.32, 0);
  addPart(apiaryGrp, new THREE.CylinderGeometry(0.06, 0.28, 0.22, 8), accentFillMat, 0, 0.65, 0);
  shapes.apiary = apiaryGrp;

  // 9. Plaza / modular stone deck silhouette (`plaza`)
  const plazaGrp = new THREE.Group();
  addPart(plazaGrp, new THREE.BoxGeometry(1.14, 0.12, 1.14), accentFillMat, 0, 0.06, 0);
  shapes.plaza = plazaGrp;

  // 10. Aerial hanging 2nd-tier Sky Bridge silhouette (`skybridge` — 3 tiers above base)
  const skyBridgeGrp = new THREE.Group();
  const bridgeClearance = TIER_HEIGHT * 3.0;
  for (const sx of [-0.46, 0.46]) {
    for (const sz of [-0.46, 0.46]) {
      addPart(skyBridgeGrp, new THREE.CylinderGeometry(0.055, 0.075, bridgeClearance, 8), accentFillMat, sx, bridgeClearance * 0.5, sz);
    }
  }
  // Elevated hanging deck + parapet trim
  addPart(skyBridgeGrp, new THREE.BoxGeometry(1.24, 0.18, 1.24), accentFillMat, 0, bridgeClearance + 0.09, 0);
  addPart(skyBridgeGrp, new THREE.BoxGeometry(1.24, 0.10, 0.09), accentFillMat, 0, bridgeClearance + 0.23, -0.57);
  addPart(skyBridgeGrp, new THREE.BoxGeometry(1.24, 0.10, 0.09), accentFillMat, 0, bridgeClearance + 0.23, 0.57);
  addPart(skyBridgeGrp, new THREE.BoxGeometry(0.09, 0.10, 1.06), accentFillMat, -0.57, bridgeClearance + 0.23, 0);
  addPart(skyBridgeGrp, new THREE.BoxGeometry(0.09, 0.10, 1.06), accentFillMat, 0.57, bridgeClearance + 0.23, 0);
  shapes.skybridge = skyBridgeGrp;

  for (const grp of Object.values(shapes)) {
    grp.visible = false;
    root.add(grp);
  }

  return {
    root,
    shapes,
    accentFillMat,
    accentEdgeMat,
    waterFillMat,
    foliageFillMat,
    groveCrown: crown,
  };
}

function rebuildModularArchitecture() {
  if (!scene) return;
  const eco = store.layoutPreview || store.ecosystemRef;
  if (!eco) return;

  const isDark = uiStore.theme === 'dark';
  const tod = currentTimeOfDay();
  const pal = getThemePalette(isDark);
  const todLight = getTimeOfDayLighting(tod, isDark);

  renderer.setClearColor(todLight.bg, 1);
  renderer.toneMappingExposure = todLight.exposure;
  scene.background = new THREE.Color(todLight.bg);
  if (ambientHemi) {
    ambientHemi.color.setHex(todLight.hemiSky);
    ambientHemi.groundColor.setHex(todLight.hemiGround);
    ambientHemi.intensity = todLight.hemiIntensity;
  }
  if (sunLight) {
    sunLight.color.setHex(todLight.sunColor);
    sunLight.intensity = todLight.sunIntensity;
    sunLight.position.set(todLight.sunPos[0], todLight.sunPos[1], todLight.sunPos[2]);
  }
  if (fillLight) {
    fillLight.color.setHex(todLight.fillColor);
    fillLight.intensity = todLight.fillIntensity;
  }
  if (rimLight) {
    rimLight.color.setHex(todLight.rimColor);
    rimLight.intensity = todLight.rimIntensity;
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

  const surface = terraceMaterial(seasonTime, eco.seed, isDark, tod);
  surfaceMaterial = surface;
  const showPlots = store.layoutPreview
    || (Boolean(store.activeBuildTool) && !isUnlockedOnlyTool(store.activeBuildTool))
    || store.cjmState.activeChapter?.step === 5;
  const batch = store.activeBuildTool === 'expand' ? store.expansionPlan.indices : [];
  const lockedMat = new THREE.MeshLambertMaterial({
    color: isDark ? 0x6a777d : 0xb5a98f, transparent: true, opacity: store.layoutPreview ? 0.08 : 0.15, depthWrite: false,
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
    tileGroupByIndex.set(tile.index, tileGroup);

    // Locked Outer Expansion Parcel
    if (!tile.unlocked) {
      if (!showPlots) continue;
      const height = 0.035;
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(TILE_SIZE * 0.92, height, TILE_SIZE * 0.92),
        batch.includes(tile.index) ? batchMat : lockedMat,
      );
      plate.position.y = store.activeBuildTool ? PLOT_Y : 0.06;
      plate.receiveShadow = true;
      plate.userData = { tileIndex: tile.index };
      tileGroup.add(plate);
      pickableMeshes.push(plate);
      continue;
    }

    const mesh = terraceMesh(eco, tile, pal, Boolean(eco.getSpecimenSlot(tile.index)?.flower), surface, { skipWater: true });
    tileGroup.add(mesh);
    mesh.userData.terrace = true;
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
          if (!sharedPlantMaterial) {
            sharedPlantMaterial = createPlantMaterial({
              time: seasonTime,
              timeOfDay: tod,
              isDark,
              sunPos: todLight.sunPos,
            });
          } else {
            sharedPlantMaterial.userData.setTimeOfDay?.(tod, isDark, todLight.sunPos);
          }
          if (!sharedPlantBloomMaterial) {
            sharedPlantBloomMaterial = createPlantBloomMaterial({
              time: seasonTime,
              timeOfDay: tod,
              isDark,
              pointSize: 22.0,
              attenuate: false,
            });
          } else {
            sharedPlantBloomMaterial.userData.setTimeOfDay?.(tod, isDark);
          }
          const flwGeo = new THREE.BufferGeometry();
          const flwMesh = new THREE.Mesh(flwGeo, sharedPlantMaterial);
          flwMesh.position.y = topY + 0.06;
          flwMesh.scale.setScalar(plantScale);
          flwMesh.castShadow = true;
          flwMesh.receiveShadow = true;
          flwMesh.frustumCulled = false;
          flwMesh.userData = { tileIndex: tile.index };
          tileGroup.add(flwMesh);
          pickableMeshes.push(flwMesh);

          const bloomGeo = new THREE.BufferGeometry();
          const bloomPts = new THREE.Points(bloomGeo, sharedPlantBloomMaterial);
          bloomPts.position.y = topY + 0.06;
          bloomPts.scale.setScalar(plantScale);
          bloomPts.renderOrder = 3;
          bloomPts.visible = false;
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
      opacity: 0.92,
      depthWrite: false,
    }),
  );
  selectionFrameMesh.rotation.x = -Math.PI / 2;
  selectionFrameMesh.rotation.z = Math.PI / 4;
  worldGroup.add(selectionFrameMesh);

  // Shared geometries & materials for pulsing build/planting/shrine target markers
  targetFrameGeo = new THREE.RingGeometry(0.82, 0.93, 4);
  targetFrameGeo.rotateX(-Math.PI / 2);
  targetFrameGeo.rotateY(Math.PI / 4);
  targetPadGeo = new THREE.PlaneGeometry(1.16, 1.16);
  targetPadGeo.rotateX(-Math.PI / 2);
  targetFrameMat = new THREE.MeshBasicMaterial({
    color: pal.selectRing,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  targetPadMat = new THREE.MeshBasicMaterial({
    color: pal.selectRing,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  targetGroup = new THREE.Group();
  worldGroup.add(targetGroup);

  // Reusable 3D Hover Highlight Frame & Placement Preview Pad (zero per-frame allocations)
  const hoverGroup = new THREE.Group();
  hoverGroup.visible = false;
  const hoverFrameMat = new THREE.MeshBasicMaterial({
    color: pal.selectRing,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const hoverFrame = new THREE.Mesh(new THREE.RingGeometry(0.80, 0.95, 4), hoverFrameMat);
  hoverFrame.rotation.x = -Math.PI / 2;
  hoverFrame.rotation.z = Math.PI / 4;
  hoverGroup.add(hoverFrame);

  const hoverPadMat = new THREE.MeshBasicMaterial({
    color: pal.selectRing,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const hoverPad = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 1.18), hoverPadMat);
  hoverPad.rotation.x = -Math.PI / 2;
  hoverGroup.add(hoverPad);

  const ghostBoxGeo = new THREE.BoxGeometry(TILE_SIZE, 1, TILE_SIZE);
  const hoverGhostFillMat = new THREE.MeshBasicMaterial({
    color: pal.selectRing,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  const hoverGhostFill = new THREE.Mesh(ghostBoxGeo, hoverGhostFillMat);
  hoverGhostFill.visible = false;
  hoverGroup.add(hoverGhostFill);

  const hoverGhostEdgesMat = new THREE.LineBasicMaterial({
    color: pal.selectRing,
    transparent: true,
    depthTest: false, depthWrite: false,
    opacity: 0.86,
  });
  const hoverGhostEdges = new THREE.LineSegments(new THREE.EdgesGeometry(ghostBoxGeo), hoverGhostEdgesMat);
  hoverGhostEdges.visible = false;
  hoverGroup.add(hoverGhostEdges);

  const hoverSilhouettes = buildHoverPreviewSilhouettes(pal, isDark);
  hoverGroup.add(hoverSilhouettes.root);

  worldGroup.add(hoverGroup);

  // Reusable animated 3D glowing aqua flow direction arc (shows water feed from neighbor into hovered tile)
  const flowArrowGroup = new THREE.Group();
  flowArrowGroup.visible = false;
  const flowArcSegments = 18;
  const flowLinePos = new Float32Array((flowArcSegments + 1) * 3);
  const flowLineGeo = new THREE.BufferGeometry();
  flowLineGeo.setAttribute('position', new THREE.BufferAttribute(flowLinePos, 3).setUsage(THREE.DynamicDrawUsage));
  const flowLineMat = new THREE.LineBasicMaterial({
    color: isDark ? 0x5aeaff : 0x16b5d6,
    transparent: true,
    opacity: 0.78,
  });
  const flowLine = new THREE.Line(flowLineGeo, flowLineMat);
  flowLine.renderOrder = 6;
  flowArrowGroup.add(flowLine);

  const flowBeadGeo = new THREE.SphereGeometry(0.056, 8, 6);
  const flowBeadMat = new THREE.MeshBasicMaterial({
    color: isDark ? 0x8af5ff : 0x22d3ee,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const flowBeads = [];
  for (let b = 0; b < 6; b++) {
    const bead = new THREE.Mesh(flowBeadGeo, flowBeadMat);
    bead.renderOrder = 7;
    flowArrowGroup.add(bead);
    flowBeads.push(bead);
  }

  const flowHeadGeo = new THREE.ConeGeometry(0.10, 0.25, 8);
  flowHeadGeo.rotateX(Math.PI * 0.5);
  const flowHeadMat = new THREE.MeshBasicMaterial({
    color: isDark ? 0xa5f8ff : 0x14b8d4,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const flowHead = new THREE.Mesh(flowHeadGeo, flowHeadMat);
  flowHead.renderOrder = 7;
  flowArrowGroup.add(flowHead);
  worldGroup.add(flowArrowGroup);

  hoverRig = {
    group: hoverGroup,
    frame: hoverFrame,
    frameMat: hoverFrameMat,
    pad: hoverPad,
    padMat: hoverPadMat,
    ghostFill: hoverGhostFill,
    ghostFillMat: hoverGhostFillMat,
    ghostEdges: hoverGhostEdges,
    ghostEdgesMat: hoverGhostEdgesMat,
    silhouettes: hoverSilhouettes,
    flowArrow: {
      group: flowArrowGroup,
      line: flowLine,
      linePos: flowLinePos,
      segments: flowArcSegments,
      beads: flowBeads,
      head: flowHead,
      active: false,
      from: new THREE.Vector3(),
      ctrl: new THREE.Vector3(),
      to: new THREE.Vector3(),
    },
    valid: true,
    activeBuild: false,
  };

  waterSystem = createGardenWaterSystem(eco, seasonTime, isDark, tod);
  worldGroup.add(waterSystem.group);
  currentWaterfallCount = waterSystem.waterfallCount || 0;
  if (pendingRipples.length > 0) {
    for (const r of pendingRipples) {
      waterSystem.triggerRipple(r.wx, r.wz, r.strength);
    }
    pendingRipples.length = 0;
  }
  syncSoundscapeAmbience();

  skyAtmosphere = createSkyAtmosphere(eco, seasonTime, isDark, tod);
  worldGroup.add(skyAtmosphere.group);
  if (camera && renderer) {
    const pointScale = Math.max(0.75, Math.min(3.0, Math.sqrt(camera.zoom))) * (renderer.getPixelRatio() || 1);
    waterSystem.setPointScale(pointScale);
    skyAtmosphere.setPointScale(pointScale);
    if (dustSystem) dustSystem.pointScaleUniform.value = pointScale;
  }

  builtTargetSig = '';
  shadowDirty = true;
  syncHoverRig(eco);
}

const BLOCK_PREVIEW_HEIGHT = {
  shrine: 1.24,
  pavilion: 1.14,
  pillar: 1.06,
  apiary: 0.72,
  stair: 0.56,
  grove: 0.22,
  aqueduct: 0.22,
  sluice: 0.24,
  canal: 0.20,
  plaza: 0.14,
};

function canAffordCost(cost) {
  if (!cost) return true;
  return (store.resources.stone || 0) >= (cost.stone || 0)
    && (store.resources.pollen || 0) >= (cost.pollen || 0);
}

function formatCostShort(cost) {
  const parts = [];
  if (cost?.stone) parts.push(`${cost.stone} Stone`);
  if (cost?.pollen) parts.push(`${cost.pollen} Pollen`);
  return parts.length ? parts.join(' · ') : 'Free';
}

function evaluateTileInteraction(eco, tileIndex) {
  const tile = eco?.tiles?.[tileIndex];
  if (!tile) return null;
  const slot = eco.getSpecimenSlot(tileIndex);
  const def = getBlockDef(tile.blockType);

  if (store.pendingPlantNodeId) {
    if (eco.canPlant(tileIndex)) {
      return {
        valid: true, mode: 'plant', activeBuild: true, ghostH: 0.42, showPlinth: false, previewKind: 'grove',
        title: 'Plant Here · Empty Grove',
        detail: `Tier ${tile.elevation + 1} · ${Math.round(tile.irrigation * 100)}% Water · Click to sow`,
      };
    }
    return {
      valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
      title: slot?.flower ? `${slot.flower.name} (Occupied)` : def.name,
      detail: !tile.unlocked ? 'Locked parcel · Requires empty Grove' : slot?.flower ? 'Occupied Grove · Choose an empty Grove' : 'Requires an empty Grove bed',
    };
  }

  if (store.activeBuildTool === 'expand') {
    if (!tile.unlocked) {
      const price = eco.parcelCost(tileIndex);
      const affordable = canAffordCost(price);
      return {
        valid: affordable, mode: affordable ? 'expand' : 'blocked', activeBuild: true,
        ghostH: 0, showPlinth: true, previewKind: 'plaza',
        title: `Unlock Parcel (${tile.x + 1},${tile.z + 1})`,
        detail: affordable
          ? `Tier ${tile.elevation + 1} · ${formatCostShort(price)} · Click to unlock`
          : `Needs ${formatCostShort(price)}`,
      };
    }
    return {
      valid: true, mode: 'inspect', activeBuild: false, ghostH: 0, showPlinth: false, previewKind: null,
      title: def.name,
      detail: `Tier ${tile.elevation + 1} · Already unlocked`,
    };
  }

  if (tile.unlocked && ['raise','lower'].includes(store.activeBuildTool)) {
    const next = tile.elevation + (store.activeBuildTool === 'raise' ? 1 : -1);
    if (eco.tiles.some(t => t.unlocked && t.x === tile.x && t.z === tile.z && t.elevation === next)) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false,
        title: 'Occupied tier', detail: 'Another terrace occupies this height',
      };
    }
  }

  if (store.activeBuildTool === 'raise') {
    if (!tile.unlocked) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: `Locked Parcel (${tile.x + 1},${tile.z + 1})`,
        detail: 'Unlock parcel before raising terrace',
      };
    }
    if (tile.elevation >= MAX_ELEVATION) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: 'Max Elevation Reached',
        detail: `Tier ${tile.elevation + 1} · Highest sky terrace`,
      };
    }
    const affordable = canAffordCost({ stone: 20 });
    return {
      valid: affordable, mode: affordable ? 'raise' : 'blocked', activeBuild: true,
      ghostH: affordable ? TIER_HEIGHT : 0, showPlinth: false, previewKind: null,
      elevPreview: affordable ? 'raise' : null,
      title: affordable ? 'Raise Terrace' : 'Needs 20 Stone',
      detail: affordable ? '+1 Tier · 20 Stone' : 'Raise Terrace · +1 Tier · 20 Stone',
    };
  }

  if (store.activeBuildTool === 'lower') {
    if (!tile.unlocked) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: `Locked Parcel (${tile.x + 1},${tile.z + 1})`,
        detail: 'Unlock parcel before lowering terrace',
      };
    }
    if (tile.elevation <= 0) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: 'Lowest Sky Tier',
        detail: 'Tier 1 · Cannot lower further',
      };
    }
    const affordable = canAffordCost({ stone: 20 });
    return {
      valid: affordable, mode: affordable ? 'lower' : 'blocked', activeBuild: true,
      ghostH: affordable ? TIER_HEIGHT : 0, showPlinth: false, previewKind: null,
      elevPreview: affordable ? 'lower' : null,
      title: affordable ? 'Lower Terrace' : 'Needs 20 Stone',
      detail: affordable ? '-1 Tier · 20 Stone' : 'Lower Terrace · -1 Tier · 20 Stone',
    };
  }

  if (store.activeBuildTool === 'rotate') {
    if (!tile.unlocked) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: `Locked Parcel (${tile.x + 1},${tile.z + 1})`,
        detail: 'Unlock parcel before rotating',
      };
    }
    if (tile.blockType === 'plaza') {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: def.name,
        detail: 'Open Terrace has no directional facing',
      };
    }
    return {
      valid: true, mode: 'rotate', activeBuild: true,
      ghostH: BLOCK_PREVIEW_HEIGHT[tile.blockType] || 0.3, showPlinth: false, previewKind: tile.blockType,
      title: `Rotate ${def.name}`,
      detail: 'Rotate 90° · Free',
    };
  }

  if (store.activeBuildTool === 'clear') {
    if (!tile.unlocked) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: `Locked Parcel (${tile.x + 1},${tile.z + 1})`,
        detail: 'Parcel is locked',
      };
    }
    if (tile.blockType === 'plaza') {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: def.name,
        detail: 'Already cleared to Open Terrace',
      };
    }
    if (slot?.flower) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: `Blocked · ${slot.flower.name}`,
        detail: 'Remove plant before clearing Grove',
      };
    }
    if (isSoleUnlockedShrine(eco, tile)) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: 'Blocked · Sole Spring Shrine',
        detail: 'Build another Spring Shrine before clearing this one',
      };
    }
    return {
      valid: true, mode: 'clear', activeBuild: true,
      ghostH: 0, showPlinth: false, previewKind: 'plaza',
      title: 'Clear to Open Terrace',
      detail: '+50% Stone refund',
    };
  }

  if (store.activeBuildTool === 'skybridge') {
    if (!tile.unlocked) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: `Locked Parcel (${tile.x + 1},${tile.z + 1})`,
        detail: 'Unlock parcel before adding a Sky Bridge',
      };
    }
    const canBridge = typeof eco.canAddSkyBridge === 'function'
      ? Boolean(eco.canAddSkyBridge(tileIndex))
      : tile.elevation + 3 <= MAX_ELEVATION;
    const bridgeDef = getBlockDef('skybridge');
    const cost = bridgeDef?.id === 'skybridge' ? bridgeDef.cost : SKYBRIDGE_DEFAULT_COST;
    const affordable = canAffordCost(cost);
    if (!canBridge) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: 'Sky Bridge Unavailable',
        detail: `Tier ${tile.elevation + 1} · Needs 3 tiers of clear airspace`,
      };
    }
    return {
      valid: affordable, mode: affordable ? 'skybridge' : 'blocked', activeBuild: true,
      ghostH: 0, showPlinth: false, previewKind: affordable ? 'skybridge' : null,
      title: affordable ? 'Build Sky Bridge' : 'Needs More Stone',
      detail: affordable
        ? `Aerial Tier ${tile.elevation + 4} · ${formatCostShort(cost)}`
        : `Needs ${formatCostShort(cost)}`,
    };
  }

  if (store.activeBuildTool) {
    const toolDef = getBlockDef(store.activeBuildTool);
    const levelLocked = toolDef.unlockLevel > store.sanctuaryLevel;
    const hydroPreview = HYDRO_PREVIEW_BLOCKS.has(toolDef.id)
      ? eco.previewBlockPlacement?.(tileIndex, toolDef.id)
      : null;
    const waterHint = hydroPreview?.waterHint || '';
    const waterHintTone = waterHint
      ? ((hydroPreview.isWaterBlock ? hydroPreview.willConnectWater : hydroPreview.willIrrigate) ? 'good' : 'warn')
      : null;
    const flowFrom = hydroPreview?.flowFrom || null;

    if (!tile.unlocked) {
      const price = eco.parcelCost(tileIndex);
      const total = {
        stone: (price.stone || 0) + (toolDef.cost?.stone || 0),
        pollen: (price.pollen || 0) + (toolDef.cost?.pollen || 0),
      };
      const ok = !levelLocked && canAffordCost(total);
      return {
        valid: ok, mode: ok ? 'build' : 'blocked', activeBuild: true,
        ghostH: BLOCK_PREVIEW_HEIGHT[toolDef.id] || 0.35, showPlinth: true, previewKind: toolDef.id,
        waterHint: ok ? waterHint : '',
        waterHintTone: ok ? waterHintTone : null,
        flowFrom: ok ? flowFrom : null,
        title: ok ? `Unlock + ${toolDef.id}` : `Locked · ${toolDef.id}`,
        detail: levelLocked
          ? `Land ${formatCostShort(price)} · Requires Lv ${toolDef.unlockLevel}`
          : ok
            ? `Land ${formatCostShort(price)} · Total ${formatCostShort(total)}`
            : `Land ${formatCostShort(price)} · Need ${formatCostShort(total)}`,
      };
    }
    if (tile.blockType === toolDef.id) {
      return {
        valid: true, mode: 'rotate', activeBuild: true,
        ghostH: BLOCK_PREVIEW_HEIGHT[toolDef.id] || 0.3, showPlinth: false, previewKind: toolDef.id,
        title: `Rotate ${toolDef.name}`,
        detail: `Tier ${tile.elevation + 1} · Free · Click to rotate`,
      };
    }
    if (slot?.flower) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: `Blocked · ${slot.flower.name}`,
        detail: 'Remove plant before replacing its Grove',
      };
    }
    if (tile.blockType === 'shrine' && toolDef.id !== 'shrine' && isSoleUnlockedShrine(eco, tile)) {
      return {
        valid: false, mode: 'blocked', activeBuild: true, ghostH: 0, showPlinth: false, previewKind: null,
        title: 'Blocked · Sole Spring Shrine',
        detail: 'Build another Spring Shrine before replacing this one',
      };
    }
    const ok = !levelLocked && canAffordCost(toolDef.cost);
    return {
      valid: ok, mode: ok ? 'build' : 'blocked', activeBuild: true,
      ghostH: BLOCK_PREVIEW_HEIGHT[toolDef.id] || 0.35, showPlinth: false, previewKind: toolDef.id,
      waterHint: ok ? waterHint : '',
      waterHintTone: ok ? waterHintTone : null,
      flowFrom: ok ? flowFrom : null,
      title: ok ? `Build ${toolDef.name}` : `Cannot Build ${toolDef.name}`,
      detail: levelLocked
        ? `Unlocks at LVL 0${toolDef.unlockLevel}`
        : ok
          ? `Tier ${tile.elevation + 1} · ${formatCostShort(toolDef.cost)}`
          : `Needs ${formatCostShort(toolDef.cost)}`,
    };
  }

  if (store.gardenView === 'build') {
    if (!tile.unlocked) {
      const price = eco.parcelCost(tileIndex);
      return {
        valid: canAffordCost(price), mode: canAffordCost(price) ? 'expand' : 'blocked', activeBuild: true,
        ghostH: 0, showPlinth: true, previewKind: 'plaza',
        title: `Locked Parcel (${tile.x + 1},${tile.z + 1})`,
        detail: `Tier ${tile.elevation + 1} · ${formatCostShort(price)}`,
      };
    }
    return {
      valid: true, mode: 'select', activeBuild: true, ghostH: 0.16, showPlinth: false, previewKind: null,
      title: slot?.flower ? `${slot.flower.name} · ${def.name}` : def.name,
      detail: `Tier ${tile.elevation + 1} · Click to sculpt height or inspect`,
    };
  }

  // Standard garden exploration hover
  if (!tile.unlocked) {
    return {
      valid: true, mode: 'inspect', activeBuild: false, ghostH: 0, showPlinth: false,
      title: `Locked Parcel (${tile.x + 1},${tile.z + 1})`,
      detail: 'Click to inspect unlock cost',
    };
  }
  const isShrine = tile.blockType === 'shrine';
  return {
    valid: true, mode: 'inspect', activeBuild: false, ghostH: 0, showPlinth: false,
    title: slot?.flower
      ? slot.flower.name
      : isShrine
        ? `${def.name} · ${eco.getShrineContext(tileIndex).title}`
        : def.name,
    detail: isShrine
      ? `Tier ${tile.elevation + 1} · Tap to control spring chemistry`
      : `Tier ${tile.elevation + 1} · ${Math.round(tile.irrigation * 100)}% Water`,
  };
}

function getBuildAccentColor(mode, isDark, previewKind = null) {
  if (mode === 'blocked') return isDark ? 0xf26d5b : 0xd94b3d;
  if (mode === 'clear') return isDark ? 0xee7c5c : 0xc85538;
  if (mode === 'raise') return isDark ? 0xf5c85c : 0xc98a20;
  if (mode === 'lower') return isDark ? 0xe6a85a : 0xb57628;
  if (mode === 'plant' || previewKind === 'grove') return isDark ? 0x5ee0a8 : 0x229965;
  if (previewKind === 'aqueduct' || previewKind === 'sluice' || previewKind === 'canal') {
    return isDark ? 0x4cd8f2 : 0x1692b4;
  }
  if (mode === 'expand') return isDark ? 0x6ae0cc : 0x269987;
  if (mode === 'skybridge' || previewKind === 'skybridge') return isDark ? 0x74c6ff : 0x2c66c8;
  if (mode === 'shrine') return isDark ? 0x52d4f0 : 0x1b92b0;
  if (mode === 'rotate') return isDark ? 0xf2c86b : 0xc9822b;
  if (previewKind === 'shrine' || previewKind === 'pavilion' || previewKind === 'pillar' || previewKind === 'stair' || previewKind === 'apiary') {
    return isDark ? 0xf4c862 : 0xc68826;
  }
  return isDark ? 0xf0c164 : 0x2460b0;
}

const PREVIEW_SHAPE_KEY = {
  aqueduct: 'channel',
  sluice: 'channel',
  canal: 'canal',
  grove: 'grove',
  shrine: 'shrine',
  pavilion: 'pavilion',
  pillar: 'pillar',
  stair: 'stair',
  apiary: 'apiary',
  plaza: 'plaza',
  skybridge: 'skybridge',
};

const FACING_Y_ROTATION = [Math.PI, Math.PI * 0.5, 0, -Math.PI * 0.5];

function syncHoverRig(eco) {
  if (!hoverRig) return;
  if (hoveredTileIndex < 0 || store.caring || store.controllingShrine || store.layoutPreview || !eco) {
    hoverRig.group.visible = false;
    if (hoverRig.flowArrow) {
      hoverRig.flowArrow.active = false;
      hoverRig.flowArrow.group.visible = false;
    }
    hoverCursor.value = 'grab';
    return;
  }
  const tile = eco.tiles[hoveredTileIndex];
  const evalState = evaluateTileInteraction(eco, hoveredTileIndex);
  if (!tile || !evalState) {
    hoverRig.group.visible = false;
    if (hoverRig.flowArrow) {
      hoverRig.flowArrow.active = false;
      hoverRig.flowArrow.group.visible = false;
    }
    hoverCursor.value = 'grab';
    return;
  }

  const isDark = uiStore.theme === 'dark';
  const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
  const wx = tile.x * TILE_SIZE - halfOffset;
  const wz = tile.z * TILE_SIZE - halfOffset;
  const plannedTopY = BASE_FOUNDATION + tile.elevation * TIER_HEIGHT;
  const surfaceY = tile.unlocked ? plannedTopY : (store.activeBuildTool ? plannedTopY : 0.12);
  const accent = store.gardenView === 'build'
    ? (evalState.valid ? 0x37e6c1 : 0xff807b)
    : getBuildAccentColor(evalState.mode, isDark, evalState.previewKind);

  hoverRig.group.visible = true;
  hoverRig.group.position.set(wx, 0, wz);
  const frameY = evalState.elevPreview === 'raise'
    ? surfaceY + TIER_HEIGHT + 0.06
    : evalState.elevPreview === 'lower'
      ? Math.max(0.08, surfaceY - TIER_HEIGHT + 0.06)
      : surfaceY + 0.135;
  hoverRig.frame.position.y = frameY;
  hoverRig.pad.position.y = surfaceY + 0.125;
  hoverRig.frameMat.color.setHex(accent);
  hoverRig.padMat.color.setHex(accent);
  hoverRig.frameMat.opacity = evalState.activeBuild ? 0.96 : 0.62;
  hoverRig.padMat.opacity = evalState.activeBuild ? (evalState.valid ? 0.24 : 0.28) : 0.08;
  hoverRig.valid = evalState.valid;
  hoverRig.activeBuild = evalState.activeBuild;

  // Modular 3D silhouette preview matching the selected block type + foundation plinth when unlocking
  const sil = hoverRig.silhouettes;
  const shapeKey = evalState.activeBuild && evalState.valid && evalState.previewKind
    ? PREVIEW_SHAPE_KEY[evalState.previewKind]
    : null;
  const showPlinth = evalState.activeBuild && evalState.valid && evalState.showPlinth;
  const showElevBox = evalState.activeBuild && evalState.valid && Boolean(evalState.elevPreview);
  const showGenericBox = evalState.activeBuild && evalState.valid && !shapeKey && evalState.ghostH > 0;

  if (sil) {
    sil.root.visible = Boolean(shapeKey);
    if (shapeKey) {
      sil.root.position.y = plannedTopY + 0.03;
      const previewFacing = evalState.mode === 'rotate' ? ((tile.facing + 1) & 3) : (tile.facing & 3);
      sil.root.rotation.y = FACING_Y_ROTATION[previewFacing];
      sil.accentFillMat.color.setHex(accent);
      sil.accentEdgeMat.color.setHex(accent);
      for (const [k, grp] of Object.entries(sil.shapes)) {
        grp.visible = k === shapeKey;
      }
    }
  }

  const showGhostBox = showPlinth || showElevBox || showGenericBox;
  hoverRig.ghostFill.visible = showGhostBox;
  hoverRig.ghostEdges.visible = showGhostBox;
  if (showGhostBox) {
    let baseY = surfaceY + 0.06;
    let totalH = evalState.ghostH;
    if (showPlinth) {
      baseY = 0.02;
      totalH = Math.max(0.2, plannedTopY - 0.02);
    } else if (evalState.elevPreview === 'raise') {
      baseY = surfaceY + 0.02;
      totalH = TIER_HEIGHT;
    } else if (evalState.elevPreview === 'lower') {
      baseY = Math.max(0.04, surfaceY - TIER_HEIGHT);
      totalH = Math.max(0.18, surfaceY - baseY);
    }
    const midY = baseY + totalH * 0.5;
    hoverRig.ghostFill.position.y = midY;
    hoverRig.ghostFill.scale.set(1, totalH, 1);
    hoverRig.ghostEdges.position.y = midY;
    hoverRig.ghostEdges.scale.set(1, totalH, 1);
    hoverRig.ghostFillMat.color.setHex(accent);
    hoverRig.ghostEdgesMat.color.setHex(accent);
    hoverRig.ghostFillMat.opacity = evalState.elevPreview === 'raise'
      ? (isDark ? 0.22 : 0.18)
      : (isDark ? 0.14 : 0.12);
    hoverRig.ghostEdgesMat.opacity = isDark ? 0.88 : 0.82;
  }

  if (store.gardenView === 'build') {
    const above = evalState.elevPreview === 'raise' || evalState.mode === 'build'
      || (evalState.mode === 'blocked' && store.activeBuildTool && !isUnlockedOnlyTool(store.activeBuildTool));
    const base = above ? surfaceY : Math.max(0, surfaceY - TIER_HEIGHT);
    const height = above ? TIER_HEIGHT : surfaceY - base;
    hoverRig.ghostEdges.visible = true;
    hoverRig.ghostEdges.position.y = base + height / 2;
    hoverRig.ghostEdges.scale.set(1, height, 1);
    hoverRig.ghostEdgesMat.color.setHex(accent);
    hoverRig.ghostEdges.renderOrder = 20;
  }
  // Animated 3D glowing aqua flow arc from feeding neighbor into hovered water/grove tile
  const fa = hoverRig.flowArrow;
  if (fa) {
    const ff = evalState.activeBuild ? evalState.flowFrom : null;
    if (ff && Number.isFinite(ff.x) && Number.isFinite(ff.z)) {
      const fromX = ff.x * TILE_SIZE - halfOffset;
      const fromZ = ff.z * TILE_SIZE - halfOffset;
      const fromElev = Number.isFinite(ff.elevation) ? ff.elevation : tile.elevation;
      const fromY = BASE_FOUNDATION + fromElev * TIER_HEIGHT + 0.24;
      const toY = plannedTopY + 0.24;
      fa.from.set(fromX, fromY, fromZ);
      fa.to.set(wx, toY, wz);
      fa.ctrl.set(
        (fromX + wx) * 0.5,
        Math.max(fromY, toY) + 0.56,
        (fromZ + wz) * 0.5,
      );
      const segs = fa.segments;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const inv = 1 - u;
        fa.linePos[i * 3] = inv * inv * fa.from.x + 2 * inv * u * fa.ctrl.x + u * u * fa.to.x;
        fa.linePos[i * 3 + 1] = inv * inv * fa.from.y + 2 * inv * u * fa.ctrl.y + u * u * fa.to.y;
        fa.linePos[i * 3 + 2] = inv * inv * fa.from.z + 2 * inv * u * fa.ctrl.z + u * u * fa.to.z;
      }
      fa.line.geometry.attributes.position.needsUpdate = true;
      fa.active = true;
      fa.group.visible = true;
    } else {
      fa.active = false;
      fa.group.visible = false;
    }
  }

  hoverCursor.value = evalState.activeBuild
    ? (evalState.valid ? 'pointer' : 'not-allowed')
    : 'pointer';
}

function updateTargets(eco) {
  if (!targetGroup || !targetFrameGeo || !targetPadGeo || !targetFrameMat || !targetPadMat) return;
  const isDark = uiStore.theme === 'dark';
  const expandBatch = store.activeBuildTool === 'expand' ? store.expansionPlan.indices.join(',') : '';
  const shrineKey = store.controllingShrine ? `shrine:${store.selectedTileIndex}:${store.simRevision}` : '';
  const buildKey = store.activeBuildTool ? `build:${store.activeBuildTool}:${expandBatch}:${store.simRevision}` : '';
  const sig = store.pendingPlantNodeId
    ? `plant:${store.simRevision}:${isDark}`
    : `${shrineKey || buildKey || 'idle'}:${isDark}`;
  if (sig === builtTargetSig) return;
  builtTargetSig = sig;
  targetGroup.clear();
  if (store.layoutPreview) return;

  const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
  const addTargetMarker = (tile, yOverride = null) => {
    const wx = tile.x * TILE_SIZE - halfOffset;
    const wz = tile.z * TILE_SIZE - halfOffset;
    const y = yOverride !== null ? yOverride : BASE_FOUNDATION + tile.elevation * TIER_HEIGHT + 0.12;
    const frame = new THREE.Mesh(targetFrameGeo, targetFrameMat);
    frame.position.set(wx, y + 0.008, wz);
    targetGroup.add(frame);
    const pad = new THREE.Mesh(targetPadGeo, targetPadMat);
    pad.position.set(wx, y, wz);
    targetGroup.add(pad);
  };

  if (store.controllingShrine) {
    const col = getBuildAccentColor('shrine', isDark);
    targetFrameMat.color.setHex(col);
    targetPadMat.color.setHex(col);
    targetBaseOpacity = { frame: 0.9, pad: 0.14 };
    const fedGroves = eco.getShrineFedGroves ? eco.getShrineFedGroves(store.selectedTileIndex) : [];
    for (const tile of fedGroves) addTargetMarker(tile);
    return;
  }

  if (store.pendingPlantNodeId) {
    const col = getBuildAccentColor('plant', isDark);
    targetFrameMat.color.setHex(col);
    targetPadMat.color.setHex(col);
    targetBaseOpacity = { frame: 0.94, pad: 0.20 };
    for (const tile of eco.tiles) {
      if (eco.canPlant(tile.index)) addTargetMarker(tile);
    }
    return;
  }

  if (store.activeBuildTool === 'expand') {
    const col = getBuildAccentColor('expand', isDark);
    targetFrameMat.color.setHex(col);
    targetPadMat.color.setHex(col);
    targetBaseOpacity = { frame: 0.92, pad: 0.18 };
    const planned = new Set(store.expansionPlan.indices);
    for (const tile of eco.tiles) {
      if (!tile.unlocked && planned.has(tile.index)) {
        addTargetMarker(tile, PLOT_Y + 0.04);
      }
    }
    return;
  }

  if (store.activeBuildTool === 'raise') {
    const col = getBuildAccentColor('raise', isDark);
    targetFrameMat.color.setHex(col);
    targetPadMat.color.setHex(col);
    targetBaseOpacity = { frame: 0.90, pad: 0.16 };
    for (const tile of eco.tiles) {
      if (tile.unlocked && tile.elevation < MAX_ELEVATION) addTargetMarker(tile);
    }
    return;
  }

  if (store.activeBuildTool === 'lower') {
    const col = getBuildAccentColor('lower', isDark);
    targetFrameMat.color.setHex(col);
    targetPadMat.color.setHex(col);
    targetBaseOpacity = { frame: 0.88, pad: 0.15 };
    for (const tile of eco.tiles) {
      if (tile.unlocked && tile.elevation > 0) addTargetMarker(tile);
    }
    return;
  }

  if (store.activeBuildTool === 'rotate') {
    const col = getBuildAccentColor('rotate', isDark);
    targetFrameMat.color.setHex(col);
    targetPadMat.color.setHex(col);
    targetBaseOpacity = { frame: 0.88, pad: 0.15 };
    for (const tile of eco.tiles) {
      if (tile.unlocked && tile.blockType !== 'plaza') addTargetMarker(tile);
    }
    return;
  }

  if (store.activeBuildTool === 'clear') {
    const col = getBuildAccentColor('clear', isDark);
    targetFrameMat.color.setHex(col);
    targetPadMat.color.setHex(col);
    targetBaseOpacity = { frame: 0.88, pad: 0.16 };
    for (const tile of eco.tiles) {
      if (
        tile.unlocked
        && tile.blockType !== 'plaza'
        && !eco.getSpecimenSlot(tile.index)?.flower
        && !isSoleUnlockedShrine(eco, tile)
      ) {
        addTargetMarker(tile);
      }
    }
    return;
  }

  if (store.activeBuildTool === 'skybridge') {
    const col = getBuildAccentColor('skybridge', isDark, 'skybridge');
    targetFrameMat.color.setHex(col);
    targetPadMat.color.setHex(isDark ? 0xf2c968 : 0xd49c36);
    targetBaseOpacity = { frame: 0.92, pad: 0.20 };
    for (const tile of eco.tiles) {
      if (!tile.unlocked) continue;
      const eligible = typeof eco.canAddSkyBridge === 'function'
        ? Boolean(eco.canAddSkyBridge(tile.index))
        : tile.elevation + 3 <= MAX_ELEVATION;
      if (eligible) addTargetMarker(tile);
    }
    return;
  }

  if (store.activeBuildTool) {
    const col = getBuildAccentColor('build', isDark, store.activeBuildTool);
    targetFrameMat.color.setHex(col);
    targetPadMat.color.setHex(col);
    targetBaseOpacity = { frame: 0.86, pad: 0.15 };
    for (const tile of eco.tiles) {
      if (tile.unlocked && tile.blockType === 'plaza') addTargetMarker(tile);
    }
  }
}

const flowPt = new THREE.Vector3();
const flowTan = new THREE.Vector3();

function evalQuadBezier(a, b, c, u, out) {
  const inv = 1 - u;
  return out.set(
    inv * inv * a.x + 2 * inv * u * b.x + u * u * c.x,
    inv * inv * a.y + 2 * inv * u * b.y + u * u * c.y,
    inv * inv * a.z + 2 * inv * u * b.z + u * u * c.z,
  );
}

function animateBuildFx(t) {
  if (activePopAnims.size === 0) return;
  for (const [tileIndex, anim] of activePopAnims.entries()) {
    const grp = tileGroupByIndex.get(tileIndex);
    const u = (t - anim.startSec) / anim.duration;
    if (u >= 1.0) {
      if (grp) {
        grp.scale.set(1, 1, 1);
        grp.position.y = 0;
      }
      activePopAnims.delete(tileIndex);
      continue;
    }
    if (!grp) continue;
    const clampedU = Math.max(0, u);
    const spring = 1.0 - Math.exp(-clampedU * 10.5) * Math.cos(clampedU * Math.PI * 2.25);
    const sy = 0.80 + 0.20 * spring;
    const sxz = 0.94 + 0.06 * spring;
    grp.scale.set(sxz, sy, sxz);
    grp.position.y = (1.0 - Math.min(1.06, spring)) * -0.07;
  }
}

function animateOverlays(t) {
  if ((waterSystem || skyAtmosphere || dustSystem) && camera && renderer) {
    const pointScale = Math.max(0.75, Math.min(3.0, Math.sqrt(camera.zoom))) * (renderer.getPixelRatio() || 1);
    waterSystem?.setPointScale(pointScale);
    skyAtmosphere?.setPointScale(pointScale);
    if (dustSystem) dustSystem.pointScaleUniform.value = pointScale;
  }
  const pulse = 0.5 + 0.5 * Math.sin(t * 3.4);
  if (targetGroup && targetGroup.children.length > 0 && targetFrameMat && targetPadMat) {
    targetFrameMat.opacity = targetBaseOpacity.frame * (0.76 + 0.24 * pulse);
    targetPadMat.opacity = targetBaseOpacity.pad * (0.65 + 0.55 * pulse);
  }
  if (selectionFrameMesh && selectionFrameMesh.visible) {
    const s = 1.0 + 0.022 * Math.sin(t * 3.0);
    selectionFrameMesh.scale.set(s, s, 1);
  }
  if (hoverRig && hoverRig.group.visible && hoverRig.activeBuild) {
    const hs = 1.0 + 0.018 * Math.sin(t * 5.2);
    hoverRig.frame.scale.set(hs, hs, 1);
    if (hoverRig.ghostEdges.visible) {
      hoverRig.ghostEdgesMat.opacity = 0.68 + 0.26 * pulse;
    }
    if (hoverRig.silhouettes?.root.visible) {
      hoverRig.silhouettes.accentEdgeMat.opacity = 0.72 + 0.24 * pulse;
      if (hoverRig.silhouettes.groveCrown) {
        hoverRig.silhouettes.groveCrown.position.y = 0.34 + 0.03 * Math.sin(t * 3.6);
        hoverRig.silhouettes.groveCrown.rotation.y = t * 0.9;
      }
    }
  }
  const fa = hoverRig?.flowArrow;
  if (fa && fa.active && fa.group.visible) {
    const n = fa.beads.length;
    for (let i = 0; i < n; i++) {
      const u = (i / n + t * 0.72) % 1.0;
      evalQuadBezier(fa.from, fa.ctrl, fa.to, u, flowPt);
      fa.beads[i].position.copy(flowPt);
      const bScale = 0.65 + 0.55 * Math.sin(u * Math.PI);
      fa.beads[i].scale.setScalar(bScale);
    }
    const headU = 0.86 + 0.04 * Math.sin(t * 5.5);
    evalQuadBezier(fa.from, fa.ctrl, fa.to, headU, flowPt);
    evalQuadBezier(fa.from, fa.ctrl, fa.to, Math.min(0.99, headU + 0.06), flowTan);
    fa.head.position.copy(flowPt);
    fa.head.lookAt(flowTan);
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
  const showOuter = Boolean(
    store.layoutPreview
    || (store.activeBuildTool && !isUnlockedOnlyTool(store.activeBuildTool))
    || store.cjmState.activeChapter?.step === 5,
  );
  const batch = store.activeBuildTool === 'expand' ? store.expansionPlan.indices.join(',') : '';
  return `${showOuter}:${batch}:${!!store.layoutPreview}:${Boolean(store.activeBuildTool) && !isUnlockedOnlyTool(store.activeBuildTool)}::${uiStore.theme}::${eco.seed}::${tileSig}`;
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
  syncHoverRig(eco);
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
      selectionFrameMesh.visible = (store.inspectorOpen || store.controllingShrine || store.caring) && !store.layoutPreview;
    } else {
      selectionFrameMesh.visible = false;
    }
  }

  const todStimulus = STIMULUS_BY_TOD[currentTimeOfDay()] || STIMULUS_BY_TOD.noon;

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
      moved = slot.flower.physics.relax(handle.relaxDt, compute, { rate: activeRate, stimulus: todStimulus });
      handle.relaxDt = 0;
    } else if ((relaxFrame + tileIndex) % BACKGROUND_RELAX_INTERVAL === 0) {
      moved = slot.flower.physics.relax(handle.relaxDt, undefined, { ...BACKGROUND_RELAX, rate: activeRate, stimulus: todStimulus });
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
    const optAttr = geo.getAttribute('cellOptical');
    const idxAttr = geo.getIndex();
    const vFloats = Math.max(12, slot.flower.hypergraph.vertexCount * 3);
    const vOptFloats = Math.max(16, slot.flower.hypergraph.vertexCount * 4);
    const indexCount = slot.flower.hypergraph.faceCount * 3;
    const topologyRev = slot.flower.hypergraph.topologyRevision;
    const canReuse = Boolean(
      posAttr && colAttr && optAttr && idxAttr
      && posAttr.array.length >= vFloats
      && optAttr.array.length >= vOptFloats
      && idxAttr.array.length >= indexCount,
    );
    let targetPos = canReuse ? posAttr.array : null;
    let targetCol = canReuse ? colAttr.array : null;
    let targetOpt = canReuse ? optAttr.array : null;
    let targetIdx = canReuse ? idxAttr.array : null;
    if (!canReuse) {
      let vCap = Math.max(192, posAttr ? posAttr.array.length : 192);
      while (vCap < vFloats) vCap *= 2;
      let oCap = Math.max(256, optAttr ? optAttr.array.length : 256);
      while (oCap < vOptFloats) oCap *= 2;
      let iCap = Math.max(384, idxAttr ? idxAttr.array.length : 384);
      while (iCap < indexCount) iCap *= 2;
      targetPos = new Float32Array(vCap);
      targetCol = new Float32Array(vCap);
      targetOpt = new Float32Array(oCap);
      targetIdx = new Uint16Array(iCap);
    }
    const buffers = slot.flower.toIndexedRenderBuffers(lerp, {
      positions: targetPos,
      colors: targetCol,
      optical: targetOpt,
      indices: targetIdx,
      skipPositions: true,
    });
    const activeVFloats = buffers.vertexCount * 3;
    const activeOptFloats = buffers.vertexCount * 4;
    const activeIndices = buffers.indexCount;
    slot.flower.physics.displayProgress = growthEase(lerp);
    if (!canReuse) {
      // Power-of-2 capacity growth over DynamicDraw indexed vertex + index buffers.
      const nextGeo = new THREE.BufferGeometry();
      const nextPosAttr = new THREE.BufferAttribute(targetPos, 3).setUsage(THREE.DynamicDrawUsage);
      const nextColAttr = new THREE.BufferAttribute(targetCol, 3).setUsage(THREE.DynamicDrawUsage);
      const nextOptAttr = new THREE.BufferAttribute(targetOpt, 4).setUsage(THREE.DynamicDrawUsage);
      const nextIdxAttr = new THREE.BufferAttribute(targetIdx, 1).setUsage(THREE.DynamicDrawUsage);
      nextGeo.setAttribute('position', nextPosAttr);
      nextGeo.setAttribute('color', nextColAttr);
      nextGeo.setAttribute('cellOptical', nextOptAttr);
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
      if (activeOptFloats < optAttr.array.length && optAttr.clearUpdateRanges) {
        optAttr.clearUpdateRanges();
        optAttr.addUpdateRange(0, activeOptFloats);
      }
      optAttr.needsUpdate = true;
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

    syncBloomPointsGeometry(handle.bloomPoints, buffers.bloomAnchors, 0.04);

    // Draw through the per-vertex low-pass so divisions stay continuous.
    updateTissuePositions(slot.flower.physics, handle.mesh, handle.bloomPoints, .04, lerp, displaySmoothing(dt, activeRate));
    handle.easeFrames = 30;
    handle.stateKey = stateKey;
    handle.unfolded = lerp >= 1.0;
  }
}

function raycastTile(clientX, clientY, direct = false) {
  if (!containerRef.value || !camera) return null;
  const rect = containerRef.value.getBoundingClientRect();
  hoverNdc.set(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  hoverRaycaster.setFromCamera(hoverNdc, camera);
  const hits = hoverRaycaster.intersectObjects(pickableMeshes, false);
  if (hits.length > 0) {
    const hit = hits[0];
    const idx = hit.object.userData.tileIndex;
    if (!Number.isInteger(idx)) return null;
    const tool = store.activeBuildTool;
    if (direct || store.gardenView !== 'build' || !tool || isUnlockedOnlyTool(tool)
      || !hit.object.userData.terrace || !hit.face || Math.abs(hit.face.normal.y) > 0.25) return idx;
    // Ignore inner parapets, doors and posts. Only the outside wall selects a neighbour.
    const local = hit.object.worldToLocal(hit.point.clone());
    const axis = Math.abs(hit.face.normal.x) > 0.9 ? 'x' : Math.abs(hit.face.normal.z) > 0.9 ? 'z' : null;
    if (!axis || Math.abs(local[axis]) < TILE_SIZE * 0.39 || local[axis] * hit.face.normal[axis] <= 0) return idx;
    const eco = store.ecosystemRef;
    const tile = eco.tiles[idx];
    const x = tile.x + (axis === 'x' ? Math.sign(local.x) : 0);
    const z = tile.z + (axis === 'z' ? Math.sign(local.z) : 0);
    const column = eco.tiles.filter(t => t.x === x && t.z === z);
    return column.sort((a,b) => Math.abs(a.elevation-tile.elevation) - Math.abs(b.elevation-tile.elevation))[0]?.index ?? null;
  }
  return null;
}

function updateHoveredPill(eco, idx) {
  const evalState = evaluateTileInteraction(eco, idx);
  syncHoverRig(eco);
  if (!evalState) {
    hoveredInfo.value = null;
    return;
  }
  hoveredInfo.value = {
    title: evalState.title,
    detail: evalState.detail,
    waterHint: evalState.waterHint || '',
    waterHintTone: evalState.waterHintTone || null,
    tone: evalState.activeBuild ? (evalState.valid ? 'valid' : 'blocked') : 'neutral',
  };
}

function endPaintStroke() {
  if (!isPaintingStroke) return;
  isPaintingStroke = false;
  paintedTilesInStroke.clear();
  if (controls) controls.enabled = true;
}

function isTileNearWater(eco, tile) {
  if (!eco?.tiles || !tile) return false;
  if (CONDUCTIVE_BLOCKS.has(tile.blockType)) return true;
  for (const nb of eco.tiles) {
    if (!nb?.unlocked || !nb.waterFlow || !CONDUCTIVE_BLOCKS.has(nb.blockType)) continue;
    if (Math.abs(nb.x - tile.x) + Math.abs(nb.z - tile.z) <= 1) return true;
  }
  return false;
}

function triggerWaterRippleAtTile(eco, tile, strength = 1.0) {
  if (!eco || !tile) return;
  const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
  const wx = tile.x * TILE_SIZE - halfOffset;
  const wz = tile.z * TILE_SIZE - halfOffset;
  if (waterSystem) {
    waterSystem.triggerRipple(wx, wz, strength);
  }
  // Queue a copy so if architecture rebuilds next frame, the fresh waterSystem still radiates the ripple
  pendingRipples.push({ wx, wz, strength });
  if (pendingRipples.length > 6) pendingRipples.shift();
}

function onContextMenu(event) {
  if (store.gardenView === 'build') event.preventDefault();
}

function onPointerDown(event) {
  if ((event.button === 1 || event.button === 2) && store.gardenView === 'build' && !store.layoutPreview) {
    event.preventDefault();
    event.stopPropagation();
  }
  unlockAudio();
  pointerDownPos = { x: event.clientX, y: event.clientY, time: performance.now() };

  // Drag-to-Paint building (`Shift + Drag` or `store.buildPaintMode`)
  const wantsPaint = Boolean(store.buildPaintMode || event.shiftKey);
  if (
    wantsPaint
    && event.button === 0
    && !store.layoutPreview
    && !store.caring
    && !store.controllingShrine
    && store.gardenView === 'build'
    && isPaintableTool(store.activeBuildTool)
  ) {
    const idx = raycastTile(event.clientX, event.clientY);
    if (idx !== null) {
      isPaintingStroke = true;
      paintedTilesInStroke.clear();
      paintedTilesInStroke.add(idx);
      if (controls) controls.enabled = false;
      store.handleTileClick(idx);
      hoveredTileIndex = idx;
      hoverPos.value = { x: event.clientX, y: event.clientY };
      updateHoveredPill(store.ecosystemRef, idx);
    }
  }
}

function onPointerLeave() {
  endPaintStroke();
  hoveredTileIndex = -1;
  hoveredInfo.value = null;
  hoverCursor.value = 'grab';
  if (hoverRig) {
    hoverRig.group.visible = false;
    if (hoverRig.flowArrow) {
      hoverRig.flowArrow.active = false;
      hoverRig.flowArrow.group.visible = false;
    }
  }
}

function onPointerMove(event) {
  if (isPaintingStroke) {
    const now = performance.now();
    hoverPos.value = { x: event.clientX, y: event.clientY };
    if (now - lastPaintRayMs < 20) return;
    lastPaintRayMs = now;
    const idx = raycastTile(event.clientX, event.clientY);
    if (idx !== null) {
      hoveredTileIndex = idx;
      if (!paintedTilesInStroke.has(idx)) {
        paintedTilesInStroke.add(idx);
        store.handleTileClick(idx);
      }
      updateHoveredPill(store.ecosystemRef, idx);
    }
    return;
  }

  if (store.caring || store.controllingShrine || store.layoutPreview || event.pointerType === 'touch') {
    if (hoveredTileIndex !== -1) onPointerLeave();
    return;
  }
  const now = performance.now();
  if (now - lastHoverRayMs < 16) {
    if (hoveredInfo.value) hoverPos.value = { x: event.clientX, y: event.clientY };
    return;
  }
  lastHoverRayMs = now;
  const idx = raycastTile(event.clientX, event.clientY);
  if (idx === null) {
    onPointerLeave();
    return;
  }
  hoveredTileIndex = idx;
  hoverPos.value = { x: event.clientX, y: event.clientY };
  updateHoveredPill(store.ecosystemRef, idx);
}

function onPointerUp(event) {
  if (isPaintingStroke) {
    endPaintStroke();
    return;
  }
  if (store.layoutPreview) return;
  const dx = event.clientX - pointerDownPos.x;
  const dy = event.clientY - pointerDownPos.y;
  const elapsed = performance.now() - pointerDownPos.time;
  if (Math.hypot(dx, dy) > 7 || elapsed > 450) return;

  if (event.button === 1 && store.gardenView === 'build') {
    const target = raycastTile(event.clientX, event.clientY, true);
    if (target !== null) store.pickBuildBlock(target);
    onPointerLeave();
    return;
  }
  if (event.button === 2 && store.gardenView === 'build') {
    const target = raycastTile(event.clientX, event.clientY, true);
    if (target !== null) store.breakOrLower(target);
    onPointerLeave();
    return;
  }
  if (event.button !== 0) return;
  const idx = raycastTile(event.clientX, event.clientY);
  const hitTile = idx !== null ? store.tilesView[idx] : null;
  if ((store.caring || store.controllingShrine) && (!hitTile || (!hitTile.hasFlower && hitTile.blockType !== 'shrine'))) {
    store.gardenView = 'garden';
  } else if (idx !== null) {
    // Gentle interactive water ripple whenever clicking a wet conductive tile
    const eco = store.ecosystemRef;
    const clickedTile = eco?.tiles?.[idx];
    if (clickedTile?.unlocked && clickedTile.waterFlow > 0 && CONDUCTIVE_BLOCKS.has(clickedTile.blockType)) {
      const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
      waterSystem?.triggerRipple(
        clickedTile.x * TILE_SIZE - halfOffset,
        clickedTile.z * TILE_SIZE - halfOffset,
        0.72,
      );
    }

    store.handleTileClick(idx);
    if (hoveredTileIndex === idx) {
      updateHoveredPill(store.ecosystemRef, idx);
    }
  }
}

watch(() => store.activeBuildTool, () => {
  if (hoveredInfo.value) onPointerLeave();
});

watch(
  [() => uiStore.timeOfDay, () => uiStore.theme],
  () => {
    applyTimeOfDayLighting();
  },
);

watch(
  [() => uiStore.soundEnabled, () => uiStore.activeScreen],
  () => {
    syncSoundscapeAmbience();
  },
);

watch(
  () => store.lastBuildEvent?.seq,
  (seq) => {
    const ev = store.lastBuildEvent;
    if (!ev || !seq || seq === lastHandledBuildSeq) return;
    lastHandledBuildSeq = seq;

    if (currentSoundEnabled()) {
      if (ev.type === 'raise') playSculpt(1);
      else if (ev.type === 'lower') playSculpt(-1);
      else if (ev.type === 'clear') playClear();
      else if (ev.type === 'undo') playUndo();
      else playBlockPlace(ev.blockType || (ev.type === 'skybridge' ? 'skybridge' : 'plaza'));
    }

    const eco = store.ecosystemRef;
    const tile = Number.isInteger(ev.tileIndex) ? eco?.tiles?.[ev.tileIndex] : null;
    if (!tile) return;

    activePopAnims.set(tile.index, {
      startSec: seasonTime.value,
      duration: 0.28,
    });

    const halfOffset = ((eco.size - 1) * TILE_SIZE) * 0.5;
    const wx = tile.x * TILE_SIZE - halfOffset;
    const wz = tile.z * TILE_SIZE - halfOffset;
    const topY = BASE_FOUNDATION + tile.elevation * TIER_HEIGHT;
    const isWaterBlock = Boolean(ev.isWater || CONDUCTIVE_BLOCKS.has(ev.blockType));
    spawnStoneDustBurst(wx, topY + 0.05, wz, isWaterBlock);

    if (isWaterBlock || isTileNearWater(eco, tile)) {
      triggerWaterRippleAtTile(eco, tile, 1.0);
    }
  },
);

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
  geo.setAttribute('cellOptical', new THREE.BufferAttribute(buffers.optical, 4));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = createPlantMaterial({ timeOfDay: 'noon', isDark: false, sunPos: [3, 6, 4] });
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
      const height = 1.53 + Math.max(0,highest-2)*TIER_HEIGHT*.5;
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
  const outer = store.layoutPreview
    || (Boolean(store.activeBuildTool) && !isUnlockedOnlyTool(store.activeBuildTool))
    || store.cjmState.activeChapter?.step === 5
    || garden?.tiles.some(t => t.unlocked && (t.x === 0 || t.z === 0 || t.x === 6 || t.z === 6));
  const compact = !outer && garden?.tiles.every(t => !t.unlocked ||
    (Math.abs(t.x - 3) <= 1 && Math.abs(t.z - 3) <= 1));
  const coreWidth = TILE_SIZE * (outer ? 7 : compact ? 3.45 : 5) * Math.SQRT2;
  const isVert = Boolean((store.layoutPreview || store.ecosystemRef)?.world?.vertical);
  const frustumHalfHeight = isVert
    ? Math.max(6.4, coreWidth * 0.56 / aspect)
    : Math.max(compact ? 4.48 : 5.6, coreWidth * 0.515 / aspect);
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

  const isDark = uiStore.theme === 'dark';
  const todLight = getTimeOfDayLighting(currentTimeOfDay(), isDark);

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
  renderer.toneMappingExposure = todLight.exposure;
  renderer.setClearColor(todLight.bg, 1);

  // Dev-only handle for in-page render profiling (scripts/README.md).
  if (import.meta.env.DEV) globalThis.__edenicaGarden = { renderer, THREE, get scene() { return scene; }, get camera() { return camera; } };

  scene = new THREE.Scene();
  scene.background = new THREE.Color(todLight.bg);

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

  // Sunlit Editorial Mesopotamian Floating-Citadel Lighting with Cloud Sky-Bounce & Time-of-Day
  ambientHemi = new THREE.HemisphereLight(todLight.hemiSky, todLight.hemiGround, todLight.hemiIntensity);
  scene.add(ambientHemi);

  sunLight = new THREE.DirectionalLight(todLight.sunColor, todLight.sunIntensity);
  sunLight.position.set(todLight.sunPos[0], todLight.sunPos[1], todLight.sunPos[2]);
  sunLight.castShadow = true;
  const shadowRes = globalThis.matchMedia?.('(pointer: coarse)')?.matches ? 1024 : 2048;
  sunLight.shadow.mapSize.width = shadowRes;
  sunLight.shadow.mapSize.height = shadowRes;
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 38;
  const d = 8.5;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.00022;
  sunLight.shadow.normalBias = 0.009;
  sunLight.shadow.radius = 1.7;
  scene.add(sunLight);

  fillLight = new THREE.DirectionalLight(todLight.fillColor, todLight.fillIntensity);
  fillLight.position.set(-8, 7, -6);
  scene.add(fillLight);

  rimLight = new THREE.DirectionalLight(todLight.rimColor, todLight.rimIntensity);
  rimLight.position.set(10, 6, -9);
  scene.add(rimLight);

  dustSystem = createStoneDustSystem();
  scene.add(dustSystem.points);

  window.addEventListener('pointerup', endPaintStroke);
  window.addEventListener('blur', endPaintStroke);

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
      const building = activePopAnims.size > 0;
      animateBuildFx(seasonTime.value);
      animateOverlays(seasonTime.value);
      updateBees(now / 1000);
      updateFocus(dt);
      controls.update();
      if (building || shadowDirty || (shadowPending && now - lastShadowMs >= 240)) {
        renderer.shadowMap.needsUpdate = true;
        shadowDirty = false;
        shadowPending = false;
        lastShadowMs = now;
      }
      skyAtmosphere?.prepareDepth(renderer, camera, worldGroup, building);
      renderer.render(scene, camera);
    }
  };
  animFrameId = requestAnimationFrame(loop);
});

onBeforeUnmount(() => {
  endPaintStroke();
  window.removeEventListener('pointerup', endPaintStroke);
  window.removeEventListener('blur', endPaintStroke);
  disposeSoundscape();
  if (animFrameId) cancelAnimationFrame(animFrameId);
  if (resizeObserver) resizeObserver.disconnect();
  compute.dispose();
  if (controls) controls.dispose();
  disposeAllFlowerHandles();
  if (sharedPlantMaterial) {
    sharedPlantMaterial.dispose();
    sharedPlantMaterial = null;
  }
  if (sharedPlantBloomMaterial) {
    sharedPlantBloomMaterial.dispose();
    sharedPlantBloomMaterial = null;
  }
  if (beeMesh) {
    beeMesh.geometry.dispose();
    beeMesh.material.dispose();
    beeMesh = null;
  }
  if (dustSystem) {
    dustSystem.points.removeFromParent();
    dustSystem.geo.dispose();
    dustSystem.mat.dispose();
    dustSystem = null;
  }
  activePopAnims.clear();
  pendingRipples.length = 0;
  disposeWorld();
  if (renderer) renderer.dispose();
});
</script>
