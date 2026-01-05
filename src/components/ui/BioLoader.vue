<template>
  <svg class="bio-loader" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" :style="{ width: size, height: size }">
    <!-- Connecting Links (Base) -->
    <path d="M12 6 L17.2 15 L6.8 15 Z" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.2" stroke-linejoin="round" />
    
    <!-- Active Links (Drawing animation) -->
    <path d="M12 6 L17.2 15 L6.8 15 Z" stroke="currentColor" stroke-width="1.5" stroke-dasharray="34" stroke-dashoffset="34" stroke-linecap="round" stroke-linejoin="round" class="animate-draw" opacity="0.8" />

    <!-- Nodes -->
    <!-- Top -->
    <circle cx="12" cy="6" r="2" fill="currentColor" class="animate-pulse-1" opacity="0.4" />
    <!-- Right -->
    <circle cx="17.2" cy="15" r="2" fill="currentColor" class="animate-pulse-2" opacity="0.4" />
    <!-- Left -->
    <circle cx="6.8" cy="15" r="2" fill="currentColor" class="animate-pulse-3" opacity="0.4" />
  </svg>
</template>

<script setup>
defineProps({
  size: { type: String, default: '1.2em' }
});
</script>

<style scoped>
/* Sequential lighting of nodes */
.animate-pulse-1 { animation: node-pulse 2s ease-in-out infinite 0s; }
.animate-pulse-2 { animation: node-pulse 2s ease-in-out infinite 0.66s; }
.animate-pulse-3 { animation: node-pulse 2s ease-in-out infinite 1.33s; }

/* Drawing the bond cycle */
.animate-draw {
  animation: draw-bonds 2s ease-in-out infinite;
}

@keyframes node-pulse {
  0%, 100% { opacity: 0.4; transform: scale(1); }
  50% { opacity: 1; transform: scale(1.2); }
}

@keyframes draw-bonds {
  0% { stroke-dashoffset: 34; opacity: 0; }
  20% { opacity: 1; }
  80% { stroke-dashoffset: 0; opacity: 1; }
  100% { stroke-dashoffset: 0; opacity: 0; }
}

circle {
  transform-box: fill-box;
  transform-origin: center;
}
</style>
