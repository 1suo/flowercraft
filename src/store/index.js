import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { rawCidV1FromSha256Hex } from '../contracts/ipfs.js';
import { openInvoice, retrieveLaunchParams, retrieveRawInitData, shareURL } from '@telegram-apps/sdk-vue';
import { createDevelopmentSession } from './devSession.js';
import { apiErrorMessage } from './apiError.js';
import { normalizeTelegramLaunch } from './telegramLaunch.js';
import { placementRevision as normalizePlacementRevision } from '../contracts/gardenState.js';
import { POLLEN_LEAGUES } from '../contracts/progression.js';
import { ECONOMY } from '../contracts/economy.js';
import { acceptUserSnapshot, isCompleteUserSnapshot, userSnapshotParts } from '../contracts/userState.js';

const requestId = (prefix) => `${prefix}-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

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
  const acquiredNodeIds = ref(/** @type {string[]} */ ([]));
  const referralLink = ref(/** @type {string|null} */ (null));
  const gardenPlacementRevision = ref(0);
  const developmentSession = import.meta.env.DEV ? createDevelopmentSession() : null;
  const usingDevelopmentSession = ref(false);
  let leaderboardReadRevision = 0;
  let notificationReadRevision = 0;
  let syncReadRevision = 0;

  const clearSessionState = () => {
    leaderboardReadRevision += 1;
    notificationReadRevision += 1;
    snapshot.value = null;
    acquiredNodeIds.value = [];
    referralLink.value = null;
    gardenPlacementRevision.value = 0;
    leaderboard.value = { league: null, top: [], items: [], page: 1, hasMore: false };
    leaderboardLoading.value = false;
    leaderboardError.value = '';
    notifications.value = [];
    notificationsLoading.value = false;
    notificationsError.value = '';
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
  const league = computed(() => snapshot.value?.league || POLLEN_LEAGUES[0]);
  const authenticated = computed(() => authStatus.value === 'ready' && Boolean(snapshot.value));
  const paymentsAvailable = computed(() => authenticated.value && openInvoice.isAvailable());
  const sharingAvailable = computed(() => authenticated.value && shareURL.isAvailable());
  const accountId = () => String(profile.value?.id || '');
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

  const gameAction = async (action, payload = {}, id = requestId(action)) => {
    const actionAccountId = accountId();
    if (usingDevelopmentSession.value) {
      const result = await developmentSession.gameAction(action, payload, id);
      assertActionAccount(actionAccountId);
      applySnapshot(developmentSession.userSnapshot());
      return result;
    }
    const data = await apiFetch('/api/game', {
      method: 'POST',
      body: JSON.stringify({ action, requestId: id, payload }),
    });
    assertActionAccount(actionAccountId);
    if (data.user) applySnapshot(data.user);
    return data.result;
  };

  const lineageAction = async (action, payload = {}) => {
    const actionAccountId = accountId();
    const data = usingDevelopmentSession.value
      ? await developmentSession.lineageAction(action, payload)
      : await apiFetch('/api/lineages', { method: 'POST', body: JSON.stringify({ action, payload }) });
    assertActionAccount(actionAccountId);
    if (usingDevelopmentSession.value) applySnapshot(developmentSession.userSnapshot());
    else if (data?.user) applySnapshot(data.user);
    gardenPlacementRevision.value = Math.max(gardenPlacementRevision.value, normalizePlacementRevision(data?.placementRevision));
    if (data?.acquiredNodeId) {
      acquiredNodeIds.value = [...new Set([...acquiredNodeIds.value, String(data.acquiredNodeId)])];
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
      const ipfsCid = rawCidV1FromSha256Hex(contentHash);
      const preview = {
        contentHash,
        contextId,
        revision,
        width: 128,
        height: 128,
        byteSize: blob.size,
        mimeType: 'image/webp',
        visibility: 'ipfs',
        ipfsCid,
        ipfsUri: `ipfs://${ipfsCid}`,
        ipfsPinnedAt: Date.now(),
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

  const shareReferral = () => {
    if (!referral.value.link) throw new Error('Referral link is unavailable until the bot is configured.');
    if (!sharingAvailable.value) throw new Error('Telegram sharing is unavailable in this client.');
    shareURL(referral.value.link, 'Grow a chemical flower with me in Edenica.');
  };

  return {
    snapshot,
    authStatus,
    error,
    authenticated,
    paymentsAvailable,
    sharingAvailable,
    profile,
    license,
    coins,
    pollen,
    growth,
    seeds,
    referral,
    acquiredNodeIds,
    gardenPlacementRevision,
    task,
    league,
    leaderboard,
    leaderboardLoading,
    leaderboardError,
    notifications,
    notificationsLoading,
    notificationsError,
    applySnapshot,
    syncData,
    apiFetch,
    gameAction,
    lineageAction,
    marketAction,
    uploadPreview,
    fetchLeaderboard,
    fetchNotifications,
    markNotificationsRead,
    purchaseProduct,
    shareReferral,
  };
});
