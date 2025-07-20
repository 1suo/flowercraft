<template>
  <div class="flex flex-col h-full items-center justify-between p-4">
    <!-- Parent Flower (Top, half-hidden) -->
    <div class="w-full h-1/4">
      <transition name="slide-fade">
        <div v-if="parentFlower" class="w-full h-full relative">
          <div class="absolute bottom-0 w-full h-full">
            <FlowerRenderer
              :flower="parentFlower"
              :bg="'#000000'"
              :transparent="true"
            />
          </div>
        </div>
      </transition>
    </div>

    <!-- Connecting Line -->
    <div class="w-px h-8 bg-green-700/50"></div>

    <!-- Main Flower Card -->
    <transition :name="transitionName">
      <div :key="generation" class="card w-full bg-base-100/5 border border-green-700/50 shadow-xl p-4">
        <div class="flex justify-between items-center mb-2">
          <span class="text-lg font-bold">Generation {{ generation }}</span>
        </div>
        <figure class="w-full h-48 rounded-lg overflow-hidden">
          <FlowerRenderer
            ref="mainFlowerRenderer"
            :flower="activeFlower"
            :bg="'#000000'"
            :transparent="true"
          />
        </figure>
        <div class="card-body p-2">
          <div class="flex justify-between text-sm mb-4">
            <span>CELLS: {{ activeFlower?.cells.length || 0 }}</span>
            <span>TISSUE SIZE: 0</span>
          </div>
          <div class="card-actions justify-around">
            <button class="btn btn-outline btn-accent btn-sm" @click="handleMint">MINT</button>
            <button class="btn btn-outline btn-accent btn-sm" @click="mutateActiveFlower">MUTATE</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Connecting Line -->
    <div class="w-px h-8 bg-green-700/50"></div>

    <!-- Breed Button -->
    <button class="btn btn-primary bg-green-400 text-black rounded-full w-full" @click="handleBreed">
      BREED!
    </button>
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

const mainFlowerRenderer = ref(null);
const generation = ref(0);
const transitionName = ref('slide-up');

// Initialize flowers
const initialGenotype = flowerStore.activeGenotype || flowerStore.generateGenotype();
flowerStore.setActiveGenotype(initialGenotype);

const activeFlower = ref(flowerStore.createFlower(initialGenotype));
const parentFlower = ref(null); // No parent initially
const reservedGenotype = ref(initialGenotype.mutate(0, 0)); // For mutation

const newFlower = () => {
  generation.value = 0;
  const newGeno = flowerStore.generateGenotype();
  flowerStore.setActiveGenotype(newGeno);
  activeFlower.value = flowerStore.createFlower(newGeno);
  reservedGenotype.value = newGeno.mutate(0,0);
  parentFlower.value = null;
};

const mutateActiveFlower = () => {
  const mutatedGeno = reservedGenotype.value.mutate(Math.random(), Math.random());
  activeFlower.value = flowerStore.createFlower(mutatedGeno);
  // After mutation, the new active genotype is the mutated one
  flowerStore.setActiveGenotype(mutatedGeno);
  reservedGenotype.value = mutatedGeno.mutate(0,0);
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
  transitionName.value = 'slide-up';
  await nextTick();

  // The current flower becomes the parent
  parentFlower.value = activeFlower.value;
  
  // A new flower is "bred" from the current one, becoming the new active flower
  const newGeno = reservedGenotype.value.mutate(0,0); // Create a new generation from the reserved
  flowerStore.setActiveGenotype(newGeno);
  activeFlower.value = flowerStore.createFlower(newGeno);
  
  // Update reserved genotype for the next mutation
  reservedGenotype.value = newGeno.mutate(0,0);
  
  generation.value += 1;
};

onMounted(() => {
  if (!flowerStore.activeGenotype) {
    newFlower();
  }
});
</script>

<style scoped>
/* Slide-up and fade for the new main flower */
.slide-up-enter-active,
.slide-up-leave-active {
  transition: all 0.5s ease-out;
}
.slide-up-enter-from {
  opacity: 0;
  transform: translateY(100%);
}
.slide-up-leave-to {
  opacity: 0;
  transform: translateY(-100%);
}

/* Fade transition for the parent flower */
.slide-fade-enter-active,
.slide-fade-leave-active {
  transition: all 0.5s ease-out;
}
.slide-fade-enter-from,
.slide-fade-leave-to {
  opacity: 0;
  transform: translateY(-20%);
}
</style>
