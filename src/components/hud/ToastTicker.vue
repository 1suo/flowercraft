<template>
  <div class="pointer-events-none fixed bottom-3 left-3 z-50 flex flex-col gap-2 max-w-sm">
    <div
      v-for="toast in uiStore.toasts"
      :key="toast.id"
      class="pointer-events-auto babylon-panel px-3.5 py-2.5 text-xs transition-all"
      :class="borderClass(toast.type)"
      @click="uiStore.dismissToast(toast.id)"
    >
      <div class="font-bold text-amber-200">{{ toast.title }}</div>
      <div v-if="toast.message" class="mt-0.5 text-[11px] text-[#d7c7aa] leading-snug">
        {{ toast.message }}
      </div>
    </div>
  </div>
</template>

<script setup>
import { useUiStore } from '../../store/uiStore.js';

const uiStore = useUiStore();

function borderClass(type) {
  if (type === 'error') return '!border-red-400/70';
  if (type === 'success') return '!border-emerald-400/65';
  return '!border-amber-400/55';
}
</script>
