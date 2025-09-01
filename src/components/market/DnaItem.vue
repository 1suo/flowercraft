<template>
  <Card variant="glow" padding="md" class="dna-item flex items-center">
    <!-- Large DNA Thumbnail -->
    <div class="dna-thumbnail flex-shrink-0 w-24 h-24">
      <div class="thumbnail-icon">
        <span class="dna-icon">🧬</span>
      </div>
      <div class="rarity-glow" :class="rarityGlowClass" />
    </div>
    
    <!-- DNA Info -->
    <div class="dna-info flex-grow ml-4 overflow-hidden">
      <div class="dna-header">
        <h3 class="dna-name">{{ item.name }}</h3>
        <Badge :variant="item.rarity" size="sm" />
      </div>
      
      <p class="dna-description whitespace-nowrap overflow-hidden text-ellipsis">{{ item.description }}</p>
      
      <div class="dna-traits">
        <div class="trait" v-for="trait in item.traits" :key="trait">
          <span class="trait-label">{{ trait }}</span>
        </div>
      </div>
      
      <!-- Pricing & Purchase -->
      <div class="flex items-center justify-between mt-2">
        <div class="dna-pricing flex items-center gap-3">
          <div class="price-option">
            <span class="price-label">⭐</span>
            <span class="price-value">{{ item.starPrice }}</span>
          </div>
          <div class="price-divider">or</div>
          <div class="price-option">
            <span class="price-label">TON</span>
            <span class="price-value">{{ item.tonPrice }}</span>
          </div>
        </div>
        
        <Button
          variant="secondary"
          size="sm"
          class="purchase-button"
          @click="handleAcquire"
        >
          ACQUIRE.DNA()
        </Button>
      </div>
    </div>
  </Card>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useFlowerStore } from '../../store/flowerStore.js'
import Card from '../ui/Card.vue'
import Badge from '../ui/Badge.vue'
import Button from '../ui/Button.vue'

interface DnaItemData {
  id: string
  name: string
  rarity: 'common' | 'rare' | 'epic' | 'legendary'
  description: string
  traits: string[]
  starPrice: number
  tonPrice: number
}

interface Props {
  item: DnaItemData
}

const props = defineProps<Props>()
const flowerStore = useFlowerStore()

const handleAcquire = () => {
  const genotype = flowerStore.genotypeFromHexString(props.item.description);
  flowerStore.setActiveGenotype(genotype);
  // The lab will now reactively update.
  // You might want to navigate the user to the lab tab.
  alert('DNA acquired! Check the LAB tab.');
}

const rarityGlowClass = computed(() => {
  const glows = {
    common: 'glow-green',
    rare: 'glow-orange',
    epic: 'glow-purple',
    legendary: 'glow-pink'
  }
  return glows[props.item.rarity]
})
</script>

<style scoped>
.dna-item {
  @apply space-y-4;
}

.dna-thumbnail {
  @apply relative flex items-center justify-center h-32 bg-dark-900 rounded-lg overflow-hidden;
}

.thumbnail-icon {
  @apply relative z-10;
}

.dna-icon {
  @apply text-6xl;
  filter: drop-shadow(0 0 20px rgba(102, 0, 255, 0.6));
}

.rarity-glow {
  @apply absolute inset-0 rounded-lg opacity-20 blur-xl;
}

.glow-green {
  background: radial-gradient(circle, #00ff88 0%, transparent 70%);
}

.glow-orange {
  background: radial-gradient(circle, #ffaa00 0%, transparent 70%);
}

.glow-purple {
  background: radial-gradient(circle, #6600ff 0%, transparent 70%);
}

.glow-pink {
  background: radial-gradient(circle, #ff0066 0%, transparent 70%);
}

.dna-info {
  @apply space-y-3;
}

.dna-header {
  @apply flex items-center justify-between;
}

.dna-name {
  @apply text-white font-mono font-bold text-base;
}

.dna-description {
  @apply text-dark-400 text-sm font-mono;
}

.dna-traits {
  @apply flex flex-wrap gap-2;
}

.trait {
  @apply px-2 py-1 bg-dark-700 rounded text-dark-400 font-mono text-xs;
}

.dna-pricing {
  @apply flex items-center justify-center gap-3 py-2;
}

.price-option {
  @apply flex items-center gap-1;
}

.price-label {
  @apply text-dark-400 font-mono text-sm;
}

.price-value {
  @apply text-purple-500 font-mono font-bold text-lg;
}

.price-divider {
  @apply text-dark-400 font-mono text-xs;
}

.purchase-button {
  @apply w-full;
}
</style>
