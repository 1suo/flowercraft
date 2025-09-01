<template>
  <div class="boosts-section">
    <div class="section-header">
      <h2 class="section-title">BOOSTS</h2>
      <p class="section-subtitle">Temporary enhancement items</p>
    </div>
    
    <div class="boosts-list">
      <BoostItem
        v-for="item in boostItems"
        :key="item.id"
        :item="item"
        @purchase="handlePurchase"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import BoostItem from './BoostItem.vue'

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

const boostItems: BoostItem[] = [
  {
    id: 'boost-1',
    name: 'Growth Accelerator',
    rarity: 'common',
    description: 'Speeds up plant development',
    duration: '24 hours',
    icon: '⚡',
    starPrice: 150,
    tonPrice: 2.1
  },
  {
    id: 'boost-2',
    name: 'Mutation Catalyst',
    rarity: 'rare',
    description: 'Increases mutation probability',
    duration: '12 hours',
    icon: '⚡',
    starPrice: 450,
    tonPrice: 6.3
  },
  {
    id: 'boost-3',
    name: 'DNA Stabilizer',
    rarity: 'epic',
    description: 'Prevents negative mutations',
    duration: '48 hours',
    icon: '🛡️',
    starPrice: 750,
    tonPrice: 10.5
  },
  {
    id: 'boost-4',
    name: 'Breeding Enhancer',
    rarity: 'rare',
    description: 'Improves offspring quality',
    duration: '6 hours',
    icon: '🌟',
    starPrice: 320,
    tonPrice: 4.8
  }
]

const handlePurchase = (itemId: string) => {
  console.log(`Purchasing boost item: ${itemId}`)
}
</script>

<style scoped>
.boosts-section {
  @apply space-y-4;
}

.section-header {
  @apply text-center space-y-1 mb-6;
}

.section-title {
  @apply text-primary-500 font-mono font-bold text-lg;
}

.section-subtitle {
  @apply text-dark-400 font-mono text-sm;
}

.boosts-list {
  @apply space-y-3;
}
</style>
