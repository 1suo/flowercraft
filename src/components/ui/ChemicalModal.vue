<template>
  <Transition name="fade">
    <div v-if="uiStore.isModalOpen && uiStore.selectedChemical" class="fixed inset-0 z-[200] flex-center p-6 pointer-events-auto">
      <div class="absolute inset-0 bg-void/90 backdrop-blur-md" @click="uiStore.closeModal"></div>
      
      <div class="relative w-full max-w-sm panel-glass rounded-[2.5rem] flex flex-col overflow-hidden animate-in zoom-in duration-300 border-primary-500/20">
        
        <!-- Header -->
        <div class="p-6 border-b border-white/5 flex justify-between items-center bg-white/2">
          <div class="flex flex-col gap-1">
            <span class="text-label text-primary-500">Molecular insight</span>
            <h3 class="text-2xl font-normal text-white er leading-none">
              {{ uiStore.selectedChemical.generateRationalNotation(0) }}
            </h3>
          </div>
          <button @click="uiStore.closeModal" class="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex-center text-dark-400 hover:text-white transition-all hover:rotate-90">
            <X :size="20" />
          </button>
        </div>
        
        <!-- 3D Viewer -->
        <div class="aspect-square w-full relative bg-black/40 shadow-inner overflow-hidden">
          <MoleculePreview :chemical="uiStore.selectedChemical" />
          
          <!-- Stability Badge Overlay -->
          <div class="absolute bottom-4 left-4">
            <Badge variant="glass" size="md" class="!bg-black/60 border-purple-500/30 text-purple-400">
              {{ (formalSummary.persistence * 100).toFixed(0) }}% Persistent
            </Badge>
          </div>
        </div>

        <!-- Props Grid -->
        <div class="p-6 bg-black/40 grid grid-cols-2 gap-4 border-t border-white/5">
          <div v-for="(val, label) in stats" :key="label" class="flex flex-col p-3 rounded-2xl bg-white/2 border border-white/5">
            <span class="text-label mb-1.5 leading-none text-dark-500">{{ label }}</span>
            <span class="text-sm font-normal text-white leading-none ">{{ val }}</span>
          </div>
        </div>

        <!-- Action Area -->
        <div class="p-6 bg-black/60 border-t border-white/5">
           <button @click="uiStore.closeModal" class="btn-dna bg-white/5 border border-white/10 text-dark-300 hover:text-white w-full py-4 ">Acknowledge Record</button>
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
    'Motif': s.label,
    'Reactivity': s.reactivity.toFixed(2),
    'Rigidity': s.rigidity.toFixed(2),
    'Mobility': s.mobility.toFixed(2),
    'Field': s.field.toFixed(2),
    'Sites': s.reactiveSites.toFixed(2),
    'Motifs': `${s.motifs.length}/${s.motifEntropy.toFixed(2)}`,
    'Legacy': s.legacy.archetype,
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
      legacy: { archetype: 'Unknown' },
    };
  }
  return uiStore.selectedChemical.getFormalSummary();
});
</script>

<style scoped>
.fade-enter-active, .fade-leave-active { transition: opacity 0.3s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

@keyframes zoom-in {
  from { transform: scale(0.95); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
.animate-in { animation: zoom-in 0.3s cubic-bezier(0.34, 1.56, 0.64, 1); }
</style>
