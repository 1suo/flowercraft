<template>
  <div class="relative w-full h-full overflow-hidden">
    <div
      class="absolute top-4 left-4 flex flex-col gap-2 z-10 pointer-events-auto"
    >
      <div class="flex flex-wrap gap-2 items-center">
        <button class="btn btn-xs" @click="generateChemical">+1</button>
        <button class="btn btn-xs" @click="addTenChemicals">+10</button>
        <button class="btn btn-xs" @click="reactAllCompatible">React</button>
        <!-- <button class="btn btn-xs" @click="updateWorker">Sim</button> -->
        <button class="btn btn-xs" @click="toggleLabels">
          Labels:
          {{
            showLabels === 0 ? "Off" : showLabels === 1 ? "Molecule" : "Atoms"
          }}
        </button>
        <button class="btn btn-xs" @click="cleanEverything">Clean</button>
      </div>
      <div class="flex flex-col gap-1">
        <div class="flex items-center gap-2">
          <label class="label">Temp (K): {{ env.temperature }}</label>
          <input
            type="range"
            v-model.number="env.temperature"
            min="200"
            max="500"
            step="10"
            class="slider w-32"
          />
        </div>
        <div class="flex items-center gap-2">
          <!-- <label class="label">Light (%): {{ env.light }}</label> -->
          <!-- <input -->
          <!--   type="range" -->
          <!--   v-model.number="env.light" -->
          <!--   min="0" -->
          <!--   max="100" -->
          <!--   step="5" -->
          <!--   class="slider w-32" -->
          <!-- /> -->
        </div>
	<!-- <div class="text-xs max-h-40 overflow-auto"> {{ chemicalContext }}</div> -->
      </div>
    </div>
    <div
      v-if="reactionPanel"
      class="absolute bottom-4 left-4 bg-dark-900 p-3 rounded-lg text-white text-xs w-80 z-10 pointer-events-auto"
    >
      <p class="text-sm">
        Reaction:
        {{
          reactionDetails.chem2 === "self"
            ? `Mol ${reactionDetails.chem1} (decay)`
            : `Mol ${reactionDetails.chem1} + Mol ${reactionDetails.chem2}`
        }}
        → Mol {{ reactionDetails.mainProductId }} ({{
          reactionDetails.mainProductAtoms
        }}
        atoms)
      </p>
      <p>
        Byproducts:
        {{
          reactionDetails.byproducts.length
            ? reactionDetails.byproducts
                .map((bp) => `Mol ${bp.id} (${bp.atoms} atoms)`)
                .join(", ")
            : "None"
        }}
      </p>
      <p>
        Bonds: +{{ reactionDetails.bondsFormed }} / -{{
          reactionDetails.bondsBroken
        }}
        | Energy: {{ reactionDetails.energy.toFixed(3) }}
      </p>
      <button class="btn btn-xs mt-2" @click="reactionPanel = false">
        Dismiss
      </button>
    </div>
    <div
      ref="container"
      class="absolute inset-0 w-full h-full overflow-hidden"
    ></div>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref, computed } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  CSS2DRenderer,
  CSS2DObject,
} from "three/addons/renderers/CSS2DRenderer.js";
import { Chemical, OPCODES } from "../flower/chemical.js";

const container = ref(null);
let scene, camera, renderer, labelRenderer, controls;
const worker = ref(null);
let atomIndex = new Map();
const chemicals = ref([]);
const chemicalContext = ref({});

const getCellChemicalContext = (() => {
  const context = {
    totalMolecules: chemicals.value.length,
    totalReactiveMolecules: 0,
    moleculeTypes: new Map(), // type => count
    maxEnergyMolecule: null,
    minEnergyMolecule: null,
    averagePolarity: 0,
    totalCharge: 0,
    molecules: [],
  };

  let polaritySum = 0;

  for (const chem of chemicals.value) {
    // Collect molecule-level properties
    const props = {
      id: chem.id,
      formula: chem.getFormula(),       // your notation function
      mass: chem.getMass(),             // molecular mass
      polarity: chem.getPolarity(),     // polarity/electron distribution
      energy: chem.getTotalBondEnergy(),// sum of bond energies
      reactiveSites: chem.getReactiveSiteCount(),
      charge: chem.getNetCharge(),
    };

    // Track max/min energy molecules
    if (!context.maxEnergyMolecule || props.energy > context.maxEnergyMolecule.energy)
      context.maxEnergyMolecule = props;
    if (!context.minEnergyMolecule || props.energy < context.minEnergyMolecule.energy)
      context.minEnergyMolecule = props;

    // Track types count
    const type = chem.type || 'unknown';
    context.moleculeTypes.set(type, (context.moleculeTypes.get(type) || 0) + 1);

    // Track reactive molecules
    if (props.reactiveSites > 0) context.totalReactiveMolecules++;

    polaritySum += props.polarity;
    context.totalCharge += props.charge;
    context.molecules.push(props);
  }

  context.averagePolarity = polaritySum / chemicals.value.length;

  chemicalContext.value = context;
})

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
const showLabels = ref(2); // 0: off, 1: molecular, 2: atomic
let simulationTimeout = null;

onMounted(async () => {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(
    75,
    container.value.clientWidth / container.value.clientHeight,
    0.1,
    10000,
  );
  camera.position.z = 30;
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
        worker.value.postMessage({ type: "stop" });
      }, 10000);
    }
  };
  animate();
  window.addEventListener("resize", onResize);
  onResize();
  addTenChemicals();
});

onUnmounted(() => {
  window.removeEventListener("resize", onResize);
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
    if (chem instanceof Chemical && chem.nodes.length >= 1) {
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
    if (!(chem instanceof Chemical) || chem.nodes.length < 1) continue;
    for (const n of chem.nodes) {
      if (n && n.atomId !== undefined) {
        nodes.push({
          id: n.atomId,
          x: n.x || ((n.id % 3) - 1) * 5,
          y: n.y || ((Math.floor(n.id / 3) % 3) - 1) * 5,
          z: n.z || ((Math.floor(n.id / 9) % 3) - 1) * 5,
          vx: 0,
          vy: 0,
          vz: 0,
          fx: n.fx || null,
          fy: n.fy || null,
          fz: n.fz || null,
          size: Chemical.extractRadius(n.type),
        });
      }
    }
    for (const [s, t, bondType] of chem.edges) {
      const sn = chem.nodes[s];
      const tn = chem.nodes[t];
      if (sn && tn && sn.atomId !== undefined && tn.atomId !== undefined) {
        links.push({
          source: sn.atomId,
          target: tn.atomId,
          strength: (bondType + 1) * 0.5,
        });
      }
    }
  }
  return { nodes, links };
}

function placeGroupNearOrigin(group) {
  const angle = groups.length * 0.618 * Math.PI * 2;
  const radius = 10 + (groups.length % 5);
  group.position.set(
    Math.cos(angle) * radius,
    Math.sin(angle) * radius,
    ((groups.length % 2) - 0.5) * 10,
  );
}

function updateChemicalMesh(group, chem) {
  if (!(chem instanceof Chemical) || !group || chem.nodes.length < 1) return;
  while (group.children.length) {
    const child = group.children[0];
    group.remove(child);
    if (child.geometry) child.geometry.dispose();
    if (child.material) child.material.dispose();
  }
  const meshData = chem.getMeshData();
  const nodeGeometry = new THREE.BufferGeometry();
  const positions = new Float32Array(chem.nodes.length * 3);
  const colors = new Float32Array(chem.nodes.length * 3);
  const sizes = new Float32Array(chem.nodes.length);
  chem.nodes.forEach((fullNode, i) => {
    positions[i * 3] = fullNode.x || 0;
    positions[i * 3 + 1] = fullNode.y || 0;
    positions[i * 3 + 2] = fullNode.z || 0;
    const n = meshData.nodes[i];
    const [r, g, b] = Chemical.getNodeColor(n);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
    sizes[i] = Chemical.extractRadius(n.type) * 0.7;
  });
  nodeGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  nodeGeometry.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(colors, 3),
  );
  nodeGeometry.setAttribute("size", new THREE.Float32BufferAttribute(sizes, 1));
  const nodeMaterial = new THREE.PointsMaterial({
    vertexColors: true,
    sizeAttenuation: true,
    size: 0.7,
    transparent: true,
    opacity: 0.9,
  });
  const points = new THREE.Points(nodeGeometry, nodeMaterial);
  group.add(points);
  if (chem.edges.length > 0) {
    const bondGeometry = new THREE.BufferGeometry();
    bondGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    bondGeometry.setIndex(meshData.edges.map((e) => [e.a, e.b]).flat());
    const bondColors = new Float32Array(meshData.edges.length * 6);
    meshData.edges.forEach((e, i) => {
      const a = chem.nodes[e.a],
        b = chem.nodes[e.b];
      const enDiff = Math.abs(
        Chemical.extractEN(a.type) - Chemical.extractEN(b.type),
      );
      const color = enDiff > 0.5 ? [1, 0.5, 0.5] : [1, 1, 1];
      bondColors[i * 6] = color[0];
      bondColors[i * 6 + 1] = color[1];
      bondColors[i * 6 + 2] = color[2];
      bondColors[i * 6 + 3] = color[0];
      bondColors[i * 6 + 4] = color[1];
      bondColors[i * 6 + 5] = color[2];
    });
    bondGeometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(bondColors, 3),
    );
    const bondMaterial = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
    });
    const lines = new THREE.LineSegments(bondGeometry, bondMaterial);
    group.add(lines);
  }

  if (showLabels.value > 0) {
    if (showLabels.value === 1) {
      // Molecular Labels
      let cx = 0,
        cy = 0,
        cz = 0;
      if (chem.nodes && chem.nodes.length) {
        for (const n of chem.nodes) {
          if (n) {
            cx += n.x || 0;
            cy += n.y || 0;
            cz += n.z || 0;
          }
        }
        cx /= chem.nodes.length;
        cy /= chem.nodes.length;
        cz /= chem.nodes.length;
      }
      const molDiv = document.createElement("div");
      molDiv.className = "label2d";
      const molecularProps = chem.deriveMolecularProperties();
      // molDiv.innerHTML = `
        // <div>Formula: ${molecularProps.notation}</div>
        // <div>Polarity: ${molecularProps.polarity}</div>
        // <div>Stability: ${molecularProps.stability}</div>
        // <div>Groups: ${JSON.stringify( molecularProps.functionalGroups )}</div>
      // `;
      molDiv.innerHTML = JSON.stringify(molecularProps).split(",").join(",\n");
      const molLabel = new CSS2DObject(molDiv);
      molLabel.position.set(cx, cy, cz);
      group.add(molLabel);
    } else if (showLabels.value === 2) {
      // Atomic Labels
      (chem.nodes || []).forEach((n, i) => {
        if (!n) return;
        const labelData = chem.getAtomLabel(n) || {
          type: "[X]",
          charge: 0,
          valence: 0,
          usedValence: 0,
        };
        const div = document.createElement("div");
        div.className = "atom-label";
        div.innerHTML = `
          <div class="type-container">
            <span class="type">${labelData.type}</span>
            <sup class="charge-indicator">${
              labelData.charge !== 0
                ? (labelData.charge > 0 ? "+" : "−") + Math.abs(labelData.charge)
                : ""
            }</sup>
          </div>
          <div class="valence-dots">
            ${Array(labelData.valence || 0)
              .fill()
              .map(
                (_, i) =>
                  `<span class="dot ${
                    i < (labelData.usedValence || 0) ? "filled" : ""
                  }"></span>`,
              )
              .join("")}
          </div>
        `;
        const [r, g, b] = Chemical.getNodeColor(n);
        div.style.backgroundColor = "transparent";
        const typeContainer = div.querySelector(".type-container");
        typeContainer.style.backgroundColor = `rgba(${r * 255}, ${g * 255}, ${
          b * 255
        }, 0.7)`;
        typeContainer.style.color =
          r * 0.299 + g * 0.587 + b * 0.114 > 0.5 ? "#000" : "#fff";

        const label = new CSS2DObject(div);
        label.position.set((n.x || 0) + 0.5, n.y || 0, n.z || 0);
        group.add(label);
      });
    }
  }
}

function toggleLabels() {
  showLabels.value = (showLabels.value + 1) % 3;
  for (let i = 0; i < chemicals.value.length; i++) {
    if (chemicals.value[i] instanceof Chemical) {
      updateChemicalMesh(groups[i], chemicals.value[i]);
    }
  }
}

function reindexMoleculeIds() {
  chemicals.value = chemicals.value.filter(
    (c) =>
      c instanceof Chemical &&
      c.nodes.length >= 1 &&
      c.nodes.every((n) => n && n.atomId !== undefined),
  );
  chemicals.value.forEach((c, i) => (c.id = i));
}

function addChemicalToScene(chem) {
  if (
    !(chem instanceof Chemical) ||
    chem.nodes.length < 1 ||
    chem.nodes.some((n) => !n || n.atomId === undefined)
  )
    return;
  const group = new THREE.Group();
  updateChemicalMesh(group, chem);
  placeGroupNearOrigin(group);
  scene.add(group);
  groups.push(group);
  chemicals.value.push(chem);
  rebuildAtomIndex();
  // getCellChemicalContext();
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
      worker.value.postMessage({ type: "stop" });
    }, 10000);
  }
}

function splitAndAdd(chem) {
  if (
    !(chem instanceof Chemical) ||
    chem.nodes.length < 1 ||
    chem.nodes.some((n) => !n || n.atomId === undefined)
  )
    return;
  const frags = chem.getFragmentsFromGraph(chem.nodes, chem.edges);
  frags.forEach((frag, idx) => {
    const newChem = Chemical.fromFragment(idx, chem.nodes, frag, chem.edges);
    if (newChem instanceof Chemical && newChem.nodes.length >= 1) {
      addChemicalToScene(newChem);
    }
  });
  reindexMoleculeIds();
}

function generateChemical(num) {
  const chem = new Chemical(chemicals.value.length, []);
  chem.generateRandom(24);
  splitAndAdd(chem);
}

function addTenChemicals() {
  for (let i = 0; i < 10; i++) {
    const chem = new Chemical(chemicals.value.length, []);
    chem.generateRandom(4 + (chemicals.value.length % 3));
    splitAndAdd(chem);
  }
}

function reactAllCompatible() {
  const chemList = chemicals.value.filter(
    (c) =>
      c instanceof Chemical &&
      c.nodes.length >= 1 &&
      c.nodes.every((n) => n && n.atomId !== undefined),
  );

  const reacted = new Set();
  const productsAll = [];

  for (let i = 0; i < chemList.length; i++) {
    for (let j = i + 1; j < chemList.length; j++) {
      if (reacted.has(i) || reacted.has(j)) continue;
      const chem1 = chemList[i];
      const chem2 = chemList[j];

      if (chem1.canReactWith(chem2, env.value)) {
        const { products, bondsFormed, bondsBroken } = chem1.reactWith(
          chem2,
          env.value,
        );
        reacted.add(i);
        reacted.add(j);
        productsAll.push({ products, bondsFormed, bondsBroken, idx1: i, idx2: j });
      }
    }
  }

  // remove old groups
  const toRemove = [...reacted].sort((a, b) => b - a);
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

  // add products
  for (const { products } of productsAll) {
    const main = products.sort((a, b) => b.nodes.length - a.nodes.length)[0];
    if (
      main instanceof Chemical &&
      main.nodes.length >= 1 &&
      main.nodes.every((n) => n && n.atomId !== undefined)
    ) {
      addChemicalToScene(main);
    }
    for (const p of products.slice(1)) {
      if (
        p instanceof Chemical &&
        p.nodes.length >= 1 &&
        p.nodes.every((n) => n && n.atomId !== undefined)
      ) {
        addChemicalToScene(p);
      }
    }
  }

  reindexMoleculeIds();
  rebuildAtomIndex();
}

function updateWorker() {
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
      worker.value.postMessage({ type: "stop" });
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
  if (worker.value)
    worker.value.postMessage({
      type: "update",
      data: { nodes: [], links: [] },
    });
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
  max-width: 300px;
  max-height: 500px;
  overflow: auto;
  color: #fff;
  position: relative;
  top: -25px;
}
.label2d sub {
  font-size: 8px;
  vertical-align: sub;
}
.atom-label {
  font-size: 10px;
  line-height: 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  top: 5px;
  gap: 2px;
}
.type-container {
  padding: 2px 4px;
  border-radius: 3px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.charge-indicator {
  font-size: 8px;
  line-height: 8px;
}
.valence-dots {
  display: flex;
  gap: 2px;
  background: none;
}
.dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  border-color: #aaa;
  border-width: 1px;
  background: #000;
}
.dot.filled {
  background: #aaa;
}
.slider {
  accent-color: #4caf50;
}
</style>
