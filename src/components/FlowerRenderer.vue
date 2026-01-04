<template>
  <div class="relative w-full h-full">
    <div ref="rendererContainer" class="w-full h-full"></div>
    
    <LabPanel 
      v-if="showControls"
      :chemicals="chemicalsList"
      :stats="flowerStats"
      :gpu-info="gpuStatus"
      @grow="handleGrow"
      @add-chem="handleAddChem"
      @add-random-chem="handleAddRandomChem"
      @toggle-run="handleToggleRun"
      @reset="handleReset"
    />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, computed } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Hypergraph } from "../flower/hypergraph.js";
import { Flower } from "../flower/flower.js";
import { PhysicsGPUOctree } from "../flower/physicsGPU_octree.js";
import { Chemical, ChemicalRegistry } from "../flower/chemical.js";
import LabPanel from "./lab/LabPanel.vue";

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
const stopped = ref(false);
const worker = ref(null);
const physicsBackend = ref(null);
const gpuDebugInfo = ref({ octreeNodes: 0, tickCount: 0, alpha: 1.0, posSum: 0, linkCheck: null, velMag: 0 });
const gpuError = ref(null);

// Stats for LabPanel
const chemicalsList = computed(() => {
  if (!flower.value) return [];
  // Filter out 0 amount chemicals here for UI
  return Array.from(flower.value.externalChemicals.values())
    .filter(item => item.amount > 0.01)
    .map(item => {
      const props = item.chemical.deriveMolecularProperties();
      return {
        id: item.chemical.id,
        name: item.chemical.name,
        notation: props.notation1 || props.notation0,
        amount: item.amount,
        chemical: item.chemical,
        props: props
      };
    });
});

const flowerStats = computed(() => {
  if (!flower.value) return { cellCount: 0, age: 0, geneExecPercent: 0 };
  
  const totalGenes = flower.value.genotype?.genes?.length || 1;
  let activeGenesSum = 0;
  flower.value.cells.forEach(c => activeGenesSum += c.activeGeneIndex);
  const avgIndex = flower.value.cells.length ? activeGenesSum / flower.value.cells.length : 0;
  
  return {
    cellCount: flower.value.cells.length,
    age: flower.value.age,
    geneExecPercent: Math.min(100, Math.round((avgIndex / totalGenes) * 100))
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


let scene, camera, controls, renderer, mesh, graph;
let THROTTLE = 0;

function handleGrow(amount) {
  for (let i = 0; i < amount; i++) {
    grow();
  }
}

function handleAddRandomChem(count, target) {
  if (!flower.value) return;
  
  for (let i = 0; i < count; i++) {
    const chem = new Chemical(`rnd_${Date.now()}_${Math.random().toString(36).substr(2, 5)}_${i}`);
    chem.generateRandom(Math.floor(Math.random() * 5) + 2);
    const registered = ChemicalRegistry.register(chem);
    
    if (target === 'env') {
      const existing = flower.value.externalChemicals.get(registered.id);
      if (existing) {
        existing.amount += 1.0;
      } else {
        flower.value.externalChemicals.set(registered.id, {
          chemical: registered,
          amount: 1.0
        });
      }
    } else if (target === 'root') {
      const root = flower.value.cells[0];
      if (root) {
        const existing = root.chemicalContext.get(registered.id);
        if (existing) {
          existing.amount += 1.0;
        } else {
          root.chemicalContext.set(registered.id, {
            chemical: registered,
            amount: 1.0
          });
        }
        root.metrics.size += 0.0001;
      }
    }
  }
  
  flower.value = Object.assign(Object.create(Object.getPrototypeOf(flower.value)), flower.value);
}

function handleAddChem(chemId, amount, target) {
  if (!flower.value) return;
  
  if (target === 'env') {
    const chem = flower.value.externalChemicals.get(chemId);
    if (chem) {
      chem.amount += amount;
    }
  } else if (target === 'root') {
    const root = flower.value.cells[0];
    if (root) {
      const existing = root.chemicalContext.get(chemId);
      if (existing) {
        existing.amount += amount;
      } else {
        const envChem = flower.value.externalChemicals.get(chemId);
        if (envChem) {
            root.chemicalContext.set(chemId, { chemical: envChem.chemical, amount: amount });
        }
      }
      root.metrics.size += amount * 0.0001;
    }
  }
  
  flower.value = Object.assign(Object.create(Object.getPrototypeOf(flower.value)), flower.value);
}

function handleToggleRun() {
  if (stopped.value) {
    restartSimulation();
  } else {
    stopSimulation();
  }
}

function handleReset() {
   if (physicsGPU) {
      physicsGPU.alpha = 1.0;
   }
   restartSimulation();
}

function cleanupChemicals() {
  if (!flower.value) return;
  
  // Clean Env
  for (const [id, item] of flower.value.externalChemicals.entries()) {
    if (item.amount <= 0.01) {
      flower.value.externalChemicals.delete(id);
    }
  }
  
  // Clean Root Cell (and others if needed)
  flower.value.cells.forEach(cell => {
    for (const [id, item] of cell.chemicalContext.entries()) {
      if (item.amount <= 0.01) {
        cell.chemicalContext.delete(id);
      }
    }
  });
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
      console.error('WebGPU Uncaptured Error:', event.error);
      gpuError.value = event.error.message || event.error.toString() || 'Uncaptured GPU error';
    });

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
    gpuError.value = error.message || error.toString() || 'Unknown GPU init error';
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
      
      const state = await physicsGPU.readState();
      const positions = state.positions;
      const velocities = state.velocities;
      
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
        
        const node = graphData.value.nodes[i];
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
      if (!stopped.value) runGPULoop();
    } catch (error) {
      console.error("GPU physics error:", error);
      gpuError.value = error.message || error.toString() || 'Unknown GPU tick error';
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
        vx: n.vx,
        vy: n.vy,
        vz: n.vz,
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

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
  scene.add(ambientLight);

  const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
  directionalLight.position.set(50, 100, 50);
  scene.add(directionalLight);

  const pointLight = new THREE.PointLight(0xffffff, 0.5);
  pointLight.position.set(-50, -50, 50);
  scene.add(pointLight);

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
  const faceMaterial = new THREE.ShaderMaterial({
    uniforms: {
      ambientLightColor: { value: new THREE.Color(0x333333) },
      directionalLightColor: { value: new THREE.Color(0xffffff) },
      directionalLightDirection: { value: new THREE.Vector3(0.5, 1.0, 0.5).normalize() },
    },
    vertexShader: `
      attribute float alpha;
      varying vec3 vColor;
      varying float vAlpha;
      varying vec3 vViewPosition;
      varying vec3 vNormal;

      void main() {
        vColor = color;
        vAlpha = alpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewPosition = mvPosition.xyz;
        vNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      varying vec3 vViewPosition;

      uniform vec3 ambientLightColor;
      uniform vec3 directionalLightColor;
      uniform vec3 directionalLightDirection;

      void main() {
        // Flat shading using derivatives
        vec3 fdx = dFdx(vViewPosition);
        vec3 fdy = dFdy(vViewPosition);
        vec3 normal = normalize(cross(fdx, fdy));
        
        if (!gl_FrontFacing) normal = -normal;
        
        // Half-Lambert "Wrap" lighting for soft organic surface
        // Prevents harsh black shadows that look like metal
        float dotNL = dot(normal, directionalLightDirection);
        float softLight = dotNL * 0.5 + 0.5; 
        
        // Blend Ambient and Soft Diffuse
        vec3 lighting = ambientLightColor + directionalLightColor * softLight * 0.6;
        
        gl_FragColor = vec4(vColor * lighting, vAlpha);
      }
    `,
    vertexColors: true,
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
  });
  mesh = new THREE.Mesh(geometry, faceMaterial);
  scene.add(mesh);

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
        gl_FragColor = vec4(vColor, vAlpha * 1.2);
      }
    `,
    vertexColors: true,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  graph = new THREE.LineSegments(new THREE.BufferGeometry(), edgeMaterial);
  scene.add(graph);

  updateMesh();
}

function grow() {
  if (!flower.value) return;
  flower.value.grow();
  
  const newGraphData = flower.value.getGraphData();
  
  if (graphData.value && graphData.value.nodes) {
    const oldNodeMap = new Map(graphData.value.nodes.map(n => [n.id, n]));
    
    newGraphData.nodes.forEach(newNode => {
      const oldNode = oldNodeMap.get(newNode.id);
      if (oldNode) {
        newNode.x = oldNode.x;
        newNode.y = oldNode.y;
        newNode.z = oldNode.z;
        newNode.vx = oldNode.vx;
        newNode.vy = oldNode.vy;
        newNode.vz = oldNode.vz;
        newNode.fx = oldNode.fx;
        newNode.fy = oldNode.fy;
        newNode.fz = oldNode.fz;
      } else {
        const connectedLink = newGraphData.links.find(l => l.source === newNode.id || l.target === newNode.id);
        if (connectedLink) {
          const neighborId = connectedLink.source === newNode.id ? connectedLink.target : connectedLink.source;
          const neighbor = oldNodeMap.get(neighborId);
          if (neighbor) {
            const angle1 = Math.random() * Math.PI * 2;
            const angle2 = Math.random() * Math.PI;
            const r = 2.0 + Math.random() * 3.0;
            newNode.x = neighbor.x + r * Math.sin(angle2) * Math.cos(angle1);
            newNode.y = neighbor.y + r * Math.sin(angle2) * Math.sin(angle1);
            newNode.z = neighbor.z + r * Math.cos(angle2);
            newNode.vx = neighbor.vx || 0;
            newNode.vy = neighbor.vy || 0;
            newNode.vz = neighbor.vz || 0;
          } else {
             newNode.x = (Math.random() - 0.5) * 10;
             newNode.y = (Math.random() - 0.5) * 10;
             newNode.z = (Math.random() - 0.5) * 10;
          }
        } else {
           newNode.x = (Math.random() - 0.5) * 10;
           newNode.y = (Math.random() - 0.5) * 10;
           newNode.z = (Math.random() - 0.5) * 10;
        }
      }
    });
  }
  
  graphData.value = newGraphData;
  updateMesh();
  
  if (physicsGPU && physicsBackend.value === 'GPU') {
    const gpuNodes = graphData.value.nodes.map((n, i) => ({
      x: n.x || 0,
      y: n.y || 0,
      z: n.z || 0,
      vx: n.vx || 0,
      vy: n.vy || 0,
      vz: n.vz || 0,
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
    physicsGPU.alpha = Math.max(physicsGPU.alpha, 0.5);
  }
  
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
          size: flower.value.cells.find((c) => c.id === n.id)?.metrics?.size || 1,
        })),
        links: graphData.value.links.map((l) => ({
          source: l.source,
          target: l.target,
        })),
      },
    });
  }
}

function updateMesh() {
  if (!mesh || !graph || !graphData.value) return;
  const { nodes, links, indices } = graphData.value;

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

    // Faces use pure Metabolic color
    meshColors.push(...colorData.metabolic);
    
    // Edges reflect Structural traits
    const s = colorData.stability;
    const mixedEdgeColor = [
      colorData.metabolic[0] * (1 - s) + colorData.structural[0] * s,
      colorData.metabolic[1] * (1 - s) + colorData.structural[1] * s,
      colorData.metabolic[2] * (1 - s) + colorData.structural[2] * s
    ];
    edgeColors.push(...mixedEdgeColor);

    // Differentiated Alpha: Use the natural cell alpha
    alphas.push(colorData.alpha); 
  });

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
  
  mesh.geometry.dispose();
  mesh.geometry = geometry;

  const lines = [];
  links.forEach(({ source, target }) => {
    const i1 = nodeIndexMap.get(source);
    const i2 = nodeIndexMap.get(target);
    if (i1 !== undefined && i2 !== undefined) {
      lines.push(i1, i2);
    }
  });

  const graphGeometry = new THREE.BufferGeometry();
  graphGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3)
  );
  graphGeometry.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(edgeColors, 3)
  );
  graphGeometry.setAttribute(
    "alpha",
    new THREE.Float32BufferAttribute(alphas, 1)
  );
  graphGeometry.setIndex(lines);
  
  graph.geometry.dispose();
  graph.geometry = graphGeometry;

  mesh.geometry.attributes.position.needsUpdate = true;
  if (graph.geometry.attributes.position) graph.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.attributes.color.needsUpdate = true;
  if (graph.geometry.attributes.color) graph.geometry.attributes.color.needsUpdate = true;
  if (graph.geometry.attributes.alpha) graph.geometry.attributes.alpha.needsUpdate = true;
}

function ticked() {
  if (!mesh || !graph || !graphData.value || !mesh.geometry.attributes.position || !graph.geometry.attributes.position) return;
  stopped.value = false;

  cleanupChemicals(); // Remove 0 amount chemicals every tick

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
  if (worker.value) worker.value.postMessage({ type: "stop" });
}

function restartSimulation() {
  stopped.value = false;
  if (worker.value) worker.value.postMessage({ type: "restart" });
}

defineExpose({ stopSimulation, restartSimulation });

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
</script>
