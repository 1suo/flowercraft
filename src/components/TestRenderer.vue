<template>
  <div ref="rendererContainer" class="w-full h-full"></div>
  <div v-for="i in range(rulesNum)" class="btn" @click="applyRule(i - 1)">
    {{ i }}
  </div>
</template>

<script setup>
import { ref, onMounted, watch } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import * as d3 from "d3-force-3d";
import { Hypergraph } from "../flower/hypergraph.js";

const rendererContainer = ref(null);
const hypergraph = ref(new Hypergraph());
const graphData = ref(hypergraph.value.toGraphData());
const rulesNum = Hypergraph.rules.length;

function applyRule(index) {
  // Store positions of existing nodes
  const oldNodes = new Map(
    graphData.value.nodes.map((node) => [
      node.id,
      { x: node.x, y: node.y, z: node.z },
    ])
  );

  // Apply rule and get new graph data
  hypergraph.value.applyRule(index);
  const newGraph = hypergraph.value.toGraphData();

  // Restore positions for persisting nodes
  newGraph.nodes.forEach((node) => {
    if (oldNodes.has(node.id)) {
      Object.assign(node, oldNodes.get(node.id));
    } else {
      // If it's a new node, position it near a random old node
      const randomOldNode = oldNodes.size
        ? Array.from(oldNodes.values())[
            Math.floor(Math.random() * oldNodes.size)
          ]
        : { x: 0, y: 0, z: 0 };
      node.x = randomOldNode.x + Math.random() * 10 - 5;
      node.y = randomOldNode.y + Math.random() * 10 - 5;
      node.z = randomOldNode.z + Math.random() * 10 - 5;
    }
  });

  graphData.value = newGraph;
  updateMesh();
}

let scene, camera, controls, renderer, mesh, graph;
let THROTTLE = 0;

onMounted(() => {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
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
  camera.position.set(0, 300, 300);
  camera.lookAt(0, 0, 0);

  controls = new OrbitControls(camera, renderer.domElement);

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
  scene.add(ambientLight);

  let simulation = d3
    .forceSimulation(graphData.value.nodes)
    .numDimensions(3)
    .force("charge", d3.forceManyBody().strength(-50))
    .force(
      "link",
      d3
        .forceLink(graphData.value.links)
        .id((d) => d.id)
        .distance(50)
    )
    .force("center", d3.forceCenter(0, 0, 0))
    .on("tick", ticked);

  watch(
    graphData,
    (newGraphData) => {
      // Update simulation: reset nodes and links
      simulation.nodes(newGraphData.nodes);
      simulation.force("link").links(newGraphData.links);
      simulation.alpha(1).restart();
    },
    { deep: true }
  );

  createMesh();
  createTestMesh();
  animate();
});

function createMesh() {
  const geometry = new THREE.BufferGeometry();
  const material = new THREE.MeshPhongMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
  });
  mesh = new THREE.Mesh(geometry, material);
  scene.add(mesh);

  const graphGeometry = new THREE.BufferGeometry();
  const graphMaterial = new THREE.MeshBasicMaterial({
    color: 0x00ff00,
    wireframe: true,
  });
  graph = new THREE.Mesh(graphGeometry, graphMaterial);
  scene.add(graph);

  updateMesh();
}

function createTestMesh() {
  const geometry = new THREE.BufferGeometry();

  const indices = [];

  const vertices = [];
  const normals = [];
  const colors = [];

  const size = 200;
  const segments = 10;

  const halfSize = size / 2;
  const segmentSize = size / segments;

  const _color = new THREE.Color();

  // generate vertices, normals and color data for a simple grid geometry

  for (let i = 0; i <= segments; i++) {
    const y = i * segmentSize - halfSize;

    for (let j = 0; j <= segments; j++) {
      const x = j * segmentSize - halfSize;

      vertices.push(x, -y, 0);
      normals.push(0, 0, 1);

      const r = x / size + 0.5;
      const g = y / size + 0.5;

      _color.setRGB(r, g, 1, THREE.SRGBColorSpace);

      colors.push(_color.r, _color.g, _color.b);
    }
  }

  // generate indices (data for element array buffer)

  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * (segments + 1) + (j + 1);
      const b = i * (segments + 1) + j;
      const c = (i + 1) * (segments + 1) + j;
      const d = (i + 1) * (segments + 1) + (j + 1);

      // generate two faces (triangles) per iteration

      indices.push(a, b, d); // face one
      indices.push(b, c, d); // face two
    }
  }

  //

  geometry.setIndex(indices);
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3)
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));

  const material = new THREE.MeshPhongMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
  });

  const testMesh = new THREE.Mesh(geometry, material);
  scene.add(testMesh);
}

function updateMesh() {
  if (!mesh) return;
  const { nodes, links, indices } = graphData.value;

  const colors = [];
  const _color = new THREE.Color();
  const normals = [];

  // Convert nodes to a flat vertex position array
  const vertices = new Float32Array(nodes.length * 3);
  const nodeIndexMap = new Map();
  nodes.forEach((node, i) => {
    nodeIndexMap.set(node.id, i);
    vertices[i * 3] = node.x || Math.random() * 100 - 50;
    vertices[i * 3 + 1] = node.y || Math.random() * 100 - 50;
    vertices[i * 3 + 2] = node.z || 0;

    const r = Math.random();
    const g = Math.random();
    const b = Math.random();

    _color.setRGB(r, g, b, THREE.SRGBColorSpace);
    colors.push(_color.r, _color.g, _color.b);
    normals.push(0, 0, 1);
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  mesh.geometry.dispose();
  mesh.geometry = geometry;
  mesh.geometry.attributes.color.needsUpdate = true;
  mesh.geometry.attributes.normal.needsUpdate = true;
  mesh.geometry.attributes.position.needsUpdate = true;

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
  graphGeometry.setIndex(lines);
  graph.geometry.dispose();
  graph.geometry = graphGeometry;
}

function ticked() {
  const positions = mesh.geometry.attributes.position.array;
  const graphPositions = graph.geometry.attributes.position.array;

  graphData.value.nodes.forEach((node, i) => {
    const index = i * 3;
    positions[index] = node.x;
    positions[index + 1] = node.y;
    positions[index + 2] = node.z || 0;
    graphPositions[index] = node.x;
    graphPositions[index + 1] = node.y;
    graphPositions[index + 2] = node.z || 0;
  });

  mesh.geometry.attributes.position.needsUpdate = true;
  graph.geometry.attributes.position.needsUpdate = true;
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

function range(n) {
  return Array.from({ length: n }, (_, i) => i + 1);
}
</script>
