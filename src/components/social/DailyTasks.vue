<template>
  <section class="tasks">
    <section class="daily-quests" aria-label="Daily Botanical Quests">
      <header class="daily-quests-header">
        <div>
          <strong>Daily Botanical Quests</strong>
          <small>Resets 00:00 UTC</small>
        </div>
      </header>
      <div v-if="store.dailyQuests.length" class="daily-quest-list">
        <article v-for="quest in store.dailyQuests" :key="quest.id" class="daily-quest-card">
          <div class="daily-quest-head">
            <div class="daily-quest-copy">
              <h3>{{ quest.title }}</h3>
              <span class="daily-quest-reward">
                <template v-if="quest.rewardCoins">+{{ quest.rewardCoins }} coins</template>
                <template v-if="quest.rewardCoins && quest.rewardPollen"> · </template>
                <template v-if="quest.rewardPollen">+{{ quest.rewardPollen }} pollen</template>
              </span>
            </div>
            <button
              type="button"
              class="fc-control fc-control-primary"
              :disabled="!canClaimQuest(quest)"
              @click="claimQuest(quest)"
            >
              {{ quest.claimed ? 'Claimed' : (claimingQuestId === quest.id ? 'Claiming…' : 'Claim') }}
            </button>
          </div>
          <div class="daily-quest-progress">
            <div class="progress"><div :style="{ width: questPercent(quest) + '%' }" /></div>
            <span>{{ Math.min(quest.progress, quest.target) }}/{{ quest.target }}</span>
          </div>
        </article>
      </div>
      <p v-else class="daily-quest-empty">Daily quests sync on next session refresh.</p>
    </section>

    <article v-if="store.task.current" class="current-task">
      <span class="step">STEP {{ store.task.index + 1 }}/{{ LAUNCH_TASKS.length }}</span><h2>{{ store.task.current.title }}</h2>
      <div class="progress"><div :style="{ width: percent + '%' }" /></div><p>{{ store.task.current.progress }}/{{ store.task.current.target }}</p>
      <button type="button" class="fc-control fc-control-primary" :disabled="!actions.claimTask.enabled" :title="actions.claimTask.reason" @click="claim">Claim {{ store.task.current.rewardCoins }} coins</button>
    </article>
    <article v-else class="complete"><CheckCircle2 :size="28" /><h2>LAUNCH TASKS COMPLETE</h2></article>
    <div class="upcoming"><div v-for="task in store.task.upcoming" :key="task.id"><LockKeyhole :size="13" /><span>{{ task.title }}</span></div></div>
    <button type="button" class="replay-guidance fc-control" :disabled="replaying" @click="replayGuidance">
      <RotateCcw :size="14" aria-hidden="true" />
      Replay guidance
    </button>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { CheckCircle2, LockKeyhole, RotateCcw } from 'lucide-vue-next';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore';
import { projectAccountActions } from '../../contracts/actionState.js';
import { LAUNCH_TASKS } from '../../contracts/progression.js';
const store = useStore(); const ui = useUiStore(); const claiming = ref(false); const claimingQuestId = ref(''); const replaying = ref(false); const refreshing = ref(false);
const percent = computed(() => store.task.current ? Math.min(100, store.task.current.progress / store.task.current.target * 100) : 100);
const actions = computed(() => projectAccountActions({ busy: claiming.value || refreshing.value, connected: store.authenticated, taskAvailable: Boolean(store.task.current), taskClaimable: Boolean(store.task.current?.claimable) }));
const questPercent = (quest: any) => Math.min(100, (Number(quest?.progress || 0) / Math.max(1, Number(quest?.target || 1))) * 100);
const canClaimQuest = (quest: any) => Boolean(
  store.authenticated
  && !refreshing.value
  && !claimingQuestId.value
  && quest
  && !quest.claimed
  && (quest.claimable ?? (Number(quest.progress || 0) >= Number(quest.target || 1))),
);
const claimQuest = async (quest: any) => {
  if (!canClaimQuest(quest)) return;
  claimingQuestId.value = String(quest.id);
  try {
    const result = await store.claimDailyQuest(quest.id);
    const coins = Number(result?.rewardCoins ?? quest.rewardCoins) || 0;
    const pollen = Number(result?.rewardPollen ?? quest.rewardPollen) || 0;
    const rewards = [coins ? `+${coins} coins` : '', pollen ? `+${pollen} pollen` : ''].filter(Boolean).join(' · ');
    ui.addToast({ type: 'success', title: 'Daily quest claimed', message: rewards || 'Reward delivered.' });
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Claim failed', message: error instanceof Error ? error.message : 'Quest unavailable.' });
  } finally {
    claimingQuestId.value = '';
  }
};
const claim = async () => { if (!actions.value.claimTask.enabled || !store.task.current) return; claiming.value=true; try { const result=await store.gameAction('claimTask', { taskId: store.task.current.id }); ui.addToast({type:'success',title:'Task claimed',message:`+${result.rewardCoins} coins.`}); } catch(error) { ui.addToast({type:'error',title:'Claim failed',message:error instanceof Error?error.message:'Task unavailable.'}); } finally { claiming.value=false; } };
const replayGuidance = async () => {
  if (replaying.value) return;
  replaying.value = true;
  try {
    await store.gameAction('updateOnboarding', { operation: 'replay' });
    window.dispatchEvent(new CustomEvent('edenica:replay-onboarding'));
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Guidance unavailable', message: error instanceof Error ? error.message : 'Could not replay guidance.' });
  } finally {
    replaying.value = false;
  }
};
onMounted(async () => {
  if (!store.authenticated) return;
  refreshing.value = true;
  try { await store.refreshSession(); }
  catch (error) { ui.addToast({ type: 'error', title: 'Tasks unavailable', message: error instanceof Error ? error.message : 'Could not refresh task progress.' }); }
  finally { refreshing.value = false; }
});
</script>
<style scoped>
.tasks { @apply space-y-3; }.daily-quests { @apply rounded-2xl border border-glass-border bg-dark-900 p-4 shadow-surface; }.daily-quests-header { @apply mb-3 flex items-center justify-between border-b border-glass-border pb-2; }.daily-quests-header strong { @apply block font-mono text-xs uppercase text-white; }.daily-quests-header small { @apply mt-0.5 block font-mono text-[8px] text-dark-400; }.daily-quest-list { @apply space-y-2.5; }.daily-quest-card { @apply rounded-xl border border-glass-border bg-dark-950/70 p-3; }.daily-quest-head { @apply flex items-center justify-between gap-3; }.daily-quest-copy { @apply min-w-0 flex-1; }.daily-quest-copy h3 { @apply truncate font-mono text-xs text-white; }.daily-quest-reward { @apply mt-0.5 block font-mono text-[9px] text-primary-300; }.daily-quest-head button { @apply min-h-9 shrink-0 px-3 text-[10px] disabled:bg-dark-800 disabled:text-dark-500; }.daily-quest-progress { @apply mt-2.5 flex items-center gap-2; }.daily-quest-progress .progress { @apply mt-0 flex-1; }.daily-quest-progress span { @apply font-mono text-[9px] text-dark-400; }.daily-quest-empty { @apply py-2 font-mono text-[9px] text-dark-500; }.current-task,.complete { @apply flex flex-col items-center rounded-2xl border border-glass-border bg-dark-900 p-6 text-center shadow-surface; }.step { @apply font-mono text-[8px] text-orange-300; }.current-task h2,.complete h2 { @apply mt-3 font-mono text-base text-white; }.progress { @apply mt-5 h-1.5 w-full overflow-hidden rounded-full bg-dark-700; }.progress div { @apply h-full bg-primary-400; }.current-task p { @apply mt-2 font-mono text-[9px] text-dark-400; }.current-task button { @apply mt-5 min-h-11 px-5 disabled:bg-dark-800 disabled:text-dark-500; }.complete { @apply gap-3 text-primary-300; }.upcoming { @apply overflow-hidden rounded-2xl border border-glass-border bg-dark-950/60; }.upcoming div { @apply flex items-center gap-3 border-b border-glass-border p-3 text-[10px] text-dark-500 last:border-0; }.replay-guidance { @apply mx-auto flex min-h-10 items-center gap-2 px-3 text-[10px]; }
</style>
