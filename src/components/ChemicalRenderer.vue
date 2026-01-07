<template>
  <div class="chemical-designer-container absolute inset-0 overflow-hidden bg-void flex flex-col font-mono text-xs">
    
    <!-- 1. STATS: Precise Cell Viewer Style (High Density, No Scroll) -->
    <div class="absolute top-4 inset-x-4 flex flex-col items-center pointer-events-none z-[60]">
      <div class="flex items-center gap-x-4 gap-y-1 pointer-events-auto !bg-black/80 border border-white/10 px-4 py-2 rounded-2xl shadow-2xl flex-wrap justify-center text-[10px]">
        <div v-for="(val, label) in contextStats" :key="label" class="flex gap-1.5 items-center shrink-0">
          <span class="text-gray-500 capitalize font-black">{{ label }}</span>
          <span class="text-primary-500 font-black">{{ val }}</span>
        </div>
      </div>
    </div>

    <!-- 2. MAIN SIMULATION VIEWPORT -->
    <div ref="container" class="absolute inset-0 w-full h-full z-10 touch-none"></div>

    <!-- 3. VIEWPORT ACTIONS -->
    <div class="absolute top-16 left-4 right-4 flex items-center justify-between pointer-events-none z-[60]">
       <div class="flex gap-2 pointer-events-auto">
          <button @click="cycleLabels" class="h-8 px-3 rounded-xl bg-black/60 border border-white/10 text-[9px] font-black uppercase text-white/50 hover:text-white">
             {{ ['Off', 'Short', 'Full'][showLabels] }}
          </button>
       </div>
       <div class="flex gap-2 pointer-events-auto">
          <button @click="reactRandomPair" class="h-8 px-4 rounded-xl bg-primary-500 text-dark-950 font-black uppercase text-[10px] shadow-glow-primary">React</button>
          <button @click="cleanContext" class="h-8 w-8 flex-center rounded-xl bg-red-500/20 text-red-400 border border-red-500/20 hover:bg-red-500/40">
             <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h14" /></svg>
          </button>
       </div>
    </div>

    <!-- 4. MOBILE DASHBOARD -->
    <div 
      class="absolute bottom-4 inset-x-4 pointer-events-auto panel-glass rounded-[2rem] flex flex-col z-50 transition-all duration-500 border-white/10 overflow-hidden shadow-2xl"
      :class="isFolded ? 'h-16' : 'h-[65vh] max-h-[calc(100vh-160px)]'"
    >
      <div class="flex items-center justify-between px-6 h-16 shrink-0 border-b border-white/10 bg-white/2 cursor-pointer" @click="isFolded = !isFolded">
        <div class="flex p-1 bg-black/60 rounded-xl border border-white/10" @click.stop>
          <button 
            v-for="t in ['Builder', 'Registry', 'Logs']" :key="t" 
            @click="activeTab = t"
            class="px-4 py-1.5 rounded-lg text-[10px] font-black capitalize transition-all"
            :class="activeTab === t ? 'bg-primary-500 text-dark-950 shadow-glow-primary' : 'text-dark-400'"
          >
            {{ t }}
          </button>
        </div>
        
        <div class="w-8 h-8 rounded-full bg-white/5 flex-center text-dark-400 transition-transform duration-500" :class="{ 'rotate-180': isFolded }">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>

      <div v-if="!isFolded" class="flex-1 overflow-hidden flex flex-col animate-in fade-in duration-300">
        <div v-if="activeTab === 'Builder'" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 p-4 flex flex-col gap-4 overflow-y-auto custom-scrollbar">
            <div class="h-52 rounded-3xl bg-black/90 border border-white/10 relative overflow-hidden shrink-0 shadow-inner">
               <div ref="sandboxContainer" class="absolute inset-0 z-10"></div>
               <div v-if="sandboxChem.nodes.length" class="absolute top-4 left-5 z-20 flex flex-col pointer-events-none">
                  <span class="text-lg font-black text-white leading-none tracking-tight">{{ sandboxChem.generateRationalNotation(0) }}</span>
                  <span class="mt-1 text-[9px] font-black text-primary-500 uppercase tracking-widest opacity-80">{{ (sandboxChem.deriveMolecularProperties().stability * 100).toFixed(0) }}% Stable</span>
               </div>
               <div v-if="sandboxChem.nodes.length" class="absolute bottom-4 right-4 z-20 flex gap-2">
                  <button @click="injectSandboxToMain" class="btn-primary !py-1.5 !px-4 !rounded-lg !text-[10px] shadow-glow-primary font-black uppercase">Push</button>
                  <button @click="clearSandbox" class="btn-dna bg-red-500/10 text-red-400 border border-red-500/20 !py-1.5 !px-4 !rounded-lg text-[10px] font-black uppercase">Reset</button>
               </div>
            </div>
            <div v-if="sandboxChem.nodes.length" class="flex gap-2 overflow-x-auto no-scrollbar py-1 shrink-0">
              <div v-for="(node, idx) in sandboxChem.nodes" :key="idx" class="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-white/5 shrink-0">
                <div class="w-2 h-2 rounded-full" :style="{ backgroundColor: getAtomColor(node) }"></div>
                <span class="text-[10px] font-black text-white uppercase">{{ getAtomSymbol(node) }}</span>
                <button @click="removeAtomFromSandbox(idx)" class="ml-1 text-red-500/30 hover:text-red-500"><svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg></button>
              </div>
            </div>
            <div class="flex-1 min-h-[300px]">
              <PeriodicTable @select-element="addAtomByType" />
            </div>
          </div>
        </div>

        <div v-if="activeTab === 'Registry'" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-3">
            <div v-for="(mol, idx) in contextMolecules" :key="idx" class="p-4 rounded-[1.5rem] bg-white/2 border border-white/5 flex justify-between items-center hover:bg-white/5 transition-all">
              <div class="flex flex-col pr-4 overflow-hidden">
                <span class="text-[14px] font-black text-white truncate">{{ mol.generateRationalNotation(0) }}</span>
                <span class="text-[9px] text-dark-500 font-mono mt-1 uppercase tracking-widest">ID: {{ mol.id.split('_').pop().substring(0,8) }}</span>
              </div>
              <div class="flex gap-2 shrink-0">
                <button @click.stop="saveMolecule(mol)" class="p-2 rounded-xl bg-primary-500/10 text-primary-500 hover:bg-primary-500/20"><svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" /></svg></button>
                <button @click.stop="removeMolecule(idx)" class="p-2 rounded-xl bg-red-500/10 text-red-400 hover:bg-red-500/20"><svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg></button>
              </div>
            </div>
          </div>
        </div>

        <div v-if="activeTab === 'Logs'" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-3">
            <div v-for="(log, lIdx) in reactionLogs" :key="lIdx" class="p-4 rounded-[1.5rem] bg-white/2 border border-white/5 border-l-4 border-primary-500/50">
              <div class="flex justify-between items-start mb-2">
                <span class="text-[10px] font-black text-primary-500 uppercase tracking-[0.2em]">{{ log.type }}</span>
                <span class="text-[9px] text-dark-500 font-mono">{{ log.time }}</span>
              </div>
              <p class="text-[13px] text-white/90 font-black leading-relaxed">{{ log.desc }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref, computed, reactive, watch, nextTick } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { Chemical } from "../flower/chemical.js";
import PeriodicTable from "./lab/PeriodicTable.vue";
import { useFlowerStore } from "../store/flowerStore";

const flowerStore = useFlowerStore();

// --- STATE ---
const isFolded = ref(false);
const activeTab = ref('Builder');
const showLabels = ref(2); 
const reactionLogs = ref([]);

// --- THREE ENGINES ---
const container = ref(null);
const sandboxContainer = ref(null);
let scene, camera, renderer, labelRenderer, controls;
let sScene, sCamera, sRenderer, sLabelRenderer, sControls;
let mainGroup = null;
let sGroup = null;
const worker = ref(null);
const atomMap = new Map();
const contextMolecules = ref([]);
const sandboxChem = ref(new Chemical("sandbox"));
const env = ref({ temperature: 298 });

// Initialize with some random molecules if empty
function initDefaultMolecules() {
}

const triggerSandboxUpdate = () => {
  const old = sandboxChem.value;
  sandboxChem.value = null;
  sandboxChem.value = old;
};

function cycleLabels() {
  showLabels.value = (showLabels.value + 1) % 3;
  refreshScene();
}

const contextStats = computed(() => {
  if (contextMolecules.value.length === 0) return { Mols: 0, Mass: 0, Stab: '0%' };
  let count = contextMolecules.value.length;
  let p = { mass: 0, stiff: 0, fluid: 0, energy: 0, signal: 0, react: 0, perm: 0, stab: 0 };
  contextMolecules.value.forEach(m => {
    const d = m.deriveMolecularProperties();
    p.mass += d.size; p.stiff += d.stiffness; p.fluid += d.fluidity; p.energy += d.energyDensity;
    p.signal += d.signalPotential; p.react += d.reactivity; p.perm += d.penetrability; p.stab += d.stability;
  });
  return {
    Mols: count, Mass: Math.round(p.mass), Stab: `${Math.round(p.stab/count * 100)}%`,
    Stiff: (p.stiff/count).toFixed(2), Fluid: (p.fluid/count).toFixed(2),
    Energy: (p.energy/count).toFixed(2), Signal: (p.signal/count).toFixed(2),
    React: (p.react/count).toFixed(2), Perm: (p.perm/count).toFixed(2)
  };
});

// --- CORE ACTIONS ---
function getAtomColor(node) {
  const [r, g, b] = Chemical.getNodeColor(node);
  return `rgb(${r*255}, ${g*255}, ${b*255})`;
}
function getAtomSymbol(node) {
  return String.fromCharCode(65 + ((node.type >> 4) & 0x0f)) + String.fromCharCode(97 + (node.type & 0x0f));
}

function removeAtomFromSandbox(idx) {
  sandboxChem.value.nodes.splice(idx, 1);
  sandboxChem.value.edges = [];
  if (sandboxChem.value.nodes.length > 1) {
    for (let i = 0; i < sandboxChem.value.nodes.length - 1; i++) {
       for (let j = i + 1; j < sandboxChem.value.nodes.length; j++) {
          const sA = Chemical.getUnsaturatedSlots(sandboxChem.value.nodes[i], sandboxChem.value.edges);
          const sB = Chemical.getUnsaturatedSlots(sandboxChem.value.nodes[j], sandboxChem.value.edges);
          if (sA > 0 && sB > 0) sandboxChem.value.addEdgeIncremental(i, j, 0);
       }
    }
  }
  sandboxChem.value.initTopology();
  triggerSandboxUpdate();
  refreshScene();
}

function addAtomByType(element) {
  const type = element.type;
  const newNode = {
    atomId: Math.floor(Math.random() * 10000000),
    type, id: sandboxChem.value.nodes.length,
    x: (Math.random()-0.5)*10, y: (Math.random()-0.5)*10, z: (Math.random()-0.5)*10
  };
  sandboxChem.value.nodes.push(newNode);
  if (sandboxChem.value.nodes.length > 1) {
     const lastIdx = sandboxChem.value.nodes.length - 1;
     for (let i = 0; i < lastIdx; i++) {
        const sA = Chemical.getUnsaturatedSlots(sandboxChem.value.nodes[i], sandboxChem.value.edges);
        const sB = Chemical.getUnsaturatedSlots(sandboxChem.value.nodes[lastIdx], sandboxChem.value.edges);
        if (sA > 0 && sB > 0) { sandboxChem.value.addEdgeIncremental(i, lastIdx, 0); break; }
     }
  }
  sandboxChem.value.initTopology();
  triggerSandboxUpdate();
  refreshScene();
}

function injectSandboxToMain() {
  if (!sandboxChem.value?.nodes.length) return;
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
  flowerStore.addCustomChemical({ notation: m.generateRationalNotation(0), descriptor: m.getDescriptor().toString(16) });
}

function reactRandomPair() {
  if (contextMolecules.value.length < 2) return;
  const i = Math.floor(Math.random() * contextMolecules.value.length);
  let j = Math.floor(Math.random() * contextMolecules.value.length);
  while (i === j) j = Math.floor(Math.random() * contextMolecules.value.length);
  const molA = contextMolecules.value[i], molB = contextMolecules.value[j];
  const res = molA.reactWith(molB, { temperature: env.value.temperature });
  if (res.thermodynamics) {
    reactionLogs.value.unshift({ type: res.thermodynamics.type, desc: `${molA.generateRationalNotation(0)} + ${molB.generateRationalNotation(0)}`, time: new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' }) });
    const toRemove = [i, j].sort((a, b) => b - a);
    toRemove.forEach(idx => contextMolecules.value.splice(idx, 1));
    contextMolecules.value.push(...res.products);
    refreshScene();
  }
}

function removeMolecule(idx) { contextMolecules.value.splice(idx, 1); refreshScene(); }
function cleanContext() { contextMolecules.value = []; reactionLogs.value = []; refreshScene(); }

function createMoleculeGroup(chem, isSandbox) {
  const group = new THREE.Group();
  if (!chem.nodes.length) return group;
  const nodes = chem.nodes.map(n => ({ 
    ...n, 
    x: isNaN(n.x) ? 0 : n.x, 
    y: isNaN(n.y) ? 0 : n.y, 
    z: isNaN(n.z) ? 0 : n.z 
  }));
  if (isSandbox) {
    const links = chem.edges;
    for (let t = 0; t < 50; t++) {
      links.forEach(l => {
        const s = nodes[l[0]], t_ = nodes[l[1]];
        if (!s || !t_) return;
        const dx = t_.x - s.x, dy = t_.y - s.y, dz = t_.z - s.z;
        const d = Math.sqrt(dx*dx + dy*dy + dz*dz) || 1;
        const f = (d - 4) * 0.1;
        s.x += (dx/d)*f; s.y += (dy/d)*f; s.z += (dz/d)*f;
        t_.x -= (dx/d)*f; t_.y -= (dy/d)*f; t_.z -= (dz/d)*f;
      });
      nodes.forEach(n1 => {
        nodes.forEach(n2 => {
          if (n1 === n2) return;
          const dx = n2.x - n1.x, dy = n2.y - n1.y, dz = n2.z - n1.z;
          const d = Math.sqrt(dx*dx + dy*dy + dz*dz) || 1;
          if (d < 8) { const f = -2 / (d * d); n1.x += (dx/d)*f; n1.y += (dy/d)*f; n1.z += (dz/d)*f; }
        });
      });
    }
    nodes.forEach((n, i) => { 
      chem.nodes[i].x = isNaN(n.x) ? 0 : n.x; 
      chem.nodes[i].y = isNaN(n.y) ? 0 : n.y; 
      chem.nodes[i].z = isNaN(n.z) ? 0 : n.z; 
    });
  }

  const pos = new Float32Array(nodes.length * 3);
  const col = new Float32Array(nodes.length * 3);
  nodes.forEach((n, i) => {
    pos[i*3] = n.x; pos[i*3+1] = n.y; pos[i*3+2] = n.z;
    const [r,g,b] = Chemical.getNodeColor(n);
    col[i*3] = r; col[i*3+1] = g; col[i*3+2] = b;
    
    // Always register in atomMap for physics updates
    let lbl = null;
    if (showLabels.value > 0) {
      const labelData = chem.getAtomLabel(chem.nodes[i]);
      const div = document.createElement("div"); div.className = "atom-label";
      if (showLabels.value === 2) {
        div.innerHTML = `<div class="type-container" style="background-color: rgba(${r*255}, ${g*255}, ${b*255}, 0.7); color: ${ (r*0.299 + g*0.587 + b*0.114 > 0.5) ? '#000' : '#fff' }"><span>${labelData.type}</span></div><div class="valence-dots">${Array(labelData.valence).fill().map((_, dI) => `<span class="dot ${dI < labelData.usedValence ? 'filled' : ''}"></span>`).join('')}</div>`;
      } else {
        div.innerHTML = `<div class="px-1.5 py-0.5 rounded-md bg-black/60 border border-white/10 text-[9px] font-black text-primary-500">${labelData.type}</div>`;
      }
      lbl = new CSS2DObject(div); lbl.position.set(n.x, n.y, n.z); group.add(lbl);
    }
    if (!isSandbox) atomMap.set(n.atomId, { node: chem.nodes[i], lbl });
  });
  const pG = new THREE.BufferGeometry(); pG.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); pG.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  group.add(new THREE.Points(pG, new THREE.PointsMaterial({ vertexColors: true, size: isSandbox ? 1.5 : 0.8, sizeAttenuation: true, transparent: true, opacity: 0.9 })));
  if (chem.edges.length) {
    const bP = new Float32Array(chem.edges.length * 6);
    chem.edges.forEach((e, i) => {
      const a = nodes[e[0]], b = nodes[e[1]]; if (!a || !b) return;
      bP[i*6] = a.x; bP[i*6+1] = a.y; bP[i*6+2] = a.z; bP[i*6+3] = b.x; bP[i*6+4] = b.y; bP[i*6+5] = b.z;
    });
    const bG = new THREE.BufferGeometry(); bG.setAttribute("position", new THREE.Float32BufferAttribute(bP, 3));
    group.add(new THREE.LineSegments(bG, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3 })));
  }
  return group;
}

function refreshScene() {
  if (!scene) return;
  if (mainGroup) {
    mainGroup.children.forEach(g => {
      g.children.forEach(c => { 
        if (c instanceof CSS2DObject) {
          if (c.element && c.element.parentNode) c.element.parentNode.removeChild(c.element);
        }
        if (c.geometry) c.geometry.dispose(); 
        if (c.material) c.material.dispose(); 
      });
    });
    scene.remove(mainGroup);
  }
  mainGroup = new THREE.Group();
  scene.add(mainGroup);
  atomMap.clear();
  contextMolecules.value.forEach((m, idx) => {
    mainGroup.add(createMoleculeGroup(m, false));
  });
  if (sScene && sandboxChem.value) {
    if (sGroup) {
      sGroup.children.forEach(c => { 
        if (c instanceof CSS2DObject) {
          if (c.element && c.element.parentNode) c.element.parentNode.removeChild(c.element);
        }
        if (c.geometry) c.geometry.dispose(); 
        if (c.material) c.material.dispose(); 
      });
      sScene.remove(sGroup);
    }
    sGroup = createMoleculeGroup(sandboxChem.value, true);
    sScene.add(sGroup);
    const nodes = sandboxChem.value.nodes;
    if (nodes.length > 0) {
      let maxD = 0; nodes.forEach(n => { const d = Math.sqrt(n.x*n.x + n.y*n.y + n.z*n.z); if (d > maxD) maxD = d; });
      sCamera.position.z = Math.max(15, maxD * 3.5);
    }
  }
  updatePhysics();
}

function initThree() {
  if (!container.value) return;
  const w = container.value.clientWidth, h = container.value.clientHeight;
  if (w === 0 || h === 0) { nextTick(() => initThree()); return; }
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(50, w/h, 0.1, 2000); camera.position.set(0, 0, 120);
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); renderer.setSize(w, h);
  renderer.setPixelRatio(window.devicePixelRatio); container.value.appendChild(renderer.domElement);
  labelRenderer = new CSS2DRenderer(); labelRenderer.setSize(w, h);
  labelRenderer.domElement.style.position = "absolute"; labelRenderer.domElement.style.top = "0px";
  labelRenderer.domElement.style.pointerEvents = "none"; container.value.appendChild(labelRenderer.domElement);
  controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true;
  scene.add(new THREE.AmbientLight(0xffffff, 1.2));
  refreshScene();
}

function initSandboxThree() {
  if (!sandboxContainer.value) return;
  const w = sandboxContainer.value.clientWidth, h = sandboxContainer.value.clientHeight;
  if (w === 0 || h === 0) { nextTick(() => initSandboxThree()); return; }
  sScene = new THREE.Scene(); sCamera = new THREE.PerspectiveCamera(45, w/h, 0.1, 1000); sCamera.position.z = 20;
  sRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); sRenderer.setSize(w, h);
  sRenderer.setPixelRatio(window.devicePixelRatio); sandboxContainer.value.appendChild(sRenderer.domElement);
  sLabelRenderer = new CSS2DRenderer(); sLabelRenderer.setSize(w, h);
  sLabelRenderer.domElement.style.position = "absolute"; sLabelRenderer.domElement.style.top = "0px";
  sLabelRenderer.domElement.style.pointerEvents = "none"; sandboxContainer.value.appendChild(sLabelRenderer.domElement);
  sControls = new OrbitControls(sCamera, sRenderer.domElement); sControls.enableDamping = true;
  sScene.add(new THREE.AmbientLight(0xffffff, 1.5));
  refreshScene();
}

function initWorker() {
  if (worker.value) worker.value.terminate();
  worker.value = new Worker(new URL("../flower/chemworker.js", import.meta.url), { type: "module" });
  worker.value.onmessage = (e) => {
    if (e.data.type === "tick") { 
      e.data.nodes.forEach(wn => { 
        const entry = atomMap.get(wn.id); 
        if (entry) { 
          entry.node.x = isNaN(wn.x) ? (Math.random()-0.5) : wn.x; 
          entry.node.y = isNaN(wn.y) ? (Math.random()-0.5) : wn.y; 
          entry.node.z = isNaN(wn.z) ? (Math.random()-0.5) : wn.z; 
        } 
      }); 
      refreshMeshes(); 
    }
  };
}

function updatePhysics() {
  if (!worker.value) return;
  const nodes = [], links = [];
  contextMolecules.value.forEach(chem => {
    chem.nodes.forEach(n => {
      // If position is (0,0,0) or NaN, provide tiny jitter to ensure 3D volume
      const isInitial = (n.x === 0 && n.y === 0 && n.z === 0) || isNaN(n.x);
      nodes.push({ 
        id: n.atomId, 
        x: isInitial ? (Math.random()-0.5)*2 : n.x, 
        y: isInitial ? (Math.random()-0.5)*2 : n.y, 
        z: isInitial ? (Math.random()-0.5)*2 : n.z, 
        mass: 1.0 
      });
    });
    chem.edges.forEach(e => { if (chem.nodes[e[0]] && chem.nodes[e[1]]) links.push({ source: chem.nodes[e[0]].atomId, target: chem.nodes[e[1]].atomId }); });
  });
  worker.value.postMessage({ type: "init", data: { nodes, links } });
}

function refreshMeshes() {
  if (!mainGroup) return;
  mainGroup.children.forEach((molGroup, molIdx) => {
    const mol = contextMolecules.value[molIdx]; if (!mol) return;
    const points = molGroup.children.find(c => c instanceof THREE.Points);
    const lines = molGroup.children.find(c => c instanceof THREE.LineSegments);
    if (points) {
      const attr = points.geometry.attributes.position;
      mol.nodes.forEach((n, idx) => { 
        attr.setXYZ(idx, n.x, n.y, n.z); 
        const entry = atomMap.get(n.atomId);
        if (entry && entry.lbl) entry.lbl.position.set(n.x, n.y, n.z);
      });
      attr.needsUpdate = true;
    }
    if (lines) {
      const attr = lines.geometry.attributes.position;
      mol.edges.forEach((e, idx) => {
        const a = mol.nodes[e[0]], b = mol.nodes[e[1]];
        if (a && b) { attr.setXYZ(idx * 2, a.x, a.y, a.z); attr.setXYZ(idx * 2 + 1, b.x, b.y, b.z); }
      });
      attr.needsUpdate = true;
    }
  });
}

function animate() { 
  requestAnimationFrame(animate); 
  controls?.update(); renderer?.render(scene, camera); labelRenderer?.render(scene, camera); 
  if (sScene) { sControls?.update(); sRenderer?.render(sScene, sCamera); sLabelRenderer?.render(sScene, sCamera); }
}

onMounted(async () => { await nextTick(); initDefaultMolecules(); initThree(); initSandboxThree(); initWorker(); animate(); refreshScene(); });
onUnmounted(() => { worker.value?.terminate(); renderer?.dispose(); sRenderer?.dispose(); if (sLabelRenderer) sLabelRenderer.domElement.remove(); if (labelRenderer) labelRenderer.domElement.remove(); });
watch(activeTab, (t) => { if (t === 'Builder') nextTick(() => { if (!sRenderer) initSandboxThree(); refreshScene(); }); });
</script>

<style>
.atom-label { font-size: 10px; line-height: 10px; display: flex; flex-direction: column; align-items: center; gap: 2px; pointer-events: none; }
.type-container { padding: 2px 4px; border-radius: 3px; display: inline-flex; align-items: center; gap: 2px; }
.valence-dots { display: flex; gap: 2px; background: none; }
.dot { width: 4px; height: 4px; border-radius: 50%; border: 1px solid #aaa; background: #000; }
.dot.filled { background: #aaa; }
.shadow-glow-primary { box-shadow: 0 0 15px rgba(0, 255, 136, 0.3); }
.no-scrollbar::-webkit-scrollbar { display: none; }
.no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
</style>