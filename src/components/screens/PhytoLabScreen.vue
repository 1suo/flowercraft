<template>
  <section
    class="fixed inset-x-0 top-[48px] bottom-[calc(56px+var(--ed-safe-bottom))] z-20 overflow-y-auto lg:overflow-hidden ed-scroll-y"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto w-full max-w-6xl lg:h-full flex flex-col lg:grid lg:grid-cols-12 gap-3 p-2.5 sm:p-4 pb-20 lg:pb-4">
      <!-- LEFT: Full-Bleed Living 3D Plant Stage -->
      <div class="ed-card relative flex flex-col overflow-hidden shrink-0 lg:col-span-6 lg:h-full">
        <!-- Top Floating Bar: Plant Picker + Wild Seed + Stats -->
        <div class="flex items-center justify-between gap-1.5 px-2.5 py-2 border-b" style="border-color: var(--ed-border); background: var(--ed-surface)">
          <div class="flex items-center gap-1.5 min-w-0 flex-1">
            <select
              v-if="store.lineages.length"
              :value="store.labActiveNodeId"
              aria-label="Active plant"
              class="rounded-lg px-2 py-1 min-h-[34px] text-xs font-bold outline-none cursor-pointer min-w-0 flex-1 max-w-[220px] truncate"
              style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
              @change="onSwitchSpecimen"
            >
              <option v-for="lin in store.lineages" :key="lin.nodeId" :value="lin.nodeId">
                G{{ lin.generation }} · {{ lin.name }}{{ lin.guestStock ? ' (Guest)' : '' }}
              </option>
            </select>

            <button
              type="button"
              class="ed-btn !py-1 !px-2.5 !min-h-[34px] !text-xs shrink-0"
              :disabled="!store.canAfford(store.forageSeedCost)"
              @click="store.forageWildSeed()"
            >
              + Wild · {{ store.forageSeedCost.freeRescue ? 'Free' : `${store.forageSeedCost.pollen}✿` }}
            </button>
          </div>

          <span v-if="telemetry" class="text-[11px] font-mono-num font-semibold shrink-0" style="color: var(--ed-text-muted)">
            Age {{ telemetry.age }} · {{ telemetry.cellCount }} cells
          </span>
        </div>

        <!-- 3D Pedestal Canvas -->
        <div
          ref="studioContainerRef"
          class="relative lg:flex-1 h-[38dvh] min-h-[240px] lg:h-auto w-full cursor-grab active:cursor-grabbing touch-none"
        >
          <canvas
            ref="studioCanvasRef"
            class="block h-full w-full"
            @pointerdown="onCanvasPointerDown"
            @click="pickCell"
          />

          <!-- Clean Floating Cell Pill (only when Cell Inspect is toggled on) -->
          <div
            v-if="inspect && selectedCell"
            class="pointer-events-auto absolute top-2.5 left-2.5 right-2.5 ed-surface rounded-xl px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 shadow-sm"
          >
            <div class="flex items-center gap-2">
              <strong style="color: var(--ed-emerald)">{{ selectedCell.role }} #{{ selectedCell.id }}</strong>
              <span class="font-mono-num" style="color: var(--ed-text-muted)">
                Pressure {{ selectedCell.turgor }}% · Energy {{ selectedCell.energy }}%
              </span>
            </div>
            <div class="flex items-center gap-1">
              <i
                v-for="c in selectedCell.colors"
                :key="c"
                class="h-3 w-3 rounded-full border border-black/15"
                :style="{ background: c }"
              />
            </div>
          </div>
        </div>

        <!-- Bottom Stage Bar: Play/Pause, Speed, Inspect, Plant in Garden -->
        <div class="flex flex-wrap items-center gap-1.5 px-2.5 py-2 border-t" style="border-color: var(--ed-border); background: var(--ed-surface)">
          <button
            type="button"
            class="ed-btn !px-2.5 !min-h-[34px] !text-xs"
            :class="{ 'ed-btn-lapis': isRunning }"
            @click="toggleRun"
          >
            {{ isRunning ? '❚❚ Pause' : '▶ Grow' }}
          </button>

          <div class="inline-flex rounded-lg p-0.5 border" style="background: var(--ed-card-muted); border-color: var(--ed-border)">
            <button
              v-for="spd in LAB_SPEEDS"
              :key="spd"
              type="button"
              class="rounded-md px-2 py-1 text-xs font-bold font-mono-num cursor-pointer"
              :class="{ 'ed-pill-lapis': labSpeed === spd }"
              @click="setLabSpeed(spd)"
            >
              {{ spd }}×
            </button>
          </div>

          <button type="button" class="ed-btn !px-2.5 !min-h-[34px] !text-xs" title="Regrow from seed" @click="restartSpecimen">
            ↻
          </button>

          <button
            type="button"
            class="ed-btn !px-2.5 !min-h-[34px] !text-xs"
            :class="{ 'ed-btn-lapis': inspect }"
            @click="inspect = !inspect"
          >
            🔍 Cell
          </button>

          <button
            type="button"
            class="ed-btn ed-btn-gold !px-3 !min-h-[34px] !text-xs ml-auto"
            @click="store.beginPlantingLineageInGarden()"
          >
            Plant in Garden
          </button>
        </div>
      </div>

      <!-- RIGHT: Simple, Fast Breeding Workbench -->
      <div class="flex flex-col gap-3 lg:col-span-6 lg:h-full lg:overflow-y-auto ed-scroll-y pb-2">
        <!-- 1. Setup Card -->
        <div class="ed-card p-3 space-y-2.5 shrink-0">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-display text-base font-bold">Breed Seedlings</h2>
            <button
              type="button"
              class="text-xs font-semibold cursor-pointer hover:underline"
              style="color: var(--ed-water)"
              @click="store.showShrine()"
            >
              💧 {{ activeSpringTitle }} ↗
            </button>
          </div>

          <!-- Single Clean Cross-Partner Dropdown (No redundant mode switch!) -->
          <label class="flex items-center gap-2 text-xs">
            <span class="font-semibold shrink-0" style="color: var(--ed-text-muted)">Cross with</span>
            <select
              :value="store.labMateNodeId || ''"
              aria-label="Second parent"
              class="rounded-lg px-2.5 py-1.5 min-h-[36px] text-xs font-bold outline-none flex-1 min-w-0 cursor-pointer"
              style="background: var(--ed-card-muted); color: var(--ed-text); border: 1px solid var(--ed-border)"
              @change="onMateChange"
            >
              <option value="">Self (Mutate {{ activeSpecimenName }})</option>
              <option v-for="mate in availableMates" :key="mate.nodeId" :value="mate.nodeId">
                × G{{ mate.generation }} · {{ mate.name }}{{ mate.guestStock ? ' (Guest)' : '' }}
              </option>
            </select>
          </label>

          <!-- Variation Segmented Bar + Water Shift Toggle -->
          <div class="flex flex-wrap items-center gap-1.5">
            <div class="grid grid-cols-3 gap-1 flex-1 min-w-[210px]">
              <button
                v-for="opt in strideOptions"
                :key="opt.id"
                type="button"
                class="stride-btn"
                :class="{ 'stride-btn-on': store.breeding.stride === opt.id }"
                @click="store.breeding.stride = opt.id"
              >
                <span>{{ opt.label }}</span>
                <small class="font-mono-num">{{ opt.cost }}✿</small>
              </button>
            </div>

            <button
              type="button"
              class="water-shift-btn"
              :class="{ 'stride-btn-on': store.breeding.mutateChemistry }"
              title="Slightly vary spring water minerals for these seedlings"
              @click="store.breeding.mutateChemistry = !store.breeding.mutateChemistry"
            >
              💧 Vary Water +{{ BREED_CHEM_EXTRA_COST }}✿
            </button>
          </div>

          <!-- Primary CTA -->
          <button
            type="button"
            class="ed-btn ed-btn-lapis w-full !min-h-[42px] !text-sm"
            :disabled="!store.labFlowerRef || !canAffordBreed"
            @click="screenSeedlings"
          >
            {{ store.breedingCandidates.length ? 'Breed 4 More' : 'Breed 4 Seedlings' }} · {{ store.currentBreedCost }}✿
          </button>

          <p v-if="!canAffordBreed" class="text-xs text-center font-semibold" style="color: var(--ed-terracotta)">
            Need {{ store.currentBreedCost - store.resources.pollen }} more ✿ Pollen (harvested each season from planted beds).
          </p>
        </div>

        <!-- 2. 2x2 Mature Offspring Cards -->
        <div ref="resultsRef" class="flex-1">
          <div
            v-if="!store.breedingCandidates.length"
            class="ed-card-muted p-6 text-center text-xs"
            style="color: var(--ed-text-muted)"
          >
            Press <strong>Breed 4 Seedlings</strong> above to grow 4 mature offspring side by side.
          </div>

          <div v-else class="grid grid-cols-2 gap-2.5">
            <article
              v-for="(cand, idx) in store.breedingCandidates"
              :key="cand.genotypeHex.slice(0, 20) + idx"
              class="ed-card p-2.5 flex flex-col gap-1.5"
            >
              <div class="flex items-center justify-between gap-1.5">
                <div class="flex items-center gap-1.5 min-w-0">
                  <i
                    class="h-3 w-3 rounded-full border border-black/15 shrink-0"
                    :style="{ background: rgbToCss(cand.observables?.optics?.dominantRgb) }"
                  />
                  <strong class="text-xs font-bold truncate">{{ cand.flower.name }}</strong>
                </div>
                <span
                  v-if="cand.observables?.biochemistry?.novelCount"
                  class="novel-tag shrink-0"
                  title="Synthesized new compounds!"
                >
                  ✦ +{{ cand.observables.biochemistry.novelCount }}
                </span>
              </div>

              <div class="h-28 sm:h-36 w-full">
                <SpecimenMiniPreview
                  class="h-full w-full"
                  :flower="cand.flower"
                  :revision="idx"
                  :pixel-width="240"
                  :pixel-height="168"
                  :auto-rotate="true"
                  :allow-drag="true"
                  interactive
                />
              </div>

              <div class="text-[11px] font-mono-num flex items-center justify-between" style="color: var(--ed-text-muted)">
                <span>{{ Math.round((cand.observables?.spatial?.height || 0) * 100) }} cm tall</span>
                <span>{{ cand.observables?.spatial?.cellCount || cand.flower.cells.size }} cells</span>
              </div>

              <div class="grid grid-cols-2 gap-1.5 pt-0.5">
                <button
                  type="button"
                  class="ed-btn !py-1 !px-2 !min-h-[34px] !text-xs"
                  @click="store.adoptBredCandidate(cand, false)"
                >
                  Select
                </button>
                <button
                  type="button"
                  class="ed-btn ed-btn-lapis !py-1 !px-2 !min-h-[34px] !text-xs"
                  @click="store.adoptBredCandidate(cand, true)"
                >
                  Plant
                </button>
              </div>
            </article>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createIdleCompute } from '../../flower/idleCompute.js';
import { BREED_CHEM_EXTRA_COST, BREED_COSTS, useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { displaySmoothing, growthEase, growthProgress, updateTissuePositions } from '../diorama/tissueMotion.js';
import { createPlantMaterial, createPlantBloomMaterial, syncBloomPointsGeometry } from '../diorama/plantMaterial.js';
import SpecimenMiniPreview from '../hud/SpecimenMiniPreview.vue';

const compute = createIdleCompute();
const store = useStore();
const uiStore = useUiStore();

const studioContainerRef = ref(null);
const studioCanvasRef = ref(null);
const resultsRef = ref(null);

const telemetry = computed(() => store.labTelemetry);
const inspect = ref(false);
const breeding = computed(() => store.labMode === 'breed');
const autoGrow = ref(true);
const LAB_SPEEDS = [1, 4, 24];
const labSpeed = ref(1);
const isRunning = computed(() => autoGrow.value && !inspect.value && !breeding.value);
const cellId = ref(1);

const strideOptions = [
  { id: 'refine', label: 'Gentle', cost: BREED_COSTS.refine },
  { id: 'explore', label: 'Balanced', cost: BREED_COSTS.explore },
  { id: 'wild', label: 'Wild', cost: BREED_COSTS.wild },
];

const availableMates = computed(() => store.lineages.filter((x) => x.nodeId !== store.labActiveNodeId));
const activeSpecimenName = computed(() => telemetry.value?.name || store.labFlowerRef?.name || 'Plant');
const activeSpringTitle = computed(() => {
  void store.simRevision;
  return store.labFlowerRef?.context?.title || store.activeShrineContext?.title || 'Spring';
});
const canAffordBreed = computed(() => store.canAfford({ pollen: store.currentBreedCost, stone: 0 }));

function rgbToCss(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return '#7c877c';
  return `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`;
}

const selectedCell = computed(() => {
  void store.simRevision;
  const plant = store.labFlowerRef;
  const cell = plant?.cells.get(cellId.value);
  if (!cell) return null;
  const pos = plant.physics?.getVertexPosition?.(cell.id) || { x: 0, y: 0.1, z: 0 };
  const inRoot = pos.y <= 0.085 && Math.hypot(pos.x, pos.z) <= (plant.physics?.ledgeRadius ?? 0.5) + 0.04;
  return {
    id: cell.id,
    role: inRoot ? 'Root Cell' : 'Canopy Cell',
    energy: Math.round(cell.energy * 100),
    turgor: Math.round(cell.turgor * 100),
    colors: [...cell.chemicals.values()]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5)
      .map(({ chemical }) => new THREE.Color(...chemical.optics.rgb).getStyle()),
  };
});

function onSwitchSpecimen(event) {
  const nodeId = event.target?.value;
  if (nodeId) store.openLineageInLab(nodeId);
}

function onMateChange(event) {
  store.labMateNodeId = event.target?.value || null;
}

function setLabSpeed(spd) {
  labSpeed.value = spd;
  store.labMode = 'ontogenesis';
  inspect.value = false;
  autoGrow.value = true;
}

function toggleRun() {
  if (isRunning.value) {
    autoGrow.value = false;
    store.flushLabUi?.();
  } else {
    store.labMode = 'ontogenesis';
    inspect.value = false;
    autoGrow.value = true;
  }
}

function restartSpecimen() {
  store.labMode = 'ontogenesis';
  inspect.value = false;
  store.regrowLabSpecimen();
}

async function screenSeedlings() {
  if (!store.labFlowerRef) return;
  store.breeding.allowStructuralDrift = true;
  inspect.value = false;
  if (store.generateLabBreedingBatch()) {
    await nextTick();
    resultsRef.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

watch(() => store.labFlowerRef, () => {
  cellId.value = 1;
  inspect.value = false;
});

let pointerDownX = 0;
let pointerDownY = 0;
function onCanvasPointerDown(event) {
  pointerDownX = event.clientX;
  pointerDownY = event.clientY;
}

function pickCell(event) {
  if (!inspect.value || !flowerMesh || !store.labFlowerRef) return;
  const dx = event.clientX - pointerDownX;
  const dy = event.clientY - pointerDownY;
  if (dx * dx + dy * dy > 36) return;
  const rect = studioCanvasRef.value.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(
    new THREE.Vector2(
      ((event.clientX - rect.left) * 2) / rect.width - 1,
      1 - ((event.clientY - rect.top) * 2) / rect.height,
    ),
    camera,
  );
  const hit = ray.intersectObject(flowerMesh, false)[0];
  if (!hit || !hit.face) return;
  const vertices = flowerMesh.geometry.attributes.position;
  const cornerAttrs = [hit.face.a, hit.face.b, hit.face.c];
  const distances = cornerAttrs.map((attrIdx) =>
    new THREE.Vector3().fromBufferAttribute(vertices, attrIdx).distanceToSquared(hit.point),
  );
  const bestCorner = distances.indexOf(Math.min(...distances));
  const phys = store.labFlowerRef.physics;
  cellId.value = phys.indexToId[cornerAttrs[bestCorner]]
    ?? store.labFlowerRef.hypergraph.getFaceVertices(hit.faceIndex)[bestCorner];
}

// --- 3D Pedestal Renderer ---
let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let resizeObserver = null;
let rafId = 0;
let flowerMesh = null;
let wire = null;
let marker = null;
let bloomPoints = null;
const labPlantTime = { value: 0 };
let lastSignature = '';
let unfolded = true;
let easeFrames = 0;

function rebuildPedestalScene() {
  if (!scene) return;
  const dark = uiStore.theme === 'dark';
  scene.background = new THREE.Color(dark ? 0x161920 : 0xf4ede0);

  const oldPlinth = scene.getObjectByName('edenica-plinth');
  if (oldPlinth) scene.remove(oldPlinth);

  const plinth = new THREE.Group();
  plinth.name = 'edenica-plinth';
  const stoneMat = new THREE.MeshStandardMaterial({ color: dark ? 0x2a2f3a : 0xe9dec9, roughness: 0.78 });
  const friezeMat = new THREE.MeshStandardMaterial({ color: dark ? 0xd59f48 : 0x977647, roughness: 0.62 });
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x54897e, roughness: 0.18, transparent: true, opacity: 0.85 });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x5c4734, roughness: 0.92 });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.24, 32), stoneMat);
  base.position.y = -0.14;
  base.receiveShadow = true;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 0.97, 0.06, 32), friezeMat);
  band.position.y = -0.04;
  const waterRing = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 0.03, 32), waterMat);
  waterRing.position.y = -0.005;
  const soilCore = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.05, 24), soilMat);
  soilCore.position.y = 0.005;
  soilCore.receiveShadow = true;

  plinth.add(base, band, waterRing, soilCore);
  plinth.scale.set(0.55, 1, 0.55);
  scene.add(plinth);
}

function syncStudioSpecimen(now, dt = 0) {
  if (!scene) return;
  const flw = store.labFlowerRef;
  if (!flw) return;

  const activeRate = isRunning.value ? labSpeed.value : 1;
  const lerp = growthProgress(flw, now, (2200 / labSpeed.value) * 0.95);
  const sig = `${flw.id}:${flw.age}:${flw.hypergraph.topologyRevision}:${flw._stateMutationRev}`;
  const moved = flw.physics.relax(dt, compute, { rate: activeRate });
  if (sig === lastSignature && flowerMesh) {
    if (moved || !unfolded) easeFrames = 30;
    if (easeFrames > 0) {
      easeFrames--;
      updateTissuePositions(flw.physics, flowerMesh, bloomPoints, 0.03, lerp, displaySmoothing(dt, activeRate));
    }
    unfolded = lerp >= 1;
    return;
  }
  lastSignature = sig;
  unfolded = lerp >= 1;

  const existingGeo = flowerMesh?.geometry;
  const existingPos = existingGeo?.getAttribute('position');
  const existingCol = existingGeo?.getAttribute('color');
  const existingOpt = existingGeo?.getAttribute('cellOptical');
  const existingIdx = existingGeo?.getIndex();
  const vFloats = Math.max(12, flw.hypergraph.vertexCount * 3);
  const vOptFloats = Math.max(16, flw.hypergraph.vertexCount * 4);
  const cornerCount = flw.hypergraph.faceCount * 3;
  const canReuse = Boolean(
    existingPos && existingCol && existingOpt && existingIdx
    && existingPos.array.length >= vFloats
    && existingOpt.array.length >= vOptFloats
    && existingIdx.array.length >= cornerCount,
  );
  let targetPos = canReuse ? existingPos.array : null;
  let targetCol = canReuse ? existingCol.array : null;
  let targetOpt = canReuse ? existingOpt.array : null;
  let targetIdx = canReuse ? existingIdx.array : null;
  if (!canReuse) {
    let vCap = Math.max(192, existingPos ? existingPos.array.length : 192);
    while (vCap < vFloats) vCap *= 2;
    let oCap = Math.max(256, existingOpt ? existingOpt.array.length : 256);
    while (oCap < vOptFloats) oCap *= 2;
    let iCap = Math.max(384, existingIdx ? existingIdx.array.length : 384);
    while (iCap < cornerCount) iCap *= 2;
    targetPos = new Float32Array(vCap);
    targetCol = new Float32Array(vCap);
    targetOpt = new Float32Array(oCap);
    targetIdx = new Uint16Array(iCap);
  } else if (cornerCount < targetIdx.length) {
    const prevDrawn = existingGeo.userData.lastIndexCount || 0;
    if (cornerCount < prevDrawn) targetIdx.fill(0, cornerCount, prevDrawn);
  }
  const buffers = flw.toIndexedRenderBuffers(lerp, {
    positions: targetPos,
    colors: targetCol,
    optical: targetOpt,
    indices: targetIdx,
    skipPositions: true,
  });
  const activeVFloats = buffers.vertexCount * 3;
  const activeOptFloats = buffers.vertexCount * 4;
  const activeIndices = buffers.indexCount;
  flw.physics.displayProgress = growthEase(lerp);

  if (!flowerMesh) {
    const geo = new THREE.BufferGeometry();
    const isDark = uiStore.theme === 'dark';
    const mat = createPlantMaterial({
      time: labPlantTime,
      timeOfDay: 'noon',
      isDark,
      sunPos: [3.5, 6, 4],
      polygonOffset: true,
    });
    flowerMesh = new THREE.Mesh(geo, mat);
    flowerMesh.castShadow = true;
    flowerMesh.receiveShadow = true;
    flowerMesh.frustumCulled = false;
    wire = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ wireframe: true, transparent: true, opacity: 0.55, color: 0xfff3cc }));
    wire.frustumCulled = false;
    marker = new THREE.Mesh(new THREE.SphereGeometry(0.047, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffcb38, depthTest: false }));
    marker.renderOrder = 2;
    bloomPoints = new THREE.Points(
      new THREE.BufferGeometry(),
      createPlantBloomMaterial({
        time: labPlantTime,
        timeOfDay: 'noon',
        isDark,
        pointSize: 42.0,
        attenuate: true,
      }),
    );
    bloomPoints.renderOrder = 3;
    bloomPoints.visible = false;
    scene.add(flowerMesh, wire, marker, bloomPoints);
  }

  let geo = flowerMesh.geometry;
  const topologySig = `${flw.id}:${flw.hypergraph.topologyRevision}`;
  if (!canReuse) {
    const nextGeo = new THREE.BufferGeometry();
    nextGeo.setAttribute('position', new THREE.BufferAttribute(targetPos, 3).setUsage(THREE.DynamicDrawUsage));
    nextGeo.setAttribute('color', new THREE.BufferAttribute(targetCol, 3).setUsage(THREE.DynamicDrawUsage));
    nextGeo.setAttribute('cellOptical', new THREE.BufferAttribute(targetOpt, 4).setUsage(THREE.DynamicDrawUsage));
    nextGeo.setIndex(new THREE.BufferAttribute(targetIdx, 1).setUsage(THREE.DynamicDrawUsage));
    nextGeo.setDrawRange(0, activeIndices);
    nextGeo.userData.lastIndexCount = activeIndices;
    nextGeo.userData.topologySig = topologySig;
    flowerMesh.geometry = nextGeo;
    if (wire) wire.geometry = nextGeo;
    geo.dispose();
    geo = nextGeo;
  } else {
    geo.setDrawRange(0, activeIndices);
    geo.userData.lastIndexCount = activeIndices;
    const colAttr = geo.getAttribute('color');
    const optAttr = geo.getAttribute('cellOptical');
    const idxAttr = geo.getIndex();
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
    if (geo.userData.topologySig !== topologySig) {
      if (activeIndices < idxAttr.array.length && idxAttr.clearUpdateRanges) {
        idxAttr.clearUpdateRanges();
        idxAttr.addUpdateRange(0, activeIndices);
      }
      idxAttr.needsUpdate = true;
      geo.userData.topologySig = topologySig;
    }
  }

  syncBloomPointsGeometry(bloomPoints, buffers.bloomAnchors, 0.03);
  updateTissuePositions(flw.physics, flowerMesh, bloomPoints, 0.03, lerp, displaySmoothing(dt, activeRate));
  easeFrames = 30;
}

function updateStudioSize() {
  if (!studioContainerRef.value || !renderer || !camera) return;
  const w = Math.max(64, studioContainerRef.value.clientWidth);
  const h = Math.max(64, studioContainerRef.value.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

watch(() => uiStore.theme, () => {
  const isDark = uiStore.theme === 'dark';
  flowerMesh?.material?.userData?.setTimeOfDay?.('noon', isDark, [3.5, 6, 4]);
  bloomPoints?.material?.userData?.setTimeOfDay?.('noon', isDark);
  rebuildPedestalScene();
  lastSignature = '';
});

onMounted(() => {
  const container = studioContainerRef.value;
  const canvas = studioCanvasRef.value;
  if (!container || !canvas) return;

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(36, 1, 0.1, 30);
  camera.position.set(1.35, 1.04, 1.45);

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.29, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 1.1;
  controls.maxDistance = 14;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.update();

  scene.add(new THREE.HemisphereLight(0xfffaf0, 0xd8c3a3, 1.25));
  const sun = new THREE.DirectionalLight(0xfff2dc, 1.75);
  sun.position.set(3.5, 6, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(512, 512);
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0xd9eff8, 0.5);
  rim.position.set(-3, 3, -3);
  scene.add(rim);

  rebuildPedestalScene();
  updateStudioSize();
  syncStudioSpecimen(performance.now());

  resizeObserver = new ResizeObserver(() => updateStudioSize());
  resizeObserver.observe(container);

  let previous = performance.now();
  let elapsed = 0;
  let growing = null;
  let lastLabHudMs = 0;
  const loop = (now) => {
    const dt = Math.min(0.08, (now - previous) / 1000);
    previous = now;
    if (growing !== store.labFlowerRef) {
      growing = store.labFlowerRef;
      elapsed = 0;
    }
    if (isRunning.value && store.labFlowerRef) {
      const interval = 2.2 / labSpeed.value;
      elapsed += dt;
      if (elapsed >= interval) {
        elapsed = Math.min(elapsed - interval, interval);
        const silentUi = labSpeed.value >= 4 && now - lastLabHudMs < 220;
        if (!silentUi) lastLabHudMs = now;
        store.growLabSpecimen(1, { silentUi });
      }
    } else {
      elapsed = 0;
    }
    rafId = requestAnimationFrame(loop);
    labPlantTime.value += dt;
    controls.update();
    syncStudioSpecimen(now, dt);
    if (wire && store.labFlowerRef) {
      wire.visible = marker.visible = inspect.value;
      if (inspect.value) {
        const physics = store.labFlowerRef.physics;
        const vIdx = physics._idToIdx ? physics._idToIdx[cellId.value] : (physics.idToIndex?.get(cellId.value) ?? -1);
        marker.visible = vIdx >= 0 && vIdx < physics.count;
        if (marker.visible) marker.position.fromBufferAttribute(flowerMesh.geometry.attributes.position, vIdx);
      }
    }
    renderer.render(scene, camera);
  };
  rafId = requestAnimationFrame(loop);
});

onBeforeUnmount(() => {
  compute.dispose();
  if (rafId) cancelAnimationFrame(rafId);
  if (resizeObserver) resizeObserver.disconnect();
  if (controls) controls.dispose();
  if (flowerMesh) {
    flowerMesh.geometry.dispose();
    flowerMesh.material.dispose();
    wire.material.dispose();
    marker.geometry.dispose();
    marker.material.dispose();
  }
  if (bloomPoints) {
    bloomPoints.geometry.dispose();
    bloomPoints.material.dispose();
  }
  if (renderer) renderer.dispose();
});
</script>

<style scoped>
.stride-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem;
  height: 36px;
  padding: 0 0.55rem;
  border-radius: 8px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}

.stride-btn small {
  color: var(--ed-emerald);
  font-weight: 700;
}

.water-shift-btn {
  height: 36px;
  padding: 0 0.65rem;
  border-radius: 8px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.stride-btn-on {
  border-color: var(--ed-emerald);
  background: var(--ed-emerald-tint);
  color: var(--ed-emerald);
}

.novel-tag {
  border-radius: 999px;
  padding: 1px 6px;
  font-size: 10px;
  font-weight: 800;
  background: var(--ed-emerald-tint);
  color: var(--ed-emerald);
}
</style>
