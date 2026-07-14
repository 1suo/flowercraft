<template>
  <div class="action-buttons" :class="{ 'draft-actions': hasDraft }">
    <template v-if="hasDraft">
      <button
        class="action-button action-top-left action-preview"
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
        <Eye :size="24" aria-hidden="true" />
        <span class="action-label">Parent</span>
      </button>
      <button
        class="action-button action-top-right action-discard"
        type="button"
        :title="stateTitle('discard', 'Discard draft')"
        aria-label="Discard draft"
        :disabled="!state('discard').enabled"
        @click="$emit('discard')"
      >
        <X :size="24" aria-hidden="true" />
        <span class="action-label">Discard</span>
      </button>
      <button class="action-button action-settings" type="button" :title="stateTitle('settings', 'Mode settings')" aria-label="Mode settings" :class="{ active: panelOpen }" :disabled="!state('settings').enabled" @click="$emit('settings')">
        <SlidersHorizontal :size="22" aria-hidden="true" />
        <span class="action-label">Settings</span>
      </button>
      <button
        class="action-button action-bottom-left action-mutate"
        type="button"
        :title="stateTitle('draftAgain', draftAgainLabel)"
        :aria-label="draftAgainLabel"
        :disabled="!state('draftAgain').enabled"
        @click="$emit('draft-again')"
      >
        <Dices v-if="draftMode === 'new-lineage'" :size="24" aria-hidden="true" />
        <FlaskConical v-else-if="draftMode === 'chemical-context'" :size="24" aria-hidden="true" />
        <Sparkles v-else :size="24" aria-hidden="true" />
        <span v-if="draftMode === 'mutation'" class="action-count">{{ seedsRemaining }}</span>
        <span class="action-label">{{ draftAgainShortLabel }}</span>
      </button>
      <button
        class="action-button action-bottom-left-secondary action-keep"
        type="button"
        :title="stateTitle('keep', keepLabel)"
        :aria-label="keepLabel"
        :disabled="!state('keep').enabled"
        @click="$emit('keep')"
      >
        <Check :size="24" aria-hidden="true" />
        <span class="action-label">Keep</span>
      </button>
      <button
        class="action-button action-bottom-right-secondary action-regrow"
        type="button"
        :title="stateTitle('regrow', 'Regrow current flower')"
        aria-label="Regrow current flower"
        :disabled="!state('regrow').enabled"
        @click="$emit('regrow')"
      >
        <RefreshCw :size="24" aria-hidden="true" />
        <span class="action-label">Regrow</span>
      </button>
      <button
        v-if="hasDraft || !growthEmpty || busy"
        class="action-button action-bottom-right action-grow-ten"
        type="button"
        :title="stateTitle('grow', 'Grow 10 steps')"
        aria-label="Grow 10 steps"
        :disabled="!state('grow').enabled"
        :style="growStyle"
        @click="$emit('grow', 10)"
      >
        <ChevronsUp :size="24" aria-hidden="true" />
        <span class="action-label">Grow 10</span>
      </button>
      <button v-else class="action-button action-bottom-right action-refill" type="button" :title="stateTitle('refill', `Refill growth for ${refillCost} coins`)" :disabled="!state('refill').enabled" @click="$emit('refill')">
        <Coins :size="22" /><span>{{ refillCost }}</span>
      </button>
    </template>
    <template v-else>
      <button
        class="action-button action-bottom-left action-mutate"
        type="button"
        :title="stateTitle('mutate', 'Mutate')"
        aria-label="Mutate"
        :disabled="!state('mutate').enabled"
        @click="$emit('mutate')"
      >
        <Sparkles :size="24" aria-hidden="true" />
        <span class="action-count">{{ seedsRemaining }}</span>
        <span class="action-label">Mutate</span>
      </button>
      <button
        class="action-button action-bottom-left-secondary action-context"
        type="button"
        :title="stateTitle('settings', 'Context settings')"
        aria-label="Context settings"
        :class="{ active: panelOpen }"
        :disabled="!state('settings').enabled"
        @click="$emit('settings')"
      >
        <SlidersHorizontal :size="22" aria-hidden="true" />
        <span class="action-label">Context</span>
      </button>
      <button
        class="action-button action-bottom-right-secondary action-regrow"
        type="button"
        :title="stateTitle('regrow', 'Regrow current flower')"
        aria-label="Regrow current flower"
        :disabled="!state('regrow').enabled"
        @click="$emit('regrow')"
      >
        <RefreshCw :size="24" aria-hidden="true" />
        <span class="action-label">Regrow</span>
      </button>
      <button
        v-if="!growthEmpty || busy"
        class="action-button action-bottom-right action-grow-ten"
        type="button"
        :title="stateTitle('grow', 'Grow 10 steps')"
        aria-label="Grow 10 steps"
        :disabled="!state('grow').enabled"
        :style="growStyle"
        @click="$emit('grow', 10)"
      >
        <ChevronsUp :size="24" aria-hidden="true" />
        <span class="action-label">Grow 10</span>
      </button>
      <button v-else class="action-button action-bottom-right action-refill" type="button" :title="stateTitle('refill', `Refill growth for ${refillCost} coins`)" :disabled="!state('refill').enabled" @click="$emit('refill')">
        <Coins :size="22" /><span>{{ refillCost }}</span>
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

const state = (name: string) => props.states[name] || { enabled: !props.busy, reason: '' };
const stateTitle = (name: string, fallback: string) => state(name).enabled || !state(name).reason ? fallback : state(name).reason;

const growStyle = computed(() => ({ '--growth-angle': `${Math.round(Math.max(0, Math.min(1, props.growthProgress)) * 360)}deg` }));
const draftAgainLabel = computed(() => props.draftMode === 'new-lineage'
  ? 'Generate another lineage'
  : props.draftMode === 'chemical-context' ? 'Generate another chemical context' : 'Mutate again');
const draftAgainShortLabel = computed(() => props.draftMode === 'new-lineage' ? 'Randomize' : props.draftMode === 'chemical-context' ? 'Context' : 'Mutate');
const keepLabel = computed(() => props.draftMode === 'new-lineage'
  ? 'Create lineage'
  : props.draftMode === 'chemical-context' ? 'Link chemical context' : 'Keep generation');

defineEmits(['mutate', 'draft-again', 'grow', 'refill', 'regrow', 'keep', 'discard', 'compare-start', 'compare-end', 'settings']);
</script>

<style scoped>
.action-buttons {
  @apply pointer-events-none absolute inset-0 z-[70];
}

.action-button {
  @apply pointer-events-auto flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-full border backdrop-blur-glass shadow-glass transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}
.action-label { @apply font-mono text-[7px] uppercase leading-none tracking-wide; }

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
  bottom: var(--lab-bottom-action-inset, calc(1rem + env(safe-area-inset-bottom)));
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
  right: calc(5.5rem + env(safe-area-inset-right));
}

.action-bottom-left-secondary { left: calc(5.5rem + env(safe-area-inset-left)); }
.action-settings { @apply absolute border-white/15 bg-black/70 text-dark-200; bottom: var(--lab-settings-bottom, calc(5.75rem + env(safe-area-inset-bottom))); left: calc(1rem + env(safe-area-inset-left)); }
.action-settings.active { @apply border-primary-500/35 bg-primary-500/15 text-primary-200; }
.action-context { @apply border-cyan-500/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500 hover:text-dark-950; }
.action-context.active { @apply border-primary-500/35 bg-primary-500/15 text-primary-200; }
.draft-actions .action-top-left,
.draft-actions .action-top-right {
  top: var(--lab-mode-control-top, calc(13.75rem + env(safe-area-inset-top)));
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
  .action-button { @apply h-[4.5rem] w-[4.5rem]; }

  .action-bottom-left-secondary {
    left: calc(5.5rem + env(safe-area-inset-left));
  }

  .action-bottom-right-secondary {
    right: calc(5.5rem + env(safe-area-inset-right));
  }
}

@media (max-width: 420px) {
  .action-button { @apply h-14 w-14; }

  .action-top-left,
  .action-top-right {
    top: calc(4.75rem + env(safe-area-inset-top));
  }

  .draft-actions .action-top-left,
  .draft-actions .action-top-right {
    top: var(--lab-mode-control-top, calc(13.5rem + env(safe-area-inset-top)));
  }

  .action-bottom-left-secondary {
    left: calc(4.75rem + env(safe-area-inset-left));
  }

  .action-bottom-right-secondary {
    right: calc(4.75rem + env(safe-area-inset-right));
  }
  .action-settings { bottom: var(--lab-settings-bottom, calc(5.25rem + env(safe-area-inset-bottom))); }
}
</style>
