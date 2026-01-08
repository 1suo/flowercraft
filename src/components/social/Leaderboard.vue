<template>
  <Card variant="glow" padding="md">
    <div class="leaderboard-section">
      <h3 class="section-title">TOP.BREEDERS</h3>
      
      <div class="leaderboard-list">
        <LeaderboardItem
          v-for="(player, index) in store.topBreeders"
          :key="player.id"
          :player="player"
          :rank="index + 1"
          :is-current-user="player.isCurrentUser"
        />
      </div>
    </div>
  </Card>
</template>

<script setup lang="ts">
import { useStore } from '../../store/index.js';
import Card from '../ui/Card.vue';
import LeaderboardItem from './LeaderboardItem.vue';

const store = useStore();

interface Player {
  id: string
  name: string
  level: number
  dnaPoints: number
  isCurrentUser?: boolean
}


</script>

<style scoped>
.leaderboard-section {
  @apply space-y-4;
}

.section-title {
  @apply text-pink-500 font-mono font-normal text-sm;
}

.leaderboard-list {
  @apply space-y-0 divide-y divide-membrane;
}
</style>
