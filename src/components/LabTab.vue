<template>
  <div class="w-full overflow-hidden mb-2">
    <Stats class="hidden" />
  </div>
  <div class="w-full h-1/2 rounded-2xl border border-green-400">
    <FlowerRenderer
      ref="mainFlowerRenderer"
      :flower="activeFlower"
      :bg="'#000000'"
      :transparent="true"
    />
  </div>
  <div
    class="flex flex-wrap gap-5 justify-between justify-self-center self-center mb-24 overflow-hidden"
  >
    <label class="mt-2 swap swap-flip text-4xl sm:text-lg">
      <!-- this hidden checkbox controls the state -->
      <input type="checkbox" />
      <div class="swap-on">🌚</div>
      <div class="swap-off">🌞</div>
    </label>
    <button
      class="btn mt-6 bg-green-900 border-green-600 border text-green-300 font-bold inline-block w-1/2 h-auto p-2 rounded-[48px]"
      @click="openModal"
    >
      BREED
      <div class="badge m-1 border-0 bg-green-600">🌱 {{ population.length }}</div>
    </button>
    <label class="mt-2 swap swap-flip text-4xl sm:text-lg">
      <input type="checkbox" />

      <div class="swap-on" @click="newFlower">🧬</div>
      <div class="swap-off" @click="newFlower">🧬</div>
    </label>
  </div>

  <dialog class="modal overflow-hidden" ref="population_modal">
    <div class="modal-backdrop" @click="population_modal.close()"></div>
    <div class="modal-box overflow-visible rounded-[32px] m-1 p-1 h-auto">
      <div class="flex flex-wrap gap-1 justify-center">
        <div
          v-for="g in population"
          class="size-[180px] rounded-[16px] p-0 m-0 relative"
        >
          <FlowerRenderer
            :flower="flowerStore.createFlower(genotype.mutate(0.2, 0.2))"
            :bg="'#000000'"
            :transparent="false"
          />
	  <div class="btn absolute text-xs min-h-6 h-2 px-2 right-0 top-0"
	    @click="activeFlower = flowerStore.createFlower(g)"
	    >pick
	  </div>
        </div>
      </div>
    </div>
  </dialog>
</template>

<script setup>
import FlowerRenderer from "./FlowerRenderer.vue";
import TestRenderer from "./TestRenderer.vue";
import Stats from "./Stats.vue";
import { ref, onMounted } from "vue";
import { useFlowerStore } from "../store/flowerStore.js";

const population_modal = ref(null);
const mainFlowerRenderer = ref(null);
const testRenderer = ref(null);

const flowerStore = useFlowerStore();
const genotype = ref(flowerStore.generateGenotype());
const activeFlower = ref(flowerStore.createFlower(genotype));

const newFlower = () => {
  flowerStore.createFlower(flowerStore.generateGenotype());
  activeFlower.value = flowerStore.activeFlower;
  activeFlower.value.grow();
};

const population = ref([]);
const openModal = () => {
  population.value = [];
  for (let i = 0; i < 4; i++) {
    population.value.push(
      genotype.value.mutate(0.2, 0.2)
    );
  }
  population_modal.value.showModal();
};

const mutate = () => {
  activeFlower.value = flowerStore.createFlower(
    genotype.value.mutate(0.1, 0.1)
  );
};

onMounted(() => {});
</script>
