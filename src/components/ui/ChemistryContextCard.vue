<template>
  <button
    type="button"
    class="chemistry-context-card fc-menu-row"
    :class="{ active }"
    :disabled="disabled"
    :title="title"
    @click="emit('select')"
  >
    <span class="context-response-map" role="img" :aria-label="previewLabel" :style="responseMapStyle">
      <i
        v-for="cell in responseCells"
        :key="cell.key"
        class="context-response-cell"
        :class="`chemistry-${cell.color}`"
        :style="{ opacity: cell.opacity }"
      />
    </span>
    <span class="chemistry-context-copy">
      <b class="fc-menu-row-title">{{ displayName }}</b>
      <small class="chemistry-context-meta">
        <i>{{ status }}</i>
        <strong v-if="responseClass">{{ responseClass.label }}</strong>
      </small>
    </span>
  </button>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue';
import { contextReactionFingerprint, contextResponseClass } from '../../flower/contextChemistry.js';
import {
  chemistryContextName,
  chemistryContextSource,
  chemistryContextSourceFingerprint,
} from './chemistryContext.js';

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
const embeddedContext = computed(() => source.value.find((item: any) => item?.context)?.context);
const measuredFingerprint = shallowRef<any>(null);
let cancelMeasurement = () => {};
let measurementRevision = 0;
const scheduleMeasurement = () => {
  cancelMeasurement();
  const revision = ++measurementRevision;
  measuredFingerprint.value = null;
  if (embeddedContext.value?.fingerprint || !source.value.length) return;
  const snapshot = source.value.map((item: any) => ({
    ...item,
    molecule: item?.molecule ? JSON.parse(JSON.stringify(item.molecule)) : item?.molecule,
  }));
  const run = () => {
    if (revision !== measurementRevision) return;
    measuredFingerprint.value = contextReactionFingerprint(snapshot);
  };
  const requestIdle = (globalThis as any).requestIdleCallback;
  if (typeof requestIdle === 'function') {
    const handle = requestIdle(run, { timeout: 500 });
    cancelMeasurement = () => (globalThis as any).cancelIdleCallback?.(handle);
  } else {
    const handle = globalThis.setTimeout(run, 0);
    cancelMeasurement = () => globalThis.clearTimeout(handle);
  }
};
watch(() => chemistryContextSourceFingerprint(props.context), scheduleMeasurement, { immediate: true });
onBeforeUnmount(() => {
  measurementRevision++;
  cancelMeasurement();
});

const fingerprint = computed(() => embeddedContext.value?.fingerprint || measuredFingerprint.value);
const responseClass = computed(() => embeddedContext.value?.responseClass
  || (fingerprint.value ? contextResponseClass(fingerprint.value) : null));
const responseRows = [
  { color: () => 'reaction', intensity: (value: number) => value },
  { color: (value: number) => value >= 0.5 ? 'structure' : 'strain', intensity: (value: number) => Math.abs(value - 0.5) * 2 },
  { color: () => 'field', intensity: (value: number) => value },
  { color: (value: number) => value >= 0.5 ? 'energy' : 'strain', intensity: (value: number) => Math.abs(value - 0.5) * 2 },
];
const responseCells = computed(() => responseRows.flatMap((row, rowIndex) => (
  (fingerprint.value?.probes || Array.from({ length: 8 }, (_, index) => ({ id: index, preview: [] }))).map((probe: any) => {
    const value = Number(probe.preview[rowIndex]);
    const intensity = Number.isFinite(value) ? row.intensity(value) : 0;
    return {
      key: `${rowIndex}:${probe.id}`,
      color: row.color(Number.isFinite(value) ? value : 0),
      opacity: (0.08 + Math.max(0, Math.min(1, intensity)) * 0.92).toFixed(3),
    };
  })
)));
const responseMapStyle = computed(() => ({
  gridTemplateColumns: `repeat(${Math.max(1, fingerprint.value?.probes?.length || 8)}, minmax(0, 1fr))`,
}));
const previewLabel = computed(() => responseClass.value
  ? `${responseClass.value.label} chemistry. Rows show activity, joining versus cleavage, charge exchange, and energy response across fixed probes.`
  : 'Chemistry response measurement pending.');
</script>

<style scoped>
.chemistry-context-card { @apply min-h-14 w-full min-w-0 items-center justify-start gap-2.5; }
.chemistry-context-card.active { @apply border-primary-500/70 bg-dark-800; }
.context-response-map { @apply grid h-10 w-16 shrink-0 grid-rows-4 gap-px rounded-md border border-glass-border bg-dark-950 p-1; }
.context-response-cell { @apply block min-h-0 min-w-0 rounded-[1px] bg-current not-italic; }
.chemistry-structure { @apply text-chemistry-structure; }
.chemistry-energy { @apply text-chemistry-energy; }
.chemistry-field { @apply text-chemistry-field; }
.chemistry-reaction { @apply text-chemistry-reaction; }
.chemistry-strain { @apply text-chemistry-strain; }
.chemistry-context-copy { @apply min-w-0 flex-1; }
.chemistry-context-meta { @apply mt-1 flex min-w-0 items-center gap-1.5 font-mono text-[7px] text-dark-400; }
.chemistry-context-meta i { @apply shrink-0 rounded-full border border-glass-border px-1 py-0.5 not-italic uppercase text-primary-200; }
.chemistry-context-meta strong { @apply truncate font-normal text-dark-300; }
</style>
