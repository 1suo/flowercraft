<template>
  <div class="relative w-full h-full">
    <!-- Controls -->
    <div class="absolute top-4 left-4 flex w-full flex-col space-y-2 z-10">
      <div class="flex space-x-2">
        <button class="btn btn-xs" @click="generateChemical">
          Generate Chemical
        </button>
        <button
          class="btn btn-xs"
          :disabled="chemicals.length < 2"
          @click="initiateReaction"
        >
          Initiate Reaction
        </button>
        <button class="btn btn-xs" @click="runSeriesReaction">Run 10</button>
        <button class="btn btn-xs" @click="cleanEverything">
          Clean Everything
        </button>
      </div>
      <div class="flex space-x-2 items-center">
        <label class="label">A</label>
        <select v-model="molecule1Id" class="select select-xs">
          <option :value="null" disabled>Select A</option>
          <option v-for="chem in chemicals" :key="chem.id" :value="chem.id">
            Molecule {{ chem.id }} ({{ chem.nodes.length }} atoms)
          </option>
        </select>
        <label class="label">B</label>
        <select v-model="molecule2Id" class="select select-xs">
          <option :value="null" disabled>Select B</option>
          <option v-for="chem in chemicals" :key="chem.id" :value="chem.id">
            Molecule {{ chem.id }} ({{ chem.nodes.length }} atoms)
          </option>
        </select>
      </div>
    </div>

    <!-- Reaction Panel -->
    <div
      v-if="reactionPanel"
      class="absolute top-4 right-4 bg-gray-900 p-4 rounded text-white text-xs space-y-2 w-80 z-10"
    >
      <h3 class="font-bold text-sm">Reaction Details</h3>
      <p>
        <strong>Reactants:</strong> Mol {{ reactionDetails.chem1 }} + Mol
        {{ reactionDetails.chem2 }}
      </p>
      <p>
        <strong>Main product:</strong> Mol
        {{ reactionDetails.mainProductId }} ({{
          reactionDetails.mainProductAtoms
        }}
        atoms)
      </p>
      <p>
        <strong>Byproducts:</strong>
        <span v-if="reactionDetails.byproducts.length === 0">None</span>
        <span v-else>
          <span
            v-for="bp in reactionDetails.byproducts"
            :key="bp.id"
            class="inline-block mr-1"
          >
            Mol {{ bp.id }} ({{ bp.atoms }} atoms)
          </span>
        </span>
      </p>
      <p><strong>Bonds formed:</strong> {{ reactionDetails.bondsFormed }}</p>
      <p><strong>Bonds broken:</strong> {{ reactionDetails.bondsBroken }}</p>
      <p>
        <strong>Energy (arb):</strong> {{ reactionDetails.energy.toFixed(3) }}
      </p>
      <button class="btn btn-xs" @click="reactionPanel = false">Close</button>
    </div>

    <div ref="container" class="w-full h-full"></div>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TextGeometry } from "three/addons/geometries/TextGeometry.js";
import { FontLoader } from "three/addons/loaders/FontLoader.js";
import * as d3 from "d3-force-3d";

/* =========================
   Persistent atom identity
   ========================= */
let atomCounter = 0;

/* =========================
   Chemical Model
   ========================= */
class Chemical {
  constructor(id, nodes = null, edges = null) {
    this.id = id;
    this.nodes = nodes ?? []; // { atomId, type, id (local), valence, charge, x,y,z }
    this.edges = edges ?? []; // [srcLocalId, dstLocalId, bondType]
    this.simulation = null; // live d3 simulation (optional)
    if (!nodes || !edges) {
      this.generateGraph();
    }
    this.layoutGraph(); // initial placement
  }

  static fromFragment(id, allNodes, nodeIds, allEdges) {
    // Map old local id -> new local id for this fragment
    const idMap = new Map();
    nodeIds.forEach((nid, i) => idMap.set(nid, i));

    const nodes = nodeIds.map((nid, i) => {
      const src = allNodes.find((n) => n.id === nid);
      return {
        atomId: src.atomId,
        type: src.type,
        id: i,
        valence: src.valence,
        charge: src.charge,
        x: src.x,
        y: src.y,
        z: src.z,
      };
    });

    const edges = allEdges
      .filter((e) => idMap.has(e[0]) && idMap.has(e[1]))
      .map((e) => [idMap.get(e[0]), idMap.get(e[1]), e[2]]);

    return new Chemical(id, nodes, edges);
  }

  // Generate a compact random molecule; allow some radicals but we will split later
  generateGraph() {
    const nodeCount = 4 + Math.floor(Math.random() * 6); // 4-9 atoms
    for (let i = 0; i < nodeCount; i++) {
      const type = Math.floor(Math.random() * 256);
      const valence = Math.max(1, type % 4); // tighter valence to reduce loose nodes
      const charge = ((type >> 3) % 5) - 2; // clamp -2..+2 for nicer colors
      this.nodes.push({
        atomId: atomCounter++,
        type,
        id: i,
        valence,
        charge,
        x: 0,
        y: 0,
        z: 0,
      });
    }

    // Build edges preferring valence satisfaction
    const degree = new Map(this.nodes.map((n) => [n.id, 0]));
    const tryConnect = (a, b) => {
      if (a === b) return false;
      if (degree.get(a) >= this.nodes[a].valence) return false;
      if (degree.get(b) >= this.nodes[b].valence) return false;
      // avoid duplicate
      if (
        this.edges.some(
          (e) => (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a),
        )
      )
        return false;
      this.edges.push([a, b, Math.random() < 0.2 ? 1 : 0]); // occasional double-ish bond
      degree.set(a, degree.get(a) + 1);
      degree.set(b, degree.get(b) + 1);
      return true;
    };

    // First pass: chain to ensure connectivity baseline
    for (let i = 1; i < this.nodes.length; i++) {
      tryConnect(i - 1, i);
    }
    // Second pass: add a few extra bonds respecting valence
    for (let k = 0; k < this.nodes.length * 2; k++) {
      const a = Math.floor(Math.random() * this.nodes.length);
      const b = Math.floor(Math.random() * this.nodes.length);
      tryConnect(a, b);
    }
  }

  layoutGraph() {
    this.nodes.forEach((n) => {
      n.x = 0;
      n.y = 0;
      n.z = 0;
    }); // Reset to avoid NaN
    this.simulation = d3
      .forceSimulation(this.nodes)
      .numDimensions(3)
      .force(
        "link",
        d3
          .forceLink(this.edges.map((e) => ({ source: e[0], target: e[1] })))
          .distance(2)
          .strength(2),
      )
      .force("charge", d3.forceManyBody().strength(-0.10)) // Stronger repulsion
      .force("collide", d3.forceCollide().radius(1).strength(0.5)) // Stronger, larger collision
      .stop();
    this.simulation.tick(10);
  }

  startLiveSimulation() {
    this.simulation = d3
      .forceSimulation(this.nodes)
      .numDimensions(3)
      .force(
        "link",
        d3
          .forceLink(this.edges.map((e) => ({ source: e[0], target: e[1] })))
          .distance(2)
          .strength(2),
      )
      .force("charge", d3.forceManyBody().strength(-0.10))
      .force("collide", d3.forceCollide().radius(1).strength(0.5))
      .stop();
  }

  getMeshData() {
    const positions = new Float32Array(this.nodes.length * 3);
    const colors = new Float32Array(this.nodes.length * 3);
    const indices = [];
    this.nodes.forEach((n, i) => {
      positions[i * 3] = isNaN(n.x) ? 0 : n.x;
      positions[i * 3 + 1] = isNaN(n.y) ? 0 : n.y;
      positions[i * 3 + 2] = isNaN(n.z) ? 0 : n.z;
      const [r, g, b] = this.getNodeColor(n);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    });
    this.edges.forEach(([src, dst]) => indices.push(src, dst));
    return { positions, colors, indices };
  }

  // Richer palette: type → R, valence → G, charge → B
  getNodeColor(n) {
    const r = (n.type % 8) / 7;
    const g = Math.min(1, n.valence / 4);
    const b = (n.charge + 2) / 4;
    return [r, g, b];
  }

  getLabel(n) {
    const char = String.fromCharCode(65 + (n.type % 26));
    return `${char} id:${n.atomId} V:${n.valence} C:${n.charge}`;
  }

  // Fragment detection (connected components by local id)
  getFragments() {
    const adj = new Map();
    this.nodes.forEach((n) => adj.set(n.id, []));
    this.edges.forEach((e) => {
      adj.get(e[0]).push(e[1]);
      adj.get(e[1]).push(e[0]);
    });

    const visited = new Set();
    const frags = [];

    for (const n of this.nodes) {
      if (visited.has(n.id)) continue;
      const stack = [n.id];
      const comp = [];
      visited.add(n.id);
      while (stack.length) {
        const cur = stack.pop();
        comp.push(cur);
        for (const nb of adj.get(cur)) {
          if (!visited.has(nb)) {
            visited.add(nb);
            stack.push(nb);
          }
        }
      }
      frags.push(comp);
    }
    return frags;
  }

  // Live reaction: merge, mutate bonds, run a simulation we can tick in animate()
  reactWith(other) {
    // Combine nodes (preserve atomId). We must re-index locals in merged space.
    const mergedNodes = [
      ...this.nodes.map((n) => ({ ...n, id: n.id })), // A side: 0..A-1
      ...other.nodes.map((n) => ({ ...n, id: n.id + this.nodes.length })), // B side shifted
    ];

    const mergedEdges = [
      ...this.edges.map(([a, b, t]) => [a, b, t]),
      ...other.edges.map(([a, b, t]) => [
        a + this.nodes.length,
        b + this.nodes.length,
        t,
      ]),
    ];

    // Track initial bond set for diff later
    const edgeKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
    const initialSet = new Set(mergedEdges.map(([a, b]) => edgeKey(a, b)));

    // Attempt to form/break bonds based on valence and proximity-ish randomness
    const degree = new Map(mergedNodes.map((n) => [n.id, 0]));
    mergedEdges.forEach(([a, b]) => {
      degree.set(a, (degree.get(a) ?? 0) + 1);
      degree.set(b, (degree.get(b) ?? 0) + 1);
    });

    // Possible new bonds between random cross-pairs A↔B
    const tryBond = (ai, bi) => {
      if (ai === bi) return false;
      if (degree.get(ai) >= mergedNodes[ai].valence) return false;
      if (degree.get(bi) >= mergedNodes[bi].valence) return false;
      const k = edgeKey(ai, bi);
      if (
        initialSet.has(k) ||
        mergedEdges.some(([x, y]) => edgeKey(x, y) === k)
      )
        return false;
      mergedEdges.push([ai, bi, 1]);
      degree.set(ai, degree.get(ai) + 1);
      degree.set(bi, degree.get(bi) + 1);
      return true;
    };

    // Randomly try to form some cross-bonds
    const tries = Math.min(mergedNodes.length * 2, 24);
    for (let i = 0; i < tries; i++) {
      const a = Math.floor(Math.random() * this.nodes.length);
      const b =
        this.nodes.length + Math.floor(Math.random() * other.nodes.length);
      if (Math.random() < 0.55) tryBond(a, b);
    }

    // Randomly break a few weak bonds
    let broken = 0;
    for (let i = mergedEdges.length - 1; i >= 0; i--) {
      if (Math.random() < 0.08) {
        mergedEdges.splice(i, 1);
        broken++;
      }
    }

    // New set after edits
    const finalSet = new Set(mergedEdges.map(([a, b]) => edgeKey(a, b)));
    const bondsFormed = [...finalSet].filter((k) => !initialSet.has(k)).length;
    const bondsBroken =
      [...initialSet].filter((k) => !finalSet.has(k)).length + broken; // include random removals

    // Build a transient Chemical for splitting into fragments
    const tempMerged = new Chemical(
      -1,
      mergedNodes.map((n, i) => ({ ...n, id: i })),
      mergedEdges.map((e) => [...e]),
    );
    tempMerged.layoutGraph(); // stabilize pre-split

    // Split into connected fragments (each becomes its own Chemical)
    const fragments = tempMerged
      .getFragments()
      .sort((a, b) => b.length - a.length); // biggest first
    const products = fragments.map((frag, idx) =>
      Chemical.fromFragment(idx, tempMerged.nodes, frag, tempMerged.edges),
    );

    // Energy: arbitrary function of bonds formed/broken
    const energy = Math.max(
      0,
      bondsFormed * 0.2 - bondsBroken * 0.1 + Math.random() * 0.2,
    );

    return {
      products,
      bondsFormed,
      bondsBroken,
      energy,
    };
  }

  tickOnce() {
    if (!this.simulation) return false;
    this.simulation.tick();
    this._ticksLeft--;
    if (this._ticksLeft <= 0) {
      this.simulation.stop();
      this.simulation = null;
      return false;
    }
    return true;
  }
}

/* =========================
   Three.js / Vue glue
   ========================= */
const container = ref(null);
let scene, camera, renderer, controls, font;
const chemicals = ref([]); // array<Chemical>
let groups = []; // parallel array<THREE.Group>
const molecule1Id = ref(null);
const molecule2Id = ref(null);

const reactionPanel = ref(false);
const reactionDetails = ref({
  chem1: null,
  chem2: null,
  mainProductId: null,
  mainProductAtoms: 0,
  byproducts: [],
  bondsFormed: 0,
  bondsBroken: 0,
  energy: 0,
});

onMounted(async () => {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(
    75,
    container.value.clientWidth / container.value.clientHeight,
    0.1,
    1000,
  );
  camera.position.z = 24;

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(container.value.clientWidth, container.value.clientHeight);
  container.value.appendChild(renderer.domElement);

  controls = new OrbitControls(camera, renderer.domElement);

  const loader = new FontLoader();
  font = await loader.loadAsync(
    "https://threejs.org/examples/fonts/helvetiker_regular.typeface.json",
  );

  animate();
});

onUnmounted(() => {
  renderer.dispose();
});

/* =========================
   Helpers
   ========================= */
function placeGroupNearOrigin(group) {
  // Keep molecules in a compact cluster
  const angle = Math.random() * Math.PI * 2;
  const radius = 5 + Math.random() * 2.5;
  group.position.set(
    Math.cos(angle) * radius,
    Math.sin(angle) * radius,
    (Math.random() - 0.5) * 4,
  );
}

function updateChemicalMesh(group, chem) {
  if (!group) return;
  // Clear previous children
  while (group.children.length) {
    const child = group.children.pop();
    if (child.geometry) child.geometry.dispose?.();
    if (child.material) child.material.dispose?.();
  }

  const { positions, colors, indices } = chem.getMeshData();

  // Nodes (points)
  const nodeGeometry = new THREE.BufferGeometry();
  nodeGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  nodeGeometry.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(colors, 3),
  );
  const nodeMaterial = new THREE.PointsMaterial({
    vertexColors: true,
    size: 0.45,
  });
  const points = new THREE.Points(nodeGeometry, nodeMaterial);
  group.add(points);

  // Bonds (lines)
  const bondGeometry = new THREE.BufferGeometry();
  bondGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  bondGeometry.setIndex(indices);
  const bondMaterial = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.9,
  });
  const lines = new THREE.LineSegments(bondGeometry, bondMaterial);
  group.add(lines);

  // Labels
  chem.nodes.forEach((n, i) => {
    const labelGeo = new TextGeometry(chem.getLabel(n), {
      font,
      size: 0.18,
      depth: 0.01,
    });
    const labelMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const label = new THREE.Mesh(labelGeo, labelMat);
    label.position.set(
      positions[i * 3] + 0.1,
      positions[i * 3 + 1] + 0.1,
      positions[i * 3 + 2],
    );
    group.add(label);
  });
}

function reindexMoleculeIds() {
  chemicals.value.forEach((c, i) => (c.id = i));
}

/* =========================
   Generation & Scene
   ========================= */
function addChemicalToScene(chem) {
  const group = new THREE.Group();
  updateChemicalMesh(group, chem);
  placeGroupNearOrigin(group);
  scene.add(group);
  groups.push(group);
  chemicals.value.push(chem);
}

function splitAndAdd(chem) {
  // Break any internal fragments into separate molecules
  const frags = chem.getFragments().sort((a, b) => b.length - a.length);
  if (frags.length <= 1) {
    addChemicalToScene(chem);
    return;
  }
  frags.forEach((frag, idx) => {
    const newChem = Chemical.fromFragment(0, chem.nodes, frag, chem.edges);
    addChemicalToScene(newChem);
  });
  reindexMoleculeIds();
}

function generateChemical() {
  const chem = new Chemical(chemicals.value.length);
  splitAndAdd(chem);
}

/* =========================
   Reaction
   ========================= */
function initiateReaction() {
  const idx1 = chemicals.value.findIndex((c) => c.id === molecule1Id.value);
  const idx2 = chemicals.value.findIndex((c) => c.id === molecule2Id.value);

  if (idx1 === -1 || idx2 === -1 || idx1 === idx2) return;

  const A = chemicals.value[idx1];
  const B = chemicals.value[idx2];

  // Run reaction on data
  const { products, bondsFormed, bondsBroken, energy } = A.reactWith(B);

  // Remove old groups from scene
  const toRemove = [idx1, idx2].sort((a, b) => b - a); // remove higher index first
  toRemove.forEach((i) => {
    scene.remove(groups[i]);
    groups.splice(i, 1);
    chemicals.value.splice(i, 1);
  });

  // Add all products (main + byproducts) to scene; start live simulations
  const main = products[0];
  addChemicalToScene(main);
  main.startLiveSimulation();

  const byproducts = [];
  for (let i = 1; i < products.length; i++) {
    const p = products[i];
    addChemicalToScene(p);
    p.startLiveSimulation();
    byproducts.push(p);
  }

  // Reindex molecule ids to align with dropdowns
  reindexMoleculeIds();

  // Reset selection if it referenced removed ids
  molecule1Id.value = null;
  molecule2Id.value = null;

  // Reaction panel info
  reactionDetails.value = {
    chem1: idx1, // original indices for context
    chem2: idx2,
    mainProductId: chemicals.value.find((c) => c === main)?.id ?? null,
    mainProductAtoms: main.nodes.length,
    byproducts: byproducts.map((bp) => ({ id: bp.id, atoms: bp.nodes.length })),
    bondsFormed,
    bondsBroken,
    energy,
  };
  reactionPanel.value = true;
}

/* =========================
   Cleanup
   ========================= */
function cleanEverything() {
  chemicals.value = [];
  groups.forEach((g) => scene.remove(g));
  groups = [];
  molecule1Id.value = null;
  molecule2Id.value = null;
  reactionPanel.value = false;
}

function runSeriesReaction() {
  for (let step = 0; step < 10; step++) {
    if (chemicals.value.length < 2) break;

    const idx1 = 0;
    const idx2 = 1;

    const A = chemicals.value[idx1];
    const B = chemicals.value[idx2];

    // Run reaction
    const { products, bondsFormed, bondsBroken, energy } = A.reactWith(B);

    // Remove reactants from scene and chemicals list
    [idx2, idx1].forEach((i) => {
      // remove higher index first
      scene.remove(groups[i]);
      groups.splice(i, 1);
      chemicals.value.splice(i, 1);
    });

    // Add all products to scene and start simulations
    const main = products[0];
    addChemicalToScene(main);
    main.startLiveSimulation();

    const byproducts = [];
    for (let i = 1; i < products.length; i++) {
      const p = products[i];
      addChemicalToScene(p);
      p.startLiveSimulation();
      byproducts.push(p);
    }

    // Add products to chemicals list
    chemicals.value.push(main, ...byproducts);

    // Reindex molecule ids
    reindexMoleculeIds();

    // Reset selection if it referenced removed ids
    molecule1Id.value = null;
    molecule2Id.value = null;

    // Log reaction info
    console.log(
      `Step ${
        step + 1
      }: Bonds formed: ${bondsFormed}, bonds broken: ${bondsBroken}, energy: ${energy}, products: ${
        products.length
      }`,
    );
  }
}

/* =========================
   Render Loop
   ========================= */
function animate() {
  requestAnimationFrame(animate);
  controls.update();

  // Advance live simulations & update meshes
  for (let i = 0; i < chemicals.value.length; i++) {
    const chem = chemicals.value[i];
    let needsUpdate = false;
    if (chem.simulation) {
      needsUpdate = chem.tickOnce();
      // Even if tickOnce() ended the sim this frame, we still refresh once
      updateChemicalMesh(groups[i], chem);
    }
  }

  renderer.render(scene, camera);
}
</script>

<style>
.btn {
  background-color: #4caf50;
  color: white;
  padding: 5px 10px;
  border: none;
  cursor: pointer;
  border-radius: 6px;
}
.btn[disabled] {
  opacity: 0.5;
  cursor: not-allowed;
}
.select {
  background-color: white;
  color: black;
  padding: 5px;
  border-radius: 6px;
}
.select:disabled {
  opacity: 0.5;
}
.label {
  font-size: 10px;
  color: #fff;
  background: #111827;
  padding: 2px 6px;
  border-radius: 6px;
}
</style>
