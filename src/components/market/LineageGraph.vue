<template>
  <div class="graph" v-if="graph.nodes.length">
    <div v-for="generation in generations" :key="generation" class="generation-band">
      <span class="generation-label">G{{ generation }}</span>
      <button v-for="node in byGeneration[generation]" :key="node.id" :class="{ center: node.id === graph.centerId }" @click="$emit('select', node.id)">
        <FlowerThumbnail class="graph-thumbnail" :src="node.thumbnailUrl" :node-id="node.lineageNodeId || node.id" :fallback-size="14" />
        <strong>{{ short(node.genotypeHash) }}</strong>
        <small>{{ node.childCount }} child · {{ node.purchaseCount }} buy · {{ node.bidCount }} bid</small>
        <span class="context"><FlaskConical :size="10" />{{ graph.contexts[node.effectiveContextId]?.name || short(node.effectiveContextId) }} · {{ node.contextOverrideId ? 'attached' : 'inherited' }}</span>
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
.graph { @apply space-y-3 overflow-x-auto rounded-2xl border border-white/10 bg-black/30 p-3; }
.generation-band { @apply relative flex min-w-max items-center gap-2 pl-10; }.generation-band::before { content:''; @apply absolute bottom-[-.75rem] left-6 top-6 w-px bg-white/10; }
.generation-label { @apply absolute left-0 font-mono text-[9px] text-dark-500; }
.generation-band button { @apply flex w-40 flex-col items-start gap-1 rounded-xl border border-white/10 bg-white/5 p-2 text-left text-dark-300; }.generation-band button.center { @apply border-primary-500 bg-primary-500/10; }
.graph-thumbnail { @apply h-20 w-full; }
.generation-band strong { @apply font-mono text-[10px] text-white; }.generation-band small { @apply text-[8px] text-dark-500; }
.context { @apply mt-1 flex items-center gap-1 text-[8px] text-cyan-400; }
</style>
