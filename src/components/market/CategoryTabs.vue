<template>
  <div class="category-tabs">
    <div class="tab boosts-tab">
      <div class="tab-content">
        <span class="tab-title">BOOSTS</span>
        <span class="tab-subtitle">Enhancement items</span>
      </div>
    </div>
    
    <div class="tab fragments-tab">
      <div class="tab-content">
        <span class="tab-title">DNA FRAGMENTS</span>
        <span class="tab-subtitle">Genetic material</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
</script>

<style scoped>
.category-tabs {
  @apply flex gap-4;
}

.tab {
  @apply flex-1 h-16 rounded-lg bg-dark-850 flex items-center justify-center;
  border-left: 4px solid transparent;
}

.boosts-tab {
  border-left-color: rgb(var(--dna-green));
}

.fragments-tab {
  border-left-color: rgb(var(--dna-purple));
}

.tab-content {
  @apply flex flex-col items-center;
}

.tab-title {
  @apply font-mono font-normal text-sm;
}

.boosts-tab .tab-title {
  @apply text-primary-500;
}

.fragments-tab .tab-title {
  @apply text-purple-500;
}

.tab-subtitle {
  @apply text-dark-400 text-xs font-mono;
}
</style>
