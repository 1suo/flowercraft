<template>
  <div class="dna-market">
    <div class="market-content">
      <CategoryTabs v-if="mode !== 'chain'" :tabs="marketTabs" v-model:activeTab="activeTab" />
      <BoostsSection v-if="activeTab === 'shop'" />
      <DnaMarketSection v-else :context="mode" :initial-view="mode === 'chain' ? 'graph' : 'grid'" />
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import BoostsSection from './BoostsSection.vue';
import DnaMarketSection from './DnaMarketSection.vue';
import CategoryTabs from '../ui/CategoryTabs.vue';
const props = withDefaults(defineProps<{ mode?: 'market' | 'chain' }>(), { mode: 'market' });
const activeTab = ref(props.mode === 'chain' ? 'dna' : 'shop');
const marketTabs = [{ id: 'shop', title: 'STARS SHOP' }, { id: 'dna', title: 'DNA LINEAGES' }];
</script>
<style scoped>
.dna-market { @apply h-full flex flex-col overflow-hidden bg-void; }
.market-content { @apply flex-1 min-h-0 p-3 space-y-3 overflow-y-auto; }
</style>
