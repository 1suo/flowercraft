<template>
  <section class="shrine-sheet" aria-label="Spring water controls">
    <div class="ed-card p-3 space-y-2.5">
      <!-- Header -->
      <div class="flex items-center gap-2">
        <button v-if="shrines.length > 1" type="button" class="icon-btn" @click="cycle(-1)">‹</button>
        <span class="h-6 w-6 rounded-full shrink-0 border border-black/15" :style="{ background: springRgbCss }" />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <strong class="font-display text-sm font-bold truncate">{{ summary.title }}</strong>
            <span class="water-tag font-mono-num">
              {{ fedGroves.length }} bed{{ fedGroves.length === 1 ? '' : 's' }}
            </span>
          </div>
        </div>
        <button v-if="shrines.length > 1" type="button" class="icon-btn" @click="cycle(1)">›</button>
        <button type="button" class="icon-btn" aria-label="Close" @click="closeShrine">×</button>
      </div>

      <!-- 1. Switch Spring Source or Discover New -->
      <div class="flex items-center gap-1 overflow-x-auto ed-scroll-x pb-0.5">
        <button
          v-for="p in springPills"
          :key="p.key"
          type="button"
          class="spring-pill shrink-0"
          :class="{ 'spring-pill-on': activePresetKey === p.key, 'opacity-50': p.locked }"
          @click="store.selectSpringPreset(p.key, tile?.index, { enforceUnlock: true })"
        >
          <i class="h-2.5 w-2.5 rounded-full border border-black/15 shrink-0" :style="{ background: p.swatchCss }" />
          <span>{{ p.locked ? `Lv ${p.unlockLevel}` : p.shortTitle }}</span>
        </button>

        <button
          type="button"
          class="spring-pill shrink-0"
          :disabled="!canAffordProspect"
          title="Discover a fresh mineral spring"
          @click="store.brewNewMolecularSpring(tile?.index)"
        >
          <span style="color: var(--ed-emerald)">✦ New · {{ PROSPECT_SPRING_COST.pollen }}✿</span>
        </button>
      </div>

      <!-- 2. Water Richness Slider -->
      <div class="flex items-center gap-2.5 ed-card-muted px-2.5 py-1.5 text-xs">
        <span class="font-semibold shrink-0" style="color: var(--ed-text-muted)">Strength</span>
        <input
          type="range"
          min="0.05"
          max="0.95"
          step="0.01"
          aria-label="Water strength"
          :value="flowDraft"
          class="ed-slider flex-1 cursor-pointer"
          @input="onFlowDrag"
          @change="onFlowCommit"
        />
        <span class="font-mono-num font-bold w-9 text-right" style="color: var(--ed-water)">
          {{ Math.round(flowDraft * 100) }}%
        </span>
      </div>

      <!-- 3. 1-Tap Water Mixing Recipes (Zero Dead Dropdowns!) -->
      <div class="space-y-1.5">
        <div class="flex items-center justify-between text-[11px]">
          <span class="font-bold" style="color: var(--ed-text-muted)">Mix Water ({{ CRUCIBLE_REACTION_COST.pollen }}✿)</span>
          <span v-if="lastMixNote" class="font-semibold" style="color: var(--ed-emerald)">{{ lastMixNote }}</span>
        </div>

        <div v-if="validRecipes.length" class="grid grid-cols-2 gap-1.5">
          <button
            v-for="rec in validRecipes"
            :key="rec.key"
            type="button"
            class="recipe-btn"
            :disabled="!canAffordCrucible"
            @click="applyRecipe(rec)"
          >
            <span class="flex items-center gap-1 shrink-0">
              <i class="h-3 w-3 rounded-full border border-black/15" :style="{ background: swatch(rec.beforeRgb) }" />
              <span class="text-[10px] opacity-60">→</span>
              <i class="h-3 w-3 rounded-full border border-black/15" :style="{ background: swatch(rec.afterRgb) }" />
            </span>
            <span class="truncate font-bold">{{ rec.label }}</span>
          </button>
        </div>
        <div v-else class="text-xs ed-card-muted px-2.5 py-2 text-center" style="color: var(--ed-text-muted)">
          Water is fully reacted — tap <strong>✦ New</strong> above for fresh spring minerals.
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { summarizeContextSpectrum } from '../../flower/contextChemistry.js';
import { CRUCIBLE_REACTION_COST, PROSPECT_SPRING_COST, useStore } from '../../store/index.js';

const store = useStore();
const tile = computed(() => store.selectedTile);
const shrines = computed(() => store.unlockedShrines);
const current = computed(() => Math.max(0, shrines.value.findIndex((t) => t.index === tile.value?.index)));
const fedGroves = computed(() => store.activeShrineFedGroves);
const summary = computed(() => store.aqueductSummary);
const shrineContext = computed(() => store.activeShrineContext);
const molecules = computed(() => shrineContext.value?.molecules || []);

const canAffordCrucible = computed(() => store.canAfford(CRUCIBLE_REACTION_COST));
const canAffordProspect = computed(() => store.canAfford(PROSPECT_SPRING_COST));
const lastMixNote = ref('');

const flowDraft = ref(summary.value.infusionRate ?? 0.5);
watch(() => summary.value.infusionRate, (next) => {
  if (Number.isFinite(next)) flowDraft.value = next;
}, { immediate: true });

function swatch(rgb) {
  const arr = Array.isArray(rgb) ? rgb : [0.5, 0.5, 0.5];
  return `rgb(${arr.map((c) => Math.round((Number(c) || 0) * 255)).join(',')})`;
}

function compositeSwatch(parts) {
  const total = Math.max(1e-4, parts.reduce((s, m) => s + m.amount, 0));
  return swatch([0, 1, 2].map((i) => parts.reduce((s, m) => s + m.rgb[i] * m.amount, 0) / total));
}

const springRgbCss = computed(() => compositeSwatch(summary.value.swatches));

const springPills = computed(() => store.geologicalSprings.map((p, idx) => {
  const spec = summarizeContextSpectrum(p);
  return {
    ...p,
    shortTitle: `Spring ${['I', 'II', 'III', 'IV', 'V', 'VI'][idx] || idx + 1}`,
    locked: (p.unlockLevel || 1) > store.sanctuaryLevel,
    swatchCss: compositeSwatch(spec.swatches),
  };
}));

const activePresetKey = computed(() => {
  const match = store.geologicalSprings.find((p) => shrineContext.value?.key === p.key || summary.value.title === p.title);
  return match ? match.key : '';
});

function describeDeltaLabel(td, mode) {
  const dPhoto = Number(td?.photoDelta) || 0;
  const dRig = Number(td?.rigidityDelta) || 0;
  const dMob = Number(td?.mobilityDelta) || 0;
  const best = Math.max(Math.abs(dPhoto), Math.abs(dRig), Math.abs(dMob));
  if (best >= 0.015) {
    if (Math.abs(dPhoto) === best) return dPhoto > 0 ? 'Richer Color' : 'Clearer Sap';
    if (Math.abs(dRig) === best) return dRig > 0 ? 'Sturdier Stems' : 'Softer Petals';
    return dMob > 0 ? 'Faster Growth' : 'Dense Sap';
  }
  if (mode === 'cyclize') return 'Ring Pigment';
  if (mode === 'cleave') return 'Lighter Sap';
  if (mode === 'chelate') return 'Mineral Bind';
  return 'Blend Solutes';
}

// Precompute up to 4 distinct valid reactions so every button works in 1 tap!
const validRecipes = computed(() => {
  void molecules.value;
  const n = Math.min(molecules.value.length, 5);
  const found = [];
  const seenProducts = new Set();
  const modes = ['condense', 'cyclize', 'chelate', 'cleave'];

  for (const mode of modes) {
    const unary = mode === 'cyclize' || mode === 'cleave';
    for (let a = 0; a < n && found.length < 4; a++) {
      const bLimit = unary ? 1 : n;
      for (let b = 0; b < bLimit && found.length < 4; b++) {
        const preview = store.previewCrucibleReaction(a, unary ? a : b, mode, tile.value?.index);
        if (!preview?.product) continue;
        const pKey = preview.product.getStructuralKey?.() || preview.product.formula;
        if (seenProducts.has(pKey)) continue;
        seenProducts.add(pKey);
        found.push({
          key: `${mode}-${a}-${b}-${pKey}`,
          a,
          b: unary ? a : b,
          mode,
          beforeRgb: preview.traitDelta.beforeRgb,
          afterRgb: preview.traitDelta.afterRgb,
          label: describeDeltaLabel(preview.traitDelta, mode),
        });
      }
    }
  }
  return found;
});

function applyRecipe(rec) {
  const prod = store.catalyzeCrucibleReaction(rec.a, rec.b, rec.mode, tile.value?.index);
  if (prod) {
    lastMixNote.value = `✦ Mixed (${rec.label})`;
  }
}

function closeShrine() {
  store.gardenView = 'garden';
  store.inspectorOpen = false;
}

function cycle(step) {
  const count = shrines.value.length;
  if (count > 0) store.showShrine(shrines.value[(current.value + step + count) % count].index);
}

function onFlowDrag(event) {
  const val = Number(event.target?.value);
  if (Number.isFinite(val)) flowDraft.value = val;
}

function onFlowCommit(event) {
  const val = Number(event.target?.value);
  if (Number.isFinite(val)) {
    flowDraft.value = val;
    store.setSpringFlowRate(val, tile.value?.index);
  }
}
</script>

<style scoped>
.shrine-sheet {
  position: fixed;
  bottom: calc(62px + var(--ed-safe-bottom));
  left: 50%;
  transform: translateX(-50%);
  width: min(calc(100vw - 16px), 430px);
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

.water-tag {
  border-radius: 6px;
  padding: 1px 6px;
  font-size: 10.5px;
  font-weight: 700;
  background: var(--ed-water-tint);
  color: var(--ed-water);
}

.spring-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.32rem;
  height: 30px;
  padding: 0 0.55rem;
  border-radius: 999px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.spring-pill-on {
  border-color: var(--ed-emerald);
  background: var(--ed-emerald-tint);
  color: var(--ed-emerald);
  font-weight: 700;
}

.recipe-btn {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 36px;
  padding: 0.3rem 0.6rem;
  border-radius: 8px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 11.5px;
  cursor: pointer;
  transition: border-color 140ms ease, background 140ms ease;
}

.recipe-btn:hover:not(:disabled) {
  border-color: var(--ed-emerald);
  background: var(--ed-emerald-tint);
}
</style>
