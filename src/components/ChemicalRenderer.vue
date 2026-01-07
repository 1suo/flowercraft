<template>
  <div class="chemical-tab-layout flex h-full overflow-hidden bg-void relative">
    
    <!-- LEFT PANEL: Molecule Builder (Foldable) -->
    <div 
      class="absolute left-0 top-0 bottom-0 z-[70] transition-all duration-500 ease-in-out bg-black/60 backdrop-blur-xl border-r border-glass-border flex flex-col"
      :class="isBuilderFolded ? '-translate-x-full' : 'translate-x-0 w-72'"
    >
      <div class="p-4 border-b border-white/10 flex justify-between items-center shrink-0 h-14">
        <h3 class="text-[10px] font-black text-primary-500 uppercase tracking-widest">Builder</h3>
        <button @click="isBuilderFolded = true" class="text-gray-500 hover:text-white">&times;</button>
      </div>

      <div class="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-6">
        <!-- Sandbox State -->
        <div class="space-y-2">
          <div v-if="sandboxChem.nodes.length > 0" class="bg-primary-500/5 border border-primary-500/20 p-3 rounded-2xl space-y-2">
             <div class="flex justify-between text-[9px] font-black uppercase">
               <span class="text-white">{{ sandboxChem.generateRationalNotation(0) }}</span>
               <span class="text-purple-400">{{ (sandboxChem.deriveMolecularProperties().stability * 100).toFixed(0) }}%</span>
             </div>
             <div class="flex gap-1.5">
               <button @click="injectSandboxToMain" class="flex-1 py-1.5 rounded-lg bg-primary-500 text-dark-950 text-[9px] font-black uppercase">Inject</button>
               <button @click="clearSandbox" class="px-2 py-1.5 rounded-lg bg-white/5 text-red-400 text-[9px] font-black">&times;</button>
             </div>
          </div>
          <div v-else class="py-6 text-center border border-dashed border-white/5 rounded-2xl text-[9px] text-gray-600 italic">
            Add atoms below
          </div>
        </div>

        <!-- Atom Sliders -->
        <div class="space-y-4 pt-2 border-t border-white/5">
          <div class="space-y-3 bg-white/5 p-3 rounded-xl border border-white/5">
            <div v-for="trait in atomTraits" :key="trait.id" class="space-y-1">
              <div class="flex justify-between text-[8px] uppercase font-black text-gray-500">
                <span>{{ trait.label }}</span>
                <span class="text-primary-500">{{ trait.display(newAtom[trait.id]) }}</span>
              </div>
              <input type="range" v-model.number="newAtom[trait.id]" :min="trait.min" :max="trait.max" step="1" class="slider w-full" />
            </div>
            <div class="flex gap-1.5 mt-2">
              <button @click="addAtomToSandbox" class="flex-1 py-2 rounded-lg bg-accent text-white text-[9px] font-black uppercase">Add Atom</button>
              <button @click="satisfyValence" class="px-3 rounded-lg bg-white/5 text-[10px]" title="Satisfy Valence">✨</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- MAIN VIEWPORT -->
    <div class="flex-1 relative flex flex-col overflow-hidden bg-void">
      <!-- Floating Panel Toggles -->
      <div class="absolute left-4 top-1/2 -translate-y-1/2 flex flex-col gap-2 z-50 pointer-events-auto">
        <button 
          v-if="isBuilderFolded" 
          @click="isBuilderFolded = false"
          class="w-10 h-10 rounded-full bg-glass-bg border border-glass-border backdrop-blur-glass flex items-center justify-center text-primary-500 shadow-glass animate-in slide-in-from-left duration-300"
        >
          ➕
        </button>
      </div>

      <div class="absolute right-4 top-1/2 -translate-y-1/2 flex flex-col gap-2 z-50 pointer-events-auto">
        <button 
          v-if="isRegistryFolded" 
          @click="isRegistryFolded = false"
          class="w-10 h-10 rounded-full bg-glass-bg border border-glass-border backdrop-blur-glass flex items-center justify-center text-primary-500 shadow-glass animate-in slide-in-from-right duration-300"
        >
          🧬
        </button>
      </div>

      <!-- Top Mini Controls -->
      <div class="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-2 z-[60] pointer-events-auto bg-black/40 backdrop-blur-md p-1.5 rounded-full border border-white/10 shadow-glass">
        <button @click="reactRandomPair" class="px-4 py-1.5 rounded-full bg-primary-500 text-dark-950 text-[9px] font-black uppercase shadow-glow-green">⚡ React</button>
        <button @click="generateRandomSoup" class="p-1.5 rounded-full hover:bg-white/5 transition-colors" title="Rnd Soup">🎲</button>
        <button @click="cleanContext" class="p-1.5 rounded-full hover:bg-white/5 transition-colors text-red-400" title="Reset">&times;</button>
        <div class="w-px h-3 bg-white/10 mx-1"></div>
        <button @click="toggleLabels" class="text-[8px] font-black text-gray-500 px-2 uppercase">{{ showLabels === 0 ? 'Off' : showLabels === 1 ? 'Mol' : 'At' }}</button>
      </div>

      <!-- Env Pill -->
      <div class="absolute bottom-4 left-1/2 -translate-x-1/2 z-[60] pointer-events-auto bg-black/40 backdrop-blur-md px-4 py-1.5 rounded-full border border-white/10 flex items-center gap-3">
        <span class="text-[8px] font-black text-gray-500 uppercase tracking-widest">{{ env.temperature }}K</span>
        <input type="range" v-model.number="env.temperature" min="200" max="500" step="10" class="slider w-16 h-0.5" />
      </div>

      <div ref="container" class="absolute inset-0 w-full h-full overflow-hidden"></div>

      <!-- Notification Toast -->
      <Transition name="slide-up">
        <div v-if="lastReaction" class="absolute bottom-16 left-1/2 -translate-x-1/2 z-[80] pointer-events-none">
          <Badge variant="glass" class="px-4 py-1.5 shadow-2xl backdrop-blur-2xl border-primary-500/30">
            <span class="text-primary-500 mr-2">{{ lastReaction.type }}</span>
            <span class="text-white/60 text-[9px]">{{ lastReaction.desc }}</span>
          </Badge>
        </div>
      </Transition>
    </div>

    <!-- RIGHT PANEL: Context Registry (Foldable) -->
    <div 
      class="absolute right-0 top-0 bottom-0 z-[70] transition-all duration-500 ease-in-out bg-black/60 backdrop-blur-xl border-l border-glass-border flex flex-col"
      :class="isRegistryFolded ? 'translate-x-full' : 'translate-x-0 w-72'"
    >
      <div class="p-4 border-b border-white/10 flex justify-between items-center shrink-0 h-14">
        <h3 class="text-[10px] font-black text-primary-500 uppercase tracking-widest">Context</h3>
        <button @click="isRegistryFolded = true" class="text-gray-500 hover:text-white">&times;</button>
      </div>

      <!-- Mini Summary -->
      <div class="p-3 bg-white/5 grid grid-cols-2 gap-2 border-b border-white/5">
        <div v-for="(stat, label) in contextStats" :key="label" class="flex flex-col p-1.5 bg-black/20 rounded-lg">
          <span class="text-[7px] text-gray-500 uppercase font-black">{{ label }}</span>
          <span class="text-[10px] font-black text-white leading-none">{{ stat }}</span>
        </div>
      </div>

      <!-- Context List -->
      <div class="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-1.5">
        <div 
          v-for="(mol, idx) in contextMolecules" 
          :key="idx"
          class="p-2 rounded-xl bg-white/5 border border-white/5 hover:border-primary-500/20 transition-all flex justify-between items-center group"
        >
          <div class="flex flex-col min-w-0">
            <span class="text-[9px] font-black text-white uppercase truncate">{{ mol.generateRationalNotation(0) }}</span>
            <span class="text-[7px] text-gray-600 uppercase">{{ mol.nodes.length }} Atoms</span>
          </div>
          <div class="flex gap-1">
            <button @click.stop="saveMolecule(mol)" class="opacity-0 group-hover:opacity-100 p-1 hover:text-primary-500 transition-opacity">💾</button>
            <button @click.stop="removeMolecule(idx)" class="p-1 hover:text-red-500 transition-colors text-gray-700">&times;</button>
          </div>
        </div>
      </div>

      <!-- Saved Genetics Collection -->
      <div v-if="flowerStore.customChemicals.length" class="p-3 border-t border-white/10 bg-black/20">
        <span class="text-[8px] font-black text-gray-500 uppercase block mb-2">Genetics Library</span>
        <div class="flex flex-wrap gap-1">
          <div v-for="(saved, sIdx) in flowerStore.customChemicals" :key="sIdx" class="w-6 h-6 rounded bg-primary-500/10 flex items-center justify-center text-[8px] text-primary-500 font-black relative group">
            {{ saved.notation.substring(0,2) }}
            <button @click.stop="flowerStore.removeCustomChemical(sIdx)" class="absolute -top-1 -right-1 w-2.5 h-2.5 bg-red-500 rounded-full text-white text-[6px] flex items-center justify-center opacity-0 group-hover:opacity-100">&times;</button>
          </div>
        </div>
      </div>
    </div>

  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref, computed, reactive } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { Chemical } from "../flower/chemical.js";
import { Badge } from "./ui";
import { useFlowerStore } from "../store/flowerStore";

const flowerStore = useFlowerStore();

// --- UI STATE ---
const isBuilderFolded = ref(false);
const isRegistryFolded = ref(false);
const showLabels = ref(0);
const lastReaction = ref(null);

// --- SIM STATE ---
const container = ref(null);
let scene, camera, renderer, labelRenderer, controls;
const worker = ref(null);
let atomIndex = new Map();
const contextMolecules = ref([]);
const sandboxChem = ref(new Chemical("sandbox"));
const newAtom = reactive({ valence: 4, en: 8, radius: 1 });
const env = ref({ temperature: 298 });

const atomTraits = [
  { id: 'valence', label: 'Valence', min: 1, max: 4, display: v => v },
  { id: 'en', label: 'EN', min: 0, max: 15, display: v => (v/15*3.5).toFixed(2) },
  { id: 'radius', label: 'Radius', min: 0, max: 3, display: v => (1.0 + v*0.5).toFixed(2) }
];

// --- COMPUTED ---
const contextStats = computed(() => {
  if (contextMolecules.value.length === 0) return { Mass: 0, Stability: '0%' };
  let mass = 0, stability = 0;
  contextMolecules.value.forEach(m => {
    const p = m.deriveMolecularProperties();
    mass += p.size;
    stability += p.stability;
  });
  return {
    Mass: mass,
    Stability: `${Math.round(stability/contextMolecules.value.length * 100)}%`
  };
});

// --- CORE ---
function addAtomToSandbox() {
  const type = ((newAtom.radius << 6) | (newAtom.en << 2) | (newAtom.valence - 1)) & 0xFF;
  sandboxChem.value.nodes.push({
    atomId: Math.floor(Math.random() * 1000000),
    type, id: sandboxChem.value.nodes.length,
    x: (Math.random()-0.5)*5, y: (Math.random()-0.5)*5, z: (Math.random()-0.5)*5
  });
  sandboxChem.value.initTopology();
  refreshScene();
}

function satisfyValence() {
  if (!sandboxChem.value.nodes.length) return;
  const nodes = [...sandboxChem.value.nodes];
  let added = false;
  nodes.forEach(n => {
    let free = Chemical.extractValence(n.type) - Chemical.getUsedValence(n, sandboxChem.value.edges);
    while (free > 0) {
      const newId = sandboxChem.value.nodes.length;
      sandboxChem.value.nodes.push({ atomId: Math.floor(Math.random()*1000000), type: 0, id: newId, x: n.x+1, y: n.y, z: n.z });
      sandboxChem.value.addEdgeIncremental(n.id, newId, 0);
      free--; added = true;
    }
  });
  if (added) { sandboxChem.value.initTopology(); refreshScene(); }
}

function injectSandboxToMain() {
  if (!sandboxChem.value.nodes.length) return;
  const clone = sandboxChem.value.clone();
  clone.id = `user_${Date.now()}`;
  contextMolecules.value.push(clone);
  clearSandbox();
}

function clearSandbox() {
  sandboxChem.value = new Chemical("sandbox");
  refreshScene();
}

function saveMolecule(m) {
  flowerStore.addCustomChemical({
    notation: m.generateRationalNotation(0),
    descriptor: m.getDescriptor().toString(16)
  });
}

function reactRandomPair() {
  if (contextMolecules.value.length < 2) return;
  const i = Math.floor(Math.random() * contextMolecules.value.length);
  let j = Math.floor(Math.random() * contextMolecules.value.length);
  while (i === j) j = Math.floor(Math.random() * contextMolecules.value.length);
  const res = contextMolecules.value[i].reactWith(contextMolecules.value[j], { temperature: env.value.temperature });
  if (res.thermodynamics) {
    lastReaction.value = { type: res.thermodynamics.type.split(' ')[0], desc: `Mol ${i} + ${j}`, stabilityDelta: res.thermodynamics.stabilityDelta };
    const toRemove = [i, j].sort((a, b) => b - a);
    toRemove.forEach(idx => contextMolecules.value.splice(idx, 1));
    contextMolecules.value.push(...res.products);
    refreshScene();
    setTimeout(() => { lastReaction.value = null; }, 3000);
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
  for (let i = 0; i < 6; i++) {
    const c = new Chemical(`rnd_${i}`);
    c.generateRandom(3 + Math.floor(Math.random() * 4));
    contextMolecules.value.push(c);
  }
  refreshScene();
}

// --- THREE ---
function initThree() {
  const w = container.value.clientWidth, h = container.value.clientHeight;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, w / h, 0.1, 1000);
  camera.position.set(0, 15, 30);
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

let groups = [];
function refreshScene() {
  groups.forEach(g => scene.remove(g));
  groups = [];
  atomIndex.clear();
  [...contextMolecules.value, sandboxChem.value].forEach((m, idx) => {
    const isSandbox = m.id === "sandbox";
    const g = createGroup(m, isSandbox);
    if (!isSandbox) {
      const angle = (idx / contextMolecules.value.length) * Math.PI * 2;
      g.position.set(Math.cos(angle) * 12, Math.sin(angle) * 12, 0);
    }
    scene.add(g);
    groups.push(g);
  });
  updatePhysics();
}

function createGroup(chem, isSandbox) {
  const group = new THREE.Group();
  if (!chem.nodes.length) return group;
  const pos = new Float32Array(chem.nodes.length * 3);
  const col = new Float32Array(chem.nodes.length * 3);
  chem.nodes.forEach((n, i) => {
    atomIndex.set(n.atomId, n);
    pos[i*3]=n.x||0; pos[i*3+1]=n.y||0; pos[i*3+2]=n.z||0;
    const [r,g,b] = Chemical.getNodeColor(n);
    col[i*3]=r; col[i*3+1]=g; col[i*3+2]=b;
    if (showLabels.value === 2) {
      const d = document.createElement('div');
      d.className = 'atom-tag'; d.textContent = Chemical.getAtomSymbol(n); d.style.color = `rgb(${r*255},${g*255},${b*255})`;
      const l = new CSS2DObject(d);
      const a = new THREE.Group(); a.position.set(n.x||0, n.y||0, n.z||0); a.add(l); group.add(a);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  group.add(new THREE.Points(geo, new THREE.PointsMaterial({ vertexColors: true, size: isSandbox ? 2.5 : 1.2, sizeAttenuation: true })));
  if (chem.edges.length) {
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    bGeo.setIndex(chem.edges.map(e => [e[0], e[1]]).flat());
    group.add(new THREE.LineSegments(bGeo, new THREE.LineBasicMaterial({ color: isSandbox ? 0x00ff88 : 0x333333, transparent: true, opacity: 0.4 })));
  }
  return group;
}

function initWorker() {
  worker.value = new Worker(new URL("../flower/simworker.js", import.meta.url), { type: "module" });
  worker.value.onmessage = (e) => {
    if (e.data.type === "tick") {
      e.data.nodes.forEach(wn => { const n = atomIndex.get(wn.id); if(n) { n.x=wn.x; n.y=wn.y; n.z=wn.z; } });
      refreshMeshes();
    }
  };
}

function updatePhysics() {
  const nodes = [], links = [];
  [...contextMolecules.value, sandboxChem.value].forEach(chem => {
    chem.nodes.forEach(n => nodes.push({ id: n.atomId, x: n.x, y: n.y, z: n.z }));
    chem.edges.forEach(e => links.push({ source: chem.nodes[e[0]].atomId, target: chem.nodes[e[1]].atomId }));
  });
  worker.value.postMessage({ type: "init", data: { nodes, links } });
}

function refreshMeshes() {
  groups.forEach((g, i) => {
    const chem = (i === groups.length - 1) ? sandboxChem.value : contextMolecules.value[i];
    const points = g.children.find(c => c instanceof THREE.Points);
    const lines = g.children.find(c => c instanceof THREE.LineSegments);
    const labels = g.children.filter(c => c instanceof THREE.Group);
    if (points) {
      const attr = points.geometry.attributes.position;
      chem.nodes.forEach((n, idx) => { attr.setXYZ(idx, n.x, n.y, n.z); if(labels[idx]) labels[idx].position.set(n.x, n.y, n.z); });
      attr.needsUpdate = true;
    }
    if (lines) lines.geometry.attributes.position.needsUpdate = true;
  });
}

function toggleLabels() { showLabels.value = (showLabels.value + 1) % 3; refreshScene(); }
function animate() { requestAnimationFrame(animate); controls?.update(); renderer?.render(scene, camera); labelRenderer?.render(scene, camera); }
</script>

<style scoped>
.chemical-tab-layout { @apply w-full h-full rounded-[2rem] border border-glass-border shadow-glass overflow-hidden; font-family: 'Inter', sans-serif; }
.custom-scrollbar::-webkit-scrollbar { width: 3px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 10px; }
.slider { @apply appearance-none bg-dark-700 rounded-full h-0.5 outline-none; }
.slider::-webkit-slider-thumb { @apply appearance-none w-2.5 h-2.5 bg-primary-500 rounded-full cursor-pointer shadow-glow-green border-none transition-transform active:scale-125; }
.atom-tag { @apply text-[9px] font-black font-mono pointer-events-none uppercase; text-shadow: 0 0 4px rgba(0,0,0,0.9); }
.slide-up-enter-active, .slide-up-leave-active { transition: all 0.4s cubic-bezier(0.16, 1, 0.3, 1); }
.slide-up-enter-from, .slide-up-leave-to { transform: translate(-50%, 20px); opacity: 0; }
</style>