<template>
  <div class="lab-panel-container absolute inset-0 pointer-events-none font-mono text-white select-none overflow-hidden">
    
    <!-- 1. PHYSICS STATUS LINE (Status Pill at top) -->
    <div class="absolute top-3 left-3 right-3 pointer-events-auto bg-glass-bg rounded-full px-4 py-1.5 border border-glass-border backdrop-blur-glass shadow-glass flex items-center space-x-4 text-[9px] z-[60]">
      <div class="flex items-center space-x-2">
        <span class="text-gray-500 uppercase tracking-widest text-[8px]">Physics</span>
        <span :class="gpuInfo.backend === 'GPU' ? 'text-primary-500' : 'text-orange-500'" class="font-black uppercase tracking-widest">{{ gpuInfo.backend }}</span>
      </div>
      <div class="w-px h-3 bg-white/10"></div>
      <div class="flex items-center space-x-1.5">
        <span class="text-gray-500 uppercase tracking-widest">α</span>
        <span class="text-white font-bold">{{ gpuInfo.alpha }}</span>
      </div>
      <div class="w-px h-3 bg-white/10"></div>
      <div class="flex items-center space-x-1.5">
        <span class="text-gray-500 uppercase font-black tracking-widest">T</span>
        <span class="text-white font-bold">{{ gpuInfo.tickCount }}</span>
      </div>
      
      <div class="flex-grow"></div>
      
      <div class="flex items-center space-x-3">
         <button 
           @click="$emit('toggle-run')" 
           class="px-3 py-0.5 rounded-full transition-all font-black uppercase tracking-widest border border-white/10 bg-white/5 hover:bg-white/10 shadow-sm"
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
          <span class="text-[7px] font-bold text-gray-500 uppercase tracking-widest">Cells</span>
          <span class="text-lg font-black text-primary-500 leading-none">{{ stats.cellCount }}</span>
        </div>
      </div>
      
      <div class="flex-1 px-4">
        <div class="flex justify-between items-center mb-1">
           <span class="text-[7px] text-gray-500 uppercase font-black">Expression</span>
           <span class="text-[8px] text-purple-400 font-black">{{ stats.geneExecPercent }}%</span>
        </div>
        <div class="w-full bg-black/40 h-1 rounded-full overflow-hidden">
           <div class="bg-purple-500 h-full transition-all duration-700 shadow-glow-purple" :style="{ width: stats.geneExecPercent + '%' }"></div>
        </div>
      </div>

      <div class="flex items-center space-x-2 bg-black/20 p-1.5 rounded-xl border border-white/5">
        <div class="flex flex-col items-center px-3 border-r border-white/10 mr-1">
          <span class="text-[7px] text-gray-500 uppercase font-black">Age</span>
          <span class="text-sm font-bold text-blue-400 leading-none">{{ stats.age }}</span>
        </div>
        <div class="flex items-center space-x-1">
          <button 
            v-for="amt in [1, 10, 100]" 
            :key="amt"
            @click="$emit('grow', amt)" 
            :disabled="stats.isGrowing"
            class="relative w-10 py-1.5 text-[9px] font-black hover:text-primary-500 text-gray-300 border border-white/10 rounded-lg transition-all active:scale-95 uppercase bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center overflow-hidden"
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
      :class="isChemistryFolded ? 'h-12' : 'h-44 p-4'"
    >
      <!-- Persistent Header / Toggle -->
      <div 
        @click="isChemistryFolded = !isChemistryFolded"
        class="flex items-center justify-between cursor-pointer group px-4 h-12 shrink-0"
        :class="!isChemistryFolded ? 'mb-3 border-b border-white/10 pb-3 px-1 h-auto' : ''"
      >
        <div class="flex items-center space-x-4">
          <div class="flex items-center bg-black/40 rounded-full border border-white/10 p-0.5 shadow-inner" @click.stop>
            <button v-for="t in ['env', 'root']" :key="t" @click="target = t" class="px-4 py-1 rounded-full text-[9px] uppercase font-black transition-all" :class="target === t ? 'bg-primary-500 text-dark-950 shadow-lg shadow-primary-500/20' : 'text-gray-500 hover:text-gray-300'">{{ t }}</button>
          </div>
          <span v-if="isChemistryFolded" class="text-[10px] font-black text-gray-400 uppercase tracking-widest group-hover:text-primary-500 transition-colors hidden sm:flex items-center gap-2">
            Chemistry <span class="text-[8px] opacity-40">({{ chemicals.length }})</span>
          </span>
        </div>
        
        <div class="flex items-center space-x-3">
          <div class="flex space-x-1.5 bg-black/20 px-2 py-1 rounded-xl border border-white/5 shadow-inner" @click.stop>
            <button @click="$emit('add-random-chem', 10, target)" class="px-2.5 py-1 text-[9px] font-black rounded-lg bg-blue-600/30 border border-blue-500/30 text-blue-300 hover:bg-blue-500 hover:text-white transition-all active:scale-90 shadow-sm">+RANDOM</button>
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
          <span class="text-[8px] font-black text-gray-500 uppercase px-1">Context</span>
          <div class="flex flex-wrap gap-1.5 content-start">
            <div 
              v-for="chem in chemicals" 
              :key="chem.id"
              @click="openModal(chem)"
              class="relative flex flex-col p-2 rounded-xl border transition-all duration-300 cursor-pointer group overflow-hidden border-white/5 hover:border-white/20"
              :style="getTagStyle(chem)"
            >
              <div class="flex items-center gap-2">
                <span class="font-black text-white uppercase tracking-tighter text-[9px] group-hover:text-primary-500 transition-colors whitespace-nowrap">{{ chem.name || chem.notation.substring(0,4) }}</span>
                <span class="opacity-40 font-mono text-[7px] truncate max-w-[50px] tracking-tighter">{{ chem.notation }}</span>
                <span class="text-primary-500 font-mono font-black text-[10px] leading-none ml-auto">{{ Math.round(chem.amount) }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Saved Library -->
        <div v-if="flowerStore.customChemicals.length" class="space-y-2 pb-2">
          <span class="text-[8px] font-black text-gray-500 uppercase px-1">Library</span>
          <div class="flex flex-wrap gap-1.5 content-start">
            <div 
              v-for="saved in flowerStore.customChemicals" 
              :key="saved.notation"
              @click="$emit('add-notation-chem', saved.notation, target)"
              class="flex items-center gap-2 p-2 rounded-xl bg-primary-500/5 border border-primary-500/20 hover:bg-primary-500/10 cursor-pointer transition-all active:scale-95"
            >
              <span class="text-[9px] font-black text-primary-500 uppercase tracking-tighter">{{ saved.notation }}</span>
              <div class="w-px h-2 bg-primary-500/20"></div>
              <span class="text-[8px] text-white/40">INJECT</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 4. ENV Panel (Temperature) - Separate micro-panel -->
    <div 
      class="absolute left-3 pointer-events-auto bg-glass-bg rounded-full px-3 py-1.5 border border-glass-border backdrop-blur-glass shadow-glass flex items-center space-x-2 z-[60] transition-all duration-500 ease-in-out"
      :style="{ bottom: isChemistryFolded ? '66px' : '194px' }"
    >
      <span class="text-[8px] text-gray-500 uppercase font-black tracking-widest">Env</span>
      <div class="w-px h-2 bg-white/10"></div>
      <div class="flex items-center space-x-1.5">
        <span class="text-[8px] text-gray-500 uppercase font-black">°C</span>
        <span class="text-xs font-bold text-orange-400">25.4</span>
      </div>
    </div>

    <!-- 5. CHEMICAL PREVIEW MODAL -->
    <Transition name="fade">
      <div v-if="selectedChemical" class="fixed inset-0 z-[100] flex items-center justify-center p-6 pointer-events-auto">
        <div class="absolute inset-0 bg-black/60 backdrop-blur-sm" @click="closeModal"></div>
        <div class="relative w-full max-w-xs bg-glass-bg border border-glass-border backdrop-blur-glass rounded-[2rem] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in duration-300">
          <!-- Modal Header -->
          <div class="p-4 border-b border-white/10 flex justify-between items-center bg-white/5">
            <div class="flex flex-col">
              <span class="text-[10px] font-black text-primary-500 uppercase tracking-widest leading-none mb-1">Structure</span>
              <h3 class="text-lg font-black text-white uppercase tracking-tight leading-none">{{ selectedChemical.name || selectedChemical.notation }}</h3>
            </div>
            <button @click="closeModal" class="w-8 h-8 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-colors">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          
          <!-- Modal Body (3D Preview) -->
          <div class="aspect-square w-full relative bg-black/20">
            <MoleculePreview :chemical="selectedChemical.chemical" />
          </div>

          <!-- Modal Footer (Stats) -->
          <div class="p-4 bg-white/5 grid grid-cols-2 gap-2 border-t border-white/10">
            <div v-for="(val, label) in getFilteredProps(selectedChemical.props)" :key="label" class="bg-black/20 p-2 rounded-xl border border-white/5">
              <div class="text-[7px] text-gray-500 uppercase font-black mb-0.5">{{ label }}</div>
              <div class="text-xs font-bold text-white">{{ val }}</div>
            </div>
          </div>
        </div>
      </div>
    </Transition>

  </div>
</template>

<script setup>
import { ref } from 'vue';
import MoleculePreview from './MoleculePreview.vue';
import BioLoader from '../ui/BioLoader.vue';
import { useFlowerStore } from '../../store/flowerStore';

const flowerStore = useFlowerStore();

const props = defineProps({
  chemicals: { type: Array, default: () => [] },
  stats: { type: Object, default: () => ({ cellCount: 0, age: 0, geneExecPercent: 0 }) },
  gpuInfo: { type: Object, default: () => ({ backend: 'Init', alpha: '0.000', tickCount: 0, stopped: true, posSum: 0, linkCheck: null }) }
});
const emit = defineEmits(['grow', 'add-chem', 'add-random-chem', 'add-notation-chem', 'toggle-run', 'reset']);
const target = ref('env');
const isChemistryFolded = ref(false);

const selectedChemical = ref(null);

const openModal = (chem) => {
  selectedChemical.value = chem;
};

const closeModal = () => {
  selectedChemical.value = null;
};

const getFilteredProps = (props) => {
  if (!props) return {};
  return {
    'Formula': props.notation0,
    'Mass': props.size,
    'Polarity': props.polarity.toFixed(2),
    'Stability': props.stability.toFixed(2),
    'Energy': props.energyDensity.toFixed(2),
    'pH': props.pHAnalogue.toFixed(2)
  };
};

const getTagStyle = (chem) => {
  if (!chem.props) return {};
  const p = chem.props;
  // avgElectronegativity range is approx 1.0 - 3.5. Normalize to 0-360 hue.
  const hue = Math.round(((p.avgElectronegativity - 1.0) / 2.5) * 360);
  const saturation = 20 + Math.round(p.stability * 50);
  const lightness = 15;
  
  return {
    backgroundColor: `hsla(${hue}, ${saturation}%, ${lightness}%, 0.7)`,
    borderColor: p.polarity > 0.4 ? `hsla(${hue}, 100%, 70%, 0.4)` : 'rgba(255,255,255,0.05)',
    boxShadow: p.reactivity > 0.6 ? `0 0 10px hsla(${hue}, 100%, 50%, 0.15)` : 'none'
  };
};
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
