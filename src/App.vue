<template>
  <TonConnectUIProvider :options="tonOptions">
    <main
      :data-theme="uiStore.theme"
      :data-location="uiStore.locationId"
      class="relative h-[100dvh] w-full max-w-[100vw] overflow-hidden"
      style="background: var(--ed-bg); color: var(--ed-text)"
    >
      <!-- Top Editorial Solar Lithic Resource & Season Bar -->
      <TopSanctuaryBar />

      <!-- Screen 1: Full-Bleed Edge-to-Edge 3D Floating Sanctuary Diorama -->
      <div
        v-show="uiStore.activeScreen === 'garden'"
        class="fixed inset-0 h-full w-full"
      >
        <BabylonDiorama
          ref="dioramaRef"
          :safe-top="gardenSafeTop"
          :safe-bottom="gardenSafeBottom"
        />
      </div>
      <GardenOverlay @preview-bottom="previewBottom = $event" @dock-height="dockHeight = $event" v-if="uiStore.activeScreen === 'garden'" />

      <!-- Screen 2: Phyto-Lab (3D Specimen Studio, GeneVM & Artificial Selection Breeding) -->
      <PhytoLabScreen v-else-if="uiStore.activeScreen === 'lab'" />

      <!-- Screen 3: Lineage (Phylogenetic Tree, EDENICA1 Seeds, Milestones & TON DNA Store v5) -->
      <LineageScreen
        v-else-if="uiStore.activeScreen === 'lineage'"
        @mint-lineage="onMintLineage"
      />

      <!-- Bottom 3-Screen Customer Journey Navigation -->
      <BottomCjmNav />

      <!-- Non-Intrusive Top-Center Editorial Feedback Toasts -->
      <ToastTicker />

      <!-- Startup Loading Overlay (Neo-Mesopotamian Medallion Splash) -->
      <Transition name="ed-fade">
        <div
          v-if="store.authStatus !== 'ready'"
          class="fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 px-6 backdrop-blur-md"
          style="background: var(--ed-bg-radial), var(--ed-bg)"
          role="status"
          aria-live="polite"
        >
          <div class="relative flex items-center justify-center">
            <div
              class="absolute h-44 w-44 rounded-full opacity-35 blur-2xl"
              style="background: radial-gradient(circle, var(--ed-gold) 0%, transparent 72%)"
              aria-hidden="true"
            />
            <EdenicaEmblem :size="112" class="relative drop-shadow-lg" />
          </div>
          <div class="ed-brand-title text-[32px] leading-none">
            Edenica
          </div>
          <div class="w-56 space-y-2 text-center">
            <div class="h-1.5 w-full overflow-hidden rounded-full border" style="background: var(--ed-card-muted); border-color: var(--ed-border-strong)">
              <div class="ed-loading-bar h-full w-1/2 rounded-full" />
            </div>
            <div class="text-[11px] font-medium" style="color: var(--ed-text-muted)">
              {{ store.loadingMessage || 'Loading…' }}
            </div>
          </div>
        </div>
      </Transition>
    </main>
  </TonConnectUIProvider>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { TonConnectUIProvider } from './tonconnect';
import BabylonDiorama from './components/diorama/BabylonDiorama.vue';
import BottomCjmNav from './components/hud/BottomCjmNav.vue';
import EdenicaEmblem from './components/hud/EdenicaEmblem.vue';
import GardenOverlay from './components/hud/GardenOverlay.vue';
import ToastTicker from './components/hud/ToastTicker.vue';
import TopSanctuaryBar from './components/hud/TopSanctuaryBar.vue';
import LineageScreen from './components/screens/LineageScreen.vue';
import PhytoLabScreen from './components/screens/PhytoLabScreen.vue';
import { useStore } from './store/index.js';
import { useUiStore } from './store/uiStore.js';

const dockHeight = ref(172);
const previewBottom = ref(270);
const store = useStore();
const uiStore = useUiStore();
const dioramaRef = ref<InstanceType<typeof BabylonDiorama> | null>(null);

const gardenSafeTop = computed(() => (store.layoutPreview ? previewBottom.value : 92));
const gardenSafeBottom = computed(() => {
  if (store.layoutPreview) return 156;
  if (store.gardenView === 'build') return dockHeight.value + 64;
  if (store.controllingShrine) return 280;
  return 108;
});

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
.ed-loading-bar {
  background: linear-gradient(90deg, var(--ed-gold-deep), var(--ed-gold-bright), var(--ed-emerald));
  animation: ed-shimmer 1.4s ease-in-out infinite;
}
@keyframes ed-shimmer {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(220%); }
}
.ed-fade-leave-active {
  transition: opacity 0.25s ease;
}
.ed-fade-leave-to {
  opacity: 0;
}
</style>
