<template>
  <TonConnectUIProvider
    :options="options"
    class="flex flex-col h-full w-full z-50 sm:w-[384px] p-1"
  >
    <!-- Top Header section -->
    <div class="flex-shrink-0">
      <TonConnectButton class="mb-1"></TonConnectButton>
    </div>

    <!-- Scrollable Content Area -->
    <div class="flex-grow w-full overflow-y-auto">
      <div v-if="tab === 0" class="w-full h-full">
        <GardenTab ref="gardenTab" />
      </div>
      <div v-else-if="tab === 1" class="w-full h-full flex flex-col">
        <LabTab />
      </div>
      <div v-else-if="tab === 2" class="w-full h-full">
        <MarketTab ref="marketTab" />
      </div>
      <div v-else-if="tab === 3" class="w-full h-full">
        <GenotypeExplorer />
      </div>
      <div v-if="tab === 4" class="w-full h-full">
        <ChemicalRenderer ref="chemTab" />
      </div>
    </div>

    <!-- Bottom Tabs -->
    <div
      role="tablist"
      class="tabs tabs-bordered tabs-lg w-full flex-shrink-0"
    >
      <!-- <a -->
      <!--   role="tab" -->
      <!--   class="tab" -->
      <!--   :class="{ 'tab-active': tab === 0 }" -->
      <!--   @click="setTab(0)" -->
      <!--   >GARDEN</a -->
      <!-- > -->
      <a
        role="tab"
        class="tab"
        :class="{ 'tab-active': tab === 1 }"
        @click="setTab(4)"
        >CHEM</a
      >
      <!-- <a -->
      <!--   role="tab" -->
      <!--   class="tab" -->
      <!--   :class="{ 'tab-active': tab === 1 }" -->
      <!--   @click="setTab(1)" -->
      <!--   >LAB</a -->
      <!-- > -->
      <!-- <a -->
      <!--   role="tab" -->
      <!--   class="tab" -->
      <!--   :class="{ 'tab-active': tab === 2 }" -->
      <!--   @click="setTab(2)" -->
      <!--   >MARKET -->
      <!-- </a> -->
      <!-- <a -->
      <!--   role="tab" -->
      <!--   class="tab" -->
      <!--   :class="{ 'tab-active': tab === 3 }" -->
      <!--   @click="setTab(3)" -->
      <!--   >EXPLORER</a -->
      <!-- > -->
    </div>
  </TonConnectUIProvider>
</template>

<script setup>
import { useStore } from "./store";
import { ref, onMounted } from "vue";
import MarketTab from "./components/MarketTab.vue";
import GardenTab from "./components/GardenTab.vue";
import GenotypeExplorer from "./components/GenotypeExplorer.vue";
import LabTab from "./components/LabTab.vue";
import ChemicalRenderer from "./components/ChemicalRenderer.vue"

import {
  TonConnectButton,
  useTonWallet,
  useTonAddress,
  TonConnectUIProvider,
} from "@townsquarelabs/ui-vue";
const options = {
  manifestUrl: "https://flowercraft.vercel.app/tonconnect-manifest.json",
};

const tab = ref(4);
const setTab = (index) => {
  tab.value = index;
};

const chemTab = ref(null);
const labTab = ref(null);
const gardenTab = ref(null);
const marketTab = ref(null);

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
  /* Prevent body scrolling on mobile */
  overflow: hidden;
}
</style>
