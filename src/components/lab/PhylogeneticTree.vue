<template>
  <div class="phylogenetic-tree-compact">
    <div class="flex items-center gap-1.5 shrink-0 text-[9px] uppercase text-dark-400">
      <GitBranch :size="12" class="text-primary-500" />
      <span>Lineage</span>
    </div>
    <div class="lineage-dots">
      <button 
        v-for="(generation, genIndex) in lineage" 
        :key="generation.id" 
        class="generation-button"
        :class="isActive(genIndex) 
          ? 'bg-primary-500 border-primary-500 text-dark-950 shadow-glow-green' 
          : 'bg-white/5 border-white/10 text-gray-500 hover:border-white/30'"
        :title="`Restore generation ${generation.generationNum}`"
        :aria-label="`Restore generation ${generation.generationNum}`"
        @click="handleReveal(genIndex)"
      >
        G{{ generation.generationNum }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useFlowerStore } from '../../store/flowerStore.js';
import { GitBranch } from 'lucide-vue-next';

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
.phylogenetic-tree-compact {
  @apply z-50 shrink-0 flex items-center gap-2 px-3 py-1 border-b border-white/5 bg-black/20;
}

.lineage-dots {
  @apply flex gap-1 overflow-x-auto py-0.5 custom-scrollbar;
}

.generation-button {
  @apply min-w-7 h-6 rounded-md border px-1 flex items-center justify-center transition-all duration-300 font-mono text-[8px] font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.custom-scrollbar::-webkit-scrollbar { height: 2px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); }
</style>
