<template>
  <div class="leaderboard-item">
    <!-- Rank Badge -->
    <div class="rank-badge">
      <span class="rank-number">{{ rank }}</span>
    </div>
    
    <!-- Player Avatar -->
    <IconContainer variant="neutral" size="md" class="player-avatar">
      <span class="text-lg"></span>
    </IconContainer>
    
    <!-- Player Info -->
    <div class="player-info">
      <h4 :class="['player-name', { 'font-normal': isCurrentUser }]" >{{ player.name }}</h4>
      <p class="player-level">Level {{ player.level }}</p>
    </div>
    
    <!-- DNA Points -->
    <div class="player-points">
      <span class="points-value">{{ formatPoints(player.dnaPoints) }}</span>
      <span class="points-label">DNA POINTS</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import IconContainer from '../ui/IconContainer.vue'

interface Player {
  id: string
  name: string
  level: number
  dnaPoints: number
  isCurrentUser?: boolean
}

interface Props {
  player: Player
  rank: number
  isCurrentUser?: boolean
}

defineProps<Props>()

const formatPoints = (points: number): string => {
  return points.toLocaleString().replace(/,/g, ' ')
}
</script>

<style scoped>
.leaderboard-item {
  @apply flex items-center gap-4 py-4;
}

.rank-badge {
  @apply w-8 h-8 bg-gradient-to-r from-primary-600 to-primary-500 rounded-full flex items-center justify-center flex-shrink-0;
}

.rank-number {
  @apply text-dark-950 font-mono font-normal text-sm;
}

.player-avatar {
  @apply flex-shrink-0;
}

.player-info {
  @apply flex-1;
}

.player-name {
  @apply text-white font-mono text-sm;
}

.player-level {
  @apply text-dark-400 text-xs font-mono;
}

.player-points {
  @apply flex flex-col items-end text-right;
}

.points-value {
  @apply text-dark-400 font-mono text-sm;
}

.points-label {
  @apply text-dark-400 text-xs font-mono;
}
</style>
