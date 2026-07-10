<template>
  <div class="dna-market">
    <AppHeader icon="M" title="Market" subtitle="Lineage ownership, access, and premium" icon-variant="secondary" />
    <div class="market-content">
      <CategoryTabs :tabs="marketTabs" v-model:activeTab="activeTab" />
      <BoostsSection v-if="activeTab === 'shop'" />
      <DnaMarketSection v-else />
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import AppHeader from '../layout/AppHeader.vue';
import BoostsSection from './BoostsSection.vue';
import DnaMarketSection from './DnaMarketSection.vue';
import CategoryTabs from '../ui/CategoryTabs.vue';
const activeTab = ref('shop');
const marketTabs = [{ id: 'shop', title: 'STARS SHOP' }, { id: 'dna', title: 'DNA LINEAGES' }];
</script>
<style scoped>
.dna-market { @apply h-full flex flex-col overflow-hidden bg-void; }
.market-content { @apply flex-1 min-h-0 p-3 space-y-3 overflow-y-auto; }
</style>
