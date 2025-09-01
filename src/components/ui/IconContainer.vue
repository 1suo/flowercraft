<template>
  <div
    :class="[
      'icon-container',
      variantClasses,
      sizeClasses,
      glowEffect && 'glow',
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
    primary: 'bg-gradient-to-r from-primary-600 to-primary-500',
    secondary: 'bg-gradient-to-r from-purple-500 to-purple-600',
    accent: 'bg-gradient-to-r from-pink-500 to-pink-600',
    neutral: 'bg-dark-700'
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

const glowEffect = computed(() => {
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
  @apply rounded-lg flex items-center justify-center flex-shrink-0;
}

.glow-green {
  filter: drop-shadow(0 0 12px rgba(0, 255, 136, 0.4));
}

.glow-purple {
  filter: drop-shadow(0 0 12px rgba(102, 0, 255, 0.4));
}

.glow-pink {
  filter: drop-shadow(0 0 12px rgba(255, 0, 102, 0.3));
}
</style>
