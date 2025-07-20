<template>
  <div class="genotype-explorer p-0">
    <div class="controls mb-4">
      <button class="btn" @click="generate">Generate</button>
      <button class="btn" @click="evolve" :disabled="selectedFlowers.length === 0">Evolve</button>
    </div>
    <div class="flex flex-wrap gap-0 justify-center">
      <div v-for="(flower, index) in flowers" :key="index" class="flower-container" :class="{ 'selected': selectedFlowers && selectedFlowers?.findIndex(f => f.id === flower?.id) > -1 }" >
        <FlowerRenderer
            :flower="flower"
            :bg="'bg-gray-800'"
            :transparent="true"
            @select="toggleSelection(flower)"
          />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from "vue";
import { useFlowerStore } from "../store/flowerStore";
import FlowerRenderer from "./FlowerRenderer.vue";

const flowerStore = useFlowerStore();
const flowers = ref([]);
const selectedFlowers = ref([]);

const generate = () => {
  flowers.value = [];
  for (let i = 0; i < 100; i++) {
    const genotype = flowerStore.generateGenotype();
    const flower = flowerStore.createFlower(genotype);
    flowers.value.push(flower);
  }
};

const evolve = () => {
  const newGeneration = [];
  flowers.value = [];
  for (let i = 0; i < 100; i++) {
    const parent1 = selectedFlowers.value[Math.floor(Math.random() * selectedFlowers.value.length)];
    const parent2 = selectedFlowers.value[Math.floor(Math.random() * selectedFlowers.value.length)];
    const childGenotype = parent1.genotype.crossover(parent2.genotype).mutate();
    const newFlower = flowerStore.createFlower(childGenotype);
    newGeneration.push(newFlower);
  }
  flowers.value = newGeneration;
  selectedFlowers.value = [];
};

const toggleSelection = (flower) => {
console.log("SEL", flower, selectedFlowers.value);
  const index = selectedFlowers.value.findIndex(f => f.id === flower.id);
  if (index > -1) {
    selectedFlowers.value.splice(index, 1);
  } else {
    selectedFlowers.value.push(flower);
  }
};

</script>

<style scoped>
.genotype-explorer {
  height: 100vh;
  overflow-y: auto;
}
.flower-container {
  width: 50%;
  height: 250px;
  border: 1px solid #444;
}
.selected {
  border: 1px solid #00aaff;
}
</style>
