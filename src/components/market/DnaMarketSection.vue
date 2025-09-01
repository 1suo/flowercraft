<template>
  <div class="dna-market-section">
    <div class="section-header">
      <h2 class="section-title">DNA FRAGMENTS</h2>
      <p class="section-subtitle">Permanent genetic material</p>
    </div>
    
    <div class="dna-items-grid">
      <DnaItem
        v-for="item in dnaItems"
        :key="item.id"
        :item="item"
        @purchase="handlePurchase"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useFlowerStore } from '../../store/flowerStore.js';
import DnaItem from './DnaItem.vue';

const flowerStore = useFlowerStore();
const dnaItems = ref([]);

interface DnaItem {
  id: string
  name: string
  rarity: 'common' | 'rare' | 'epic' | 'legendary'
  description: string
  traits: string[]
  starPrice: number
  tonPrice: number
}

onMounted(async () => {
  try {
    const dnas = await flowerStore.contract.getGetAllDnas();
    dnaItems.value = dnas.values().map((dna) => ({
      id: dna.id.toString(),
      name: `DNA #${dna.id}`,
      rarity: 'common',
      description: dna.dnaData,
      traits: [],
      starPrice: Number(dna.price),
      tonPrice: Number(dna.price) / 1000,
    }));
  } catch (error) {
    console.error('Failed to fetch DNA items:', error);
  }
});

const handlePurchase = (itemId: string) => {
  console.log(`Purchasing DNA item: ${itemId}`)
}
</script>

<style scoped>
.dna-market-section {
  @apply space-y-4 bg-substrate;
}

.section-header {
  @apply text-center space-y-1 mb-6;
}

.section-title {
  @apply text-purple-500 font-mono font-bold text-lg;
}

.section-subtitle {
  @apply text-dark-400 font-mono text-sm;
}

.dna-items-grid {
  @apply space-y-6;
}
</style>
