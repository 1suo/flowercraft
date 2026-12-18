<template>
  <nav class="pointer-events-auto fixed bottom-0 left-0 right-0 z-40 ed-surface border-x-0 border-b-0">
    <div class="mx-auto max-w-2xl grid grid-cols-4 px-2 py-1.5 gap-1">
      <button
        v-for="tab in navTabs"
        :key="tab.id"
        type="button"
        class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 rounded-xl py-1.5 px-2 text-xs font-bold transition-all"
        :class="uiStore.activeScreen === tab.id ? 'ed-pill-lapis' : 'hover:opacity-80'"
        :style="uiStore.activeScreen !== tab.id ? { color: 'var(--ed-text-muted)' } : {}"
        @click="onSelect(tab.id)"
      >
        <span class="text-sm leading-none">{{ tab.icon }}</span>
        <span class="text-[10.5px] sm:text-xs tracking-wide">{{ tab.label }}</span>
      </button>
    </div>
  </nav>
</template>

<script setup>
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';

const store = useStore();
const uiStore = useUiStore();

const navTabs = [
  { id: 'garden', icon: '🏛', label: 'Garden' },
  { id: 'lab', icon: '🧬', label: 'Phyto-Lab' },
  { id: 'alchemy', icon: '⚗', label: 'Alchemy' },
  { id: 'lineage', icon: '🌿', label: 'Lineage' },
];

function onSelect(id) {
  uiStore.setScreen(id);
  if (id === 'lab' && store.labMode === 'breed' && store.breedingCandidates.length === 0) {
    store.generateLabBreedingBatch();
  }
}
</script>
