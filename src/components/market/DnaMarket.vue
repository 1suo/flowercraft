<template>
  <div class="dna-market">
    <div class="market-content fc-page custom-scrollbar">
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
.dna-market { @apply flex h-full flex-col overflow-hidden bg-transparent; }
.market-content { @apply mx-auto w-full max-w-5xl flex-1 space-y-3; }
</style>
