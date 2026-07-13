<template>
  <div class="license-view">
    <main class="license-card">
      <LockKeyhole :size="32" class="text-orange-500" />
      <h2>EDENICA LICENSE</h2>
      <p>Unlock Chemistry, 20,000 growth cells every four hours, and 100 mutation seeds each day.</p>
      <button :disabled="buying" @click="buy">{{ buying ? 'OPENING…' : 'BUY FOR 1,000 STARS' }}</button>
      <span>Or invite five growers who each accept ten generations.</span>
    </main>
  </div>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import { LockKeyhole } from 'lucide-vue-next';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore';
const emit = defineEmits(['purchased']);
const store = useStore();
const ui = useUiStore();
const buying = ref(false);
const buy = async () => {
  buying.value = true;
  try {
    const status = await store.purchaseProduct('license');
    if (status === 'paid' && store.license.active) emit('purchased');
  } catch (error) {
    ui.addToast({ type: 'error', title: 'License purchase failed', message: error instanceof Error ? error.message : 'Payment unavailable.' });
  } finally { buying.value = false; }
};
</script>
<style scoped>
.license-view { @apply h-full flex flex-col bg-void; }
.license-card { @apply m-auto flex max-w-sm flex-col items-center gap-4 p-8 text-center; }
.license-card h2 { @apply font-mono text-xl text-white; }
.license-card p, .license-card span { @apply text-sm text-dark-400; }
.license-card button { @apply rounded-2xl bg-orange-500 px-6 py-4 font-mono text-xs text-dark-950 disabled:opacity-60; }
</style>
