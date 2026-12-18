<template>
  <div class="pointer-events-none fixed bottom-3 left-3 z-40 flex flex-col gap-1.5 max-w-xs">
    <div
      v-for="toast in uiStore.toasts"
      :key="toast.id"
      class="pointer-events-auto hg-tablet px-3 py-2 text-[10px] transition-all"
      :class="borderClass(toast.type)"
      @click="uiStore.dismissToast(toast.id)"
    >
      <div class="font-bold uppercase tracking-wider text-white">{{ toast.title }}</div>
      <div v-if="toast.message" class="mt-0.5 text-[9px] text-slate-300 leading-snug">
        {{ toast.message }}
      </div>
    </div>
  </div>
</template>

<script setup>
import { useUiStore } from '../../store/uiStore.js';

const uiStore = useUiStore();

function borderClass(type) {
  if (type === 'error') return '!border-red-400/60';
  if (type === 'success') return '!border-emerald-400/60';
  return '!border-cyan-400/45';
}
</script>
