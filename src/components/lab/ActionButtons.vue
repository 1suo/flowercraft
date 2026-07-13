<template>
  <div class="action-buttons" :class="{ 'draft-actions': hasDraft }">
    <template v-if="hasDraft">
      <button
        class="action-button action-top-left action-preview"
        type="button"
        title="Preview parent"
        aria-label="Preview parent"
        :disabled="busy"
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
        :disabled="busy"
        @click="$emit('discard')"
      >
        <X :size="24" aria-hidden="true" />
      </button>
      <button
        class="action-button action-bottom-left action-mutate"
        type="button"
        :title="draftAgainLabel"
        :aria-label="draftAgainLabel"
        :disabled="busy"
        @click="$emit('draft-again')"
      >
        <Dices v-if="draftMode === 'new-lineage'" :size="24" aria-hidden="true" />
        <FlaskConical v-else-if="draftMode === 'chemical-context'" :size="24" aria-hidden="true" />
        <Sparkles v-else :size="24" aria-hidden="true" />
        <span v-if="draftMode === 'mutation'" class="action-count">{{ seedsRemaining }}</span>
      </button>
      <button
        class="action-button action-bottom-left-secondary action-keep"
        type="button"
        :title="keepLabel"
        :aria-label="keepLabel"
        :disabled="busy"
        @click="$emit('keep')"
      >
        <Check :size="24" aria-hidden="true" />
      </button>
      <button
        class="action-button action-bottom-right-secondary action-regrow"
        type="button"
        title="Regrow current flower"
        aria-label="Regrow current flower"
        :disabled="busy"
        @click="$emit('regrow')"
      >
        <RefreshCw :size="24" aria-hidden="true" />
      </button>
      <button
        v-if="hasDraft || !growthEmpty || busy"
        class="action-button action-bottom-right action-grow-ten"
        type="button"
        title="Grow 10 steps"
        aria-label="Grow 10 steps"
        :disabled="busy"
        :style="growStyle"
        @click="$emit('grow', 10)"
      >
        <ChevronsUp :size="24" aria-hidden="true" />
      </button>
      <button v-else class="action-button action-bottom-right action-refill" type="button" :title="`Refill growth for ${refillCost} coins`" :disabled="busy" @click="$emit('refill')">
        <Coins :size="22" /><span>{{ refillCost }}</span>
      </button>
    </template>
    <template v-else>
      <button
        class="action-button action-bottom-left action-mutate"
        type="button"
        title="Mutate"
        aria-label="Mutate"
        :disabled="busy"
        @click="$emit('mutate')"
      >
        <Sparkles :size="24" aria-hidden="true" />
        <span class="action-count">{{ seedsRemaining }}</span>
      </button>
      <button
        class="action-button action-bottom-right-secondary action-regrow"
        type="button"
        title="Regrow current flower"
        aria-label="Regrow current flower"
        :disabled="busy"
        @click="$emit('regrow')"
      >
        <RefreshCw :size="24" aria-hidden="true" />
      </button>
      <button
        v-if="!growthEmpty || busy"
        class="action-button action-bottom-right action-grow-ten"
        type="button"
        title="Grow 10 steps"
        aria-label="Grow 10 steps"
        :disabled="busy"
        :style="growStyle"
        @click="$emit('grow', 10)"
      >
        <ChevronsUp :size="24" aria-hidden="true" />
      </button>
      <button v-else class="action-button action-bottom-right action-refill" type="button" :title="`Refill growth for ${refillCost} coins`" :disabled="busy" @click="$emit('refill')">
        <Coins :size="22" /><span>{{ refillCost }}</span>
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Check, ChevronsUp, Coins, Dices, Eye, FlaskConical, RefreshCw, Sparkles, X } from 'lucide-vue-next';

const props = withDefaults(defineProps<{
  hasDraft?: boolean
  draftMode?: 'normal' | 'mutation' | 'new-lineage' | 'chemical-context'
  busy?: boolean
  growthEmpty?: boolean
  growthProgress?: number
  seedsRemaining?: number
  refillCost?: number
}>(), {
  hasDraft: false,
  draftMode: 'normal',
  busy: false,
  growthEmpty: false,
  growthProgress: 1,
  seedsRemaining: 0,
  refillCost: 0,
});

const growStyle = computed(() => ({ '--growth-angle': `${Math.round(Math.max(0, Math.min(1, props.growthProgress)) * 360)}deg` }));
const draftAgainLabel = computed(() => props.draftMode === 'new-lineage'
  ? 'Generate another lineage'
  : props.draftMode === 'chemical-context' ? 'Generate another chemical context' : 'Mutate again');
const keepLabel = computed(() => props.draftMode === 'new-lineage'
  ? 'Create lineage'
  : props.draftMode === 'chemical-context' ? 'Link chemical context' : 'Keep generation');

defineEmits(['mutate', 'draft-again', 'grow', 'refill', 'regrow', 'keep', 'discard', 'compare-start', 'compare-end']);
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
  top: calc(5rem + env(safe-area-inset-top));
  left: calc(1rem + env(safe-area-inset-left));
}

.action-top-right {
  @apply absolute;
  top: calc(5rem + env(safe-area-inset-top));
  right: calc(1rem + env(safe-area-inset-right));
}

.action-bottom-left,
.action-bottom-left-secondary,
.action-bottom-right-secondary,
.action-bottom-right {
  @apply absolute;
  bottom: calc(1rem + env(safe-area-inset-bottom));
}

.action-bottom-left {
  left: calc(1rem + env(safe-area-inset-left));
}

.action-bottom-left-secondary {
  left: calc(5rem + env(safe-area-inset-left));
}

.action-bottom-right {
  right: calc(1rem + env(safe-area-inset-right));
}

.action-bottom-right-secondary {
  right: calc(5rem + env(safe-area-inset-right));
}

.action-preview {
  @apply border-glass-border bg-glass-bg text-white hover:bg-white/10;
}

.action-discard {
  @apply border-red-500/30 bg-red-500/15 text-red-300 hover:bg-red-500/25;
}

.action-mutate {
  @apply border-pink-300/20 bg-pink-500 text-white shadow-glow-pink hover:brightness-110;
}
.action-count { @apply absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border border-pink-200/30 bg-void px-1 font-mono text-[8px] text-pink-100 shadow-md; }

.action-keep {
  @apply border-transparent bg-primary-500 text-dark-950 shadow-glow-green hover:brightness-110;
}

.action-grow-ten {
  @apply border-yellow-300/20 bg-yellow-400/15 text-yellow-100 hover:bg-yellow-400/25;
  box-shadow: 0 0 20px rgba(250, 204, 21, 0.14);
}
.action-grow-ten::before {
  content: '';
  position: absolute;
  inset: -3px;
  border-radius: inherit;
  padding: 2px;
  background: conic-gradient(#f6c85f var(--growth-angle), rgba(255,255,255,.10) 0);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  pointer-events: none;
}

.action-refill { @apply flex-col border-orange-500/30 bg-orange-500 text-dark-950 shadow-glow-purple; }
.action-refill span { @apply font-mono text-[8px] leading-none; }

.action-regrow {
  @apply border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500 hover:text-dark-950;
}

@media (min-width: 640px) {
  .action-button {
    @apply h-16 w-16 rounded-3xl;
  }

  .action-bottom-left-secondary {
    left: calc(5.5rem + env(safe-area-inset-left));
  }

  .action-bottom-right-secondary {
    right: calc(5.5rem + env(safe-area-inset-right));
  }
}

@media (max-width: 420px) {
  .action-button {
    @apply h-12 w-12 rounded-2xl;
  }

  .action-top-left,
  .action-top-right {
    top: calc(4.75rem + env(safe-area-inset-top));
  }

  .action-bottom-left-secondary {
    left: calc(4.5rem + env(safe-area-inset-left));
  }

  .action-bottom-right-secondary {
    right: calc(4.5rem + env(safe-area-inset-right));
  }
}
</style>
