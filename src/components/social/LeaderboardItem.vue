<template>
  <div class="item" :class="{ current: player.isCurrentUser, highlighted }">
    <span class="rank">{{ rank }}</span><div class="avatar">{{ initials }}</div><div class="identity"><strong>{{ player.name }}</strong><small v-if="player.isCurrentUser">YOU</small></div><span class="pollen">{{ player.pollen.toLocaleString() }} POLLEN</span>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue';
const props = defineProps<{ player:any; rank:number; highlighted?:boolean }>();
const initials = computed(() => String(props.player.name || '?').slice(0, 2).toUpperCase());
</script>
<style scoped>
.item { @apply flex items-center gap-3 border-b border-glass-border px-3 py-3 last:border-0; }.item.current { @apply bg-primary-900/25; }.item.highlighted .rank { @apply bg-orange-400 text-dark-950; }
.rank { @apply flex h-7 w-7 items-center justify-center rounded-full bg-dark-700 font-mono text-[9px] text-white; }.avatar { @apply flex h-8 w-8 items-center justify-center rounded-xl bg-purple-900/60 font-mono text-[9px] text-purple-200; }.identity { @apply min-w-0 flex-1; }.identity strong { @apply block truncate font-mono text-xs text-white; }.identity small { @apply text-[7px] text-primary-300; }.pollen { @apply shrink-0 font-mono text-[9px] text-dark-300; }
</style>
