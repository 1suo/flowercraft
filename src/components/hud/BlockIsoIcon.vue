<template>
  <!-- Crisp illustrated isometric SVG icons matching Edenica Solar Lithic & Obsidian Luxe themes -->
  <svg
    viewBox="0 0 64 56"
    :class="sizeClass"
    class="overflow-visible shrink-0"
    aria-hidden="true"
  >
    <!-- OPEN TERRACE / PLAZA -->
    <g v-if="type === 'plaza'">
      <polygon points="32,16 54,27 32,38 10,27" fill="#ebe0ca" stroke="#b5966b" stroke-width="1.2" />
      <polygon points="10,27 32,38 32,46 10,35" fill="#d3bc96" stroke="#a98a5e" stroke-width="1" />
      <polygon points="54,27 32,38 32,46 54,35" fill="#e2cda9" stroke="#a98a5e" stroke-width="1" />
      <line x1="21" y1="21.5" x2="43" y2="32.5" stroke="#c8ab80" stroke-width="1" stroke-dasharray="2 2" />
      <line x1="43" y1="21.5" x2="21" y2="32.5" stroke="#c8ab80" stroke-width="1" stroke-dasharray="2 2" />
    </g>

    <!-- PILLAR -->
    <g v-else-if="type === 'pillar'">
      <polygon points="32,46 20,40 32,34 44,40" fill="#d7be96" />
      <rect x="26" y="16" width="12" height="24" rx="2" fill="#e8d6b7" stroke="#b5966b" stroke-width="1.2" />
      <line x1="30" y1="18" x2="30" y2="38" stroke="#c8ab80" stroke-width="1" />
      <line x1="34" y1="18" x2="34" y2="38" stroke="#c8ab80" stroke-width="1" />
      <polygon points="32,18 19,12 32,6 45,12" fill="#efe2ca" stroke="#b5966b" stroke-width="1.2" />
      <polygon points="19,12 32,18 32,21 19,15" fill="#c46d52" />
      <polygon points="45,12 32,18 32,21 45,15" fill="#ad593f" />
    </g>

    <!-- AQUEDUCT -->
    <g v-else-if="type === 'aqueduct'">
      <polygon points="12,34 26,42 26,28 12,20" fill="#d3b78e" stroke="#a98a5e" stroke-width="1" />
      <polygon points="26,42 52,28 52,14 26,28" fill="#e5d0ae" stroke="#a98a5e" stroke-width="1" />
      <ellipse cx="33" cy="34" rx="4.5" ry="6.5" fill="#b6976c" />
      <ellipse cx="44" cy="28" rx="4.5" ry="6.5" fill="#b6976c" />
      <polygon points="14,19 39,6 50,12 25,25" fill="#53b3bd" />
      <polyline points="12,20 38,6" stroke="#f3e6cf" stroke-width="2.5" stroke-linecap="round" />
      <polyline points="26,27 52,13" stroke="#c46d52" stroke-width="2.5" stroke-linecap="round" />
    </g>

    <!-- PALM GROVE -->
    <g v-else-if="type === 'grove'">
      <ellipse cx="32" cy="44" rx="18" ry="6" fill="#d9c39e" />
      <ellipse cx="32" cy="43.5" rx="13" ry="4" fill="#6d5239" />
      <!-- Left palm -->
      <path d="M27,43 Q23,31 21,21" fill="none" stroke="#8a5a36" stroke-width="3.2" stroke-linecap="round" />
      <path d="M21,21 Q11,17 9,23" fill="none" stroke="#3e8445" stroke-width="2.8" stroke-linecap="round" />
      <path d="M21,21 Q13,11 19,10" fill="none" stroke="#4d9952" stroke-width="2.8" stroke-linecap="round" />
      <path d="M21,21 Q27,11 31,16" fill="none" stroke="#3e8445" stroke-width="2.8" stroke-linecap="round" />
      <path d="M21,21 Q28,19 29,25" fill="none" stroke="#56a65b" stroke-width="2.4" stroke-linecap="round" />
      <!-- Right palm -->
      <path d="M36,43 Q40,34 43,26" fill="none" stroke="#8a5a36" stroke-width="2.8" stroke-linecap="round" />
      <path d="M43,26 Q35,21 34,27" fill="none" stroke="#4d9952" stroke-width="2.5" stroke-linecap="round" />
      <path d="M43,26 Q44,16 51,18" fill="none" stroke="#3e8445" stroke-width="2.5" stroke-linecap="round" />
      <path d="M43,26 Q52,22 54,28" fill="none" stroke="#56a65b" stroke-width="2.5" stroke-linecap="round" />
    </g>

    <!-- SLUICE -->
    <g v-else-if="type === 'sluice'">
      <polygon points="20,20 36,12 50,19 34,27" fill="#e6d2b2" stroke="#ad8e63" stroke-width="1" />
      <polygon points="24,20 37,14 45,18 32,24" fill="#53b3bd" />
      <polygon points="25,23 33,27 33,44 25,40" fill="#59bac4" />
      <polygon points="14,39 28,47 42,40 28,32" fill="#4aa6b0" />
      <line x1="27" y1="26" x2="27" y2="41" stroke="#e9fbfc" stroke-width="1.4" stroke-dasharray="3 2" />
      <line x1="30.5" y1="28" x2="30.5" y2="43" stroke="#e9fbfc" stroke-width="1.4" stroke-dasharray="3 2" />
    </g>

    <!-- STAIRWAY -->
    <g v-else-if="type === 'stair'">
      <polygon points="14,39 28,46 48,26 34,19" fill="#e6d2b1" stroke="#aa8b60" stroke-width="1.2" />
      <line x1="18" y1="35" x2="32" y2="42" stroke="#b39266" stroke-width="1.4" />
      <line x1="23" y1="30" x2="37" y2="37" stroke="#b39266" stroke-width="1.4" />
      <line x1="28" y1="25" x2="42" y2="32" stroke="#b39266" stroke-width="1.4" />
      <line x1="14" y1="38" x2="34" y2="18" stroke="#c46d52" stroke-width="2.6" stroke-linecap="round" />
      <line x1="28" y1="45" x2="48" y2="25" stroke="#c46d52" stroke-width="2.6" stroke-linecap="round" />
    </g>

    <!-- CANAL -->
    <g v-else-if="type === 'canal'">
      <polygon points="32,14 52,24 32,34 12,24" fill="#c46d52" />
      <polygon points="32,17 48,25 32,33 16,25" fill="#52b3bd" />
      <polygon points="12,24 32,34 32,43 12,33" fill="#d8c19c" />
      <polygon points="52,24 32,34 32,43 52,33" fill="#e7d4b5" />
    </g>

    <!-- APIARY -->
    <g v-else-if="type === 'apiary'">
      <polygon points="32,48 16,40 32,32 48,40" fill="#d8c19c" stroke="#aa8a5d" stroke-width="1" />
      <rect x="21" y="20" width="22" height="19" rx="2" fill="#d6a04e" stroke="#8a5f22" stroke-width="1.2" />
      <line x1="23" y1="26" x2="41" y2="26" stroke="#5c3e14" stroke-width="2" />
      <line x1="23" y1="32" x2="41" y2="32" stroke="#5c3e14" stroke-width="2" />
      <polygon points="32,10 18,19 46,19" fill="#c46d52" stroke="#8a442d" stroke-width="1" />
    </g>

    <!-- PAVILION -->
    <g v-else-if="type === 'pavilion'">
      <polygon points="32,47 14,38 32,29 50,38" fill="#dfd0b6" stroke="#b39468" stroke-width="1" />
      <rect x="19" y="20" width="4" height="17" fill="#efe2ca" stroke="#b39468" stroke-width="0.8" />
      <rect x="41" y="20" width="4" height="17" fill="#efe2ca" stroke="#b39468" stroke-width="0.8" />
      <rect x="30" y="25" width="4" height="17" fill="#efe2ca" stroke="#b39468" stroke-width="0.8" />
      <polygon points="32,24 13,15 32,6 51,15" fill="#f3e7d1" stroke="#b39468" stroke-width="1.2" />
      <polygon points="13,15 32,24 32,27 13,18" fill="#c46d52" />
      <polygon points="51,15 32,24 32,27 51,18" fill="#a8563c" />
    </g>

    <!-- SHRINE -->
    <g v-else-if="type === 'shrine'">
      <rect x="18" y="18" width="28" height="22" rx="2" fill="#e3cfa9" stroke="#aa8a5d" stroke-width="1.2" />
      <rect x="27" y="24" width="10" height="16" fill="#f5b95f" />
      <rect x="15" y="12" width="34" height="7" rx="1.5" fill="#c46d52" />
      <rect x="24" y="40" width="16" height="6" rx="2" fill="#52b3bd" />
    </g>

    <!-- EXPAND LAND -->
    <g v-else-if="type === 'expand'">
      <polygon points="32,12 52,22 32,32 12,22" fill="none" stroke="var(--ed-emerald)" stroke-width="2" stroke-dasharray="4 3" />
      <polygon points="32,24 48,32 32,40 16,32" fill="var(--ed-emerald)" fill-opacity="0.24" stroke="var(--ed-emerald)" stroke-width="1.5" />
      <path d="M32,18 V28 M27,23 H37" stroke="var(--ed-emerald)" stroke-width="2.4" stroke-linecap="round" />
    </g>

    <!-- INSPECT / CURSOR -->
    <g v-else>
      <circle cx="32" cy="28" r="14" fill="none" stroke="var(--ed-emerald)" stroke-width="2.2" stroke-dasharray="4 3" />
      <circle cx="32" cy="28" r="5" fill="var(--ed-emerald)" />
    </g>
  </svg>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  type: { type: String, default: 'inspect' },
  size: { type: String, default: 'md' },
});

const sizeClass = computed(() => {
  if (props.size === 'xs') return 'h-6 w-7';
  if (props.size === 'sm') return 'h-8 w-9';
  return 'h-10 w-11';
});
</script>
