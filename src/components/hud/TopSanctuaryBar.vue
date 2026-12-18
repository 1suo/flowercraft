<template>
  <header class="pointer-events-auto fixed top-0 left-0 right-0 z-40 ed-surface border-x-0 border-t-0">
    <div class="mx-auto flex items-center justify-between gap-2 px-1.5 py-2 sm:px-5">
      <!-- Left & Center Editorial Pills (Exact 04 // SOLAR LITHIC Layout!) -->
      <div class="resources flex items-center gap-1 sm:gap-2">
        <!-- Brand & Sanctuary Level Pill -->
        <div class="ed-pill-lapis px-3 py-1 text-xs tracking-wide flex items-center gap-1.5">
          <span class="hidden lg:inline">EDENICA</span>
          <span class="hidden lg:inline opacity-50">·</span>
          <span aria-label="Level" class="font-mono-num"><span class="hidden sm:inline">LV</span> {{ String(store.sanctuaryLevel).padStart(2, '0') }}</span>
        </div>

        <!-- Water Resource Pill -->
        <div class="ed-pill-water px-2.5 sm:px-3 py-1 text-xs flex items-center gap-1.5" title="Spring & Aqueduct Water">
          <span>💧</span>
          <span class="font-mono-num">{{ formatResource(store.resources.water) }}</span>
          <span class="hidden sm:inline text-[10px] tracking-wider opacity-90">WATER</span>
        </div>

        <!-- Flora Resource Pill -->
        <div class="ed-pill-flora px-2.5 sm:px-3 py-1 text-xs flex items-center gap-1.5" title="Botanical Flora & Pollen">
          <span>✿</span>
          <span class="font-mono-num">{{ formatResource(store.resources.flora) }}</span>
          <span class="hidden sm:inline text-[10px] tracking-wider opacity-90">FLORA</span>
        </div>

        <!-- Stone Resource Pill -->
        <div class="ed-pill-stone px-2.5 sm:px-3 py-1 text-xs flex items-center gap-1.5" title="Quarried Alabaster & Stone">
          <span style="color: var(--ed-gold)">◆</span>
          <span class="font-mono-num">{{ formatResource(store.resources.stone) }}</span>
          <span class="hidden md:inline text-[10px] tracking-wider opacity-75">STONE</span>
        </div>
      </div>

      <!-- Right: Advance Season + Sanctuary Options Menu -->
      <div class="relative flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          class="ed-btn ed-btn-lapis !py-1.5 !px-1.5 sm:!px-3 !text-xs"
          aria-label="Advance season"
          title="Advance 1 Season: grow irrigated groves, cascade chemistry & harvest resources"
          @click="store.stepSeason(1)"
        >
          <span>☀</span>
          <span><span class="hidden md:inline">Season </span>{{ store.worldStats.season }}<span class="hidden sm:inline"> · Grow</span></span>
        </button>

        <button
          type="button"
          class="ed-btn !py-1.5 !px-2.5 !text-sm"
          aria-label="Sanctuary Menu"
          @click="uiStore.menuOpen = !uiStore.menuOpen"
        >
          ☰
        </button>

        <!-- Clean Dropdown Menu -->
        <div
          v-if="uiStore.menuOpen"
          class="absolute right-0 top-11 w-64 ed-card p-2.5 space-y-1.5 z-50"
        >
          <div class="px-2 py-1 text-[11px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
            Edenica Sanctuary Controls
          </div>

          <button
            type="button"
            class="ed-btn w-full !justify-between"
            @click="cycleAutoSpeed"
          >
            <span>Auto-Seasons</span>
            <span class="font-mono-num" style="color: var(--ed-lapis)">
              {{ store.simSpeed === 0 ? 'Manual' : store.simSpeed === 1 ? 'Gentle' : 'Fast' }}
            </span>
          </button>

          <button
            type="button"
            class="ed-btn w-full !justify-between"
            @click="uiStore.toggleTheme()"
          >
            <span>Visual Theme</span>
            <span style="color: var(--ed-terracotta)">
              {{ uiStore.theme === 'light' ? 'Solar Lithic (Light)' : 'Obsidian Luxe (Dark)' }}
            </span>
          </button>

          <button
            type="button"
            class="ed-btn w-full !justify-between"
            @click="store.ecosystemRef.naturalSelectionEnabled = !store.ecosystemRef.naturalSelectionEnabled; store.stepSeason(0)"
          >
            <span>Natural Selection</span>
            <span>{{ store.ecosystemRef.naturalSelectionEnabled ? 'Active' : 'Paused' }}</span>
          </button>

          <button
            type="button"
            class="ed-btn ed-btn-gold w-full !justify-center mt-1"
            @click="store.generateNewProceduralWorld(); uiStore.menuOpen = false"
          >
            Regenerate terraces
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
  .resources > div { padding: 5px 6px; font-size: 11px; gap: 3px; white-space: nowrap; }
}
@media (max-width: 359px) {
  .resources > div { padding-inline: 3px; font-size: 10px; }
}
</style>
