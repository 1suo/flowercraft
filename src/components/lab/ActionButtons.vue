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
      <div class="action-bottom-row">
        <button
          class="action-button action-mutate"
          type="button"
          title="Mutate again"
          aria-label="Mutate again"
          @click="$emit('mutate')"
        >
          <Sparkles :size="24" aria-hidden="true" />
        </button>
        <div class="grow-action">
          <div class="grow-toggle" aria-label="Growth step count">
            <button
              type="button"
              :class="{ active: growSteps === 1 }"
              aria-label="Grow one step"
              @click="$emit('set-grow-steps', 1)"
            >
              1
            </button>
            <button
              type="button"
              :class="{ active: growSteps !== 1 }"
              aria-label="Grow ten steps"
              @click="$emit('set-grow-steps', 10)"
            >
              10x
            </button>
          </div>
          <button
            class="action-button action-grow"
            type="button"
            :title="`Grow ${growSteps === 1 ? 1 : 10} step${growSteps === 1 ? '' : 's'}`"
            :aria-label="`Grow ${growSteps === 1 ? 1 : 10} step${growSteps === 1 ? '' : 's'}`"
            @click="$emit('grow')"
          >
            <Sprout :size="24" aria-hidden="true" />
          </button>
        </div>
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
      <div class="action-bottom-row">
        <button
          class="action-button action-mutate"
          type="button"
          title="Mutate"
          aria-label="Mutate"
          @click="$emit('mutate')"
        >
          <Sparkles :size="24" aria-hidden="true" />
        </button>
        <div class="grow-action">
          <div class="grow-toggle" aria-label="Growth step count">
            <button
              type="button"
              :class="{ active: growSteps === 1 }"
              aria-label="Grow one step"
              @click="$emit('set-grow-steps', 1)"
            >
              1
            </button>
            <button
              type="button"
              :class="{ active: growSteps !== 1 }"
              aria-label="Grow ten steps"
              @click="$emit('set-grow-steps', 10)"
            >
              10x
            </button>
          </div>
          <button
            class="action-button action-grow"
            type="button"
            :title="`Grow ${growSteps === 1 ? 1 : 10} step${growSteps === 1 ? '' : 's'}`"
            :aria-label="`Grow ${growSteps === 1 ? 1 : 10} step${growSteps === 1 ? '' : 's'}`"
            @click="$emit('grow')"
          >
            <Sprout :size="24" aria-hidden="true" />
          </button>
        </div>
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
    </template>
  </div>
</template>

<script setup lang="ts">
import { Check, Dices, Dna, Eye, Sparkles, Sprout, Wallet, X } from 'lucide-vue-next';

withDefaults(defineProps<{
  hasDraft?: boolean
  minting?: boolean
  growSteps?: number
}>(), {
  hasDraft: false,
  minting: false,
  growSteps: 10,
});

defineEmits(['mutate', 'grow', 'set-grow-steps', 'keep', 'discard', 'compare-start', 'compare-end', 'mint', 'random', 'view-genotype']);
</script>

<style scoped>
.action-buttons {
  @apply pointer-events-none absolute inset-0 z-[70];
}

.action-button {
  @apply pointer-events-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-black/35 text-white/80 backdrop-blur-glass shadow-glass transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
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

.action-bottom-row {
  @apply pointer-events-auto absolute left-1/2 flex -translate-x-1/2 items-end gap-2 rounded-3xl border border-white/10 bg-black/20 p-1.5 backdrop-blur-glass shadow-glass;
  bottom: calc(4.35rem + env(safe-area-inset-bottom));
}

.grow-action {
  @apply flex flex-col items-center gap-1;
}

.grow-toggle {
  @apply flex h-6 overflow-hidden rounded-full border border-white/10 bg-black/45 p-0.5 text-[8px] uppercase text-gray-400;
}

.grow-toggle button {
  @apply min-w-7 rounded-full px-1.5 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-400;
}

.grow-toggle button.active {
  @apply bg-white/15 text-white;
}

.action-preview {
  @apply text-blue-200 hover:border-blue-300/50 hover:bg-blue-400/20 hover:text-blue-100;
}

.action-discard {
  @apply text-red-200 hover:border-red-300/50 hover:bg-red-400/20 hover:text-red-100;
}

.action-mutate {
  @apply text-primary-200 hover:border-primary-300/50 hover:bg-primary-400/20 hover:text-primary-100;
}

.action-grow {
  @apply text-emerald-200 hover:border-emerald-300/50 hover:bg-emerald-400/20 hover:text-emerald-100;
}

.action-keep {
  @apply text-emerald-200 hover:border-emerald-300/50 hover:bg-emerald-400/20 hover:text-emerald-100;
}

.action-mint {
  @apply text-amber-200 hover:border-amber-300/50 hover:bg-amber-400/20 hover:text-amber-100;
}

.action-dna {
  @apply text-purple-200 hover:border-purple-300/50 hover:bg-purple-400/20 hover:text-purple-100;
}

.action-random {
  @apply text-sky-200 hover:border-sky-300/50 hover:bg-sky-400/20 hover:text-sky-100;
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

  .action-bottom-row {
    bottom: calc(4.6rem + env(safe-area-inset-bottom));
  }
}
</style>
