<template>
  <div class="relative w-full h-full overflow-hidden">
    <!-- Controls -->
    <div
      class="absolute top-4 left-4 flex flex-col gap-3 z-10 pointer-events-auto bg-gray-900 p-4 rounded-lg shadow-lg min-w-[300px]"
    >
      <div class="flex flex-wrap gap-2 items-center">
        <button class="btn btn-xs" @click="generateChemical">+ Chemical</button>
        <button
          class="btn btn-xs"
          :disabled="chemicals.length < 2"
          @click="initiateReaction"
        >
          Reaction
        </button>
        <button class="btn btn-xs" @click="runSeriesReaction">Run 10</button>
        <button class="btn btn-xs" @click="cleanEverything">Clean</button>
      </div>
      <div class="flex flex-wrap gap-2 items-center">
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
      class="absolute top-4 right-4 bg-gray-900 p-4 rounded-lg text-white text-xs space-y-2 w-80 z-10 shadow-lg"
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

    <div
      ref="container"
      class="absolute inset-0 w-full h-full overflow-hidden"
    ></div>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  CSS2DRenderer,
  CSS2DObject,
} from "three/addons/renderers/CSS2DRenderer.js";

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
    if (!nodes || !edges) {
      this.generateGraph();
    }
  }

  static fromFragment(id, allNodes, nodeIds, allEdges) {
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
        x: src.x || 0,
        y: src.y || 0,
        z: src.z || 0,
      };
    });

    const edges = allEdges
      .filter((e) => idMap.has(e[0]) && idMap.has(e[1]))
      .map((e) => [idMap.get(e[0]), idMap.get(e[1]), e[2]]);

    return new Chemical(id, nodes, edges);
  }

  generateGraph() {
    const nodeCount = 4 + Math.floor(Math.random() * 6); // 4-9 atoms
    for (let i = 0; i < nodeCount; i++) {
      const type = Math.floor(Math.random() * 256);
      const valence = Math.max(1, type % 4);
      const charge = ((type >> 3) % 5) - 2;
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

    const degree = new Map(this.nodes.map((n) => [n.id, 0]));
    const tryConnect = (a, b) => {
      if (a === b) return false;
      if (degree.get(a) >= this.nodes[a].valence) return false;
      if (degree.get(b) >= this.nodes[b].valence) return false;
      if (
        this.edges.some(
          (e) => (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a),
        )
      )
        return false;
      this.edges.push([a, b, Math.random() < 0.2 ? 1 : 0]);
      degree.set(a, degree.get(a) + 1);
      degree.set(b, degree.get(b) + 1);
      return true;
    };

    for (let i = 1; i < this.nodes.length; i++) {
      tryConnect(i - 1, i);
    }
    for (let k = 0; k < this.nodes.length * 2; k++) {
      const a = Math.floor(Math.random() * this.nodes.length);
      const b = Math.floor(Math.random() * this.nodes.length);
      tryConnect(a, b);
    }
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

  getNodeColor(n) {
    const r = (n.type % 8) / 7;
    const g = Math.min(1, n.valence / 4);
    const b = (n.charge + 2) / 4;
    return [r, g, b];
  }

  getLabel(n) {
    const char = String.fromCharCode(65 + (n.type % 26));
    return {
      type: char,
      id: n.atomId,
      valence: n.valence,
      charge: n.charge,
    };
  }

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

  reactWith(other) {
    const mergedNodes = [
      ...this.nodes.map((n) => ({ ...n, id: n.id })),
      ...other.nodes.map((n) => ({ ...n, id: n.id + this.nodes.length })),
    ];

    const mergedEdges = [
      ...this.edges.map(([a, b, t]) => [a, b, t]),
      ...other.edges.map(([a, b, t]) => [
        a + this.nodes.length,
        b + this.nodes.length,
        t,
      ]),
    ];

    const edgeKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
    const initialSet = new Set(mergedEdges.map(([a, b]) => edgeKey(a, b)));

    const degree = new Map(mergedNodes.map((n) => [n.id, 0]));
    mergedEdges.forEach(([a, b]) => {
      degree.set(a, (degree.get(a) ?? 0) + 1);
      degree.set(b, (degree.get(b) ?? 0) + 1);
    });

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

    const tries = Math.min(mergedNodes.length * 2, 24);
    for (let i = 0; i < tries; i++) {
      const a = Math.floor(Math.random() * this.nodes.length);
      const b =
        this.nodes.length + Math.floor(Math.random() * other.nodes.length);
      if (Math.random() < 0.55) tryBond(a, b);
    }

    let broken = 0;
    for (let i = mergedEdges.length - 1; i >= 0; i--) {
      if (Math.random() < 0.08) {
        mergedEdges.splice(i, 1);
        broken++;
      }
    }

    const finalSet = new Set(mergedEdges.map(([a, b]) => edgeKey(a, b)));
    const bondsFormed = [...finalSet].filter((k) => !initialSet.has(k)).length;
    const bondsBroken =
      [...initialSet].filter((k) => !finalSet.has(k)).length + broken;

    const tempMerged = new Chemical(
      -1,
      mergedNodes.map((n, i) => ({ ...n, id: i })),
      mergedEdges.map((e) => [...e]),
    );

    const fragments = tempMerged
      .getFragments()
      .sort((a, b) => b.length - a.length);
    const products = fragments.map((frag, idx) =>
      Chemical.fromFragment(idx, tempMerged.nodes, frag, tempMerged.edges),
    );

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
}

/* =========================
   Three.js / Vue glue
   ========================= */
const container = ref(null);
let scene, camera, renderer, labelRenderer, controls;
const worker = ref(null);
let atomIndex = new Map();
const chemicals = ref([]);
let groups = [];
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
  renderer.domElement.style.display = "block";
  container.value.appendChild(renderer.domElement);

  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(
    container.value.clientWidth,
    container.value.clientHeight,
  );
  labelRenderer.domElement.style.position = "absolute";
  labelRenderer.domElement.style.top = "0px";
  labelRenderer.domElement.style.pointerEvents = "none";
  container.value.appendChild(labelRenderer.domElement);

  controls = new OrbitControls(camera, renderer.domElement);

  worker.value = new Worker(
    new URL("../flower/simworker.js", import.meta.url),
    { type: "module" },
  );
  worker.value.postMessage({ type: "init", data: { nodes: [], links: [] } });
  worker.value.onmessage = (event) => {
    const { type, nodes } = event.data || {};
    if (type === "tick" && Array.isArray(nodes)) {
      for (const wn of nodes) {
        const loc = atomIndex.get(wn.id);
        if (loc) {
          loc.x = wn.x || 0;
          loc.y = wn.y || 0;
          loc.z = wn.z || 0;
        }
      }
      for (let i = 0; i < chemicals.value.length; i++) {
        updateChemicalMesh(groups[i], chemicals.value[i]);
      }
    }
  };

  animate();
  window.addEventListener("resize", onResize);
  onResize();
});

onUnmounted(() => {
  window.removeEventListener("resize", onResize);
  if (worker.value) {
    worker.value.terminate();
    worker.value = null;
  }
  renderer.dispose();
  if (labelRenderer) labelRenderer.domElement.remove();
});

function onResize() {
  if (!container.value) return;
  const w = container.value.clientWidth;
  const h = container.value.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  if (labelRenderer) labelRenderer.setSize(w, h);
}

function rebuildAtomIndex() {
  atomIndex = new Map();
  for (const chem of chemicals.value) {
    for (const n of chem.nodes) {
      atomIndex.set(n.atomId, n);
    }
  }
}

function buildGlobalGraph() {
  const nodes = [];
  const links = [];
  for (const chem of chemicals.value) {
    for (const n of chem.nodes) {
      nodes.push({
        id: n.atomId,
        x: n.x || 0,
        y: n.y || 0,
        z: n.z || 0,
        fx: n.fx || null,
        fy: n.fy || null,
        fz: n.fz || null,
        size: 1,
      });
    }
    for (const [s, t] of chem.edges) {
      const sn = chem.nodes[s];
      const tn = chem.nodes[t];
      if (sn && tn) {
        links.push({ source: sn.atomId, target: tn.atomId });
      }
    }
  }
  return { nodes, links };
}

function placeGroupNearOrigin(group) {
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

  // Clear all children
  while (group.children.length) {
    const child = group.children[0];
    group.remove(child);
    if (child.geometry) child.geometry.dispose();
    if (child.material) child.material.dispose();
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
    size: 1.45,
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
    linewidth: 2,
  });
  const lines = new THREE.LineSegments(bondGeometry, bondMaterial);
  group.add(lines);

  // Molecule label
  let cx = 0,
    cy = 0,
    cz = 0;
  if (chem.nodes.length) {
    for (const n of chem.nodes) {
      cx += n.x || 0;
      cy += n.y || 0;
      cz += n.z || 0;
    }
    cx /= chem.nodes.length;
    cy /= chem.nodes.length;
    cz /= chem.nodes.length;
  }
  const molDiv = document.createElement("div");
  molDiv.className = "label2d";
  molDiv.textContent = `Mol ${chem.id}`;
  const molLabel = new CSS2DObject(molDiv);
  molLabel.position.set(cx, cy - 2, cz);
  // group.add(molLabel);

  // Atom labels (multi-line)
  chem.nodes.forEach((n) => {
    const labelData = chem.getLabel(n);
    const div = document.createElement("div");
    div.className = "atom-label";
    // <b>${labelData.type}</b><br>
    // ID:${labelData.id}<br>
    // V:${labelData.valence}<br>
    // C:${labelData.charge}
    div.innerHTML = `
      <b>${labelData.type}</b><br>
    `;
    const [r, g, b] = chem.getNodeColor(n);
    div.style.backgroundColor = `rgba(${r * 255}, ${g * 255}, ${b * 255}, 1)`;
    div.style.color = r * 0.299 + g * 0.587 + b * 0.114 > 0.5 ? "#000" : "#fff";
    const label = new CSS2DObject(div);
    label.position.set((n.x || 0) , (n.y || 0) , n.z || 0);
    // label.position.set((n.x || 0) + 2, (n.y || 0) - 2.5, n.z || 0);
    group.add(label);
  });
}

function reindexMoleculeIds() {
  chemicals.value.forEach((c, i) => (c.id = i));
}

function addChemicalToScene(chem) {
  const group = new THREE.Group();
  updateChemicalMesh(group, chem);
  placeGroupNearOrigin(group);
  scene.add(group);
  groups.push(group);
  chemicals.value.push(chem);
  rebuildAtomIndex();
  if (worker.value) {
    const g = buildGlobalGraph();
    worker.value.postMessage({
      type: "update",
      data: {
        nodes: g.nodes,
        links: g.links,
        params: {
          chargeStrength: -1,
          chargeDistanceMax: 20,
          linkDistance: 18,
          linkStrength: 1,
          centerStrength: 0,
          gravityStrength: 0.00000000001,
          alpha: 1.2,
        },
      },
    });
  }
}

function splitAndAdd(chem) {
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

function initiateReaction() {
  const idx1 = chemicals.value.findIndex((c) => c.id === molecule1Id.value);
  const idx2 = chemicals.value.findIndex((c) => c.id === molecule2Id.value);

  if (idx1 === -1 || idx2 === -1 || idx1 === idx2) return;

  const A = chemicals.value[idx1];
  const B = chemicals.value[idx2];

  const { products, bondsFormed, bondsBroken, energy } = A.reactWith(B);

  // Remove old groups
  const toRemove = [idx1, idx2].sort((a, b) => b - a);
  toRemove.forEach((i) => {
    const group = groups[i];
    while (group.children.length) {
      const child = group.children[0];
      group.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }
    scene.remove(group);
    groups.splice(i, 1);
    chemicals.value.splice(i, 1);
  });

  const main = products[0];
  addChemicalToScene(main);

  const byproducts = [];
  for (let i = 1; i < products.length; i++) {
    const p = products[i];
    addChemicalToScene(p);
    byproducts.push(p);
  }

  reindexMoleculeIds();
  molecule1Id.value = null;
  molecule2Id.value = null;

  reactionDetails.value = {
    chem1: idx1,
    chem2: idx2,
    mainProductId: chemicals.value.find((c) => c === main)?.id ?? null,
    mainProductAtoms: main.nodes.length,
    byproducts: byproducts.map((bp) => ({ id: bp.id, atoms: bp.nodes.length })),
    bondsFormed,
    bondsBroken,
    energy,
  };
  reactionPanel.value = true;
  rebuildAtomIndex();
  if (worker.value) {
    const g = buildGlobalGraph();
    worker.value.postMessage({ type: "update", data: g });
  }
}

function cleanEverything() {
  while (groups.length) {
    const group = groups[0];
    while (group.children.length) {
      const child = group.children[0];
      group.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }
    scene.remove(group);
    groups.splice(0, 1);
  }
  chemicals.value = [];
  molecule1Id.value = null;
  molecule2Id.value = null;
  reactionPanel.value = false;
  rebuildAtomIndex();
  if (worker.value)
    worker.value.postMessage({
      type: "update",
      data: { nodes: [], links: [] },
    });
}

function runSeriesReaction() {
  for (let step = 0; step < 10; step++) {
    if (chemicals.value.length < 2) break;

    const idx1 = 0;
    const idx2 = 1;

    const A = chemicals.value[idx1];
    const B = chemicals.value[idx2];

    const { products, bondsFormed, bondsBroken, energy } = A.reactWith(B);

    // Remove reactants
    [idx2, idx1].forEach((i) => {
      const group = groups[i];
      while (group.children.length) {
        const child = group.children[0];
        group.remove(child);
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      }
      scene.remove(group);
      groups.splice(i, 1);
      chemicals.value.splice(i, 1);
    });

    const main = products[0];
    addChemicalToScene(main);

    const byproducts = [];
    for (let i = 1; i < products.length; i++) {
      const p = products[i];
      addChemicalToScene(p);
      byproducts.push(p);
    }

    reindexMoleculeIds();
    molecule1Id.value = null;
    molecule2Id.value = null;

    console.log(
      `Step ${
        step + 1
      }: Bonds formed: ${bondsFormed}, bonds broken: ${bondsBroken}, energy: ${energy}, products: ${
        products.length
      }`,
    );
    rebuildAtomIndex();
    if (worker.value) {
      const g = buildGlobalGraph();
      worker.value.postMessage({ type: "update", data: g });
    }
  }
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  labelRenderer.render(scene, camera);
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
  min-width: 100px;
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
.label2d {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 6px;
  background: rgba(17, 24, 39, 0.8);
  color: #fff;
  transform: translate(-50%, -50%);
  white-space: nowrap;
}
.atom-label {
  font-size: 8px;
  line-height: 8px;
  padding: 2px 4px;
  border-radius: 3px;
  color: #fff;
  text-align: left;
  white-space: normal;
}
</style>
