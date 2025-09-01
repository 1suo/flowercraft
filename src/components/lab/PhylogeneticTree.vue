<template>
  <div class="phylogenetic-tree">
    <div class="lineage-carousel">
      <div v-for="(generation, genIndex) in lineage" :key="generation.id" class="generation-card" :class="{ active: isActive(genIndex) }">
        <div class="generation-info">
          <span class="gen-label">Gen {{ generation.generationNum }}</span>
        </div>
        <button class="restore-button" @click="handleReveal(genIndex)">REVEAL</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useFlowerStore } from '../../store/flowerStore.js';

const props = defineProps({
  lineage: Array,
});

const flowerStore = useFlowerStore();

const handleReveal = (genIndex) => {
  const generation = props.lineage[genIndex];
  const flower = generation.flowers[generation.activeIndex];
  flowerStore.setActiveGenotype(flower.genotype);
};

const isActive = (genIndex) => {
  if (!flowerStore.activeGenotype) return false;
  const generation = props.lineage[genIndex];
  const flower = generation.flowers[generation.activeIndex];
  return flower.genotype === flowerStore.activeGenotype;
};
</script>

<style scoped>
.phylogenetic-tree {
  @apply w-full;
}
.tree-header {
  @apply flex items-center justify-between mb-2;
}
.section-title {
  @apply text-primary-500 font-mono font-bold text-sm;
}
.lineage-carousel {
  @apply flex space-x-2 overflow-x-auto p-2;
}
.generation-card {
  @apply flex-shrink-0 w-24 h-24 flex flex-col items-center justify-center p-2 rounded-md border border-membrane;
}
.generation-card.active {
  @apply border-primary-500;
}
.generation-info {
  @apply flex flex-col items-center gap-1;
}
.gen-label {
  @apply text-primary-500 font-mono font-bold text-sm;
}
.restore-button {
  @apply mt-2 px-2 py-1 text-xs font-mono text-dark-400 hover:text-primary-500 transition-colors bg-substrate rounded;
}
</style>
