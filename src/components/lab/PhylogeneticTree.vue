<template>
  <div class="phylogenetic-tree-compact">
    <div class="lineage-dots">
      <button
        class="generation-button lineage-random-button"
        type="button"
        title="New lineage"
        aria-label="New lineage"
        @click="$emit('random')"
      >
        <Dices :size="13" aria-hidden="true" />
      </button>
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
import { Dices } from 'lucide-vue-next';

const props = defineProps({
  lineage: Array as any,
});

const emit = defineEmits(['restore', 'random']);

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
  @apply flex min-w-0 items-center justify-center px-1 py-1;
}

.lineage-dots {
  @apply flex max-w-full gap-1.5 overflow-x-auto py-1 custom-scrollbar;
}

.generation-button {
  @apply min-w-8 h-7 rounded-md border px-1.5 flex items-center justify-center transition-all duration-300 font-mono text-[8px] font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.lineage-random-button {
  @apply shrink-0 border-red-500/30 bg-red-500/15 text-red-300 hover:bg-red-500/25 hover:text-white;
}

.custom-scrollbar::-webkit-scrollbar { height: 2px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); }
</style>
