<template>
  <div class="phylogenetic-tree-compact px-4 py-1.5 z-50 shrink-0">
    <div class="lineage-dots flex space-x-1.5 overflow-x-auto py-1 custom-scrollbar">
      <button 
        v-for="(generation, genIndex) in lineage" 
        :key="generation.id" 
        class="w-6 h-6 rounded-full border flex items-center justify-center transition-all duration-300 font-mono text-[9px] font-normal" 
        :class="isActive(genIndex) 
          ? 'bg-primary-500 border-primary-500 text-dark-950 shadow-glow-green' 
          : 'bg-white/5 border-white/10 text-gray-500 hover:border-white/30'"
        @click="handleReveal(genIndex)"
      >
        {{ generation.generationNum }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useFlowerStore } from '../../store/flowerStore.js';

const props = defineProps({
  lineage: Array as any,
});

const emit = defineEmits(['restore']);

const flowerStore = useFlowerStore();

const handleReveal = (genIndex: number) => {
  emit('restore', genIndex);
};

const isActive = (genIndex: number) => {
  const activeGeno = flowerStore.activeGenotype;
  if (!activeGeno) return false;
  const generation = props.lineage[genIndex];
  const flower = generation.flowers[generation.activeIndex];
  return flower.genotype.toHexString() === activeGeno.toHexString();
};
</script>

<style scoped>
.custom-scrollbar::-webkit-scrollbar { height: 2px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); }
</style>
