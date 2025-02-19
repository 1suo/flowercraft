<template>
  <div ref="rendererContainer" class="w-full h-full mask mask-squircle"></div>
  <div class="btn" @click="applyRule(0)">expVertex</div>
  <div class="btn" @click="applyRule(1)">expEdge</div>
</template>

<script setup>
import { ref, onMounted, watch } from "vue";
import * as THREE from "three";
import * as d3 from "d3-force-3d";

import { Hypergraph } from "../flower/hypergraph.js";
// Optionally import CSS2DRenderer/CSS2DObject if needed

const rendererContainer = ref(null);
const hypergraph = ref(new Hypergraph());
const graphData = ref(hypergraph.value.toGraphData());

const updateGraph = () => hypergraph.value.toGraphData();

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
}

onMounted(() => {
  // Create Three.js renderer, scene, and camera
  const renderer = new THREE.WebGLRenderer({ alpha: true });
  rendererContainer.value.appendChild(renderer.domElement);
  renderer.setSize(
    rendererContainer.value.clientWidth,
    rendererContainer.value.clientHeight
  );

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const camera = new THREE.PerspectiveCamera(
    75,
    renderer.domElement.clientWidth / renderer.domElement.clientHeight,
    0.1,
    1000
  );
  camera.position.set(0, 0, 300);
  camera.lookAt(0, 0, 0);

  // Add ambient light
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
  scene.add(ambientLight);

  // Create maps/arrays for Three.js objects.
  const nodeMeshes = new Map();
  const linkMeshes = [];
  const nodeGeometry = new THREE.SphereGeometry(4, 16, 16);
  const nodeMaterial = new THREE.MeshBasicMaterial({ color: 0xff0000 });

  // Function to (re)create visualization objects from graphData
  function updateVisualization(data) {
    // Update node meshes:
    data.nodes.forEach((node) => {
      if (!nodeMeshes.has(node.id)) {
        // Create new node mesh
        const mesh = new THREE.Mesh(nodeGeometry, nodeMaterial);
        // Start at a random position; simulation will update it soon
        mesh.position.set(
          Math.random() * 100 - 50,
          Math.random() * 100 - 50,
          Math.random() * 100 - 50
        );
        scene.add(mesh);
        nodeMeshes.set(node.id, mesh);
      }
    });
    // Optionally, remove meshes for nodes no longer in data.nodes

    // Remove and re-create link meshes:
    linkMeshes.forEach(({ line }) => {
      scene.remove(line);
    });
    linkMeshes.length = 0;
    data.links.forEach((link) => {
      const material = new THREE.LineBasicMaterial({ color: 0x0000ff });
      const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const line = new THREE.Line(geometry, material);
      scene.add(line);
      linkMeshes.push({ line, link });
    });
  }

  // Create initial visualization from current graphData
  updateVisualization(graphData.value);

  // Set up d3-force-3d simulation.
  // Note: d3 will add x,y, and z to each node object.
  let simulation = d3
    .forceSimulation(graphData.value.nodes)
    .force("charge", d3.forceManyBody().strength(-50))
    .force(
      "link",
      d3
        .forceLink(graphData.value.links)
        .id((d) => d.id)
        .distance(60)
    )
    .force("center", d3.forceCenter(0, 0, 0))
    .force("collision", d3.forceCollide(10))
    .on("tick", ticked);

  // Update Three.js objects on every simulation tick
  function ticked() {
    // Update node positions
    graphData.value.nodes.forEach((node) => {
      let mesh = nodeMeshes.get(node.id);
      if (!mesh) {
        mesh = new THREE.Mesh(nodeGeometry, nodeMaterial);
        scene.add(mesh);
        nodeMeshes.set(node.id, mesh);
      }
      mesh.position.set(node.x, node.y, node.z || 0);
    });

    // Update link positions using your method
    linkMeshes.forEach(({ line, link }) => {
      const source =
        typeof link.source === "object"
          ? link.source
          : graphData.value.nodes.find((n) => n.id === link.source);
      const target =
        typeof link.target === "object"
          ? link.target
          : graphData.value.nodes.find((n) => n.id === link.target);

      if (source && target) {
        const positions = new Float32Array([
          source.x,
          source.y,
          source.z || 0,
          target.x,
          target.y,
          target.z || 0,
        ]);
        line.geometry.setAttribute(
          "position",
          new THREE.BufferAttribute(positions, 3)
        );
        line.geometry.attributes.position.needsUpdate = true;
      }
    });

    // Render scene
    renderer.render(scene, camera);
  }

  // Watch for changes to graphData, then update simulation and visualization
  watch(
    graphData,
    (newGraphData) => {
      // Update simulation: reset nodes and links
      simulation.nodes(newGraphData.nodes);
      simulation.force("link").links(newGraphData.links);
      simulation.alpha(1).restart();

      // Update Three.js visualization (e.g. add new nodes/links)
      updateVisualization(newGraphData);
    },
    { deep: true }
  );

  // Continuous Three.js render loop (in addition to simulation ticks)
  function animate() {
    requestAnimationFrame(animate);
    renderer.render(scene, camera);
  }
  animate();
});
</script>
