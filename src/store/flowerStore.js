import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { Flower } from "../flower/flower";
import { Genotype, Gene } from "../flower/genotype";

export const useFlowerStore = defineStore("flower", () => {
  const flowers = ref([]);
  const activeGenotype = ref(null); // Track active genotype

  const generateGenotype = (genes) => {
    return new Genotype(genes);
  };
  const generateGene = (length, sequence, base = 2) => {
    return new Gene(length, sequence, base)
  }

  const setActiveGenotype = (genotype) => {
    activeGenotype.value = genotype; // Set active genotype
    console.log("ag=",activeGenotype.value);
  };

  const getActiveGenotype = () => {
    return activeGenotype.value; // Get active genotype
  };

  const createFlower = (genotype) => {
    const flower = new Flower(genotype);
    return flower;
  };

  const getFlowers = () => {
    return flowers;
  };

  return {
    flowers,
    activeGenotype: computed(() => activeGenotype.value), // Expose as computed for reactivity
    createFlower,
    generateGenotype,
    generateGene,
    setActiveGenotype,
    getActiveGenotype,
    getFlowers,
  };
});
