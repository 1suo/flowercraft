<template>
  <div
    :class="[
      'card',
      variantClasses,
      paddingClasses,
      className
    ]"
  >
    <slot />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  variant?: 'default' | 'bordered' | 'glow' | 'glass'
  padding?: 'none' | 'sm' | 'md' | 'lg'
  className?: string
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'glass', // Set default to glass
  padding: 'md',
  className: ''
})

const variantClasses = computed(() => {
  const variants = {
    default: 'bg-substrate',
    bordered: 'bg-substrate border border-membrane',
    glow: 'bg-substrate border border-membrane shadow-glass',
    glass: 'bg-glass-bg border border-glass-border backdrop-blur-glass shadow-glass'
  }
  return variants[props.variant]
})

const paddingClasses = computed(() => {
  const paddings = {
    none: '',
    sm: 'p-3',
    md: 'p-4',
    lg: 'p-6'
  }
  return paddings[props.padding]
})
</script>

<style scoped>
.card {
  @apply rounded-lg transition-all duration-300;
}
</style>
