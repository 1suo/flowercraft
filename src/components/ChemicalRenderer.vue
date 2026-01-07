<template>
  <div class="chemical-designer flex h-full overflow-hidden bg-void relative">
    <!-- Left Sidebar: Chemical Context -->
    <div class="w-72 border-r border-glass-border flex flex-col bg-black/40 backdrop-blur-md z-20 overflow-hidden shadow-2xl">
      <div class="p-4 border-b border-glass-border bg-white/5 flex justify-between items-center shrink-0">
        <h3 class="text-xs font-black text-gray-400 uppercase tracking-widest">Chemical Context</h3>
        <Badge variant="glass" size="sm">{{ chemicals.length }} Types</Badge>
      </div>

      <!-- Context Stats Summary -->
      <div class="p-4 border-b border-glass-border bg-white/5 space-y-3 shrink-0">
        <div class="grid grid-cols-2 gap-2">
          <div class="stat-box">
            <span class="stat-label">TOTAL MASS</span>
            <span class="stat-value text-primary-500">{{ contextStats.totalMass }}</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">AVG STABILITY</span>
            <span class="stat-value text-purple-400">{{ (contextStats.avgStability * 100).toFixed(0) }}%</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">POLARITY</span>
            <span class="stat-value text-blue-400">{{ contextStats.avgPolarity.toFixed(2) }}</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">REACTIVITY</span>
            <span class="stat-value text-red-400">{{ contextStats.avgReactivity.toFixed(2) }}</span>
          </div>
        </div>
      </div>

      <!-- Molecule List -->
      <div class="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-2">
        <div 
          v-for="(chem, idx) in chemicals" 
          :key="idx"
          class="molecule-card group p-3 rounded-2xl bg-white/5 border border-white/5 hover:border-primary-500/30 transition-all duration-300 relative"
          :class="{ 'active': selectedChemIdx === idx }"
          @click="selectedChemIdx = idx"
        >
          <div class="flex justify-between items-start mb-2">
            <div class="flex flex-col">
              <span class="text-[10px] font-black text-primary-500 uppercase leading-none mb-1">{{ chem.deriveMolecularProperties().notation0 }}</span>
              <span class="text-[8px] text-gray-500 font-mono">{{ chem.id }}</span>
            </div>
            <div class="flex items-center gap-1.5">
               <span class="text-[10px] font-black text-white">x{{ Math.round(moleculeAmounts[idx] || 1) }}</span>
               <button @click.stop="removeChemical(idx)" class="opacity-0 group-hover:opacity-100 text-red-500 hover:text-red-400 transition-opacity">
                 <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                   <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                 </svg>
               </button>
            </div>
          </div>
          
          <!-- Mini Stats Sparkline-like -->
          <div class="flex gap-1 h-1 rounded-full overflow-hidden bg-black/40">
            <div class="h-full bg-primary-500" :style="{ width: (chem.deriveMolecularProperties().stability * 100) + '%' }"></div>
            <div class="h-full bg-red-500" :style="{ width: (chem.deriveMolecularProperties().reactivity * 100) + '%' }"></div>
          </div>
        </div>
        <div v-if="chemicals.length === 0" class="text-center py-10 text-[10px] text-gray-600 italic">
          No chemicals in context
        </div>
      </div>
    </div>

    <!-- Central Viewport -->
    <div class="flex-1 relative flex flex-col overflow-hidden">
      <!-- Top Bar: Simulation Controls -->
      <div class="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-3 z-30 pointer-events-auto bg-black/60 backdrop-blur-xl px-6 py-3 rounded-[2rem] border border-white/10 shadow-glass">
        <div class="flex items-center gap-2 border-r border-white/10 pr-4 mr-1">
          <span class="text-[10px] font-black text-gray-500 uppercase tracking-widest">Temp</span>
          <input type="range" v-model.number="env.temperature" min="200" max="500" step="10" class="slider w-24 h-1" />
          <span class="text-[10px] font-bold text-primary-500 w-8">{{ env.temperature }}K</span>
        </div>
        
        <div class="flex gap-2">
          <Button variant="primary" size="sm" @click="reactAllCompatible">
            <span class="mr-1">⚡</span> React
          </Button>
          <Button variant="outline" size="sm" @click="cleanEverything">
            Clean
          </Button>
          <Button variant="glass" size="sm" @click="toggleLabels">
            {{ showLabels === 0 ? "Labels Off" : showLabels === 1 ? "Molecules" : "Atoms" }}
          </Button>
        </div>
      </div>

      <!-- Live 3D Canvas -->
      <div ref="container" class="absolute inset-0 w-full h-full overflow-hidden cursor-crosshair"></div>

      <!-- Analysis Insights Overlay -->
      <div v-if="insights.length > 0" class="absolute bottom-6 left-1/2 -translate-x-1/2 w-full max-w-lg z-30 pointer-events-none">
        <div class="flex flex-wrap justify-center gap-2">
          <TransitionGroup name="list">
            <Badge v-for="(insight, idx) in insights.slice(0, 3)" :key="idx" variant="glass" class="pointer-events-auto shadow-lg animate-in slide-in-from-bottom duration-500">
              {{ insight.message }}
            </Badge>
          </TransitionGroup>
        </div>
      </div>
    </div>

    <!-- Right Sidebar: Designer -->
    <div class="w-80 border-l border-glass-border flex flex-col bg-black/40 backdrop-blur-md z-20 overflow-hidden shadow-2xl">
      <div class="p-4 border-b border-glass-border bg-white/5 shrink-0">
        <h3 class="text-xs font-black text-gray-400 uppercase tracking-widest">Molecule Factory</h3>
      </div>

      <div class="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-6">
        <!-- Add Preset / Random -->
        <div class="space-y-3">
          <span class="text-[10px] font-black text-gray-500 uppercase tracking-widest">Quick Actions</span>
          <div class="grid grid-cols-2 gap-2">
            <Button variant="glass" size="sm" @click="generateChemical">+Random</Button>
            <Button variant="glass" size="sm" @click="addTenChemicals">+10 Mix</Button>
          </div>
        </div>

        <!-- Add Exact Atom -->
        <div class="space-y-4 pt-4 border-t border-white/5">
          <span class="text-[10px] font-black text-gray-500 uppercase tracking-widest">Design Exact Atom</span>
          
          <div class="space-y-3 bg-white/5 p-4 rounded-2xl border border-white/5">
            <div class="space-y-1.5">
              <div class="flex justify-between">
                <span class="text-[9px] text-gray-400 uppercase">Valence (1-4)</span>
                <span class="text-[9px] text-primary-500">{{ newAtom.valence }}</span>
              </div>
              <input type="range" v-model.number="newAtom.valence" min="1" max="4" step="1" class="slider w-full h-1" />
            </div>

            <div class="space-y-1.5">
              <div class="flex justify-between">
                <span class="text-[9px] text-gray-400 uppercase">Electronegativity</span>
                <span class="text-[9px] text-primary-500">{{ (newAtom.en / 15 * 3.5).toFixed(2) }}</span>
              </div>
              <input type="range" v-model.number="newAtom.en" min="0" max="15" step="1" class="slider w-full h-1" />
            </div>

            <div class="space-y-1.5">
              <div class="flex justify-between">
                <span class="text-[9px] text-gray-400 uppercase">Atomic Radius</span>
                <span class="text-[9px] text-primary-500">{{ (1.0 + newAtom.radius * 0.5).toFixed(2) }}</span>
              </div>
              <input type="range" v-model.number="newAtom.radius" min="0" max="3" step="1" class="slider w-full h-1" />
            </div>

            <Button variant="accent" size="sm" className="w-full mt-2" @click="addExactAtom">
              Inject Atom
            </Button>
          </div>
        </div>

        <!-- Add by Notation -->
        <div class="space-y-3 pt-4 border-t border-white/5">
          <span class="text-[10px] font-black text-gray-500 uppercase tracking-widest">Topological Injection</span>
          <div class="flex flex-col gap-2">
            <input 
              v-model="notationInput" 
              placeholder="e.g. AdAd[1]Ad[1]" 
              class="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-[10px] font-mono text-white focus:border-primary-500 outline-none transition-colors"
            />
            <Button variant="secondary" size="sm" @click="addByNotation">Build from Notation</Button>
          </div>
        </div>

        <!-- Selected Chemical Inspector -->
        <Transition name="fade">
          <div v-if="selectedChem" class="space-y-3 pt-6 border-t border-white/10">
            <div class="flex items-center gap-2">
              <div class="w-2 h-2 rounded-full bg-primary-500 animate-pulse"></div>
              <span class="text-[10px] font-black text-white uppercase tracking-widest italic">Live Inspector</span>
            </div>
            
            <div class="bg-primary-500/5 border border-primary-500/20 p-4 rounded-3xl space-y-4 backdrop-blur-xl">
              <div class="flex justify-between items-center">
                <h4 class="text-xs font-black text-white uppercase tracking-tight">{{ selectedChem.deriveMolecularProperties().notation0 }}</h4>
                <Badge variant="common" size="sm">{{ selectedChem.nodes.length }} Atoms</Badge>
              </div>

              <div class="space-y-3">
                <div v-for="(val, label) in inspectorProps" :key="label" class="space-y-1">
                  <div class="flex justify-between text-[8px] uppercase font-black">
                    <span class="text-gray-500">{{ label }}</span>
                    <span class="text-primary-400">{{ val.toFixed ? val.toFixed(2) : val }}</span>
                  </div>
                  <div class="h-1 bg-white/5 rounded-full overflow-hidden">
                    <div class="h-full bg-primary-500/40" :style="{ width: (Math.min(1, val) * 100) + '%' }"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Transition>
      </div>
    </div>

    <!-- Reaction Details Toast -->
    <Transition name="slide-up">
      <div 
        v-if="reactionPanel" 
        class="fixed bottom-24 right-8 w-80 bg-glass-bg border border-glass-border backdrop-blur-glass p-4 rounded-[2rem] shadow-2xl z-50 pointer-events-auto"
      >
        <div class="flex justify-between items-center mb-2">
          <span class="text-[10px] font-black text-orange-500 uppercase tracking-widest animate-pulse">Transformation Complete</span>
          <button @click="reactionPanel = false" class="text-gray-500 hover:text-white transition-colors">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div class="space-y-2">
          <p class="text-xs text-white leading-tight">
            {{ reactionDetails.type }}: 
            <span class="text-primary-500 font-bold">Mol {{ reactionDetails.chem1 }}</span> 
            <span v-if="reactionDetails.chem2 !== 'self'"> + </span>
            <span v-if="reactionDetails.chem2 !== 'self'" class="text-primary-500 font-bold">Mol {{ reactionDetails.chem2 }}</span>
          </p>
          <div class="grid grid-cols-2 gap-2 mt-3 pt-2 border-t border-white/5">
            <div class="text-[8px] flex flex-col uppercase">
              <span class="text-gray-500">Stability Δ</span>
              <span :class="reactionDetails.stabilityDelta >= 0 ? 'text-primary-500' : 'text-red-500'">
                {{ reactionDetails.stabilityDelta >= 0 ? '+' : '' }}{{ reactionDetails.stabilityDelta }}
              </span>
            </div>
            <div class="text-[8px] flex flex-col uppercase text-right">
              <span class="text-gray-500">Energy Δ</span>
              <span class="text-orange-400">{{ reactionDetails.energyDelta }}</span>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref, computed, reactive, watch } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  CSS2DRenderer,
  CSS2DObject,
} from "three/addons/renderers/CSS2DRenderer.js";
import { Chemical, ACTIVE_SCHEME } from "../flower/chemical.js";
import { Button, Card, Badge } from "./ui";

const container = ref(null);
let scene, camera, renderer, labelRenderer, controls;
const worker = ref(null);
let atomIndex = new Map();
const chemicals = ref([]);
const moleculeAmounts = ref({}); // Index -> amount
const selectedChemIdx = ref(null);

const notationInput = ref("");
const newAtom = reactive({
  valence: 4,
  en: 8,
  radius: 1
});

const env = ref({ temperature: 298 });
const showLabels = ref(2); // 0: off, 1: molecular, 2: atomic
let simulationTimeout = null;

const contextStats = computed(() => {
  let totalMass = 0;
  let totalStability = 0;
  let totalReactivity = 0;
  let totalPolarity = 0;
  
  chemicals.value.forEach((c, idx) => {
    const p = c.deriveMolecularProperties();
    const w = moleculeAmounts.value[idx] || 1;
    totalMass += p.size * w;
    totalStability += p.stability * w;
    totalReactivity += p.reactivity * w;
    totalPolarity += p.polarity * w;
  });

  const count = Math.max(1, chemicals.value.length);
  const totalItems = Math.max(1, Object.values(moleculeAmounts.value).reduce((a, b) => a + b, 0));

  return {
    totalMass,
    avgStability: totalStability / totalItems,
    avgReactivity: totalReactivity / totalItems,
    avgPolarity: totalPolarity / totalItems
  };
});

const selectedChem = computed(() => {
  if (selectedChemIdx.value !== null) return chemicals.value[selectedChemIdx.value];
  return null;
});

const inspectorProps = computed(() => {
  if (!selectedChem.value) return {};
  const p = selectedChem.value.deriveMolecularProperties();
  return {
    'Stability': p.stability,
    'Reactivity': p.reactivity,
    'Polarity': p.polarity,
    'Energy': p.energyDensity,
    'Viscosity': p.viscosity || 0,
    'Stiffness': p.stiffness || 0
  };
});

const insights = ref([]);
const reactionPanel = ref(false);
const reactionDetails = ref({
  type: "",
  chem1: null,
  chem2: null,
  stabilityDelta: 0,
  energyDelta: 0
});

onMounted(async () => {
  scene = new THREE.Scene();
  scene.background = null;
  camera = new THREE.PerspectiveCamera(
    75,
    container.value.clientWidth / container.value.clientHeight,
    0.1,
    10000,
  );
  camera.position.z = 50;
  
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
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
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;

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
        updateChemicalMesh(groups[i], chemicals.value[i]);
      }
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

let groups = [];

function rebuildAtomIndex() {
  atomIndex.clear();
  for (const chem of chemicals.value) {
    for (const n of chem.nodes) {
      if (n && n.atomId !== undefined) {
        atomIndex.set(n.atomId, n);
      }
    }
  }
}

function updateSimulation() {
  if (worker.value) {
    const g = buildGlobalGraph();
    worker.value.postMessage({
      type: "update",
      data: {
        nodes: g.nodes,
        links: g.links,
      },
    });
  }
}

function buildGlobalGraph() {
  const nodes = [];
  const links = [];
  for (const chem of chemicals.value) {
    const stiffness = chem.deriveMolecularProperties().stiffness || 0;
    for (const n of chem.nodes) {
      nodes.push({
        id: n.atomId,
        x: n.x || 0,
        y: n.y || 0,
        z: n.z || 0,
        stiffness: stiffness,
        size: Chemical.extractRadius(n.type),
      });
    }
    for (const [s, t, bondType] of chem.edges) {
      const sn = chem.nodes[s];
      const tn = chem.nodes[t];
      if (sn && tn) {
        links.push({
          source: sn.atomId,
          target: tn.atomId,
        });
      }
    }
  }
  return { nodes, links };
}

function updateChemicalMesh(group, chem) {
  if (!group || !chem || chem.nodes.length < 1) return;
  
  // Basic optimization: don't redraw if no changes, but Three.js needs updates
  // For this designer, we'll redraw simple meshes
  while (group.children.length) {
    const child = group.children[0];
    group.remove(child);
    if (child.geometry) child.geometry.dispose();
    if (child.material) child.material.dispose();
  }

  const positions = new Float32Array(chem.nodes.length * 3);
  const colors = new Float32Array(chem.nodes.length * 3);
  
  chem.nodes.forEach((n, i) => {
    positions[i * 3] = n.x || 0;
    positions[i * 3 + 1] = n.y || 0;
    positions[i * 3 + 2] = n.z || 0;
    const [r, g, b] = Chemical.getNodeColor(n);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  });

  const nodeGeometry = new THREE.BufferGeometry();
  nodeGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  nodeGeometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  
  const nodeMaterial = new THREE.PointsMaterial({
    vertexColors: true,
    size: 1.5,
    sizeAttenuation: true
  });
  
  group.add(new THREE.Points(nodeGeometry, nodeMaterial));

  if (chem.edges.length > 0) {
    const bondGeometry = new THREE.BufferGeometry();
    bondGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    bondGeometry.setIndex(chem.edges.map(e => [e[0], e[1]]).flat());
    const bondMaterial = new THREE.LineBasicMaterial({ color: 0x444444, transparent: true, opacity: 0.5 });
    group.add(new THREE.LineSegments(bondGeometry, bondMaterial));
  }

  // Atom Labels
  if (showLabels.value === 2) {
    chem.nodes.forEach((n) => {
      const div = document.createElement('div');
      div.className = 'atom-label-designer';
      div.textContent = Chemical.getAtomSymbol(n);
      const label = new CSS2DObject(div);
      label.position.set(n.x || 0, n.y || 0, n.z || 0);
      group.add(label);
    });
  }
}

function generateChemical() {
  const chem = new Chemical(`c_${Date.now()}`);
  chem.generateRandom(4 + Math.floor(Math.random() * 8));
  addChemicalToScene(chem);
}

function addTenChemicals() {
  for (let i = 0; i < 10; i++) generateChemical();
}

function addExactAtom() {
  const type = ((newAtom.radius << 6) | (newAtom.en << 2) | (newAtom.valence - 1)) & 0xFF;
  const chem = new Chemical(`atom_${Date.now()}`);
  chem.nodes = [{
    atomId: Math.floor(Math.random() * 1000000),
    type,
    id: 0,
    x: (Math.random() - 0.5) * 10,
    y: (Math.random() - 0.5) * 10,
    z: (Math.random() - 0.5) * 10
  }];
  chem.initTopology();
  addChemicalToScene(chem);
}

function addByNotation() {
  if (!notationInput.value) return;
  try {
    const chem = Chemical.fromNotation(notationInput.value);
    addChemicalToScene(chem);
    notationInput.value = "";
  } catch (e) {
    console.error("Invalid notation");
  }
}

function addChemicalToScene(chem) {
  chemicals.value.push(chem);
  moleculeAmounts.value[chemicals.value.length - 1] = 1;
  const group = new THREE.Group();
  scene.add(group);
  groups.push(group);
  rebuildAtomIndex();
  updateSimulation();
  runAnalysis();
}

function removeChemical(idx) {
  scene.remove(groups[idx]);
  groups.splice(idx, 1);
  chemicals.value.splice(idx, 1);
  rebuildAtomIndex();
  updateSimulation();
  runAnalysis();
}

function reactAllCompatible() {
  if (chemicals.value.length < 2) return;
  
  // Pick two random for now to simulate collision
  const i = Math.floor(Math.random() * chemicals.value.length);
  let j = Math.floor(Math.random() * chemicals.value.length);
  while (i === j) j = Math.floor(Math.random() * chemicals.value.length);

  const chem1 = chemicals.value[i];
  const chem2 = chemicals.value[j];

  const res = chem1.reactWith(chem2, { temperature: env.value.temperature });
  
  if (res.thermodynamics) {
    reactionDetails.value = {
      type: res.thermodynamics.type,
      chem1: chem1.id,
      chem2: chem2.id,
      stabilityDelta: res.thermodynamics.stabilityDelta,
      energyDelta: res.thermodynamics.energyDelta
    };
    reactionPanel.value = true;

    // Update state: remove parents, add products
    const toRemove = [i, j].sort((a, b) => b - a);
    toRemove.forEach(idx => {
      scene.remove(groups[idx]);
      groups.splice(idx, 1);
      chemicals.value.splice(idx, 1);
    });

    res.products.forEach(p => addChemicalToScene(p));
  }
}

function cleanEverything() {
  groups.forEach(g => scene.remove(g));
  groups = [];
  chemicals.value = [];
  moleculeAmounts.value = {};
  rebuildAtomIndex();
  updateSimulation();
}

function runAnalysis() {
  if (chemicals.value.length === 0) {
    insights.value = [];
    return;
  }
  
  const stats = contextStats.value;
  const newInsights = [];
  
  if (stats.avgStability > 0.8) newInsights.push({ message: "System reaching stable equilibrium" });
  if (stats.avgReactivity > 0.6) newInsights.push({ message: "High metabolic potential detected" });
  if (stats.totalMass > 100) newInsights.push({ message: "Context complexity increasing" });
  
  insights.value = newInsights;
}

function toggleLabels() {
  showLabels.value = (showLabels.value + 1) % 3;
}

function animate() {
  requestAnimationFrame(animate);
  if (controls) controls.update();
  if (renderer && scene && camera) renderer.render(scene, camera);
  if (labelRenderer && scene && camera) labelRenderer.render(scene, camera);
}
</script>

<style scoped>
.chemical-designer {
  @apply w-full h-full rounded-[2rem] border border-glass-border shadow-glass overflow-hidden;
}

.stat-box {
  @apply bg-black/40 p-2 rounded-xl border border-white/5 flex flex-col;
}

.stat-label {
  @apply text-[7px] text-gray-500 font-black uppercase tracking-tighter mb-0.5;
}

.stat-value {
  @apply text-xs font-black font-mono;
}

.molecule-card {
  @apply cursor-pointer;
}

.molecule-card.active {
  @apply bg-primary-500/10 border-primary-500/40;
}

.custom-scrollbar::-webkit-scrollbar { width: 4px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 2px; }

.slider {
  @apply appearance-none bg-dark-700 rounded-full outline-none;
}
.slider::-webkit-slider-thumb {
  @apply appearance-none w-3 h-3 bg-primary-500 rounded-full cursor-pointer shadow-glow-green;
}

.atom-label-designer {
  @apply text-[8px] font-black text-white/60 font-mono pointer-events-none;
  text-shadow: 0 0 4px rgba(0,0,0,0.8);
}

.fade-enter-active, .fade-leave-active { transition: opacity 0.3s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

.slide-up-enter-active, .slide-up-leave-active { transition: all 0.4s cubic-bezier(0.16, 1, 0.3, 1); }
.slide-up-enter-from { transform: translateY(20px); opacity: 0; }
.slide-up-leave-to { transform: translateY(20px); opacity: 0; }

.list-enter-active, .list-leave-active { transition: all 0.5s ease; }
.list-enter-from, .list-leave-to { opacity: 0; transform: translateY(10px); }
</style>