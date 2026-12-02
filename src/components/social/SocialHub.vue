<template>
  <div class="social-hub">
    <div class="social-content fc-page custom-scrollbar">
      <CategoryTabs :tabs="tabs" v-model:activeTab="activeTab" />
      <Leaderboard v-if="activeTab === 'leaderboard'" />
      <DailyTasks v-else-if="activeTab === 'tasks'" />
      <ReferralProgram v-else-if="activeTab === 'referrals'" />
      <Notifications v-else-if="activeTab === 'notifications'" />
      <GuideView
        v-else-if="activeTab === 'guide'"
        :title="guideTitle"
        :sections="guideSections"
        :highlights="guideHighlights"
      />
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import CategoryTabs from '../ui/CategoryTabs.vue';
import Leaderboard from './Leaderboard.vue';
import DailyTasks from './DailyTasks.vue';
import ReferralProgram from './ReferralProgram.vue';
import Notifications from './Notifications.vue';
import GuideView from '../../guide/GuideView.vue';
import { guideHighlights, guideSections, guideTitle } from '../../guide/content.js';
const activeTab = ref('leaderboard');
const tabs = [
  { id: 'leaderboard', title: 'LEAGUE' },
  { id: 'tasks', title: 'TASKS' },
  { id: 'referrals', title: 'INVITES' },
  { id: 'notifications', title: 'INBOX' },
  { id: 'guide', title: 'GUIDE' },
];
</script>
<style scoped>
.social-hub { @apply flex h-full flex-col bg-transparent; }.social-content { @apply mx-auto w-full max-w-3xl flex-1 space-y-3; }.social-content :deep(.guide-view) { @apply h-auto overflow-visible px-0 pb-2 pt-0; }
</style>
