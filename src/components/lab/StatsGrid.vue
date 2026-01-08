<template>
  <div class="stats-grid">
    <Card variant="bordered" padding="sm">
      <div class="stat-item">
        <span class="text-label">STAGE</span>
        <Badge variant="common" size="sm">MATURE</Badge>
      </div>
    </Card>

    <Card variant="bordered" padding="sm">
      <div class="stat-item">
        <span class="text-label">COINS</span>
        <span class="text-value text-xs">3420</span>
      </div>
    </Card>
  </div>
</template>

<script setup lang="ts">
import Card from '../ui/Card.vue'
import Badge from '../ui/Badge.vue'
</script>

<style scoped>
.stats-grid {
  @apply grid grid-cols-2 gap-2;
}

.stat-item {
  @apply text-center;
}

.text-label {
  @apply text-dark-400 text-xs font-mono block mb-1;
}

.text-value {
  @apply font-mono font-normal text-orange-500;
}
</style>
