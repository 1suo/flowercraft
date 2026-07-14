<template>
  <div class="social-hub">
    <div class="social-content fc-page custom-scrollbar">
      <CategoryTabs :tabs="tabs" v-model:activeTab="activeTab" />
      <Leaderboard v-if="activeTab === 'leaderboard'" />
      <DailyTasks v-else-if="activeTab === 'tasks'" />
      <ReferralProgram v-else-if="activeTab === 'referrals'" />
      <Notifications v-else />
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
const activeTab = ref('leaderboard');
const tabs = [{ id:'leaderboard', title:'LEAGUE' }, { id:'tasks', title:'TASKS' }, { id:'referrals', title:'INVITES' }, { id:'notifications', title:'INBOX' }];
</script>
<style scoped>
.social-hub { @apply flex h-full flex-col bg-transparent; }.social-content { @apply mx-auto w-full max-w-3xl flex-1 space-y-3; }
</style>
