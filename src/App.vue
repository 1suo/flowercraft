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
        <main class="main-content">
          <PhytoLab ref="phytoLabRef" v-show="currentPage === 'lab'" />
          <GardenTab v-if="currentPage === 'garden'" @open-lab="currentPage = 'lab'" />
          <ChemistryTab v-if="currentPage === 'chemistry'" />
          <PremiumGate v-else-if="currentPage === 'premium'" @purchased="currentPage = 'chemistry'" />
          <EvolutionTab v-else-if="devFeatures && currentPage === 'evolution'" />
          <GuideTab v-else-if="devFeatures && currentPage === 'guide'" />
          <DnaMarket v-else-if="currentPage === 'market'" />
          <SocialHub v-else-if="currentPage === 'social'" />
        </main>
        <BottomNavigation
          :current-page="currentPage"
          :dev-features="devFeatures"
          :chemistry-locked="!store.premium.active"
          @navigate="handleNavigation"
        />
        <ChemicalModal />
      </template>
    </div>
  </TonConnectUIProvider>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { TonConnectUIProvider } from '@townsquarelabs/ui-vue';
import PhytoLab from './components/lab/PhytoLab.vue';
import GardenTab from './components/GardenTab.vue';
import ChemistryTab from './components/ChemistryTab.vue';
import EvolutionTab from './components/evolution/EvolutionTab.vue';
import GuideTab from './guide/GuideTab.vue';
import DnaMarket from './components/market/DnaMarket.vue';
import SocialHub from './components/social/SocialHub.vue';
import BottomNavigation from './components/layout/BottomNavigation.vue';
import AuthenticationGate from './components/layout/AuthenticationGate.vue';
import PremiumGate from './components/layout/PremiumGate.vue';
import ChemicalModal from './components/ui/ChemicalModal.vue';
import ToastHost from './components/ui/ToastHost.vue';
import { useStore } from './store/index.js';

const store = useStore();
const currentPage = ref('lab');
const phytoLabRef = ref<any>(null);
const devFeatures = import.meta.env.VITE_ENABLE_DEV_TABS === 'true';
const manifestUrl = import.meta.env.VITE_TON_MANIFEST_URL || `${window.location.origin}/api/tonconnect-manifest`;
const options = { manifestUrl };

const handleNavigation = async (page: string) => {
  if (page === 'garden') {
    await phytoLabRef.value?.bakeActiveToGarden?.().catch(() => null);
  }
  currentPage.value = page === 'chemistry' && !store.premium.active ? 'premium' : page;
};

const initialize = async () => {
  const session = await store.syncData();
  if (session) await store.fetchLeaderboard();
};

initialize();
</script>

<style scoped>
.app {
  @apply h-[100dvh] w-full flex flex-col overflow-hidden bg-void;
}

.main-content {
  @apply flex-1 relative overflow-hidden;
}
</style>
