<template>
  <article class="dna-card" :class="{ selected }">
    <button class="dna-main" type="button" @click="$emit('center', item.id)">
      <div class="dna-heading">
        <FlowerThumbnail class="dna-icon" :src="item.thumbnailUrl" :node-id="item.lineageNodeId || item.id" :context-id="item.effectiveContextId || item.contextId" />
        <span class="dna-identity"><small>GENERATION {{ item.generation }}</small><strong>{{ short(item.genotypeHash) }}</strong></span>
        <span class="context-badge" :class="{ inherited: !item.contextOverrideId }">{{ item.contextOverrideId ? 'Linked' : 'Inherited' }}</span>
      </div>
      <p class="context-id">Chemistry {{ short(item.effectiveContextId) }}</p>
      <dl class="metrics">
        <div><dt><GitBranch :size="11" />CHILDREN</dt><dd>{{ item.childCount || 0 }}</dd></div>
        <div><dt><ShoppingCart :size="11" />SALES</dt><dd>{{ item.purchaseCount || 0 }}</dd></div>
        <div><dt><KeyRound :size="11" />ACCESS</dt><dd>{{ item.accessCount || 0 }}</dd></div>
        <div><dt><Gavel :size="11" />BIDS</dt><dd>{{ item.auction?.bidCount || item.bidCount || 0 }}</dd></div>
      </dl>
    </button>

    <div class="actions">
      <span class="commerce-label">{{ walletOwnsDna ? 'Wallet DNA' : item.isForSale ? 'Fixed-price TON sale' : 'Not for sale' }}</span>
      <template v-if="walletOwnsDna">
        <button v-if="!appAccessSeller" type="button" class="fc-control fc-control-chain-primary" :disabled="!actions.acquire.enabled" :title="actionTitle('acquire')" @click="trigger('acquire', 'acquire', item)">Add to Lab</button>
        <label class="price-field"><span>TON</span><input v-model.number="priceTon" type="number" min="0.01" step="0.01" aria-label="TON price" /></label>
        <button type="button" class="fc-control fc-control-chain" :disabled="!actions.list.enabled" :title="actionTitle('list')" @click="trigger('list', 'price', item, priceTon)">{{ item.isForSale ? 'Update price' : 'List for sale' }}</button>
        <button v-if="item.isForSale" type="button" class="fc-control" :disabled="!actions.unlist.enabled" :title="actionTitle('unlist')" @click="trigger('unlist', 'unlist', item)">Unlist</button>
      </template>
      <button v-else-if="item.isForSale && item.lineageNodeId" type="button" class="buy fc-control fc-control-chain-primary" :disabled="!actions.buy.enabled" :title="actionTitle('buy')" @click="trigger('buy', 'buy', item)">Buy for {{ tonPrice }} TON</button>
      <span v-else-if="item.isForSale" class="chain-only">App details unavailable for this chain record</span>
      <div v-if="!item.auction && item.lineageNodeId && appAccessSeller" class="auction-row"><label class="auction-field"><span>Opening bid</span><input v-model.number="openingBid" type="number" min="1" step="1" aria-label="Opening coin bid" /></label><button type="button" class="fc-control fc-control-commerce-primary" :disabled="!actions.auction.enabled" :title="actionTitle('auction')" @click="trigger('auction', 'auction', item, openingBid)">Start auction</button></div>
      <div v-if="item.auction" class="auction-row">
        <span>{{ item.auction.highestBid || item.auction.openingBid }} coins · {{ ends }}</span>
        <button v-if="ended" type="button" class="fc-control fc-control-commerce-primary" :disabled="!actions.settle.enabled" :title="actionTitle('settle')" @click="trigger('settle', 'settle', item.auction)">Settle auction</button>
        <button v-else-if="auctionSeller && !item.auction.bidCount" type="button" class="fc-control" :disabled="!actions.cancel.enabled" :title="actionTitle('cancel')" @click="trigger('cancel', 'cancel', item.auction)">Cancel auction</button>
        <template v-else-if="!auctionSeller"><label class="auction-field"><span>Your bid</span><input v-model.number="bidAmount" type="number" min="1" step="1" aria-label="Coin bid" /></label><button type="button" class="fc-control fc-control-commerce-primary" :disabled="!actions.bid.enabled" :title="actionTitle('bid')" @click="trigger('bid', 'bid', item.auction, bidAmount)">Place bid</button></template>
      </div>
    </div>
  </article>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Gavel, GitBranch, KeyRound, ShoppingCart } from 'lucide-vue-next';
import { useStore } from '../../store/index.js';
import { projectMarketActions } from '../../contracts/actionState.js';
import { auctionMinimumBid } from '../../contracts/economy.js';
import { sameTonAddress } from '../../contracts/tonAddress.js';
import FlowerThumbnail from '../ui/FlowerThumbnail.vue';
const props = withDefaults(defineProps<{ item: any; selected?: boolean; busy?: boolean; walletAddress?: string; walletReady?: boolean; walletReason?: string }>(), { busy: false, walletAddress: '', walletReady: false, walletReason: '' });
const emit = defineEmits(['center', 'acquire', 'buy', 'price', 'unlist', 'auction', 'bid', 'settle', 'cancel']);
const store = useStore();
const priceFromNano = (value: unknown) => Number(BigInt(String(value || '0'))) / 1e9 || 0.1;
const priceTon = ref(priceFromNano(props.item.tonPriceNano));
const openingBid = ref(100);
const bidAmount = ref(auctionMinimumBid(props.item.auction?.highestBid, props.item.auction?.openingBid));
const now = ref(Date.now());
let clock: ReturnType<typeof setInterval> | null = null;
const walletOwnsDna = computed(() => sameTonAddress(props.item.ownerAddress, props.walletAddress));
const appAccessSeller = computed(() => props.item.canSellAccess === true);
const auctionSeller = computed(() => String(props.item.auction?.sellerId || '') === String(store.profile?.id || ''));
const tonPrice = computed(() => (Number(BigInt(props.item.tonPriceNano || '0')) / 1e9).toLocaleString(undefined, { maximumFractionDigits: 4 }));
const ends = computed(() => new Date(props.item.auction?.endsAt || 0).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
const ended = computed(() => Boolean(props.item.auction && props.item.auction.endsAt <= now.value));
const currentBidEscrow = computed(() => String(props.item.auction?.highestBidderId || '') === String(store.profile?.id || '')
  ? Math.max(0, Number(props.item.auction?.highestBid) || 0)
  : 0);
const minimumBid = computed(() => auctionMinimumBid(props.item.auction?.highestBid, props.item.auction?.openingBid));
watch(() => props.item.tonPriceNano, (next, previous) => {
  if (priceTon.value === priceFromNano(previous)) priceTon.value = priceFromNano(next);
});
watch(minimumBid, (next, previous) => {
  if (!Number.isFinite(bidAmount.value) || bidAmount.value === previous || bidAmount.value < next) bidAmount.value = next;
});
const actions = computed(() => projectMarketActions({
  busy: props.busy,
  connected: store.authenticated,
  walletConnected: Boolean(props.walletAddress),
  walletReady: props.walletReady,
  walletReason: props.walletReason,
  walletOwnsDna: walletOwnsDna.value,
  appAccessSeller: appAccessSeller.value,
  lineageAvailable: Boolean(props.item.lineageNodeId),
  listed: Boolean(props.item.isForSale),
  auctionActive: Boolean(props.item.auction),
  auctionEnded: ended.value,
  auctionBidCount: Number(props.item.auction?.bidCount) || 0,
  auctionSeller: auctionSeller.value,
  listPriceTon: priceTon.value,
  openingBid: openingBid.value,
  coins: store.coins,
  bidAmount: bidAmount.value,
  minimumBid: minimumBid.value,
  currentBidEscrow: currentBidEscrow.value,
}));
type CommerceEvent = 'acquire' | 'buy' | 'price' | 'unlist' | 'auction' | 'bid' | 'settle' | 'cancel';
type CommerceAction = 'acquire' | 'list' | 'unlist' | 'buy' | 'auction' | 'bid' | 'settle' | 'cancel';
const trigger = (action: CommerceAction, event: CommerceEvent, ...args: any[]) => {
  if (!actions.value[action].enabled) return;
  emit(event, ...args);
};
const actionTitle = (name: string) => (actions.value as Record<string, { reason?: string }>)[name]?.reason || '';
const short = (value: unknown) => String(value || 'unknown').slice(0, 8);
onMounted(() => { clock = setInterval(() => { now.value = Date.now(); }, 30_000); });
onUnmounted(() => { if (clock) clearInterval(clock); });
</script>
<style scoped>
.dna-card { @apply overflow-hidden rounded-2xl border border-glass-border bg-dark-900 p-3 shadow-surface transition-colors; }.dna-card.selected { @apply border-primary-500/55 bg-dark-800; }
.dna-main { @apply w-full text-left; }.dna-heading { @apply flex items-center gap-2; }
.dna-icon { @apply h-12 w-12 rounded-xl; }
.dna-identity { @apply flex min-w-0 flex-1 flex-col; }.dna-identity small { @apply font-mono text-[7px] tracking-wide text-dark-500; }.dna-identity strong { @apply truncate font-mono text-sm font-normal text-white; }
.context-badge { @apply rounded-full border border-primary-500/20 bg-primary-500/10 px-2 py-1 font-mono text-[7px] text-primary-300; }.context-badge.inherited { @apply border-glass-border bg-dark-800 text-dark-400; }
.context-id { @apply mt-2 font-mono text-[8px] text-dark-500; }
.metrics { @apply mt-3 grid grid-cols-4 overflow-hidden rounded-xl border border-glass-border bg-dark-950/60; }.metrics div { @apply border-r border-glass-border px-2 py-2 last:border-r-0; }.metrics dt { @apply flex items-center gap-1 font-mono text-[7px] text-dark-500; }.metrics dd { @apply mt-1 font-mono text-sm text-white; }
.actions { @apply mt-3 flex flex-wrap items-center gap-2 border-t border-glass-border pt-3; }.commerce-label { @apply min-w-full font-mono text-[8px] tracking-wide text-dark-400; }.actions input { @apply min-w-0 flex-1 bg-transparent px-1 py-1 font-mono text-[11px] text-white outline-none; }
.price-field,.auction-field { @apply flex min-h-10 min-w-0 flex-1 items-center rounded-lg border border-glass-border bg-dark-950 px-2; }.price-field span,.auction-field span { @apply shrink-0 font-mono text-[7px] uppercase text-dark-500; }
.actions button { @apply min-h-10 px-3; }.actions .buy { @apply flex-1; }
.chain-only { @apply text-[9px] leading-relaxed text-dark-400; }
.auction-row { @apply flex min-w-full flex-wrap items-center gap-2 text-[9px] text-orange-200; }.auction-row > span { @apply min-w-full font-mono text-[8px] text-dark-300; }
@media (max-width: 420px) { .metrics dt :deep(svg) { display: none; } .metrics div { @apply px-1.5; } .context-badge { @apply max-w-20 text-center leading-tight; } }
</style>
