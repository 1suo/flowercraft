import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { Flower } from "../flower/flower";
import { Genotype } from '../flower/genotype';

export const useFlowerStore = defineStore("flower", () => {
  const flowers = ref([]);

  const addFlower = (flower) => {
    flowers.value.push(flower);
  };

  const generateGenotype = () => {
    return new Genotype();
  }

  const createFlower = (genotype) => {
    const flower = new Flower(genotype);
    addFlower(flower);
    return flower;
  };

  const mutateFlowerDNA = (flower) => {
    flower.dna.mutate();
  };

  const activeFlower = computed(() => {
    return flowers.value[flowers.value.length - 1];
  });

  const getFlowers = () => {
    return flowers;
  }

  return {
    flowers,
    activeFlower,
    addFlower,
    createFlower,
    getFlowers,
    mutateFlowerDNA,
    generateGenotype,
  };
});
