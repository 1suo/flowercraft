<template>
  <div class="flex flex-wrap h-full justify-center content-between p-4 z-50">
    <div v-if="tab === 0" class="w-full"><div class="">TASKS TAB</div></div>
    <div v-else-if="tab === 1" class="w-full">
      <dialog class="modal overflow-hidden" ref="population_modal">
        <div class="modal-backdrop" @click="population_modal.close()"></div>
        <div
          class="modal-box overflow-visible p-4 rounded-[48px] bg-primary m-4"
        >
          <h2 class="text-2xl font-bold m-4">Select a flower to breed</h2>
          <div class="inline-grid grid-cols-3 gap-2">
            <div
              v-for="(genotype, index) in population"
              class="mask mask-squircle"
              :key="index"
            >
              <FlowerRenderer
                :genotype="genotype"
                @click="activeGenotype = genotype"
              />
            </div>
          </div>
        </div>
      </dialog>
      <button class="btn m-2" @click="population_modal.showModal()">
        Tsopai brat
      </button>
    </div>
    <div v-else-if="tab === 2" class="w-full"><div class="">BOOST TAB</div></div>
    <div role="tablist" class="tabs tabs-boxed tabs-lg justify-self-end">
      <a
        role="tab"
        class="tab"
        :class="{ 'tab-active': tab === 0 }"
        @click="setTab(0)"
        >TASKS</a
      >
      <a
        role="tab"
        class="tab"
        :class="{ 'tab-active': tab === 1 }"
        @click="setTab(1)"
        >GARDEN</a
      >
      <a
        role="tab"
        class="tab"
        :class="{ 'tab-active': tab === 2 }"
        @click="setTab(2)"
        >BOOST</a
      >
    </div>
  </div>
  <div id="background" class="bg-primary absolute w-full h-full z-0"></div>
</template>

<script setup>
import { useStore } from "./store";
import { ref, onMounted } from "vue";
import FlowerRenderer from "./components/FlowerRenderer.vue";

const tab = ref(1);
const setTab = (index) => {
  tab.value = index;
};

const population_modal = ref(null);

const store = useStore();
const population = ref([]);
const activeGenotype = ref({});

const generatePopulation = () => {
  store.generatePopulation(9, 10);
  population.value = store.population;
};

onMounted(() => {
  generatePopulation();
  generatePopulation();
  console.log("population", population);
});
</script>

<style scoped>
:global(#app) {
  display: flex;
  flex-direction: column;
  align-items: center;
  height: 100dvh;
  width: 100vw;
}
</style>
