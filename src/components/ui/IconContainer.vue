<template>
  <div
    :class="[
      'icon-container',
      variantClasses,
      sizeClasses,
      className
    ]"
  >
    <slot />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  variant?: 'primary' | 'secondary' | 'accent' | 'neutral'
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'primary',
  size: 'md',
  className: ''
})

const variantClasses = computed(() => {
  const variants = {
    primary: 'border-primary-400/20 bg-primary-500 text-dark-950',
    secondary: 'border-purple-400/20 bg-purple-600 text-white',
    accent: 'border-pink-400/20 bg-pink-500 text-dark-950',
    neutral: 'border-glass-border bg-dark-700 text-white'
  }
  return variants[props.variant]
})

const sizeClasses = computed(() => {
  const sizes = {
    sm: 'w-8 h-8 text-sm',
    md: 'w-10 h-10 text-lg',
    lg: 'w-12 h-12 text-xl'
  }
  return sizes[props.size]
})

</script>

<style scoped>
.icon-container {
  @apply flex flex-shrink-0 items-center justify-center rounded-lg border;
}

</style>
