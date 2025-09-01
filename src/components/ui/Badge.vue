<template>
  <span
    :class="[
      'badge',
      variantClasses,
      sizeClasses,
      className
    ]"
  >
    <slot />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  variant?: 'common' | 'rare' | 'epic' | 'legendary' | 'default'
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'default',
  size: 'md',
  className: ''
})

const variantClasses = computed(() => {
  const variants = {
    common: 'text-primary-500',
    rare: 'text-orange-500',
    epic: 'text-purple-500',
    legendary: 'text-pink-500',
    default: 'text-dark-400'
  }
  return variants[props.variant]
})

const sizeClasses = computed(() => {
  const sizes = {
    sm: 'text-xs',
    md: 'text-sm',
    lg: 'text-base'
  }
  return sizes[props.size]
})
</script>

<style scoped>
.badge {
  @apply font-mono font-bold uppercase tracking-wider;
}
</style>
