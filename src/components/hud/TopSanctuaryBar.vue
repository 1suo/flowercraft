<template>
  <div
    v-if="uiStore.menuOpen"
    class="fixed inset-0 z-30"
    aria-hidden="true"
    @click="uiStore.menuOpen = false"
  />
  <header class="pointer-events-auto fixed top-0 left-0 right-0 z-40 h-[48px] ed-surface border-x-0 border-t-0">
    <div class="mx-auto flex h-full items-center justify-between gap-2 px-2.5 sm:px-5">
      <!-- Resource balances -->
      <div class="resources flex items-center gap-1.5 sm:gap-2">
        <div class="ed-pill-lapis px-2.5 py-1 text-xs flex items-center gap-1.5">
          <span class="hidden md:inline tracking-wide">EDENICA</span>
          <span class="hidden md:inline opacity-45">·</span>
          <span aria-label="Level" class="font-mono-num">LV {{ String(store.sanctuaryLevel).padStart(2, '0') }}</span>
        </div>

        <div class="ed-pill-water px-2.5 py-1 text-xs flex items-center gap-1.5" title="Water">
          <span>◊</span>
          <span class="font-mono-num">{{ formatResource(store.resources.water) }}</span>
          <span class="hidden sm:inline text-[10px] tracking-wider opacity-90">WATER</span>
        </div>

        <div class="ed-pill-flora px-2.5 py-1 text-xs flex items-center gap-1.5" title="Flora">
          <span>✿</span>
          <span class="font-mono-num">{{ formatResource(store.resources.flora) }}</span>
          <span class="hidden sm:inline text-[10px] tracking-wider opacity-90">FLORA</span>
        </div>

        <div class="ed-pill-stone px-2.5 py-1 text-xs flex items-center gap-1.5" title="Stone">
          <span style="color: var(--ed-gold)">◆</span>
          <span class="font-mono-num">{{ formatResource(store.resources.stone) }}</span>
          <span class="hidden md:inline text-[10px] tracking-wider opacity-75">STONE</span>
        </div>
      </div>

      <!-- Season + Settings -->
      <div class="relative flex items-center gap-2 shrink-0">
        <span class="text-xs font-bold whitespace-nowrap">Season {{ store.worldStats.season }}</span>

        <button
          type="button"
          class="ed-btn !py-1 !px-2.5 !text-sm"
          aria-label="Settings"
          :aria-expanded="uiStore.menuOpen"
          @click="uiStore.menuOpen = !uiStore.menuOpen"
        >
          ☰
        </button>

        <div
          v-if="uiStore.menuOpen"
          class="absolute right-0 top-10 w-64 ed-card p-2.5 space-y-2 z-50"
        >
          <fieldset class="text-xs">
            <legend class="px-1 text-[11px] font-bold" style="color: var(--ed-text-muted)">Garden mode</legend>
            <div class="grid grid-cols-2 gap-1 mt-1.5">
              <button
                v-for="mode in ['Cultivation', 'Succession']"
                :key="mode"
                type="button"
                class="ed-btn !py-1.5 !px-2"
                :class="{ 'ed-btn-lapis': mode === store.worldStats.mode }"
                :aria-pressed="mode === store.worldStats.mode"
                @click="store.setGardenMode(mode)"
              >
                {{ mode }}
              </button>
            </div>
            <p class="mt-1.5 px-1 text-[11px] leading-snug" style="color: var(--ed-text-muted)">
              <template v-if="store.worldStats.mode === 'Cultivation'">
                Manual planting only. Irrigated beds earn <strong>+{{ store.worldStats.irrigatedPlants * 2 }}◆</strong>/season.
              </template>
              <template v-else>
                Unpinned plants age and self-seed into <strong>{{ store.worldStats.nurserySlots }}</strong> irrigated beds.
              </template>
            </p>
          </fieldset>

          <button
            type="button"
            class="ed-btn w-full !justify-between !py-1.5"
            @click="cycleAutoSpeed"
          >
            <span>Auto-seasons</span>
            <span class="font-mono-num" style="color: var(--ed-lapis)">
              {{ store.simSpeed === 0 ? 'Off' : store.simSpeed === 1 ? 'Slow' : 'Fast' }}
            </span>
          </button>

          <button
            type="button"
            class="ed-btn w-full !justify-between !py-1.5"
            @click="uiStore.toggleTheme()"
          >
            <span>Theme</span>
            <span style="color: var(--ed-terracotta)">
              {{ uiStore.theme === 'light' ? 'Light' : 'Dark' }}
            </span>
          </button>
        </div>
      </div>
    </div>
  </header>
</template>

<script setup>
import { formatResource, useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';

const store = useStore();
const uiStore = useUiStore();

function cycleAutoSpeed() {
  store.simSpeed = store.simSpeed === 0 ? 1 : store.simSpeed === 1 ? 3 : 0;
}
</script>

<style scoped>
@media (max-width: 639px) {
  .resources > div { padding: 4px 7px; font-size: 11px; gap: 3px; white-space: nowrap; }
}
@media (max-width: 359px) {
  .resources > div { padding-inline: 4px; font-size: 10px; }
}
</style>
