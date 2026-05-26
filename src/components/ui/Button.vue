<template>
  <button
    :class="[
      'btn',
      variantClasses,
      sizeClasses,
      { 'processing': isLoading },
      { 'disabled': disabled && !isLoading },
      { 'w-full': block },
      className
    ]"
    :disabled="disabled || isLoading"
    :aria-label="ariaLabel"
    :aria-busy="isLoading"
    @click="$emit('click', $event)"
  >
    <span v-if="isLoading" class="spinner" aria-hidden="true"></span>
    <span v-else-if="$slots.icon" class="btn-icon" aria-hidden="true">
      <slot name="icon" />
    </span>
    <slot />
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  variant?: 'primary' | 'secondary' | 'accent' | 'outline' | 'ghost' | 'glass' | 'danger'
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'icon'
  disabled?: boolean
  processing?: boolean
  loading?: boolean
  block?: boolean
  ariaLabel?: string
  className?: string
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'primary',
  size: 'md',
  disabled: false,
  processing: false,
  loading: false,
  block: false,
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
    danger: 'bg-red-500/15 border border-red-500/30 text-red-300 hover:bg-red-500/25 active:scale-95',
    outline: 'border border-glass-border text-white hover:bg-white/10 active:scale-95',
    ghost: 'text-white hover:bg-white/5 active:scale-95',
    glass: 'bg-glass-bg border border-glass-border backdrop-blur-glass text-white hover:bg-white/10 active:scale-95 shadow-glass'
  }
  return variants[props.variant]
})

const sizeClasses = computed(() => {
  const sizes = {
    xs: 'px-2.5 py-1 text-[9px]',
    sm: 'px-3 py-1.5 text-[10px]',
    md: 'px-5 py-2.5 text-xs',
    lg: 'px-8 py-4 text-sm',
    icon: 'w-9 h-9 p-0 text-xs'
  }
  return sizes[props.size]
})

const isLoading = computed(() => props.loading || props.processing)
</script>

<style scoped>
.btn {
  @apply font-mono font-normal capitalize rounded-lg transition-all duration-200 inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void whitespace-nowrap;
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

.btn-icon {
  @apply inline-flex items-center justify-center;
}

.spinner {
  @apply inline-block w-3.5 h-3.5 rounded-full border border-current border-t-transparent animate-spin;
}

@keyframes processing-animation {
  from { background-position: 100% 0; }
  to { background-position: -100% 0; }
}
</style>
