<template>
  <div class="wiki-tab">
    <AppHeader icon="W" title="Wiki" subtitle="Concepts, mechanics, and systems reference" />
    <div class="wiki-tab-body">
      <WikiView :sections="wikiSections" :highlights="wikiHighlights" />
    </div>
  </div>
</template>

<script setup>
import AppHeader from '../components/layout/AppHeader.vue'
import WikiView from './WikiView.vue'
import { wikiHighlights, wikiSections } from './content.js'
</script>

<style scoped>
.wiki-tab {
  @apply h-full flex flex-col overflow-hidden bg-void;
}

.wiki-tab-body {
  @apply min-h-0 flex-1 overflow-hidden;
}
</style>
