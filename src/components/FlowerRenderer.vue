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
      :minting="minting"
      @add-chem="handleAddChem"
      @add-notation-chem="handleAddNotationChem"
      @load-context="handleLoadContext"
      @close-panel="$emit('close-panel')"
      @view-genotype="$emit('view-genotype')"
      @toggle-panel="$emit('toggle-panel')"
      @mint="$emit('mint')"
      @select-example="$emit('select-example', $event)"
    />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, computed, nextTick } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Hypergraph } from "../flower/hypergraph.js";
import { Flower } from "../flower/flower.js";
import { PhysicsGPUOctree } from "../flower/physicsGPU_octree.js";
import { PHYSICS_CONFIG } from "../flower/physicsConfig.js";
import { constrainEdgeLengths } from "../flower/edgeConstraints.js";
import { separateVertices } from "../flower/vertexSeparation.js";
import { Chemical, ChemicalRegistry } from "../flower/chemical.js";
import { useChemicalStore } from "../store/chemicalStore.js";
import { useFlowerStore } from "../store/flowerStore.js";
import { useUiStore } from "../store/uiStore";
import LabPanel from "./lab/LabPanel.vue";

const USE_GPU = true;
const RENDER_EDGE_CAP = PHYSICS_CONFIG.maxRelaxedEdgeLength;
const GLOW_BUFFER_SCALE = 0.45;
const GLOW_BLUR_RADIUS = 4.5;
const GLOW_INTENSITY = 0.85;
const GLOW_OPACITY = 0.42;
const ROOT_INDICATOR_SEGMENTS = 80;
const ROOT_INDICATOR_MAX_RINGS = 16;

let physicsGPU = null;
let gpuDevice = null;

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
  minting: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(["select", "cell-selected", "cell-data", "close-panel", "view-genotype", "toggle-panel", "mint", "select-example"]);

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
const stopped = ref(false);
const worker = ref(null);
const bioWorker = ref(null);
const isGrowing = ref(false);
const pendingGrowTargetAge = ref(null);
const physicsBackend = ref(null);
const gpuDebugInfo = ref({ octreeNodes: 0, tickCount: 0, alpha: 1.0, posSum: 0, linkCheck: null, velMag: 0 });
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
  error: gpuError.value
}));

const derivedGenomeLength = computed(() => (
  props.flower?.genotype?.getLinearLength?.()
  || flower.value.genotype?.getLinearLength?.()
  || 0
));


let scene, camera, controls, renderer, mesh, graph, rootIndicator, bloomPoints, pollenPoints, seedPoints;
let glowMaskScene, glowMesh, glowGraph, glowPostScene, glowPostCamera, glowQuad;
let glowRenderTarget, glowBlurTargetA, glowBlurTargetB, glowBlurMaterial, glowCompositeMaterial;
let gpuRafId = null;
let renderRafId = null;
let gpuLoopGeneration = 0;
let THROTTLE = 0;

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

function handleLoadContext(contextId, multiplier = 1) {
  if (!bioWorker.value) return;
  const chemicalStore = useChemicalStore();
  const molecules = chemicalStore.loadContext(contextId);
  if (!molecules || molecules.length === 0) {
    console.warn('No molecules in context', contextId);
    return;
  }
  const contextPayload = molecules.map(mol => ({
    molecule: mol.serialize(),
    amount: 5.0 * multiplier
  }));
  flowerStore.setEnvironmentContextSource(contextPayload);
  bioWorker.value.postMessage({
    type: "replaceContext",
    data: {
      target: 'env',
      molecules: contextPayload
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

function interpolateChannel(values, fromIndex, toIndex, t) {
  return values[fromIndex] * (1 - t) + values[toIndex] * t;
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

function createGlowRenderTarget(width, height, { depthBuffer = false } = {}) {
  return new THREE.WebGLRenderTarget(width, height, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    depthBuffer,
    stencilBuffer: false,
  });
}

function createGlowMaskMaterial({ alphaScale = 1 } = {}) {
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
        gl_FragColor = vec4(vColor, vAlpha * ${alphaScale.toFixed(2)});
      }
    `,
    vertexColors: true,
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
  });
}

function createGlowBlurMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      inputTexture: { value: null },
      direction: { value: new THREE.Vector2(1, 0) },
      texelSize: { value: new THREE.Vector2(1, 1) },
      radius: { value: GLOW_BLUR_RADIUS },
    },
    vertexShader: `
      varying vec2 vUv;

      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D inputTexture;
      uniform vec2 direction;
      uniform vec2 texelSize;
      uniform float radius;
      varying vec2 vUv;

      void main() {
        vec2 offset = direction * texelSize * radius;
        vec4 color = texture2D(inputTexture, vUv) * 0.227027;
        color += texture2D(inputTexture, vUv + offset * 1.384615) * 0.316216;
        color += texture2D(inputTexture, vUv - offset * 1.384615) * 0.316216;
        color += texture2D(inputTexture, vUv + offset * 3.230769) * 0.070270;
        color += texture2D(inputTexture, vUv - offset * 3.230769) * 0.070270;
        gl_FragColor = color;
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
}

function createGlowCompositeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      glowTexture: { value: null },
      intensity: { value: GLOW_INTENSITY },
      opacity: { value: GLOW_OPACITY },
    },
    vertexShader: `
      varying vec2 vUv;

      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D glowTexture;
      uniform float intensity;
      uniform float opacity;
      varying vec2 vUv;

      void main() {
        vec4 glow = texture2D(glowTexture, vUv);
        float alpha = clamp(max(max(glow.r, glow.g), glow.b) * opacity, 0.0, 0.55);
        gl_FragColor = vec4(glow.rgb * intensity, alpha);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function resizeGlowTargets() {
  if (!renderer || !rendererContainer.value) return;
  const width = Math.max(1, Math.floor(rendererContainer.value.clientWidth * GLOW_BUFFER_SCALE));
  const height = Math.max(1, Math.floor(rendererContainer.value.clientHeight * GLOW_BUFFER_SCALE));

  if (!glowRenderTarget) {
    glowRenderTarget = createGlowRenderTarget(width, height, { depthBuffer: true });
    glowBlurTargetA = createGlowRenderTarget(width, height);
    glowBlurTargetB = createGlowRenderTarget(width, height);
  } else {
    glowRenderTarget.setSize(width, height);
    glowBlurTargetA.setSize(width, height);
    glowBlurTargetB.setSize(width, height);
  }

  glowBlurMaterial?.uniforms?.texelSize.value.set(1 / width, 1 / height);
}

function initGlowPipeline() {
  glowMaskScene = new THREE.Scene();
  glowPostScene = new THREE.Scene();
  glowPostCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  glowBlurMaterial = createGlowBlurMaterial();
  glowCompositeMaterial = createGlowCompositeMaterial();
  glowQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glowBlurMaterial);
  glowQuad.frustumCulled = false;
  glowPostScene.add(glowQuad);
  resizeGlowTargets();
}

function renderGlowBuffer() {
  if (!renderer || !camera || !glowRenderTarget || !glowQuad || !glowMaskScene) return;

  const previousTarget = renderer.getRenderTarget();
  const previousAutoClear = renderer.autoClear;
  const previousClearColor = renderer.getClearColor(new THREE.Color());
  const previousClearAlpha = renderer.getClearAlpha();

  renderer.autoClear = true;
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(glowRenderTarget);
  renderer.clear(true, true, true);
  renderer.render(glowMaskScene, camera);

  glowQuad.material = glowBlurMaterial;
  glowBlurMaterial.uniforms.inputTexture.value = glowRenderTarget.texture;
  glowBlurMaterial.uniforms.direction.value.set(1, 0);
  renderer.setRenderTarget(glowBlurTargetA);
  renderer.clear(true, true, true);
  renderer.render(glowPostScene, glowPostCamera);

  glowBlurMaterial.uniforms.inputTexture.value = glowBlurTargetA.texture;
  glowBlurMaterial.uniforms.direction.value.set(0, 1);
  renderer.setRenderTarget(glowBlurTargetB);
  renderer.clear(true, true, true);
  renderer.render(glowPostScene, glowPostCamera);

  glowCompositeMaterial.uniforms.glowTexture.value = glowBlurTargetB.texture;
  renderer.setRenderTarget(previousTarget);
  renderer.setClearColor(previousClearColor, previousClearAlpha);
  renderer.autoClear = previousAutoClear;
}

function disposeGlowPipeline() {
  glowRenderTarget?.dispose();
  glowBlurTargetA?.dispose();
  glowBlurTargetB?.dispose();
  glowBlurMaterial?.dispose();
  glowCompositeMaterial?.dispose();
  glowQuad?.geometry?.dispose();
  glowMesh?.material?.dispose();
  glowGraph?.material?.dispose();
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

function applyGraphContinuity(newGraphData) {
  if (!graphData.value?.nodes?.length) return newGraphData;

  const oldNodeMap = new Map(graphData.value.nodes.map(n => [n.id, n]));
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
    const anchor = connectedOldNodes[0] || nearestPreservedNode(center, oldNodes);
    const offset = deterministicOffset(newNode.id, anchor?.id || 0);
    newNode.x = finiteOr(anchor?.x) + offset.x;
    newNode.y = finiteOr(anchor?.y) + offset.y;
    newNode.z = finiteOr(anchor?.z) + offset.z;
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

function updateGraphFromWorker(newGraphData) {
  applyGraphContinuity(newGraphData);
  separateVertices(newGraphData.nodes);
  constrainEdgeLengths(newGraphData.nodes, buildWorkerLinks(newGraphData.links));
  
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
      if (!stopped.value) runGPULoop(generation);
    } catch (error) {
      if (stopped.value || generation !== gpuLoopGeneration || gpu !== physicsGPU) return;
      console.error("GPU physics error:", error);
      gpuError.value = error.message || error.toString() || 'Unknown GPU tick error';
      if (physicsGPU) {
        const failedGpu = physicsGPU;
        physicsGPU = null;
        failedGpu.dispose?.();
        physicsBackend.value = 'Worker (GPU fallback)';
        initWorker();
      }
    }
  });
}

function initWorker() {
  if (!graphData.value) return;
  
  if (!worker.value) {
    worker.value = new Worker(
      new URL("../flower/simworker.js", import.meta.url),
      { type: "module" }
    );
    
    physicsBackend.value = 'Worker';
    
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
  const gpuOk = await initGPU();
  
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

  initGlowPipeline();
  initBioWorker();

  if (!gpuOk) {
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
  resizeGlowTargets();
}

onUnmounted(() => {
  stopped.value = true;
  gpuLoopGeneration++;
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
  disposeGlowPipeline();
  if (renderer) {
    renderer.dispose();
    scene?.clear();
  }
  if (controls) controls.dispose();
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

function createMesh() {
  rootIndicator = new THREE.LineSegments(new THREE.BufferGeometry(), createLineMaterial());
  rootIndicator.renderOrder = 0.5;
  scene.add(rootIndicator);

  const geometry = new THREE.BufferGeometry();
  const faceMaterial = new THREE.ShaderMaterial({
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
        gl_FragColor = vec4(vColor, vAlpha);
      }
    `,
    vertexColors: true,
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  mesh = new THREE.Mesh(geometry, faceMaterial);
  mesh.renderOrder = 1;
  scene.add(mesh);
  glowMesh = new THREE.Mesh(geometry, createGlowMaskMaterial({ alphaScale: 0.62 }));
  glowMaskScene?.add(glowMesh);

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
  glowGraph = new THREE.LineSegments(graph.geometry, createGlowMaskMaterial({ alphaScale: 0.34 }));
  glowMaskScene?.add(glowGraph);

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
      flower.value.seeds = data.seedsData || [];
      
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
        contextSource: settings.contextSource,
        initialGrowSteps,
      }
    });
  } else if (flower.value.genotype) {
    flower.value.age = 0;
    const settings = flowerStore.getSimulationSettings();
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
        contextSource: settings.contextSource,
        initialGrowSteps,
      }
    });
  }
}



function collectNodeRenderData(nodes) {
  const meshColors = [];
  const edgeColors = [];
  const alphas = [];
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
      alpha: 0.5
    };

    meshColors.push(...colorData.metabolic);

    const s = colorData.stability;
    edgeColors.push(
      colorData.metabolic[0] * (1 - s) + colorData.structural[0] * s,
      colorData.metabolic[1] * (1 - s) + colorData.structural[1] * s,
      colorData.metabolic[2] * (1 - s) + colorData.structural[2] * s
    );

    alphas.push(colorData.alpha);
  });

  return { vertices, meshColors, edgeColors, alphas, nodeIndexMap };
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

function addRingSegments(positions, colors, alphas, center, radius, color, alpha) {
  for (let segment = 0; segment < ROOT_INDICATOR_SEGMENTS; segment++) {
    const a0 = (segment / ROOT_INDICATOR_SEGMENTS) * Math.PI * 2;
    const a1 = ((segment + 1) / ROOT_INDICATOR_SEGMENTS) * Math.PI * 2;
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

function updateRootIndicatorGeometry(nodes, meshColors, alphas) {
  const root = nodes.find(node => node.id === 0) || nodes[0];
  if (!root) {
    replaceLineGeometry(rootIndicator, [], [], []);
    return;
  }

  const tint = resolveFlowerTint(meshColors, alphas);
  const positions = [];
  const colors = [];
  const rootAlphas = [];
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
  const center = {
    x: rootX,
    y: Math.min(0, finiteOr(root.y)) - PHYSICS_CONFIG.linkDistance * 0.65,
    z: rootZ,
  };
  const softTint = tint.map(channel => clamp(channel * 0.86 + 0.06, 0.08, 0.88));

  for (let ring = 0; ring < ringCount; ring++) {
    const progress = ringCount === 1 ? 0.5 : ring / (ringCount - 1);
    const radius = innerRadius + (outerRadius - innerRadius) * progress;
    const alpha = 0.1 + progress * 0.22;
    addRingSegments(positions, colors, rootAlphas, center, radius, softTint, alpha);
  }

  replaceLineGeometry(rootIndicator, positions, colors, rootAlphas);
}

function updateEdgeGeometry(nodes, links, nodeIndexMap, edgeColors, alphas) {
  const positions = [];
  const colors = [];
  const edgeAlphas = [];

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
        colors.push(
          interpolateChannel(edgeColors, i1 * 3, i2 * 3, t),
          interpolateChannel(edgeColors, i1 * 3 + 1, i2 * 3 + 1, t),
          interpolateChannel(edgeColors, i1 * 3 + 2, i2 * 3 + 2, t),
        );
        edgeAlphas.push(alphas[i1] * (1 - t) + alphas[i2] * t);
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
  if (glowGraph) glowGraph.geometry = graphGeometry;
}

function updateReproductiveGeometry(nodes) {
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
  for (const particle of flower.value.particles || []) {
    const source = nodeById.get(particle.sourceCellId);
    if (!source) continue;
    pollenPositions.push(
      finiteOr(source.x) + finiteOr(particle.offset?.x),
      finiteOr(source.y) + finiteOr(particle.offset?.y),
      finiteOr(source.z) + finiteOr(particle.offset?.z),
    );
    pollenColors.push(...(particle.color || [0.85, 0.8, 0.5]));
    const ttl = Math.max(1, Number(particle.ttl) + Number(particle.age || 0));
    const life = Math.min(1, Math.max(0, Number(particle.ttl) / ttl));
    pollenSizes.push(3.5 + Math.min(4, Number(particle.amount) || 0) + Number(particle.affinity || 0) * 3);
    pollenAlphas.push(Math.min(0.8, 0.22 + life * 0.58));
  }

  replacePointGeometry(bloomPoints, bloomPositions, bloomColors, bloomSizes, bloomAlphas);
  replacePointGeometry(seedPoints, seedPositions, seedColors, seedSizes, seedAlphas);
  replacePointGeometry(pollenPoints, pollenPositions, pollenColors, pollenSizes, pollenAlphas);
}

function updateMesh() {
  if (!mesh || !graph || !graphData.value) return;
  const { nodes, links, indices } = graphData.value;
  const { vertices, meshColors, edgeColors, alphas, nodeIndexMap } = collectNodeRenderData(nodes);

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
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  
  mesh.geometry.dispose();
  mesh.geometry = geometry;
  if (glowMesh) glowMesh.geometry = geometry;

  updateRootIndicatorGeometry(nodes, meshColors, alphas);
  updateEdgeGeometry(nodes, links, nodeIndexMap, edgeColors, alphas);
  updateReproductiveGeometry(nodes);

  mesh.geometry.attributes.position.needsUpdate = true;
  if (graph.geometry.attributes.position) graph.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.attributes.color.needsUpdate = true;
  if (graph.geometry.attributes.color) graph.geometry.attributes.color.needsUpdate = true;
  if (graph.geometry.attributes.alpha) graph.geometry.attributes.alpha.needsUpdate = true;
}

function ticked() {
  if (!mesh || !graph || !graphData.value || !mesh.geometry.attributes.position || !graph.geometry.attributes.position) return;
  stopped.value = false;

  const positions = mesh.geometry.attributes.position.array;

  const box = new THREE.Box3();

  graphData.value.nodes.forEach((node, i) => {
    const index = i * 3;
    positions[index] = node.x;
    positions[index + 1] = node.y;
    positions[index + 2] = node.z || 0;

    const point = new THREE.Vector3(
      positions[index],
      positions[index + 1],
      positions[index + 2]
    );
    box.expandByPoint(point);
  });

  mesh.geometry.attributes.position.needsUpdate = true;
  const { nodes, links } = graphData.value;
  const { meshColors, edgeColors, alphas, nodeIndexMap } = collectNodeRenderData(nodes);
  updateRootIndicatorGeometry(nodes, meshColors, alphas);
  updateEdgeGeometry(nodes, links, nodeIndexMap, edgeColors, alphas);
  updateReproductiveGeometry(nodes);

  const center = new THREE.Vector3();
  box.getCenter(center);
  if (Number.isFinite(center.y)) {
    controls.target.lerp(new THREE.Vector3(0, center.y, 0), 0.08);
  }
}

function stopSimulation() {
  stopped.value = true;
  gpuLoopGeneration++;
  if (worker.value) worker.value.postMessage({ type: "stop" });
  if (gpuRafId !== null) {
    cancelAnimationFrame(gpuRafId);
    gpuRafId = null;
  }
}

function restartSimulation() {
  const wasStopped = stopped.value;
  stopped.value = false;
  if (worker.value) worker.value.postMessage({ type: "restart" });
  if (wasStopped && physicsGPU && physicsBackend.value === 'GPU') {
    runGPULoop();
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
  renderGlowBuffer();
  renderer.autoClear = false;
  renderer.setRenderTarget(null);
  renderer.clear(true, true, true);
  if (glowQuad && glowCompositeMaterial && glowBlurTargetB) {
    glowQuad.material = glowCompositeMaterial;
    renderer.render(glowPostScene, glowPostCamera);
    renderer.clearDepth();
  }
  renderer.render(scene, camera);
}
</script>
