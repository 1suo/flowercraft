<template>
  <div class="graph" v-if="graph.nodes.length">
    <div v-for="generation in generations" :key="generation" class="generation-band">
      <span class="generation-label">G{{ generation }}</span>
      <button v-for="node in byGeneration[generation]" :key="node.id" :class="{ center: node.id === graph.centerId }" @click="$emit('select', node.id)">
        <FlowerThumbnail class="graph-thumbnail" :src="node.thumbnailUrl" :node-id="node.lineageNodeId || node.id" :context-id="node.effectiveContextId || node.contextId" :fallback-size="14" />
        <strong>{{ short(node.genotypeHash) }}</strong>
        <small>{{ node.childCount }} children · {{ node.purchaseCount }} sales · {{ node.bidCount }} bids</small>
        <span class="context"><FlaskConical :size="10" />{{ graph.contexts[node.effectiveContextId]?.name || short(node.effectiveContextId) }} · {{ node.contextOverrideId ? 'linked' : 'inherited' }}</span>
      </button>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import { FlaskConical } from 'lucide-vue-next';
import FlowerThumbnail from '../ui/FlowerThumbnail.vue';
const props = defineProps<{ graph: any }>();
defineEmits(['select']);
const byGeneration = computed(() => props.graph.nodes.reduce((result, node) => { (result[node.generation] ||= []).push(node); return result; }, {}));
const generations = computed(() => Object.keys(byGeneration.value).map(Number).sort((a, b) => a - b));
const short = (value) => String(value || '').slice(0, 8);
</script>
<style scoped>
.graph { @apply space-y-3 overflow-x-auto rounded-2xl border border-glass-border bg-dark-950/70 p-3 shadow-surface; }
.generation-band { @apply relative flex min-w-max items-center gap-2 pl-10; }.generation-band::before { content:''; @apply absolute bottom-[-.75rem] left-6 top-6 w-px bg-membrane; }
.generation-label { @apply absolute left-0 font-mono text-[9px] text-dark-500; }
.generation-band button { @apply flex w-40 flex-col items-start gap-1 rounded-xl border border-glass-border bg-dark-900 p-2 text-left text-dark-300; }.generation-band button.center { @apply border-primary-500/60 bg-dark-800; }
.graph-thumbnail { @apply h-20 w-20; }
.generation-band strong { @apply font-mono text-[10px] text-white; }.generation-band small { @apply text-[8px] text-dark-500; }
.context { @apply mt-1 flex items-center gap-1 text-[8px] text-primary-300; }
</style>
