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
  variant: 'default',
  padding: 'md',
  className: ''
})

const variantClasses = computed(() => {
  const variants = {
    default: 'border border-glass-border bg-dark-900',
    bordered: 'border border-glass-border bg-dark-950',
    glow: 'border border-glass-border bg-dark-900 shadow-surface',
    glass: 'border border-glass-border bg-dark-950/95 shadow-surface'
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
  @apply rounded-xl;
}
</style>
