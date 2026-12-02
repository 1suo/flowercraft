import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { openInvoice, retrieveLaunchParams, retrieveRawInitData, shareURL } from '@telegram-apps/sdk-vue';
import { createDevelopmentSession } from './devSession.js';
import { apiErrorMessage } from './apiError.js';
import { normalizeTelegramLaunch } from './telegramLaunch.js';
import { placementRevision as normalizePlacementRevision } from '../contracts/gardenState.js';
import { POLLEN_LEAGUES } from '../contracts/progression.js';
import { ECONOMY } from '../contracts/economy.js';
import { acceptUserSnapshot, isCompleteUserSnapshot, userSnapshotParts } from '../contracts/userState.js';
import { canonicalTonAddress, sameTonAddress } from '../contracts/tonAddress.js';
import {
  FLOWER_PREVIEW_SIZE,
  MINTED_FLOWER_PREVIEW_BUCKET,
  flowerPreviewStoragePath,
} from '../contracts/preview.js';

const requestId = (prefix) => `${prefix}-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
const expectedTonChain = String(import.meta.env.VITE_TON_NETWORK || '').toLowerCase() === 'mainnet' ? '-239' : '-3';
const tonWalletSessionHeader = 'X-Edenica-Wallet-Session';

export const useStore = defineStore('main', () => {
  const snapshot = ref(/** @type {any} */ (null));
  const authStatus = ref('loading');
  const error = ref('');
  const initDataRaw = ref('');
  const leaderboard = ref(/** @type {any} */ ({ league: null, top: [], items: [], page: 1, hasMore: false }));
  const leaderboardLoading = ref(false);
  const leaderboardError = ref('');
  const notifications = ref(/** @type {any[]} */ ([]));
  const notificationsLoading = ref(false);
  const notificationsError = ref('');
  const bankedPollen = ref(0);
  const dailyQuests = ref(/** @type {any[]} */ ([]));
  const acquiredNodeIds = ref(/** @type {string[]} */ ([]));
  const referralLink = ref(/** @type {string|null} */ (null));
  const referralInvites = ref(/** @type {any[]} */ ([]));
  const gardenPlacementRevision = ref(0);
  const tonWalletProof = ref(/** @type {any} */ (null));
  const tonWalletProofStatus = ref('idle');
  const tonWalletProofError = ref('');
  const developmentSession = import.meta.env.DEV ? createDevelopmentSession() : null;
  const usingDevelopmentSession = ref(false);
  let tonWalletSessionToken = '';
  let tonWalletSessionUserId = '';
  let tonWalletSessionEpoch = 0;
  let tonWalletSessionContext = '';
  let leaderboardReadRevision = 0;
  let notificationReadRevision = 0;
  let syncReadRevision = 0;

  const tonProofStorageKey = (userId) => `edenica:ton-proof:${String(userId || '')}`;
  const setTonWalletProofStatus = (status, message = '') => {
    tonWalletProofStatus.value = ['idle', 'loading', 'ready', 'error'].includes(status) ? status : 'error';
    tonWalletProofError.value = tonWalletProofStatus.value === 'error' ? String(message || 'Reconnect the TON wallet to verify ownership.') : '';
  };
  const clearTonWalletMemory = (removeStored = false, expected = null) => {
    const targetToken = String(expected?.token ?? tonWalletSessionToken);
    const targetUserId = String(expected?.userId ?? tonWalletSessionUserId);
    if (removeStored && targetUserId) {
      try {
        if (!expected || localStorage.getItem(tonProofStorageKey(targetUserId)) === targetToken) {
          localStorage.removeItem(tonProofStorageKey(targetUserId));
        }
      } catch {}
    }
    if (expected && (tonWalletSessionToken !== targetToken || tonWalletSessionUserId !== targetUserId)) {
      return false;
    }
    tonWalletSessionToken = '';
    tonWalletSessionUserId = '';
    tonWalletProof.value = null;
    return true;
  };

  const clearSessionState = () => {
    leaderboardReadRevision += 1;
    notificationReadRevision += 1;
    snapshot.value = null;
    acquiredNodeIds.value = [];
    referralLink.value = null;
    referralInvites.value = [];
    gardenPlacementRevision.value = 0;
    clearTonWalletMemory();
    tonWalletSessionContext = '';
    tonWalletSessionEpoch += 1;
    setTonWalletProofStatus('idle');
    leaderboard.value = { league: null, top: [], items: [], page: 1, hasMore: false };
    leaderboardLoading.value = false;
    leaderboardError.value = '';
    notifications.value = [];
    notificationsLoading.value = false;
    notificationsError.value = '';
    bankedPollen.value = 0;
    dailyQuests.value = [];
  };

  const normalizeDailyQuests = (quests) => Array.isArray(quests)
    ? quests.filter((quest) => quest && typeof quest.id === 'string').map((quest) => {
      const target = Math.max(1, Math.floor(Number(quest.target) || 1));
      const progress = Math.max(0, Math.floor(Number(quest.progress) || 0));
      const claimed = Boolean(quest.claimed);
      return {
        ...quest,
        id: String(quest.id),
        title: String(quest.title || quest.id),
        progress,
        target,
        rewardCoins: Math.max(0, Math.floor(Number(quest.rewardCoins) || 0)),
        rewardPollen: Math.max(0, Math.floor(Number(quest.rewardPollen) || 0)),
        claimed,
        claimable: typeof quest.claimable === 'boolean' ? quest.claimable : (!claimed && progress >= target),
      };
    })
    : [];

  const applyAuxState = (source) => {
    if (!source || typeof source !== 'object') return;
    if (source.bankedPollen !== undefined && source.bankedPollen !== null && Number.isFinite(Number(source.bankedPollen))) {
      bankedPollen.value = Math.max(0, Math.floor(Number(source.bankedPollen)));
    }
    if (Array.isArray(source.dailyQuests)) {
      dailyQuests.value = normalizeDailyQuests(source.dailyQuests);
    }
  };

  const profile = computed(() => snapshot.value ? { id: snapshot.value.id, name: snapshot.value.name, username: snapshot.value.username, photoUrl: snapshot.value.photoUrl || null } : null);
  const license = computed(() => snapshot.value?.license || { active: false, source: null });
  const coins = computed(() => snapshot.value?.coins ?? 0);
  const pollen = computed(() => snapshot.value?.pollen ?? 0);
  const growth = computed(() => snapshot.value?.growth || { limit: 0, used: 0, reserved: 0, remaining: 0, resetsAt: 0, refillCost: 0 });
  const seeds = computed(() => snapshot.value?.seeds || { limit: 0, used: 0, remaining: 0, resetsAt: 0 });
  const referral = computed(() => ({
    ...(snapshot.value?.referral || { code: '', count: 0, qualifiedCount: 0, licenseTarget: ECONOMY.licenseReferralCount, vip: false }),
    link: referralLink.value,
  }));
  const task = computed(() => snapshot.value?.task || { complete: false, current: null, upcoming: [] });
  const onboarding = computed(() => snapshot.value?.onboarding || {
    version: 1,
    status: 'active',
    stage: 'grow',
    dismissedTipIds: [],
    completedAt: null,
  });
  const league = computed(() => snapshot.value?.league || POLLEN_LEAGUES[0]);
  const authenticated = computed(() => authStatus.value === 'ready' && Boolean(snapshot.value));
  const devFeatures = computed(() => import.meta.env.VITE_ENABLE_DEV_TABS === 'true');
  const paymentsAvailable = computed(() => authenticated.value && openInvoice.isAvailable());
  const sharingAvailable = computed(() => authenticated.value && shareURL.isAvailable());
  const accountId = () => String(profile.value?.id || '');
  const beginTonWalletSessionContext = (walletKey = '') => {
    const next = `${accountId()}|${usingDevelopmentSession.value ? 'development' : 'server'}|${String(walletKey || '')}`;
    if (next !== tonWalletSessionContext) {
      tonWalletSessionContext = next;
      tonWalletSessionEpoch += 1;
    }
    return tonWalletSessionEpoch;
  };
  const isCurrentTonWalletSession = (epoch, userId) => (
    epoch === tonWalletSessionEpoch && String(userId || '') === accountId()
  );
  const assertActionAccount = (expectedAccountId) => {
    if (!expectedAccountId || expectedAccountId !== accountId()) {
      throw new Error('The authenticated account changed while this action was being completed.');
    }
  };
  const applySnapshot = (incoming) => {
    const { user, metadata } = userSnapshotParts(incoming);
    if (!isCompleteUserSnapshot(user)) throw new Error('Server returned incomplete user state.');
    const accepted = acceptUserSnapshot(snapshot.value, user);
    if (accepted === user) {
      if (snapshot.value && String(snapshot.value.id) !== String(user.id)) clearSessionState();
      if (metadata.acquiredNodeIds) acquiredNodeIds.value = metadata.acquiredNodeIds;
      if (Object.prototype.hasOwnProperty.call(metadata, 'referralLink')) referralLink.value = metadata.referralLink;
      if (metadata.referralInvites) referralInvites.value = metadata.referralInvites;
      applyAuxState({
        bankedPollen: metadata.bankedPollen ?? user.bankedPollen ?? incoming?.bankedPollen,
        dailyQuests: metadata.dailyQuests ?? user.dailyQuests ?? incoming?.dailyQuests,
      });
    }
    snapshot.value = accepted;
    return snapshot.value;
  };

  const launchData = () => {
    try {
      return normalizeTelegramLaunch(retrieveRawInitData(), retrieveLaunchParams(true));
    } catch {
      return { initData: '', startParam: '', telegram: false };
    }
  };

  const apiFetch = async (url, options = {}) => {
    if (usingDevelopmentSession.value) return developmentSession.apiFetch(url, options);
    if (!initDataRaw.value) throw new Error('Open Edenica inside Telegram to authenticate.');
    const response = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        Authorization: initDataRaw.value,
        ...(tonWalletSessionToken ? { 'X-Edenica-Wallet-Session': tonWalletSessionToken } : {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(apiErrorMessage(data, response.status));
    return data;
  };

  const syncData = async () => {
    const revision = ++syncReadRevision;
    error.value = '';
    authStatus.value = 'loading';
    const launch = launchData();
    initDataRaw.value = launch.initData;
    const queryReferral = new URLSearchParams(window.location.search).get('ref') || '';
    if (!initDataRaw.value) {
      if (developmentSession) {
        usingDevelopmentSession.value = true;
        applySnapshot(developmentSession.userSnapshot());
        applyAuxState(developmentSession.auxState?.());
        authStatus.value = 'ready';
        return snapshot.value;
      }
      authStatus.value = launch.telegram ? 'error' : 'required';
      error.value = launch.telegram
        ? 'Telegram opened Edenica without signed user data. Close this view and use the bot’s Play Edenica button.'
        : '';
      clearSessionState();
      return null;
    }
    usingDevelopmentSession.value = false;
    try {
      const incoming = await apiFetch('/api/sync', {
        method: 'POST',
        body: JSON.stringify({ referralCode: launch.startParam || queryReferral }),
      });
      if (revision !== syncReadRevision) return null;
      applySnapshot(incoming);
      applyAuxState(incoming);
      authStatus.value = 'ready';
      return snapshot.value;
    } catch (cause) {
      if (revision !== syncReadRevision) return null;
      error.value = cause instanceof Error ? cause.message : 'Session synchronization failed.';
      authStatus.value = 'error';
      clearSessionState();
      return null;
    }
  };

  const refreshSession = async () => {
    if (!authenticated.value) return snapshot.value;
    if (usingDevelopmentSession.value) {
      applySnapshot(developmentSession.userSnapshot());
      applyAuxState(developmentSession.auxState?.());
      return snapshot.value;
    }
    const revision = ++syncReadRevision;
    const launch = launchData();
    const queryReferral = new URLSearchParams(window.location.search).get('ref') || '';
    const incoming = await apiFetch('/api/sync', {
      method: 'POST',
      body: JSON.stringify({ referralCode: launch.startParam || queryReferral }),
    });
    if (revision !== syncReadRevision) return null;
    applySnapshot(incoming);
    applyAuxState(incoming);
    return snapshot.value;
  };

  const requestTonProofChallenge = async () => {
    if (usingDevelopmentSession.value) throw new Error('TON wallet proof is unavailable in the local development session.');
    return apiFetch('/api/tonconnect-proof', {
      method: 'POST',
      body: JSON.stringify({ action: 'challenge' }),
    });
  };

  const revokeTonWalletToken = async (token, authorization) => {
    if (!token || !authorization) return null;
    const response = await fetch('/api/tonconnect-proof', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: authorization,
        'Content-Type': 'application/json',
        [tonWalletSessionHeader]: token,
      },
      body: JSON.stringify({ action: 'revoke' }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(apiErrorMessage(data, response.status));
    return data;
  };

  const acceptTonWalletSession = (result, token, userId, persistToken = true) => {
    const walletAddress = canonicalTonAddress(result?.walletAddress);
    if (!token || !walletAddress
      || String(result.chain || '') !== expectedTonChain
      || !Number.isSafeInteger(Number(result.expiresAt))
      || Number(result.expiresAt) <= Date.now()) {
      throw new Error('Server returned an invalid TON wallet verification session.');
    }
    tonWalletSessionToken = String(token);
    tonWalletSessionUserId = String(userId);
    tonWalletProof.value = {
      walletAddress,
      chain: String(result.chain),
      verifiedAt: Number(result.verifiedAt) || 0,
      expiresAt: Number(result.expiresAt),
    };
    if (persistToken) {
      try { localStorage.setItem(tonProofStorageKey(userId), tonWalletSessionToken); } catch {}
    }
    return tonWalletProof.value;
  };

  const verifyTonWalletProof = async (account, proof, epoch = tonWalletSessionEpoch) => {
    if (usingDevelopmentSession.value) throw new Error('TON wallet proof is unavailable in the local development session.');
    const userId = accountId();
    const authorization = initDataRaw.value;
    if (!userId || !account?.address || !account?.walletStateInit || !proof) {
      throw new Error('Reconnect the TON wallet to verify ownership.');
    }
    const result = await apiFetch('/api/tonconnect-proof', {
      method: 'POST',
      body: JSON.stringify({
        action: 'verify',
        address: account.address,
        network: account.chain,
        walletStateInit: account.walletStateInit,
        proof,
      }),
    });
    if (!isCurrentTonWalletSession(epoch, userId)) {
      const revoked = await revokeTonWalletToken(result?.sessionToken, authorization).catch(() => null);
      if (revoked?.user && accountId() === userId) applySnapshot(revoked.user);
      return null;
    }
    try {
      assertActionAccount(userId);
      if (!sameTonAddress(result.walletAddress, account.address) || String(result.chain) !== String(account.chain)) {
        throw new Error('Verified TON wallet does not match the connected account.');
      }
      const session = acceptTonWalletSession(result, result.sessionToken, userId);
      if (result.user) applySnapshot(result.user);
      setTonWalletProofStatus('ready');
      return session;
    } catch (cause) {
      const revoked = await revokeTonWalletToken(result?.sessionToken, authorization).catch(() => null);
      clearTonWalletMemory(true, { token: String(result?.sessionToken || ''), userId });
      if (revoked?.user && accountId() === userId) applySnapshot(revoked.user);
      throw cause;
    }
  };

  const restoreTonWalletSession = async (account, epoch = tonWalletSessionEpoch) => {
    if (usingDevelopmentSession.value || !account?.address || !account?.chain) return null;
    const userId = accountId();
    if (!userId) return null;
    const memoryToken = tonWalletSessionUserId === userId ? tonWalletSessionToken : '';
    let token = memoryToken;
    if (!token) {
      try { token = localStorage.getItem(tonProofStorageKey(userId)) || ''; } catch { token = ''; }
    }
    if (!token) return null;
    let removeStoredOnFailure = true;
    try {
      const result = await apiFetch('/api/tonconnect-proof', {
        method: 'POST',
        headers: { [tonWalletSessionHeader]: token },
        body: JSON.stringify({ action: 'session' }),
      });
      // A successful server validation can still belong to another wallet
      // open in another tab. Do not delete that tab's persisted token.
      removeStoredOnFailure = false;
      if (!isCurrentTonWalletSession(epoch, userId)) return null;
      const currentMemoryToken = tonWalletSessionUserId === userId ? tonWalletSessionToken : '';
      if ((memoryToken && currentMemoryToken !== token)
        || (!memoryToken && currentMemoryToken && currentMemoryToken !== token)) return null;
      assertActionAccount(userId);
      if (!sameTonAddress(result.walletAddress, account.address) || String(result.chain) !== String(account.chain)) {
        throw new Error('The cached wallet proof belongs to another TON account.');
      }
      let persistToken = true;
      try {
        const storedToken = localStorage.getItem(tonProofStorageKey(userId)) || '';
        persistToken = !storedToken || storedToken === token;
      } catch {}
      const session = acceptTonWalletSession(result, token, userId, persistToken);
      setTonWalletProofStatus('ready');
      return session;
    } catch {
      if (isCurrentTonWalletSession(epoch, userId)) {
        clearTonWalletMemory(removeStoredOnFailure, { token, userId });
      }
      return null;
    }
  };

  const requireProvedTonWallet = async (account) => {
    if (!account?.address || !account?.chain) throw new Error('Connect a TON wallet first.');
    if (String(account.chain) !== expectedTonChain) throw new Error('The connected wallet is on the wrong TON network.');
    const epoch = beginTonWalletSessionContext(`${account.address}|${account.chain}`);
    // Validate against the server immediately before every protected or
    // irreversible wallet action; a local unexpired timestamp is not proof
    // that another tab has not revoked or rotated this token.
    const session = await restoreTonWalletSession(account, epoch);
    if (!session || !sameTonAddress(session.walletAddress, account.address)
      || String(session.chain) !== String(account.chain)) {
      const message = 'Disconnect and reconnect the TON wallet to verify ownership.';
      setTonWalletProofStatus('error', message);
      throw new Error(message);
    }
    setTonWalletProofStatus('ready');
    return String(session.walletAddress);
  };

  const revokeTonWalletSession = async (epoch = tonWalletSessionEpoch) => {
    const userId = accountId();
    const authorization = initDataRaw.value;
    const token = tonWalletSessionUserId === userId ? tonWalletSessionToken : '';
    try {
      if (token && userId) {
        const result = await revokeTonWalletToken(token, authorization);
        if (accountId() === userId && result?.user) applySnapshot(result.user);
        return result;
      }
      return null;
    } finally {
      clearTonWalletMemory(true, { token, userId });
      if (isCurrentTonWalletSession(epoch, userId)) setTonWalletProofStatus('idle');
    }
  };

  const gameAction = async (action, payload = {}, id = requestId(action)) => {
    const actionAccountId = accountId();
    if (usingDevelopmentSession.value) {
      const result = await developmentSession.gameAction(action, payload, id);
      assertActionAccount(actionAccountId);
      applySnapshot(developmentSession.userSnapshot());
      applyAuxState(developmentSession.auxState?.());
      applyAuxState(result);
      return result;
    }
    const data = await apiFetch('/api/game', {
      method: 'POST',
      body: JSON.stringify({ action, requestId: id, payload }),
    });
    assertActionAccount(actionAccountId);
    if (data.user) applySnapshot(data.user);
    applyAuxState(data);
    applyAuxState(data?.result);
    return data.result;
  };

  const claimDailyQuest = async (questId) => {
    const id = String(questId || '');
    if (!id) throw new Error('Daily quest id is required.');
    const utcDay = new Date().toISOString().slice(0, 10);
    return gameAction('claimDailyQuest', { questId: id }, `daily-quest-${utcDay}-${id}`);
  };

  const lineageAction = async (action, payload = {}) => {
    const actionAccountId = accountId();
    const actionWalletToken = tonWalletSessionToken;
    const data = usingDevelopmentSession.value
      ? await developmentSession.lineageAction(action, payload)
      : await apiFetch('/api/lineages', { method: 'POST', body: JSON.stringify({ action, payload }) });
    assertActionAccount(actionAccountId);
    if (usingDevelopmentSession.value) applySnapshot(developmentSession.userSnapshot());
    else if (data?.user) applySnapshot(data.user);
    if (usingDevelopmentSession.value) applyAuxState(developmentSession.auxState?.());
    applyAuxState(data);
    gardenPlacementRevision.value = Math.max(gardenPlacementRevision.value, normalizePlacementRevision(data?.placementRevision));
    if (data?.acquiredNodeId) {
      acquiredNodeIds.value = [...new Set([...acquiredNodeIds.value, String(data.acquiredNodeId)])];
    }
    if (!usingDevelopmentSession.value && action === 'markMintPending' && actionWalletToken) {
      data.cancelPending = async () => {
        const cleared = await apiFetch('/api/lineages', {
          method: 'POST',
          headers: { [tonWalletSessionHeader]: actionWalletToken },
          body: JSON.stringify({
            action: 'clearMintPending',
            payload: {
              nodeId: payload.nodeId,
              pendingId: data.pendingId,
              createdAt: data.createdAt,
              validUntil: data.validUntil,
            },
          }),
        });
        assertActionAccount(actionAccountId);
        return cleared;
      };
    }
    return data;
  };

  const marketAction = async (action, payload = {}) => {
    const actionAccountId = accountId();
    const data = await apiFetch('/api/market', {
      method: 'POST',
      body: JSON.stringify({ action, payload }),
    });
    assertActionAccount(actionAccountId);
    if (data.user) applySnapshot(data.user);
    applyAuxState(data);
    if (data?.acquiredNodeId) {
      acquiredNodeIds.value = [...new Set([...acquiredNodeIds.value, String(data.acquiredNodeId)])];
    }
    return data;
  };

  const uploadPreview = async (nodeId, contextId, revision, blob) => {
    const actionAccountId = accountId();
    if (usingDevelopmentSession.value) {
      const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
      const contentHash = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
      const preview = {
        contentHash,
        contextId,
        revision,
        width: FLOWER_PREVIEW_SIZE,
        height: FLOWER_PREVIEW_SIZE,
        byteSize: blob.size,
        mimeType: 'image/webp',
        visibility: 'public',
        bucket: MINTED_FLOWER_PREVIEW_BUCKET,
        storagePath: flowerPreviewStoragePath(contentHash),
        updatedAt: Date.now(),
      };
      developmentSession.lineageAction('savePreview', { nodeId, contextId, preview });
      return { preview, thumbnailUrl: null };
    }
    if (!initDataRaw.value) throw new Error('Open Edenica inside Telegram to authenticate.');
    const response = await fetch(`/api/previews?nodeId=${encodeURIComponent(nodeId)}&contextId=${encodeURIComponent(contextId)}&revision=${encodeURIComponent(revision)}`, {
      method: 'POST',
      headers: { Accept: 'application/json', Authorization: initDataRaw.value, 'Content-Type': 'image/webp' },
      body: blob,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(apiErrorMessage(data, response.status));
    assertActionAccount(actionAccountId);
    return data;
  };

  const fetchLeaderboard = async (page = 1) => {
    if (!authenticated.value) return leaderboard.value;
    const revision = ++leaderboardReadRevision;
    leaderboardLoading.value = true;
    leaderboardError.value = '';
    try {
      const result = await apiFetch(`/api/leaderboard?page=${page}`);
      if (revision === leaderboardReadRevision) leaderboard.value = result;
      return result;
    } catch (cause) {
      if (revision === leaderboardReadRevision) leaderboardError.value = cause instanceof Error ? cause.message : 'Leaderboard unavailable.';
      throw cause;
    } finally {
      if (revision === leaderboardReadRevision) leaderboardLoading.value = false;
    }
  };

  const fetchNotifications = async (page = 1) => {
    if (!authenticated.value) return [];
    const revision = ++notificationReadRevision;
    notificationsLoading.value = true;
    notificationsError.value = '';
    try {
      const result = await apiFetch(`/api/notifications?page=${page}`);
      if (revision !== notificationReadRevision) return result;
      notifications.value = page === 1
        ? result.items
        : [...new Map([...notifications.value, ...result.items].map((item) => [item.id, item])).values()];
      return result;
    } catch (cause) {
      if (revision === notificationReadRevision) notificationsError.value = cause instanceof Error ? cause.message : 'Inbox unavailable.';
      throw cause;
    } finally {
      if (revision === notificationReadRevision) notificationsLoading.value = false;
    }
  };

  const markNotificationsRead = async (ids) => {
    if (!ids?.length) return;
    const actionAccountId = accountId();
    notificationReadRevision += 1;
    notificationsLoading.value = false;
    const result = await apiFetch('/api/notifications', { method: 'POST', body: JSON.stringify({ ids }) });
    assertActionAccount(actionAccountId);
    notificationReadRevision += 1;
    notificationsLoading.value = false;
    notificationsError.value = '';
    notifications.value = notifications.value.map((item) => ids.includes(item.id) ? { ...item, read: true } : item);
    if (result.user) applySnapshot(result.user);
  };

  const purchaseProduct = async (productId) => {
    if (!paymentsAvailable.value) throw new Error('Telegram invoices are unavailable in this client.');
    const actionAccountId = accountId();
    const order = await apiFetch('/api/payments', { method: 'POST', body: JSON.stringify({ productId }) });
    assertActionAccount(actionAccountId);
    const status = await openInvoice(order.invoiceUrl, 'url');
    assertActionAccount(actionAccountId);
    if (status === 'paid') await syncData();
    return status;
  };

  const purchaseStarsProduct = (productId) => purchaseProduct(
    productId === 'edenica_license' ? 'license' : productId,
  );

  const shareReferral = () => {
    if (!referral.value.link) throw new Error('Referral link is unavailable until the bot is configured.');
    if (!sharingAvailable.value) throw new Error('Telegram sharing is unavailable in this client.');
    shareURL(referral.value.link, 'Grow a chemical flower with me in Edenica.');
  };

  const trackProductEvent = async (name, properties = {}, eventId = '') => {
    if (!authenticated.value) return false;
    if (usingDevelopmentSession.value) return true;
    const id = String(eventId || `${name}_${globalThis.crypto.randomUUID()}`);
    try {
      await apiFetch('/api/events', {
        method: 'POST',
        body: JSON.stringify({ name, eventId: id, properties }),
      });
      return true;
    } catch {
      return false;
    }
  };

  return {
    snapshot,
    authStatus,
    error,
    authenticated,
    devFeatures,
    paymentsAvailable,
    sharingAvailable,
    profile,
    license,
    coins,
    pollen,
    bankedPollen,
    growth,
    seeds,
    referral,
    referralInvites,
    acquiredNodeIds,
    usingDevelopmentSession,
    gardenPlacementRevision,
    tonWalletProof,
    tonWalletProofStatus,
    tonWalletProofError,
    task,
    dailyQuests,
    onboarding,
    league,
    leaderboard,
    leaderboardLoading,
    leaderboardError,
    notifications,
    notificationsLoading,
    notificationsError,
    applySnapshot,
    syncData,
    refreshSession,
    requestTonProofChallenge,
    beginTonWalletSessionContext,
    setTonWalletProofStatus,
    verifyTonWalletProof,
    restoreTonWalletSession,
    requireProvedTonWallet,
    revokeTonWalletSession,
    apiFetch,
    gameAction,
    claimDailyQuest,
    lineageAction,
    marketAction,
    uploadPreview,
    fetchLeaderboard,
    fetchNotifications,
    markNotificationsRead,
    purchaseProduct,
    purchaseStarsProduct,
    shareReferral,
    trackProductEvent,
  };
});
