<template>
  <div class="cell-viewer font-mono p-4">
    <div class="mb-4 pb-3 border-b border-glass-border">
      <div class="text-[10px] text-gray-500 uppercase tracking-widest mb-2">Cell {{ cell.id }}</div>
      <div class="grid grid-cols-2 gap-2">
        <div class="bg-glass-bg border border-glass-border rounded p-2">
          <div class="text-[8px] text-gray-500 uppercase tracking-widest">Generation</div>
          <div class="text-lg text-primary-500 font-black">{{ actualCell?.generation || 0 }}</div>
        </div>
        <div class="bg-glass-bg border border-glass-border rounded p-2">
          <div class="text-[8px] text-gray-500 uppercase tracking-widest">Age</div>
          <div class="text-lg text-primary-500 font-black">{{ actualCell?.metrics?.age || 0 }}</div>
        </div>
      </div>
    </div>
    
    <div class="mb-4">
      <div class="text-[10px] text-gray-500 uppercase tracking-widest mb-2">Descriptor</div>
      <code class="block text-[10px] text-primary-500 mb-2 bg-membrane p-2 rounded">{{ descriptorHex }}</code>
      <div class="space-y-1">
        <div v-for="(byte, index) in descriptorBytes" :key="index" class="flex items-center gap-2">
          <span class="text-[9px] text-gray-500 uppercase tracking-widest min-w-[80px]">{{ byteLabels[index] }}</span>
          <div class="flex-1 h-2 bg-membrane rounded-full overflow-hidden">
            <div class="h-full bg-gradient-to-r from-primary-500 to-pink-500 transition-all" :style="{ width: (byte / 255 * 100) + '%' }"></div>
          </div>
          <span class="text-[10px] text-primary-500 font-black min-w-[30px] text-right">{{ byte }}</span>
        </div>
      </div>
    </div>
    
    <div class="mb-4">
      <div class="text-[10px] text-gray-500 uppercase tracking-widest mb-2">Active Gene</div>
      <div class="bg-glass-bg border border-glass-border rounded p-2">
        <div class="text-[9px] text-primary-500 font-black mb-1">Gene {{ cell.activeGeneIndex }}</div>
        <div class="flex flex-wrap gap-1">
          <span 
            v-for="(op, i) in activeGeneOpcodes.slice(0, 10)" 
            :key="i"
            class="text-[9px] bg-membrane px-1.5 py-0.5 rounded text-gray-300"
          >{{ op }}</span>
          <span v-if="activeGeneOpcodes.length > 10" class="text-[9px] text-gray-500">+{{ activeGeneOpcodes.length - 10 }}</span>
        </div>
      </div>
    </div>
    
    <div class="mb-4">
      <div class="text-[10px] text-gray-500 uppercase tracking-widest mb-2">Chemistry ({{ actualCell?.chemicalContext?.size || 0 }})</div>
      <div class="space-y-1 max-h-32 overflow-y-auto">
        <div 
          v-for="[id, item] in Array.from(actualCell?.chemicalContext?.entries() || []).slice(0, 8)" 
          :key="id"
          class="flex items-center justify-between bg-glass-bg border border-glass-border rounded px-2 py-1"
        >
          <code class="text-[9px] text-gray-300">{{ item.chemical.generateRationalNotation(0) }}</code>
          <span class="text-[10px] text-orange-500 font-black">{{ Math.floor(item.amount) }}</span>
        </div>
        <div v-if="(actualCell?.chemicalContext?.size || 0) > 8" class="text-[9px] text-gray-500 text-center py-1">
          +{{ (actualCell?.chemicalContext?.size || 0) - 8 }} more
        </div>
      </div>
    </div>
    
    <div v-if="actualCell?.history?.length > 0">
      <div class="text-[10px] text-gray-500 uppercase tracking-widest mb-2">History ({{ actualCell.history.length }})</div>
      <div class="space-y-1">
        <div 
          v-for="(snapshot, index) in actualCell.history.slice(-3).reverse()" 
          :key="index"
          class="bg-glass-bg border-l-2 border-primary-500 px-2 py-1 text-[10px]"
        >
          <span class="text-primary-500 font-black">T{{ snapshot.tick }}</span>
          <span class="text-gray-500 ml-2">{{ snapshot.chemicalCount }} chems</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  cell: {
    type: Object,
    required: true
  },
  flower: {
    type: Object,
    required: true
  }
});

const actualCell = computed(() => {
  // Get the real Cell instance from flower
  return props.flower.cellsById.get(props.cell.id);
});

const descriptorHex = computed(() => {
  const desc = actualCell.value?.descriptor || actualCell.value?.getDescriptor?.() || 0n;
  return '0x' + desc.toString(16).padStart(16, '0');
});

const descriptorBytes = computed(() => {
  const desc = actualCell.value?.descriptor || actualCell.value?.getDescriptor?.() || 0n;
  const bytes = [];
  for (let i = 0; i < 8; i++) {
    bytes.push(Number((desc >> BigInt(i * 8)) & 0xFFn));
  }
  return bytes;
});

const byteLabels = [
  'Stiffness',
  'Fluidity',
  'Reactivity',
  'Energy',
  'Signal',
  'Permeability',
  'Visual',
  'Mass'
];

const activeGene = computed(() => {
  if (!actualCell.value?.genotype?.genes) return null;
  const index = actualCell.value.activeGeneIndex % actualCell.value.genotype.genes.length;
  return actualCell.value.genotype.genes[index];
});

const activeGeneOpcodes = computed(() => {
  if (!activeGene.value?.sequence) return [];
  const seq = activeGene.value.sequence;
  const opcodes = [];
  for (let i = 0; i < seq.length - 1; i += 2) {
    opcodes.push(seq.substr(i, 2));
  }
  return opcodes;
});
</script>

<style scoped>
/* Minimal styling - mostly Tailwind */
</style>
