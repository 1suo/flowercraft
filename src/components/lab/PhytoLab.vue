<template>
  <div class="phyto-lab">
    <AppHeader icon="L" title="Lab" subtitle="Grow, mutate, and inspect the active flower" />
    <div class="lab-content flex-1 flex flex-col min-h-0 relative">
      <!-- Plant Evolution Display: Takes all remaining space -->
      <div class="flex-1 relative min-h-0">
        <PlantEvolution
          ref="plantEvolutionRef"
          :flower="parentFlower"
          :draft-flower="draftFlower"
          :auto-grow-to-age="displayedAutoGrowAge"
          :mutation-mode="hasDraft"
          :mutation-params="draftMutationParams"
          :genome-length="genomeLength"
          :show-comparison="isComparingDraft"
          :panel-open="isPanelOpen"
          @close-panel="isPanelOpen = false"
          @toggle-panel="isPanelOpen = !isPanelOpen"
          @regrow-flower="handleRegrowCurrent"
          @renderer-tap="handleGrow(1)"
        />
        <PhylogeneticTree
          v-if="!hasDraft"
          class="lineage-under-panel"
          :lineage="lineage"
          :minting="minting"
          @restore="restoreAncestor"
          @random="handleRandomConfirmed"
          @mint="handleMint"
          @view-genotype="showGenotypeViewer = true"
        />
        <ActionButtons 
          :has-draft="hasDraft"
          @mutate="handleMutate" 
          @grow="handleGrow"
          @regrow="handleRegrowCurrent"
          @keep="handleKeepDraft"
          @discard="handleDiscardDraft"
          @compare-start="handleCompareStart"
          @compare-end="handleCompareEnd"
        />
      </div>
    </div>
    
    <!-- Genotype Viewer Modal -->
    <div v-if="showGenotypeViewer" class="modal-overlay" @click.self="showGenotypeViewer = false">
      <div class="modal-content">
        <div class="modal-header">
          <h2 class="text-xl font-normal">Genotype Structure</h2>
          <button @click="showGenotypeViewer = false" class="close-btn" aria-label="Close genotype viewer"><X :size="18" /></button>
        </div>
        <GenotypeViewer v-if="displayedFlower" :genotype="displayedFlower.genotype" />
      </div>
    </div>
    
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch } from 'vue';
import { v4 as uuidv4 } from "uuid";
import { useFlowerStore } from '../../store/flowerStore.js';
import { useUiStore } from '../../store/uiStore';
import { X } from 'lucide-vue-next';
import AppHeader from '../layout/AppHeader.vue';
import PlantEvolution from './PlantEvolution.vue';
import PhylogeneticTree from './PhylogeneticTree.vue';
import ActionButtons from './ActionButtons.vue';
import GenotypeViewer from './GenotypeViewer.vue';
import { useTonConnectUI } from '@townsquarelabs/ui-vue';

const flowerStore = useFlowerStore();
const uiStore = useUiStore();
const [tonConnectUI] = useTonConnectUI();
const lineage = ref([]);
const displayedFlower = ref(null);
const draftFlower = ref(null);
const isComparingDraft = ref(false);
const showGenotypeViewer = ref(false);
const minting = ref(false);
const plantEvolutionRef = ref(null);
const isPanelOpen = ref(false);

const hasDraft = computed(() => !!draftFlower.value);
const displayedAutoGrowAge = computed(() => flowerStore.mutationAutoGrowAge);
const draftMutationParams = computed(() => draftFlower.value?.mutationParams || null);

const parentFlower = computed(() => {
  if (lineage.value.length > 0) {
    const lastGen = lineage.value[lineage.value.length - 1];
    return lastGen.flowers[lastGen.activeIndex];
  }
  return null;
});

const genomeLength = computed(() => {
  const genotype = parentFlower.value?.genotype || displayedFlower.value?.genotype;
  return genotype?.getLinearLength?.() || 0;
});

watch(parentFlower, (newParent) => {
  if (newParent && !draftFlower.value) {
    displayedFlower.value = newParent;
  }
});

const createNewFlower = (parentGeno) => {
  const newGeno = parentGeno ? parentGeno.mutate(0, 0) : flowerStore.generateGenotype();
  if (!parentGeno) {
    flowerStore.setMutationRangeStart(0);
    flowerStore.setMutationRangeEnd(newGeno.getLinearLength());
  }
  const newFlower = flowerStore.createFlower(newGeno);
  newFlower.genotype = newGeno;
  newFlower.previewAutoGrowAge = flowerStore.mutationAutoGrowAge;
  return newFlower;
};

const createRegrownFlower = (sourceFlower) => {
  if (!sourceFlower?.genotype) return null;
  const genotype = sourceFlower.genotype.mutate?.(0, 0) || sourceFlower.genotype;
  const newFlower = flowerStore.createFlower(genotype);
  newFlower.genotype = genotype;
  newFlower.previewAutoGrowAge = sourceFlower.previewAutoGrowAge ?? flowerStore.mutationAutoGrowAge;
  if (sourceFlower.mutationParams) {
    newFlower.mutationParams = { ...sourceFlower.mutationParams };
  }
  return newFlower;
};

const summarizeMutation = (parentGeno, childGeno) => {
  let changedGenes = 0;
  let changedBases = 0;
  let totalBases = 0;

  parentGeno.genes.forEach((parentGene, index) => {
    const childSequence = childGeno.genes[index]?.sequence || '';
    const parentSequence = parentGene.sequence || '';
    let geneChanged = false;
    const maxLength = Math.max(parentSequence.length, childSequence.length);
    totalBases += maxLength;

    for (let i = 0; i < maxLength; i++) {
      if (parentSequence[i] !== childSequence[i]) {
        changedBases += 1;
        geneChanged = true;
      }
    }

    if (geneChanged) changedGenes += 1;
  });

  return {
    changedGenes,
    totalGenes: parentGeno.genes.length,
    changedBases,
    totalBases,
  };
};

onMounted(async () => {
  await flowerStore.loadCurrentChampionDefault();
  if (lineage.value.length === 0 && !flowerStore.activeGenotype) {
    const firstGeneration = { id: uuidv4(), generationNum: 0, flowers: [createNewFlower(null)], activeIndex: 0 };
    lineage.value.push(firstGeneration);
    flowerStore.setActiveGenotype(firstGeneration.flowers[0].genotype);
  } else if (flowerStore.activeGenotype) {
    const newFlower = flowerStore.createFlower(flowerStore.activeGenotype);
    const newGeneration = { id: uuidv4(), generationNum: 0, flowers: [newFlower], activeIndex: 0 };
    lineage.value = [newGeneration];
  }
  displayedFlower.value = parentFlower.value;
});

onUnmounted(() => {
  // Cleanup if needed
});

const handleKeepDraft = () => {
  if (!draftFlower.value) return;

  isComparingDraft.value = false;
  const parentGeneration = lineage.value[lineage.value.length - 1];
  const newFlower = draftFlower.value;

  const nextGenerationIndex = lineage.value.findIndex(gen => gen.generationNum === parentGeneration.generationNum + 1);
  if (nextGenerationIndex > -1 && lineage.value.length > nextGenerationIndex) {
    lineage.value[nextGenerationIndex].flowers.push(newFlower);
    lineage.value[nextGenerationIndex].activeIndex = lineage.value[nextGenerationIndex].flowers.length - 1;
  } else {
    lineage.value = lineage.value.slice(0, parentGeneration.generationNum + 1);
    const newGeneration = { id: uuidv4(), generationNum: parentGeneration.generationNum + 1, flowers: [newFlower], activeIndex: 0 };
    lineage.value.push(newGeneration);
  }
  draftFlower.value = null;
  displayedFlower.value = newFlower;
  flowerStore.setActiveGenotype(newFlower.genotype);
  uiStore.addToast({ type: 'success', title: 'Mutation kept', message: `Generation ${parentGeneration.generationNum + 1} is now active.` });
};

const handleMutate = () => {
  if (!parentFlower.value) return;
  const parentGeneration = lineage.value[lineage.value.length - 1];
  const mutationSettings = flowerStore.getMutationSettings(parentFlower.value.genotype.getLinearLength());
  const { geneRate, opcodeRate, rangeStart, rangeEnd } = mutationSettings;
  const mutatedGeno = parentFlower.value.genotype.mutate(geneRate, opcodeRate, {
    rangeStart,
    rangeEnd,
  });
  const newFlower = flowerStore.createFlower(mutatedGeno);
  const mutationSummary = summarizeMutation(parentFlower.value.genotype, mutatedGeno);
  newFlower.mutationParams = {
    previewAge: flowerStore.mutationAutoGrowAge,
    parentGeneration: parentGeneration.generationNum,
    childGeneration: parentGeneration.generationNum + 1,
    dna: mutatedGeno.toHexString().slice(0, 12),
    ...mutationSettings,
    ...mutationSummary,
  };
  isComparingDraft.value = false;
  draftFlower.value = newFlower;
  displayedFlower.value = newFlower;
  uiStore.addToast({ type: 'info', title: 'Draft mutation', message: `Previewing an unsaved mutation at age ${flowerStore.mutationAutoGrowAge}.` });
};

const handleGrow = (steps = 10) => {
  plantEvolutionRef.value?.growActive?.(steps === 1 ? 1 : 10);
};

const handleRegrowCurrent = (feedback: { title?: string; message?: string } = {}) => {
  const sourceFlower = draftFlower.value || parentFlower.value;
  const newFlower = createRegrownFlower(sourceFlower);
  if (!newFlower) {
    uiStore.addToast({ type: 'warning', title: 'Regrow skipped', message: 'No active flower genotype is available.' });
    return;
  }

  isComparingDraft.value = false;
  if (draftFlower.value) {
    draftFlower.value = newFlower;
    displayedFlower.value = newFlower;
  } else {
    const generationIndex = lineage.value.length - 1;
    const currentGeneration = lineage.value[generationIndex];
    if (!currentGeneration) return;

    const flowers = currentGeneration.flowers.slice();
    flowers[currentGeneration.activeIndex] = newFlower;
    lineage.value.splice(generationIndex, 1, { ...currentGeneration, flowers });
    displayedFlower.value = newFlower;
    flowerStore.setActiveGenotype(newFlower.genotype);
  }

  uiStore.addToast({
    type: 'info',
    title: feedback?.title || 'Flower regrown',
    message: feedback?.message || 'Current genotype restarted under the active chemistry.',
  });
};

const handleDiscardDraft = () => {
  isComparingDraft.value = false;
  draftFlower.value = null;
  displayedFlower.value = parentFlower.value;
  if (parentFlower.value) {
    flowerStore.setActiveGenotype(parentFlower.value.genotype);
  }
  uiStore.addToast({ type: 'info', title: 'Draft discarded', message: 'Returned to the committed flower.' });
};

const handleCompareStart = () => {
  if (draftFlower.value) isComparingDraft.value = true;
};

const handleCompareEnd = () => {
  isComparingDraft.value = false;
};

const handleMint = async () => {
  if (!displayedFlower.value || minting.value) return;
  minting.value = true;
  flowerStore.setActiveGenotype(displayedFlower.value.genotype);
  try {
    await flowerStore.deployActiveDna(tonConnectUI);
    uiStore.addToast({ type: 'success', title: 'DNA minted', message: 'Flower DNA was sent to TON.' });
  } catch (error) {
    console.error('Minting failed:', error);
    const message = error instanceof Error ? error.message : 'Wallet or contract call failed.';
    uiStore.addToast({ type: 'error', title: 'Minting failed', message });
  } finally {
    minting.value = false;
  }
};

const handleRandomConfirmed = () => {
  const newFlower = createNewFlower(null);
  const newGeneration = { id: uuidv4(), generationNum: 0, flowers: [newFlower], activeIndex: 0 };
  isComparingDraft.value = false;
  draftFlower.value = null;
  lineage.value = [newGeneration];
  flowerStore.setActiveGenotype(newFlower.genotype);
  displayedFlower.value = newFlower;
  uiStore.addToast({ type: 'info', title: 'Lineage reset', message: 'New random flower active.' });
};

const restoreAncestor = (genIndex) => {
  isComparingDraft.value = false;
  draftFlower.value = null;
  lineage.value = lineage.value.slice(0, genIndex + 1);
  const lastGen = lineage.value[lineage.value.length - 1];
  flowerStore.setActiveGenotype(lastGen.flowers[lastGen.activeIndex].genotype);
  displayedFlower.value = parentFlower.value;
};

</script>

<style scoped>
.phyto-lab {
  @apply h-full flex flex-col overflow-hidden bg-void;
}

.lineage-under-panel {
  @apply absolute pointer-events-auto z-[55];
  top: calc(4.5rem + env(safe-area-inset-top));
  left: calc(1rem + env(safe-area-inset-left));
  right: calc(1rem + env(safe-area-inset-right));
}

.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  backdrop-filter: blur(12px);
  padding: 1rem;
}

.modal-content {
  background: rgba(10, 10, 10, 0.8);
  border-radius: 20px;
  width: 100%;
  max-width: 600px;
  max-height: 85vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(20px);
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1.25rem 1.5rem;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  background: rgba(255, 255, 255, 0.02);
}

.close-btn {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: #888;
  font-size: 1.2rem;
  cursor: pointer;
  padding: 0;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.close-btn:hover {
  background: rgba(255, 0, 0, 0.2);
  border-color: rgba(255, 0, 0, 0.3);
  color: #fff;
  transform: rotate(90deg);
}

@media (max-width: 420px) {
  .lineage-under-panel {
    top: calc(4.25rem + env(safe-area-inset-top));
  }

}
</style>
