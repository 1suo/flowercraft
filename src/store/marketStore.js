import { ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';
import { useLineageStore } from './lineageStore.js';

export const useMarketStore = defineStore('market', () => {
  const mainStore = useStore();
  const lineageStore = useLineageStore();
  const items = ref(/** @type {any[]} */ ([]));
  const page = ref(1);
  const hasMore = ref(false);
  const sort = ref('latest');
  const filter = ref('all');
  const graph = ref(/** @type {any} */ ({ centerId: null, nodes: [], contexts: {} }));
  const loading = ref(false);
  const error = ref('');
  let readRevision = 0;
  const accountId = () => String(mainStore.profile?.id || '');

  const resetCatalog = () => {
    readRevision += 1;
    items.value = [];
    page.value = 1;
    hasMore.value = false;
    graph.value = { centerId: null, nodes: [], contexts: {} };
    loading.value = false;
    error.value = '';
  };

  const fetchItems = async (nextPage = 1, options = {}) => {
    const revision = ++readRevision;
    const readAccountId = accountId();
    loading.value = true;
    error.value = '';
    try {
      const owner = options.ownerAddress ? `&ownerAddress=${encodeURIComponent(options.ownerAddress)}` : '';
      const result = await mainStore.apiFetch(`/api/market?sort=${encodeURIComponent(sort.value)}&filter=${encodeURIComponent(filter.value)}&page=${nextPage}${owner}`);
      if (revision !== readRevision || readAccountId !== accountId()) return result;
      const acceptedItems = nextPage === 1 ? result.items : [...items.value, ...result.items];
      items.value = [...new Map(acceptedItems.map((item) => [String(item.id), item])).values()];
      for (const item of result.items || []) {
        if (!item.lineageNodeId || !lineageStore.nodes[item.lineageNodeId]) continue;
        lineageStore.nodes[item.lineageNodeId] = {
          ...lineageStore.nodes[item.lineageNodeId],
          tonDnaId: item.tonDnaId,
          tonOwnerAddress: item.ownerAddress,
          preview: item.preview || lineageStore.nodes[item.lineageNodeId].preview || null,
          thumbnailUrl: item.thumbnailUrl || lineageStore.nodes[item.lineageNodeId].thumbnailUrl || null,
        };
      }
      page.value = result.page;
      hasMore.value = result.hasMore;
      return result;
    } catch (cause) {
      if (revision !== readRevision || readAccountId !== accountId()) return null;
      error.value = cause instanceof Error ? cause.message : 'Market unavailable.';
      throw cause;
    } finally {
      if (revision === readRevision && readAccountId === accountId()) loading.value = false;
    }
  };

  const fetchGraph = async (nodeId) => {
    const revision = ++readRevision;
    const readAccountId = accountId();
    loading.value = true;
    error.value = '';
    try {
      const tonDnaId = String(nodeId).startsWith('ton:') ? String(nodeId).slice(4) : String(nodeId);
      const result = await mainStore.apiFetch(`/api/market?graph=${encodeURIComponent(tonDnaId)}`);
      if (revision === readRevision && readAccountId === accountId()) graph.value = result;
      return result;
    } catch (cause) {
      if (revision !== readRevision || readAccountId !== accountId()) return null;
      error.value = cause instanceof Error ? cause.message : 'Lineage graph unavailable.';
      throw cause;
    } finally {
      if (revision === readRevision && readAccountId === accountId()) loading.value = false;
    }
  };

  const setSort = async (value) => { sort.value = value; return fetchItems(1); };
  const setFilter = async (value) => { filter.value = value; return fetchItems(1); };
  const createAuction = (nodeId, openingBid) => mainStore.marketAction('createAuction', { nodeId, openingBid });
  const bid = (auctionId, amount) => mainStore.marketAction('bid', { auctionId, amount });
  const settle = (auctionId) => mainStore.marketAction('settleAuction', { auctionId });
  const cancel = (auctionId) => mainStore.marketAction('cancelAuction', { auctionId });

  watch(accountId, resetCatalog, { flush: 'sync' });

  return { items, page, hasMore, sort, filter, graph, loading, error, resetCatalog, fetchItems, fetchGraph, setSort, setFilter, createAuction, bid, settle, cancel };
});
