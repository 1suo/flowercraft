<template>
  <div class="category-tabs">
    <button
      v-for="(tab, index) in tabs"
      :key="index"
      :class="['tab-button', { active: activeTab === tab.id }]"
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
  @apply flex gap-2;
}

.tab-button {
  @apply flex-1 p-2 bg-void rounded-lg flex flex-col items-center justify-center transition-colors duration-200;
  @apply font-mono font-normal text-sm text-dark-400;
  border: 1px solid var(--tw-color-membrane);
}

.tab-button.active {
  @apply bg-substrate text-white;
  border-color: var(--tw-color-membrane);
}

.tab-button:hover {
  @apply bg-void;
  border: 1px solid var(--tw-color-membrane);
}
</style>
