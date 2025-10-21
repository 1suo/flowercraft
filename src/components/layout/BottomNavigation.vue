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
  { id: 'social', label: 'SOCIAL' }
]
</script>

<style scoped>
.bottom-navigation {
  @apply fixed bottom-0 left-0 right-0 bg-substrate border-t border-membrane flex justify-around items-center h-16 px-4;
}

.nav-item {
  @apply flex items-center justify-center p-3 rounded-lg transition-all duration-200;
}

.nav-item:hover {
}

.nav-label {
  @apply text-dark-400 text-sm font-mono font-bold;
}

.nav-item.active .nav-label {
  @apply text-primary-500;
}

.nav-item.active {
}
</style>
