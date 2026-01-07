<template>
  <div class="chemical-designer-container absolute inset-0 font-mono text-white select-none overflow-hidden bg-void">
    
    <!-- 1. CONTEXT STATUS LINE (Top Pill) -->
    <div class="absolute top-3 left-3 right-3 pointer-events-auto bg-glass-bg rounded-full px-4 py-2 border border-glass-border backdrop-blur-glass shadow-glass flex items-center space-x-4 text-[10px] z-[60]">
      <div class="flex items-center space-x-2">
        <span class="text-dark-400 uppercase font-black tracking-widest text-[8px]">Context</span>
        <span class="text-primary-500 font-black uppercase tracking-widest">{{ contextMolecules.length }} Molecules</span>
      </div>
      <div class="w-px h-3 bg-white/10"></div>
      <div v-for="(val, label) in contextStats" :key="label" class="flex items-center space-x-1.5">
        <span class="text-dark-400 uppercase tracking-widest">{{ label }}</span>
        <span class="text-white font-bold">{{ val }}</span>
      </div>
      
      <div class="flex-grow"></div>
      
      <div class="flex items-center space-x-2">
         <button @click="reactRandomPair" class="px-3 py-1 rounded-full bg-primary-500 text-dark-950 font-black uppercase tracking-widest text-[9px] hover:brightness-110 active:scale-95 transition-all shadow-glow-green">
           ⚡ React
         </button>
         <button @click="cleanContext" class="text-dark-400 hover:text-red-400 transition-colors p-1" title="Reset">
           <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
             <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h14" />
           </svg>
         </button>
      </div>
    </div>

    <!-- 2. CENTRAL 3D VIEWPORT -->
    <div ref="container" class="absolute inset-0 w-full h-full z-10"></div>

    <!-- 3. DESIGNER & REGISTRY (Bottom Foldable Panel) -->
    <div 
      class="absolute bottom-3 left-3 right-3 pointer-events-auto bg-glass-bg rounded-organic border border-glass-border backdrop-blur-glass shadow-glass flex flex-col min-w-0 z-50 transition-all duration-500 ease-in-out overflow-hidden"
      :class="isFolded ? 'h-12' : 'h-88'"
    >
      <!-- Fold/Tab Header -->
      <div class="flex items-center justify-between px-4 h-12 shrink-0 border-b border-white/5 bg-white/2 cursor-pointer" @click="isFolded = !isFolded">
        <div class="flex items-center gap-4 h-full">
          <div class="flex items-center bg-black/40 rounded-full border border-white/10 p-0.5" @click.stop>
            <button 
              v-for="t in ['Registry', 'Builder']" 
              :key="t" 
              @click="activeTab = t" 
              class="px-4 py-1 rounded-full text-[9px] uppercase font-black transition-all"
              :class="activeTab === t ? 'bg-primary-500 text-dark-950 shadow-glow-green' : 'text-dark-400 hover:text-dark-200'"
            >
              {{ t }}
            </button>
          </div>
          <Badge v-if="activeTab === 'Builder' && sandboxChem.nodes.length" variant="rare" size="sm" class="animate-pulse">Building...</Badge>
        </div>

        <div class="w-6 h-6 rounded-full bg-white/5 flex items-center justify-center text-dark-400 transition-all" :class="{ 'rotate-180': isFolded }">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>

      <!-- Panel Content -->
      <div v-if="!isFolded" class="flex-1 overflow-hidden flex">
        
        <!-- Tab: REGISTRY -->
        <div v-if="activeTab === 'Registry'" class="flex-1 flex flex-col min-w-0">
          <div class="flex-1 overflow-y-auto custom-scrollbar p-4 flex flex-wrap gap-2 content-start">
            <div 
              v-for="(mol, idx) in contextMolecules" 
              :key="idx"
              class="relative flex flex-col p-3 rounded-2xl border border-white/5 bg-white/2 hover:bg-white/5 transition-all group min-w-[120px]"
              @click="selectedContextIdx = idx"
            >
              <div class="flex justify-between items-start mb-2">
                <span class="font-black text-white uppercase tracking-tighter text-[10px] truncate max-w-[100px]">{{ mol.generateRationalNotation(0) }}</span>
                <button @click.stop="removeMolecule(idx)" class="opacity-0 group-hover:opacity-100 text-dark-400 hover:text-red-400 transition-all font-black">&times;</button>
              </div>
              <div class="flex justify-between items-center gap-4">
                <span class="text-[8px] text-dark-400 uppercase font-bold">{{ mol.nodes.length }} Atoms</span>
                <button @click.stop="saveMolecule(mol)" class="text-[8px] font-black text-primary-500 hover:text-primary-400">SAVE</button>
              </div>
            </div>
            <div v-if="contextMolecules.length === 0" class="w-full h-full flex items-center justify-center text-dark-500 text-[10px] italic py-12">
              Primordial soup is empty
            </div>
          </div>
          
          <!-- Library Footer -->
          <div v-if="flowerStore.customChemicals.length" class="p-4 border-t border-white/5 bg-black/20 shrink-0">
            <span class="text-[8px] font-black text-dark-400 uppercase mb-3 block tracking-widest">Saved Genetics</span>
            <div class="flex flex-wrap gap-2">
              <div v-for="(saved, sIdx) in flowerStore.customChemicals" :key="sIdx" class="relative group">
                <Badge variant="glass" size="md" class="cursor-pointer hover:bg-primary-500/10 hover:border-primary-500/30 transition-all border-white/5 bg-white/2">
                  {{ saved.notation }}
                </Badge>
                <button @click.stop="flowerStore.removeCustomChemical(sIdx)" class="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full text-[8px] text-white flex items-center justify-center opacity-0 group-hover:opacity-100">&times;</button>
              </div>
            </div>
          </div>
        </div>

        <!-- Tab: BUILDER -->
        <div v-if="activeTab === 'Builder'" class="flex-1 flex overflow-hidden">
          <!-- Construction Area -->
          <div class="flex-1 p-4 border-r border-white/5 flex flex-col">
            <span class="text-[8px] font-black text-dark-400 uppercase mb-3 block tracking-widest">Assembly Area</span>
            <div class="flex-1 bg-black/40 rounded-3xl border border-white/5 relative flex items-center justify-center">
              <div v-if="sandboxChem.nodes.length" class="text-center space-y-4">
                <h4 class="text-2xl font-black text-white tracking-tighter">{{ sandboxChem.generateRationalNotation(0) }}</h4>
                <div class="flex justify-center gap-2">
                  <button @click="injectSandboxToMain" class="px-6 py-2 rounded-xl bg-primary-500 text-dark-950 font-black uppercase text-[10px] shadow-glow-green active:scale-95 transition-all">Inject to soup</button>
                  <button @click="clearSandbox" class="px-4 py-2 rounded-xl border border-red-900/30 text-red-400 text-[10px] font-black uppercase hover:bg-red-500/10 transition-all">Discard</button>
                </div>
              </div>
              <div v-else class="text-center p-8 opacity-20">
                <span class="text-4xl block mb-2">⚛️</span>
                <p class="text-[10px] font-black uppercase tracking-widest">Add atoms to begin</p>
              </div>
            </div>
          </div>

          <!-- Atom Designer Panel -->
          <div class="w-72 p-4 flex flex-col bg-black/20">
            <span class="text-[8px] font-black text-dark-400 uppercase mb-4 block tracking-widest">Atom traits</span>
            <div class="space-y-6">
              <div v-for="trait in atomTraits" :key="trait.id" class="space-y-2">
                <div class="flex justify-between items-end">
                  <span class="text-[9px] font-black text-dark-300 uppercase">{{ trait.label }}</span>
                  <span class="text-sm font-black text-primary-500 leading-none">{{ trait.display(newAtom[trait.id]) }}</span>
                </div>
                <input type="range" v-model.number="newAtom[trait.id]" :min="trait.min" :max="trait.max" step="1" class="slider w-full" />
              </div>
              <div class="pt-4 flex gap-2">
                <button @click="addAtomToSandbox" class="flex-1 py-3 rounded-2xl bg-accent text-white font-black uppercase text-[10px] shadow-glow-pink active:scale-95 transition-all">Add Atom</button>
                <button @click="satisfyValence" class="px-4 rounded-2xl bg-white/5 border border-white/10 text-lg leading-none hover:bg-white/10 active:scale-90 transition-all" title="Satisfy Valence">✨</button>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>

    <!-- 4. ENV micro-panel (Mirror LabPanel) -->
    <div 
      class="absolute left-3 pointer-events-auto bg-glass-bg rounded-full px-3 py-1.5 border border-glass-border backdrop-blur-glass shadow-glass flex items-center space-x-2 z-[60] transition-all duration-500 ease-in-out"
      :style="{ bottom: isFolded ? '66px' : '366px' }"
    >
      <span class="text-[8px] text-dark-400 uppercase font-black tracking-widest">Labels</span>
      <div class="w-px h-2 bg-white/10"></div>
      <button @click="toggleLabels" class="text-[9px] font-black text-primary-500 uppercase px-1">
        {{ showLabels === 0 ? 'None' : showLabels === 1 ? 'Mols' : 'Atoms' }}
      </button>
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
const isFolded = ref(false);
const activeTab = ref('Registry'); // 'Registry' or 'Builder'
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
  { id: 'en', label: 'Electronegativity', min: 0, max: 15, display: v => (v/15*3.5).toFixed(2) },
  { id: 'radius', label: 'Atomic Radius', min: 0, max: 3, display: v => (1.0 + v*0.5).toFixed(2) }
];

// --- COMPUTED ---
const contextStats = computed(() => {
  if (contextMolecules.value.length === 0) return { MASS: 0, STABILITY: '0%' };
  let mass = 0, stability = 0;
  contextMolecules.value.forEach(m => {
    const p = m.deriveMolecularProperties();
    mass += p.size;
    stability += p.stability;
  });
  return {
    MASS: mass,
    STABILITY: `${Math.round(stability/contextMolecules.value.length * 100)}%`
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
      const dist = 15 + (idx % 2) * 5;
      g.position.set(Math.cos(angle) * dist, Math.sin(angle) * dist, 0);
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
.chemical-designer-container {
  @apply w-full h-full relative overflow-hidden;
}

.custom-scrollbar::-webkit-scrollbar { width: 2px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 10px; }

.slider { @apply appearance-none bg-dark-700 rounded-full h-0.5 outline-none; }
.slider::-webkit-slider-thumb { @apply appearance-none w-2.5 h-2.5 bg-primary-500 rounded-full cursor-pointer shadow-glow-green border-none transition-transform active:scale-125; }

.atom-tag { @apply text-[9px] font-black font-mono pointer-events-none uppercase; text-shadow: 0 0 4px rgba(0,0,0,0.9); }

.slide-up-enter-active, .slide-up-leave-active { transition: all 0.4s cubic-bezier(0.16, 1, 0.3, 1); }
.slide-up-enter-from, .slide-up-leave-to { transform: translate(-50%, 20px); opacity: 0; }

.shadow-glow-pink { box-shadow: 0 0 20px rgba(255, 0, 102, 0.3); }
</style>
