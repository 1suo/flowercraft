<template>
  <div class="social-hub">
    <AppHeader icon="S" title="Social" :subtitle="`${store.league.name} league · ${store.points} points`" icon-variant="accent" />
    <div class="social-content">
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
import { useStore } from '../../store/index.js';
import AppHeader from '../layout/AppHeader.vue';
import CategoryTabs from '../ui/CategoryTabs.vue';
import Leaderboard from './Leaderboard.vue';
import DailyTasks from './DailyTasks.vue';
import ReferralProgram from './ReferralProgram.vue';
import Notifications from './Notifications.vue';
const store = useStore();
const activeTab = ref('leaderboard');
const tabs = [{ id:'leaderboard', title:'LEAGUE' }, { id:'tasks', title:'TASK' }, { id:'referrals', title:'INVITE' }, { id:'notifications', title:'INBOX' }];
</script>
<style scoped>
.social-hub { @apply h-full flex flex-col bg-void; }.social-content { @apply flex-1 min-h-0 overflow-y-auto p-3 space-y-3; }
</style>
