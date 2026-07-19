<template>
  <span class="flower-thumbnail" :class="{ failed: imageFailed }" aria-hidden="true">
    <img v-if="resolvedUrl && !imageFailed" :src="resolvedUrl" alt="" loading="lazy" decoding="async" @error="imageFailed = true" />
    <Dna v-else :size="fallbackSize" />
  </span>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Dna } from 'lucide-vue-next';
import { usePreviewStore } from '../../store/previewStore.js';

const props = withDefaults(defineProps<{
  src?: string | null
  nodeId?: string | null
  contextId?: string | null
  fallbackSize?: number
}>(), { fallbackSize: 18 });
const previews = usePreviewStore();
const imageFailed = ref(false);
const resolvedUrl = computed(() => previews.urlFor(props.nodeId, props.contextId) || props.src || null);
watch(resolvedUrl, () => { imageFailed.value = false; });
</script>

<style scoped>
.flower-thumbnail { @apply flex aspect-square shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-black/40 text-primary-300; }
.flower-thumbnail img { @apply h-full w-full object-cover; }
.flower-thumbnail.failed { @apply bg-primary-500/10; }
</style>
