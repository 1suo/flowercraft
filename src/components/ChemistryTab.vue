<template>
  <div class="chemistry-tab">
    <AppHeader icon="C" title="Chemistry" subtitle="Design molecular contexts for the lab" />
    <div class="flex-1 overflow-hidden relative">
      <ChemicalRenderer />
    </div>
  </div>
</template>

<script setup>
import AppHeader from './layout/AppHeader.vue';
import ChemicalRenderer from './ChemicalRenderer.vue';
</script>

<style scoped>
.chemistry-tab {
  @apply h-full flex flex-col overflow-hidden bg-void;
}
</style>
