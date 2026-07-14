<template>
  <div
    :class="[
      'icon-container',
      variantClasses,
      sizeClasses,
      glowClass && 'glow',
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
  glowEffect?: boolean
  className?: string
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'primary',
  size: 'md',
  glowEffect: false,
  className: ''
})

const variantClasses = computed(() => {
  const variants = {
    primary: 'border-primary-400/20 bg-primary-500 text-dark-950',
    secondary: 'border-purple-400/20 bg-purple-500 text-white',
    accent: 'border-pink-400/20 bg-pink-500 text-white',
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

const glowClass = computed(() => {
  if (!props.glowEffect) return ''
  
  const glows = {
    primary: 'glow-green',
    secondary: 'glow-purple',
    accent: 'glow-pink',
    neutral: ''
  }
  return glows[props.variant]
})
</script>

<style scoped>
.icon-container {
  @apply flex flex-shrink-0 items-center justify-center rounded-lg border;
}

.glow-green {
  box-shadow: 0 0 0 3px rgb(145 211 79 / .1);
}

.glow-purple {
  box-shadow: 0 0 0 3px rgb(139 124 246 / .1);
}

.glow-pink {
  box-shadow: 0 0 0 3px rgb(230 111 151 / .1);
}
</style>
