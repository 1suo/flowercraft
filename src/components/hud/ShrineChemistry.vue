<template>
  <section class="shrine-tools" aria-label="Selected shrine chemistry">
    <!-- Expandable Full Reaction Crucible & Molecular Clusters Sheet -->
    <div v-if="crucibleOpen" class="crucible-sheet ed-card p-3.5 space-y-3 mb-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-terracotta)">
            Shrine Reaction Crucible
          </div>
          <div class="text-xs" style="color: var(--ed-text-muted)">
            Reactants in this Shrine are consumed and flow to its {{ fedGroves.length }} connected grove{{ fedGroves.length === 1 ? '' : 's' }}.
          </div>
        </div>
        <span class="ed-pill-stone px-2.5 py-0.5 text-[11px] font-mono-num">
          {{ molecules.length }} Species
        </span>
      </div>

      <p v-if="legacyWater" class="text-xs font-semibold" style="color: var(--ed-terracotta)">
        This save uses the earlier element set. Choose New mixture to switch to procedural clusters.
      </p>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label class="ed-card-muted p-2 flex flex-col gap-1 text-xs">
          <span class="text-[10px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
            Reactant A
          </span>
          <select
            v-model.number="molIndexA"
            class="rounded-lg px-2 py-1 text-xs font-bold outline-none"
            style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
          >
            <option v-for="(m, idx) in molecules" :key="m.chemical.id + idx" :value="idx">
              {{ m.chemical.name }} × {{ m.amount }}
            </option>
          </select>
        </label>

        <label class="ed-card-muted p-2 flex flex-col gap-1 text-xs">
          <span class="text-[10px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
            Reaction
          </span>
          <select
            v-model="reactionMode"
            class="rounded-lg px-2 py-1 text-xs font-bold outline-none"
            style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
          >
            <option value="condense">Join two clusters</option>
            <option value="cyclize">Close a ring</option>
            <option value="chelate">Join by affinity</option>
            <option value="cleave">Split a bond</option>
          </select>
        </label>

        <label
          class="ed-card-muted p-2 flex flex-col gap-1 text-xs"
          :style="isUnaryMode ? { opacity: 0.5 } : {}"
        >
          <span class="text-[10px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
            Reactant B {{ isUnaryMode ? '(Unary)' : '' }}
          </span>
          <select
            v-model.number="molIndexB"
            :disabled="isUnaryMode"
            class="rounded-lg px-2 py-1 text-xs font-bold outline-none"
            style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
          >
            <option v-for="(m, idx) in molecules" :key="m.chemical.id + 'b' + idx" :value="idx">
              {{ m.chemical.name }} × {{ m.amount }}
            </option>
          </select>
        </label>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <div v-if="lastSynthesized" class="text-xs font-semibold" style="color: var(--ed-emerald)">
          ✦ Latest Product: <span class="font-mono-num font-bold">{{ lastSynthesized.formula }}</span> ({{ lastSynthesized.name }})
        </div>
        <div v-else class="text-xs" style="color: var(--ed-text-muted)">
          {{ reactionPreview ? 'Produces ' + reactionPreview.product.name : 'No available bond. Change the clusters or reaction.' }}
        </div>

        <button
          type="button"
          class="ed-btn ed-btn-terracotta !py-1.5 !px-3.5 !text-xs ml-auto"
          :disabled="!reactionPreview"
          @click="runCatalysis"
        >
          Run reaction
        </button>
      </div>

      <!-- Dissolved Molecular Graphs -->
      <div class="space-y-1.5 pt-1 border-t" style="border-color: var(--ed-border)">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-extrabold uppercase tracking-wider">Dissolved clusters</span>
          <button
            type="button"
            class="text-xs font-bold underline"
            style="color: var(--ed-lapis)"
            @click="uiStore.setScreen('lab')"
          >
            Study in Lab →
          </button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <MoleculeGraphCard
            v-for="(entry, idx) in molecules"
            :key="entry.chemical.id + '_' + idx"
            :chemical="entry.chemical"
            :amount="entry.amount"
          />
        </div>
      </div>
    </div>

    <!-- Compact In-Garden Shrine Chemistry Dock -->
    <div class="ed-card px-3 py-2.5 space-y-2">
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="nav-arrow"
          aria-label="Previous shrine"
          :disabled="shrines.length < 2"
          @click="cycle(-1)"
        >
          ‹
        </button>
        <span
          class="h-7 w-7 rounded-xl shrink-0 border border-black/10 shadow-inner"
          :style="{ background: springRgbCss }"
          title="Composite Beer-Lambert Chromophore Tint"
        />
        <div class="min-w-0 flex-1">
          <strong class="shrine-title block truncate">{{ summary.title }}</strong>
          <small class="block truncate text-[11px]" style="color: var(--ed-text-muted)">
            <template v-if="shrines.length > 1">Shrine {{ current + 1 }}/{{ shrines.length }} · </template>
            Tier {{ tile.elevation + 1 }} · Feeds {{ fedGroves.length }} grove{{ fedGroves.length === 1 ? '' : 's' }}
          </small>
        </div>
        <button
          type="button"
          class="nav-arrow"
          aria-label="Next shrine"
          :disabled="shrines.length < 2"
          @click="cycle(1)"
        >
          ›
        </button>
        <button
          type="button"
          class="nav-arrow"
          aria-label="Return to garden"
          @click="store.gardenView = 'garden'"
        >
          ×
        </button>
      </div>

      <!-- Composite Chromophore Bar -->
      <div class="flex gap-1 h-2.5 rounded-full overflow-hidden">
        <span
          v-for="m in summary.swatches"
          :key="m.id"
          :style="{ flex: m.amount, background: swatch(m.rgb) }"
          :title="m.name"
        />
      </div>

      <!-- Infusion Flow Rate Slider -->
      <div class="flex items-center gap-2.5 text-xs">
        <span class="font-bold shrink-0">Infusion</span>
        <input
          type="range"
          min="0.05"
          max="0.95"
          step="0.01"
          aria-label="Shrine infusion rate"
          :value="summary.infusionRate"
          class="flex-1 accent-[#264b82] cursor-pointer"
          @change="onFlowInput($event)"
        />
        <span class="font-mono-num font-bold w-10 text-right" style="color: var(--ed-lapis)">
          {{ Math.round(summary.infusionRate * 100) }}%
        </span>
      </div>

      <!-- Mixture Presets, Procedural Brew, Drift & Crucible Toggle -->
      <div class="flex flex-wrap items-center gap-1.5 pt-1 border-t" style="border-color: var(--ed-border)">
        <select
          :value="activePresetKey"
          aria-label="Sample spring mixture"
          class="ed-card-muted rounded-xl px-2 py-1.5 text-xs font-bold outline-none flex-1 min-w-[120px]"
          style="color: var(--ed-text)"
          @change="onPresetSelect($event)"
        >
          <option value="" disabled>Sample mixtures…</option>
          <option v-for="p in presets" :key="p.key" :value="p.key">
            {{ p.title }} ({{ p.molecules.length }})
          </option>
        </select>

        <button
          type="button"
          class="ed-btn ed-btn-lapis !py-1.5 !px-2.5 !text-xs"
          @click="store.brewNewMolecularSpring(tile.index)"
        >
          New mixture
        </button>

        <button
          type="button"
          class="ed-btn !py-1.5 !px-2.5 !text-xs"
          @click="store.driftSpringChemistry(tile.index)"
        >
          Vary
        </button>

        <button
          type="button"
          class="ed-btn ed-btn-terracotta !py-1.5 !px-2.5 !text-xs"
          :aria-pressed="crucibleOpen"
          @click="crucibleOpen = !crucibleOpen"
        >
          {{ crucibleOpen ? 'Crucible ▾' : `Crucible (${molecules.length})` }}
        </button>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { BABYLON_AQUEDUCT_PRESETS, reactSpring } from '../../flower/contextChemistry.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import MoleculeGraphCard from './MoleculeGraphCard.vue';

const store = useStore();
const uiStore = useUiStore();

const presets = BABYLON_AQUEDUCT_PRESETS;
const crucibleOpen = ref(false);
const molIndexA = ref(0);
const molIndexB = ref(0);
const reactionMode = ref('condense');
const lastSynthesized = ref(null);

const tile = computed(() => store.selectedTile);
const shrines = computed(() => store.unlockedShrines);
const current = computed(() => Math.max(0, shrines.value.findIndex((t) => t.index === tile.value?.index)));
const fedGroves = computed(() => store.activeShrineFedGroves);
const summary = computed(() => store.aqueductSummary);
const shrineContext = computed(() => store.activeShrineContext);

const molecules = computed(() => shrineContext.value?.molecules || []);

watch(
  () => [tile.value?.index, molecules.value.length],
  () => {
    molIndexA.value = Math.min(molIndexA.value, Math.max(0, molecules.value.length - 1));
    molIndexB.value = Math.min(
      molIndexB.value || Math.min(3, Math.max(0, molecules.value.length - 1)),
      Math.max(0, molecules.value.length - 1),
    );
  },
  { immediate: true },
);

watch(molecules, (next, previous) => {
  if (!previous?.length || !next?.length) return;
  for (const index of [molIndexA, molIndexB]) {
    const key = previous[index.value]?.chemical.getStructuralKey();
    const found = next.findIndex((m) => m.chemical.getStructuralKey() === key);
    index.value = found >= 0 ? found : Math.min(index.value, next.length - 1);
  }
});

const activePresetKey = computed(() => {
  const match = presets.find((p) => summary.value.title.startsWith(p.title));
  return match ? match.key : '';
});

const legacyWater = computed(() => molecules.value.some((m) => m.chemical.nodes.some((n) => n.type < 256)));

const reactionPreview = computed(() => {
  void molecules.value;
  return reactSpring(shrineContext.value, molIndexA.value, molIndexB.value, reactionMode.value);
});

const isUnaryMode = computed(() => reactionMode.value === 'cyclize' || reactionMode.value === 'cleave');

function swatch(rgb) {
  return 'rgb(' + rgb.map((c) => Math.round(c * 255)).join(',') + ')';
}

const springRgbCss = computed(() => {
  const parts = summary.value.swatches;
  const total = Math.max(1e-4, parts.reduce((s, m) => s + m.amount, 0));
  return swatch([0, 1, 2].map((i) => parts.reduce((s, m) => s + m.rgb[i] * m.amount, 0) / total));
});

function cycle(step) {
  const count = shrines.value.length;
  if (count > 0) {
    store.showShrine(shrines.value[(current.value + step + count) % count].index);
  }
}

function onFlowInput(event) {
  const val = Number(event.target?.value);
  if (Number.isFinite(val)) {
    store.setSpringFlowRate(val, tile.value?.index);
  }
}

function onPresetSelect(event) {
  const key = event.target?.value;
  if (key) {
    store.selectSpringPreset(key, tile.value?.index);
  }
}

function runCatalysis() {
  lastSynthesized.value = null;
  const prod = store.catalyzeCrucibleReaction(
    molIndexA.value,
    molIndexB.value,
    reactionMode.value,
    tile.value?.index,
  );
  if (prod) {
    lastSynthesized.value = prod;
  }
}
</script>

<style scoped>
.shrine-tools {
  position: fixed;
  bottom: 60px;
  left: 50%;
  transform: translateX(-50%);
  width: min(95vw, 520px);
  z-index: 30;
}
.crucible-sheet {
  max-height: min(52dvh, 440px);
  overflow-y: auto;
}
.shrine-title {
  font: 600 17px Georgia, serif;
}
.nav-arrow {
  min-width: 32px;
  min-height: 34px;
  font: 22px Georgia, serif;
  line-height: 1;
}
.nav-arrow:disabled {
  opacity: 0.35;
}
</style>
