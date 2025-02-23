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
      @click="newFlower"
    >
      BREED
      <div class="badge m-1 border-0 bg-green-600">
        🌱 103
      </div>
    </button>
    <label class="mt-2 swap swap-flip text-4xl sm:text-lg">
      <input type="checkbox" />

      <div class="swap-on">😈</div>
      <div class="swap-off">😇</div>
    </label>
  </div>

  <dialog class="modal overflow-hidden" ref="population_modal">
    <div class="modal-backdrop" @click="population_modal.close()"></div>
    <div class="modal-box overflow-visible p-4 rounded-[48px] bg-primary m-4">
      <h2 class="text-2xl font-bold m-4">Select a flower to breed</h2>
      <div class="inline-grid grid-cols-3 gap-2">
        <div
          v-for="(genotype, index) in population"
          class="mask mask-squircle btn w-auto h-auto p-0 m-0"
          :key="index"
        >
          <FlowerRenderer
            :flower="activeFlower"
            :bg="'#000000'"
            :transparent="true"
            @click="activeGenotype = genotype"
          />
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
flowerStore.createFlower(flowerStore.generateGenotype());
const activeFlower = ref(flowerStore.activeFlower);

const newFlower = () => {
  flowerStore.createFlower(flowerStore.generateGenotype());
  activeFlower.value = flowerStore.activeFlower;
};

onMounted(() => {});
</script>
