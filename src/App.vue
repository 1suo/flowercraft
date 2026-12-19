<template>
  <TonConnectUIProvider :options="tonOptions">
    <main
      :data-theme="uiStore.theme"
      class="relative h-[100dvh] w-full overflow-hidden transition-colors duration-200"
      style="background: var(--ed-bg); color: var(--ed-text)"
    >
      <TopSanctuaryBar />

      <!-- Screen 1: Full-Viewport Isometric Garden Sanctuary -->
      <div v-show="uiStore.activeScreen === 'garden'" class="h-full w-full pt-[48px] pb-[52px]">
        <BabylonDiorama ref="dioramaRef" />
      </div>
      <GardenOverlay v-if="uiStore.activeScreen === 'garden'" />

      <!-- Screen 2: Lab (3D Specimen Studio & Breeding) -->
      <PhytoLabScreen v-else-if="uiStore.activeScreen === 'lab'" />

      <!-- Screen 3: Spring (Molecular Mixtures & Reactions) -->
      <AlchemyScreen v-else-if="uiStore.activeScreen === 'alchemy'" />

      <!-- Screen 4: Lineage (Ancestry, Seed Sharing & TON Archive) -->
      <LineageScreen
        v-else-if="uiStore.activeScreen === 'lineage'"
        @mint-lineage="onMintLineage"
      />

      <BottomCjmNav />
      <ToastTicker />
    </main>
  </TonConnectUIProvider>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { TonConnectUIProvider } from './tonconnect';
import BabylonDiorama from './components/diorama/BabylonDiorama.vue';
import BottomCjmNav from './components/hud/BottomCjmNav.vue';
import GardenOverlay from './components/hud/GardenOverlay.vue';
import ToastTicker from './components/hud/ToastTicker.vue';
import TopSanctuaryBar from './components/hud/TopSanctuaryBar.vue';
import AlchemyScreen from './components/screens/AlchemyScreen.vue';
import LineageScreen from './components/screens/LineageScreen.vue';
import PhytoLabScreen from './components/screens/PhytoLabScreen.vue';
import { useStore } from './store/index.js';
import { useUiStore } from './store/uiStore.js';

const store = useStore();
const uiStore = useUiStore();
const dioramaRef = ref<InstanceType<typeof BabylonDiorama> | null>(null);

const manifestUrl = import.meta.env.VITE_TON_MANIFEST_URL
  || (import.meta.env.DEV
    ? `${window.location.origin}/tonconnect-manifest.json`
    : `${window.location.origin}/api/tonconnect-manifest`);
const tonOptions = { manifestUrl };

async function onMintLineage({ nodeId, tonConnectUI }: { nodeId: string; tonConnectUI: any }) {
  try {
    await store.mintLineageToTon(nodeId, tonConnectUI, async (lineageRecord: any) => {
      if (!dioramaRef.value) throw new Error('3D Diorama is not mounted.');
      return dioramaRef.value.captureLineagePortraitBlob(lineageRecord);
    });
  } catch (err) {
    uiStore.addToast({
      type: 'error',
      title: 'TON Mint Unavailable',
      message: err instanceof Error ? err.message : 'Mint failed.',
    });
  }
}

onMounted(() => {
  void store.initializeSession();
});
</script>
