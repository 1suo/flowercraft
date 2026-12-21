<template>
  <nav class="pointer-events-auto fixed bottom-0 left-0 right-0 z-40 ed-surface border-x-0 border-b-0">
    <div class="mx-auto max-w-lg grid grid-cols-3 h-[54px]">
      <button
        v-for="tab in navTabs"
        :key="tab.id"
        type="button"
        class="relative flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 border-t-2 text-[11px] sm:text-[12px] font-bold uppercase tracking-[0.08em] transition-colors"
        :aria-current="uiStore.activeScreen === tab.id ? 'page' : undefined"
        :style="{
          borderColor: uiStore.activeScreen === tab.id ? 'var(--ed-emerald)' : 'transparent',
          color: uiStore.activeScreen === tab.id ? 'var(--ed-emerald)' : 'var(--ed-text-muted)',
        }"
        @click="onSelectTab(tab.id)"
      >
        <svg
          viewBox="0 0 24 24"
          class="w-[19px] h-[19px]"
          :style="uiStore.activeScreen === tab.id ? { filter: 'drop-shadow(0 0 6px var(--ed-emerald-glow))' } : undefined"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path :d="tab.icon" />
        </svg>
        <span>{{ tab.label }}</span>
        <span
          v-if="uiStore.activeScreen !== tab.id && activeChapterScreen === tab.id"
          class="absolute top-2 right-5 sm:static h-1.5 w-1.5 rounded-full"
          style="background: var(--ed-gem)"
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
