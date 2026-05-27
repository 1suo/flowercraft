<template>
  <div class="w-full bg-transparent h-full relative rounded-organic overflow-hidden">
    <figure class="absolute inset-0 z-0">
      <FlowerRenderer 
        ref="rendererRef"
        :key="flower?.id ?? 'empty'"
        v-if="flower" 
        :flower="flower" 
        :bg="'#000000'" 
        :transparent="true" 
        :showControls="true"
        :auto-grow-to-age="autoGrowToAge"
        :mutation-mode="mutationMode"
        :mutation-params="mutationParams"
        :genome-length="genomeLength"
        @cell-selected="handleCellSelected"
        @cell-data="handleCellData"
      />
    </figure>
    <!-- You can add navigation arrows and overlay here if needed -->
  </div>
</template>

<script setup lang="ts">
import FlowerRenderer from '../FlowerRenderer.vue';
import { defineProps, defineEmits, ref } from 'vue';
import { Flower } from '../../flower/flower';

const props = defineProps({
  flower: Flower,
  autoGrowToAge: { type: Number, default: null },
  mutationMode: { type: Boolean, default: false },
  mutationParams: { type: Object, default: null },
  genomeLength: { type: Number, default: 0 },
});

const emit = defineEmits(['cell-selected', 'renderer-ready', 'cell-data']);

const rendererRef = ref(null);

const handleCellSelected = (cell) => {
  emit('cell-selected', cell, rendererRef.value);
};

const handleCellData = (cellData) => {
  emit('cell-data', cellData);
};
</script>

<style scoped>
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
