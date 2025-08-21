<template>
  <div class="flex flex-col h-full" ref="lineageContainer">
    <ChemicalRenderer/>
    <!-- Scrollable Lineage Area -->
    <div v-if="false" class="flex-grow w-full overflow-y-auto px-4 pb-0 pt-4 flex flex-col">
      <div class="flex flex-col items-center w-full mt-auto">
        <div v-for="(generation, genIndex) in lineage" :key="generation.id" class="flex flex-col items-center w-full">
          <!-- Render the lightweight ancestor card -->
          <div v-if="genIndex < lineage.length - 1" class="card card-compact w-full bg-base-100/5 border border-green-700/50 shadow-md p-3 ">
            <div class="flex justify-between items-center">
              <span class="font-bold">Generation {{ generation.generationNum }}</span>
              <div class="flex items-center gap-2">
                <span class="text-xs">CELLS: {{ generation.flowers[0].cells.length }}</span>
                <button class="btn btn-xs btn-outline btn-accent" @click="restoreAncestor(genIndex)">Restore</button>
              </div>
            </div>
          </div>

          <!-- Render the full active flower card -->
          <div v-else class="card w-full bg-transparent border border-green-700/50 shadow-xl h-[50vh] relative">
            <!-- Full-size Background Renderer -->
            <figure class="absolute inset-0 z-0 rounded-2xl overflow-hidden">
              <FlowerRenderer
                :flower="generation.flowers[generation.activeIndex]"
                :bg="'#000000'"
                :transparent="true"
                :showControls="true"
              />
            </figure>

            <!-- Sibling Navigation -->
            <div v-if="generation.flowers.length > 1" class="absolute top-1/2 -translate-y-1/2 left-0 right-0 flex justify-between px-2 pointer-events-none">
              <button class="btn btn-circle btn-sm pointer-events-auto" @click="prevSibling(genIndex)">❮</button>
              <button class="btn btn-circle btn-sm pointer-events-auto" @click="nextSibling(genIndex)">❯</button>
            </div>

            <!-- Overlay Content -->
            <div class="relative z-10 flex flex-col justify-between h-full p-4 text-white pointer-events-none">
              <!-- Top Section -->
              <div class="flex justify-between items-start">
                <span class="text-lg font-bold bg-black/40 p-1 px-2 rounded-lg">Generation {{ generation.generationNum }}</span>
                <span v-if="generation.flowers.length > 1" class="text-sm bg-black/40 p-1 px-2 rounded-lg">{{ generation.activeIndex + 1 }} / {{ generation.flowers.length }}</span>
              </div>

              <!-- Bottom Section -->
              <div class="flex flex-col items-center gap-2">
                <div class="flex justify-between text-sm w-full px-2">
                  <span class="bg-black/40 p-1 px-2 rounded-lg">CELLS: {{ generation.flowers[generation.activeIndex].cells.length }}</span>
                  <span class="bg-black/40 p-1 px-2 rounded-lg">TISSUE SIZE: 0</span>
                </div>
                <div class="card-actions justify-around w-full pointer-events-auto">
                  <button class="btn btn-outline btn-accent btn-sm" @click="handleMint">MINT</button>
                  <button class="btn btn-outline btn-accent btn-sm" @click="mutateActiveFlower">MUTATE</button>
                </div>
              </div>
            </div>
          </div>

          <!-- Connecting Line -->
          <div class="w-px h-4 bg-green-700/50 "></div>
        </div>
      </div>
    </div>

    <!-- Breed Button -->
    <div class="px-4 pb-4 pt-0 flex-shrink-0">
      <button class="btn btn-primary bg-green-400 text-black rounded-full w-full" @click="handleBreed">
        BREED!
      </button>
    </div>
  </div>
</template>

<script setup>
import ChemicalRenderer from "./ChemicalRenderer.vue"
import FlowerRenderer from "./FlowerRenderer.vue";
import { ref, onMounted, nextTick } from "vue";
import { useFlowerStore } from "../store/flowerStore.js";
import { useTonConnectUI } from "@townsquarelabs/ui-vue";
import { v4 as uuidv4 } from 'uuid';

const flowerStore = useFlowerStore();
const { deployActiveDna } = flowerStore;
const [tonConnectUI] = useTonConnectUI();

const lineageContainer = ref(null);
const lineage = ref([]); // Array of Generation objects: { id, generationNum, flowers, activeIndex }

const createNewFlower = (parentGeno) => {
  const newGeno = parentGeno ? parentGeno.mutate(0, 0) : flowerStore.generateGenotype();
  const newFlower = flowerStore.createFlower(newGeno);
  newFlower.genotype = newGeno;
  return newFlower;
};

const mutateActiveFlower = () => {
  if (lineage.value.length === 0) return;
  const currentGeneration = lineage.value[lineage.value.length - 1];
  const activeFlower = currentGeneration.flowers[currentGeneration.activeIndex];
  
  const mutatedGeno = activeFlower.genotype.mutate(Math.random(), Math.random());
  const mutatedFlower = flowerStore.createFlower(mutatedGeno);
  mutatedFlower.genotype = mutatedGeno;

  // Replace the current flower with its mutated version
  currentGeneration.flowers.splice(currentGeneration.activeIndex, 1, mutatedFlower);
  flowerStore.setActiveGenotype(mutatedGeno);
};

const handleMint = async () => {
  const activeGenotype = lineage.value[lineage.value.length - 1].flowers[lineage.value[lineage.value.length - 1].activeIndex].genotype;
  flowerStore.setActiveGenotype(activeGenotype);
  try {
    await deployActiveDna(tonConnectUI);
    alert("Flower DNA minted successfully!");
  } catch (error) {
    console.error("Minting failed:", error);
    alert("Minting failed. See console for details.");
  }
};

const handleBreed = async () => {
  const parentGeneration = lineage.value[lineage.value.length - 1];
  const parentFlower = parentGeneration.flowers[parentGeneration.activeIndex];
  const newFlower = createNewFlower(parentFlower.genotype);

  // Check if the next generation already exists from a previous breed of this parent
  const nextGenerationIndex = lineage.value.findIndex(gen => gen.generationNum === parentGeneration.generationNum + 1);

  if (nextGenerationIndex > -1 && lineage.value.length > nextGenerationIndex) {
      // A generation for these children already exists. Add a sibling.
      lineage.value[nextGenerationIndex].flowers.push(newFlower);
  } else {
      // This is the first child of this parent, create a new generation.
      // Any subsequent generations are forks and should be truncated.
      lineage.value = lineage.value.slice(0, parentGeneration.generationNum + 1);
      const newGeneration = {
          id: uuidv4(),
          generationNum: parentGeneration.generationNum + 1,
          flowers: [newFlower],
          activeIndex: 0,
      };
      lineage.value.push(newGeneration);
  }
  
  flowerStore.setActiveGenotype(newFlower.genotype);
  await scrollToBottom();
};

const restoreAncestor = async (genIndex) => {
  lineage.value = lineage.value.slice(0, genIndex + 1);
  const lastGen = lineage.value[lineage.value.length - 1];
  flowerStore.setActiveGenotype(lastGen.flowers[lastGen.activeIndex].genotype);
  await scrollToBottom();
};

const nextSibling = (genIndex) => {
  const generation = lineage.value[genIndex];
  generation.activeIndex = (generation.activeIndex + 1) % generation.flowers.length;
  flowerStore.setActiveGenotype(generation.flowers[generation.activeIndex].genotype);
};

const prevSibling = (genIndex) => {
  const generation = lineage.value[genIndex];
  generation.activeIndex = (generation.activeIndex - 1 + generation.flowers.length) % generation.flowers.length;
  flowerStore.setActiveGenotype(generation.flowers[generation.activeIndex].genotype);
};

const scrollToBottom = async () => {
  await nextTick();
  if (lineageContainer.value) {
    const scrollableDiv = lineageContainer.value.querySelector('.overflow-y-auto');
    if (scrollableDiv) {
      scrollableDiv.scrollTo({ top: scrollableDiv.scrollHeight, behavior: 'smooth' });
    }
  }
};

onMounted(() => {
  if (lineage.value.length === 0) {
    const firstGeneration = {
      id: uuidv4(),
      generationNum: 0,
      flowers: [createNewFlower(null)],
      activeIndex: 0,
    };
    lineage.value.push(firstGeneration);
    flowerStore.setActiveGenotype(firstGeneration.flowers[0].genotype);
  }
});
</script>

