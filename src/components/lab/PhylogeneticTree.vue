<template>
  <div class="phylogenetic-tree-compact">
    <div class="lineage-dots">
      <button
        class="generation-button lineage-random-button"
        type="button"
        title="New lineage"
        aria-label="New lineage"
        @click="$emit('random')"
      >
        <Dices :size="13" aria-hidden="true" />
      </button>
      <button 
        v-for="(generation, genIndex) in lineage" 
        :key="generation.id" 
        class="generation-button"
        :class="[
          isActive(genIndex)
            ? 'generation-button-active bg-primary-500 border-primary-500 text-dark-950 shadow-glow-green'
            : 'bg-white/5 border-white/10 text-gray-500 hover:border-white/30',
          { 'generation-button-minting': isActive(genIndex) && minting },
        ]"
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
        <span v-if="isActive(genIndex) && minting" class="generation-spinner" aria-hidden="true" />
        <Wallet v-else-if="isActive(genIndex)" :size="11" aria-hidden="true" />
        <span>G{{ generation.generationNum }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount } from 'vue';
import { useFlowerStore } from '../../store/flowerStore.js';
import { Dices, Wallet } from 'lucide-vue-next';

const props = defineProps({
  lineage: { type: Array as any, default: () => [] },
  minting: { type: Boolean, default: false },
});

const emit = defineEmits(['restore', 'random', 'mint', 'view-genotype']);

const flowerStore = useFlowerStore();
const HOLD_MS = 520;
let holdTimer: number | null = null;
let holdResetTimer: number | null = null;
let holdTriggered = false;

const handleReveal = (genIndex: number) => {
  if (holdTriggered) {
    clearHoldResetTimer();
    holdTriggered = false;
    return;
  }
  if (isActive(genIndex)) {
    emit('mint');
    return;
  }
  emit('restore', genIndex);
};

const handleGenerationKey = (genIndex: number) => {
  if (isActive(genIndex)) emit('mint');
  else emit('restore', genIndex);
};

const clearHoldTimer = () => {
  if (holdTimer !== null) window.clearTimeout(holdTimer);
  holdTimer = null;
};

const clearHoldResetTimer = () => {
  if (holdResetTimer !== null) window.clearTimeout(holdResetTimer);
  holdResetTimer = null;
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
});

const isActive = (genIndex: number) => {
  const activeGeno = flowerStore.activeGenotype;
  if (!activeGeno) return false;
  const generation = props.lineage[genIndex];
  if (!generation) return false;
  const flower = generation.flowers[generation.activeIndex];
  return flower.genotype.toHexString() === activeGeno.toHexString();
};

const generationTitle = (genIndex: number) => {
  const generation = props.lineage[genIndex];
  if (!generation) return '';
  return isActive(genIndex)
    ? `Mint generation ${generation.generationNum}; hold for genotype`
    : `Restore generation ${generation.generationNum}`;
};

const generationLabel = (genIndex: number) => {
  const generation = props.lineage[genIndex];
  if (!generation) return '';
  return isActive(genIndex)
    ? `Mint active generation ${generation.generationNum}; hold for genotype`
    : `Restore generation ${generation.generationNum}`;
};
</script>

<style scoped>
.phylogenetic-tree-compact {
  @apply flex min-w-0 items-center justify-center px-1 py-1;
}

.lineage-dots {
  @apply flex max-w-full gap-1.5 overflow-x-auto py-1 custom-scrollbar;
}

.generation-button {
  @apply min-w-8 h-7 rounded-md border px-1.5 flex items-center justify-center transition-all duration-300 font-mono text-[8px] font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
  touch-action: manipulation;
}

.generation-button-active {
  @apply gap-1;
}

.generation-button-minting {
  @apply cursor-wait;
}

.lineage-random-button {
  @apply shrink-0 border-red-500/30 bg-red-500/15 text-red-300 hover:bg-red-500/25 hover:text-white;
}

.generation-spinner {
  @apply h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin;
}

.custom-scrollbar::-webkit-scrollbar { height: 2px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); }
</style>
