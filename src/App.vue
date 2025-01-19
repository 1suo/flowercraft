<template>
  <div
    class="flex flex-wrap h-full w-full justify-center content-between p-4 z-50"
  >
    <div v-if="tab === 0" class="w-full">
      <div class="p-4 m-2 bg-base-100 rounded-[24px]">
        <h1 class="text-2xl font-bold my-4">TASKS</h1>
        <div class="w-full bg-purple-900 rounded-lg p-4">
          <div class="">TASK PROGRESS</div>
          <progress
            class="progress progress-error"
            :value="Dzo"
            max="10"
          ></progress>
        </div>
        <div class="w-full">
          <button class="btn m-2 bg-fuchsia-900" @click="Dzo -= 1">
            Dzo
            <div class="badge">
              {{ Dzo }}
            </div>
          </button>
          <button class="btn m-2 bg-blue-900" @click="Dzo += 1">
            Bai
            <div class="badge bg-cyan-500 text-base-100 border-0">
              {{ Bai }}
            </div>
          </button>
        </div>
      </div>
    </div>
    <div v-else-if="tab === 1" class="w-full h-full pb-8 flex flex-col justify-between">
      <div class="w-full overflow-hidden mb-2">
        <Stats />
      </div>
      <div class="bg-cyan-500 w-full h-auto rounded-2xl">
        <FlowerRenderer
          v-if="activeGenotype"
          :genotype="activeGenotype"
          :bg="'#8Aa0C2'"
          @click="activeGenotype = genotype"
        />
      </div>
      <div class="flex gap-8 justify-between justify-self-center self-center mb-12">
        <label class="mt-2 swap swap-flip text-4xl">
          <!-- this hidden checkbox controls the state -->
          <input type="checkbox" />
          <div class="swap-on">🌚</div>
          <div class="swap-off">🌞</div>
        </label>
        <button
          class="btn mt-6 btn-lg bg-primary"
          @click="population_modal.showModal()"
        >
          Breed
        </button>
        <button class="btn mt-6 btn-lg bg-primary">Sell</button>
        <label class="mt-2 swap swap-flip text-4xl">
          <!-- this hidden checkbox controls the state -->
          <input type="checkbox" />

          <div class="swap-on">😈</div>
          <div class="swap-off">😇</div>
        </label>
      </div>
    </div>
    <div v-else-if="tab === 2" class="w-full">
      <div class="m-4">
        <div class="">BOOST TAB</div>
        <div class="grid auto-cols-max grid-flow-col gap-5 text-center">
          <div
            class="bg-base-300 rounded-box text-neutral-content flex flex-col p-4"
          >
            <span class="countdown font-mono text-5xl">
              <span style="--value:${counter};"></span>
            </span>
            seconds
          </div>
        </div>
      </div>
    </div>
    <div role="tablist" class="tabs tabs-boxed tabs-lg justify-self-end absolute bottom-4">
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
            v-if="genotype"
            :genotype="genotype"
            :bg="'#8AC0C2'"
            @click="activeGenotype = genotype"
          />
          <div
            v-else
            class="skeleton w-full h-full skeleton-effect-pulse"
          ></div>
        </div>
      </div>
    </div>
  </dialog>
  <div
    id="background"
    :style="{ backgroundColor: '#000000' }"
    class="bg-neutral absolute w-full h-full z-0"
  ></div>
</template>

<script setup>
import { useStore } from "./store";
import { ref, onMounted } from "vue";
import FlowerRenderer from "./components/FlowerRenderer.vue";
import Stats from "./components/Stats.vue";

const tab = ref(1);
const setTab = (index) => {
  tab.value = index;
};

const Dzo = ref(10);

const population_modal = ref(null);

const store = useStore();
const population = ref([]);
const activeGenotype = ref({});

onMounted(() => {
  activeGenotype.value = [3, 3.2, 1.4];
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
