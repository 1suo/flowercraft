<template>
  <!-- Layout Preview Controls -->
  <template v-if="store.layoutPreview">
    <div class="fixed top-[56px] z-30 left-1/2 -translate-x-1/2 w-[min(94vw,380px)] ed-card p-3">
      <div class="flex items-center justify-between gap-2 text-xs font-bold">
        <label class="flex items-center gap-1.5">
          <span>Seed</span>
          <input
            aria-label="Layout seed"
            class="rounded-lg w-24 px-2 py-1 bg-transparent border font-mono-num"
            style="border-color: var(--ed-border-strong)"
            type="number"
            min="0"
            max="4294967295"
            :value="store.layoutPreview.seed"
            @change="changeSeed"
          />
        </label>
        <button type="button" class="ed-btn !py-1 !px-2.5" @click="store.previewLayout()">Shuffle ↻</button>
      </div>
      <p class="mt-1.5 text-[11px]" style="color: var(--ed-text-muted)">
        {{ previewStats.groveCount }} groves ({{ previewStats.irrigatedGroveCount }} irrigated) · {{ previewStats.flowingWaterTiles }} water tiles
      </p>
    </div>

    <div class="fixed bottom-[60px] left-1/2 -translate-x-1/2 w-[min(94vw,380px)] ed-card p-3 z-30">
      <p class="text-xs mb-2.5" style="color: var(--ed-text-muted)">
        {{ previewStats.groveCount < store.worldStats.plantedCount
          ? 'Too few groves for your current plants. Shuffle to try another seed.'
          : 'Replaces terrain and resets outer unlocks. Planted specimens and lineages stay.' }}
      </p>
      <div class="flex justify-end gap-2">
        <button type="button" class="ed-btn !py-1.5" @click="store.layoutPreview = null">Cancel</button>
        <button
          type="button"
          class="ed-btn ed-btn-lapis !py-1.5"
          :disabled="previewStats.groveCount < store.worldStats.plantedCount"
          @click="store.generateNewProceduralWorld()"
        >
          Apply layout
        </button>
      </div>
    </div>
  </template>

  <template v-else>
    <!-- Top-Right Inspector or Milestone Guide -->
    <div v-if="!store.pendingPlantNodeId" class="pointer-events-none fixed top-[56px] right-3 z-30 w-[min(21rem,94vw)]">
      <div v-if="tile && store.inspectorOpen" class="pointer-events-auto ed-card px-3 py-2.5 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="text-xs font-extrabold truncate">
              {{ tile.unlocked ? (tile.hasFlower ? tile.flowerName : tile.def.name) : `Outer Parcel (${tile.x + 1},${tile.z + 1})` }}
            </div>
            <div v-if="tile.unlocked" class="text-[11px]" style="color: var(--ed-text-muted)">
              Tier {{ romanTier(tile.elevation) }} ·
              <span
                class="font-mono-num font-semibold"
                :style="{ color: tile.irrigation >= 0.45 ? 'var(--ed-lapis)' : 'var(--ed-terracotta)' }"
              >
                ◊ {{ Math.round(tile.irrigation * 100) }}%
              </span>
              <template v-if="tile.hasFlower">
                · G{{ tile.flowerGen }} · {{ tile.flowerSummary?.cellCount }} cells · {{ Math.round((tile.flowerSummary?.fitness?.score || 0) * 100) }}% vitality
              </template>
            </div>
          </div>
          <button
            type="button"
            class="ed-btn !py-0.5 !px-2 shrink-0"
            aria-label="Close inspector"
            @click="store.inspectorOpen = false"
          >
            ×
          </button>
        </div>

        <template v-if="tile.unlocked">
          <p v-if="!tile.hasFlower" class="text-[11px] leading-snug" style="color: var(--ed-text-muted)">
            {{ tile.def.description }}
          </p>

          <div class="flex flex-wrap gap-1.5">
            <template v-if="tile.hasFlower">
              <button
                type="button"
                class="ed-btn ed-btn-lapis !py-1 !px-2.5 !text-[11px] flex-1"
                @click="store.openTileInLab(tile.index)"
              >
                Open in Lab
              </button>
              <button
                type="button"
                class="ed-btn !py-1 !px-2 !text-[11px]"
                @click="store.togglePinTile(tile.index)"
              >
                {{ tile.pinned ? '★ Pinned' : '☆ Pin' }}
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
                Breed
              </button>
              <button
                type="button"
                class="ed-btn !py-1 !px-2 !text-[11px]"
                title="Clear to open terrace (15 Stone)"
                @click="store.buildBlockOnTile(tile.index, 'plaza')"
              >
                Clear (15◆)
              </button>
            </template>

            <template v-else>
              <button
                v-if="['stair', 'sluice', 'shrine', 'pavilion'].includes(tile.blockType)"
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
                ▲ +1 (20◆)
              </button>
              <button
                type="button"
                class="ed-btn !py-1 !px-2 !text-[11px]"
                :disabled="tile.elevation <= 0"
                @click="store.sculptSelectedElevation(-1)"
              >
                ▼ -1 (20◆)
              </button>
              <button
                v-if="tile.blockType !== 'plaza'"
                type="button"
                class="ed-btn !py-1 !px-2 !text-[11px]"
                @click="store.buildBlockOnTile(tile.index, 'plaza')"
              >
                Clear (15◆)
              </button>
            </template>
          </div>
        </template>

        <template v-else>
          <p class="text-[11px]" style="color: var(--ed-text-muted)">
            Unlock this outer parcel to build channels or groves.
          </p>
          <button
            type="button"
            class="ed-btn ed-btn-gold w-full !py-1.5 !text-xs"
            @click="store.unlockSelectedParcel(tile.index)"
          >
            Unlock ({{ formatCost(unlockCost) }})
          </button>
        </template>
      </div>

      <!-- Compact Guided Milestone Card -->
      <div
        v-else-if="activeChapter && !store.activeBuildTool"
        class="pointer-events-auto ed-card px-3 py-2 w-full flex items-center justify-between gap-2.5"
      >
        <div class="min-w-0">
          <div class="text-xs font-extrabold" style="color: var(--ed-lapis)">
            {{ activeChapter.step }}/{{ store.cjmState.totalChapters }} · {{ activeChapter.title }}
          </div>
          <div class="text-[11px] leading-snug mt-0.5" style="color: var(--ed-text-muted)">
            {{ activeChapter.subtitle }}
          </div>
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

    <!-- Planting Target Prompt -->
    <div
      v-if="store.pendingPlantNodeId"
      class="pointer-events-auto fixed top-[56px] right-3 max-w-[94vw] z-40 ed-card px-3.5 py-2 flex items-center gap-3"
    >
      <span class="text-xs font-bold" style="color: var(--ed-lapis)">
        {{ store.tilesView.some(t => t.unlocked && t.blockType === 'grove' && !t.hasFlower)
          ? 'Tap an outlined grove to plant.' : 'No empty grove available.' }}
      </span>
      <button type="button" class="ed-btn !py-1 !px-2.5 !text-xs" @click="store.pendingPlantNodeId = null">
        Cancel
      </button>
    </div>

    <!-- Bottom Build & Season Dock -->
    <section
      v-if="!store.pendingPlantNodeId"
      class="pointer-events-none fixed bottom-[54px] left-0 right-0 z-30 px-2.5 sm:px-5 pb-1.5"
    >
      <div class="mx-auto max-w-3xl">
        <div class="mb-1.5 flex items-center justify-between gap-2 px-0.5">
          <div v-if="!store.activeBuildTool" class="pointer-events-auto flex items-center gap-1.5">
            <button type="button" class="ed-btn !py-1 !px-2.5 !text-[11px]" @click="store.previewLayout()">
              Layouts
            </button>
            <button type="button" class="ed-btn !py-1 !px-2.5 !text-[11px]" @click="store.selectBuildTool('expand')">
              Expand
            </button>
            <button type="button" class="ed-btn !py-1 !px-2.5 !text-[11px]" @click="uiStore.menuOpen = true">
              {{ store.worldStats.mode }} ▾
            </button>
          </div>
          <div v-else class="pointer-events-auto flex items-center gap-2 ed-surface rounded-full px-3 py-1 text-[11px] font-bold">
            <span>{{ store.activeBuildTool === 'expand' ? 'Tap an outer parcel to unlock' : 'Tap an open terrace to build' }}</span>
            <button
              type="button"
              class="underline"
              style="color: var(--ed-lapis)"
              @click="store.selectBuildTool(null)"
            >
              Cancel
            </button>
          </div>

          <button
            type="button"
            class="pointer-events-auto ed-btn ed-btn-lapis !py-1 !px-3 !text-xs ml-auto"
            @click="store.stepSeason(1)"
          >
            Next season →
          </button>
        </div>

        <div class="pointer-events-auto flex items-stretch gap-1.5 overflow-x-auto pb-0.5">
          <button
            v-for="block in buildCards"
            :key="block.id"
            :disabled="block.locked"
            :aria-pressed="store.activeBuildTool === block.id"
            type="button"
            class="ed-build-card relative shrink-0 w-[76px] py-1.5 px-1.5 flex flex-col items-center justify-between text-center"
            :class="[
              store.activeBuildTool === block.id ? 'ed-build-card-active' : '',
              block.locked ? 'opacity-60' : '',
            ]"
            @click="store.selectBuildTool(block.id)"
          >
            <span
              v-if="block.locked"
              class="absolute top-1 right-1 rounded-full px-1.5 py-0.5 text-[8.5px] font-extrabold"
              style="background: var(--ed-card-muted); color: var(--ed-lapis)"
            >
              LV {{ block.unlockLevel }}
            </span>
            <BlockIsoIcon :type="block.id" />
            <div class="text-[9.5px] font-extrabold uppercase tracking-wider mt-0.5 truncate w-full">
              {{ block.shortLabel }}
            </div>
            <div class="text-[9px] font-semibold font-mono-num" style="color: var(--ed-text-muted)">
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
import { BUILDABLE_BLOCK_LIST, parcelUnlockCost } from '../../world/blocks.js';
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
  return ['I', 'II', 'III', 'IV'][elev] || 'I';
}

function formatCost(cost) {
  const parts = [];
  if (cost.stone) parts.push(`${cost.stone}◆`);
  if (cost.water) parts.push(`${cost.water}◊`);
  if (cost.flora) parts.push(`${cost.flora}✿`);
  return parts.join(' ');
}

function sowQuickFounder() {
  if (!tile.value) return;
  const pick = store.founderCatalog[(store.ecosystemRef.seed + tile.value.index + store.worldStats.season) % store.founderCatalog.length]
    || store.founderCatalog[0];
  store.sowFounderOnTile(pick.seedKey, tile.value.index);
}
</script>
