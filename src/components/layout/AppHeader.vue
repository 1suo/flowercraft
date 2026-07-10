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
        <strong>{{ compact(store.coins) }}</strong>
      </div>
      <div class="resource" title="Leaderboard points">
        <Trophy :size="13" aria-hidden="true" />
        <strong>{{ compact(store.points) }}</strong>
      </div>
      <div class="resource" :title="`Growth cells; resets ${resetText(store.growth.resetsAt)}`">
        <span class="energy-ring" :style="energyStyle"><Leaf :size="11" /></span>
        <strong>{{ compact(store.growth.remaining) }}</strong>
      </div>
      <div class="resource" :title="`Mutation seeds; resets ${resetText(store.seeds.resetsAt)}`">
        <Sprout :size="13" aria-hidden="true" />
        <strong>{{ store.seeds.remaining }}</strong>
      </div>
      <button class="notification" type="button" title="Notifications" @click="toggleNotifications">
        <Bell :size="14" />
        <span v-if="store.snapshot?.unreadNotifications" class="notification-count">{{ Math.min(99, store.snapshot.unreadNotifications) }}</span>
      </button>
      <TonConnectButton class="wallet" />
    </div>
    <div v-if="notificationsOpen" class="notification-panel">
      <header><strong>NOTIFICATIONS</strong><button @click="notificationsOpen = false">×</button></header>
      <button v-for="item in store.notifications.slice(0, 6)" :key="item.id" class="notice" :class="{ unread: !item.read }" @click="mark(item)"><strong>{{ item.title }}</strong><span>{{ item.message }}</span></button>
      <p v-if="!store.notifications.length">No notifications yet.</p>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Bell, Leaf, Sprout, Trophy } from 'lucide-vue-next';
import { TonConnectButton } from '@townsquarelabs/ui-vue';
import { useStore } from '../../store/index.js';
import IconContainer from '../ui/IconContainer.vue';

withDefaults(defineProps<{ icon: string; title?: string; subtitle?: string; iconVariant?: 'primary' | 'secondary' | 'accent' }>(), {
  iconVariant: 'primary',
});
const store = useStore();
const notificationsOpen = ref(false);

const energyStyle = computed(() => {
  const ratio = store.growth.limit ? store.growth.remaining / store.growth.limit : 0;
  return { '--energy-angle': `${Math.round(ratio * 360)}deg` };
});
const compact = (value: number) => Intl.NumberFormat(undefined, { notation: value >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value || 0);
const resetText = (timestamp: number) => timestamp ? new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'unavailable';
const toggleNotifications = async () => {
  notificationsOpen.value = !notificationsOpen.value;
  if (notificationsOpen.value) await store.fetchNotifications(1).catch(() => {});
};
const mark = (item: any) => { if (!item.read) store.markNotificationsRead([item.id]); };
</script>

<style scoped>
.app-header { @apply w-full h-16 flex items-center justify-between gap-2 px-3 border-b border-glass-border bg-glass-bg backdrop-blur-glass shrink-0 z-50 relative; }
.identity { @apply flex items-center gap-2 min-w-0; }
.header-title { @apply text-sm text-white font-mono font-normal uppercase leading-none truncate; }
.header-subtitle { @apply mt-1 text-[9px] text-dark-400 font-mono truncate; }
.premium-badge { @apply rounded-full border border-primary-500/30 bg-primary-500/10 px-1.5 py-0.5 text-[7px] text-primary-400; }
.resources { @apply flex items-center justify-end gap-1 min-w-0; }
.resource { @apply flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-1.5 text-[9px] text-dark-300; }
.resource strong { @apply font-mono font-normal text-white; }
.coin-icon { @apply grid h-3 w-3 grid-cols-2 gap-[1px]; }
.coin-icon i { @apply block rounded-full bg-orange-500; }
.energy-ring { @apply relative flex h-5 w-5 items-center justify-center rounded-full; background: conic-gradient(#00ff88 var(--energy-angle), rgba(255,255,255,.12) 0); }
.energy-ring::before { content: ''; @apply absolute h-3.5 w-3.5 rounded-full bg-substrate; }
.energy-ring :deep(svg) { @apply relative z-10; }
.notification { @apply relative flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-dark-300; }
.notification-count { @apply absolute -right-1 -top-1 min-w-4 rounded-full bg-pink-500 px-1 text-[7px] text-white; }
.wallet { @apply hidden sm:block; }
.notification-panel { @apply absolute right-2 top-[3.75rem] z-[200] w-72 overflow-hidden rounded-2xl border border-white/10 bg-black/95 p-2 shadow-glass; }
.notification-panel header { @apply flex items-center justify-between px-2 py-1 font-mono text-[9px] text-white; }.notification-panel header button { @apply text-lg text-dark-400; }
.notice { @apply block w-full rounded-xl p-2 text-left opacity-60; }.notice.unread { @apply bg-primary-500/10 opacity-100; }.notice strong { @apply block font-mono text-[9px] text-white; }.notice span,.notification-panel p { @apply mt-1 block text-[8px] text-dark-400; }
@media (max-width: 420px) { .identity :deep(.icon-container), .header-subtitle { display: none; } .resource { @apply px-1; } }
</style>
