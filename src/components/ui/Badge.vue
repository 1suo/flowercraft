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
    common: 'text-primary-500',
    rare: 'text-orange-500',
    epic: 'text-purple-500',
    legendary: 'text-pink-500',
    default: 'text-gray-400',
    glass: 'bg-white/5 border border-white/10 px-2 py-0.5 rounded-full text-white backdrop-blur-sm'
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
  @apply font-mono font-black capitalize tracking-widest;
}
</style>