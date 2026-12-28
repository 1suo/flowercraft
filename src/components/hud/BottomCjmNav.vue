<template>
  <nav
    class="pointer-events-auto fixed bottom-0 left-0 right-0 z-40 w-full max-w-[100vw] overflow-x-clip ed-surface border-x-0 border-b-0 pb-[env(safe-area-inset-bottom,0px)]"
    aria-label="Primary navigation"
  >
    <div class="mx-auto w-full max-w-lg grid grid-cols-3 min-h-[56px] px-2 py-1 gap-1.5 items-center">
      <button
        v-for="tab in navTabs"
        :key="tab.id"
        type="button"
        class="cjm-nav-btn relative flex flex-col items-center justify-center gap-0.5 min-h-[46px] rounded-xl text-[10.5px] sm:text-[11px] font-semibold tracking-[0.04em] transition-all cursor-pointer min-w-0 px-1"
        :class="uiStore.activeScreen === tab.id ? 'cjm-nav-btn-active' : ''"
        :aria-current="uiStore.activeScreen === tab.id ? 'page' : undefined"
        @click="onSelectTab(tab.id)"
      >
        <span
          v-if="uiStore.activeScreen === tab.id"
          class="absolute -top-[5px] h-[2.5px] w-8 rounded-full"
          style="background: var(--ed-emerald)"
          aria-hidden="true"
        />
        <svg
          viewBox="0 0 24 24"
          class="w-[19px] h-[19px] shrink-0"
          fill="none"
          stroke="currentColor"
          :stroke-width="uiStore.activeScreen === tab.id ? '2.1' : '1.75'"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path :d="tab.icon" />
        </svg>
        <span class="leading-none truncate max-w-full">{{ tab.label }}</span>
        <span
          v-if="uiStore.activeScreen !== tab.id && hasBadgeForTab(tab.id)"
          class="cjm-quest-dot absolute top-1.5 right-[22%] h-2 w-2 rounded-full"
          title="Active objective or reward ready"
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
  { id: 'lineage', icon: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z', label: 'Codex' },
];

const activeChapterScreen = computed(() => store.cjmState.activeChapter?.targetScreen || null);
const hasClaimableCommission = computed(() => Boolean(store.cjmState.claimableCommission));

function hasBadgeForTab(tabId) {
  if (tabId === 'lineage' && hasClaimableCommission.value) return true;
  return activeChapterScreen.value === tabId;
}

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

<style scoped>
.cjm-nav-btn {
  color: var(--ed-text-muted);
  border: 1px solid transparent;
  background: transparent;
}

.cjm-nav-btn:hover {
  color: var(--ed-text);
  background: var(--ed-card-muted);
}

.cjm-nav-btn-active {
  color: var(--ed-emerald);
  background: var(--ed-emerald-tint);
  border-color: color-mix(in srgb, var(--ed-emerald) 28%, transparent);
  font-weight: 700;
}

.cjm-quest-dot {
  background: var(--ed-gem);
  box-shadow: 0 0 0 2px var(--ed-surface-solid);
}
</style>
