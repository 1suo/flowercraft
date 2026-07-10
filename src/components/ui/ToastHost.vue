<template>
  <div v-if="latestToast || showDiagnostics" class="status-line" :class="typeClass(latestToast?.type)" aria-live="polite" aria-atomic="true">
    <template v-if="latestToast">
      <span class="status-dot" />
      <span class="status-message">
        <span v-if="latestToast.title" class="status-title">{{ latestToast.title }}</span>
        <span v-if="latestToast.message">{{ latestToast.message }}</span>
      </span>
    </template>
    <template v-else>
      <span class="status-dot" />
      <span class="status-params">
        <span>{{ backendLabel }}</span>
        <span>tick {{ simulationStatus.tickCount }}</span>
        <span>alpha {{ simulationStatus.alpha }}</span>
        <span v-if="simulationStatus.nodes">n{{ simulationStatus.nodes }}/l{{ simulationStatus.links }}/f{{ simulationStatus.faces }}</span>
        <span v-if="simulationStatus.appliedDelta !== undefined">d{{ simulationStatus.appliedDelta }}</span>
        <span>{{ simulationStatus.stopped ? 'halted' : 'running' }}</span>
      </span>
      <button class="status-action" type="button" title="Restart physics relaxation" @click="uiStore.requestSimulationRestart">
        Restart
      </button>
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useUiStore } from '../../store/uiStore';

const uiStore = useUiStore();
const latestToast = computed(() => uiStore.toasts[uiStore.toasts.length - 1] || null);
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

.status-message {
  @apply min-w-0 truncate text-dark-300;
}

.status-action {
  @apply pointer-events-auto h-5 shrink-0 rounded border border-white/10 bg-white/5 px-2 text-[8px] uppercase text-dark-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.status-title {
  @apply mr-1 uppercase text-white;
}

.status-success .status-dot {
  @apply bg-primary-500;
}

.status-success .status-title {
  @apply text-primary-400;
}

.status-error .status-dot {
  @apply bg-red-400;
}

.status-error .status-title {
  @apply text-red-400;
}

.status-warning .status-dot {
  @apply bg-orange-400;
}

.status-warning .status-title {
  @apply text-orange-400;
}

.status-info .status-dot {
  @apply bg-blue-300;
}

.status-info .status-title {
  @apply text-blue-300;
}
</style>
