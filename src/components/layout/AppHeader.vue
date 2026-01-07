<template>
  <header class="app-header">
    <div class="flex items-center gap-3">
      <IconContainer :variant="iconVariant" size="md">
        <span class="text-dark-950 font-mono font-bold">{{ icon }}</span>
      </IconContainer>
      <div class="flex items-center gap-3">
        <div class="currency-display">
          <span class="currency-label font-mono capitalize tracking-tighter">Stars</span>
          <span class="currency-value font-mono">{{ store.stars }}</span>
        </div>
        <div class="currency-display">
          <span class="currency-label font-mono capitalize tracking-tighter">Ton</span>
          <span class="currency-value font-mono">{{ store.ton }}</span>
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
  /* Using global glass tokens */
  @apply w-full h-16 flex items-center justify-between px-4 border-b border-glass-border bg-glass-bg backdrop-blur-glass flex-shrink-0 z-50 relative;
}

.currency-display {
  @apply flex items-center gap-1.5;
}

.currency-icon {
  @apply text-xs;
}

.currency-label {
  @apply text-[9px] text-primary-500 font-black;
}

.currency-value {
  @apply font-bold text-xs text-orange-500;
}
</style>