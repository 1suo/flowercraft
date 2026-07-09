<template>
  <nav class="bottom-navigation">
    <button
      v-for="item in navItems"
      :key="item.id"
      :class="[
        'nav-item',
        { 'active': currentPage === item.id }
      ]"
      :aria-current="currentPage === item.id ? 'page' : undefined"
      @click="$emit('navigate', item.id)"
    >
      <component :is="item.icon" class="nav-icon" :size="18" />
      <span class="nav-label">{{ item.label }}</span>
    </button>
  </nav>
</template>

<script setup lang="ts">
import { Activity, BookOpen, FlaskConical, Leaf, ShoppingBag, Users } from 'lucide-vue-next'

interface NavItem {
  id: string
  label: string
  icon: any
}

interface Props {
  currentPage: string
}

defineProps<Props>()

defineEmits<{
  navigate: [page: string]
}>()

const navItems: NavItem[] = [
  { id: 'lab', label: 'LAB', icon: Leaf },
  { id: 'chemistry', label: 'CHEM', icon: FlaskConical },
  { id: 'evolution', label: 'EVO', icon: Activity },
  { id: 'guide', label: 'GUIDE', icon: BookOpen },
  { id: 'market', label: 'MARKET', icon: ShoppingBag },
  { id: 'social', label: 'SOCIAL', icon: Users }
]
</script>

<style scoped>
.bottom-navigation {
  /* Integrated into flex flow, no fixed positioning */
  @apply bg-substrate border-t border-membrane flex justify-around items-center h-16 px-4 w-full flex-shrink-0 relative z-[100];
}

.nav-item {
  @apply flex flex-1 min-w-0 flex-col items-center justify-center gap-1 h-12 px-1 sm:px-3 rounded-lg transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void;
}

.nav-icon {
  @apply text-dark-500 transition-colors;
}

.nav-label {
  @apply text-dark-400 text-[10px] font-mono font-normal leading-none;
}

.nav-item.active {
  @apply bg-white/5;
}

.nav-item.active .nav-icon,
.nav-item.active .nav-label {
  @apply text-primary-500;
}
</style>
