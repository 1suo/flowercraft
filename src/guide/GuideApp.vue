<template>
  <main class="guide-app">
    <header class="guide-app-header">
      <div class="guide-app-identity">
        <img :src="designTokens.logo" alt="" aria-hidden="true" />
        <div>
          <span class="guide-app-kicker">Edenica</span>
          <h1>Field Guide</h1>
        </div>
      </div>
      <a class="guide-app-link" href="/">Open app</a>
    </header>
    <div class="guide-app-body">
      <GuideView :title="guideTitle" :sections="guideSections" :highlights="guideHighlights" />
    </div>
  </main>
</template>

<script setup>
import GuideView from './GuideView.vue'
import { guideHighlights, guideSections, guideTitle } from './content.js'
import { designTokens } from '../designTokens.js'
</script>

<style scoped>
.guide-app {
  @apply h-[100dvh] w-full overflow-hidden bg-void text-white flex flex-col;
}

.guide-app-header {
  @apply shrink-0 border-b border-glass-border bg-dark-950/95 px-4 pb-2 sm:px-6 flex items-center justify-between gap-4; min-height: calc(4rem + env(safe-area-inset-top)); padding-top: calc(.5rem + env(safe-area-inset-top));
}

.guide-app-identity {
  @apply flex min-w-0 items-center gap-2;
}

.guide-app-identity img {
  @apply h-10 w-10 shrink-0 object-contain;
}

.guide-app-kicker {
  @apply block text-[9px] uppercase text-primary-500;
}

.guide-app-header h1 {
  @apply mt-1 text-sm uppercase text-white font-normal;
}

.guide-app-link {
  @apply min-h-10 rounded-lg border border-glass-border bg-dark-800 px-3 py-2 text-[10px] uppercase text-dark-200 transition-colors hover:bg-dark-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70;
}

.guide-app-body {
  @apply min-h-0 flex-1 overflow-hidden;
}
</style>
