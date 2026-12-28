<template>
  <div
    role="status"
    aria-live="polite"
    class="pointer-events-none fixed top-[52px] left-1/2 -translate-x-1/2 z-50 flex flex-col gap-1.5 w-[min(92vw,356px)]"
  >
    <TransitionGroup name="toast-slide">
      <div
        v-for="toast in uiStore.toasts.slice(0, 2)"
        :key="toast.id"
        class="pointer-events-auto ed-card relative overflow-hidden pl-3.5 pr-2.5 py-2 text-xs cursor-pointer shadow-lg flex items-start gap-2"
        :style="toast.priority === 'milestone' ? { borderColor: 'var(--ed-gold)' } : {}"
        @click="uiStore.dismissToast(toast.id)"
      >
        <span
          class="absolute left-0 top-0 bottom-0 w-1"
          :style="{ background: accentColor(toast) }"
          aria-hidden="true"
        />
        <span
          class="mt-0.5 text-[11px] font-bold leading-none shrink-0"
          :style="{ color: accentColor(toast) }"
          aria-hidden="true"
        >
          {{ badgeIcon(toast) }}
        </span>
        <div class="min-w-0 flex-1">
          <div class="font-bold leading-snug" :style="{ color: accentColor(toast) }">
            {{ toast.title }}
          </div>
          <div v-if="toast.message" class="mt-0.5 text-[11px] leading-snug" style="color: var(--ed-text-muted)">
            {{ toast.message }}
          </div>
        </div>
        <span
          class="text-xs leading-none opacity-45 hover:opacity-85 shrink-0 pl-1"
          aria-hidden="true"
        >
          ×
        </span>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup>
import { useUiStore } from '../../store/uiStore.js';

const uiStore = useUiStore();

function accentColor(toast) {
  if (toast.priority === 'milestone') return 'var(--ed-gold)';
  if (toast.type === 'error') return 'var(--ed-danger)';
  if (toast.type === 'warning') return 'var(--ed-terracotta)';
  if (toast.type === 'success') return 'var(--ed-emerald)';
  return 'var(--ed-water)';
}

function badgeIcon(toast) {
  if (toast.priority === 'milestone') return '✦';
  if (toast.type === 'error' || toast.type === 'warning') return '!';
  if (toast.type === 'success') return '✓';
  return '•';
}
</script>

<style scoped>
.toast-slide-enter-active,
.toast-slide-leave-active {
  transition: opacity 160ms ease, transform 160ms ease;
}

.toast-slide-enter-from,
.toast-slide-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
</style>
