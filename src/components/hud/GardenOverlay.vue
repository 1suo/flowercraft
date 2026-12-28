<template>
  <!-- Layout Preview Bar -->
  <template v-if="store.layoutPreview">
    <div class="fixed top-[54px] z-30 inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[400px] ed-card px-3 py-2 flex items-center justify-between gap-2">
      <button
        type="button"
        class="ed-btn !px-2.5 !min-h-[32px]"
        :disabled="!previousLayouts.length"
        @click="previousLayout"
      >←</button>
      <label class="flex items-center gap-2 flex-1 min-w-0 text-xs font-semibold">
        <span style="color: var(--ed-text-muted)">Relief</span>
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          :value="Math.round(store.layoutScale * 100)"
          class="ed-slider flex-1 cursor-pointer"
          @change="changeScale"
        />
      </label>
      <button type="button" class="ed-btn !px-2.5 !min-h-[32px]" @click="shuffleLayout()">Shuffle ↻</button>
    </div>

    <div class="fixed bottom-[calc(62px+var(--ed-safe-bottom))] inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[400px] ed-card px-3 py-2.5 z-30 space-y-2">
      <div class="text-xs text-center" :style="{ color: tooFewGroves ? 'var(--ed-danger)' : 'var(--ed-text-muted)' }">
        {{ tooFewGroves
          ? `Needs ${store.worldStats.plantedCount} beds (has ${previewStats.groveCount}) — Shuffle again`
          : `${previewStats.groveCount} beds · ${previewStats.irrigatedGroveCount} watered · Plants kept` }}
      </div>
      <div class="flex gap-2">
        <button type="button" class="ed-btn !min-h-[36px]" @click="store.layoutPreview = null">Cancel</button>
        <button
          type="button"
          class="ed-btn ed-btn-lapis flex-1 !min-h-[36px]"
          :disabled="tooFewGroves"
          @click="store.generateNewProceduralWorld()"
        >
          Apply Layout
        </button>
      </div>
    </div>
  </template>

  <!-- Main Garden HUD -->
  <template v-else>
    <!-- 1. Compact Floating Goal Pill (only shown during Starter Steps or when a Goal Reward is ready!) -->
    <div
      v-if="topGoal && !store.pendingPlantNodeId && store.gardenView !== 'build'"
      class="pointer-events-none fixed top-[54px] inset-x-2 z-30 flex justify-center"
    >
      <div
        class="pointer-events-auto ed-surface rounded-full pl-3 pr-1.5 py-1 flex items-center gap-2 shadow-sm max-w-[420px]"
        :style="topGoal.claimable ? { borderColor: 'var(--ed-gold)' } : {}"
      >
        <span
          class="h-2 w-2 rounded-full shrink-0"
          :style="{ background: topGoal.claimable ? 'var(--ed-gold)' : 'var(--ed-emerald)' }"
        />
        <span class="text-xs font-semibold truncate">{{ topGoal.label }}</span>
        <button
          v-if="topGoal.claimable"
          type="button"
          class="ed-btn ed-btn-gold !rounded-full !py-0.5 !px-2.5 !min-h-[26px] !text-[11px] shrink-0"
          @click="store.claimRoyalCommission(topGoal.id)"
        >
          Claim +{{ topGoal.stone }}◆
        </button>
        <button
          v-else
          type="button"
          class="ed-btn ed-btn-lapis !rounded-full !py-0.5 !px-2.5 !min-h-[26px] !text-[11px] shrink-0"
          @click="store.followChapter(topGoal.item)"
        >
          {{ topGoal.cta }} →
        </button>
      </div>
    </div>

    <!-- Planting Banner -->
    <div
      v-if="store.pendingPlantNodeId"
      class="pointer-events-auto fixed top-[54px] inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[390px] z-40 ed-card px-3 py-2 flex items-center justify-between gap-2"
      style="border-color: var(--ed-emerald)"
    >
      <span class="text-xs font-bold truncate">
        {{ hasFreeGrove ? `Tap an empty Grove to plant ${pendingSpecimenName}` : 'No empty Grove — build one first' }}
      </span>
      <div class="flex gap-1.5 shrink-0">
        <button
          v-if="!hasFreeGrove"
          type="button"
          class="ed-btn ed-btn-lapis !py-1 !px-2.5 !min-h-[30px] !text-xs"
          @click="store.beginBuildingGroveFromPlanting()"
        >
          + Grove
        </button>
        <button
          type="button"
          class="ed-btn !py-1 !px-2.5 !min-h-[30px] !text-xs"
          @click="store.pendingPlantNodeId = null"
        >
          Cancel
        </button>
      </div>
    </div>

    <!-- 2. Bottom Context Sheet (ONE active context at a time) -->
    <PlantCare v-if="store.caring" />

    <ShrineChemistry v-else-if="store.controllingShrine" />

    <!-- Selected Empty Grove, Terrace Block, or Locked Plot -->
    <section
      v-else-if="tile && store.inspectorOpen && !store.pendingPlantNodeId && store.gardenView !== 'build'"
      class="context-sheet"
      aria-label="Selected tile"
    >
      <div class="ed-card p-3 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <BlockIsoIcon :type="tile.unlocked ? tile.blockType : 'expand'" size="xs" />
            <div class="min-w-0">
              <strong class="text-xs sm:text-sm font-bold block truncate">
                {{ tile.unlocked ? tile.def.name : 'Locked Plot' }}
              </strong>
              <span v-if="tile.unlocked" class="text-[11px]" :style="{ color: tile.irrigation >= 0.38 ? 'var(--ed-water)' : 'var(--ed-text-muted)' }">
                💧 {{ Math.round(tile.irrigation * 100) }}% water · ☀ {{ Math.round(tile.sunlight * 100) }}% sun
                <template v-if="microclimateTag"> · {{ microclimateTag }}</template>
              </span>
            </div>
          </div>
          <button type="button" class="icon-btn" aria-label="Close" @click="store.inspectorOpen = false">×</button>
        </div>

        <!-- Empty Grove: Pick Saved Plant or Forage Wild Seed -->
        <template v-if="tile.unlocked && tile.blockType === 'grove'">
          <div v-if="store.lineages.length" class="flex items-center gap-1.5 overflow-x-auto ed-scroll-x pb-0.5">
            <button
              v-for="lin in store.lineages.slice(0, 8)"
              :key="lin.nodeId"
              type="button"
              class="seed-chip shrink-0"
              @click="store.plantLineageOnTile(lin.nodeId, tile.index)"
            >
              <span>{{ lin.name }}</span>
              <span class="opacity-60 font-mono-num">G{{ lin.generation }}</span>
            </button>
          </div>

          <button
            type="button"
            class="ed-btn ed-btn-lapis w-full !min-h-[38px]"
            :disabled="!store.canAfford(store.forageSeedCost)"
            @click="store.forageWildSeed({ plantOnTileIndex: tile.index })"
          >
            ✦ Plant Wild Seed · {{ store.forageSeedCost.freeRescue ? 'Free' : `${store.forageSeedCost.pollen}✿` }}
          </button>

          <p v-if="tile.irrigation >= 0.38" class="text-[11px] text-center" style="color: var(--ed-text-muted)">
            Or leave empty — wet beds catch wild bee seedlings on even seasons.
          </p>
        </template>

        <!-- Other Unlocked Terrace / Block -->
        <template v-else-if="tile.unlocked">
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              v-if="tile.blockType === 'plaza'"
              type="button"
              class="ed-btn ed-btn-lapis !py-1 !px-3 !min-h-[34px] flex-1"
              @click="openBuildMode()"
            >
              Build Here
            </button>
            <button
              v-else
              type="button"
              class="ed-btn !py-1 !px-2.5 !min-h-[34px]"
              @click="store.rotateSelectedBlock()"
            >
              ↻ Rotate
            </button>
            <button
              type="button"
              class="ed-btn !py-1 !px-2.5 !min-h-[34px]"
              :disabled="tile.elevation <= 0 || !canAffordSculpt"
              @click="store.sculptSelectedElevation(-1)"
            >
              ▼ 20◆
            </button>
            <button
              type="button"
              class="ed-btn !py-1 !px-2.5 !min-h-[34px]"
              :disabled="tile.elevation >= MAX_ELEVATION || !canAffordSculpt"
              @click="store.sculptSelectedElevation(1)"
            >
              ▲ 20◆
            </button>
            <button
              v-if="tile.blockType !== 'plaza' && !isLastShrine"
              type="button"
              class="ed-btn ed-btn-danger !py-1 !px-2.5 !min-h-[34px] ml-auto"
              @click="store.clearTileBlock(tile.index)"
            >
              ✕ Clear
            </button>
          </div>
        </template>

        <!-- Locked Outer Plot -->
        <template v-else>
          <div class="flex gap-1.5">
            <button
              type="button"
              class="ed-btn ed-btn-gold !min-h-[36px] flex-1"
              @click="store.unlockSelectedParcel(tile.index)"
            >
              Unlock Plot · {{ formatCost(unlockCost) }}
            </button>
            <button
              v-if="plan.indices.length > 1"
              type="button"
              class="ed-btn ed-btn-lapis !min-h-[36px]"
              @click="store.autoExpand()"
            >
              +{{ plan.indices.length }} · {{ formatCost(plan.cost) }}
            </button>
          </div>
        </template>
      </div>
    </section>

    <!-- 3. Clean Unselected Floating Trigger (Unobstructed 3D Garden!) -->
    <div
      v-else-if="!store.pendingPlantNodeId && store.gardenView !== 'build'"
      class="pointer-events-none fixed z-30 bottom-[calc(64px+var(--ed-safe-bottom))] inset-x-2 flex justify-center"
    >
      <div class="pointer-events-auto ed-surface rounded-full p-1 flex items-center gap-1 shadow-md">
        <button type="button" class="fab-btn fab-btn-primary" @click="openBuildMode()">
          <span>🏗</span>
          <span>Build</span>
        </button>
        <button type="button" class="fab-btn" title="Try a new terrace layout" @click="store.previewLayout()">
          <span>↻</span>
          <span>Layout</span>
        </button>
      </div>
    </div>

    <!-- 4. Clean 2-Row Build Bar (7 Blocks + 5 Terrain Tools) -->
    <section
      v-if="!store.pendingPlantNodeId && store.gardenView === 'build'"
      class="pointer-events-none fixed bottom-[calc(58px+var(--ed-safe-bottom))] inset-x-0 z-30 flex justify-center px-2"
      aria-label="Build toolbar"
    >
      <div ref="dock" class="pointer-events-auto w-[min(calc(100vw-12px),640px)] ed-surface rounded-2xl border p-2.5 shadow-lg space-y-1.5">
        <!-- 1-Line Caption + Undo + Done -->
        <div class="flex items-center justify-between gap-2 px-0.5">
          <div class="text-xs truncate min-w-0 flex-1">
            <template v-if="selectedBuildDef">
              <strong>{{ selectedBuildDef.name }}</strong>
              <span style="color: var(--ed-text-muted)"> · {{ selectedBuildDef.locked ? `Unlocks at Lv ${selectedBuildDef.unlockLevel}` : selectedBuildDef.effect }}</span>
            </template>
            <template v-else-if="store.activeBuildTool === 'expand' && plan.indices.length">
              <button type="button" class="ed-btn ed-btn-gold !py-0.5 !px-2.5 !min-h-[26px] !text-xs" @click="store.autoExpand()">
                Unlock +{{ plan.indices.length }} Plots · {{ formatCost(plan.cost) }}
              </button>
            </template>
            <template v-else>
              <span style="color: var(--ed-text-muted)">{{ activeBrushHint }}</span>
            </template>
          </div>

          <div class="flex items-center gap-1 shrink-0">
            <button
              type="button"
              class="mini-btn"
              :disabled="!store.canUndoBuild"
              title="Undo (Z)"
              @click="store.undoLastBuild()"
            >↩ Undo</button>
            <button
              type="button"
              class="mini-btn mini-btn-done"
              @click="store.exitGardenSubmode()"
            >Done</button>
          </div>
        </div>

        <!-- Row 1: 7 Progressive Blocks -->
        <div class="grid grid-cols-7 gap-1" role="group" aria-label="Blocks">
          <button
            v-for="(block, index) in buildCards"
            :key="block.id"
            type="button"
            class="slot-btn"
            :class="{ 'slot-btn-on': store.activeBuildTool === block.id, 'opacity-45': block.locked }"
            :title="`${block.name} · ${block.locked ? 'Lv ' + block.unlockLevel : formatCost(block.cost)}`"
            @click="store.selectBuildTool(block.id)"
          >
            <BlockIsoIcon :type="block.id" size="xs" />
            <span class="truncate max-w-full px-0.5">{{ block.shortName }}</span>
            <small :style="{ color: block.locked ? 'var(--ed-gold)' : (block.affordable ? 'var(--ed-text-muted)' : 'var(--ed-danger)') }">
              {{ block.locked ? `Lv ${block.unlockLevel}` : formatCost(block.cost) }}
            </small>
          </button>
        </div>

        <!-- Row 2: Terrain & Parcel Tools -->
        <div class="flex items-center gap-1">
          <button
            v-for="tool in terrainTools"
            :key="tool.id"
            type="button"
            class="tool-pill flex-1"
            :class="{ 'slot-btn-on': store.activeBuildTool === tool.id }"
            @click="store.selectBuildTool(tool.id)"
          >
            <span>{{ tool.icon }}</span>
            <span>{{ tool.label }}</span>
          </button>
        </div>
      </div>
    </section>
  </template>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { getBlockDef, MAX_ELEVATION } from '../../world/blocks.js';
import BlockIsoIcon from './BlockIsoIcon.vue';
import PlantCare from './PlantCare.vue';
import ShrineChemistry from './ShrineChemistry.vue';

const store = useStore();
const uiStore = useUiStore();

const dock = ref(null);
const emit = defineEmits(['dockHeight']);
watch(dock, (el, _, cleanup) => {
  if (!el) return;
  const obs = new ResizeObserver(() => emit('dockHeight', el.offsetHeight));
  obs.observe(el);
  cleanup(() => obs.disconnect());
});

const slots = [
  ['grove', 'Grove', 'Plant bed (or wet Nursery Bed)'],
  ['aqueduct', 'Channel', 'Carries spring water downhill'],
  ['apiary', 'Apiary', 'Bees gather Pollen & sprout seeds'],
  ['sluice', 'Sluice', 'Waterfall mist + 75% nutrient flow'],
  ['shrine', 'Shrine', 'Second spring to blend streams'],
  ['pillar', 'Sun Pillar', '+22% light on nearby beds'],
  ['pavilion', 'Pavilion', 'Cool shade + 20% moisture'],
];

const buildCards = computed(() => slots.map(([id, shortName, effect]) => {
  const block = getBlockDef(id);
  return {
    ...block,
    shortName,
    effect,
    locked: block.unlockLevel > store.sanctuaryLevel,
    affordable: store.canAfford(block.cost),
  };
}));

const terrainTools = computed(() => {
  const base = [
    { id: 'raise', icon: '▲', label: 'Raise 20◆' },
    { id: 'lower', icon: '▼', label: 'Lower 20◆' },
    { id: 'rotate', icon: '↻', label: 'Rotate' },
    { id: 'clear', icon: '✕', label: 'Clear' },
    { id: 'expand', icon: '+', label: 'Expand' },
  ];
  if (store.sanctuaryLevel >= 6) {
    base.splice(4, 0, { id: 'skybridge', icon: '⇪', label: 'Deck 65◆' });
  }
  return base;
});

const selectedBuildDef = computed(() => buildCards.value.find((b) => b.id === store.activeBuildTool) || null);

const activeBrushHint = computed(() => {
  switch (store.activeBuildTool) {
    case 'raise': return 'Tap a terrace to raise +1 level (20◆)';
    case 'lower': return 'Tap a terrace to lower -1 level (20◆)';
    case 'rotate': return 'Tap a block to rotate 90° (Free)';
    case 'clear': return 'Tap a block to clear (50%◆ refund)';
    case 'skybridge': return 'Tap a terrace to build an upper Sky Deck (65◆)';
    case 'expand': return `${store.worldStats.unlockedCount}/49 plots unlocked · Tap outer plots to buy`;
    default: return 'Pick a block or tool, then tap a terrace';
  }
});

// Only show top goal pill during the 5 starter steps OR when a Royal Goal reward is ready to claim!
const topGoal = computed(() => {
  const claim = store.cjmState.claimableCommission;
  if (claim) {
    return {
      id: claim.id,
      label: `Goal Ready: ${claim.title}`,
      stone: claim.reward.stone,
      claimable: true,
      item: claim,
    };
  }
  const ch = store.cjmState.activeChapter;
  if (ch) {
    return {
      id: ch.id,
      label: `${ch.step}/5 · ${ch.statusHint || ch.title}`,
      cta: ch.ctaLabel,
      claimable: false,
      item: ch,
    };
  }
  return null;
});

const tile = computed(() => store.selectedTile);
const plan = computed(() => store.expansionPlan);
const previewStats = computed(() => store.layoutPreview?.getStats() || { groveCount: 0, irrigatedGroveCount: 0 });
const tooFewGroves = computed(() => previewStats.value.groveCount < store.worldStats.plantedCount);
const hasFreeGrove = computed(() => store.tilesView.some((t) => t.unlocked && t.blockType === 'grove' && !t.hasFlower));
const pendingSpecimenName = computed(() => store.lineages.find((l) => l.nodeId === store.pendingPlantNodeId)?.name || 'Plant');
const canAffordSculpt = computed(() => store.canAfford({ stone: 20, pollen: 0 }));
const isLastShrine = computed(() => tile.value?.blockType === 'shrine' && store.unlockedShrines.length <= 1);
const unlockCost = computed(() => tile.value ? store.ecosystemRef.parcelCost(tile.value.index, store.worldStats.unlockedCount) : { stone: 60, pollen: 0 });

const microclimateTag = computed(() => {
  const t = tile.value;
  if (!t?.unlocked) return '';
  const tags = [];
  const sunD = Math.round((t.microclimate?.sunDelta || 0) * 100);
  const moistD = Math.round((t.microclimate?.moistureDelta || 0) * 100);
  if (sunD) tags.push(`${sunD > 0 ? '+' : ''}${sunD}% sun`);
  if (moistD > 0) tags.push(`+${moistD}% moist`);
  return tags.join(' · ');
});

function formatCost(cost) {
  if (!cost) return 'Free';
  const p = [];
  if (cost.stone) p.push(`${cost.stone}◆`);
  if (cost.pollen) p.push(`${cost.pollen}✿`);
  return p.join(' ') || 'Free';
}

function openBuildMode() {
  store.gardenView = 'build';
  store.inspectorOpen = false;
  if (!store.activeBuildTool) store.selectBuildTool('grove');
}

const previousLayouts = ref([]);
watch(() => store.layoutPreview, (p) => { if (!p) previousLayouts.value = []; });

function shuffleLayout(seed) {
  if (store.layoutPreview) {
    previousLayouts.value.push({ seed: store.layoutPreview.seed, scale: store.layoutScale });
    if (previousLayouts.value.length > 12) previousLayouts.value.shift();
  }
  store.previewLayout(seed);
}

function previousLayout() {
  const prior = previousLayouts.value.pop();
  if (prior) store.previewLayout(prior.seed, prior.scale);
}

function changeScale(event) {
  const pct = event.target.valueAsNumber;
  if (Number.isFinite(pct) && store.layoutPreview) {
    store.previewLayout(store.layoutPreview.seed, pct / 100);
  }
}

function onKeyDown(event) {
  if (
    uiStore.activeScreen !== 'garden'
    || store.caring
    || store.controllingShrine
    || store.pendingPlantNodeId
    || uiStore.menuOpen
    || uiStore.stoneMenuOpen
    || event.defaultPrevented
    || event.repeat
    || event.target?.closest?.('input, textarea, select')
  ) return;
  if (store.layoutPreview) {
    if (event.code === 'Escape') { store.layoutPreview = null; event.preventDefault(); }
    return;
  }
  if (event.code === 'KeyB' && !event.ctrlKey && !event.metaKey) {
    if (store.gardenView === 'build') store.exitGardenSubmode();
    else openBuildMode();
    event.preventDefault();
    return;
  }
  if (store.gardenView !== 'build') return;
  if (event.code === 'KeyZ' && store.canUndoBuild) store.undoLastBuild();
  else if (event.ctrlKey || event.metaKey) return;
  else if (event.code === 'Escape') store.exitGardenSubmode();
  else if (event.code === 'KeyR') store.selectBuildTool('rotate');
  else if (/^Digit[1-7]$/.test(event.code)) {
    const card = buildCards.value[Number(event.code.slice(-1)) - 1];
    if (card) store.selectBuildTool(card.id);
  } else return;
  event.preventDefault();
}

onMounted(() => window.addEventListener('keydown', onKeyDown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown));
</script>

<style scoped>
.context-sheet {
  position: fixed;
  bottom: calc(62px + var(--ed-safe-bottom));
  left: 50%;
  transform: translateX(-50%);
  width: min(calc(100vw - 16px), 410px);
  z-index: 30;
}

.icon-btn {
  height: 30px;
  width: 30px;
  border-radius: 8px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  flex-shrink: 0;
}

.seed-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  height: 32px;
  padding: 0 0.65rem;
  border-radius: 8px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}

.seed-chip:hover {
  border-color: var(--ed-emerald);
}

.fab-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  height: 36px;
  padding: 0 0.9rem;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: var(--ed-text);
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}

.fab-btn-primary {
  background: var(--ed-emerald);
  color: #ffffff;
}

:global([data-theme='dark']) .fab-btn-primary {
  color: #06180d;
}

.slot-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  min-height: 54px;
  padding: 3px 1px;
  border-radius: 9px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
}

.slot-btn small {
  font-size: 9.5px;
  font-weight: 600;
}

.tool-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  height: 32px;
  border-radius: 8px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.slot-btn-on {
  border-color: var(--ed-emerald);
  background: var(--ed-emerald-tint);
  color: var(--ed-emerald);
}

.mini-btn {
  height: 28px;
  padding: 0 0.6rem;
  border-radius: 7px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card);
  color: var(--ed-text);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.mini-btn-done {
  border-color: var(--ed-border-strong);
  background: var(--ed-card-muted);
}
</style>
