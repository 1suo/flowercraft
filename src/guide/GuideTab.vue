<template>
  <div class="guide-tab">
    <AppHeader icon="G" title="Guide" subtitle="Chemistry, ontogenesis, evolution, application" />
    <div class="guide-tab-body">
      <GuideView :title="guideTitle" :sections="guideSections" :highlights="guideHighlights" />
    </div>
  </div>
</template>

<script setup>
import AppHeader from '../components/layout/AppHeader.vue'
import GuideView from './GuideView.vue'
import { guideHighlights, guideSections, guideTitle } from './content.js'
</script>

<style scoped>
.guide-tab {
  @apply h-full flex flex-col overflow-hidden bg-void;
}

.guide-tab-body {
  @apply min-h-0 flex-1 overflow-hidden;
}
</style>
