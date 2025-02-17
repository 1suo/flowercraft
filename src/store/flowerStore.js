import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { Flower } from "../flower/flower";

export const useFlowerStore = defineStore("flower", () => {
  const flowers = ref([]);

  const addFlower = (flower) => {
    flowers.value.push(flower);
  };

  const createFlower = (dna) => {
    const flower = new Flower(dna);
    addFlower(flower);
  };

  const mutateFlowerDNA = (flower) => {
    flower.dna.mutate();
  };

  const activeFlower = computed(() => {
    return flowers.value[0] || { dna: 'null' };
  });

  return {
    flowers,
    activeFlower,
    addFlower,
    createFlower,
    mutateFlowerDNA,
  };
});
