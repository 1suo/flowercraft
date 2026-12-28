<template>
  <section class="shrine-tools" aria-label="Selected shrine chemistry">
    <!-- Expandable Full Reaction Crucible & Molecular Clusters Sheet -->
    <div v-if="crucibleOpen" class="crucible-sheet ed-card p-3 sm:p-3.5 space-y-2.5 mb-2 ed-scroll-y">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <span class="text-[11px] font-bold uppercase tracking-wider" style="color: var(--ed-terracotta)">
              Reaction Crucible
            </span>
            <span class="ed-pill-stone px-2 py-0.5 text-[10.5px] font-mono-num">
              {{ molecules.length }} Species
            </span>
          </div>
          <div class="text-xs mt-0.5" style="color: var(--ed-text-muted)">
            Mix nutrients for {{ fedGroves.length }} connected grove{{ fedGroves.length === 1 ? '' : 's' }}.
          </div>
        </div>
        <button
          type="button"
          class="ed-btn !p-0 h-9 w-9 sm:h-8 sm:w-8 text-sm leading-none shrink-0"
          aria-label="Close reaction crucible"
          @click="crucibleOpen = false"
        >
          ×
        </button>
      </div>

      <p v-if="legacyWater" class="text-xs font-semibold" style="color: var(--ed-terracotta)">
        This save uses the earlier element set. Tap Brew New to switch to procedural molecular clusters.
      </p>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label class="ed-card-muted p-2 flex flex-col gap-1 text-xs">
          <span class="ed-kicker">Reactant A</span>
          <select
            v-model.number="molIndexA"
            class="rounded-lg px-2 py-1 text-xs font-semibold outline-none cursor-pointer"
            style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
          >
            <option v-for="(m, idx) in molecules" :key="m.chemical.id + idx" :value="idx">
              {{ m.chemical.name }} × {{ m.amount }}
            </option>
          </select>
        </label>

        <label class="ed-card-muted p-2 flex flex-col gap-1 text-xs">
          <span class="ed-kicker">Reaction</span>
          <select
            v-model="reactionMode"
            class="rounded-lg px-2 py-1 text-xs font-semibold outline-none cursor-pointer"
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
          :style="isUnaryMode ? { opacity: 0.45 } : {}"
        >
          <span class="ed-kicker">
            Reactant B {{ isUnaryMode ? '(Unused)' : '' }}
          </span>
          <select
            v-model.number="molIndexB"
            :disabled="isUnaryMode"
            class="rounded-lg px-2 py-1 text-xs font-semibold outline-none cursor-pointer"
            style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
          >
            <option v-for="(m, idx) in molecules" :key="m.chemical.id + 'b' + idx" :value="idx">
              {{ m.chemical.name }} × {{ m.amount }}
            </option>
          </select>
        </label>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 ed-card-muted px-2.5 py-2">
        <div v-if="lastSynthesized" class="text-xs font-semibold" style="color: var(--ed-emerald)">
          ✦ Created <span class="font-mono-num font-bold">{{ lastSynthesized.formula }}</span> ({{ lastSynthesized.name }})
        </div>
        <div v-else class="text-xs" style="color: var(--ed-text-muted)">
          {{ reactionPreview ? `Produces ${reactionPreview.product.name}` : 'No valid bond — pick another pair or reaction.' }}
        </div>

        <button
          type="button"
          class="ed-btn ed-btn-terracotta !py-1 !px-3 !min-h-[32px] ml-auto"
          :disabled="!reactionPreview"
          @click="runCatalysis"
        >
          Run Reaction
        </button>
      </div>

      <!-- Dissolved Molecular Graphs -->
      <div class="space-y-1.5 pt-1 border-t" style="border-color: var(--ed-border)">
        <div class="flex items-center justify-between">
          <span class="ed-kicker">Dissolved Clusters</span>
          <button
            type="button"
            class="text-xs font-bold underline cursor-pointer"
            style="color: var(--ed-emerald)"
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
    <div class="ed-card px-3 sm:px-3.5 py-2.5 sm:py-3 space-y-2.5">
      <!-- Header: Shrine Switcher + Identity + Connected Groves -->
      <div class="flex items-center gap-1.5">
        <button
          v-if="shrines.length > 1"
          type="button"
          class="ed-btn !p-0 h-9 w-9 sm:h-8 sm:w-8 text-base leading-none shrink-0"
          aria-label="Previous shrine"
          @click="cycle(-1)"
        >
          ‹
        </button>
        <span
          class="h-8 w-8 rounded-xl shrink-0 border border-black/15 shadow-inner"
          :style="{ background: springRgbCss }"
          title="Composite spring chromophore tint"
        />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 min-w-0">
            <strong class="font-display text-sm font-bold truncate">{{ summary.title }}</strong>
            <span
              class="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold font-mono-num"
              style="background: color-mix(in srgb, var(--ed-water) 16%, transparent); color: var(--ed-water)"
            >
              {{ fedGroves.length }} grove{{ fedGroves.length === 1 ? '' : 's' }}
            </span>
          </div>
          <small class="block truncate text-[11px]" style="color: var(--ed-text-muted)">
            <template v-if="shrines.length > 1">Shrine {{ current + 1 }}/{{ shrines.length }} · </template>
            Terrace Tier {{ (tile?.elevation ?? 0) + 1 }} · {{ molecules.length }} compounds
          </small>
        </div>
        <button
          v-if="shrines.length > 1"
          type="button"
          class="ed-btn !p-0 h-9 w-9 sm:h-8 sm:w-8 text-base leading-none shrink-0"
          aria-label="Next shrine"
          @click="cycle(1)"
        >
          ›
        </button>
        <button
          type="button"
          class="ed-btn !p-0 h-9 w-9 sm:h-8 sm:w-8 text-sm leading-none shrink-0"
          aria-label="Return to garden"
          title="Close shrine chemistry"
          @click="store.gardenView = 'garden'"
        >
          ×
        </button>
      </div>

      <!-- Composite Chromophore Spectrum Bar -->
      <div class="flex gap-0.5 h-2 rounded-full overflow-hidden border" style="border-color: var(--ed-border)">
        <span
          v-for="m in summary.swatches"
          :key="m.id"
          :style="{ flex: m.amount, background: swatch(m.rgb) }"
          :title="m.name"
        />
      </div>

      <!-- Spring Presets Swatch Grid -->
      <div class="space-y-1">
        <span class="ed-kicker block">Spring Presets</span>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          <button
            v-for="p in presetCards"
            :key="p.key"
            type="button"
            class="preset-chip"
            :class="{ 'preset-chip-active': activePresetKey === p.key }"
            :aria-pressed="activePresetKey === p.key"
            @click="store.selectSpringPreset(p.key, tile?.index)"
          >
            <span
              class="h-3.5 w-3.5 rounded-full shrink-0 border border-black/15"
              :style="{ background: p.swatchCss }"
              aria-hidden="true"
            />
            <span class="truncate">{{ p.shortTitle }}</span>
          </button>
        </div>
      </div>

      <!-- Infusion Flow Rate Slider -->
      <div class="ed-card-muted px-2.5 py-2 space-y-1">
        <div class="flex items-center justify-between text-xs">
          <span class="font-bold">Flow Rate</span>
          <span class="font-mono-num font-bold" style="color: var(--ed-water)">
            {{ Math.round(flowDraft * 100) }}% · {{ flowIntensityLabel }}
          </span>
        </div>
        <input
          type="range"
          min="0.05"
          max="0.95"
          step="0.01"
          aria-label="Shrine infusion flow rate"
          :value="flowDraft"
          class="ed-slider w-full cursor-pointer"
          @input="onFlowDrag($event)"
          @change="onFlowCommit($event)"
        />
      </div>

      <!-- Procedural Brew, Drift & Reaction Crucible Toggle -->
      <div class="flex flex-wrap items-center gap-1.5 pt-1 border-t" style="border-color: var(--ed-border)">
        <button
          type="button"
          class="ed-btn ed-btn-lapis !py-1.5 !px-3 !min-h-[40px] flex-1 whitespace-nowrap"
          @click="store.brewNewMolecularSpring(tile?.index)"
        >
          ✦ Brew New
        </button>

        <button
          type="button"
          class="ed-btn !py-1.5 !px-3 !min-h-[40px] whitespace-nowrap"
          title="Subtly mutate current spring compounds"
          @click="store.driftSpringChemistry(tile?.index)"
        >
          Vary
        </button>

        <button
          type="button"
          class="ed-btn !py-1.5 !px-2.5 sm:!px-3 !min-h-[40px] whitespace-nowrap"
          :class="crucibleOpen ? 'ed-btn-gold' : ''"
          :aria-pressed="crucibleOpen"
          @click="crucibleOpen = !crucibleOpen"
        >
          <span><span class="hidden sm:inline">Reaction </span>Crucible ({{ molecules.length }})</span>
          <span class="text-[10px]" aria-hidden="true">{{ crucibleOpen ? '▾' : '▴' }}</span>
        </button>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { BABYLON_AQUEDUCT_PRESETS, reactSpring, summarizeContextSpectrum } from '../../flower/contextChemistry.js';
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

const flowDraft = ref(summary.value.infusionRate ?? 0.5);
watch(() => summary.value.infusionRate, (next) => {
  if (Number.isFinite(next)) flowDraft.value = next;
}, { immediate: true });

const flowIntensityLabel = computed(() => {
  if (flowDraft.value < 0.3) return 'Gentle trace';
  if (flowDraft.value < 0.65) return 'Balanced feed';
  return 'Rich infusion';
});

function swatch(rgb) {
  return 'rgb(' + rgb.map((c) => Math.round(c * 255)).join(',') + ')';
}

function compositeSwatch(parts) {
  const total = Math.max(1e-4, parts.reduce((s, m) => s + m.amount, 0));
  return swatch([0, 1, 2].map((i) => parts.reduce((s, m) => s + m.rgb[i] * m.amount, 0) / total));
}

const presetCards = presets.map((p) => {
  const spec = summarizeContextSpectrum(p);
  return {
    ...p,
    shortTitle: p.title,
    swatchCss: compositeSwatch(spec.swatches),
  };
});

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

const springRgbCss = computed(() => compositeSwatch(summary.value.swatches));

function cycle(step) {
  const count = shrines.value.length;
  if (count > 0) {
    store.showShrine(shrines.value[(current.value + step + count) % count].index);
  }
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
  bottom: calc(62px + var(--ed-safe-bottom));
  left: 50%;
  transform: translateX(-50%);
  width: min(calc(100vw - 16px), 460px);
  max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 116px - var(--ed-safe-bottom));
  display: flex;
  flex-direction: column;
  z-index: 30;
}

.crucible-sheet {
  max-height: min(42dvh, 360px);
  overflow-y: auto;
  flex-shrink: 1;
}

.preset-chip {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
  min-height: 38px;
  padding: 0.36rem 0.5rem;
  border-radius: 8px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 11px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  transition: border-color 140ms ease, background 140ms ease;
}

.preset-chip:hover {
  border-color: var(--ed-border-strong);
}

.preset-chip-active {
  background: var(--ed-emerald-tint);
  border-color: var(--ed-emerald);
  color: var(--ed-emerald);
  font-weight: 700;
}
</style>
