<template>
  <div class="phyto-lab">
    <AppHeader icon="🔬" />
    <div class="lab-content flex-1 flex flex-col min-h-0 relative">
      <!-- Phylogenetic Tree -->
      <PhylogeneticTree :lineage="lineage" @restore="restoreAncestor" />

      <!-- Plant Evolution Display: Takes all remaining space -->
      <div class="flex-1 relative min-h-0">
        <PlantEvolution :flower="displayedFlower" />
      </div>

      <!-- Action Buttons: Anchored at bottom -->
      <div class="action-bar-container bg-glass-bg border-t border-glass-border backdrop-blur-glass p-2 z-[60]">
        <ActionButtons @breed="handleBreed" @mutate="handleMutate" @mint="handleMint" @random="handleRandom" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue';
import { v4 as uuidv4 } from "uuid";
import { useFlowerStore } from '../../store/flowerStore.js';
import AppHeader from '../layout/AppHeader.vue';
import PlantEvolution from './PlantEvolution.vue';
import PhylogeneticTree from './PhylogeneticTree.vue';
import ActionButtons from './ActionButtons.vue';
import { useTonConnectUI } from '@townsquarelabs/ui-vue';
import { Flower } from '../../flower/flower.js';
import { Genotype } from '../../flower/genotype.js';

const flowerStore = useFlowerStore();
const [tonConnectUI] = useTonConnectUI();
const lineage = ref([]);
const displayedFlower = ref(null);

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

</script>

<style scoped>
.phyto-lab {
  @apply h-full flex flex-col overflow-hidden bg-void;
}
</style>