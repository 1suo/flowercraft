<template>
  <div class="dna-market-section">
    <div class="section-header">
      <p class="section-subtitle">Permanent genetic material</p>
    </div>
    <p v-if="loading" class="section-subtitle">Loading DNA fragments...</p>
    <p v-else-if="error" class="section-error">{{ error }}</p>
    
    <div v-else class="dna-items-grid">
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
const loading = ref(false);
const error = ref('');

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
  loading.value = true;
  error.value = '';
  try {
    if (!flowerStore.contract) throw new Error('DNA contract is not ready');
    const dnas = await flowerStore.contract.getGetAllDnas();
    dnaItems.value = Array.from(dnas.values()).reverse().map((dna) => ({
      id: dna.id.toString(),
      name: `DNA #${dna.id}`,
      rarity: 'common',
      description: dna.dnaData,
      traits: [],
      starPrice: Number(dna.price),
      tonPrice: Number(dna.price) / 1000,
    }));
  } catch (err) {
    console.error('Failed to fetch DNA items:', err);
    error.value = 'Failed to load DNA fragments.';
  } finally {
    loading.value = false;
  }
});

const handlePurchase = (itemId: string) => {
  console.log(`Purchasing DNA item: ${itemId}`)
}
</script>

<style scoped>
.dna-market-section {
  @apply space-y-4 ;
}

.section-header {
  @apply space-y-1 mb-6;
}

.section-title {
  @apply text-purple-500 font-mono font-normal text-lg;
}

.section-subtitle {
  @apply text-dark-400 font-mono text-sm;
}

.section-error {
  @apply text-red-400 font-mono text-sm;
}

.dna-items-grid {
  @apply space-y-4;
}
</style>
