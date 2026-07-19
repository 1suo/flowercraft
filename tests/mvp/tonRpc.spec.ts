import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/_utils/http';
import { serverTonRateLimitError } from '../../api/_utils/tonRpc';
import lineageApiSource from '../../api/lineages.ts?raw';
import tonCatalogSource from '../../api/_utils/tonCatalog.ts?raw';
import flowerStoreSource from '../../src/store/flowerStore.js?raw';
import {
  createTonRpcGate,
  isTonRateLimitError,
  paceTonClientGetters,
  TonRpcRateLimitError,
} from '../../src/contracts/tonRpc';

describe('TON RPC pacing', () => {
  it('recognizes Toncenter rate-limit response shapes', () => {
    expect(isTonRateLimitError(new Error('Received error: {"ok":false,"error":"Ratelimit exceed"}'))).toBe(true);
    expect(isTonRateLimitError({ response: { status: 429 } })).toBe(true);
    expect(isTonRateLimitError(new Error('Unable to execute get method. Got exit_code: 9'))).toBe(false);
  });

  it('paces and boundedly retries anonymous getters without real delays', async () => {
    let clock = 0;
    const sleeps: number[] = [];
    const gate = createTonRpcGate({
      intervalMs: 1_000,
      maxAttempts: 3,
      now: () => clock,
      sleep: async (delay: number) => {
        sleeps.push(delay);
        clock += delay;
      },
    });
    const getter = vi.fn()
      .mockRejectedValueOnce(new Error('Request failed with status code 429'))
      .mockRejectedValueOnce(new Error('Ratelimit exceed'))
      .mockResolvedValue('ok');

    await expect(gate(getter)).resolves.toBe('ok');
    expect(getter).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([1_000, 2_000]);
  });

  it('maps exhausted anonymous rate limits and does not retry unrelated failures', async () => {
    let clock = 0;
    const gate = createTonRpcGate({
      intervalMs: 10,
      maxAttempts: 2,
      now: () => clock,
      sleep: async (delay: number) => { clock += delay; },
    });
    const rateLimited = vi.fn(async () => { throw new Error('Too many requests'); });
    const mapped = new Error('mapped');
    await expect(gate(rateLimited, () => mapped)).rejects.toBe(mapped);
    expect(rateLimited).toHaveBeenCalledTimes(2);

    const unavailable = new Error('contract getter failed');
    const failed = vi.fn(async () => { throw unavailable; });
    await expect(gate(failed)).rejects.toBe(unavailable);
    expect(failed).toHaveBeenCalledOnce();
  });

  it('serializes concurrent anonymous getters while leaving keyed clients unchanged', async () => {
    let clock = 0;
    const sleeps: number[] = [];
    const gate = createTonRpcGate({
      intervalMs: 1_000,
      maxAttempts: 1,
      now: () => clock,
      sleep: async (delay: number) => {
        sleeps.push(delay);
        clock += delay;
      },
    });
    const anonymous = { runMethod: vi.fn(async (value: string) => value) };
    paceTonClientGetters(anonymous, { gate });
    await expect(Promise.all([anonymous.runMethod('first'), anonymous.runMethod('second')]))
      .resolves.toEqual(['first', 'second']);
    expect(sleeps).toEqual([1_000]);

    const keyed = { runMethod: vi.fn(async () => 'direct') };
    const original = keyed.runMethod;
    paceTonClientGetters(keyed, {
      apiKey: 'configured-key',
      gate: async () => { throw new Error('gate should not run'); },
    });
    expect(keyed.runMethod).toBe(original);
    await expect(keyed.runMethod()).resolves.toBe('direct');
  });

  it('uses retryable typed errors at server and browser boundaries', () => {
    expect(serverTonRateLimitError()).toMatchObject({
      status: 503,
      code: 'ton_rpc_rate_limited',
    });
    expect(serverTonRateLimitError()).toBeInstanceOf(ApiError);
    expect(new TonRpcRateLimitError()).toMatchObject({ code: 'ton_rpc_rate_limited' });
  });

  it('routes mint and catalog getters through the paced clients', () => {
    expect(lineageApiSource).not.toMatch(/new TonClient/);
    expect(lineageApiSource.match(/createServerTonClient\(endpoint\)/g)).toHaveLength(4);
    expect(tonCatalogSource).not.toMatch(/new TonClient/);
    expect(tonCatalogSource.match(/createServerTonClient\(identity\.endpoint\)/g)).toHaveLength(2);
    expect(tonCatalogSource).toMatch(/ANONYMOUS_CATALOG_REFRESH = 4/);
    expect(tonCatalogSource).toMatch(/TON_RPC_API_KEY[\s\S]*plan\.refreshIds\.slice\(0, ANONYMOUS_CATALOG_REFRESH\)/);
    expect(flowerStoreSource).toMatch(/VITE_TON_RPC_API_KEY[\s\S]*paceTonClientGetters\(/);
    expect(flowerStoreSource).not.toMatch(/process\.env\.TON_RPC_API_KEY/);
  });
});
