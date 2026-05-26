<template>
  <div class="toast-host" aria-live="polite" aria-atomic="false">
    <TransitionGroup name="toast">
      <div
        v-for="toast in uiStore.toasts"
        :key="toast.id"
        class="toast-item"
        :class="typeClass(toast.type)"
      >
        <component :is="typeIcon(toast.type)" class="toast-icon" :size="18" />
        <div class="min-w-0 flex-1">
          <div v-if="toast.title" class="toast-title">{{ toast.title }}</div>
          <div v-if="toast.message" class="toast-message">{{ toast.message }}</div>
        </div>
        <button class="toast-close" aria-label="Dismiss notification" @click="uiStore.dismissToast(toast.id)">
          <X :size="14" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup>
import { CircleAlert, CircleCheck, Info, X } from 'lucide-vue-next';
import { useUiStore } from '../../store/uiStore';

const uiStore = useUiStore();

function typeIcon(type) {
  if (type === 'success') return CircleCheck;
  if (type === 'error' || type === 'warning') return CircleAlert;
  return Info;
}

function typeClass(type) {
  return {
    success: 'toast-success',
    error: 'toast-error',
    warning: 'toast-warning',
    info: 'toast-info',
  }[type] || 'toast-info';
}
</script>

<style scoped>
.toast-host {
  @apply fixed top-20 left-3 right-3 z-[300] flex flex-col gap-2 pointer-events-none sm:left-auto sm:w-[360px];
}

.toast-item {
  @apply pointer-events-auto flex items-start gap-3 rounded-lg border bg-glass-bg px-4 py-3 text-white shadow-glass backdrop-blur-glass;
}

.toast-icon {
  @apply mt-0.5 shrink-0;
}

.toast-title {
  @apply text-xs font-normal uppercase leading-tight;
}

.toast-message {
  @apply mt-1 text-[11px] text-dark-300 leading-snug;
}

.toast-close {
  @apply -mr-1 rounded-md p-1 text-dark-400 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.toast-success {
  @apply border-primary-500/30;
}

.toast-success .toast-icon,
.toast-success .toast-title {
  @apply text-primary-500;
}

.toast-error {
  @apply border-red-500/30;
}

.toast-error .toast-icon,
.toast-error .toast-title {
  @apply text-red-400;
}

.toast-warning {
  @apply border-orange-500/30;
}

.toast-warning .toast-icon,
.toast-warning .toast-title {
  @apply text-orange-400;
}

.toast-info {
  @apply border-blue-500/25;
}

.toast-info .toast-icon,
.toast-info .toast-title {
  @apply text-blue-300;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
</style>
