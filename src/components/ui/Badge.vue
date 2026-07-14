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
  variant?: 'common' | 'rare' | 'epic' | 'legendary' | 'default' | 'glass'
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
    common: 'border-primary-400/20 bg-primary-500/10 text-primary-300',
    rare: 'border-orange-400/20 bg-orange-500/10 text-orange-300',
    epic: 'border-purple-400/20 bg-purple-500/10 text-purple-200',
    legendary: 'border-pink-400/20 bg-pink-500/10 text-pink-200',
    default: 'border-glass-border bg-dark-800 text-dark-300',
    glass: 'border-glass-border bg-dark-800 text-white'
  }
  return variants[props.variant]
})

const sizeClasses = computed(() => {
  const sizes = {
    sm: 'text-[8px]',
    md: 'text-[10px]',
    lg: 'text-xs'
  }
  return sizes[props.size]
})
</script>

<style scoped>
.badge {
  @apply inline-flex items-center rounded-full border px-2 py-0.5 font-mono font-medium;
}
</style>
