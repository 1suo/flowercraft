<template>
  <div class="flex flex-col h-full" ref="lineageContainer">
    <!-- Scrollable Lineage Area -->
    <div class="flex-grow w-full overflow-y-auto p-4 space-y-4">
      <div v-for="(flower, index) in lineage" :key="flower.generation" class="flex flex-col items-center">
        <!-- Render the lightweight ancestor card -->
        <div v-if="index < lineage.length - 1" class="card w-full bg-base-100/5 border border-green-700/50 shadow-md p-3">
          <div class="flex justify-between items-center">
            <span class="font-bold">Generation {{ flower.generation }}</span>
            <span class="text-xs">CELLS: {{ flower.cells.length }}</span>
          </div>
        </div>

        <!-- Render the full active flower card -->
        <div v-else class="card w-full bg-base-100/5 border border-green-700/50 shadow-xl p-4">
          <div class="flex justify-between items-center mb-2">
            <span class="text-lg font-bold">Generation {{ flower.generation }}</span>
          </div>
          <figure class="w-full h-48 rounded-lg overflow-hidden">
            <FlowerRenderer
              :flower="flower"
              :bg="'#000000'"
              :transparent="true"
            />
          </figure>
          <div class="card-body p-2">
            <div class="flex justify-between text-sm mb-4">
              <span>CELLS: {{ flower.cells.length }}</span>
              <span>TISSUE SIZE: 0</span>
            </div>
            <div class="card-actions justify-around">
              <button class="btn btn-outline btn-accent btn-sm" @click="handleMint">MINT</button>
              <button class="btn btn-outline btn-accent btn-sm" @click="mutateActiveFlower">MUTATE</button>
            </div>
          </div>
        </div>

        <!-- Connecting Line -->
        <div v-if="index < lineage.length - 1" class="w-px h-4 bg-green-700/50 my-2"></div>
      </div>
    </div>

    <!-- Breed Button -->
    <div class="p-4 flex-shrink-0">
      <button class="btn btn-primary bg-green-400 text-black rounded-full w-full" @click="handleBreed">
        BREED!
      </button>
    </div>
  </div>
</template>

<script setup>
import FlowerRenderer from "./FlowerRenderer.vue";
import { ref, onMounted, nextTick } from "vue";
import { useFlowerStore } from "../store/flowerStore.js";
import { useTonConnectUI } from "@townsquarelabs/ui-vue";

const flowerStore = useFlowerStore();
const { deployActiveDna } = flowerStore;
const [tonConnectUI] = useTonConnectUI();

const lineageContainer = ref(null);
const lineage = ref([]);

const createNewGeneration = (parentGeno) => {
  const newGeno = parentGeno ? parentGeno.mutate(0, 0) : flowerStore.generateGenotype();
  flowerStore.setActiveGenotype(newGeno);
  
  const newFlower = flowerStore.createFlower(newGeno);
  // Manually add generation and genotype to the flower object for the lineage history
  newFlower.generation = parentGeno ? lineage.value[lineage.value.length - 1].generation + 1 : 0;
  newFlower.genotype = newGeno;

  return newFlower;
};

const mutateActiveFlower = () => {
  if (lineage.value.length === 0) return;
  const currentFlower = lineage.value[lineage.value.length - 1];
  const mutatedGeno = currentFlower.genotype.mutate(Math.random(), Math.random());
  
  const mutatedFlower = flowerStore.createFlower(mutatedGeno);
  mutatedFlower.generation = currentFlower.generation;
  mutatedFlower.genotype = mutatedGeno;

  // Replace the last element
  lineage.value.splice(lineage.value.length - 1, 1, mutatedFlower);
  flowerStore.setActiveGenotype(mutatedGeno);
};

const handleMint = async () => {
  try {
    await deployActiveDna(tonConnectUI);
    alert("Flower DNA minted successfully!");
  } catch (error) {
    console.error("Minting failed:", error);
    alert("Minting failed. See console for details.");
  }
};

const handleBreed = async () => {
  const parentFlower = lineage.value[lineage.value.length - 1];
  const newFlower = createNewGeneration(parentFlower.genotype);
  lineage.value.push(newFlower);

  // Wait for DOM to update, then scroll to bottom
  await nextTick();
  if (lineageContainer.value) {
    const scrollableDiv = lineageContainer.value.querySelector('.overflow-y-auto');
    if (scrollableDiv) {
      scrollableDiv.scrollTo({
        top: scrollableDiv.scrollHeight,
        behavior: 'smooth'
      });
    }
  }
};

onMounted(() => {
  // Initialize the lineage with the first flower
  if (lineage.value.length === 0) {
    const firstFlower = createNewGeneration(null);
    lineage.value.push(firstFlower);
  }
});
</script>

<style scoped>
/* Add some padding to the scrollbar if needed */
.overflow-y-auto::-webkit-scrollbar {
  width: 4px;
}
.overflow-y-auto::-webkit-scrollbar-thumb {
  background-color: #22c55e; /* green-500 */
  border-radius: 20px;
}
</style>

