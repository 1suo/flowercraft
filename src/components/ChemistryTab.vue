<template>
  <div class="chemistry-tab">
    <div class="flex-1 overflow-hidden relative">
      <ChemicalRenderer />
    </div>
  </div>
</template>

<script setup>
import ChemicalRenderer from './ChemicalRenderer.vue';
</script>

<style scoped>
.chemistry-tab {
  @apply h-full flex flex-col overflow-hidden bg-void;
}
</style>
