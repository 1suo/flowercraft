<template>
  <section
    class="fixed inset-x-0 top-[44px] bottom-[56px] z-20 overflow-y-auto lg:overflow-hidden"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto max-w-6xl lg:h-full flex flex-col gap-3 p-3 sm:p-5">
      <div class="flex items-center justify-between gap-3">
        <h1 class="ed-title">Plant lab</h1>
        <div class="ed-tabs">
          <button :aria-pressed="!breeding" @click="store.labMode = 'ontogenesis'">Grow</button>
          <button :aria-pressed="breeding" @click="switchToBreedingMode">Breed</button>
        </div>
      </div>
      <div class="flex min-h-0 flex-col lg:grid lg:grid-cols-12 lg:flex-1 gap-3 sm:gap-5">
      <!-- Primary Hero: Dedicated 3D Specimen Studio + Immediate Action Bar -->
      <div class="ed-card relative flex flex-col overflow-hidden shrink-0 lg:col-span-7 lg:h-full">
        <!-- Big Live Three.js Specimen Canvas with Floating Minimal Controls -->
        <div ref="studioContainerRef" class="relative lg:flex-1 min-h-[180px] w-full cursor-grab active:cursor-grabbing"
          :class="breeding ? 'h-[28dvh]' : 'h-[44dvh]'">
          <canvas ref="studioCanvasRef" class="block h-full w-full" @click="pickCell" />

          <!-- Top-Left Floating Specimen Picker + New Seed -->
          <div class="pointer-events-none absolute top-2 left-2 right-2 flex items-center justify-between gap-1.5">
            <div class="pointer-events-auto flex items-center gap-1 min-w-0">
              <select
                v-if="store.lineages.length"
                :value="store.labActiveNodeId"
                aria-label="Select Active Specimen"
                class="ed-surface rounded-xl px-2 py-1 text-xs font-bold outline-none cursor-pointer max-w-[34vw] sm:max-w-[200px] truncate"
                style="color: var(--ed-text)"
                @change="onSwitchSpecimen($event)"
              >
                <option v-for="lin in store.lineages" :key="lin.nodeId" :value="lin.nodeId">
                  G{{ lin.generation }} · {{ lin.name }}
                </option>
              </select>
              <button
                type="button"
                class="ed-btn !py-1 !px-2 !text-[11px] shrink-0"
                title="Create random seed"
                @click="store.createRandomSeed()"
              >
                + Seed
              </button>
            </div>

            <!-- Top-Right Compact Telemetry Pill + Inspect Toggle -->
            <div class="pointer-events-auto flex items-center gap-1 shrink-0">
              <button
                type="button"
                class="ed-btn !py-1 !px-2 !text-[11px]"
                :class="inspect ? 'ed-btn-lapis' : ''"
                :aria-pressed="inspect"
                @click="inspect = !inspect"
              >
                {{ inspect ? 'Done' : 'Inspect' }}
              </button>
            </div>
          </div>

          <span v-if="telemetry && !inspect" class="absolute bottom-3 left-3 text-xs ed-surface px-2 py-1 rounded">
            Age {{ telemetry.age }} · {{ telemetry.cellCount }} cells
          </span>
          <span
            v-if="inspect"
            class="pointer-events-none absolute bottom-2 left-2 text-[11px] font-semibold ed-surface rounded-lg px-2 py-1"
          >
            Tap mesh to inspect a cell
          </span>
        </div>

        <!-- Inline Cell Inspector Drawer (only when inspecting) -->
        <div v-if="inspect && selectedCell" class="px-3 py-2 text-xs space-y-1.5 border-t overflow-auto max-h-32" style="border-color: var(--ed-border)">
          <div class="flex items-center justify-between font-bold">
            <span>Cell {{ selectedCell.id }} · {{ selectedCell.neighbors }} nbrs</span>
            <span style="color: var(--ed-lapis)">{{ selectedCell.gene }}</span>
          </div>
          <div class="text-[11px]" style="color: var(--ed-text-muted)">
            Age {{ selectedCell.age }} · Energy {{ selectedCell.energy }}% · Turgor {{ selectedCell.turgor }}%
          </div>
          <div class="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
            <span v-for="item in selectedCell.contents" :key="item.id" class="inline-flex items-center gap-1">
              <i class="h-2.5 w-2.5 rounded-sm border border-black/10" :style="{ background: item.color }" />
              {{ item.name }} × {{ item.amount }}
            </span>
          </div>
        </div>

        <div v-if="!breeding" class="flex flex-wrap gap-2 p-2 items-center">
          <button class="ed-btn ed-btn-lapis" @click="inspect = false; autoGrow = false; store.growLabSpecimen(1)">Grow once</button>
          <button class="ed-btn" :aria-pressed="isRunning" @click="toggleRun">{{ isRunning ? 'Pause' : 'Auto' }}</button>
          <button
            class="ed-btn font-mono-num"
            :class="labSpeed > 1 ? 'ed-btn-lapis' : ''"
            title="Cycle Lab auto-growth speed (1×, 4×, 24×)"
            @click="cycleLabSpeed"
          >
            {{ labSpeed }}×
          </button>
          <button class="ed-btn" @click="store.regrowLabSpecimen()">Restart</button>
          <button class="ed-btn ml-auto" @click="store.beginPlantingLineageInGarden()">Plant</button>
        </div>
      </div>
      <div class="flex flex-col gap-3 lg:col-span-5 lg:h-full lg:overflow-y-auto pb-2">
        <template v-if="breeding">
          <button v-if="store.breedingCandidates.length && !editParents" class="ed-btn self-start" @click="editParents = true">
            Edit parents and traits
          </button>
          <div v-else class="ed-card p-3 space-y-2.5 shrink-0">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="font-display text-xl">Parent selection</div>
                <div class="text-[11px]" style="color: var(--ed-text-muted)">
                  Keep one or plant it directly
                </div>
              </div>
              <button
                type="button"
                class="ed-btn ed-btn-lapis !py-1.5 !px-3 !text-xs shrink-0"
                @click="screenSeedlings"
              >
                Grow 4 seedlings
              </button>
            </div>

            <!-- Co-Parent & Stride Controls -->
            <div class="grid gap-3">
              <label class="flex flex-col gap-1 text-xs">
                <span class="text-xs font-semibold" style="color: var(--ed-text-muted)">
                  Second parent
                </span>
                <select
                  v-model="store.labMateNodeId"
                  class="rounded-lg px-1.5 py-1 text-xs font-bold outline-none w-full"
                  style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
                >
                  <option :value="null">Self-mutate</option>
                  <option
                    v-for="mate in availableMates"
                    :key="mate.nodeId"
                    :value="mate.nodeId"
                  >
                    G{{ mate.generation }} · {{ mate.name }}
                  </option>
                </select>
              </label>

              <div class="flex flex-col gap-1 text-xs">
                <span class="text-xs font-semibold" style="color: var(--ed-text-muted)">
                  Variation
                </span>
                <div class="grid grid-cols-3 gap-1">
                  <button
                    v-for="opt in strideOptions"
                    :key="opt.id"
                    type="button"
                    class="rounded py-2 text-xs font-semibold"
                    :class="store.breeding.stride === opt.id ? 'ed-pill-lapis' : ''"
                    :style="store.breeding.stride !== opt.id ? { background: 'var(--ed-card)', color: 'var(--ed-text)' } : {}"
                    @click="store.breeding.stride = opt.id"
                  >
                    {{ opt.label }}
                  </button>
                </div>
              </div>
            </div>

            <!-- Trait Preservation Checkboxes -->
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold">
              <label class="inline-flex items-center gap-1 cursor-pointer">
                <input v-model="store.breeding.lockShape" type="checkbox" class="accent-[#264b82]" />
                <span>Lock shape</span>
              </label>
              <label class="inline-flex items-center gap-1 cursor-pointer">
                <input v-model="store.breeding.lockColor" type="checkbox" class="accent-[#264b82]" />
                <span>Lock color</span>
              </label>
              <label class="inline-flex items-center gap-1 cursor-pointer">
                <input v-model="store.breeding.mutateChemistry" type="checkbox" class="accent-[#c46d52]" />
                <span>Vary chemistry</span>
              </label>
            </div>
          </div>

          <!-- 2x2 Diverse Offspring Screening Grid -->
          <div v-if="store.breedingCandidates.length" ref="results" class="grid grid-cols-2 gap-2 pb-2 scroll-mt-3">
            <h2 class="col-span-2 font-display text-xl">Choose a seedling</h2>
            <div
              v-for="(cand, idx) in store.breedingCandidates"
              :key="cand.genotypeHex.slice(0, 24) + idx"
              class="ed-card p-2.5 flex flex-col gap-1.5"
            >
              <div class="flex items-center justify-between gap-1">
                <div class="min-w-0">
                  <div class="truncate text-xs font-extrabold">{{ cand.flower.name }}</div>
                  <div class="text-[10px] truncate" style="color: var(--ed-text-muted)">
                    Generation {{ cand.generation }}
                  </div>
                </div>
                <span
                  class="rounded-full px-1.5 py-0.5 text-[10px] font-bold font-mono-num shrink-0"
                  style="background: var(--ed-card-muted); color: var(--ed-lapis)"
                >
                  {{ Math.round((cand.summary.fitness.score || 0) * 100) }}%
                </span>
              </div>

              <div class="h-28 w-full">
                <SpecimenMiniPreview class="h-full w-full" :flower="cand.flower" :revision="idx" />
              </div>

              <div class="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  class="ed-btn !py-1 !px-1.5 !text-[11px]"
                  @click="store.adoptBredCandidate(cand, false)"
                >
                  Keep
                </button>
                <button
                  type="button"
                  class="ed-btn ed-btn-terracotta !py-1 !px-1.5 !text-[11px]"
                  @click="store.adoptBredCandidate(cand, true)"
                >
                  Plant
                </button>
              </div>
            </div>
          </div>

        </template>

        <!-- TAB 2: Secondary Passive Telemetry (Compact Health, Pigments & Genes) -->
        <template v-else-if="telemetry">
          <div class="ed-card p-3 space-y-2.5 shrink-0">
            <div class="flex items-center justify-between gap-2">
              <div>
                <div class="font-display text-xl">{{ telemetry.formLabel }}</div>
                <div class="text-[11px]" style="color: var(--ed-text-muted)">
                  Fit {{ Math.round((telemetry.fitness.score || 0) * 100) }}% · {{ Math.round(telemetry.expressionRatio * 100) }}% genes active
                </div>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div v-for="bar in fitnessBars" :key="bar.label" class="py-1">
                <div class="flex items-center justify-between text-[11px] font-bold mb-1">
                  <span>{{ bar.label }}</span>
                  <span class="font-mono-num">{{ Math.round(bar.value * 100) }}%</span>
                </div>
                <div class="h-1.5 w-full rounded-full overflow-hidden" style="background: rgba(150, 124, 90, 0.2)">
                  <div
                    class="h-full rounded-full transition-all duration-300"
                    :style="{ width: `${Math.round(bar.value * 100)}%`, background: bar.color }"
                  />
                </div>
              </div>
            </div>
          </div>

          <!-- Synthesized Tissue Chromophores -->
          <div class="ed-card p-3 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold">Tissue pigments</span>
              <button type="button" class="text-[11px] font-bold underline" style="color: var(--ed-lapis)" @click="store.showShrine()">
                Open shrine
              </button>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <div
                v-for="mol in telemetry.spectrum"
                :key="mol.id"
                class="ed-card-muted px-2 py-1 flex items-center gap-1.5 text-[11px]"
              >
                <span
                  class="inline-block h-3 w-3 rounded-full border border-black/15 shrink-0"
                  :style="{
                    background: `rgb(${Math.round(mol.rgb[0] * 255)}, ${Math.round(mol.rgb[1] * 255)}, ${Math.round(mol.rgb[2] * 255)})`,
                  }"
                />
                <span class="font-bold">{{ mol.name }}</span>
                <span class="font-mono-num text-[10px]" style="color: var(--ed-text-muted)">{{ mol.formula }}</span>
              </div>
            </div>
          </div>

          <details class="ed-card p-3 space-y-2">
            <summary class="cursor-pointer text-xs font-bold">Gene activity · {{ Math.round(telemetry.expressionRatio * 100) }}% active</summary>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1">
              <div
                v-for="gene in geneCards"
                :key="gene.index"
                class="ed-card-muted px-2 py-1.5 flex flex-col gap-0.5"
                :style="gene.expressed ? { borderColor: 'var(--ed-lapis)' } : { opacity: 0.68 }"
              >
                <div class="flex items-center justify-between text-[11px] font-extrabold">
                  <span>Gene {{ gene.index + 1 }}</span>
                  <span
                    class="rounded-full px-1.5 text-[9px]"
                    :style="{
                      background: gene.expressed ? 'var(--ed-lapis)' : 'var(--ed-card)',
                      color: gene.expressed ? '#fff' : 'var(--ed-text-muted)',
                    }"
                  >
                    {{ gene.expressed ? 'ON' : 'OFF' }}
                  </span>
                </div>
                <div class="text-[10px] font-mono-num" style="color: var(--ed-text-muted)">
                  {{ gene.ops }} ops · {{ gene.threshold }}
                </div>
              </div>
            </div>
          </details>
        </template>
      </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { createIdleCompute } from "../../flower/idleCompute.js";
const compute = createIdleCompute();
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { displaySmoothing, growthEase, growthProgress, updateTissuePositions } from '../diorama/tissueMotion.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import SpecimenMiniPreview from '../hud/SpecimenMiniPreview.vue';

const store = useStore();
const uiStore = useUiStore();

const studioContainerRef = ref(null);
const studioCanvasRef = ref(null);

const telemetry = computed(() => store.labTelemetry);
const inspect = ref(false);
const breeding = computed(() => store.labMode === 'breed');
const autoGrow = ref(true);
const LAB_SPEEDS = [1, 4, 24];
const labSpeed = ref(1);
const isRunning = computed(() => autoGrow.value && !inspect.value && !breeding.value);
const cellId = ref(1);

function cycleLabSpeed() {
  const idx = LAB_SPEEDS.indexOf(labSpeed.value);
  labSpeed.value = LAB_SPEEDS[(idx + 1) % LAB_SPEEDS.length];
  if (!isRunning.value) {
    inspect.value = false;
    autoGrow.value = true;
  }
}

function toggleRun() {
  if (isRunning.value) {
    autoGrow.value = false;
    store.flushLabUi?.();
  } else {
    inspect.value = false;
    autoGrow.value = true;
  }
}
const selectedCell = computed(() => {
  void store.simRevision;
  const plant = store.labFlowerRef;
  const cell = plant?.cells.get(cellId.value);
  if (!cell) return null;
  return {
    id: cell.id, age: cell.age, neighbors: plant.hypergraph.degree(cell.id),
    gene: cell.age && cell.lastGeneIndex >= 0 ? 'Primary gene ' + (cell.lastGeneIndex + 1) : 'No expression yet',
    energy: Math.round(cell.energy*100), turgor: Math.round(cell.turgor*100),
    contents: [...cell.chemicals.values()].sort((a,b) => b.amount - a.amount).map(({chemical,amount}) => ({
      id: chemical.id, name: chemical.name, amount: Number(amount.toPrecision(2)),
      color: new THREE.Color(...chemical.optics.rgb).getStyle(),
    })),
  };
});

function pickCell(event) {
  if (!inspect.value || !flowerMesh) return;
  const rect = studioCanvasRef.value.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((event.clientX-rect.left)*2/rect.width-1,
    1-(event.clientY-rect.top)*2/rect.height), camera);
  const hit = ray.intersectObject(flowerMesh, false)[0];
  if (!hit || !hit.face) return;
  const vertices = flowerMesh.geometry.attributes.position;
  const cornerAttrs = [hit.face.a, hit.face.b, hit.face.c];
  const distances = cornerAttrs.map((attrIdx) => new THREE.Vector3().fromBufferAttribute(vertices, attrIdx).distanceToSquared(hit.point));
  const bestCorner = distances.indexOf(Math.min(...distances));
  const phys = store.labFlowerRef.physics;
  cellId.value = phys.indexToId[cornerAttrs[bestCorner]] ?? store.labFlowerRef.hypergraph.getFaceVertices(hit.faceIndex)[bestCorner];
}

watch(() => store.labFlowerRef, () => {
  cellId.value = 1;
  inspect.value = false;
});

const strideOptions = [
  { id: 'refine', label: 'Subtle' },
  { id: 'explore', label: 'Balanced' },
  { id: 'wild', label: 'Wild' },
];

const availableMates = computed(() =>
  store.lineages.filter((x) => x.nodeId !== store.labActiveNodeId),
);

const fitnessBars = computed(() => {
  const f = telemetry.value?.fitness;
  if (!f) return [];
  return [
    { label: 'Light', value: f.solarCapture || 0, color: '#d49a3c' },
    { label: 'Hydration', value: f.hydraulicBalance || 0, color: '#355f9c' },
    { label: 'Structure', value: f.structuralIntegrity || 0, color: '#3a874c' },
    { label: 'Pollen', value: f.pollenExport || 0, color: '#c46d52' },
  ];
});

const geneCards = computed(() => {
  void store.simRevision;
  const flw = store.labFlowerRef;
  if (!flw) return [];
  return flw.genotype.getCompiledContracts().map((gene, index) => ({
    index,
    expressed: flw.expressedGenes.has(index),
    ops: gene.opcodes.length,
    threshold: gene.threshold.toFixed(2),
  }));
});

const editParents = ref(false);
const results = ref(null);
async function screenSeedlings() {
  store.generateLabBreedingBatch();
  editParents.value = false;
  await nextTick();
  results.value?.scrollIntoView({ block: 'nearest' });
}

function switchToBreedingMode() {
  store.labMode = 'breed';
}

function onSwitchSpecimen(event) {
  const nodeId = event.target?.value;
  if (nodeId) store.openLineageInLab(nodeId);
}

// --- Dedicated 3D Close-Up Pedestal Renderer ---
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
let lastSignature = '';
let unfolded = true;
let easeFrames = 0;

function rebuildPedestalScene() {
  if (!scene) return;
  const dark = uiStore.theme === 'dark';
  scene.background = new THREE.Color(dark ? 0x161920 : 0xf4ede0);

  // Remove old plinth meshes if theme changed
  const oldPlinth = scene.getObjectByName('edenica-plinth');
  if (oldPlinth) scene.remove(oldPlinth);

  const plinth = new THREE.Group();
  plinth.name = 'edenica-plinth';

  const stoneMat = new THREE.MeshStandardMaterial({
    color: dark ? 0x2a2f3a : 0xe9dec9,
    roughness: 0.78,
  });
  const friezeMat = new THREE.MeshStandardMaterial({
    color: dark ? 0xd59f48 : 0x977647,
    roughness: 0.62,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x54897e,
    roughness: 0.18,
    transparent: true,
    opacity: 0.85,
  });
  const soilMat = new THREE.MeshStandardMaterial({
    color: 0x5c4734,
    roughness: 0.92,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.24, 32), stoneMat);
  base.position.y = -0.14;
  base.receiveShadow = true;
  plinth.add(base);

  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 0.97, 0.06, 32), friezeMat);
  band.position.y = -0.04;
  plinth.add(band);

  const waterRing = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 0.03, 32), waterMat);
  waterRing.position.y = -0.005;
  plinth.add(waterRing);

  const soilCore = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.05, 24), soilMat);
  soilCore.position.y = 0.005;
  soilCore.receiveShadow = true;
  plinth.add(soilCore);

  plinth.scale.set(.55, 1, .55);
  scene.add(plinth);
}

function syncStudioSpecimen(now, dt = 0) {
  if (!scene) return;
  const flw = store.labFlowerRef;
  if (!flw) return;

  // Auto-growth fires every (2.2 / labSpeed) s: unfold over nearly that whole interval.
  const activeRate = isRunning.value ? labSpeed.value : 1;
  const lerp = growthProgress(flw, now, (2200 / labSpeed.value) * 0.95);
  const sig = `${flw.id}:${flw.age}:${flw.hypergraph.topologyRevision}:${flw._stateMutationRev}`;
  const moved = flw.physics.relax(dt, compute, { rate: activeRate });
  if (sig === lastSignature && flowerMesh) {
    // Keep easing a few frames after motion stops so the low-pass settles.
    if (moved || !unfolded) easeFrames = 30;
    if (easeFrames > 0) {
      easeFrames--;
      updateTissuePositions(flw.physics, flowerMesh, bloomPoints, .03, lerp, displaySmoothing(dt, activeRate));
    }
    unfolded = lerp >= 1;
    return;
  }
  lastSignature = sig;
  unfolded = lerp >= 1;

  const existingGeo = flowerMesh?.geometry;
  const existingPos = existingGeo?.getAttribute('position');
  const existingCol = existingGeo?.getAttribute('color');
  const existingIdx = existingGeo?.getIndex();
  const vFloats = Math.max(12, flw.hypergraph.vertexCount * 3);
  const cornerCount = flw.hypergraph.faceCount * 3;
  const canReuse = Boolean(
    existingPos && existingCol && existingIdx
    && existingPos.array.length >= vFloats
    && existingIdx.array.length >= cornerCount,
  );
  let targetPos = canReuse ? existingPos.array : null;
  let targetCol = canReuse ? existingCol.array : null;
  let targetIdx = canReuse ? existingIdx.array : null;
  if (!canReuse) {
    let vCap = Math.max(192, existingPos ? existingPos.array.length : 192);
    while (vCap < vFloats) vCap *= 2;
    let iCap = Math.max(384, existingIdx ? existingIdx.array.length : 384);
    while (iCap < cornerCount) iCap *= 2;
    targetPos = new Float32Array(vCap);
    targetCol = new Float32Array(vCap);
    targetIdx = new Uint16Array(iCap);
  } else if (cornerCount < targetIdx.length) {
    const prevDrawn = existingGeo.userData.lastIndexCount || 0;
    if (cornerCount < prevDrawn) targetIdx.fill(0, cornerCount, prevDrawn);
  }
  const buffers = flw.toIndexedRenderBuffers(lerp, {
    positions: targetPos,
    colors: targetCol,
    indices: targetIdx,
    skipPositions: true,
  });
  const activeVFloats = buffers.vertexCount * 3;
  const activeIndices = buffers.indexCount;
  flw.physics.displayProgress = growthEase(lerp);

  if (!flowerMesh) {
    const geo = new THREE.BufferGeometry();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.04,
      side: THREE.DoubleSide,
      flatShading: true,
    });
    flowerMesh = new THREE.Mesh(geo, mat);
    flowerMesh.castShadow = true;
    flowerMesh.receiveShadow = true;
    flowerMesh.frustumCulled = false;
    scene.add(flowerMesh);
    wire = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      wireframe: true, transparent: true, opacity: 0.6, color: 0xfff3cc,
    }));
    wire.frustumCulled = false;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = 1;
    mat.polygonOffsetUnits = 1;
    marker = new THREE.Mesh(new THREE.SphereGeometry(0.047,12,8),new THREE.MeshBasicMaterial({ color:0xffcb38, depthTest:false }));
    marker.renderOrder = 2;
    bloomPoints = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.PointsMaterial({ size: 0.055, vertexColors: true, transparent: true, opacity: 0.9 }),
    );
    bloomPoints.visible = false;
    scene.add(wire, marker, bloomPoints);
  }

  let geo = flowerMesh.geometry;
  const topologySig = `${flw.id}:${flw.hypergraph.topologyRevision}`;
  if (!canReuse) {
    const nextGeo = new THREE.BufferGeometry();
    nextGeo.setAttribute('position', new THREE.BufferAttribute(targetPos, 3).setUsage(THREE.DynamicDrawUsage));
    nextGeo.setAttribute('color', new THREE.BufferAttribute(targetCol, 3).setUsage(THREE.DynamicDrawUsage));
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
    const idxAttr = geo.getIndex();
    if (activeVFloats < colAttr.array.length && colAttr.clearUpdateRanges) {
      colAttr.clearUpdateRanges();
      colAttr.addUpdateRange(0, activeVFloats);
    }
    colAttr.needsUpdate = true;
    if (geo.userData.topologySig !== topologySig) {
      if (activeIndices < idxAttr.array.length && idxAttr.clearUpdateRanges) {
        idxAttr.clearUpdateRanges();
        idxAttr.addUpdateRange(0, activeIndices);
      }
      idxAttr.needsUpdate = true;
      geo.userData.topologySig = topologySig;
    }
  }

  const n = buffers.bloomAnchors.length;
  if (n > 0) {
    const pGeo = bloomPoints.geometry;
    const bPosAttr = pGeo.getAttribute('position');
    const bColAttr = pGeo.getAttribute('color');
    const reuse = bPosAttr && bColAttr && bPosAttr.array.length === n * 3;
    const pArr = reuse ? bPosAttr.array : new Float32Array(n * 3);
    const cArr = reuse ? bColAttr.array : new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = buffers.bloomAnchors[i];
      pArr[i * 3] = a.x;
      pArr[i * 3 + 1] = a.y + 0.03;
      pArr[i * 3 + 2] = a.z;
      cArr[i * 3] = Math.min(1, a.r + 0.25);
      cArr[i * 3 + 1] = Math.min(1, a.g + 0.22);
      cArr[i * 3 + 2] = Math.min(1, a.b + 0.25);
    }
    if (!reuse) {
      pGeo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
      pGeo.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
    } else {
      bPosAttr.needsUpdate = true;
      bColAttr.needsUpdate = true;
    }
    pGeo.computeBoundingSphere();
    bloomPoints.userData.indices = buffers.bloomAnchors.map(a => a.index);
    bloomPoints.visible = true;
  } else {
    bloomPoints.visible = false;
  }
  // Draw through the per-vertex low-pass so divisions stay continuous.
  updateTissuePositions(flw.physics, flowerMesh, bloomPoints, .03, lerp, displaySmoothing(dt, activeRate));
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

watch(
  () => uiStore.theme,
  () => {
    rebuildPedestalScene();
    lastSignature = '';
  },
);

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
  controls.target.set(0, .29, 0);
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
    const dt = Math.min(.08, (now - previous) / 1000);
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
        const silentUi = labSpeed.value >= 4 && (now - lastLabHudMs < 220);
        if (!silentUi) lastLabHudMs = now;
        store.growLabSpecimen(1, { silentUi });
      }
    } else elapsed = 0;
    rafId = requestAnimationFrame(loop);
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
