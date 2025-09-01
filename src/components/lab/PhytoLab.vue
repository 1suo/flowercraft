<template>
  <div class="phyto-lab">
    <AppHeader icon="🔬" />
    <div class="lab-content">
      <!-- Phylogenetic Tree -->
      <PhylogeneticTree :lineage="lineage" @restore="restoreAncestor" />

      <!-- Plant Evolution Display -->
      <div class="flex-grow">
        <PlantEvolution :flower="activeFlower" />
      </div>

      <!-- Action Buttons -->
      <ActionButtons @breed="handleBreed" @mutate="handleMutate" @mint="handleMint" @random="handleRandom" />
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

const activeFlower = computed(() => {
  if (lineage.value.length > 0) {
    const lastGen = lineage.value[lineage.value.length - 1];
    return lastGen.flowers[lastGen.activeIndex];
  }
  return null;
});

watch(() => flowerStore.activeGenotype, (newGenotype) => {
  if (newGenotype) {
    const newFlower = flowerStore.createFlower(newGenotype);
    const newGeneration = { id: uuidv4(), generationNum: 0, flowers: [newFlower], activeIndex: 0 };
    lineage.value = [newGeneration];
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
});

const handleBreed = () => {
  const parentGeneration = lineage.value[lineage.value.length - 1];
  const parentFlower = parentGeneration.flowers[parentGeneration.activeIndex];
  const newFlower = createNewFlower(parentFlower.genotype);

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
  if (!activeFlower.value) return;
  const mutatedGeno = activeFlower.value.genotype.mutate(Math.random(), Math.random());
  const newFlower = flowerStore.createFlower(mutatedGeno);
  
  const lastGen = lineage.value[lineage.value.length - 1];
  lastGen.flowers[lastGen.activeIndex] = newFlower;
  flowerStore.setActiveGenotype(mutatedGeno);
};

const handleMint = async () => {
  if (!activeFlower.value) return;
  flowerStore.setActiveGenotype(activeFlower.value.genotype);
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
};

const restoreAncestor = (genIndex) => {
  lineage.value = lineage.value.slice(0, genIndex + 1);
  const lastGen = lineage.value[lineage.value.length - 1];
  flowerStore.setActiveGenotype(lastGen.flowers[lastGen.activeIndex].genotype);
};

</script>

<style scoped>
.phyto-lab {
  @apply h-full flex flex-col overflow-hidden bg-void;
}

.lab-content {
  @apply flex-1 flex flex-col p-2 space-y-2 overflow-y-auto pb-20;
}
</style>
