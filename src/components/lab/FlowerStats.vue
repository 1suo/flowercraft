<template>
  <div class="flex justify-around bg-gray-900 rounded-lg p-3">
    <div class="stat-item">
      <span class="text-gray-400">Mutation</span>
      <span class="font-bold">12%</span>
    </div>
    <div class="stat-item">
      <span class="text-gray-400">Spread</span>
      <span class="font-bold">80%</span>
    </div>
    <div class="stat-item">
      <span class="text-gray-400">Vertices</span>
      <span class="font-bold">822</span>
    </div>
  </div>
</template>

<script>
export default {
  name: 'FlowerStats',
};
</script>

<style scoped>
.stat-item {
  @apply flex flex-col items-center text-sm;
}
</style>
