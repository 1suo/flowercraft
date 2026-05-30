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
        class="action-button action-top-center action-panel"
        :class="{ 'action-panel-active': panelOpen }"
        type="button"
        :title="panelOpen ? 'Close settings' : 'Open settings'"
        :aria-label="panelOpen ? 'Close settings' : 'Open settings'"
        :aria-pressed="panelOpen"
        @click="$emit('toggle-panel')"
      >
        <SlidersHorizontal :size="24" aria-hidden="true" />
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
      <div class="action-bottom-groups">
        <div class="action-group">
          <button
            class="action-button action-mutate"
            type="button"
            title="Mutate again"
            aria-label="Mutate again"
            @click="$emit('mutate')"
          >
            <Sparkles :size="24" aria-hidden="true" />
          </button>
          <button
            class="action-button action-keep"
            type="button"
            title="Keep draft"
            aria-label="Keep draft"
            @click="$emit('keep')"
          >
            <Check :size="24" aria-hidden="true" />
          </button>
        </div>
        <div class="action-group">
          <button
            class="action-button action-grow"
            type="button"
            title="Grow one step"
            aria-label="Grow one step"
            @click="$emit('grow', 1)"
          >
            <Sprout :size="24" aria-hidden="true" />
          </button>
          <button
            class="action-button action-grow"
            type="button"
            title="Grow 10 steps"
            aria-label="Grow 10 steps"
            @click="$emit('grow', 10)"
          >
            <ChevronsUp :size="24" aria-hidden="true" />
          </button>
        </div>
      </div>
    </template>
    <template v-else>
      <button
        class="action-button action-top-left action-mint"
        type="button"
        title="Mint DNA"
        aria-label="Mint DNA"
        :disabled="minting"
        @click="$emit('mint')"
      >
        <span v-if="minting" class="action-spinner" aria-hidden="true" />
        <Wallet v-else :size="24" aria-hidden="true" />
      </button>
      <button
        class="action-button action-top-center action-panel"
        :class="{ 'action-panel-active': panelOpen }"
        type="button"
        :title="panelOpen ? 'Close settings' : 'Open settings'"
        :aria-label="panelOpen ? 'Close settings' : 'Open settings'"
        :aria-pressed="panelOpen"
        @click="$emit('toggle-panel')"
      >
        <SlidersHorizontal :size="24" aria-hidden="true" />
      </button>
      <div class="action-bottom-groups">
        <div class="action-group">
          <button
            class="action-button action-mutate"
            type="button"
            title="Mutate"
            aria-label="Mutate"
            @click="$emit('mutate')"
          >
            <Sparkles :size="24" aria-hidden="true" />
          </button>
          <button
            class="action-button action-random"
            type="button"
            title="Random lineage"
            aria-label="Random lineage"
            @click="$emit('random')"
          >
            <Dices :size="24" aria-hidden="true" />
          </button>
        </div>
        <div class="action-group">
          <button
            class="action-button action-grow"
            type="button"
            title="Grow one step"
            aria-label="Grow one step"
            @click="$emit('grow', 1)"
          >
            <Sprout :size="24" aria-hidden="true" />
          </button>
          <button
            class="action-button action-grow"
            type="button"
            title="Grow 10 steps"
            aria-label="Grow 10 steps"
            @click="$emit('grow', 10)"
          >
            <ChevronsUp :size="24" aria-hidden="true" />
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { Check, ChevronsUp, Dices, Eye, SlidersHorizontal, Sparkles, Sprout, Wallet, X } from 'lucide-vue-next';

withDefaults(defineProps<{
  hasDraft?: boolean
  minting?: boolean
  panelOpen?: boolean
}>(), {
  hasDraft: false,
  minting: false,
  panelOpen: false,
});

defineEmits(['mutate', 'grow', 'toggle-panel', 'keep', 'discard', 'compare-start', 'compare-end', 'mint', 'random']);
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

.action-top-center {
  @apply absolute left-1/2 -translate-x-1/2;
  top: calc(4.85rem + env(safe-area-inset-top));
}

.action-bottom-groups {
  @apply pointer-events-none absolute flex items-end justify-between;
  left: calc(0.75rem + env(safe-area-inset-left));
  right: calc(0.75rem + env(safe-area-inset-right));
  bottom: calc(0.75rem + env(safe-area-inset-bottom));
}

.action-group {
  @apply pointer-events-auto flex items-center gap-2 rounded-3xl border border-white/10 bg-black/20 p-1.5 backdrop-blur-glass shadow-glass;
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

.action-grow {
  @apply border-transparent bg-primary-500 text-dark-950 shadow-glow-green hover:brightness-110;
}

.action-keep {
  @apply border-transparent bg-primary-500 text-dark-950 shadow-glow-green hover:brightness-110;
}

.action-mint {
  @apply border-transparent bg-purple-500 text-white shadow-glow-purple hover:brightness-110;
}

.action-panel {
  @apply border-glass-border bg-glass-bg text-white hover:bg-white/10;
}

.action-panel-active {
  @apply border-primary-500/60 bg-primary-500/20 text-primary-200;
}

.action-random {
  @apply border-red-500/30 bg-red-500/15 text-red-300 hover:bg-red-500/25;
}

.action-spinner {
  @apply h-6 w-6 rounded-full border-2 border-current border-t-transparent animate-spin;
}

@media (min-width: 640px) {
  .action-button {
    @apply h-16 w-16 rounded-3xl;
  }
}

@media (max-width: 420px) {
  .action-button {
    @apply h-12 w-12 rounded-2xl;
  }

  .action-top-left,
  .action-top-right,
  .action-top-center {
    top: calc(4.6rem + env(safe-area-inset-top));
  }

  .action-bottom-groups {
    bottom: calc(0.75rem + env(safe-area-inset-bottom));
  }
}
</style>
