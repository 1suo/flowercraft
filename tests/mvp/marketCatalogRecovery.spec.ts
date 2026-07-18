import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ mainStore: null as any }));

vi.mock('../../src/store/index.js', () => ({
  useStore: () => mocks.mainStore,
}));

import {
  catalogRecoveryAdvanced,
  normalizeCatalogProgress,
  useMarketStore,
} from '../../src/store/marketStore.js';

const response = (remaining: number, total = 16, items: any[] = []) => ({
  items,
  page: 1,
  pageSize: 20,
  hasMore: false,
  catalogProgress: { complete: remaining === 0, remaining, total },
});

describe('market catalog recovery continuation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.mainStore = reactive({ profile: { id: 'account-a' }, apiFetch: vi.fn() });
    setActivePinia(createPinia());
  });

  afterEach(() => vi.useRealTimers());

  it('normalizes explicit progress and advances by completed identities', () => {
    expect(normalizeCatalogProgress({ complete: false, remaining: 8, total: 16 }))
      .toEqual({ complete: false, remaining: 8, total: 16 });
    expect(normalizeCatalogProgress({ complete: true, remaining: 1, total: 16 })).toBeNull();
    expect(catalogRecoveryAdvanced(
      { complete: false, remaining: 8, total: 16 },
      { complete: false, remaining: 7, total: 17 },
    )).toBe(true);
  });

  it('delays bounded continuation requests while recovery advances and stops on completion', async () => {
    mocks.mainStore.apiFetch
      .mockResolvedValueOnce(response(8, 16, [{ id: 'ton:0' }]))
      .mockResolvedValueOnce({ centerId: 'ton:0', nodes: [], contexts: {} })
      .mockResolvedValueOnce(response(0, 16, [{ id: 'ton:15' }]));
    const market = useMarketStore();

    await market.fetchItems(1, { mine: true });
    expect(mocks.mainStore.apiFetch).toHaveBeenCalledTimes(1);
    expect(market.catalogProgress).toEqual({ complete: false, remaining: 8, total: 16 });
    await market.fetchGraph('ton:0');

    await vi.advanceTimersByTimeAsync(750);
    expect(mocks.mainStore.apiFetch).toHaveBeenCalledTimes(3);
    expect(mocks.mainStore.apiFetch).toHaveBeenLastCalledWith(expect.stringContaining('&mine=1'));
    expect(market.catalogProgress).toEqual({ complete: true, remaining: 0, total: 16 });
    expect(market.items.map((item) => item.id)).toEqual(['ton:15']);

    await vi.runOnlyPendingTimersAsync();
    expect(mocks.mainStore.apiFetch).toHaveBeenCalledTimes(3);
  });

  it('stops continuation on stalled progress, reset, and account change', async () => {
    mocks.mainStore.apiFetch
      .mockResolvedValueOnce(response(8))
      .mockResolvedValueOnce(response(8));
    const market = useMarketStore();

    await market.fetchItems();
    await vi.advanceTimersByTimeAsync(750);
    expect(mocks.mainStore.apiFetch).toHaveBeenCalledTimes(2);
    expect(market.catalogRecoveryStalled).toBe(true);
    await vi.runOnlyPendingTimersAsync();
    expect(mocks.mainStore.apiFetch).toHaveBeenCalledTimes(2);

    mocks.mainStore.apiFetch.mockResolvedValueOnce(response(8));
    await market.fetchItems();
    market.resetCatalog();
    await vi.runOnlyPendingTimersAsync();
    expect(mocks.mainStore.apiFetch).toHaveBeenCalledTimes(3);
    expect(market.catalogProgress).toBeNull();

    mocks.mainStore.apiFetch.mockResolvedValueOnce(response(8));
    await market.fetchItems();
    mocks.mainStore.profile = { id: 'account-b' };
    await vi.runOnlyPendingTimersAsync();
    expect(mocks.mainStore.apiFetch).toHaveBeenCalledTimes(4);
    expect(market.catalogProgress).toBeNull();
  });
});
