<template>
  <div class="dna-market">
    <AppHeader
      title="DNA.MARKET"
      subtitle="Secondary marketplace surface"
      status="Beta"
      icon="M"
      icon-variant="secondary"
    />

    <div class="market-content">
      <!-- Category Tabs -->
      <CategoryTabs :tabs="marketTabs" v-model:activeTab="activeTab" />

      <!-- Market Sections -->
      <BoostsSection v-if="activeTab === 'boosts'" />
      <DnaMarketSection v-else-if="activeTab === 'dna'" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import AppHeader from '../layout/AppHeader.vue'
import BoostsSection from './BoostsSection.vue'
import DnaMarketSection from './DnaMarketSection.vue'
import CategoryTabs from '../ui/CategoryTabs.vue'

const activeTab = ref('boosts')

const marketTabs = [
  { id: 'boosts', title: 'BOOSTS' },
  { id: 'dna', title: 'DNA FRAGMENTS' }
]
</script>

<style scoped>
.dna-market {
  @apply h-screen flex flex-col overflow-hidden bg-void;
}

.market-content {
  @apply flex-1 p-2 space-y-3 overflow-y-auto;
}

.market-tabs {
  @apply flex;
}

.market-tab {
  @apply flex-1 p-3 bg-membrane rounded-lg flex flex-col items-center justify-center transition-colors duration-200 border border-membrane;
  margin-right: 8px;
}

.market-tab:last-child {
  margin-right: 0;
}

.market-tab:first-child {
  border-left-color: #00ff88;
}

.market-tab:last-child {
  border-left-color: #6600ff;
}
</style>
