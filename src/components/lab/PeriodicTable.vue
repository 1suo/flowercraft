<template>
  <div class="periodic-table-wrapper w-full bg-black/60 rounded-3xl border border-white/10 p-1 shadow-2xl overflow-y-auto custom-scrollbar h-full">
    <!-- Compact 8-column grid -->
    <div class="grid grid-cols-8 gap-1">
      <button
        v-for="element in elements"
        :key="element.type"
        @click="$emit('select-element', element)"
        class="group relative h-[64px] rounded-xl flex flex-col items-center justify-center py-0 px-1 transition-all active:scale-95 shadow-lg overflow-hidden shrink-0 border border-white/5 hover:border-white/30"
        :style="{ backgroundColor: element.color, color: element.textColor }"
      >
        <!-- Line 1: Number -->
        <span class="text-[9px] font-normal opacity-50 leading-none">#{{ element.type }}</span>
        
        <!-- Line 2: Name (Symbol) -->
        <span class="text-sm font-normal leading-none select-none">{{ element.symbol }}</span>

        <!-- Line 3: EN -->
        <span class="text-[9px] font-normal opacity-70 leading-none">E{{ element.en.toFixed(1) }}</span>
        
        <!-- Line 4: Radius -->
        <span class="text-[9px] font-normal opacity-70 leading-none">R{{ element.radius.toFixed(1) }}</span>

        <!-- Valence Dots (Matching Renderer Style) -->
        <div class="flex gap-0.5 pointer-events-none">
          <div 
            v-for="i in element.valence" 
            :key="i"
            class="w-1 h-1 rounded-full border border-current opacity-80"
            :style="{ backgroundColor: element.textColor }"
          ></div>
        </div>

        <!-- Hover Overlay -->
        <div class="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"></div>
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { Chemical, ACTIVE_SCHEME } from '../../flower/chemical.js';

defineEmits(['select-element']);

const elements = ref([]);

function generateElements() {
  const vS = ACTIVE_SCHEME.valence;
  const eS = ACTIVE_SCHEME.en;
  const rS = ACTIVE_SCHEME.radius;
  
  const maxEN = eS.mask / eS.multiplier;
  const maxVal = Math.pow(2, vS.bits) - 1 + vS.offset;
  const maxRad = rS.mask * rS.multiplier + rS.offset;

  const newElements = [];
  for (let i = 0; i <= 255; i++) {
    const type = i & 0xff;
    const valence = Chemical.extractValence(type);
    const en = Chemical.extractEN(type);
    const radius = Chemical.extractRadius(type);
    
    // Core color logic from Chemical.js
    const r = Math.min(1, Math.max(0, en / maxEN));
    const g = Math.min(1, Math.max(0, (valence - vS.offset) / (maxVal - vS.offset)));
    const b = Math.min(1, Math.max(0, (radius - rS.offset) / (maxRad - rS.offset)));
    
    const symbol = Chemical.getAtomSymbol({ type });
    
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b);
    
    newElements.push({
      type, valence, en, radius, symbol,
      color: `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`,
      textColor: luminance > 0.5 ? '#000000' : '#FFFFFF'
    });
  }
  
  // Sort by valence then radius for structure
  newElements.sort((a, b) => {
    if (a.valence !== b.valence) return a.valence - b.valence;
    return a.radius - b.radius;
  });
  
  elements.value = newElements;
}

onMounted(generateElements);
</script>

<style scoped>
.custom-scrollbar::-webkit-scrollbar { width: 4px; }
.custom-scrollbar::-webkit-scrollbar-thumb { @apply bg-white/10 rounded-full; }
</style>
