<template>
  <section class="shrine-tools" aria-label="Selected shrine chemistry">
    <!-- Expandable Stoichiometric Reaction Crucible & Live Before -> After Preview -->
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
            Valence-conserving graph catalysis for {{ fedGroves.length }} downstream grove{{ fedGroves.length === 1 ? '' : 's' }}.
          </div>
        </div>
        <button
          type="button"
          class="ed-btn !p-0 h-8 w-8 text-sm leading-none shrink-0"
          aria-label="Close reaction crucible"
          @click="crucibleOpen = false"
        >
          ×
        </button>
      </div>

      <p v-if="legacyWater" class="text-xs font-semibold" style="color: var(--ed-terracotta)">
        Legacy atom table detected. Tap Prospect to tap a fresh procedural spring stratum.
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
              {{ m.chemical.formula }} × {{ m.amount }}
            </option>
          </select>
        </label>

        <label class="ed-card-muted p-2 flex flex-col gap-1 text-xs">
          <span class="ed-kicker">Graph Edit</span>
          <select
            v-model="reactionMode"
            class="rounded-lg px-2 py-1 text-xs font-semibold outline-none cursor-pointer"
            style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
          >
            <option value="condense">Condense (+1 bond / 2-swap)</option>
            <option value="cyclize">Cyclize (intramolecular ring)</option>
            <option value="chelate">Chelate (polar coordination)</option>
            <option value="cleave">Cleave (-1 bond split)</option>
          </select>
        </label>

        <label
          class="ed-card-muted p-2 flex flex-col gap-1 text-xs"
          :style="isUnaryMode ? { opacity: 0.45 } : {}"
        >
          <span class="ed-kicker">
            Reactant B {{ isUnaryMode ? '(Unary)' : '' }}
          </span>
          <select
            v-model.number="molIndexB"
            :disabled="isUnaryMode"
            class="rounded-lg px-2 py-1 text-xs font-semibold outline-none cursor-pointer"
            style="background: var(--ed-card); color: var(--ed-text); border: 1px solid var(--ed-border)"
          >
            <option v-for="(m, idx) in molecules" :key="m.chemical.id + 'b' + idx" :value="idx">
              {{ m.chemical.formula }} × {{ m.amount }}
            </option>
          </select>
        </label>
      </div>

      <!-- Live Before -> After Optical & Trait Delta Preview -->
      <div class="ed-card-muted px-2.5 py-2 space-y-2">
        <div v-if="reactionPreview" class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex items-center gap-2 min-w-0">
            <span
              class="h-4 w-4 rounded-full border border-black/15 shrink-0"
              :style="{ background: swatch(reactionPreview.traitDelta.beforeRgb) }"
              title="Current spring tint"
            />
            <span class="opacity-60">→</span>
            <span
              class="h-4 w-4 rounded-full border border-black/15 shrink-0"
              :style="{ background: swatch(reactionPreview.traitDelta.afterRgb) }"
              title="Reacted spring tint"
            />
            <span class="font-bold font-mono-num truncate" style="color: var(--ed-emerald)">
              {{ reactionPreview.product.formula }}
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-1 text-[10.5px] font-mono-num">
            <span class="rounded px-1.5 py-0.5 border" style="border-color: var(--ed-border)">
              Mob {{ signedPct(reactionPreview.traitDelta.mobilityDelta) }}
            </span>
            <span class="rounded px-1.5 py-0.5 border" style="border-color: var(--ed-border)">
              Rig {{ signedPct(reactionPreview.traitDelta.rigidityDelta) }}
            </span>
            <span class="rounded px-1.5 py-0.5 border" style="border-color: var(--ed-border)">
              Photo {{ signedPct(reactionPreview.traitDelta.photoDelta) }}
            </span>
          </div>
        </div>
        <div v-else class="text-xs" style="color: var(--ed-text-muted)">
          No valence-conserving edit for this pair — choose another reactant or mode (0✿ charged).
        </div>

        <div class="flex items-center justify-between gap-2">
          <span v-if="lastSynthesized" class="text-[11px] font-semibold truncate" style="color: var(--ed-emerald)">
            ✦ Infused {{ lastSynthesized.formula }}
          </span>
          <span v-else-if="!canAffordCrucible" class="text-[11px] font-semibold" style="color: var(--ed-terracotta)">
            Needs {{ CRUCIBLE_REACTION_COST.pollen }}✿ Pollen
          </span>
          <span v-else class="text-[11px]" style="color: var(--ed-text-muted)">
            Updates connected downstream groves
          </span>

          <button
            type="button"
            class="ed-btn ed-btn-terracotta !py-1 !px-3 !min-h-[34px] ml-auto shrink-0"
            :disabled="!reactionPreview || !canAffordCrucible"
            @click="runCatalysis"
          >
            Catalyze · {{ CRUCIBLE_REACTION_COST.pollen }}✿
          </button>
        </div>
      </div>

      <!-- Dissolved Molecular Graphs -->
      <div class="space-y-1.5 pt-1 border-t" style="border-color: var(--ed-border)">
        <div class="flex items-center justify-between">
          <span class="ed-kicker">Dissolved Molecular Graphs</span>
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

    <!-- Compact In-Garden Shrine Chemistry Context Dock -->
    <div class="ed-card px-3 sm:px-3.5 py-2.5 sm:py-3 space-y-2">
      <!-- Header: Shrine Switcher + Identity + Connected Groves -->
      <div class="flex items-center gap-1.5">
        <button
          v-if="shrines.length > 1"
          type="button"
          class="ed-btn !p-0 h-8 w-8 text-base leading-none shrink-0"
          aria-label="Previous shrine"
          @click="cycle(-1)"
        >
          ‹
        </button>
        <span
          class="h-7 w-7 rounded-xl shrink-0 border border-black/15 shadow-inner"
          :style="{ background: springRgbCss }"
          title="Composite Beer-Lambert spring tint"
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
          <div class="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono-num" style="color: var(--ed-text-muted)">
            <span v-if="shrines.length > 1">Shrine {{ current + 1 }}/{{ shrines.length }} ·</span>
            <span>Mob {{ Math.round(summary.mobilityPotential * 100) }}%</span>
            <span>· Rig {{ Math.round(summary.mineralRigidity * 100) }}%</span>
            <span>· Photo {{ Math.round(summary.photosyntheticPotential * 100) }}%</span>
          </div>
        </div>
        <button
          v-if="shrines.length > 1"
          type="button"
          class="ed-btn !p-0 h-8 w-8 text-base leading-none shrink-0"
          aria-label="Next shrine"
          @click="cycle(1)"
        >
          ›
        </button>
        <button
          type="button"
          class="ed-btn !p-0 h-8 w-8 text-sm leading-none shrink-0"
          aria-label="Return to garden"
          title="Close shrine chemistry"
          @click="closeShrine"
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
          :title="m.formula"
        />
      </div>

      <!-- Seeded Geological Strata (Progressive Unlock by Sanctuary Rank) -->
      <div class="space-y-1">
        <div class="flex items-center justify-between">
          <span class="ed-kicker">Geological Strata</span>
          <span class="text-[10px] font-mono-num" style="color: var(--ed-text-muted)">{{ molecules.length }} species</span>
        </div>
        <div class="grid grid-cols-3 gap-1">
          <button
            v-for="p in stratumCards"
            :key="p.key"
            type="button"
            class="preset-chip"
            :class="{
              'preset-chip-active': activePresetKey === p.key,
              'opacity-55': p.locked,
            }"
            :aria-pressed="activePresetKey === p.key"
            :title="p.locked ? `Unlocks at Sanctuary Rank LV ${p.unlockLevel}` : `${p.title} · ${p.subtitle}`"
            @click="store.selectSpringPreset(p.key, tile?.index, { enforceUnlock: true })"
          >
            <span
              class="h-3 w-3 rounded-full shrink-0 border border-black/15"
              :style="{ background: p.swatchCss }"
              aria-hidden="true"
            />
            <span class="truncate">{{ p.locked ? `LV ${p.unlockLevel}` : p.shortTitle }}</span>
          </button>
        </div>
      </div>

      <!-- Infusion Flow Rate Slider -->
      <div class="ed-card-muted px-2.5 py-1.5 space-y-1">
        <div class="flex items-center justify-between text-xs">
          <span class="font-bold">Flow Concentration</span>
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

      <!-- Prospect Spring (30✿) & Reaction Crucible (18✿) -->
      <div class="flex flex-wrap items-center gap-1.5 pt-1 border-t" style="border-color: var(--ed-border)">
        <button
          type="button"
          class="ed-btn ed-btn-lapis !py-1.5 !px-2.5 !min-h-[36px] flex-1 whitespace-nowrap"
          :disabled="!canAffordProspect"
          title="Prospect a new procedural geological spring mixture"
          @click="store.brewNewMolecularSpring(tile?.index)"
        >
          ✦ Prospect · {{ PROSPECT_SPRING_COST.pollen }}✿
        </button>

        <button
          type="button"
          class="ed-btn !py-1.5 !px-2.5 !min-h-[36px] flex-1 whitespace-nowrap"
          :class="crucibleOpen ? 'ed-btn-gold' : ''"
          :aria-pressed="crucibleOpen"
          @click="crucibleOpen = !crucibleOpen"
        >
          <span>Crucible · {{ CRUCIBLE_REACTION_COST.pollen }}✿</span>
          <span class="text-[10px]" aria-hidden="true">{{ crucibleOpen ? '▾' : '▴' }}</span>
        </button>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { summarizeContextSpectrum } from '../../flower/contextChemistry.js';
import { CRUCIBLE_REACTION_COST, PROSPECT_SPRING_COST, useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import MoleculeGraphCard from './MoleculeGraphCard.vue';

const store = useStore();
const uiStore = useUiStore();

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

const canAffordCrucible = computed(() => store.canAfford(CRUCIBLE_REACTION_COST));
const canAffordProspect = computed(() => store.canAfford(PROSPECT_SPRING_COST));

const flowDraft = ref(summary.value.infusionRate ?? 0.5);
watch(() => summary.value.infusionRate, (next) => {
  if (Number.isFinite(next)) flowDraft.value = next;
}, { immediate: true });

const flowIntensityLabel = computed(() => {
  if (flowDraft.value < 0.3) return 'Trace';
  if (flowDraft.value < 0.65) return 'Balanced';
  return 'Rich';
});

function swatch(rgb) {
  const arr = Array.isArray(rgb) ? rgb : [0.5, 0.5, 0.5];
  return 'rgb(' + arr.map((c) => Math.round((Number(c) || 0) * 255)).join(',') + ')';
}

function signedPct(delta) {
  const pct = Math.round((Number(delta) || 0) * 100);
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

function compositeSwatch(parts) {
  const total = Math.max(1e-4, parts.reduce((s, m) => s + m.amount, 0));
  return swatch([0, 1, 2].map((i) => parts.reduce((s, m) => s + m.rgb[i] * m.amount, 0) / total));
}

const stratumCards = computed(() => store.geologicalSprings.map((p) => {
  const spec = summarizeContextSpectrum(p);
  const shortTitle = p.title.replace(/\s*Spring$/i, '');
  return {
    ...p,
    shortTitle,
    locked: (p.unlockLevel || 1) > store.sanctuaryLevel,
    swatchCss: compositeSwatch(spec.swatches),
  };
}));

watch(
  () => [tile.value?.index, molecules.value.length],
  () => {
    molIndexA.value = Math.min(molIndexA.value, Math.max(0, molecules.value.length - 1));
    molIndexB.value = Math.min(
      molIndexB.value || Math.min(2, Math.max(0, molecules.value.length - 1)),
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
  const match = store.geologicalSprings.find((p) => shrineContext.value?.key === p.key || summary.value.title === p.title);
  return match ? match.key : '';
});

const legacyWater = computed(() => molecules.value.some((m) => m.chemical.nodes.some((n) => n.type < 256)));

const reactionPreview = computed(() => {
  void molecules.value;
  return store.previewCrucibleReaction(molIndexA.value, molIndexB.value, reactionMode.value, tile.value?.index);
});

const isUnaryMode = computed(() => reactionMode.value === 'cyclize' || reactionMode.value === 'cleave');
const springRgbCss = computed(() => compositeSwatch(summary.value.swatches));

function closeShrine() {
  store.gardenView = 'garden';
  store.inspectorOpen = false;
}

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
  width: min(calc(100vw - 16px), 468px);
  max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 116px - var(--ed-safe-bottom));
  display: flex;
  flex-direction: column;
  z-index: 30;
}

.crucible-sheet {
  max-height: min(44dvh, 380px);
  overflow-y: auto;
  flex-shrink: 1;
}

.preset-chip {
  display: flex;
  align-items: center;
  gap: 0.32rem;
  min-width: 0;
  min-height: 32px;
  padding: 0.25rem 0.42rem;
  border-radius: 8px;
  border: 1px solid var(--ed-border);
  background: var(--ed-card-muted);
  color: var(--ed-text);
  font-size: 10.5px;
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
