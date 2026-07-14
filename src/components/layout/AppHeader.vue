<template>
  <header class="app-header">
    <div class="identity">
      <div class="min-w-0">
        <div class="flex items-center gap-2 min-w-0">
          <h1 class="header-title">{{ title || 'FlowerCraft' }}</h1>
          <span v-if="store.license.active" class="license-badge">Licensed</span>
        </div>
        <p v-if="subtitle" class="header-subtitle">{{ subtitle }}</p>
      </div>
    </div>

    <div class="resources" aria-label="Player resources">
      <div class="player" :title="store.profile?.username ? `@${store.profile.username}` : store.profile?.name || 'Telegram player'">
        <img
          v-if="store.profile?.photoUrl && !avatarFailed"
          :src="store.profile.photoUrl"
          :alt="`${store.profile.name || 'Telegram'} profile photo`"
          referrerpolicy="no-referrer"
          @error="avatarFailed = true"
        />
        <span v-else class="player-fallback" aria-hidden="true">{{ initials }}</span>
        <span class="player-name">{{ store.profile?.name || 'Telegram player' }}</span>
      </div>
      <div class="resource" title="Coins">
        <span class="coin-icon" aria-hidden="true"><i/><i/><i/><i/></span>
        <span><small>COINS</small><strong>{{ compact(store.coins) }}</strong></span>
      </div>
      <div class="resource pollen-resource" title="Pollen">
        <Sparkles :size="13" aria-hidden="true" />
        <span><small>POLLEN</small><strong>{{ compact(store.pollen) }}</strong></span>
      </div>
      <TonConnectButton class="wallet" />
    </div>
    <button
      v-if="notice"
      class="header-notice"
      :class="[`notice-${notice.type || 'info'}`, { running: noticeText.length > 54 }]"
      type="button"
      aria-live="polite"
      :title="noticeText"
      @click="advanceNotice"
    >
      <span class="notice-dot" aria-hidden="true" />
      <span class="notice-window"><span class="notice-track">
        <strong v-if="notice.title">{{ notice.title }}</strong>
        <span>{{ notice.message }}</span>
      </span></span>
    </button>
  </header>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Sparkles } from 'lucide-vue-next';
import { TonConnectButton } from '@townsquarelabs/ui-vue';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore';

defineProps<{ title?: string; subtitle?: string }>();
const store = useStore();
const uiStore = useUiStore();
type HeaderToast = { id: number; type?: string; title?: string; message?: string };
const latestToast = computed<HeaderToast | null>(() => (uiStore.toasts as HeaderToast[]).at(-1) || null);
const noticeIndex = ref(0);
const tickerItems = computed<HeaderToast[]>(() => {
  const items: HeaderToast[] = [];
  const task = store.task?.current;
  if (task) items.push({ id: -1, type: task.claimable ? 'success' : 'info', title: task.claimable ? 'Task ready' : 'Current task', message: `${task.title} · ${task.progress || 0}/${task.target}` });
  if (store.snapshot?.unreadNotifications) items.push({ id: -2, type: 'info', title: 'Inbox', message: `${store.snapshot.unreadNotifications} unread notifications` });
  if (store.snapshot?.mintedLineages) items.push({ id: -3, type: 'success', title: 'Minted DNA', message: `${store.snapshot.mintedLineages} lineages protected on TON` });
  items.push({ id: -4, type: store.growth.remaining ? 'info' : 'warning', title: 'Resources', message: `${store.growth.remaining} growth cells · ${store.seeds.remaining} mutation seeds · ${store.pollen} pollen` });
  return items;
});
const notice = computed<HeaderToast | null>(() => latestToast.value || tickerItems.value[noticeIndex.value % Math.max(1, tickerItems.value.length)] || null);
const noticeText = computed(() => [notice.value?.title, notice.value?.message].filter(Boolean).join(' · '));
let noticeTimer = 0;
const advanceNotice = () => {
  if (latestToast.value) uiStore.dismissToast(latestToast.value.id);
  else noticeIndex.value = (noticeIndex.value + 1) % Math.max(1, tickerItems.value.length);
};
const avatarFailed = ref(false);
const initials = computed(() => String(store.profile?.name || store.profile?.username || 'TG')
  .split(/\s+/)
  .filter(Boolean)
  .slice(0, 2)
  .map((part) => part[0])
  .join('')
  .toUpperCase());
watch(() => store.profile?.photoUrl, () => { avatarFailed.value = false; });
onMounted(() => { noticeTimer = window.setInterval(() => { if (!latestToast.value) advanceNotice(); }, 6500); });
onBeforeUnmount(() => window.clearInterval(noticeTimer));
const compact = (value: number) => Intl.NumberFormat(undefined, { notation: value >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value || 0);
</script>

<style scoped>
.app-header { @apply relative z-50 flex w-full shrink-0 items-start justify-between gap-2 border-b border-glass-border bg-dark-950/95 px-3 pb-5 shadow-surface backdrop-blur-xl; min-height: calc(4.25rem + env(safe-area-inset-top)); padding-top: calc(.5rem + env(safe-area-inset-top)); }
.identity { @apply flex items-center gap-2 min-w-0; }
.header-title { @apply truncate font-sans text-sm font-semibold leading-none text-white; }
.header-subtitle { @apply mt-1 text-[9px] text-dark-400 font-mono truncate; }
.license-badge { @apply rounded-full border border-primary-500/25 bg-primary-500/10 px-1.5 py-0.5 font-mono text-[7px] text-primary-300; }
.resources { @apply flex items-center justify-end gap-1 min-w-0; }
.player { @apply flex h-9 min-w-0 items-center gap-1.5 rounded-lg border border-glass-border bg-dark-900 p-1 pr-2; }
.player img, .player-fallback { @apply h-7 w-7 shrink-0 rounded-full border border-glass-border object-cover; }
.player-fallback { @apply flex items-center justify-center bg-primary-500/15 font-mono text-[9px] text-primary-300; }
.player-name { @apply max-w-24 truncate font-mono text-[8px] text-white/75; }
.resource { @apply flex h-9 items-center gap-1.5 rounded-lg border border-glass-border bg-dark-900 px-2 text-dark-300; }
.resource > span:last-child { @apply flex flex-col leading-none; }
.resource small { @apply mb-0.5 font-mono text-[6px] tracking-wide text-dark-500; }
.resource strong { @apply font-mono text-[9px] font-normal text-white; }
.pollen-resource > svg { @apply text-amber-200; }
.coin-icon { @apply grid h-3 w-3 grid-cols-2 gap-[1px]; }
.coin-icon i { @apply block rounded-full bg-orange-500; }
.wallet { @apply block min-w-0 shrink; flex-basis: 8rem; }
.wallet :deep(button) { @apply h-9 w-full min-w-0 px-2 text-[9px]; background: #8b7cf6 !important; border-radius: .625rem !important; box-shadow: none !important; }
.header-notice { @apply absolute bottom-0.5 left-3 right-3 flex h-4 min-w-0 items-center gap-1.5 overflow-hidden rounded px-1.5 text-left font-mono text-[8px] text-dark-300 transition-colors hover:bg-white/5; }
.notice-window { @apply min-w-0 flex-1 overflow-hidden; }
.notice-track { @apply inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap; }
.header-notice strong { @apply shrink-0 font-normal uppercase text-white; }
.header-notice:not(.running) .notice-track { @apply max-w-full; }
.header-notice:not(.running) .notice-track > span { @apply truncate; }
.header-notice.running .notice-track { animation: notice-marquee 9s linear infinite; padding-left: 100%; }
.notice-dot { @apply h-1.5 w-1.5 shrink-0 rounded-full bg-blue-300; }
.notice-success .notice-dot { @apply bg-primary-500; }
.notice-error .notice-dot { @apply bg-red-400; }
.notice-warning .notice-dot { @apply bg-orange-400; }
@media (max-width: 640px) { .identity { display: none; } .resources { @apply w-full justify-start gap-1; } .player { @apply border-0 bg-transparent p-0; } .player-name { display: none; } .resource { @apply border-0 bg-transparent px-1.5; } .resource small { display: none; } .wallet { @apply ml-auto; min-width: 6.5rem; max-width: 8rem; } }
@keyframes notice-marquee { from { transform: translateX(0); } to { transform: translateX(-100%); } }
@media (prefers-reduced-motion: reduce) { .header-notice.running .notice-track { animation: none; padding-left: 0; } }
</style>
