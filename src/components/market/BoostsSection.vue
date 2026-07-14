<template>
  <section class="shop">
    <article v-for="product in products" :key="product.id" class="product" :class="{ license: product.id === 'license' }">
      <div class="product-icon"><Crown v-if="product.id === 'license'" :size="22" /><span v-else class="coin-grid"><i/><i/><i/><i/></span></div>
      <div class="product-copy">
        <h3>{{ product.title }}</h3>
        <p>{{ product.description }}</p>
      </div>
      <button type="button" class="fc-control fc-control-commerce-primary" :disabled="!productAction(product.id).enabled" :title="productAction(product.id).reason" @click="buy(product.id)">
        {{ product.id === 'license' && store.license.active ? 'Active' : `${product.stars} Stars` }}
      </button>
    </article>
  </section>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import { Crown } from 'lucide-vue-next';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore';
import { projectAccountActions } from '../../contracts/actionState.js';
import { PURCHASE_PRODUCTS } from '../../contracts/commerce.js';
const store = useStore();
const ui = useUiStore();
const buying = ref('');
const products = PURCHASE_PRODUCTS;
const productAction = (id: string) => {
  const actions = projectAccountActions({ busy: Boolean(buying.value), connected: store.authenticated, licenseActive: store.license.active, paymentsAvailable: store.paymentsAvailable });
  return id === 'license' ? actions.buyLicense : actions.buyCoins;
};
const buy = async (id: string) => {
  if (!productAction(id).enabled) return;
  buying.value = id;
  try {
    const status = await store.purchaseProduct(id);
    if (status === 'paid') ui.addToast({ type: 'success', title: 'Purchase delivered', message: 'Your balance is up to date.' });
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Purchase failed', message: error instanceof Error ? error.message : 'Payment unavailable.' });
  } finally { buying.value = ''; }
};
</script>
<style scoped>
.shop { @apply grid gap-3 sm:grid-cols-2; }
.product { @apply flex items-center gap-3 rounded-2xl border border-glass-border bg-dark-900 p-3 shadow-surface; }
.product.license { @apply border-orange-500/30 bg-orange-900/20 sm:col-span-2; }
.product-icon { @apply flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-dark-950 text-orange-300; }
.product-copy { @apply min-w-0 flex-1; }
.product h3 { @apply font-mono text-sm text-white; }
.product p { @apply mt-1 text-[10px] leading-relaxed text-dark-400; }
.product button { @apply min-h-10 shrink-0 px-3 disabled:bg-dark-800 disabled:text-dark-500; }
.coin-grid { @apply grid h-5 w-5 grid-cols-2 gap-0.5; }.coin-grid i { @apply rounded-full bg-orange-500; }
</style>
