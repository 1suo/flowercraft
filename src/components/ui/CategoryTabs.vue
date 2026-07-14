<template>
  <div class="category-tabs fc-segmented" :style="{ '--tab-count': tabs.length }">
    <button
      v-for="(tab, index) in tabs"
      :key="index"
      type="button"
      :class="['tab-button', { active: activeTab === tab.id }]"
      :aria-pressed="activeTab === tab.id"
      @click="$emit('update:activeTab', tab.id)"
    >
      {{ tab.title }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { defineProps, defineEmits } from 'vue'

interface Tab {
  id: string
  title: string
}

interface Props {
  tabs: Tab[]
  activeTab: string
}

defineProps<Props>()
defineEmits(['update:activeTab'])
</script>

<style scoped>
.category-tabs {
  @apply sticky top-0 z-20 grid w-full;
  grid-template-columns: repeat(var(--tab-count), minmax(0, 1fr));
}

.tab-button {
  @apply min-w-0 truncate;
}

.tab-button.active {
  @apply bg-dark-700 text-white;
}
</style>
