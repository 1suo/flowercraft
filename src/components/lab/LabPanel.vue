<template>
  <div class="lab-panel-container absolute inset-0 pointer-events-none font-mono text-white select-none overflow-hidden">
    <!-- Clean play controls -->
    <div class="lab-status-bar">
      <div class="stat-block">
        <span>Cells</span>
        <strong>{{ stats.cellCount }}</strong>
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
      <div class="mutation-age-control" aria-label="Growth step count">
        <span>Steps</span>
        <input
          :value="flowerStore.mutationAutoGrowAge"
          type="number"
          min="1"
          max="1000"
          step="10"
          @change="setMutationAge"
        />
        <button
          class="grow-button"
          type="button"
          :disabled="stats.isGrowing"
          title="Grow by the configured step count"
          @click="triggerGrow"
        >
          <span v-if="stats.isGrowing" class="grow-spinner" aria-hidden="true" />
          <Play v-else :size="12" />
          {{ stats.isGrowing ? 'Growing' : 'Grow' }}
        </button>
      </div>
    </div>

    <!-- Environment & chemistry drawer -->
    <div 
      class="chemistry-drawer"
      :class="isChemistryFolded ? 'h-12' : 'h-[46vh] p-4'"
    >
      <div 
        @click="isChemistryFolded = !isChemistryFolded"
        class="flex items-center justify-between cursor-pointer group px-4 h-12 shrink-0"
        :class="!isChemistryFolded ? 'mb-3 border-b border-white/10 pb-3 px-1 h-auto' : ''"
      >
        <div v-if="mutationMode" class="flex min-w-0 flex-1 items-center gap-3">
          <div class="flex items-center gap-2 text-[10px] text-primary-300 uppercase">
            <Sparkles :size="14" />
            Mutation
          </div>
          <span v-if="mutationParams?.dna" class="hidden sm:inline text-[9px] text-gray-500 font-mono">{{ mutationParams.dna }}</span>
          <div v-if="isChemistryFolded" class="header-rate-control" @click.stop>
            <span>Gene</span>
            <input
              :value="flowerStore.mutationGeneRate"
              type="range"
              min="0"
              max="1"
              step="0.01"
              aria-label="Gene mutation rate"
              @input="setMutationGeneRate"
            />
            <strong>{{ percent(flowerStore.mutationGeneRate) }}</strong>
          </div>
        </div>

        <div v-else class="flex min-w-0 items-center space-x-4">
          <div v-if="!isChemistryFolded" class="flex items-center bg-black/40 rounded-full border border-white/10 p-0.5 shadow-inner" @click.stop>
            <button
              v-for="mode in contextModes"
              :key="mode.id"
              @click="flowerStore.setContextMode(mode.id)"
              class="target-button"
              :class="flowerStore.contextMode === mode.id ? 'bg-blue-500 text-white shadow-lg shadow-blue-500/20' : 'text-gray-500 hover:text-gray-300'"
            >
              {{ mode.label }}
            </button>
          </div>
          <span v-if="isChemistryFolded" class="text-[10px] font-normal text-gray-400 capitalize group-hover:text-primary-500 transition-colors hidden sm:flex items-center gap-2">
            <FlaskConical :size="14" />
            Chemistry <span class="text-[8px] opacity-40">({{ chemicals.length }})</span>
          </span>
        </div>
        
        <div class="flex items-center space-x-3">
          <div v-if="!mutationMode" class="flex items-center space-x-1.5 bg-black/20 px-2 py-1 rounded-xl border border-white/5 shadow-inner" @click.stop>
            <button @click="showRandomModal = true" class="mini-action">
              <Shuffle :size="13" />
              Random
            </button>
            <button @click="showContextModal = true" class="mini-action text-primary-300 border-primary-500/30 bg-primary-500/20 hover:bg-primary-500 hover:text-dark-950">
              <FolderOpen :size="13" />
              Context
            </button>
          </div>
          
          <div class="w-6 h-6 rounded-full bg-white/5 flex items-center justify-center text-gray-500 group-hover:text-white transition-all" :class="{ 'rotate-180': isChemistryFolded }">
            <ChevronDown :size="14" />
          </div>
        </div>
      </div>

      <div v-if="!isChemistryFolded" class="flex-1 overflow-y-auto custom-scrollbar pr-1 pt-1 opacity-100 transition-opacity duration-300 flex flex-col gap-4">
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
          <div class="drawer-tabs" @click.stop>
            <button
              v-for="tab in drawerTabs"
              :key="tab.id"
              class="drawer-tab"
              :class="{ active: activeDrawerTab === tab.id }"
              type="button"
              @click="activeDrawerTab = tab.id"
            >
              {{ tab.label }}
            </button>
          </div>

          <template v-if="activeDrawerTab === 'context'">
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

    <!-- Random Chemicals Modal -->
    <div v-if="showRandomModal" @click="showRandomModal = false" class="fixed inset-0 bg-black/60 backdrop-blur-sm flex-center z-[100] pointer-events-auto">
      <div @click.stop class="bg-glass-bg border border-glass-border rounded-2xl p-6 max-w-sm w-full mx-4 shadow-2xl">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-sm text-white">Add Random Chemicals</h3>
          <button @click="showRandomModal = false" class="text-gray-500 hover:text-white">
            <X :size="16" />
          </button>
        </div>
        
        <div class="mb-4 px-4 py-3 rounded-xl bg-black/40 border border-white/10">
          <label class="text-[9px] text-gray-500 block mb-2">Amount: {{ randomAmount }}</label>
          <input 
            v-model.number="randomAmount" 
            type="range" 
            min="1" 
            max="250"
            class="w-full"
          />
        </div>
        
        <button 
          @click="addRandomChemicals"
          class="w-full px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[10px] transition-all active:scale-95"
        >
          Add {{ randomAmount }} Random Chemicals
        </button>
      </div>
    </div>

  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import {
  ChevronDown,
  ChevronRight,
  FlaskConical,
  FolderOpen,
  Play,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-vue-next';
import { ChemicalTag } from '../ui';
import { useFlowerStore } from '../../store/flowerStore';
import { useChemicalStore } from '../../store/chemicalStore';
import { Chemical } from '../../flower/chemical.js';

const flowerStore = useFlowerStore();
const chemicalStore = useChemicalStore();
const ENV_TARGET = 'env';
const contextModes = [
  { id: 'autoinject', label: 'Auto' },
  { id: 'endless', label: 'Endless' },
];
const drawerTabs = [
  { id: 'context', label: 'Context' },
  { id: 'genotype', label: 'Genotype' },
];

const props = defineProps({
  chemicals: { type: Array, default: () => [] },
  stats: { type: Object, default: () => ({ cellCount: 0, age: 0, geneExecPercent: 0 }) },
  mutationMode: { type: Boolean, default: false },
  mutationParams: { type: Object, default: null },
  genomeLength: { type: Number, default: 0 },
});
const emit = defineEmits(['grow', 'add-chem', 'add-random-chem', 'add-notation-chem', 'load-context']);
const isChemistryFolded = ref(true);
const activeDrawerTab = ref('context');
const showContextModal = ref(false);
const showRandomModal = ref(false);
const randomAmount = ref(10);

if (flowerStore.contextMode === 'manual') {
  flowerStore.setContextMode('autoinject');
}

function loadContextToFlower(contextId) {
  emit('load-context', contextId, flowerStore.contextMultiplier);
  showContextModal.value = false;
}

function addRandomChemicals() {
  emit('add-random-chem', randomAmount.value, ENV_TARGET);
  showRandomModal.value = false;
}

function triggerGrow() {
  emit('grow', flowerStore.mutationAutoGrowAge);
}

function setMutationAge(event) {
  flowerStore.setMutationAutoGrowAge(event.target.value);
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

const rangeMax = computed(() => Math.max(1, props.genomeLength || 0, flowerStore.mutationRangeEnd));
</script>

<style scoped>
.lab-status-bar {
  @apply absolute top-3 left-3 right-3 pointer-events-auto bg-glass-bg rounded-lg px-3 py-2 border border-glass-border backdrop-blur-glass shadow-glass grid items-center gap-2 text-[10px] z-[60] overflow-hidden;
  grid-template-columns: 3.2rem 3.2rem minmax(8rem, 1fr) 10rem;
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

.mutation-age-control {
  @apply flex w-40 shrink-0 items-center gap-1 overflow-hidden rounded-lg bg-black/30 border border-white/5 p-1 whitespace-nowrap;
}

.mutation-age-control span {
  @apply pl-2 pr-1 text-[8px] uppercase text-gray-500;
}

.mutation-age-control input {
  @apply h-8 w-16 rounded-md border border-white/10 bg-white/5 px-2 text-[10px] text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.grow-button {
  @apply inline-flex h-8 w-[4.75rem] shrink-0 items-center justify-center gap-1 rounded-md border border-primary-500/30 bg-primary-500/10 px-2 text-[9px] uppercase text-primary-300 transition-colors hover:bg-primary-500 hover:text-dark-950 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.grow-spinner {
  @apply h-3 w-3 rounded-full border border-current border-t-transparent animate-spin;
}

@media (max-width: 640px) {
  .lab-status-bar {
    grid-template-columns: 2.6rem 2.6rem minmax(4.2rem, 1fr) 8.25rem;
    gap: 0.375rem;
    padding-left: 0.5rem;
    padding-right: 0.5rem;
  }

  .mutation-age-control {
    width: 8.25rem;
  }

  .mutation-age-control span {
    @apply sr-only;
  }

  .mutation-age-control input {
    @apply h-7 w-14 px-1.5;
  }

  .grow-button {
    @apply h-7 w-16 px-1 text-[8px];
  }
}

@media (max-width: 420px) {
  .lab-status-bar {
    grid-template-columns: 2.4rem 2.4rem minmax(4rem, 1fr) 8.25rem;
  }

  .mutation-age-control {
    width: 100%;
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

.header-rate-control {
  @apply ml-auto flex min-w-[7rem] flex-1 items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-2 py-1;
  max-width: 12rem;
}

.header-rate-control span {
  @apply text-[8px] uppercase text-gray-500;
}

.header-rate-control input {
  @apply min-w-0 flex-1;
}

.header-rate-control strong {
  @apply w-9 text-right text-[9px] font-normal text-primary-300;
}

.drawer-tabs {
  @apply grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-black/30 p-1;
}

.drawer-tab {
  @apply h-8 rounded-md text-[9px] uppercase text-gray-500 transition-colors hover:text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.drawer-tab.active {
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

.chemistry-drawer {
  @apply absolute bottom-3 left-3 right-3 pointer-events-auto bg-glass-bg rounded-lg border border-glass-border backdrop-blur-glass shadow-glass flex flex-col min-w-0 z-50 transition-all duration-500 ease-in-out overflow-hidden;
}

.target-button {
  @apply px-3 py-1 rounded-full text-[9px] capitalize font-normal transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.mini-action {
  @apply inline-flex items-center gap-1.5 px-2.5 py-1 text-[9px] font-normal rounded-md bg-blue-600/20 border border-blue-500/30 text-blue-300 hover:bg-blue-500 hover:text-white transition-all active:scale-95 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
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
