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
        class="action-button action-bottom-right action-keep"
        type="button"
        title="Keep draft"
        aria-label="Keep draft"
        @click="$emit('keep')"
      >
        <Check :size="24" aria-hidden="true" />
      </button>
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
        class="action-button action-top-right action-dna"
        type="button"
        title="View DNA"
        aria-label="View DNA"
        @click="$emit('view-genotype')"
      >
        <Dna :size="24" aria-hidden="true" />
      </button>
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
        class="action-button action-bottom-right action-random"
        type="button"
        title="Random lineage"
        aria-label="Random lineage"
        @click="$emit('random')"
      >
        <Shuffle :size="24" aria-hidden="true" />
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { Check, Dna, Eye, Shuffle, Sparkles, Wallet, X } from 'lucide-vue-next';

withDefaults(defineProps<{
  hasDraft?: boolean
  minting?: boolean
}>(), {
  hasDraft: false,
  minting: false
});

defineEmits(['mutate', 'keep', 'discard', 'compare-start', 'compare-end', 'mint', 'random', 'view-genotype']);
</script>

<style scoped>
.action-buttons {
  @apply pointer-events-none absolute inset-0 z-[70];
}

.action-button {
  @apply pointer-events-auto absolute flex h-14 w-14 items-center justify-center rounded-2xl border backdrop-blur-glass shadow-glass transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.action-top-left {
  top: calc(4.85rem + env(safe-area-inset-top));
  left: calc(0.75rem + env(safe-area-inset-left));
}

.action-top-right {
  top: calc(4.85rem + env(safe-area-inset-top));
  right: calc(0.75rem + env(safe-area-inset-right));
}

.action-bottom-left {
  bottom: calc(4.85rem + env(safe-area-inset-bottom));
  left: calc(0.75rem + env(safe-area-inset-left));
}

.action-bottom-right {
  bottom: calc(4.85rem + env(safe-area-inset-bottom));
  right: calc(0.75rem + env(safe-area-inset-right));
}

.action-preview {
  @apply border-blue-400/30 bg-blue-500/15 text-blue-200 hover:bg-blue-400 hover:text-dark-950;
}

.action-discard {
  @apply border-red-400/30 bg-red-500/15 text-red-200 hover:bg-red-400 hover:text-dark-950;
}

.action-mutate {
  @apply border-primary-400/35 bg-primary-500/15 text-primary-200 hover:bg-primary-400 hover:text-dark-950;
}

.action-keep {
  @apply border-emerald-400/30 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-400 hover:text-dark-950;
}

.action-mint {
  @apply border-amber-400/30 bg-amber-500/15 text-amber-200 hover:bg-amber-400 hover:text-dark-950;
}

.action-dna {
  @apply border-purple-400/30 bg-purple-500/15 text-purple-200 hover:bg-purple-400 hover:text-dark-950;
}

.action-random {
  @apply border-sky-400/30 bg-sky-500/15 text-sky-200 hover:bg-sky-400 hover:text-dark-950;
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
  .action-top-right {
    top: calc(4.6rem + env(safe-area-inset-top));
  }

  .action-bottom-left,
  .action-bottom-right {
    bottom: calc(4.6rem + env(safe-area-inset-bottom));
  }
}
</style>
