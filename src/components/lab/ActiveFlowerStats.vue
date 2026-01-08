<template>
  <Card variant="bordered" padding="sm" class="active-flower-stats">
    <div class="flower-header">
      <div class="flower-info">
        <h3 class="flower-name">Luminous Seedling #003</h3>
        <Badge variant="epic" size="sm">EPIC</Badge>
      </div>
      <div class="mini-actions">
        <button class="mini-action">
          <span class="action-label">MINT</span>
        </button>
        <button class="mini-action">
          <span class="action-label">TRADE</span>
        </button>
        <button class="mini-action">
          <span class="action-label">VIEW</span>
        </button>
      </div>
    </div>

    <div class="flower-stats">
      <div class="stat-item">
        <span class="stat-label">AGE</span>
        <span class="stat-value">23d</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">GEN</span>
        <span class="stat-value">5</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">RARITY</span>
        <span class="stat-value">0.03%</span>
      </div>
      <div class="stat-item">
        <span class="stat-label">VALUE</span>
        <span class="stat-value">12.5 TON</span>
      </div>
    </div>
  </Card>
</template>

<script setup lang="ts">
import Card from '../ui/Card.vue'
import Badge from '../ui/Badge.vue'
</script>

<style scoped>
.active-flower-stats {
  @apply space-y-2;
}

.flower-header {
  @apply flex items-center justify-between;
}

.flower-info {
  @apply flex items-center gap-2;
}

.flower-name {
  @apply text-white font-mono font-normal text-xs;
}

.mini-actions {
  @apply flex gap-1;
}

.mini-action {
  @apply px-2 py-1 rounded text-xs font-mono bg-dark-700 hover:bg-dark-600 transition-colors;
}

.action-label {
  @apply text-dark-400;
}

.flower-stats {
  @apply grid grid-cols-4 gap-2;
}

.stat-item {
  @apply text-center;
}

.stat-label {
  @apply text-dark-400 font-mono text-xs block;
}

.stat-value {
  @apply text-white font-mono font-normal text-xs;
}
</style>
