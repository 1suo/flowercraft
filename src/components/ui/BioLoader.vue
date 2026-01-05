<template>
  <svg class="bio-loader" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <g class="animate-spin-slow origin-center">
      <!-- Bonds -->
      <line x1="12" y1="12" x2="19" y2="8" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
      <line x1="12" y1="12" x2="5" y2="8" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
      <line x1="12" y1="12" x2="12" y2="20" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />

      <!-- Atom 1 (Top Right - Purple) -->
      <circle cx="19" cy="8" r="3" class="fill-purple-500">
        <animate attributeName="r" values="3;3.5;3" dur="1.5s" repeatCount="indefinite" begin="0s" />
      </circle>

      <!-- Atom 2 (Top Left - Pink) -->
      <circle cx="5" cy="8" r="3" class="fill-pink-500">
        <animate attributeName="r" values="3;3.5;3" dur="1.5s" repeatCount="indefinite" begin="0.5s" />
      </circle>

      <!-- Atom 3 (Bottom - Primary/Green) -->
      <circle cx="12" cy="20" r="4" class="fill-primary-500">
        <animate attributeName="r" values="4;4.5;4" dur="1.5s" repeatCount="indefinite" begin="1s" />
      </circle>
      
      <!-- Central Hub (Ghost/Nucleus - White) -->
      <circle cx="12" cy="12" r="1.5" class="fill-white opacity-20" />
    </g>
  </svg>
</template>

<style scoped>
.origin-center {
  transform-origin: 12px 12px;
}
.animate-spin-slow {
  animation: spin 3s linear infinite;
}
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
</style>