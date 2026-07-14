<template>
  <main class="gate" :aria-busy="status === 'loading'">
    <div class="gate-card fc-surface-strong">
      <div class="gate-mark">
        <img :src="designTokens.logo" alt="" aria-hidden="true" />
        <span v-if="status === 'loading'" class="spinner" aria-hidden="true" />
      </div>
      <h1>EDENICA</h1>
      <p v-if="status === 'required'">Open this Mini App from its Telegram bot to authenticate your Edenica account.</p>
      <p v-else-if="status === 'error'">{{ message || 'The Telegram session could not be synchronized.' }}</p>
      <p v-else>Loading your Edenica account…</p>
      <button v-if="status === 'error'" type="button" class="fc-control fc-control-primary" @click="$emit('retry')">Retry</button>
    </div>
  </main>
</template>
<script setup lang="ts">
import { designTokens } from '../../designTokens.js';
defineProps<{ status: string; message?: string }>();
defineEmits(['retry']);
</script>
<style scoped>
.gate { @apply flex h-full flex-1 items-center justify-center bg-transparent p-6; padding-top: calc(1.5rem + env(safe-area-inset-top)); padding-bottom: calc(1.5rem + env(safe-area-inset-bottom)); }
.gate-card { @apply flex max-w-sm flex-col items-center gap-4 p-8 text-center; }
.gate-card h1 { @apply font-sans text-lg font-semibold text-white; }
.gate-card p { @apply text-sm leading-relaxed text-dark-400; }
.gate-card button { @apply min-h-11 px-5; }
.gate-mark { @apply relative flex h-24 w-24 items-center justify-center; }
.gate-mark img { @apply h-full w-full object-contain; }
.spinner { @apply absolute inset-1 animate-spin rounded-full border border-primary-500 border-t-transparent; }
</style>
