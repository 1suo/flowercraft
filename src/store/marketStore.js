import { ref } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';

export const useMarketStore = defineStore('market', () => {
  const mainStore = useStore();
  const items = ref(/** @type {any[]} */ ([]));
  const page = ref(1);
  const hasMore = ref(false);
  const sort = ref('latest');
  const filter = ref('all');
  const graph = ref(/** @type {any} */ ({ centerId: null, nodes: [], contexts: {} }));
  const loading = ref(false);
  const error = ref('');

  const fetchItems = async (nextPage = 1) => {
    loading.value = true;
    error.value = '';
    try {
      const result = await mainStore.apiFetch(`/api/market?sort=${encodeURIComponent(sort.value)}&filter=${encodeURIComponent(filter.value)}&page=${nextPage}`);
      items.value = nextPage === 1 ? result.items : [...items.value, ...result.items];
      page.value = result.page;
      hasMore.value = result.hasMore;
      return result;
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Market unavailable.';
      throw cause;
    } finally { loading.value = false; }
  };

  const fetchGraph = async (nodeId) => {
    loading.value = true;
    error.value = '';
    try {
      graph.value = await mainStore.apiFetch(`/api/lineages?nodeId=${encodeURIComponent(nodeId)}`);
      return graph.value;
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Lineage graph unavailable.';
      throw cause;
    } finally { loading.value = false; }
  };

  const setSort = async (value) => { sort.value = value; return fetchItems(1); };
  const setFilter = async (value) => { filter.value = value; return fetchItems(1); };
  const createAuction = (nodeId, openingBid) => mainStore.marketAction('createAuction', { nodeId, openingBid });
  const bid = (auctionId, amount) => mainStore.marketAction('bid', { auctionId, amount });
  const settle = (auctionId) => mainStore.marketAction('settleAuction', { auctionId });
  const cancel = (auctionId) => mainStore.marketAction('cancelAuction', { auctionId });

  return { items, page, hasMore, sort, filter, graph, loading, error, fetchItems, fetchGraph, setSort, setFilter, createAuction, bid, settle, cancel };
});
