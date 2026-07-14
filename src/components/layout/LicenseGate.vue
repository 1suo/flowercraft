<template>
  <div class="license-view">
    <main class="license-card fc-surface-strong">
      <LockKeyhole :size="32" class="text-orange-500" />
      <h2>Edenica license</h2>
      <p>{{ PRODUCTS.license.description }}</p>
      <button class="fc-control fc-control-commerce-primary" :disabled="!actions.buyLicense.enabled" :title="actions.buyLicense.reason" @click="buy">{{ buying ? 'Opening…' : store.license.active ? 'License active' : `Buy for ${PRODUCTS.license.stars.toLocaleString()} Stars` }}</button>
      <span>Or invite {{ ECONOMY.licenseReferralCount }} growers who each accept {{ ECONOMY.qualifiedReferralGenerations }} generations.</span>
    </main>
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { LockKeyhole } from 'lucide-vue-next';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore';
import { projectAccountActions } from '../../contracts/actionState.js';
import { PRODUCTS } from '../../contracts/commerce.js';
import { ECONOMY } from '../../contracts/economy.js';
const emit = defineEmits(['purchased']);
const store = useStore();
const ui = useUiStore();
const buying = ref(false);
const actions = computed(() => projectAccountActions({ busy: buying.value, connected: store.authenticated, licenseActive: store.license.active, paymentsAvailable: store.paymentsAvailable }));
const buy = async () => {
  if (!actions.value.buyLicense.enabled) return;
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
.license-view { @apply flex h-full flex-col overflow-y-auto bg-transparent p-3; }
.license-card { @apply m-auto flex max-w-sm flex-col items-center gap-4 p-8 text-center; }
.license-card h2 { @apply font-sans text-xl font-semibold text-white; }
.license-card p, .license-card span { @apply text-sm text-dark-400; }
.license-card button { @apply min-h-12 px-6; }
</style>
