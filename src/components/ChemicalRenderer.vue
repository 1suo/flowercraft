<template>
  <div class="chemical-designer-container absolute inset-0 overflow-hidden bg-void">
    
    <!-- 1. TOP PILL: CONTEXT MONITOR -->
    <div class="absolute top-4 left-4 right-4 pointer-events-auto panel-glass rounded-full px-6 py-2.5 flex items-center gap-6 z-[60]">
      <div class="flex items-center gap-3 border-r border-white/10 pr-6 shrink-0">
        <span class="text-label">System</span>
        <span class="text-value tracking-tighter">{{ contextMolecules.length }} Molecules</span>
      </div>
      
      <div class="flex-1 flex items-center gap-6 overflow-hidden">
        <div v-for="(val, label) in contextStats" :key="label" class="flex items-center gap-2">
          <span class="text-label">{{ label }}</span>
          <span class="text-value">{{ val }}</span>
        </div>
      </div>
      
      <div class="flex items-center gap-2 shrink-0">
         <button @click="reactRandomPair" class="btn-primary py-1.5 px-5">⚡ React</button>
         <button @click="cleanContext" class="btn-outline px-2 py-1.5 text-red-400" title="Reset Soup">&times;</button>
      </div>
    </div>

    <!-- 2. MAIN 3D SIMULATION -->
    <div ref="container" class="absolute inset-0 w-full h-full z-10"></div>

    <!-- 3. BOTTOM PANEL: DESIGNER & REGISTRY (FOLDABLE) -->
    <div 
      class="absolute bottom-4 left-4 right-4 pointer-events-auto panel-glass rounded-organic flex flex-col z-50 transition-all duration-500 ease-in-out overflow-hidden"
      :class="isFolded ? 'h-14' : 'h-[28rem]'"
    >
      <!-- Header / Tabs -->
      <div class="flex items-center justify-between px-6 h-14 shrink-0 border-b border-white/5 bg-white/5 cursor-pointer" @click="isFolded = !isFolded">
        <div class="flex items-center gap-6">
          <div class="flex p-1 bg-black/40 rounded-xl border border-white/10 shrink-0" @click.stop>
            <button 
              v-for="t in ['Builder', 'Registry']" :key="t" 
              @click="activeTab = t"
              class="px-6 py-1.5 rounded-lg text-[9px] font-black uppercase transition-all tracking-widest"
              :class="activeTab === t ? 'bg-primary-500 text-dark-950' : 'text-dark-400'"
            >
              {{ t }}
            </button>
          </div>
          <Badge v-if="activeTab === 'Builder' && sandboxChem.nodes.length" variant="rare" size="sm" class="animate-pulse">Active Workspace</Badge>
        </div>

        <div class="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center text-dark-400 transition-transform" :class="{ 'rotate-180': isFolded }">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>

      <!-- Tab Content -->
      <div v-if="!isFolded" class="flex-1 overflow-hidden flex animate-in fade-in duration-300">
        
        <!-- WORKSPACE: BUILDER -->
        <div v-if="activeTab === 'Builder'" class="flex-1 flex overflow-hidden">
          <!-- Left: 3D Workspace Preview -->
          <div class="flex-1 p-6 flex flex-col min-w-0 border-r border-white/5 relative bg-black/20">
            <span class="text-label mb-4">Atomic Assembly Area</span>
            <div class="flex-1 rounded-[2rem] border border-white/5 bg-black/40 flex-center overflow-hidden group">
               <div v-if="sandboxChem.nodes.length" class="text-center p-8 space-y-6">
                  <div class="flex flex-col gap-1">
                    <span class="text-4xl font-black text-white tracking-tighter">{{ sandboxChem.generateRationalNotation(0) }}</span>
                    <span class="text-[9px] text-purple-400 font-bold uppercase tracking-[0.3em]">Stability: {{ (sandboxChem.deriveMolecularProperties().stability * 100).toFixed(0) }}%</span>
                  </div>
                  <div class="flex gap-3 justify-center">
                    <button @click="injectSandboxToMain" class="btn-primary py-3 px-8 shadow-glow-green">Inject into soup</button>
                    <button @click="clearSandbox" class="btn-outline px-4 text-red-400 border-red-900/20">Discard</button>
                  </div>
               </div>
               <div v-else class="text-center opacity-30">
                 <div class="text-5xl mb-4">⚛️</div>
                 <p class="text-label">Configure traits & add atoms</p>
               </div>
            </div>
          </div>

          <!-- Right: Controls -->
          <div class="w-80 p-6 flex flex-col bg-black/40 overflow-y-auto custom-scrollbar">
            <span class="text-label mb-6">Trait configuration</span>
            <div class="space-y-8">
              <div v-for="trait in atomTraits" :key="trait.id" class="space-y-3">
                <div class="flex justify-between items-end">
                  <span class="text-[10px] font-black text-dark-300 uppercase tracking-widest">{{ trait.label }}</span>
                  <span class="text-sm font-black text-primary-500">{{ trait.display(newAtom[trait.id]) }}</span>
                </div>
                <input type="range" v-model.number="newAtom[trait.id]" :min="trait.min" :max="trait.max" step="1" class="slider-dna w-full" />
              </div>
              
              <div class="pt-6 space-y-3">
                <button @click="addAtomToSandbox" class="btn-accent w-full py-4 rounded-2xl shadow-glow-purple">➕ Add to assembly</button>
                <button @click="satisfyValence" class="btn-outline w-full py-3 rounded-2xl flex items-center justify-center gap-2">
                  <span>Satisfy Valence</span>
                  <span class="text-lg leading-none">✨</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- WORKSPACE: REGISTRY -->
        <div v-if="activeTab === 'Registry'" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 overflow-y-auto custom-scrollbar p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 content-start bg-black/20">
            <div 
              v-for="(mol, idx) in contextMolecules" :key="idx"
              class="card-organic p-4 flex flex-col gap-4 relative group"
            >
              <div class="flex justify-between items-start">
                <div class="flex flex-col">
                  <span class="text-lg font-black text-white tracking-tight uppercase leading-none">{{ mol.generateRationalNotation(0) }}</span>
                  <span class="text-tiny text-dark-500 mt-1">Ref ID: {{ mol.id.split('_').pop() }}</span>
                </div>
                <button @click.stop="removeMolecule(idx)" class="w-6 h-6 rounded-full flex-center hover:bg-red-500/20 text-dark-500 hover:text-red-400 transition-all">&times;</button>
              </div>
              
              <div class="flex items-center justify-between">
                <div class="flex gap-2">
                  <Badge variant="glass" size="sm" class="bg-black/40">{{ mol.nodes.length }} Atoms</Badge>
                  <Badge variant="glass" size="sm" class="bg-black/40 text-primary-500">{{ (mol.deriveMolecularProperties().stability * 100).toFixed(0) }}% S</Badge>
                </div>
                <button @click.stop="saveMolecule(mol)" class="btn-ghost py-1 px-3 text-[8px] border border-primary-500/20 text-primary-500 hover:bg-primary-500/10">💾 SAVE</button>
              </div>
            </div>
            <div v-if="contextMolecules.length === 0" class="col-span-full py-20 flex-center flex-col opacity-20">
               <span class="text-6xl mb-4">🧪</span>
               <span class="text-label">System context is vacant</span>
            </div>
          </div>

          <!-- Saved Library Section -->
          <div v-if="flowerStore.customChemicals.length" class="p-6 border-t border-white/5 bg-black/40 shrink-0 overflow-hidden">
            <span class="text-label mb-4 block tracking-[0.2em]">Saved genetic material</span>
            <div class="flex flex-wrap gap-3 overflow-x-auto pb-2 no-scrollbar">
              <div v-for="(saved, sIdx) in flowerStore.customChemicals" :key="sIdx" class="relative group shrink-0">
                <button class="px-4 py-2 rounded-xl bg-primary-500/5 border border-primary-500/20 hover:bg-primary-500/10 transition-all">
                  <span class="text-primary-500 font-black text-[10px]">{{ saved.notation }}</span>
                </button>
                <button @click.stop="flowerStore.removeCustomChemical(sIdx)" class="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-500 text-white flex-center text-[10px] opacity-0 group-hover:opacity-100 transition-opacity">&times;</button>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>

    <!-- 4. FLOATING OVERLAYS -->
    <div 
      class="absolute left-6 pointer-events-auto panel-glass rounded-full px-4 py-2 flex items-center gap-3 z-[60] transition-all duration-500"
      :style="{ bottom: isFolded ? '76px' : 'calc(28rem + 24px)' }"
    >
      <span class="text-label">Visual</span>
      <div class="w-px h-2 bg-white/10"></div>
      <button @click="toggleLabels" class="text-value uppercase hover:text-white transition-colors">
        {{ showLabels === 0 ? 'Off' : showLabels === 1 ? 'Mols' : 'Atoms' }}
      </button>
    </div>

    <Transition name="slide-up">
      <div v-if="lastReaction" class="absolute bottom-24 left-1/2 -translate-x-1/2 z-[80] pointer-events-none">
        <div class="panel-glass rounded-[2rem] px-8 py-3 flex items-center gap-4 animate-in slide-in-from-bottom duration-500">
          <span class="text-primary-500 font-black uppercase text-xs">{{ lastReaction.type }}</span>
          <span class="text-white/40 font-mono text-[10px]">{{ lastReaction.desc }}</span>
          <div class="w-px h-4 bg-white/10"></div>
          <span :class="lastReaction.stabilityDelta >= 0 ? 'text-green-400' : 'text-red-400'" class="font-black text-[10px]">
            {{ lastReaction.stabilityDelta >= 0 ? '+' : '' }}{{ lastReaction.stabilityDelta }}S
          </span>
        </div>
      </div>
    </Transition>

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

// --- CONFIG ---
const isFolded = ref(false);
const activeTab = ref('Builder');
const showLabels = ref(0);
const lastReaction = ref(null);

// --- 3D ENGINE ---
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

// --- ACTIONS ---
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
    lastReaction.value = { type: res.thermodynamics.type.split(' ')[0], desc: `Collision: ${i} & ${j}`, stabilityDelta: res.thermodynamics.stabilityDelta };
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

// --- THREE RENDERING ---
function initThree() {
  const w = container.value.clientWidth, h = container.value.clientHeight;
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
  controls.dampingFactor = 0.05;
}

let molGroups = [];
function refreshScene() {
  molGroups.forEach(g => scene.remove(g));
  molGroups = [];
  atomIndex.clear();
  
  const allMolecules = [...contextMolecules.value, sandboxChem.value];
  allMolecules.forEach((m, idx) => {
    const isSandbox = m.id === "sandbox";
    const group = createGroup(m, isSandbox);
    if (!isSandbox) {
      const angle = (idx / contextMolecules.value.length) * Math.PI * 2;
      group.position.set(Math.cos(angle) * 15, Math.sin(angle) * 15, 0);
    }
    scene.add(group);
    molGroups.push(group);
  });
  updatePhysics();
}

function createGroup(chem, isSandbox) {
  const group = new THREE.Group();
  if (!chem.nodes.length) return group;
  
  const pointsGeo = new THREE.BufferGeometry();
  const pos = new Float32Array(chem.nodes.length * 3);
  const col = new Float32Array(chem.nodes.length * 3);
  
  chem.nodes.forEach((n, i) => {
    atomIndex.set(n.atomId, n);
    pos[i*3]=n.x||0; pos[i*3+1]=n.y||0; pos[i*3+2]=n.z||0;
    const [r,g,b] = Chemical.getNodeColor(n);
    col[i*3]=r; col[i*3+1]=g; col[i*3+2]=b;
    
    if (showLabels.value === 2) {
      const d = document.createElement('div');
      d.className = 'atom-tag'; d.textContent = Chemical.getAtomSymbol(n);
      d.style.color = `rgb(${r*255},${g*255},${b*255})`;
      const l = new CSS2DObject(d);
      const a = new THREE.Group(); a.position.set(n.x||0, n.y||0, n.z||0); a.add(l); group.add(a);
    }
  });
  
  pointsGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  pointsGeo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  
  const points = new THREE.Points(pointsGeo, new THREE.PointsMaterial({ 
    vertexColors: true, 
    size: isSandbox ? 3 : 1.5, 
    sizeAttenuation: true 
  }));
  group.add(points);

  if (chem.edges.length) {
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    bGeo.setIndex(chem.edges.map(e => [e[0], e[1]]).flat());
    group.add(new THREE.LineSegments(bGeo, new THREE.LineBasicMaterial({ 
      color: isSandbox ? 0x00ff88 : 0x444444, 
      transparent: true, 
      opacity: 0.5 
    })));
  }
  return group;
}

function initWorker() {
  if (worker.value) worker.value.terminate();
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
  const nodes = [], links = [];
  const allMolecules = [...contextMolecules.value, sandboxChem.value];
  allMolecules.forEach(chem => {
    chem.nodes.forEach(n => nodes.push({ id: n.atomId, x: n.x, y: n.y, z: n.z, mass: 1.0 }));
    chem.edges.forEach(e => links.push({ source: chem.nodes[e[0]].atomId, target: chem.nodes[e[1]].atomId }));
  });
  worker.value.postMessage({ type: "init", data: { nodes, links } });
}

function refreshMeshes() {
  molGroups.forEach((group, i) => {
    const chem = (i === molGroups.length - 1) ? sandboxChem.value : contextMolecules.value[i];
    const points = group.children.find(c => c instanceof THREE.Points);
    const lines = group.children.find(c => c instanceof THREE.LineSegments);
    const labels = group.children.filter(c => c instanceof THREE.Group);
    
    if (points) {
      const attr = points.geometry.attributes.position;
      chem.nodes.forEach((n, idx) => {
        attr.setXYZ(idx, n.x, n.y, n.z);
        if (labels[idx]) labels[idx].position.set(n.x, n.y, n.z);
      });
      attr.needsUpdate = true;
    }
    if (lines) {
      const attr = lines.geometry.attributes.position;
      chem.nodes.forEach((n, idx) => attr.setXYZ(idx, n.x, n.y, n.z));
      attr.needsUpdate = true;
    }
  });
}

function toggleLabels() { showLabels.value = (showLabels.value + 1) % 3; refreshScene(); }
function animate() { requestAnimationFrame(animate); controls?.update(); renderer?.render(scene, camera); labelRenderer?.render(scene, camera); }

onMounted(() => {
  initThree();
  initWorker();
  animate();
  generateRandomSoup();
});

onUnmounted(() => {
  worker.value?.terminate();
  renderer?.dispose();
  labelRenderer?.domElement.remove();
});

function generateRandomSoup() {
  for (let i = 0; i < 6; i++) {
    const c = new Chemical(`rnd_${i}`);
    c.generateRandom(3 + Math.floor(Math.random() * 4));
    contextMolecules.value.push(c);
  }
  refreshScene();
}
</script>

<style scoped>
.slider-dna { @apply slider-dna; }
.atom-tag { @apply atom-tag; }
.custom-scrollbar { @apply custom-scrollbar; }
</style>