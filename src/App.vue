<template>
  <div class="artboard phone-1 p-2">
    <h1>flowercraft :)</h1>
    <button class="btn m-2" @click="generatePopulation">
      Generate Initial Population
    </button>
    <p>Population size: {{ population.length }}</p>
    <div v-if="population" class="inline-grid grid-cols-3 gap-2">
      <div v-for="(genotype, index) in population" :key="index">
        <!-- Render flower based on genotype -->
        <FlowerRenderer class="w-4  h-4" :genotype="genotype" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { useStore } from "./store";
import FlowerRenderer from "./components/FlowerRenderer.vue";
import HelloWorld from "./components/HelloWorld.vue";

const store = useStore();
console.log("store", store);
let population = store.getPopulation;

const generatePopulation = () => {
  if (population.length > 0) {
    return;
  }
  store.generateInitialPopulation();
  population = store.getPopulation;
  console.log("population", population);
};
</script>
