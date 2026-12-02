<template>
  <div class="w-full bg-transparent h-full relative rounded-organic overflow-hidden">
    <div
      v-if="mutationGridActive"
      class="mutation-grid"
      @wheel.prevent="zoomMutationCamera"
      @pointerdown="handleRendererPointerDown"
      @pointermove="handleRendererPointerMove"
      @pointerup="handleRendererPointerUp"
      @pointercancel="cancelRendererTap"
      @pointerleave="cancelRendererTap"
    >
      <canvas
        :key="mutationCanvasKey"
        :ref="setMutationCanvas"
        class="mutation-grid-canvas"
        aria-hidden="true"
      />
      <button
        v-for="tile in mutationTiles"
        :key="tile.renderKey"
        type="button"
        class="mutation-tile"
        :data-onboarding-target="tile.childIndex === 0 ? 'choose-child' : undefined"
        :class="{ 'mutation-tile-parent': tile.parent, 'mutation-tile-disabled': !mutationSelectReady || tile.parent, 'mutation-tile-loading': choosingMutationId === tile.id }"
        :aria-disabled="tile.parent || !mutationSelectReady"
        :title="tile.parent ? 'Current parent' : mutationSelectTitle"
        :aria-label="tile.parent ? 'Current parent' : mutationSelectTitle"
        @pointerdown.stop="startMutationTileTap(tile, $event)"
        @pointermove.stop="moveMutationTileTap(tile, $event)"
        @pointerup.stop="finishMutationTileTap(tile, $event)"
        @pointercancel.stop="cancelMutationPointer(tile, $event)"
      >
        <FlowerRenderer
          :ref="(el) => setMutationRendererRef(tile.id, el)"
          :key="`${tile.renderKey}-${mutationCanvasKey}`"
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
          :camera-sync-active="false"
          :shared-render-surface="mutationRenderSurface"
          :render-surface-id="tile.id"
          :mutation-preview-priority="tile.parent ? 1 : 0"
          :stream-updates="false"
          @lifecycle-change="setMutationLifecycle(tile.id, $event)"
          @specimen-change="$emit('specimen-change')"
        />
        <img
          v-if="mutationSurfaceState !== 'ready' && mutationFallbacks[tile.id]"
          class="mutation-tile-fallback"
          :src="mutationFallbacks[tile.id]"
          alt=""
          aria-hidden="true"
        />
        <span v-if="tile.parent" class="mutation-parent-label">Parent</span>
        <template v-else>
          <div v-if="tileTraitBadges(tile).length" class="mutation-tile-badges" aria-hidden="true">
            <span v-for="badge in tileTraitBadges(tile)" :key="badge" class="mutation-trait-chip">{{ badge }}</span>
          </div>
          <span v-if="tileNoveltyPercent(tile) > 0" class="mutation-novelty-badge" aria-hidden="true">+{{ tileNoveltyPercent(tile) }}%</span>
          <span v-if="choosingMutationId === tile.id" class="mutation-choice-loading" aria-hidden="true" />
        </template>
      </button>
      <template v-if="screening && !mutationTiles.length">
        <div
          v-for="slot in 9"
          :key="`screening-${slot}`"
          class="mutation-tile mutation-tile-screening"
          :class="{ 'mutation-tile-parent': slot === 5 }"
          aria-hidden="true"
        >
          <span v-if="slot === 5" class="mutation-parent-label">Parent</span>
        </div>
      </template>
      <span v-if="onboardingActive" class="mutation-onboarding-progress">
        {{ Math.min(3, onboardingAcceptedGenerations) }}/3 selected
      </span>
      <div v-if="mutationBatchStatus !== 'ready'" class="mutation-batch-state" role="status" aria-live="polite">
        <span v-if="mutationBatchStatus !== 'failed'" class="mutation-batch-spinner" aria-hidden="true" />
        <strong>{{ mutationBatchLabel }}</strong>
        <button v-if="mutationSurfaceState === 'failed'" type="button" class="fc-control" @click.stop="retryMutationSurface">Retry graphics</button>
      </div>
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
      @open-partner-picker="$emit('open-partner-picker')"
      @breeding-change="$emit('breeding-change')"
    />

    <figure
      v-else-if="!mutationMode"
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
import { computed, markRaw, onBeforeUnmount, ref, watch } from 'vue';
import { createSharedMutationRenderSurface } from '../../flower/sharedMutationRenderSurface.js';
import { useStore } from '../../store/index.js';

const props = defineProps({
  flower: { type: Object, default: null },
  draftFlower: { type: Object, default: null },
  mutationCandidates: { type: Array, default: () => [] },
  autoGrowToAge: { type: Number, default: null },
  draftAutoGrowToAge: { type: Number, default: null },
  mutationMode: { type: Boolean, default: false },
  screening: { type: Boolean, default: false },
  workflowMode: { type: String, default: 'normal' },
  mutationParams: { type: Object, default: null },
  genomeLength: { type: Number, default: 0 },
  showComparison: { type: Boolean, default: false },
  panelOpen: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  choosingMutationId: { type: String, default: '' },
  mutationSelectState: { type: Object, default: () => ({ enabled: true, reason: '' }) },
  onboardingActive: { type: Boolean, default: false },
  onboardingAcceptedGenerations: { type: Number, default: 0 },
});

const emit = defineEmits(['renderer-ready', 'close-panel', 'toggle-panel', 'regrow-flower', 'renderer-tap', 'open-garden', 'specimen-change', 'mutation-select', 'open-partner-picker', 'breeding-change']);
const mainStore = useStore();

const baseRendererRef = ref<any>(null);
const draftRendererRef = ref<any>(null);
const defaultMutationCamera = () => ({
  direction: { x: 0.633, y: 0.456, z: 0.633 },
  zoom: 1,
  distance: 1,
});
const mutationCameraState = ref<any>(defaultMutationCamera());
const mutationRendererRefs = new Map<string, any>();
const mutationPointerPositions = new Map<number, { x: number; y: number }>();
const tapStart = ref<{ pointerId: number; x: number; y: number; time: number } | null>(null);
const mutationTapStart = ref<{ id: string; pointerId: number; x: number; y: number; time: number } | null>(null);
const mutationLifecycle = ref<Record<string, any>>({});
const mutationSurfaceState = ref('idle');
const mutationSurfaceError = ref('');
const mutationFallbacks = ref<Record<string, string>>({});
const mutationCanvasKey = ref(0);
let lastPinchDistance = 0;
let mutationRecoveryTimer = 0;
let automaticRecoveryUsed = false;
let previousMutationSurfaceState = 'idle';
const mutationRenderSurface = markRaw(createSharedMutationRenderSurface({
  onStateChange: ({ status, error }) => {
    mutationSurfaceState.value = status;
    mutationSurfaceError.value = error || '';
    const batchId = mutationTiles.value[0]?.batchId || '';
    if (batchId && (status === 'recovering' || status === 'failed')) {
      void mainStore.trackProductEvent('mutation_context_lost', {
        batchId,
        status,
      }, `mutation-context-lost-${batchId}-${status}`);
    } else if (batchId && status === 'ready' && ['recovering', 'failed'].includes(previousMutationSurfaceState)) {
      void mainStore.trackProductEvent('mutation_context_recovered', {
        batchId,
      }, `mutation-context-recovered-${batchId}`);
    }
    if (!(status === 'idle' && ['recovering', 'failed'].includes(previousMutationSurfaceState))) {
      previousMutationSurfaceState = status;
    }
  },
}));

const mutationTiles = computed(() => {
  if (!(props.mutationMode && props.mutationCandidates.length)) return [];
  let childIndex = 0;
  return props.mutationCandidates.slice(0, 9).map((candidate: any, index: number) => {
    const parent = Boolean(candidate.parent);
    const tile = {
      id: String(candidate.id || candidate.flower?.id || `candidate-${index}`),
      renderKey: String(candidate.id || candidate.flower?.id || `candidate-${index}`),
      batchId: String(candidate.batchId || ''),
      commitRequestId: String(candidate.commitRequestId || ''),
      nodeId: String(candidate.nodeId || ''),
      flower: candidate.flower || candidate,
      contextOverrideSource: candidate.contextOverrideSource || null,
      secondaryParentNodeId: candidate.secondaryParentNodeId || null,
      parent,
      childIndex: parent ? -1 : childIndex,
    };
    if (!parent) childIndex += 1;
    return tile;
  });
});
const mutationGridActive = computed(() => Boolean(props.mutationMode && (props.screening || mutationTiles.value.length > 0)));
const tileTraitBadges = (tile: any): string[] => {
  const badges = tile?.flower?.traitBadges;
  return Array.isArray(badges) ? badges.filter(Boolean).slice(0, 2).map(String) : [];
};
const tileNoveltyPercent = (tile: any): number => {
  const value = Number(tile?.flower?.noveltyPercent);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
};
const mutationBatchStatus = computed(() => {
  if (props.screening && !mutationTiles.value.length) return 'screening';
  if (mutationSurfaceState.value === 'failed') return 'failed';
  if (mutationSurfaceState.value === 'recovering' || mutationSurfaceState.value === 'idle') return 'recovering';
  const states = mutationTiles.value.map((tile) => mutationLifecycle.value[tile.id]?.status || 'preparing');
  if (states.some((state) => state === 'failed')) return 'failed';
  if (states.some((state) => state === 'preparing' || state === 'growing')) return 'growing';
  if (states.some((state) => state === 'relaxing')) return 'relaxing';
  return states.length === mutationTiles.value.length && states.every((state) => state === 'ready')
    ? 'ready'
    : 'preparing';
});
const mutationBatchLabel = computed(() => {
  if (props.screening && !mutationTiles.value.length) return 'Screening diverse phenotypes…';
  if (mutationSurfaceState.value === 'failed') return mutationSurfaceError.value || 'Graphics unavailable';
  if (mutationSurfaceState.value === 'recovering') return 'Recovering graphics';
  if (mutationBatchStatus.value === 'relaxing') return 'Settling shapes';
  if (mutationBatchStatus.value === 'failed') return 'A flower could not be prepared';
  return 'Growing variants';
});
const mutationSelectReady = computed(() => (
  mutationBatchStatus.value === 'ready'
  && Boolean(props.mutationSelectState?.enabled)
  && !props.busy
  && !props.choosingMutationId
));
const mutationSelectTitle = computed(() => props.mutationSelectState?.enabled
  ? 'Choose mutation candidate'
  : props.mutationSelectState?.reason || 'Mutation selection is unavailable.');

watch(mutationTiles, (tiles) => {
  const ids = new Set(tiles.map((tile) => tile.id));
  for (const id of mutationRendererRefs.keys()) {
    if (!ids.has(id)) mutationRendererRefs.delete(id);
  }
  mutationLifecycle.value = {};
  mutationFallbacks.value = {};
  mutationCameraState.value = defaultMutationCamera();
  mutationPointerPositions.clear();
  lastPinchDistance = 0;
  automaticRecoveryUsed = false;
});

watch(mutationSurfaceState, (state) => {
  window.clearTimeout(mutationRecoveryTimer);
  mutationRecoveryTimer = 0;
  if (state !== 'recovering' || automaticRecoveryUsed) return;
  mutationRecoveryTimer = window.setTimeout(() => {
    if (mutationSurfaceState.value !== 'recovering' || automaticRecoveryUsed) return;
    automaticRecoveryUsed = true;
    mutationCanvasKey.value += 1;
  }, 1_200);
});

watch(mutationBatchStatus, (status) => {
  if (status !== 'ready') return;
  const batchId = mutationTiles.value[0]?.batchId || '';
  if (batchId) {
    void mainStore.trackProductEvent('mutation_batch_ready', {
      batchId,
      tileCount: mutationTiles.value.length,
    }, `mutation-batch-ready-${batchId}`);
  }
  requestAnimationFrame(() => {
    mutationFallbacks.value = mutationRenderSurface.captureTiles();
  });
});

const setMutationRendererRef = (id: string, el: any) => {
  if (el) mutationRendererRefs.set(id, el);
  else mutationRendererRefs.delete(id);
};

const setMutationCanvas = (canvas: any) => {
  mutationRenderSurface.attachCanvas(canvas || null);
};

const setMutationLifecycle = (id: string, state: any) => {
  mutationLifecycle.value = {
    ...mutationLifecycle.value,
    [id]: state,
  };
};

const cancelRendererTap = () => {
  tapStart.value = null;
};

const cancelMutationTileTap = () => {
  mutationTapStart.value = null;
};

const rotateMutationCamera = (dx: number, dy: number) => {
  const direction = mutationCameraState.value?.direction || defaultMutationCamera().direction;
  const radius = Math.hypot(direction.x, direction.y, direction.z) || 1;
  let theta = Math.atan2(direction.x, direction.z);
  let phi = Math.acos(Math.max(-1, Math.min(1, direction.y / radius)));
  theta -= dx * 0.008;
  phi = Math.max(0.18, Math.min(Math.PI - 0.18, phi + dy * 0.008));
  mutationCameraState.value = {
    ...mutationCameraState.value,
    direction: {
      x: Math.sin(phi) * Math.sin(theta),
      y: Math.cos(phi),
      z: Math.sin(phi) * Math.cos(theta),
    },
  };
};

const setMutationZoom = (zoom: number) => {
  mutationCameraState.value = {
    ...mutationCameraState.value,
    zoom: Math.max(0.45, Math.min(3.2, zoom)),
  };
};

const zoomMutationCamera = (event: WheelEvent) => {
  setMutationZoom(Number(mutationCameraState.value?.zoom || 1) * Math.exp(event.deltaY * 0.0015));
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
    return Promise.all(renderers.map((renderer) => renderer.grow?.(steps, maxNewCells, { streamUpdates: false })))
      .then((results) => results.find(Boolean) || null);
  }
  return getActiveRenderer()?.grow?.(steps, maxNewCells, steps > 1 ? { streamUpdates: false } : undefined);
}

function selectMutationTile(tile: any) {
  if (!tile || tile.parent || !mutationSelectReady.value) return;
  emit('mutation-select', {
    id: tile.id,
    batchId: tile.batchId,
    commitRequestId: tile.commitRequestId,
    nodeId: tile.nodeId,
    flower: tile.flower,
    contextOverrideSource: tile.contextOverrideSource,
    secondaryParentNodeId: tile.secondaryParentNodeId || null,
    renderer: mutationRendererRefs.get(tile.id) || null,
  });
}

function startMutationTileTap(tile: any, event: PointerEvent) {
  if (!tile || (event.pointerType === 'mouse' && event.button !== 0)) return;
  (event.currentTarget as HTMLElement)?.setPointerCapture?.(event.pointerId);
  mutationPointerPositions.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (mutationPointerPositions.size === 2) {
    const points = [...mutationPointerPositions.values()];
    lastPinchDistance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  }
  mutationTapStart.value = !tile.parent && mutationSelectReady.value ? {
    id: tile.id,
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    time: performance.now(),
  } : null;
}

function moveMutationTileTap(tile: any, event: PointerEvent) {
  const previous = mutationPointerPositions.get(event.pointerId);
  if (!previous) return;
  mutationPointerPositions.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (mutationPointerPositions.size === 1) {
    rotateMutationCamera(event.clientX - previous.x, event.clientY - previous.y);
  } else if (mutationPointerPositions.size === 2) {
    const points = [...mutationPointerPositions.values()];
    const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    if (lastPinchDistance > 0 && distance > 0) {
      setMutationZoom(Number(mutationCameraState.value?.zoom || 1) * (lastPinchDistance / distance));
    }
    lastPinchDistance = distance;
  }
  const start = mutationTapStart.value;
  if (!start || start.id !== tile?.id || start.pointerId !== event.pointerId) return;
  if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) cancelMutationTileTap();
}

function finishMutationTileTap(tile: any, event: PointerEvent) {
  const start = mutationTapStart.value;
  cancelMutationTileTap();
  mutationPointerPositions.delete(event.pointerId);
  if (mutationPointerPositions.size < 2) lastPinchDistance = 0;
  if (!start || start.id !== tile?.id || start.pointerId !== event.pointerId) return;
  const movement = Math.hypot(event.clientX - start.x, event.clientY - start.y);
  const duration = performance.now() - start.time;
  if (movement <= 6 && duration <= 450) selectMutationTile(tile);
}

function cancelMutationPointer(_tile: any, event: PointerEvent) {
  mutationPointerPositions.delete(event.pointerId);
  if (mutationPointerPositions.size < 2) lastPinchDistance = 0;
  cancelMutationTileTap();
}

function retryMutationSurface() {
  window.clearTimeout(mutationRecoveryTimer);
  mutationRenderSurface.resetFailures();
  automaticRecoveryUsed = false;
  mutationCanvasKey.value += 1;
}

onBeforeUnmount(() => {
  window.clearTimeout(mutationRecoveryTimer);
  mutationRenderSurface.dispose();
});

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
  @apply absolute grid gap-1 p-1;
  top: 0;
  left: 0;
  right: 0;
  bottom: calc(var(--lab-bottom-action-inset, 1rem) + var(--lab-bottom-action-size, 3.5rem) + 3.1rem);
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-rows: repeat(3, minmax(0, 1fr));
  touch-action: none;
  overscroll-behavior: none;
}

.mutation-grid-canvas {
  @apply pointer-events-none absolute z-0;
  inset: 0.25rem;
  width: calc(100% - 0.5rem);
  height: calc(100% - 0.5rem);
}

.mutation-tile {
  @apply relative z-10 min-h-0 overflow-hidden rounded-lg border border-white/10 bg-transparent p-0 shadow-surface transition;
  touch-action: none;
}

.mutation-tile :deep(> div),
.mutation-tile :deep(> div > div) {
  @apply pointer-events-none;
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

.mutation-choice-loading {
  @apply pointer-events-none absolute right-2 top-2 h-4 w-4 rounded-full border border-white/20 border-t-primary-300;
  animation: mutation-spin 0.75s linear infinite;
}

.mutation-tile-fallback {
  @apply pointer-events-none absolute inset-0 h-full w-full object-cover;
}

.mutation-parent-label {
  @apply pointer-events-none absolute left-2 top-2 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[8px] uppercase text-primary-200;
}

.mutation-tile-screening {
  @apply animate-pulse bg-white/[0.02];
}

.mutation-tile-badges {
  @apply pointer-events-none absolute left-1 top-1 z-20 flex max-w-[calc(100%-1.5rem)] flex-wrap gap-0.5;
}

.mutation-trait-chip {
  @apply rounded border border-white/10 bg-black/70 px-1 py-[1px] font-mono text-[7px] uppercase leading-tight tracking-tight text-white/90;
}

.mutation-novelty-badge {
  @apply pointer-events-none absolute bottom-1 right-1 z-20 rounded border border-primary-400/35 bg-primary-500/20 px-1 py-[1px] font-mono text-[7px] leading-tight text-primary-200;
}

.mutation-batch-state {
  @apply pointer-events-none absolute left-1/2 top-2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-md border border-white/10 bg-black/80 px-2.5 py-1.5 font-mono text-[8px] uppercase text-white/80 shadow-surface;
}

.mutation-onboarding-progress {
  @apply pointer-events-none absolute left-2 top-2 z-30 rounded-md border border-primary-400/30 bg-black/80 px-2 py-1 font-mono text-[8px] uppercase text-primary-200 shadow-surface;
}

.mutation-batch-state button {
  @apply pointer-events-auto min-h-7 px-2 text-[8px];
}

.mutation-batch-spinner {
  @apply h-3 w-3 rounded-full border border-white/20 border-t-primary-300;
  animation: mutation-spin 0.75s linear infinite;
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
