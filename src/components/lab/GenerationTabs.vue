<template>
  <div class="flex justify-center items-center space-x-2">
    <button class="gen-button">GARD</button>
    <button class="gen-button">GEN 1</button>
    <button class="gen-button active">MINT</button>
    <button class="gen-button">GEN 3</button>
    <button class="gen-button">RAND</button>
  </div>
</template>

<script>
export default {
  name: 'GenerationTabs',
};
</script>

<style scoped>
.gen-button {
  @apply bg-gray-800 text-white rounded-lg px-4 py-2 text-sm;
}
.gen-button.active {
  @apply bg-purple-600;
}
</style>
