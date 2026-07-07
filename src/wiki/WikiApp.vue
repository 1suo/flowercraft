<template>
  <main class="wiki-app">
    <header class="wiki-app-header">
      <div>
        <span class="wiki-app-kicker">Flowercraft</span>
        <h1>Project Wiki</h1>
      </div>
      <a class="wiki-app-link" href="/">Open app</a>
    </header>
    <div class="wiki-app-body">
      <WikiView :sections="wikiSections" :highlights="wikiHighlights" />
    </div>
  </main>
</template>

<script setup>
import WikiView from './WikiView.vue'
import { wikiHighlights, wikiSections } from './content.js'
</script>

<style scoped>
.wiki-app {
  @apply h-[100dvh] w-full overflow-hidden bg-void text-white flex flex-col;
}

.wiki-app-header {
  @apply h-16 shrink-0 border-b border-glass-border bg-glass-bg px-4 sm:px-6 flex items-center justify-between gap-4;
}

.wiki-app-kicker {
  @apply block text-[9px] uppercase text-primary-500;
}

.wiki-app-header h1 {
  @apply mt-1 text-sm uppercase text-white font-normal;
}

.wiki-app-link {
  @apply rounded-lg border border-glass-border bg-white/5 px-3 py-2 text-[10px] uppercase text-dark-200 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70;
}

.wiki-app-body {
  @apply min-h-0 flex-1 overflow-hidden;
}
</style>
