<template>
  <header class="app-header">
    <div class="flex items-center gap-3 min-w-0">
      <IconContainer :variant="iconVariant" size="md">
        <span class="text-dark-950 font-mono font-normal">{{ icon }}</span>
      </IconContainer>
      <div class="min-w-0">
        <div class="flex items-center gap-2 min-w-0">
          <h1 class="header-title">{{ title || 'Flowercraft' }}</h1>
          <span v-if="status" class="header-status">{{ status }}</span>
        </div>
        <p v-if="subtitle" class="header-subtitle">{{ subtitle }}</p>
      </div>
    </div>
    <div class="flex items-center gap-3 shrink-0">
      <div class="currency-group">
        <div class="currency-display">
          <span class="currency-label font-mono capitalize">Stars</span>
          <span class="currency-value font-mono">{{ store.stars }}</span>
        </div>
        <div class="currency-display">
          <span class="currency-label font-mono capitalize">Ton</span>
          <span class="currency-value font-mono">{{ store.ton }}</span>
        </div>
      </div>
      <TonConnectButton />
    </div>
  </header>
</template>

<script setup lang="ts">
import { TonConnectButton } from '@townsquarelabs/ui-vue';
import { useStore } from '../../store/index.js';
import IconContainer from '../ui/IconContainer.vue';

const store = useStore();

interface Props {
  icon: string
  title?: string
  subtitle?: string
  status?: string
  iconVariant?: 'primary' | 'secondary' | 'accent'
}

const props = withDefaults(defineProps<Props>(), {
  iconVariant: 'primary',
})
</script>

<style scoped>
.app-header {
  /* Using global glass tokens */
  @apply w-full h-16 flex items-center justify-between gap-3 px-4 border-b border-glass-border bg-glass-bg backdrop-blur-glass flex-shrink-0 z-50 relative;
}

.header-title {
  @apply text-sm text-white font-mono font-normal uppercase leading-none truncate;
}

.header-subtitle {
  @apply mt-1 text-[10px] text-dark-400 font-mono truncate;
}

.header-status {
  @apply rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[8px] uppercase text-primary-500;
}

.currency-group {
  @apply hidden sm:flex items-center gap-3;
}

.currency-display {
  @apply flex items-center gap-1.5;
}

.currency-icon {
  @apply text-xs;
}

.currency-label {
  @apply text-[9px] text-primary-500 font-normal;
}

.currency-value {
  @apply font-normal text-xs text-orange-500;
}
</style>
