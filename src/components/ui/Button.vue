<template>
  <button
    :class="[
      'btn',
      variantClasses,
      sizeClasses,
      { 'processing': processing },
      { 'disabled': disabled && !processing },
      className
    ]"
    :disabled="disabled || processing"
    @click="$emit('click', $event)"
  >
    <slot />
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  variant?: 'primary' | 'secondary' | 'accent' | 'outline' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
  disabled?: boolean
  processing?: boolean
  className?: string
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'primary',
  size: 'md',
  disabled: false,
  processing: false,
  className: ''
})

defineEmits<{
  click: [event: MouseEvent]
}>()

const variantClasses = computed(() => {
  const variants = {
    primary: 'bg-gradient-to-r from-primary-600 to-primary-500 text-dark-950 shadow-glow-green hover:scale-105',
    secondary: 'bg-gradient-to-r from-purple-500 to-purple-600 text-white shadow-glow-purple hover:scale-105',
    accent: 'bg-gradient-to-r from-pink-500 to-pink-600 text-white shadow-glow-pink hover:scale-105',
    outline: 'border border-membrane text-white hover:bg-dark-850',
    ghost: 'text-white hover:bg-dark-850'
  }
  return variants[props.variant]
})

const sizeClasses = computed(() => {
  const sizes = {
    sm: 'px-3 py-2 text-xs',
    md: 'px-6 py-3 text-sm',
    lg: 'px-8 py-4 text-base'
  }
  return sizes[props.size]
})
</script>

<style scoped>
.btn {
  @apply font-mono font-bold rounded-lg transition-all duration-200 inline-flex items-center justify-center ;
}

.disabled {
  background-color: #3a3a3a;
  border-color: #333333;
  color: #333333;
  cursor: not-allowed;
  box-shadow: none;
  transform: none;
}

.processing {
  color: #666666;
  border-color: transparent;
  cursor: wait;
  box-shadow: none;
  transform: none;
  background-image: linear-gradient(to right, #1a1a1a, #333333);
  background-size: 200% 100%;
  animation: processing-animation 2s infinite linear;
}

@keyframes processing-animation {
  from {
    background-position: 100% 0;
  }
  to {
    background-position: -100% 0;
  }
}
</style>
