import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { Flower } from "../flower/flower";
import { Genotype } from '../flower/genotype';

export const useFlowerStore = defineStore("flower", () => {
  const flowers = ref([]);

  const generateGenotype = () => {
    return new Genotype();
  }

  const createFlower = (genotype) => {
    const flower = new Flower(genotype);
    return flower;
  };

  const getFlowers = () => {
    return flowers;
  }

  return {
    flowers,
    createFlower,
    getFlowers,
    generateGenotype,
  };
});
