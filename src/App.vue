<template>
  <TonConnectUIProvider :options="options">
    <SDKProvider>
      <App></App>
    </SDKProvider>
  </TonConnectUIProvider>
  <div class="flex flex-wrap h-full w-full justify-center content-between z-50 sm:w-[384px] p-1">
    <div v-if="tab === 0" class="w-full h-full flex flex-col ">
      <GardenTab ref="gardenTab" />
    </div>
    <div
      v-else-if="tab === 1"
      class="w-full h-full flex flex-col justify-between"
    >
      <LabTab ref="labTab" />
    </div>
    <div
      v-else-if="tab === 2"
      class="w-full h-full flex flex-col justify-between"
    >
      <BoostTab ref="boostTab" />
    </div>
    <div
      role="tablist"
      class="tabs tabs-bordered tabs-lg justify-self-end absolute bottom-4 w-svw sm:w-[384px] p-1"
    >
      <a
        role="tab"
        class="tab"
        :class="{ 'tab-active': tab === 0 }"
        @click="setTab(0)"
        >GARDEN</a
      >
      <a
        role="tab"
        class="tab"
        :class="{ 'tab-active': tab === 1 }"
        @click="setTab(1)"
        >LAB</a
      >
      <a
        role="tab"
        class="tab"
        :class="{ 'tab-active': tab === 2 }"
        @click="setTab(2)"
        >BOOST
        <span class="ml-1 badge badge-xs badge-error"></span>
      </a>
    </div>
  </div>
</template>

<script setup>
import { useStore } from "./store";
import { ref, onMounted } from "vue";
import BoostTab from "./components/BoostTab.vue";
import GardenTab from "./components/GardenTab.vue";
import LabTab from "./components/LabTab.vue";

import { TonConnectUIProvider } from '@townsquarelabs/ui-vue'
const options = {
  manifestUrl: "https://ton-connect.github.io/demo-dapp-with-react-ui/tonconnect-manifest.json",
};
app.use(TonConnectUIPlugin,{ manifestUrl: "https://flowercraft.vercel.app/tonconnect-manifest.json" })

const tab = ref(1);
const setTab = (index) => {
  tab.value = index;
};

const labTab = ref(null);
const gardenTab = ref(null);
const boostTab = ref(null);

const population_modal = ref(null);
const store = useStore();

onMounted(() => {});
</script>

<style scoped>
:global(#app) {
  display: flex;
  flex-direction: column;
  align-items: center;
  height: 100dvh;
  background-color: #000000 !important;

  margin: 0 auto;
}
</style>
