<template>
  <section class="dna-section" :class="{ chain: props.context === 'chain' }">
    <div class="toolbar fc-toolbar">
      <div class="segmented fc-segmented"><button type="button" :class="{ active: view === 'grid' }" :aria-pressed="view === 'grid'" @click="view = 'grid'">Grid</button><button type="button" :class="{ active: view === 'graph' }" :aria-pressed="view === 'graph'" :disabled="!selectedId" @click="openGraphSafely(selectedId)">Graph</button></div>
      <select class="fc-input" aria-label="Lineage sort" :value="market.sort" @change="setSort(($event.target as HTMLSelectElement).value)"><option value="latest">Newest</option><option value="popular">Popular</option><option value="price-asc">Lowest price</option><option value="price-desc">Highest price</option></select>
      <select class="fc-input" aria-label="Lineage filter" :value="market.filter" @change="setFilter(($event.target as HTMLSelectElement).value)"><option value="all">All lineages</option><option value="sale">For sale</option><option value="auction">Auctions</option></select>
    </div>
    <p v-if="chainDisconnected" class="state fc-empty">Connect your TON wallet to view its DNA.</p>
    <p v-else-if="chainUnavailable" class="error">{{ walletActionReason }}</p>
    <p v-else-if="chainProofPending" class="state fc-empty">Verifying TON wallet ownership…</p>
    <p v-else-if="market.loading" class="state fc-empty">Loading lineages…</p>
    <p v-else-if="market.error" class="error"><span>{{ market.error }}</span><button type="button" class="fc-control" @click="retryRefresh">Retry</button></p>
    <template v-else>
      <div v-if="catalogRecoveryIncomplete" class="catalog-progress state fc-empty">
        <span>{{ catalogProgressMessage }}</span>
        <button v-if="market.catalogRecoveryStalled" type="button" class="fc-control" @click="retryRefresh">Retry</button>
      </div>
      <template v-if="view === 'grid'">
        <div v-if="visibleItems.length" class="items-grid"><DnaItem v-for="item in visibleItems" :key="item.id" :item="item" :selected="item.id === selectedId" :busy="actionBusy" :wallet-address="connectedWalletAddress" :wallet-ready="walletActionReady" :wallet-reason="walletActionReason" @center="select" @acquire="acquire" @buy="buy" @price="setPrice" @unlist="unlist" @auction="createAuction" @bid="bid" @settle="settle" @cancel="cancel" /></div>
        <p v-else-if="!catalogRecoveryIncomplete" class="state fc-empty">{{ emptyMessage }}</p>
        <button v-if="market.hasMore" type="button" class="more fc-control" @click="fetchPageSafely(market.page + 1)">Load more</button>
      </template>
      <template v-else><LineageGraph v-if="market.graph.nodes.length" :graph="market.graph" @select="openGraphSafely" /><p v-else-if="!catalogRecoveryIncomplete" class="state fc-empty">{{ emptyMessage }}</p><DnaItem v-if="centerItem" :item="centerItem" selected :busy="actionBusy" :wallet-address="connectedWalletAddress" :wallet-ready="walletActionReady" :wallet-reason="walletActionReason" @acquire="acquire" @buy="buy" @price="setPrice" @unlist="unlist" @auction="createAuction" @bid="bid" @settle="settle" @cancel="cancel" /></template>
    </template>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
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
const currentWalletAccount = computed(() => {
  // TonConnectUI is framework-neutral. Proof status is the reactive signal
  // published by its provider whenever the underlying account changes.
  void main.tonWalletProofStatus;
  return tonConnectUI.account;
});
const connectedWalletAddress = computed(() => currentWalletAccount.value?.address || '');
const walletConnection = computed(() => flower.tonConnectionState(currentWalletAccount.value));
const walletProofReady = computed(() => {
  const account = currentWalletAccount.value;
  const proof = main.tonWalletProof;
  return walletConnection.value.ready
    && main.tonWalletProofStatus === 'ready'
    && Number(proof?.expiresAt) > Date.now()
    && sameTonAddress(proof?.walletAddress, account?.address)
    && String(proof?.chain || '') === String(account?.chain || '');
});
const walletActionReady = computed(() => walletConnection.value.ready && walletProofReady.value);
const walletActionReason = computed(() => {
  if (!walletConnection.value.ready) return walletConnection.value.reason;
  if (walletProofReady.value) return '';
  if (main.tonWalletProofStatus === 'error') return main.tonWalletProofError;
  if (main.tonWalletProofStatus === 'idle' || main.tonWalletProofStatus === 'loading') {
    return 'TON wallet ownership is being verified.';
  }
  return 'Disconnect and reconnect the TON wallet to verify ownership.';
});
const walletConnectionKey = computed(() => [
  currentWalletAccount.value?.address || '',
  currentWalletAccount.value?.chain || '',
  main.tonWalletProofStatus,
  main.tonWalletProofError,
  main.tonWalletProof?.walletAddress || '',
  main.tonWalletProof?.chain || '',
  main.tonWalletProof?.expiresAt || '',
].join('|'));
const chainDisconnected = computed(() => props.context === 'chain' && !walletConnection.value.connected);
const chainUnavailable = computed(() => props.context === 'chain'
  && walletConnection.value.connected
  && (!walletConnection.value.ready
    || main.tonWalletProofStatus === 'error'
    || (main.tonWalletProofStatus === 'ready' && !walletProofReady.value)));
const chainProofPending = computed(() => props.context === 'chain'
  && walletConnection.value.ready
  && !walletProofReady.value
  && !chainUnavailable.value);
const visibleItems = computed(() => props.context === 'chain'
  ? market.items.filter((item: any) => sameTonAddress(item.ownerAddress, connectedWalletAddress.value))
  : market.items);
const catalogRecoveryIncomplete = computed(() => Boolean(market.catalogProgress && !market.catalogProgress.complete));
const catalogProgressMessage = computed(() => {
  const progress = market.catalogProgress;
  if (!progress) return '';
  const recovered = progress.total - progress.remaining;
  return market.catalogRecoveryStalled
    ? `TON catalog recovery paused at ${recovered} of ${progress.total} chain records.`
    : `Recovering TON catalog… ${recovered} of ${progress.total} chain records checked.`;
});
const emptyMessage = computed(() => props.context === 'chain'
  ? 'No on-chain DNA found for the connected wallet on this network.'
  : 'No minted lineages match these filters.');
const centerItem = computed(() => {
  const graphNode = market.graph.nodes.find((node) => node.id === market.graph.centerId);
  const marketNode = visibleItems.value.find((node) => node.id === market.graph.centerId);
  return graphNode ? { ...graphNode, auction: marketNode?.auction || null } : marketNode;
});
const fetchPage = async (page = 1) => {
  if (props.context === 'chain') await main.requireProvedTonWallet(tonConnectUI.account);
  return market.fetchItems(page, props.context === 'chain' ? { mine: true } : {});
};
const refresh = () => fetchPage(1);
const fetchPageSafely = async (page = 1) => {
  try { return await fetchPage(page); } catch { return null; }
};
const select = (id) => { selectedId.value = id; };
const openGraph = async (id) => { if (!id) return; selectedId.value = id; view.value = 'graph'; await market.fetchGraph(id); };
const openGraphSafely = async (id) => {
  try { return await openGraph(id); } catch {
    if (selectedId.value === id && !market.graph.nodes.length) selectedId.value = null;
    return null;
  }
};
const openFirstVisibleGraph = () => {
  const firstId = visibleItems.value[0]?.id;
  if (props.context !== 'chain'
    || view.value !== 'graph'
    || !firstId
    || selectedId.value
    || market.graph.nodes.length) return null;
  return openGraphSafely(firstId);
};
const retryRefresh = async () => {
  const result = await fetchPageSafely(1);
  if (result) await openFirstVisibleGraph();
  return result;
};
const setSort = async (value: string) => { market.sort = value; return retryRefresh(); };
const setFilter = async (value: string) => { market.filter = value; return retryRefresh(); };
onMounted(async () => {
  if (props.context === 'chain' && !walletProofReady.value) return;
  const result = await fetchPageSafely(1);
  if (!result) return;
  if (props.initialView === 'graph') await openFirstVisibleGraph();
});
onUnmounted(() => market.stopCatalogRecovery());
watch(walletConnectionKey, async () => {
  if (props.context !== 'chain') return;
  market.resetCatalog();
  selectedId.value = null;
  if (!walletProofReady.value) return;
  const result = await fetchPageSafely(1);
  if (!result) return;
  await openFirstVisibleGraph();
});
watch(() => visibleItems.value[0]?.id || null, async () => {
  await openFirstVisibleGraph();
});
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
const adopt = async (nodeId, acquiredContext: { id?: string; source?: any[] } | null = null) => {
  if (!nodeId) throw new Error('This TON DNA has no recoverable Edenica lineage metadata yet.');
  const acquired = await main.lineageAction('loadNode', { nodeId });
  flower.setEnvironmentContextSource(acquired.context.source, 'acquired');
  const genotype = flower.genotypeFromHexString(acquired.node.genotypeHex);
  const instance = flower.createFlower(genotype);
  lineage.addAcquiredNode(acquired.node, instance, acquired.context.source);
  if (acquiredContext?.id && Array.isArray(acquiredContext.source)) {
    lineage.addAcquiredContext(nodeId, acquiredContext.id, acquiredContext.source);
  }
};
const provedWalletAddress = async () => {
  const account = tonConnectUI.account;
  const connection = flower.tonConnectionState(account);
  if (!connection.ready || !account) throw new Error(connection.reason);
  return main.requireProvedTonWallet(account);
};
const acquire = (item) => act('DNA added to Lab', async () => {
  if (!item.lineageNodeId) throw new Error('This TON DNA has no recoverable Edenica lineage metadata yet.');
  await provedWalletAddress();
  const acquisition = await main.lineageAction('acquireTon', { nodeId:item.lineageNodeId, tonDnaId:item.tonDnaId });
  await adopt(item.lineageNodeId, acquisition.context);
});
const buy = (item) => act('DNA purchased', async () => {
  if (!item.lineageNodeId) throw new Error('This TON DNA is visible but its app lineage metadata is unavailable.');
  const ownerAddress = await provedWalletAddress();
  await flower.buyDna(tonConnectUI, item.tonDnaId, item.tonPriceNano, ownerAddress);
  const acquisition = await main.lineageAction('acquireTon', { nodeId:item.lineageNodeId, tonDnaId:item.tonDnaId });
  await adopt(item.lineageNodeId, acquisition.context);
});
const setPrice = (item, priceTon) => act('DNA listed', async () => {
  const ownerAddress = await provedWalletAddress();
  await flower.setDnaPrice(tonConnectUI, item.tonDnaId, toNano(String(priceTon)), ownerAddress);
  await flower.toggleDnaSale(tonConnectUI, item.tonDnaId, true, ownerAddress);
  if (item.lineageNodeId) {
    const acquisition = await main.lineageAction('acquireTon', { nodeId:item.lineageNodeId, tonDnaId:item.tonDnaId });
    await adopt(item.lineageNodeId, acquisition.context);
  }
});
const unlist = (item) => act('DNA unlisted', async () => {
  const ownerAddress = await provedWalletAddress();
  await flower.toggleDnaSale(tonConnectUI, item.tonDnaId, false, ownerAddress);
  if (item.lineageNodeId) {
    const acquisition = await main.lineageAction('acquireTon', { nodeId:item.lineageNodeId, tonDnaId:item.tonDnaId });
    await adopt(item.lineageNodeId, acquisition.context);
  }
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
.catalog-progress { @apply flex items-center justify-between gap-3; }
.catalog-progress button { @apply min-h-9 shrink-0; }
.state { @apply text-sm text-dark-400; }
.error { @apply flex items-center justify-between gap-3 rounded-xl border border-red-500/20 bg-red-950/35 p-3 text-xs text-red-200; }
.error span { @apply min-w-0 flex-1; }
.error button { @apply min-h-9 shrink-0; }
.more { @apply mx-auto min-h-10 px-4; }
</style>
