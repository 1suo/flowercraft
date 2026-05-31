<template>
  <div class="lab-panel-container absolute inset-0 pointer-events-none font-mono text-white select-none overflow-hidden">
    <!-- Clean play controls -->
    <div class="lab-status-bar">
      <div class="stat-block">
        <span>{{ stats.debrisCount ? 'Root' : 'Cells' }}</span>
        <strong>{{ stats.rootCellCount ?? stats.cellCount }}</strong>
        <small v-if="stats.debrisCount" :title="`${stats.debrisComponents} loose components`">
          Debris {{ stats.debrisCount }}
        </small>
      </div>
      <div class="stat-block">
        <span>Age</span>
        <strong class="text-blue-400">{{ stats.age }}</strong>
      </div>
      <div class="expression-block">
        <span>Expression</span>
        <div class="expression-meter">
          <strong>{{ stats.geneExecPercent }}%</strong>
          <div class="expression-track">
            <div class="expression-fill" :style="{ width: stats.geneExecPercent + '%' }"></div>
          </div>
        </div>
      </div>
      <div class="top-panel-actions">
        <button
          v-if="flowerStore.exampleGenotypes.length && !mutationMode"
          class="top-panel-button top-panel-examples"
          type="button"
          title="Example genotypes"
          aria-label="Example genotypes"
          @click="showExampleModal = true"
        >
          <Library :size="15" aria-hidden="true" />
        </button>
        <button
          class="top-panel-button top-panel-mint"
          type="button"
          title="Mint DNA"
          aria-label="Mint DNA"
          :disabled="minting"
          @click="$emit('mint')"
        >
          <span v-if="minting" class="panel-spinner" aria-hidden="true" />
          <Wallet v-else :size="15" aria-hidden="true" />
        </button>
        <button
          class="top-panel-button top-panel-settings"
          :class="{ active: panelOpen }"
          type="button"
          :title="panelOpen ? 'Close settings' : 'Open settings'"
          :aria-label="panelOpen ? 'Close settings' : 'Open settings'"
          :aria-pressed="panelOpen"
          @click="$emit('toggle-panel')"
        >
          <SlidersHorizontal :size="15" aria-hidden="true" />
        </button>
      </div>
    </div>

    <!-- Environment, genotype, and mutation popup -->
    <div v-if="panelOpen" class="panel-popup" :class="{ 'panel-popup-draft': mutationMode }" @click.stop>
      <div class="panel-popup-header">
        <div v-if="mutationMode" class="flex min-w-0 flex-1 items-center gap-3">
          <div class="flex items-center gap-2 text-[10px] text-primary-300 uppercase">
            <Sparkles :size="14" />
            Mutation
          </div>
          <span v-if="mutationParams?.dna" class="hidden sm:inline text-[9px] text-gray-500 font-mono">{{ mutationParams.dna }}</span>
        </div>

        <div v-else class="header-context-actions" @click.stop>
          <button
            type="button"
            class="mini-action text-cyan-200 border-cyan-500/30 bg-cyan-500/15 hover:bg-cyan-500 hover:text-dark-950"
            title="Regenerate random context"
            aria-label="Regenerate random context"
            @click="randomizeContext"
          >
            <Shuffle :size="13" aria-hidden="true" />
            Random
          </button>
          <button
            type="button"
            class="mini-action text-emerald-200 border-emerald-500/30 bg-emerald-500/15 hover:bg-emerald-500 hover:text-dark-950"
            title="Save current context"
            aria-label="Save current context"
            @click="saveEnvironmentContext"
          >
            <Save :size="13" aria-hidden="true" />
            Save
          </button>
        </div>
        
        <div class="flex items-center space-x-3">
          <div v-if="!mutationMode" class="header-tools" @click.stop>
            <div class="header-genome-control">
              <span>Genome</span>
              <input
                :value="flowerStore.newLineageGeneLength"
                type="range"
                min="2"
                max="512"
                step="2"
                aria-label="New lineage genotype length"
                @input="setNewLineageGeneLength"
              />
              <strong>{{ flowerStore.newLineageGenomeLength }}</strong>
            </div>
            <button @click="showContextModal = true" class="mini-action text-primary-300 border-primary-500/30 bg-primary-500/20 hover:bg-primary-500 hover:text-dark-950">
              <FolderOpen :size="13" />
              Saved
            </button>
          </div>
          
          <button
            type="button"
            class="close-panel"
            aria-label="Close panel"
            @click="$emit('close-panel')"
          >
            <X :size="14" />
          </button>
        </div>
      </div>

      <div class="panel-popup-body custom-scrollbar">
        <template v-if="mutationMode">
          <div class="mutation-controls">
            <div class="context-controls" @click.stop>
              <label>
                <span>Gene rate</span>
                <strong>{{ percent(flowerStore.mutationGeneRate) }}</strong>
              </label>
              <input
                :value="flowerStore.mutationGeneRate"
                type="range"
                min="0"
                max="1"
                step="0.01"
                @input="setMutationGeneRate"
              />
            </div>
            <div class="context-controls" @click.stop>
              <label>
                <span>Opcode rate</span>
                <strong>{{ percent(flowerStore.mutationOpcodeRate) }}</strong>
              </label>
              <input
                :value="flowerStore.mutationOpcodeRate"
                type="range"
                min="0"
                max="1"
                step="0.01"
                @input="setMutationOpcodeRate"
              />
            </div>
            <div class="mutation-range" @click.stop>
              <label class="mutation-range-control">
                <div class="mutation-range-header">
                  <span>Start</span>
                  <input
                    class="control-number"
                    :value="flowerStore.mutationRangeStart"
                    type="number"
                    min="0"
                    :max="rangeMax"
                    step="1"
                    @change="setMutationRangeStart"
                  />
                </div>
                <input
                  :value="flowerStore.mutationRangeStart"
                  type="range"
                  min="0"
                  :max="rangeMax"
                  step="1"
                  @input="setMutationRangeStart"
                />
              </label>
              <label class="mutation-range-control">
                <div class="mutation-range-header">
                  <span>End</span>
                  <input
                    class="control-number"
                    :value="flowerStore.mutationRangeEnd"
                    type="number"
                    min="1"
                    :max="rangeMax"
                    step="1"
                    @change="setMutationRangeEnd"
                  />
                </div>
                <input
                  :value="flowerStore.mutationRangeEnd"
                  type="range"
                  min="1"
                  :max="rangeMax"
                  step="1"
                  @input="setMutationRangeEnd"
                />
              </label>
            </div>
          </div>
          <div class="mutation-grid">
            <div class="mutation-param">
              <span>Gene rate</span>
              <strong>{{ percent(mutationParams?.geneRate) }}</strong>
            </div>
            <div class="mutation-param">
              <span>Opcode rate</span>
              <strong>{{ percent(mutationParams?.opcodeRate) }}</strong>
            </div>
            <div class="mutation-param">
              <span>Changed genes</span>
              <strong>{{ mutationParams?.changedGenes ?? 0 }}/{{ mutationParams?.totalGenes ?? 0 }}</strong>
            </div>
            <div class="mutation-param">
              <span>Changed bases</span>
              <strong>{{ mutationParams?.changedBases ?? 0 }}/{{ mutationParams?.totalBases ?? 0 }}</strong>
            </div>
            <div class="mutation-param">
              <span>Range</span>
              <strong>{{ mutationParams?.rangeStart ?? flowerStore.mutationRangeStart }}-{{ mutationParams?.rangeEnd ?? flowerStore.mutationRangeEnd }}</strong>
            </div>
            <div class="mutation-param">
              <span>Genome</span>
              <strong>{{ mutationParams?.genomeLength ?? genomeLength }}</strong>
            </div>
            <div class="mutation-param">
              <span>Preview steps</span>
              <strong>{{ mutationParams?.previewAge ?? flowerStore.mutationAutoGrowAge }}</strong>
            </div>
            <div class="mutation-param">
              <span>Generation</span>
              <strong>G{{ mutationParams?.parentGeneration ?? 0 }} -> G{{ mutationParams?.childGeneration ?? 1 }}</strong>
            </div>
          </div>
        </template>

        <template v-else>
          <div class="panel-tabs" @click.stop>
            <button
              v-for="tab in panelTabs"
              :key="tab.id"
              class="panel-tab"
              :class="{ active: activePanelTab === tab.id }"
              type="button"
              @click="activePanelTab = tab.id"
            >
              {{ tab.label }}
            </button>
          </div>

          <template v-if="activePanelTab === 'context'">
            <div class="context-controls" @click.stop>
              <label>
                <span>Default amount</span>
                <strong>{{ flowerStore.defaultContextAmount }}</strong>
              </label>
              <input
                :value="flowerStore.defaultContextAmount"
                type="range"
                min="500"
                max="50000"
                step="500"
                @input="setDefaultContextAmount"
              />
            </div>
            <div class="context-controls" @click.stop>
              <label>
                <span>Default count</span>
                <strong>{{ flowerStore.defaultContextCount }}</strong>
              </label>
              <input
                :value="flowerStore.defaultContextCount"
                type="range"
                min="1"
                max="64"
                step="1"
                @input="setDefaultContextCount"
              />
            </div>

            <div class="space-y-2">
              <span class="text-[8px] font-normal text-gray-500 capitalize px-1">Context</span>
              <div class="flex flex-wrap gap-1.5 content-start">
                <ChemicalTag
                  v-for="chem in chemicals"
                  :key="chem.id"
                  :chemical="chem.chemical"
                  :amount="chem.amount"
                  size="md"
                />
              </div>
            </div>

            <div v-if="flowerStore.customChemicals.length" class="space-y-2 pb-2">
              <span class="text-[8px] font-normal text-gray-500 capitalize px-1">Library</span>
              <div class="flex flex-wrap gap-1.5 content-start">
                <div
                  v-for="saved in flowerStore.customChemicals"
                  :key="saved.notation"
                  class="relative group"
                >
                  <ChemicalTag
                    :chemical="Chemical.fromSerialized(saved)"
                    size="md"
                    variant="solid"
                    :interactive="false"
                    @tap="$emit('add-chem', saved, 10)"
                  />
                  <div class="absolute inset-0 flex-center pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity">
                    <span class="bg-primary-500 text-dark-950 text-[7px] font-normal px-1 rounded">INJECT</span>
                  </div>
                </div>
              </div>
            </div>
          </template>

          <template v-else>
            <button
              type="button"
              class="genotype-explorer-action"
              @click="$emit('view-genotype')"
            >
              <Dna :size="15" aria-hidden="true" />
              DNA Explorer
            </button>
            <div class="context-controls" @click.stop>
              <label>
                <span>Genes</span>
                <input
                  class="control-number"
                  :value="flowerStore.newLineageGeneCount"
                  type="number"
                  min="1"
                  max="128"
                  step="1"
                  @change="setNewLineageGeneCount"
                />
              </label>
              <input
                :value="flowerStore.newLineageGeneCount"
                type="range"
                min="1"
                max="128"
                step="1"
                @input="setNewLineageGeneCount"
              />
            </div>
            <div class="context-controls" @click.stop>
              <label>
                <span>Gene size</span>
                <input
                  class="control-number"
                  :value="flowerStore.newLineageGeneLength"
                  type="number"
                  min="2"
                  max="512"
                  step="2"
                  @change="setNewLineageGeneLength"
                />
              </label>
              <input
                :value="flowerStore.newLineageGeneLength"
                type="range"
                min="2"
                max="512"
                step="2"
                @input="setNewLineageGeneLength"
              />
            </div>
            <div class="mutation-grid">
              <div class="mutation-param">
                <span>Genome</span>
                <strong>{{ flowerStore.newLineageGenomeLength }}</strong>
              </div>
              <div class="mutation-param">
                <span>Opcodes</span>
                <strong>{{ Math.floor(flowerStore.newLineageGenomeLength / 2) }}</strong>
              </div>
            </div>
          </template>
        </template>
      </div>
    </div>

    <!-- Evaluator Winner Selection Modal -->
    <div v-if="showExampleModal" @click="showExampleModal = false" class="fixed inset-0 bg-black/60 backdrop-blur-sm flex-center z-[100] pointer-events-auto">
      <div @click.stop class="bg-glass-bg border border-glass-border rounded-2xl p-6 max-w-lg w-full mx-4 shadow-2xl">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-sm text-white">Evaluator Winners</h3>
          <button @click="showExampleModal = false" class="text-gray-500 hover:text-white" aria-label="Close example genotypes">
            <X :size="16" />
          </button>
        </div>

        <div class="space-y-2 max-h-96 overflow-y-auto custom-scrollbar">
          <button
            v-for="example in flowerStore.exampleGenotypes"
            :key="example.id"
            type="button"
            class="example-card group"
            @click="selectExample(example)"
          >
            <div class="min-w-0">
              <div class="truncate text-[10px] text-white group-hover:text-primary-300">{{ example.name }}</div>
              <div class="mt-1 flex flex-wrap gap-2 text-[8px] text-gray-500">
                <span>Score {{ formatMetric(example.score) }}</span>
                <span>{{ example.cells ?? 0 }} cells</span>
                <span>D{{ example.metrics?.topology?.maxDistance ?? 0 }}</span>
                <span>{{ example.genes ?? 0 }}g/{{ example.genomeLength ?? 0 }}b</span>
              </div>
            </div>
            <ChevronRight class="shrink-0 text-gray-600 group-hover:text-primary-500" :size="16" />
          </button>
        </div>

        <div v-if="!flowerStore.exampleGenotypes.length" class="text-center py-8 text-gray-500 text-[10px]">
          No evaluator examples saved
        </div>
      </div>
    </div>

    <!-- Context Selection Modal -->
    <div v-if="showContextModal" @click="showContextModal = false" class="fixed inset-0 bg-black/60 backdrop-blur-sm flex-center z-[100] pointer-events-auto">
      <div @click.stop class="bg-glass-bg border border-glass-border rounded-2xl p-6 max-w-md w-full mx-4 shadow-2xl">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-sm text-white">Load Chemical Context</h3>
          <button @click="showContextModal = false" class="text-gray-500 hover:text-white">
            <X :size="16" />
          </button>
        </div>
        
        <div class="mb-4 px-4 py-3 rounded-xl bg-black/40 border border-white/10">
          <label class="text-[9px] text-gray-500 block mb-2">Amount Multiplier: {{ flowerStore.contextMultiplier }}×</label>
          <input 
            :value="flowerStore.contextMultiplier"
            type="range" 
            min="1" 
            max="10"
            class="w-full"
            @input="setContextMultiplier"
          />
        </div>

        <div class="space-y-2 max-h-96 overflow-y-auto custom-scrollbar">
          <button 
            v-for="ctx in chemicalStore.allContexts" 
            :key="ctx.id"
            @click="loadContextToFlower(ctx.id)"
            class="w-full text-left px-4 py-3 rounded-xl bg-black/40 border border-white/10 hover:border-primary-500/50 hover:bg-primary-500/10 transition-all group"
          >
            <div class="flex items-center justify-between">
              <div>
                <div class="text-[10px] text-white group-hover:text-primary-400">{{ ctx.name }}</div>
                <div class="text-[8px] text-gray-500 mt-0.5">{{ ctx.stats.mols }} molecules × {{ flowerStore.contextMultiplier }}</div>
              </div>
              <ChevronRight class="text-gray-600 group-hover:text-primary-500" :size="16" />
            </div>
          </button>
        </div>
        
        <div v-if="!chemicalStore.allContexts.length" class="text-center py-8 text-gray-500 text-[10px]">
          No saved contexts
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import {
  ChevronRight,
  Dna,
  FolderOpen,
  Library,
  Save,
  SlidersHorizontal,
  Sparkles,
  Shuffle,
  Wallet,
  X,
} from 'lucide-vue-next';
import { ChemicalTag } from '../ui';
import { useFlowerStore } from '../../store/flowerStore';
import { useChemicalStore } from '../../store/chemicalStore';
import { useUiStore } from '../../store/uiStore';
import { Chemical } from '../../flower/chemical.js';

const flowerStore = useFlowerStore();
const chemicalStore = useChemicalStore();
const uiStore = useUiStore();
const panelTabs = [
  { id: 'context', label: 'Context' },
  { id: 'genotype', label: 'Genotype' },
];

const props = defineProps({
  chemicals: { type: Array, default: () => [] },
  stats: { type: Object, default: () => ({ cellCount: 0, age: 0, geneExecPercent: 0 }) },
  mutationMode: { type: Boolean, default: false },
  mutationParams: { type: Object, default: null },
  genomeLength: { type: Number, default: 0 },
  panelOpen: { type: Boolean, default: false },
  minting: { type: Boolean, default: false },
});
const emit = defineEmits(['add-chem', 'add-notation-chem', 'load-context', 'close-panel', 'view-genotype', 'toggle-panel', 'mint', 'select-example']);
const activePanelTab = ref('context');
const showContextModal = ref(false);
const showExampleModal = ref(false);

if (flowerStore.contextMode === 'manual') {
  flowerStore.setContextMode('autoinject');
}

function loadContextToFlower(contextId) {
  emit('load-context', contextId, flowerStore.contextMultiplier);
  showContextModal.value = false;
}

function randomizeContext() {
  const source = flowerStore.regenerateEnvironmentContextSource();
  activePanelTab.value = 'context';
  uiStore.addToast({
    type: 'info',
    title: 'Context randomized',
    message: `${source?.length || 0} environment molecules regenerated.`,
  });
}

function saveEnvironmentContext() {
  const source = flowerStore.environmentContextSource || flowerStore.getSimulationSettings().contextSource || [];
  let molecules = source
    .map(item => item?.molecule ? Chemical.fromSerialized(item.molecule) : null)
    .filter(Boolean);

  if (!molecules.length) {
    molecules = props.chemicals
      .map(item => item?.chemical)
      .filter(Boolean);
  }

  if (!molecules.length) {
    uiStore.addToast({ type: 'warning', title: 'Context empty', message: 'No environment molecules to save.' });
    return;
  }

  const contextId = chemicalStore.saveContext(`Context ${new Date().toLocaleString()}`, molecules);
  chemicalStore.setCurrentContext(contextId);
  uiStore.addToast({ type: 'success', title: 'Context saved', message: `${molecules.length} molecules saved.` });
}

function selectExample(example) {
  emit('select-example', example);
  showExampleModal.value = false;
}

function setMutationGeneRate(event) {
  flowerStore.setMutationGeneRate(event.target.value);
}

function setMutationOpcodeRate(event) {
  flowerStore.setMutationOpcodeRate(event.target.value);
}

function setMutationRangeStart(event) {
  const nextStart = Math.min(
    Math.max(0, Number(event.target.value)),
    Math.max(0, flowerStore.mutationRangeEnd - 1),
  );
  flowerStore.setMutationRangeStart(nextStart);
}

function setMutationRangeEnd(event) {
  const nextEnd = Math.max(
    flowerStore.mutationRangeStart + 1,
    Math.min(rangeMax.value, Number(event.target.value)),
  );
  flowerStore.setMutationRangeEnd(nextEnd);
}

function setContextMultiplier(event) {
  flowerStore.setContextMultiplier(event.target.value);
}

function setDefaultContextAmount(event) {
  flowerStore.setDefaultContextAmount(event.target.value);
}

function setDefaultContextCount(event) {
  flowerStore.setDefaultContextCount(event.target.value);
}

function setNewLineageGeneCount(event) {
  flowerStore.setNewLineageGeneCount(event.target.value);
}

function setNewLineageGeneLength(event) {
  flowerStore.setNewLineageGeneLength(event.target.value);
}

function percent(value) {
  const normalized = Number(value);
  if (!Number.isFinite(normalized)) return '0%';
  return `${Math.round(normalized * 100)}%`;
}

function formatMetric(value) {
  const normalized = Number(value);
  if (!Number.isFinite(normalized)) return '0.000';
  return normalized.toFixed(3);
}

const rangeMax = computed(() => Math.max(1, props.genomeLength || 0, flowerStore.mutationRangeEnd));
</script>

<style scoped>
.lab-status-bar {
  @apply absolute top-3 left-3 right-3 pointer-events-auto bg-glass-bg rounded-lg px-3 py-2 border border-glass-border backdrop-blur-glass shadow-glass grid items-center gap-2 text-[10px] z-[60] overflow-hidden;
  grid-template-columns: 3.2rem 3.2rem minmax(6rem, 1fr) auto;
  min-height: 3.25rem;
  max-height: 3.25rem;
}

.stat-block {
  @apply flex min-w-0 flex-col overflow-hidden;
}

.stat-block span,
.expression-block span {
  @apply truncate text-[8px] text-gray-500 uppercase;
}

.stat-block strong {
  @apply truncate text-base font-normal text-primary-500 leading-none;
}

.stat-block small {
  @apply truncate text-[8px] font-normal leading-none text-amber-300;
}

.expression-block {
  @apply flex min-w-[80px] flex-col items-start overflow-hidden;
}

.expression-block strong {
  @apply text-[9px] text-purple-400 font-normal;
}

.expression-meter {
  @apply flex items-center gap-2;
}

.expression-track {
  @apply h-1 w-12 shrink-0 overflow-hidden rounded-full bg-black/40;
}

.expression-fill {
  @apply h-full bg-purple-500 shadow-glow-purple transition-all duration-700;
}

.top-panel-actions {
  @apply flex shrink-0 items-center justify-end gap-1.5;
}

.top-panel-button {
  @apply flex h-8 w-8 items-center justify-center rounded-lg border backdrop-blur-glass transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.top-panel-mint {
  @apply border-purple-500/30 bg-purple-500/15 text-purple-200 hover:bg-purple-500 hover:text-white;
}

.top-panel-settings {
  @apply border-glass-border bg-white/5 text-white hover:bg-white/10;
}

.top-panel-settings.active {
  @apply border-primary-500/60 bg-primary-500/20 text-primary-200;
}

.top-panel-examples {
  @apply border-emerald-500/30 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500 hover:text-dark-950;
}

.panel-spinner {
  @apply h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin;
}

@media (max-width: 640px) {
  .lab-status-bar {
    grid-template-columns: 2.6rem 2.6rem minmax(4.2rem, 1fr) auto;
    gap: 0.375rem;
    padding-left: 0.5rem;
    padding-right: 0.5rem;
  }
}

@media (max-width: 420px) {
  .lab-status-bar {
    grid-template-columns: 2.4rem 2.4rem minmax(3.6rem, 1fr) auto;
  }

  .panel-popup {
    top: calc(6.45rem + env(safe-area-inset-top));
    bottom: calc(5.25rem + env(safe-area-inset-bottom));
  }

  .panel-popup-draft {
    top: calc(8.35rem + env(safe-area-inset-top));
  }
}

.context-controls {
  @apply rounded-lg border border-white/10 bg-black/30 px-3 py-2;
}

.context-controls label {
  @apply mb-2 flex items-center justify-between text-[8px] uppercase text-gray-500;
}

.context-controls strong {
  @apply font-normal text-blue-300;
}

.context-controls input {
  @apply w-full;
}

.context-controls .control-number {
  @apply h-7 w-20 rounded-md border border-white/10 bg-white/5 px-2 text-right font-mono text-[10px] text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.header-tools {
  @apply flex items-center gap-2 rounded-xl border border-white/5 bg-black/20 px-2 py-1 shadow-inner;
}

.header-context-actions {
  @apply flex min-w-0 flex-1 items-center gap-2;
}

.header-genome-control {
  @apply hidden min-w-[8rem] items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-2 py-1 sm:flex;
  max-width: 13rem;
}

.header-genome-control span {
  @apply text-[8px] uppercase text-gray-500;
}

.header-genome-control input {
  @apply min-w-0 flex-1;
}

.header-genome-control strong {
  @apply w-10 text-right text-[9px] font-normal text-primary-300;
}

.genotype-explorer-action {
  @apply inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-purple-500/30 bg-purple-500/15 px-3 text-[10px] uppercase text-purple-200 transition-colors hover:bg-purple-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.panel-tabs {
  @apply grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-black/30 p-1;
}

.panel-tab {
  @apply h-8 rounded-md text-[9px] uppercase text-gray-500 transition-colors hover:text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.panel-tab.active {
  @apply bg-primary-500 text-dark-950 shadow-lg shadow-primary-500/20;
}

.mutation-controls {
  @apply grid grid-cols-1 gap-2;
}

.mutation-range {
  @apply grid grid-cols-2 gap-2;
}

.mutation-range-control {
  @apply rounded-lg border border-white/10 bg-black/30 px-3 py-2;
}

.mutation-range-header {
  @apply mb-2 flex items-center justify-between gap-2;
}

.mutation-range-header span {
  @apply block text-[8px] uppercase text-gray-500;
}

.mutation-range input {
  @apply w-full;
}

.mutation-range .control-number {
  @apply h-8 w-full rounded-md border border-white/10 bg-white/5 px-2 font-mono text-[10px] text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.mutation-range-header .control-number {
  @apply h-7 w-24 text-right;
}

.mutation-grid {
  @apply grid grid-cols-2 gap-2;
}

.mutation-param {
  @apply rounded-lg border border-white/10 bg-black/30 px-3 py-2;
}

.mutation-param span {
  @apply block text-[8px] uppercase text-gray-500;
}

.mutation-param strong {
  @apply mt-1 block truncate font-mono text-[11px] font-normal text-white;
}

.panel-popup {
  @apply absolute left-3 right-3 pointer-events-auto bg-glass-bg rounded-lg border border-glass-border backdrop-blur-glass shadow-glass flex flex-col min-w-0 z-[80] overflow-hidden;
  top: calc(6.65rem + env(safe-area-inset-top));
  bottom: calc(5.75rem + env(safe-area-inset-bottom));
}

.panel-popup-draft {
  top: calc(8.55rem + env(safe-area-inset-top));
}

.panel-popup-header {
  @apply flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3;
}

.panel-popup-body {
  @apply flex flex-col gap-4 overflow-y-auto px-4 py-4;
}

.close-panel {
  @apply flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-gray-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.mini-action {
  @apply inline-flex items-center gap-1.5 px-2.5 py-1 text-[9px] font-normal rounded-md bg-blue-600/20 border border-blue-500/30 text-blue-300 hover:bg-blue-500 hover:text-white transition-all active:scale-95 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.example-card {
  @apply flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-left transition-all hover:border-primary-500/50 hover:bg-primary-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.custom-scrollbar::-webkit-scrollbar { width: 3px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 10px; }

.lab-panel-container {
  /* Use safe area insets for mobile */
  padding-bottom: env(safe-area-inset-bottom);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@keyframes zoom-in {
  from { transform: scale(0.95); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}

.animate-in {
  animation: zoom-in 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
}
</style>
