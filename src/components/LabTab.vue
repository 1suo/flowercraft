<template>
  <div class="lab-tab flex flex-col h-full text-white bg-black p-4 space-y-4">
    <LabHeader />
    <GenerationTabs />
    <DiscoveredChemicals />
    <FlowerStats />
    <div class="flex-1 flex items-center justify-center">
      <FlowerRenderer :flower="flower" :show-controls="false" />
    </div>
    <!-- Other components will go here -->
  </div>
</template>

<script>
import { ref } from 'vue';
import LabHeader from './lab/LabHeader.vue';
import GenerationTabs from './lab/GenerationTabs.vue';
import DiscoveredChemicals from './lab/DiscoveredChemicals.vue';
import FlowerStats from './lab/FlowerStats.vue';
import FlowerRenderer from './FlowerRenderer.vue';
import { Flower } from '../flower/flower.js';
import { Genotype } from '../flower/genotype.js';

export default {
  name: 'LabTab',
  components: {
    LabHeader,
    GenerationTabs,
    DiscoveredChemicals,
    FlowerStats,
    FlowerRenderer,
  },
  setup() {
    const genotype = new Genotype();
    const flower = ref(new Flower(genotype));
    return { flower };
  },
};
</script>

<style scoped>
.lab-tab {
  /* Styles will go here */
}
</style>
