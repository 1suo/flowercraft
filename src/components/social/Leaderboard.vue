<template>
  <section class="leaderboard">
    <header><h2>{{ activeLeague.name }} LEAGUE</h2><span>{{ activeLeague.min }}–{{ maxLabel }} POLLEN</span></header>
    <p v-if="store.leaderboardError" class="error">{{ store.leaderboardError }} <button :disabled="!actions.loadLeaderboard.enabled" :title="actions.loadLeaderboard.reason" @click="load(data.page, 'loadLeaderboard')">RETRY</button></p>
    <div class="top-five"><LeaderboardItem v-for="player in data.top" :key="`top-${player.id}`" :player="player" :rank="player.rank" highlighted /></div>
    <div class="list"><LeaderboardItem v-for="player in data.items" :key="player.id" :player="player" :rank="player.rank" /></div>
    <footer><button :disabled="!actions.previousLeaderboard.enabled" :title="actions.previousLeaderboard.reason" @click="load(data.page - 1, 'previousLeaderboard')">PREV</button><span>{{ store.leaderboardLoading ? 'LOADING…' : `PAGE ${data.page}` }}</span><button :disabled="!actions.nextLeaderboard.enabled" :title="actions.nextLeaderboard.reason" @click="load(data.page + 1, 'nextLeaderboard')">NEXT</button></footer>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useStore } from '../../store/index.js';
import { projectAccountActions } from '../../contracts/actionState.js';
import LeaderboardItem from './LeaderboardItem.vue';
const store = useStore();
const data = computed(() => store.leaderboard);
const activeLeague = computed(() => data.value.league || store.league);
const maxLabel = computed(() => activeLeague.value.max >= Number.MAX_SAFE_INTEGER ? '∞' : activeLeague.value.max);
const actions = computed(() => projectAccountActions({ busy: store.leaderboardLoading, connected: store.authenticated, leaderboardPage: data.value.page, leaderboardHasMore: data.value.hasMore }));
const load = async (page, action) => {
  if (!actions.value[action].enabled) return;
  try { await store.fetchLeaderboard(page); } catch { /* The store exposes the current read error for retry. */ }
};
onMounted(() => {
  if (!data.value.top.length && !data.value.items.length && !store.leaderboardLoading) load(1, 'loadLeaderboard');
});
</script>
<style scoped>
.leaderboard { @apply space-y-3; }.leaderboard header { @apply flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 p-4; }.leaderboard h2 { @apply font-mono text-sm text-pink-400; }.leaderboard header>span { @apply font-mono text-[10px] text-dark-300; }
.top-five { @apply overflow-hidden rounded-2xl border border-orange-500/20 bg-orange-500/5; }.list { @apply overflow-hidden rounded-2xl border border-white/10 bg-white/5; }.leaderboard footer { @apply flex items-center justify-center gap-4; }.leaderboard footer button { @apply rounded-lg bg-white/10 px-3 py-2 font-mono text-[9px] text-white disabled:opacity-30; }.leaderboard footer span { @apply font-mono text-[9px] text-dark-400; }
.error { @apply flex items-center justify-between rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-300; }.error button { @apply rounded-lg bg-red-500/20 px-3 py-2 font-mono text-[9px] disabled:opacity-40; }
</style>
