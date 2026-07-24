<template>
  <section class="tasks">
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
const store = useStore(); const ui = useUiStore(); const claiming = ref(false); const replaying = ref(false); const refreshing = ref(false);
const percent = computed(() => store.task.current ? Math.min(100, store.task.current.progress / store.task.current.target * 100) : 100);
const actions = computed(() => projectAccountActions({ busy: claiming.value || refreshing.value, connected: store.authenticated, taskAvailable: Boolean(store.task.current), taskClaimable: Boolean(store.task.current?.claimable) }));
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
.tasks { @apply space-y-3; }.current-task,.complete { @apply flex flex-col items-center rounded-2xl border border-glass-border bg-dark-900 p-6 text-center shadow-surface; }.step { @apply font-mono text-[8px] text-orange-300; }.current-task h2,.complete h2 { @apply mt-3 font-mono text-base text-white; }.progress { @apply mt-5 h-1.5 w-full overflow-hidden rounded-full bg-dark-700; }.progress div { @apply h-full bg-primary-400; }.current-task p { @apply mt-2 font-mono text-[9px] text-dark-400; }.current-task button { @apply mt-5 min-h-11 px-5 disabled:bg-dark-800 disabled:text-dark-500; }.complete { @apply gap-3 text-primary-300; }.upcoming { @apply overflow-hidden rounded-2xl border border-glass-border bg-dark-950/60; }.upcoming div { @apply flex items-center gap-3 border-b border-glass-border p-3 text-[10px] text-dark-500 last:border-0; }.replay-guidance { @apply mx-auto flex min-h-10 items-center gap-2 px-3 text-[10px]; }
</style>
