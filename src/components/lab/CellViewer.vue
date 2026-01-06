<template>
  <div class="cell-viewer font-mono h-full flex flex-col overflow-hidden bg-void/50">
    <!-- Compact Stats Row -->
    <div class="px-4 py-2 border-b border-glass-border bg-glass-bg/20 flex justify-between items-center text-[10px]">
      <div class="flex gap-4">
        <div class="flex gap-1.5"><span class="text-gray-500 uppercase font-black">Generation</span><span class="text-primary-500 font-black">{{ activeState.generation || cell.generation || 0 }}</span></div>
        <div class="flex gap-1.5"><span class="text-gray-500 uppercase font-black">Age</span><span class="text-primary-500 font-black">{{ activeState.metrics?.age ?? cell.metrics?.age }}</span></div>
      </div>
      <div class="flex gap-1.5"><span class="text-gray-500 uppercase font-black">Active Gene</span><span class="text-accent font-black">#{{ activeState.activeGeneIndex ?? cell.activeGeneIndex }}</span></div>
    </div>

    <!-- Timeline (Horizontal, Latest on Right) -->
    <div v-if="hasTimeline" class="px-4 py-3 border-b border-white/5 bg-black/20">
      <div class="flex items-center gap-1.5">
        <!-- History Dots -->
        <div class="flex gap-1 overflow-x-auto no-scrollbar py-1">
          <button 
            v-for="(snapshot, index) in cell.history" 
            :key="index"
            @click="viewingSnapshot = snapshot"
            class="w-2 h-2 rounded-full transition-all flex-shrink-0"
            :class="viewingSnapshot === snapshot ? 'bg-orange-500 scale-125' : 'bg-gray-700 hover:bg-gray-500'"
            :title="'Tick ' + snapshot.tick"
          ></button>
        </div>

        <div v-if="cell.history?.length > 0" class="h-px bg-glass-border flex-1 min-w-[10px]"></div>
        
        <!-- Current State Button (Live) -->
        <button 
          @click="viewingSnapshot = null"
          class="w-3 h-3 rounded-full transition-all border-2 flex-shrink-0"
          :class="!viewingSnapshot ? 'bg-primary-500 border-primary-500 shadow-glow-primary' : 'bg-gray-700 border-transparent hover:bg-gray-500'"
          title="Current (Live) State"
        ></button>
      </div>
      <div class="flex justify-between mt-1 text-[8px] text-gray-600 font-black uppercase">
        <span>History</span>
        <span v-if="viewingSnapshot" class="text-orange-500 animate-pulse">Snapshot T:{{ viewingSnapshot.tick }}</span>
        <span>Live</span>
      </div>
    </div>

    <!-- Accordions -->
    <div class="flex-1 overflow-y-auto custom-scrollbar">
      <div class="p-3 space-y-2">
        
        <!-- Descriptor -->
        <div class="accordion-item border border-glass-border rounded-xl overflow-hidden bg-glass-bg/20">
          <button @click="toggleSection('descriptor')" class="w-full flex justify-between items-center p-3 hover:bg-white/5 transition-colors">
            <h4 class="text-[10px] text-gray-400 uppercase font-black tracking-widest">Biochemical Descriptor</h4>
            <div class="flex items-center gap-2">
              <code class="text-[9px] text-primary-500">{{ activeDescriptorHex }}</code>
              <span class="text-gray-600 text-[8px]">{{ expandedSections.descriptor ? '▲' : '▼' }}</span>
            </div>
          </button>
          <div v-if="expandedSections.descriptor" class="p-3 pt-0 space-y-1.5">
            <div v-for="(byte, index) in activeDescriptorBytes" :key="index" class="flex items-center gap-2">
              <span class="text-[9px] uppercase min-w-[80px]" :class="getTraitColorClass(index)">{{ byteLabels[index] }}</span>
              <div class="flex-1 h-1 bg-membrane rounded-full overflow-hidden">
                <div class="h-full" :class="getTraitBarClass(index)" :style="{ width: (byte/255*100) + '%' }"></div>
              </div>
              <span class="text-[9px] font-black min-w-[20px] text-right" :class="getTraitColorClass(index)">{{ byte }}</span>
            </div>
          </div>
        </div>

        <!-- VM Trace (W-Full, No side padding) -->
        <div class="accordion-item border border-glass-border rounded-xl overflow-hidden bg-glass-bg/20">
          <button @click="toggleSection('gene')" class="w-full flex justify-between items-center p-3 hover:bg-white/5 transition-colors">
            <h4 class="text-[10px] text-gray-400 uppercase font-black tracking-widest">Gene VM Trace</h4>
            <span class="text-gray-600 text-[8px]">{{ expandedSections.gene ? '▲' : '▼' }}</span>
          </button>
          <div v-if="expandedSections.gene" class="w-full p-0">
            <GenotypeViewer 
              v-if="flower" 
              :genotype="flower.genotype" 
              :initial-gene-index="activeState.activeGeneIndex ?? cell.activeGeneIndex"
              :cell-state="activeState"
              :compact="true"
            />
          </div>
        </div>

        <!-- Chemistry (Tags Only) -->
        <div class="accordion-item border border-glass-border rounded-xl overflow-hidden bg-glass-bg/20">
          <button @click="toggleSection('chemistry')" class="w-full flex justify-between items-center p-3 hover:bg-white/5 transition-colors">
            <h4 class="text-[10px] text-gray-400 uppercase font-black tracking-widest">Cytoplasmic context</h4>
            <div class="flex items-center gap-2">
              <span class="text-[10px] text-gray-500">{{ activeChemistry.length }} types</span>
              <span class="text-gray-600 text-[8px]">{{ expandedSections.chemistry ? '▲' : '▼' }}</span>
            </div>
          </button>
          <div v-if="expandedSections.chemistry" class="p-3 pt-0 flex flex-wrap gap-1.5 content-start">
            <button 
              v-for="chem in activeChemistry" 
              :key="chem.id"
              @click="openChemModal(chem)"
              class="relative flex items-center gap-2 px-2 py-1 rounded-xl border group transition-all duration-300 overflow-hidden"
              :style="getTagStyle(chem)"
            >
              <span class="text-[10px] text-white font-bold group-hover:text-primary-500 transition-colors">{{ chem.notation }}</span>
              <div class="w-px h-2 bg-white/10"></div>
              <span class="text-[10px] text-primary-500 font-black">{{ Math.round(chem.amount) }}</span>
            </button>
            <div v-if="activeChemistry.length === 0" class="w-full text-center py-4 text-[10px] text-gray-600 italic">
              Empty cytoplasm
            </div>
          </div>
        </div>

      </div>
    </div>

    <!-- Chemical Detailed Modal (The Popup) -->
    <Transition name="fade">
      <div v-if="selectedChemical" class="fixed inset-0 z-[110] flex items-center justify-center p-6 pointer-events-auto">
        <div class="absolute inset-0 bg-black/80 backdrop-blur-md" @click="selectedChemical = null"></div>
        <div class="relative w-full max-w-xs bg-glass-bg border border-glass-border backdrop-blur-glass rounded-[2rem] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in duration-300">
          <!-- Modal Header -->
          <div class="p-4 border-b border-white/10 flex justify-between items-center bg-white/5">
            <div class="flex flex-col">
              <span class="text-[10px] font-black text-primary-500 uppercase tracking-widest leading-none mb-1">Structure</span>
              <h3 class="text-lg font-black text-white uppercase tracking-tight leading-none truncate max-w-[180px]">{{ selectedChemical.notation }}</h3>
            </div>
            <button @click="selectedChemical = null" class="w-8 h-8 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-colors">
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
          <div v-if="selectedChemical.props" class="p-4 bg-white/5 grid grid-cols-2 gap-2 border-t border-white/10">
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
import { ref, computed, reactive, watch } from 'vue';
import GenotypeViewer from './GenotypeViewer.vue';
import MoleculePreview from './MoleculePreview.vue';
import { ChemicalRegistry } from '../../flower/chemical.js';

const props = defineProps({
  cell: { type: Object, required: true },
  flower: { type: Object, required: true }
});

const viewingSnapshot = ref(null);
const selectedChemical = ref(null);
const expandedSections = reactive({
  descriptor: true,
  gene: false,
  chemistry: true
});

const hasTimeline = computed(() => (props.cell.history?.length || 0) > 0);

const toggleSection = (section) => {
  expandedSections[section] = !expandedSections[section];
};

const activeState = computed(() => viewingSnapshot.value || props.cell);

const parseBigInt = (hex) => {
  if (!hex) return 0n;
  if (hex.startsWith('-')) return BigInt.asUintN(64, -BigInt('0x' + hex.substring(1)));
  return BigInt('0x' + hex);
};

const activeDescriptorHex = computed(() => {
  if (!activeState.value.descriptor) return '0x0000000000000000';
  return '0x' + activeState.value.descriptor.padStart(16, '0');
});

const activeDescriptorBytes = computed(() => {
  if (!activeState.value.descriptor) return [0, 0, 0, 0, 0, 0, 0, 0];
  const desc = parseBigInt(activeState.value.descriptor);
  const bytes = [];
  for (let i = 0; i < 8; i++) {
    bytes.push(Number((desc >> BigInt(i * 8)) & 0xFFn));
  }
  return bytes;
});

const activeChemistry = computed(() => {
  const rawList = viewingSnapshot.value ? viewingSnapshot.value.chemSnapshot : props.cell.chemicalContext;
  if (!rawList) return [];
  
  if (Array.isArray(rawList)) {
    return rawList.map(item => {
      const data = Array.isArray(item) ? {
        id: item[0],
        notation: item[1].notation,
        amount: item[1].amount,
        descriptor: item[1].descriptor
      } : item;
      
      const chemical = ChemicalRegistry.get(data.notation);
      return {
        ...data,
        chemical,
        props: chemical ? chemical.deriveMolecularProperties() : null
      };
    });
  }
  return [];
});

const openChemModal = (item) => {
  selectedChemical.value = item;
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

const byteLabels = ['Stiffness', 'Fluidity', 'Reactivity', 'Energy', 'Signal', 'Permeability', 'Visual', 'Mass'];

const getTraitColorClass = (index) => {
  switch (index) {
    case 2: return 'text-red-400';
    case 3: return 'text-green-400';
    case 4: return 'text-blue-400';
    case 5: return 'text-emerald-400';
    case 0: return 'text-gray-400';
    case 1: return 'text-cyan-400';
    case 6: return 'text-purple-400';
    case 7: return 'text-orange-400';
    default: return 'text-gray-500';
  }
};

const getTraitBarClass = (index) => {
  switch (index) {
    case 2: return 'bg-red-500';
    case 3: return 'bg-green-500';
    case 4: return 'bg-blue-500';
    case 5: return 'bg-emerald-500';
    case 0: return 'bg-gray-500';
    case 1: return 'bg-cyan-500';
    case 6: return 'bg-purple-500';
    case 7: return 'bg-orange-500';
    default: return 'bg-primary-500';
  }
};

const getPropFromDesc = (descriptor, shift, mask = 0xFFn) => {
  if (!descriptor) return 0;
  const d = parseBigInt(descriptor);
  return Number((d >> BigInt(shift)) & mask);
};

watch(() => props.cell.id, () => {
  viewingSnapshot.value = null;
});

</script>

<style scoped>
.custom-scrollbar::-webkit-scrollbar { width: 4px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 2px; }
.custom-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.2); }

.no-scrollbar::-webkit-scrollbar { display: none; }
.no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }

.accordion-item { transition: all 0.2s ease-out; }

.shadow-glow-primary { box-shadow: 0 0 10px rgba(0, 255, 136, 0.4); }

.fade-enter-active, .fade-leave-active { transition: opacity 0.3s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

@keyframes zoom-in {
  from { transform: scale(0.95); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
.animate-in { animation: zoom-in 0.3s cubic-bezier(0.34, 1.56, 0.64, 1); }
</style>
