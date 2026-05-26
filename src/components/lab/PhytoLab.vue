<template>
  <div class="phyto-lab">
    <AppHeader icon="L" title="Lab" subtitle="Grow, mutate, and inspect the active flower" />
    <div class="lab-content flex-1 flex flex-col min-h-0 relative">
      <!-- Phylogenetic Tree -->
      <PhylogeneticTree :lineage="lineage" @restore="restoreAncestor" />

      <!-- Plant Evolution Display: Takes all remaining space -->
      <div class="flex-1 relative min-h-0">
        <PlantEvolution :flower="displayedFlower" @cell-selected="handleCellSelected" @cell-data="handleCellData" />
      </div>

      <!-- Action Buttons: Anchored at bottom -->
      <div class="action-bar-container bg-glass-bg border-t border-glass-border backdrop-blur-glass p-2 z-[60]">
        <ActionButtons 
          :has-draft="hasDraft"
          :minting="minting"
          @mutate="handleMutate" 
          @keep="handleKeepDraft"
          @discard="handleDiscardDraft"
          @mint="handleMint" 
          @random="showRandomConfirm = true"
          @view-genotype="showGenotypeViewer = true"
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
    
    <!-- Cell Viewer Modal -->
    <div v-if="selectedCell" class="modal-overlay" @click.self="selectedCell = null">
      <div class="modal-content">
        <div class="modal-header">
          <h2 class="text-xl font-normal capitalize  text-primary-500">CELL: {{ selectedCell.id }}</h2>
          <button @click="selectedCell = null" class="close-btn" aria-label="Close cell viewer"><X :size="18" /></button>
        </div>
        <CellViewer v-if="selectedCell" :cell="selectedCell" :flower="displayedFlower" />
      </div>
    </div>

    <div v-if="showRandomConfirm" class="modal-overlay" @click.self="showRandomConfirm = false">
      <div class="confirm-modal">
        <div class="modal-header">
          <h2 class="text-base font-normal text-white">Reset lineage?</h2>
          <button @click="showRandomConfirm = false" class="close-btn" aria-label="Close reset confirmation"><X :size="18" /></button>
        </div>
        <div class="p-5 space-y-4">
          <p class="text-xs leading-relaxed text-dark-300">
            This replaces the current lineage with a new random flower. Existing on-chain DNA is not affected.
          </p>
          <div class="grid grid-cols-2 gap-2">
            <Button variant="outline" size="md" @click="showRandomConfirm = false">Cancel</Button>
            <Button variant="danger" size="md" @click="handleRandomConfirmed">Reset</Button>
          </div>
        </div>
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
import CellViewer from './CellViewer.vue';
import Button from '../ui/Button.vue';
import { useTonConnectUI } from '@townsquarelabs/ui-vue';

const flowerStore = useFlowerStore();
const uiStore = useUiStore();
const [tonConnectUI] = useTonConnectUI();
const lineage = ref([]);
const displayedFlower = ref(null);
const draftFlower = ref(null);
const showGenotypeViewer = ref(false);
const showRandomConfirm = ref(false);
const selectedCell = ref(null);
const minting = ref(false);

const hasDraft = computed(() => !!draftFlower.value);

const parentFlower = computed(() => {
  if (lineage.value.length > 0) {
    const lastGen = lineage.value[lineage.value.length - 1];
    return lastGen.flowers[lastGen.activeIndex];
  }
  return null;
});

watch(parentFlower, (newParent) => {
  if (newParent && !draftFlower.value) {
    displayedFlower.value = newParent;
  }
});

const createNewFlower = (parentGeno) => {
  const newGeno = parentGeno ? parentGeno.mutate(0, 0) : flowerStore.generateGenotype();
  const newFlower = flowerStore.createFlower(newGeno);
  newFlower.genotype = newGeno;
  return newFlower;
};

onMounted(() => {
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
  const mutatedGeno = parentFlower.value.genotype.mutate(Math.random(), Math.random());
  const newFlower = flowerStore.createFlower(mutatedGeno);
  draftFlower.value = newFlower;
  displayedFlower.value = newFlower;
  uiStore.addToast({ type: 'info', title: 'Draft mutation', message: 'Previewing an unsaved mutation. Keep it to extend the lineage.' });
};

const handleDiscardDraft = () => {
  draftFlower.value = null;
  displayedFlower.value = parentFlower.value;
  if (parentFlower.value) {
    flowerStore.setActiveGenotype(parentFlower.value.genotype);
  }
  uiStore.addToast({ type: 'info', title: 'Draft discarded', message: 'Returned to the committed flower.' });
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
  draftFlower.value = null;
  lineage.value = [newGeneration];
  flowerStore.setActiveGenotype(newFlower.genotype);
  displayedFlower.value = newFlower;
  showRandomConfirm.value = false;
  uiStore.addToast({ type: 'warning', title: 'Lineage reset', message: 'A new random flower is active.' });
};

const restoreAncestor = (genIndex) => {
  draftFlower.value = null;
  lineage.value = lineage.value.slice(0, genIndex + 1);
  const lastGen = lineage.value[lineage.value.length - 1];
  flowerStore.setActiveGenotype(lastGen.flowers[lastGen.activeIndex].genotype);
  displayedFlower.value = parentFlower.value;
};

const handleCellSelected = (cell, renderer) => {
  if (renderer?.bioWorker) {
    renderer.bioWorker.postMessage({
      type: 'getCell',
      data: { cellId: cell.id }
    });
  }
};

const handleCellData = (cellData) => {
  selectedCell.value = cellData;
};

</script>

<style scoped>
.phyto-lab {
  @apply h-full flex flex-col overflow-hidden bg-void;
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

.confirm-modal {
  background: rgba(10, 10, 10, 0.9);
  border-radius: 12px;
  width: 100%;
  max-width: 380px;
  overflow: hidden;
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
</style>
