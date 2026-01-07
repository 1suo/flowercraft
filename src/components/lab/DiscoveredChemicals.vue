<template>
  <div class="discovered-chemicals panel-glass rounded-2xl p-4">
    <div class="flex items-center justify-between mb-3">
      <span class="text-label tracking-widest">Discovered compounds</span>
      <Badge variant="glass" size="sm" class="text-primary-500">{{ flowerStore.customChemicals.length }}</Badge>
    </div>
    <div class="flex flex-wrap gap-2">
      <ChemicalTag 
        v-for="(saved, sIdx) in flowerStore.customChemicals" 
        :key="sIdx"
        :chemical="Chemical.fromNotation(saved.notation)"
        size="sm"
        variant="solid"
      />
      <div v-if="flowerStore.customChemicals.length === 0" class="text-[9px] text-dark-500 capitalize tracking-widest py-2">
        No structures recorded
      </div>
    </div>
  </div>
</template>

<script setup>
import { Chemical } from '../../flower/chemical.js';
import { useFlowerStore } from '../../store/flowerStore.js';
import ChemicalTag from '../ui/ChemicalTag.vue';
import Badge from '../ui/Badge.vue';

const flowerStore = useFlowerStore();
</script>

<style scoped>
.chemical-badge {
  @apply text-white rounded-md px-3 py-1 text-xs font-mono;
}
</style>
