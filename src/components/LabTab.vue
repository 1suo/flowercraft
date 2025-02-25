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
      @click="grow"
    />
    <div class="w-full flex justify-between">
      <button class="btn" @click="restoreActiveFlower">🌀restore</button>
      <button class="btn" @click="pickMutated">keep🔒</button>
    </div>
  </div>
  <div
    class="flex flex-wrap w-full gap-4 justify-around justify-self-center self-center mb-24 overflow-hidden"
  >
      <span class="text-xs mt-8">new</span>
    <label class="mt-2 swap swap-flip text-4xl sm:text-lg">
      <input type="checkbox" />

      <div class="swap-on" @click="newFlower">🧬</div>
      <div class="swap-off" @click="newFlower">🧬</div>
    </label>
    <button
      class="btn mt-6 bg-green-900 border-green-600 border text-green-300 font-bold inline-block w-1/2 h-auto p-2 rounded-[48px]"
      @click="openModal"
    >
      BREED
      <div class="badge m-1 border-0 bg-green-600">
        🌱 {{ population.length }}
      </div>
    </button>
    <label class="mt-2 swap swap-flip text-4xl sm:text-lg">
      <!-- this hidden checkbox controls the state -->
      <input type="checkbox" />
      <div class="swap-on" @click="mutateActiveFlower">👽</div>
      <div class="swap-off" @click="mutateActiveFlower">👽</div>
    </label>
      <span class="text-xs mt-8">mut</span>
  </div>

  <dialog class="modal overflow-hidden" ref="population_modal">
    <div class="modal-backdrop" @click="population_modal.close()"></div>
    <div class="modal-box rounded-[32px] m-1 p-1 h-auto">
      <div class="carousel carousel-center rounded-box pb-16">
        <div
          v-for="g in population"
          class="carousel-item relative h-80 w-64 rounded-[32px] m-1"
        >
          <FlowerRenderer
            :flower="flowerStore.createFlower(g)"
            :bg="'#000000'"
            :transparent="false"
          />
          <div
            class="btn absolute text-xs min-h-6 h-2 px-2 right-0 top-0"
            @click="pick(g)"
          >
            pick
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
const activeFlower = ref(flowerStore.createFlower(genotype.value));
const reservedGenotype = ref(genotype.value.mutate(0,0));

const newFlower = () => {
  genotype.value = flowerStore.generateGenotype();
  activeFlower.value = flowerStore.createFlower(genotype.value);
  activeFlower.value.grow();
};

const population = ref([]);
const openModal = () => {
  population.value = [];
  for (let i = 0; i < 4; i++) {
    population.value.push(genotype.value.mutate(0.4, 0.1));
  }
  population_modal.value.showModal();
};

const grow = () => {
  activeFlower.value.grow();
};

const mutateActiveFlower = () => {
  console.log("before pick", reservedGenotype.value.genes[0].sequence, genotype.value.genes[0].sequence);
  genotype.value = reservedGenotype.value.mutate(0.4, 0.1);
  activeFlower.value = flowerStore.createFlower(genotype.value);
  activeFlower.value.grow();
  console.log("before pick", reservedGenotype.value.genes[0].sequence, genotype.value.genes[0].sequence);
};

const restoreActiveFlower = () => {
  console.log("before restoring", reservedGenotype.value.genes[0].sequence, genotype.value.genes[0].sequence);
  genotype.value = reservedGenotype.value;
  activeFlower.value = flowerStore.createFlower(genotype.value);
  activeFlower.value.grow();
  console.log("after restoring", reservedGenotype.value.genes[0].sequence, genotype.value.genes[0].sequence);
}

const pickMutated = () => {
  console.log("before pick", reservedGenotype.value.genes[0].sequence, genotype.value.genes[0].sequence);
  reservedGenotype.value = genotype.value.mutate(0, 0);
  console.log("after pick", reservedGenotype.value.genes[0].sequence, genotype.value.genes[0].sequence);
}

const pick = (g) => {
  genotype.value = g;
  reservedGenotype.value = g;
  activeFlower.value = flowerStore.createFlower(g);
  activeFlower.value.grow();
  population_modal.value.close();
  population.value = [];
};

onMounted(() => {});
</script>
