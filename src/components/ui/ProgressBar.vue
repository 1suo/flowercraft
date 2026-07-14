<template>
  <div class="progress-container">
    <div
      v-if="label"
      class="flex justify-between items-center mb-2"
    >
      <span class="text-label">{{ label }}</span>
      <span class="text-muted text-xs">{{ displayValue }}</span>
    </div>
    <div :class="['progress-bar', className]">
      <div
        :class="['progress-fill', colorClasses]"
        :style="{ width: `${percentage}%` }"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  value: number
  max?: number
  label?: string
  color?: 'green' | 'purple' | 'pink' | 'orange'
  showPercentage?: boolean
  className?: string
}

const props = withDefaults(defineProps<Props>(), {
  max: 100,
  color: 'green',
  showPercentage: true,
  className: ''
})

const percentage = computed(() => {
  if (!Number.isFinite(props.max) || props.max <= 0) return 0
  return Math.min(100, Math.max(0, (props.value / props.max) * 100))
})

const displayValue = computed(() => {
  if (props.showPercentage) {
    return `${Math.round(percentage.value)}%`
  }
  return `${props.value}/${props.max}`
})

const colorClasses = computed(() => {
  const colors = {
    green: 'bg-primary-500',
    purple: 'bg-purple-500',
    pink: 'bg-pink-500',
    orange: 'bg-orange-400'
  }
  return colors[props.color]
})
</script>

<style scoped>
.progress-container {
  @apply w-full;
}

.progress-bar {
  @apply h-1.5 w-full overflow-hidden rounded-full bg-dark-700;
}

.progress-fill {
  @apply h-full rounded-full transition-[width] duration-500 ease-out;
}
</style>
