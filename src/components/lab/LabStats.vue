<template>
  <div class="lab-stats-header">
    <!-- Top Brand Row -->
    <div class="brand-row">
      <div class="brand-info">
        <div class="brand-icon">
          <span class="brand-symbol">Φ</span>
        </div>
        <div class="brand-text">
          <h1 class="brand-title">PHYTO.LAB</h1>
          <p class="brand-subtitle">// genetic.workspace</p>
        </div>
      </div>
      
      <div class="global-resources">
        <span class="pollen-total">{{ store.pollen }}</span>
        <span class="resource-label">POLLEN</span>
      </div>
    </div>
    
    <!-- User Stats Row -->
    <div class="user-stats-row">
      <div class="stat-card">
        <span class="stat-label">COINS</span>
        <span class="stat-value">{{ store.coins }}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">ENERGY</span>
        <span class="stat-value">{{ store.growth.remaining }}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">SEEDS</span>
        <span class="stat-value">{{ store.seeds.remaining }}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">LICENSE</span>
        <span class="stat-value">{{ store.license.active ? 'YES' : 'NO' }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useStore } from '../../store/index.js';
const store = useStore();
</script>

<style scoped>
.lab-stats-header {
  @apply w-full border-b border-membrane p-2 space-y-2;
  background: linear-gradient(90deg, #1a1a1a 100%, #0f0f0f 0%);
}

.brand-row {
  @apply flex items-center justify-between;
}

.brand-info {
  @apply flex items-center gap-2;
}

.brand-icon {
  @apply w-8 h-8 rounded-md flex items-center justify-center;
  background: linear-gradient(90deg, #00cc6a 100%, #00ff88 0%);
}

.brand-symbol {
  @apply text-dark-950 font-mono font-normal text-sm;
}

.brand-title {
  @apply text-primary-500 font-mono font-normal text-sm;
}

.brand-subtitle {
  @apply text-dark-400 font-mono text-xs;
}

.global-resources {
  @apply flex flex-col items-end;
}

.pollen-total {
  @apply text-primary-500 font-mono font-normal text-sm;
}

.resource-label {
  @apply text-dark-400 font-mono text-xs;
}

.user-stats-row {
  @apply flex gap-1;
}

.stat-card {
  @apply flex-1 bg-dark-850 border border-membrane rounded-md p-1.5 flex flex-col items-center;
}

.stat-label {
  @apply text-dark-400 font-mono text-xs;
}

.stat-value {
  @apply text-white font-mono font-normal text-xs;
}
</style>
