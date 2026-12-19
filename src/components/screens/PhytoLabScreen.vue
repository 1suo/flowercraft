<template>
  <section
    class="fixed inset-x-0 top-[54px] bottom-[52px] z-20 overflow-y-auto lg:overflow-hidden"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto flex lg:h-full max-w-6xl flex-col lg:grid lg:grid-cols-12 gap-4 p-3 sm:p-5">
      <!-- Left / Top: Dedicated Sunlit 3D Specimen Pedestal Studio -->
      <div class="ed-card relative flex flex-col overflow-hidden lg:overflow-y-auto shrink-0 lg:col-span-6 lg:h-full">
        <div class="flex items-center justify-between p-3 gap-2">
          <div class="text-xs font-semibold">
            Age {{ telemetry?.age }} · {{ telemetry?.cellCount }} cells
            <div class="text-[11px] mt-1" style="color:var(--ed-text-muted)">{{ telemetry?.formLabel }}</div>
          </div>
          <!-- Quick Specimen Switcher -->
          <div v-if="store.lineages.length" class="pointer-events-auto">
            <select
              :value="store.labActiveNodeId"
              aria-label="Select Active Specimen"
              class="ed-surface rounded-xl px-2.5 py-1.5 text-xs font-bold outline-none cursor-pointer max-w-[190px]"
              style="color: var(--ed-text)"
              @change="onSwitchSpecimen($event)"
            >
              <option v-for="lin in store.lineages" :key="lin.nodeId" :value="lin.nodeId">
                G{{ lin.generation }} · {{ lin.name }}
              </option>
            </select>
          </div>
        </div>

        <button class="ed-btn mx-3 mb-2" @click="store.createRandomSeed()">Create random seed</button>
        <!-- Live Three.js Close-Up Specimen Canvas -->
        <div ref="studioContainerRef" class="relative lg:flex-1 h-[33dvh] w-full min-h-[220px] cursor-grab active:cursor-grabbing">
          <canvas ref="studioCanvasRef" class="block h-full w-full" @click="pickCell" />
          <button class="absolute top-2 right-2 ed-btn" :aria-pressed="inspect" @click="inspect = !inspect">
            {{ inspect ? 'Hide mesh' : 'Inspect cells' }}
          </button>
          <span v-if="inspect" class="pointer-events-none absolute bottom-2 left-2 text-xs ed-surface rounded-md px-2 py-1">Tap a face to select a cell</span>
        </div>

        <div v-if="inspect && selectedCell" class="p-3 text-xs space-y-2 border-t overflow-auto max-h-40" style="border-color:var(--ed-border)">
          <div class="flex items-center justify-between font-bold">
            <span>Cell {{ selectedCell.id }} · {{ selectedCell.neighbors }} neighbors</span>
            <span>{{ selectedCell.gene }}</span>
          </div>
          <div>Age {{ selectedCell.age }} · Energy {{ selectedCell.energy }}% · Turgor {{ selectedCell.turgor }}%</div>
          <div class="grid grid-cols-2 gap-1">
            <span v-for="item in selectedCell.contents" :key="item.id" class="flex items-center gap-1">
              <i class="h-3 w-3 rounded-sm border border-black/10" :style="{background:item.color}" />
              {{ item.name }} × {{ item.amount }}
            </span>
          </div>
        </div>

        <!-- Bottom Pedestal Action Toolbar -->
        <div
          class="flex flex-wrap items-center justify-between gap-1 px-2 py-2.5 border-t"
          style="background: var(--ed-surface-solid); border-color: var(--ed-border)"
        >
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" class="ed-btn !py-1.5 !px-2 !text-xs" @click="store.growLabSpecimen(1)">
              +1 Step
            </button>
            <button v-if="store.labMode === 'ontogenesis' && !inspect" type="button" class="ed-btn !py-1.5 !px-2 !text-xs" @click="autoGrow = !autoGrow">
              {{ autoGrow ? 'Pause' : 'Resume' }}
            </button>
            <button type="button" class="ed-btn !py-1.5 !px-2 !text-xs" @click="store.regrowLabSpecimen()">
              Restart
            </button>
          </div>

          <button
            type="button"
            class="ed-btn ed-btn-terracotta !py-1.5 !px-2 !text-xs"
            @click="store.beginPlantingLineageInGarden()"
          >
            Plant
          </button>
        </div>
      </div>

      <!-- Right / Bottom: Phyto-Lab Workbench (Ontogenesis & GeneVM vs Artificial Selection Breeding) -->
      <div class="flex flex-col gap-3 lg:col-span-6 lg:h-full lg:overflow-y-auto pr-0.5">
        <div v-if="store.cjmState.activeChapter?.targetScreen === 'lab'" class="ed-card p-3 text-xs flex items-center justify-between gap-2">
          <span>{{ store.labMode === 'breed' ? 'Choose parents, then grow and compare seedlings.' : store.cjmState.activeChapter.step === 2 ? 'Growth here affects only the lab copy.' : 'Your cutting is ready to breed.' }}</span>
          <button v-if="store.cjmState.activeChapter.step === 3 && store.labMode !== 'breed'" class="ed-btn ed-btn-lapis" @click="switchToBreedingMode">Breed →</button>
        </div>
        <button v-else-if="store.cjmState.activeChapter?.id === 'alchemical-spring'" class="ed-btn ed-btn-lapis" @click="store.showShrine()">Next · Tune Shrine chemistry →</button>
        <!-- Workbench Mode Segmented Switch -->
        <div class="ed-card p-1.5 grid grid-cols-2 gap-1.5 shrink-0">
          <button
            type="button"
            class="rounded-xl py-2 px-3 text-xs font-extrabold transition-all"
            :class="store.labMode === 'ontogenesis' ? 'ed-pill-lapis' : ''"
            :style="store.labMode !== 'ontogenesis' ? { color: 'var(--ed-text-muted)' } : {}"
            @click="store.labMode = 'ontogenesis'"
          >
            Growth
          </button>
          <button
            type="button"
            class="rounded-xl py-2 px-3 text-xs font-extrabold transition-all"
            :class="store.labMode === 'breed' ? 'ed-pill-lapis' : ''"
            :style="store.labMode !== 'breed' ? { color: 'var(--ed-text-muted)' } : {}"
            @click="switchToBreedingMode"
          >
            Breeding
          </button>
        </div>

        <!-- TAB 1: Ontogenesis, Ecological Fitness & GeneVM Telemetry -->
        <template v-if="store.labMode === 'ontogenesis' && telemetry">
          <!-- Ecological Fitness Card -->
          <div class="ed-card p-4 space-y-3">
            <div class="flex items-center justify-between">
              <div>
                <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-terracotta)">
                  Plant health
                </div>
                <div class="text-sm font-extrabold">
                  Growth conditions
                </div>
              </div>
              <div class="ed-pill-lapis px-3 py-1 text-xs font-mono-num">
                {{ Math.round((telemetry.fitness.score || 0) * 100) }}% FIT
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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

          <details class="ed-card p-4 space-y-3">
            <summary class="cursor-pointer text-xs font-bold">Gene activity · {{ Math.round(telemetry.expressionRatio * 100) }}% active</summary>
            <!-- Operon Gene Chips -->
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div
                v-for="gene in geneCards"
                :key="gene.index"
                class="ed-card-muted px-2.5 py-2 flex flex-col gap-0.5"
                :style="gene.expressed ? { borderColor: 'var(--ed-lapis)' } : { opacity: 0.68 }"
              >
                <div class="flex items-center justify-between text-[11px] font-extrabold">
                  <span>Gene {{ gene.index + 1 }}</span>
                  <span
                    class="rounded-full px-1.5 py-0.2 text-[9.5px]"
                    :style="{
                      background: gene.expressed ? 'var(--ed-lapis)' : 'var(--ed-card)',
                      color: gene.expressed ? '#fff' : 'var(--ed-text-muted)',
                    }"
                  >
                    {{ gene.expressed ? 'ACTIVE' : 'SILENT' }}
                  </span>
                </div>
                <div class="text-[10.5px] font-mono-num" style="color: var(--ed-text-muted)">
                  {{ gene.ops }} ops · Threshold {{ gene.threshold }}
                </div>
              </div>
            </div>
          </details>

          <!-- Synthesized Tissue Chromophores -->
          <div class="ed-card p-4 space-y-2.5">
            <div class="flex items-center justify-between">
              <div class="text-xs font-extrabold uppercase tracking-wider">
                Tissue pigments
              </div>
              <button
                type="button"
                class="text-[11px] font-bold underline"
                style="color: var(--ed-lapis)"
                @click="store.showShrine()"
              >
                Tune Shrine →
              </button>
            </div>

            <div class="flex flex-wrap gap-2">
              <div
                v-for="mol in telemetry.spectrum"
                :key="mol.id"
                class="ed-card-muted px-2.5 py-1.5 flex items-center gap-2 text-xs"
              >
                <span
                  class="inline-block h-3.5 w-3.5 rounded-full border border-black/15 shrink-0"
                  :style="{
                    background: `rgb(${Math.round(mol.rgb[0] * 255)}, ${Math.round(mol.rgb[1] * 255)}, ${Math.round(mol.rgb[2] * 255)})`,
                  }"
                />
                <span class="font-bold">{{ mol.name }}</span>
                <span class="font-mono-num text-[10.5px]" style="color: var(--ed-text-muted)">{{ mol.formula }}</span>
              </div>
            </div>


          </div>
        </template>

        <!-- TAB 2: Artificial Selection & Homologous Crossover Workbench -->
        <template v-else>
          <div class="ed-card p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-terracotta)">
                  Choose parents
                </div>
                <div class="text-xs" style="color: var(--ed-text-muted)">
                  Grow four seedlings, then keep one or plant it in an empty grove.
                </div>
              </div>
              <button
                type="button"
                class="ed-btn ed-btn-lapis !py-1.5 !px-3 !text-xs"
                @click="store.generateLabBreedingBatch()"
              >
                Grow 4 seedlings
              </button>
            </div>

            <!-- Co-Parent & Stride Controls -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label class="ed-card-muted p-2.5 flex flex-col gap-1 text-xs">
                <span class="text-[10.5px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
                  Second parent
                </span>
                <select
                  v-model="store.labMateNodeId"
                  class="rounded-lg px-2 py-1 text-xs font-bold outline-none"
                  style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
                >
                  <option :value="null">One parent · mutation only</option>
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
                  Mutation Stride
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

            <!-- Trait Preservation Checkboxes -->
            <div class="flex flex-wrap items-center gap-3 text-xs font-semibold pt-0.5">
              <label class="inline-flex items-center gap-1.5 cursor-pointer">
                <input v-model="store.breeding.lockShape" type="checkbox" class="accent-[#264b82]" />
                <span>Skip shape mutations</span>
              </label>
              <label class="inline-flex items-center gap-1.5 cursor-pointer">
                <input v-model="store.breeding.lockColor" type="checkbox" class="accent-[#264b82]" />
                <span>Skip pigment mutations</span>
              </label>
              <label class="inline-flex items-center gap-1.5 cursor-pointer">
                <input v-model="store.breeding.mutateChemistry" type="checkbox" class="accent-[#c46d52]" />
                <span>Vary seedling chemistry</span>
              </label>
            </div>
          </div>

          <!-- 2x2 Diverse Offspring Screening Grid -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-2">
            <div
              v-for="(cand, idx) in store.breedingCandidates"
              :key="cand.genotypeHex.slice(0, 24) + idx"
              class="ed-card p-3 flex flex-col gap-2"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="truncate text-xs font-extrabold">{{ cand.flower.name }}</div>
                  <div class="text-[10.5px]" style="color: var(--ed-text-muted)">
                    G{{ cand.generation }} · {{ cand.summary.formLabel }}
                  </div>
                </div>
                <span
                  class="rounded-full px-2 py-0.5 text-[10.5px] font-bold font-mono-num shrink-0"
                  style="background: var(--ed-card-muted); color: var(--ed-lapis)"
                >
                  Fit {{ Math.round((cand.summary.fitness.score || 0) * 100) }}%
                </span>
              </div>

              <div class="h-32 w-full">
                <SpecimenMiniPreview :flower="cand.flower" :revision="idx" />
              </div>

              <div class="grid grid-cols-2 gap-1.5 pt-0.5">
                <button
                  type="button"
                  class="ed-btn !py-1.5 !px-2 !text-[11px]"
                  @click="store.adoptBredCandidate(cand, false)"
                >
                  Keep in Lab
                </button>
                <button
                  type="button"
                  class="ed-btn ed-btn-terracotta !py-1.5 !px-2 !text-[11px]"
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
import { createIdleCompute } from "../../flower/idleCompute.js";
const compute = createIdleCompute();
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { growthProgress, updateTissuePositions } from '../diorama/tissueMotion.js';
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
const autoGrow = ref(true);
const cellId = ref(1);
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
  if (!hit) return;
  const ids = store.labFlowerRef.hypergraph.faces[hit.faceIndex];
  const vertices = flowerMesh.geometry.attributes.position;
  const distances = ids.map((_,i) => new THREE.Vector3().fromBufferAttribute(vertices,hit.faceIndex*3+i).distanceToSquared(hit.point));
  cellId.value = ids[distances.indexOf(Math.min(...distances))];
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
    { label: 'Bloom', value: f.reproductiveBloom || 0, color: '#c46d52' },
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
    color: dark ? 0xd59f48 : 0xc56f53,
    roughness: 0.62,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x4eb1bc,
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

  scene.add(plinth);
}

function syncStudioSpecimen(now, dt = 0) {
  if (!scene) return;
  const flw = store.labFlowerRef;
  if (!flw) return;

  const lerp = growthProgress(flw, now);
  const sig = `${flw.id}:${flw.age}:${store.simRevision}`;
  const moved = flw.physics.relax(dt, compute);
  if (sig === lastSignature && flowerMesh) {
    if (moved || !unfolded) updateTissuePositions(flw.physics, flowerMesh, bloomPoints, .03, lerp);
    unfolded = lerp >= 1;
    return;
  }
  lastSignature = sig;
  unfolded = lerp >= 1;

  const buffers = flw.toRenderBuffers(lerp);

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
    scene.add(flowerMesh);
    wire = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      wireframe: true, transparent: true, opacity: 0.6, color: 0xfff3cc,
    }));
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

  const geo = flowerMesh.geometry;
  const posAttr = geo.getAttribute('position');
  if (!posAttr || posAttr.array.length !== buffers.positions.length) {
    geo.deleteAttribute('normal');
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
  camera.position.set(2.1, 1.55, 2.25);

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, .38, 0);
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
  const loop = (now) => {
    const dt = Math.min(.08, (now - previous) / 1000);
    previous = now;
    if (growing !== store.labFlowerRef) {
      growing = store.labFlowerRef;
      elapsed = 0;
    }
    if (autoGrow.value && !inspect.value && store.labMode === 'ontogenesis' && store.labFlowerRef) {
      elapsed += dt;
      if (elapsed >= 2.4) {
        elapsed = 0;
        store.growLabSpecimen(1);
      }
    } else elapsed = 0;
    rafId = requestAnimationFrame(loop);
    controls.update();
    syncStudioSpecimen(now, dt);
    if (wire && store.labFlowerRef) {
      wire.visible = marker.visible = inspect.value;
      if (inspect.value) {
        const physics = store.labFlowerRef.physics;
        const index = physics.faceIndices.indexOf(physics.idToIndex.get(cellId.value));
        marker.visible = index >= 0;
        if (marker.visible) marker.position.fromBufferAttribute(flowerMesh.geometry.attributes.position, index);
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
