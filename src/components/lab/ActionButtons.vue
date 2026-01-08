<template>
  <div class="action-buttons">
    <Button variant="primary" size="sm" @click="$emit('breed')">Breed</Button>
    <Button variant="accent" size="sm" @click="$emit('mutate')">Mutate</Button>
    <Button variant="secondary" size="sm" @click="$emit('mint')">Mint</Button>
    <Button variant="secondary" size="sm" @click="$emit('view-genotype')">DNA</Button>
    <Button variant="outline" size="sm" @click="$emit('random')">Random</Button>
  </div>
</template>

<script setup lang="ts">
import Button from '../ui/Button.vue';

defineEmits(['breed', 'mutate', 'mint', 'random', 'view-genotype']);
</script>

<style scoped>
.action-buttons {
  @apply flex gap-2 justify-around;
}

.breed-button {
  @apply flex-1 h-12 flex flex-col items-center justify-center;
}

.mutate-button {
  @apply w-12 h-12 flex flex-col items-center justify-center;
}

.button-icon {
  @apply text-sm;
}

.button-text {
  @apply font-mono font-normal text-xs;
}

.button-subtitle {
  @apply font-mono text-xs opacity-80;
}
</style>
