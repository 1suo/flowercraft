<template>
  <div class="evolution-tab">
    <AppHeader
      icon="E"
      title="Evolution"
      :subtitle="subtitle"
      :status="statusLabel"
      icon-variant="accent"
    />

    <section class="evolution-layout">
      <aside class="side-panel custom-scrollbar">
        <div class="summary-strip">
          <div>
            <span class="metric-label">Round</span>
            <strong>{{ progress.round || 0 }} / {{ progress.infinite ? '∞' : (progress.rounds || 0) }}</strong>
          </div>
          <div>
            <span class="metric-label">Eval</span>
            <strong>{{ progress.evaluated }}</strong>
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
            :disabled="controlBusy"
            title="Run evolution"
            aria-label="Run evolution"
            @click="sendEvolutionAction('run')"
          >
            <Play :size="15" />
            <span>Run</span>
          </button>
          <button
            type="button"
            class="control-button pause focus-ring"
            :disabled="controlBusy || !controlRunning"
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
            :disabled="controlBusy || !controlRunning"
            title="Stop evolution"
            aria-label="Stop evolution"
            @click="sendEvolutionAction('stop')"
          >
            <Square :size="14" />
            <span>Stop</span>
          </button>
        </div>

        <div class="progress-shell">
          <div class="progress-bar" :style="{ width: `${progress.percent || 0}%` }"></div>
        </div>

        <div class="process-card">
          <div class="process-head">
            <span>{{ processLabel }}</span>
            <strong>{{ statusLabel }}</strong>
          </div>
          <div class="process-grid">
            <div>
              <span class="metric-label">Champion</span>
              <strong>{{ formatScore(currentProcess?.score) }}</strong>
              <small>{{ currentProcess?.cells || 0 }} cells · {{ currentProcess?.id || 'pending' }}</small>
            </div>
            <div>
              <span class="metric-label">Evaluating</span>
              <strong>{{ formatScore(evaluatingProcess?.score) }}</strong>
              <small>{{ evaluatingProcess?.cells || 0 }} cells · {{ evaluatingProcess?.id || 'pending' }}</small>
            </div>
          </div>
        </div>

        <div class="section-block fitness-block">
          <h2>Fitness</h2>
          <div class="fitness-grid">
            <label v-for="goal in fitnessControls" :key="goal.key" class="fitness-row">
              <span class="fitness-name" :title="goal.description">
                <component :is="goal.icon" :size="12" aria-hidden="true" />
                {{ goal.label }}
              </span>
              <span class="fitness-min" :title="goal.minTitle">{{ goal.minIcon }}</span>
              <input
                v-model.number="fitnessSettings[goal.key]"
                type="range"
                min="0"
                max="3"
                step="0.1"
                :title="goal.description"
                :aria-label="`${goal.label}: ${goal.description}. ${goal.minTitle}; ${goal.maxTitle}`"
                @input="fitnessTouched = true"
              />
              <span class="fitness-max" :title="goal.maxTitle">{{ goal.maxIcon }}</span>
              <strong>{{ formatWeight(fitnessSettings[goal.key]) }}</strong>
            </label>
          </div>
        </div>

        <div class="section-block best-block">
          <h2>Best</h2>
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
                <small>{{ candidate.cells }} cells · age {{ candidate.age }}</small>
              </span>
              <span class="best-scores">
                <small>Flat {{ flat2dLargest(candidate) }}</small>
                <small>Total {{ flat2dTotal(candidate) }}</small>
                <small>B/I {{ formatScore(flatBoundaryInterior(candidate)) }}</small>
                <small>Pen {{ formatScore(candidate.degeneracyPenalty) }}</small>
                <small>Cells {{ candidate.cells }}</small>
              </span>
            </button>
          </div>
        </div>
      </aside>

      <main class="viewer-pane">
        <FlowerRenderer
          v-if="selectedFlower"
          :key="selectedRenderKey"
          :flower="selectedFlower"
          :bg="'#000000'"
          :transparent="true"
          :show-controls="false"
          :auto-grow-to-age="selectedCandidate?.age || 40"
          :publish-status="false"
        />
        <div v-else class="empty-state">
          <Activity :size="26" />
          <span>{{ emptyMessage }}</span>
        </div>

        <div v-if="selectedCandidate" class="inspector-strip">
          <div>
            <span class="metric-label">Score</span>
            <strong>{{ formatScore(selectedCandidate.score) }}</strong>
          </div>
          <div>
            <span class="metric-label">Flat 2D</span>
            <strong>{{ flat2dLargest(selectedCandidate) }}</strong>
          </div>
          <div>
            <span class="metric-label">Flat Total</span>
            <strong>{{ flat2dTotal(selectedCandidate) }}</strong>
          </div>
          <div>
            <span class="metric-label">B/I</span>
            <strong>{{ formatScore(flatBoundaryInterior(selectedCandidate)) }}</strong>
          </div>
          <div>
            <span class="metric-label">Penalty</span>
            <strong>{{ formatScore(selectedCandidate.degeneracyPenalty) }}</strong>
          </div>
          <div>
            <span class="metric-label">Gate</span>
            <strong>{{ formatScore(selectedCandidate.tissue2dGate) }}</strong>
          </div>
          <div>
            <span class="metric-label">Regular</span>
            <strong>{{ formatScore(selectedCandidate.regularStructureScore) }}</strong>
          </div>
          <div>
            <span class="metric-label">Vertices</span>
            <strong>{{ selectedCandidate.topology?.vertices || 0 }}</strong>
          </div>
          <div>
            <span class="metric-label">Faces</span>
            <strong>{{ selectedCandidate.tissue2d?.faceCount || 0 }}</strong>
          </div>
        </div>
      </main>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Activity, Atom, Ban, CircleDot, Layers3, Pause, Play, ShieldCheck, Sparkles, Square, Waves } from 'lucide-vue-next';
import AppHeader from '../layout/AppHeader.vue';
import FlowerRenderer from '../FlowerRenderer.vue';
import { Genotype } from '../../flower/genotype';
import { Flower } from '../../flower/flower';
import { useUiStore } from '../../store/uiStore';

const POLL_MS = 2000;

const uiStore = useUiStore();
const status = ref<any>(null);
const bestPayload = ref<any>(null);
const controlStatus = ref<any>(null);
const controlBusy = ref(false);
const selectedKey = ref('');
const selectedFlower = ref<any>(null);
const selectedCandidate = ref<any>(null);
const followBest = ref(true);
const lastError = ref('');
let pollTimer: number | null = null;

type FitnessKey =
  | 'fitnessViabilityWeight'
  | 'fitnessSurfaceWeight'
  | 'fitnessRegularityWeight'
  | 'fitnessBodyWeight'
  | 'fitnessThinBranchWeight'
  | 'fitnessPatternWeight'
  | 'fitnessChemistryWeight';

const fitnessControls: Array<{
  key: FitnessKey;
  label: string;
  description: string;
  minIcon: string;
  maxIcon: string;
  minTitle: string;
  maxTitle: string;
  icon: any;
}> = [
  {
    key: 'fitnessViabilityWeight',
    label: 'Viable',
    description: 'Connected, large enough, not capped, low debris and overbound topology.',
    minIcon: '-',
    maxIcon: '+',
    minTitle: 'Ignore weak survival signals',
    maxTitle: 'Strongly reject fragile candidates',
    icon: ShieldCheck,
  },
  {
    key: 'fitnessSurfaceWeight',
    label: 'Surface',
    description: 'Closed usable sheets with good interior/boundary balance and low junction noise.',
    minIcon: 'o',
    maxIcon: 'O',
    minTitle: 'Allow loose or open surfaces',
    maxTitle: 'Prefer inflated continuous sheet area',
    icon: Layers3,
  },
  {
    key: 'fitnessRegularityWeight',
    label: 'Regular',
    description: 'Smooth shell-to-shell degree, branch count, ring size, and topology signatures.',
    minIcon: '~',
    maxIcon: '=',
    minTitle: 'Allow chaotic shell changes',
    maxTitle: 'Prefer coherent repeating structure',
    icon: Waves,
  },
  {
    key: 'fitnessBodyWeight',
    label: 'Body',
    description: 'Broad lobes, useful necks, radial balance, and non-amoeba body plan.',
    minIcon: '.',
    maxIcon: '*',
    minTitle: 'Allow weak body-plan shape',
    maxTitle: 'Prefer readable lobed bodies',
    icon: CircleDot,
  },
  {
    key: 'fitnessThinBranchWeight',
    label: 'Belts',
    description: 'Suppress one-wide belts, skinny branches, and thin terminal tips.',
    minIcon: '|',
    maxIcon: 'X',
    minTitle: 'Allow thin belts and branch wires',
    maxTitle: 'Strongly reject thin belt structures',
    icon: Ban,
  },
  {
    key: 'fitnessPatternWeight',
    label: 'Pattern',
    description: 'Organized curvature, growth-front coherence, color roles, and chunk structure.',
    minIcon: '?',
    maxIcon: '+',
    minTitle: 'Allow noisy visual patterns',
    maxTitle: 'Prefer organized visible patterning',
    icon: Sparkles,
  },
  {
    key: 'fitnessChemistryWeight',
    label: 'Chem',
    description: 'Growth-front chemistry, useful context uptake, reactions, transport, and robustness.',
    minIcon: '0',
    maxIcon: '#',
    minTitle: 'Let chemistry matter less',
    maxTitle: 'Prefer chemically organized growth',
    icon: Atom,
  },
];

const defaultFitnessSettings: Record<FitnessKey, number> = {
  fitnessViabilityWeight: 1,
  fitnessSurfaceWeight: 1,
  fitnessRegularityWeight: 1.6,
  fitnessBodyWeight: 1,
  fitnessThinBranchWeight: 2.2,
  fitnessPatternWeight: 1,
  fitnessChemistryWeight: 0.8,
};

const fitnessSettings = ref<Record<FitnessKey, number>>({ ...defaultFitnessSettings });
const fitnessTouched = ref(false);
const goals = computed(() => status.value?.goals || bestPayload.value?.goals || []);
const progress = computed(() => status.value?.progress || {});
const currentProcess = computed(() => status.value?.current || null);
const evaluatingProcess = computed(() => status.value?.evaluating || null);
const controlRunning = computed(() => Boolean(controlStatus.value?.running || ['running', 'paused'].includes(status.value?.status)));
const processLabel = computed(() => {
  const phase = progress.value?.phase || 'waiting';
  const round = progress.value?.round ?? 0;
  const evaluated = progress.value?.evaluated ?? 0;
  return `${phase} · r${round} · ${evaluated} eval`;
});
const bestCandidates = computed(() => {
  const liveBest = status.value?.best;
  if (Array.isArray(liveBest) && liveBest.length) return liveBest;
  const examples = bestPayload.value?.examples;
  if (!Array.isArray(examples)) return [];
  return examples.map((entry, index) => ({
    ...entry,
    rank: index + 1,
    beautyCriteriaScore: entry.beautyCriteriaScore,
    tissueScore: entry.tissueScore,
    connectednessScore: entry.connectednessScore,
    vertexCountScore: entry.vertexCountScore,
    colorRichnessScore: entry.colorRichnessScore,
    contextScore: entry.contextScore,
  }));
});

const statusLabel = computed(() => {
  if (lastError.value) return 'offline';
  return status.value?.status || 'waiting';
});

const subtitle = computed(() => {
  const seed = status.value?.seed;
  return seed ? `Seed ${seed} · ${status.value?.algorithm || 'background run'}` : 'Live background evolution';
});

const emptyMessage = computed(() => (
  lastError.value || 'Waiting for background evolution data'
));

function normalizeCandidateAge(candidate: any) {
  const age = Math.round(Number(candidate?.age ?? 0));
  return Number.isFinite(age) ? Math.max(0, age) : 0;
}

const selectedRenderKey = computed(() => selectedKey.value);

function formatScore(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(3) : '0.000';
}

function formatWeight(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(1) : '0.0';
}

function activeFitnessPayload() {
  return Object.fromEntries(
    Object.entries(fitnessSettings.value).map(([key, value]) => [
      key,
      Math.max(0, Math.min(3, Number(value) || 0)),
    ]),
  );
}

function syncFitnessFromGoals(nextGoals: any[]) {
  if (fitnessTouched.value) return;
  if (!Array.isArray(nextGoals) || !nextGoals.length) return;
  const next = { ...fitnessSettings.value };
  for (const goal of nextGoals) {
    if (!goal?.option || !(goal.option in next)) continue;
    const value = Number(goal.weight);
    if (Number.isFinite(value)) next[goal.option as FitnessKey] = Math.max(0, Math.min(3, value));
  }
  fitnessSettings.value = next;
}

function flat2dLargest(candidate: any) {
  return Number(candidate?.tissue2d?.largestFlatSurfaceFaces ?? candidate?.tissue2dScore ?? 0);
}

function flat2dTotal(candidate: any) {
  return Number(candidate?.tissue2d?.flatSurfaceFaceCount ?? 0);
}

function flatBoundaryInterior(candidate: any) {
  return Number(candidate?.tissue2d?.largestFlatOpenToInteriorRatio ?? 0);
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
    const flower = new Flower(genotype);
    flower.id = candidateKey(candidate);
    flower.previewAutoGrowAge = normalizeCandidateAge(candidate);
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
  if (nextKey === selectedKey.value && selectedFlower.value) {
    return;
  }
  selectedCandidate.value = candidate;
  selectedKey.value = nextKey;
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
      body: JSON.stringify({ action, fitness: activeFitnessPayload() }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.error || `Evolution control ${response.status}`);
    }
    controlStatus.value = payload;
    uiStore.addToast({
      type: 'info',
      title: 'Evolution',
      message: action === 'run' ? 'Evaluator running' : action === 'pause' ? 'Pause requested' : 'Stop requested',
    });
    await pollEvolution();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Evolution control unavailable';
    uiStore.addToast({
      type: 'error',
      title: 'Evolution control',
      message: message.includes('Unexpected token') ? 'Local control endpoint is unavailable' : message,
    });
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
    syncFitnessFromGoals(nextStatus?.goals || nextBest?.goals);
    lastError.value = '';

    const currentBest = bestCandidates.value[0];
    if ((followBest.value || !selectedKey.value) && currentBest) {
      selectCandidate(currentBest, { follow: true });
    }
  } catch (error) {
    lastError.value = 'No live evolution status yet';
  }
  await refreshControlStatus();
}

watch(bestCandidates, (candidates) => {
  if (!candidates.length) return;
  const stillPresent = candidates.find((candidate) => candidateKey(candidate) === selectedKey.value);
  if (followBest.value || !stillPresent) selectCandidate(candidates[0], { follow: true });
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

.control-row {
  @apply grid grid-cols-3 gap-2;
}

.control-button {
  @apply h-8 inline-flex items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/5 text-[10px] uppercase text-dark-200 transition-colors;
}

.control-button:disabled {
  @apply cursor-not-allowed opacity-45;
}

.control-button.run:not(:disabled) {
  @apply text-emerald-300 hover:border-emerald-400/50 hover:bg-emerald-400/10;
}

.control-button.pause:not(:disabled) {
  @apply text-amber-300 hover:border-amber-400/50 hover:bg-amber-400/10;
}

.control-button.stop:not(:disabled) {
  @apply text-red-300 hover:border-red-400/50 hover:bg-red-400/10;
}

.metric-label {
  @apply block text-[9px] uppercase text-dark-400 leading-none mb-1;
}

.progress-shell {
  @apply h-1 rounded-full bg-white/10 overflow-hidden;
}

.progress-bar {
  @apply h-full bg-primary-500 transition-all duration-300;
}

.process-card {
  @apply hidden lg:block rounded-md border border-white/10 bg-white/5 px-2 py-1.5 space-y-1.5;
}

.process-head {
  @apply flex items-center justify-between gap-3 text-[10px] uppercase text-dark-400;
}

.process-head strong {
  @apply text-primary-500 font-normal;
}

.process-grid {
  @apply grid grid-cols-2 gap-2;
}

.process-grid > div {
  @apply min-w-0;
}

.process-grid strong {
  @apply block text-sm text-white font-normal truncate;
}

.process-grid small {
  @apply block text-[9px] text-dark-400 truncate;
}

.section-block {
  @apply space-y-2;
}

.best-block {
  @apply hidden sm:block;
}

.section-block h2 {
  @apply text-[10px] uppercase text-dark-400 font-normal;
}

.best-list {
  @apply space-y-1.5;
}

.best-row {
  @apply w-full rounded-md border border-white/10 bg-white/5 px-2 py-1.5 text-left;
}

.fitness-grid {
  @apply grid grid-cols-1 gap-1.5;
}

.fitness-row {
  @apply grid grid-cols-[58px_10px_1fr_10px_28px] items-center gap-1.5 text-[10px] text-dark-200;
}

.fitness-name {
  @apply inline-flex min-w-0 items-center gap-1 truncate;
}

.fitness-name svg {
  @apply shrink-0 text-primary-400;
}

.fitness-min,
.fitness-max {
  @apply text-center text-[9px] text-dark-400;
}

.fitness-row input {
  @apply h-5 w-full accent-primary-500;
}

.fitness-row strong {
  @apply text-right text-[10px] font-normal text-white;
}

.best-row {
  @apply grid grid-cols-[32px_1fr] gap-2 transition-colors;
}

.best-row.active {
  @apply border-primary-500/60 bg-primary-500/10;
}

.rank {
  @apply text-[10px] text-primary-500 pt-0.5;
}

.best-main strong {
  @apply block text-sm text-white font-normal;
}

.best-main small,
.best-scores small {
  @apply text-[9px] text-dark-400;
}

.best-scores {
  @apply hidden sm:col-span-2 sm:grid sm:grid-cols-5 gap-1;
}

.viewer-pane {
  @apply order-1 relative min-h-0 bg-black lg:order-2;
}

.empty-state {
  @apply h-full flex flex-col items-center justify-center gap-3 text-dark-400 text-xs;
}

.inspector-strip {
  @apply absolute left-2 right-2 top-2 bottom-auto z-20 grid-cols-3 sm:grid-cols-5 lg:left-4 lg:right-4 lg:top-auto lg:bottom-4 lg:grid-cols-8;
}

.inspector-strip > div:nth-child(n+4) {
  @apply hidden sm:block;
}
</style>
