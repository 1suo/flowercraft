<template>
  <TonConnectUIProvider :options="options">
    <div class="app">
      <ToastHost />

      <AuthenticationGate
        v-if="store.authStatus !== 'ready'"
        :status="store.authStatus"
        :message="store.error"
        @retry="initialize"
      />
      <template v-else>
        <AppHeader v-bind="header" />
        <main class="main-content">
          <PhytoLab ref="labRef" v-show="currentPage === 'lab'" :active="currentPage === 'lab'" @open-garden="openGarden" />
          <GardenTab v-if="currentPage === 'garden'" @open-lab="openLab" />
          <DnaMarket v-else-if="currentPage === 'chain'" mode="chain" />
          <ChemistryTab v-else-if="currentPage === 'chemistry'" />
          <LicenseGate v-else-if="currentPage === 'license'" @purchased="currentPage = 'chemistry'" />
          <EvolutionTab v-else-if="devFeatures && currentPage === 'evolution'" />
          <GuideTab v-else-if="devFeatures && currentPage === 'guide'" />
          <DnaMarket v-else-if="currentPage === 'market'" />
          <SocialHub v-else-if="currentPage === 'social'" />
        </main>
        <BottomNavigation
          :current-page="currentPage"
          :dev-features="devFeatures"
          :chemistry-locked="!store.license.active"
          @navigate="handleNavigation"
        />
        <OnboardingCoachMark
          :onboarding="store.onboarding"
          :current-page="currentPage"
          @navigate="handleNavigation"
        />
        <ChemicalModal />
      </template>
    </div>
  </TonConnectUIProvider>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { TonConnectUIProvider } from './tonconnect';
import PhytoLab from './components/lab/PhytoLab.vue';
import GardenTab from './components/GardenTab.vue';
import ChemistryTab from './components/ChemistryTab.vue';
import EvolutionTab from './components/evolution/EvolutionTab.vue';
import GuideTab from './guide/GuideTab.vue';
import DnaMarket from './components/market/DnaMarket.vue';
import SocialHub from './components/social/SocialHub.vue';
import BottomNavigation from './components/layout/BottomNavigation.vue';
import AuthenticationGate from './components/layout/AuthenticationGate.vue';
import LicenseGate from './components/layout/LicenseGate.vue';
import ChemicalModal from './components/ui/ChemicalModal.vue';
import ToastHost from './components/ui/ToastHost.vue';
import AppHeader from './components/layout/AppHeader.vue';
import OnboardingCoachMark from './components/layout/OnboardingCoachMark.vue';
import { useStore } from './store/index.js';
import { useLineageStore } from './store/lineageStore.js';
import { useGardenStore } from './store/gardenStore.js';
import { useUiStore } from './store/uiStore';

const store = useStore();
const lineageStore = useLineageStore();
const gardenStore = useGardenStore();
const uiStore = useUiStore();
const currentPage = ref('lab');
const labRef = ref<any>(null);
const devFeatures = import.meta.env.VITE_ENABLE_DEV_TABS === 'true';
const manifestUrl = import.meta.env.VITE_TON_MANIFEST_URL || `${window.location.origin}/api/tonconnect-manifest`;
const options = { manifestUrl };

watch(() => store.profile?.id, (nextId, previousId) => {
  if (!previousId || String(nextId || '') === String(previousId)) return;
  lineageStore.reset();
  gardenStore.reset();
});

const labSubtitle = computed(() => {
  const node: any = lineageStore.selectedNode;
  if (!node) return 'Loading lineage…';
  const provenance = node.contextOverrideId ? 'attached' : 'inherited';
  return `G${node.generation} · context ${String(node.effectiveContextId).slice(0, 8)} · ${provenance}`;
});

const header = computed(() => {
  switch (currentPage.value) {
    case 'chain': return { title: 'Chain', subtitle: 'Your on-chain DNA' };
    case 'garden': return { title: 'Garden', subtitle: 'Placed flowers' };
    case 'chemistry': return { title: 'Chemistry', subtitle: 'Molecular contexts' };
    case 'license': return { title: 'Chemistry', subtitle: 'License required' };
    case 'evolution': return { title: 'Evolution', subtitle: 'Evaluator monitor' };
    case 'guide': return { title: 'Guide', subtitle: 'Edenica field notes' };
    case 'market': return { title: 'Market', subtitle: 'Stars and lineage access' };
    case 'social': return { title: 'Hive', subtitle: `${store.league.name} league · ${store.pollen} pollen` };
    default: return { title: 'Lab', subtitle: labSubtitle.value };
  }
});

const handleNavigation = async (page: string) => {
  if (page === 'garden') return openGarden();
  currentPage.value = page === 'chemistry' && !store.license.active ? 'license' : page;
};

const openGarden = () => {
  currentPage.value = 'garden';
  if (store.onboarding.stage === 'complete') {
    void store.trackProductEvent(
      'garden_opened_after_onboarding',
      { acceptedGenerations: Number(store.snapshot?.acceptedGenerations) || 0 },
      'garden-opened-after-onboarding-v1',
    );
  }
  void Promise.resolve(labRef.value?.prepareGarden?.()).catch((error) => {
    uiStore.addToast({
      type: 'error',
      title: 'Garden snapshot failed',
      message: error instanceof Error ? error.message : 'The current flower could not be saved.',
    });
  });
};

const openLab = () => { currentPage.value = 'lab'; };

const initialize = async () => {
  const session = await store.syncData();
  if (session) await store.fetchLeaderboard().catch(() => {});
};

initialize();
</script>

<style scoped>
.app {
  @apply flex h-[100dvh] w-full flex-col overflow-hidden bg-transparent;
}

.main-content {
  @apply relative isolate min-h-0 flex-1 overflow-hidden;
}
</style>
