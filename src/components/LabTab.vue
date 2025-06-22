<template>
  <div class="w-full h-1/4 overflow-hidden mb-0 flex gap-5 items-center">
    <Stats class="hidden" />
    <div class="h-full w-[220px] rounded-2xl border border-green-400">
      <FlowerRenderer
	v-if="reservedFlower"
        :flower="reservedFlower"
        :bg="'#000000'"
        :transparent="true"
      />
    </div>
      <button class="btn" @click="restoreActiveFlower">🌀restore</button>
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
    class="flex flex-wrap w-full gap-4 justify-around justify-self-center self-center mb-24 overflow-hidden"
  >
    <span class="text-xs mt-8">seed</span>
    <label class="mt-2 swap swap-flip text-4xl sm:text-lg">
      <input type="checkbox" />

      <div class="swap-on" @click="newFlower">🌱</div>
      <div class="swap-off" @click="newFlower">🌱</div>
    </label>
    <button
      class="btn mt-6 bg-green-900 border-green-600 border text-green-300 font-bold inline-block h-auto rounded-[48px] flex-none"
      @click="mutateActiveFlower"
    >
      MUT
      <div class="badge m-1 border-0 bg-green-600">
        👽 {{ generation }}
      </div>
    </button>
    <label class="mt-2 swap swap-flip text-4xl sm:text-lg">
      <!-- this hidden checkbox controls the state -->
      <input type="checkbox" />
      <div class="swap-on" @click="pickMutated">🔒</div>
      <div class="swap-off" @click="pickMutated">🔒</div>
    </label>
    <span class="text-xs mt-8">keep</span>
  </div>
</template>

<script setup>
import FlowerRenderer from "./FlowerRenderer.vue";
import TestRenderer from "./TestRenderer.vue";
import Stats from "./Stats.vue";
import { ref, onMounted } from "vue";
import { useFlowerStore } from "../store/flowerStore.js";

const mainFlowerRenderer = ref(null);

const flowerStore = useFlowerStore();
const genotype = ref(flowerStore.activeGenotype || flowerStore.generateGenotype());
flowerStore.setActiveGenotype(genotype.value);
const activeFlower = ref(flowerStore.createFlower(genotype.value));
const reservedGenotype = ref(genotype.value.mutate(0, 0));
const reservedFlower = ref(flowerStore.createFlower(JSON.parse(JSON.stringify(reservedGenotype.value))));
const generation = ref(0);

const newFlower = () => {
  generation.value = 0;
  genotype.value = flowerStore.generateGenotype();
  activeFlower.value = flowerStore.createFlower(genotype.value);
};

const mutateActiveFlower = () => {
  genotype.value = reservedGenotype.value.mutate(Math.random(), Math.random());
  activeFlower.value = flowerStore.createFlower(genotype.value);
};

const restoreActiveFlower = () => {
  genotype.value = reservedGenotype.value;
  activeFlower.value = flowerStore.createFlower(genotype.value);
};

const pickMutated = () => {
  generation.value += 1;
  reservedGenotype.value = genotype.value.mutate(0, 0);
  flowerStore.setActiveGenotype(reservedGenotype.value);
  reservedFlower.value = flowerStore.createFlower(JSON.parse(JSON.stringify(reservedGenotype.value)));
};

onMounted(() => {});
</script>
