<template>
  <header class="pointer-events-auto fixed top-0 left-0 right-0 z-40 babylon-lapis-banner shadow-lg">
    <div class="mx-auto flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-5">
      <!-- Left: Babylonian Sanctuary Crest & Live Season Summary -->
      <div class="flex items-center gap-3">
        <div class="flex h-8 w-8 items-center justify-center rounded border border-amber-400/50 bg-[#1c1417] text-amber-300 font-babylon text-sm font-bold">
          ✦
        </div>
        <div>
          <h1 class="font-babylon text-sm sm:text-base font-bold tracking-wide text-amber-200 leading-tight">
            Hanging Gardens of Babylon
          </h1>
          <div class="text-[11px] text-blue-100/80 flex items-center gap-2">
            <span>Season <strong class="text-white font-mono-num">{{ store.ecosystemStats.season }}</strong></span>
            <span>·</span>
            <span><strong class="text-emerald-300 font-mono-num">{{ store.ecosystemStats.occupiedCount }}/{{ store.ecosystemStats.totalPlots }}</strong> Terraces Planted</span>
            <span class="hidden md:inline">· Spring: <strong class="text-amber-200">{{ store.aqueductSummary.title }}</strong></span>
          </div>
        </div>
      </div>

      <!-- Center: 4 Unmistakable Primary Screens -->
      <nav class="order-3 w-full lg:order-none lg:w-auto flex items-center gap-1.5 overflow-x-auto pt-1 lg:pt-0">
        <button
          v-for="item in screens"
          :key="item.id"
          type="button"
          class="babylon-btn flex-1 lg:flex-initial whitespace-nowrap !py-1.5 !px-3"
          :class="uiStore.activeScreen === item.id ? 'babylon-btn-gold' : ''"
          @click="selectScreen(item.id)"
        >
          <span>{{ item.icon }}</span>
          <span>{{ item.label }}</span>
        </button>
      </nav>

      <!-- Right: Clear Season Progression & Pixel Style Actions -->
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          class="babylon-btn babylon-btn-gold !py-1.5 !px-3"
          title="Grow all terrace plants by one season and cascade water downstream"
          @click="store.stepEcosystemSeason(1)"
        >
          ☀ Advance Season
        </button>

        <button
          type="button"
          class="babylon-btn !py-1.5 !px-2.5"
          :class="store.simSpeed > 0 ? 'babylon-btn-jade' : ''"
          title="Automatically advance seasons over time"
          @click="cycleAutoSeasons"
        >
          {{ autoLabel }}
        </button>

        <button
          type="button"
          class="babylon-btn !py-1.5 !px-2.5 hidden sm:inline-flex"
          title="Switch pixel-art mosaic resolution"
          @click="uiStore.cyclePixelScale()"
        >
          Mosaic {{ uiStore.pixelScale }}×
        </button>
      </div>
    </div>
  </header>
</template>

<script setup>
import { computed } from 'vue';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';

const store = useStore();
const uiStore = useUiStore();

const screens = [
  { id: 'gardens', icon: '🏛', label: '1. Terraces' },
  { id: 'nursery', icon: '✿', label: '2. Royal Nursery' },
  { id: 'aqueduct', icon: '💧', label: '3. Aqueduct Spring' },
  { id: 'herbarium', icon: '📜', label: '4. Herbarium & Chain' },
];

const autoLabel = computed(() => {
  if (store.simSpeed === 0) return 'Auto: Off';
  if (store.simSpeed === 1) return 'Auto: Gentle';
  return 'Auto: Fast';
});

function cycleAutoSeasons() {
  store.simSpeed = store.simSpeed === 0 ? 1 : store.simSpeed === 1 ? 3 : 0;
}

function selectScreen(id) {
  uiStore.setScreen(id);
  if (id === 'nursery' && store.breedingCandidates.length === 0) {
    store.generateBreedingBatch();
  }
}
</script>
