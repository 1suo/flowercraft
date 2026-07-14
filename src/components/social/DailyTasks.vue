<template>
  <section class="tasks">
    <article v-if="store.task.current" class="current-task">
      <span class="step">STEP {{ store.task.index + 1 }}/{{ LAUNCH_TASKS.length }}</span><h2>{{ store.task.current.title }}</h2>
      <div class="progress"><div :style="{ width: percent + '%' }" /></div><p>{{ store.task.current.progress }}/{{ store.task.current.target }}</p>
      <button :disabled="!actions.claimTask.enabled" :title="actions.claimTask.reason" @click="claim">CLAIM {{ store.task.current.rewardCoins }} COINS</button>
    </article>
    <article v-else class="complete"><CheckCircle2 :size="28" /><h2>LAUNCH TASKS COMPLETE</h2></article>
    <div class="upcoming"><div v-for="task in store.task.upcoming" :key="task.id"><LockKeyhole :size="13" /><span>{{ task.title }}</span></div></div>
  </section>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { CheckCircle2, LockKeyhole } from 'lucide-vue-next';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore';
import { projectAccountActions } from '../../contracts/actionState.js';
import { LAUNCH_TASKS } from '../../contracts/progression.js';
const store = useStore(); const ui = useUiStore(); const claiming = ref(false);
const percent = computed(() => store.task.current ? Math.min(100, store.task.current.progress / store.task.current.target * 100) : 100);
const actions = computed(() => projectAccountActions({ busy: claiming.value, connected: store.authenticated, taskAvailable: Boolean(store.task.current), taskClaimable: Boolean(store.task.current?.claimable) }));
const claim = async () => { if (!actions.value.claimTask.enabled || !store.task.current) return; claiming.value=true; try { const result=await store.gameAction('claimTask', { taskId: store.task.current.id }); ui.addToast({type:'success',title:'Task claimed',message:`+${result.rewardCoins} coins.`}); } catch(error) { ui.addToast({type:'error',title:'Claim failed',message:error instanceof Error?error.message:'Task unavailable.'}); } finally { claiming.value=false; } };
</script>
<style scoped>
.tasks { @apply space-y-3; }.current-task,.complete { @apply flex flex-col items-center rounded-2xl border border-white/10 bg-white/5 p-6 text-center; }.step { @apply font-mono text-[8px] text-orange-400; }.current-task h2,.complete h2 { @apply mt-3 font-mono text-base text-white; }.progress { @apply mt-5 h-2 w-full overflow-hidden rounded-full bg-black/40; }.progress div { @apply h-full bg-orange-500; }.current-task p { @apply mt-2 font-mono text-[9px] text-dark-400; }.current-task button { @apply mt-5 rounded-xl bg-primary-500 px-5 py-3 font-mono text-[10px] text-dark-950 disabled:bg-white/10 disabled:text-dark-500; }.complete { @apply gap-3 text-primary-400; }.upcoming { @apply overflow-hidden rounded-2xl border border-white/10 bg-black/20; }.upcoming div { @apply flex items-center gap-3 border-b border-white/5 p-3 text-[10px] text-dark-500 last:border-0; }
</style>
