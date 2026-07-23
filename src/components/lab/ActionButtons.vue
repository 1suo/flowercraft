<template>
  <div class="action-buttons" :class="{ 'draft-actions': hasDraft }">
    <template v-if="hasDraft">
      <button
        v-if="draftMode !== 'mutation'"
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
        <Eye :size="22" aria-hidden="true" />
      </button>
      <button
        class="action-button fc-control fc-control-danger action-top-right action-discard"
        type="button"
        :title="stateTitle('discard', 'Discard draft')"
        aria-label="Discard draft"
        :disabled="!state('discard').enabled"
        @click="$emit('discard')"
      >
        <X :size="22" aria-hidden="true" />
      </button>
      <button
        class="action-button fc-control fc-control-accent action-bottom-left action-mutate"
        type="button"
        :data-onboarding-target="draftMode === 'mutation' ? 'mutate-first' : undefined"
        :title="stateTitle('draftAgain', draftAgainLabel)"
        :aria-label="draftAgainLabel"
        :disabled="!state('draftAgain').enabled"
        @click="$emit('draft-again')"
      >
        <Dices v-if="draftMode === 'new-lineage'" :size="22" aria-hidden="true" />
        <FlaskConical v-else-if="draftMode === 'chemical-context'" :size="22" aria-hidden="true" />
        <Sparkles v-else :size="22" aria-hidden="true" />
        <span v-if="draftMode === 'mutation'" class="action-count">{{ seedsRemaining }}</span>
      </button>
      <button
        v-if="draftMode !== 'mutation'"
        class="action-button fc-control fc-control-primary action-bottom-left-secondary action-keep"
        type="button"
        :title="stateTitle('keep', keepLabel)"
        :aria-label="keepLabel"
        :disabled="!state('keep').enabled"
        @click="$emit('keep')"
      >
        <Check :size="22" aria-hidden="true" />
      </button>
      <button
        v-if="!panelOpen && showAdvancedControls"
        class="action-button fc-control action-bottom-center action-settings"
        type="button"
        :title="stateTitle('settings', 'Mode settings')"
        aria-label="Mode settings"
        :disabled="!state('settings').enabled"
        @click="$emit('settings')"
      >
        <SlidersHorizontal :size="21" aria-hidden="true" />
      </button>
      <button
        v-if="showAdvancedControls"
        class="action-button fc-control action-bottom-right-secondary action-regrow"
        type="button"
        :title="stateTitle('regrow', 'Regrow current flower')"
        aria-label="Regrow current flower"
        :disabled="!state('regrow').enabled"
        @click="$emit('regrow')"
      >
        <RefreshCw :size="22" aria-hidden="true" />
      </button>
      <button
        v-if="hasDraft || !growthEmpty || busy"
        class="action-button fc-control fc-control-growth action-bottom-right action-grow-ten"
        type="button"
        data-onboarding-target="grow-first"
        :title="stateTitle('grow', 'Grow 10 steps')"
        aria-label="Grow 10 steps"
        :disabled="!state('grow').enabled"
        :style="growStyle"
        @click="$emit('grow', 10)"
      >
        <ChevronsUp :size="22" aria-hidden="true" />
      </button>
      <button v-else class="action-button fc-control fc-control-commerce-primary action-bottom-right action-refill" type="button" :title="stateTitle('refill', `Refill growth for ${refillCost} coins`)" :aria-label="`Refill growth for ${refillCost} coins`" :disabled="!state('refill').enabled" @click="$emit('refill')">
        <span class="action-coin-icon" aria-hidden="true"><i/><i/><i/><i/></span><span class="action-value">{{ refillCost }}</span>
      </button>
    </template>
    <template v-else>
      <button
        class="action-button fc-control fc-control-accent action-bottom-left action-mutate"
        type="button"
        data-onboarding-target="mutate-first"
        :title="stateTitle('mutate', 'Mutate')"
        aria-label="Mutate"
        :disabled="!state('mutate').enabled"
        @click="$emit('mutate')"
      >
        <Sparkles :size="22" aria-hidden="true" />
        <span class="action-count">{{ seedsRemaining }}</span>
      </button>
      <button
        v-if="showAdvancedControls"
        class="action-button fc-control action-bottom-right-secondary action-regrow"
        type="button"
        :title="stateTitle('regrow', 'Regrow current flower')"
        aria-label="Regrow current flower"
        :disabled="!state('regrow').enabled"
        @click="$emit('regrow')"
      >
        <RefreshCw :size="22" aria-hidden="true" />
      </button>
      <button
        v-if="!growthEmpty || busy"
        class="action-button fc-control fc-control-growth action-bottom-right action-grow-ten"
        type="button"
        data-onboarding-target="grow-first"
        :title="stateTitle('grow', 'Grow 10 steps')"
        aria-label="Grow 10 steps"
        :disabled="!state('grow').enabled"
        :style="growStyle"
        @click="$emit('grow', 10)"
      >
        <ChevronsUp :size="22" aria-hidden="true" />
      </button>
      <button v-else class="action-button fc-control fc-control-commerce-primary action-bottom-right action-refill" type="button" :title="stateTitle('refill', `Refill growth for ${refillCost} coins`)" :aria-label="`Refill growth for ${refillCost} coins`" :disabled="!state('refill').enabled" @click="$emit('refill')">
        <span class="action-coin-icon" aria-hidden="true"><i/><i/><i/><i/></span><span class="action-value">{{ refillCost }}</span>
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Check, ChevronsUp, Dices, Eye, FlaskConical, RefreshCw, SlidersHorizontal, Sparkles, X } from 'lucide-vue-next';

const props = withDefaults(defineProps<{
  hasDraft?: boolean
  draftMode?: 'normal' | 'mutation' | 'new-lineage' | 'chemical-context'
  busy?: boolean
  growthEmpty?: boolean
  growthProgress?: number
  seedsRemaining?: number
  refillCost?: number
  panelOpen?: boolean
  showAdvancedControls?: boolean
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
  showAdvancedControls: true,
  states: () => ({}),
});

const state = (name: string) => props.states[name] || { enabled: false, reason: 'Action state is unavailable.' };
const stateTitle = (name: string, fallback: string) => state(name).enabled || !state(name).reason ? fallback : state(name).reason;

const growStyle = computed(() => ({ '--growth-angle': `${Math.round(Math.max(0, Math.min(1, props.growthProgress)) * 360)}deg` }));
const draftAgainLabel = computed(() => props.draftMode === 'new-lineage'
  ? 'Generate another lineage'
  : props.draftMode === 'chemical-context' ? 'Randomize chemical context' : 'Mutate again');
const keepLabel = computed(() => props.draftMode === 'new-lineage'
  ? 'Create lineage'
  : props.draftMode === 'chemical-context' ? 'Link chemical context' : 'Keep generation');

defineEmits(['mutate', 'draft-again', 'grow', 'refill', 'regrow', 'keep', 'discard', 'compare-start', 'compare-end', 'settings']);
</script>

<style scoped>
.action-buttons {
  @apply pointer-events-none absolute inset-0 z-[70];
  --lab-action-size: var(--lab-bottom-action-size, 3.5rem);
  --lab-action-gap: var(--lab-bottom-action-gap, 0.75rem);
  --lab-action-edge: var(--lab-bottom-action-edge, 1rem);
}

.action-button {
  @apply pointer-events-auto absolute justify-center rounded-2xl p-0 shadow-surface active:translate-y-px;
  width: var(--lab-action-size);
  height: var(--lab-action-size);
}
.action-button svg { @apply h-6 w-6 shrink-0; }
.action-value { @apply absolute bottom-1 font-mono text-[7px] leading-none; }

.action-top-left {
  top: 5rem;
  left: calc(var(--lab-action-edge) + env(safe-area-inset-left));
}

.action-top-right {
  top: 5rem;
  right: calc(var(--lab-action-edge) + env(safe-area-inset-right));
}
.draft-actions .action-top-left,
.draft-actions .action-top-right {
  top: var(--lab-mode-control-top, calc(13.75rem + env(safe-area-inset-top)));
}

.action-bottom-left,
.action-bottom-left-secondary,
.action-bottom-center,
.action-bottom-right-secondary,
.action-bottom-right { bottom: var(--lab-bottom-action-inset, 1rem); }
.action-bottom-left { left: calc(var(--lab-action-edge) + env(safe-area-inset-left)); }
.action-bottom-left-secondary { left: calc(var(--lab-action-edge) + var(--lab-action-size) + var(--lab-action-gap) + env(safe-area-inset-left)); }
.action-bottom-center { left: calc(50% - (var(--lab-action-size) / 2)); }
.action-bottom-right { right: calc(var(--lab-action-edge) + env(safe-area-inset-right)); }
.action-bottom-right-secondary { right: calc(var(--lab-action-edge) + var(--lab-action-size) + var(--lab-action-gap) + env(safe-area-inset-right)); }

.action-count { @apply absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-md bg-dark-950 px-1 font-mono text-[7px] text-white shadow-sm; }

.action-grow-ten::before {
  content: '';
  position: absolute;
  inset: -3px;
  border-radius: inherit;
  padding: 2px;
  background: conic-gradient(var(--fc-growth-ring) var(--growth-angle), var(--fc-growth-track) 0);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  pointer-events: none;
}
.action-refill { @apply flex-col gap-0 pb-2; }
.action-coin-icon { @apply grid h-5 w-5 grid-cols-2 gap-0.5; }
.action-coin-icon i { @apply block rounded-full bg-dark-950/80; }

@media (max-width: 420px) {
  .action-top-left,
  .action-top-right {
    top: 4.75rem;
  }

  .draft-actions .action-top-left,
  .draft-actions .action-top-right {
    top: var(--lab-mode-control-top, calc(13.5rem + env(safe-area-inset-top)));
  }
}
</style>
