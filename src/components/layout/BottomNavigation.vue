<template>
  <nav class="bottom-navigation">
    <button v-for="item in navItems" :key="item.id" type="button" class="nav-item" :class="{ active: activeId === item.id }" :data-onboarding-target="item.id === 'garden' ? 'garden-next' : undefined" :aria-current="activeId === item.id ? 'page' : undefined" @click="$emit('navigate', item.id)">
      <span class="nav-icon"><img v-if="item.brand" :src="designTokens.logo" alt="" aria-hidden="true" /><component :is="item.icon" v-else :size="18" /><LockKeyhole v-if="item.locked" class="lock" :size="9" /></span>
      <span class="nav-label">{{ item.label }}</span>
    </button>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Activity, BookOpen, Dna, FlaskConical, Flower2, LockKeyhole, ShoppingBag, Users } from 'lucide-vue-next';
import { designTokens } from '../../designTokens.js';
const props = defineProps<{ currentPage: string; devFeatures?: boolean; chemistryLocked?: boolean }>();
defineEmits<{ navigate: [page: string] }>();
const activeId = computed(() => props.currentPage === 'license' ? 'chemistry' : props.currentPage);
const navItems = computed(() => [
  { id: 'chain', label: 'CHAIN', icon: Dna, brand: false, locked: false },
  { id: 'garden', label: 'GARDEN', icon: Flower2, brand: false, locked: false },
  { id: 'lab', label: 'LAB', icon: null, brand: true, locked: false },
  ...(props.devFeatures ? [{ id: 'chemistry', label: 'CHEM', icon: FlaskConical, brand: false, locked: Boolean(props.chemistryLocked) }, { id: 'evolution', label: 'EVO', icon: Activity, brand: false, locked: false }, { id: 'guide', label: 'GUIDE', icon: BookOpen, brand: false, locked: false }] : []),
  { id: 'market', label: 'MARKET', icon: ShoppingBag, brand: false, locked: false },
  { id: 'social', label: 'HIVE', icon: Users, brand: false, locked: false },
]);
</script>

<style scoped>
.bottom-navigation { @apply relative z-[100] flex w-full shrink-0 items-start border-t border-glass-border bg-dark-950/95 px-2 pt-1.5 shadow-[0_-8px_28px_rgba(0,0,0,.18)] backdrop-blur-xl; height: calc(4.25rem + env(safe-area-inset-bottom)); padding-bottom: env(safe-area-inset-bottom); }
.nav-item { @apply relative flex h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg text-dark-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400/60; }
.nav-icon { @apply relative flex h-[18px] w-6 items-center justify-center; }
.nav-icon img { @apply h-6 w-6 max-w-none object-contain; }
.nav-item::before { content: ''; @apply absolute top-0 h-0.5 w-5 rounded-full bg-transparent; }
.nav-label { @apply font-sans text-[9px] font-semibold uppercase tracking-[0.04em] text-dark-500; }
.nav-item.active { @apply bg-dark-900 text-primary-300; }
.nav-item.active::before { @apply bg-primary-400; }
.nav-item.active .nav-label { @apply text-primary-300; }
.lock { @apply absolute -right-2 -top-1 text-orange-500; }
</style>
