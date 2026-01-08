<template>
  <div class="lab-panel-container absolute inset-0 pointer-events-none font-mono text-white select-none overflow-hidden">
    
    <!-- 1. PHYSICS STATUS LINE (Status Pill at top) -->
    <div class="absolute top-3 left-3 right-3 pointer-events-auto bg-glass-bg rounded-full px-4 py-1.5 border border-glass-border backdrop-blur-glass shadow-glass flex items-center space-x-4 text-[9px] z-[60]">
      <div class="flex items-center space-x-2">
        <span class="text-gray-500 capitalize  text-[8px]">Physics</span>
        <span :class="gpuInfo.backend === 'GPU' ? 'text-primary-500' : 'text-orange-500'" class="font-normal capitalize ">{{ gpuInfo.backend }}</span>
      </div>
      <div class="w-px h-3 bg-white/10"></div>
      <div class="flex items-center space-x-1.5">
        <span class="text-gray-500 capitalize ">Alpha</span>
        <span class="text-white font-normal">{{ gpuInfo.alpha }}</span>
      </div>
      <div class="w-px h-3 bg-white/10"></div>
      <div class="flex items-center space-x-1.5">
        <span class="text-gray-500 capitalize font-normal ">T</span>
        <span class="text-white font-normal">{{ gpuInfo.tickCount }}</span>
      </div>
      
      <div class="flex-grow"></div>
      
      <div class="flex items-center space-x-3">
         <button 
           @click="$emit('toggle-run')" 
           class="px-3 py-0.5 rounded-full transition-all font-normal capitalize  border border-white/10 bg-white/5 hover:bg-white/10 shadow-sm"
           :class="gpuInfo.stopped ? 'text-primary-500' : 'text-red-400'"
         >
           {{ gpuInfo.stopped ? 'Play' : 'Halt' }}
         </button>
         <button @click="$emit('reset')" class="text-gray-400 hover:text-white transition-all active:rotate-180 duration-500" title="Reset">
           <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
             <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
           </svg>
         </button>
      </div>
    </div>

    <!-- 2. SIM PANEL (Sim Stats Box) - Positioned AFTER physics line -->
    <!-- Deconstructed for mobile: full width, less height -->
    <div class="absolute top-12 left-3 right-3 pointer-events-auto bg-glass-bg rounded-2xl p-2 border border-glass-border backdrop-blur-glass shadow-glass flex items-center z-50 h-16">
      <div class="flex items-center space-x-4 px-2 border-r border-white/10 h-10">
        <div class="flex flex-col">
          <span class="text-[7px] font-normal text-gray-500 capitalize ">Cells</span>
          <span class="text-lg font-normal text-primary-500 leading-none">{{ stats.cellCount }}</span>
        </div>
      </div>
      
      <div class="flex-1 px-4">
        <div class="flex justify-between items-center mb-1">
           <span class="text-[7px] text-gray-500 capitalize font-normal">Expression</span>
           <span class="text-[8px] text-purple-400 font-normal">{{ stats.geneExecPercent }}%</span>
        </div>
        <div class="w-full bg-black/40 h-1 rounded-full overflow-hidden">
           <div class="bg-purple-500 h-full transition-all duration-700 shadow-glow-purple" :style="{ width: stats.geneExecPercent + '%' }"></div>
        </div>
      </div>

      <div class="flex items-center space-x-2 bg-black/20 p-1.5 rounded-xl border border-white/5">
        <div class="flex flex-col items-center px-3 border-r border-white/10 mr-1">
          <span class="text-[7px] text-gray-500 capitalize font-normal">Age</span>
          <span class="text-sm font-normal text-blue-400 leading-none">{{ stats.age }}</span>
        </div>
        <div class="flex items-center space-x-1">
          <button 
            v-for="amt in [1, 10, 100]" 
            :key="amt"
            @click="$emit('grow', amt)" 
            :disabled="stats.isGrowing"
            class="relative w-10 py-1.5 text-[9px] font-normal hover:text-primary-500 text-gray-300 border border-white/10 rounded-lg transition-all active:scale-95 capitalize bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center overflow-hidden"
          >
            <div v-if="stats.isGrowing" class="absolute inset-0 flex items-center justify-center bg-inherit">
               <BioLoader size="1.8em" class="text-gray-400" />
            </div>
            <span :class="{ 'opacity-0': stats.isGrowing }">+{{ amt }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- 3. ENVIRONMENT & CHEMISTRY (Bottom) -->
    <div 
      class="absolute bottom-3 left-3 right-3 pointer-events-auto bg-glass-bg rounded-organic border border-glass-border backdrop-blur-glass shadow-glass flex flex-col min-w-0 z-50 transition-all duration-500 ease-in-out overflow-hidden"
      :class="isChemistryFolded ? 'h-12' : 'h-[50vh] p-4'"
    >
      <!-- Persistent Header / Toggle -->
      <div 
        @click="isChemistryFolded = !isChemistryFolded"
        class="flex items-center justify-between cursor-pointer group px-4 h-12 shrink-0"
        :class="!isChemistryFolded ? 'mb-3 border-b border-white/10 pb-3 px-1 h-auto' : ''"
      >
        <div class="flex items-center space-x-4">
          <div class="flex items-center bg-black/40 rounded-full border border-white/10 p-0.5 shadow-inner" @click.stop>
            <button v-for="t in ['env', 'root']" :key="t" @click="target = t" class="px-4 py-1 rounded-full text-[9px] capitalize font-normal transition-all" :class="target === t ? 'bg-primary-500 text-dark-950 shadow-lg shadow-primary-500/20' : 'text-gray-500 hover:text-gray-300'">{{ t }}</button>
          </div>
          <span v-if="isChemistryFolded" class="text-[10px] font-normal text-gray-400 capitalize  group-hover:text-primary-500 transition-colors hidden sm:flex items-center gap-2">
            Chemistry <span class="text-[8px] opacity-40">({{ chemicals.length }})</span>
          </span>
        </div>
        
        <div class="flex items-center space-x-3">
          <div class="flex items-center space-x-1.5 bg-black/20 px-2 py-1 rounded-xl border border-white/5 shadow-inner" @click.stop>
            <button @click="showRandomModal = true" class="px-2.5 py-1 text-[9px] font-normal rounded-lg bg-blue-600/30 border border-blue-500/30 text-blue-300 hover:bg-blue-500 hover:text-white transition-all active:scale-90 shadow-sm">+RANDOM</button>
            <button @click="showContextModal = true" class="px-2.5 py-1 text-[9px] font-normal rounded-lg bg-primary-500/30 border border-primary-500/30 text-primary-300 hover:bg-primary-500 hover:text-white transition-all active:scale-90 shadow-sm">LOAD CTX</button>
          </div>
          
          <div class="w-6 h-6 rounded-full bg-white/5 flex items-center justify-center text-gray-500 group-hover:text-white transition-all" :class="{ 'rotate-180': isChemistryFolded }">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </div>
      </div>

      <!-- Chemicals Tags (High Readability) -->
      <div v-if="!isChemistryFolded" class="flex-1 overflow-y-auto custom-scrollbar pr-1 pt-1 opacity-100 transition-opacity duration-300 flex flex-col gap-4">
        
        <!-- Context Molecules -->
        <div class="space-y-2">
          <span class="text-[8px] font-normal text-gray-500 capitalize px-1">Context</span>
          <div class="flex flex-wrap gap-1.5 content-start">
            <ChemicalTag 
              v-for="chem in chemicals" 
              :key="chem.id"
              :chemical="chem.chemical"
              :amount="chem.amount"
              size="md"
            />
          </div>
        </div>

        <!-- Saved Library -->
        <div v-if="flowerStore.customChemicals.length" class="space-y-2 pb-2">
          <span class="text-[8px] font-normal text-gray-500 capitalize px-1">Library</span>
          <div class="flex flex-wrap gap-1.5 content-start">
            <div 
              v-for="saved in flowerStore.customChemicals" 
              :key="saved.notation"
              class="relative group"
            >
              <ChemicalTag 
                :chemical="ChemicalRegistry.get(saved.notation)"
                size="md"
                variant="solid"
                :interactive="false"
                @click="$emit('add-notation-chem', saved.notation, target)"
              />
              <!-- Inject overlay hint -->
              <div class="absolute inset-0 flex-center pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity">
                <span class="bg-primary-500 text-dark-950 text-[7px] font-normal px-1 rounded">INJECT</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Saved Contexts -->
        <div v-if="chemicalStore.allContexts.length" class="space-y-2 pb-2">
          <div class="flex items-center justify-between px-1">
            <span class="text-[8px] font-normal text-gray-500 capitalize">Saved Contexts</span>
            <div class="flex items-center space-x-1.5">
              <span class="text-[8px] text-gray-500">×</span>
              <input 
                v-model.number="contextMultiplier" 
                type="range" 
                min="1" 
                max="100" 
                class="w-16 h-1 bg-white/10 rounded-full appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2 [&::-webkit-slider-thumb]:h-2 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary-500"
              />
              <span class="text-[8px] text-primary-400 w-6 text-right">{{ contextMultiplier }}</span>
            </div>
          </div>
          <div class="flex flex-col gap-1.5">
            <button 
              v-for="ctx in chemicalStore.allContexts" 
              :key="ctx.id"
              @click="loadContextToFlower(ctx.id)"
              class="px-3 py-2 rounded-xl bg-white/2 border border-white/5 hover:bg-white/5 transition-all text-left"
            >
              <div class="text-[10px] text-white mb-1">{{ ctx.name }}</div>
              <div class="flex gap-2 text-[8px] text-white/40">
                <span>{{ ctx.stats.mols }} mols</span>
                <span>S: {{ ctx.stats.stab }}</span>
                <span>R: {{ ctx.stats.react }}</span>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 4. ENV micro-panel (Temperature) - Separate micro-panel -->
    <div 
      class="absolute left-3 pointer-events-auto bg-glass-bg rounded-full px-3 py-1.5 border border-glass-border backdrop-blur-glass shadow-glass flex items-center space-x-2 z-[60] transition-all duration-500 ease-in-out"
      :style="{ bottom: isChemistryFolded ? '66px' : '194px' }"
    >
      <span class="text-[8px] text-gray-500 capitalize font-normal ">Env</span>
      <div class="w-px h-2 bg-white/10"></div>
      <div class="flex items-center space-x-1.5">
        <span class="text-[8px] text-gray-500 capitalize font-normal">°C</span>
        <span class="text-xs font-normal text-orange-400">25.4</span>
      </div>
    </div>

    <!-- Context Selection Modal -->
    <div v-if="showContextModal" @click="showContextModal = false" class="fixed inset-0 bg-black/60 backdrop-blur-sm flex-center z-[100] pointer-events-auto">
      <div @click.stop class="bg-glass-bg border border-glass-border rounded-2xl p-6 max-w-md w-full mx-4 shadow-2xl">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-sm text-white">Load Chemical Context</h3>
          <button @click="showContextModal = false" class="text-gray-500 hover:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        
        <!-- Amount Multiplier -->
        <div class="mb-4 px-4 py-3 rounded-xl bg-black/40 border border-white/10">
          <label class="text-[9px] text-gray-500 block mb-2">Amount Multiplier: {{ contextMultiplier }}×</label>
          <input 
            v-model.number="contextMultiplier" 
            type="range" 
            min="1" 
            max="100"
            class="w-full"
          />
        </div>

        <div class="space-y-2 max-h-96 overflow-y-auto custom-scrollbar">
          <button 
            v-for="ctx in chemicalStore.savedContexts" 
            :key="ctx.id"
            @click="loadContextToFlower(ctx.id)"
            class="w-full text-left px-4 py-3 rounded-xl bg-black/40 border border-white/10 hover:border-primary-500/50 hover:bg-primary-500/10 transition-all group"
          >
            <div class="flex items-center justify-between">
              <div>
                <div class="text-[10px] text-white group-hover:text-primary-400">{{ ctx.name }}</div>
                <div class="text-[8px] text-gray-500 mt-0.5">{{ ctx.molecules.length }} molecules × {{ contextMultiplier }}</div>
              </div>
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 text-gray-600 group-hover:text-primary-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" /></svg>
            </div>
          </button>
        </div>
        
        <div v-if="!chemicalStore.savedContexts.length" class="text-center py-8 text-gray-500 text-[10px]">
          No saved contexts
        </div>
      </div>
    </div>

    <!-- Random Chemicals Modal -->
    <div v-if="showRandomModal" @click="showRandomModal = false" class="fixed inset-0 bg-black/60 backdrop-blur-sm flex-center z-[100] pointer-events-auto">
      <div @click.stop class="bg-glass-bg border border-glass-border rounded-2xl p-6 max-w-sm w-full mx-4 shadow-2xl">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-sm text-white">Add Random Chemicals</h3>
          <button @click="showRandomModal = false" class="text-gray-500 hover:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        
        <div class="mb-4 px-4 py-3 rounded-xl bg-black/40 border border-white/10">
          <label class="text-[9px] text-gray-500 block mb-2">Amount: {{ randomAmount }}</label>
          <input 
            v-model.number="randomAmount" 
            type="range" 
            min="1" 
            max="100"
            class="w-full"
          />
        </div>
        
        <button 
          @click="addRandomChemicals"
          class="w-full px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[10px] transition-all active:scale-95"
        >
          Add {{ randomAmount }} Random Chemicals
        </button>
      </div>
    </div>

  </div>
</template>

<script setup>
import { ref } from 'vue';
import { ChemicalTag } from '../ui';
import BioLoader from '../ui/BioLoader.vue';
import { useFlowerStore } from '../../store/flowerStore';
import { useChemicalStore } from '../../store/chemicalStore';
import { ChemicalRegistry } from '../../flower/chemical.js';

const flowerStore = useFlowerStore();
const chemicalStore = useChemicalStore();

const props = defineProps({
  chemicals: { type: Array, default: () => [] },
  stats: { type: Object, default: () => ({ cellCount: 0, age: 0, geneExecPercent: 0 }) },
  gpuInfo: { type: Object, default: () => ({ backend: 'Init', alpha: '0.000', tickCount: 0, stopped: true, posSum: 0, linkCheck: null }) }
});
const emit = defineEmits(['grow', 'add-chem', 'add-random-chem', 'add-notation-chem', 'load-context', 'toggle-run', 'reset']);
const target = ref('env');
const isChemistryFolded = ref(false);
const showContextModal = ref(false);
const showRandomModal = ref(false);
const contextMultiplier = ref(1);
const randomAmount = ref(10);

function loadContextToFlower(contextId) {
  emit('load-context', contextId, target.value, contextMultiplier.value);
  showContextModal.value = false;
}

function addRandomChemicals() {
  emit('add-random-chem', randomAmount.value, target.value);
  showRandomModal.value = false;
}
</script>

<style scoped>
.custom-scrollbar::-webkit-scrollbar { width: 3px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 10px; }

.lab-panel-container {
  /* Use safe area insets for mobile */
  padding-bottom: env(safe-area-inset-bottom);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@keyframes zoom-in {
  from { transform: scale(0.95); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}

.animate-in {
  animation: zoom-in 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
}
</style>
