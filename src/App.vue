<template>
  <TonConnectUIProvider :options="options">
    <div class="app">
      <!-- Thin simulation/status line -->
      <ToastHost />

      <!-- Main Content -->
      <main class="main-content">
        <PhytoLab v-if="currentPage === 'lab'" />
        <ChemistryTab v-else-if="currentPage === 'chemistry'" />
        <EvolutionTab v-else-if="currentPage === 'evolution'" />
        <GuideTab v-else-if="currentPage === 'guide'" />
        <DnaMarket v-else-if="currentPage === 'market'" />
        <SocialHub v-else-if="currentPage === 'social'" />
      </main>
      
      <!-- Bottom Navigation: Integrated flex child -->
      <BottomNavigation
        :current-page="currentPage"
        @navigate="handleNavigation"
      />

      <!-- Global Chemical Insight -->
      <ChemicalModal />
    </div>
  </TonConnectUIProvider>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import PhytoLab from './components/lab/PhytoLab.vue'
import ChemistryTab from './components/ChemistryTab.vue'
import EvolutionTab from './components/evolution/EvolutionTab.vue'
import GuideTab from './guide/GuideTab.vue'
import DnaMarket from './components/market/DnaMarket.vue'
import SocialHub from './components/social/SocialHub.vue'
import BottomNavigation from './components/layout/BottomNavigation.vue'
import ChemicalModal from './components/ui/ChemicalModal.vue'
import ToastHost from './components/ui/ToastHost.vue'
import { useStore } from './store/index.js'

import { TonConnectUIProvider } from '@townsquarelabs/ui-vue';

const store = useStore();
const currentPage = ref('lab');
const options = { manifestUrl: "https://flowercraft.vercel.app/tonconnect-manifest.json" };

const handleNavigation = (page: string) => {
  currentPage.value = page
}

onMounted(() => {
  store.syncData();
  store.fetchLeaderboard();
});
</script>

<style scoped>
.app {
  /* Strictly fixed height to avoid scrolling */
  @apply h-[100dvh] w-full flex flex-col overflow-hidden bg-void;
}

.main-content {
  /* Flex-1 fills the space between header/footer */
  @apply flex-1 relative overflow-hidden;
}
</style>
