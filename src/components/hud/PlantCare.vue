<template>
  <section v-if="tile && stats" class="plant-tools" aria-label="Selected plant">
    <div v-if="response" class="result ed-card px-3 py-1.5 text-xs font-semibold mb-2 text-center" role="status">
      {{ response }}
    </div>

    <div class="ed-card ed-ziggurat-top px-3 py-2.5 space-y-2">
      <!-- Header: Plant switcher + Telemetry + Close -->
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          class="ed-btn !p-0 h-8 w-8 text-base leading-none shrink-0"
          aria-label="Previous plant"
          v-if="plants.length > 1"
          @click="cycle(-1)"
        >
          ‹
        </button>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 min-w-0">
            <strong class="font-display text-sm font-bold truncate">{{ tile.flowerName }}</strong>
            <span v-if="plants.length > 1" class="text-[10px] font-mono-num shrink-0" style="color: var(--ed-text-muted)">
              {{ current + 1 }}/{{ plants.length }}
            </span>
          </div>
          <div class="text-[11px] font-mono-num truncate" style="color: var(--ed-text-muted)">
            Age {{ stats.age }} · Energy {{ percent(stats.energy) }}
          </div>
        </div>
        <button
          type="button"
          class="ed-btn !p-0 h-8 w-8 text-base leading-none shrink-0"
          aria-label="Next plant"
          v-if="plants.length > 1"
          @click="cycle(1)"
        >
          ›
        </button>
        <button
          type="button"
          class="ed-btn !p-0 h-8 w-8 text-sm leading-none shrink-0"
          aria-label="Return to garden"
          @click="store.gardenView = 'garden'"
        >
          ×
        </button>
      </div>

      <!-- Compound Feeding Row -->
      <div class="flex items-center gap-2">
        <span
          class="h-4 w-4 rounded-full shrink-0 border border-black/15"
          :style="{ background: tint }"
          aria-hidden="true"
        />
        <select
          v-model="choice"
          aria-label="Spring compound"
          class="ed-card-muted rounded-xl px-2 py-1.5 text-xs font-bold outline-none flex-1 min-w-0"
          style="color: var(--ed-text)"
        >
          <option v-for="m in menu" :key="m.id" :value="m.id">
            {{ m.name }} · {{ percent(m.traits.photosynthetic) }} light
          </option>
        </select>
        <button
          type="button"
          class="ed-btn ed-btn-lapis !py-1.5 !px-3 !text-xs shrink-0"
          :disabled="!compound || !store.canAfford(store.feedCost)"
          @click="feed"
        >
          Feed · {{ store.feedCost.pollen }} ✿
        </button>
      </div>

      <!-- Action Strip -->
      <div class="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t" style="border-color: var(--ed-border)">
        <div class="flex items-center gap-1.5">
          <button type="button" class="ed-btn" @click="store.openTileInLab(tile.index, {mode: 'ontogenesis'})">
            Open in lab
          </button>
          <button
            v-if="feedingShrineIndex !== null"
            type="button"
            class="ed-btn !py-1 !px-2 !text-[11px]"
            @click="store.showShrine(feedingShrineIndex)"
          >
            Shrine
          </button>
        </div>
        <button class="ed-btn" :aria-expanded="more" @click="more = !more">{{ more ? 'Less' : 'Manage' }}</button>
      </div>
      <div v-if="more" class="flex flex-wrap gap-2">
        <div class="flex gap-2">
          <button type="button" class="ed-btn !py-1 !px-2 !text-[11px]" @click="saveToLib">
            {{ inLibrary ? 'Saved' : 'Save seed' }}
          </button>
          <button
            type="button"
            class="ed-btn !py-1 !px-2 !text-[11px]"
            :aria-pressed="tile.pinned"
            @click="store.togglePinTile(tile.index)"
          >
            {{ tile.pinned ? 'Unpin' : 'Pin' }}
          </button>
        </div>
        <button
          type="button"
          class="ed-btn ed-btn-danger !py-1 !px-2 !text-[11px]"
          @click="removePlant"
        >
          {{ confirmRemove ? 'Confirm?' : 'Remove' }}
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
const feedingShrineIndex = computed(() => {
  const idx = tile.value?.shrineSources?.[0]?.tileIndex;
  return Number.isInteger(idx) ? idx : null;
});
const inLibrary = computed(() => {
  const hex = store.selectedSpecimenSlot?.flower?.genotype?.toHexString?.();
  return Boolean(hex && store.lineages.some((l) => l.genotypeHex === hex));
});
const more = ref(false);
const confirmRemove = ref(false);
const plants = computed(() => store.tilesView.filter((t) => t.hasFlower));
const current = computed(() => Math.max(0, plants.value.findIndex((t) => t.index === tile.value?.index)));
const menu = computed(() => (store.selectedSpecimenSlot?.flower?.context?.molecules || []).map((m) => m.chemical));
const choice = ref('');
const compound = computed(() => menu.value.find((m) => m.id === choice.value));
const response = ref('');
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
    more.value = false;
    confirmRemove.value = false;
    choice.value = [...menu.value].sort((a, b) => b.traits.photosynthetic - a.traits.photosynthetic)[0]?.id || '';
  },
  { immediate: true },
);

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
    removeTimeout = setTimeout(() => { confirmRemove.value = false; }, 3000);
    return;
  }
  confirmRemove.value = false;
  store.uprootTileSpecimen(tile.value.index);
}

function feed() {
  if (!compound.value) return;
  response.value = store.tendPlant(choice.value)
    ? `Absorbed ${store.lastCare.accepted.toFixed(2)} units of ${compound.value.name}`
    : 'No uptake. Try another compound.';
  clearTimeout(timeout);
  timeout = setTimeout(() => { response.value = ''; }, 2500);
}
</script>

<style scoped>
.plant-tools {
  position: fixed;
  bottom: 60px;
  left: 50%;
  transform: translateX(-50%);
  width: min(95vw, 460px);
  z-index: 30;
}
</style>
