<template>
  <div
    :class="uiStore.activeScreen === 'garden' ? 'bottom-[184px]' : 'bottom-16'"
    role="status"
    class="pointer-events-none fixed left-3 z-50 flex flex-col gap-2 max-w-xs"
  >
    <div
      v-for="toast in uiStore.toasts.slice(0, 1)"
      :key="toast.id"
      class="pointer-events-auto ed-card px-3 py-2 text-xs transition-all cursor-pointer"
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
