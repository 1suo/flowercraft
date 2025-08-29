<template>
  <div
    class="btn absolute text-sm font-thin min-h-6 h-2 px-2 bottom-auto ml-4 mt-4"
    @click="grow"
  >
    grow
    <div class="badge px-0">{{ flower.age }}</div>
  </div>
  <div
    class="btn absolute text-sm font-thin min-h-6 h-2 px-2 bottom-auto ml-20 mt-4"
    @click="download"
  >
    download
  </div>
  <div
    class="btn absolute text-sm font-thin min-h-6 h-2 px-2 bottom-auto right-0 mr-4 mt-4"
    @click="stopSimulation"
    v-if="!stopped"
  >
    stop
  </div>
  <div
    class="btn absolute text-sm font-thin min-h-6 h-2 px-2 bottom-auto right-0 mr-4 mt-4"
    @click="restartSimulation"
    v-else
  >
    run
  </div>
  <span class="absolute text-xs right-0 bottom-0">
    {{ flower.genotype.genes[0].sequence }}
  </span>
  <div ref="rendererContainer" class="w-full h-full"></div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { Hypergraph } from "../flower/hypergraph.js";
import { Flower } from "../flower/flower.js";

const props = defineProps({
  flower: Flower,
  bg: String,
  transparent: Boolean,
});

const rendererContainer = ref(null);
const flower = ref(props.flower);
const graphData = ref(flower.value.getGraphData());
const stopped = ref();
const worker = ref(null);

let scene, camera, controls, renderer, mesh, graph;
let THROTTLE = 0;

onMounted(() => {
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

  worker.value = new Worker(
    new URL("../flower/simworker.js", import.meta.url),
    {
      type: "module",
    }
  );

  // Initialize simulation in worker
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

  // Listen for updates from worker
  worker.value.onmessage = (event) => {
    const { type, nodes } = event.data;
    if (type === "tick") {
      // Update graphData nodes with worker-provided positions
      nodes.forEach((workerNode) => {
        const localNode = graphData.value.nodes.find(
          (n) => n.id === workerNode.id
        );
        if (localNode) {
          localNode.x = workerNode.x;
          localNode.y = workerNode.y;
          localNode.z = workerNode.z;
        }
      });
      ticked(); // Update Three.js meshes
    } else if (type === "end") {
      stopped.value = true;
    }
  };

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
    flower.value = newFlower;

    if (newFlower) {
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
  scene.add(graph);

  updateMesh();
}

function grow() {
  flower.value.grow();
  graphData.value = flower.value.getGraphData();
  updateMesh();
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
  if (!mesh && !graph) return;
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
  if (!mesh) return;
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

function download() {
  const exporter = new GLTFExporter();
  exporter.parse(
    mesh,
    function (result) {
      const output = JSON.stringify(result, null, 2);
      const blob = new Blob([output], { type: "text/plain" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "flower.gltf";
      link.click();
    },
    { binary: false }
  );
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
