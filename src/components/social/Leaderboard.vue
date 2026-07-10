<template>
  <section class="leaderboard">
    <header><div><h2>{{ data.league?.name || store.league.name }} LEAGUE</h2><p>Only growers in your automatic points league are shown.</p></div><span>{{ data.league?.min ?? 0 }}–{{ maxLabel }}</span></header>
    <div class="top-five"><LeaderboardItem v-for="player in data.top" :key="`top-${player.id}`" :player="player" :rank="player.rank" highlighted /></div>
    <div class="list"><LeaderboardItem v-for="player in data.items" :key="player.id" :player="player" :rank="player.rank" /></div>
    <footer><button :disabled="data.page <= 1" @click="load(data.page - 1)">PREV</button><span>PAGE {{ data.page }}</span><button :disabled="!data.hasMore" @click="load(data.page + 1)">NEXT</button></footer>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useStore } from '../../store/index.js';
import LeaderboardItem from './LeaderboardItem.vue';
const store = useStore();
const data = computed(() => store.leaderboard);
const maxLabel = computed(() => data.value.league?.max >= Number.MAX_SAFE_INTEGER ? '∞' : data.value.league?.max ?? 499);
const load = (page) => store.fetchLeaderboard(page);
onMounted(() => load(1));
</script>
<style scoped>
.leaderboard { @apply space-y-3; }.leaderboard header { @apply flex items-start justify-between rounded-2xl border border-white/10 bg-white/5 p-4; }.leaderboard h2 { @apply font-mono text-sm text-pink-400; }.leaderboard p { @apply mt-1 text-[10px] text-dark-400; }.leaderboard header>span { @apply font-mono text-xs text-white; }
.top-five { @apply overflow-hidden rounded-2xl border border-orange-500/20 bg-orange-500/5; }.list { @apply overflow-hidden rounded-2xl border border-white/10 bg-white/5; }.leaderboard footer { @apply flex items-center justify-center gap-4; }.leaderboard footer button { @apply rounded-lg bg-white/10 px-3 py-2 font-mono text-[9px] text-white disabled:opacity-30; }.leaderboard footer span { @apply font-mono text-[9px] text-dark-400; }
</style>
