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
        @click="uiStore.setScreen(tab.id)"
      >
        <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path :d="tab.icon" />
        </svg>
        <span class="text-[10.5px] sm:text-xs tracking-wide">{{ tab.label }}</span>
      </button>
    </div>
  </nav>
</template>

<script setup>
import { useUiStore } from '../../store/uiStore.js';

const uiStore = useUiStore();

const navTabs = [
  { id: 'garden', icon: 'M2 9L12 3 22 9Z M5 11V18M10 11V18M14 11V18M19 11V18M3 21H21', label: 'Garden' },
  { id: 'lab', icon: 'M12 21V12Q12 4 3 4Q3 13 12 13M12 17Q12 8 21 8Q21 17 12 17', label: 'Lab' },
  { id: 'alchemy', icon: 'M12 2C10 6 5 11 5 15A7 7 0 0 0 19 15C19 11 14 6 12 2ZM8 15Q8 18 11 18', label: 'Spring' },
  { id: 'lineage', icon: 'M9 3H15V9H9ZM12 9V12M5 15V12H19V15M2 15H8V21H2ZM16 15H22V21H16Z', label: 'Lineage' },
];

</script>
