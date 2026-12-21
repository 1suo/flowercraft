<template>
  <PlantCare v-if="store.caring" />
  <ShrineChemistry v-else-if="store.controllingShrine" />
  <template v-else-if="store.layoutPreview">
    <div class="fixed top-[52px] z-30 left-1/2 -translate-x-1/2 w-[min(94vw,420px)] ed-card p-3">
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
        <label class="flex items-center gap-1.5">
          <span class="ed-kicker">Seed</span>
          <input
            aria-label="Layout seed"
            class="ed-card-muted rounded-lg w-[112px] px-2 py-1 text-xs font-mono-num font-bold outline-none"
            style="color: var(--ed-text)"
            type="number"
            min="0"
            max="4294967295"
            :value="store.layoutPreview.seed"
            @change="changeSeed"
          />
        </label>
        <button type="button" class="ed-btn !py-1 !px-2.5 !min-h-[30px] !text-xs" @click="store.previewLayout()">Shuffle ↻</button>
      </div>
      <label class="mt-2.5 flex items-center gap-2 text-xs font-semibold">
        <span class="ed-kicker shrink-0">Relief</span>
        <span class="text-[10px] font-medium uppercase tracking-wider" style="color: var(--ed-text-muted)">Broad</span>
        <input
          aria-label="Terrain relief scale"
          class="ed-slider flex-1 cursor-pointer"
          type="range"
          min="0"
          max="100"
          step="5"
          :value="Math.round(store.layoutScale * 100)"
          @input="changeScale"
        />
        <span class="text-[10px] font-medium uppercase tracking-wider" style="color: var(--ed-text-muted)">Intricate</span>
      </label>
      <p class="mt-2 text-[11px] font-mono-num" style="color: var(--ed-text-muted)">
        {{ previewStats.groveCount }} groves · {{ previewStats.irrigatedGroveCount }} irrigated · {{ previewStats.flowingWaterTiles }} water tiles
      </p>
    </div>
    <div class="fixed bottom-[62px] left-1/2 -translate-x-1/2 w-[min(94vw,420px)] ed-card p-3 z-30">
      <p class="text-xs mb-2" :style="{ color: previewStats.groveCount < store.worldStats.plantedCount ? 'var(--ed-danger)' : 'var(--ed-text-muted)' }">
        {{ previewStats.groveCount < store.worldStats.plantedCount
          ? 'Too few beds for your plants. Shuffle to try another layout.'
          : 'Keep your plants and parcels. Buildings will be replaced. Shaded plots stay locked.' }}
      </p>
      <div class="flex justify-between gap-2">
        <button type="button" class="ed-btn" @click="store.layoutPreview = null">Cancel</button>
        <button type="button" class="ed-btn ed-btn-lapis uppercase tracking-wider" :disabled="previewStats.groveCount < store.worldStats.plantedCount" @click="store.generateNewProceduralWorld()">Use this layout</button>
      </div>
    </div>
  </template>
  <template v-else>
  <div v-if="!store.pendingPlantNodeId" class="pointer-events-none fixed top-[102px] left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-3 z-30 w-[min(20rem,92vw)]">
    <div v-if="tile && store.inspectorOpen" class="pointer-events-auto ed-card px-3 py-2.5 space-y-2 overflow-auto max-h-[46dvh]">
      <div class="flex items-center justify-between gap-2">
        <div class="text-xs font-bold tracking-[0.06em]">
          Terrace {{ romanTier(tile.elevation) }}
          <span class="font-mono-num font-semibold" style="color: var(--ed-text-muted)">// +{{ tile.elevation * 6 }}m</span>
        </div>
        <span
          v-if="tile.unlocked"
          class="text-[11px] font-bold font-mono-num"
          :style="{ color: tile.irrigation >= 0.45 ? 'var(--ed-emerald)' : 'var(--ed-terracotta)' }"
        >
          {{ Math.round(tile.irrigation * 100) }}%
        </span>
        <button type="button" class="ed-btn !py-0 !px-2 !min-h-[26px]" aria-label="Close inspector" @click="store.inspectorOpen = false">×</button>
      </div>

      <div v-if="tile.unlocked" class="h-1 w-full rounded-full overflow-hidden" style="background: var(--ed-card-muted)">
        <div
          class="h-full rounded-full transition-all duration-300"
          :style="{
            width: `${Math.round(tile.irrigation * 100)}%`,
            background: tile.irrigation >= 0.45 ? 'var(--ed-lapis)' : 'var(--ed-terracotta)',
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
            <button type="button" class="ed-btn !py-1 flex-1" :disabled="tile.elevation <= 0" @click="store.sculptSelectedElevation(-1)">Lower</button>
            <span class="text-[11px] font-mono-num" style="color: var(--ed-text-muted)">20 ◆</span>
            <button type="button" class="ed-btn !py-1 flex-1" :disabled="tile.elevation >= MAX_ELEVATION" @click="store.sculptSelectedElevation(1)">Raise</button>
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
          Unlock Parcel ({{ unlockCost.stone }} Stone{{ unlockCost.pollen ? ` · ${unlockCost.pollen} Pollen` : '' }})
        </button>
      </template>
    </div>

    <!-- 2. Guided Customer Journey Map (CJM) Compact Card -->
    <div
      v-else-if="activeChapter && !store.activeBuildTool && store.gardenView !== 'build'"
      class="pointer-events-auto ed-card px-3 py-2 w-full flex items-center justify-between gap-2.5"
    >
      <div class="min-w-0">
        <div class="font-display text-[18px] leading-tight">
          {{ activeChapter.title }}
        </div>
        <div class="text-xs mt-1" style="color: var(--ed-text-muted)">
          {{ activeChapter.statusHint || activeChapter.subtitle }}
        </div>
      </div>
      <button
        type="button"
        class="ed-btn ed-btn-lapis shrink-0 !py-1 !px-2.5 !text-[11px]"
        @click="store.followChapter(activeChapter)"
      >
        {{ chapterCtaLabel }}
      </button>
    </div>
  </div>

  <!-- Banner When Planting a Specimen from Phyto-Lab or Lineage -->
  <div
    v-if="store.pendingPlantNodeId"
    class="pointer-events-auto fixed top-[54px] left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-3 max-w-[94vw] z-40 ed-card px-3 py-2 flex items-center gap-2"
  >
    <span class="text-xs font-bold" style="color: var(--ed-lapis)">
      {{ hasFreeGrove ? 'Tap an outlined grove to plant.' : 'All groves are full.' }}
    </span>
    <button
      v-if="!hasFreeGrove"
      type="button"
      class="ed-btn ed-btn-terracotta !py-1 !px-2.5 !text-xs shrink-0"
      @click="store.beginBuildingGroveFromPlanting()"
    >
      Build grove
    </button>
    <button type="button" class="ed-btn !py-1 !px-2.5 !text-xs shrink-0" @click="store.pendingPlantNodeId = null">
      Cancel
    </button>
  </div>

  <div v-if="!store.pendingPlantNodeId && store.gardenView !== 'build'" class="pointer-events-none fixed z-30 bottom-[60px] inset-x-0 px-2 flex justify-center">
    <div class="pointer-events-auto flex items-center justify-center gap-2 max-w-full py-1">
      <button v-if="store.worldStats.plantedCount" type="button" class="ed-btn !py-1.5 !px-2.5 !text-xs shrink-0" @click="store.showCare()">My plants</button>
      <button v-if="store.unlockedShrines.length" type="button" class="ed-btn !py-1.5 !px-2.5 !text-xs shrink-0" @click="store.showShrine()">Shrine</button>
      <button type="button" class="ed-btn !py-1.5 !px-2.5 !text-xs shrink-0" @click="store.gardenView = 'build'; store.inspectorOpen = false">Build</button>
    </div>
  </div>
  <!-- Build Architecture Drawer (Stepped Mesopotamian SVG Cornice — matches Ref 2) -->
  <section v-if="!store.pendingPlantNodeId && store.gardenView === 'build'" class="pointer-events-none fixed bottom-[56px] left-0 right-0 z-30">
    <div class="pointer-events-auto relative mx-auto max-w-4xl ed-surface border-x-0 border-b-0 sm:border-x px-3 sm:px-5 pt-3 pb-2.5">
      <!-- Crisp Stepped Mesopotamian Gold Top Cornice SVG -->
      <svg
        viewBox="0 0 400 14"
        preserveAspectRatio="none"
        class="pointer-events-none absolute -top-[1px] inset-x-0 w-full h-[14px]"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M0 12 H10 V7 H18 V2 H382 V7 H390 V12 H400"
          stroke="var(--ed-gold)"
          stroke-opacity="0.65"
          stroke-width="1.2"
          vector-effect="non-scaling-stroke"
        />
      </svg>

      <div class="text-center mb-1.5">
        <div class="text-[11px] font-bold tracking-[0.16em] uppercase" style="color: var(--ed-text)">
          Build Architecture
        </div>
      </div>

      <div class="mb-2 flex items-center justify-between gap-2 text-xs border-b pb-2" style="border-color: var(--ed-border)">
        <div class="flex items-center gap-1.5">
          <button type="button" class="ed-btn !py-0.5 !px-2.5 !min-h-[28px] !text-[11px]" @click="store.exitGardenSubmode()">Done</button>
          <button type="button" class="ed-btn !py-0.5 !px-2.5 !min-h-[28px] !text-[11px]" @click="store.previewLayout()">Layouts ↻</button>
          <button
            type="button"
            class="ed-btn !py-0.5 !px-2.5 !min-h-[28px] !text-[11px]"
            :aria-pressed="store.activeBuildTool === 'expand'"
            :class="store.activeBuildTool === 'expand' ? 'ed-btn-lapis' : ''"
            @click="store.selectBuildTool('expand')"
          >
            Expand
          </button>
        </div>
        <div class="flex items-center gap-1.5">
          <button v-if="!store.simSpeed" type="button" class="ed-btn !py-0.5 !px-2.5 !min-h-[28px] !text-[11px]" aria-label="Advance one season" @click="store.stepSeason(1)">+1<span class="hidden min-[360px]:inline"> season</span></button>
        </div>
      </div>
      <div class="mb-1.5 flex items-center justify-between px-1">
        <span class="pointer-events-auto text-xs font-semibold" style="color: var(--ed-text)">
          {{ store.activeBuildTool === 'expand'
            ? 'Tap one plot or buy a batch'
            : store.activeBuildTool
              ? `Place ${store.activeBuildTool} · locked plots cost extra`
              : 'Select a plot or a block' }}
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
          Inspect
        </button>
      </div>

      <div v-if="store.activeBuildTool === 'expand'" class="pointer-events-auto ed-card flex items-center justify-between gap-3 p-3">
        <div class="text-sm">
          <strong>{{ store.worldStats.unlockedCount }} / 49 parcels</strong>
          <p class="text-xs" style="color: var(--ed-text-muted)">
            {{ plan.indices.length ? 'Highlighted plots' : plan.nextCost ? 'Next plot · ' + formatCost(plan.nextCost) : 'All plots unlocked' }}
          </p>
        </div>
        <button type="button" class="ed-btn ed-btn-lapis flex-col !gap-0 shrink-0" :disabled="!plan.indices.length" @click="store.autoExpand()">
          Auto-expand{{ plan.indices.length ? ' +' + plan.indices.length : '' }}
          <span v-if="plan.indices.length" class="text-xs font-normal">{{ plan.cost.stone }} stone · {{ plan.cost.pollen }} pollen</span>
        </button>
      </div>
      <div v-else class="pointer-events-auto flex items-stretch gap-2 overflow-x-auto pb-1">
        <!-- Modular Blocks Catalog -->
        <button
          v-for="block in buildCards"
          :key="block.id"
          :disabled="block.locked"
          :aria-pressed="store.activeBuildTool === block.id"
          type="button"
          class="ed-build-card relative shrink-0 w-[88px] py-2 px-2 flex flex-col items-center justify-between text-center"
          :class="[
            store.activeBuildTool === block.id ? 'ed-build-card-active' : '',
            block.locked ? 'opacity-65' : '',
          ]"
          @click="store.selectBuildTool(block.id)"
        >
          <span
            v-if="block.locked"
            class="absolute top-1.5 right-1.5 rounded-full px-1.5 py-0.5 text-[8.5px] font-bold"
            style="background: var(--ed-card-muted); color: var(--ed-text-muted)"
          >
            LVL 0{{ block.unlockLevel }}
          </span>
          <span
            v-else-if="store.activeBuildTool === block.id"
            class="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full"
            style="background: var(--ed-gem); border: 1.5px solid var(--ed-surface-solid)"
            aria-hidden="true"
          />
          <BlockIsoIcon :type="block.id" />
          <div class="text-[10px] font-bold uppercase tracking-[0.07em] mt-1 w-full truncate">
            {{ block.shortLabel }}
          </div>
          <div class="text-[10px] font-semibold font-mono-num" style="color: var(--ed-text-muted)">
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
import { BUILDABLE_BLOCK_LIST, MAX_ELEVATION } from '../../world/blocks.js';
import PlantCare from './PlantCare.vue';
import ShrineChemistry from './ShrineChemistry.vue';
import BlockIsoIcon from './BlockIsoIcon.vue';

const store = useStore();
const uiStore = useUiStore();

const plan = computed(() => store.expansionPlan);
const previewStats = computed(() => store.layoutPreview?.getStats());
function changeSeed(event) {
  const seed = event.target.valueAsNumber;
  if (Number.isInteger(seed) && seed >= 0 && seed <= 4294967295) store.previewLayout(seed);
  else event.target.value = store.layoutPreview.seed;
}
function changeScale(event) {
  const pct = event.target.valueAsNumber;
  if (Number.isFinite(pct) && store.layoutPreview) {
    store.previewLayout(store.layoutPreview.seed, pct / 100);
  }
}

const tile = computed(() => store.selectedTile);
const activeChapter = computed(() => store.cjmState.activeChapter);
const hasFreeGrove = computed(() => store.tilesView.some((t) => t.unlocked && t.blockType === 'grove' && !t.hasFlower));
const chapterCtaLabel = computed(() => {
  const ch = activeChapter.value;
  if (!ch) return '';
  if (ch.id === 'hanging-grandeur' && store.cjmProgress.parcelsUnlocked >= 1 && store.worldStats.season < 3) {
    return store.simSpeed ? '+1 Season' : 'Resume';
  }
  if (ch.step === 1 && !store.worldStats.plantedCount) {
    return hasFreeGrove.value ? 'Sow seed' : 'Build grove';
  }
  return ch.ctaLabel;
});

const buildCards = computed(() =>
  BUILDABLE_BLOCK_LIST.map((b) => ({
    ...b,
    locked: b.unlockLevel > store.sanctuaryLevel,
  })),
);

const unlockCost = computed(() => {
  const t = tile.value;
  if (!t) return { stone: 60, pollen: 0 };
  return store.ecosystemRef.parcelCost(t.index, store.worldStats.unlockedCount);
});

function romanTier(elev) {
  return ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][elev] || 'I';
}

function formatCost(cost) {
  const parts = [];
  if (cost.stone) parts.push(`${cost.stone}◆`);
  if (cost.pollen) parts.push(`${cost.pollen}✿`);
  return parts.join(' ');
}

function sowQuickFounder() {
  if (!tile.value) return;
  const pick = store.founderCatalog[(store.ecosystemRef.seed + tile.value.index + store.worldStats.season) % store.founderCatalog.length] || store.founderCatalog[0];
  store.sowFounderOnTile(pick.seedKey, tile.value.index);
}
</script>
