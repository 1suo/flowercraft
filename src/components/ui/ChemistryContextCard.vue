<template>
  <button
    type="button"
    class="chemistry-context-card fc-menu-row"
    :class="{ active }"
    :disabled="disabled"
    :title="title"
    @click="emit('select')"
  >
    <span class="context-ecology-map" role="img" :aria-label="previewLabel">
      <i
        v-for="cell in ecologyCells"
        :key="cell.key"
        class="context-ecology-cell"
        :class="`chemistry-${cell.color}`"
        :style="{ opacity: cell.opacity }"
      />
    </span>
    <span class="chemistry-context-copy">
      <b class="fc-menu-row-title">{{ displayName }}</b>
      <small class="chemistry-context-meta">
        <i>{{ status }}</i>
        <span class="chemistry-context-map-note">provisional map</span>
      </small>
    </span>
  </button>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue';
import { contextSourceEcology } from '../../flower/chemicalEcology.js';
import {
  chemistryContextName,
  chemistryContextSource,
  chemistryContextSourceFingerprint,
} from './chemistryContext.js';

const ecologyCache = new Map<string, number[]>();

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
const ecology = shallowRef<number[]>(new Array(64).fill(0));
let measurementRevision = 0;
let cancelMeasurement = () => {};
watch(() => chemistryContextSourceFingerprint(props.context), (key) => {
  cancelMeasurement();
  const revision = ++measurementRevision;
  const cached = ecologyCache.get(key);
  ecology.value = cached || new Array(64).fill(0);
  if (cached || !source.value.length) return;
  const run = () => {
    if (revision !== measurementRevision) return;
    const measured = Array.from(contextSourceEcology(source.value));
    ecologyCache.set(key, measured);
    if (ecologyCache.size > 128) ecologyCache.delete(ecologyCache.keys().next().value as string);
    ecology.value = measured;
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

const rowColors = ['material', 'reaction', 'structure', 'strain', 'energy', 'transport', 'field', 'persistence'];
const ecologyCells = computed(() => ecology.value.map((raw, index) => {
  const value = Math.max(0, Math.min(1, Number(raw) || 0));
  return {
    key: index,
    color: rowColors[Math.floor(index / 8)],
    opacity: (0.10 + Math.sqrt(value) * 0.90).toFixed(3),
  };
}));
const previewLabel = 'Provisional 64-field response map: material, reaction, structure, strain, energy, transport, field, and persistence rows.';
</script>

<style scoped>
.chemistry-context-card { @apply min-h-16 w-full min-w-0 items-center justify-start gap-2.5; }
.chemistry-context-card.active { @apply border-primary-500/70 bg-dark-800; }
.context-ecology-map { @apply grid h-14 w-14 shrink-0 grid-cols-8 grid-rows-8 gap-px rounded-md border border-glass-border bg-dark-950 p-1; }
.context-ecology-cell { @apply block min-h-0 min-w-0 rounded-[1px] bg-current not-italic; }
.chemistry-material { @apply text-chemistry-material; }
.chemistry-structure { @apply text-chemistry-structure; }
.chemistry-transport { @apply text-chemistry-transport; }
.chemistry-energy { @apply text-chemistry-energy; }
.chemistry-field { @apply text-chemistry-field; }
.chemistry-reaction { @apply text-chemistry-reaction; }
.chemistry-persistence { @apply text-chemistry-persistence; }
.chemistry-strain { @apply text-chemistry-strain; }
.chemistry-context-copy { @apply min-w-0 flex-1; }
.chemistry-context-meta { @apply mt-1 flex min-w-0 items-center gap-1.5 font-mono text-[7px] text-dark-400; }
.chemistry-context-meta i { @apply shrink-0 rounded-full border border-glass-border px-1 py-0.5 not-italic uppercase text-primary-200; }
.chemistry-context-map-note { @apply truncate uppercase text-dark-500; }
.chemistry-context-meta strong { @apply truncate font-normal text-dark-300; }
</style>
