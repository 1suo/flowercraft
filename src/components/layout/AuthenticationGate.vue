<template>
  <main class="gate">
    <div class="gate-card fc-surface-strong">
      <div v-if="status === 'loading'" class="spinner" />
      <Leaf v-else :size="34" class="text-primary-500" />
      <h1>FLOWERCRAFT</h1>
      <p v-if="status === 'required'">Open this Mini App from its Telegram bot to authenticate your FlowerCraft account.</p>
      <p v-else-if="status === 'error'">{{ message || 'The Telegram session could not be synchronized.' }}</p>
      <p v-else>Loading your FlowerCraft account…</p>
      <button v-if="status === 'error'" type="button" class="fc-control fc-control-primary" @click="$emit('retry')">Retry</button>
    </div>
  </main>
</template>
<script setup lang="ts">
import { Leaf } from 'lucide-vue-next';
defineProps<{ status: string; message?: string }>();
defineEmits(['retry']);
</script>
<style scoped>
.gate { @apply flex h-full flex-1 items-center justify-center bg-transparent p-6; padding-top: calc(1.5rem + env(safe-area-inset-top)); padding-bottom: calc(1.5rem + env(safe-area-inset-bottom)); }
.gate-card { @apply flex max-w-sm flex-col items-center gap-4 p-8 text-center; }
.gate-card h1 { @apply font-sans text-lg font-semibold text-white; }
.gate-card p { @apply text-sm leading-relaxed text-dark-400; }
.gate-card button { @apply min-h-11 px-5; }
.spinner { @apply h-8 w-8 animate-spin rounded-full border-2 border-primary-500 border-t-transparent; }
</style>
