<template>
  <!-- Floating Top-Right Terrace & CJM Ascent Cards (04 // SOLAR LITHIC Layout) -->
  <div class="pointer-events-none fixed top-[62px] right-3 sm:right-5 z-30 flex flex-col items-end gap-2 max-w-[320px]">
    <!-- 1. Selected Terrace Elevation & Contextual Action Card -->
    <div v-if="tile" class="pointer-events-auto ed-card px-3.5 py-2.5 w-full space-y-2">
      <div class="flex items-center justify-between gap-2">
        <div class="text-xs font-extrabold uppercase tracking-wider">
          TERRACE {{ romanTier(tile.elevation) }} · +{{ (tile.elevation + 1) * 12 }}m
        </div>
        <span
          v-if="tile.unlocked"
          class="text-[11px] font-bold font-mono-num"
          :style="{ color: tile.irrigation >= 0.45 ? 'var(--ed-lapis)' : 'var(--ed-terracotta)' }"
        >
          💧 {{ Math.round(tile.irrigation * 100) }}%
        </span>
      </div>

      <!-- Terracotta Progress Bar matching screenshot! -->
      <div class="h-1.5 w-full rounded-full overflow-hidden" style="background: var(--ed-card-muted)">
        <div
          class="h-full rounded-full transition-all duration-300"
          :style="{
            width: `${tile.unlocked ? Math.max(15, Math.round(tile.irrigation * 100)) : 10}%`,
            background: 'var(--ed-terracotta)',
          }"
        />
      </div>

      <!-- Unlocked Tile Details & Direct Actions -->
      <template v-if="tile.unlocked">
        <div class="flex items-center justify-between gap-2 text-xs">
          <div class="min-w-0">
            <div class="font-bold truncate">
              {{ tile.hasFlower ? tile.flowerName : tile.def.name }}
            </div>
            <div class="text-[11px] truncate" style="color: var(--ed-text-muted)">
              <template v-if="tile.hasFlower">
                Gen {{ tile.flowerGen }} · {{ tile.flowerSummary?.formLabel }} · Fit {{ Math.round((tile.flowerSummary?.fitness?.score || 0) * 100) }}%
              </template>
              <template v-else>
                {{ tile.def.description }}
              </template>
            </div>
          </div>
        </div>

        <!-- Contextual Buttons for Selected Tile -->
        <div class="flex flex-wrap gap-1.5 pt-0.5">
          <template v-if="tile.hasFlower">
            <button
              type="button"
              class="ed-btn ed-btn-lapis !py-1 !px-2.5 !text-[11px] flex-1"
              @click="store.openTileInLab(tile.index)"
            >
              🧬 Open in Lab
            </button>
            <button
              type="button"
              class="ed-btn !py-1 !px-2 !text-[11px]"
              @click="store.togglePinTile(tile.index)"
            >
              {{ tile.pinned ? '★ Kept' : '☆ Keep' }}
            </button>
            <button
              type="button"
              class="ed-btn !py-1 !px-2 !text-[11px]"
              @click="store.uprootTileSpecimen(tile.index)"
            >
              Uproot
            </button>
          </template>

          <template v-else-if="tile.blockType === 'grove'">
            <button
              type="button"
              class="ed-btn ed-btn-terracotta !py-1 !px-2.5 !text-[11px] flex-1"
              @click="sowQuickFounder"
            >
              🌱 Sow Founder Flora
            </button>
            <button
              type="button"
              class="ed-btn !py-1 !px-2.5 !text-[11px]"
              @click="uiStore.setScreen('lab')"
            >
              Breed in Lab
            </button>
          </template>

          <template v-else>
            <button
              type="button"
              class="ed-btn !py-1 !px-2 !text-[11px]"
              @click="store.rotateSelectedBlock()"
            >
              ↻ Rotate
            </button>
            <button
              type="button"
              class="ed-btn !py-1 !px-2 !text-[11px]"
              :disabled="tile.elevation >= 3"
              @click="store.sculptSelectedElevation(1)"
            >
              ▲ Tier +1
            </button>
            <button
              type="button"
              class="ed-btn !py-1 !px-2 !text-[11px]"
              :disabled="tile.elevation <= 0"
              @click="store.sculptSelectedElevation(-1)"
            >
              ▼ Tier -1
            </button>
          </template>
        </div>
      </template>

      <!-- Locked Outer Expansion Parcel -->
      <template v-else>
        <div class="text-[11px]" style="color: var(--ed-text-muted)">
          Locked outer sanctuary parcel. Expand territory to build aqueducts & groves here.
        </div>
        <button
          type="button"
          class="ed-btn ed-btn-gold w-full !py-1.5 !text-xs"
          @click="store.unlockSelectedParcel(tile.index)"
        >
          Unlock Parcel ({{ unlockCost.stone }} Stone · {{ unlockCost.water }} Water)
        </button>
      </template>
    </div>

    <!-- 2. Guided Customer Journey Map (CJM) Milestone Card -->
    <div
      v-if="activeChapter"
      class="pointer-events-auto ed-card px-3.5 py-2 w-full flex items-center justify-between gap-2.5"
    >
      <div class="min-w-0">
        <div class="text-[10px] font-extrabold uppercase tracking-wider" style="color: var(--ed-terracotta)">
          STEP {{ store.cjmState.completedCount + 1 }}/{{ store.cjmState.totalChapters }} · {{ activeChapter.title }}
        </div>
        <div class="text-[11px] leading-snug truncate" style="color: var(--ed-text-muted)">
          {{ activeChapter.subtitle }}
        </div>
      </div>
      <button
        v-if="activeChapter.targetScreen !== 'garden'"
        type="button"
        class="ed-btn ed-btn-lapis shrink-0 !py-1 !px-2.5 !text-[11px]"
        @click="uiStore.setScreen(activeChapter.targetScreen)"
      >
        {{ activeChapter.ctaLabel }} →
      </button>
    </div>
  </div>

  <!-- Banner When Planting a Specimen from Phyto-Lab or Lineage -->
  <div
    v-if="store.pendingPlantNodeId"
    class="pointer-events-auto fixed top-[66px] left-1/2 -translate-x-1/2 z-40 ed-card px-4 py-2 flex items-center gap-3"
  >
    <span class="text-xs font-bold" style="color: var(--ed-lapis)">
      🌱 Click any unlocked Grove or Terrace block to plant your specimen
    </span>
    <button type="button" class="ed-btn !py-1 !px-2.5 !text-xs" @click="store.pendingPlantNodeId = null">
      Cancel
    </button>
  </div>

  <!-- Bottom Modular Architecture Dock ("BUILD COSTS" matching 04 // SOLAR LITHIC Screenshot!) -->
  <section class="pointer-events-none fixed bottom-[58px] left-0 right-0 z-30 px-3 sm:px-5 pb-2">
    <div class="mx-auto max-w-4xl">
      <div class="mb-1.5 flex items-center justify-between px-1">
        <span class="pointer-events-auto text-[11px] font-extrabold uppercase tracking-widest" style="color: var(--ed-text)">
          BUILD COSTS {{ store.activeBuildTool ? `· CLICK TILE TO PLACE ${store.activeBuildTool.toUpperCase()}` : '' }}
        </span>
        <button
          v-if="store.activeBuildTool"
          type="button"
          class="pointer-events-auto text-[11px] font-bold underline"
          style="color: var(--ed-lapis)"
          @click="store.selectBuildTool(null)"
        >
          Done Building
        </button>
      </div>

      <div class="pointer-events-auto flex items-stretch gap-2 overflow-x-auto pb-1">
        <!-- Inspect / Select Cursor Card -->
        <button
          type="button"
          class="ed-build-card shrink-0 w-[86px] py-2 px-2 flex flex-col items-center justify-between text-center"
          :class="store.activeBuildTool === null ? 'ed-build-card-active' : ''"
          @click="store.selectBuildTool(null)"
        >
          <BlockIsoIcon type="inspect" />
          <div class="text-[10px] font-extrabold uppercase tracking-wider mt-1">INSPECT</div>
          <div class="text-[9.5px] font-semibold" style="color: var(--ed-text-muted)">Select Tile</div>
        </button>

        <!-- Modular Blocks Catalog -->
        <button
          v-for="block in buildCards"
          :key="block.id"
          type="button"
          class="ed-build-card relative shrink-0 w-[92px] py-2 px-2 flex flex-col items-center justify-between text-center"
          :class="[
            store.activeBuildTool === block.id ? 'ed-build-card-active' : '',
            block.locked ? 'opacity-65' : '',
          ]"
          @click="store.selectBuildTool(block.id)"
        >
          <span
            v-if="block.locked"
            class="absolute top-1.5 right-1.5 rounded-full px-1.5 py-0.5 text-[8.5px] font-extrabold"
            style="background: var(--ed-card-muted); color: var(--ed-lapis)"
          >
            LVL 0{{ block.unlockLevel }}
          </span>
          <BlockIsoIcon :type="block.id" />
          <div class="text-[10px] font-extrabold uppercase tracking-wider mt-1 truncate w-full">
            {{ block.id === 'grove' ? 'PALM GROVE' : block.shortLabel }}
          </div>
          <div class="text-[9.5px] font-semibold font-mono-num" style="color: var(--ed-text-muted)">
            {{ formatCost(block.cost) }}
          </div>
        </button>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { BUILDABLE_BLOCK_LIST, parcelUnlockCost } from '../../world/blocks.js';
import BlockIsoIcon from './BlockIsoIcon.vue';

const store = useStore();
const uiStore = useUiStore();

const tile = computed(() => store.selectedTile);
const activeChapter = computed(() => store.cjmState.activeChapter);

const buildCards = computed(() =>
  BUILDABLE_BLOCK_LIST.map((b) => ({
    ...b,
    locked: b.unlockLevel > store.sanctuaryLevel,
  })),
);

const unlockCost = computed(() => {
  const t = tile.value;
  if (!t) return { stone: 60, water: 40, flora: 0 };
  const center = Math.floor(store.ecosystemRef.size / 2);
  const dist = Math.abs(t.x - center) + Math.abs(t.z - center);
  return parcelUnlockCost(dist, store.worldStats.unlockedCount);
});

function romanTier(elev) {
  return ['I', 'II', 'III', 'IV'][elev] || 'I';
}

function formatCost(cost) {
  const parts = [];
  if (cost.stone) parts.push(`${cost.stone}◆`);
  if (cost.water) parts.push(`${cost.water}💧`);
  if (cost.flora) parts.push(`${cost.flora}✿`);
  return parts.join(' ');
}

function sowQuickFounder() {
  if (!tile.value) return;
  const pick = store.founderCatalog[tile.value.elevation % store.founderCatalog.length] || store.founderCatalog[0];
  store.sowFounderOnTile(pick.seedKey, tile.value.index);
}
</script>
