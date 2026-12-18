<template>
  <section
    class="fixed inset-x-0 top-[48px] bottom-[52px] z-20 overflow-y-auto lg:overflow-hidden"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto flex lg:h-full max-w-6xl flex-col lg:grid lg:grid-cols-12 gap-3.5 p-3 sm:p-5">
      <!-- Left / Top: 3D Specimen Pedestal Studio -->
      <div class="ed-card relative flex flex-col overflow-hidden shrink-0 lg:col-span-6 lg:h-full">
        <div class="flex items-center justify-between px-3 py-2.5 gap-2 border-b" style="border-color: var(--ed-border)">
          <div class="text-xs font-bold">
            <span>G{{ telemetry?.generation ?? 0 }}</span>
            <span class="mx-1 opacity-40">·</span>
            <span>Age {{ telemetry?.age ?? 0 }}</span>
            <span class="mx-1 opacity-40">·</span>
            <span style="color: var(--ed-text-muted)">{{ telemetry?.cellCount ?? 0 }} cells</span>
          </div>

          <select
            v-if="store.lineages.length"
            :value="store.labActiveNodeId"
            aria-label="Select specimen"
            class="ed-surface rounded-xl px-2.5 py-1 text-xs font-bold outline-none cursor-pointer max-w-[190px]"
            style="color: var(--ed-text)"
            @change="onSwitchSpecimen($event)"
          >
            <option v-for="lin in store.lineages" :key="lin.nodeId" :value="lin.nodeId">
              G{{ lin.generation }} · {{ lin.name }}
            </option>
          </select>
        </div>

        <!-- Live Three.js Close-Up Specimen Canvas -->
        <div ref="studioContainerRef" class="relative lg:flex-1 h-[34dvh] w-full min-h-[220px] cursor-grab active:cursor-grabbing">
          <canvas ref="studioCanvasRef" class="block h-full w-full" @click="pickCell" />
          <button
            type="button"
            class="absolute top-2.5 right-2.5 ed-btn !py-1 !px-2.5 !text-[11px]"
            :aria-pressed="inspect"
            @click="inspect = !inspect"
          >
            {{ inspect ? 'Hide cells' : 'Inspect cells' }}
          </button>
          <span
            v-if="inspect"
            class="pointer-events-none absolute bottom-2.5 left-2.5 text-[11px] font-medium ed-surface rounded-lg px-2.5 py-1"
          >
            Tap the plant to inspect a cell
          </span>
        </div>

        <!-- Selected Cell Inspector -->
        <div
          v-if="inspect && selectedCell"
          class="px-3 py-2.5 text-xs space-y-1.5 border-t overflow-auto max-h-36"
          style="border-color: var(--ed-border); background: var(--ed-card-muted)"
        >
          <div class="flex items-center justify-between font-bold">
            <span>Cell #{{ selectedCell.id }} · {{ selectedCell.neighbors }} neighbors</span>
            <span style="color: var(--ed-lapis)">{{ selectedCell.gene }}</span>
          </div>
          <div class="text-[11px]" style="color: var(--ed-text-muted)">
            Age {{ selectedCell.age }} · Energy {{ selectedCell.energy }}% · Moisture {{ selectedCell.moisture }}%
          </div>
          <div v-if="selectedCell.contents.length" class="flex flex-wrap gap-1.5 pt-0.5">
            <span
              v-for="item in selectedCell.contents"
              :key="item.id"
              class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-mono-num"
              style="background: var(--ed-card); border: 1px solid var(--ed-border)"
            >
              <i class="h-2.5 w-2.5 rounded-full border border-black/15" :style="{ background: item.color }" />
              {{ item.formula }} × {{ item.amount }}
            </span>
          </div>
        </div>

        <!-- Pedestal Controls -->
        <div
          class="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-2 border-t"
          style="background: var(--ed-surface-solid); border-color: var(--ed-border)"
        >
          <div class="flex items-center gap-1.5">
            <button type="button" class="ed-btn !py-1.5 !px-2.5 !text-xs" @click="store.growLabSpecimen(1)">
              +1 Step
            </button>
            <button type="button" class="ed-btn !py-1.5 !px-2.5 !text-xs" @click="store.growLabSpecimen(5)">
              +5 Steps
            </button>
            <button type="button" class="ed-btn !py-1.5 !px-2.5 !text-xs" @click="store.regrowLabSpecimen()">
              Reset
            </button>
          </div>

          <button
            type="button"
            class="ed-btn ed-btn-terracotta !py-1.5 !px-3 !text-xs"
            @click="store.beginPlantingLineageInGarden()"
          >
            Plant in Garden
          </button>
        </div>
      </div>

      <!-- Right / Bottom: Growth & Breeding Workbench -->
      <div class="flex flex-col gap-3 lg:col-span-6 lg:h-full lg:overflow-y-auto pr-0.5">
        <!-- Contextual Milestone Hint -->
        <div
          v-if="store.cjmState.activeChapter?.targetScreen === 'lab'"
          class="ed-card px-3 py-2 text-xs flex items-center justify-between gap-2"
        >
          <span>
            {{ store.labMode === 'breed'
              ? 'Breed four seedlings and keep or plant your favorite.'
              : store.cjmState.activeChapter.step === 2
                ? 'Tap +1 Step to grow this lab copy without altering your garden.'
                : 'Switch to Breeding to raise four new seedlings.' }}
          </span>
        </div>

        <!-- Mode Switch -->
        <div class="ed-card p-1 grid grid-cols-2 gap-1 shrink-0">
          <button
            type="button"
            class="rounded-xl py-1.5 px-3 text-xs font-extrabold transition-all"
            :class="store.labMode === 'ontogenesis' ? 'ed-pill-lapis' : ''"
            :style="store.labMode !== 'ontogenesis' ? { color: 'var(--ed-text-muted)' } : {}"
            @click="store.labMode = 'ontogenesis'"
          >
            Growth
          </button>
          <button
            type="button"
            class="rounded-xl py-1.5 px-3 text-xs font-extrabold transition-all"
            :class="store.labMode === 'breed' ? 'ed-pill-lapis' : ''"
            :style="store.labMode !== 'breed' ? { color: 'var(--ed-text-muted)' } : {}"
            @click="store.labMode = 'breed'"
          >
            Breeding
          </button>
        </div>

        <!-- Growth View: Vitality, Genome Activity Strip & Synthesized Compounds -->
        <template v-if="store.labMode === 'ontogenesis' && telemetry">
          <div class="ed-card p-3.5 space-y-3">
            <div class="flex items-center justify-between">
              <span class="text-xs font-extrabold uppercase tracking-wider">Vitality</span>
              <span class="ed-pill-lapis px-2.5 py-0.5 text-xs font-mono-num">
                {{ Math.round((telemetry.fitness.score || 0) * 100) }}%
              </span>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div v-for="bar in fitnessBars" :key="bar.label" class="ed-card-muted p-2.5">
                <div class="flex items-center justify-between text-xs font-bold mb-1">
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

          <div class="ed-card p-3.5 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-extrabold uppercase tracking-wider">Genome Expression</span>
              <span class="text-xs font-mono-num" style="color: var(--ed-text-muted)">
                {{ activeGeneCount }} / {{ geneSegments.length }} genes active
              </span>
            </div>

            <!-- Compact Visual Genome Barcode Strip -->
            <div
              class="flex h-3.5 w-full gap-0.5 rounded-lg p-0.5"
              style="background: var(--ed-card-muted); border: 1px solid var(--ed-border)"
            >
              <span
                v-for="seg in geneSegments"
                :key="seg.index"
                class="flex-1 rounded-sm transition-colors"
                :title="`Gene ${seg.index + 1} (${seg.expressed ? 'Active' : 'Silent'})`"
                :style="{
                  background: seg.isInspected
                    ? 'var(--ed-terracotta)'
                    : seg.expressed
                      ? 'var(--ed-lapis)'
                      : 'rgba(150, 124, 90, 0.18)',
                }"
              />
            </div>

            <div class="pt-1 space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-xs font-extrabold uppercase tracking-wider">Tissue Compounds</span>
                <span class="text-[11px]" style="color: var(--ed-text-muted)">
                  Spring: {{ store.aqueductSummary.title }}
                </span>
              </div>

              <div class="flex flex-wrap gap-1.5">
                <div
                  v-for="mol in telemetry.spectrum"
                  :key="mol.id"
                  class="ed-card-muted px-2.5 py-1 flex items-center gap-1.5 text-xs"
                >
                  <span
                    class="inline-block h-3 w-3 rounded-full border border-black/15 shrink-0"
                    :style="{
                      background: `rgb(${Math.round(mol.rgb[0] * 255)}, ${Math.round(mol.rgb[1] * 255)}, ${Math.round(mol.rgb[2] * 255)})`,
                    }"
                  />
                  <span class="font-bold font-mono-num">{{ mol.formula }}</span>
                  <span class="font-mono-num text-[10.5px]" style="color: var(--ed-text-muted)">× {{ mol.amount }}</span>
                </div>
              </div>
            </div>
          </div>
        </template>

        <!-- Breeding View: Parent Crossover & 4-Seedling Selection -->
        <template v-else>
          <div class="ed-card p-3.5 space-y-3">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label class="ed-card-muted p-2.5 flex flex-col gap-1 text-xs">
                <span class="text-[10.5px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
                  Second parent
                </span>
                <select
                  v-model="store.labMateNodeId"
                  class="rounded-lg px-2 py-1 text-xs font-bold outline-none"
                  style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
                >
                  <option :value="null">None (self-mutate)</option>
                  <option
                    v-for="mate in availableMates"
                    :key="mate.nodeId"
                    :value="mate.nodeId"
                  >
                    G{{ mate.generation }} · {{ mate.name }}
                  </option>
                </select>
              </label>

              <div class="ed-card-muted p-2.5 flex flex-col gap-1 text-xs">
                <span class="text-[10.5px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
                  Variation
                </span>
                <div class="grid grid-cols-3 gap-1">
                  <button
                    v-for="opt in strideOptions"
                    :key="opt.id"
                    type="button"
                    class="rounded-lg py-1 text-[11px] font-bold transition-all"
                    :class="store.breeding.stride === opt.id ? 'ed-pill-lapis' : ''"
                    :style="store.breeding.stride !== opt.id ? { background: 'var(--ed-card)', color: 'var(--ed-text)' } : {}"
                    @click="store.breeding.stride = opt.id"
                  >
                    {{ opt.label }}
                  </button>
                </div>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div class="flex flex-wrap items-center gap-3 text-xs font-semibold">
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input v-model="store.breeding.lockShape" type="checkbox" class="accent-[#264b82]" />
                  <span>Keep shape</span>
                </label>
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input v-model="store.breeding.lockColor" type="checkbox" class="accent-[#264b82]" />
                  <span>Keep color</span>
                </label>
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input v-model="store.breeding.mutateChemistry" type="checkbox" class="accent-[#c46d52]" />
                  <span>Vary spring</span>
                </label>
              </div>

              <button
                type="button"
                class="ed-btn ed-btn-lapis !py-1.5 !px-3.5 !text-xs ml-auto"
                @click="store.generateLabBreedingBatch()"
              >
                Breed 4 seedlings
              </button>
            </div>
          </div>

          <!-- 2x2 Diverse Offspring Grid -->
          <div v-if="store.breedingCandidates.length" class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pb-2">
            <div
              v-for="(cand, idx) in store.breedingCandidates"
              :key="cand.genotypeHex.slice(0, 24) + idx"
              class="ed-card p-2.5 flex flex-col gap-2"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="truncate text-xs font-extrabold">{{ cand.flower.name }}</div>
                  <div class="text-[10.5px]" style="color: var(--ed-text-muted)">
                    G{{ cand.generation ?? cand.flower.generation }} · {{ cand.summary.cellCount }} cells
                  </div>
                </div>
                <span
                  class="rounded-full px-2 py-0.5 text-[10.5px] font-bold font-mono-num shrink-0"
                  style="background: var(--ed-card-muted); color: var(--ed-lapis)"
                >
                  {{ Math.round((cand.summary.fitness.score || 0) * 100) }}%
                </span>
              </div>

              <div class="h-28 w-full">
                <SpecimenMiniPreview :flower="cand.flower" :revision="idx" />
              </div>

              <div class="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  class="ed-btn !py-1 !px-2 !text-[11px]"
                  @click="store.adoptBredCandidate(cand, false)"
                >
                  Keep
                </button>
                <button
                  type="button"
                  class="ed-btn ed-btn-terracotta !py-1 !px-2 !text-[11px]"
                  @click="store.adoptBredCandidate(cand, true)"
                >
                  Keep &amp; Plant
                </button>
              </div>
            </div>
          </div>
        </template>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { clamp01 } from '../../flower/determinism.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import SpecimenMiniPreview from '../hud/SpecimenMiniPreview.vue';

const store = useStore();
const uiStore = useUiStore();

const studioContainerRef = ref(null);
const studioCanvasRef = ref(null);

const telemetry = computed(() => store.labTelemetry);
const inspect = ref(false);
const cellId = ref(1);

const selectedCell = computed(() => {
  void store.simRevision;
  const plant = store.labFlowerRef;
  const cell = plant?.cells.get(cellId.value);
  if (!cell) return null;
  return {
    id: cell.id,
    age: cell.age,
    geneIndex: cell.lastGeneIndex,
    neighbors: plant.hypergraph.degree(cell.id),
    gene: cell.age && cell.lastGeneIndex >= 0 ? `Gene ${cell.lastGeneIndex + 1}` : 'Basal',
    energy: Math.round(cell.energy * 100),
    moisture: Math.round(cell.moisture * 100),
    contents: [...cell.chemicals.values()]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 4)
      .map(({ chemical, amount }) => ({
        id: chemical.id,
        formula: chemical.formula,
        amount: Number(amount.toPrecision(2)),
        color: new THREE.Color(...chemical.optics.rgb).getStyle(),
      })),
  };
});

function pickCell(event) {
  if (!inspect.value || !flowerMesh) return;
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
  if (!hit) return;
  const ids = store.labFlowerRef.hypergraph.faces[hit.faceIndex];
  const vertices = flowerMesh.geometry.attributes.position;
  const distances = ids.map((_, i) => (
    new THREE.Vector3().fromBufferAttribute(vertices, hit.faceIndex * 3 + i).distanceToSquared(hit.point)
  ));
  cellId.value = ids[distances.indexOf(Math.min(...distances))];
}

watch(() => store.labFlowerRef, () => {
  cellId.value = 1;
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
    { label: 'Bloom', value: f.reproductiveBloom || 0, color: '#c46d52' },
  ];
});

const geneSegments = computed(() => {
  void store.simRevision;
  const flw = store.labFlowerRef;
  if (!flw) return [];
  const inspectedGene = inspect.value ? selectedCell.value?.geneIndex : -1;
  return flw.genotype.getCompiledContracts().map((_, index) => ({
    index,
    expressed: flw.expressedGenes.has(index),
    isInspected: inspectedGene === index,
  }));
});

const activeGeneCount = computed(() => geneSegments.value.filter((g) => g.expressed).length);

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

function rebuildPedestalScene() {
  if (!scene) return;
  const dark = uiStore.theme === 'dark';
  scene.background = new THREE.Color(dark ? 0x161920 : 0xf4ede0);

  const oldPlinth = scene.getObjectByName('edenica-plinth');
  if (oldPlinth) {
    oldPlinth.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
    scene.remove(oldPlinth);
  }

  const plinth = new THREE.Group();
  plinth.name = 'edenica-plinth';

  const stoneMat = new THREE.MeshStandardMaterial({
    color: dark ? 0x2a2f3a : 0xe9dec9,
    roughness: 0.78,
  });
  const friezeMat = new THREE.MeshStandardMaterial({
    color: dark ? 0xd59f48 : 0xc56f53,
    roughness: 0.62,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: dark ? 0x278394 : 0x2d8d9c,
    roughness: 0.18,
    metalness: 0.06,
  });
  const soilMat = new THREE.MeshStandardMaterial({
    color: 0x58402c,
    roughness: 0.92,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.24, 32), stoneMat);
  base.position.y = -0.14;
  base.receiveShadow = true;
  plinth.add(base);

  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 0.97, 0.05, 32), friezeMat);
  band.position.y = -0.04;
  plinth.add(band);

  const waterRing = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 0.03, 32), waterMat);
  waterRing.position.y = -0.005;
  plinth.add(waterRing);

  const soilCore = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.60, 0.05, 24), soilMat);
  soilCore.position.y = 0.005;
  soilCore.receiveShadow = true;
  plinth.add(soilCore);

  scene.add(plinth);
}

function syncStudioSpecimen(now) {
  if (!scene) return;
  const flw = store.labFlowerRef;
  if (!flw) return;

  const elapsed = now - (flw.lastGrowAt || 0);
  const lerp = clamp01(elapsed / 420);
  const isAnimating = lerp < 1;
  const sig = `${flw.id}:${flw.age}:${store.simRevision}`;

  if (!isAnimating && sig === lastSignature && flowerMesh) return;
  lastSignature = isAnimating ? '' : sig;

  const buffers = flw.toRenderBuffers(lerp);

  if (!flowerMesh) {
    const geo = new THREE.BufferGeometry();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.04,
      side: THREE.DoubleSide,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    flowerMesh = new THREE.Mesh(geo, mat);
    flowerMesh.castShadow = true;
    flowerMesh.receiveShadow = true;
    scene.add(flowerMesh);

    wire = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        wireframe: true,
        transparent: true,
        opacity: 0.55,
        color: 0xfff3cc,
      }),
    );
    marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffcb38, depthTest: false }),
    );
    marker.renderOrder = 2;
    scene.add(wire, marker);
  }

  flowerMesh.geometry.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
  flowerMesh.geometry.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3));
  flowerMesh.geometry.computeVertexNormals();
  flowerMesh.geometry.computeBoundingSphere();

  if (!isAnimating) {
    const bounds = flowerMesh.geometry.boundingSphere;
    const target = bounds.center.clone();
    const distance = Math.max(
      2.8,
      (bounds.radius + 0.18) / (Math.sin((camera.fov * Math.PI) / 360) * Math.min(camera.aspect, 1)),
    );
    camera.position.sub(controls.target).setLength(distance).add(target);
    controls.target.copy(target);
    controls.update();
  }

  if (bloomPoints) {
    bloomPoints.geometry.dispose();
    bloomPoints.material.dispose();
    scene.remove(bloomPoints);
    bloomPoints = null;
  }

  if (buffers.bloomAnchors.length > 0) {
    const pArr = new Float32Array(buffers.bloomAnchors.length * 3);
    const cArr = new Float32Array(buffers.bloomAnchors.length * 3);
    for (let i = 0; i < buffers.bloomAnchors.length; i++) {
      const a = buffers.bloomAnchors[i];
      pArr[i * 3] = a.x;
      pArr[i * 3 + 1] = a.y + 0.03;
      pArr[i * 3 + 2] = a.z;
      cArr[i * 3] = Math.min(1, a.r + 0.25);
      cArr[i * 3 + 1] = Math.min(1, a.g + 0.22);
      cArr[i * 3 + 2] = Math.min(1, a.b + 0.25);
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
    const pMat = new THREE.PointsMaterial({ size: 0.055, vertexColors: true, transparent: true, opacity: 0.9 });
    bloomPoints = new THREE.Points(pGeo, pMat);
    scene.add(bloomPoints);
  }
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
  renderer.toneMappingExposure = 1.06;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(36, 1, 0.1, 30);
  camera.position.set(1.9, 1.45, 2.05);

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.55, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 1.1;
  controls.maxDistance = 14;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.65;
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

  const loop = (now) => {
    rafId = requestAnimationFrame(loop);
    controls.autoRotate = !inspect.value;
    controls.update();
    syncStudioSpecimen(now);
    if (wire && marker) {
      wire.visible = inspect.value;
      marker.visible = inspect.value;
      if (inspect.value && store.labFlowerRef) {
        const pos = store.labFlowerRef.physics.getVertexPosition(cellId.value);
        marker.position.set(pos.x, pos.y, pos.z);
      }
    }
    renderer.render(scene, camera);
  };
  rafId = requestAnimationFrame(loop);
});

onBeforeUnmount(() => {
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
