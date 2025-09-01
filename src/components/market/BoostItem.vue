<template>
  <Card variant="bordered" padding="md" class="boost-item">
    <div class="boost-layout">
      <!-- Boost Icon -->
      <IconContainer
        variant="primary"
        size="md"
        class="boost-icon"
      >
        <span class="text-dark-950 text-lg">{{ item.icon }}</span>
      </IconContainer>
      
      <!-- Boost Info -->
      <div class="boost-info">
        <h3 class="boost-name">{{ item.name }}</h3>
        <Badge :variant="item.rarity" size="sm" />
        <p class="boost-description">{{ item.description }}</p>
        <p class="boost-duration">Duration: {{ item.duration }}</p>
      </div>
      
      <!-- Pricing and Purchase -->
      <div class="boost-actions">
        <div class="boost-pricing">
          <div class="price-row">
            <span class="price-label">⭐</span>
            <span class="price-value">{{ item.starPrice }}</span>
          </div>
          <div class="price-row">
            <span class="price-label">TON</span>
            <span class="price-value">{{ item.tonPrice }}</span>
          </div>
        </div>
        
        <Button
          variant="outline"
          size="sm"
          class="purchase-button"
          @click="$emit('purchase', item.id)"
        >
          BUY
        </Button>
      </div>
    </div>
  </Card>
</template>

<script setup lang="ts">
import Card from '../ui/Card.vue'
import IconContainer from '../ui/IconContainer.vue'
import Badge from '../ui/Badge.vue'
import Button from '../ui/Button.vue'

interface BoostItem {
  id: string
  name: string
  rarity: 'common' | 'rare' | 'epic' | 'legendary'
  description: string
  duration: string
  icon: string
  starPrice: number
  tonPrice: number
}

interface Props {
  item: BoostItem
}

defineProps<Props>()

defineEmits<{
  purchase: [itemId: string]
}>()
</script>

<style scoped>
.boost-item {
  @apply bg-dark-850 hover:bg-dark-800 transition-colors duration-200;
}

.boost-layout {
  @apply flex items-center gap-4;
}

.boost-icon {
  @apply flex-shrink-0;
}

.boost-info {
  @apply flex-1 space-y-1;
}

.boost-name {
  @apply text-white font-mono font-bold text-sm;
}

.boost-description {
  @apply text-dark-400 text-xs font-mono;
}

.boost-duration {
  @apply text-dark-500 text-xs font-mono;
}

.boost-actions {
  @apply flex flex-col items-end gap-2;
}

.boost-pricing {
  @apply text-right space-y-1;
}

.price-row {
  @apply flex items-center gap-1;
}

.price-label {
  @apply text-dark-400 font-mono text-xs;
}

.price-value {
  @apply text-orange-500 font-mono font-bold text-sm;
}

.purchase-button {
  @apply px-4 py-1;
}
</style>
