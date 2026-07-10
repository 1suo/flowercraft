<template>
  <div class="phylogenetic-tree-compact">
    <div class="lineage-dots">
      <button
        class="generation-button lineage-random-button"
        type="button"
        title="New lineage; hold for genotype settings"
        aria-label="New lineage; hold for genotype settings"
        @pointerdown="startDiceHold($event)"
        @pointerup="cancelDiceHold(false)"
        @pointerleave="cancelDiceHold(false)"
        @pointercancel="cancelDiceHold(true)"
        @contextmenu.prevent
        @click="handleRandomClick"
      >
        <Dices :size="13" aria-hidden="true" />
      </button>
      <template v-for="(generation, genIndex) in lineage" :key="generation.id">
        <button
          class="generation-button"
          :class="isActive(genIndex)
            ? 'generation-button-active bg-primary-500 border-primary-500 text-dark-950 shadow-glow-green'
            : 'bg-white/5 border-white/10 text-gray-500 hover:border-white/30'"
          :title="generationTitle(genIndex)"
          :aria-label="generationLabel(genIndex)"
          @pointerdown="startHold($event, genIndex)"
          @pointerup="cancelHold(false)"
          @pointerleave="cancelHold(false)"
          @pointercancel="cancelHold(true)"
          @contextmenu.prevent
          @click="handleReveal(genIndex)"
          @keydown.enter.prevent="handleGenerationKey(genIndex)"
          @keydown.space.prevent="handleGenerationKey(genIndex)"
        >
          G{{ generation.generationNum }}
          <span v-if="generation.contextOverrideId" class="context-dot" title="Chemical context attached" />
          <span v-if="generation.tonDnaId !== null && generation.tonDnaId !== undefined" class="ton-mark">#{{ generation.tonDnaId }}</span>
        </button>
        <button
          v-if="isActive(genIndex)"
          class="generation-mint-button"
          type="button"
          title="Mint active generation"
          aria-label="Mint active generation"
          :disabled="minting"
          @click.stop="handleMintClick"
        >
          <span v-if="minting" class="generation-spinner" aria-hidden="true" />
          <Wallet v-else :size="12" aria-hidden="true" />
        </button>
        <span v-if="minting && isActive(genIndex) && mintingProgress" class="mint-progress">{{ mintingProgress.current }}/{{ mintingProgress.total }}</span>
      </template>
    </div>
    <div v-if="newLineageSettingsOpen" class="new-lineage-settings" @click.stop>
      <div class="new-lineage-settings-header">
        <span>New lineage</span>
        <button type="button" aria-label="Close new lineage settings" @click="newLineageSettingsOpen = false">
          <X :size="13" aria-hidden="true" />
        </button>
      </div>
      <label class="lineage-setting-control">
        <div class="lineage-setting-label">
          <span>Genes</span>
          <input
            :value="flowerStore.newLineageGeneCount"
            type="number"
            min="1"
            max="128"
            step="1"
            @change="setNewLineageGeneCount"
          />
        </div>
        <input
          :value="flowerStore.newLineageGeneCount"
          type="range"
          min="1"
          max="128"
          step="1"
          @input="setNewLineageGeneCount"
        />
      </label>
      <label class="lineage-setting-control">
        <div class="lineage-setting-label">
          <span>Gene size</span>
          <input
            :value="flowerStore.newLineageGeneLength"
            type="number"
            min="2"
            max="512"
            step="2"
            @change="setNewLineageGeneLength"
          />
        </div>
        <input
          :value="flowerStore.newLineageGeneLength"
          type="range"
          min="2"
          max="512"
          step="2"
          @input="setNewLineageGeneLength"
        />
      </label>
      <div class="lineage-setting-summary">
        <span>Genome</span>
        <strong>{{ flowerStore.newLineageGenomeLength }}</strong>
        <span>Opcodes</span>
        <strong>{{ Math.floor(flowerStore.newLineageGenomeLength / 2) }}</strong>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { useFlowerStore } from '../../store/flowerStore.js';
import { Dices, Wallet, X } from 'lucide-vue-next';

const props = defineProps({
  lineage: { type: Array as any, default: () => [] },
  selectedNodeId: { type: String, default: null },
  minting: { type: Boolean, default: false },
  mintingProgress: { type: Object, default: null },
});

const emit = defineEmits(['restore', 'random', 'mint', 'view-genotype']);

const flowerStore = useFlowerStore();
const HOLD_MS = 520;
let holdTimer: number | null = null;
let holdResetTimer: number | null = null;
let holdTriggered = false;
const newLineageSettingsOpen = ref(false);
let diceHoldTimer: number | null = null;
let diceHoldResetTimer: number | null = null;
let diceHoldTriggered = false;

const handleRandomClick = () => {
  if (diceHoldTriggered) {
    clearDiceHoldResetTimer();
    diceHoldTriggered = false;
    return;
  }
  newLineageSettingsOpen.value = false;
  emit('random');
};

const handleReveal = (genIndex: number) => {
  if (holdTriggered) {
    clearHoldResetTimer();
    holdTriggered = false;
    return;
  }
  newLineageSettingsOpen.value = false;
  if (isActive(genIndex)) {
    return;
  }
  emit('restore', props.lineage[genIndex]?.id);
};

const handleGenerationKey = (genIndex: number) => {
  newLineageSettingsOpen.value = false;
  if (isActive(genIndex)) emit('view-genotype');
  else emit('restore', props.lineage[genIndex]?.id);
};

const handleMintClick = () => {
  newLineageSettingsOpen.value = false;
  emit('mint');
};

const clearHoldTimer = () => {
  if (holdTimer !== null) window.clearTimeout(holdTimer);
  holdTimer = null;
};

const clearHoldResetTimer = () => {
  if (holdResetTimer !== null) window.clearTimeout(holdResetTimer);
  holdResetTimer = null;
};

const clearDiceHoldTimer = () => {
  if (diceHoldTimer !== null) window.clearTimeout(diceHoldTimer);
  diceHoldTimer = null;
};

const clearDiceHoldResetTimer = () => {
  if (diceHoldResetTimer !== null) window.clearTimeout(diceHoldResetTimer);
  diceHoldResetTimer = null;
};

const startDiceHold = (event: PointerEvent) => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  clearDiceHoldTimer();
  clearDiceHoldResetTimer();
  diceHoldTriggered = false;
  diceHoldTimer = window.setTimeout(() => {
    diceHoldTimer = null;
    diceHoldTriggered = true;
    newLineageSettingsOpen.value = true;
    diceHoldResetTimer = window.setTimeout(() => {
      diceHoldTriggered = false;
      diceHoldResetTimer = null;
    }, 800);
  }, HOLD_MS);
};

const cancelDiceHold = (resetTriggered: boolean) => {
  clearDiceHoldTimer();
  if (resetTriggered) {
    clearDiceHoldResetTimer();
    diceHoldTriggered = false;
  }
};

const startHold = (event: PointerEvent, genIndex: number) => {
  if (!isActive(genIndex)) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  clearHoldTimer();
  clearHoldResetTimer();
  holdTriggered = false;
  holdTimer = window.setTimeout(() => {
    holdTimer = null;
    holdTriggered = true;
    emit('view-genotype');
    holdResetTimer = window.setTimeout(() => {
      holdTriggered = false;
      holdResetTimer = null;
    }, 800);
  }, HOLD_MS);
};

const cancelHold = (resetTriggered: boolean) => {
  clearHoldTimer();
  if (resetTriggered) {
    clearHoldResetTimer();
    holdTriggered = false;
  }
};

onBeforeUnmount(() => {
  clearHoldTimer();
  clearHoldResetTimer();
  clearDiceHoldTimer();
  clearDiceHoldResetTimer();
});

const isActive = (genIndex: number) => {
  const generation = props.lineage[genIndex];
  return Boolean(generation && generation.id === props.selectedNodeId);
};

const generationTitle = (genIndex: number) => {
  const generation = props.lineage[genIndex];
  if (!generation) return '';
  return isActive(genIndex)
    ? `Active generation ${generation.generationNum}; hold for genotype`
    : `Restore generation ${generation.generationNum}`;
};

const generationLabel = (genIndex: number) => {
  const generation = props.lineage[genIndex];
  if (!generation) return '';
  return isActive(genIndex)
    ? `Active generation ${generation.generationNum}; hold for genotype`
    : `Restore generation ${generation.generationNum}`;
};

const setNewLineageGeneCount = (event: Event) => {
  const target = event.target as HTMLInputElement | null;
  flowerStore.setNewLineageGeneCount(target?.value);
};

const setNewLineageGeneLength = (event: Event) => {
  const target = event.target as HTMLInputElement | null;
  flowerStore.setNewLineageGeneLength(target?.value);
};
</script>

<style scoped>
.phylogenetic-tree-compact {
  @apply relative flex min-w-0 items-center justify-center px-1 py-1;
}

.lineage-dots {
  @apply flex max-w-full gap-1.5 overflow-x-auto py-1 custom-scrollbar;
}

.generation-button {
  @apply relative min-w-11 h-9 gap-1 rounded-lg border px-2 flex items-center justify-center transition-all duration-300 font-mono text-[9px] font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
  touch-action: manipulation;
}

.generation-button-active {
  @apply cursor-default;
}

.lineage-random-button {
  @apply shrink-0 border-red-500/30 bg-red-500/15 text-red-300 hover:bg-red-500/25 hover:text-white;
}

.generation-mint-button {
  @apply flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-purple-500/30 bg-purple-500/15 text-purple-200 transition-all duration-300 hover:bg-purple-500 hover:text-white disabled:cursor-wait disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
  margin-left: -0.25rem;
}

.context-dot { @apply h-1.5 w-1.5 rounded-full bg-cyan-400; }
.ton-mark { @apply text-[7px] opacity-70; }
.mint-progress { @apply rounded-md bg-purple-500/20 px-1.5 py-1 font-mono text-[8px] text-purple-200; }

.generation-spinner {
  @apply h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin;
}

.new-lineage-settings {
  @apply pointer-events-auto absolute left-0 top-10 z-[90] w-64 rounded-xl border border-white/10 bg-black/80 p-3 text-left shadow-glass backdrop-blur-glass;
}

.new-lineage-settings-header {
  @apply mb-2 flex items-center justify-between gap-2 text-[9px] uppercase text-primary-300;
}

.new-lineage-settings-header button {
  @apply flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-white/5 text-gray-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.lineage-setting-control {
  @apply mb-2 block rounded-lg border border-white/10 bg-black/30 px-3 py-2;
}

.lineage-setting-label {
  @apply mb-2 flex items-center justify-between gap-2 text-[8px] uppercase text-gray-500;
}

.lineage-setting-label input {
  @apply h-7 w-20 rounded-md border border-white/10 bg-white/5 px-2 text-right font-mono text-[10px] text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.lineage-setting-control > input {
  @apply w-full;
}

.lineage-setting-summary {
  @apply grid grid-cols-2 gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-[8px] uppercase text-gray-500;
}

.lineage-setting-summary strong {
  @apply text-right text-[10px] font-normal text-primary-300;
}

.custom-scrollbar::-webkit-scrollbar { height: 2px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); }
</style>
