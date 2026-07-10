<template>
  <div v-if="showDiagnostics" class="status-line">
    <span class="status-dot" />
    <span class="status-params">
      <span>{{ backendLabel }}</span>
      <span>tick {{ simulationStatus.tickCount }}</span>
      <span>alpha {{ simulationStatus.alpha }}</span>
      <span v-if="simulationStatus.nodes">n{{ simulationStatus.nodes }}/l{{ simulationStatus.links }}/f{{ simulationStatus.faces }}</span>
      <span v-if="simulationStatus.appliedDelta !== undefined">d{{ simulationStatus.appliedDelta }}</span>
      <span>{{ simulationStatus.stopped ? 'halted' : 'running' }}</span>
    </span>
    <button class="status-action" type="button" title="Restart physics relaxation" @click="uiStore.requestSimulationRestart">Restart</button>
  </div>
  <div v-if="toasts.length" class="toast-stack" :class="{ 'with-diagnostics': showDiagnostics }" aria-live="polite" aria-atomic="true">
    <button v-for="toast in toasts" :key="toast.id" class="toast" :class="typeClass(toast.type)" type="button" @click="uiStore.dismissToast(toast.id)">
      <span class="toast-icon" />
      <span><strong v-if="toast.title">{{ toast.title }}</strong><small v-if="toast.message">{{ toast.message }}</small></span>
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useUiStore } from '../../store/uiStore';

const uiStore = useUiStore();
const toasts = computed(() => uiStore.toasts.slice(-3));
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

function typeClass(type) {
  return {
    success: 'status-success',
    error: 'status-error',
    warning: 'status-warning',
    info: 'status-info',
  }[type] || 'status-info';
}
</script>

<style scoped>
.status-line {
  @apply relative z-[40] h-6 shrink-0 flex items-center gap-2 border-b border-white/10 bg-black/70 px-3 font-mono text-[9px] text-dark-300 backdrop-blur-md;
}

.status-dot {
  @apply h-1.5 w-1.5 shrink-0 rounded-full bg-blue-300;
}

.status-params {
  @apply min-w-0 flex flex-nowrap items-center gap-2 overflow-hidden uppercase text-dark-500;
}

.status-params span {
  @apply shrink-0;
}

.status-action {
  @apply pointer-events-auto h-5 shrink-0 rounded border border-white/10 bg-white/5 px-2 text-[8px] uppercase text-dark-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.toast-stack { @apply pointer-events-none fixed right-3 top-[4.75rem] z-[300] flex w-[min(22rem,calc(100vw-1.5rem))] flex-col items-end gap-2; }
.toast-stack.with-diagnostics { @apply top-[6.25rem]; }
.toast { @apply pointer-events-auto flex w-full items-start gap-3 rounded-xl border border-white/10 bg-black/90 p-3 text-left shadow-glass backdrop-blur-md; }
.toast-icon { @apply mt-1 h-2 w-2 shrink-0 rounded-full bg-blue-300; }
.toast span:last-child { @apply min-w-0; }
.toast strong { @apply block font-mono text-[10px] font-normal uppercase text-white; }
.toast small { @apply mt-1 block text-[10px] leading-snug text-dark-300; }
.toast.status-success .toast-icon { @apply bg-primary-500; }
.toast.status-error .toast-icon { @apply bg-red-400; }
.toast.status-warning .toast-icon { @apply bg-orange-400; }
</style>
