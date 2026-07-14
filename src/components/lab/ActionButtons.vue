<template>
  <div class="action-buttons" :class="{ 'draft-actions': hasDraft }">
    <template v-if="hasDraft">
      <button
        class="action-button fc-control action-top-left action-preview"
        type="button"
        :title="stateTitle('compare', 'Preview parent')"
        aria-label="Preview parent"
        :disabled="!state('compare').enabled"
        @pointerdown="$emit('compare-start')"
        @pointerup="$emit('compare-end')"
        @pointerleave="$emit('compare-end')"
        @pointercancel="$emit('compare-end')"
        @blur="$emit('compare-end')"
      >
        <Eye :size="17" aria-hidden="true" />
        <span class="action-label">Parent</span>
      </button>
      <button
        class="action-button fc-control fc-control-danger action-top-right action-discard"
        type="button"
        :title="stateTitle('discard', 'Discard draft')"
        aria-label="Discard draft"
        :disabled="!state('discard').enabled"
        @click="$emit('discard')"
      >
        <X :size="17" aria-hidden="true" />
        <span class="action-label">Discard</span>
      </button>
      <button v-if="!panelOpen" class="action-button fc-control action-settings" type="button" :title="stateTitle('settings', 'Mode settings')" aria-label="Mode settings" :disabled="!state('settings').enabled" @click="$emit('settings')">
        <SlidersHorizontal :size="16" aria-hidden="true" />
        <span class="action-label">Settings</span>
      </button>
      <button
        class="action-button fc-control fc-control-accent action-bottom-left action-mutate"
        type="button"
        :title="stateTitle('draftAgain', draftAgainLabel)"
        :aria-label="draftAgainLabel"
        :disabled="!state('draftAgain').enabled"
        @click="$emit('draft-again')"
      >
        <Dices v-if="draftMode === 'new-lineage'" :size="17" aria-hidden="true" />
        <FlaskConical v-else-if="draftMode === 'chemical-context'" :size="17" aria-hidden="true" />
        <Sparkles v-else :size="17" aria-hidden="true" />
        <span v-if="draftMode === 'mutation'" class="action-count">{{ seedsRemaining }}</span>
        <span class="action-label">{{ draftAgainShortLabel }}</span>
      </button>
      <button
        class="action-button fc-control fc-control-primary action-bottom-left-secondary action-keep"
        type="button"
        :title="stateTitle('keep', keepLabel)"
        :aria-label="keepLabel"
        :disabled="!state('keep').enabled"
        @click="$emit('keep')"
      >
        <Check :size="17" aria-hidden="true" />
        <span class="action-label">Keep</span>
      </button>
      <button
        class="action-button fc-control action-bottom-right-secondary action-regrow"
        type="button"
        :title="stateTitle('regrow', 'Regrow current flower')"
        aria-label="Regrow current flower"
        :disabled="!state('regrow').enabled"
        @click="$emit('regrow')"
      >
        <RefreshCw :size="17" aria-hidden="true" />
        <span class="action-label">Regrow</span>
      </button>
      <button
        v-if="hasDraft || !growthEmpty || busy"
        class="action-button fc-control fc-control-primary action-bottom-right action-grow-ten"
        type="button"
        :title="stateTitle('grow', 'Grow 10 steps')"
        aria-label="Grow 10 steps"
        :disabled="!state('grow').enabled"
        :style="growStyle"
        @click="$emit('grow', 10)"
      >
        <ChevronsUp :size="17" aria-hidden="true" />
        <span class="action-label">Grow 10</span>
      </button>
      <button v-else class="action-button fc-control fc-control-commerce-primary action-bottom-right action-refill" type="button" :title="stateTitle('refill', `Refill growth for ${refillCost} coins`)" :disabled="!state('refill').enabled" @click="$emit('refill')">
        <Coins :size="17" /><span class="action-label">Refill</span><span class="action-value">{{ refillCost }}</span>
      </button>
    </template>
    <template v-else>
      <button
        class="action-button fc-control fc-control-accent action-bottom-left action-mutate"
        type="button"
        :title="stateTitle('mutate', 'Mutate')"
        aria-label="Mutate"
        :disabled="!state('mutate').enabled"
        @click="$emit('mutate')"
      >
        <Sparkles :size="17" aria-hidden="true" />
        <span class="action-count">{{ seedsRemaining }}</span>
        <span class="action-label">Mutate</span>
      </button>
      <span class="action-slot action-bottom-left-secondary" aria-hidden="true"></span>
      <button
        class="action-button fc-control action-bottom-right-secondary action-regrow"
        type="button"
        :title="stateTitle('regrow', 'Regrow current flower')"
        aria-label="Regrow current flower"
        :disabled="!state('regrow').enabled"
        @click="$emit('regrow')"
      >
        <RefreshCw :size="17" aria-hidden="true" />
        <span class="action-label">Regrow</span>
      </button>
      <button
        v-if="!growthEmpty || busy"
        class="action-button fc-control fc-control-primary action-bottom-right action-grow-ten"
        type="button"
        :title="stateTitle('grow', 'Grow 10 steps')"
        aria-label="Grow 10 steps"
        :disabled="!state('grow').enabled"
        :style="growStyle"
        @click="$emit('grow', 10)"
      >
        <ChevronsUp :size="17" aria-hidden="true" />
        <span class="action-label">Grow 10</span>
      </button>
      <button v-else class="action-button fc-control fc-control-commerce-primary action-bottom-right action-refill" type="button" :title="stateTitle('refill', `Refill growth for ${refillCost} coins`)" :disabled="!state('refill').enabled" @click="$emit('refill')">
        <Coins :size="17" /><span class="action-label">Refill</span><span class="action-value">{{ refillCost }}</span>
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Check, ChevronsUp, Coins, Dices, Eye, FlaskConical, RefreshCw, SlidersHorizontal, Sparkles, X } from 'lucide-vue-next';

const props = withDefaults(defineProps<{
  hasDraft?: boolean
  draftMode?: 'normal' | 'mutation' | 'new-lineage' | 'chemical-context'
  busy?: boolean
  growthEmpty?: boolean
  growthProgress?: number
  seedsRemaining?: number
  refillCost?: number
  panelOpen?: boolean
  states?: Record<string, { enabled: boolean, reason?: string }>
}>(), {
  hasDraft: false,
  draftMode: 'normal',
  busy: false,
  growthEmpty: false,
  growthProgress: 1,
  seedsRemaining: 0,
  refillCost: 0,
  panelOpen: false,
  states: () => ({}),
});

const state = (name: string) => props.states[name] || { enabled: false, reason: 'Action state is unavailable.' };
const stateTitle = (name: string, fallback: string) => state(name).enabled || !state(name).reason ? fallback : state(name).reason;

const growStyle = computed(() => ({ '--growth-progress': `${Math.round(Math.max(0, Math.min(1, props.growthProgress)) * 100)}%` }));
const draftAgainLabel = computed(() => props.draftMode === 'new-lineage'
  ? 'Generate another lineage'
  : props.draftMode === 'chemical-context' ? 'Randomize chemical context' : 'Mutate again');
const draftAgainShortLabel = computed(() => props.draftMode === 'new-lineage' ? 'Randomize' : props.draftMode === 'chemical-context' ? 'Randomize' : 'Mutate');
const keepLabel = computed(() => props.draftMode === 'new-lineage'
  ? 'Create lineage'
  : props.draftMode === 'chemical-context' ? 'Link chemical context' : 'Keep generation');

defineEmits(['mutate', 'draft-again', 'grow', 'refill', 'regrow', 'keep', 'discard', 'compare-start', 'compare-end', 'settings']);
</script>

<style scoped>
.action-buttons {
  @apply pointer-events-none absolute inset-0 z-[70];
  --lab-action-size: 3.1rem;
  --lab-action-gutter: 0.375rem;
  --lab-action-slot: calc((100vw - (var(--lab-action-gutter) * 2)) / 4);
  --lab-action-width: calc(var(--lab-action-slot) - 0.25rem);
}

.action-button {
  @apply relative justify-center;
  width: var(--lab-action-width);
  height: var(--lab-action-size);
}
.action-button svg { @apply shrink-0; }
.action-slot {
  @apply absolute pointer-events-none;
  width: var(--lab-action-width);
  height: var(--lab-action-size);
}
.action-label { @apply min-w-0 truncate font-mono text-[9px] uppercase leading-none; }
.action-value { @apply ml-auto shrink-0 font-mono text-[9px] leading-none; }

.action-top-left {
  @apply absolute;
  top: 5rem;
  left: calc(1rem + env(safe-area-inset-left));
}

.action-top-right {
  @apply absolute;
  top: 5rem;
  right: calc(1rem + env(safe-area-inset-right));
}

.action-bottom-left,
.action-bottom-left-secondary,
.action-bottom-right-secondary,
.action-bottom-right {
  @apply absolute;
  bottom: var(--lab-bottom-action-inset, calc(1rem + env(safe-area-inset-bottom)));
}

.action-bottom-left {
  left: var(--lab-action-gutter);
}

.action-bottom-left-secondary {
  left: calc(var(--lab-action-gutter) + var(--lab-action-slot));
}

.action-bottom-right {
  left: calc(var(--lab-action-gutter) + var(--lab-action-slot) + var(--lab-action-slot) + var(--lab-action-slot));
}

.action-bottom-right-secondary {
  left: calc(var(--lab-action-gutter) + var(--lab-action-slot) + var(--lab-action-slot));
}

.action-settings { @apply absolute; bottom: var(--lab-settings-bottom, calc(5.75rem + env(safe-area-inset-bottom))); left: var(--lab-action-gutter); width: var(--lab-action-width); height: var(--lab-settings-size, 3.1rem); }
.draft-actions .action-top-left,
.draft-actions .action-top-right {
  top: var(--lab-mode-control-top, calc(13.75rem + env(safe-area-inset-top)));
}

.action-count { @apply absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-md bg-dark-950 px-1 font-mono text-[7px] text-white shadow-sm; }

.action-grow-ten {
  @apply pb-2.5;
}
.action-grow-ten::before {
  content: '';
  position: absolute;
  left: 0.45rem;
  right: 0.45rem;
  bottom: 0.35rem;
  height: 2px;
  border-radius: 999px;
  background: linear-gradient(to right, currentColor var(--growth-progress), rgb(255 255 255 / .12) 0);
  pointer-events: none;
}

@media (min-width: 640px) {
  .action-buttons {
    --lab-action-size: 3.55rem;
  }
}

@media (max-width: 420px) {
  .action-buttons {
    --lab-action-size: 3.3rem;
  }
  .action-button { @apply gap-1 px-1.5; }
  .action-label { @apply text-[9px]; }

  .action-top-left,
  .action-top-right {
    top: 4.75rem;
  }

  .draft-actions .action-top-left,
  .draft-actions .action-top-right {
    top: var(--lab-mode-control-top, calc(13.5rem + env(safe-area-inset-top)));
  }
  .action-settings { bottom: var(--lab-settings-bottom, calc(5.25rem + env(safe-area-inset-bottom))); }
}
</style>
