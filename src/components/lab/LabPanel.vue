<template>
  <div class="lab-panel-container absolute inset-0 pointer-events-none font-mono text-white select-none overflow-hidden">
    <div v-if="workflowMode !== 'normal'" class="workflow-indicator"><Sparkles v-if="workflowMode === 'mutation'" :size="12" /><Dices v-else-if="workflowMode === 'new-lineage'" :size="12" /><FlaskConical v-else :size="12" />{{ workflowTitle }}</div>
    <div v-if="showStats" class="lab-stats-panels">
      <div v-if="formSummary" class="morphology-chip fc-stat">{{ formSummary }}</div>
      <div class="stat-card fc-stat stat-number">
        <span>CELLS</span>
        <strong>{{ stats.rootCellCount ?? stats.cellCount }}</strong>
        <small v-if="stats.debrisCount">+{{ stats.debrisCount }} loose</small>
      </div>
      <div class="stat-card fc-stat stat-number">
        <span>AGE</span>
        <strong>{{ stats.age }}</strong>
      </div>
      <div class="stat-card fc-stat expression-card">
        <div class="stat-heading"><span>EXPRESSION</span><strong>{{ stats.geneExecPercent }}%</strong></div>
        <div class="expression-track">
          <div class="expression-fill" :style="{ width: stats.geneExecPercent + '%' }"></div>
        </div>
      </div>
    </div>
    <!-- Environment and mutation popup -->
    <div v-if="panelOpen && workflowMode !== 'normal'" class="panel-popup panel-popup-draft fc-surface" @click.stop>
      <div class="panel-popup-header">
        <div v-if="workflowMode !== 'normal'" class="mode-heading">
          <div>
            <Dices v-if="workflowMode === 'new-lineage'" :size="14" />
            <FlaskConical v-else-if="workflowMode === 'chemical-context'" :size="14" />
            <Sparkles v-else :size="14" />
            {{ workflowTitle }}
          </div>
          <span v-if="mutationParams?.dna" class="hidden sm:inline text-[9px] text-gray-500 font-mono">{{ mutationParams.dna }}</span>
        </div>

        <div class="flex items-center space-x-3">
          <button
            type="button"
            class="close-panel fc-icon-button"
            aria-label="Close panel"
            @click="$emit('close-panel')"
          >
            <X :size="14" />
          </button>
        </div>
      </div>

      <div class="panel-popup-body custom-scrollbar" :class="{ 'panel-popup-body-chemistry': workflowMode === 'chemical-context' }">
        <template v-if="workflowMode === 'chemical-context'">
          <div class="embedded-chemistry" :class="{ 'embedded-chemistry-locked': !chemistryUnlocked }">
            <ContextChemistryEditor v-if="chemistryUnlocked" @context-updated="emit('regrow-flower', $event)" />
            <LicenseGate
              v-else
              @purchased="emit('regrow-flower', { title: 'License active', message: 'Chemistry workbench unlocked.' })"
              @purchase="purchaseLicense"
            />
          </div>
        </template>
        <template v-else-if="mutationMode">
          <div class="mutation-controls">
            <div class="breeding-section" @click.stop>
              <div class="breeding-row-head">
                <span>Mutation stride</span>
                <strong>{{ flowerStore.mutationStride }}</strong>
              </div>
              <div class="stride-segmented" role="group" aria-label="Mutation stride">
                <button
                  v-for="option in strideOptions"
                  :key="option.id"
                  type="button"
                  class="stride-pill"
                  :class="{ active: flowerStore.mutationStride === option.id }"
                  :aria-pressed="flowerStore.mutationStride === option.id"
                  @click="selectStride(option.id)"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>
            <div class="trait-pins" @click.stop>
              <button
                type="button"
                class="trait-pin"
                :class="{ active: flowerStore.lockShape }"
                :aria-pressed="flowerStore.lockShape"
                @click="toggleLockShape"
              >
                <Lock :size="12" aria-hidden="true" />
                <span>Lock Shape</span>
              </button>
              <button
                type="button"
                class="trait-pin"
                :class="{ active: flowerStore.lockColor }"
                :aria-pressed="flowerStore.lockColor"
                @click="toggleLockColor"
              >
                <Lock :size="12" aria-hidden="true" />
                <span>Lock Color</span>
              </button>
            </div>
            <div class="breeding-partner" @click.stop>
              <button
                type="button"
                class="partner-picker-btn fc-control"
                @click="emit('open-partner-picker')"
              >
                <span>× Cross-Pollinate</span>
                <small>{{ partnerNode ? `G${partnerNode.generation ?? 0}` : 'Pick Parent B' }}</small>
              </button>
              <div v-if="partnerNode" class="partner-badge">
                <span>× G{{ partnerNode.generation ?? 0 }} · {{ String(partnerNode.genotypeHex || '').slice(0, 8) }}</span>
                <button
                  type="button"
                  class="fc-icon-button"
                  aria-label="Clear cross-pollination partner"
                  title="Clear Parent B"
                  @click="clearPartner"
                >
                  <X :size="12" aria-hidden="true" />
                </button>
              </div>
            </div>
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
            <label class="mutation-toggle" @click.stop>
              <span>Mutate chemistry</span>
              <input
                :checked="flowerStore.mutationContextEnabled"
                type="checkbox"
                @change="setMutationContextEnabled"
              />
            </label>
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
            <div class="mutation-param">
              <span>Chemistry</span>
              <strong>{{ mutationParams?.contextMode === 'mutated' ? 'Mutated' : 'Inherited' }}</strong>
            </div>
          </div>
        </template>

        <template v-else-if="workflowMode === 'new-lineage'">
          <div class="mutation-controls">
            <div class="context-controls" @click.stop>
              <label><span>Genes</span><strong>{{ flowerStore.newLineageGeneCount }}</strong></label>
              <input :value="flowerStore.newLineageGeneCount" type="range" min="1" :max="flowerStore.newLineageMaxGeneCount" step="1" @input="setNewLineageGeneCount" />
            </div>
            <div class="context-controls" @click.stop>
              <label><span>Gene size</span><strong>{{ flowerStore.newLineageGeneLength }}</strong></label>
              <input :value="flowerStore.newLineageGeneLength" type="range" min="2" :max="flowerStore.newLineageMaxGeneLength" step="2" @input="setNewLineageGeneLength" />
            </div>
          </div>
          <div class="mutation-grid">
            <div class="mutation-param"><span>Genome</span><strong>{{ flowerStore.newLineageGenomeLength }}</strong></div>
            <div class="mutation-param"><span>Opcodes</span><strong>{{ Math.floor(flowerStore.newLineageGenomeLength / 2) }}</strong></div>
            <div class="mutation-param"><span>Preview steps</span><strong>{{ mutationParams?.previewAge ?? flowerStore.mutationAutoGrowAge }}</strong></div>
            <div class="mutation-param"><span>DNA</span><strong>{{ mutationParams?.dna || 'new' }}</strong></div>
          </div>
          <p class="mode-hint">Use the dice action to regenerate with these settings. Keep creates a separate root and does not consume a mutation seed.</p>
        </template>

      </div>
    </div>

  </div>
</template>

<script setup>
import { computed } from 'vue';
import { Dices, FlaskConical, Lock, Sparkles, X } from 'lucide-vue-next';
import { useStore } from '../../store/index.js';
import { useFlowerStore } from '../../store/flowerStore';
import { useLineageStore } from '../../store/lineageStore.js';
import ContextChemistryEditor from './ContextChemistryEditor.vue';
import LicenseGate from '../layout/LicenseGate.vue';

const mainStore = useStore();
const flowerStore = useFlowerStore();
const lineageStore = useLineageStore();

const props = defineProps({
  stats: { type: Object, default: () => ({ cellCount: 0, age: 0, geneExecPercent: 0 }) },
  mutationMode: { type: Boolean, default: false },
  workflowMode: { type: String, default: 'normal' },
  mutationParams: { type: Object, default: null },
  genomeLength: { type: Number, default: 0 },
  panelOpen: { type: Boolean, default: false },
  showStats: { type: Boolean, default: true },
});
const emit = defineEmits(['close-panel', 'toggle-panel', 'regrow-flower', 'open-garden', 'open-partner-picker', 'breeding-change']);
const workflowTitle = computed(() => props.workflowMode === 'new-lineage'
  ? 'New lineage'
  : props.workflowMode === 'chemical-context' ? 'Chemical context' : 'Mutation');
const chemistryUnlocked = computed(() => Boolean(mainStore.license?.active || mainStore.devFeatures));
const purchaseLicense = () => mainStore.purchaseStarsProduct('edenica_license');
const strideOptions = [
  { id: 'refine', label: 'Refine' },
  { id: 'explore', label: 'Explore' },
  { id: 'wild', label: 'Wild' },
];
const partnerNode = computed(() => (
  flowerStore.secondaryParentNodeId
    ? lineageStore.nodes[flowerStore.secondaryParentNodeId] || null
    : null
));

function selectStride(stride) {
  flowerStore.setMutationStride(stride);
  emit('breeding-change');
}

function toggleLockShape() {
  flowerStore.setLockShape(!flowerStore.lockShape);
  emit('breeding-change');
}

function toggleLockColor() {
  flowerStore.setLockColor(!flowerStore.lockColor);
  emit('breeding-change');
}

function clearPartner() {
  flowerStore.setSecondaryParentNodeId(null);
  emit('breeding-change');
}

if (flowerStore.contextMode === 'manual') {
  flowerStore.setContextMode('autoinject');
}

function setMutationGeneRate(event) {
  flowerStore.setMutationGeneRate(event.target.value);
}

function setMutationOpcodeRate(event) {
  flowerStore.setMutationOpcodeRate(event.target.value);
}

function setMutationContextEnabled(event) {
  flowerStore.setMutationContextEnabled(event.target.checked);
}

function setNewLineageGeneCount(event) {
  flowerStore.setNewLineageGeneCount(event.target.value);
}

function setNewLineageGeneLength(event) {
  flowerStore.setNewLineageGeneLength(event.target.value);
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

function percent(value) {
  const normalized = Number(value);
  if (!Number.isFinite(normalized)) return '0%';
  return `${Math.round(normalized * 100)}%`;
}

const rangeMax = computed(() => Math.max(1, props.genomeLength || 0, flowerStore.mutationRangeEnd));

function describeEmergentForm(cells = [], stats = {}) {
  const list = Array.isArray(cells) ? cells : [];
  if (list.length > 0) {
    let sumCurvature = 0;
    let sumScale = 0;
    let sumAniso = 0;
    let morphCount = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let colorCount = 0;
    for (const cell of list) {
      const morph = cell?.morphogenesis;
      if (morph && typeof morph === 'object') {
        sumCurvature += Number(morph.curvature) || 0;
        sumScale += Number.isFinite(Number(morph.restScale)) ? Number(morph.restScale) : 1;
        sumAniso += Number(morph.anisotropy) || 0;
        morphCount += 1;
      }
      const c = cell?.color?.metabolic || cell?.metabolicColor;
      if (Array.isArray(c) && c.length >= 3) {
        sumR += Number(c[0]) || 0;
        sumG += Number(c[1]) || 0;
        sumB += Number(c[2]) || 0;
        colorCount += 1;
      }
    }
    const parts = [];
    if (morphCount > 0) {
      const meanCurv = sumCurvature / morphCount;
      const meanScale = sumScale / morphCount;
      const meanAniso = sumAniso / morphCount;
      const shapeWord = meanCurv > 0.11 ? 'Cupped'
        : meanCurv < -0.11 ? 'Flared'
        : Math.abs(meanAniso) > 0.14 ? 'Elongated'
        : meanScale > 1.08 ? 'Broad'
        : meanScale < 0.92 ? 'Compact'
        : 'Planar';
      parts.push(shapeWord);
    }
    if (colorCount > 0) {
      const r = sumR / colorCount;
      const g = sumG / colorCount;
      const b = sumB / colorCount;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const chroma = maxC - minC;
      let tone = '';
      if (chroma < 0.08) tone = maxC > 0.65 ? 'Ivory' : 'Slate';
      else if (r >= g && r >= b) tone = g > b + 0.12 ? 'Amber' : b > g + 0.08 ? 'Rose' : 'Crimson';
      else if (g >= r && g >= b) tone = b > r + 0.1 ? 'Teal' : r > b + 0.12 ? 'Lime' : 'Emerald';
      else tone = r > g + 0.08 ? 'Violet' : 'Cobalt';
      parts.push(tone);
    }
    if (parts.length) return parts.join(' · ');
  }
  const morphStats = stats?.morphogenesis;
  if (morphStats && typeof morphStats === 'object') {
    const curv = Number(morphStats.curvature) || 0;
    const scale = Number.isFinite(Number(morphStats.restScale)) ? Number(morphStats.restScale) : 1;
    const aniso = Number(morphStats.anisotropy) || 0;
    const shapeWord = curv > 0.11 ? 'Cupped'
      : curv < -0.11 ? 'Flared'
      : Math.abs(aniso) > 0.14 ? 'Elongated'
      : scale > 1.08 ? 'Broad'
      : scale < 0.92 ? 'Compact'
      : 'Planar';
    return stats?.colorLabel ? `${shapeWord} · ${stats.colorLabel}` : shapeWord;
  }
  return '';
}

const formSummary = computed(() => {
  if (!props.showStats) return '';
  if (props.stats?.formSummary) return String(props.stats.formSummary);
  if (flowerStore.activeFormSummary) return String(flowerStore.activeFormSummary);
  const node = lineageStore.selectedNode;
  const flower = node?.flower;
  if (props.workflowMode === 'normal' && flower?.formLabel) return String(flower.formLabel);
  const cells = node?.specimen?.biology?.cells
    || flower?.previewSpecimenSnapshot?.biology?.cells
    || flower?.cells
    || [];
  const summary = describeEmergentForm(cells, props.stats);
  if (summary) return summary;
  const count = Number(props.stats?.rootCellCount ?? props.stats?.cellCount ?? 0);
  const age = Number(props.stats?.age ?? 0);
  if (count > 0 && count < 4) return 'Seedling';
  if (count >= 4 && age > 0) return `Form · ${count}c`;
  return '';
});
</script>

<style scoped>
.lab-stats-panels {
  @apply pointer-events-none absolute z-[60] grid items-end text-[10px];
  right: calc(var(--lab-bottom-action-edge, 1rem) + env(safe-area-inset-right));
  grid-template-columns: repeat(2, minmax(0, var(--lab-bottom-action-size)));
  gap: var(--lab-bottom-action-gap, 0.75rem);
  width: calc((var(--lab-bottom-action-size) * 2) + var(--lab-bottom-action-gap, 0.75rem));
  bottom: var(--lab-stats-bottom, calc(5.2rem + env(safe-area-inset-bottom)));
}
.workflow-indicator { @apply pointer-events-none absolute left-1/2 z-[70] flex -translate-x-1/2 items-center gap-1 rounded-full border border-primary-500/25 bg-dark-950 px-3 py-1.5 font-mono text-[8px] uppercase tracking-wider text-primary-200 shadow-surface; top: var(--lab-mode-control-top, 13.25rem); }

.stat-card { @apply pointer-events-auto flex h-10 min-w-0 flex-col justify-center px-2 py-1; }
.morphology-chip { @apply pointer-events-auto col-span-2 flex h-6 w-full min-w-0 items-center truncate px-2 font-mono text-[8px] uppercase tracking-wider text-primary-200/90; }
.stat-number { @apply w-full; }
.stat-card > span,.stat-heading span { @apply truncate text-[7px] tracking-wide text-dark-500; }
.stat-card > strong { @apply mt-0.5 truncate text-sm font-normal leading-none text-white; }
.stat-card small { @apply mt-0.5 truncate text-[6px] leading-none text-amber-300; }
.expression-card { @apply col-span-2 h-9 min-w-0 w-full flex-row items-center gap-2 px-2 py-0; }
.expression-card .stat-heading { @apply w-16 shrink-0; }
.stat-heading { @apply flex items-baseline justify-between gap-2; }
.stat-heading strong { @apply text-[10px] font-normal text-purple-300; }

.expression-track {
  @apply h-1.5 w-full overflow-hidden rounded-full bg-black/50;
}

.expression-fill {
  @apply h-full bg-purple-400 transition-all duration-700;
}

@media (max-width: 420px) {
  .stat-card { @apply h-9; }
  .expression-card { @apply h-9; }

  .panel-popup {
    top: var(--lab-popup-top, calc(15.25rem + env(safe-area-inset-top)));
    bottom: var(--lab-popup-bottom, calc(8.5rem + env(safe-area-inset-bottom)));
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

.mode-heading {
  @apply flex min-w-0 flex-1 items-center gap-3;
}

.mode-heading > div {
  @apply flex shrink-0 items-center gap-2 text-[10px] uppercase text-primary-300;
}

.mutation-controls {
  @apply grid grid-cols-1 gap-2;
}

.mutation-range {
  @apply grid grid-cols-2 gap-2;
}

.mutation-toggle {
  @apply flex h-10 items-center justify-between rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-[8px] uppercase text-gray-500;
}

.mutation-toggle input {
  @apply h-4 w-4 accent-primary-400;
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

.mode-hint {
  @apply rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-[8px] leading-relaxed text-dark-400;
}

.panel-popup {
  @apply pointer-events-auto absolute left-1/2 z-[80] flex -translate-x-1/2 flex-col overflow-hidden;
  width: min(34rem, calc(100vw - 1rem));
  top: var(--lab-popup-top, calc(15.5rem + env(safe-area-inset-top)));
  bottom: var(--lab-popup-bottom, calc(8.75rem + env(safe-area-inset-bottom)));
}

.panel-popup-draft {
  top: var(--lab-popup-top, calc(15.5rem + env(safe-area-inset-top)));
}

.panel-popup-header {
  @apply flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-3 py-2;
}

.panel-popup-body {
  @apply flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3;
}
.panel-popup-body-chemistry {
  @apply overflow-hidden;
}
.embedded-chemistry { @apply relative min-h-0 flex-1 overflow-hidden rounded-lg bg-black/35; }
.embedded-chemistry-locked { @apply overflow-y-auto; }
.breeding-section { @apply rounded-lg border border-white/10 bg-black/30 px-3 py-2; }
.breeding-row-head { @apply mb-2 flex items-center justify-between text-[8px] uppercase text-gray-500; }
.breeding-row-head strong { @apply font-normal text-primary-300; }
.stride-segmented { @apply grid grid-cols-3 gap-1; }
.stride-pill { @apply min-h-8 rounded-md border border-white/10 bg-white/5 px-2 font-mono text-[9px] uppercase text-dark-300 transition-colors; }
.stride-pill.active { @apply border-primary-400/50 bg-primary-500/15 text-primary-200; }
.trait-pins { @apply grid grid-cols-2 gap-2; }
.trait-pin { @apply flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-black/30 px-2 font-mono text-[9px] uppercase text-dark-300 transition-colors; }
.trait-pin.active { @apply border-pink-400/50 bg-pink-500/15 text-pink-200; }
.breeding-partner { @apply flex flex-col gap-1.5 rounded-lg border border-white/10 bg-black/30 p-2; }
.partner-picker-btn { @apply flex min-h-9 w-full items-center justify-between px-3 text-[9px] uppercase; }
.partner-picker-btn small { @apply text-[8px] text-dark-400; }
.partner-badge { @apply flex items-center justify-between gap-2 rounded-md border border-pink-400/30 bg-pink-500/10 px-2 py-1 text-[8px] text-pink-200; }
.partner-badge .fc-icon-button { @apply h-6 w-6; }

.close-panel {
  @apply flex h-9 w-9 shrink-0 items-center justify-center;
}

.custom-scrollbar::-webkit-scrollbar { width: 3px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 10px; }

.lab-panel-container { padding-bottom: 0; }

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
