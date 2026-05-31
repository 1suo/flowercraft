<template>
  <div class="action-buttons" :class="{ 'draft-actions': hasDraft }">
    <template v-if="hasDraft">
      <button
        class="action-button action-top-left action-preview"
        type="button"
        title="Preview parent"
        aria-label="Preview parent"
        @pointerdown="$emit('compare-start')"
        @pointerup="$emit('compare-end')"
        @pointerleave="$emit('compare-end')"
        @pointercancel="$emit('compare-end')"
        @blur="$emit('compare-end')"
      >
        <Eye :size="24" aria-hidden="true" />
      </button>
      <button
        class="action-button action-top-right action-discard"
        type="button"
        title="Discard draft"
        aria-label="Discard draft"
        @click="$emit('discard')"
      >
        <X :size="24" aria-hidden="true" />
      </button>
      <button
        class="action-button action-bottom-left action-mutate"
        type="button"
        title="Mutate again"
        aria-label="Mutate again"
        @click="$emit('mutate')"
      >
        <Sparkles :size="24" aria-hidden="true" />
      </button>
      <button
        class="action-button action-bottom-left-secondary action-keep"
        type="button"
        title="Keep draft"
        aria-label="Keep draft"
        @click="$emit('keep')"
      >
        <Check :size="24" aria-hidden="true" />
      </button>
      <button
        class="action-button action-bottom-right action-grow-ten"
        type="button"
        title="Grow 10 steps"
        aria-label="Grow 10 steps"
        @click="$emit('grow', 10)"
      >
        <ChevronsUp :size="24" aria-hidden="true" />
      </button>
    </template>
    <template v-else>
      <button
        class="action-button action-bottom-left action-mutate"
        type="button"
        title="Mutate"
        aria-label="Mutate"
        @click="$emit('mutate')"
      >
        <Sparkles :size="24" aria-hidden="true" />
      </button>
      <button
        class="action-button action-bottom-right action-grow-ten"
        type="button"
        title="Grow 10 steps"
        aria-label="Grow 10 steps"
        @click="$emit('grow', 10)"
      >
        <ChevronsUp :size="24" aria-hidden="true" />
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { Check, ChevronsUp, Eye, Sparkles, X } from 'lucide-vue-next';

withDefaults(defineProps<{
  hasDraft?: boolean
}>(), {
  hasDraft: false,
});

defineEmits(['mutate', 'grow', 'keep', 'discard', 'compare-start', 'compare-end']);
</script>

<style scoped>
.action-buttons {
  @apply pointer-events-none absolute inset-0 z-[70];
}

.action-button {
  @apply pointer-events-auto flex h-14 w-14 items-center justify-center rounded-2xl border backdrop-blur-glass shadow-glass transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.action-top-left {
  @apply absolute;
  top: calc(4.85rem + env(safe-area-inset-top));
  left: calc(0.75rem + env(safe-area-inset-left));
}

.action-top-right {
  @apply absolute;
  top: calc(4.85rem + env(safe-area-inset-top));
  right: calc(0.75rem + env(safe-area-inset-right));
}

.action-bottom-left,
.action-bottom-left-secondary,
.action-bottom-right {
  @apply absolute;
  bottom: calc(0.75rem + env(safe-area-inset-bottom));
}

.action-bottom-left {
  left: calc(0.75rem + env(safe-area-inset-left));
}

.action-bottom-left-secondary {
  left: calc(4.75rem + env(safe-area-inset-left));
}

.action-bottom-right {
  right: calc(0.75rem + env(safe-area-inset-right));
}

.action-preview {
  @apply border-glass-border bg-glass-bg text-white hover:bg-white/10;
}

.action-discard {
  @apply border-red-500/30 bg-red-500/15 text-red-300 hover:bg-red-500/25;
}

.action-mutate {
  @apply border-transparent bg-pink-500 text-white shadow-glow-pink hover:brightness-110;
}

.action-keep {
  @apply border-transparent bg-primary-500 text-dark-950 shadow-glow-green hover:brightness-110;
}

.action-grow-ten {
  @apply border-yellow-300/70 bg-yellow-400 text-dark-950 hover:bg-yellow-300;
  box-shadow: 0 0 26px rgba(250, 204, 21, 0.36);
}

@media (min-width: 640px) {
  .action-button {
    @apply h-16 w-16 rounded-3xl;
  }

  .action-bottom-left-secondary {
    left: calc(5.25rem + env(safe-area-inset-left));
  }
}

@media (max-width: 420px) {
  .action-button {
    @apply h-12 w-12 rounded-2xl;
  }

  .action-top-left,
  .action-top-right {
    top: calc(4.6rem + env(safe-area-inset-top));
  }

  .action-bottom-left-secondary {
    left: calc(4.05rem + env(safe-area-inset-left));
  }
}
</style>
