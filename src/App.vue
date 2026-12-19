<template>
  <TonConnectUIProvider :options="tonOptions">
    <main
      :data-theme="uiStore.theme"
      class="relative h-[100dvh] w-full overflow-hidden transition-colors duration-200"
      style="background: var(--ed-bg); color: var(--ed-text)"
    >
      <!-- Top Editorial Solar Lithic Resource & Season Bar -->
      <TopSanctuaryBar />

      <!-- Screen 1: Isometric Modular Hanging Gardens World & Architecture Dock -->
      <div v-show="uiStore.activeScreen === 'garden'" class="h-full w-full pt-[48px] pb-[54px]">
        <BabylonDiorama ref="dioramaRef" />
      </div>
      <GardenOverlay v-if="uiStore.activeScreen === 'garden'" />

      <!-- Screen 2: Phyto-Lab (3D Specimen Studio, GeneVM & Artificial Selection Breeding) -->
      <PhytoLabScreen v-else-if="uiStore.activeScreen === 'lab'" />

      <!-- Screen 3: Alchemy (Procedural Molecular Graphs & Stoichiometric Crucible) -->
      <AlchemyScreen v-else-if="uiStore.activeScreen === 'alchemy'" />

      <!-- Screen 4: Lineage (Phylogenetic Tree, EDENICA1 Seeds & TON DNA Store v5) -->
      <LineageScreen
        v-else-if="uiStore.activeScreen === 'lineage'"
        @mint-lineage="onMintLineage"
      />

      <!-- Bottom 4-Screen Customer Journey Navigation -->
      <BottomCjmNav />

      <!-- Non-Intrusive Top-Left Editorial Feedback Toasts -->
      <ToastTicker />

      <!-- Startup Loading Overlay while Sanctuary & Cloud State Hydrate -->
      <Transition name="ed-fade">
        <div
          v-if="store.authStatus !== 'ready'"
          class="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 backdrop-blur-sm"
          style="background: color-mix(in srgb, var(--ed-bg) 92%, transparent)"
          role="status"
          aria-live="polite"
        >
          <div class="ed-spinner" aria-hidden="true" />
          <div class="text-center">
            <div class="font-serif text-xl tracking-[0.18em] uppercase" style="color: var(--ed-text)">
              Edenica
            </div>
            <div class="mt-1 text-xs font-medium" style="color: var(--ed-text-muted)">
              {{ store.loadingMessage }}
            </div>
          </div>
        </div>
      </Transition>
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

<style scoped>
.ed-spinner {
  width: 36px;
  height: 36px;
  border-radius: 9999px;
  border: 2.5px solid color-mix(in srgb, var(--ed-lapis) 22%, transparent);
  border-top-color: var(--ed-lapis);
  animation: ed-spin 0.8s linear infinite;
}
@keyframes ed-spin {
  to { transform: rotate(360deg); }
}
.ed-fade-leave-active {
  transition: opacity 0.25s ease;
}
.ed-fade-leave-to {
  opacity: 0;
}
</style>
