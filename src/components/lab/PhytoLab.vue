<template>
  <div class="phyto-lab">
    <AppHeader icon="L" />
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
          @breed="handleBreed" 
          @mutate="handleMutate" 
          @mint="handleMint" 
          @random="handleRandom"
          @view-genotype="showGenotypeViewer = true"
        />
      </div>
    </div>
    
    <!-- Genotype Viewer Modal -->
    <div v-if="showGenotypeViewer" class="modal-overlay" @click.self="showGenotypeViewer = false">
      <div class="modal-content">
        <div class="modal-header">
          <h2 class="text-xl font-bold">Genotype Structure</h2>
          <button @click="showGenotypeViewer = false" class="close-btn">✕</button>
        </div>
        <GenotypeViewer v-if="displayedFlower" :genotype="displayedFlower.genotype" />
      </div>
    </div>
    
    <!-- Cell Viewer Modal -->
    <div v-if="selectedCell" class="modal-overlay" @click.self="selectedCell = null">
      <div class="modal-content">
        <div class="modal-header">
          <h2 class="text-xl font-bold capitalize tracking-widest text-primary-500">CELL: {{ selectedCell.id }}</h2>
          <button @click="selectedCell = null" class="close-btn">✕</button>
        </div>
        <CellViewer v-if="selectedCell" :cell="selectedCell" :flower="displayedFlower" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch } from 'vue';
import { v4 as uuidv4 } from "uuid";
import { useFlowerStore } from '../../store/flowerStore.js';
import AppHeader from '../layout/AppHeader.vue';
import PlantEvolution from './PlantEvolution.vue';
import PhylogeneticTree from './PhylogeneticTree.vue';
import ActionButtons from './ActionButtons.vue';
import GenotypeViewer from './GenotypeViewer.vue';
import CellViewer from './CellViewer.vue';
import { useTonConnectUI } from '@townsquarelabs/ui-vue';
import { Flower } from '../../flower/flower.js';
import { Genotype } from '../../flower/genotype.js';

const flowerStore = useFlowerStore();
const [tonConnectUI] = useTonConnectUI();
const lineage = ref([]);
const displayedFlower = ref(null);
const showGenotypeViewer = ref(false);
const selectedCell = ref(null);

const parentFlower = computed(() => {
  if (lineage.value.length > 0) {
    const lastGen = lineage.value[lineage.value.length - 1];
    return lastGen.flowers[lastGen.activeIndex];
  }
  return null;
});

watch(parentFlower, (newParent) => {
  if (newParent) {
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

const handleBreed = () => {
  if (!displayedFlower.value) return;

  const parentGeneration = lineage.value[lineage.value.length - 1];
  const newFlower = displayedFlower.value;

  const nextGenerationIndex = lineage.value.findIndex(gen => gen.generationNum === parentGeneration.generationNum + 1);
  if (nextGenerationIndex > -1 && lineage.value.length > nextGenerationIndex) {
    lineage.value[nextGenerationIndex].flowers.push(newFlower);
  } else {
    lineage.value = lineage.value.slice(0, parentGeneration.generationNum + 1);
    const newGeneration = { id: uuidv4(), generationNum: parentGeneration.generationNum + 1, flowers: [newFlower], activeIndex: 0 };
    lineage.value.push(newGeneration);
  }
  flowerStore.setActiveGenotype(newFlower.genotype);
};

const handleMutate = () => {
  if (!parentFlower.value) return;
  const mutatedGeno = parentFlower.value.genotype.mutate(Math.random(), Math.random());
  const newFlower = flowerStore.createFlower(mutatedGeno);
  displayedFlower.value = newFlower;
};

const handleMint = async () => {
  if (!displayedFlower.value) return;
  flowerStore.setActiveGenotype(displayedFlower.value.genotype);
  try {
    await flowerStore.deployActiveDna(tonConnectUI);
    alert('Flower DNA minted successfully!');
  } catch (error) {
    console.error('Minting failed:', error);
    alert('Minting failed. See console for details.');
  }
};

const handleRandom = () => {
  const newFlower = createNewFlower(null);
  const newGeneration = { id: uuidv4(), generationNum: 0, flowers: [newFlower], activeIndex: 0 };
  lineage.value = [newGeneration];
  flowerStore.setActiveGenotype(newFlower.genotype);
  displayedFlower.value = newFlower;
};

const restoreAncestor = (genIndex) => {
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