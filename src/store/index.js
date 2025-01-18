import { defineStore } from "pinia";
import Genotype from "./genotype.js";

export const useStore = defineStore("main", {
  state: () => ({
    population: [],
    activeGenotype: null,
    userData: {},
  }),
  actions: {
    generatePopulation(numGenotypes, numGenes) {
      this.population = [];
      for (let i = 0; i < numGenotypes; i++) {
        const genotype = new Genotype();
        genotype.generate(numGenes);
        this.population.push(genotype);
      }
    },
    mutateGenotype(genotype, mutationRate) {
      return genotype.map((gene) =>
        Math.random() < mutationRate ? Math.random() : gene
      );
    },
  },
  getters: {
    getPopulation: (state) => state.population,
  },
});
