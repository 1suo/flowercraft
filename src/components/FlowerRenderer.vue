<template>
  <div class="relative w-full h-full">
    <div ref="rendererContainer" class="w-full h-full"></div>
    
    <LabPanel 
      v-if="showControls"
      :chemicals="chemicalsList"
      :stats="flowerStats"
      :mutation-mode="mutationMode"
      :mutation-params="mutationParams"
      :genome-length="genomeLength || derivedGenomeLength"
      :panel-open="panelOpen"
      :creation-context-source="flowerCreationContextSource"
      @add-chem="handleAddChem"
      @add-notation-chem="handleAddNotationChem"
      @load-context="handleLoadContext"
      @close-panel="$emit('close-panel')"
      @toggle-panel="$emit('toggle-panel')"
      @regrow-flower="$emit('regrow-flower', $event)"
    />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, computed, nextTick } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { Hypergraph } from "../flower/hypergraph.js";
import { Flower } from "../flower/flower.js";
import { PhysicsGPUOctree } from "../flower/physicsGPU_octree.js";
import { PhysicsXPBD } from "../flower/physicsXPBD.js";
import { PhysicsXPBDGPU } from "../flower/physicsXPBD_gpu.js";
import { PHYSICS_CONFIG } from "../flower/physicsConfig.js";
import { constrainEdgeLengths } from "../flower/edgeConstraints.js";
import { orientTriangleIndices } from "../flower/triangleOrientation.js";
import { config } from "../config.js";
import { Chemical, ChemicalRegistry } from "../flower/chemical.js";
import { useChemicalStore } from "../store/chemicalStore.js";
import { useFlowerStore } from "../store/flowerStore.js";
import { useUiStore } from "../store/uiStore";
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
const BLOOM_STRENGTH = 0.2;
const BLOOM_RADIUS = 0.5;
const BLOOM_THRESHOLD = 0.02;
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
let xpbdGpuMainRunning = false;
let xpbdGpuMainPendingSyncAlpha = null;
let gpuDevice = null;
let xpbdGpuDevice = null;

const props = defineProps({
  flower: Flower,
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
});

const emit = defineEmits(["select", "cell-selected", "cell-data", "close-panel", "toggle-panel", "regrow-flower"]);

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

// Stats for LabPanel
const chemicalsList = computed(() => {
  if (!flower.value) return [];
  const targetMap = flower.value.externalChemicals;
  if (!targetMap) return [];
  
  return Array.from(targetMap.values())
    .filter(item => item.amount > 0.01)
    .map(item => {
      return {
        id: item.id,
        name: item.name,
        notation: item.notation,
        amount: item.amount,
        chemical: item.chemical,
        props: item.chemical ? item.chemical.deriveMolecularProperties() : {}
      };
    });
});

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

const derivedGenomeLength = computed(() => (
  props.flower?.genotype?.getLinearLength?.()
  || flower.value.genotype?.getLinearLength?.()
  || 0
));

const flowerCreationContextSource = computed(() => (
  Array.isArray(props.flower?.creationContextSource)
    ? props.flower.creationContextSource
    : []
));


let scene, camera, controls, renderer, composer, renderPass, bloomPass, outputPass, mesh, meshBack, meshDepth, graph, rootIndicator, bloomPoints, pollenPoints, seedPoints;
let rootIndicatorFrame = null;
let gpuRafId = null;
let xpbdRafId = null;
let xpbdGpuRafId = null;
let renderRafId = null;
let renderDirty = true;
let gpuLoopGeneration = 0;
let xpbdLoopGeneration = 0;
let THROTTLE = 0;
const transferBlinks = new Map();
let particleFrameStartMs = performance.now();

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

function handleGrow(amount) {
  if (!bioWorker.value || isGrowing.value) return;
  const steps = normalizeGrowSteps(amount) ?? normalizeGrowSteps(flowerStore.mutationAutoGrowAge) ?? 1;
  if (steps <= 0) return;
  isGrowing.value = true;
  pendingGrowTargetAge.value = (flower.value.age || 0) + steps;
  bioWorker.value.postMessage({
    type: "grow",
    data: { steps }
  });
}

function handleAddChem(chemInput, amount = 10.0) {
  if (!bioWorker.value) return;
  const payload = typeof chemInput === 'object'
    ? { molecule: chemInput, amount, target: 'env' }
    : { chemId: chemInput, amount, target: 'env' };
  bioWorker.value.postMessage({
    type: "inject",
    data: payload
  });
}

function handleAddNotationChem(notation) {
  if (!bioWorker.value) return;
  bioWorker.value.postMessage({
    type: "inject",
    data: { notation, amount: 10.0, target: 'env' }
  });
}

function cloneContextForWorker(contextSource) {
  if (!Array.isArray(contextSource)) return [];
  return contextSource
    .map((item) => {
      const molecule = item?.molecule || (Array.isArray(item?.nodes) ? item : null);
      if (!molecule) return null;
      return {
        molecule: JSON.parse(JSON.stringify(molecule)),
        amount: Math.max(1, Number(item.amount) || 1),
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

function handleLoadContext(contextId, multiplier = 1) {
  const chemicalStore = useChemicalStore();
  const molecules = chemicalStore.loadContext(contextId);
  if (!molecules || molecules.length === 0) {
    console.warn('No molecules in context', contextId);
    return;
  }
  chemicalStore.setCurrentContext(contextId);
  const sourceAmount = Math.max(1, Number(flowerStore.defaultContextAmount) || 1) * Math.max(1, Number(multiplier) || 1);
  const contextPayload = molecules.map(mol => ({
    molecule: mol.serialize(),
    amount: sourceAmount
  }));
  flowerStore.setEnvironmentContextSource(contextPayload, "saved");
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

function vecSub(a, b) {
  return {
    x: finiteOr(a?.x) - finiteOr(b?.x),
    y: finiteOr(a?.y) - finiteOr(b?.y),
    z: finiteOr(a?.z) - finiteOr(b?.z),
  };
}

function vecAdd(a, b) {
  return {
    x: finiteOr(a?.x) + finiteOr(b?.x),
    y: finiteOr(a?.y) + finiteOr(b?.y),
    z: finiteOr(a?.z) + finiteOr(b?.z),
  };
}

function vecScale(v, scale) {
  return {
    x: finiteOr(v?.x) * finiteOr(scale),
    y: finiteOr(v?.y) * finiteOr(scale),
    z: finiteOr(v?.z) * finiteOr(scale),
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

function vecDistance(a, b) {
  return vecLength(vecSub(a, b));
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
      const raw = vecCross(vecSub(b, a), vecSub(c, a));
      const faceCenter = {
        x: (finiteOr(a.x) + finiteOr(b.x) + finiteOr(c.x)) / 3,
        y: (finiteOr(a.y) + finiteOr(b.y) + finiteOr(c.y)) / 3,
        z: (finiteOr(a.z) + finiteOr(b.z) + finiteOr(c.z)) / 3,
      };
      oriented = vecDot(vecSub(faceCenter, center), raw) < 0
        ? { x: -raw.x, y: -raw.y, z: -raw.z }
        : raw;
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

function createLineMaterial({ additive = false } = {}) {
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
    depthTest: true,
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

function transferEdgeKey(source, target) {
  const a = Number(source);
  const b = Number(target);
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
    const intensity = Math.min(1, Math.max(Number(event.intensity) || 0, Math.min(1, amount / 10)));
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

function resizeBloomPipeline() {
  if (!composer || !rendererContainer.value) return;
  const width = rendererContainer.value.clientWidth;
  const height = rendererContainer.value.clientHeight;
  if (!width || !height) return;
  composer.setSize(width, height);
  bloomPass?.setSize(width, height);
}

function initBloomPipeline() {
  composer = new EffectComposer(renderer);
  composer.setPixelRatio?.(window.devicePixelRatio);
  renderPass = new RenderPass(scene, camera);
  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(rendererContainer.value.clientWidth, rendererContainer.value.clientHeight),
    BLOOM_STRENGTH,
    BLOOM_RADIUS,
    BLOOM_THRESHOLD,
  );
  outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);
  resizeBloomPipeline();
}

function disposeBloomPipeline() {
  composer?.dispose?.();
  renderPass?.dispose?.();
  bloomPass?.dispose?.();
  outputPass?.dispose?.();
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

function segmentTriangleIntersection(p0, p1, a, b, c) {
  const dir = vecSub(p1, p0);
  const edge1 = vecSub(b, a);
  const edge2 = vecSub(c, a);
  const h = vecCross(dir, edge2);
  const det = vecDot(edge1, h);
  if (Math.abs(det) < 1e-8) return false;
  const invDet = 1 / det;
  const s = vecSub(p0, a);
  const u = invDet * vecDot(s, h);
  if (u < 1e-5 || u > 1 - 1e-5) return false;
  const q = vecCross(s, edge1);
  const v = invDet * vecDot(dir, q);
  if (v < 1e-5 || u + v > 1 - 1e-5) return false;
  const t = invDet * vecDot(edge2, q);
  return t > 1e-5 && t < 1 - 1e-5;
}

function buildPlacementTopology(graph) {
  const idToIndex = new Map(graph.nodes.map((node, index) => [node.id, index]));
  const adjacency = new Map(graph.nodes.map((node) => [node.id, new Set()]));
  const edges = [];
  for (const link of graph.links || []) {
    const source = idToIndex.get(link.source);
    const target = idToIndex.get(link.target);
    if (source === undefined || target === undefined || source === target) continue;
    edges.push([source, target]);
    adjacency.get(link.source)?.add(link.target);
    adjacency.get(link.target)?.add(link.source);
  }
  const triangles = [];
  for (let i = 0; i + 2 < (graph.indices || []).length; i += 3) {
    const a = graph.indices[i];
    const b = graph.indices[i + 1];
    const c = graph.indices[i + 2];
    if (a === b || b === c || a === c) continue;
    if (!graph.nodes[a] || !graph.nodes[b] || !graph.nodes[c]) continue;
    triangles.push([a, b, c]);
  }
  return { idToIndex, adjacency, edges, triangles };
}

function isGraphLocal(adjacency, startId, targetIds = [], maxDepth = 2) {
  if (targetIds.includes(startId)) return true;
  const targets = new Set(targetIds);
  const visited = new Set([startId]);
  const queue = [{ id: startId, depth: 0 }];
  while (queue.length) {
    const current = queue.shift();
    if (current.depth >= maxDepth) continue;
    for (const next of adjacency.get(current.id) || []) {
      if (visited.has(next)) continue;
      if (targets.has(next)) return true;
      visited.add(next);
      queue.push({ id: next, depth: current.depth + 1 });
    }
  }
  return false;
}

function countNodePlacementIntersections(graph, nodeId, topology) {
  const nodeIndex = topology.idToIndex.get(nodeId);
  if (nodeIndex === undefined) return { local: 0, nonlocal: 0 };
  let local = 0;
  let nonlocal = 0;
  const nodeIdAt = (index) => graph.nodes[index]?.id;
  const incidentEdges = topology.edges.filter(([a, b]) => a === nodeIndex || b === nodeIndex);
  const incidentTriangles = topology.triangles.filter((tri) => tri.includes(nodeIndex));
  const countHit = (edge, tri) => {
    if (tri.includes(edge[0]) || tri.includes(edge[1])) return;
    const edgeIds = edge.map(nodeIdAt);
    const triIds = tri.map(nodeIdAt);
    const near = edgeIds.some((edgeId) => isGraphLocal(topology.adjacency, edgeId, triIds, 2));
    if (near) local++;
    else nonlocal++;
  };

  for (const edge of incidentEdges) {
    const p0 = graph.nodes[edge[0]];
    const p1 = graph.nodes[edge[1]];
    for (const tri of topology.triangles) {
      if (tri.includes(nodeIndex)) continue;
      if (segmentTriangleIntersection(p0, p1, graph.nodes[tri[0]], graph.nodes[tri[1]], graph.nodes[tri[2]])) {
        countHit(edge, tri);
      }
    }
  }

  for (const tri of incidentTriangles) {
    const a = graph.nodes[tri[0]];
    const b = graph.nodes[tri[1]];
    const c = graph.nodes[tri[2]];
    for (const edge of topology.edges) {
      if (edge.includes(nodeIndex)) continue;
      if (segmentTriangleIntersection(graph.nodes[edge[0]], graph.nodes[edge[1]], a, b, c)) {
        countHit(edge, tri);
      }
    }
  }

  return { local, nonlocal };
}

function uniqueDirections(directions = []) {
  const result = [];
  for (const direction of directions) {
    const normalized = vecNormalize(direction, null);
    if (!normalized) continue;
    const duplicate = result.some((existing) => vecDot(existing, normalized) > 0.985);
    if (!duplicate) result.push(normalized);
  }
  return result;
}

function enrichGraphDataWithCells(newGraphData) {
  const cellsById = flower.value?.cellsById || new Map();
  newGraphData.nodes.forEach((node) => {
    const cell = cellsById.get(node.id);
    if (!cell) return;
    node.mass = cell.mass ?? node.mass ?? 1;
    node.stiffness = cell.stiffness ?? node.stiffness ?? 0;
    node.radius = cell.radius ?? node.radius;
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
    const faceNormal = orientedIncidentNormal(newNode.id, positionedNodeMap, newGraphData.indices || [], center, newIndexToId) || oldNormal;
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

function scoreNewNodePlacement(graph, node, topology) {
  const intersections = countNodePlacementIntersections(graph, node.id, topology);
  let edgeStrain = 0;
  let edgeCount = 0;
  for (const link of graph.links || []) {
    if (link.source !== node.id && link.target !== node.id) continue;
    const otherId = link.source === node.id ? link.target : link.source;
    const otherIndex = topology.idToIndex.get(otherId);
    const other = otherIndex === undefined ? null : graph.nodes[otherIndex];
    if (!other) continue;
    edgeStrain += Math.abs((vecDistance(node, other) / Math.max(1e-6, PHYSICS_CONFIG.linkDistance)) - 1);
    edgeCount++;
  }
  const normalizedStrain = edgeCount ? edgeStrain / edgeCount : 0;
  return {
    intersections,
    value: intersections.nonlocal * 10000 + intersections.local * 100 + normalizedStrain,
  };
}

function repositionNewNodeCandidate(graph, node, preservedNodeIds, topology) {
  if (applyFixedNodePosition(node)) return false;
  const oldGraph = graphData.value;
  const nodeById = new Map(graph.nodes.map((entry) => [entry.id, entry]));
  const indexToId = buildIndexToNodeId(graph.nodes);
  const oldNodeMap = new Map(oldGraph?.nodes?.map((entry) => [entry.id, entry]) || []);
  const oldIndexToId = buildIndexToNodeId(oldGraph?.nodes || []);
  const center = positionedCenter(graph.nodes.filter((entry) => preservedNodeIds.has(entry.id)));
  const connectedNodes = (graph.links || [])
    .filter((link) => link.source === node.id || link.target === node.id)
    .map((link) => nodeById.get(link.source === node.id ? link.target : link.source))
    .filter((entry) => entry && Number.isFinite(entry.x) && Number.isFinite(entry.y) && Number.isFinite(entry.z));
  const preservedConnected = connectedNodes.filter((entry) => preservedNodeIds.has(entry.id));
  const anchorNodes = preservedConnected.length ? preservedConnected : connectedNodes;
  const preservedNodes = graph.nodes.filter((entry) => preservedNodeIds.has(entry.id));
  const anchor = anchorNodes.length
    ? anchorNodes.reduce((acc, entry) => ({
      x: acc.x + finiteOr(entry.x) / anchorNodes.length,
      y: acc.y + finiteOr(entry.y) / anchorNodes.length,
      z: acc.z + finiteOr(entry.z) / anchorNodes.length,
      vx: acc.vx + finiteOr(entry.vx) / anchorNodes.length,
      vy: acc.vy + finiteOr(entry.vy) / anchorNodes.length,
      vz: acc.vz + finiteOr(entry.vz) / anchorNodes.length,
    }), { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 })
    : nearestPreservedNode(center, preservedNodes);
  if (!anchor) return false;

  const oldNormal = averagedIncidentNormal(
    preservedConnected.map((entry) => entry.id),
    oldNodeMap,
    oldGraph?.indices || [],
    center,
    oldIndexToId,
  );
  const faceNormal = orientedIncidentNormal(node.id, nodeById, graph.indices || [], center, indexToId);
  const radial = vecNormalize(vecSub(anchor, center), deterministicUnitVector(node.id));
  const blendedNormal = faceNormal || oldNormal;
  const current = { x: finiteOr(node.x), y: finiteOr(node.y), z: finiteOr(node.z) };
  const currentDir = vecSub(current, anchor);
  const deterministic = deterministicOffset(node.id, anchor.id || preservedConnected[0]?.id || 0);
  const directions = uniqueDirections([
    currentDir,
    blendedNormal ? vecAdd(blendedNormal, vecScale(radial, 0.35)) : null,
    faceNormal,
    faceNormal ? vecScale(faceNormal, -1) : null,
    oldNormal,
    oldNormal ? vecScale(oldNormal, -1) : null,
    radial,
    vecScale(radial, -1),
    deterministic,
  ]);
  if (!directions.length) return false;

  const currentDistance = vecDistance(current, anchor);
  const baseDistance = PHYSICS_CONFIG.linkDistance * (preservedConnected.length >= 2 ? 0.62 : 0.9);
  const distances = Array.from(new Set([
    Number.isFinite(currentDistance) && currentDistance > 1e-6 ? currentDistance : baseDistance,
    baseDistance,
    PHYSICS_CONFIG.linkDistance * 0.82,
    PHYSICS_CONFIG.linkDistance * 1.08,
    PHYSICS_CONFIG.linkDistance * 1.3,
  ].map((value) => Number(value.toFixed(6)))));

  const original = {
    x: node.x,
    y: node.y,
    z: node.z,
    vx: node.vx,
    vy: node.vy,
    vz: node.vz,
  };
  let best = { ...original };
  let bestScore = scoreNewNodePlacement(graph, node, topology);
  for (const direction of directions) {
    for (const distance of distances) {
      node.x = finiteOr(anchor.x) + direction.x * distance;
      node.y = finiteOr(anchor.y) + direction.y * distance;
      node.z = finiteOr(anchor.z) + direction.z * distance;
      const score = scoreNewNodePlacement(graph, node, topology);
      if (score.value < bestScore.value) {
        bestScore = score;
        best = {
          x: node.x,
          y: node.y,
          z: node.z,
          vx: finiteOr(anchor.vx) * PHYSICS_CONFIG.newNodeVelocityRetention,
          vy: finiteOr(anchor.vy) * PHYSICS_CONFIG.newNodeVelocityRetention,
          vz: finiteOr(anchor.vz) * PHYSICS_CONFIG.newNodeVelocityRetention,
        };
      }
    }
  }

  node.x = best.x;
  node.y = best.y;
  node.z = best.z;
  node.vx = best.vx;
  node.vy = best.vy;
  node.vz = best.vz;
  return best.x !== original.x || best.y !== original.y || best.z !== original.z;
}

function preflightNewNodePlacements(newGraphData, preservedNodeIds) {
  if (!preservedNodeIds?.size) return 0;
  const newNodes = newGraphData.nodes.filter((node) => !preservedNodeIds.has(node.id));
  if (!newNodes.length) return 0;
  const topology = buildPlacementTopology(newGraphData);
  let changed = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (const node of newNodes) {
      if (repositionNewNodeCandidate(newGraphData, node, preservedNodeIds, topology)) changed++;
    }
  }
  return changed;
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

function buildXPBDGPUPayload(alpha = undefined) {
  if (!graphData.value) return { nodes: [], links: [], indices: [], alpha };
  const payload = {
    nodes: buildPhysicsNodes(graphData.value.nodes).map((node) => ({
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
      index: Number(node.index) || 0,
    })),
    links: buildGpuLinks(graphData.value.nodes, graphData.value.links).map((link) => ({
      source: Number(link.source),
      target: Number(link.target),
    })),
    indices: [],
    alpha,
  };
  payload.indices = orientTriangleIndices(payload.nodes, graphData.value.indices || []);
  gpuDebugInfo.value.nodes = payload.nodes.length;
  gpuDebugInfo.value.links = payload.links.length;
  gpuDebugInfo.value.faces = Math.floor(payload.indices.length / 3);
  return payload;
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

function initXPBD() {
  if (!graphData.value) return false;
  physicsXPBD = new PhysicsXPBD();
  const nodes = buildPhysicsNodes(graphData.value.nodes);
  physicsXPBD.init(
    nodes,
    buildWorkerLinks(graphData.value.links),
    orientTriangleIndices(nodes, graphData.value.indices || []),
  );
  physicsBackend.value = 'CPU XPBD';
  gpuDebugInfo.value.tickCount = physicsXPBD.tickCount;
  gpuDebugInfo.value.alpha = physicsXPBD.alpha;
  return true;
}

async function initXPBDGPUMain() {
  if (!USE_XPBD_GPU || !navigator.gpu || !graphData.value) {
    gpuError.value = 'Window WebGPU XPBD not available';
    return false;
  }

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
    const payload = buildXPBDGPUPayload(PHYSICS_CONFIG.xpbd.initialAlpha);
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
        const { type, error, positions, velocities, positionsFlat, velocitiesFlat, tickCount, alpha } = event.data || {};
        if (type === 'ready') {
          xpbdGpuWorkerReady = true;
          physicsBackend.value = 'GPU XPBD Worker';
          gpuDebugInfo.value.tickCount = tickCount || 0;
          gpuDebugInfo.value.alpha = alpha ?? PHYSICS_CONFIG.xpbd.initialAlpha;
          finish(true);
          return;
        }
        if (type === 'tick') {
          applyXPBDState({ positions, velocities, positionsFlat, velocitiesFlat }, { tickCount, alpha, backend: 'GPU XPBD Worker' });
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
          physicsBackend.value = 'GPU XPBD unavailable';
          stopped.value = true;
          xpbdGpuWorker?.terminate?.();
          xpbdGpuWorker = null;
          finish(false);
        }
      };
      xpbdGpuWorker.onerror = (event) => {
        const message = event.message || 'GPU XPBD worker failed';
        console.error("GPU XPBD worker error:", message);
        gpuError.value = message;
        xpbdGpuWorkerReady = false;
        physicsBackend.value = 'GPU XPBD unavailable';
        stopped.value = true;
        xpbdGpuWorker?.terminate?.();
        xpbdGpuWorker = null;
        finish(false);
      };
      xpbdGpuWorker.postMessage({
        type: 'init',
        data: buildXPBDGPUPayload(),
      });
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
    const smoothing = Math.max(0.05, Math.min(1, PHYSICS_CONFIG.xpbd.renderSmoothing ?? 1));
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
  gpuDebugInfo.value.tickCount = debug.tickCount ?? gpuDebugInfo.value.tickCount;
  gpuDebugInfo.value.alpha = debug.alpha ?? gpuDebugInfo.value.alpha;
  gpuDebugInfo.value.posSum = posSum.toFixed(1);
  gpuDebugInfo.value.appliedDelta = appliedDelta.toFixed(2);
  gpuDebugInfo.value.octreeNodes = 0;
  if (debug.backend) physicsBackend.value = debug.backend;
  ticked();
}

function applyXPBDGPUMainSync(alpha = PHYSICS_CONFIG.xpbd.growthAlpha) {
  if (!physicsXPBDGPU || !graphData.value) return;
  const payload = buildXPBDGPUPayload(alpha);
  xpbdLoopGeneration++;
  physicsXPBDGPU.init(payload.nodes, payload.links, payload.indices);
  physicsXPBDGPU.setAlpha(alpha);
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
  if (!xpbdGpuWorker || !graphData.value) return;
  stopped.value = false;
  xpbdGpuWorker.postMessage({
    type: 'update',
    data: buildXPBDGPUPayload(alpha),
  });
}

function syncXPBDGPUFromGraph(alpha = PHYSICS_CONFIG.xpbd.growthAlpha) {
  if (!xpbdGpuWorker || !graphData.value) return;
  xpbdLoopGeneration++;
  postXPBDGPUUpdate(alpha);
}

function syncXPBDFromGraph(alpha = PHYSICS_CONFIG.xpbd.growthAlpha) {
  if (!physicsXPBD || !graphData.value) return;
  if (xpbdRafId !== null) {
    cancelAnimationFrame(xpbdRafId);
    xpbdRafId = null;
  }
  xpbdLoopGeneration++;
  physicsXPBD.init(
    buildPhysicsNodes(graphData.value.nodes),
    buildWorkerLinks(graphData.value.links),
    graphData.value.indices || [],
  );
  physicsXPBD.setAlpha(alpha);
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
      if (physicsXPBDGPU.alpha <= GPU_ALPHA_MIN) {
        physicsXPBDGPU.alpha = GPU_ALPHA_MIN;
      }
      window.setTimeout(() => {
        if (generation === xpbdLoopGeneration) runXPBDGPUMainLoop(generation);
      }, Math.max(0, PHYSICS_CONFIG.xpbd.gpuWorkerFrameDelayMs ?? 16));
    } catch (error) {
      if (stopped.value || generation !== xpbdLoopGeneration) return;
      console.error("Main GPU XPBD tick error:", error);
      gpuError.value = error.message || error.toString() || 'Unknown main GPU XPBD tick error';
      physicsBackend.value = 'GPU XPBD unavailable';
      stopped.value = true;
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
    if (physicsXPBD.alpha <= GPU_ALPHA_MIN) {
      physicsXPBD.alpha = GPU_ALPHA_MIN;
    }
    runXPBDLoop(generation);
  });
}

function updateGraphFromWorker(newGraphData) {
  const preservedNodeIds = new Set(graphData.value?.nodes?.map((node) => node.id) || []);
  applyGraphContinuity(newGraphData);
  newGraphData.indices = orientTriangleIndices(newGraphData.nodes, newGraphData.indices || []);
  preflightNewNodePlacements(newGraphData, preservedNodeIds);
  constrainEdgeLengths(newGraphData.nodes, buildWorkerLinks(newGraphData.links), {
    iterations: PHYSICS_CONFIG.topologyHandoffEdgeConstraintIterations,
    lockedNodeIds: preservedNodeIds,
    measureStats: false,
  });
  newGraphData.indices = orientTriangleIndices(newGraphData.nodes, newGraphData.indices || []);
  preflightNewNodePlacements(newGraphData, preservedNodeIds);
  constrainEdgeLengths(newGraphData.nodes, buildWorkerLinks(newGraphData.links), {
    iterations: 1,
    lockedNodeIds: preservedNodeIds,
    measureStats: false,
  });
  
  graphData.value = newGraphData;
  updateMesh();
  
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

  if (USE_XPBD_GPU && physicsXPBDGPU && isMainGPUXPBDBackend()) {
    syncXPBDGPUMainFromGraph();
  } else if (USE_XPBD_GPU && !physicsXPBDGPU && !xpbdGpuWorkerReady && !xpbdGpuWorkerInitializing) {
    initXPBDGPU().then((workerOk) => {
      if (workerOk) {
        syncXPBDGPUFromGraph();
      } else {
        initXPBDGPUMain().then((mainOk) => {
          if (mainOk) syncXPBDGPUMainFromGraph();
          else {
            physicsBackend.value = 'GPU XPBD unavailable';
            stopped.value = true;
          }
        });
      }
    });
  } else if (xpbdGpuWorkerReady && physicsBackend.value?.includes('GPU XPBD')) {
    syncXPBDGPUFromGraph();
  } else if (USE_XPBD_CPU && !physicsXPBD) {
    initXPBD();
    runXPBDLoop();
  } else if (physicsXPBD && isCPUXPBDBackend()) {
    syncXPBDFromGraph();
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
  
  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: props.transparent,
  });
  renderer.setPixelRatio(window.devicePixelRatio);
  rendererContainer.value.appendChild(renderer.domElement);
  renderer.setSize(
    rendererContainer.value.clientWidth,
    rendererContainer.value.clientHeight
  );

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(
    75,
    rendererContainer.value.clientWidth / rendererContainer.value.clientHeight,
    0.1,
    10000
  );
  camera.position.set(0, 100, 100);
  camera.lookAt(0, 0, 0);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.addEventListener('change', markRenderDirty);

  initBloomPipeline();
  initBioWorker();

  if (USE_XPBD_GPU) {
    if (!graphData.value?.nodes?.length) {
      physicsBackend.value = 'GPU XPBD pending';
      stopped.value = true;
    } else {
      const workerGpuOk = await initXPBDGPU();
      if (workerGpuOk) {
        syncXPBDGPUFromGraph();
      }
      else {
        const mainGpuOk = await initXPBDGPUMain();
        if (mainGpuOk && graphData.value?.nodes?.length) syncXPBDGPUMainFromGraph();
        else {
          physicsBackend.value = mainGpuOk ? 'GPU XPBD Main' : 'GPU XPBD unavailable';
          if (!mainGpuOk) stopped.value = true;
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
  animate();
  
  // Add click handler for cell selection
  rendererContainer.value.addEventListener('click', onMouseClick);
  window.addEventListener('resize', handleResize);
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
  const width = rendererContainer.value.clientWidth;
  const height = rendererContainer.value.clientHeight;
  if (!width || !height) return;
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  resizeBloomPipeline();
  markRenderDirty();
}

onUnmounted(() => {
  stopped.value = true;
  gpuLoopGeneration++;
  xpbdLoopGeneration++;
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
  if (renderer) {
    renderer.dispose();
    scene?.clear();
  }
  if (controls) {
    controls.removeEventListener('change', markRenderDirty);
    controls.dispose();
  }
});

watch(
  () => props.flower,
  async (newFlower, oldFlower) => {
    if (newFlower) {
      await nextTick();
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

function createMesh() {
  rootIndicator = new THREE.LineSegments(new THREE.BufferGeometry(), createLineMaterial());
  rootIndicator.renderOrder = 0.5;
  scene.add(rootIndicator);

  const geometry = new THREE.BufferGeometry();
  const createFaceMaterial = (side) => new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: `
      attribute float alpha;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vColor = color;
        vAlpha = alpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        if (vAlpha <= 0.02) discard;
        gl_FragColor = vec4(vColor, vAlpha);
      }
    `,
    vertexColors: true,
    transparent: true,
    side,
    depthTest: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const backFaceMaterial = createFaceMaterial(THREE.BackSide);
  const faceMaterial = createFaceMaterial(THREE.FrontSide);
  const depthMaterial = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
  meshBack = new THREE.Mesh(geometry, backFaceMaterial);
  meshBack.renderOrder = 0.95;
  scene.add(meshBack);
  mesh = new THREE.Mesh(geometry, faceMaterial);
  mesh.renderOrder = 1;
  scene.add(mesh);
  meshDepth = new THREE.Mesh(geometry, depthMaterial);
  meshDepth.renderOrder = 1.5;
  scene.add(meshDepth);

  const edgeMaterial = new THREE.ShaderMaterial({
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
        // Unlit but with slight opacity boost for edges
        if (vAlpha <= 0.02) discard;
        gl_FragColor = vec4(vColor, vAlpha);
      }
    `,
    vertexColors: true,
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
  });
  graph = new THREE.LineSegments(new THREE.BufferGeometry(), edgeMaterial);
  graph.renderOrder = 2;
  scene.add(graph);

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
    bioWorker.value.postMessage({
      type: "init",
      data: {
        genotypeHex: props.flower.genotype.toHexString(),
        contextMode: settings.contextMode,
        contextFluxRate: settings.contextFluxRate,
        defaultContextAmount: settings.defaultContextAmount,
        defaultContextCount: settings.defaultContextCount,
        contextSource,
        initialGrowSteps,
      }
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
      }
    });
  }
}



function collectNodeRenderData(nodes) {
  const meshColors = [];
  const edgeColors = [];
  const alphas = [];
  const edgeAlphas = [];
  const vertices = new Float32Array(nodes.length * 3);
  const nodeIndexMap = new Map();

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

    meshColors.push(...colorData.metabolic);

    const s = colorData.stability;
    edgeColors.push(
      colorData.metabolic[0] * (1 - s) + colorData.structural[0] * s,
      colorData.metabolic[1] * (1 - s) + colorData.structural[1] * s,
      colorData.metabolic[2] * (1 - s) + colorData.structural[2] * s
    );

    alphas.push(colorData.alpha);
    edgeAlphas.push(colorData.edgeAlpha ?? colorData.alpha);
  });

  return { vertices, meshColors, edgeColors, alphas, edgeAlphas, nodeIndexMap };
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

function updateEdgeGeometry(nodes, links, nodeIndexMap, edgeColors, edgeAlphaByNode) {
  const positions = [];
  const colors = [];
  const edgeAlphas = [];

  const now = performance.now();
  links.forEach(({ source, target }) => {
    const i1 = nodeIndexMap.get(source);
    const i2 = nodeIndexMap.get(target);
    if (i1 === undefined || i2 === undefined) return;

    const ax = finiteOr(nodes[i1].x);
    const ay = finiteOr(nodes[i1].y);
    const az = finiteOr(nodes[i1].z);
    const bx = finiteOr(nodes[i2].x);
    const by = finiteOr(nodes[i2].y);
    const bz = finiteOr(nodes[i2].z);
    const length = Math.hypot(ax - bx, ay - by, az - bz);
    const segments = Math.max(1, Math.ceil(length / RENDER_EDGE_CAP));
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
  });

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

function updateMesh() {
  if (!mesh || !graph || !graphData.value) return;
  const { nodes, links, indices } = graphData.value;
  const topology = updateMeshTopologyStats(nodes, links);
  const { vertices, meshColors, edgeColors, alphas, edgeAlphas, nodeIndexMap } = collectNodeRenderData(nodes);
  const orientedIndices = orientTriangleIndices(nodes, indices || []);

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
  if (meshBack) meshBack.geometry = geometry;
  if (meshDepth) meshDepth.geometry = geometry;
  oldGeometry.dispose();

  updateRootIndicatorFromRenderData(nodes, meshColors, alphas, topology.rootIds);
  updateEdgeGeometry(nodes, links, nodeIndexMap, edgeColors, edgeAlphas);
  updateReproductiveGeometry(nodes);

  mesh.geometry.attributes.position.needsUpdate = true;
  if (graph.geometry.attributes.position) graph.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.attributes.color.needsUpdate = true;
  if (graph.geometry.attributes.color) graph.geometry.attributes.color.needsUpdate = true;
  if (graph.geometry.attributes.alpha) graph.geometry.attributes.alpha.needsUpdate = true;
  markRenderDirty();
}

function ticked() {
  if (!mesh || !graph || !graphData.value || !mesh.geometry.attributes.position || !graph.geometry.attributes.position) return;
  stopped.value = false;

  const positions = mesh.geometry.attributes.position.array;

  graphData.value.nodes.forEach((node, i) => {
    const index = i * 3;
    positions[index] = node.x;
    positions[index + 1] = node.y;
    positions[index + 2] = node.z || 0;
  });

  mesh.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingSphere();
  mesh.geometry.computeBoundingBox();
  const { nodes, links } = graphData.value;
  const topology = updateMeshTopologyStats(nodes, links);
  const { meshColors, edgeColors, alphas, edgeAlphas, nodeIndexMap } = collectNodeRenderData(nodes);
  updateRootIndicatorFromRenderData(nodes, meshColors, alphas, topology.rootIds);
  updateEdgeGeometry(nodes, links, nodeIndexMap, edgeColors, edgeAlphas);
  updateReproductiveGeometry(nodes);

  const focusNodes = topology.rootIds.size
    ? nodes.filter(node => topology.rootIds.has(node.id))
    : nodes;
  const box = buildNodeBounds(focusNodes);
  const center = new THREE.Vector3();
  box?.getCenter(center);
  if (Number.isFinite(center.x) && Number.isFinite(center.y) && Number.isFinite(center.z)) {
    controls.target.lerp(center, 0.08);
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
  if (wasStopped && xpbdGpuWorkerReady && physicsBackend.value?.includes('GPU XPBD')) {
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
  isGrowing,
});

function animate() {
  renderRafId = requestAnimationFrame(animate);
  controls.update();
  if (props.mutationMode) animateRootIndicator();
  const transferBlinkActive = updateTransferBlinkAnimation();
  const particleActive = updateParticleAnimation();
  const shouldRender = renderDirty || transferBlinkActive || particleActive || props.mutationMode || !stopped.value;
  if (!shouldRender) return;
  renderDirty = false;
  if (composer) {
    composer.render();
    renderer.setRenderTarget(null);
    renderer.clearDepth();
    const previousAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = previousAutoClear;
  } else {
    renderer.render(scene, camera);
  }
}
</script>
