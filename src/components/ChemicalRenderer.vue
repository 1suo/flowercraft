<template>
  <div class="chemical-tab-layout flex h-full overflow-hidden bg-void relative">
    
    <!-- LEFT SIDEBAR: Molecule Builder (Sandbox) -->
    <div class="w-80 border-r border-glass-border flex flex-col bg-black/40 backdrop-blur-md z-20 overflow-hidden shadow-2xl">
      <div class="p-4 border-b border-glass-border bg-white/5 flex justify-between items-center shrink-0">
        <h3 class="text-xs font-black text-primary-500 uppercase tracking-widest">Molecule Builder</h3>
        <Badge variant="glass" size="sm">Sandbox</Badge>
      </div>

      <div class="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-6">
        <!-- Builder Stats -->
        <div class="space-y-3">
          <div class="flex justify-between items-center">
            <span class="text-[10px] font-black text-gray-500 uppercase">Construction State</span>
            <Badge v-if="sandboxChem.nodes.length" variant="rare" size="sm">{{ sandboxChem.nodes.length }} Atoms</Badge>
          </div>
          
          <div v-if="sandboxChem.nodes.length > 0" class="bg-primary-500/5 border border-primary-500/20 p-4 rounded-3xl space-y-3">
             <div class="flex justify-between text-[10px] font-black uppercase">
               <span class="text-gray-400">Formula</span>
               <span class="text-white">{{ sandboxChem.generateRationalNotation(0) }}</span>
             </div>
             <div class="flex justify-between text-[10px] font-black uppercase">
               <span class="text-gray-400">Stability</span>
               <span class="text-purple-400">{{ (sandboxChem.deriveMolecularProperties().stability * 100).toFixed(0) }}%</span>
             </div>
             <Button variant="primary" size="sm" className="w-full shadow-glow-green" @click="injectSandboxToMain">
               Inject to Context
             </Button>
             <Button variant="outline" size="sm" className="w-full text-red-400 border-red-900/30" @click="clearSandbox">
               Discard
             </Button>
          </div>
          <div v-else class="py-8 text-center border-2 border-dashed border-white/5 rounded-3xl">
            <p class="text-[10px] text-gray-600 italic">Add atoms to start building</p>
          </div>
        </div>

        <!-- Atom Designer -->
        <div class="space-y-4 pt-4 border-t border-white/5">
          <span class="text-[10px] font-black text-gray-500 uppercase tracking-widest">Atom Designer</span>
          
          <div class="space-y-4 bg-white/5 p-4 rounded-2xl border border-white/5">
            <div class="space-y-1.5">
              <div class="flex justify-between">
                <span class="text-[9px] text-gray-400 uppercase">Valence (Desired Bonds)</span>
                <span class="text-[9px] text-primary-500 font-bold">{{ newAtom.valence }}</span>
              </div>
              <input type="range" v-model.number="newAtom.valence" min="1" max="4" step="1" class="slider w-full" />
            </div>

            <div class="space-y-1.5">
              <div class="flex justify-between">
                <span class="text-[9px] text-gray-400 uppercase">Electronegativity (Pull)</span>
                <span class="text-[9px] text-blue-400 font-bold">{{ (newAtom.en / 15 * 3.5).toFixed(2) }}</span>
              </div>
              <input type="range" v-model.number="newAtom.en" min="0" max="15" step="1" class="slider w-full" />
            </div>

            <div class="space-y-1.5">
              <div class="flex justify-between">
                <span class="text-[9px] text-gray-400 uppercase">Atomic Radius (Space)</span>
                <span class="text-[9px] text-purple-400 font-bold">{{ (1.0 + newAtom.radius * 0.5).toFixed(2) }}</span>
              </div>
              <input type="range" v-model.number="newAtom.radius" min="0" max="3" step="1" class="slider w-full" />
            </div>

            <div class="flex gap-2">
              <Button variant="accent" size="sm" className="flex-1" @click="addAtomToSandbox">
                Add Atom
              </Button>
              <Button variant="ghost" size="sm" className="px-2" title="Satisfy all valences with simplest atoms" @click="satisfyValence">
                ✨
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- CENTER: Main 3D Viewport -->
    <div class="flex-1 relative flex flex-col overflow-hidden bg-void">
      <!-- Toolbar -->
      <div class="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-3 z-30 pointer-events-auto bg-black/60 backdrop-blur-xl px-6 py-3 rounded-[2rem] border border-white/10 shadow-glass">
        <div class="flex items-center gap-2 border-r border-white/10 pr-4">
          <span class="text-[9px] font-black text-gray-500 uppercase tracking-widest">Environment</span>
          <input type="range" v-model.number="env.temperature" min="200" max="500" step="10" class="slider w-20 h-1" />
          <span class="text-[10px] font-bold text-primary-500 w-8">{{ env.temperature }}K</span>
        </div>
        
        <div class="flex gap-2">
          <Button variant="primary" size="sm" @click="reactRandomPair">
            ⚡ React Pair
          </Button>
          <Button variant="ghost" size="sm" @click="cleanContext">
            Reset Soup
          </Button>
          <Button variant="glass" size="sm" @click="toggleLabels">
            {{ showLabels === 0 ? "No Labels" : showLabels === 1 ? "Molecules" : "Atoms" }}
          </Button>
        </div>
      </div>

      <!-- Live 3D Canvas -->
      <div ref="container" class="absolute inset-0 w-full h-full overflow-hidden"></div>

      <!-- Reaction Results Banner -->
      <Transition name="list">
        <div v-if="lastReaction" class="absolute bottom-24 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
          <Badge variant="glass" class="px-6 py-2 shadow-2xl border-primary-500/20 backdrop-blur-xl">
            <span class="text-orange-500 mr-2">{{ lastReaction.type }}:</span>
            <span class="text-white">{{ lastReaction.desc }}</span>
            <span class="ml-2 text-[10px]" :class="lastReaction.stabilityDelta >= 0 ? 'text-green-400' : 'text-red-400'">
              (S: {{ lastReaction.stabilityDelta >= 0 ? '+' : '' }}{{ lastReaction.stabilityDelta }})
            </span>
          </Badge>
        </div>
      </Transition>
    </div>

    <!-- RIGHT SIDEBAR: Context & Saved -->
    <div class="w-80 border-l border-glass-border flex flex-col bg-black/40 backdrop-blur-md z-20 overflow-hidden shadow-2xl">
      <div class="p-4 border-b border-glass-border bg-white/5 shrink-0">
        <h3 class="text-xs font-black text-gray-400 uppercase tracking-widest">Context Registry</h3>
      </div>

      <!-- Aggregated Context Stats -->
      <div class="p-4 bg-white/5 border-b border-white/5 grid grid-cols-2 gap-3">
        <div v-for="(stat, label) in contextStats" :key="label" class="flex flex-col">
          <span class="text-[8px] font-black text-gray-500 uppercase">{{ label }}</span>
          <span class="text-xs font-black text-white leading-tight">{{ stat }}</span>
        </div>
      </div>

      <!-- Molecule Context List -->
      <div class="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-2">
        <div 
          v-for="(molecule, idx) in contextMolecules" 
          :key="idx"
          class="context-item p-3 rounded-2xl bg-white/5 border border-white/5 hover:border-primary-500/30 transition-all cursor-pointer"
          :class="{ 'border-primary-500/50 bg-primary-500/5': selectedContextIdx === idx }"
          @click="selectedContextIdx = idx"
        >
          <div class="flex justify-between items-start mb-2">
            <div class="flex flex-col">
              <span class="text-[10px] font-black text-primary-500 uppercase truncate max-w-[140px]">{{ molecule.generateRationalNotation(0) }}</span>
              <span class="text-[8px] text-gray-500">ID: {{ molecule.id.split('_').pop() }}</span>
            </div>
            <div class="flex flex-col items-end gap-1">
               <button @click.stop="saveMolecule(molecule)" class="text-[8px] px-1.5 py-0.5 rounded bg-primary-500/20 text-primary-400 hover:bg-primary-500/40">SAVE</button>
               <button @click.stop="removeMolecule(idx)" class="text-[14px] leading-none text-gray-600 hover:text-red-500">&times;</button>
            </div>
          </div>
          <div class="flex gap-1">
            <Badge variant="glass" size="sm" class="bg-black/20">{{ molecule.nodes.length }} At</Badge>
            <Badge variant="glass" size="sm" class="bg-black/20 text-purple-400">{{ (molecule.deriveMolecularProperties().stability * 100).toFixed(0) }}% S</Badge>
          </div>
        </div>
        <div v-if="contextMolecules.length === 0" class="text-center py-12 text-[10px] text-gray-600 italic">
          Context soup is empty
        </div>
      </div>

      <!-- Saved Collection Mini Panel -->
      <div class="p-4 border-t border-white/10 bg-black/40 shrink-0">
        <span class="text-[9px] font-black text-gray-500 uppercase tracking-widest block mb-3">Saved Genetics</span>
        <div class="flex flex-wrap gap-1.5">
          <div 
            v-for="(saved, sIdx) in flowerStore.customChemicals" 
            :key="sIdx"
            class="w-8 h-8 rounded-lg bg-primary-500/10 border border-primary-500/20 flex items-center justify-center text-[10px] text-primary-500 font-black cursor-help relative group"
            :title="saved.notation"
          >
            {{ saved.notation.substring(0,2) }}
            <!-- Delete saved -->
            <button @click.stop="flowerStore.removeCustomChemical(sIdx)" class="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full text-white text-[8px] flex items-center justify-center opacity-0 group-hover:opacity-100">&times;</button>
          </div>
          <div v-if="flowerStore.customChemicals.length === 0" class="text-[9px] text-gray-700">Empty</div>
        </div>
      </div>
    </div>

  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref, computed, reactive, watch } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { Chemical, ACTIVE_SCHEME } from "../flower/chemical.js";
import { Button, Badge } from "./ui";
import { useFlowerStore } from "../store/flowerStore";

const flowerStore = useFlowerStore();

// --- STATE ---
const container = ref(null);
let scene, camera, renderer, labelRenderer, controls;
const worker = ref(null);
let atomIndex = new Map();

// Context State
const contextMolecules = ref([]);
const selectedContextIdx = ref(null);
const lastReaction = ref(null);

// Sandbox State
const sandboxChem = ref(new Chemical("sandbox"));
const newAtom = reactive({
  valence: 4,
  en: 8,
  radius: 1
});

// Simulation Props
const env = ref({ temperature: 298 });
const showLabels = ref(2); 

// --- COMPUTED ---
const contextStats = computed(() => {
  if (contextMolecules.value.length === 0) return { Mass: 0, Stability: '0%', Reactivity: '0', Complexity: 0 };
  
  let mass = 0, stability = 0, reactivity = 0, complexity = 0;
  contextMolecules.value.forEach(m => {
    const p = m.deriveMolecularProperties();
    mass += p.size;
    stability += p.stability;
    reactivity += p.reactivity;
    complexity += p.structuralComplexity;
  });
  
  const n = contextMolecules.value.length;
  return {
    Mass: mass,
    Stability: `${Math.round(stability/n * 100)}%`,
    Reactivity: (reactivity/n).toFixed(2),
    Complexity: (complexity/n).toFixed(2)
  };
});

// --- LIFECYCLE ---
onMounted(() => {
  initThree();
  initWorker();
  animate();
  
  // Start with some default soup
  generateRandomSoup();
});

onUnmounted(() => {
  if (worker.value) worker.value.terminate();
  renderer?.dispose();
  labelRenderer?.domElement.remove();
});

// --- CORE LOGIC ---

function addAtomToSandbox() {
  const type = ((newAtom.radius << 6) | (newAtom.en << 2) | (newAtom.valence - 1)) & 0xFF;
  const id = sandboxChem.value.nodes.length;
  
  sandboxChem.value.nodes.push({
    atomId: Math.floor(Math.random() * 1000000),
    type,
    id,
    x: (Math.random() - 0.5) * 5,
    y: (Math.random() - 0.5) * 5,
    z: (Math.random() - 0.5) * 5
  });
  
  sandboxChem.value.initTopology();
  refreshScene();
}

function satisfyValence() {
  if (sandboxChem.value.nodes.length === 0) return;
  
  // Simplified auto-completion: add simple atoms to any free valence
  let added = false;
  const nodes = [...sandboxChem.value.nodes];
  for (const n of nodes) {
    let free = Chemical.extractValence(n.type) - Chemical.getUsedValence(n, sandboxChem.value.edges);
    while (free > 0) {
      const type = 0; // Simple Valence 1 atom
      const newId = sandboxChem.value.nodes.length;
      sandboxChem.value.nodes.push({
        atomId: Math.floor(Math.random() * 1000000),
        type, id: newId,
        x: n.x + (Math.random() - 0.5) * 2,
        y: n.y + (Math.random() - 0.5) * 2,
        z: n.z + (Math.random() - 0.5) * 2
      });
      sandboxChem.value.addEdgeIncremental(n.id, newId, 0);
      free--;
      added = true;
    }
  }
  if (added) {
    sandboxChem.value.initTopology();
    refreshScene();
  }
}

function injectSandboxToMain() {
  if (sandboxChem.value.nodes.length === 0) return;
  const clone = sandboxChem.value.clone();
  clone.id = `user_${Date.now()}`;
  contextMolecules.value.push(clone);
  clearSandbox();
  refreshScene();
}

function clearSandbox() {
  sandboxChem.value = new Chemical("sandbox");
  refreshScene();
}

function saveMolecule(m) {
  flowerStore.addCustomChemical({
    notation: m.generateRationalNotation(0),
    descriptor: m.getDescriptor().toString(16),
    props: m.deriveMolecularProperties()
  });
}

function reactRandomPair() {
  if (contextMolecules.value.length < 2) return;
  
  const i = Math.floor(Math.random() * contextMolecules.value.length);
  let j = Math.floor(Math.random() * contextMolecules.value.length);
  while (i === j) j = Math.floor(Math.random() * contextMolecules.value.length);

  const res = contextMolecules.value[i].reactWith(contextMolecules.value[j], { temperature: env.value.temperature });
  
  if (res.thermodynamics) {
    const typeLabels = { "Synthesis (Merge)": "Fusion", "Decomposition (Fragmentation)": "Fission", "Metathesis (Exchange)": "Exchange", "Cyclization (Ring Closure)": "Loop" };
    lastReaction.value = {
      type: typeLabels[res.thermodynamics.type] || "React",
      desc: `Mol ${i} + Mol ${j}`,
      stabilityDelta: res.thermodynamics.stabilityDelta
    };
    
    // Update Context
    const toRemove = [i, j].sort((a, b) => b - a);
    toRemove.forEach(idx => contextMolecules.value.splice(idx, 1));
    contextMolecules.value.push(...res.products);
    
    refreshScene();
    setTimeout(() => { lastReaction.value = null; }, 4000);
  }
}

function removeMolecule(idx) {
  contextMolecules.value.splice(idx, 1);
  refreshScene();
}

function cleanContext() {
  contextMolecules.value = [];
  lastReaction.value = null;
  refreshScene();
}

function generateRandomSoup() {
  for (let i = 0; i < 8; i++) {
    const c = new Chemical(`rnd_${i}`);
    c.generateRandom(3 + Math.floor(Math.random() * 5));
    contextMolecules.value.push(c);
  }
  refreshScene();
}

// --- THREE JS HELPERS ---

function initThree() {
  const w = container.value.clientWidth;
  const h = container.value.clientHeight;
  
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, w / h, 0.1, 1000);
  camera.position.set(0, 20, 40);
  
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(w, h);
  renderer.setPixelRatio(window.devicePixelRatio);
  container.value.appendChild(renderer.domElement);
  
  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(w, h);
  labelRenderer.domElement.style.position = "absolute";
  labelRenderer.domElement.style.top = "0px";
  labelRenderer.domElement.style.pointerEvents = "none";
  container.value.appendChild(labelRenderer.domElement);
  
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
}

let molGroups = [];
let sandboxGroup = null;

function refreshScene() {
  // Clear old groups
  molGroups.forEach(g => scene.remove(g));
  molGroups = [];
  if (sandboxGroup) scene.remove(sandboxGroup);
  
  // Rebuild Atom Index
  atomIndex.clear();
  
  // Build Main Context
  contextMolecules.value.forEach((m, idx) => {
    const g = createMoleculeGroup(m, false);
    const angle = (idx / contextMolecules.value.length) * Math.PI * 2;
    const dist = 15 + (idx % 2) * 5;
    g.position.set(Math.cos(angle) * dist, Math.sin(angle) * dist, 0);
    scene.add(g);
    molGroups.push(g);
  });
  
  // Build Sandbox
  sandboxGroup = createMoleculeGroup(sandboxChem.value, true);
  sandboxGroup.position.set(0, 0, 0);
  scene.add(sandboxGroup);
  
  updatePhysics();
}

function createMoleculeGroup(chem, isSandbox) {
  const group = new THREE.Group();
  if (chem.nodes.length === 0) return group;

  const positions = new Float32Array(chem.nodes.length * 3);
  const colors = new Float32Array(chem.nodes.length * 3);
  
  chem.nodes.forEach((n, i) => {
    atomIndex.set(n.atomId, n);
    positions[i * 3] = n.x || 0;
    positions[i * 3 + 1] = n.y || 0;
    positions[i * 3 + 2] = n.z || 0;
    const [r, g, b] = Chemical.getNodeColor(n);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
    
    // Atom Label
    if (showLabels.value === 2) {
      const div = document.createElement('div');
      div.className = 'atom-tag';
      div.textContent = Chemical.getAtomSymbol(n);
      div.style.color = `rgb(${r*255}, ${g*255}, ${b*255})`;
      const label = new CSS2DObject(div);
      label.position.set(0, 0, 0);
      const labelAnchor = new THREE.Group();
      labelAnchor.position.set(n.x||0, n.y||0, n.z||0);
      labelAnchor.add(label);
      group.add(labelAnchor);
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  
  const mat = new THREE.PointsMaterial({ 
    vertexColors: true, 
    size: isSandbox ? 2.5 : 1.5, 
    sizeAttenuation: true 
  });
  
  group.add(new THREE.Points(geo, mat));

  if (chem.edges.length > 0) {
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    bGeo.setIndex(chem.edges.map(e => [e[0], e[1]]).flat());
    const bMat = new THREE.LineBasicMaterial({ 
      color: isSandbox ? 0x00ff88 : 0x444444, 
      transparent: true, 
      opacity: 0.6 
    });
    group.add(new THREE.LineSegments(bGeo, bMat));
  }
  
  return group;
}

function initWorker() {
  worker.value = new Worker(new URL("../flower/simworker.js", import.meta.url), { type: "module" });
  worker.value.onmessage = (e) => {
    if (e.data.type === "tick") {
      e.data.nodes.forEach(wn => {
        const n = atomIndex.get(wn.id);
        if (n) { n.x = wn.x; n.y = wn.y; n.z = wn.z; }
      });
      refreshMeshes();
    }
  };
}

function updatePhysics() {
  const nodes = [];
  const links = [];
  
  const allChems = [...contextMolecules.value, sandboxChem.value];
  allChems.forEach(chem => {
    chem.nodes.forEach(n => {
      nodes.push({ id: n.atomId, x: n.x, y: n.y, z: n.z });
    });
    chem.edges.forEach(e => {
      links.push({ source: chem.nodes[e[0]].atomId, target: chem.nodes[e[1]].atomId });
    });
  });
  
  worker.value.postMessage({ type: "init", data: { nodes, links } });
}

function refreshMeshes() {
  molGroups.forEach((g, i) => {
    const chem = contextMolecules.value[i];
    updateGroupPositions(g, chem);
  });
  if (sandboxGroup) updateGroupPositions(sandboxGroup, sandboxChem.value);
}

function updateGroupPositions(group, chem) {
  const points = group.children.find(c => c instanceof THREE.Points);
  const lines = group.children.find(c => c instanceof THREE.LineSegments);
  const labels = group.children.filter(c => c instanceof THREE.Group);

  if (points) {
    const attr = points.geometry.attributes.position;
    chem.nodes.forEach((n, i) => {
      attr.setXYZ(i, n.x, n.y, n.z);
      if (labels[i]) labels[i].position.set(n.x, n.y, n.z);
    });
    attr.needsUpdate = true;
  }
  if (lines) {
    lines.geometry.attributes.position.needsUpdate = true;
  }
}

function toggleLabels() {
  showLabels.value = (showLabels.value + 1) % 3;
  refreshScene();
}

function animate() {
  requestAnimationFrame(animate);
  controls?.update();
  renderer?.render(scene, camera);
  labelRenderer?.render(scene, camera);
}
</script>

<style scoped>
.chemical-tab-layout {
  @apply w-full h-full rounded-[2rem] border border-glass-border shadow-glass overflow-hidden;
}

.custom-scrollbar::-webkit-scrollbar { width: 4px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 2px; }

.slider {
  @apply appearance-none bg-dark-700 rounded-full h-1 outline-none;
}
.slider::-webkit-slider-thumb {
  @apply appearance-none w-3 h-3 bg-primary-500 rounded-full cursor-pointer shadow-glow-green border-none;
}

.stat-box {
  @apply bg-black/40 p-2 rounded-xl border border-white/5 flex flex-col;
}
.stat-label { @apply text-[7px] text-gray-500 font-black uppercase tracking-tighter mb-0.5; }
.stat-value { @apply text-[10px] font-black font-mono; }

.atom-tag {
  @apply text-[10px] font-black font-mono pointer-events-none;
  text-shadow: 0 0 4px rgba(0,0,0,0.9);
}

.list-enter-active, .list-leave-active { transition: all 0.5s ease; }
.list-enter-from, .list-leave-to { opacity: 0; transform: translateY(20px); }

.fade-enter-active { transition: opacity 0.3s ease; }
.fade-enter-from { opacity: 0; }
</style>
