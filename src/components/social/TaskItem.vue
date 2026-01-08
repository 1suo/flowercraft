<template>
  <div class="task-item">
    <div class="task-content">
      <!-- Task Info -->
      <div class="task-info">
        <h4 class="task-name">{{ task.name }}</h4>
        <div v-if="task.progress" class="task-progress">
          <span class="progress-text">Progress:</span>
          <span class="progress-numbers">{{ task.progress.current }}/{{ task.progress.total }}</span>
        </div>
      </div>
      
      <!-- Task Reward -->
      <div class="task-reward">
        <span class="reward-value">+{{ task.reward }}</span>
        <span v-if="task.completed" class="completion-check">✓</span>
        <Button
          v-else-if="task.claimable"
          variant="primary"
          size="sm"
          @click="$emit('claim', task.id)"
        >
          CLAIM
        </Button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import Button from '../ui/Button.vue'

interface Task {
  id: string
  name: string
  reward: number
  completed: boolean
  progress?: {
    current: number
    total: number
  }
  claimable?: boolean
}

interface Props {
  task: Task
}

defineProps<Props>()

defineEmits<{
  claim: [taskId: string]
}>()
</script>

<style scoped>
.task-item {
  @apply py-4;
}

.task-content {
  @apply flex items-center justify-between;
}

.task-info {
  @apply flex-1;
}

.task-name {
  @apply text-white font-mono text-sm;
}

.task-progress {
  @apply flex gap-2 mt-1;
}

.progress-text {
  @apply text-dark-400 text-xs font-mono;
}

.progress-numbers {
  @apply text-dark-400 text-xs font-mono;
}

.task-reward {
  @apply flex items-center gap-2;
}

.reward-value {
  @apply text-orange-500 font-mono font-normal text-sm;
}

.completion-check {
  @apply text-primary-500 font-mono text-sm;
}
</style>
