<template>
  <div class="relative w-full h-full overflow-hidden">
    <div class="absolute top-4 left-4 flex flex-col gap-2 z-10 pointer-events-auto">
      <div class="flex flex-wrap gap-2 items-center">
        <button class="btn btn-xs" @click="generateChemical">+ Chemical</button>
        <button class="btn btn-xs" @click="reactCompatible">React Compatible</button>
        <button class="btn btn-xs" @click="toggleLabels">{{ showLabels ? 'Hide Labels' : 'Show Labels' }}</button>
        <button class="btn btn-xs" @click="cleanEverything">Clean</button>
      </div>
      <div class="flex flex-col gap-1">
        <div class="flex items-center gap-2">
          <label class="label">Temp (K): {{ env.temperature }}</label>
          <input type="range" v-model.number="env.temperature" min="200" max="500" step="10" class="slider w-32" />
        </div>
        <div class="flex items-center gap-2">
          <label class="label">Light (%): {{ env.light }}</label>
          <input type="range" v-model.number="env.light" min="0" max="100" step="5" class="slider w-32" />
        </div>
      </div>
    </div>
    <div v-if="reactionPanel" class="absolute bottom-4 left-4 bg-gray-900 p-3 rounded-lg text-white text-xs w-80 z-10 pointer-events-auto">
      <p class="text-sm">Reaction: Mol {{ reactionDetails.chem1 }} + Mol {{ reactionDetails.chem2 }} → Mol {{ reactionDetails.mainProductId }} ({{ reactionDetails.mainProductAtoms }} atoms)</p>
      <p>Byproducts: {{ reactionDetails.byproducts.length ? reactionDetails.byproducts.map(bp => `Mol ${bp.id} (${bp.atoms} atoms)`).join(', ') : 'None' }}</p>
      <p>Bonds: +{{ reactionDetails.bondsFormed }} / -{{ reactionDetails.bondsBroken }} | Energy: {{ reactionDetails.energy.toFixed(3) }}</p>
      <button class="btn btn-xs mt-2" @click="reactionPanel = false">Dismiss</button>
    </div>
    <div ref="container" class="absolute inset-0 w-full h-full overflow-hidden"></div>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { Chemical, OPCODES } from "../flower/chemical.js";

const container = ref(null);
let scene, camera, renderer, labelRenderer, controls;
const worker = ref(null);
let atomIndex = new Map();
const chemicals = ref([]);
let groups = [];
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
const env = ref({ temperature: 298, light: 50 });
const showLabels = ref(true);
let simulationTimeout = null;

onMounted(async () => {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, container.value.clientWidth / container.value.clientHeight, 0.1, 1000);
  camera.position.z = 30;
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(container.value.clientWidth, container.value.clientHeight);
  renderer.domElement.style.display = 'block';
  container.value.appendChild(renderer.domElement);
  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(container.value.clientWidth, container.value.clientHeight);
  labelRenderer.domElement.style.position = 'absolute';
  labelRenderer.domElement.style.top = '0px';
  labelRenderer.domElement.style.pointerEvents = 'none';
  container.value.appendChild(labelRenderer.domElement);
  controls = new OrbitControls(camera, renderer.domElement);
  worker.value = new Worker(new URL("../flower/simworker.js", import.meta.url), { type: 'module' });
  worker.value.postMessage({ type: 'init', data: { nodes: [], links: [] } });
  worker.value.onmessage = (event) => {
    const { type, nodes } = event.data || {};
    if (type === 'tick' && Array.isArray(nodes)) {
      for (const wn of nodes) {
        const loc = atomIndex.get(wn.id);
        if (loc && !isNaN(wn.x) && !isNaN(wn.y) && !isNaN(wn.z)) {
          loc.x = wn.x || 0;
          loc.y = wn.y || 0;
          loc.z = wn.z || 0;
        }
      }
      for (let i = 0; i < chemicals.value.length; i++) {
        if (chemicals.value[i] instanceof Chemical) {
          updateChemicalMesh(groups[i], chemicals.value[i]);
        }
      }
      clearTimeout(simulationTimeout);
      simulationTimeout = setTimeout(() => {
        worker.value.postMessage({ type: 'stop' });
      }, 10000);
    }
  };
  animate();
  window.addEventListener('resize', onResize);
  onResize();
});

onUnmounted(() => {
  window.removeEventListener('resize', onResize);
  if (worker.value) {
    worker.value.terminate();
    worker.value = null;
  }
  if (simulationTimeout) clearTimeout(simulationTimeout);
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
  atomIndex.clear();
  for (const chem of chemicals.value) {
    if (chem instanceof Chemical && chem.nodes.length >= 2 && chem.edges.length > 0) {
      for (const n of chem.nodes) {
        if (n && n.atomId !== undefined) {
          atomIndex.set(n.atomId, n);
        }
      }
    }
  }
}

function buildGlobalGraph() {
  const nodes = [];
  const links = [];
  for (const chem of chemicals.value) {
    if (!(chem instanceof Chemical) || chem.nodes.length < 2 || chem.edges.length === 0) continue;
    for (const n of chem.nodes) {
      if (n && n.atomId !== undefined && !isNaN(n.x) && !isNaN(n.y) && !isNaN(n.z)) {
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
    }
    for (const [s, t] of chem.edges) {
      const sn = chem.nodes[s];
      const tn = chem.nodes[t];
      if (sn && tn && sn.atomId !== undefined && tn.atomId !== undefined) {
        links.push({ source: sn.atomId, target: tn.atomId });
      }
    }
  }
  return { nodes, links };
}

function placeGroupNearOrigin(group) {
  const angle = groups.length * 0.618 * Math.PI * 2;
  const radius = 10 + groups.length % 5;
  group.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, (groups.length % 2 - 0.5) * 10);
}

function updateChemicalMesh(group, chem) {
  if (!(chem instanceof Chemical) || !group || chem.nodes.length < 2 || chem.edges.length === 0) return;
  while (group.children.length) {
    const child = group.children[0];
    group.remove(child);
    if (child.geometry) child.geometry.dispose();
    if (child.material) child.material.dispose();
  }
  const { positions, colors, indices } = chem.getMeshData();
  const nodeGeometry = new THREE.BufferGeometry();
  nodeGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  nodeGeometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const nodeMaterial = new THREE.PointsMaterial({ vertexColors: true, size: 0.7 });
  const points = new THREE.Points(nodeGeometry, nodeMaterial);
  group.add(points);
  const bondGeometry = new THREE.BufferGeometry();
  bondGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  bondGeometry.setIndex(indices);
  const bondMaterial = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
  const lines = new THREE.LineSegments(bondGeometry, bondMaterial);
  group.add(lines);
  if (showLabels.value) {
    let cx = 0, cy = 0, cz = 0;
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
    const molDiv = document.createElement('div');
    molDiv.className = 'label2d';
    molDiv.textContent = `Mol ${chem.id}`;
    const molLabel = new CSS2DObject(molDiv);
    molLabel.position.set(cx, cy, cz);
    group.add(molLabel);
    chem.nodes.forEach((n, i) => {
      if (!n) return;
      const labelData = chem.getLabel(n);
      const div = document.createElement('div');
      div.className = 'atom-label';
      div.innerHTML = `
        ${labelData.type}
        <div class="valence-dots">
          ${Array(labelData.valence).fill().map((_, i) => `<span class="dot ${i < labelData.usedValence ? 'filled' : ''}"></span>`).join('')}
        </div>
        <div class="charge-indicator">
          ${labelData.charge > 0 ? '+' : labelData.charge < 0 ? '−' : ''}
        </div>
      `;
      const [r, g, b] = chem.getNodeColor(n);
      div.style.backgroundColor = `rgba(${r * 255}, ${g * 255}, ${b * 255}, 0.7)`;
      div.style.color = (r * 0.299 + g * 0.587 + b * 0.114) > 0.5 ? '#000' : '#fff';
      const label = new CSS2DObject(div);
      label.position.set((n.x || 0) + 0.5, n.y || 0, n.z || 0);
      group.add(label);
    });
  }
}

function toggleLabels() {
  showLabels.value = !showLabels.value;
  for (let i = 0; i < chemicals.value.length; i++) {
    if (chemicals.value[i] instanceof Chemical) {
      updateChemicalMesh(groups[i], chemicals.value[i]);
    }
  }
}

function reindexMoleculeIds() {
  chemicals.value = chemicals.value.filter(
    (c) => c instanceof Chemical && c.nodes.length >= 2 && c.edges.length > 0 && c.nodes.every(n => n && n.atomId !== undefined)
  );
  chemicals.value.forEach((c, i) => (c.id = i));
}

function addChemicalToScene(chem) {
  if (!(chem instanceof Chemical) || chem.nodes.length < 2 || chem.edges.length === 0 || chem.nodes.some(n => !n || n.atomId === undefined)) return;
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
    clearTimeout(simulationTimeout);
    simulationTimeout = setTimeout(() => {
      worker.value.postMessage({ type: 'stop' });
    }, 10000);
  }
}

function splitAndAdd(chem) {
  if (!(chem instanceof Chemical) || chem.nodes.length < 2 || chem.edges.length === 0 || chem.nodes.some(n => !n || n.atomId === undefined)) return;
  const frags = chem.getFragments();
  if (frags.length <= 1 && chem.nodes.length >= 2 && chem.edges.length > 0) {
    addChemicalToScene(chem);
    return;
  }
  frags.forEach((frag, idx) => {
    const newChem = Chemical.fromFragment(idx, chem.nodes, frag, chem.edges);
    if (newChem instanceof Chemical && newChem.nodes.length >= 2 && newChem.edges.length > 0) {
      addChemicalToScene(newChem);
    }
  });
  reindexMoleculeIds();
}

function generateChemical() {
  const chem = new Chemical(chemicals.value.length, []);
  chem.generateRandom(6 + (chemicals.value.length % 4));
  splitAndAdd(chem);
}

function reactCompatible() {
  if (chemicals.value.length < 2) return;
  const chemList = chemicals.value.filter(
    (c) => c instanceof Chemical && c.nodes.length >= 2 && c.edges.length > 0 && c.nodes.every(n => n && n.atomId !== undefined)
  );
  let chem1 = null, chem2 = null;
  for (let i = 0; i < chemList.length; i++) {
    for (let j = i + 1; j < chemList.length; j++) {
      if (chemList[i] && chemList[j] && chemList[i].canReactWith(chemList[j], env.value)) {
        chem1 = chemList[i];
        chem2 = chemList[j];
        break;
      }
    }
    if (chem1 && chem2) break;
  }
  if (!chem1 || !chem2) return;
  const idx1 = chemicals.value.findIndex((c) => c === chem1);
  const idx2 = chemicals.value.findIndex((c) => c === chem2);
  if (idx1 === -1 || idx2 === -1) return;
  const instructions = [];
  const reactiveNodes1 = chem1.nodes
    .map((n, i) => ({ n, i }))
    .filter(({ n }) => {
      if (!n) return false;
      const en = n.type / 255 * 4;
      const usedValence = chem1.edges
        .filter((e) => e[0] === n.id || e[1] === n.id)
        .reduce((sum, e) => sum + (e[2] + 1), 0);
      return en >= 1.5 && en <= 3.5 && usedValence < n.valence;
    });
  const reactiveNodes2 = chem2.nodes
    .map((n, i) => ({ n, i: i + chem1.nodes.length }))
    .filter(({ n }) => {
      if (!n) return false;
      const en = n.type / 255 * 4;
      const usedValence = chem2.edges
        .filter((e) => e[0] === n.id || e[1] === n.id)
        .reduce((sum, e) => sum + (e[2] + 1), 0);
      return en >= 1.5 && en <= 3.5 && usedValence < n.valence;
    });
  const bondPairs = [];
  for (const n1 of reactiveNodes1) {
    for (const n2 of reactiveNodes2) {
      if (n1 && n2 && n1.i !== n2.i && n1.n && n2.n) {
        const enDiff = Math.abs((n1.n.type / 255 * 4) - (n2.n.type / 255 * 4));
        const chargeComp = Math.abs(n1.n.charge + n2.n.charge);
        bondPairs.push({ n1: n1.i, n2: n2.i, score: 1 / (1 + enDiff + chargeComp * 0.5) });
      }
    }
  }
  bondPairs.sort((a, b) => b.score - a.score);
  for (let i = 0; i < Math.min(3, bondPairs.length); i++) {
    instructions.push({
      code: OPCODES.FORM_BOND,
      params: { srcId: bondPairs[i].n1, dstId: bondPairs[i].n2, bondType: bondPairs[i].score > 0.7 ? 1 : 0 },
    });
  }
  const { products, bondsFormed, bondsBroken, energy } = chem1.reactWith(chem2, env.value, instructions);
  const toRemove = [idx1, idx2].sort((a, b) => b - a);
  toRemove.forEach((i) => {
    const group = groups[i];
    if (group) {
      while (group.children.length) {
        const child = group.children[0];
        group.remove(child);
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      }
      scene.remove(group);
      groups.splice(i, 1);
    }
    chemicals.value.splice(i, 1);
  });
  const main = products[0];
  if (main instanceof Chemical && main.nodes.length >= 2 && main.edges.length > 0 && main.nodes.every(n => n && n.atomId !== undefined)) {
    addChemicalToScene(main);
  }
  const byproducts = [];
  for (let i = 1; i < products.length; i++) {
    const p = products[i];
    if (p instanceof Chemical && p.nodes.length >= 2 && p.edges.length > 0 && p.nodes.every(n => n && n.atomId !== undefined)) {
      addChemicalToScene(p);
      byproducts.push(p);
    }
  }
  reindexMoleculeIds();
  reactionDetails.value = {
    chem1: idx1,
    chem2: idx2,
    mainProductId: main && main instanceof Chemical ? chemicals.value.find((c) => c === main)?.id ?? null : null,
    mainProductAtoms: main && main instanceof Chemical ? main.nodes.length : 0,
    byproducts: byproducts.map((bp) => ({ id: bp.id, atoms: bp.nodes.length })),
    bondsFormed,
    bondsBroken,
    energy,
  };
  reactionPanel.value = !!main && main.nodes.length >= 2 && main.edges.length > 0;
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
    clearTimeout(simulationTimeout);
    simulationTimeout = setTimeout(() => {
      worker.value.postMessage({ type: 'stop' });
    }, 10000);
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
  reactionPanel.value = false;
  rebuildAtomIndex();
  if (worker.value) worker.value.postMessage({ type: 'update', data: { nodes: [], links: [] } });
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
.label {
  font-size: 10px;
  color: #fff;
  padding: 2px 6px;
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
  line-height: 10px;
  padding: 2px 4px;
  border-radius: 3px;
  text-align: left;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 4px;
}
.valence-dots {
  display: flex;
  gap: 2px;
}
.dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  border: 1px solid #fff;
  background: transparent;
}
.dot.filled {
  background: #fff;
}
.charge-indicator {
  font-size: 6px;
  color: #fff;
}
.slider {
  accent-color: #4caf50;
}
</style>
