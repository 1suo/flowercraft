<template>
  <TonConnectUIProvider :options="tonOptions">
    <main class="relative h-[100dvh] w-full overflow-hidden bg-[#110d14]">
      <!-- Top Sanctuary Telemetry & Transport Bar -->
      <TopSanctuaryBar />

      <!-- Full-Viewport Three.js Pixel-Dithered Hanging Gardens of Babylon Diorama -->
      <BabylonDiorama ref="dioramaRef" />

      <!-- Diegetic Floating Specimen Telemetry, Breeding & Aqueduct HUD -->
      <TelemetryHud @mint-lineage="onMintLineage" />

      <!-- Non-Intrusive Bottom-Left Pixel Toast Feedback -->
      <ToastTicker />
    </main>
  </TonConnectUIProvider>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { TonConnectUIProvider } from './tonconnect';
import BabylonDiorama from './components/diorama/BabylonDiorama.vue';
import TopSanctuaryBar from './components/hud/TopSanctuaryBar.vue';
import TelemetryHud from './components/hud/TelemetryHud.vue';
import ToastTicker from './components/hud/ToastTicker.vue';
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
    await store.mintLineageToTon(nodeId, tonConnectUI, async () => {
      if (!dioramaRef.value) throw new Error('3D Diorama is not mounted.');
      return dioramaRef.value.captureSelectedPortraitBlob();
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
