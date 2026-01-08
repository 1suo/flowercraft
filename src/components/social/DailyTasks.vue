<template>
  <Card variant="glow" padding="md">
    <div class="daily-tasks-section">
      <h3 class="section-title">DAILY.TASKS</h3>
      
      <div class="tasks-list">
        <TaskItem
          v-for="task in store.dailyTasks"
          :key="task.id"
          :task="task"
          @claim="handleClaim"
        />
      </div>
    </div>
  </Card>
</template>

<script setup lang="ts">
import { useStore } from '../../store/index.js';
import Card from '../ui/Card.vue';
import TaskItem from './TaskItem.vue';

const store = useStore();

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



const handleClaim = (taskId: string) => {
  console.log(`Claiming reward for task: ${taskId}`)
}
</script>

<style scoped>
.daily-tasks-section {
  @apply space-y-4;
}

.section-title {
  @apply text-orange-500 font-mono font-normal text-sm;
}

.tasks-list {
  @apply space-y-0 divide-y divide-gray-600;
}
</style>
