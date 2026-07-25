<template>
  <div class="evolution-tab">
    <section class="evolution-layout">
      <aside class="side-panel custom-scrollbar">
        <div class="summary-strip">
          <div>
            <span class="metric-label">Round</span>
            <strong>{{ progress.round || 0 }} / {{ progress.infinite ? '∞' : (progress.rounds || 0) }}</strong>
          </div>
          <div>
            <span class="metric-label">Eval</span>
            <strong>{{ progress.evaluated || 0 }}</strong>
          </div>
          <div>
            <span class="metric-label">Rate</span>
            <strong>{{ progress.evaluationsPerMinute || 0 }}/m</strong>
          </div>
        </div>

        <div class="control-row" role="group" aria-label="Evolution controls">
          <button
            type="button"
            class="control-button run focus-ring"
            :class="{ active: evaluatorRunning, pending: evaluatorStopping }"
            :disabled="controlBusy || evaluatorRunning || evaluatorStopping"
            :title="runControlTitle"
            :aria-label="runControlTitle"
            @click="sendEvolutionAction('run')"
          >
            <LoaderCircle v-if="evaluatorRunning || evaluatorStopping" :size="15" class="running-indicator" />
            <Play v-else :size="15" />
            <span>{{ runControlLabel }}</span>
          </button>
          <button
            type="button"
            class="control-button pause focus-ring"
            :disabled="controlBusy || !evaluatorRunning"
            title="Pause evolution"
            aria-label="Pause evolution"
            @click="sendEvolutionAction('pause')"
          >
            <Pause :size="15" />
            <span>Pause</span>
          </button>
          <button
            type="button"
            class="control-button stop focus-ring"
            :disabled="controlBusy || !controlRunning || evaluatorStopping"
            title="Stop evolution"
            aria-label="Stop evolution"
            @click="sendEvolutionAction('stop')"
          >
            <Square :size="14" />
            <span>Stop</span>
          </button>
        </div>
        <label
          class="fresh-control"
          title="Start without archive or winner seeds"
        >
          <input
            v-model="freshStart"
            type="checkbox"
            :disabled="controlRunning || controlBusy"
          />
          <RefreshCw :size="12" aria-hidden="true" />
          <span>Fresh start</span>
        </label>

        <div class="progress-shell">
          <div class="progress-bar" :style="{ width: `${progress.percent || 0}%` }"></div>
        </div>

        <div class="process-panel">
          <div class="process-head">
            <span>{{ processLabel }}</span>
            <strong>{{ statusLabel }}</strong>
          </div>
          <div class="process-grid">
            <div>
              <span class="metric-label">Champion</span>
              <strong>{{ formatScore(currentProcess?.score) }}</strong>
              <small>{{ processState(currentProcess) }}</small>
            </div>
            <div>
              <span class="metric-label">Evaluating</span>
              <strong>{{ formatScore(evaluatingProcess?.score) }}</strong>
              <small>{{ processState(evaluatingProcess) }}</small>
            </div>
          </div>
        </div>

        <div class="section-block criteria-block">
          <h2>Criteria</h2>
          <div v-for="group in criteriaGroups" :key="group.id" class="criteria-group">
            <h3>{{ group.label }}</h3>
            <div class="criteria-grid">
              <label v-for="criterion in group.controls" :key="criterion.key" class="criteria-row">
                <span class="criteria-name" :title="criterion.description">
                  <component :is="criterion.icon" :size="12" aria-hidden="true" />
                  {{ criterion.label }}
                </span>
                <input
                  v-model.number="criteriaSettings[criterion.key]"
                  type="range"
                  :min="criterion.min"
                  :max="criterion.max"
                  :step="criterion.step"
                  :title="criterion.description"
                  :aria-label="`${group.label}, ${criterion.label}: ${criterion.description}`"
                  @input="criteriaTouched = true"
                />
                <strong>{{ formatControlValue(criterion, criteriaSettings[criterion.key]) }}</strong>
              </label>
            </div>
          </div>
        </div>

        <div class="section-block best-block">
          <h2>Archive Elites · {{ archiveStatus.occupiedNiches || 0 }}</h2>
          <div class="best-list">
            <button
              v-for="candidate in bestCandidates"
              :key="candidateKey(candidate)"
              type="button"
              class="best-row focus-ring"
              :class="{ active: selectedKey === candidateKey(candidate) }"
              @click="selectCandidate(candidate)"
            >
              <span class="rank">#{{ candidate.rank || '?' }}</span>
              <span class="best-main">
                <strong>{{ formatScore(candidate.score) }}</strong>
                <small>{{ candidate.cells || 0 }} vertices · age {{ candidate.age || 0 }}</small>
              </span>
              <span class="best-niche">{{ nicheLabel(candidate) }}</span>
              <span class="best-scores">
                <small>Fit {{ formatScore(candidate.morphology?.scores?.canonicality) }}</small>
                <small>Branch {{ formatScore(candidate.morphology?.scores?.branchingSimplicity) }}</small>
                <small>Rings {{ formatScore(candidate.morphology?.scores?.cutRingThickness) }}</small>
                <small>Area {{ formatScore(candidate.morphology?.scores?.classifiedAreaRatio) }}</small>
              </span>
            </button>
          </div>
        </div>
      </aside>

      <main class="viewer-pane">
        <div class="view-switch" role="tablist" aria-label="Flower coloring">
          <button
            type="button"
            role="tab"
            class="focus-ring"
            :class="{ active: viewMode === 'chemistry' }"
            :aria-selected="viewMode === 'chemistry'"
            @click="viewMode = 'chemistry'"
          >
            Chemistry
          </button>
          <button
            type="button"
            role="tab"
            class="focus-ring"
            :class="{ active: viewMode === 'parts' }"
            :aria-selected="viewMode === 'parts'"
            :disabled="!selectedOverlay"
            @click="viewMode = 'parts'"
          >
            Parts
          </button>
        </div>

        <FlowerRenderer
          v-if="selectedFlower"
          :key="selectedRenderKey"
          :flower="selectedFlower"
          :bg="'#000000'"
          :transparent="true"
          :show-controls="false"
          :auto-grow-to-age="selectedCandidate?.age || 40"
          :publish-status="false"
          :morphology-overlay="viewMode === 'parts' ? selectedOverlay : null"
          :selected-part-index="selectedPartIndex ?? undefined"
        />
        <div v-else class="empty-state">
          <Activity :size="26" />
          <span>{{ emptyMessage }}</span>
        </div>

        <aside v-if="viewMode === 'parts' && selectedParts.length" class="part-panel">
          <TopologyPrimitivePreview
            v-if="selectedPart?.topologyReference"
            :reference="selectedPart.topologyReference"
            :label="partReferenceLabel(selectedPart)"
          />
          <div class="part-list custom-scrollbar">
            <button
              type="button"
              class="part-row focus-ring"
              :class="{ active: selectedPartIndex === null }"
              @click="selectedPartIndex = null"
            >
              <span class="part-swatch all"></span>
              <span><strong>All regions</strong><small>{{ selectedParts.length }} {{ selectedParts.length === 1 ? 'region' : 'regions' }}</small></span>
            </button>
            <button
              v-for="(part, index) in selectedParts"
              :key="part.id"
              type="button"
              class="part-row focus-ring"
              :class="{ active: selectedPartIndex === index }"
              :style="{ '--part-depth': String(partDepth(part)) }"
              @click="selectedPartIndex = index"
            >
              <span class="part-swatch" :style="{ '--part-color': partColor(index) }"></span>
              <span>
                <strong>{{ partLabel(part) }}</strong>
                <small>{{ part.kind }} · in {{ part.topology?.inputEdgeCount || 0 }} / out {{ part.topology?.outputEdgeCount || 0 }} · genus {{ part.topology?.genus || 0 }}</small>
                <small>{{ part.faceCount }} faces / {{ formatPercent(partFaceShare(part)) }} · {{ partFitSummary(part) }}</small>
                <small v-if="partTopologySummary(part)">{{ partTopologySummary(part) }}</small>
                <small v-if="partEvidenceSummary(part)">{{ partEvidenceSummary(part) }}</small>
                <small v-if="part.separation">
                  {{ part.separation.evidence }} · {{ part.separation.boundaryEdgeCount }}-edge mapped loop
                </small>
                <small v-if="part.topology?.rawTipCount > 1 || part.topology?.tipCount > 1">
                  {{ part.topology.tipCount }} persistent / {{ part.topology.rawTipCount }} raw tips
                  <template v-if="part.topology.tipCount > 1"> · branchy</template>
                </small>
              </span>
            </button>
          </div>
        </aside>

        <div v-if="selectedCandidate" class="inspector-strip">
          <div>
            <span class="metric-label">Quality</span>
            <strong>{{ formatScore(selectedCandidate.score) }}</strong>
          </div>
          <div>
            <span class="metric-label">Topology</span>
            <strong>{{ formatScore(selectedMorphology?.scores?.topologyCanonicality) }}</strong>
          </div>
          <div>
            <span class="metric-label">Area</span>
            <strong>{{ formatPercent(selectedMorphology?.scores?.classifiedAreaRatio) }}</strong>
          </div>
          <div>
            <span class="metric-label">Tree</span>
            <strong>{{ selectedMorphology?.decomposition?.tree?.valid ? 'mapped' : 'invalid' }}</strong>
          </div>
          <div>
            <span class="metric-label">Branch</span>
            <strong>{{ formatPercent(selectedMorphology?.scores?.branchingSimplicity) }} / {{ selectedMorphology?.scores?.excessBranchCount || 0 }}</strong>
          </div>
          <div>
            <span class="metric-label">Rings</span>
            <strong>{{ formatPercent(selectedMorphology?.scores?.cutRingThickness) }} / {{ formatPercent(selectedMorphology?.scores?.lowerQuartileCutRingDiameter) }}</strong>
          </div>
          <div>
            <span class="metric-label">Archive</span>
            <strong>{{ archiveEligibilityLabel(selectedMorphology) }}</strong>
          </div>
          <div>
            <span class="metric-label">Parts</span>
            <strong>{{ selectedMorphology?.decomposition?.partCount || 0 }}</strong>
          </div>
        </div>
      </main>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  Activity,
  Cpu,
  Gauge,
  GitFork,
  Layers3,
  LoaderCircle,
  Pause,
  Percent,
  Play,
  RefreshCw,
  Route,
  ShieldCheck,
  Square,
} from 'lucide-vue-next';
import FlowerRenderer from '../FlowerRenderer.vue';
import TopologyPrimitivePreview from './TopologyPrimitivePreview.vue';
import { Genotype } from '../../flower/genotype';
import { Flower } from '../../flower/flower';
import { useUiStore } from '../../store/uiStore';

const POLL_MS = 2000;
const PART_COLORS = ['#29c7b3', '#f5ad33', '#ef5950', '#4d8ff5', '#c965d1', '#8cd13f', '#ef78ad', '#3dc2e8'];

type CriteriaKey = 'targetVertices'
  | 'screeningVertices'
  | 'workers'
  | 'maxAge'
  | 'minimumPartFaces'
  | 'minimumPartPercent'
  | 'maximumPartPercent'
  | 'minimumFacesPerBoundaryEdge'
  | 'maximumParts'
  | 'minimumTipPersistencePercent'
  | 'minimumTopologyFitScore'
  | 'branchingHalfScore'
  | 'minimumCutRingDiameter'
  | 'targetCutRingDiameter'
  | 'minimumPromotionAreaPercent'
  | 'minimumArchiveAreaPercent';
type CriteriaControl = {
  key: CriteriaKey;
  label: string;
  description: string;
  icon: any;
  min: number;
  max: number;
  step: number;
  decimals: number;
  unit?: string;
};

const criteriaGroups: Array<{ id: string; label: string; controls: CriteriaControl[] }> = [
  {
    id: 'maturity',
    label: 'Maturity',
    controls: [
      { key: 'targetVertices', label: 'Vertices', description: 'Full archive-verification size.', icon: Layers3, min: 500, max: 1000, step: 25, decimals: 0 },
      { key: 'screeningVertices', label: 'Screen', description: 'Provisional size used before promotion to full verification.', icon: Layers3, min: 500, max: 1000, step: 25, decimals: 0 },
      { key: 'workers', label: 'Workers', description: 'Isolated candidate evaluations run concurrently.', icon: Cpu, min: 1, max: 4, step: 1, decimals: 0 },
      { key: 'maxAge', label: 'Max age', description: 'Maximum biological growth age before evaluating a mature fallback.', icon: Activity, min: 50, max: 600, step: 25, decimals: 0 },
    ],
  },
  {
    id: 'segmentation',
    label: 'Parts',
    controls: [
      { key: 'minimumPartFaces', label: 'Min faces', description: 'Absolute face floor for a detected region.', icon: Layers3, min: 24, max: 128, step: 4, decimals: 0 },
      { key: 'minimumPartPercent', label: 'Min share', description: 'Density-relative surface share required for each region.', icon: Percent, min: 1, max: 8, step: 0.5, decimals: 1, unit: '%' },
      { key: 'maximumPartPercent', label: 'Max share', description: 'Largest supported region share before exact contour subdivision is requested.', icon: Percent, min: 15, max: 60, step: 1, decimals: 0, unit: '%' },
      { key: 'minimumFacesPerBoundaryEdge', label: 'Ring support', description: 'Minimum region faces per mapped opening-ring edge.', icon: Route, min: 1.5, max: 4, step: 0.25, decimals: 2 },
      { key: 'maximumParts', label: 'Max parts', description: 'Maximum nodes retained in the persistent region tree.', icon: GitFork, min: 6, max: 32, step: 2, decimals: 0 },
      { key: 'minimumTipPersistencePercent', label: 'Persistence', description: 'Minimum root-geodesic persistence for structural tips.', icon: Route, min: 5, max: 25, step: 1, decimals: 0, unit: '%' },
    ],
  },
  {
    id: 'objective',
    label: 'Objective',
    controls: [
      { key: 'minimumTopologyFitScore', label: 'Fit gate', description: 'Minimum topology-only primitive similarity for a classified region.', icon: Gauge, min: 0.45, max: 0.80, step: 0.01, decimals: 2 },
      { key: 'branchingHalfScore', label: 'Branch half', description: 'Extra persistent branches at which branch fitness falls to one half.', icon: GitFork, min: 0.5, max: 8, step: 0.5, decimals: 1 },
      { key: 'minimumCutRingDiameter', label: 'Ring floor', description: 'Cut diameter as a whole-surface diameter fraction that starts earning fitness.', icon: Route, min: 0.02, max: 0.15, step: 0.01, decimals: 2 },
      { key: 'targetCutRingDiameter', label: 'Ring target', description: 'Cut diameter as a whole-surface diameter fraction that earns full fitness.', icon: Route, min: 0.08, max: 0.35, step: 0.01, decimals: 2 },
      { key: 'minimumPromotionAreaPercent', label: 'Promote area', description: 'Minimum classified surface coverage before full verification.', icon: Percent, min: 5, max: 40, step: 1, decimals: 0, unit: '%' },
      { key: 'minimumArchiveAreaPercent', label: 'Archive area', description: 'Minimum classified surface coverage for archive admission.', icon: ShieldCheck, min: 15, max: 90, step: 1, decimals: 0, unit: '%' },
    ],
  },
];

const uiStore = useUiStore();
const status = ref<any>(null);
const bestPayload = ref<any>(null);
const controlStatus = ref<any>(null);
const controlBusy = ref(false);
const selectedKey = ref('');
const selectedFlower = ref<any>(null);
const selectedCandidate = ref<any>(null);
const selectedPartIndex = ref<number | null>(null);
const viewMode = ref<'chemistry' | 'parts'>('chemistry');
const followBest = ref(true);
const lastError = ref('');
const criteriaTouched = ref(false);
const freshStart = ref(true);
const criteriaSettings = ref<Record<CriteriaKey, number>>({
  targetVertices: 800,
  screeningVertices: 500,
  workers: 2,
  maxAge: 300,
  minimumPartFaces: 24,
  minimumPartPercent: 2.5,
  maximumPartPercent: 30,
  minimumFacesPerBoundaryEdge: 2.25,
  maximumParts: 24,
  minimumTipPersistencePercent: 10,
  minimumTopologyFitScore: 0.58,
  branchingHalfScore: 2,
  minimumCutRingDiameter: 0.06,
  targetCutRingDiameter: 0.18,
  minimumPromotionAreaPercent: 10,
  minimumArchiveAreaPercent: 75,
});
let pollTimer: number | null = null;

const progress = computed(() => status.value?.progress || {});
const archiveStatus = computed(() => status.value?.archive || bestPayload.value?.archive || {});
const currentProcess = computed(() => status.value?.champion || status.value?.current || null);
const evaluatingProcess = computed(() => status.value?.evaluating || null);
const controlRunning = computed(() => Boolean(controlStatus.value?.running || ['running', 'paused'].includes(status.value?.status)));
const requestedCommand = computed(() => controlStatus.value?.control?.command || '');
const evaluatorPaused = computed(() => requestedCommand.value === 'pause' || status.value?.status === 'paused');
const evaluatorStopping = computed(() => controlRunning.value && requestedCommand.value === 'stop');
const evaluatorRunning = computed(() => controlRunning.value && !evaluatorPaused.value && !evaluatorStopping.value);
const runControlLabel = computed(() => {
  if (evaluatorStopping.value) return 'Stopping';
  if (evaluatorRunning.value) return 'Running';
  if (evaluatorPaused.value) return 'Resume';
  return 'Run';
});
const runControlTitle = computed(() => {
  if (evaluatorStopping.value) return 'Evolution stopping';
  if (evaluatorRunning.value) return 'Evolution running';
  if (evaluatorPaused.value) return 'Resume evolution';
  return 'Run evolution';
});
const selectedMorphology = computed(() => selectedCandidate.value?.morphology || null);
const selectedOverlay = computed(() => selectedMorphology.value?.overlay || null);
const selectedParts = computed(() => selectedMorphology.value?.parts || []);
const selectedPart = computed(() => (
  selectedPartIndex.value === null ? null : selectedParts.value[selectedPartIndex.value] || null
));
const selectedRenderKey = computed(() => selectedKey.value);
const statusLabel = computed(() => lastError.value ? 'offline' : (status.value?.status || 'waiting'));
const emptyMessage = computed(() => lastError.value || 'Waiting for evolution data');
const processLabel = computed(() => {
  const phase = progress.value?.phase || 'waiting';
  return `${phase} · r${progress.value?.round ?? 0} · ${progress.value?.evaluated ?? 0} eval`;
});
const bestCandidates = computed(() => {
  const liveBest = status.value?.best;
  if (status.value) return Array.isArray(liveBest) ? liveBest : [];
  const examples = bestPayload.value?.examples;
  if (!Array.isArray(examples)) return [];
  return examples.map((entry: any, index: number) => ({ ...entry, rank: index + 1 }));
});
const livePreviewCandidate = computed(() => (
  bestCandidates.value[0]
  || status.value?.champion
  || status.value?.current
  || status.value?.evaluating
  || null
));

function formatScore(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(3) : '0.000';
}

function formatPercent(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? `${Math.round(number * 100)}%` : '0%';
}

function formatControlValue(control: CriteriaControl, value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toFixed(control.decimals)}${control.unit || ''}` : '0';
}

function processState(candidate: any) {
  if (!candidate) return 'pending';
  return `${candidate.cells || 0} vertices · ${candidate.verification || 'provisional'}`;
}

function nicheLabel(candidate: any) {
  const niche = candidate?.morphology?.niche;
  if (!niche) return 'unclassified';
  return `${niche.bodyFamily} / ${niche.terminalFamily} · depth ${niche.treeDepth} · ${niche.branching}`;
}

function partLabel(part: any) {
  return part?.accepted ? part.family : 'unclassified';
}

function partReferenceLabel(part: any) {
  const reference = part?.topologyReference;
  const shape = reference?.shapeFamily || part?.referenceFit?.family;
  const topology = reference?.family || part?.nearestFamily;
  return shape && topology ? `${shape} · ${topology}` : (shape || topology || partLabel(part));
}

function partFitSummary(part: any) {
  const fit = formatPercent(part?.fitScore);
  return part?.accepted ? `fit ${fit}` : `nearest ${part?.nearestFamily || 'none'} ${fit}`;
}

function partFaceShare(part: any) {
  return (Number(part?.faceCount) || 0)
    / Math.max(1, Number(selectedMorphology.value?.integrity?.faces) || 0);
}

function partTopologySummary(part: any) {
  const residuals = part?.residuals;
  if (!residuals) return '';
  const similarity = (value: unknown) => formatPercent(1 - Math.max(0, Math.min(1, Number(value) || 0)));
  const ignored = Number(part?.topology?.ignoredMicroTipCount) || 0;
  return `rings ${similarity(residuals.rings)} · keys ${similarity(residuals.keyVertices)} · paths ${similarity(residuals.paths)}${ignored ? ` · ${ignored} micro ignored` : ''}`;
}

function partEvidenceSummary(part: any) {
  const fit = part?.referenceFit;
  if (!fit) return '';
  return `reference ${fit.family || 'none'} ${formatPercent(fit.fitScore)} · ${fit.evidence || 'profile fit'}`;
}

function archiveEligibilityLabel(morphology: any) {
  if (morphology?.integrity?.archiveEligible) return 'eligible';
  return morphology?.integrity?.hardEligible ? 'fit gate' : 'topology';
}

function partColor(index: number) {
  return PART_COLORS[index % PART_COLORS.length];
}

function partDepth(part: any) {
  const byId = new Map<string, any>();
  for (const candidate of selectedParts.value) byId.set(String(candidate.id), candidate);
  let depth = 0;
  let parentId = part?.parentId;
  const visited = new Set<string>();
  while (parentId !== null && parentId !== undefined && byId.has(String(parentId))) {
    const key = String(parentId);
    if (visited.has(key)) break;
    visited.add(key);
    depth += 1;
    parentId = byId.get(key)?.parentId;
  }
  return depth;
}

function activeCriteriaPayload() {
  return Object.fromEntries(criteriaGroups.flatMap((group) => group.controls).map((criterion) => {
    const value = Number(criteriaSettings.value[criterion.key]);
    return [criterion.key, Math.max(criterion.min, Math.min(criterion.max, Number.isFinite(value) ? value : criterion.min))];
  }));
}

function syncCriteriaFromGoals(nextGoals: any[]) {
  if (criteriaTouched.value || !Array.isArray(nextGoals)) return;
  const next = { ...criteriaSettings.value };
  for (const goal of nextGoals) {
    const criterion = criteriaGroups.flatMap((group) => group.controls).find((entry) => entry.key === goal?.option);
    const value = Number(goal?.weight);
    if (criterion && Number.isFinite(value)) next[criterion.key] = Math.max(criterion.min, Math.min(criterion.max, value));
  }
  criteriaSettings.value = next;
}

function hashString(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function candidateKey(candidate: any) {
  const dna = candidate?.genotypeHex || '';
  const contextSource = Array.isArray(candidate?.contextSource) ? candidate.contextSource : [];
  const contextIdentity = contextSource.map((item: any) => ({
    amount: Math.round((Number(item?.amount) || 0) * 1000) / 1000,
    notation: item?.molecule?.notation || item?.notation || '',
    nodes: item?.molecule?.nodes?.length || 0,
    edges: item?.molecule?.edges?.length || 0,
  }));
  return `${hashString(dna)}:${hashString(JSON.stringify(contextIdentity))}`;
}

function buildFlower(candidate: any) {
  if (!candidate?.genotypeHex) return null;
  try {
    const genotype = Genotype.fromHexString(candidate.genotypeHex);
    const flower: any = new Flower(genotype);
    flower.id = candidateKey(candidate);
    flower.previewAutoGrowAge = Math.max(0, Math.round(Number(candidate.age) || 0));
    flower.creationContextSource = Array.isArray(candidate.contextSource)
      ? JSON.parse(JSON.stringify(candidate.contextSource))
      : [];
    return flower;
  } catch (error) {
    console.warn('Unable to decode evolved genotype', error);
    return null;
  }
}

function selectCandidate(candidate: any, options: { follow?: boolean } = {}) {
  const nextKey = candidateKey(candidate);
  followBest.value = Boolean(options.follow);
  selectedCandidate.value = candidate;
  if (nextKey === selectedKey.value && selectedFlower.value) return;
  selectedKey.value = nextKey;
  selectedPartIndex.value = null;
  selectedFlower.value = buildFlower(candidate);
}

async function fetchJson(path: string) {
  const response = await fetch(`${path}?t=${Date.now()}`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`${path} ${response.status}`);
  return response.json();
}

async function refreshControlStatus() {
  try {
    controlStatus.value = await fetchJson('/evolution/control');
  } catch {
    controlStatus.value = { available: false, running: ['running', 'paused'].includes(status.value?.status) };
  }
}

async function sendEvolutionAction(action: 'run' | 'pause' | 'stop') {
  controlBusy.value = true;
  try {
    const response = await fetch('/evolution/control', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action,
        criteria: activeCriteriaPayload(),
        freshStart: freshStart.value,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.error || `Evolution control ${response.status}`);
    controlStatus.value = payload;
    uiStore.addToast({
      type: 'info',
      title: 'Evolution',
      message: action === 'run' ? 'Evaluator running' : action === 'pause' ? 'Pause requested' : 'Stop requested',
    });
    await pollEvolution();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Evolution control unavailable';
    uiStore.addToast({ type: 'error', title: 'Evolution control', message });
  } finally {
    controlBusy.value = false;
  }
}

async function pollEvolution() {
  try {
    const [nextStatus, nextBest] = await Promise.all([
      fetchJson('/evolution/status.json'),
      fetchJson('/evolution/best.json'),
    ]);
    status.value = nextStatus;
    bestPayload.value = nextBest;
    syncCriteriaFromGoals(nextStatus?.goals || nextBest?.goals);
    lastError.value = '';
    const currentPreview = livePreviewCandidate.value;
    if ((followBest.value || !selectedKey.value || bestCandidates.value.length === 0) && currentPreview) {
      selectCandidate(currentPreview, { follow: true });
    }
  } catch {
    lastError.value = 'No live evolution status yet';
  }
  await refreshControlStatus();
}

watch(livePreviewCandidate, (candidate) => {
  if (!candidate) return;
  const stillPresent = bestCandidates.value.find((entry: any) => candidateKey(entry) === selectedKey.value);
  if (followBest.value || (bestCandidates.value.length > 0 && !stillPresent) || !selectedFlower.value) {
    selectCandidate(candidate, { follow: true });
  }
});

watch(selectedOverlay, (overlay) => {
  if (!overlay && viewMode.value === 'parts') viewMode.value = 'chemistry';
});

onMounted(() => {
  pollEvolution();
  pollTimer = window.setInterval(pollEvolution, POLL_MS);
});

onUnmounted(() => {
  if (pollTimer) window.clearInterval(pollTimer);
});
</script>

<style scoped>
.evolution-tab {
  @apply h-full flex flex-col bg-void overflow-hidden;
}

.evolution-layout {
  @apply flex-1 min-h-0 grid grid-cols-1 grid-rows-[minmax(0,1fr)_auto] lg:grid-cols-[340px_1fr] lg:grid-rows-1;
}

.side-panel {
  @apply order-2 max-h-[34vh] min-h-0 overflow-y-auto border-t lg:order-1 lg:max-h-none lg:border-t-0 lg:border-r border-glass-border bg-substrate/90 p-2 lg:p-3 space-y-2 lg:space-y-3;
}

.summary-strip,
.inspector-strip {
  @apply grid grid-cols-3 gap-2;
}

.summary-strip > div,
.inspector-strip > div {
  @apply border border-white/10 bg-white/5 rounded-md px-2 py-1.5 min-w-0;
}

.summary-strip strong,
.inspector-strip strong {
  @apply block text-sm font-normal text-white truncate;
}

.metric-label {
  @apply block text-[9px] uppercase text-dark-400 leading-none mb-1;
}

.control-row {
  @apply grid grid-cols-3 gap-2;
}

.control-button {
  @apply h-8 inline-flex items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/5 text-[10px] uppercase text-dark-200 transition-colors;
}

.control-button:disabled,
.view-switch button:disabled {
  @apply cursor-not-allowed opacity-45;
}

.control-button.run:not(:disabled) { @apply text-emerald-300 hover:border-emerald-400/50 hover:bg-emerald-400/10; }
.control-button.pause:not(:disabled) { @apply text-amber-300 hover:border-amber-400/50 hover:bg-amber-400/10; }
.control-button.stop:not(:disabled) { @apply text-red-300 hover:border-red-400/50 hover:bg-red-400/10; }
.control-button.run.active:disabled {
  @apply cursor-default border-emerald-400/50 bg-emerald-400/10 text-emerald-300 opacity-100;
}
.control-button.run.pending:disabled {
  @apply cursor-default border-amber-400/40 bg-amber-400/10 text-amber-300 opacity-100;
}
.fresh-control {
  @apply inline-flex items-center gap-1.5 text-[10px] text-dark-300;
}
.fresh-control input {
  @apply size-3 accent-primary-500;
}
.fresh-control:has(input:disabled) {
  @apply opacity-45;
}
.running-indicator { @apply animate-spin; }

.progress-shell {
  @apply h-1 rounded-full bg-white/10 overflow-hidden;
}

.progress-bar {
  @apply h-full bg-primary-500 transition-all duration-300;
}

.process-panel {
  @apply hidden lg:block border-y border-white/10 py-2 space-y-1.5;
}

.process-head {
  @apply flex items-center justify-between gap-3 text-[10px] uppercase text-dark-400;
}

.process-head strong { @apply text-primary-500 font-normal; }
.process-grid { @apply grid grid-cols-2 gap-2; }
.process-grid > div { @apply min-w-0; }
.process-grid strong { @apply block text-sm text-white font-normal truncate; }
.process-grid small { @apply block text-[9px] text-dark-400 truncate; }

.section-block { @apply space-y-2; }
.section-block h2 { @apply text-[10px] uppercase text-dark-400 font-normal; }
.criteria-group { @apply space-y-1 border-l border-white/10 pl-1.5; }
.criteria-group h3 { @apply text-[9px] uppercase font-normal text-primary-400; }
.criteria-grid { @apply grid grid-cols-1 gap-1.5; }
.criteria-row { @apply grid grid-cols-[76px_1fr_38px] items-center gap-1.5 text-[10px] text-dark-200; }
.criteria-name { @apply inline-flex min-w-0 items-center gap-1 truncate; }
.criteria-name svg { @apply shrink-0 text-primary-400; }
.criteria-row input { @apply h-5 w-full accent-primary-500; }
.criteria-row strong { @apply text-right text-[10px] font-normal text-white; }

.best-block { @apply hidden sm:block; }
.best-list { @apply space-y-1.5; }
.best-row {
  @apply w-full grid grid-cols-[28px_1fr] gap-x-2 rounded-md border border-white/10 bg-white/5 px-2 py-1.5 text-left transition-colors;
}
.best-row.active { @apply border-primary-500/60 bg-primary-500/10; }
.rank { @apply row-span-2 text-[10px] text-primary-500 pt-0.5; }
.best-main strong { @apply block text-sm text-white font-normal; }
.best-main small,
.best-scores small { @apply text-[9px] text-dark-400; }
.best-niche { @apply col-start-2 block min-w-0 truncate text-[9px] text-primary-300; }
.best-scores { @apply col-start-2 hidden xl:grid grid-cols-4 gap-1; }

.viewer-pane {
  @apply order-1 relative min-h-0 bg-black lg:order-2;
}

.empty-state { @apply h-full flex flex-col items-center justify-center gap-3 text-dark-400 text-xs; }

.view-switch {
  @apply absolute right-2 top-2 z-30 grid grid-cols-2 overflow-hidden rounded-md border border-white/15 bg-black/75 p-0.5;
}

.view-switch button {
  @apply h-7 px-2.5 text-[10px] text-dark-300 transition-colors;
}

.view-switch button.active { @apply rounded bg-white/15 text-white; }

.part-panel {
  @apply absolute right-2 top-12 z-20 flex max-h-[68%] w-[250px] flex-col overflow-hidden border-y border-white/15 bg-black/75;
}

.part-list { @apply min-h-0 overflow-y-auto py-1; }

.part-row {
  @apply grid w-full grid-cols-[12px_1fr] items-center gap-2 px-2 py-1.5 text-left transition-colors;
  padding-left: calc(0.5rem + var(--part-depth, 0) * 0.65rem);
}

.part-row.active { @apply bg-white/15; }
.part-row > span:last-child { @apply min-w-0; }
.part-row strong { @apply block truncate text-[10px] font-normal text-white; }
.part-row small { @apply block truncate text-[9px] text-dark-400; }
.part-swatch { background: var(--part-color); @apply block h-2.5 w-2.5 rounded-sm; }
.part-swatch.all { @apply bg-white; }

.inspector-strip {
  @apply absolute left-2 right-2 top-2 bottom-auto z-20 grid-cols-3 sm:grid-cols-4 lg:left-4 lg:right-4 lg:top-auto lg:bottom-4 lg:grid-cols-8;
}

.inspector-strip > div:nth-child(n+4) { @apply hidden sm:block; }

@media (max-width: 1023px) {
  .part-panel {
    left: 0.5rem;
    right: auto;
    top: 3rem;
    bottom: 4rem;
    width: min(250px, calc(100% - 1rem));
    max-height: none;
    background: rgba(0, 0, 0, 0.96);
  }

  .inspector-strip {
    @apply left-2 right-2 top-auto bottom-2;
  }
}
</style>
