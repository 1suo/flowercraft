<template>
  <div class="chemical-designer-container absolute inset-0 overflow-hidden bg-void flex flex-col font-mono text-xs">
    <div class="absolute top-4 inset-x-4 flex flex-col items-center pointer-events-none z-[60]">
      <div class="flex items-center gap-x-4 gap-y-1 pointer-events-auto !bg-black/80 border border-white/10 px-4 py-2 rounded-2xl shadow-2xl flex-wrap justify-center text-[10px]">
        <div v-for="(val, label) in contextStats" :key="label" class="flex gap-1.5 items-center shrink-0">
          <span class="text-gray-500 capitalize font-black">{{ label }}</span>
          <span class="text-primary-500 font-black">{{ val }}</span>
        </div>
      </div>
    </div>
    <div ref="container" class="absolute inset-0 w-full h-full z-10 touch-none"></div>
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
    <div class="absolute bottom-4 inset-x-4 pointer-events-auto panel-glass rounded-[2rem] flex flex-col z-50 transition-all duration-500 border-white/10 overflow-hidden shadow-2xl" :class="isFolded ? 'h-16' : 'h-[65vh] max-h-[calc(100vh-160px)]'">
      <div class="flex items-center justify-between px-6 h-16 shrink-0 border-b border-white/10 bg-white/2 cursor-pointer" @click="isFolded = !isFolded">
        <div class="flex p-1 bg-black/60 rounded-xl border border-white/10" @click.stop>
          <button v-for="t in ['Builder', 'Registry', 'Logs']" :key="t" @click="activeTab = t" class="px-4 py-1.5 rounded-lg text-[10px] font-black capitalize transition-all" :class="activeTab === t ? 'bg-primary-500 text-dark-950 shadow-glow-primary' : 'text-dark-400'">{{ t }}</button>
        </div>
        <div class="w-8 h-8 rounded-full bg-white/5 flex-center text-dark-400 transition-transform duration-500" :class="{ 'rotate-180': isFolded }">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M19 9l-7 7-7-7" /></svg>
        </div>
      </div>
      <div v-if="!isFolded" class="flex-1 overflow-hidden flex flex-col animate-in fade-in duration-300">
        <div v-if="activeTab === 'Builder'" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 p-4 flex flex-col gap-4 overflow-y-auto custom-scrollbar">
            <div class="h-52 rounded-3xl bg-black/90 border border-white/10 relative overflow-hidden shrink-0 shadow-inner">
               <div ref="sandboxContainer" class="absolute inset-0 z-10"></div>
               <div v-if="sandboxFragments.length" class="absolute top-4 left-5 z-20 flex flex-col gap-1 pointer-events-none">
                  <div v-for="(frag, i) in sandboxFragments" :key="i" class="text-sm font-black text-white leading-none tracking-tight">
                    {{ frag.generateRationalNotation(0) }}
                  </div>
                  <span class="mt-1 text-[9px] font-black text-primary-500 uppercase tracking-widest opacity-80">{{ sandboxFragments.length }} molecule(s)</span>
               </div>
               <div v-if="sandboxChem.nodes.length" class="absolute bottom-4 right-4 z-20 flex gap-2">
                  <button @click="injectSandboxToMain" class="btn-primary !py-1.5 !px-4 !rounded-lg !text-[10px] shadow-glow-primary font-black uppercase">Push</button>
                  <button @click="clearSandbox" class="btn-dna bg-red-500/10 text-red-400 border border-red-500/20 !py-1.5 !px-4 !rounded-lg text-[10px] font-black uppercase">Reset</button>
               </div>
            </div>
            <div class="flex-1 min-h-[300px]"><PeriodicTable @select-element="addAtomByType" /></div>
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
                <button @click.stop="removeMolecule(idx)" class="p-2 rounded-xl bg-red-500/10 text-red-400 hover:bg-red-500/20"><svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg></button>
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
const isFolded = ref(false);
const activeTab = ref('Builder');
const showLabels = ref(2); 
const reactionLogs = ref([]);

const container = ref(null);
const sandboxContainer = ref(null);
let scene, camera, renderer, labelRenderer, controls;
let sScene, sCamera, sRenderer, sLabelRenderer, sControls;
let mainGroup = null;
let sGroup = null;
const worker = ref(null);
const atomIndex = new Map(); // atomId -> node reference
const contextMolecules = ref([]);
const sandboxChem = ref(new Chemical("sandbox"));
const env = ref({ temperature: 298 });

function initDefaultMolecules() {
  if (contextMolecules.value.length === 0) {
    for (let i = 0; i < 4; i++) {
      const c = new Chemical(`init_${i}`);
      c.generateRandom(Math.floor(4 + Math.random() * 4));
      contextMolecules.value.push(c);
    }
  }
}

function cycleLabels() { showLabels.value = (showLabels.value + 1) % 3; refreshScene(); }

const contextStats = computed(() => {
  if (contextMolecules.value.length === 0) return { Mols: 0, Mass: 0, Stab: '0%' };
  let count = contextMolecules.value.length;
  let p = { mass: 0, stab: 0 };
  contextMolecules.value.forEach(m => { const d = m.deriveMolecularProperties(); p.mass += d.size; p.stab += d.stability; });
  return { Mols: count, Mass: Math.round(p.mass), Stab: `${Math.round(p.stab/count * 100)}%` };
});

const sandboxFragments = computed(() => {
  if (!sandboxChem.value || sandboxChem.value.nodes.length === 0) return [];
  return sandboxChem.value.splitIntoFragments();
});

function getAtomColor(node) { const [r, g, b] = Chemical.getNodeColor(node); return `rgb(${r*255}, ${g*255}, ${b*255})`; }
function getAtomSymbol(node) { return Chemical.getAtomSymbol(node); }

function removeAtomFromSandbox(idx) { 
  sandboxChem.value.nodes.splice(idx, 1); 
  sandboxChem.value.edges = []; 
  sandboxChem.value.initTopology(); 
  if (sScene) {
    if (sGroup) { 
      sGroup.children.forEach(c => { 
        if (c instanceof CSS2DObject) { if (c.element?.parentNode) c.element.parentNode.removeChild(c.element); }
        if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); 
      }); 
      sScene.remove(sGroup); 
    }
    sGroup = createMoleculeGroup(sandboxChem.value, true); 
    sScene.add(sGroup);
  }
}

function addAtomByType(element) {
  const newNode = { 
    atomId: Math.floor(Math.random() * 10000000), 
    type: element.type, 
    id: sandboxChem.value.nodes.length, 
    x: (Math.random()-0.5)*5, 
    y: (Math.random()-0.5)*5, 
    z: (Math.random()-0.5)*5 
  };
  sandboxChem.value.nodes.push(newNode); 
  sandboxChem.value.initTopology(); 
  if (sScene) {
    if (sGroup) { 
      sGroup.children.forEach(c => { 
        if (c instanceof CSS2DObject) { if (c.element?.parentNode) c.element.parentNode.removeChild(c.element); }
        if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); 
      }); 
      sScene.remove(sGroup); 
    }
    sGroup = createMoleculeGroup(sandboxChem.value, true); 
    sScene.add(sGroup);
  }
}
function injectSandboxToMain() { 
  if (!sandboxChem.value?.nodes.length) return; 
  const clone = sandboxChem.value.clone(); 
  clone.id = `user_${Date.now()}`;
  const fragments = clone.splitIntoFragments();
  contextMolecules.value.push(...fragments);
  clearSandbox(); 
}
function clearSandbox() { sandboxChem.value = new Chemical("sandbox"); refreshScene(); }
function saveMolecule(m) { flowerStore.addCustomChemical({ notation: m.generateRationalNotation(0), descriptor: m.getDescriptor().toString(16) }); }

function reactRandomPair() {
  if (contextMolecules.value.length < 2) return;
  const i = Math.floor(Math.random() * contextMolecules.value.length), j = (i + 1) % contextMolecules.value.length;
  const molA = contextMolecules.value[i], molB = contextMolecules.value[j];
  
  // Store positions before reaction
  const posMap = new Map();
  molA.nodes.forEach(n => posMap.set(n.atomId, {x: n.x, y: n.y, z: n.z}));
  molB.nodes.forEach(n => posMap.set(n.atomId, {x: n.x, y: n.y, z: n.z}));
  
  const res = molA.reactWith(molB, { temperature: env.value.temperature });
  if (res.thermodynamics) {
    reactionLogs.value.unshift({ type: res.thermodynamics.type, desc: `${molA.generateRationalNotation(0)} + ${molB.generateRationalNotation(0)}`, time: new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' }) });
    const toRemove = [i, j].sort((a, b) => b - a); toRemove.forEach(idx => contextMolecules.value.splice(idx, 1));
    const allProducts = [];
    res.products.forEach(p => {
      // Restore positions for product nodes
      p.nodes.forEach(n => {
        const saved = posMap.get(n.atomId);
        if (saved) {
          n.x = saved.x;
          n.y = saved.y;
          n.z = saved.z;
        }
      });
      allProducts.push(...p.splitIntoFragments());
    });
    contextMolecules.value.push(...allProducts);
    refreshScene();
    updatePhysics(); // Restart physics with new structure
  }
}

function removeMolecule(idx) { contextMolecules.value.splice(idx, 1); refreshScene(); }
function cleanContext() { 
  contextMolecules.value = []; 
  reactionLogs.value = []; 
  refreshScene(); 
  updatePhysics(); // Restart physics for clean slate
}

function createMoleculeGroup(chem, isSandbox) {
  const group = new THREE.Group(); if (!chem.nodes.length) return group;
  const pos = new Float32Array(chem.nodes.length * 3);
  const col = new Float32Array(chem.nodes.length * 3);
  chem.nodes.forEach((n, i) => {
    // Only randomize if coords are truly unset, keep existing positions
    if (n.x === undefined || n.y === undefined || n.z === undefined) { 
      n.x = (Math.random()-0.5)*5; 
      n.y = (Math.random()-0.5)*5; 
      n.z = (Math.random()-0.5)*5; 
    }
    pos[i*3] = n.x; pos[i*3+1] = n.y; pos[i*3+2] = n.z;
    const [r,g,b] = Chemical.getNodeColor(n); col[i*3] = r; col[i*3+1] = g; col[i*3+2] = b;
  });
  const pG = new THREE.BufferGeometry(); pG.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); pG.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  group.add(new THREE.Points(pG, new THREE.PointsMaterial({ vertexColors: true, size: 0.6, sizeAttenuation: true, transparent: true, opacity: 0.9 })));
  if (chem.edges.length) {
    const bG = new THREE.BufferGeometry(); bG.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    bG.setIndex(chem.edges.map(e => [e[0], e[1]]).flat());
    group.add(new THREE.LineSegments(bG, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3 })));
  }
  return group;
}

function refreshScene() {
  if (!scene) return;
  if (mainGroup) {
    mainGroup.children.forEach(g => { g.children.forEach(c => { 
      if (c instanceof CSS2DObject) { if (c.element?.parentNode) c.element.parentNode.removeChild(c.element); }
      if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); 
    }); });
    scene.remove(mainGroup);
  }
  mainGroup = new THREE.Group(); 
  scene.add(mainGroup); 
  atomIndex.clear();
  
  contextMolecules.value.forEach((m, idx) => {
    const g = createMoleculeGroup(m, false);
    g.position.set(0, 0, 0);
    mainGroup.add(g);
  });
  
  // Rebuild atomIndex
  for (const chem of contextMolecules.value) {
    if (chem instanceof Chemical && chem.nodes.length >= 1) {
      for (const n of chem.nodes) {
        if (n && n.atomId !== undefined) {
          atomIndex.set(n.atomId, n);
        }
      }
    }
  }
  
  if (sScene && sandboxChem.value) {
    if (sGroup) { 
      sGroup.children.forEach(c => { 
        if (c instanceof CSS2DObject) { if (c.element?.parentNode) c.element.parentNode.removeChild(c.element); }
        if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); 
      }); 
      sScene.remove(sGroup); 
    }
    sGroup = createMoleculeGroup(sandboxChem.value, true); 
    sScene.add(sGroup);
  }
  
  // DON'T call updatePhysics() here - let physics continue with preserved positions
}

function initThree() {
  if (!container.value) return;
  const w = container.value.clientWidth, h = container.value.clientHeight;
  if (w === 0 || h === 0) { nextTick(() => initThree()); return; }
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(75, w/h, 0.1, 2000); camera.position.set(0, 30, 60);
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); renderer.setSize(w, h);
  renderer.setPixelRatio(window.devicePixelRatio); container.value.appendChild(renderer.domElement);
  labelRenderer = new CSS2DRenderer(); labelRenderer.setSize(w, h);
  labelRenderer.domElement.style.position = "absolute"; labelRenderer.domElement.style.top = "0px";
  labelRenderer.domElement.style.pointerEvents = "none"; container.value.appendChild(labelRenderer.domElement);
  controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true;
  refreshScene();
}

function initSandboxThree() {
  if (!sandboxContainer.value) return;
  const w = sandboxContainer.value.clientWidth, h = sandboxContainer.value.clientHeight;
  if (w === 0 || h === 0) { nextTick(() => initSandboxThree()); return; }
  
  if (sScene && sGroup) {
    sGroup.children.forEach(c => { 
      if (c instanceof CSS2DObject) { if (c.element?.parentNode) c.element.parentNode.removeChild(c.element); }
      if (c.geometry) c.geometry.dispose(); 
      if (c.material) c.material.dispose(); 
    });
    sScene.remove(sGroup);
    sGroup = null;
  }
  
  sScene = new THREE.Scene(); 
  sCamera = new THREE.PerspectiveCamera(45, w/h, 0.1, 1000); 
  sCamera.position.z = 20;
  sRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); 
  sRenderer.setSize(w, h);
  sRenderer.setPixelRatio(window.devicePixelRatio); 
  sandboxContainer.value.appendChild(sRenderer.domElement);
  sLabelRenderer = new CSS2DRenderer(); 
  sLabelRenderer.setSize(w, h);
  sLabelRenderer.domElement.style.position = "absolute"; 
  sLabelRenderer.domElement.style.top = "0px";
  sLabelRenderer.domElement.style.pointerEvents = "none"; 
  sandboxContainer.value.appendChild(sLabelRenderer.domElement);
  sControls = new OrbitControls(sCamera, sRenderer.domElement); 
  sControls.enableDamping = true;
  refreshScene();
}

function initWorker() {
  if (worker.value) worker.value.terminate();
  worker.value = new Worker(new URL("../flower/chemworker.js", import.meta.url), { type: "module" });
  let simulationTimeout = null;
  worker.value.onmessage = (e) => {
    const { type, nodes } = e.data || {};
    if (type === "tick" && Array.isArray(nodes)) {
      for (const wn of nodes) {
        const loc = atomIndex.get(wn.id);
        if (loc && !isNaN(wn.x) && !isNaN(wn.y) && !isNaN(wn.z)) {
          loc.x = wn.x || 0;
          loc.y = wn.y || 0;
          loc.z = wn.z || 0;
        }
      }
      // Rebuild all molecule meshes
      if (mainGroup) {
        mainGroup.children.forEach((g, i) => {
          const mol = contextMolecules.value[i];
          if (mol) updateMeshInGroup(g, mol);
        });
      }
      clearTimeout(simulationTimeout);
      simulationTimeout = setTimeout(() => {
        if (worker.value) worker.value.postMessage({ type: "stop" });
      }, 10000);
    }
  };
}

function updatePhysics() {
  if (!worker.value) return;
  
  // Build flat graph like old version
  const nodes = [];
  const links = [];
  
  contextMolecules.value.forEach(chem => {
    if (!(chem instanceof Chemical) || chem.nodes.length < 1) return;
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
          mass: 1.0
        });
      }
    }
    for (const [s, t] of chem.edges) {
      const sn = chem.nodes[s];
      const tn = chem.nodes[t];
      if (sn && tn && sn.atomId !== undefined && tn.atomId !== undefined) {
        links.push({
          source: sn.atomId,
          target: tn.atomId
        });
      }
    }
  });
  
  if (sandboxChem.value?.nodes.length) {
    for (const n of sandboxChem.value.nodes) {
      if (n && n.atomId !== undefined) {
        nodes.push({
          id: n.atomId,
          x: n.x || ((n.id % 3) - 1) * 5,
          y: n.y || ((Math.floor(n.id / 3) % 3) - 1) * 5,
          z: n.z || ((Math.floor(n.id / 9) % 3) - 1) * 5,
          vx: 0,
          vy: 0,
          vz: 0,
          mass: 1.0
        });
      }
    }
    for (const [s, t] of sandboxChem.value.edges) {
      const sn = sandboxChem.value.nodes[s];
      const tn = sandboxChem.value.nodes[t];
      if (sn && tn && sn.atomId !== undefined && tn.atomId !== undefined) {
        links.push({
          source: sn.atomId,
          target: tn.atomId
        });
      }
    }
  }
  
  worker.value.postMessage({ type: "init", data: { nodes, links } });
}

function updateMeshInGroup(molGroup, mol) {
  if (!mol || !molGroup || mol.nodes.length < 1) return;
  
  // Dispose all existing children
  while (molGroup.children.length) {
    const child = molGroup.children[0];
    molGroup.remove(child);
    if (child.geometry) child.geometry.dispose();
    if (child.material) child.material.dispose();
  }
  
  // Rebuild geometry from scratch
  const pos = new Float32Array(mol.nodes.length * 3);
  const col = new Float32Array(mol.nodes.length * 3);
  
  mol.nodes.forEach((n, i) => {
    pos[i*3] = n.x || 0;
    pos[i*3+1] = n.y || 0;
    pos[i*3+2] = n.z || 0;
    const [r,g,b] = Chemical.getNodeColor(n);
    col[i*3] = r;
    col[i*3+1] = g;
    col[i*3+2] = b;
  });
  
  const pG = new THREE.BufferGeometry();
  pG.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  pG.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const points = new THREE.Points(pG, new THREE.PointsMaterial({
    vertexColors: true,
    size: 0.6,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.9
  }));
  molGroup.add(points);
  
  if (mol.edges.length) {
    const bG = new THREE.BufferGeometry();
    bG.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    bG.setIndex(mol.edges.map(e => [e[0], e[1]]).flat());
    const lines = new THREE.LineSegments(bG, new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.3
    }));
    molGroup.add(lines);
  }
  
  // Recreate labels if needed
  if (showLabels.value > 0) {
    mol.nodes.forEach((n, i) => {
      const labelData = mol.getAtomLabel(n);
      const div = document.createElement("div");
      div.className = "atom-label";
      if (showLabels.value === 2) {
        const [r,g,b] = Chemical.getNodeColor(n);
        div.innerHTML = `<div class="type-container" style="background-color: rgba(${r*255}, ${g*255}, ${b*255}, 0.7); color: ${(r*0.299 + g*0.587 + b*0.114 > 0.5) ? '#000' : '#fff'}"><span>${labelData.type}</span></div><div class="valence-dots">${Array(labelData.valence).fill().map((_, dI) => `<span class="dot ${dI < labelData.usedValence ? 'filled' : ''}"></span>`).join('')}</div>`;
      } else {
        div.innerHTML = `<div class="px-1.5 py-0.5 rounded-md bg-black/60 border border-white/10 text-[9px] font-black text-primary-500">${labelData.type}</div>`;
      }
      const lbl = new CSS2DObject(div);
      lbl.position.set(n.x || 0, n.y || 0, n.z || 0);
      molGroup.add(lbl);
    });
  }
}

function refreshMeshes() {
  if (mainGroup) {
    mainGroup.children.forEach((g, i) => {
      const mol = contextMolecules.value[i];
      if (mol) {
        updateMeshInGroup(g, mol);
      }
    });
  }
  if (sGroup && sandboxChem.value) {
    updateMeshInGroup(sGroup, sandboxChem.value);
  }
}

function animate() { 
  requestAnimationFrame(animate);
  controls?.update(); renderer?.render(scene, camera); labelRenderer?.render(scene, camera); 
  if (sScene) { sControls?.update(); sRenderer?.render(sScene, sCamera); sLabelRenderer?.render(sScene, sCamera); }
}

onMounted(async () => { 
  await nextTick(); 
  initDefaultMolecules(); 
  initThree(); 
  initSandboxThree(); 
  initWorker(); 
  animate(); 
  refreshScene(); 
  updatePhysics(); // Start physics on mount
});
onUnmounted(() => { 
  worker.value?.terminate(); 
  if (renderer) { renderer.dispose(); }
  if (sRenderer) { sRenderer.dispose(); }
  if (labelRenderer && labelRenderer.domElement.parentNode) labelRenderer.domElement.parentNode.removeChild(labelRenderer.domElement);
  if (sLabelRenderer && sLabelRenderer.domElement.parentNode) sLabelRenderer.domElement.parentNode.removeChild(sLabelRenderer.domElement);
});
watch(activeTab, (t) => { 
  if (t === 'Builder') {
    nextTick(() => { 
      if (!sRenderer || !sandboxContainer.value.contains(sRenderer.domElement)) {
        if (sRenderer) {
          sRenderer.dispose();
          if (sLabelRenderer && sLabelRenderer.domElement.parentNode) {
            sLabelRenderer.domElement.parentNode.removeChild(sLabelRenderer.domElement);
          }
        }
        initSandboxThree();
      }
      refreshScene();
    }); 
  }
});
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