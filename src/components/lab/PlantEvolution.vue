<template>
  <div class="w-full bg-transparent h-full relative rounded-organic overflow-hidden">
    <div
      v-if="mutationGridActive"
      class="mutation-grid"
      @pointerdown="handleRendererPointerDown"
      @pointermove="handleRendererPointerMove"
      @pointerup="handleRendererPointerUp"
      @pointercancel="cancelRendererTap"
      @pointerleave="cancelRendererTap"
    >
      <button
        v-for="tile in mutationTiles"
        :key="tile.renderKey"
        type="button"
        class="mutation-tile"
        :class="{ 'mutation-tile-parent': tile.parent, 'mutation-tile-disabled': !mutationSelectReady || tile.parent, 'mutation-tile-loading': choosingMutationId === tile.id }"
        :disabled="!tile.parent && !mutationSelectReady"
        :aria-disabled="tile.parent || !mutationSelectReady"
        :title="tile.parent ? 'Current parent' : mutationSelectTitle"
        :aria-label="tile.parent ? 'Current parent' : mutationSelectTitle"
        @pointerdown.stop="startMutationTileTap(tile, $event)"
        @pointermove.stop="moveMutationTileTap(tile, $event)"
        @pointerup.stop="finishMutationTileTap(tile, $event)"
        @pointercancel.stop="cancelMutationTileTap"
        @pointerleave.stop="cancelMutationTileTap"
      >
        <FlowerRenderer
          v-if="tile.renderLive"
          :ref="(el) => setMutationRendererRef(tile.id, el)"
          :key="tile.renderKey"
          :flower="tile.flower"
          :bg="'#000000'"
          :transparent="true"
          :showControls="false"
          :auto-grow-to-age="draftAutoGrowToAge"
          :mutation-mode="mutationMode"
          :workflow-mode="workflowMode"
          :mutation-params="tile.flower?.mutationParams || mutationParams"
          :genome-length="genomeLength"
          :panel-open="false"
          :publish-status="false"
          :compact-frame="true"
          :shared-camera-state="mutationCameraState"
          :camera-sync-active="activeCameraTileId === tile.id"
          @camera-change="syncMutationCamera(tile.id, $event)"
          @specimen-change="$emit('specimen-change')"
        />
        <div v-else class="mutation-tile-fallback" aria-hidden="true">
          <span>Parent</span>
          <strong>G{{ tile.generation }}</strong>
        </div>
        <span v-if="tile.parent && tile.renderLive" class="mutation-parent-label">Parent</span>
        <span v-else-if="choosingMutationId === tile.id" class="mutation-choice-loading" aria-hidden="true" />
      </button>
    </div>
    <LabPanel
      v-if="mutationGridActive"
      :stats="{}"
      :mutation-mode="mutationMode"
      :workflow-mode="workflowMode"
      :mutation-params="mutationParams"
      :genome-length="genomeLength"
      :panel-open="panelOpen"
      :show-stats="false"
      @close-panel="$emit('close-panel')"
      @toggle-panel="$emit('toggle-panel')"
      @regrow-flower="$emit('regrow-flower', $event)"
      @open-garden="$emit('open-garden')"
    />

    <figure
      v-else
      class="renderer-layer"
      :class="!draftFlower || showComparison ? 'renderer-layer-active' : 'renderer-layer-inactive'"
      @pointerdown="handleRendererPointerDown"
      @pointermove="handleRendererPointerMove"
      @pointerup="handleRendererPointerUp"
      @pointercancel="cancelRendererTap"
      @pointerleave="cancelRendererTap"
    >
      <FlowerRenderer
        ref="baseRendererRef"
        :key="flower?.id ?? 'empty'"
        v-if="flower"
        :flower="flower"
        :bg="'#000000'"
        :transparent="true"
        :showControls="!draftFlower"
        :auto-grow-to-age="autoGrowToAge"
        :mutation-mode="false"
        :workflow-mode="'normal'"
        :genome-length="genomeLength"
        :panel-open="panelOpen"
        :publish-status="!draftFlower || showComparison"
        @close-panel="$emit('close-panel')"
        @toggle-panel="$emit('toggle-panel')"
        @regrow-flower="$emit('regrow-flower', $event)"
        @open-garden="$emit('open-garden')"
        @specimen-change="$emit('specimen-change')"
      />
    </figure>

    <figure
      v-if="draftFlower && !mutationGridActive"
      class="renderer-layer"
      :class="showComparison ? 'renderer-layer-inactive' : 'renderer-layer-active'"
      @pointerdown="handleRendererPointerDown"
      @pointermove="handleRendererPointerMove"
      @pointerup="handleRendererPointerUp"
      @pointercancel="cancelRendererTap"
      @pointerleave="cancelRendererTap"
    >
      <FlowerRenderer
        ref="draftRendererRef"
        :key="draftFlower.id"
        :flower="draftFlower"
        :bg="'#000000'"
        :transparent="true"
        :showControls="true"
        :auto-grow-to-age="draftAutoGrowToAge"
        :mutation-mode="mutationMode"
        :workflow-mode="workflowMode"
        :mutation-params="mutationParams"
        :genome-length="genomeLength"
        :panel-open="panelOpen"
        :publish-status="!showComparison"
        @close-panel="$emit('close-panel')"
        @toggle-panel="$emit('toggle-panel')"
        @regrow-flower="$emit('regrow-flower', $event)"
        @specimen-change="$emit('specimen-change')"
      />
    </figure>
  </div>
</template>

<script setup lang="ts">
import FlowerRenderer from '../FlowerRenderer.vue';
import LabPanel from './LabPanel.vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps({
  flower: { type: Object, default: null },
  draftFlower: { type: Object, default: null },
  mutationCandidates: { type: Array, default: () => [] },
  autoGrowToAge: { type: Number, default: null },
  draftAutoGrowToAge: { type: Number, default: null },
  mutationMode: { type: Boolean, default: false },
  workflowMode: { type: String, default: 'normal' },
  mutationParams: { type: Object, default: null },
  genomeLength: { type: Number, default: 0 },
  showComparison: { type: Boolean, default: false },
  panelOpen: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  choosingMutationId: { type: String, default: '' },
  mutationSelectState: { type: Object, default: () => ({ enabled: true, reason: '' }) },
});

const emit = defineEmits(['renderer-ready', 'close-panel', 'toggle-panel', 'regrow-flower', 'renderer-tap', 'open-garden', 'specimen-change', 'mutation-select']);

const baseRendererRef = ref<any>(null);
const draftRendererRef = ref<any>(null);
const mutationCameraState = ref<any>(null);
const mutationRendererRefs = new Map<string, any>();
const tapStart = ref<{ pointerId: number; x: number; y: number; time: number } | null>(null);
const mutationTapStart = ref<{ id: string; pointerId: number; x: number; y: number; time: number } | null>(null);
const activeCameraTileId = ref('');
const mobileWebglLimited = ref(false);
let mobileWebglMediaQuery: MediaQueryList | null = null;

const mutationTiles = computed(() => {
  if (!(props.mutationMode && props.mutationCandidates.length)) return [];
  return props.mutationCandidates.slice(0, 9).map((candidate: any, index: number) => ({
    id: String(candidate.id || candidate.flower?.id || `candidate-${index}`),
    renderKey: String(candidate.id || candidate.flower?.id || `candidate-${index}`),
    flower: candidate.flower || candidate,
    parent: Boolean(candidate.parent),
    renderLive: !(mobileWebglLimited.value && candidate.parent),
    generation: candidate.flower?.mutationParams?.parentGeneration ?? candidate.flower?.mutationParams?.childGeneration ?? 0,
  }));
});
const mutationGridActive = computed(() => mutationTiles.value.length > 0);
const mutationSelectReady = computed(() => Boolean(props.mutationSelectState?.enabled) && !props.busy && !props.choosingMutationId);
const mutationSelectTitle = computed(() => props.mutationSelectState?.enabled
  ? 'Choose mutation candidate'
  : props.mutationSelectState?.reason || 'Mutation selection is unavailable.');

const updateMobileWebglLimit = () => {
  mobileWebglLimited.value = Boolean(mobileWebglMediaQuery?.matches);
};

onMounted(() => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  mobileWebglMediaQuery = window.matchMedia('(pointer: coarse), (max-width: 760px)');
  updateMobileWebglLimit();
  mobileWebglMediaQuery.addEventListener?.('change', updateMobileWebglLimit);
});

onBeforeUnmount(() => {
  mobileWebglMediaQuery?.removeEventListener?.('change', updateMobileWebglLimit);
  mobileWebglMediaQuery = null;
});

watch(mutationTiles, (tiles) => {
  const ids = new Set(tiles.map((tile) => tile.id));
  for (const id of mutationRendererRefs.keys()) {
    if (!ids.has(id)) mutationRendererRefs.delete(id);
  }
  mutationCameraState.value = null;
  activeCameraTileId.value = '';
});

const setMutationRendererRef = (id: string, el: any) => {
  if (el) mutationRendererRefs.set(id, el);
  else mutationRendererRefs.delete(id);
};

const syncMutationCamera = (tileId: string, state: any) => {
  if (!mutationGridActive.value || !state || activeCameraTileId.value !== tileId) return;
  mutationCameraState.value = {
    direction: { ...state.direction },
    distance: Number(state.distance),
    zoom: Number(state.zoom),
  };
};

const cancelRendererTap = () => {
  tapStart.value = null;
};

const cancelMutationTileTap = () => {
  mutationTapStart.value = null;
};

const handleRendererPointerDown = (event: PointerEvent) => {
  if (event.target instanceof HTMLCanvasElement && event.button === 0) {
    tapStart.value = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      time: performance.now(),
    };
  } else {
    cancelRendererTap();
  }
};

const handleRendererPointerMove = (event: PointerEvent) => {
  const start = tapStart.value;
  if (!start || start.pointerId !== event.pointerId) return;

  if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) {
    cancelRendererTap();
  }
};

const handleRendererPointerUp = (event: PointerEvent) => {
  if (mutationGridActive.value) {
    cancelRendererTap();
    return;
  }
  const start = tapStart.value;
  cancelRendererTap();
  if (!start || start.pointerId !== event.pointerId || !(event.target instanceof HTMLCanvasElement)) return;

  const movement = Math.hypot(event.clientX - start.x, event.clientY - start.y);
  const duration = performance.now() - start.time;
  if (movement <= 6 && duration <= 450) {
    emit('renderer-tap');
  }
};

function getActiveRenderer() {
  if (props.mutationMode && props.mutationCandidates.length) {
    const first = mutationTiles.value.find((tile) => !tile.parent);
    return first ? mutationRendererRefs.get(first.id) : baseRendererRef.value;
  }
  if (props.draftFlower && !props.showComparison) return draftRendererRef.value;
  return baseRendererRef.value;
}

function growActive(steps, maxNewCells = null) {
  if (props.mutationMode && props.mutationCandidates.length) {
    const renderers = mutationTiles.value
      .map((tile) => mutationRendererRefs.get(tile.id))
      .filter(Boolean);
    return Promise.all(renderers.map((renderer) => renderer.grow?.(steps, maxNewCells)))
      .then((results) => results.find(Boolean) || null);
  }
  return getActiveRenderer()?.grow?.(steps, maxNewCells);
}

function selectMutationTile(tile: any) {
  if (!tile || tile.parent || !mutationSelectReady.value) return;
  emit('mutation-select', {
    id: tile.id,
    flower: tile.flower,
    renderer: mutationRendererRefs.get(tile.id) || null,
  });
}

function startMutationTileTap(tile: any, event: PointerEvent) {
  if (tile?.id) activeCameraTileId.value = tile.id;
  if (!tile || tile.parent || !mutationSelectReady.value || event.button !== 0) {
    cancelMutationTileTap();
    return;
  }
  mutationTapStart.value = {
    id: tile.id,
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    time: performance.now(),
  };
}

function moveMutationTileTap(tile: any, event: PointerEvent) {
  const start = mutationTapStart.value;
  if (!start || start.id !== tile?.id || start.pointerId !== event.pointerId) return;
  if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) cancelMutationTileTap();
}

function finishMutationTileTap(tile: any, event: PointerEvent) {
  const start = mutationTapStart.value;
  cancelMutationTileTap();
  if (!start || start.id !== tile?.id || start.pointerId !== event.pointerId) return;
  const movement = Math.hypot(event.clientX - start.x, event.clientY - start.y);
  const duration = performance.now() - start.time;
  if (movement <= 6 && duration <= 450) selectMutationTile(tile);
}

defineExpose({
  growActive,
  getStats: () => getActiveRenderer()?.getStats?.() || null,
  getBakedMesh: () => getActiveRenderer()?.getBakedMesh?.() || null,
  getSpecimenSnapshot: () => getActiveRenderer()?.getSpecimenSnapshot?.() || null,
  getMutationCandidateSpecimen: (id: string) => mutationRendererRefs.get(id)?.getSpecimenSnapshot?.() || null,
  captureThumbnail: () => getActiveRenderer()?.captureThumbnail?.() || null,
});
</script>

<style scoped>
.renderer-layer {
  @apply absolute inset-0 z-0 transition-opacity duration-100;
  touch-action: none;
  overscroll-behavior: none;
}

.renderer-layer :deep(canvas) { touch-action: none; }

.renderer-layer-active {
  @apply opacity-100 pointer-events-auto;
}

.renderer-layer-inactive {
  @apply opacity-0 pointer-events-none;
}

.mutation-grid {
  @apply absolute grid gap-1.5 p-2;
  top: 0;
  left: 0;
  right: 0;
  bottom: calc(var(--lab-bottom-action-inset, 1rem) + var(--lab-bottom-action-size, 3.5rem) + 0.5rem);
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-rows: repeat(3, minmax(0, 1fr));
  touch-action: none;
  overscroll-behavior: none;
}

.mutation-tile {
  @apply relative min-h-0 overflow-hidden rounded-lg border border-white/10 bg-black p-0 shadow-surface transition;
  touch-action: none;
}

.mutation-tile:not(:disabled):active {
  transform: scale(0.985);
}

.mutation-tile-parent {
  @apply border-primary-400/70;
}

.mutation-tile-disabled {
  @apply opacity-70;
}

.mutation-tile-loading {
  @apply opacity-100;
}

.mutation-tile-fallback {
  @apply flex h-full w-full flex-col items-center justify-center gap-1 bg-black text-primary-200;
}

.mutation-tile-fallback span {
  @apply text-[8px] uppercase tracking-wider text-primary-300/70;
}

.mutation-tile-fallback strong {
  @apply font-mono text-lg font-normal;
}

.mutation-choice-loading {
  @apply pointer-events-none absolute right-2 top-2 h-4 w-4 rounded-full border border-white/20 border-t-primary-300;
  animation: mutation-spin 0.75s linear infinite;
}

.mutation-parent-label {
  @apply pointer-events-none absolute left-2 top-2 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[8px] uppercase text-primary-200;
}

@keyframes mutation-spin {
  to { transform: rotate(360deg); }
}

.plant-evolution {
  @apply relative flex-1 overflow-hidden rounded-lg bg-dark-950;
}

.plant-display {
  @apply relative h-full flex items-center justify-center;
}

.plant-emoji {
  @apply text-4xl relative z-10;
}

.generation-chart {
  @apply absolute bottom-2 left-1/2 transform -translate-x-1/2 w-48;
  height: 30px;
}

.evolution-line {
  @apply absolute inset-0 w-48 h-4 top-2;
}

.generation-points {
  @apply absolute top-3 left-3 w-40 flex justify-between;
}

.generation-point {
  @apply w-1 h-1 rounded-full bg-primary-500;
  opacity: 0.4;
}

.generation-point.active {
  @apply opacity-60;
}

.generation-labels {
  @apply absolute top-6 left-1 w-44 flex justify-between text-xs text-dark-400 font-mono;
}

.generation-label {
  @apply w-6 text-center;
}
</style>
