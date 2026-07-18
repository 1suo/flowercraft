<template>
  <section class="dna-section" :class="{ chain: props.context === 'chain' }">
    <div class="toolbar fc-toolbar">
      <div class="segmented fc-segmented"><button type="button" :class="{ active: view === 'grid' }" :aria-pressed="view === 'grid'" @click="view = 'grid'">Grid</button><button type="button" :class="{ active: view === 'graph' }" :aria-pressed="view === 'graph'" :disabled="!selectedId" @click="openGraph(selectedId)">Graph</button></div>
      <select class="fc-input" aria-label="Lineage sort" :value="market.sort" @change="setSort(($event.target as HTMLSelectElement).value)"><option value="latest">Newest</option><option value="popular">Popular</option><option value="price-asc">Lowest price</option><option value="price-desc">Highest price</option></select>
      <select class="fc-input" aria-label="Lineage filter" :value="market.filter" @change="setFilter(($event.target as HTMLSelectElement).value)"><option value="all">All lineages</option><option value="sale">For sale</option><option value="auction">Auctions</option></select>
    </div>
    <p v-if="chainDisconnected" class="state fc-empty">Connect your TON wallet to view its DNA.</p>
    <p v-else-if="chainUnavailable" class="error">{{ walletConnection.reason }}</p>
    <p v-else-if="market.loading" class="state fc-empty">Loading lineages…</p>
    <p v-else-if="market.error" class="error"><span>{{ market.error }}</span><button type="button" class="fc-control" @click="refresh">Retry</button></p>
    <template v-else-if="view === 'grid'">
      <div v-if="visibleItems.length" class="items-grid"><DnaItem v-for="item in visibleItems" :key="item.id" :item="item" :selected="item.id === selectedId" :busy="actionBusy" :wallet-address="connectedWalletAddress" :wallet-ready="walletConnection.ready" :wallet-reason="walletConnection.reason" @center="select" @buy="buy" @price="setPrice" @unlist="unlist" @auction="createAuction" @bid="bid" @settle="settle" @cancel="cancel" /></div>
      <p v-else class="state fc-empty">{{ emptyMessage }}</p>
      <button v-if="market.hasMore" type="button" class="more fc-control" @click="fetchPage(market.page + 1)">Load more</button>
    </template>
    <template v-else><LineageGraph v-if="market.graph.nodes.length" :graph="market.graph" @select="openGraph" /><p v-else class="state fc-empty">{{ emptyMessage }}</p><DnaItem v-if="centerItem" :item="centerItem" selected :busy="actionBusy" :wallet-address="connectedWalletAddress" :wallet-ready="walletConnection.ready" :wallet-reason="walletConnection.reason" @buy="buy" @price="setPrice" @unlist="unlist" @auction="createAuction" @bid="bid" @settle="settle" @cancel="cancel" /></template>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { toNano } from '@ton/core';
import { useTonConnectUI } from '../../tonconnect';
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
    ui.addToast({ type:'success', title, message:'Transaction confirmed.' });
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
  if (!nodeId) throw new Error('This TON DNA has no recoverable Edenica lineage metadata yet.');
  const acquired = await main.lineageAction('loadNode', { nodeId });
  flower.setEnvironmentContextSource(acquired.context.source, 'acquired');
  const genotype = flower.genotypeFromHexString(acquired.node.genotypeHex);
  const instance = flower.createFlower(genotype);
  lineage.addAcquiredNode(acquired.node, instance, acquired.context.source);
};
const buy = (item) => act('DNA purchased', async () => { if (!item.lineageNodeId) throw new Error('This TON DNA is visible but its app lineage metadata is unavailable.'); const entry = await flower.buyDna(tonConnectUI, item.tonDnaId, item.tonPriceNano); await main.lineageAction('acquireTon', { nodeId:item.lineageNodeId, tonDnaId:item.tonDnaId, walletAddress:entry.owner.toString() }); await adopt(item.lineageNodeId); });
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
  if (item.lineageNodeId) await main.lineageAction('acquireTon', { nodeId:item.lineageNodeId, tonDnaId:item.tonDnaId, walletAddress:ownerAddress });
});
const unlist = (item) => act('DNA unlisted', async () => {
  const ownerAddress = readyWalletAddress();
  await flower.toggleDnaSale(tonConnectUI, item.tonDnaId, false, ownerAddress);
  if (item.lineageNodeId) await main.lineageAction('acquireTon', { nodeId:item.lineageNodeId, tonDnaId:item.tonDnaId, walletAddress:ownerAddress });
});
const createAuction = (item, openingBid) => act('Auction created', () => { if (!item.lineageNodeId || !item.compositionId) throw new Error('Recover this DNA composition before creating an auction.'); return market.createAuction(item, openingBid); });
const bid = (auction, amount) => act('Bid placed', () => market.bid(auction.id, amount));
const settle = (auction) => act('Auction settled', () => market.settle(auction.id));
const cancel = (auction) => act('Auction canceled', () => market.cancel(auction.id));
</script>
<style scoped>
.dna-section { @apply space-y-3; }
.toolbar { @apply sticky top-[3.25rem] z-10 grid grid-cols-2 gap-1.5; }
.chain .toolbar { @apply top-0; }
.segmented { @apply col-span-2; }
.toolbar select { @apply w-full appearance-none pr-7 text-[11px]; }
.items-grid { @apply grid gap-3 sm:grid-cols-2; }
.state { @apply text-sm text-dark-400; }
.error { @apply flex items-center justify-between gap-3 rounded-xl border border-red-500/20 bg-red-950/35 p-3 text-xs text-red-200; }
.error span { @apply min-w-0 flex-1; }
.error button { @apply min-h-9 shrink-0; }
.more { @apply mx-auto min-h-10 px-4; }
</style>
