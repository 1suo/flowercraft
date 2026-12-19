<template>
  <PlantCare v-if="store.caring" />
  <ShrineChemistry v-else-if="store.controllingShrine" />
  <template v-else-if="store.layoutPreview">
    <div class="fixed top-16 z-30 left-1/2 -translate-x-1/2 w-[min(94vw,400px)] ed-card p-3">
      <div class="flex items-center justify-between text-sm font-bold">
        <label>Layout <input aria-label="Layout seed" class="rounded-md w-24 px-2 py-1 bg-transparent border" type="number" min="0" max="4294967295"
          :value="store.layoutPreview.seed" @change="changeSeed" /></label>
        <select aria-label="Garden height" class="bg-transparent" :value="store.layoutPreview.world.vertical ? 'tall' : 'low'"
          @change="store.previewLayout(store.layoutPreview.seed, $event.target.value === 'tall')">
          <option value="low">Low</option><option value="tall">Vertical</option>
        </select>
        <button class="ed-btn" @click="store.previewLayout()">Shuffle ↻</button>
      </div>
      <p class="mt-2 text-xs">{{ previewStats.groveCount }} groves · {{ previewStats.irrigatedGroveCount }} irrigated · {{ previewStats.flowingWaterTiles }} water tiles</p>
    </div>
    <div class="fixed bottom-20 left-1/2 -translate-x-1/2 w-[min(94vw,400px)] ed-card p-3 z-30">
      <p class="text-xs mb-3">{{ previewStats.groveCount < store.worldStats.plantedCount
        ? 'Too few beds for your plants. Shuffle to try another layout.'
        : 'Replaces buildings and resets parcel unlocks. Your plants, resources and lineages stay.' }}</p>
      <div class="flex justify-between">
        <button class="ed-btn" @click="store.layoutPreview = null">Cancel</button>
        <button class="ed-btn ed-btn-lapis" :disabled="previewStats.groveCount < store.worldStats.plantedCount" @click="store.generateNewProceduralWorld()">Use this layout</button>
      </div>
    </div>
  </template>
  <template v-else>
  <div v-if="!store.pendingPlantNodeId" class="pointer-events-none fixed top-[54px] left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-3 z-30 w-[min(22rem,94vw)]">
    <div v-if="tile && store.inspectorOpen" class="pointer-events-auto ed-card px-3 py-2 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <div class="text-xs font-extrabold uppercase tracking-wider">
          TERRACE {{ romanTier(tile.elevation) }}
        </div>
        <span
          v-if="tile.unlocked"
          class="text-[11px] font-bold font-mono-num"
          :style="{ color: tile.irrigation >= 0.45 ? 'var(--ed-lapis)' : 'var(--ed-terracotta)' }"
        >
          💧 {{ Math.round(tile.irrigation * 100) }}%
        </span>
        <button type="button" class="ed-btn !py-1" aria-label="Close inspector" @click="store.inspectorOpen = false">×</button>
      </div>

      <div v-if="tile.unlocked" class="h-1 w-full rounded-full overflow-hidden" style="background: var(--ed-card-muted)">
        <div
          class="h-full rounded-full transition-all duration-300"
          :style="{
            width: `${Math.round(tile.irrigation * 100)}%`,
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
            <div class="text-[11px]" style="color: var(--ed-text-muted)">
              <template v-if="tile.hasFlower">
                Gen {{ tile.flowerGen }} · {{ tile.flowerSummary?.formLabel }} · Fit {{ Math.round((tile.flowerSummary?.fitness?.score || 0) * 100) }}%
                <template v-if="tile.effectiveSpringTitle"> · {{ tile.effectiveSpringTitle }}</template>
              </template>
              <template v-else-if="tile.blockType === 'shrine' && tile.shrineTitle">
                {{ tile.shrineTitle }} · {{ tile.def.description }}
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
              Study in lab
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
              Sow seed
            </button>
            <button
              type="button"
              class="ed-btn !py-1 !px-2.5 !text-[11px]"
              @click="store.labMode = 'breed'; uiStore.setScreen('lab')"
            >
              Breed in Lab
            </button>
          </template>

          <template v-else>
            <button
              v-if="tile.blockType === 'shrine'"
              type="button"
              class="ed-btn ed-btn-lapis !py-1 !px-2.5 !text-[11px] flex-1"
              @click="store.showShrine(tile.index)"
            >
              Chemistry
            </button>
            <button
              type="button"
              class="ed-btn !py-1 !px-2 !text-[11px]"
              @click="store.rotateSelectedBlock()"
            >
              ↻ Rotate
            </button>
          </template>
          <div v-if="store.gardenView === 'build'" class="flex items-center gap-2 w-full">
            <button class="ed-btn flex-1" :disabled="tile.elevation <= 0" @click="store.sculptSelectedElevation(-1)">Lower</button>
            <span class="text-xs">20 stone</span>
            <button class="ed-btn flex-1" :disabled="tile.elevation >= MAX_ELEVATION" @click="store.sculptSelectedElevation(1)">Raise</button>
          </div>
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

    <!-- 2. Guided Customer Journey Map (CJM) Compact Pill -->
    <div
      v-else-if="activeChapter && !store.activeBuildTool && store.gardenView !== 'build' && store.worldStats.plantedCount"
      class="pointer-events-auto ed-card px-3 py-1.5 w-full flex items-center justify-between gap-2"
    >
      <div class="min-w-0 truncate text-xs font-bold" style="color: var(--ed-lapis)">
        {{ activeChapter.step }}/{{ store.cjmState.totalChapters }} · {{ activeChapter.title }}
      </div>
      <button
        v-if="activeChapter.step !== 5"
        type="button"
        class="ed-btn ed-btn-lapis shrink-0 !py-1 !px-2.5 !text-[11px]"
        @click="store.followChapter(activeChapter)"
      >
        {{ activeChapter.ctaLabel }} →
      </button>
    </div>
  </div>

  <!-- Banner When Planting a Specimen from Phyto-Lab or Lineage -->
  <div
    v-if="store.pendingPlantNodeId"
    class="pointer-events-auto fixed top-[54px] left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-3 max-w-[94vw] z-40 ed-card px-3.5 py-2 flex items-center gap-3"
  >
    <span class="text-xs font-bold" style="color: var(--ed-lapis)">
      {{ store.tilesView.some(t => t.unlocked && t.blockType === 'grove' && !t.hasFlower)
        ? 'Tap an outlined grove to plant.' : 'No free grove. Cancel to build one.' }}
    </span>
    <button type="button" class="ed-btn !py-1 !px-2.5 !text-xs" @click="store.pendingPlantNodeId = null">
      Cancel
    </button>
  </div>

  <div v-if="!store.pendingPlantNodeId && store.gardenView !== 'build'" class="pointer-events-none fixed z-30 bottom-[58px] inset-x-0 px-2 flex justify-center">
    <div class="pointer-events-auto flex items-center justify-center gap-1.5 max-w-full overflow-x-auto py-0.5">
      <button v-if="store.worldStats.plantedCount" class="ed-btn ed-btn-lapis !py-1.5 !px-2.5 !text-xs shrink-0" @click="store.showCare()">My plants</button>
      <button v-if="store.unlockedShrines.length" class="ed-btn !py-1.5 !px-2.5 !text-xs shrink-0" @click="store.showShrine()">Shrine</button>
      <button class="ed-btn !py-1.5 !px-2.5 !text-xs shrink-0" @click="store.createRandomSeed()">New seed</button>
      <button class="ed-btn !py-1.5 !px-2.5 !text-xs shrink-0" @click="store.gardenView = 'build'; store.inspectorOpen = false">Build</button>
    </div>
  </div>
  <!-- Build palette -->
  <section v-if="!store.pendingPlantNodeId && store.gardenView === 'build'" class="pointer-events-none fixed bottom-[58px] left-0 right-0 z-30 px-3 sm:px-5 pb-2">
    <div class="mx-auto max-w-4xl">
      <div v-if="!store.activeBuildTool" class="pointer-events-auto mb-3 flex flex-wrap items-center justify-between text-xs gap-2">
        <button class="ed-btn" @click="store.gardenView = 'garden'; store.inspectorOpen = false">Done</button>
        <button class="ed-btn" @click="store.previewLayout()">Layouts ↻</button>
        <button class="ed-btn" @click="store.selectBuildTool('expand')">Expand</button>
        <button class="ed-btn ed-btn-lapis" @click="store.simSpeed = store.simSpeed ? 0 : 1">
          {{ store.simSpeed ? 'Pause' : 'Resume' }}
        </button>
        <button v-if="!store.simSpeed" class="ed-btn" @click="store.stepSeason(1)">+1 season</button>
      </div>
      <div class="mb-1.5 flex items-center justify-between px-1">
        <span class="pointer-events-auto text-[11px] font-extrabold uppercase tracking-wide" style="color: var(--ed-text)">
          {{ store.activeBuildTool === 'expand' ? 'Tap an outer parcel' : store.activeBuildTool ? 'Tap an outlined terrace' : 'Build' }}
        </span>
        <button v-if="!store.activeBuildTool" class="pointer-events-auto text-[11px] font-bold"
          @click="uiStore.menuOpen = true">
          {{ store.worldStats.mode }} · {{ store.worldStats.mode === 'Succession'
            ? store.worldStats.nurserySlots + ' seed beds' : '+' + store.worldStats.irrigatedPlants * 2 + ' stone' }} ▾
        </button>
        <button
          v-if="store.activeBuildTool"
          type="button"
          class="pointer-events-auto text-[11px] font-bold underline"
          style="color: var(--ed-lapis)"
          @click="store.selectBuildTool(null)"
        >
          Cancel
        </button>
      </div>

      <div class="pointer-events-auto flex items-stretch gap-2 overflow-x-auto pb-1">
        <!-- Modular Blocks Catalog -->
        <button
          v-for="block in buildCards"
          :key="block.id"
          :disabled="block.locked"
          :aria-pressed="store.activeBuildTool === block.id"
          type="button"
          class="ed-build-card relative shrink-0 w-[82px] py-2 px-2 flex flex-col items-center justify-between text-center"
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
            {{ block.id === 'grove' ? 'GROVE' : block.shortLabel }}
          </div>
          <div class="text-[9.5px] font-semibold font-mono-num" style="color: var(--ed-text-muted)">
            {{ formatCost(block.cost) }}
          </div>
        </button>
      </div>
    </div>
  </section>
  </template>
</template>

<script setup>
import { computed } from 'vue';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { BUILDABLE_BLOCK_LIST, MAX_ELEVATION, parcelUnlockCost } from '../../world/blocks.js';
import PlantCare from './PlantCare.vue';
import ShrineChemistry from './ShrineChemistry.vue';
import BlockIsoIcon from './BlockIsoIcon.vue';

const store = useStore();
const uiStore = useUiStore();

const previewStats = computed(() => store.layoutPreview?.getStats());
function changeSeed(event) {
  const seed = event.target.valueAsNumber;
  if (Number.isInteger(seed) && seed >= 0 && seed <= 4294967295) store.previewLayout(seed);
  else event.target.value = store.layoutPreview.seed;
}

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
  return ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][elev] || 'I';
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
  const pick = store.founderCatalog[(store.ecosystemRef.seed + tile.value.index + store.worldStats.season) % store.founderCatalog.length] || store.founderCatalog[0];
  store.sowFounderOnTile(pick.seedKey, tile.value.index);
}
</script>
