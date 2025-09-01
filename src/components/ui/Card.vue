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
  variant?: 'default' | 'bordered' | 'glow'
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
    default: 'bg-dark-850',
    bordered: 'bg-dark-850 border border-membrane',
    glow: 'bg-gradient-to-br from-dark-850 to-dark-900 border border-membrane backdrop-blur-sm'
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
  @apply rounded-lg;
}
</style>
