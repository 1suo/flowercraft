<template>
  <div class="relative w-full h-full">
    <div v-if="showControls" class="absolute top-4 left-4 flex flex-col space-y-2">
      <button class="btn btn-xs" @click="grow">GROW</button>
    </div>
    <div
      v-if="showControls"
      class="btn absolute text-sm font-thin min-h-6 h-2 px-2 bottom-auto right-0 mr-4 mt-4"
      @click="restartSimulation"
    >
      RUN
    </div>
    <span class="absolute text-xs right-0 bottom-0">
    </span>
    <div ref="rendererContainer" class="w-full h-full"></div>
    <div class="absolute text-xs left-4 bottom-4 bg-black/80 text-white p-2 rounded font-mono text-[10px] leading-tight">
      <div>Backend: {{ physicsBackend || 'initializing...' }}</div>
      <div>Nodes: {{ graphData?.nodes?.length || 0 }}</div>
      <div>Links: {{ graphData?.links?.length || 0 }}</div>
      <div>Stopped: {{ stopped }}</div>
      <div v-if="physicsBackend === 'GPU'" class="text-green-400">✓ GPU Active</div>
      <div v-if="physicsBackend === 'GPU'" class="mt-1 text-[9px] opacity-75">
        <div>Octree: {{ gpuDebugInfo.octreeNodes }} nodes</div>
        <div>Tick: {{ gpuDebugInfo.tickCount }}</div>
        <div>Alpha: {{ gpuDebugInfo.alpha.toFixed(3) }}</div>
        <div>PosSum: {{ gpuDebugInfo.posSum }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Hypergraph } from "../flower/hypergraph.js";
import { Flower } from "../flower/flower.js";
import { PhysicsGPUOctree } from "../flower/physicsGPU_octree.js";

const USE_GPU = true;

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
});

const emit = defineEmits(["select"]);

const rendererContainer = ref(null);
const flower = ref(props.flower);
const graphData = ref(null);
const stopped = ref();
const worker = ref(null);
const physicsBackend = ref(null);
const gpuDebugInfo = ref({ octreeNodes: 0, tickCount: 0, alpha: 1.0, posSum: 0 });

let scene, camera, controls, renderer, mesh, graph;
let THROTTLE = 0;

async function initGPU() {
  if (!USE_GPU || !navigator.gpu) return false;
  
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return false;
    
    gpuDevice = await adapter.requestDevice();
    physicsGPU = new PhysicsGPUOctree(gpuDevice);
    
    if (graphData.value) {
      const gpuNodes = graphData.value.nodes.map((n, i) => ({
        x: n.x || 0,
        y: n.y || 0,
        z: n.z || 0,
        fx: n.fx,
        fy: n.fy,
        fz: n.fz,
        index: i
      }));
      
      const gpuLinks = graphData.value.links.map(l => ({
        source: graphData.value.nodes.findIndex(n => n.id === l.source),
        target: graphData.value.nodes.findIndex(n => n.id === l.target)
      }));
      
      physicsGPU.init(gpuNodes, gpuLinks);
    }
    
    physicsBackend.value = 'GPU';
    return true;
  } catch (error) {
    console.error("GPU init error:", error);
    return false;
  }
}

function runGPULoop() {
  if (!physicsGPU) return;
  
  requestAnimationFrame(async () => {
    try {
      await physicsGPU.tick(1);
      
      if (physicsGPU.octreeNodeCount !== undefined) {
        gpuDebugInfo.value.octreeNodes = physicsGPU.octreeNodeCount;
      }
      gpuDebugInfo.value.tickCount = physicsGPU.tickCount;
      gpuDebugInfo.value.alpha = physicsGPU.alpha;
      
      const positions = await physicsGPU.readPositions();
      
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
        
        if (graphData.value.nodes[i]) {
          graphData.value.nodes[i].x = pos.x;
          graphData.value.nodes[i].y = pos.y;
          graphData.value.nodes[i].z = pos.z;
        }
      });
      gpuDebugInfo.value.posSum = posSum.toFixed(1);
      
      // Log first 5 ticks to debug
      if (physicsGPU.tickCount <= 5) {
        console.log(`GPU tick ${physicsGPU.tickCount}: node0=(${positions[0].x.toFixed(2)}, ${positions[0].y.toFixed(2)}, ${positions[0].z.toFixed(2)}), bounds Y=[${minPos.y.toFixed(1)}, ${maxPos.y.toFixed(1)}]`);
      }
      
      ticked();
      if (!stopped.value) runGPULoop();
    } catch (error) {
      console.error("GPU physics error:", error);
      if (physicsGPU) {
        physicsGPU = null;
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
      const { type, nodes } = event.data;
      if (type === "tick") {
        nodes.forEach((workerNode) => {
          const localNode = graphData.value.nodes.find(n => n.id === workerNode.id);
          if (localNode) {
            localNode.x = workerNode.x;
            localNode.y = workerNode.y;
            localNode.z = workerNode.z;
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
      nodes: graphData.value.nodes.map((n) => ({
        id: n.id,
        x: n.x,
        y: n.y,
        z: n.z,
        fx: n.fx,
        fy: n.fy,
        fz: n.fz,
        size: flower.value.cells.find((c) => c.id === n.id).metrics.size,
      })),
      links: graphData.value.links.map((l) => ({
        source: l.source,
        target: l.target,
      })),
    },
  });
}

onMounted(async () => {
  // Try GPU physics first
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

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
  scene.add(ambientLight);

  // Start physics backend
  if (!gpuOk) {
    initWorker();
  } else {
    runGPULoop();
  }

  createMesh();
  animate();
});

onUnmounted(() => {
  if (worker.value) {
    worker.value.terminate();
  }
  if (renderer) {
    renderer.dispose();
    scene.clear();
  }
  if (controls) controls.dispose();
});

watch(
  () => props.flower,
  (newFlower, oldFlower) => {
    if (newFlower) {
      flower.value = newFlower;
      graphData.value = newFlower.getGraphData();
      grow();
      updateMesh();
    }
  },
  { immediate: true }
);

function createMesh() {
  const geometry = new THREE.BufferGeometry();
  const material = new THREE.ShaderMaterial({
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
    side: THREE.DoubleSide,
  });
  mesh = new THREE.Mesh(geometry, material);
  scene.add(mesh);

  const graphGeometry = new THREE.BufferGeometry();
  const graphMaterial = new THREE.MeshBasicMaterial({
    wireframe: true,
    vertexColors: true,
  });
  graph = new THREE.Mesh(graphGeometry, graphMaterial);
  console.log("graph", graph);
  scene.add(graph);

  updateMesh();
}

function grow() {
  if (!flower.value) return;
  flower.value.grow();
  graphData.value = flower.value.getGraphData();
  updateMesh();
  
  // Update GPU if active
  if (physicsGPU && physicsBackend.value === 'GPU') {
    const gpuNodes = graphData.value.nodes.map((n, i) => ({
      x: n.x || 0,
      y: n.y || 0,
      z: n.z || 0,
      fx: n.fx,
      fy: n.fy,
      fz: n.fz,
      index: i
    }));
    
    const gpuLinks = graphData.value.links.map(l => ({
      source: graphData.value.nodes.findIndex(n => n.id === l.source),
      target: graphData.value.nodes.findIndex(n => n.id === l.target)
    }));
    
    physicsGPU.init(gpuNodes, gpuLinks);
    physicsGPU.alpha = 1.0;
  }
  
  // Update worker if active
  if (worker.value) {
    worker.value.postMessage({
      type: "update",
      data: {
        nodes: graphData.value.nodes.map((n) => ({
          id: n.id,
          x: n.x,
          y: n.y,
          z: n.z,
          fx: n.fx,
          fy: n.fy,
          fz: n.fz,
          size: flower.value.cells.find((c) => c.id === n.id).metrics.size,
        })),
        links: graphData.value.links.map((l) => ({
          source: l.source,
          target: l.target,
        })),
      },
    });
  }
}

function findClosestNode(node, positions) {
  let closestNode = { x: 0, y: 0, z: 0 };
  let closestDistance = Infinity;

  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] || 0;
    const y = positions[i + 1] || 0;
    const z = positions[i + 2] || 0;

    const distance = Math.sqrt(
      Math.pow(node[0] - x, 2) +
        Math.pow(node[1] - y, 2) +
        Math.pow(node[2] - z, 2)
    );

    if (distance < closestDistance) {
      closestNode = { x, y, z };
      closestDistance = distance;
    }
  }
  return [
    closestNode.x + (Math.random() - 0.5) * 10,
    closestNode.y + (Math.random() - 0.5) * 10,
    closestNode.z + (Math.random() - 0.5) * 10,
  ];
}

function updateMesh() {
  if (!mesh && !graph || !graphData.value) return;
  const { nodes, links, indices } = graphData.value;

  const colors = [];
  const darkencolors = [];
  const _color = new THREE.Color();
  const normals = [];
  const alphas = [];
  const positions = mesh.geometry?.attributes.position?.array || [];

  // Convert nodes to a flat vertex position array
  const vertices = new Float32Array(nodes.length * 3);
  const nodeIndexMap = new Map();
  nodes.forEach((node, i) => {
    nodeIndexMap.set(node.id, i);

    const targetNode = graphData.value.nodes.find((n) => n.id === node.id);
    const position = [
      positions[i * 3] || 0,
      positions[i * 3 + 1] || 0,
      positions[i * 3 + 2] || 0,
    ];

    const [x, y, z] = findClosestNode(position, positions);
    targetNode.x = x + 1;
    targetNode.y = y + 1;
    targetNode.z = z + 1;

    vertices[i * 3] = x;
    vertices[i * 3 + 1] = y;
    vertices[i * 3 + 2] = z;
    const cell = flower.value.cells.find((c) => c.id === node.id);
    const [r, g, b, a] = cell ? cell.getColor() : [0.5, 0.5, 0.5, 0.5];

    _color.setRGB(r, g, b, THREE.SRGBColorSpace);
    const darken = 0.5;
    colors.push(
      _color.r * darken * 1.5,
      _color.g * darken * 1.5,
      _color.b * darken * 1.5
    );
    darkencolors.push(_color.r * darken, _color.g * darken, _color.b * darken);
    normals.push(0, 0, 1);

    alphas.push(a);
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3)
  );
  geometry.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(darkencolors, 3)
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("alpha", new THREE.Float32BufferAttribute(alphas, 1));
  geometry.setIndex(indices);
  mesh.geometry.dispose();
  mesh.geometry = geometry;

  // Convert links to indexed triangles
  const lines = [];
  links.forEach(({ source, target }) => {
    const i1 = nodeIndexMap.get(source);
    const i2 = nodeIndexMap.get(target);
    if (i1 !== undefined && i2 !== undefined) {
      lines.push(i1, i2, i1); // Forms degenerate triangles for now
    }
  });

  const graphGeometry = new THREE.BufferGeometry();
  graphGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3)
  );
  graphGeometry.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(colors, 3)
  );
  graphGeometry.setIndex(lines);
  graph.geometry.dispose();
  graph.geometry = graphGeometry;

  mesh.geometry.attributes.position.needsUpdate = true;
  graph.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.attributes.color.needsUpdate = true;
  graph.geometry.attributes.color.needsUpdate = true;
  mesh.geometry.attributes.alpha.needsUpdate = true;
}

function ticked() {
  if (!mesh || !graphData.value) return;
  stopped.value = false;

  const positions = mesh.geometry.attributes.position.array;
  const graphPositions = graph.geometry.attributes.position.array;

  const box = new THREE.Box3();

  graphData.value.nodes.forEach((node, i) => {
    const index = i * 3;
    positions[index] = node.x;
    positions[index + 1] = node.y;
    positions[index + 2] = node.z || 0;
    graphPositions[index] = node.x;
    graphPositions[index + 1] = node.y;
    graphPositions[index + 2] = node.z || 0;

    const point = new THREE.Vector3(
      positions[index],
      positions[index + 1],
      positions[index + 2]
    );
    box.expandByPoint(point);
  });

  mesh.geometry.attributes.position.needsUpdate = true;
  graph.geometry.attributes.position.needsUpdate = true;

  const center = new THREE.Vector3();
  box.getCenter(center);
  if (center.y) {
    controls.target = new THREE.Vector3(0, center.y, 0);
  }
}

function stopSimulation() {
  stopped.value = true;
  worker.value.postMessage({ type: "stop" });
}

function restartSimulation() {
  stopped.value = false;
  worker.value.postMessage({ type: "restart" });
}

// Expose methods for template
defineExpose({ stopSimulation, restartSimulation });

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
</script>
