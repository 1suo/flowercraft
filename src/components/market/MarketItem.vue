<template>
  <Card variant="glow" padding="md" class="market-item">
    <div class="item-layout">
      <!-- Item Icon -->
      <IconContainer
        :variant="item.iconVariant"
        size="lg"
        class="item-icon"
      >
        <span class="text-dark-950 text-xl">{{ item.icon }}</span>
      </IconContainer>
      
      <!-- Item Info -->
      <div class="item-info">
        <h3 class="item-name">{{ item.name }}</h3>
        <Badge :variant="item.rarity" size="sm" class="item-rarity" />
        <p class="item-description">{{ item.description }}</p>
      </div>
      
      <!-- Price -->
      <div class="item-price">
        <span class="price-value">{{ item.price }}</span>
        <span class="price-label">COINS</span>
      </div>
    </div>
    
    <!-- Purchase Button -->
    <Button
      variant="primary"
      size="md"
      class="purchase-button"
      @click="$emit('purchase', item.id)"
    >
      ACQUIRE.ITEM()
    </Button>
  </Card>
</template>

<script setup lang="ts">
import Card from '../ui/Card.vue'
import IconContainer from '../ui/IconContainer.vue'
import Badge from '../ui/Badge.vue'
import Button from '../ui/Button.vue'

interface Item {
  id: string
  name: string
  rarity: 'common' | 'rare' | 'epic' | 'legendary'
  description: string
  price: number
  icon: string
  iconVariant: 'primary' | 'secondary' | 'accent'
}

interface Props {
  item: Item
}

defineProps<Props>()

defineEmits<{
  purchase: [itemId: string]
}>()
</script>

<style scoped>
.market-item {
  @apply space-y-4;
}

.item-layout {
  @apply flex items-start gap-4;
}

.item-icon {
  @apply flex-shrink-0;
}

.item-info {
  @apply flex-1 space-y-1;
}

.item-name {
  @apply text-white font-mono font-normal text-sm;
}

.item-rarity {
  @apply block;
}

.item-description {
  @apply text-dark-400 text-xs font-mono;
}

.item-price {
  @apply flex flex-col items-end text-right;
}

.price-value {
  @apply text-orange-500 font-mono font-normal text-lg;
}

.price-label {
  @apply text-dark-400 text-xs font-mono;
}

.purchase-button {
  @apply w-full;
}
</style>
