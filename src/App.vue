<template>
  <div class="p-2 w-full flex flex-wrap ">
    <h1>flowercraft :)</h1>
    <button class="btn m-2" @click="generatePopulation">
      Generate Initial Population
    </button>
    <div v-if="population.length>0" class="inline-grid grid-cols-3 h-max gap-2 ">
      <div v-for="(genotype, index) in population" :key="index">
        <!-- Render flower based on genotype -->
        <FlowerRenderer class="w-4 h-4" :genotype="genotype" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { useStore } from "./store";
import { ref } from "vue";
import FlowerRenderer from "./components/FlowerRenderer.vue";

const store = useStore();
console.log("store", store);
const population = ref([]);

const generatePopulation = () => {
  store.generatePopulation(9, 10);
  population.value = store.population;
  console.log("population", population);
};
</script>

<style scoped>
:global( #app ) {
	display: flex;
	flex-direction: column;
	align-items: center;
	height: 100dvh;
	width: 100vw;
}
</style>
