<template>
  <Card variant="bordered" padding="sm">
    <ProgressBar
      label="HEALTH"
      :value="85"
      :max="100"
      color="green"
      show-percentage
    />
  </Card>
</template>

<script setup lang="ts">
import Card from '../ui/Card.vue'
import ProgressBar from '../ui/ProgressBar.vue'
</script>
