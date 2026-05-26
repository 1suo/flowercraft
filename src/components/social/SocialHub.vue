<template>
  <div class="social-hub">
    <AppHeader
      title="SOCIAL.HUB"
      subtitle="Secondary progression surface"
      status="Beta"
      icon="S"
      icon-variant="accent"
    />
    
    <div class="social-content">
      <!-- Navigation Tabs -->
      <CategoryTabs :tabs="socialTabs" v-model:activeTab="activeTab" />
      
      <!-- Content based on active tab -->
      <Leaderboard v-if="activeTab === 'leaderboard'" />
      <DailyTasks v-if="activeTab === 'tasks'" />
      <ReferralProgram v-if="activeTab === 'referrals'" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import AppHeader from '../layout/AppHeader.vue'
import CategoryTabs from '../ui/CategoryTabs.vue'
import Leaderboard from './Leaderboard.vue'
import DailyTasks from './DailyTasks.vue'
import ReferralProgram from './ReferralProgram.vue'

const activeTab = ref('leaderboard')

const socialTabs = [
  { id: 'leaderboard', title: 'LEADERBOARD' },
  { id: 'tasks', title: 'TASKS' },
  { id: 'referrals', title: 'REFERRALS' }
]
</script>

<style scoped>
.social-hub {
  @apply min-h-screen bg-void;
}

.social-content {
  @apply p-4 space-y-4;
}
</style>
