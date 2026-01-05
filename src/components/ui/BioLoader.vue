<template>
  <svg class="bio-loader animate-spin-slow" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <!-- Central Nucleus (Pulsing) -->
    <circle cx="12" cy="12" r="4" fill="currentColor" class="origin-center">
      <animate attributeName="r" values="4;5;4" dur="2s" repeatCount="indefinite" />
      <animate attributeName="opacity" values="0.8;1;0.8" dur="2s" repeatCount="indefinite" />
    </circle>
    
    <!-- Orbiting 'Electron' 1 -->
    <g class="origin-center animate-spin">
       <circle cx="12" cy="2" r="2" fill="currentColor" />
    </g>
    
    <!-- Orbiting 'Electron' 2 (Offset) -->
    <g class="origin-center animate-spin-reverse" style="transform-origin: 12px 12px;">
       <circle cx="12" cy="22" r="1.5" fill="currentColor" opacity="0.7" />
    </g>
  </svg>
</template>

<style scoped>
.origin-center {
  transform-origin: center;
}
.animate-spin-slow {
  animation: spin 8s linear infinite;
}
.animate-spin-reverse {
  animation: spin-reverse 3s linear infinite;
}
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@keyframes spin-reverse {
  from { transform: rotate(360deg); }
  to { transform: rotate(0deg); }
}
</style>
