<template>
  <nav class="pointer-events-auto fixed bottom-0 left-0 right-0 z-40 ed-surface border-x-0 border-b-0">
    <div class="mx-auto max-w-2xl grid grid-cols-3 px-2 py-1.5 gap-1">
      <button
        v-for="tab in navTabs"
        :key="tab.id"
        type="button"
        class="relative flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 rounded-xl py-1.5 px-2 text-xs font-bold transition-all"
        :class="uiStore.activeScreen === tab.id ? 'ed-pill-lapis' : 'hover:opacity-80'"
        :style="uiStore.activeScreen !== tab.id ? { color: 'var(--ed-text-muted)' } : {}"
        @click="onSelectTab(tab.id)"
      >
        <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path :d="tab.icon" />
        </svg>
        <span class="text-[10.5px] sm:text-xs tracking-wide">{{ tab.label }}</span>
        <span
          v-if="uiStore.activeScreen !== tab.id && activeChapterScreen === tab.id"
          class="absolute top-1.5 right-3 sm:static h-2 w-2 rounded-full"
          style="background: var(--ed-terracotta)"
          aria-hidden="true"
        />
      </button>
    </div>
  </nav>
</template>

<script setup>
import { computed } from 'vue';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';

const store = useStore();
const uiStore = useUiStore();

const navTabs = [
  { id: 'garden', icon: 'M2 9L12 3 22 9Z M5 11V18M10 11V18M14 11V18M19 11V18M3 21H21', label: 'Garden' },
  { id: 'lab', icon: 'M12 21V12Q12 4 3 4Q3 13 12 13M12 17Q12 8 21 8Q21 17 12 17', label: 'Lab' },
  { id: 'lineage', icon: 'M9 3H15V9H9ZM12 9V12M5 15V12H19V15M2 15H8V21H2ZM16 15H22V21H16Z', label: 'Lineage' },
];

const activeChapterScreen = computed(() => store.cjmState.activeChapter?.targetScreen || null);

function onSelectTab(id) {
  if (id === 'garden' && uiStore.activeScreen === 'garden') {
    store.exitGardenSubmode();
  } else if (id !== 'garden') {
    store.layoutPreview = null;
    store.activeBuildTool = null;
    store.pendingPlantNodeId = null;
  }
  uiStore.setScreen(id);
}
</script>
