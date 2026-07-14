<template>
  <button
    type="button"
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
    primary: 'border border-transparent bg-primary-500 text-dark-950 hover:bg-primary-400',
    secondary: 'border border-glass-border bg-dark-800 text-white hover:bg-dark-700',
    accent: 'border border-transparent bg-pink-500 text-white hover:bg-pink-400',
    danger: 'border border-red-400/25 bg-red-950/55 text-red-200 hover:bg-red-900/70',
    outline: 'border border-glass-border bg-dark-950 text-white hover:bg-dark-800',
    ghost: 'border border-transparent text-dark-200 hover:bg-dark-800 hover:text-white',
    glass: 'border border-glass-border bg-dark-900 text-white shadow-surface hover:bg-dark-800'
  }
  return variants[props.variant]
})

const sizeClasses = computed(() => {
  const sizes = {
    xs: 'min-h-8 px-2.5 py-1 text-[9px]',
    sm: 'min-h-9 px-3 py-1.5 text-[10px]',
    md: 'min-h-10 px-4 py-2.5 text-xs',
    lg: 'min-h-12 px-6 py-3 text-sm',
    icon: 'h-10 w-10 p-0 text-xs'
  }
  return sizes[props.size]
})

const isLoading = computed(() => props.loading || props.processing)
</script>

<style scoped>
.btn {
  @apply inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-sans font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void active:translate-y-px;
}

.disabled {
  @apply cursor-not-allowed opacity-35;
  transform: none !important;
}

.processing {
  @apply cursor-wait opacity-60;
  background-image: linear-gradient(to right, rgb(255 255 255 / .04), rgb(255 255 255 / .12));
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
