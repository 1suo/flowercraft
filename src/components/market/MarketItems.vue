<template>
  <div class="market-items">
    <MarketItem
      v-for="item in marketItems"
      :key="item.id"
      :item="item"
      @purchase="handlePurchase"
    />
  </div>
</template>

<script setup lang="ts">
import MarketItem from './MarketItem.vue'

interface Item {
  id: string
  name: string
  rarity: 'common' | 'rare' | 'epic' | 'legendary'
  description: string
  price: number
  icon: string
  iconVariant: 'primary' | 'secondary' | 'accent'
}

const marketItems: Item[] = [
  {
    id: '1',
    name: 'Growth Accelerator',
    rarity: 'common',
    description: 'Temporary enhancement',
    price: 150,
    icon: 'P',
    iconVariant: 'primary'
  },
  {
    id: '2',
    name: 'Mutation Catalyst',
    rarity: 'rare',
    description: 'Temporary enhancement',
    price: 450,
    icon: 'P',
    iconVariant: 'primary'
  },
  {
    id: '3',
    name: 'Luminous Petals DNA',
    rarity: 'epic',
    description: 'Permanent genetic trait',
    price: 890,
    icon: 'D',
    iconVariant: 'secondary'
  },
  {
    id: '4',
    name: 'Crystalline Stem DNA',
    rarity: 'legendary',
    description: 'Permanent genetic trait',
    price: 1200,
    icon: 'D',
    iconVariant: 'secondary'
  }
]

const handlePurchase = (itemId: string) => {
  console.log(`Purchasing item: ${itemId}`)
}
</script>

<style scoped>
.market-items {
  @apply space-y-4;
}
</style>
