import { ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';

const CATALOG_CONTINUATION_DELAY_MS = 750;

export function normalizeCatalogProgress(value) {
  const total = Number(value?.total);
  const remaining = Number(value?.remaining);
  if (!Number.isSafeInteger(total) || total < 0
    || !Number.isSafeInteger(remaining) || remaining < 0 || remaining > total
    || value?.complete !== (remaining === 0)) return null;
  return { complete: remaining === 0, remaining, total };
}

export function catalogRecoveryAdvanced(previous, next) {
  if (!previous || !next) return false;
  return next.total - next.remaining > previous.total - previous.remaining;
}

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
  const catalogProgress = ref(/** @type {null|{complete:boolean,remaining:number,total:number}} */ (null));
  const catalogRecoveryStalled = ref(false);
  let readRevision = 0;
  let graphReadRevision = 0;
  let catalogContinuationTimer = null;
  const accountId = () => String(mainStore.profile?.id || '');

  const stopCatalogRecovery = () => {
    if (catalogContinuationTimer !== null) clearTimeout(catalogContinuationTimer);
    catalogContinuationTimer = null;
  };

  const resetCatalog = () => {
    stopCatalogRecovery();
    readRevision += 1;
    graphReadRevision += 1;
    items.value = [];
    page.value = 1;
    hasMore.value = false;
    graph.value = { centerId: null, nodes: [], contexts: {} };
    loading.value = false;
    error.value = '';
    catalogProgress.value = null;
    catalogRecoveryStalled.value = false;
  };

  const scheduleCatalogContinuation = (revision, readAccountId, mine) => {
    stopCatalogRecovery();
    catalogContinuationTimer = setTimeout(() => {
      catalogContinuationTimer = null;
      if (revision !== readRevision || readAccountId !== accountId()) return;
      void fetchItems(1, { mine, continuation: true }).catch(() => {});
    }, CATALOG_CONTINUATION_DELAY_MS);
  };

  const fetchItems = async (nextPage = 1, options = {}) => {
    const continuation = options.continuation === true;
    if (!continuation) {
      stopCatalogRecovery();
      catalogRecoveryStalled.value = false;
    }
    const previousProgress = catalogProgress.value;
    const revision = ++readRevision;
    const readAccountId = accountId();
    if (!continuation) {
      loading.value = true;
      error.value = '';
    }
    try {
      const mine = options.mine ? '&mine=1' : '';
      const result = await mainStore.apiFetch(`/api/market?sort=${encodeURIComponent(sort.value)}&filter=${encodeURIComponent(filter.value)}&page=${nextPage}${mine}`);
      if (revision !== readRevision || readAccountId !== accountId()) return result;
      const acceptedItems = nextPage === 1 ? result.items : [...items.value, ...result.items];
      items.value = [...new Map(acceptedItems.map((item) => [String(item.id), item])).values()];
      page.value = result.page;
      hasMore.value = result.hasMore;
      const nextProgress = normalizeCatalogProgress(result.catalogProgress);
      catalogProgress.value = nextProgress;
      if (!nextProgress || nextProgress.complete) {
        stopCatalogRecovery();
        catalogRecoveryStalled.value = false;
      } else if (continuation && !catalogRecoveryAdvanced(previousProgress, nextProgress)) {
        stopCatalogRecovery();
        catalogRecoveryStalled.value = true;
      } else {
        catalogRecoveryStalled.value = false;
        scheduleCatalogContinuation(revision, readAccountId, options.mine === true);
      }
      return result;
    } catch (cause) {
      if (revision !== readRevision || readAccountId !== accountId()) return null;
      if (continuation) catalogRecoveryStalled.value = true;
      else error.value = cause instanceof Error ? cause.message : 'Market unavailable.';
      stopCatalogRecovery();
      throw cause;
    } finally {
      if (!continuation && revision === readRevision && readAccountId === accountId()) loading.value = false;
    }
  };

  const fetchGraph = async (nodeId) => {
    const revision = ++graphReadRevision;
    const readAccountId = accountId();
    loading.value = true;
    error.value = '';
    try {
      const tonDnaId = String(nodeId).startsWith('ton:') ? String(nodeId).slice(4) : String(nodeId);
      const result = await mainStore.apiFetch(`/api/market?graph=${encodeURIComponent(tonDnaId)}`);
      if (revision === graphReadRevision && readAccountId === accountId()) graph.value = result;
      return result;
    } catch (cause) {
      if (revision !== graphReadRevision || readAccountId !== accountId()) return null;
      error.value = cause instanceof Error ? cause.message : 'Lineage graph unavailable.';
      throw cause;
    } finally {
      if (revision === graphReadRevision && readAccountId === accountId()) loading.value = false;
    }
  };

  const setSort = async (value) => { sort.value = value; return fetchItems(1); };
  const setFilter = async (value) => { filter.value = value; return fetchItems(1); };
  const createAuction = (item, openingBid) => mainStore.marketAction('createAuction', {
    nodeId: item.lineageNodeId,
    contextId: item.contextId || item.effectiveContextId,
    tonDnaId: item.tonDnaId,
    openingBid,
  });
  const bid = (auctionId, amount) => mainStore.marketAction('bid', { auctionId, amount });
  const settle = (auctionId) => mainStore.marketAction('settleAuction', { auctionId });
  const cancel = (auctionId) => mainStore.marketAction('cancelAuction', { auctionId });

  watch(accountId, resetCatalog, { flush: 'sync' });

  return {
    items,
    page,
    hasMore,
    sort,
    filter,
    graph,
    loading,
    error,
    catalogProgress,
    catalogRecoveryStalled,
    stopCatalogRecovery,
    resetCatalog,
    fetchItems,
    fetchGraph,
    setSort,
    setFilter,
    createAuction,
    bid,
    settle,
    cancel,
  };
});
