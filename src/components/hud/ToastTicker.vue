<template>
  <div role="status" class="pointer-events-none fixed top-[54px] left-1/2 -translate-x-1/2 z-50 flex flex-col gap-1.5 w-[min(92vw,340px)]">
    <div
      v-for="toast in uiStore.toasts.slice(0, 1)"
      :key="toast.id"
      class="pointer-events-auto ed-card px-3 py-2 text-xs transition-all cursor-pointer shadow-lg"
      @click="uiStore.dismissToast(toast.id)"
    >
      <div
        class="font-extrabold"
        :style="{
          color: toast.type === 'error'
            ? '#c53629'
            : toast.type === 'success'
              ? 'var(--ed-emerald)'
              : 'var(--ed-lapis)',
        }"
      >
        {{ toast.title }}
      </div>
      <div v-if="toast.message" class="mt-0.5 text-[11px] leading-snug" style="color: var(--ed-text-muted)">
        {{ toast.message }}
      </div>
    </div>
  </div>
</template>

<script setup>
import { useUiStore } from '../../store/uiStore.js';

const uiStore = useUiStore();
</script>
