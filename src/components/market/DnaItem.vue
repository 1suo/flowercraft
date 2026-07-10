<template>
  <article class="dna-card" :class="{ selected }">
    <button class="dna-main" type="button" @click="$emit('center', item.id)">
      <div class="dna-title"><Dna :size="18" /><strong>G{{ item.generation }} · {{ short(item.genotypeHash) }}</strong></div>
      <div class="metrics">
        <span><GitBranch :size="11" />{{ item.childCount }}</span>
        <span><ShoppingCart :size="11" />{{ item.purchaseCount }}</span>
        <span><KeyRound :size="11" />{{ item.accessCount }}</span>
        <span><Gavel :size="11" />{{ item.auction?.bidCount || item.bidCount }}</span>
      </div>
      <p>Context {{ short(item.effectiveContextId) }} <b>{{ item.contextOverrideId ? 'attached' : 'inherited' }}</b></p>
    </button>

    <div class="actions">
      <template v-if="ownedByUser">
        <input v-model.number="priceTon" type="number" min="0" step="0.01" aria-label="TON price" />
        <button @click="$emit('price', item, priceTon)">{{ item.isForSale ? 'UPDATE' : 'LIST' }}</button>
        <button v-if="item.isForSale" class="muted" @click="$emit('unlist', item)">UNLIST</button>
        <div v-if="!item.auction" class="auction-row"><input v-model.number="openingBid" type="number" min="1" step="1" aria-label="Opening coin bid" /><button @click="$emit('auction', item, openingBid)">AUCTION</button></div>
      </template>
      <button v-else-if="item.isForSale" class="buy" @click="$emit('buy', item)">BUY {{ tonPrice }} TON</button>
      <div v-if="item.auction" class="auction-row">
        <span>{{ item.auction.highestBid || item.auction.openingBid }} coins · {{ ends }}</span>
        <button v-if="ended" @click="$emit('settle', item.auction)">SETTLE</button>
        <button v-else-if="ownedByUser && !item.auction.bidCount" class="muted" @click="$emit('cancel', item.auction)">CANCEL</button>
        <template v-else-if="!ownedByUser"><input v-model.number="bidAmount" type="number" min="1" step="1" aria-label="Coin bid" /><button @click="$emit('bid', item.auction, bidAmount)">BID</button></template>
      </div>
    </div>
  </article>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { Dna, Gavel, GitBranch, KeyRound, ShoppingCart } from 'lucide-vue-next';
import { useStore } from '../../store/index.js';
const props = defineProps<{ item: any; selected?: boolean }>();
defineEmits(['center', 'buy', 'price', 'unlist', 'auction', 'bid', 'settle', 'cancel']);
const store = useStore();
const priceTon = ref(Number(BigInt(props.item.tonPriceNano || '0')) / 1e9 || 0.1);
const openingBid = ref(100);
const bidAmount = ref(Math.max(1, Number(props.item.auction?.highestBid || props.item.auction?.openingBid || 0) + 10));
const ownedByUser = computed(() => props.item.ownerUserId === store.profile?.id);
const tonPrice = computed(() => (Number(BigInt(props.item.tonPriceNano || '0')) / 1e9).toLocaleString(undefined, { maximumFractionDigits: 4 }));
const ends = computed(() => new Date(props.item.auction?.endsAt || 0).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
const ended = computed(() => Boolean(props.item.auction && props.item.auction.endsAt <= Date.now()));
const short = (value: unknown) => String(value || 'unknown').slice(0, 8);
</script>
<style scoped>
.dna-card { @apply rounded-2xl border border-white/10 bg-white/5 p-3 transition-colors; }.dna-card.selected { @apply border-primary-500/60 bg-primary-500/5; }
.dna-main { @apply w-full text-left; }.dna-title { @apply flex items-center gap-2 font-mono text-xs text-white; }
.metrics { @apply mt-2 flex flex-wrap gap-2; }.metrics span { @apply flex items-center gap-1 rounded-md bg-black/30 px-2 py-1 font-mono text-[9px] text-dark-300; }
.dna-main p { @apply mt-2 text-[9px] text-dark-400; }.dna-main b { @apply text-cyan-400; }
.actions { @apply mt-3 flex flex-wrap items-center gap-2 border-t border-white/5 pt-3; }.actions input { @apply w-20 rounded-lg border border-white/10 bg-black/40 px-2 py-2 font-mono text-[9px] text-white; }
.actions button { @apply rounded-lg bg-primary-500 px-3 py-2 font-mono text-[9px] text-dark-950; }.actions .buy { @apply bg-purple-500 text-white; }.actions .muted { @apply bg-white/10 text-dark-300; }
.auction-row { @apply flex min-w-full items-center gap-2 text-[9px] text-orange-300; }
</style>
