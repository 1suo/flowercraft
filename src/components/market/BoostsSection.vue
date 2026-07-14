<template>
  <section class="shop">
    <article v-for="product in products" :key="product.id" class="product" :class="{ license: product.id === 'license' }">
      <div class="product-icon"><Crown v-if="product.id === 'license'" :size="22" /><span v-else class="coin-grid"><i/><i/><i/><i/></span></div>
      <div class="product-copy">
        <h3>{{ product.title }}</h3>
        <p>{{ product.description }}</p>
      </div>
      <button :disabled="!productAction(product.id).enabled" :title="productAction(product.id).reason" @click="buy(product.id)">
        {{ product.id === 'license' && store.license.active ? 'ACTIVE' : `${product.stars} ★` }}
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
const store = useStore();
const ui = useUiStore();
const buying = ref('');
const products = [
  { id: 'license', title: 'Edenica License', description: 'Lifetime Chemistry access, 20,000 growth cells, and 100 daily seeds.', stars: 1000 },
  { id: 'coins_100', title: '100 Coins', description: 'App-local growth, auction, and lineage currency.', stars: 25 },
  { id: 'coins_500', title: '500 Coins', description: 'A compact coin reserve.', stars: 100 },
  { id: 'coins_1000', title: '1,000 Coins', description: 'Best for active lineage bidding.', stars: 180 },
  { id: 'coins_5000', title: '5,000 Coins', description: 'Large garden reserve.', stars: 800 },
  { id: 'coins_10000', title: '10,000 Coins', description: 'Maximum launch coin pack.', stars: 1500 },
];
const productAction = (id: string) => {
  const actions = projectAccountActions({ busy: Boolean(buying.value), connected: store.authenticated, licenseActive: store.license.active, paymentsAvailable: store.paymentsAvailable });
  return id === 'license' ? actions.buyLicense : actions.buyCoins;
};
const buy = async (id: string) => {
  if (!productAction(id).enabled) return;
  buying.value = id;
  try {
    const status = await store.purchaseProduct(id);
    if (status === 'paid') ui.addToast({ type: 'success', title: 'Purchase delivered', message: 'Your actual resources were refreshed.' });
  } catch (error) {
    ui.addToast({ type: 'error', title: 'Purchase failed', message: error instanceof Error ? error.message : 'Payment unavailable.' });
  } finally { buying.value = ''; }
};
</script>
<style scoped>
.shop { @apply grid gap-3 sm:grid-cols-2; }
.product { @apply flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3; }
.product.license { @apply border-orange-500/30 bg-orange-500/10 sm:col-span-2; }
.product-icon { @apply flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-black/40 text-orange-400; }
.product-copy { @apply min-w-0 flex-1; }
.product h3 { @apply font-mono text-sm text-white; }
.product p { @apply mt-1 text-[10px] leading-relaxed text-dark-400; }
.product button { @apply shrink-0 rounded-xl bg-primary-500 px-3 py-2 font-mono text-[10px] text-dark-950 disabled:bg-white/10 disabled:text-dark-500; }
.coin-grid { @apply grid h-5 w-5 grid-cols-2 gap-0.5; }.coin-grid i { @apply rounded-full bg-orange-500; }
</style>
