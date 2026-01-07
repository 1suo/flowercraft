<template>
  <div class="chemistry-tab">
    <AppHeader icon="🧪" title="Chemistry" />
    <div class="p-3 bg-glass-bg border-b border-glass-border backdrop-blur-glass shrink-0">
      <CategoryTabs :tabs="tabs" v-model:activeTab="activeTab" />
    </div>
    <div class="flex-1 overflow-hidden relative">
      <div v-if="activeTab === 'renderer'" class="h-full w-full p-2">
        <ChemicalRenderer />
      </div>
      <div v-if="activeTab === 'encyclopedia'" class="h-full overflow-y-auto p-3">
        <Encyclopedia />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import AppHeader from './layout/AppHeader.vue';
import CategoryTabs from './ui/CategoryTabs.vue';
import ChemicalRenderer from './ChemicalRenderer.vue';
import Encyclopedia from './chemistry/Encyclopedia.vue';
import Card from './ui/Card.vue';

const activeTab = ref('renderer');
const tabs = [
  { id: 'renderer', title: 'Renderer' },
  { id: 'encyclopedia', title: 'Encyclopedia' },
];
</script>

<style scoped>
.chemistry-tab {
  @apply h-full flex flex-col overflow-hidden bg-void;
}
</style>