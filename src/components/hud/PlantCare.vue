<template>
  <section v-if="tile && stats" class="care-sheet" aria-label="Plant care">
    <div
      v-if="feedback"
      class="ed-card px-3 py-1.5 text-xs font-semibold mb-1.5 text-center"
      :style="{ color: feedbackOk ? 'var(--ed-emerald)' : 'var(--ed-terracotta)' }"
      role="status"
    >
      {{ feedback }}
    </div>

    <div class="ed-card p-3 space-y-2.5">
      <!-- Row 1: Plant Name, Keep/Wild Toggle & Close -->
      <div class="flex items-center gap-1.5">
        <button
          v-if="plants.length > 1"
          type="button"
          class="icon-btn"
          aria-label="Previous plant"
          @click="cycle(-1)"
        >‹</button>

        <div class="min-w-0 flex-1 flex items-center gap-1.5 flex-wrap">
          <strong class="font-display text-sm font-bold truncate">{{ tile.flowerName }}</strong>
          <span class="badge-green font-mono-num">G{{ tile.flowerGen }}</span>
          <span v-if="isGuestStock" class="badge-muted" title="Imported plant — breed in Lab to make it yours">Guest</span>
          <button
            type="button"
            class="pin-btn"
            :class="{ 'pin-btn-kept': tile.pinned }"
            :title="tile.pinned ? 'Kept forever — tap to let it age & enrich soil' : 'Wild lifecycle — tap to keep forever'"
            @click="store.togglePinTile(tile.index)"
          >
            {{ tile.pinned ? '★ Kept' : '☆ Wild' }}
          </button>
        </div>

        <button
          v-if="plants.length > 1"
          type="button"
          class="icon-btn"
          aria-label="Next plant"
          @click="cycle(1)"
        >›</button>
        <button
          type="button"
          class="icon-btn"
          aria-label="Close"
          @click="closeCare"
        >×</button>
      </div>

      <!-- Row 2: Simple Health & Water Bars -->
      <div class="grid grid-cols-2 gap-2.5 ed-card-muted px-2.5 py-2 text-[11px]">
        <div>
          <div class="flex justify-between font-semibold">
            <span style="color: var(--ed-text-muted)">Health</span>
            <span class="font-mono-num">{{ pct(stats.energy) }}</span>
          </div>
          <div class="bar-track mt-1">
            <div class="bar-fill" :style="{ width: pct(stats.energy), background: 'var(--ed-emerald)' }" />
          </div>
        </div>
        <div>
          <div class="flex justify-between font-semibold">
            <span style="color: var(--ed-text-muted)">Water</span>
            <span class="font-mono-num" :style="{ color: tile.irrigation >= 0.35 ? 'var(--ed-water)' : 'var(--ed-terracotta)' }">
              {{ pct(tile.irrigation) }}
            </span>
          </div>
          <div class="bar-track mt-1">
            <div
              class="bar-fill"
              :style="{
                width: pct(tile.irrigation),
                background: tile.irrigation >= 0.35 ? 'var(--ed-water)' : 'var(--ed-terracotta)',
              }"
            />
          </div>
        </div>
      </div>

      <!-- Row 3: 1-Tap Actions (Zero Chemical Dropdowns) -->
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          class="ed-btn ed-btn-lapis !py-1.5 !px-3 !min-h-[38px] flex-1"
          :disabled="!canAffordFeed"
          @click="boostPlant"
        >
          ✦ Boost · {{ store.feedCost.pollen }}✿
        </button>

        <button
          type="button"
          class="ed-btn !py-1.5 !px-3 !min-h-[38px] flex-1"
          @click="store.openTileInLab(tile.index, { mode: 'breed' })"
        >
          Breed
        </button>

        <button
          v-if="feedingShrineIndex !== null"
          type="button"
          class="ed-btn !py-1.5 !px-2.5 !min-h-[38px]"
          title="Tune the spring watering this bed"
          @click="store.showShrine(feedingShrineIndex)"
        >
          💧
        </button>

        <button
          type="button"
          class="ed-btn ed-btn-danger !py-1.5 !px-2.5 !min-h-[38px]"
          title="Remove plant and compost +12 Pollen"
          @click="removePlant"
        >
          {{ confirmRemove ? 'Sure?' : '🗑 +12✿' }}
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
const plants = computed(() => store.tilesView.filter((t) => t.hasFlower));
const current = computed(() => Math.max(0, plants.value.findIndex((t) => t.index === tile.value?.index)));
const canAffordFeed = computed(() => store.canAfford(store.feedCost));

const feedingShrineIndex = computed(() => {
  const idx = tile.value?.shrineSources?.[0]?.tileIndex;
  return Number.isInteger(idx) ? idx : null;
});

const isGuestStock = computed(() => {
  const nid = store.selectedSpecimenSlot?.nodeId;
  return Boolean(nid && store.lineages.find((l) => l.nodeId === nid)?.guestStock);
});

const confirmRemove = ref(false);
const feedback = ref('');
const feedbackOk = ref(true);
const pct = (v) => `${Math.round((Number(v) || 0) * 100)}%`;

let fbTimer = null;
let rmTimer = null;
onBeforeUnmount(() => {
  clearTimeout(fbTimer);
  clearTimeout(rmTimer);
});

watch(() => store.selectedSpecimenSlot?.flower, () => {
  feedback.value = '';
  confirmRemove.value = false;
});

function closeCare() {
  store.gardenView = 'garden';
  store.inspectorOpen = false;
}

function cycle(step) {
  const n = plants.value.length;
  if (n) store.showCare(plants.value[(current.value + step + n) % n].index);
}

function boostPlant() {
  const ok = store.tendPlant();
  feedbackOk.value = ok;
  feedback.value = ok ? '✦ Nutrient dose absorbed!' : 'Roots are full right now — 0✿ spent';
  clearTimeout(fbTimer);
  fbTimer = setTimeout(() => { feedback.value = ''; }, 2200);
}

function removePlant() {
  if (!tile.value) return;
  if (!confirmRemove.value) {
    confirmRemove.value = true;
    clearTimeout(rmTimer);
    rmTimer = setTimeout(() => { confirmRemove.value = false; }, 3000);
    return;
  }
  confirmRemove.value = false;
  store.uprootTileSpecimen(tile.value.index);
}
</script>

<style scoped>
.care-sheet {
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

.badge-green {
  border-radius: 6px;
  padding: 1px 6px;
  font-size: 10.5px;
  font-weight: 700;
  background: var(--ed-emerald-tint);
  color: var(--ed-emerald);
}

.badge-muted {
  border-radius: 6px;
  padding: 1px 6px;
  font-size: 10.5px;
  font-weight: 600;
  background: var(--ed-card-muted);
  color: var(--ed-text-muted);
  border: 1px solid var(--ed-border);
}

.pin-btn {
  border-radius: 6px;
  padding: 1px 7px;
  font-size: 10.5px;
  font-weight: 700;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text-muted);
  cursor: pointer;
}

.pin-btn-kept {
  border-color: var(--ed-gold);
  background: var(--ed-gold-tint);
  color: var(--ed-gold-deep);
}

:global([data-theme='dark']) .pin-btn-kept {
  color: var(--ed-gold-bright);
}

.bar-track {
  height: 6px;
  width: 100%;
  border-radius: 999px;
  background: var(--ed-border);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 240ms ease;
}
</style>
