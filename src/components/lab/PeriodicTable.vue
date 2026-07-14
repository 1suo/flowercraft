<template>
  <div class="periodic-table-wrapper w-full bg-black/60 rounded-3xl border border-white/10 p-1 shadow-2xl overflow-auto custom-scrollbar h-full" :class="{ compact }">
    <div v-if="compact" class="compact-matrix" :style="compactGridStyle">
      <span class="matrix-corner" aria-hidden="true" />
      <span v-for="radius in compactRadii" :key="`radius:${radius}`" class="matrix-heading">R{{ radius.toFixed(1) }}</span>
      <template v-for="row in compactRows" :key="`valence:${row.valence}`">
        <span class="matrix-heading matrix-row-heading">V{{ row.valence }}</span>
        <div v-for="cell in row.cells" :key="`v:${row.valence}:r:${cell.radius}`" class="matrix-cell">
          <button
            v-for="element in cell.elements"
            :key="element.type"
            @click="$emit('select-element', element)"
            class="compact-element-button"
            :style="{ backgroundColor: element.color, color: element.textColor }"
            :title="`${element.symbol} · V${element.valence} · R${element.radius.toFixed(1)}`"
          >
            {{ element.symbol }}
          </button>
        </div>
      </template>
    </div>
    <div v-else class="grid grid-cols-16 gap-0.5">
      <button
        v-for="element in elements"
        :key="element.type"
        @click="$emit('select-element', element)"
        class="element-button group relative h-10 rounded-md flex flex-col items-center justify-center py-0 px-0.5 transition-all active:scale-95 overflow-hidden shrink-0 border border-white/5 hover:border-white/30"
        :style="{ backgroundColor: element.color, color: element.textColor }"
      >
        <span class="text-[10px] font-normal leading-none select-none">{{ element.symbol }}</span>
        <span class="text-[6px] font-normal opacity-70 leading-none">V{{ element.valence }} · R{{ element.radius.toFixed(1) }}</span>

        <!-- Hover Overlay -->
        <div class="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"></div>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, onMounted } from 'vue';
import { Chemical, ACTIVE_SCHEME } from '../../flower/chemical.js';

defineEmits(['select-element']);
defineProps({ compact: { type: Boolean, default: false } });

const elements = ref([]);
const compactRadii = computed(() => [...new Set(elements.value.map((element) => element.radius))].sort((a, b) => a - b));
const compactRows = computed(() => [...new Set(elements.value.map((element) => element.valence))]
  .sort((a, b) => a - b)
  .map((valence) => ({
    valence,
    cells: compactRadii.value.map((radius) => ({
      radius,
      elements: elements.value.filter((element) => element.valence === valence && element.radius === radius),
    })),
  })));
const compactMaxCellSize = computed(() => compactRows.value.reduce((max, row) => Math.max(max, ...row.cells.map((cell) => cell.elements.length)), 1));
const compactGridStyle = computed(() => ({
  '--compact-radius-count': String(Math.max(1, compactRadii.value.length)),
  '--compact-valence-count': String(Math.max(1, compactRows.value.length)),
  '--compact-cell-rows': String(Math.max(1, Math.ceil(compactMaxCellSize.value / 2))),
}));

function generateElements() {
  const vS = ACTIVE_SCHEME.valence;
  const eS = ACTIVE_SCHEME.en;
  const rS = ACTIVE_SCHEME.radius;
  
  const maxEN = eS.mask / eS.multiplier;
  const maxVal = Math.pow(2, vS.bits) - 1 + vS.offset;
  const maxRad = rS.mask * rS.multiplier + rS.offset;

  const newElements = [];
  for (let i = 0; i <= 255; i++) {
    const type = i & 0xff;
    const valence = Chemical.extractValence(type);
    const en = Chemical.extractEN(type);
    const radius = Chemical.extractRadius(type);
    
    // Core color logic from Chemical.js
    const r = Math.min(1, Math.max(0, en / maxEN));
    const g = Math.min(1, Math.max(0, (valence - vS.offset) / (maxVal - vS.offset)));
    const b = Math.min(1, Math.max(0, (radius - rS.offset) / (maxRad - rS.offset)));
    
    const symbol = Chemical.getAtomSymbol({ type });
    
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b);
    
    newElements.push({
      type, valence, en, radius, symbol,
      color: `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`,
      textColor: luminance > 0.5 ? '#000000' : '#FFFFFF'
    });
  }
  
  // Sort by valence then radius for structure
  newElements.sort((a, b) => {
    if (a.valence !== b.valence) return a.valence - b.valence;
    return a.radius - b.radius;
  });
  
  elements.value = newElements;
}

onMounted(generateElements);
</script>

<style scoped>
.custom-scrollbar::-webkit-scrollbar { width: 4px; }
.custom-scrollbar::-webkit-scrollbar-thumb { @apply bg-white/10 rounded-full; }
.periodic-table-wrapper.compact { @apply min-h-0 max-h-full overflow-hidden rounded-lg p-1 shadow-none; }
.compact-matrix {
  @apply grid h-full min-h-0 gap-0.5 overflow-auto;
  grid-template-columns: 1.9rem repeat(var(--compact-radius-count), minmax(3.25rem, 1fr));
  grid-template-rows: 1.35rem repeat(var(--compact-valence-count), minmax(calc(var(--compact-cell-rows) * 1.35rem + 0.65rem), 1fr));
}
.matrix-corner,
.matrix-heading { @apply flex items-center justify-center rounded bg-white/5 font-mono text-[7px] uppercase text-dark-400; }
.matrix-row-heading { @apply sticky left-0 z-10 bg-black/70 text-dark-300; }
.matrix-cell { @apply grid min-h-0 grid-cols-2 content-start gap-1 overflow-hidden rounded border border-white/5 bg-black/35 p-1; }
.compact-element-button { @apply flex min-h-[1.25rem] min-w-0 items-center justify-center rounded border border-white/5 px-1 font-mono text-[8px] leading-none transition-transform active:scale-95; }
</style>
