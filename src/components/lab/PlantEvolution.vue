<template>
  <div class="w-full bg-transparent h-full relative rounded-organic overflow-hidden">
    <figure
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
        :genome-length="genomeLength"
        :panel-open="panelOpen"
        :minting="minting"
        :publish-status="!draftFlower || showComparison"
        @close-panel="$emit('close-panel')"
        @view-genotype="$emit('view-genotype')"
        @toggle-panel="$emit('toggle-panel')"
        @mint="$emit('mint')"
        @select-example="$emit('select-example', $event)"
      />
    </figure>

    <figure
      v-if="draftFlower"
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
        :auto-grow-to-age="autoGrowToAge"
        :mutation-mode="mutationMode"
        :mutation-params="mutationParams"
        :genome-length="genomeLength"
        :panel-open="panelOpen"
        :minting="minting"
        :publish-status="!showComparison"
        @close-panel="$emit('close-panel')"
        @view-genotype="$emit('view-genotype')"
        @toggle-panel="$emit('toggle-panel')"
        @mint="$emit('mint')"
        @select-example="$emit('select-example', $event)"
      />
    </figure>
  </div>
</template>

<script setup lang="ts">
import FlowerRenderer from '../FlowerRenderer.vue';
import { ref } from 'vue';
import { Flower } from '../../flower/flower';

const props = defineProps({
  flower: Flower,
  draftFlower: { type: Object, default: null },
  autoGrowToAge: { type: Number, default: null },
  mutationMode: { type: Boolean, default: false },
  mutationParams: { type: Object, default: null },
  genomeLength: { type: Number, default: 0 },
  showComparison: { type: Boolean, default: false },
  panelOpen: { type: Boolean, default: false },
  minting: { type: Boolean, default: false },
});

const emit = defineEmits(['renderer-ready', 'close-panel', 'view-genotype', 'toggle-panel', 'mint', 'select-example', 'renderer-tap']);

const baseRendererRef = ref(null);
const draftRendererRef = ref(null);
const tapStart = ref<{ pointerId: number; x: number; y: number; time: number } | null>(null);

const cancelRendererTap = () => {
  tapStart.value = null;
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
  if (props.draftFlower && !props.showComparison) return draftRendererRef.value;
  return baseRendererRef.value;
}

function growActive(steps) {
  getActiveRenderer()?.grow?.(steps);
}

defineExpose({
  growActive,
});
</script>

<style scoped>
.renderer-layer {
  @apply absolute inset-0 z-0 transition-opacity duration-100;
}

.renderer-layer-active {
  @apply opacity-100 pointer-events-auto;
}

.renderer-layer-inactive {
  @apply opacity-0 pointer-events-none;
}

.plant-evolution {
  @apply relative rounded-lg overflow-hidden flex-1;
  background: linear-gradient(90deg, #0f0f0f 100%, #0a0a0a 0%);
}

.plant-display {
  @apply relative h-full flex items-center justify-center;
}

.plant-glow {
  @apply absolute w-16 h-16 rounded-full opacity-20 blur-2xl;
  background: linear-gradient(90deg, #00ff88 100%, #00cc6a 0%);
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}

.plant-emoji {
  @apply text-4xl relative z-10;
  filter: drop-shadow(0 0 10px rgba(0, 255, 136, 0.4));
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
