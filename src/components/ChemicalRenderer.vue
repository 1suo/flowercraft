<template>
  <div class="chemical-designer-container absolute inset-0 overflow-hidden bg-void flex flex-col font-mono text-xs">
    <!-- Top Control Bar: Stats + Buttons in one row -->
    <div class="absolute top-4 inset-x-4 flex items-start justify-between gap-4 pointer-events-none z-[60]">
      <!-- Context Stats -->
      <div class="pointer-events-auto bg-glass-bg/20 border border-glass-border px-4 py-2 rounded-2xl shadow-2xl flex-1 max-w-2xl">
        <div class="flex items-center gap-x-4 gap-y-2 flex-wrap text-[10px]">
          <div v-for="(stat, label) in contextStats" :key="label" class="flex flex-col gap-0.5 shrink-0 min-w-[60px]">
            <div class="flex justify-between items-center gap-2">
              <span class="text-gray-500 capitalize text-[9px]">{{ label }}</span>
              <span class="text-primary-500 text-[10px]">{{ typeof stat.val === 'number' && stat.val < 1 ? stat.val.toFixed(2) : Math.round(stat.val) }}</span>
            </div>
            <div class="h-1 bg-membrane rounded-full overflow-hidden">
              <div class="h-full rounded-full transition-all" :class="`bg-${stat.color}-500`" :style="{ width: Math.min(100, (stat.val / stat.max) * 100) + '%' }"></div>
            </div>
          </div>
        </div>
      </div>

      <!-- Control Buttons -->
      <div class="flex gap-2 pointer-events-auto shrink-0 flex-wrap justify-end">
        <!-- View Control -->
        <button @click="cycleLabels" class="h-8 px-3 rounded-xl bg-black/60 border border-white/10 text-[9px] uppercase text-white/50 hover:text-white">
          {{ ['Off', 'Short', 'Full'][showLabels] }}
        </button>
        
        <!-- Actions Group -->
        <div class="flex gap-2">
          <button @click="reactRandomPair" class="h-8 px-4 rounded-xl bg-primary-500 text-dark-950 uppercase text-[10px] shadow-glow-primary">React</button>
          <button @click="addRandomChemicals" class="h-8 px-3 rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/30 hover:bg-blue-500/40 text-[10px] uppercase">+Random</button>
        </div>
        
        <!-- Context Management Group -->
        <div class="flex gap-2">
          <button @click="saveCurrentContext" class="h-8 w-8 flex-center rounded-xl bg-primary-500/20 text-primary-500 border border-primary-500/30 hover:bg-primary-500/40">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" /></svg>
          </button>
          <button @click="showLoadContextModal = true" class="h-8 w-8 flex-center rounded-xl bg-primary-500/20 text-primary-500 border border-primary-500/30 hover:bg-primary-500/40">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h4a2 2 0 012 2v1M5 19h14a2 2 0 002-2v-5a2 2 0 00-2-2H9a2 2 0 00-2 2v5a2 2 0 01-2 2z" /></svg>
          </button>
          <button @click="cleanContext" class="h-8 w-8 flex-center rounded-xl bg-red-500/20 text-red-400 border border-red-500/20 hover:bg-red-500/40">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h14" /></svg>
          </button>
        </div>
      </div>
    </div>

    <!-- 3D Preview -->
    <Chemical3DPreview 
      ref="mainPreview"
      :chemicals="contextMolecules"
      :show-labels="showLabels"
      :enable-physics="true"
      class="absolute inset-0 w-full h-full z-10 touch-none"
    />
    <div class="absolute bottom-4 inset-x-4 pointer-events-auto panel-glass rounded-[2rem] flex flex-col z-50 transition-all duration-500 border-white/10 overflow-hidden shadow-2xl" :class="isFolded ? 'h-16' : 'h-[65vh] max-h-[calc(100vh-160px)]'">
      <div class="flex items-center justify-between px-6 h-16 shrink-0 border-b border-white/10 bg-white/2 cursor-pointer" @click="isFolded = !isFolded">
        <div class="flex p-1 bg-black/60 rounded-xl border border-white/10" @click.stop>
          <button v-for="t in ['Builder', 'Registry', 'Logs']" :key="t" @click="activeTab = t" class="px-4 py-1.5 rounded-lg text-[10px] font-medium capitalize transition-all" :class="activeTab === t ? 'bg-primary-500 text-dark-950 shadow-glow-primary' : 'text-dark-400'">{{ t }}</button>
        </div>
        <div class="w-8 h-8 rounded-full bg-white/5 flex-center text-dark-400 transition-transform duration-500" :class="{ 'rotate-180': isFolded }">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M19 9l-7 7-7-7" /></svg>
        </div>
      </div>
      <div v-if="!isFolded" class="flex-1 overflow-hidden flex flex-col animate-in fade-in duration-300">
        <div v-if="activeTab === 'Builder'" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 p-4 flex flex-col gap-4 overflow-y-auto custom-scrollbar">
            <div class="flex flex-col gap-2">
              <div class="h-52 rounded-3xl bg-black/90 border border-white/10 relative overflow-hidden shrink-0 shadow-inner">
                <Chemical3DPreview 
                  ref="sandboxPreview"
                  :chemicals="sandboxMolecules"
                  :show-labels="showLabels"
                  :enable-physics="true"
                  :enable-controls="false"
                  :camera-distance="20"
                  class="absolute inset-0 z-10"
                />
                <div v-if="sandboxMolecules.length" class="absolute bottom-4 right-4 z-20 flex gap-2">
                  <button v-if="sandboxMolecules.length > 1" @click="reactSandbox" class="h-8 px-4 rounded-xl bg-primary-500 text-dark-950 uppercase text-[10px] shadow-glow-primary">React</button>
                  <button @click="injectSandboxToMain" class="btn-primary !py-1.5 !px-4 !rounded-lg !text-[10px] shadow-glow-primary uppercase">Push</button>
                  <button @click="clearSandbox" class="btn-dna bg-red-500/10 text-red-400 border border-red-500/20 !py-1.5 !px-4 !rounded-lg text-[10px] uppercase">Reset</button>
                </div>
              </div>
              <div v-if="sandboxFragments.length" class="flex flex-wrap gap-2">
                <ChemicalTag
                  v-for="(mol, i) in sandboxFragments"
                  :key="i"
                  :chemical="mol"
                  :interactive="false"
                  @tap="() => {}"
                >
                  <button @click.stop="removeSandboxMolecule(i)" class="w-3 h-3 flex-center text-red-400 hover:text-red-300 ml-1 relative z-10">×</button>
                </ChemicalTag>
              </div>
            </div>
            <div class="flex-1 min-h-[300px]"><PeriodicTable @select-element="addAtomByType" /></div>
          </div>
        </div>
        <div v-if="activeTab === 'Registry'" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 overflow-y-auto custom-scrollbar p-6">
            <div class="flex flex-wrap gap-2">
              <ChemicalTag
                v-for="(mol, idx) in contextMolecules"
                :key="idx"
                :chemical="mol"
                :interactive="false"
                @tap="() => {}"
              >
                <button @click.stop="saveMolecule(mol)" class="ml-2 p-1 rounded bg-primary-500/10 text-primary-500 hover:bg-primary-500/20 relative z-10">
                  <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" /></svg>
                </button>
                <button @click.stop="removeMolecule(idx)" class="ml-1 p-1 rounded bg-red-500/10 text-red-400 hover:bg-red-500/20 relative z-10">
                  <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </ChemicalTag>
            </div>
          </div>
        </div>
        <div v-if="activeTab === 'Logs'" class="flex-1 flex flex-col overflow-hidden">
          <div class="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-3">
            <div v-for="(log, lIdx) in reactionLogs" :key="lIdx" class="p-4 rounded-[1.5rem] bg-white/2 border border-white/5 flex flex-col gap-2">
              <p class="text-[13px] text-white/90 leading-relaxed">{{ log.reaction }}</p>
              <div class="flex gap-4 text-[10px] text-white/60">
                <span>{{ log.energy }}</span>
                <span>{{ log.stability }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Load Context Modal -->
    <div v-if="showLoadContextModal" class="absolute inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm" @click.self="showLoadContextModal = false">
      <div class="w-[600px] max-h-[80vh] bg-glass-bg border border-glass-border rounded-3xl overflow-hidden flex flex-col shadow-2xl">
        <div class="px-6 py-4 border-b border-glass-border flex justify-between items-center">
          <h3 class="text-[14px] font-medium uppercase  text-white">Load Chemical Context</h3>
          <button @click="showLoadContextModal = false" class="w-6 h-6 flex-center text-white/60 hover:text-white">×</button>
        </div>
        <div class="flex-1 overflow-y-auto custom-scrollbar p-4">
          <div v-if="chemicalStore.allContexts.length === 0" class="p-8 text-center text-white/40 text-[11px] uppercase ">
            No saved contexts
          </div>
          <div v-else class="space-y-2">
            <div 
              v-for="ctx in chemicalStore.allContexts" 
              :key="ctx.id"
              class="p-4 rounded-2xl bg-white/2 border border-white/5 hover:bg-white/5 cursor-pointer transition-all flex justify-between items-start"
              @click="loadContext(ctx.id)"
            >
              <div class="flex-1">
                <div class="text-[13px] font-medium text-white mb-2">{{ ctx.name }}</div>
                <div class="flex gap-3 text-[9px] text-white/60">
                  <span>Mols: {{ ctx.stats.mols }}</span>
                  <span>Mass: {{ ctx.stats.mass }}</span>
                  <span>Stab: {{ ctx.stats.stab }}</span>
                  <span>React: {{ ctx.stats.react }}</span>
                </div>
                <div class="text-[9px] text-white/40 mt-1">{{ new Date(ctx.createdAt).toLocaleString() }}</div>
              </div>
              <button @click.stop="deleteContext(ctx.id)" class="p-1.5 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref, computed, watch, nextTick } from "vue";
import { Chemical } from "../flower/chemical.js";
import PeriodicTable from "./lab/PeriodicTable.vue";
import Chemical3DPreview from "./lab/Chemical3DPreview.vue";
import ChemicalTag from "./ui/ChemicalTag.vue";
import { useFlowerStore } from "../store/flowerStore";
import { useChemicalStore } from "../store/chemicalStore";

const flowerStore = useFlowerStore();
const chemicalStore = useChemicalStore();
const isFolded = ref(false);
const activeTab = ref('Builder');
const showLabels = ref(2);
const showLoadContextModal = ref(false);
const reactionLogs = ref([]);

const mainPreview = ref(null);
const sandboxPreview = ref(null);
const contextMolecules = ref([]);
const sandboxMolecules = ref([]);
const env = ref({ temperature: 298 });

const contextStats = computed(() => {
  if (contextMolecules.value.length === 0) {
    return {
      mols: { val: 0, max: 10, color: 'primary' },
      mass: { val: 0, max: 100, color: 'primary' },
      stab: { val: 0, max: 1, color: 'green' },
      react: { val: 0, max: 1, color: 'red' },
      energy: { val: 0, max: 100, color: 'yellow' },
      fluid: { val: 0, max: 1, color: 'blue' },
      signal: { val: 0, max: 1, color: 'purple' }
    };
  }
  
  let count = contextMolecules.value.length;
  let totals = { mass: 0, stab: 0, react: 0, energy: 0, fluid: 0, signal: 0 };
  
  contextMolecules.value.forEach(m => {
    const d = m.deriveMolecularProperties();
    totals.mass += d.size;
    totals.stab += d.stability;
    totals.react += d.reactivity;
    totals.energy += d.energyDensity;
    totals.fluid += d.fluidity;
    totals.signal += d.signalPotential;
  });
  
  return {
    mols: { val: count, max: 20, color: 'primary' },
    mass: { val: Math.round(totals.mass), max: 200, color: 'primary' },
    stab: { val: totals.stab / count, max: 1, color: 'green' },
    react: { val: totals.react / count, max: 1, color: 'red' },
    energy: { val: totals.energy / count, max: 100, color: 'yellow' },
    fluid: { val: totals.fluid / count, max: 1, color: 'blue' },
    signal: { val: totals.signal / count, max: 1, color: 'purple' }
  };
});

function initDefaultMolecules() {
  if (contextMolecules.value.length === 0) {
    for (let i = 0; i < 4; i++) {
      const c = new Chemical(`init_${i}`);
      c.generateRandom(Math.floor(4 + Math.random() * 4));
      contextMolecules.value.push(c);
    }
  }
}

function saveCurrentContext() {
  if (contextMolecules.value.length === 0) return;
  const name = `Context ${new Date().toLocaleString()}`;
  chemicalStore.saveContext(name, contextMolecules.value);
}

function loadContext(contextId) {
  const loaded = chemicalStore.loadContext(contextId);
  if (loaded) {
    contextMolecules.value = loaded;
    showLoadContextModal.value = false;
    nextTick(() => {
      if (mainPreview.value) {
        mainPreview.value.updateScene();
        mainPreview.value.updatePhysics();
      }
    });
  }
}

function deleteContext(contextId) {
  chemicalStore.deleteContext(contextId);
}

function addRandomChemicals() {
  const count = Math.floor(Math.random() * 3) + 2; // 2-4 random chemicals
  for (let i = 0; i < count; i++) {
    const c = new Chemical(`rand_${Date.now()}_${i}`);
    c.generateRandom(Math.floor(3 + Math.random() * 6)); // 3-8 atoms
    contextMolecules.value.push(c);
  }
  nextTick(() => {
    if (mainPreview.value) {
      mainPreview.value.updateScene();
      mainPreview.value.updatePhysics();
    }
  });
}

function cycleLabels() {
  showLabels.value = (showLabels.value + 1) % 3;
}

const sandboxFragments = computed(() => {
  return sandboxMolecules.value;
});

function addAtomByType(element) {
  const newNode = {
    atomId: Math.floor(Math.random() * 10000000),
    type: element.type,
    id: 0,
    x: (Math.random() - 0.5) * 5,
    y: (Math.random() - 0.5) * 5,
    z: (Math.random() - 0.5) * 5
  };
  
  // Create new single-atom chemical
  const newAtom = new Chemical(`atom_${Date.now()}`);
  newAtom.nodes = [newNode];
  newAtom.edges = [];
  newAtom.initTopology();
  
  // Try to react with all existing sandbox molecules
  let reacted = false;
  for (let i = 0; i < sandboxMolecules.value.length; i++) {
    const result = sandboxMolecules.value[i].reactWith(newAtom, { temperature: env.value.temperature });
    // Check if reaction actually happened (bonds formed or broken)
    if (result.bondsFormed > 0 || result.bondsBroken > 0) {
      // Replace reacted molecule with products
      sandboxMolecules.value.splice(i, 1, ...result.products);
      reacted = true;
      break;
    }
  }
  
  // If no reaction, add as new molecule
  if (!reacted) {
    sandboxMolecules.value.push(newAtom);
  }
  
  nextTick(() => {
    if (sandboxPreview.value) {
      sandboxPreview.value.updateScene();
      sandboxPreview.value.updatePhysics();
    }
  });
}

function injectSandboxToMain() {
  if (sandboxMolecules.value.length === 0) return;
  contextMolecules.value.push(...sandboxMolecules.value);
  clearSandbox();
}

function clearSandbox() {
  sandboxMolecules.value = [];
}

function removeSandboxMolecule(idx) {
  sandboxMolecules.value.splice(idx, 1);
  if (sandboxPreview.value) {
    sandboxPreview.value.updateScene();
  }
}

function reactSandbox() {
  console.log('reactSandbox called, molecules:', sandboxMolecules.value.length);
  if (sandboxMolecules.value.length < 2) return;
  
  const i = 0;
  const j = 1;
  const molA = sandboxMolecules.value[i];
  const molB = sandboxMolecules.value[j];
  
  console.log('Reacting:', molA.generateRationalNotation(0), '+', molB.generateRationalNotation(0));
  
  const posMap = new Map();
  molA.nodes.forEach(n => posMap.set(n.atomId, { x: n.x, y: n.y, z: n.z }));
  molB.nodes.forEach(n => posMap.set(n.atomId, { x: n.x, y: n.y, z: n.z }));
  
  const result = molA.reactWith(molB, { temperature: env.value.temperature });
  console.log('Reaction result:', result.bondsFormed, 'formed,', result.bondsBroken, 'broken');
  
  if (result.bondsFormed > 0 || result.bondsBroken > 0) {
    const allProducts = [];
    result.products.forEach(p => {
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
    
    console.log('Products:', allProducts.map(p => p.generateRationalNotation(0)).join(', '));
    sandboxMolecules.value.splice(0, 2, ...allProducts);
    nextTick(() => {
      if (sandboxPreview.value) {
        sandboxPreview.value.updateScene();
        sandboxPreview.value.updatePhysics();
      }
    });
  } else {
    console.log('No reaction occurred');
  }
}

function saveMolecule(m) {
  flowerStore.addCustomChemical({
    notation: m.generateRationalNotation(0),
    descriptor: m.getDescriptor().toString(16)
  });
}

function reactRandomPair() {
  if (contextMolecules.value.length < 2) return;
  
  // Find all possible reaction pairs with their reactivity scores
  const possibleReactions = [];
  
  for (let i = 0; i < contextMolecules.value.length; i++) {
    for (let j = i + 1; j < contextMolecules.value.length; j++) {
      const molA = contextMolecules.value[i];
      const molB = contextMolecules.value[j];
      
      // Calculate reactivity score (simplified - based on free valence electrons)
      const propsA = molA.deriveMolecularProperties();
      const propsB = molB.deriveMolecularProperties();
      const reactivity = (propsA.reactivity || 0) + (propsB.reactivity || 0);
      
      possibleReactions.push({ i, j, reactivity, molA, molB });
    }
  }
  
  // Sort by reactivity (most reactive pairs first)
  possibleReactions.sort((a, b) => b.reactivity - a.reactivity);
  
  // React optimal pairs
  const reacted = new Set();
  const toAdd = [];
  const logs = [];
  
  for (const { i, j, molA, molB } of possibleReactions) {
    if (reacted.has(i) || reacted.has(j)) continue;
    
    const posMap = new Map();
    molA.nodes.forEach(n => posMap.set(n.atomId, { x: n.x, y: n.y, z: n.z }));
    molB.nodes.forEach(n => posMap.set(n.atomId, { x: n.x, y: n.y, z: n.z }));
    
    const res = molA.reactWith(molB, { temperature: env.value.temperature });
    if (res.thermodynamics) {
      const thermo = res.thermodynamics;
      
      logs.push({
        reaction: `${molA.generateRationalNotation(0)} + ${molB.generateRationalNotation(0)} ➔ ${res.products.map(p => p.generateRationalNotation(0)).join(' + ')}`,
        energy: thermo.isExothermic ? `Exothermic (ΔE: ${thermo.energyDelta.toFixed(1)})` : `Endothermic (ΔE: ${thermo.energyDelta.toFixed(1)})`,
        stability: `Stability ${thermo.stabilityDelta > 0 ? '↑' : '↓'}${Math.abs(thermo.stabilityDelta * 100).toFixed(0)}%`
      });
      
      reacted.add(i);
      reacted.add(j);
      
      res.products.forEach(p => {
        p.nodes.forEach(n => {
          const saved = posMap.get(n.atomId);
          if (saved) {
            n.x = saved.x;
            n.y = saved.y;
            n.z = saved.z;
          }
        });
        toAdd.push(...p.splitIntoFragments());
      });
    }
  }
  
  // Remove reacted molecules (from end to start)
  const toRemove = Array.from(reacted).sort((a, b) => b - a);
  toRemove.forEach(idx => contextMolecules.value.splice(idx, 1));
  
  // Add products
  contextMolecules.value.push(...toAdd);
  
  // Add logs
  logs.forEach(log => reactionLogs.value.unshift(log));
  
  if (mainPreview.value) {
    mainPreview.value.updatePhysics(0.1);
  }
}

function removeMolecule(idx) {
  contextMolecules.value.splice(idx, 1);
}

function cleanContext() {
  contextMolecules.value = [];
  reactionLogs.value = [];
}

onMounted(async () => {
  await nextTick();
  initDefaultMolecules();
});

watch(activeTab, (t) => {
  if (t === 'Builder') {
    nextTick(() => {
      if (sandboxPreview.value) {
        sandboxPreview.value.updateScene();
      }
    });
  }
});
</script>

<style>
.shadow-glow-primary { box-shadow: 0 0 15px rgba(0, 255, 136, 0.3); }
.no-scrollbar::-webkit-scrollbar { display: none; }
.no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
.custom-scrollbar::-webkit-scrollbar { width: 4px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 2px; }
.custom-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.2); }
</style>