<template>
  <section v-if="tile && stats" class="plant-tools" aria-label="Selected plant care">
    <!-- Live Feeding Feedback Banner -->
    <Transition name="care-fade">
      <div
        v-if="response"
        class="ed-card px-3 py-1.5 text-xs font-semibold mb-2 text-center shadow-md"
        :style="{
          borderColor: responseOk ? 'var(--ed-emerald)' : 'var(--ed-terracotta)',
          color: responseOk ? 'var(--ed-emerald)' : 'var(--ed-terracotta)',
        }"
        role="status"
      >
        {{ response }}
      </div>
    </Transition>

    <div class="ed-card px-3 sm:px-3.5 py-2.5 sm:py-3 space-y-2.5 max-h-[calc(100dvh-116px-var(--ed-safe-bottom))] overflow-y-auto ed-scroll-y">
      <!-- Header: Switcher + Specimen Identity + Perennial Pin Toggle + Close -->
      <div class="flex items-center gap-1.5">
        <button
          v-if="plants.length > 1"
          type="button"
          class="ed-btn !p-0 h-8 w-8 text-base leading-none shrink-0"
          aria-label="Previous plant"
          @click="cycle(-1)"
        >
          ‹
        </button>

        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
            <strong class="font-display text-sm font-bold truncate">{{ tile.flowerName }}</strong>
            <span
              class="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold font-mono-num"
              style="background: var(--ed-emerald-tint); color: var(--ed-emerald)"
            >
              G{{ tile.flowerGen }}
            </span>
            <span
              v-if="isGuestStock"
              class="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold"
              style="background: var(--ed-card-muted); color: var(--ed-text-muted); border: 1px solid var(--ed-border)"
              title="Guest Stock — cross-breed in Lab to produce Sanctuary offspring"
            >
              Guest Stock
            </span>
            <button
              type="button"
              class="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold cursor-pointer border transition-colors"
              :style="tile.pinned
                ? { background: 'color-mix(in srgb, var(--ed-gold) 18%, transparent)', borderColor: 'var(--ed-gold)', color: 'var(--ed-gold)' }
                : { background: 'var(--ed-card-muted)', borderColor: 'var(--ed-border)', color: 'var(--ed-text-muted)' }"
              :aria-pressed="tile.pinned"
              :title="tile.pinned ? '★ Kept: safe perennial (never withers). Tap to allow natural turnover.' : '☆ Open: natural lifecycle & soil compost. Tap to keep perennial.'"
              @click="store.togglePinTile(tile.index)"
            >
              {{ tile.pinned ? '★ Kept' : '☆ Open' }}
            </button>
            <span v-if="plants.length > 1" class="text-[10.5px] font-mono-num shrink-0 ml-auto" style="color: var(--ed-text-muted)">
              {{ current + 1 }}/{{ plants.length }}
            </span>
          </div>
          <div class="text-[11px] truncate flex items-center gap-1.5" style="color: var(--ed-text-muted)">
            <span>{{ observables?.optics?.spectralLabel || stats.formLabel || 'Living Specimen' }}</span>
            <template v-if="observables?.biochemistry?.novelCount">
              <span>·</span>
              <span class="font-semibold" style="color: var(--ed-emerald)">
                ✦ {{ observables.biochemistry.novelCount }} de novo
              </span>
            </template>
            <template v-else-if="tile.effectiveSpringTitle">
              <span>· {{ tile.effectiveSpringTitle }}</span>
            </template>
          </div>
        </div>

        <button
          v-if="plants.length > 1"
          type="button"
          class="ed-btn !p-0 h-8 w-8 text-base leading-none shrink-0"
          aria-label="Next plant"
          @click="cycle(1)"
        >
          ›
        </button>
        <button
          type="button"
          class="ed-btn !p-0 h-8 w-8 text-sm leading-none shrink-0"
          aria-label="Return to garden"
          title="Close plant care"
          @click="closeCare"
        >
          ×
        </button>
      </div>

      <!-- Compact Emergent Observables & Vitality Meters -->
      <div class="grid grid-cols-4 gap-1.5 ed-card-muted px-2.5 py-2">
        <div class="leading-tight">
          <div class="text-[10px] font-semibold" style="color: var(--ed-text-muted)">Age / Cells</div>
          <div class="text-[11.5px] font-bold font-mono-num mt-0.5">{{ stats.age }}s · {{ stats.cellCount }}c</div>
        </div>
        <div class="leading-tight">
          <div class="text-[10px] font-semibold" style="color: var(--ed-text-muted)">Span</div>
          <div class="text-[11.5px] font-bold font-mono-num mt-0.5">
            {{ Math.round((observables?.spatial?.height || 0) * 100) }}cm
          </div>
        </div>
        <div class="leading-tight">
          <div class="flex items-center justify-between text-[10px] font-semibold" style="color: var(--ed-text-muted)">
            <span>Energy</span>
            <span class="font-mono-num" style="color: var(--ed-emerald)">{{ percent(stats.energy) }}</span>
          </div>
          <div class="mt-1.5 h-1.5 w-full rounded-full overflow-hidden" style="background: var(--ed-border)">
            <div
              class="h-full rounded-full transition-all duration-300"
              :style="{ width: percent(stats.energy), background: 'var(--ed-emerald)' }"
            />
          </div>
        </div>
        <div class="leading-tight">
          <div class="flex items-center justify-between text-[10px] font-semibold" style="color: var(--ed-text-muted)">
            <span>Water</span>
            <span class="font-mono-num" :style="{ color: tile.irrigation >= 0.45 ? 'var(--ed-water)' : 'var(--ed-terracotta)' }">
              {{ percent(tile.irrigation) }}
            </span>
          </div>
          <div class="mt-1.5 h-1.5 w-full rounded-full overflow-hidden" style="background: var(--ed-border)">
            <div
              class="h-full rounded-full transition-all duration-300"
              :style="{
                width: percent(tile.irrigation),
                background: tile.irrigation >= 0.45 ? 'var(--ed-water)' : 'var(--ed-terracotta)',
              }"
            />
          </div>
        </div>
      </div>

      <!-- Direct Booster Dose Row -->
      <div class="space-y-1">
        <div class="flex items-center justify-between px-0.5">
          <span class="ed-kicker">Direct Booster Dose</span>
          <span v-if="!canAffordFeed" class="text-[10.5px] font-semibold" style="color: var(--ed-terracotta)">
            Need {{ store.feedCost.pollen }} ✿ Pollen
          </span>
          <span v-else class="text-[10.5px]" style="color: var(--ed-text-muted)">
            {{ tile.irrigation >= 0.45 ? '+3◆/season upkeep active' : 'Irrigate >= 45% for +3◆/season' }}
          </span>
        </div>
        <div class="flex items-center gap-1.5 sm:gap-2">
          <span
            class="h-5 w-5 rounded-full shrink-0 border border-black/15 shadow-inner"
            :style="{ background: tint }"
            aria-hidden="true"
          />
          <select
            v-model="choice"
            aria-label="Spring compound"
            class="ed-card-muted rounded-lg px-2 sm:px-2.5 py-1.5 min-h-[38px] text-xs font-semibold outline-none flex-1 min-w-0 cursor-pointer"
            style="color: var(--ed-text)"
          >
            <option v-for="m in menu" :key="m.id" :value="m.id">
              {{ m.formula }} · {{ percent(m.traits.photosynthetic) }} photo
            </option>
          </select>
          <button
            type="button"
            class="ed-btn ed-btn-lapis !py-1.5 !px-3 !min-h-[38px] shrink-0 whitespace-nowrap"
            :disabled="!compound || !canAffordFeed"
            @click="feed"
          >
            <span>Tend</span>
            <span class="font-mono-num opacity-90">· {{ store.feedCost.pollen }}✿</span>
          </button>
        </div>
      </div>

      <!-- Unified Action Strip -->
      <div class="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t" style="border-color: var(--ed-border)">
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="ed-btn !py-1 !px-2.5 !min-h-[34px]"
            @click="store.openTileInLab(tile.index, { mode: 'breed' })"
          >
            <span>Breed in Lab</span>
          </button>
          <button
            v-if="feedingShrineIndex !== null"
            type="button"
            class="ed-btn !py-1 !px-2.5 !min-h-[34px]"
            title="Inspect the Shrine spring feeding this grove"
            @click="store.showShrine(feedingShrineIndex)"
          >
            <span>Shrine{{ isConfluence ? ` (${activeSourceCount})` : '' }}</span>
          </button>
          <button
            type="button"
            class="ed-btn !py-1 !px-2.5 !min-h-[34px]"
            @click="saveToLib"
          >
            {{ inLibrary ? '✓ Saved' : 'Save' }}
          </button>
        </div>

        <button
          type="button"
          class="ed-btn ed-btn-danger !py-1 !px-2.5 !min-h-[34px]"
          title="Remove plant and compost +12 Pollen"
          @click="removePlant"
        >
          {{ confirmRemove ? 'Confirm?' : 'Uproot +12✿' }}
        </button>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useStore } from '../../store/index.js';

const store = useStore();
const tile = computed(() => store.selectedTile);
const stats = computed(() => tile.value?.flowerSummary || null);
const observables = computed(() => store.selectedPlantObservables);
const activeSourceCount = computed(() => (tile.value?.shrineSources || []).filter((s) => s.weight >= 0.15).length);
const isConfluence = computed(() => activeSourceCount.value >= 2);
const feedingShrineIndex = computed(() => {
  const idx = tile.value?.shrineSources?.[0]?.tileIndex;
  return Number.isInteger(idx) ? idx : null;
});
const activeLineageRecord = computed(() => {
  const nid = store.selectedSpecimenSlot?.nodeId;
  return nid ? store.lineages.find((l) => l.nodeId === nid) || null : null;
});
const isGuestStock = computed(() => Boolean(activeLineageRecord.value?.guestStock));
const inLibrary = computed(() => {
  const hex = store.selectedSpecimenSlot?.flower?.genotype?.toHexString?.();
  return Boolean(hex && store.lineages.some((l) => l.genotypeHex === hex));
});
const canAffordFeed = computed(() => store.canAfford(store.feedCost));
const confirmRemove = ref(false);
const plants = computed(() => store.tilesView.filter((t) => t.hasFlower));
const current = computed(() => Math.max(0, plants.value.findIndex((t) => t.index === tile.value?.index)));
const menu = computed(() => (store.selectedSpecimenSlot?.flower?.context?.molecules || []).map((m) => m.chemical));
const choice = ref('');
const compound = computed(() => menu.value.find((m) => m.id === choice.value));
const response = ref('');
const responseOk = ref(true);
const percent = (value) => `${Math.round((Number(value) || 0) * 100)}%`;
const tint = computed(() => (
  compound.value
    ? `rgb(${compound.value.optics.rgb.map((v) => Math.round(255 * Math.sqrt(v))).join(',')})`
    : 'transparent'
));

let timeout;
let removeTimeout;
onBeforeUnmount(() => {
  clearTimeout(timeout);
  clearTimeout(removeTimeout);
});

watch(
  () => store.selectedSpecimenSlot?.flower,
  (flower) => {
    if (!flower) return;
    response.value = '';
    confirmRemove.value = false;
    choice.value = [...menu.value].sort((a, b) => b.traits.photosynthetic - a.traits.photosynthetic)[0]?.id || '';
  },
  { immediate: true },
);

function closeCare() {
  store.gardenView = 'garden';
  store.inspectorOpen = false;
}

function cycle(step) {
  const count = plants.value.length;
  if (count) store.showCare(plants.value[(current.value + step + count) % count].index);
}

function saveToLib() {
  if (tile.value) store.saveTileToLibrary(tile.value.index);
}

function removePlant() {
  if (!tile.value) return;
  if (!confirmRemove.value) {
    confirmRemove.value = true;
    clearTimeout(removeTimeout);
    removeTimeout = setTimeout(() => { confirmRemove.value = false; }, 3200);
    return;
  }
  confirmRemove.value = false;
  store.uprootTileSpecimen(tile.value.index);
}

function feed() {
  if (!compound.value) return;
  const ok = store.tendPlant(choice.value);
  responseOk.value = ok;
  response.value = ok
    ? `✓ Absorbed ${store.lastCare.accepted.toFixed(2)} units of ${compound.value.formula}`
    : 'No membrane uptake for this compound — try another species.';
  clearTimeout(timeout);
  timeout = setTimeout(() => { response.value = ''; }, 2600);
}
</script>

<style scoped>
.plant-tools {
  position: fixed;
  bottom: calc(62px + var(--ed-safe-bottom));
  left: 50%;
  transform: translateX(-50%);
  width: min(calc(100vw - 16px), 468px);
  max-width: calc(100vw - 16px);
  z-index: 30;
}

.care-fade-enter-active,
.care-fade-leave-active {
  transition: opacity 150ms ease, transform 150ms ease;
}

.care-fade-enter-from,
.care-fade-leave-to {
  opacity: 0;
  transform: translateY(4px);
}
</style>
