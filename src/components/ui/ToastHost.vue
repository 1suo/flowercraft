<template>
  <div v-if="showDiagnostics" class="status-line">
    <span class="status-dot" />
    <span class="status-params">{{ statusText }}</span>
    <button class="status-action" type="button" title="Restart physics relaxation" @click="uiStore.requestSimulationRestart">Restart</button>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useUiStore } from '../../store/uiStore';

const uiStore = useUiStore();
const showDiagnostics = import.meta.env.VITE_ENABLE_DEV_TABS === 'true';
const simulationStatus = computed(() => uiStore.simulationStatus);
const backendLabel = computed(() => {
  const backend = simulationStatus.value.backend || 'Init';
  if (backend.includes('CPU XPBD (GPU fallback)')) return 'CPU XPBD fallback';
  if (backend.includes('GPU XPBD')) return 'GPU XPBD';
  if (backend.includes('CPU XPBD')) return 'CPU XPBD';
  if (backend.includes('Worker (GPU fallback)')) return 'CPU Worker fallback';
  if (backend.includes('Worker')) return 'CPU Worker';
  if (backend.includes('GPU')) return 'GPU';
  return backend;
});
const statusText = computed(() => [
  backendLabel.value,
  `tick ${simulationStatus.value.tickCount}`,
  `alpha ${simulationStatus.value.alpha}`,
  simulationStatus.value.nodes
    ? `n${simulationStatus.value.nodes}/l${simulationStatus.value.links}/f${simulationStatus.value.faces}`
    : null,
  simulationStatus.value.appliedDelta !== undefined ? `d${simulationStatus.value.appliedDelta}` : null,
  simulationStatus.value.stopped ? 'halted' : 'running',
].filter(Boolean).join(' | '));

</script>

<style scoped>
.status-line {
  @apply relative z-[40] h-6 shrink-0 flex items-center gap-2 border-b border-white/10 bg-black/70 px-3 font-mono text-[9px] text-dark-300 backdrop-blur-md;
}

.status-dot {
  @apply h-1.5 w-1.5 shrink-0 rounded-full bg-blue-300;
}

.status-params {
  @apply min-w-0 shrink overflow-hidden text-ellipsis whitespace-nowrap uppercase text-dark-500;
}

.status-action {
  @apply pointer-events-auto h-5 shrink-0 rounded border border-white/10 bg-white/5 px-2 text-[8px] uppercase text-dark-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

</style>
