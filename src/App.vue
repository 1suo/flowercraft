<template>
  <TonConnectUIProvider :options="options">
    <div class="app">
      <!-- <AppHeader :icon="currentPage.charAt(0).toUpperCase()" /> -->
      <!-- Main Content -->
      <main class="main-content">
        <PhytoLab v-if="currentPage === 'lab'" />
        <ChemistryTab v-else-if="currentPage === 'chemistry'" />
        <DnaMarket v-else-if="currentPage === 'market'" />
        <SocialHub v-else-if="currentPage === 'social'" />
      </main>
      
      <!-- Bottom Navigation -->
      <BottomNavigation
        :current-page="currentPage"
        @navigate="handleNavigation"
      />
    </div>
  </TonConnectUIProvider>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import AppHeader from './components/layout/AppHeader.vue'
import PhytoLab from './components/lab/PhytoLab.vue'
import LabTab from './components/LabTab.vue'
import ChemistryTab from './components/ChemistryTab.vue'
import DnaMarket from './components/market/DnaMarket.vue'
import SocialHub from './components/social/SocialHub.vue'
import BottomNavigation from './components/layout/BottomNavigation.vue'

import { TonConnectUIProvider } from '@townsquarelabs/ui-vue';

const currentPage = ref('lab');
const options = { manifestUrl: "https://flowercraft.vercel.app/tonconnect-manifest.json" };

const handleNavigation = (page: string) => {
  currentPage.value = page
}
</script>

<style scoped>
.app {
  @apply h-screen flex flex-col overflow-hidden bg-gradient-to-b from-dark-950 to-substrate;
}

.main-content {
  @apply flex-1 overflow-hidden;
}
</style>
