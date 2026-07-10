<template>
  <header class="app-header">
    <div class="identity">
      <IconContainer :variant="iconVariant" size="md">
        <span class="text-dark-950 font-mono">{{ icon }}</span>
      </IconContainer>
      <div class="min-w-0">
        <div class="flex items-center gap-2 min-w-0">
          <h1 class="header-title">{{ title || 'FlowerCraft' }}</h1>
          <span v-if="store.premium.active" class="premium-badge">PREMIUM</span>
        </div>
        <p v-if="subtitle" class="header-subtitle">{{ subtitle }}</p>
      </div>
    </div>

    <div class="resources" aria-label="Player resources">
      <div class="resource" title="Coins">
        <span class="coin-icon" aria-hidden="true"><i/><i/><i/><i/></span>
        <span><small>COINS</small><strong>{{ compact(store.coins) }}</strong></span>
      </div>
      <div class="resource" title="Leaderboard score">
        <Trophy :size="13" aria-hidden="true" />
        <span><small>SCORE</small><strong>{{ compact(store.points) }}</strong></span>
      </div>
      <TonConnectButton class="wallet" />
    </div>
  </header>
</template>

<script setup lang="ts">
import { Trophy } from 'lucide-vue-next';
import { TonConnectButton } from '@townsquarelabs/ui-vue';
import { useStore } from '../../store/index.js';
import IconContainer from '../ui/IconContainer.vue';

withDefaults(defineProps<{ icon: string; title?: string; subtitle?: string; iconVariant?: 'primary' | 'secondary' | 'accent' }>(), {
  iconVariant: 'primary',
});
const store = useStore();
const compact = (value: number) => Intl.NumberFormat(undefined, { notation: value >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value || 0);
</script>

<style scoped>
.app-header { @apply w-full h-16 flex items-center justify-between gap-2 px-3 border-b border-glass-border bg-glass-bg backdrop-blur-glass shrink-0 z-50 relative; }
.identity { @apply flex items-center gap-2 min-w-0; }
.header-title { @apply text-sm text-white font-mono font-normal uppercase leading-none truncate; }
.header-subtitle { @apply mt-1 text-[9px] text-dark-400 font-mono truncate; }
.premium-badge { @apply rounded-full border border-primary-500/30 bg-primary-500/10 px-1.5 py-0.5 text-[7px] text-primary-400; }
.resources { @apply flex items-center justify-end gap-1 min-w-0; }
.resource { @apply flex h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 text-dark-300; }
.resource > span:last-child { @apply flex flex-col leading-none; }
.resource small { @apply mb-0.5 font-mono text-[6px] tracking-wide text-dark-500; }
.resource strong { @apply font-mono text-[9px] font-normal text-white; }
.coin-icon { @apply grid h-3 w-3 grid-cols-2 gap-[1px]; }
.coin-icon i { @apply block rounded-full bg-orange-500; }
.wallet { @apply block shrink-0; }
.wallet :deep(button) { @apply h-9 min-w-32 px-3 text-[9px]; }
@media (max-width: 640px) { .identity { display: none; } .resources { @apply w-full justify-start gap-2; } .resource { @apply px-2; } .wallet { @apply ml-auto; } }
</style>
