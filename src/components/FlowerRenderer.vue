<template>
  <div class="relative w-full h-full">
    <div ref="rendererContainer" class="w-full h-full"></div>
    <div v-if="renderFailure && !sharedRenderSurface" class="renderer-failure" role="status">
      <strong>Graphics unavailable</strong>
      <span>{{ renderFailure }}</span>
    </div>
    
    <LabPanel 
      v-if="showControls"
      :stats="flowerStats"
      :mutation-mode="mutationMode"
      :workflow-mode="workflowMode"
      :mutation-params="mutationParams"
      :genome-length="genomeLength || derivedGenomeLength"
      :panel-open="panelOpen"
      @close-panel="$emit('close-panel')"
      @toggle-panel="$emit('toggle-panel')"
      @regrow-flower="$emit('regrow-flower', $event)"
      @open-garden="$emit('open-garden')"
    />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, computed, nextTick } from "vue";
import * as THREE from "three";
import { createFlowerEdgeMaterial, createFlowerSurfaceMaterial } from '../flower/flowerSurfaceMaterial.js';
import { addFlowerStudioLights, createFlowerComposer, normalizeFlowerRenderSize } from '../flower/flowerRenderProfile.js';
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Hypergraph } from "../flower/hypergraph.js";
import { Flower } from "../flower/flower.js";
import { PhysicsGPUOctree } from "../flower/physicsGPU_octree.js";
import { PhysicsXPBD } from "../flower/physicsXPBD.js";
import { PhysicsXPBDGPU } from "../flower/physicsXPBD_gpu.js";
import { PHYSICS_CONFIG } from "../flower/physicsConfig.js";
import { mergeFlatStateIntoGraph, prepareTopologyHandoff } from "../flower/topologyHandoff.js";
import { orientTriangleIndices } from "../flower/triangleOrientation.js";
import { decodeBakedMesh, encodeBakedMesh } from "../flower/bakedMesh.js";
import { config } from "../config.js";
import { Chemical, ChemicalRegistry } from "../flower/chemical.js";
import {
  FLOWER_PREVIEW_MAX_BYTES,
  FLOWER_PREVIEW_QUALITIES,
  FLOWER_PREVIEW_SIZE,
} from "../contracts/preview.js";
import { useFlowerStore } from "../store/flowerStore.js";
import { useUiStore } from "../store/uiStore";
import { acquireMutationPreviewPermit } from "../flower/mutationPreviewScheduler.js";
import LabPanel from "./lab/LabPanel.vue";

const legacyPhysicsBackend = config.physics?.backend;
const PHYSICS_ALGORITHM = config.physics?.algorithm || (legacyPhysicsBackend === "xpbd" ? "xpbd" : "graph");
const PHYSICS_EXECUTION = config.physics?.execution || (legacyPhysicsBackend === "worker" || legacyPhysicsBackend === "xpbd" ? "cpu" : "gpu");
const USE_XPBD = PHYSICS_ALGORITHM === "xpbd";
const USE_XPBD_GPU = USE_XPBD && PHYSICS_EXECUTION === "gpu";
const USE_XPBD_CPU = USE_XPBD && PHYSICS_EXECUTION !== "gpu";
const USE_GPU = PHYSICS_ALGORITHM === "graph" && PHYSICS_EXECUTION === "gpu";
const USE_WORKER = PHYSICS_ALGORITHM === "graph" && PHYSICS_EXECUTION === "cpu";
const RENDER_EDGE_CAP = PHYSICS_CONFIG.maxRelaxedEdgeLength;
const ROOT_INDICATOR_SEGMENTS = 80;
const ROOT_INDICATOR_MAX_RINGS = 16;
const ROOT_MUTATION_RINGS = 3;
const ROOT_MUTATION_WAVE_DEPTH = 0.055;
const ROOT_MUTATION_WAVE_LOBES = 5;
const TWO_PI = Math.PI * 2;
const GPU_ALPHA_MIN = 0.001;
const XPBD_GPU_MAIN_STEPS_PER_FRAME = Math.max(1, PHYSICS_CONFIG.xpbd.gpuMainStepsPerFrame ?? 1);
const TRANSFER_BLINK_MS = 600;
const TRANSFER_BLINK_COLOR = [0.25, 1.0, 0.82];
const PARTICLE_STEP_MS = 120;

let physicsGPU = null;
let physicsXPBD = null;
let physicsXPBDGPU = null;
let xpbdGpuWorker = null;
let xpbdGpuWorkerReady = false;
let xpbdGpuWorkerInitializing = false;
let xpbdGpuMainInitializing = false;
let xpbdGpuUnavailable = false;
let xpbdGpuMainRunning = false;
let xpbdGpuMainPendingSyncAlpha = null;
let xpbdGpuTopologyDirty = false;
let xpbdGpuPendingAlpha = PHYSICS_CONFIG.xpbd.growthAlpha;
let xpbdGpuTopologyVersion = 0;
let xpbdGpuRenderedTopologyVersion = 0;
let xpbdGpuTopologySignature = '';
let xpbdGpuPendingGraph = null;
let xpbdGpuUpdateTimer = null;
const xpbdGpuGraphsByVersion = new Map();
let xpbdGpuMainPreparedGraph = null;
let gpuDevice = null;
let xpbdGpuDevice = null;

const props = defineProps({
  flower: { type: Object, default: null },
  bg: String,
  transparent: Boolean,
  showControls: {
    type: Boolean,
    default: true,
  },
  autoGrowToAge: {
    type: Number,
    default: null,
  },
  mutationMode: {
    type: Boolean,
    default: false,
  },
  workflowMode: {
    type: String,
    default: 'normal',
  },
  mutationParams: {
    type: Object,
    default: null,
  },
  genomeLength: {
    type: Number,
    default: 0,
  },
  publishStatus: {
    type: Boolean,
    default: true,
  },
  panelOpen: {
    type: Boolean,
    default: false,
  },
  compactFrame: {
    type: Boolean,
    default: false,
  },
  sharedCameraState: {
    type: Object,
    default: null,
  },
  cameraSyncActive: {
    type: Boolean,
    default: true,
  },
  sharedRenderSurface: {
    type: Object,
    default: null,
  },
  renderSurfaceId: {
    type: String,
    default: '',
  },
  mutationPreviewPriority: {
    type: Number,
    default: 0,
  },
  morphologyOverlay: {
    type: Object,
    default: null,
  },
  selectedPartIndex: {
    type: Number,
    default: null,
  },
  streamUpdates: {
    type: Boolean,
    default: true,
  },
});

const emit = defineEmits(["select", "cell-selected", "cell-data", "close-panel", "toggle-panel", "regrow-flower", "open-garden", "specimen-change", "camera-change", "lifecycle-change"]);

const rendererContainer = ref(null);
const flowerStore = useFlowerStore();
const uiStore = useUiStore();
const flower = ref({
  externalChemicals: new Map(),
  rootChemicals: new Map(),
  cells: [],
  cellsById: new Map(),
  particles: [],
  seeds: [],
  age: 0,
  expressionProgress: 0,
  genotype: props.flower?.genotype || null
});
const graphData = ref(null);
const meshTopologyStats = ref({ rootCellCount: 0, debrisCount: 0, debrisComponents: 0 });
const stopped = ref(false);
const worker = ref(null);
const bioWorker = ref(null);
const isGrowing = ref(false);
const pendingGrowTargetAge = ref(null);
let pendingGrowResolve = null;
let snapshotRequestId = 0;
const pendingSnapshotRequests = new Map();
let restoredRelaxationApplied = false;
const physicsBackend = ref(null);
const gpuDebugInfo = ref({
  octreeNodes: 0,
  tickCount: 0,
  alpha: 1.0,
  posSum: 0,
  linkCheck: null,
  velMag: 0,
  nodes: 0,
  links: 0,
  faces: 0,
  appliedDelta: 0,
});
const gpuError = ref(null);
let mutationPreviewPermitRelease = null;
let mutationPreviewPermitTimer = 0;
let componentDisposed = false;
const renderFailure = ref('');

const flowerStats = computed(() => {
  if (!flower.value) return { cellCount: 0, age: 0, geneExecPercent: 0 };
  
  const totalGenes = flower.value.genotype?.genes?.length || 1;
  let activeGenesSum = 0;
  flower.value.cells.forEach(c => activeGenesSum += c.activeGeneIndex);
  const avgIndex = flower.value.cells.length ? activeGenesSum / flower.value.cells.length : 0;
  const expressionProgress = Number(flower.value.expressionProgress);
  
  return {
    cellCount: flower.value.cells.length,
    rootCellCount: meshTopologyStats.value.rootCellCount || flower.value.cells.length,
    debrisCount: meshTopologyStats.value.debrisCount || 0,
    debrisComponents: meshTopologyStats.value.debrisComponents || 0,
    age: flower.value.age,
    geneExecPercent: Number.isFinite(expressionProgress)
      ? Math.min(100, Math.max(0, Math.round(expressionProgress)))
      : Math.min(100, Math.round((avgIndex / totalGenes) * 100)),
    isGrowing: isGrowing.value
  };
});

const gpuStatus = computed(() => ({
  backend: physicsBackend.value || 'Init',
  stopped: stopped.value,
  octreeNodes: gpuDebugInfo.value.octreeNodes,
  tickCount: gpuDebugInfo.value.tickCount,
  alpha: gpuDebugInfo.value.alpha?.toFixed(3),
  posSum: gpuDebugInfo.value.posSum,
  linkCheck: gpuDebugInfo.value.linkCheck,
  velMag: gpuDebugInfo.value.velMag,
  nodes: gpuDebugInfo.value.nodes,
  links: gpuDebugInfo.value.links,
  faces: gpuDebugInfo.value.faces,
  appliedDelta: gpuDebugInfo.value.appliedDelta,
  error: gpuError.value
}));

const lifecycleState = computed(() => {
  const unavailable = String(physicsBackend.value || '').includes('unavailable');
  if (unavailable && stopped.value) {
    return { status: 'failed', age: flowerStats.value.age, error: gpuError.value || 'Flower relaxation is unavailable.' };
  }
  if (isGrowing.value) return { status: 'growing', age: flowerStats.value.age, error: '' };
  if (!graphData.value?.nodes?.length) return { status: 'preparing', age: flowerStats.value.age, error: '' };
  const alpha = Number(gpuDebugInfo.value.alpha);
  if (stopped.value || (Number.isFinite(alpha) && alpha <= GPU_ALPHA_MIN)) {
    return { status: 'ready', age: flowerStats.value.age, error: '' };
  }
  return { status: 'relaxing', age: flowerStats.value.age, error: '' };
});

function releaseMutationPreviewPermit() {
  window.clearTimeout(mutationPreviewPermitTimer);
  mutationPreviewPermitTimer = 0;
  mutationPreviewPermitRelease?.();
  mutationPreviewPermitRelease = null;
}

function holdMutationPreviewPermit(release) {
  mutationPreviewPermitRelease = release;
  mutationPreviewPermitTimer = window.setTimeout(releaseMutationPreviewPermit, 20_000);
}

function releaseSettledMutationPhysics() {
  if (!props.sharedRenderSurface || (!USE_XPBD_GPU && !USE_XPBD_CPU)) return;
  const wasCpuXpbd = isCPUXPBDBackend();
  stopped.value = true;
  xpbdLoopGeneration++;
  if (xpbdRafId !== null) {
    cancelAnimationFrame(xpbdRafId);
    xpbdRafId = null;
  }
  if (xpbdGpuRafId !== null) {
    cancelAnimationFrame(xpbdGpuRafId);
    xpbdGpuRafId = null;
  }
  if (xpbdGpuUpdateTimer !== null) {
    clearTimeout(xpbdGpuUpdateTimer);
    xpbdGpuUpdateTimer = null;
  }
  xpbdGpuGraphsByVersion.clear();
  xpbdGpuPendingGraph = null;
  xpbdGpuTopologyDirty = false;
  if (xpbdGpuWorker) {
    const settledWorker = xpbdGpuWorker;
    xpbdGpuWorker = null;
    xpbdGpuWorkerReady = false;
    xpbdGpuWorkerInitializing = false;
    settledWorker.onmessage = null;
    settledWorker.onerror = null;
    try { settledWorker.postMessage({ type: 'dispose' }); } catch {}
    window.setTimeout(() => settledWorker.terminate(), 50);
  }
  if (physicsXPBDGPU) {
    physicsXPBDGPU.dispose();
    physicsXPBDGPU = null;
    xpbdGpuMainRunning = false;
    xpbdGpuMainPendingSyncAlpha = null;
  }
  if (xpbdGpuDevice) {
    xpbdGpuDevice.destroy?.();
    xpbdGpuDevice = null;
  }
  physicsXPBD = null;
  if (props.flower?.previewSpecimenSnapshot?.biology && bioWorker.value) {
    bioWorker.value.terminate();
    bioWorker.value = null;
  }
  physicsBackend.value = wasCpuXpbd ? 'CPU XPBD settled' : 'GPU XPBD settled';
}

const derivedGenomeLength = computed(() => (
  props.flower?.genotype?.getLinearLength?.()
  || flower.value.genotype?.getLinearLength?.()
  || 0
));

let scene, camera, controls, renderer, composer, renderPass, bloomPass, outputPass, mesh, graph, rootIndicator, morphologyTreeLines, morphologyTreeNodes, bloomPoints, pollenPoints, seedPoints;
let rootIndicatorFrame = null;
let gpuRafId = null;
let xpbdRafId = null;
let xpbdGpuRafId = null;
let renderRafId = null;
let rendererResizeObserver = null;
let renderDirty = true;
let thumbnailCaptureActive = false;
let cameraUserControlled = false;
let applyingSharedCamera = false;
let framingCamera = false;
let compactFrameDistance = 0;
let webglContextLost = false;
let sharedSurfaceUnregister = null;
let gpuLoopGeneration = 0;
let xpbdLoopGeneration = 0;
let THROTTLE = 0;
const transferBlinks = new Map();
let particleFrameStartMs = performance.now();

watch(lifecycleState, (state) => {
  emit('lifecycle-change', state);
  if (props.sharedRenderSurface && (state.status === 'ready' || state.status === 'failed')) {
    releaseMutationPreviewPermit();
    if (state.status === 'ready') releaseSettledMutationPhysics();
  }
}, { deep: true, immediate: true });

function normalizeGrowSteps(value) {
  if (value === null || value === undefined || value === '') return null;
  const normalized = Math.round(Number(value));
  return Number.isFinite(normalized) ? Math.max(0, normalized) : null;
}

function initialGrowAge() {
  return normalizeGrowSteps(props.autoGrowToAge)
    ?? normalizeGrowSteps(props.flower?.previewAutoGrowAge)
    ?? normalizeGrowSteps(flowerStore.mutationAutoGrowAge)
    ?? 0;
}

async function handleGrow(amount, maxNewCells = null, options = {}) {
  if (!bioWorker.value || isGrowing.value) return Promise.resolve({ ...flowerStats.value, actualCells: 0 });
  if (props.sharedRenderSurface && !mutationPreviewPermitRelease) {
    const release = await acquireMutationPreviewPermit(props.mutationPreviewPriority);
    if (componentDisposed) {
      release();
      return { ...flowerStats.value, actualCells: 0 };
    }
    holdMutationPreviewPermit(release);
  }
  const steps = normalizeGrowSteps(amount) ?? normalizeGrowSteps(flowerStore.mutationAutoGrowAge) ?? 1;
  if (steps <= 0) return Promise.resolve({ ...flowerStats.value, actualCells: 0 });
  isGrowing.value = true;
  pendingGrowTargetAge.value = (flower.value.age || 0) + steps;
  const streamUpdates = options?.streamUpdates !== false && props.streamUpdates !== false && steps <= 2;
  bioWorker.value.postMessage({
    type: "grow",
    data: { steps, maxNewCells, streamUpdates }
  });
  return new Promise((resolve) => {
    pendingGrowResolve = resolve;
  });
}

function cloneContextForWorker(contextSource) {
  if (!Array.isArray(contextSource)) return [];
  return contextSource
    .map((item) => {
      const molecule = item?.molecule || (Array.isArray(item?.nodes) ? item : null);
      const amount = Number(item?.quantity ?? item?.amount);
      if (!molecule || !Number.isFinite(amount) || amount <= 0) return null;
      return {
        molecule: JSON.parse(JSON.stringify(molecule)),
        amount,
        ...(item?.context && typeof item.context === 'object'
          ? { context: JSON.parse(JSON.stringify(item.context)) }
          : {}),
      };
    })
    .filter(Boolean);
}

function resolveInitialContextSource(settings) {
  return Array.isArray(props.flower?.creationContextSource) && props.flower.creationContextSource.length
    ? props.flower.creationContextSource
    : settings.contextSource;
}

function replaceEnvironmentContext(contextSource) {
  const molecules = cloneContextForWorker(contextSource);
  if (!bioWorker.value || molecules.length === 0) return;
  bioWorker.value.postMessage({
    type: "replaceContext",
    data: {
      target: 'env',
      molecules
    }
  });
}

function postContextSettings() {
  if (!bioWorker.value) return;
  bioWorker.value.postMessage({
    type: "setContextSettings",
    data: {
      contextMode: flowerStore.contextMode,
      contextFluxRate: flowerStore.contextFluxRate,
      defaultContextAmount: flowerStore.defaultContextAmount,
      defaultContextCount: flowerStore.defaultContextCount,
    }
  });
}

function finiteOr(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, finiteOr(value, min)));
}

function quantile(values, q) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)));
  return sorted[index];
}

function normalizeObserved(value, low, high, fallback = 0.5) {
  if (high - low < 0.0001) return fallback;
  return clamp((finiteOr(value, low) - low) / (high - low));
}

function vecSub(a, b) {
  return {
    x: finiteOr(a?.x) - finiteOr(b?.x),
    y: finiteOr(a?.y) - finiteOr(b?.y),
    z: finiteOr(a?.z) - finiteOr(b?.z),
  };
}

function vecDot(a, b) {
  return finiteOr(a?.x) * finiteOr(b?.x) + finiteOr(a?.y) * finiteOr(b?.y) + finiteOr(a?.z) * finiteOr(b?.z);
}

function vecCross(a, b) {
  return {
    x: finiteOr(a?.y) * finiteOr(b?.z) - finiteOr(a?.z) * finiteOr(b?.y),
    y: finiteOr(a?.z) * finiteOr(b?.x) - finiteOr(a?.x) * finiteOr(b?.z),
    z: finiteOr(a?.x) * finiteOr(b?.y) - finiteOr(a?.y) * finiteOr(b?.x),
  };
}

function vecLength(v) {
  return Math.hypot(finiteOr(v?.x), finiteOr(v?.y), finiteOr(v?.z));
}

function vecNormalize(v, fallback = { x: 0, y: 1, z: 0 }) {
  const length = vecLength(v);
  if (length > 1e-8) return { x: v.x / length, y: v.y / length, z: v.z / length };
  return fallback;
}

function positionedCenter(nodes = []) {
  const positioned = nodes.filter((node) => Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.z));
  if (!positioned.length) return { x: 0, y: 0, z: 0 };
  return positioned.reduce((acc, node) => ({
    x: acc.x + finiteOr(node.x) / positioned.length,
    y: acc.y + finiteOr(node.y) / positioned.length,
    z: acc.z + finiteOr(node.z) / positioned.length,
  }), { x: 0, y: 0, z: 0 });
}

function buildIndexToNodeId(nodes = []) {
  return new Map(nodes.map((node, index) => [index, node.id]));
}

function triangleNodeIds(tri, indexToId = null) {
  return indexToId ? tri.map((index) => indexToId.get(index) ?? index) : tri;
}

function orientedIncidentNormal(nodeId, nodesById, indices = [], center = { x: 0, y: 0, z: 0 }, indexToId = null) {
  const normal = { x: 0, y: 0, z: 0 };
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const tri = [indices[i], indices[i + 1], indices[i + 2]];
    const triIds = triangleNodeIds(tri, indexToId);
    if (!triIds.includes(nodeId)) continue;
    const a = nodesById.get(triIds[0]);
    const b = nodesById.get(triIds[1]);
    const c = nodesById.get(triIds[2]);
    const positioned = [a, b, c].filter((node) => (
      node && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.z)
    ));
    let oriented = null;
    if (positioned.length === 3) {
      oriented = vecCross(vecSub(b, a), vecSub(c, a));
    } else if (positioned.length === 2) {
      const edge = vecSub(positioned[1], positioned[0]);
      const edgeLen2 = Math.max(1e-8, vecDot(edge, edge));
      const edgeCenter = {
        x: (finiteOr(positioned[0].x) + finiteOr(positioned[1].x)) * 0.5,
        y: (finiteOr(positioned[0].y) + finiteOr(positioned[1].y)) * 0.5,
        z: (finiteOr(positioned[0].z) + finiteOr(positioned[1].z)) * 0.5,
      };
      const radial = vecSub(edgeCenter, center);
      const edgeProjection = vecDot(radial, edge) / edgeLen2;
      oriented = {
        x: radial.x - edge.x * edgeProjection,
        y: radial.y - edge.y * edgeProjection,
        z: radial.z - edge.z * edgeProjection,
      };
    }
    if (!oriented || vecLength(oriented) <= 1e-8) continue;
    normal.x += oriented.x;
    normal.y += oriented.y;
    normal.z += oriented.z;
  }
  return vecLength(normal) > 1e-8 ? vecNormalize(normal) : null;
}

function averagedIncidentNormal(nodeIds = [], nodesById, indices = [], center = { x: 0, y: 0, z: 0 }, indexToId = null) {
  const normal = { x: 0, y: 0, z: 0 };
  for (const nodeId of nodeIds) {
    const incident = orientedIncidentNormal(nodeId, nodesById, indices, center, indexToId);
    if (!incident) continue;
    normal.x += incident.x;
    normal.y += incident.y;
    normal.z += incident.z;
  }
  return vecLength(normal) > 1e-8 ? vecNormalize(normal) : null;
}

function interpolateChannel(values, fromIndex, toIndex, t) {
  return values[fromIndex] * (1 - t) + values[toIndex] * t;
}

function markRenderDirty() {
  renderDirty = true;
}

function handleWebGLContextLost(event) {
  event.preventDefault();
  webglContextLost = true;
  renderFailure.value = 'The graphics context was interrupted.';
  stopped.value = true;
  if (props.publishStatus) {
    uiStore.updateSimulationStatus({
      backend: 'WebGL context lost',
      stopped: true,
      tickCount: 0,
      alpha: '0.000',
    });
  }
}

function handleWebGLContextRestored() {
  webglContextLost = false;
  renderFailure.value = '';
  markRenderDirty();
}

function disposeRendererContext() {
  if (!renderer) return;
  const canvas = renderer.domElement;
  canvas?.removeEventListener?.('webglcontextlost', handleWebGLContextLost);
  canvas?.removeEventListener?.('webglcontextrestored', handleWebGLContextRestored);
  renderer.dispose();
  renderer.forceContextLoss?.();
  canvas?.parentNode?.removeChild(canvas);
  renderer = null;
}

function disposeSceneResources() {
  scene?.traverse?.((object) => {
    object.geometry?.dispose?.();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.filter(Boolean).forEach((material) => {
      for (const value of Object.values(material)) {
        if (value?.isTexture) value.dispose?.();
      }
      material.dispose?.();
    });
  });
}

function analyzeRootComponent(nodes = [], links = []) {
  if (!nodes.length) {
    return { rootIds: new Set(), rootCellCount: 0, debrisCount: 0, debrisComponents: 0 };
  }

  const nodeIds = new Set(nodes.map(node => node.id));
  const adjacency = new Map(nodes.map(node => [node.id, []]));

  links.forEach(({ source, target }) => {
    if (source === target || !nodeIds.has(source) || !nodeIds.has(target)) return;
    adjacency.get(source).push(target);
    adjacency.get(target).push(source);
  });

  const rootNode = nodes.find(node => node.id === 0) || nodes[0];
  const rootIds = new Set();
  const stack = [rootNode.id];

  while (stack.length) {
    const id = stack.pop();
    if (rootIds.has(id)) continue;
    rootIds.add(id);
    for (const next of adjacency.get(id) || []) {
      if (!rootIds.has(next)) stack.push(next);
    }
  }

  const visited = new Set(rootIds);
  let debrisComponents = 0;
  for (const node of nodes) {
    if (visited.has(node.id)) continue;
    debrisComponents += 1;
    const componentStack = [node.id];
    while (componentStack.length) {
      const id = componentStack.pop();
      if (visited.has(id)) continue;
      visited.add(id);
      for (const next of adjacency.get(id) || []) {
        if (!visited.has(next)) componentStack.push(next);
      }
    }
  }

  const debrisCount = Math.max(0, nodes.length - rootIds.size);
  return {
    rootIds,
    rootCellCount: rootIds.size,
    debrisCount,
    debrisComponents: debrisCount > 0 ? debrisComponents : 0,
  };
}

function updateMeshTopologyStats(nodes, links) {
  const topology = analyzeRootComponent(nodes, links);
  meshTopologyStats.value = {
    rootCellCount: topology.rootCellCount,
    debrisCount: topology.debrisCount,
    debrisComponents: topology.debrisComponents,
  };
  return topology;
}

function collectComponentRenderData(nodes, meshColors, alphas, nodeIds) {
  if (!nodeIds?.size) return { nodes, meshColors, alphas };

  const componentNodes = [];
  const componentColors = [];
  const componentAlphas = [];

  nodes.forEach((node, index) => {
    if (!nodeIds.has(node.id)) return;
    componentNodes.push(node);
    componentColors.push(
      meshColors[index * 3],
      meshColors[index * 3 + 1],
      meshColors[index * 3 + 2],
    );
    componentAlphas.push(alphas[index]);
  });

  return componentNodes.length
    ? { nodes: componentNodes, meshColors: componentColors, alphas: componentAlphas }
    : { nodes, meshColors, alphas };
}

function updateRootIndicatorFromRenderData(nodes, meshColors, alphas, rootIds) {
  const rootRenderData = collectComponentRenderData(nodes, meshColors, alphas, rootIds);
  updateRootIndicatorGeometry(rootRenderData.nodes, rootRenderData.meshColors, rootRenderData.alphas);
}

function buildNodeBounds(nodes) {
  const box = new THREE.Box3();
  for (const node of nodes) {
    box.expandByPoint(new THREE.Vector3(
      finiteOr(node.x),
      finiteOr(node.y),
      finiteOr(node.z),
    ));
  }
  return box.isEmpty() ? null : box;
}

function createPointMaterial({ additive = true, depthTest = true, falloffPower = 1.6, alphaScale = 1 } = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: `
      attribute float size;
      attribute float alpha;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vColor = color;
        vAlpha = alpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec2 center = gl_PointCoord - vec2(0.5);
        float dist = length(center) * 2.0;
        if (dist > 1.0) discard;
        float falloff = pow(1.0 - dist, ${falloffPower.toFixed(2)});
        gl_FragColor = vec4(vColor, vAlpha * falloff * ${alphaScale.toFixed(2)});
      }
    `,
    vertexColors: true,
    transparent: true,
    depthTest,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

function createLineMaterial({ additive = false, depthTest = true } = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: `
      attribute float alpha;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vColor = color;
        vAlpha = alpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        gl_FragColor = vec4(vColor, vAlpha);
      }
    `,
    vertexColors: true,
    transparent: true,
    depthTest,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

function replacePointGeometry(points, positions, colors, sizes, alphas) {
  if (!points) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("size", new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute("alpha", new THREE.Float32BufferAttribute(alphas, 1));
  points.geometry.dispose();
  points.geometry = geometry;
}

function replaceLineGeometry(lineSegments, positions, colors, alphas) {
  if (!lineSegments) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("alpha", new THREE.Float32BufferAttribute(alphas, 1));
  lineSegments.geometry.dispose();
  lineSegments.geometry = geometry;
}

function transferEndpointId(endpoint) {
  if (endpoint && typeof endpoint === "object") return Number(endpoint.id ?? endpoint.index);
  return Number(endpoint);
}

function transferEdgeKey(source, target) {
  const a = transferEndpointId(source);
  const b = transferEndpointId(target);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function ingestTransferEvents(events = []) {
  if (!Array.isArray(events) || events.length === 0) return;
  const now = performance.now();
  for (const event of events) {
    const key = transferEdgeKey(event.sourceCellId, event.targetCellId);
    if (!key) continue;
    const existing = transferBlinks.get(key);
    const amount = Math.max(0, Number(event.amount) || 0);
    const eventIntensity = Math.max(Number(event.intensity) || 0, Math.min(1, amount / 10));
    const intensity = Math.min(1, Math.max(0.24, eventIntensity));
    transferBlinks.set(key, {
      intensity: Math.min(1, (existing?.intensity || 0) + intensity),
      expiresAt: now + TRANSFER_BLINK_MS,
    });
  }
  markRenderDirty();
}

function transferBlinkIntensity(source, target, now = performance.now()) {
  const key = transferEdgeKey(source, target);
  if (!key) return 0;
  const blink = transferBlinks.get(key);
  if (!blink) return 0;
  const remaining = blink.expiresAt - now;
  if (remaining <= 0) {
    transferBlinks.delete(key);
    return 0;
  }
  return Math.min(1, Math.max(0, blink.intensity * (remaining / TRANSFER_BLINK_MS)));
}

function refreshTransferBlinkEdges() {
  if (!graphData.value || !graph) return;
  const { nodes, links } = graphData.value;
  const { edgeColors, edgeAlphas, nodeIndexMap } = collectNodeRenderData(nodes);
  updateEdgeGeometry(nodes, links, nodeIndexMap, edgeColors, edgeAlphas);
}

function updateTransferBlinkAnimation() {
  if (transferBlinks.size === 0) return false;
  const hadBlinks = transferBlinks.size > 0;
  const now = performance.now();
  let active = false;
  for (const [key, blink] of transferBlinks.entries()) {
    if (blink.expiresAt <= now) transferBlinks.delete(key);
    else active = true;
  }
  refreshTransferBlinkEdges();
  return active || hadBlinks;
}

function getRendererSize() {
  return normalizeFlowerRenderSize(
    rendererContainer.value?.clientWidth,
    rendererContainer.value?.clientHeight,
  );
}

function resizeBloomPipeline(size = getRendererSize()) {
  if (!composer || !rendererContainer.value) return;
  composer.setSize(size.width, size.height);
  bloomPass?.setSize(size.width, size.height);
}

function initBloomPipeline(size = getRendererSize()) {
  if (props.compactFrame) return;
  ({ composer, renderPass, bloomPass, outputPass } = createFlowerComposer(
    renderer, scene, camera, size.width, size.height, window.devicePixelRatio,
  ));
  resizeBloomPipeline(size);
}

function disposeBloomPipeline() {
  composer?.dispose?.();
  renderPass?.dispose?.();
  bloomPass?.dispose?.();
  outputPass?.dispose?.();
  composer = null;
  renderPass = null;
  bloomPass = null;
  outputPass = null;
}

function finiteVector(value) {
  if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y) || !Number.isFinite(value.z)) return null;
  return new THREE.Vector3(value.x, value.y, value.z);
}

function currentCameraSyncState() {
  if (!camera || !controls) return null;
  const offset = camera.position.clone().sub(controls.target);
  const distance = offset.length();
  if (!Number.isFinite(distance) || distance <= 0) return null;
  offset.normalize();
  const zoom = compactFrameDistance > 0 ? distance / compactFrameDistance : 1;
  return {
    direction: { x: offset.x, y: offset.y, z: offset.z },
    distance,
    zoom,
  };
}

function applySharedCameraState(state) {
  if (props.cameraSyncActive && !props.sharedRenderSurface) return;
  if (!camera || !controls || !state) return;
  const direction = finiteVector(state.direction);
  const zoom = Number(state.zoom);
  const fallbackDistance = Number(state.distance);
  const distance = Number.isFinite(zoom) && zoom > 0 && compactFrameDistance > 0
    ? compactFrameDistance * zoom
    : fallbackDistance;
  if (!direction || !Number.isFinite(distance) || distance <= 0) return;
  direction.normalize();
  cameraUserControlled = true;
  applyingSharedCamera = true;
  camera.position.copy(controls.target).add(direction.multiplyScalar(distance));
  camera.updateProjectionMatrix();
  controls.update();
  applyingSharedCamera = false;
  markRenderDirty();
}

function handleControlsChange() {
  markRenderDirty();
  if (framingCamera || applyingSharedCamera || !props.cameraSyncActive) return;
  cameraUserControlled = true;
  const state = currentCameraSyncState();
  if (state) emit('camera-change', state);
}

function frameCameraToGraph({ force = false } = {}) {
  if (!props.compactFrame || !camera || !controls || !graphData.value?.nodes?.length) return;
  const topology = analyzeRootComponent(graphData.value.nodes, graphData.value.links || []);
  const focusNodes = topology.rootIds?.size
    ? graphData.value.nodes.filter(node => topology.rootIds.has(node.id))
    : graphData.value.nodes;
  const box = buildNodeBounds(focusNodes);
  if (!box) return;
  const sphere = new THREE.Sphere();
  box.getBoundingSphere(sphere);
  if (!Number.isFinite(sphere.radius) || sphere.radius <= 0) return;
  const direction = camera.position.clone().sub(controls.target);
  if (!Number.isFinite(direction.length()) || direction.length() <= 0) direction.set(1, 0.72, 1);
  direction.normalize();
  const padding = 1.08;
  const distance = Math.max(
    6,
    sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov * 0.5)) * padding,
  );
  compactFrameDistance = distance;
  if (props.sharedRenderSurface) {
    framingCamera = true;
    controls.target.copy(sphere.center);
    applySharedCameraState(props.sharedCameraState || {
      direction: { x: 1, y: 0.72, z: 1 },
      zoom: 1,
      distance,
    });
    framingCamera = false;
    return;
  }
  if (cameraUserControlled && !force) return;
  framingCamera = true;
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).add(direction.multiplyScalar(distance));
  camera.near = Math.max(0.01, distance - sphere.radius * 3);
  camera.far = distance + sphere.radius * 5 + 100;
  camera.updateProjectionMatrix();
  controls.update();
  framingCamera = false;
  markRenderDirty();
}

function resetRendererStateForFlowerChange() {
  restoredRelaxationApplied = false;
  cameraUserControlled = false;
  compactFrameDistance = 0;
  pendingGrowTargetAge.value = null;
  pendingGrowResolve?.({ ...flowerStats.value, actualCells: 0 });
  pendingGrowResolve = null;
  for (const resolve of pendingSnapshotRequests.values()) resolve(null);
  pendingSnapshotRequests.clear();
  xpbdLoopGeneration++;
  if (xpbdRafId !== null) {
    cancelAnimationFrame(xpbdRafId);
    xpbdRafId = null;
  }
  physicsXPBD = null;
  xpbdGpuTopologySignature = '';
  xpbdGpuTopologyDirty = false;
  xpbdGpuPendingGraph = null;
  xpbdGpuGraphsByVersion.clear();
  graphData.value = null;
  meshTopologyStats.value = { rootCellCount: 0, debrisCount: 0, debrisComponents: 0 };
}

function deterministicOffset(nodeId, anchorId) {
  const seed = ((nodeId + 1) * 1103515245 + (anchorId + 1) * 12345) >>> 0;
  const angle1 = (seed % 6283) / 1000;
  const angle2 = (((seed >>> 8) % 3141) / 1000);
  const restLength = PHYSICS_CONFIG.linkDistance;
  const r = restLength * (0.85 + (((seed >>> 16) % 3000) / 10000));
  return {
    x: r * Math.sin(angle2) * Math.cos(angle1),
    y: r * Math.sin(angle2) * Math.sin(angle1),
    z: r * Math.cos(angle2),
  };
}

function nearestPreservedNode(target, candidates) {
  if (!candidates.length) return null;
  let nearest = candidates[0];
  let nearestDistance = Infinity;
  for (const candidate of candidates) {
    const distance =
      (finiteOr(candidate.x) - target.x) ** 2 +
      (finiteOr(candidate.y) - target.y) ** 2 +
      (finiteOr(candidate.z) - target.z) ** 2;
    if (distance < nearestDistance) {
      nearest = candidate;
      nearestDistance = distance;
    }
  }
  return nearest;
}

function applyFixedNodePosition(node) {
  if (node.fx === undefined && node.fy === undefined && node.fz === undefined) return false;
  node.x = finiteOr(node.fx, node.x);
  node.y = finiteOr(node.fy, node.y);
  node.z = finiteOr(node.fz, node.z);
  node.vx = 0;
  node.vy = 0;
  node.vz = 0;
  return true;
}

function deterministicUnitVector(seed) {
  const value = Math.sin((Number(seed) + 1) * 12.9898) * 43758.5453;
  const theta = (value - Math.floor(value)) * Math.PI * 2;
  const z = ((Math.sin((Number(seed) + 7) * 78.233) * 23454.123) % 2) - 1;
  const radius = Math.sqrt(Math.max(0, 1 - z * z));
  return { x: Math.cos(theta) * radius, y: z, z: Math.sin(theta) * radius };
}

function enrichGraphDataWithCells(newGraphData) {
  const cellsById = flower.value?.cellsById || new Map();
  newGraphData.nodes.forEach((node) => {
    const cell = cellsById.get(node.id);
    if (!cell) return;
    node.mass = cell.mass ?? node.mass ?? 1;
    node.stiffness = cell.stiffness ?? node.stiffness ?? 0;
    node.radius = cell.radius ?? node.radius;
    if (cell.morphogenesis && !node.morphogenesis) node.morphogenesis = cell.morphogenesis;
    if (cell.polarity && !node.polarity) node.polarity = cell.polarity;
  });
  return newGraphData;
}

function seedMissingGraphPositions(newGraphData) {
  const adjacency = new Map(newGraphData.nodes.map((node) => [node.id, new Set()]));
  for (const link of newGraphData.links || []) {
    adjacency.get(link.source)?.add(link.target);
    adjacency.get(link.target)?.add(link.source);
  }
  const nodeById = new Map(newGraphData.nodes.map((node) => [node.id, node]));
  const indexToId = buildIndexToNodeId(newGraphData.nodes);
  const hasPosition = (node) => Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.z);

  newGraphData.nodes.forEach(applyFixedNodePosition);
  const maxPasses = Math.max(1, newGraphData.nodes.length);
  for (let pass = 0; pass < maxPasses; pass++) {
    let placed = 0;
    for (const node of newGraphData.nodes) {
      if (hasPosition(node)) continue;
      const neighbors = Array.from(adjacency.get(node.id) || [])
        .map((id) => nodeById.get(id))
        .filter((neighbor) => neighbor && hasPosition(neighbor));
      if (neighbors.length === 0) continue;
      const centroid = neighbors.reduce((acc, neighbor) => ({
        x: acc.x + neighbor.x / neighbors.length,
        y: acc.y + neighbor.y / neighbors.length,
        z: acc.z + neighbor.z / neighbors.length,
      }), { x: 0, y: 0, z: 0 });
      const center = positionedCenter(newGraphData.nodes);
      const faceNormal = orientedIncidentNormal(node.id, nodeById, newGraphData.indices || [], center, indexToId);
      const radial = vecNormalize(vecSub(centroid, center), deterministicUnitVector(node.id));
      const dir = faceNormal
        ? vecNormalize({
          x: faceNormal.x + radial.x * 0.35,
          y: faceNormal.y + radial.y * 0.35,
          z: faceNormal.z + radial.z * 0.35,
        }, faceNormal)
        : deterministicUnitVector(node.id);
      const offset = PHYSICS_CONFIG.linkDistance * (neighbors.length >= 3 ? 0.58 : 0.9);
      node.x = centroid.x + dir.x * offset;
      node.y = centroid.y + dir.y * offset;
      node.z = centroid.z + dir.z * offset;
      node.vx = 0;
      node.vy = 0;
      node.vz = 0;
      placed++;
    }
    if (placed === 0) break;
  }

  const fallbackCenter = newGraphData.nodes.find((node) => node.rootFrame) || newGraphData.nodes.find(hasPosition) || { x: 0, y: 0, z: 0 };
  for (const node of newGraphData.nodes) {
    if (hasPosition(node)) continue;
    const dir = deterministicUnitVector(node.id);
    const radius = PHYSICS_CONFIG.linkDistance * (1 + Math.sqrt(Math.max(1, node.id || 1)) * 0.25);
    node.x = fallbackCenter.x + dir.x * radius;
    node.y = fallbackCenter.y + dir.y * radius;
    node.z = fallbackCenter.z + dir.z * radius;
    node.vx = 0;
    node.vy = 0;
    node.vz = 0;
  }
}

function applyGraphContinuity(newGraphData) {
  enrichGraphDataWithCells(newGraphData);
  if (!graphData.value?.nodes?.length) {
    seedMissingGraphPositions(newGraphData);
    return newGraphData;
  }

  const oldNodeMap = new Map(graphData.value.nodes.map(n => [n.id, n]));
  const oldIndexToId = buildIndexToNodeId(graphData.value.nodes);
  const newIndexToId = buildIndexToNodeId(newGraphData.nodes);
  const oldNodes = Array.from(oldNodeMap.values());
  const center = oldNodes.reduce((acc, node) => ({
    x: acc.x + finiteOr(node.x),
    y: acc.y + finiteOr(node.y),
    z: acc.z + finiteOr(node.z),
  }), { x: 0, y: 0, z: 0 });
  center.x /= oldNodes.length;
  center.y /= oldNodes.length;
  center.z /= oldNodes.length;

  newGraphData.nodes.forEach(newNode => {
    const oldNode = oldNodeMap.get(newNode.id);
    if (applyFixedNodePosition(newNode)) return;
    if (oldNode) {
      newNode.x = finiteOr(oldNode.x);
      newNode.y = finiteOr(oldNode.y);
      newNode.z = finiteOr(oldNode.z);
      newNode.vx = finiteOr(oldNode.vx) * PHYSICS_CONFIG.topologyVelocityRetention;
      newNode.vy = finiteOr(oldNode.vy) * PHYSICS_CONFIG.topologyVelocityRetention;
      newNode.vz = finiteOr(oldNode.vz) * PHYSICS_CONFIG.topologyVelocityRetention;
      if (oldNode.fx !== undefined) newNode.fx = oldNode.fx;
      if (oldNode.fy !== undefined) newNode.fy = oldNode.fy;
      if (oldNode.fz !== undefined) newNode.fz = oldNode.fz;
      return;
    }

    const connectedOldNodes = newGraphData.links
      .filter(l => l.source === newNode.id || l.target === newNode.id)
      .map(l => oldNodeMap.get(l.source === newNode.id ? l.target : l.source))
      .filter(Boolean);
    const positionedNodeMap = new Map(newGraphData.nodes.map((node) => [
      node.id,
      oldNodeMap.get(node.id) || node,
    ]));
    const oldNormal = averagedIncidentNormal(
      connectedOldNodes.map((node) => node.id),
      oldNodeMap,
      graphData.value?.indices || [],
      center,
      oldIndexToId,
    );
    const faceNormal = oldNormal || orientedIncidentNormal(newNode.id, positionedNodeMap, newGraphData.indices || [], center, newIndexToId);
    const anchor = connectedOldNodes.length
      ? connectedOldNodes.reduce((acc, node) => ({
        x: acc.x + finiteOr(node.x) / connectedOldNodes.length,
        y: acc.y + finiteOr(node.y) / connectedOldNodes.length,
        z: acc.z + finiteOr(node.z) / connectedOldNodes.length,
        vx: acc.vx + finiteOr(node.vx) / connectedOldNodes.length,
        vy: acc.vy + finiteOr(node.vy) / connectedOldNodes.length,
        vz: acc.vz + finiteOr(node.vz) / connectedOldNodes.length,
      }), { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 })
      : nearestPreservedNode(center, oldNodes);
    const radial = vecNormalize(vecSub(anchor, center), deterministicUnitVector(newNode.id));
    const dir = faceNormal
      ? vecNormalize({
        x: faceNormal.x + radial.x * 0.35,
        y: faceNormal.y + radial.y * 0.35,
        z: faceNormal.z + radial.z * 0.35,
      }, faceNormal)
      : vecNormalize(deterministicOffset(newNode.id, anchor?.id || 0), radial);
    const distance = PHYSICS_CONFIG.linkDistance * (connectedOldNodes.length >= 2 ? 0.62 : 0.9);
    newNode.x = finiteOr(anchor?.x) + dir.x * distance;
    newNode.y = finiteOr(anchor?.y) + dir.y * distance;
    newNode.z = finiteOr(anchor?.z) + dir.z * distance;
    newNode.vx = finiteOr(anchor?.vx) * PHYSICS_CONFIG.newNodeVelocityRetention;
    newNode.vy = finiteOr(anchor?.vy) * PHYSICS_CONFIG.newNodeVelocityRetention;
    newNode.vz = finiteOr(anchor?.vz) * PHYSICS_CONFIG.newNodeVelocityRetention;
  });

  return newGraphData;
}

function buildPhysicsNodes(nodes) {
  return nodes.map((n, i) => ({
    id: n.id,
    x: finiteOr(n.x),
    y: finiteOr(n.y),
    z: finiteOr(n.z),
    vx: finiteOr(n.vx),
    vy: finiteOr(n.vy),
    vz: finiteOr(n.vz),
    fx: n.fx,
    fy: n.fy,
    fz: n.fz,
    rootFrame: n.rootFrame,
    mass: n.mass ?? 1.0,
    stiffness: n.stiffness ?? 0.0,
    ...(n.morphogenesis ? { morphogenesis: { ...n.morphogenesis } } : {}),
    ...(n.polarity ? { polarity: { ...n.polarity } } : {}),
    index: i
  }));
}

function buildGpuLinks(nodes, links) {
  const indexById = new Map(nodes.map((n, i) => [n.id, i]));
  const seen = new Set();
  return links
    .map(l => ({
      source: indexById.get(l.source),
      target: indexById.get(l.target)
    }))
    .filter(l => {
      if (l.source === undefined || l.target === undefined || l.source === l.target) return false;
      const a = Math.min(l.source, l.target);
      const b = Math.max(l.source, l.target);
      const key = `${a}-${b}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function buildGraphTopologySignature(graph) {
  if (!graph) return '';
  const nodeIds = (graph.nodes || []).map((node) => Number(node.id));
  const links = (graph.links || [])
    .map((link) => {
      const source = Number(link.source);
      const target = Number(link.target);
      return source < target ? `${source}-${target}` : `${target}-${source}`;
    })
    .sort();
  return [
    nodeIds.join(','),
    links.join(','),
    (graph.indices || []).join(','),
  ].join('|');
}

function buildXPBDGPUPayload(alpha = undefined, sourceGraph = graphData.value) {
  if (!sourceGraph) return { nodes: [], links: [], indices: [], alpha };
  const payload = {
    nodes: buildPhysicsNodes(sourceGraph.nodes).map((node) => ({
      id: Number(node.id),
      x: Number(node.x) || 0,
      y: Number(node.y) || 0,
      z: Number(node.z) || 0,
      vx: Number(node.vx) || 0,
      vy: Number(node.vy) || 0,
      vz: Number(node.vz) || 0,
      fx: node.fx === undefined ? undefined : Number(node.fx),
      fy: node.fy === undefined ? undefined : Number(node.fy),
      fz: node.fz === undefined ? undefined : Number(node.fz),
      rootFrame: Boolean(node.rootFrame),
      mass: Number(node.mass) || 1,
      stiffness: Number(node.stiffness) || 0,
      ...(node.morphogenesis ? { morphogenesis: { ...node.morphogenesis } } : {}),
      ...(node.polarity ? { polarity: { ...node.polarity } } : {}),
      index: Number(node.index) || 0,
    })),
    links: buildGpuLinks(sourceGraph.nodes, sourceGraph.links).map((link) => ({
      source: Number(link.source),
      target: Number(link.target),
    })),
    indices: [],
    alpha,
    topologyVersion: xpbdGpuTopologyVersion,
  };
  payload.indices = [...(sourceGraph.indices || [])];
  gpuDebugInfo.value.nodes = payload.nodes.length;
  gpuDebugInfo.value.links = payload.links.length;
  gpuDebugInfo.value.faces = Math.floor(payload.indices.length / 3);
  return payload;
}

function prepareXPBDGPUMainPayload(alpha = undefined) {
  const payload = buildXPBDGPUPayload(alpha);
  const prepared = prepareTopologyHandoff(payload, xpbdGpuMainPreparedGraph);
  xpbdGpuMainPreparedGraph = prepared.graph;
  return {
    ...payload,
    nodes: prepared.nodes,
    links: prepared.links,
    indices: prepared.indices,
  };
}

function buildWorkerLinks(links) {
  const seen = new Set();
  return links.filter(l => {
    if (l.source === l.target) return false;
    const a = Math.min(l.source, l.target);
    const b = Math.max(l.source, l.target);
    const key = `${a}-${b}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isWebGPUUnavailableError(message = '') {
  if (typeof navigator === 'undefined' || !navigator.gpu) return true;
  const text = String(message || '').toLowerCase();
  return text.includes('webgpu unavailable')
    || text.includes('webgpu xpbd not available')
    || text.includes('adapter unavailable')
    || text.includes('worker not available');
}

function updateCpuXpbdDebugStats(nodes, links, indices) {
  gpuDebugInfo.value.nodes = nodes.length;
  gpuDebugInfo.value.links = links.length;
  gpuDebugInfo.value.faces = Math.floor((indices?.length || 0) / 3);
  gpuDebugInfo.value.tickCount = physicsXPBD?.tickCount || 0;
  gpuDebugInfo.value.alpha = physicsXPBD?.alpha ?? 0;
}

function initXPBD({ fallback = false } = {}) {
  if (!graphData.value) return false;
  physicsXPBD = new PhysicsXPBD();
  const nodes = buildPhysicsNodes(graphData.value.nodes);
  const links = buildWorkerLinks(graphData.value.links);
  const indices = orientTriangleIndices(nodes, graphData.value.indices || []);
  physicsXPBD.init(nodes, links, indices);
  physicsBackend.value = fallback ? 'CPU XPBD (GPU fallback)' : 'CPU XPBD';
  updateCpuXpbdDebugStats(nodes, links, indices);
  return true;
}

function activateCPUXPBDFallback({ clearError = true } = {}) {
  if (componentDisposed) return false;
  xpbdGpuUnavailable = true;
  xpbdGpuTopologyDirty = false;
  if (xpbdGpuUpdateTimer !== null) {
    clearTimeout(xpbdGpuUpdateTimer);
    xpbdGpuUpdateTimer = null;
  }
  xpbdGpuGraphsByVersion.clear();
  if (xpbdGpuPendingGraph) {
    graphData.value = xpbdGpuPendingGraph;
    xpbdGpuPendingGraph = null;
    updateMesh();
  }
  if (clearError) gpuError.value = null;
  if (!graphData.value?.nodes?.length) return false;
  if (!initXPBD({ fallback: true })) {
    physicsBackend.value = 'GPU XPBD unavailable';
    stopped.value = true;
    return false;
  }
  stopped.value = false;
  runXPBDLoop();
  return true;
}

async function initXPBDGPUMain() {
  if (!USE_XPBD_GPU || !navigator.gpu || !graphData.value) {
    gpuError.value = 'Window WebGPU XPBD not available';
    return false;
  }
  if (xpbdGpuMainInitializing) return false;
  xpbdGpuMainInitializing = true;

  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      gpuError.value = 'Window GPU adapter unavailable for XPBD';
      return false;
    }
    xpbdGpuDevice = await adapter.requestDevice();
    xpbdGpuDevice.addEventListener('uncapturederror', (event) => {
      const message = event.error?.message || event.error?.toString?.() || 'Uncaptured main GPU XPBD error';
      console.error('Main GPU XPBD error:', message);
      gpuError.value = message;
    });
    physicsXPBDGPU = new PhysicsXPBDGPU(xpbdGpuDevice, {
      mode: 'live',
      iterations: PHYSICS_CONFIG.xpbd.gpuMainIterations ?? PHYSICS_CONFIG.xpbd.gpuWorkerIterations ?? PHYSICS_CONFIG.xpbd.iterations,
      finalEdgeIterations: PHYSICS_CONFIG.xpbd.gpuMainFinalEdgeIterations ?? PHYSICS_CONFIG.xpbd.finalEdgeIterations,
      readObjects: false,
    });
    const payload = prepareXPBDGPUMainPayload(PHYSICS_CONFIG.xpbd.initialAlpha);
    physicsXPBDGPU.init(payload.nodes, payload.links, payload.indices);
    physicsBackend.value = 'GPU XPBD Main';
    gpuDebugInfo.value.tickCount = physicsXPBDGPU.tickCount;
    gpuDebugInfo.value.alpha = physicsXPBDGPU.alpha;
    return true;
  } catch (error) {
    console.error("Main GPU XPBD init error:", error);
    gpuError.value = error.message || error.toString() || 'Unknown main GPU XPBD init error';
    physicsXPBDGPU?.dispose?.();
    physicsXPBDGPU = null;
    xpbdGpuDevice?.destroy?.();
    xpbdGpuDevice = null;
    return false;
  } finally {
    xpbdGpuMainInitializing = false;
  }
}

async function initXPBDGPU() {
  if (!USE_XPBD_GPU || typeof Worker === 'undefined') {
    gpuError.value = 'GPU XPBD worker not available';
    return false;
  }

  return new Promise((resolve) => {
    try {
      if (xpbdGpuWorkerInitializing) {
        resolve(false);
        return;
      }
      xpbdGpuWorkerInitializing = true;
      xpbdGpuWorker?.terminate?.();
      xpbdGpuWorkerReady = false;
      xpbdGpuWorker = new Worker(
        new URL("../flower/xpbdGpuWorker.js", import.meta.url),
        { type: "module" }
      );
      let resolved = false;
      const finish = (ok) => {
        if (resolved) return;
        resolved = true;
        xpbdGpuWorkerInitializing = false;
        resolve(ok);
      };
      xpbdGpuWorker.onmessage = (event) => {
        const { type, error, positions, velocities, positionsFlat, velocitiesFlat, tickCount, alpha, handoff, topologyVersion } = event.data || {};
        if (type === 'ready') {
          xpbdGpuWorkerReady = true;
          physicsBackend.value = 'GPU XPBD Worker';
          gpuDebugInfo.value.tickCount = tickCount || 0;
          gpuDebugInfo.value.alpha = alpha ?? PHYSICS_CONFIG.xpbd.initialAlpha;
          if (xpbdGpuTopologyDirty && (xpbdGpuPendingGraph?.nodes?.length || graphData.value?.nodes?.length)) {
            queueMicrotask(() => syncXPBDGPUFromGraph(xpbdGpuPendingAlpha));
          }
          finish(true);
          return;
        }
        if (type === 'tick') {
          applyXPBDState(
            { positions, velocities, positionsFlat, velocitiesFlat },
            { tickCount, alpha, backend: 'GPU XPBD Worker', handoff, topologyVersion },
          );
          return;
        }
        if (type === 'end') {
          gpuDebugInfo.value.tickCount = tickCount || gpuDebugInfo.value.tickCount;
          gpuDebugInfo.value.alpha = alpha ?? 0;
          markRenderDirty();
          return;
        }
        if (type === 'error') {
          console.error("GPU XPBD worker error:", error);
          gpuError.value = error || 'Unknown GPU XPBD worker error';
          xpbdGpuWorkerReady = false;
          xpbdGpuWorker?.terminate?.();
          xpbdGpuWorker = null;
          if (!resolved) {
            finish(false);
          } else {
            activateCPUXPBDFallback({ clearError: isWebGPUUnavailableError(gpuError.value) });
          }
        }
      };
      xpbdGpuWorker.onerror = (event) => {
        const message = event.message || 'GPU XPBD worker failed';
        console.error("GPU XPBD worker error:", message);
        gpuError.value = message;
        xpbdGpuWorkerReady = false;
        xpbdGpuWorker?.terminate?.();
        xpbdGpuWorker = null;
        if (!resolved) {
          finish(false);
        } else {
          activateCPUXPBDFallback({ clearError: isWebGPUUnavailableError(message) });
        }
      };
      const initialGraph = xpbdGpuPendingGraph || graphData.value;
      if (initialGraph) xpbdGpuGraphsByVersion.set(xpbdGpuTopologyVersion, initialGraph);
      xpbdGpuWorker.postMessage({
        type: 'init',
        data: buildXPBDGPUPayload(undefined, initialGraph),
      });
      if (initialGraph) xpbdGpuTopologyDirty = false;
    } catch (error) {
      console.error("GPU XPBD worker init error:", error);
      gpuError.value = error.message || error.toString() || 'Unknown GPU XPBD worker init error';
      xpbdGpuWorker?.terminate?.();
      xpbdGpuWorker = null;
      xpbdGpuWorkerReady = false;
      xpbdGpuWorkerInitializing = false;
      resolve(false);
    }
  });
}

function applyXPBDState(state, debug = {}) {
  if (debug.backend === 'GPU XPBD Worker' && Number.isInteger(debug.topologyVersion)) {
    if (debug.handoff === true) {
      const handoffGraph = xpbdGpuGraphsByVersion.get(debug.topologyVersion);
      if (!handoffGraph) return;
      graphData.value = handoffGraph;
      xpbdGpuGraphsByVersion.delete(debug.topologyVersion);
      if (debug.topologyVersion === xpbdGpuTopologyVersion) {
        xpbdGpuPendingGraph = null;
      }
    } else if (debug.topologyVersion !== xpbdGpuRenderedTopologyVersion) {
      return;
    }
  }
  if (!graphData.value?.nodes?.length) return;
  let posSum = 0;
  let appliedDelta = 0;
  const positionsFlat = state.positionsFlat instanceof Float32Array ? state.positionsFlat : null;
  const velocitiesFlat = state.velocitiesFlat instanceof Float32Array ? state.velocitiesFlat : null;
  const count = positionsFlat ? Math.min(graphData.value.nodes.length, positionsFlat.length / 4) : (state.positions?.length || 0);
  for (let i = 0; i < count; i++) {
    const posX = positionsFlat ? positionsFlat[i * 4] : state.positions[i]?.x;
    const posY = positionsFlat ? positionsFlat[i * 4 + 1] : state.positions[i]?.y;
    const posZ = positionsFlat ? positionsFlat[i * 4 + 2] : state.positions[i]?.z;
    posSum += Math.abs(posX) + Math.abs(posY) + Math.abs(posZ);
    const node = graphData.value?.nodes?.[i];
    if (!node) continue;
    const smoothing = debug.handoff === true
      ? 1
      : Math.max(0.05, Math.min(1, PHYSICS_CONFIG.xpbd.renderSmoothing ?? 1));
    const beforeX = finiteOr(node.x);
    const beforeY = finiteOr(node.y);
    const beforeZ = finiteOr(node.z);
    const nextX = beforeX + (posX - beforeX) * smoothing;
    const nextY = beforeY + (posY - beforeY) * smoothing;
    const nextZ = beforeZ + (posZ - beforeZ) * smoothing;
    appliedDelta += Math.hypot(nextX - beforeX, nextY - beforeY, nextZ - beforeZ);
    node.x = nextX;
    node.y = nextY;
    node.z = nextZ;
    if (velocitiesFlat) {
      node.vx = velocitiesFlat[i * 4] * smoothing;
      node.vy = velocitiesFlat[i * 4 + 1] * smoothing;
      node.vz = velocitiesFlat[i * 4 + 2] * smoothing;
    } else {
      const vel = state.velocities?.[i];
      if (vel) {
        node.vx = vel.x * smoothing;
        node.vy = vel.y * smoothing;
        node.vz = vel.z * smoothing;
      }
    }
  }
  if (
    debug.backend === 'GPU XPBD Worker' &&
    debug.handoff === true &&
    Number.isInteger(debug.topologyVersion) &&
    debug.topologyVersion !== xpbdGpuRenderedTopologyVersion
  ) {
    gpuDebugInfo.value.tickCount = debug.tickCount ?? gpuDebugInfo.value.tickCount;
    gpuDebugInfo.value.alpha = debug.alpha ?? gpuDebugInfo.value.alpha;
    gpuDebugInfo.value.posSum = posSum.toFixed(1);
    gpuDebugInfo.value.appliedDelta = appliedDelta.toFixed(2);
    gpuDebugInfo.value.octreeNodes = 0;
    if (debug.backend) physicsBackend.value = debug.backend;
    xpbdGpuRenderedTopologyVersion = debug.topologyVersion;
    stopped.value = false;
    updateMesh();
    return;
  }
  gpuDebugInfo.value.tickCount = debug.tickCount ?? gpuDebugInfo.value.tickCount;
  gpuDebugInfo.value.alpha = debug.alpha ?? gpuDebugInfo.value.alpha;
  gpuDebugInfo.value.posSum = posSum.toFixed(1);
  gpuDebugInfo.value.appliedDelta = appliedDelta.toFixed(2);
  gpuDebugInfo.value.octreeNodes = 0;
  if (debug.backend) physicsBackend.value = debug.backend;
  if (debug.backend === 'GPU XPBD Main' && positionsFlat && xpbdGpuMainPreparedGraph) {
    xpbdGpuMainPreparedGraph = mergeFlatStateIntoGraph(xpbdGpuMainPreparedGraph, positionsFlat, velocitiesFlat);
  }
  ticked();
}

function applyXPBDGPUMainSync(alpha = PHYSICS_CONFIG.xpbd.growthAlpha) {
  if (!physicsXPBDGPU || !graphData.value) return;
  const payload = prepareXPBDGPUMainPayload(alpha);
  xpbdLoopGeneration++;
  if (xpbdGpuUpdateTimer !== null) {
    clearTimeout(xpbdGpuUpdateTimer);
    xpbdGpuUpdateTimer = null;
  }
  xpbdGpuGraphsByVersion.clear();
  xpbdGpuPendingGraph = null;
  physicsXPBDGPU.init(payload.nodes, payload.links, payload.indices);
  physicsXPBDGPU.setAlpha(alpha, 'replace');
  stopped.value = false;
  runXPBDGPUMainLoop();
}

function syncXPBDGPUMainFromGraph(alpha = PHYSICS_CONFIG.xpbd.growthAlpha) {
  if (!physicsXPBDGPU || !graphData.value) return;
  if (xpbdGpuMainRunning) {
    xpbdGpuMainPendingSyncAlpha = alpha;
    stopped.value = false;
    return;
  }
  if (xpbdGpuRafId !== null) {
    cancelAnimationFrame(xpbdGpuRafId);
    xpbdGpuRafId = null;
  }
  applyXPBDGPUMainSync(alpha);
}

function postXPBDGPUUpdate(alpha = PHYSICS_CONFIG.xpbd.growthAlpha) {
  const sourceGraph = xpbdGpuPendingGraph || graphData.value;
  if (!xpbdGpuWorker || !sourceGraph) return false;
  if (xpbdGpuUpdateTimer !== null) {
    clearTimeout(xpbdGpuUpdateTimer);
    xpbdGpuUpdateTimer = null;
  }
  stopped.value = false;
  xpbdGpuGraphsByVersion.set(xpbdGpuTopologyVersion, sourceGraph);
  while (xpbdGpuGraphsByVersion.size > 3) {
    xpbdGpuGraphsByVersion.delete(xpbdGpuGraphsByVersion.keys().next().value);
  }
  xpbdGpuWorker.postMessage({
    type: 'update',
    data: buildXPBDGPUPayload(alpha, sourceGraph),
  });
  xpbdGpuTopologyDirty = false;
  xpbdGpuPendingAlpha = alpha;
  return true;
}

function syncXPBDGPUFromGraph(alpha = PHYSICS_CONFIG.xpbd.growthAlpha) {
  if (!xpbdGpuWorker || !(xpbdGpuPendingGraph || graphData.value)) return false;
  xpbdGpuPendingAlpha = alpha;
  if (xpbdGpuUpdateTimer !== null) clearTimeout(xpbdGpuUpdateTimer);
  xpbdGpuUpdateTimer = window.setTimeout(() => {
    xpbdGpuUpdateTimer = null;
    xpbdLoopGeneration++;
    postXPBDGPUUpdate(xpbdGpuPendingAlpha);
  }, Math.max(0, PHYSICS_CONFIG.xpbd.gpuTopologyCoalesceMs ?? 0));
  return true;
}

function syncXPBDFromGraph(alpha = PHYSICS_CONFIG.xpbd.growthAlpha) {
  if (!physicsXPBD || !graphData.value) return;
  if (xpbdRafId !== null) {
    cancelAnimationFrame(xpbdRafId);
    xpbdRafId = null;
  }
  xpbdLoopGeneration++;
  const nodes = buildPhysicsNodes(graphData.value.nodes);
  const links = buildWorkerLinks(graphData.value.links);
  const indices = graphData.value.indices || [];
  physicsXPBD.init(nodes, links, indices);
  physicsXPBD.setAlpha(alpha);
  updateCpuXpbdDebugStats(nodes, links, indices);
  stopped.value = false;
  runXPBDLoop();
}

function isCPUXPBDBackend() {
  return physicsBackend.value?.includes?.('CPU XPBD');
}

function isMainGPUXPBDBackend() {
  return physicsBackend.value?.includes?.('GPU XPBD Main');
}

function runXPBDGPUMainLoop(loopGeneration = null) {
  if (!physicsXPBDGPU) return;
  const generation = loopGeneration ?? ++xpbdLoopGeneration;
  xpbdGpuRafId = requestAnimationFrame(async () => {
    xpbdGpuMainRunning = true;
    try {
      if (stopped.value || generation !== xpbdLoopGeneration || !physicsXPBDGPU) return;
      const state = await physicsXPBDGPU.tick(XPBD_GPU_MAIN_STEPS_PER_FRAME);
      if (stopped.value || generation !== xpbdLoopGeneration || !physicsXPBDGPU) return;
      applyXPBDState(state, {
        tickCount: physicsXPBDGPU.tickCount,
        alpha: physicsXPBDGPU.alpha,
        backend: 'GPU XPBD Main',
      });
      if (physicsXPBDGPU.alpha <= GPU_ALPHA_MIN) physicsXPBDGPU.alpha = GPU_ALPHA_MIN;
      window.setTimeout(() => {
        if (generation === xpbdLoopGeneration) runXPBDGPUMainLoop(generation);
      }, Math.max(0, PHYSICS_CONFIG.xpbd.gpuWorkerFrameDelayMs ?? 16));
    } catch (error) {
      if (stopped.value || generation !== xpbdLoopGeneration) return;
      console.error("Main GPU XPBD tick error:", error);
      gpuError.value = error.message || error.toString() || 'Unknown main GPU XPBD tick error';
      if (physicsXPBDGPU) {
        physicsXPBDGPU.dispose();
        physicsXPBDGPU = null;
      }
      if (xpbdGpuDevice) {
        xpbdGpuDevice.destroy?.();
        xpbdGpuDevice = null;
      }
      xpbdGpuMainPendingSyncAlpha = null;
      activateCPUXPBDFallback({ clearError: isWebGPUUnavailableError(gpuError.value) });
    } finally {
      xpbdGpuMainRunning = false;
      if (xpbdGpuMainPendingSyncAlpha !== null && physicsXPBDGPU && graphData.value) {
        const alpha = xpbdGpuMainPendingSyncAlpha;
        xpbdGpuMainPendingSyncAlpha = null;
        applyXPBDGPUMainSync(alpha);
      }
    }
  });
}

function runXPBDLoop(loopGeneration = null) {
  if (!physicsXPBD) return;
  const generation = loopGeneration ?? ++xpbdLoopGeneration;
  xpbdRafId = requestAnimationFrame(() => {
    if (stopped.value || generation !== xpbdLoopGeneration || !physicsXPBD) return;
    const state = physicsXPBD.tick(1);
    applyXPBDState(state, { tickCount: physicsXPBD.tickCount, alpha: physicsXPBD.alpha, backend: physicsBackend.value });
    if (physicsXPBD.alpha <= GPU_ALPHA_MIN) physicsXPBD.alpha = GPU_ALPHA_MIN;
    runXPBDLoop(generation);
  });
}

function updateGraphFromWorker(newGraphData) {
  const restored = props.flower?.previewSpecimenSnapshot?.relaxation;
  if (!restoredRelaxationApplied && restored?.topology === buildGraphTopologySignature(newGraphData)) {
    const positions = new Map((restored.nodes || []).map((node) => [node.id, node]));
    for (const node of newGraphData.nodes || []) {
      const saved = positions.get(node.id);
      if (saved) Object.assign(node, saved);
    }
    restoredRelaxationApplied = true;
  }
  const nextTopologySignature = buildGraphTopologySignature(newGraphData);
  const topologyChanged = nextTopologySignature !== xpbdGpuTopologySignature;
  applyGraphContinuity(newGraphData);
  const bufferForWorkerHandoff = USE_XPBD_GPU && !physicsXPBDGPU && !physicsXPBD && !xpbdGpuUnavailable;

  if (USE_XPBD_GPU && topologyChanged) {
    xpbdGpuTopologyVersion++;
    xpbdGpuTopologySignature = nextTopologySignature;
    xpbdGpuTopologyDirty = !xpbdGpuUnavailable;
    xpbdGpuPendingAlpha = PHYSICS_CONFIG.xpbd.growthAlpha;
  }

  if (bufferForWorkerHandoff && (topologyChanged || xpbdGpuPendingGraph)) {
    xpbdGpuPendingGraph = newGraphData;
  } else {
    graphData.value = newGraphData;
    xpbdGpuPendingGraph = null;
  }
  if ((!USE_XPBD_GPU || !topologyChanged) && !xpbdGpuPendingGraph) {
    if (topologyChanged) updateMesh();
    else updateMeshAppearance();
  } else if (!bufferForWorkerHandoff && topologyChanged) {
    updateMesh();
  }
  
  // Ensure physics worker is started if we are in Worker mode and it's the first data arrival
  if (physicsBackend.value === 'Worker' && !worker.value) {
    initWorker();
  }

  if (physicsGPU && physicsBackend.value === 'GPU') {
    const gpuNodes = buildPhysicsNodes(graphData.value.nodes);
    const gpuLinks = buildGpuLinks(graphData.value.nodes, graphData.value.links);
    physicsGPU.init(gpuNodes, gpuLinks);
    physicsGPU.alpha = Math.max(physicsGPU.alpha, PHYSICS_CONFIG.growthAlpha);
    if (stopped.value) {
      stopped.value = false;
      runGPULoop();
    }
  }

  if (USE_XPBD_GPU && topologyChanged && physicsXPBDGPU && isMainGPUXPBDBackend()) {
    xpbdGpuTopologyDirty = false;
    syncXPBDGPUMainFromGraph();
  } else if (
    USE_XPBD_GPU
    && !xpbdGpuUnavailable
    && topologyChanged
    && !physicsXPBDGPU
    && !xpbdGpuWorkerReady
    && !xpbdGpuWorkerInitializing
    && !xpbdGpuMainInitializing
    && !isCPUXPBDBackend()
  ) {
    initXPBDGPU().then((workerOk) => {
      if (componentDisposed) return;
      if (workerOk) {
        if (xpbdGpuTopologyDirty) syncXPBDGPUFromGraph(xpbdGpuPendingAlpha);
      } else {
        if (xpbdGpuPendingGraph) {
          graphData.value = xpbdGpuPendingGraph;
          xpbdGpuPendingGraph = null;
          updateMesh();
        }
        initXPBDGPUMain().then((mainOk) => {
          if (componentDisposed) return;
          if (mainOk) {
            if (xpbdGpuPendingGraph) {
              graphData.value = xpbdGpuPendingGraph;
              xpbdGpuPendingGraph = null;
              updateMesh();
            }
            xpbdGpuTopologyDirty = false;
            syncXPBDGPUMainFromGraph();
          } else {
            activateCPUXPBDFallback({ clearError: isWebGPUUnavailableError(gpuError.value) });
          }
        });
      }
    });
  } else if (topologyChanged && xpbdGpuWorkerReady) {
    syncXPBDGPUFromGraph(xpbdGpuPendingAlpha);
  } else if ((USE_XPBD_CPU || xpbdGpuUnavailable || isCPUXPBDBackend()) && !physicsXPBD) {
    initXPBD({ fallback: USE_XPBD_GPU });
    if (physicsXPBD) {
      stopped.value = false;
      runXPBDLoop();
    }
  } else if (physicsXPBD && isCPUXPBDBackend()) {
    if (topologyChanged) {
      syncXPBDFromGraph();
    } else {
      physicsXPBD.updateMorphogeneticTargets?.(buildPhysicsNodes(graphData.value.nodes));
      physicsXPBD.setAlpha(PHYSICS_CONFIG.xpbd.growthAlpha);
      if (stopped.value) {
        stopped.value = false;
        runXPBDLoop();
      }
    }
  }
  
  if (worker.value) {
    worker.value.postMessage({
      type: "update",
      data: {
        nodes: buildPhysicsNodes(graphData.value.nodes).map(n => ({
          ...n,
          size: graphData.value.nodes.find(node => node.id === n.id)?.radius || 1,
        })),
        links: buildWorkerLinks(graphData.value.links),
      },
    });
  }
}

function handleReset() {
  // Just re-relax physics, don't recreate flower
  if (physicsXPBD) {
    physicsXPBD.restart(PHYSICS_CONFIG.xpbd.resetAlpha);
  }
  if (xpbdGpuWorkerReady) {
    xpbdGpuWorker?.postMessage({ type: 'restart', data: { alpha: PHYSICS_CONFIG.xpbd.resetAlpha } });
  }
  if (physicsXPBDGPU) {
    physicsXPBDGPU.restart(PHYSICS_CONFIG.xpbd.resetAlpha);
    if (stopped.value) {
      stopped.value = false;
      runXPBDGPUMainLoop();
    }
  }
  if (physicsGPU) {
    physicsGPU.alpha = PHYSICS_CONFIG.resetAlpha;
  }
  if (worker.value) {
    worker.value.postMessage({ type: "restart" });
  }
  if (stopped.value) {
    restartSimulation();
  }
}


async function initGPU() {
  if (!USE_GPU || !navigator.gpu) {
    gpuError.value = 'WebGPU not available';
    return false;
  }
  
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      gpuError.value = 'GPU adapter not available';
      return false;
    }
    
    gpuDevice = await adapter.requestDevice();
    
    gpuDevice.addEventListener('uncapturederror', (event) => {
      const message = event.error?.message || event.error?.toString?.() || '';
      if (stopped.value && message.includes('destroyed')) return;
      console.error('WebGPU Uncaptured Error:', event.error);
      gpuError.value = message || 'Uncaptured GPU error';
    });

    physicsGPU = new PhysicsGPUOctree(gpuDevice);
    
    if (graphData.value) {
      physicsGPU.init(
        buildPhysicsNodes(graphData.value.nodes),
        buildGpuLinks(graphData.value.nodes, graphData.value.links)
      );
    }
    
    physicsBackend.value = 'GPU';
    return true;
  } catch (error) {
    console.error("GPU init error:", error);
    gpuError.value = error.message || error.toString() || 'Unknown GPU init error';
    return false;
  }
}

function runGPULoop(loopGeneration = null) {
  if (!physicsGPU) return;
  const generation = loopGeneration ?? ++gpuLoopGeneration;
  const gpu = physicsGPU;
  
  gpuRafId = requestAnimationFrame(async () => {
    try {
      if (stopped.value || generation !== gpuLoopGeneration || gpu !== physicsGPU) return;
      const state = await gpu.tick(1);
      if (stopped.value || generation !== gpuLoopGeneration || gpu !== physicsGPU) return;
      
      if (gpu.octreeNodeCount !== undefined) {
        gpuDebugInfo.value.octreeNodes = gpu.octreeNodeCount;
      }
      gpuDebugInfo.value.tickCount = gpu.tickCount;
      gpuDebugInfo.value.alpha = gpu.alpha;
      
      const positions = state?.positions || [];
      const velocities = state?.velocities || [];
      
      let posSum = 0;
      let minPos = { x: Infinity, y: Infinity, z: Infinity };
      let maxPos = { x: -Infinity, y: -Infinity, z: -Infinity };
      
      positions.forEach((pos, i) => {
        posSum += Math.abs(pos.x) + Math.abs(pos.y) + Math.abs(pos.z);
        minPos.x = Math.min(minPos.x, pos.x);
        minPos.y = Math.min(minPos.y, pos.y);
        minPos.z = Math.min(minPos.z, pos.z);
        maxPos.x = Math.max(maxPos.x, pos.x);
        maxPos.y = Math.max(maxPos.y, pos.y);
        maxPos.z = Math.max(maxPos.z, pos.z);
        
        const node = graphData.value?.nodes?.[i];
        if (node) {
          node.x = pos.x;
          node.y = pos.y;
          node.z = pos.z;
          const vel = velocities[i];
          if (vel) {
            node.vx = vel.x;
            node.vy = vel.y;
            node.vz = vel.z;
          }
        }
      });
      gpuDebugInfo.value.posSum = posSum.toFixed(1);
      
      ticked();
      if (gpu.alpha <= GPU_ALPHA_MIN) {
        gpu.alpha = GPU_ALPHA_MIN;
      }
      runGPULoop(generation);
    } catch (error) {
      if (stopped.value || generation !== gpuLoopGeneration || gpu !== physicsGPU) return;
      console.error("GPU physics error:", error);
      gpuError.value = error.message || error.toString() || 'Unknown GPU tick error';
      if (physicsGPU) {
        const failedGpu = physicsGPU;
        physicsGPU = null;
        failedGpu.dispose?.();
        physicsBackend.value = 'Worker (GPU fallback)';
        initWorker({ preserveBackendLabel: true });
      }
    }
  });
}

function initWorker({ preserveBackendLabel = false } = {}) {
  if (!graphData.value) return;
  
  if (!worker.value) {
    worker.value = new Worker(
      new URL("../flower/simworker.js", import.meta.url),
      { type: "module" }
    );
    
    if (!preserveBackendLabel) {
      physicsBackend.value = 'Worker';
    }
    
    worker.value.onmessage = (event) => {
      const { type, nodes, tickCount, alpha } = event.data;
      if (type === "tick") {
        gpuDebugInfo.value.tickCount = tickCount ?? gpuDebugInfo.value.tickCount + 1;
        gpuDebugInfo.value.alpha = alpha ?? gpuDebugInfo.value.alpha;
        nodes.forEach((workerNode) => {
          const localNode = graphData.value.nodes.find(n => n.id === workerNode.id);
          if (localNode) {
            localNode.x = workerNode.x;
            localNode.y = workerNode.y;
            localNode.z = workerNode.z;
            localNode.vx = workerNode.vx;
            localNode.vy = workerNode.vy;
            localNode.vz = workerNode.vz;
          }
        });
        ticked();
      } else if (type === "end") {
        stopped.value = true;
      }
    };
  }
  
  worker.value.postMessage({
    type: "init",
    data: {
      nodes: buildPhysicsNodes(graphData.value.nodes).map(n => ({
        ...n,
        size: graphData.value.nodes.find(node => node.id === n.id)?.radius || 1,
      })),
      links: buildWorkerLinks(graphData.value.links),
    },
  });
}

onMounted(async () => {
  const wantsXPBD = USE_XPBD;
  const wantsWorker = USE_WORKER;
  const gpuOk = wantsXPBD || wantsWorker ? false : await initGPU();
  
  try {
    renderer = props.sharedRenderSurface
      ? props.sharedRenderSurface.getRenderer()
      : new THREE.WebGLRenderer({
        antialias: !props.compactFrame,
        alpha: props.transparent,
        powerPreference: props.compactFrame ? 'low-power' : 'high-performance',
      });
  } catch {
    renderer = null;
  }
  if (!renderer) {
    renderFailure.value = 'WebGL could not be initialized on this device.';
    gpuError.value = renderFailure.value;
    physicsBackend.value = 'Renderer unavailable';
    stopped.value = true;
    return;
  }
  if (!props.sharedRenderSurface) {
    renderer.domElement.addEventListener('webglcontextlost', handleWebGLContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', handleWebGLContextRestored, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, props.compactFrame ? 1.25 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = false;
    rendererContainer.value.appendChild(renderer.domElement);
  }
  const initialSize = getRendererSize();
  if (!props.sharedRenderSurface) renderer.setSize(initialSize.width, initialSize.height);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(
    75,
    initialSize.width / initialSize.height,
    0.1,
    10000
  );
  camera.position.set(0, 100, 100);
  camera.lookAt(0, 0, 0);

  addFlowerStudioLights(scene, camera);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enabled = !props.sharedRenderSurface;
  controls.addEventListener('change', handleControlsChange);
  if (props.sharedRenderSurface) {
    sharedSurfaceUnregister = props.sharedRenderSurface.register(
      props.renderSurfaceId || String(props.flower?.id || ''),
      { scene, camera, element: rendererContainer.value },
    );
  }

  initBloomPipeline(initialSize);
  if (props.sharedRenderSurface) {
    const release = await acquireMutationPreviewPermit(props.mutationPreviewPriority);
    if (componentDisposed) {
      release();
      return;
    }
    holdMutationPreviewPermit(release);
  }
  initBioWorker();

  if (USE_XPBD_GPU) {
    if (!graphData.value?.nodes?.length) {
      physicsBackend.value = 'GPU XPBD pending';
      stopped.value = true;
    } else {
      const workerGpuOk = await initXPBDGPU();
      if (workerGpuOk) {
        syncXPBDGPUFromGraph();
      } else {
        const mainGpuOk = await initXPBDGPUMain();
        if (mainGpuOk && graphData.value?.nodes?.length) {
          syncXPBDGPUMainFromGraph();
        } else if (!mainGpuOk) {
          activateCPUXPBDFallback({ clearError: isWebGPUUnavailableError(gpuError.value) });
        }
      }
    }
  } else if (USE_XPBD_CPU) {
    physicsBackend.value = 'CPU XPBD';
    initXPBD();
    runXPBDLoop();
  } else if (wantsWorker || !gpuOk) {
    physicsBackend.value = 'Worker';
    initWorker();
  } else {
    runGPULoop();
  }

  createMesh();
  applyBakedPreview(props.flower?.previewBakedMesh);
  animate();
  
  // Add click handler for cell selection
  rendererContainer.value.addEventListener('click', onMouseClick);
  window.addEventListener('resize', handleResize);
  rendererResizeObserver = new ResizeObserver(handleResize);
  rendererResizeObserver.observe(rendererContainer.value);
});

// Add click handler for cell selection (outside onMounted to access mesh)
const raycaster = new THREE.Raycaster();
raycaster.params.Points = { threshold: 5 }; // Increase click threshold
const mouse = new THREE.Vector2();

const onMouseClick = (event) => {
  if (!mesh || !graphData.value) return;
  
  // Get rect from the actual canvas
  const canvas = event.target;
  const rect = canvas.getBoundingClientRect();
  mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  
  mesh.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  
  // Point-based picking with screen space threshold
  const threshold = 15; // pixels
  let closestCell = null;
  let closestDistance = Infinity;
  
  graphData.value.nodes.forEach((node) => {
    const vector = new THREE.Vector3(node.x, node.y, node.z);
    vector.project(camera);
    
    const screenX = (vector.x * 0.5 + 0.5) * rect.width;
    const screenY = ((-vector.y) * 0.5 + 0.5) * rect.height;
    
    const clickX = event.clientX - rect.left;
    const clickY = event.clientY - rect.top;
    const distance = Math.sqrt((screenX - clickX) ** 2 + (screenY - clickY) ** 2);
    
    if (distance < threshold && distance < closestDistance) {
      closestDistance = distance;
      closestCell = { node, distance };
    }
  });
  
  if (closestCell) {
    const cell = flower.value.cellsById.get(closestCell.node.id);
    if (cell) {
      emit('cell-selected', cell);
    }
  }
};

function handleResize() {
  if (!renderer || !camera || !rendererContainer.value) return;
  const size = getRendererSize();
  if (!props.sharedRenderSurface) renderer.setSize(size.width, size.height);
  camera.aspect = size.width / size.height;
  camera.updateProjectionMatrix();
  if (!props.sharedRenderSurface) resizeBloomPipeline(size);
  else props.sharedRenderSurface.requestRender();
  markRenderDirty();
}

onUnmounted(() => {
  componentDisposed = true;
  releaseMutationPreviewPermit();
  stopped.value = true;
  gpuLoopGeneration++;
  xpbdLoopGeneration++;
  if (xpbdGpuUpdateTimer !== null) {
    clearTimeout(xpbdGpuUpdateTimer);
    xpbdGpuUpdateTimer = null;
  }
  xpbdGpuGraphsByVersion.clear();
  xpbdGpuPendingGraph = null;
  if (props.publishStatus) {
    uiStore.updateSimulationStatus({
      backend: 'Idle',
      stopped: true,
      tickCount: 0,
      alpha: '0.000',
    });
  }
  rendererContainer.value?.removeEventListener('click', onMouseClick);
  window.removeEventListener('resize', handleResize);
  rendererResizeObserver?.disconnect();
  rendererResizeObserver = null;
  if (gpuRafId !== null) {
    cancelAnimationFrame(gpuRafId);
    gpuRafId = null;
  }
  if (xpbdRafId !== null) {
    cancelAnimationFrame(xpbdRafId);
    xpbdRafId = null;
  }
  if (xpbdGpuRafId !== null) {
    cancelAnimationFrame(xpbdGpuRafId);
    xpbdGpuRafId = null;
  }
  if (renderRafId !== null) {
    cancelAnimationFrame(renderRafId);
    renderRafId = null;
  }
  if (worker.value) {
    worker.value.terminate();
  }
  if (bioWorker.value) {
    bioWorker.value.terminate();
  }
  if (physicsGPU) {
    physicsGPU.dispose();
    physicsGPU = null;
  }
  if (xpbdGpuWorker) {
    xpbdGpuWorker.postMessage({ type: 'dispose' });
    xpbdGpuWorker.terminate();
    xpbdGpuWorker = null;
    xpbdGpuWorkerReady = false;
    xpbdGpuWorkerInitializing = false;
  }
  if (physicsXPBDGPU) {
    physicsXPBDGPU.dispose();
    physicsXPBDGPU = null;
    xpbdGpuMainRunning = false;
    xpbdGpuMainPendingSyncAlpha = null;
  }
  if (xpbdGpuDevice) {
    xpbdGpuDevice.destroy?.();
    xpbdGpuDevice = null;
  }
  physicsXPBD = null;
  disposeBloomPipeline();
  if (controls) {
    controls.removeEventListener('change', handleControlsChange);
    controls.dispose();
    controls = null;
  }
  disposeSceneResources();
  scene?.clear();
  sharedSurfaceUnregister?.();
  sharedSurfaceUnregister = null;
  if (!props.sharedRenderSurface) disposeRendererContext();
  else renderer = null;
});

watch(
  () => props.flower,
  async (newFlower, oldFlower) => {
    if (newFlower) {
      await nextTick();
      resetRendererStateForFlowerChange();
      flower.value.genotype = newFlower.genotype;
      initBioWorker();
    }
  },
);

watch(
  () => [
    flowerStore.contextMode,
    flowerStore.contextFluxRate,
    flowerStore.defaultContextAmount,
    flowerStore.defaultContextCount,
  ],
  () => postContextSettings()
);

watch(
  () => flowerStore.environmentContextSource,
  (contextSource) => replaceEnvironmentContext(contextSource)
);

watch(
  [gpuStatus, () => props.publishStatus],
  ([status, publishStatus]) => {
    if (publishStatus) uiStore.updateSimulationStatus(status);
  },
  { immediate: true }
);

watch(
  () => uiStore.simulationRestartToken,
  (token, oldToken) => {
    if (token !== oldToken) handleReset();
  }
);

watch(
  () => props.mutationMode,
  () => {
    if (rootIndicatorFrame && graphData.value) {
      const { nodes, links } = graphData.value;
      const topology = updateMeshTopologyStats(nodes, links);
      const { meshColors, alphas } = collectNodeRenderData(nodes);
      updateRootIndicatorFromRenderData(nodes, meshColors, alphas, topology.rootIds);
    }
    animateRootIndicator();
    markRenderDirty();
  }
);

watch(
  () => props.sharedCameraState,
  (state) => applySharedCameraState(state),
  { deep: true }
);

watch(
  () => [props.morphologyOverlay, props.selectedPartIndex],
  () => updateMeshAppearance(),
  { deep: true },
);

function createMesh() {
  rootIndicator = new THREE.LineSegments(new THREE.BufferGeometry(), createLineMaterial());
  rootIndicator.renderOrder = 0.5;
  scene.add(rootIndicator);

  const geometry = new THREE.BufferGeometry();
  const faceMaterial = createFlowerSurfaceMaterial();
  mesh = new THREE.Mesh(geometry, faceMaterial);
  mesh.renderOrder = 1;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  scene.add(mesh);

  const edgeMaterial = createFlowerEdgeMaterial();
  graph = new THREE.LineSegments(new THREE.BufferGeometry(), edgeMaterial);
  graph.renderOrder = 2;
  scene.add(graph);

  morphologyTreeLines = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    createLineMaterial({ additive: true, depthTest: false }),
  );
  morphologyTreeLines.renderOrder = 4;
  morphologyTreeLines.frustumCulled = false;
  scene.add(morphologyTreeLines);

  morphologyTreeNodes = new THREE.Points(
    new THREE.BufferGeometry(),
    createPointMaterial({ additive: true, depthTest: false, falloffPower: 1.1 }),
  );
  morphologyTreeNodes.renderOrder = 5;
  morphologyTreeNodes.frustumCulled = false;
  scene.add(morphologyTreeNodes);

  bloomPoints = new THREE.Points(new THREE.BufferGeometry(), createPointMaterial({ additive: true }));
  bloomPoints.renderOrder = 3;
  scene.add(bloomPoints);

  seedPoints = new THREE.Points(new THREE.BufferGeometry(), createPointMaterial({ additive: false }));
  seedPoints.renderOrder = 4;
  scene.add(seedPoints);

  pollenPoints = new THREE.Points(new THREE.BufferGeometry(), createPointMaterial({ additive: true }));
  pollenPoints.renderOrder = 5;
  scene.add(pollenPoints);

  updateMesh();
}

function applyBakedPreview(payload) {
  if (!payload || !mesh || !graph) return;
  try {
    const baked = decodeBakedMesh(payload);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(baked.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(baked.colors, 3));
    geometry.setAttribute('alpha', new THREE.BufferAttribute(baked.alphas, 1));
    geometry.setIndex(new THREE.BufferAttribute(baked.indices, 1));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    mesh.geometry.dispose();
    mesh.geometry = geometry;

    const edgePositions = [];
    const edgeColors = [];
    const edgeAlphas = [];
    const seen = new Set();
    for (let index = 0; index < baked.indices.length; index += 3) {
      const triangle = [baked.indices[index], baked.indices[index + 1], baked.indices[index + 2]];
      for (const [start, end] of [[triangle[0], triangle[1]], [triangle[1], triangle[2]], [triangle[2], triangle[0]]]) {
        const key = start < end ? `${start}:${end}` : `${end}:${start}`;
        if (seen.has(key)) continue;
        seen.add(key);
        for (const vertex of [start, end]) {
          edgePositions.push(baked.positions[vertex * 3], baked.positions[vertex * 3 + 1], baked.positions[vertex * 3 + 2]);
          edgeColors.push(baked.edgeColors[vertex * 3], baked.edgeColors[vertex * 3 + 1], baked.edgeColors[vertex * 3 + 2]);
          edgeAlphas.push(baked.edgeAlphas[vertex]);
        }
      }
    }
    const edgeGeometry = new THREE.BufferGeometry();
    edgeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(edgePositions, 3));
    edgeGeometry.setAttribute('color', new THREE.Float32BufferAttribute(edgeColors, 3));
    edgeGeometry.setAttribute('alpha', new THREE.Float32BufferAttribute(edgeAlphas, 1));
    graph.geometry.dispose();
    graph.geometry = edgeGeometry;
    if (geometry.boundingSphere) {
      const sphere = geometry.boundingSphere;
      controls.target.copy(sphere.center);
      const distance = Math.max(10, sphere.radius * 2.8);
      camera.position.set(sphere.center.x, sphere.center.y + distance * 0.72, sphere.center.z + distance);
      camera.lookAt(sphere.center);
    }
    markRenderDirty();
  } catch {
    // A corrupt browser preview never blocks canonical biological reconstruction.
  }
}

function initBioWorker(skipInitialGrowth = false) {
  if (bioWorker.value) bioWorker.value.terminate();

  bioWorker.value = new Worker(
    new URL("../flower/bioWorker.js", import.meta.url),
    { type: "module" }
  );

  bioWorker.value.onmessage = (event) => {
    const { type, data } = event.data;
    if (type === "update") {
      if (pendingGrowTargetAge.value === null || data.stats.age >= pendingGrowTargetAge.value) {
        isGrowing.value = false;
        pendingGrowTargetAge.value = null;
      }
      
      // Update local "shadow" flower
      flower.value.age = data.stats.age;
      flower.value.expressionProgress = data.stats.expressionProgress;
      flower.value.contextMode = data.stats.contextMode;
      flower.value.cells = data.cellsData.map(c => ({
          ...c,
          getColor: () => c.color // Mock getColor for mesh update
      }));
      flower.value.cellsById = new Map(flower.value.cells.map(c => [c.id, c]));
      flower.value.particles = data.particlesData || [];
      particleFrameStartMs = performance.now();
      flower.value.seeds = data.seedsData || [];
      ingestTransferEvents(data.transferEvents || []);
      
      // Reconstruct Chemical objects from notations for MoleculePreview
      flower.value.externalChemicals = new Map(data.externalChems.map(([id, item]) => {
          const chem = Chemical.fromSerialized(item.molecule || item);
          ChemicalRegistry.register(chem);
          chem.name = item.name; // Keep the name
          return [id, { ...item, chemical: chem }];
      }));

      flower.value.rootChemicals = new Map(data.rootChems.map(([id, item]) => {
          const chem = Chemical.fromSerialized(item.molecule || item);
          ChemicalRegistry.register(chem);
          chem.name = item.name;
          return [id, { ...item, chemical: chem }];
      }));

      // Update graph data
      updateGraphFromWorker(data.graphData);
      if (!isGrowing.value) emit('specimen-change');
    } else if (type === 'growComplete') {
      isGrowing.value = false;
      pendingGrowTargetAge.value = null;
      pendingGrowResolve?.({ ...flowerStats.value, ...data });
      pendingGrowResolve = null;
      emit('specimen-change');
    } else if (type === 'snapshot') {
      const resolve = pendingSnapshotRequests.get(data.requestId);
      pendingSnapshotRequests.delete(data.requestId);
      resolve?.({ biology: data.snapshot, graphData: data.graphData });
    } else if (type === "cellData") {
      emit('cell-data', data);
    }
  };

  if (props.flower?.genotype) {
    flower.value.age = 0;
    const settings = flowerStore.getSimulationSettings();
    const contextSource = cloneContextForWorker(resolveInitialContextSource(settings));
    const initialGrowSteps = skipInitialGrowth ? 0 : Math.max(0, Math.round(Number(initialGrowAge()) || 0));
    isGrowing.value = initialGrowSteps > 0;
    pendingGrowTargetAge.value = initialGrowSteps > 0 ? initialGrowSteps : null;
    const restoredSnapshot = props.flower?.previewSpecimenSnapshot?.biology
      ? JSON.parse(JSON.stringify(props.flower.previewSpecimenSnapshot.biology))
      : null;
    bioWorker.value.postMessage(restoredSnapshot ? {
      type: 'initSnapshot',
      data: { snapshot: restoredSnapshot },
    } : {
      type: "init",
      data: {
        genotypeHex: props.flower.genotype.toHexString(),
        contextMode: settings.contextMode,
        contextFluxRate: settings.contextFluxRate,
        defaultContextAmount: settings.defaultContextAmount,
        defaultContextCount: settings.defaultContextCount,
        contextSource,
        initialGrowSteps,
        streamUpdates: props.streamUpdates !== false && initialGrowSteps <= 2,
      },
    });
  } else if (flower.value.genotype) {
    flower.value.age = 0;
    const settings = flowerStore.getSimulationSettings();
    const contextSource = cloneContextForWorker(resolveInitialContextSource(settings));
    const initialGrowSteps = skipInitialGrowth ? 0 : Math.max(0, Math.round(Number(initialGrowAge()) || 0));
    isGrowing.value = initialGrowSteps > 0;
    pendingGrowTargetAge.value = initialGrowSteps > 0 ? initialGrowSteps : null;
    bioWorker.value.postMessage({
      type: "init",
      data: {
        genotypeHex: flower.value.genotype.toHexString(),
        contextMode: settings.contextMode,
        contextFluxRate: settings.contextFluxRate,
        defaultContextAmount: settings.defaultContextAmount,
        defaultContextCount: settings.defaultContextCount,
        contextSource,
        initialGrowSteps,
        streamUpdates: props.streamUpdates !== false && initialGrowSteps <= 2,
      }
    });
  }
}

function requestBiologySnapshot() {
  if (!bioWorker.value) {
    if (props.flower?.previewSpecimenSnapshot?.biology && graphData.value?.nodes?.length) {
      return Promise.resolve({
        biology: JSON.parse(JSON.stringify(props.flower.previewSpecimenSnapshot.biology)),
        graphData: graphData.value,
      });
    }
    return Promise.resolve(null);
  }
  const requestId = ++snapshotRequestId;
  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => {
      pendingSnapshotRequests.delete(requestId);
      resolve(null);
    }, 5000);
    pendingSnapshotRequests.set(requestId, (value) => {
      window.clearTimeout(timeout);
      resolve(value);
    });
    bioWorker.value.postMessage({ type: 'getSnapshot', data: { requestId } });
  });
}

async function getSpecimenSnapshot() {
  const captured = await requestBiologySnapshot();
  if (!captured?.biology || !captured.graphData) return null;
  const targetTopology = buildGraphTopologySignature(captured.graphData);
  for (let frame = 0; frame < 120 && buildGraphTopologySignature(graphData.value) !== targetTopology; frame++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  if (!graphData.value?.nodes?.length || buildGraphTopologySignature(graphData.value) !== targetTopology) {
    throw new Error('Relaxed mesh has not reached the current biological topology.');
  }
  return {
    version: 1,
    biology: captured.biology,
    relaxation: {
      topology: targetTopology,
      nodes: graphData.value.nodes.map((node) => ({
        id: node.id,
        x: finiteOr(node.x), y: finiteOr(node.y), z: finiteOr(node.z),
        vx: finiteOr(node.vx), vy: finiteOr(node.vy), vz: finiteOr(node.vz),
      })),
    },
    bakedMesh: getBakedMesh(),
    savedAt: Date.now(),
  };
}

function getBakedMesh() {
  if (!graphData.value?.nodes?.length || !(graphData.value.indices?.length > 0)) return null;
  const { meshColors, edgeColors, alphas, edgeAlphas } = collectNodeRenderData(graphData.value.nodes);
  return encodeBakedMesh({
    positions: graphData.value.nodes.flatMap((node) => [finiteOr(node.x), finiteOr(node.y), finiteOr(node.z)]),
    colors: meshColors,
    alphas,
    edgeColors,
    edgeAlphas,
    indices: graphData.value.indices,
  });
}

async function captureThumbnail() {
  if (thumbnailCaptureActive || !renderer || !scene || !camera || !graphData.value?.nodes?.length) return null;
  const { nodes, links, indices } = graphData.value;
  if (!mesh?.visible || !mesh.geometry?.index || mesh.geometry.index.count < 3 || !(indices?.length >= 3)) return null;
  const rootIds = analyzeRootComponent(nodes, links).rootIds;
  const rootNodeIndexes = new Set();
  const focusNodes = nodes.filter((node, index) => {
    if (!rootIds.has(node.id)) return false;
    rootNodeIndexes.add(index);
    return true;
  });
  let hasRenderableTriangle = false;
  for (let index = 0; index + 2 < indices.length; index += 3) {
    const a = Number(indices[index]);
    const b = Number(indices[index + 1]);
    const c = Number(indices[index + 2]);
    if (a !== b && b !== c && a !== c
      && rootNodeIndexes.has(a) && rootNodeIndexes.has(b) && rootNodeIndexes.has(c)) {
      hasRenderableTriangle = true;
      break;
    }
  }
  if (!hasRenderableTriangle || focusNodes.length < 3) return null;

  const size = FLOWER_PREVIEW_SIZE;
  const points = focusNodes.map((node) => new THREE.Vector3(finiteOr(node.x), finiteOr(node.y), finiteOr(node.z)));
  const bounds = new THREE.Box3().setFromPoints(points);
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  if (!Number.isFinite(sphere.radius)) return null;
  const thumbCamera = camera.clone();
  thumbCamera.aspect = 1;
  const radius = Math.max(0.5, sphere.radius);
  const distance = radius / Math.sin(THREE.MathUtils.degToRad(thumbCamera.fov * 0.5)) * 1.2;
  thumbCamera.position.copy(sphere.center).add(new THREE.Vector3(1, 0.72, 1).normalize().multiplyScalar(distance));
  thumbCamera.near = Math.max(0.01, distance - radius * 2.5);
  thumbCamera.far = distance + radius * 3;
  thumbCamera.lookAt(sphere.center);
  thumbCamera.updateProjectionMatrix();

  const previousTarget = renderer.getRenderTarget();
  const pixels = new Uint8Array(size * size * 4);
  const previousCameraVisible = camera.visible;
  let thumbnailPipeline = null;
  let captureTarget = null;
  thumbnailCaptureActive = true;
  try {
    captureTarget = new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: true,
      stencilBuffer: false,
      type: THREE.UnsignedByteType,
    });
    thumbnailPipeline = createFlowerComposer(renderer, scene, thumbCamera, size, size, 1);
    thumbnailPipeline.composer.setSize(size, size);
    thumbnailPipeline.composer.renderToScreen = false;
    thumbnailPipeline.outputPass.enabled = false;

    try {
      thumbCamera.visible = true;
      scene.add(thumbCamera);
      camera.visible = false;
      thumbCamera.updateMatrixWorld(true);
      thumbnailPipeline.composer.render();
      thumbnailPipeline.outputPass.renderToScreen = false;
      thumbnailPipeline.outputPass.render(
        renderer,
        captureTarget,
        thumbnailPipeline.composer.readBuffer,
      );
    } finally {
      camera.visible = previousCameraVisible;
      scene.remove(thumbCamera);
      renderer.setRenderTarget(previousTarget);
      markRenderDirty();
    }

    try {
      if (typeof renderer.readRenderTargetPixelsAsync !== 'function') throw new Error('Async pixel readback is unavailable.');
      await renderer.readRenderTargetPixelsAsync(captureTarget, 0, 0, size, size, pixels);
    } catch {
      renderer.readRenderTargetPixels(captureTarget, 0, 0, size, size, pixels);
    }
  } finally {
    thumbnailCaptureActive = false;
    camera.visible = previousCameraVisible;
    if (thumbCamera.parent === scene) scene.remove(thumbCamera);
    renderer.setRenderTarget(previousTarget);
    thumbnailPipeline?.composer?.dispose?.();
    thumbnailPipeline?.renderPass?.dispose?.();
    thumbnailPipeline?.bloomPass?.dispose?.();
    thumbnailPipeline?.outputPass?.dispose?.();
    captureTarget?.dispose?.();
    markRenderDirty();
  }
  if (!pixels.some((channel, index) => index % 4 !== 3 && channel > 0)) return null;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const upright = new Uint8ClampedArray(pixels.length);
  const rowBytes = size * 4;
  for (let row = 0; row < size; row += 1) {
    upright.set(pixels.subarray((size - row - 1) * rowBytes, (size - row) * rowBytes), row * rowBytes);
  }
  context.putImageData(new ImageData(upright, size, size), 0, 0);
  const encode = (quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
  for (const quality of FLOWER_PREVIEW_QUALITIES) {
    const blob = await encode(quality);
    if (blob?.type === 'image/webp' && blob.size <= FLOWER_PREVIEW_MAX_BYTES) return blob;
  }
  return null;
}



function collectNodeRenderData(nodes) {
  const meshColors = [];
  const edgeColors = [];
  const alphas = [];
  const edgeAlphas = [];
  const vertices = new Float32Array(nodes.length * 3);
  const nodeIndexMap = new Map();
  const colorEntries = [];

  nodes.forEach((node, i) => {
    nodeIndexMap.set(node.id, i);

    vertices[i * 3] = node.x || 0;
    vertices[i * 3 + 1] = node.y || 0;
    vertices[i * 3 + 2] = node.z || 0;

    const cell = flower.value.cellsById.get(node.id);
    const colorData = cell ? cell.getColor() : {
      metabolic: [0.5, 0.5, 0.5],
      structural: [0.5, 0.5, 0.5],
      stability: 0.5,
      alpha: 0.5,
      edgeAlpha: 0.5,
    };

    colorEntries.push(colorData);
  });

  colorEntries.forEach((colorData) => {
    const metabolic = colorData.metabolic.map((channel) => clamp(channel));

    meshColors.push(...metabolic);
    edgeColors.push(...colorData.structural.map((channel) => clamp(channel)));

    alphas.push(colorData.alpha);
    edgeAlphas.push(colorData.edgeAlpha ?? colorData.alpha);
  });

  return { vertices, meshColors, edgeColors, alphas, edgeAlphas, nodeIndexMap };
}

const MORPHOLOGY_PART_COLORS = [
  [0.16, 0.78, 0.70],
  [0.96, 0.68, 0.20],
  [0.94, 0.35, 0.31],
  [0.30, 0.56, 0.96],
  [0.79, 0.39, 0.82],
  [0.55, 0.82, 0.25],
  [0.94, 0.47, 0.68],
  [0.24, 0.76, 0.91],
];

function morphologyHash(value) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function morphologyFaceOrder(nodes, indices) {
  const faces = [];
  for (let offset = 0; offset + 2 < indices.length; offset += 3) {
    const face = [indices[offset], indices[offset + 1], indices[offset + 2]];
    if (face.some((index) => !Number.isInteger(index) || index < 0 || index >= nodes.length)) continue;
    faces.push({
      faceIndex: faces.length,
      vertices: face,
      key: [...face].sort((left, right) => left - right).join(':'),
    });
  }
  return faces.sort((left, right) => left.key.localeCompare(right.key) || left.faceIndex - right.faceIndex);
}

function morphologyTopologySignature(nodes, orderedFaces) {
  const ids = nodes.map((node, index) => String(node?.id ?? index)).sort().join(',');
  const faces = orderedFaces.map((face) => face.key).join(',');
  return `mesh-v1:${nodes.length}:${orderedFaces.length}:${morphologyHash(`${ids}|${faces}`)}`;
}

function applyMorphologyOverlay(nodes, indices, meshColors, alphas) {
  const overlay = props.morphologyOverlay;
  if (!overlay || !Array.isArray(overlay.facePartIds)) return false;
  const orderedFaces = morphologyFaceOrder(nodes, indices || []);
  if (overlay.facePartIds.length !== orderedFaces.length
    || overlay.topologySignature !== morphologyTopologySignature(nodes, orderedFaces)) return false;

  const votes = Array.from({ length: nodes.length }, () => new Map());
  orderedFaces.forEach((face, orderIndex) => {
    const part = Number(overlay.facePartIds[orderIndex]);
    if (!Number.isInteger(part) || part < 0) return;
    for (const vertex of face.vertices) votes[vertex].set(part, (votes[vertex].get(part) || 0) + 1);
  });
  const selected = Number.isInteger(props.selectedPartIndex) ? props.selectedPartIndex : null;
  votes.forEach((parts, nodeIndex) => {
    const part = [...parts].sort((left, right) => right[1] - left[1] || left[0] - right[0])[0]?.[0];
    if (!Number.isInteger(part)) return;
    const base = MORPHOLOGY_PART_COLORS[part % MORPHOLOGY_PART_COLORS.length];
    const highlighted = selected === null || selected === part;
    const mix = selected === part ? 0.30 : 0;
    meshColors[nodeIndex * 3] = base[0] * (1 - mix) + mix;
    meshColors[nodeIndex * 3 + 1] = base[1] * (1 - mix) + mix;
    meshColors[nodeIndex * 3 + 2] = base[2] * (1 - mix) + mix;
    alphas[nodeIndex] = highlighted ? 0.94 : 0.20;
  });
  return true;
}

function updateMorphologyTree(nodes, indices) {
  const overlay = props.morphologyOverlay;
  const clear = () => {
    replaceLineGeometry(morphologyTreeLines, [], [], []);
    replacePointGeometry(morphologyTreeNodes, [], [], [], []);
  };
  if (!overlay || !Array.isArray(overlay.facePartIds) || !Array.isArray(overlay.treeEdges)) {
    clear();
    return;
  }
  const orderedFaces = morphologyFaceOrder(nodes, indices || []);
  if (overlay.facePartIds.length !== orderedFaces.length
    || overlay.topologySignature !== morphologyTopologySignature(nodes, orderedFaces)) {
    clear();
    return;
  }

  const verticesByPart = new Map();
  orderedFaces.forEach((face, orderIndex) => {
    const partIndex = Number(overlay.facePartIds[orderIndex]);
    if (!Number.isInteger(partIndex) || partIndex < 0) return;
    if (!verticesByPart.has(partIndex)) verticesByPart.set(partIndex, new Set());
    for (const vertex of face.vertices) verticesByPart.get(partIndex).add(vertex);
  });
  const centerOf = (vertexIndices) => {
    const valid = [...vertexIndices].filter((index) => nodes[index]);
    if (!valid.length) return null;
    const center = valid.reduce((sum, index) => ({
      x: sum.x + finiteOr(nodes[index].x),
      y: sum.y + finiteOr(nodes[index].y),
      z: sum.z + finiteOr(nodes[index].z),
    }), { x: 0, y: 0, z: 0 });
    return {
      x: center.x / valid.length,
      y: center.y / valid.length,
      z: center.z / valid.length,
    };
  };
  const centers = new Map(
    [...verticesByPart].map(([partIndex, vertexIndices]) => [partIndex, centerOf(vertexIndices)]),
  );
  const nodeIndexById = new Map(nodes.map((node, index) => [String(node?.id ?? index), index]));
  const selected = Number.isInteger(props.selectedPartIndex) ? props.selectedPartIndex : null;
  const linePositions = [];
  const lineColors = [];
  const lineAlphas = [];
  const pointPositions = [];
  const pointColors = [];
  const pointSizes = [];
  const pointAlphas = [];

  for (const [partIndex, center] of centers) {
    if (!center) continue;
    const color = MORPHOLOGY_PART_COLORS[partIndex % MORPHOLOGY_PART_COLORS.length];
    const highlighted = selected === null || selected === partIndex;
    pointPositions.push(center.x, center.y, center.z);
    pointColors.push(...color);
    pointSizes.push(selected === partIndex ? 16 : 10);
    pointAlphas.push(highlighted ? 1 : 0.42);
  }

  for (const edge of overlay.treeEdges) {
    const parentIndex = Number(edge.parentPartIndex);
    const childIndex = Number(edge.childPartIndex);
    const parent = centers.get(parentIndex);
    const child = centers.get(childIndex);
    if (!parent || !child) continue;
    const loopIndices = (edge.loopVertexIds || [])
      .map((id) => nodeIndexById.get(String(id)))
      .filter(Number.isInteger);
    const loopCenter = centerOf(loopIndices) || {
      x: (parent.x + child.x) * 0.5,
      y: (parent.y + child.y) * 0.5,
      z: (parent.z + child.z) * 0.5,
    };
    const highlighted = selected === null || selected === parentIndex || selected === childIndex;
    const color = highlighted ? [0.72, 1, 0.84] : [0.32, 0.55, 0.46];
    const alpha = highlighted ? 0.95 : 0.28;
    addLineSegment(linePositions, lineColors, lineAlphas, parent, loopCenter, color, alpha);
    addLineSegment(linePositions, lineColors, lineAlphas, loopCenter, child, color, alpha);
    pointPositions.push(loopCenter.x, loopCenter.y, loopCenter.z);
    pointColors.push(1, 0.72, 0.22);
    pointSizes.push(highlighted ? 7 : 5);
    pointAlphas.push(highlighted ? 0.95 : 0.28);
  }

  replaceLineGeometry(morphologyTreeLines, linePositions, lineColors, lineAlphas);
  replacePointGeometry(morphologyTreeNodes, pointPositions, pointColors, pointSizes, pointAlphas);
}

function resolveFlowerTint(meshColors, alphas) {
  if (!meshColors.length) return [0.35, 0.7, 0.62];

  const color = [0, 0, 0];
  let totalWeight = 0;
  for (let i = 0; i < meshColors.length / 3; i++) {
    const weight = clamp(alphas[i], 0.08, 1);
    color[0] += meshColors[i * 3] * weight;
    color[1] += meshColors[i * 3 + 1] * weight;
    color[2] += meshColors[i * 3 + 2] * weight;
    totalWeight += weight;
  }

  if (totalWeight <= 0) return [0.35, 0.7, 0.62];
  return color.map(channel => clamp(channel / totalWeight * 0.78 + 0.14, 0.12, 0.92));
}

function addLineVertex(positions, colors, alphas, x, y, z, color, alpha) {
  positions.push(x, y, z);
  colors.push(color[0], color[1], color[2]);
  alphas.push(alpha);
}

function addLineSegment(positions, colors, alphas, a, b, color, alpha) {
  addLineVertex(positions, colors, alphas, a.x, a.y, a.z, color, alpha);
  addLineVertex(positions, colors, alphas, b.x, b.y, b.z, color, alpha);
}

function addArcSegments(positions, colors, alphas, center, radius, startAngle, endAngle, color, alpha, segmentCount = null) {
  const steps = Math.max(
    1,
    Math.round(segmentCount || ROOT_INDICATOR_SEGMENTS * Math.abs(endAngle - startAngle) / TWO_PI)
  );
  for (let segment = 0; segment < steps; segment++) {
    const t0 = segment / steps;
    const t1 = (segment + 1) / steps;
    const a0 = startAngle + (endAngle - startAngle) * t0;
    const a1 = startAngle + (endAngle - startAngle) * t1;
    addLineSegment(
      positions,
      colors,
      alphas,
      {
        x: center.x + Math.cos(a0) * radius,
        y: center.y,
        z: center.z + Math.sin(a0) * radius,
      },
      {
        x: center.x + Math.cos(a1) * radius,
        y: center.y,
        z: center.z + Math.sin(a1) * radius,
      },
      color,
      alpha,
    );
  }
}

function addRingSegments(positions, colors, alphas, center, radius, color, alpha) {
  addArcSegments(positions, colors, alphas, center, radius, 0, TWO_PI, color, alpha, ROOT_INDICATOR_SEGMENTS);
}

function buildRootIndicatorFrame(nodes, meshColors, alphas) {
  const root = nodes.find(node => node.id === 0) || nodes[0];
  if (!root) return null;

  const tint = resolveFlowerTint(meshColors, alphas);
  const rootX = finiteOr(root.x);
  const rootZ = finiteOr(root.z);
  let radialExtent = 0;

  nodes.forEach(node => {
    radialExtent = Math.max(
      radialExtent,
      Math.hypot(finiteOr(node.x) - rootX, finiteOr(node.z) - rootZ)
    );
  });

  const outerRadius = clamp(radialExtent * 0.34 + 14, 18, 46);
  const innerRadius = Math.max(6, outerRadius * 0.34);
  const age = Math.max(0, Math.round(Number(flower.value.age) || 0));
  const ringCount = Math.max(1, Math.min(ROOT_INDICATOR_MAX_RINGS, age + 1));

  return {
    center: {
      x: rootX,
      y: Math.min(0, finiteOr(root.y)) - PHYSICS_CONFIG.linkDistance * 0.65,
      z: rootZ,
    },
    innerRadius,
    outerRadius,
    ringCount,
    tint,
  };
}

function addNormalRootIndicatorSegments(positions, colors, alphas, frame) {
  const localCenter = { x: 0, y: 0, z: 0 };
  const softTint = frame.tint.map(channel => clamp(channel * 0.86 + 0.06, 0.08, 0.88));

  for (let ring = 0; ring < frame.ringCount; ring++) {
    const progress = frame.ringCount === 1 ? 0.5 : ring / (frame.ringCount - 1);
    const radius = frame.innerRadius + (frame.outerRadius - frame.innerRadius) * progress;
    const alpha = 0.1 + progress * 0.22;
    addRingSegments(positions, colors, alphas, localCenter, radius, softTint, alpha);
  }
}

function addWavyRingSegments(positions, colors, alphas, center, radius, phase, color, alpha, waveScale = 1) {
  const waveAt = (angle) => {
    const primary = Math.sin(angle * ROOT_MUTATION_WAVE_LOBES + phase);
    const secondary = Math.sin(angle * (ROOT_MUTATION_WAVE_LOBES + 2) - phase * 0.7) * 0.45;
    return radius * (1 + (primary + secondary) * ROOT_MUTATION_WAVE_DEPTH * waveScale);
  };

  for (let segment = 0; segment < ROOT_INDICATOR_SEGMENTS; segment++) {
    const a0 = segment / ROOT_INDICATOR_SEGMENTS * TWO_PI;
    const a1 = (segment + 1) / ROOT_INDICATOR_SEGMENTS * TWO_PI;
    const r0 = waveAt(a0);
    const r1 = waveAt(a1);
    addLineSegment(
      positions,
      colors,
      alphas,
      {
        x: center.x + Math.cos(a0) * r0,
        y: center.y,
        z: center.z + Math.sin(a0) * r0,
      },
      {
        x: center.x + Math.cos(a1) * r1,
        y: center.y,
        z: center.z + Math.sin(a1) * r1,
      },
      color,
      alpha,
    );
  }
}

function addMutationRootIndicatorSegments(positions, colors, alphas, frame) {
  const localCenter = { x: 0, y: 0, z: 0 };
  const baseTint = frame.tint.map(channel => clamp(channel * 0.82 + 0.08, 0.1, 0.9));
  const signalTint = [
    clamp(frame.tint[0] * 0.5 + 0.32, 0.22, 0.86),
    clamp(frame.tint[1] * 0.66 + 0.2, 0.2, 0.86),
    clamp(frame.tint[2] * 0.82 + 0.12, 0.24, 0.96),
  ];

  for (let ring = 0; ring < ROOT_MUTATION_RINGS; ring++) {
    const progress = ROOT_MUTATION_RINGS === 1 ? 0.5 : ring / (ROOT_MUTATION_RINGS - 1);
    const radius = frame.innerRadius * 0.9 + (frame.outerRadius * 1.03 - frame.innerRadius * 0.9) * progress;
    const color = baseTint.map((channel, index) => (
      channel * (1 - progress * 0.5) + signalTint[index] * progress * 0.5
    ));
    const alpha = 0.28 + progress * 0.18;
    addWavyRingSegments(
      positions,
      colors,
      alphas,
      localCenter,
      radius,
      ring * 1.7,
      color,
      alpha,
      1.15 - progress * 0.25,
    );
  }
}

function updateRootIndicatorGeometry(nodes, meshColors, alphas) {
  rootIndicatorFrame = buildRootIndicatorFrame(nodes, meshColors, alphas);
  if (!rootIndicatorFrame) {
    replaceLineGeometry(rootIndicator, [], [], []);
    rootIndicator?.position.set(0, 0, 0);
    return;
  }

  const positions = [];
  const colors = [];
  const rootAlphas = [];

  rootIndicator.position.set(
    rootIndicatorFrame.center.x,
    rootIndicatorFrame.center.y,
    rootIndicatorFrame.center.z,
  );

  if (props.mutationMode) addMutationRootIndicatorSegments(positions, colors, rootAlphas, rootIndicatorFrame);
  else addNormalRootIndicatorSegments(positions, colors, rootAlphas, rootIndicatorFrame);

  replaceLineGeometry(rootIndicator, positions, colors, rootAlphas);
}

function animateRootIndicator() {
  if (!rootIndicator) return;
  if (!props.mutationMode) {
    rootIndicator.rotation.set(0, 0, 0);
    rootIndicator.scale.set(1, 1, 1);
    return;
  }

  const time = performance.now() * 0.001;
  const pulse = 1 + Math.sin(time * 2.1) * 0.035;
  rootIndicator.rotation.set(0, time * 0.72, 0);
  rootIndicator.scale.set(pulse, 1, pulse);
}

let cachedRenderState = null;
let cachedEdgePairs = null;
let cachedEdgeIsSingleSegment = false;
let tickedFrameCounter = 0;

function updateEdgeGeometry(nodes, links, nodeIndexMap, edgeColors, edgeAlphaByNode, vertexNormals = null) {
  const positions = [];
  const colors = [];
  const edgeAlphas = [];
  const pairs = new Int32Array(links.length * 2);
  let pairCursor = 0;
  let allSingleSegment = true;

  const now = performance.now();
  for (let li = 0; li < links.length; li++) {
    const { source, target } = links[li];
    const i1 = nodeIndexMap.get(source);
    const i2 = nodeIndexMap.get(target);
    if (i1 === undefined || i2 === undefined) continue;

    const ax = finiteOr(nodes[i1].x);
    const ay = finiteOr(nodes[i1].y);
    const az = finiteOr(nodes[i1].z);
    const bx = finiteOr(nodes[i2].x);
    const by = finiteOr(nodes[i2].y);
    const bz = finiteOr(nodes[i2].z);
    const length = Math.hypot(ax - bx, ay - by, az - bz);
    const segments = Math.max(1, Math.ceil(length / RENDER_EDGE_CAP));
    if (segments !== 1) allSingleSegment = false;
    else {
      pairs[pairCursor++] = i1;
      pairs[pairCursor++] = i2;
    }
    const transferBlink = transferBlinkIntensity(source, target, now);

    for (let segment = 0; segment < segments; segment++) {
      const t0 = segment / segments;
      const t1 = (segment + 1) / segments;

      positions.push(
        ax * (1 - t0) + bx * t0,
        ay * (1 - t0) + by * t0,
        az * (1 - t0) + bz * t0,
        ax * (1 - t1) + bx * t1,
        ay * (1 - t1) + by * t1,
        az * (1 - t1) + bz * t1,
      );

      for (const t of [t0, t1]) {
        const red = interpolateChannel(edgeColors, i1 * 3, i2 * 3, t);
        const green = interpolateChannel(edgeColors, i1 * 3 + 1, i2 * 3 + 1, t);
        const blue = interpolateChannel(edgeColors, i1 * 3 + 2, i2 * 3 + 2, t);
        const blinkMix = transferBlink * 0.72;
        colors.push(
          red * (1 - blinkMix) + TRANSFER_BLINK_COLOR[0] * blinkMix,
          green * (1 - blinkMix) + TRANSFER_BLINK_COLOR[1] * blinkMix,
          blue * (1 - blinkMix) + TRANSFER_BLINK_COLOR[2] * blinkMix,
        );
        const baseAlpha = edgeAlphaByNode[i1] * (1 - t) + edgeAlphaByNode[i2] * t;
        edgeAlphas.push(Math.min(1, baseAlpha + transferBlink * 0.65));
      }
    }
  }

  cachedEdgeIsSingleSegment = allSingleSegment && pairCursor > 0;
  cachedEdgePairs = cachedEdgeIsSingleSegment ? pairs.subarray(0, pairCursor) : null;

  const graphGeometry = new THREE.BufferGeometry();
  graphGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  graphGeometry.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(colors, 3)
  );
  graphGeometry.setAttribute(
    "alpha",
    new THREE.Float32BufferAttribute(edgeAlphas, 1)
  );

  graph.geometry.dispose();
  graph.geometry = graphGeometry;
}

function updateEdgePositionsInPlace(nodes) {
  if (!cachedEdgeIsSingleSegment || !cachedEdgePairs || transferBlinks.size > 0) return false;
  const posAttr = graph?.geometry?.attributes?.position;
  if (!posAttr) return false;
  const edgeCount = cachedEdgePairs.length / 2;
  if (posAttr.array.length !== edgeCount * 6) return false;
  const arr = posAttr.array;
  const capSq = RENDER_EDGE_CAP * RENDER_EDGE_CAP * 1.44;
  for (let e = 0; e < edgeCount; e++) {
    const n1 = nodes[cachedEdgePairs[e * 2]];
    const n2 = nodes[cachedEdgePairs[e * 2 + 1]];
    if (!n1 || !n2) return false;
    const ax = finiteOr(n1.x);
    const ay = finiteOr(n1.y);
    const az = finiteOr(n1.z);
    const bx = finiteOr(n2.x);
    const by = finiteOr(n2.y);
    const bz = finiteOr(n2.z);
    const dx = ax - bx;
    const dy = ay - by;
    const dz = az - bz;
    if (dx * dx + dy * dy + dz * dz > capSq) return false;
    const base = e * 6;
    arr[base] = ax;
    arr[base + 1] = ay;
    arr[base + 2] = az;
    arr[base + 3] = bx;
    arr[base + 4] = by;
    arr[base + 5] = bz;
  }
  posAttr.needsUpdate = true;
  return true;
}

function updateReproductiveGeometry(nodes, now = performance.now()) {
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const bloomPositions = [];
  const bloomColors = [];
  const bloomSizes = [];
  const bloomAlphas = [];

  nodes.forEach((node) => {
    const cell = flower.value.cellsById.get(node.id);
    const bloom = cell?.color?.bloom || cell?.getColor?.().bloom;
    const strength = Number(bloom?.bloomStrength) || 0;
    if (strength < 0.24) return;

    bloomPositions.push(finiteOr(node.x), finiteOr(node.y), finiteOr(node.z));
    bloomColors.push(...(bloom.color || [0.9, 0.8, 0.5]));
    bloomSizes.push(16 + strength * 34);
    bloomAlphas.push(Math.min(0.72, strength * 0.55));
  });

  const seedPositions = [];
  const seedColors = [];
  const seedSizes = [];
  const seedAlphas = [];
  for (const seed of flower.value.seeds || []) {
    const source = nodeById.get(seed.sourceCellId);
    if (!source) continue;
    seedPositions.push(
      finiteOr(source.x) + finiteOr(seed.offset?.x),
      finiteOr(source.y) + finiteOr(seed.offset?.y),
      finiteOr(source.z) + finiteOr(seed.offset?.z),
    );
    seedColors.push(...(seed.color || [0.9, 0.85, 0.45]));
    seedSizes.push(10 + Math.min(1, Number(seed.reproductivePotential) || 0) * 11);
    seedAlphas.push(0.88);
  }

  const pollenPositions = [];
  const pollenColors = [];
  const pollenSizes = [];
  const pollenAlphas = [];
  const visualSteps = Math.max(0, (now - particleFrameStartMs) / PARTICLE_STEP_MS);
  for (const particle of flower.value.particles || []) {
    const source = nodeById.get(particle.sourceCellId);
    if (!source) continue;
    const damping = Math.pow(0.92, visualSteps);
    const verticalDamping = Math.pow(0.88, visualSteps);
    const vx = finiteOr(particle.velocity?.x) * visualSteps * damping;
    const vy = finiteOr(particle.velocity?.y) * visualSteps * verticalDamping;
    const vz = finiteOr(particle.velocity?.z) * visualSteps * damping;
    pollenPositions.push(
      finiteOr(source.x) + finiteOr(particle.offset?.x) + vx,
      finiteOr(source.y) + finiteOr(particle.offset?.y) + vy,
      finiteOr(source.z) + finiteOr(particle.offset?.z) + vz,
    );
    pollenColors.push(...(particle.color || [0.85, 0.8, 0.5]));
    const ttl = Math.max(1, Number(particle.ttl) + Number(particle.age || 0));
    const life = Math.min(1, Math.max(0, (Number(particle.ttl) - visualSteps) / ttl));
    pollenSizes.push(3.5 + Math.min(4, Number(particle.amount) || 0) + Number(particle.affinity || 0) * 3);
    pollenAlphas.push(Math.min(0.8, 0.22 + life * 0.58));
  }

  replacePointGeometry(bloomPoints, bloomPositions, bloomColors, bloomSizes, bloomAlphas);
  replacePointGeometry(seedPoints, seedPositions, seedColors, seedSizes, seedAlphas);
  replacePointGeometry(pollenPoints, pollenPositions, pollenColors, pollenSizes, pollenAlphas);
}

function updateParticleAnimation() {
  if (!graphData.value?.nodes?.length || !flower.value.particles?.length) return false;
  updateReproductiveGeometry(graphData.value.nodes);
  return true;
}

function updateMeshAppearance() {
  if (!mesh || !graph || !graphData.value || !mesh.geometry.attributes.color || !mesh.geometry.attributes.alpha) return;
  const { nodes, links } = graphData.value;
  const topology = updateMeshTopologyStats(nodes, links);
  const { meshColors, edgeColors, alphas, edgeAlphas, nodeIndexMap } = collectNodeRenderData(nodes);
  applyMorphologyOverlay(nodes, graphData.value.indices || [], meshColors, alphas);
  updateMorphologyTree(nodes, graphData.value.indices || []);
  const colorAttribute = mesh.geometry.attributes.color;
  const alphaAttribute = mesh.geometry.attributes.alpha;
  if (colorAttribute.array.length !== meshColors.length || alphaAttribute.array.length !== alphas.length) {
    updateMesh();
    return;
  }
  colorAttribute.array.set(meshColors);
  alphaAttribute.array.set(alphas);
  colorAttribute.needsUpdate = true;
  alphaAttribute.needsUpdate = true;
  const hasBloom = nodes.some((node) => {
    const cell = flower.value.cellsById.get(node.id);
    const bloom = cell?.color?.bloom || cell?.getColor?.().bloom;
    return (Number(bloom?.bloomStrength) || 0) >= 0.24;
  });
  cachedRenderState = {
    nodeCount: nodes.length,
    linkCount: links.length,
    topology,
    meshColors,
    edgeColors,
    alphas,
    edgeAlphas,
    nodeIndexMap,
    hasBloom,
  };
  updateRootIndicatorFromRenderData(nodes, meshColors, alphas, topology.rootIds);
  updateEdgeGeometry(nodes, links, nodeIndexMap, edgeColors, edgeAlphas, mesh.geometry.attributes.normal?.array);
  updateReproductiveGeometry(nodes);
  frameCameraToGraph();
  markRenderDirty();
}

function updateMesh() {
  if (!mesh || !graph || !graphData.value) return;
  const { nodes, links, indices } = graphData.value;
  const topology = updateMeshTopologyStats(nodes, links);
  const { vertices, meshColors, edgeColors, alphas, edgeAlphas, nodeIndexMap } = collectNodeRenderData(nodes);
  const orientedIndices = orientTriangleIndices(nodes, indices || []);
  applyMorphologyOverlay(nodes, orientedIndices, meshColors, alphas);
  updateMorphologyTree(nodes, orientedIndices);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3)
  );
  geometry.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(meshColors, 3)
  );
  geometry.setAttribute(
    "alpha",
    new THREE.Float32BufferAttribute(alphas, 1)
  );
  geometry.setIndex(orientedIndices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  
  const oldGeometry = mesh.geometry;
  mesh.geometry = geometry;
  oldGeometry.dispose();

  const hasBloom = nodes.some((node) => {
    const cell = flower.value.cellsById.get(node.id);
    const bloom = cell?.color?.bloom || cell?.getColor?.().bloom;
    return (Number(bloom?.bloomStrength) || 0) >= 0.24;
  });
  cachedRenderState = {
    nodeCount: nodes.length,
    linkCount: links.length,
    topology,
    meshColors,
    edgeColors,
    alphas,
    edgeAlphas,
    nodeIndexMap,
    hasBloom,
  };

  updateRootIndicatorFromRenderData(nodes, meshColors, alphas, topology.rootIds);
  updateEdgeGeometry(nodes, links, nodeIndexMap, edgeColors, edgeAlphas, geometry.attributes.normal?.array);
  updateReproductiveGeometry(nodes);

  mesh.geometry.attributes.position.needsUpdate = true;
  if (graph.geometry.attributes.position) graph.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.attributes.color.needsUpdate = true;
  if (graph.geometry.attributes.color) graph.geometry.attributes.color.needsUpdate = true;
  if (graph.geometry.attributes.alpha) graph.geometry.attributes.alpha.needsUpdate = true;
  frameCameraToGraph();
  markRenderDirty();
}

function ticked() {
  if (!mesh || !graph || !graphData.value || !mesh.geometry.attributes.position || !graph.geometry.attributes.position) return;
  stopped.value = false;
  tickedFrameCounter++;

  const { nodes, links } = graphData.value;
  const positions = mesh.geometry.attributes.position.array;
  const nodeCount = nodes.length;
  for (let i = 0; i < nodeCount; i++) {
    const node = nodes[i];
    const index = i * 3;
    positions[index] = node.x;
    positions[index + 1] = node.y;
    positions[index + 2] = node.z || 0;
  }

  mesh.geometry.attributes.position.needsUpdate = true;
  // Flat-shaded MeshPhongMaterial computes face normals in the fragment shader,
  // so skipping CPU computeVertexNormals() on position-only ticks saves significant main-thread time.
  const canReuseState = Boolean(
    cachedRenderState
    && cachedRenderState.nodeCount === nodeCount
    && cachedRenderState.linkCount === links.length
  );
  const topology = canReuseState ? cachedRenderState.topology : updateMeshTopologyStats(nodes, links);
  const renderData = canReuseState
    ? cachedRenderState
    : collectNodeRenderData(nodes);

  if (props.morphologyOverlay) {
    applyMorphologyOverlay(nodes, graphData.value.indices || [], renderData.meshColors, renderData.alphas);
    updateMorphologyTree(nodes, graphData.value.indices || []);
  }

  if (!updateEdgePositionsInPlace(nodes)) {
    updateEdgeGeometry(nodes, links, renderData.nodeIndexMap, renderData.edgeColors, renderData.edgeAlphas, null);
  }

  const hasReproductive = Boolean(
    renderData.hasBloom
    || (flower.value.seeds && flower.value.seeds.length > 0)
    || (flower.value.particles && flower.value.particles.length > 0)
  );
  if (hasReproductive) {
    updateReproductiveGeometry(nodes);
  }

  if (tickedFrameCounter % 4 === 0 || props.compactFrame) {
    mesh.geometry.computeBoundingSphere();
    mesh.geometry.computeBoundingBox();
    updateRootIndicatorFromRenderData(nodes, renderData.meshColors, renderData.alphas, topology.rootIds);
    const focusNodes = topology.rootIds.size
      ? nodes.filter(node => topology.rootIds.has(node.id))
      : nodes;
    const box = buildNodeBounds(focusNodes);
    const center = new THREE.Vector3();
    box?.getCenter(center);
    if (Number.isFinite(center.x) && Number.isFinite(center.y) && Number.isFinite(center.z)) {
      if (props.compactFrame) {
        const offset = camera.position.clone().sub(controls.target);
        controls.target.copy(center);
        camera.position.copy(center).add(offset);
      } else {
        controls.target.lerp(center, 0.08);
      }
    }
    frameCameraToGraph();
  }
  markRenderDirty();
}

function stopSimulation() {
  stopped.value = true;
  gpuLoopGeneration++;
  xpbdLoopGeneration++;
  if (worker.value) worker.value.postMessage({ type: "stop" });
  if (gpuRafId !== null) {
    cancelAnimationFrame(gpuRafId);
    gpuRafId = null;
  }
  if (xpbdRafId !== null) {
    cancelAnimationFrame(xpbdRafId);
    xpbdRafId = null;
  }
  if (xpbdGpuRafId !== null) {
    cancelAnimationFrame(xpbdGpuRafId);
    xpbdGpuRafId = null;
  }
}

function restartSimulation() {
  const wasStopped = stopped.value;
  stopped.value = false;
  if (worker.value) worker.value.postMessage({ type: "restart" });
  if (wasStopped && physicsGPU && physicsBackend.value === 'GPU') {
    runGPULoop();
  }
  if (physicsXPBD) {
    physicsXPBD.restart(PHYSICS_CONFIG.xpbd.resetAlpha);
  }
  if (wasStopped && physicsXPBD && isCPUXPBDBackend()) {
    runXPBDLoop();
  }
  if (wasStopped && xpbdGpuWorkerReady) {
    xpbdGpuWorker?.postMessage({ type: 'restart', data: { alpha: PHYSICS_CONFIG.xpbd.resetAlpha } });
  }
  if (wasStopped && physicsXPBDGPU && isMainGPUXPBDBackend()) {
    physicsXPBDGPU.restart(PHYSICS_CONFIG.xpbd.resetAlpha);
    runXPBDGPUMainLoop();
  }
}

defineExpose({
  stopSimulation,
  restartSimulation,
  bioWorker,
  grow: handleGrow,
  getStats: () => ({ ...flowerStats.value }),
  getBakedMesh,
  getSpecimenSnapshot,
  captureThumbnail,
  isGrowing,
  getLifecycleState: () => ({ ...lifecycleState.value }),
});

function animate() {
  renderRafId = requestAnimationFrame(animate);
  if (webglContextLost) return;
  if (thumbnailCaptureActive) return;
  controls.update();
  if (props.mutationMode) animateRootIndicator();
  const transferBlinkActive = updateTransferBlinkAnimation();
  const particleActive = updateParticleAnimation();
  const shouldRender = renderDirty || transferBlinkActive || particleActive || props.mutationMode || !stopped.value;
  if (!shouldRender) return;
  renderDirty = false;
  if (composer) {
    composer.render();
  } else if (props.sharedRenderSurface) {
    props.sharedRenderSurface.requestRender();
  } else {
    renderer.render(scene, camera);
  }
}
</script>

<style scoped>
.renderer-failure {
  @apply pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 bg-dark-950 px-5 text-center;
}

.renderer-failure strong {
  @apply font-mono text-[10px] uppercase text-white/80;
}

.renderer-failure span {
  @apply text-[9px] text-white/40;
}
</style>
