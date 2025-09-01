<template>
  <header class="app-header">
    <div class="flex items-center gap-3">
      <IconContainer :variant="iconVariant" size="md">
        <span class="text-dark-950 font-mono font-bold">{{ icon }}</span>
      </IconContainer>
      <div class="flex items-center gap-3">
        <div class="currency-display">
          <span class="currency-icon">⭐</span>
          <span class="currency-value">{{ store.stars }}</span>
        </div>
        <div class="currency-display">
          <span class="currency-label">TON</span>
          <span class="currency-value">{{ store.ton }}</span>
        </div>
      </div>
    </div>
    <TonConnectButton />
  </header>
</template>

<script setup lang="ts">
import { TonConnectButton } from '@townsquarelabs/ui-vue';
import { useStore } from '../../store/index.js';
import IconContainer from '../ui/IconContainer.vue';

const store = useStore();

interface Props {
  icon: string
  iconVariant?: 'primary' | 'secondary' | 'accent'
}

const props = withDefaults(defineProps<Props>(), {
  iconVariant: 'primary',
})
</script>

<style scoped>
.app-header {
  @apply w-full h-20 flex items-center justify-between px-4 border-b border-membrane bg-gradient-to-r from-void to-substrate;
}

.currency-display {
  @apply flex items-center gap-1;
}

.currency-icon {
  @apply text-sm;
}

.currency-label {
  @apply font-mono text-xs text-primary-500 opacity-80;
}

.currency-value {
  @apply font-mono font-bold text-sm text-orange-500;
}
</style>
