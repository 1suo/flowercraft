<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 120 120"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    class="shrink-0"
  >
    <defs>
      <radialGradient :id="`emLeaf-${uid}`" cx="50%" cy="35%" r="65%">
        <stop offset="0%" stop-color="var(--ed-emerald)" />
        <stop offset="100%" stop-color="#145c38" />
      </radialGradient>
      <radialGradient :id="`emGem-${uid}`" cx="38%" cy="34%" r="68%">
        <stop offset="0%" stop-color="var(--ed-gem-ring)" />
        <stop offset="55%" stop-color="var(--ed-gem)" />
        <stop offset="100%" stop-color="#6e1e2b" />
      </radialGradient>
    </defs>

    <!-- Outer engraved gold ring -->
    <circle cx="60" cy="60" r="56" stroke="var(--ed-gold)" stroke-width="2" />
    <!-- Mesopotamian crenellated inner gear / ziggurat ring -->
    <circle
      cx="60"
      cy="60"
      r="49.5"
      stroke="var(--ed-gold)"
      stroke-width="3.2"
      stroke-dasharray="6 4.2"
      stroke-opacity="0.82"
    />
    <circle cx="60" cy="60" r="43" stroke="var(--ed-gold)" stroke-width="1.2" stroke-opacity="0.65" />
    <circle cx="60" cy="60" r="36" stroke="var(--ed-gold)" stroke-width="0.9" stroke-opacity="0.38" />

    <!-- Cardinal filigree axes -->
    <line x1="60" y1="16" x2="60" y2="104" stroke="var(--ed-gold)" stroke-width="1" stroke-opacity="0.45" />
    <line x1="16" y1="60" x2="104" y2="60" stroke="var(--ed-gold)" stroke-width="1" stroke-opacity="0.45" />

    <!-- 4 Diagonal Botanical Emerald Leaves -->
    <g v-for="angle in [45, 135, 225, 315]" :key="angle" :transform="`rotate(${angle} 60 60)`">
      <path
        d="M60 48 C50 38 49 24 60 15 C71 24 70 38 60 48 Z"
        :fill="`url(#emLeaf-${uid})`"
        stroke="var(--ed-gold-bright)"
        stroke-width="1.4"
      />
      <path
        d="M60 45 L60 19 M60 36 L55 31 M60 36 L65 31 M60 28 L56 24 M60 28 L64 24"
        stroke="rgba(255,255,255,0.42)"
        stroke-width="0.9"
        stroke-linecap="round"
      />
    </g>

    <!-- 4 Cardinal Gems -->
    <g v-for="[gx, gy] in [[60, 22], [98, 60], [60, 98], [22, 60]]" :key="`${gx}-${gy}`">
      <circle :cx="gx" :cy="gy" r="7.5" fill="var(--ed-surface-solid)" stroke="var(--ed-gold)" stroke-width="1.4" />
      <circle :cx="gx" :cy="gy" r="5.3" :fill="`url(#emGem-${uid})`" />
    </g>

    <!-- Central Medallion Gem -->
    <circle cx="60" cy="60" r="14" fill="var(--ed-surface-solid)" stroke="var(--ed-gold-bright)" stroke-width="2" />
    <circle cx="60" cy="60" r="11" stroke="var(--ed-gold)" stroke-width="0.9" stroke-dasharray="2.5 2" />
    <circle cx="60" cy="60" r="8.2" :fill="`url(#emGem-${uid})`" />
  </svg>
</template>

<script setup>
defineProps({
  size: {
    type: [Number, String],
    default: 26,
  },
});
const uid = Math.random().toString(36).slice(2, 7);
</script>
