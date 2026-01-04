<template>
  <div class="lab-panel-container absolute inset-0 pointer-events-none font-mono text-white select-none overflow-hidden">
    
    <!-- 1. PHYSICS STATUS LINE (Status Pill at top) -->
    <div class="absolute top-3 left-3 right-3 pointer-events-auto bg-glass-bg rounded-full px-4 py-1.5 border border-glass-border backdrop-blur-glass shadow-glass flex items-center space-x-4 text-[9px] z-[60]">
      <div class="flex items-center space-x-2">
        <span class="text-gray-500 uppercase tracking-widest text-[8px]">Device</span>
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
    <div class="absolute top-12 left-3 pointer-events-auto bg-glass-bg rounded-2xl p-4 border border-glass-border backdrop-blur-glass shadow-glass flex flex-col space-y-3 z-50 w-60">
      <div class="flex justify-between items-center px-1">
        <span class="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Simulation</span>
        <div class="flex items-center space-x-1">
          <div class="w-1.5 h-1.5 rounded-full bg-primary-500 animate-pulse shadow-glow-green"></div>
          <span class="text-[8px] text-primary-500 font-black">LIVE</span>
        </div>
      </div>
      
      <div class="grid grid-cols-2 gap-2">
        <div class="bg-white/5 p-2 rounded-xl border border-white/5">
          <div class="text-[7px] text-gray-500 uppercase mb-0.5 font-black">Cells</div>
          <div class="text-lg font-bold text-primary-500 leading-none">{{ stats.cellCount }}</div>
        </div>
        <div class="bg-white/5 p-2 rounded-xl border border-white/5">
          <div class="text-[7px] text-gray-500 uppercase mb-0.5 font-black">Age</div>
          <div class="text-lg font-bold text-blue-400 leading-none">{{ stats.age }}</div>
        </div>
      </div>

      <div class="bg-white/5 p-2 rounded-xl border border-white/5">
        <div class="flex justify-between items-center mb-1.5">
           <span class="text-[7px] text-gray-500 uppercase font-black">Expression</span>
           <span class="text-[9px] text-purple-400 font-black">{{ stats.geneExecPercent }}%</span>
        </div>
        <div class="w-full bg-black/40 h-1 rounded-full overflow-hidden">
           <div class="bg-purple-500 h-full transition-all duration-700 shadow-glow-purple" :style="{ width: stats.geneExecPercent + '%' }"></div>
        </div>
      </div>

      <div class="flex items-center space-x-1 pt-1 bg-black/20 p-1 rounded-lg border border-white/5">
        <button 
          v-for="amt in [1, 10, 100]" 
          :key="amt"
          @click="$emit('grow', amt)" 
          class="flex-1 py-1 text-[8px] font-black hover:text-primary-500 text-gray-300 hover:text-dark-950 border border-white/10 rounded-lg transition-all active:scale-90 uppercase"
        >+{{ amt }}</button>
      </div>
    </div>

    <!-- 3. ENVIRONMENT & CHEMISTRY (Bottom) -->
    <div class="absolute bottom-3 left-3 right-3 pointer-events-auto h-40 bg-glass-bg rounded-organic p-4 border border-glass-border backdrop-blur-glass shadow-glass flex flex-col min-w-0 z-50">
      <div class="flex items-center justify-between gap-4 mb-3 border-b border-white/10 pb-3 px-1">
        <div class="flex items-center space-x-4">
          <span class="text-[10px] font-black text-gray-400 uppercase tracking-widest">Env</span>
          <div class="flex items-center bg-black/40 rounded-full border border-white/10 p-0.5 shadow-inner">
            <button v-for="t in ['env', 'root']" :key="t" @click="target = t" class="px-4 py-1 rounded-full text-[9px] uppercase font-black transition-all" :class="target === t ? 'bg-primary-500 text-dark-950 shadow-lg shadow-primary-500/20' : 'text-gray-500 hover:text-gray-300'">{{ t }}</button>
          </div>
          <!-- Moved Temperature here -->
          <div class="flex items-center space-x-1.5 ml-2">
            <span class="text-[8px] text-gray-500 uppercase font-black">°C</span>
            <span class="text-xs font-bold text-orange-400">25.4</span>
          </div>
        </div>
        <div class="flex space-x-2 bg-black/20 px-2 py-1.5 rounded-xl border border-white/5 shadow-inner">
          <button v-for="val in [10, 100, 1000]" :key="val" @click="$emit('add-random-chem', val, target)" class="px-3 py-1 text-[10px] font-black rounded-lg bg-blue-600/30 border border-blue-500/30 text-blue-300 hover:bg-blue-500 hover:text-white transition-all active:scale-90 shadow-sm">+{{ val }}</button>
        </div>
      </div>

      <!-- Chemicals Tags (High Readability) -->
      <div class="flex-1 overflow-y-auto custom-scrollbar pr-1 pt-1">
        <div class="flex flex-wrap gap-2.5 content-start">
          <div 
            v-for="chem in chemicals" 
            :key="chem.id"
            class="flex items-center space-x-2.5 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-[9px] backdrop-blur-sm group hover:border-primary-500/40 transition-all duration-300"
          >
            <!-- NO DOTS, bright white names -->
            <span class="font-black text-white uppercase tracking-tight group-hover:text-primary-500 transition-colors">{{ chem.name }}</span>
            <!-- Brighter notation -->
            <span class="opacity-60 font-mono text-[7px] truncate max-w-[120px] group-hover:opacity-90 tracking-tight">{{ chem.notation }}</span>
            <span class="text-primary-500 font-mono font-black text-xs leading-none ml-auto">{{ Math.round(chem.amount) }}</span>
          </div>
        </div>
      </div>
    </div>

  </div>
</template>

<script setup>
import { ref } from 'vue';
const props = defineProps({
  chemicals: { type: Array, default: () => [] },
  stats: { type: Object, default: () => ({ cellCount: 0, age: 0, geneExecPercent: 0 }) },
  gpuInfo: { type: Object, default: () => ({ backend: 'Init', alpha: '0.000', tickCount: 0, stopped: true, posSum: 0, linkCheck: null }) }
});
const emit = defineEmits(['grow', 'add-chem', 'add-random-chem', 'toggle-run', 'reset']);
const target = ref('env');
</script>

<style scoped>
.custom-scrollbar::-webkit-scrollbar { width: 3px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 10px; }
</style>