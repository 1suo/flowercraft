// src/store/index.js
import { defineStore } from 'pinia';

export const useStore = defineStore('main', {
  state: () => ({
    population: []
  }),
  actions: {
    generateInitialPopulation() {
      // Logic to generate the initial population
      this.population = generateInitialPopulation();
    },
    mutateGenotype(genotype, mutationRate) {
      // Logic to mutate a genotype
      return genotype.map(gene => Math.random() < mutationRate ? Math.random() : gene);
    }
  },
  getters: {
    getPopulation: (state) => state.population
  }
});

// Utility function to generate initial population
function generateInitialPopulation() {
  const size = 9;
  const geneLength = 20;
  let population = [];
  for (let i = 0; i < size; i++) {
    let genotype = [];
    for (let j = 0; j < geneLength; j++) {
      genotype.push(Math.random());
    }
    population.push(genotype);
  }
  return population;
}
