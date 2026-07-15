<template>
  <button
    type="button"
    class="chemistry-context-card fc-menu-row"
    :class="{ active }"
    :disabled="disabled"
    :title="title"
    @click="emit('select')"
  >
    <span class="context-preview-map" role="img" :aria-label="previewLabel">
      <i
        v-for="cell in previewCells"
        :key="cell.key"
        class="context-preview-cell"
        :class="`chemistry-${cell.color}`"
        :style="{ opacity: cell.opacity }"
      />
    </span>
    <span class="chemistry-context-copy">
      <b class="fc-menu-row-title">{{ displayName }}</b>
      <small class="chemistry-context-meta">
        <i>{{ status }}</i>
      </small>
    </span>
  </button>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue';
import {
  CHEMICAL_CONTEXT_PREVIEW_FAMILIES,
  chemicalContextPreviewCells,
} from '../../flower/chemicalContextPreview.js';
import {
  chemistryContextName,
  chemistryContextSource,
  chemistryContextSourceFingerprint,
} from './chemistryContext.js';

type PreviewCell = { value: number; family: string };

const emptyPreview = () => Array.from({ length: 64 }, (_, index) => ({
  value: 0,
  family: CHEMICAL_CONTEXT_PREVIEW_FAMILIES[index] || 'material',
}));
const previewCache = new Map<string, PreviewCell[]>();

const props = defineProps({
  context: { type: Object as any, required: true },
  status: { type: String, required: true },
  active: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  title: { type: String, default: '' },
});
const emit = defineEmits<{ select: [] }>();

const displayName = computed(() => chemistryContextName(props.context));
const source = computed(() => chemistryContextSource(props.context));
const preview = shallowRef<PreviewCell[]>(emptyPreview());
let measurementRevision = 0;
let cancelMeasurement = () => {};
watch(() => chemistryContextSourceFingerprint(props.context), (key) => {
  cancelMeasurement();
  const revision = ++measurementRevision;
  const cached = previewCache.get(key);
  preview.value = cached || emptyPreview();
  if (cached || !source.value.length) return;
  const run = () => {
    if (revision !== measurementRevision) return;
    const measured = chemicalContextPreviewCells(source.value);
    previewCache.set(key, measured);
    if (previewCache.size > 128) previewCache.delete(previewCache.keys().next().value as string);
    preview.value = measured;
  };
  const requestIdle = (globalThis as any).requestIdleCallback;
  if (typeof requestIdle === 'function') {
    const handle = requestIdle(run);
    cancelMeasurement = () => (globalThis as any).cancelIdleCallback?.(handle);
  } else {
    const handle = globalThis.setTimeout(run, 16);
    cancelMeasurement = () => globalThis.clearTimeout(handle);
  }
}, { immediate: true });
onBeforeUnmount(() => {
  measurementRevision++;
  cancelMeasurement();
});

const previewCells = computed(() => preview.value.map((cell, index) => {
  const value = Math.max(0, Math.min(1, Number(cell.value) || 0));
  return {
    key: index,
    color: cell.family || CHEMICAL_CONTEXT_PREVIEW_FAMILIES[index] || 'material',
    opacity: (0.06 + (value ** 0.55) * 0.94).toFixed(3),
  };
}));
const previewLabel = 'Chemical source preview from sparse graph motif fingerprint.';
</script>

<style scoped>
.chemistry-context-card { @apply min-h-16 w-full min-w-0 items-center justify-start gap-2.5; }
.chemistry-context-card.active { @apply border-primary-500/70 bg-dark-800; }
.context-preview-map { @apply grid h-14 w-14 shrink-0 grid-cols-8 grid-rows-8 gap-px rounded-md border border-glass-border bg-dark-950 p-1; }
.context-preview-cell { @apply block min-h-0 min-w-0 rounded-[1px] bg-current not-italic; }
.chemistry-material { @apply text-chemistry-material; }
.chemistry-structure { @apply text-chemistry-structure; }
.chemistry-transport { @apply text-chemistry-transport; }
.chemistry-energy { @apply text-chemistry-energy; }
.chemistry-field { @apply text-chemistry-field; }
.chemistry-reaction { @apply text-chemistry-reaction; }
.chemistry-persistence { @apply text-chemistry-persistence; }
.chemistry-motif { @apply text-chemistry-motif; }
.chemistry-strain { @apply text-chemistry-strain; }
.chemistry-context-copy { @apply min-w-0 flex-1; }
.chemistry-context-meta { @apply mt-1 flex min-w-0 items-center gap-1.5 font-mono text-[7px] text-dark-400; }
.chemistry-context-meta i { @apply shrink-0 rounded-full border border-glass-border px-1 py-0.5 not-italic uppercase text-primary-200; }
.chemistry-context-meta strong { @apply truncate font-normal text-dark-300; }
</style>
