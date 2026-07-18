import { Address } from '@ton/core';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDevelopmentSession } from '../../src/store/devSession.js';
import { useStore } from '../../src/store/index.js';

vi.mock('@telegram-apps/sdk-vue', () => {
  const openInvoice = Object.assign(vi.fn(), { isAvailable: () => false });
  const shareURL = Object.assign(vi.fn(), { isAvailable: () => false });
  return {
    openInvoice,
    shareURL,
    retrieveRawInitData: () => 'signed-init-data',
    retrieveLaunchParams: () => ({ tgWebAppPlatform: 'android' }),
  };
});

const walletAddress = Address.parseRaw(`0:${'11'.repeat(32)}`).toRawString();
const otherWalletAddress = Address.parseRaw(`0:${'22'.repeat(32)}`).toRawString();
const account = {
  address: walletAddress,
  chain: '-3',
  walletStateInit: 'state-init',
};
const proof = {
  timestamp: 1,
  domain: { lengthBytes: 11, value: 'example.com' },
  payload: 'challenge',
  signature: 'signature',
};

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key); },
    setItem: (key, value) => { values.set(key, String(value)); },
  };
}

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accepted) => { resolve = accepted; });
  return { promise, resolve };
}

describe('TON proof client lifecycle', () => {
  let storage: Storage;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setActivePinia(createPinia());
    storage = memoryStorage();
    fetchMock = vi.fn();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { location: { search: '' } });
    vi.stubGlobal('fetch', fetchMock);
  });

  const synchronizedStore = async () => {
    const snapshot = createDevelopmentSession(Date.now(), {
      storage: memoryStorage(),
      storageKey: 'proof-test-fixture',
    }).userSnapshot();
    snapshot.id = '123456';
    fetchMock.mockResolvedValueOnce(jsonResponse(snapshot));
    const store = useStore();
    await store.syncData();
    expect(store.authenticated).toBe(true);
    return store;
  };

  it('revokes a token returned after the wallet context has changed', async () => {
    const store = await synchronizedStore();
    const verificationResponse = deferred<Response>();
    const token = 'A'.repeat(43);
    fetchMock
      .mockReturnValueOnce(verificationResponse.promise)
      .mockResolvedValueOnce(jsonResponse({ revoked: true }));

    const epoch = store.beginTonWalletSessionContext(`${account.address}|${account.chain}`);
    const verification = store.verifyTonWalletProof(account, proof, epoch);
    store.beginTonWalletSessionContext('another-wallet|-3');
    verificationResponse.resolve(jsonResponse({
      sessionToken: token,
      walletAddress,
      chain: '-3',
      verifiedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    }));

    await expect(verification).resolves.toBeNull();
    expect(store.tonWalletProof).toBeNull();
    expect(fetchMock).toHaveBeenNthCalledWith(3, '/api/tonconnect-proof', expect.objectContaining({
      headers: expect.objectContaining({
        Authorization: 'signed-init-data',
        'X-Edenica-Wallet-Session': token,
      }),
    }));
  });

  it('keeps its captured valid session without overwriting another tab token', async () => {
    const store = await synchronizedStore();
    const oldToken = 'B'.repeat(43);
    const newToken = 'C'.repeat(43);
    const key = 'edenica:ton-proof:123456';
    storage.setItem(key, oldToken);
    const sessionResponse = deferred<Response>();
    fetchMock.mockReturnValueOnce(sessionResponse.promise);

    const epoch = store.beginTonWalletSessionContext(`${account.address}|${account.chain}`);
    const restoring = store.restoreTonWalletSession(account, epoch);
    storage.setItem(key, newToken);
    sessionResponse.resolve(jsonResponse({
      walletAddress,
      chain: '-3',
      verifiedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    }));

    await expect(restoring).resolves.toMatchObject({ walletAddress, chain: '-3' });
    expect(store.tonWalletProof).toMatchObject({ walletAddress, chain: '-3' });
    expect(storage.getItem(key)).toBe(newToken);
  });

  it('does not let an older restore replace a newer token accepted in this tab', async () => {
    const store = await synchronizedStore();
    const oldToken = 'H'.repeat(43);
    const newToken = 'I'.repeat(43);
    const key = 'edenica:ton-proof:123456';
    storage.setItem(key, oldToken);
    const restoreResponse = deferred<Response>();
    fetchMock.mockReturnValueOnce(restoreResponse.promise);
    const epoch = store.beginTonWalletSessionContext(`${account.address}|${account.chain}`);
    const restoring = store.restoreTonWalletSession(account, epoch);

    const newVerifiedAt = Date.now();
    fetchMock.mockResolvedValueOnce(jsonResponse({
      sessionToken: newToken,
      walletAddress,
      chain: '-3',
      verifiedAt: newVerifiedAt,
      expiresAt: newVerifiedAt + 60_000,
    }));
    await store.verifyTonWalletProof(account, proof, epoch);
    restoreResponse.resolve(jsonResponse({
      walletAddress,
      chain: '-3',
      verifiedAt: newVerifiedAt - 1,
      expiresAt: newVerifiedAt + 60_000,
    }));

    await expect(restoring).resolves.toBeNull();
    expect(store.tonWalletProof).toMatchObject({ walletAddress, verifiedAt: newVerifiedAt });
    expect(storage.getItem(key)).toBe(newToken);
  });

  it('does not delete another wallet tab\'s valid stored session', async () => {
    const store = await synchronizedStore();
    const otherWalletToken = 'J'.repeat(43);
    const key = 'edenica:ton-proof:123456';
    storage.setItem(key, otherWalletToken);
    fetchMock.mockResolvedValueOnce(jsonResponse({
      walletAddress: otherWalletAddress,
      chain: '-3',
      verifiedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    }));
    const epoch = store.beginTonWalletSessionContext(`${account.address}|${account.chain}`);

    await expect(store.restoreTonWalletSession(account, epoch)).resolves.toBeNull();
    expect(store.tonWalletProof).toBeNull();
    expect(storage.getItem(key)).toBe(otherWalletToken);
  });

  it('does not revoke a shared stored token this tab never accepted', async () => {
    const store = await synchronizedStore();
    const otherTabToken = 'K'.repeat(43);
    const key = 'edenica:ton-proof:123456';
    storage.setItem(key, otherTabToken);
    const epoch = store.beginTonWalletSessionContext('');

    await expect(store.revokeTonWalletSession(epoch)).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storage.getItem(key)).toBe(otherTabToken);
  });

  it('keeps a newer verified session when an older revoke response arrives late', async () => {
    const store = await synchronizedStore();
    const oldToken = 'D'.repeat(43);
    const newToken = 'E'.repeat(43);
    const key = 'edenica:ton-proof:123456';
    const oldVerifiedAt = Date.now();
    storage.setItem(key, oldToken);
    fetchMock.mockResolvedValueOnce(jsonResponse({
      walletAddress,
      chain: '-3',
      verifiedAt: oldVerifiedAt,
      expiresAt: oldVerifiedAt + 60_000,
    }));
    const connectedEpoch = store.beginTonWalletSessionContext(`${account.address}|${account.chain}`);
    await store.restoreTonWalletSession(account, connectedEpoch);

    const revokeResponse = deferred<Response>();
    fetchMock.mockReturnValueOnce(revokeResponse.promise);
    const disconnectedEpoch = store.beginTonWalletSessionContext('');
    const revoking = store.revokeTonWalletSession(disconnectedEpoch);

    const newVerifiedAt = oldVerifiedAt + 1;
    fetchMock.mockResolvedValueOnce(jsonResponse({
      sessionToken: newToken,
      walletAddress,
      chain: '-3',
      verifiedAt: newVerifiedAt,
      expiresAt: newVerifiedAt + 60_000,
    }));
    const reconnectedEpoch = store.beginTonWalletSessionContext(`${account.address}|${account.chain}`);
    await store.verifyTonWalletProof(account, proof, reconnectedEpoch);
    revokeResponse.resolve(jsonResponse({ revoked: true }));
    await revoking;

    expect(store.tonWalletProof).toMatchObject({ walletAddress, verifiedAt: newVerifiedAt });
    expect(store.tonWalletProofStatus).toBe('ready');
    expect(storage.getItem(key)).toBe(newToken);
  });
});
