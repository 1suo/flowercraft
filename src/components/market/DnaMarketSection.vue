<template>
  <section class="dna-section">
    <div class="toolbar">
      <div class="segmented"><button :class="{ active: view === 'grid' }" @click="view = 'grid'">GRID</button><button :class="{ active: view === 'graph' }" :disabled="!selectedId" @click="openGraph(selectedId)">GRAPH</button></div>
      <select :value="market.sort" @change="setSort(($event.target as HTMLSelectElement).value)"><option value="latest">Latest</option><option value="popular">Popular</option><option value="price-asc">Price ↑</option><option value="price-desc">Price ↓</option></select>
      <select :value="market.filter" @change="setFilter(($event.target as HTMLSelectElement).value)"><option value="all">All</option><option value="sale">For sale</option><option value="auction">Auctions</option></select>
    </div>
    <p v-if="chainDisconnected" class="state">Connect TON wallet to load your on-chain DNA.</p>
    <p v-else-if="chainUnavailable" class="error">{{ walletConnection.reason }}</p>
    <p v-else-if="market.loading" class="state">Loading actual lineage data…</p>
    <p v-else-if="market.error" class="error">{{ market.error }}</p>
    <template v-else-if="view === 'grid'">
      <div v-if="visibleItems.length" class="items-grid"><DnaItem v-for="item in visibleItems" :key="item.id" :item="item" :selected="item.id === selectedId" :busy="actionBusy" :wallet-address="connectedWalletAddress" :wallet-ready="walletConnection.ready" :wallet-reason="walletConnection.reason" @center="select" @buy="buy" @price="setPrice" @unlist="unlist" @auction="createAuction" @bid="bid" @settle="settle" @cancel="cancel" /></div>
      <p v-else class="state">{{ emptyMessage }}</p>
      <button v-if="market.hasMore" class="more" @click="fetchPage(market.page + 1)">LOAD MORE</button>
    </template>
    <template v-else><LineageGraph v-if="market.graph.nodes.length" :graph="market.graph" @select="openGraph" /><p v-else class="state">{{ emptyMessage }}</p><DnaItem v-if="centerItem" :item="centerItem" selected :busy="actionBusy" :wallet-address="connectedWalletAddress" :wallet-ready="walletConnection.ready" :wallet-reason="walletConnection.reason" @buy="buy" @price="setPrice" @unlist="unlist" @auction="createAuction" @bid="bid" @settle="settle" @cancel="cancel" /></template>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { toNano } from '@ton/core';
import { useTonConnectUI } from '@townsquarelabs/ui-vue';
import { useStore } from '../../store/index.js';
import { useFlowerStore } from '../../store/flowerStore.js';
import { useMarketStore } from '../../store/marketStore.js';
import { useLineageStore } from '../../store/lineageStore.js';
import { useUiStore } from '../../store/uiStore';
import { sameTonAddress } from '../../contracts/tonAddress.js';
import DnaItem from './DnaItem.vue';
import LineageGraph from './LineageGraph.vue';
const props = withDefaults(defineProps<{ context?: 'market' | 'chain'; initialView?: 'grid' | 'graph' }>(), { context: 'market', initialView: 'grid' });
const main = useStore();
const flower = useFlowerStore();
const market = useMarketStore();
const lineage = useLineageStore();
const ui = useUiStore();
const [tonConnectUI] = useTonConnectUI();
const view = ref(props.initialView);
const selectedId = ref(null);
const actionBusy = ref(false);
const connectedWalletAddress = computed(() => tonConnectUI.account?.address || '');
const walletConnection = computed(() => flower.tonConnectionState(tonConnectUI.account));
const walletConnectionKey = computed(() => `${tonConnectUI.account?.address || ''}|${tonConnectUI.account?.chain || ''}`);
const chainDisconnected = computed(() => props.context === 'chain' && !walletConnection.value.connected);
const chainUnavailable = computed(() => props.context === 'chain' && walletConnection.value.connected && !walletConnection.value.ready);
const visibleItems = computed(() => props.context === 'chain'
  ? market.items.filter((item: any) => sameTonAddress(item.ownerAddress, connectedWalletAddress.value))
  : market.items);
const emptyMessage = computed(() => props.context === 'chain'
  ? 'No on-chain DNA found for the connected wallet on this network.'
  : 'No minted lineages match these filters.');
const centerItem = computed(() => {
  const graphNode = market.graph.nodes.find((node) => node.id === market.graph.centerId);
  const marketNode = visibleItems.value.find((node) => node.id === market.graph.centerId);
  return graphNode ? { ...graphNode, auction: marketNode?.auction || null } : marketNode;
});
const fetchPage = (page = 1) => market.fetchItems(page, props.context === 'chain' ? { ownerAddress: connectedWalletAddress.value } : {});
const refresh = () => fetchPage(1);
const setSort = async (value: string) => { market.sort = value; return refresh(); };
const setFilter = async (value: string) => { market.filter = value; return refresh(); };
onMounted(async () => {
  if (props.context === 'chain' && !walletConnection.value.ready) return;
  await refresh();
  if (props.initialView === 'graph' && visibleItems.value[0]?.id) await openGraph(visibleItems.value[0].id);
});
watch(walletConnectionKey, async () => {
  if (props.context !== 'chain') return;
  market.resetCatalog();
  selectedId.value = null;
  if (!walletConnection.value.ready) return;
  await refresh();
  if (visibleItems.value[0]?.id) await openGraph(visibleItems.value[0].id);
});
const select = (id) => { selectedId.value = id; };
const openGraph = async (id) => { if (!id) return; selectedId.value = id; view.value = 'graph'; await market.fetchGraph(id); };
const act = async (title, callback) => {
  if (actionBusy.value) return;
  actionBusy.value = true;
  try {
    await callback();
    ui.addToast({ type:'success', title, message:'Market state will refresh from confirmed data.' });
  } catch(error) {
    ui.addToast({ type:'error', title:`${title} failed`, message:error instanceof Error ? error.message : 'Market action failed.' });
    actionBusy.value = false;
    return;
  }
  try {
    await refresh();
  } catch(error) {
    ui.addToast({ type:'error', title:'Market refresh failed', message:error instanceof Error ? `The action completed, but refreshed data is unavailable: ${error.message}` : 'The action completed, but refreshed Market data is unavailable.' });
  } finally {
    actionBusy.value = false;
  }
};
const adopt = async (nodeId) => {
  if (!nodeId) throw new Error('This TON DNA has no recoverable FlowerCraft lineage metadata yet.');
  const acquired = await main.lineageAction('loadNode', { nodeId });
  flower.setEnvironmentContextSource(acquired.context.source, 'acquired');
  const genotype = flower.genotypeFromHexString(acquired.node.genotypeHex);
  const instance = flower.createFlower(genotype);
  lineage.addAcquiredNode(acquired.node, instance, acquired.context.source);
};
const buy = (item) => act('DNA purchased', async () => { if (!item.lineageNodeId) throw new Error('This TON DNA is visible but its app lineage metadata is unavailable.'); const entry = await flower.buyDna(tonConnectUI, item.tonDnaId, item.tonPriceNano); await main.lineageAction('acquireTon', { nodeId:item.lineageNodeId, walletAddress:entry.owner.toString() }); await adopt(item.lineageNodeId); });
const readyWalletAddress = () => {
  const account = tonConnectUI.account;
  const connection = flower.tonConnectionState(account);
  if (!connection.ready || !account) throw new Error(connection.reason);
  return String(account.address);
};
const setPrice = (item, priceTon) => act('DNA listed', async () => {
  const ownerAddress = readyWalletAddress();
  await flower.setDnaPrice(tonConnectUI, item.tonDnaId, toNano(String(priceTon)), ownerAddress);
  await flower.toggleDnaSale(tonConnectUI, item.tonDnaId, true, ownerAddress);
  if (item.lineageNodeId) await main.lineageAction('acquireTon', { nodeId:item.lineageNodeId, walletAddress:ownerAddress });
});
const unlist = (item) => act('DNA unlisted', async () => {
  const ownerAddress = readyWalletAddress();
  await flower.toggleDnaSale(tonConnectUI, item.tonDnaId, false, ownerAddress);
  if (item.lineageNodeId) await main.lineageAction('acquireTon', { nodeId:item.lineageNodeId, walletAddress:ownerAddress });
});
const createAuction = (item, openingBid) => act('Auction created', () => { if (!item.lineageNodeId) throw new Error('Recover this DNA lineage before creating an auction.'); return market.createAuction(item.lineageNodeId, openingBid); });
const bid = (auction, amount) => act('Bid placed', () => market.bid(auction.id, amount));
const settle = (auction) => act('Auction settled', () => market.settle(auction.id));
const cancel = (auction) => act('Auction canceled', () => market.cancel(auction.id));
</script>
<style scoped>
.dna-section { @apply space-y-3; }.toolbar { @apply flex flex-wrap gap-2; }.toolbar select { @apply rounded-lg border border-white/10 bg-black/40 px-2 py-2 font-mono text-[9px] text-white; }
.segmented { @apply flex rounded-lg bg-white/5 p-1; }.segmented button { @apply rounded-md px-3 py-1.5 font-mono text-[9px] text-dark-400 disabled:opacity-30; }.segmented button.active { @apply bg-primary-500 text-dark-950; }
.items-grid { @apply grid gap-3 lg:grid-cols-2; }.state { @apply py-12 text-center font-mono text-xs text-dark-500; }.error { @apply rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-300; }.more { @apply mx-auto block rounded-xl bg-white/10 px-4 py-2 font-mono text-[10px] text-white; }
</style>
