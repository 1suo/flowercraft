<template>
  <section
    class="fixed inset-x-0 top-[54px] bottom-[52px] z-20 overflow-y-auto"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-4 p-3 sm:p-5">
      <!-- Left Column: Active Spring Source, Flow Slider & Signature Mesopotamian Waters -->
      <div class="lg:col-span-5 flex flex-col gap-3.5">
        <!-- Active Aqueduct Spring Hero Card -->
        <div class="ed-card p-4 space-y-3">
          <div class="flex items-start justify-between gap-3">
            <div>
              <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-lapis)">
                Active spring
              </div>
              <h2 class="text-base font-extrabold mt-0.5">{{ summary.title }}</h2>
              <p class="text-xs mt-0.5" style="color: var(--ed-text-muted)">
                Try a new mixture, then grow your lab plant to see how its pigments respond.
              </p>
            </div>
            <div
              class="h-10 w-10 rounded-2xl shrink-0 border border-black/10 shadow-inner"
              :style="{ background: springRgbCss }"
              title="Composite Beer-Lambert Chromophore Tint"
            />
          </div>

          <p v-if="legacyWater" class="text-xs font-semibold">This save uses the earlier element set. Choose New mixture to switch to procedural clusters. Saved seeds keep their original chemistry.</p>
          <!-- Aqueduct Flow Rate Slider -->
          <div class="ed-card-muted p-3 space-y-1.5">
            <div class="flex items-center justify-between text-xs font-bold">
              <span>Infusion per growth step</span>
              <span class="font-mono-num" style="color: var(--ed-lapis)">
                {{ Math.round(summary.infusionRate * 100) }}%
              </span>
            </div>
            <input
              type="range"
              min="0.05"
              max="0.95"
              step="0.01"
              :value="summary.infusionRate"
              class="w-full accent-[#264b82] cursor-pointer"
              @change="onFlowInput($event)"
            />
          </div>

          <div class="flex gap-1 h-4 rounded-full overflow-hidden">
            <span v-for="m in summary.swatches" :key="m.id" :style="{flex:m.amount,background:swatch(m.rgb)}" :title="m.name" />
          </div>
          <!-- Spring Action Buttons -->
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              class="ed-btn ed-btn-lapis !py-2 !text-xs"
              @click="store.brewNewMolecularSpring()"
            >
              New mixture
            </button>
            <button
              type="button"
              class="ed-btn !py-2 !text-xs"
              @click="store.driftSpringChemistry()"
            >
              Vary amounts
            </button>
          </div>
        </div>

        <button class="ed-btn" @click="uiStore.setScreen('lab')">Study the plant in Lab →</button>
        <!-- 4 Signature Mesopotamian Spring Presets -->
        <div class="ed-card p-4 space-y-2.5">
          <div class="text-xs font-extrabold uppercase tracking-wider">
            Sample mixtures
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
            <button
              v-for="preset in presets"
              :key="preset.key"
              type="button"
              class="ed-build-card p-3 text-left flex items-center justify-between gap-3"
              :class="summary.title.startsWith(preset.title) ? 'ed-build-card-active' : ''"
              @click="store.selectSpringPreset(preset.key)"
            >
              <div class="min-w-0">
                <div class="text-xs font-extrabold truncate">{{ preset.title }}</div>
                <div class="text-[11px] truncate" style="color: var(--ed-text-muted)">
                  {{ preset.subtitle }}
                </div>
              </div>
              <span class="text-xs font-bold shrink-0" style="color: var(--ed-lapis)">Infuse →</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Right Column: Reactions & Molecular Graphs -->
      <div class="lg:col-span-7 flex flex-col gap-3.5">
        <!-- Catalytic Reaction Crucible -->
        <div class="ed-card p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-terracotta)">
                Reactions
              </div>
              <div class="text-xs" style="color: var(--ed-text-muted)">
                Reactants are consumed. The new mixture feeds the garden and lab.
              </div>
            </div>
            <span class="ed-pill-stone px-2.5 py-0.5 text-[11px] font-mono-num">
              {{ molecules.length }} Species
            </span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <!-- Reactant A -->
            <label class="ed-card-muted p-2.5 flex flex-col gap-1 text-xs">
              <span class="text-[10.5px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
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

            <!-- Catalytic Mode -->
            <label class="ed-card-muted p-2.5 flex flex-col gap-1 text-xs">
              <span class="text-[10.5px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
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

            <!-- Reactant B -->
            <label
              class="ed-card-muted p-2.5 flex flex-col gap-1 text-xs"
              :style="isUnaryMode ? { opacity: 0.5 } : {}"
            >
              <span class="text-[10.5px] font-bold uppercase tracking-wider" style="color: var(--ed-text-muted)">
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

          <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div v-if="lastSynthesized" class="text-xs font-semibold" style="color: var(--ed-emerald)">
              ✦ Latest Product: <span class="font-mono-num font-bold">{{ lastSynthesized.formula }}</span> ({{ lastSynthesized.name }})
            </div>
            <div v-else class="text-xs" style="color: var(--ed-text-muted)">
              {{ reactionPreview ? 'Produces ' + reactionPreview.product.name : 'No available bond. Change the clusters or reaction.' }}
            </div>

            <button
              type="button"
              class="ed-btn ed-btn-terracotta !py-2 !px-4 !text-xs ml-auto"
              :disabled="!reactionPreview" @click="runCatalysis"
            >
              Run reaction
            </button>
          </div>
        </div>

        <!-- Dissolved Molecular Graphs Grid -->
        <div class="space-y-2 pb-3">
          <div class="flex items-center justify-between px-1">
            <span class="text-xs font-extrabold uppercase tracking-wider">
              Dissolved clusters
            </span>
            <button
              type="button"
              class="text-xs font-bold underline"
              style="color: var(--ed-lapis)"
              @click="uiStore.setScreen('garden')"
            >
              Garden →
            </button>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <MoleculeGraphCard
              v-for="(entry, idx) in molecules"
              :key="entry.chemical.id + '_' + idx"
              :chemical="entry.chemical"
              :amount="entry.amount"
            />
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { BABYLON_AQUEDUCT_PRESETS, reactSpring } from '../../flower/contextChemistry.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import MoleculeGraphCard from '../hud/MoleculeGraphCard.vue';

const store = useStore();
const uiStore = useUiStore();

const presets = BABYLON_AQUEDUCT_PRESETS;
const molIndexA = ref(0);
const molIndexB = ref(Math.min(3, store.ecosystemRef.aqueductContext.molecules.length - 1));
const reactionMode = ref('condense');
const lastSynthesized = ref(null);

const summary = computed(() => store.aqueductSummary);

const molecules = computed(() => {
  void store.simRevision;
  return store.ecosystemRef.aqueductContext.molecules || [];
});

// Normalization sorts by structure and may remove a depleted reactant.
watch(molecules, (next, previous) => {
  for (const index of [molIndexA, molIndexB]) {
    const key = previous[index.value]?.chemical.getStructuralKey();
    const found = next.findIndex(m => m.chemical.getStructuralKey() === key);
    index.value = found >= 0 ? found : Math.min(index.value, next.length - 1);
  }
});

const legacyWater = computed(() => molecules.value.some(m => m.chemical.nodes.some(n => n.type < 256)));

const reactionPreview = computed(() => {
  void molecules.value;
  return reactSpring(store.ecosystemRef.aqueductContext, molIndexA.value, molIndexB.value, reactionMode.value);
});

const isUnaryMode = computed(
  () => reactionMode.value === 'cyclize' || reactionMode.value === 'cleave',
);

function swatch(rgb) {
  return 'rgb(' + rgb.map(c => Math.round(c * 255)).join(',') + ')';
}

const springRgbCss = computed(() => {
  const parts = summary.value.swatches;
  const total = parts.reduce((s,m) => s+m.amount,0);
  return swatch([0,1,2].map(i => parts.reduce((s,m) => s+m.rgb[i]*m.amount,0)/total));
});

function onFlowInput(event) {
  const val = Number(event.target?.value);
  if (Number.isFinite(val)) {
    store.setSpringFlowRate(val);
  }
}

function runCatalysis() {
  lastSynthesized.value = null;
  const prod = store.catalyzeCrucibleReaction(
    molIndexA.value,
    molIndexB.value,
    reactionMode.value,
  );
  if (prod) {
    lastSynthesized.value = prod;
  }
}
</script>
