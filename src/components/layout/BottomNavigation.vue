<template>
  <nav class="bottom-navigation">
    <button v-for="item in navItems" :key="item.id" class="nav-item" :class="{ active: activeId === item.id }" @click="$emit('navigate', item.id)">
      <span class="relative"><component :is="item.icon" :size="18" /><LockKeyhole v-if="item.locked" class="lock" :size="9" /></span>
      <span class="nav-label">{{ item.label }}</span>
    </button>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Activity, BookOpen, Dna, Flower2, Leaf, LockKeyhole, ShoppingBag, Users } from 'lucide-vue-next';
const props = defineProps<{ currentPage: string; devFeatures?: boolean; chemistryLocked?: boolean }>();
defineEmits<{ navigate: [page: string] }>();
const activeId = computed(() => props.currentPage === 'license' ? 'chemistry' : props.currentPage);
const navItems = computed(() => [
  { id: 'chain', label: 'CHAIN', icon: Dna, locked: false },
  { id: 'garden', label: 'GARDEN', icon: Flower2, locked: false },
  { id: 'lab', label: 'LAB', icon: Leaf, locked: false },
  ...(props.devFeatures ? [{ id: 'evolution', label: 'EVO', icon: Activity, locked: false }, { id: 'guide', label: 'GUIDE', icon: BookOpen, locked: false }] : []),
  { id: 'market', label: 'MARKET', icon: ShoppingBag, locked: false },
  { id: 'social', label: 'HIVE', icon: Users, locked: false },
]);
</script>

<style scoped>
.bottom-navigation { @apply bg-substrate border-t border-membrane flex items-center h-16 px-2 w-full shrink-0 relative z-[100]; }
.nav-item { @apply flex flex-1 min-w-0 flex-col items-center justify-center gap-1 h-12 rounded-lg text-dark-500 transition-colors; }
.nav-label { @apply text-dark-400 text-[9px] font-mono; }
.nav-item.active { @apply bg-white/5 text-primary-500; }
.nav-item.active .nav-label { @apply text-primary-500; }
.lock { @apply absolute -right-2 -top-1 text-orange-500; }
</style>
