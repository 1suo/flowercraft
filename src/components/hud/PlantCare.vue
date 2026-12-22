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
      <!-- Header: Switcher + Specimen Identity + Close -->
      <div class="flex items-center gap-1.5">
        <button
          v-if="plants.length > 1"
          type="button"
          class="ed-btn !p-0 h-9 w-9 sm:h-8 sm:w-8 text-base leading-none shrink-0"
          aria-label="Previous plant"
          @click="cycle(-1)"
        >
          ‹
        </button>

        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 min-w-0">
            <strong class="font-display text-sm font-bold truncate">{{ tile.flowerName }}</strong>
            <span
              class="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold font-mono-num"
              style="background: var(--ed-emerald-tint); color: var(--ed-emerald)"
            >
              G{{ tile.flowerGen }}
            </span>
            <span
              v-if="tile.pinned"
              class="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold"
              style="background: color-mix(in srgb, var(--ed-gold) 18%, transparent); color: var(--ed-gold)"
              title="Protected keeper plant"
            >
              ★ Kept
            </span>
            <span v-if="plants.length > 1" class="text-[10.5px] font-mono-num shrink-0 ml-auto" style="color: var(--ed-text-muted)">
              {{ current + 1 }}/{{ plants.length }}
            </span>
          </div>
          <div class="text-[11px] truncate" style="color: var(--ed-text-muted)">
            {{ stats.formLabel || 'Living Specimen' }}
            <template v-if="tile.effectiveSpringTitle"> · {{ tile.effectiveSpringTitle }}</template>
          </div>
        </div>

        <button
          v-if="plants.length > 1"
          type="button"
          class="ed-btn !p-0 h-9 w-9 sm:h-8 sm:w-8 text-base leading-none shrink-0"
          aria-label="Next plant"
          @click="cycle(1)"
        >
          ›
        </button>
        <button
          type="button"
          class="ed-btn !p-0 h-9 w-9 sm:h-8 sm:w-8 text-sm leading-none shrink-0"
          aria-label="Return to garden"
          title="Close plant care"
          @click="store.gardenView = 'garden'"
        >
          ×
        </button>
      </div>

      <!-- Compact Vitality Meters: Age · Energy · Water -->
      <div class="grid grid-cols-3 gap-2 ed-card-muted px-2.5 py-2">
        <div class="leading-tight">
          <div class="text-[11px] font-semibold" style="color: var(--ed-text-muted)">Age</div>
          <div class="text-xs font-bold font-mono-num mt-0.5">{{ stats.age }} <span class="text-[10px] font-normal" style="color: var(--ed-text-muted)">steps</span></div>
        </div>
        <div class="leading-tight">
          <div class="flex items-center justify-between text-[11px] font-semibold" style="color: var(--ed-text-muted)">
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
          <div class="flex items-center justify-between text-[11px] font-semibold" style="color: var(--ed-text-muted)">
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

      <!-- Primary Compound Tending Row -->
      <div class="space-y-1">
        <div class="flex items-center justify-between px-0.5">
          <span class="ed-kicker">Offer Spring Compound</span>
          <span v-if="!canAffordFeed" class="text-[10.5px] font-semibold" style="color: var(--ed-terracotta)">
            Need {{ store.feedCost.pollen }} ✿ Pollen
          </span>
          <span v-else class="text-[10.5px]" style="color: var(--ed-text-muted)">
            Boosts energy &amp; growth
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
            class="ed-card-muted rounded-lg px-2 sm:px-2.5 py-1.5 min-h-[40px] text-xs font-semibold outline-none flex-1 min-w-0 cursor-pointer"
            style="color: var(--ed-text)"
          >
            <option v-for="m in menu" :key="m.id" :value="m.id">
              {{ m.name }} · {{ percent(m.traits.photosynthetic) }} light
            </option>
          </select>
          <button
            type="button"
            class="ed-btn ed-btn-lapis !py-1.5 !px-3 sm:!px-3.5 !min-h-[40px] shrink-0 whitespace-nowrap"
            :disabled="!compound || !canAffordFeed"
            @click="feed"
          >
            <span>Tend</span>
            <span class="font-mono-num opacity-90">· {{ store.feedCost.pollen }}✿</span>
          </button>
        </div>
      </div>

      <!-- Action Strip -->
      <div class="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t" style="border-color: var(--ed-border)">
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="ed-btn !py-1 !px-2.5 !min-h-[38px]"
            @click="store.openTileInLab(tile.index, { mode: 'ontogenesis' })"
          >
            <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 21V12Q12 4 3 4Q3 13 12 13M12 17Q12 8 21 8Q21 17 12 17" />
            </svg>
            <span>Lab</span>
          </button>
          <button
            v-if="feedingShrineIndex !== null"
            type="button"
            class="ed-btn !py-1 !px-2.5 !min-h-[38px]"
            title="Inspect the Shrine spring feeding this grove"
            @click="store.showShrine(feedingShrineIndex)"
          >
            <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 2.5C12 2.5 5.5 10 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10 12 2.5 12 2.5z" />
            </svg>
            <span>Shrine</span>
          </button>
        </div>

        <button
          type="button"
          class="ed-btn !py-1 !px-2.5 !min-h-[38px]"
          :class="{ 'border-[var(--ed-border-strong)]': more }"
          :aria-expanded="more"
          @click="more = !more"
        >
          <span>Manage</span>
          <span class="text-[10px] opacity-75" aria-hidden="true">{{ more ? '▴' : '▾' }}</span>
        </button>
      </div>

      <!-- Expandable Manage Row -->
      <div
        v-if="more"
        class="ed-card-muted p-2 flex flex-wrap items-center justify-between gap-1.5"
      >
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="ed-btn !py-1 !px-2.5 !min-h-[36px]"
            @click="saveToLib"
          >
            {{ inLibrary ? '✓ In Library' : 'Save to Library' }}
          </button>
          <button
            type="button"
            class="ed-btn !py-1 !px-2.5 !min-h-[36px]"
            :aria-pressed="tile.pinned"
            @click="store.togglePinTile(tile.index)"
          >
            {{ tile.pinned ? '★ Unpin' : '☆ Pin Keeper' }}
          </button>
        </div>
        <button
          type="button"
          class="ed-btn ed-btn-danger !py-1 !px-2.5 !min-h-[36px]"
          title="Remove plant and compost +12 Pollen"
          @click="removePlant"
        >
          {{ confirmRemove ? 'Tap again to remove' : 'Remove (+12 ✿)' }}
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
const canAffordFeed = computed(() => store.canAfford(store.feedCost));
const more = ref(false);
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
    ? `✓ Absorbed ${store.lastCare.accepted.toFixed(2)} units of ${compound.value.name}`
    : 'No uptake for this compound — try another option.';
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
  width: min(calc(100vw - 16px), 460px);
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
