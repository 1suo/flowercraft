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
  @apply flex h-full flex-col overflow-hidden bg-transparent;
}
</style>
