<template>
  <div class="chemical-designer-container absolute inset-0 overflow-hidden bg-void flex flex-col font-mono">
    
    <!-- 1. HEADER MONITOR: High density stats -->
    <div class="absolute top-4 left-4 right-4 pointer-events-auto pill-status z-[60]">
      <div class="flex items-center gap-3 border-r border-white/10 pr-4 shrink-0">
        <span class="text-label tracking-tighter">System context</span>
        <Badge variant="glass" size="md" class="!bg-black/40 text-primary-500">{{ contextMolecules.length }} Mols</Badge>
      </div>
      
      <div class="flex-1 flex items-center gap-6 overflow-hidden">
        <div v-for="(val, label) in contextStats" :key="label" class="flex items-center gap-2">
          <span class="text-label opacity-50">{{ label }}</span>
          <span class="text-value tracking-tight">{{ val }}</span>
        </div>
      </div>
      
      <div class="flex items-center gap-2 shrink-0">
         <button @click="reactRandomPair" class="btn-primary !px-4 !py-1.5 !text-[9px]">Collision</button>
         <button @click="cleanContext" class="btn-outline !p-1.5 !rounded-full border-red-900/20 text-red-400" title="Reset">
           <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
             <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h14" />
           </svg>
         </button>
      </div>
    </div>

    <!-- 2. MAIN 3D SIMULATION -->
    <div ref="container" class="absolute inset-0 w-full h-full z-10 touch-none"></div>

    <!-- 3. DASHBOARD: Foldable Bottom Panel -->
    <div 
      class="absolute bottom-4 left-4 right-4 pointer-events-auto panel-glass rounded-organic flex flex-col z-50 transition-all duration-500 ease-in-out overflow-hidden"
      :class="isFolded ? 'h-14' : 'h-[30rem]'"
    >
      <!-- Fold & Tab Header -->
      <div class="flex items-center justify-between px-4 h-14 shrink-0 border-b border-white/5 bg-white/5 cursor-pointer" @click="isFolded = !isFolded">
        <div class="flex items-center gap-4">
          <div class="flex p-1 bg-black/40 rounded-xl border border-white/10" @click.stop>
            <button 
              v-for="t in ['Builder', 'Registry']" :key="t" 
              @click="activeTab = t"
              class="px-6 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all tracking-[0.1em]"
              :class="activeTab === t ? 'bg-primary-500 text-dark-950' : 'text-dark-400 hover:text-white/60'"
            >
              {{ t }}
            </button>
          </div>
          <Transition name="fade">
            <span v-if="activeTab === 'Builder' && sandboxChem.nodes.length" class="text-tiny text-purple-400 animate-pulse tracking-widest">Workspace active</span>
          </Transition>
        </div>

        <div class="w-8 h-8 rounded-full bg-white/5 flex-center text-dark-400 transition-transform duration-500" :class="{ 'rotate-180': isFolded }">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>

      <!-- Main Content -->
      <div v-if="!isFolded" class="flex-1 overflow-hidden flex animate-in fade-in duration-300">
        
        <!-- BUILDER TAB -->
        <div v-if="activeTab === 'Builder'" class="flex-1 flex overflow-hidden">
          <div class="flex-1 p-6 flex flex-col border-r border-white/5 bg-black/20 relative min-w-0">
            <div class="flex justify-between items-center mb-4 shrink-0">
              <span class="text-label">Assembly sandbox</span>
              <div class="flex gap-2">
                <button @click="satisfyValence" class="btn-dna !py-1 !px-3 !text-[8px] bg-primary-500/10 text-primary-500 border border-primary-500/20">Satisfy Valence</button>
                <button @click="clearSandbox" class="btn-dna !py-1 !px-3 !text-[8px] bg-red-500/10 text-red-400 border border-red-500/20">Discard</button>
              </div>
            </div>
            
            <div class="flex-1 rounded-[2.5rem] border border-white/5 bg-black/40 flex-center relative overflow-hidden group shadow-inner">
               <div v-if="sandboxChem.nodes.length" class="text-center p-8 relative z-20">
                  <div class="flex flex-col gap-2 mb-8">
                    <span class="text-5xl font-black text-white tracking-tighter drop-shadow-lg">{{ sandboxChem.generateRationalNotation(0) }}</span>
                    <div class="flex justify-center gap-3">
                      <Badge variant="glass" size="sm" class="text-purple-400 uppercase tracking-widest">{{ (sandboxChem.deriveMolecularProperties().stability * 100).toFixed(0) }}% stable</Badge>
                    </div>
                  </div>
                  <button @click="injectSandboxToMain" class="btn-primary !px-12 !py-4 !text-xs !rounded-2xl shadow-glow-green hover:scale-105 active:scale-95 transition-all">Inject to main context</button>
               </div>
               <div v-else class="text-center opacity-20">
                 <p class="text-label tracking-widest leading-loose">Define traits and add atoms<br/>to start construction</p>
               </div>
               <div class="absolute inset-0 opacity-10 pointer-events-none" style="background-image: radial-gradient(circle at center, #00ff88 0%, transparent 70%)"></div>
            </div>
          </div>

          <!-- Builder Controls -->
          <div class="w-80 p-6 flex flex-col bg-black/40 overflow-y-auto custom-scrollbar">
            <span class="text-label mb-8 tracking-widest">Trait engineering</span>
            <div class="space-y-10 flex-1">
              <div v-for="trait in atomTraits" :key="trait.id" class="space-y-3">
                <div class="flex justify-between items-end">
                  <span class="text-[9px] font-black text-dark-400 uppercase tracking-widest">{{ trait.label }}</span>
                  <span class="text-sm font-black text-primary-500">{{ trait.display(newAtom[trait.id]) }}</span>
                </div>
                <input type="range" v-model.number="newAtom[trait.id]" :min="trait.min" :max="trait.max" step="1" class="slider-dna w-full" />
              </div>
            </div>
            
            <div class="pt-8 border-t border-white/5 shrink-0">
              <button @click="addAtomToSandbox" class="btn-accent w-full py-4 rounded-2xl shadow-glow-purple group">
                <span class="transition-transform group-hover:scale-110">Add atom to assembly</span>
              </button>
            </div>
          </div>
        </div>

        <!-- REGISTRY TAB -->
        <div v-if="activeTab === 'Registry'" class="flex-1 flex flex-col overflow-hidden animate-in fade-in duration-300">
          <div class="flex-1 overflow-y-auto custom-scrollbar p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 content-start bg-black/20">
            <div 
              v-for="(mol, idx) in contextMolecules" :key="idx"
              class="p-4 rounded-3xl bg-white/2 border border-white/5 hover:border-primary-500/20 hover:bg-white/5 transition-all group flex flex-col gap-4 relative overflow-hidden"
            >
              <div class="flex justify-between items-start z-10">
                <div class="flex flex-col">
                  <span class="text-xs font-black text-white tracking-widest uppercase truncate max-w-[120px]">{{ mol.generateRationalNotation(0) }}</span>
                  <span class="text-[7px] text-dark-500 mt-1 uppercase tracking-tighter">Structure hash: {{ mol.id.split('_').pop().substring(0,8) }}</span>
                </div>
                <button @click.stop="removeMolecule(idx)" class="w-6 h-6 rounded-full flex-center text-dark-500 hover:bg-red-500/20 hover:text-red-400 transition-all">&times;</button>
              </div>
              
              <div class="flex items-center justify-between z-10">
                <div class="flex gap-1.5">
                  <Badge variant="glass" size="sm" class="!bg-black/20 border-none">{{ mol.nodes.length }} atoms</Badge>
                  <Badge variant="glass" size="sm" class="!bg-black/20 border-none text-primary-500">{{ (mol.deriveMolecularProperties().stability * 100).toFixed(0) }}% s</Badge>
                </div>
                <div class="flex gap-1 opacity-0 group-hover:opacity-100 transition-all translate-x-2 group-hover:translate-x-0">
                  <button @click.stop="saveMolecule(mol)" class="text-[8px] font-black text-primary-500 bg-primary-500/10 px-2 py-1 rounded-lg border border-primary-500/20 hover:bg-primary-500/20 transition-all">Save to library</button>
                </div>
              </div>
              <!-- Interaction indicator -->
              <div class="absolute inset-0 bg-primary-500/5 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"></div>
            </div>
            <div v-if="contextMolecules.length === 0" class="col-span-full h-64 flex-center flex-col opacity-10 grayscale">
               <span class="text-8xl mb-4 leading-none">🧪</span>
               <span class="text-xs uppercase tracking-[0.3em]">No molecular data</span>
            </div>
          </div>

          <!-- Persistence Band -->
          <div v-if="flowerStore.customChemicals.length" class="p-4 border-t border-white/5 bg-black/40 shrink-0">
            <div class="flex items-center gap-4 overflow-hidden">
              <span class="text-label shrink-0 tracking-widest">Library</span>
              <div class="flex-1 flex gap-2 overflow-x-auto no-scrollbar py-1">
                <div v-for="(saved, sIdx) in flowerStore.customChemicals" :key="sIdx" class="relative group shrink-0">
                  <button class="px-4 py-1.5 rounded-full bg-white/5 border border-white/10 text-[9px] font-black text-primary-500/80 hover:text-primary-500 hover:bg-white/10 hover:border-primary-500/30 transition-all uppercase tracking-widest">
                    {{ saved.notation }}
                  </button>
                  <button @click.stop="flowerStore.removeCustomChemical(sIdx)" class="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-red-500 text-white flex-center text-[8px] opacity-0 group-hover:opacity-100 transition-all z-20">&times;</button>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>

    <!-- 4. FLOATING MICRO-CONTROLS -->
    <div 
      class="absolute left-4 pointer-events-auto pill-status transition-all duration-500 z-[60]"
      :style="{ bottom: isFolded ? '76px' : 'calc(30rem + 24px)' }"
    >
      <span class="text-label opacity-50">Visualization</span>
      <div class="w-px h-3 bg-white/10 mx-1"></div>
      <div class="flex bg-black/40 rounded-full p-0.5 border border-white/10">
        <button 
          v-for="(label, val) in { 0: 'Off', 1: 'Mol', 2: 'At' }" :key="val"
          @click="showLabels = parseInt(val); refreshScene();"
          class="px-3 py-1 rounded-full text-[8px] font-black uppercase transition-all"
          :class="showLabels === parseInt(val) ? 'bg-white/10 text-primary-500' : 'text-dark-400 hover:text-dark-200'"
        >
          {{ label }}
        </button>
      </div>
    </div>

    <!-- 5. FEEDBACK TOAST -->
    <Transition name="slide-up">
      <div v-if="lastReaction" class="absolute bottom-24 left-1/2 -translate-x-1/2 z-[80] pointer-events-none">
        <div class="pill-status px-8 py-3 gap-6 animate-in slide-in-from-bottom-4 duration-500 border-primary-500/20 bg-black/80">
          <div class="flex flex-col">
            <span class="text-[7px] font-black text-primary-500 uppercase tracking-widest mb-1">{{ lastReaction.type }}</span>
            <span class="text-xs font-black text-white tracking-tight">{{ lastReaction.desc }}</span>
          </div>
          <div class="w-px h-6 bg-white/10"></div>
          <div class="flex flex-col items-center">
            <span class="text-[7px] font-black text-dark-400 uppercase tracking-widest mb-1">Stability change</span>
            <span :class="lastReaction.stabilityDelta >= 0 ? 'text-primary-500' : 'text-red-400'" class="text-xs font-bold leading-none">
              {{ lastReaction.stabilityDelta >= 0 ? '+' : '' }}{{ lastReaction.stabilityDelta }}S
            </span>
          </div>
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
  { id: 'valence', label: 'Bond Potential', min: 1, max: 4, display: v => v },
  { id: 'en', label: 'Electronegativity', min: 0, max: 15, display: v => (v/15*3.5).toFixed(2) },
  { id: 'radius', label: 'Spatial Radius', min: 0, max: 3, display: v => (1.0 + v*0.5).toFixed(2) }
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

// --- CORE ACTIONS ---
function addAtomToSandbox() {
  const type = ((newAtom.radius << 6) | (newAtom.en << 2) | (newAtom.valence - 1)) & 0xFF;
  sandboxChem.value.nodes.push({
    atomId: Math.floor(Math.random() * 1000000),
    type, id: sandboxChem.value.nodes.length,
    x: (Math.random()-0.5)*10, y: (Math.random()-0.5)*10, z: (Math.random()-0.5)*10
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
      sandboxChem.value.nodes.push({ atomId: Math.floor(Math.random()*1000000), type: 0, id: newId, x: n.x+(Math.random()-0.5)*4, y: n.y+(Math.random()-0.5)*4, z: n.z+(Math.random()-0.5)*4 });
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

// --- RENDERING ENGINE ---
function initThree() {
  const w = container.value.clientWidth, h = container.value.clientHeight;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, w / h, 0.1, 1000);
  camera.position.set(0, 30, 60);
  
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.value.appendChild(renderer.domElement);
  
  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(w, h);
  labelRenderer.domElement.style.position = "absolute";
  labelRenderer.domElement.style.top = "0px";
  labelRenderer.domElement.style.pointerEvents = "none";
  container.value.appendChild(labelRenderer.domElement);
  
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
}

let groups = [];
function refreshScene() {
  groups.forEach(g => scene.remove(g));
  groups = [];
  atomIndex.clear();
  
  const allMolecules = [...contextMolecules.value, sandboxChem.value];
  allMolecules.forEach((m, idx) => {
    const isSandbox = m.id === "sandbox";
    const group = createGroup(m, isSandbox);
    if (!isSandbox) {
      const angle = (idx / contextMolecules.value.length) * Math.PI * 2;
      const dist = 25 + (idx % 2) * 8;
      group.position.set(Math.cos(angle) * dist, Math.sin(angle) * dist, 0);
    }
    scene.add(group);
    groups.push(group);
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
      d.className = 'atom-tag'; d.textContent = Chemical.getAtomSymbol(n);
      d.style.color = `rgb(${r*255},${g*255},${b*255})`;
      const l = new CSS2DObject(d);
      const a = new THREE.Group(); a.position.set(n.x||0, n.y||0, n.z||0); a.add(l); group.add(a);
    }
  });
  
  const pointsGeo = new THREE.BufferGeometry();
  pointsGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  pointsGeo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  
  const points = new THREE.Points(pointsGeo, new THREE.PointsMaterial({ 
    vertexColors: true, 
    size: isSandbox ? 4 : 2, 
    sizeAttenuation: true,
    transparent: true,
    opacity: isSandbox ? 1.0 : 0.8
  }));
  group.add(points);

  if (chem.edges.length) {
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    bGeo.setIndex(chem.edges.map(e => [e[0], e[1]]).flat());
    group.add(new THREE.LineSegments(bGeo, new THREE.LineBasicMaterial({ 
      color: isSandbox ? 0x00ff88 : 0x555555, 
      transparent: true, 
      opacity: 0.4 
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
  groups.forEach((group, i) => {
    const chem = (i === groups.length - 1) ? sandboxChem.value : contextMolecules.value[i];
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

function animate() { requestAnimationFrame(animate); controls?.update(); renderer?.render(scene, camera); labelRenderer?.render(scene, camera); }

onMounted(() => {
  initThree();
  initWorker();
  animate();
});

onUnmounted(() => {
  worker.value?.terminate();
  renderer?.dispose();
  labelRenderer?.domElement.remove();
});
</script>

<style scoped>
.custom-scrollbar { @apply custom-scrollbar; }
.slider-dna { @apply slider-dna; }
.atom-tag { @apply atom-tag; }

.shadow-glow-purple { box-shadow: 0 0 30px rgba(168, 85, 247, 0.3); }
.shadow-glow-pink { box-shadow: 0 0 30px rgba(255, 0, 102, 0.3); }
.drop-shadow-glow-white { filter: drop-shadow(0 0 10px rgba(255,255,255,0.2)); }

.no-scrollbar::-webkit-scrollbar { display: none; }
.no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
</style>