<template>
  <Transition name="fade">
    <div v-if="uiStore.isModalOpen && uiStore.selectedChemical" class="fc-dialog-backdrop pointer-events-auto" @click.self="uiStore.closeModal">
      <div class="chemical-dialog fc-dialog animate-in" role="dialog" aria-modal="true" aria-label="Molecule details">
        <header class="dialog-header">
          <div class="min-w-0">
            <span class="text-label text-primary-300">Molecule</span>
            <h3 class="truncate font-mono text-xl text-white">
              {{ uiStore.selectedChemical.generateRationalNotation(0) }}
            </h3>
          </div>
          <button type="button" class="fc-icon-button" aria-label="Close molecule details" @click="uiStore.closeModal">
            <X :size="20" />
          </button>
        </header>

        <div class="molecule-viewer">
          <MoleculePreview :chemical="uiStore.selectedChemical" />
          <div class="absolute bottom-3 left-3">
            <Badge variant="glass" size="md">
              {{ (formalSummary.persistence * 100).toFixed(0) }}% persistence
            </Badge>
          </div>
        </div>

        <div class="stats-grid custom-scrollbar">
          <div v-for="(val, label) in stats" :key="label" class="stat-cell">
            <span class="text-label">{{ label }}</span>
            <span class="font-mono text-sm text-white">{{ val }}</span>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup>
import { computed } from 'vue';
import { X } from 'lucide-vue-next';
import { useUiStore } from '../../store/uiStore';
import MoleculePreview from '../lab/MoleculePreview.vue';
import Badge from './Badge.vue';

const uiStore = useUiStore();

const stats = computed(() => {
  if (!uiStore.selectedChemical) return {};
  const s = formalSummary.value;
  return {
    ...(s.label ? { 'Motif': s.label } : {}),
    'Reactivity': s.reactivity.toFixed(2),
    'Rigidity': s.rigidity.toFixed(2),
    'Mobility': s.mobility.toFixed(2),
    'Field': s.field.toFixed(2),
    'Sites': s.reactiveSites.toFixed(2),
    'Motif entropy': s.motifEntropy.toFixed(2),
  };
});

const formalSummary = computed(() => {
  if (!uiStore.selectedChemical?.getFormalSummary) {
    return {
      label: 'NA',
      persistence: 0,
      reactivity: 0,
      rigidity: 0,
      mobility: 0,
      field: 0,
      reactiveSites: 0,
      motifs: [],
      motifEntropy: 0,
      legacy: {},
    };
  }
  return uiStore.selectedChemical.getFormalSummary();
});
</script>

<style scoped>
.chemical-dialog { @apply sm:max-w-sm; }
.dialog-header { @apply flex min-h-16 items-center justify-between gap-3 border-b border-glass-border px-4 py-3; }
.molecule-viewer { @apply relative aspect-[4/3] w-full shrink-0 overflow-hidden bg-black/35 shadow-inner; }
.stats-grid { @apply grid min-h-0 flex-1 grid-cols-2 gap-px overflow-y-auto bg-membrane; }
.stat-cell { @apply flex min-h-16 flex-col justify-center gap-1 bg-dark-900 px-4 py-3; }
.fade-enter-active, .fade-leave-active { transition: opacity 0.3s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

@keyframes zoom-in {
  from { transform: scale(0.95); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
.animate-in { animation: zoom-in 0.2s ease-out; }
</style>
