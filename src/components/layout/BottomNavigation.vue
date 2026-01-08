<template>
  <nav class="bottom-navigation">
    <button
      v-for="item in navItems"
      :key="item.id"
      :class="[
        'nav-item',
        { 'active': currentPage === item.id }
      ]"
      @click="$emit('navigate', item.id)"
    >
      <span class="nav-label">{{ item.label }}</span>
    </button>
  </nav>
</template>

<script setup lang="ts">
interface NavItem {
  id: string
  label: string
}

interface Props {
  currentPage: string
}

defineProps<Props>()

defineEmits<{
  navigate: [page: string]
}>()

const navItems: NavItem[] = [
  { id: 'lab', label: 'LAB' },
  { id: 'chemistry', label: 'CHEM' },
  { id: 'market', label: 'MARKET' },
  { id: 'social', label: 'SOCIAL' },
  { id: 'debug', label: 'DEBUG' }
]
</script>

<style scoped>
.bottom-navigation {
  /* Integrated into flex flow, no fixed positioning */
  @apply bg-substrate border-t border-membrane flex justify-around items-center h-16 px-4 w-full flex-shrink-0 relative z-[100];
}

.nav-item {
  @apply flex items-center justify-center p-3 rounded-lg transition-all duration-200;
}

.nav-label {
  @apply text-dark-400 text-sm font-mono font-normal;
}

.nav-item.active .nav-label {
  @apply text-primary-500;
}
</style>