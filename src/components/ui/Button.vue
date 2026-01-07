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
  variant?: 'primary' | 'secondary' | 'accent' | 'outline' | 'ghost' | 'glass'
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
    primary: 'bg-primary-500 text-dark-950 shadow-glow-green hover:brightness-110 active:scale-95',
    secondary: 'bg-purple-500 text-white shadow-glow-purple hover:brightness-110 active:scale-95',
    accent: 'bg-pink-500 text-white shadow-glow-pink hover:brightness-110 active:scale-95',
    outline: 'border border-glass-border text-white hover:bg-white/10 active:scale-95',
    ghost: 'text-white hover:bg-white/5 active:scale-95',
    glass: 'bg-glass-bg border border-glass-border backdrop-blur-glass text-white hover:bg-white/10 active:scale-95 shadow-glass'
  }
  return variants[props.variant]
})

const sizeClasses = computed(() => {
  const sizes = {
    sm: 'px-3 py-1.5 text-[10px]',
    md: 'px-5 py-2.5 text-xs',
    lg: 'px-8 py-4 text-sm'
  }
  return sizes[props.size]
})
</script>

<style scoped>
.btn {
  @apply font-mono font-black capitalize tracking-widest rounded-xl transition-all duration-200 inline-flex items-center justify-center ;
}

.disabled {
  @apply opacity-30 grayscale cursor-not-allowed;
  transform: none !important;
}

.processing {
  @apply cursor-wait grayscale opacity-50;
  background-image: linear-gradient(to right, rgba(255,255,255,0.1), rgba(255,255,255,0.2));
  background-size: 200% 100%;
  animation: processing-animation 2s infinite linear;
}

@keyframes processing-animation {
  from { background-position: 100% 0; }
  to { background-position: -100% 0; }
}
</style>