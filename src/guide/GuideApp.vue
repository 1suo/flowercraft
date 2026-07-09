<template>
  <main class="guide-app">
    <header class="guide-app-header">
      <div>
        <span class="guide-app-kicker">Flowercraft</span>
        <h1>Field Guide</h1>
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
</script>

<style scoped>
.guide-app {
  @apply h-[100dvh] w-full overflow-hidden bg-void text-white flex flex-col;
}

.guide-app-header {
  @apply h-16 shrink-0 border-b border-glass-border bg-glass-bg px-4 sm:px-6 flex items-center justify-between gap-4;
}

.guide-app-kicker {
  @apply block text-[9px] uppercase text-primary-500;
}

.guide-app-header h1 {
  @apply mt-1 text-sm uppercase text-white font-normal;
}

.guide-app-link {
  @apply rounded-lg border border-glass-border bg-white/5 px-3 py-2 text-[10px] uppercase text-dark-200 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70;
}

.guide-app-body {
  @apply min-h-0 flex-1 overflow-hidden;
}
</style>
