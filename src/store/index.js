import { defineStore } from 'pinia';
import { normalizeSimSpeed, secondsPerSeason } from '../contracts/simSpeed.js';
import { computed, markRaw, ref, shallowRef, watch } from 'vue';
import { v4 as uuidv4 } from 'uuid';
import { invoice, retrieveRawInitData } from '@telegram-apps/sdk-vue';
import { beginCell, Dictionary, toNano } from '@ton/core';
import { storeDeployDna } from './DnaStore_DnaStore';
import { projectCjmState } from '../contracts/cjm.js';
import { nodeIdToUint128 } from '../contracts/lineage.js';
import { normalizeCjmProgress, normalizeSanctuaryRecord } from '../contracts/sanctuaryState.js';
import { tonMessageAddress } from '../contracts/tonAddress.js';
import {
  formatReferralCode,
  normalizeUserSnapshot,
  parseReferralCode,
  REFERRAL_REWARD_INVITEE_STONE,
  REFERRAL_REWARD_INVITER_STONE,
} from '../contracts/userState.js';
import { buildFounderLineages, forageWildGenotype } from '../data/babylonSeeds.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  generateAqueductContext,
  reactSpring,
  mutateContextChemistry,
  normalizeContext,
  summarizeContextSpectrum,
  toCanonicalContextObject,
} from '../flower/contextChemistry.js';
import { Flower } from '../flower/flower.js';
import { Genotype } from '../flower/genotype.js';
import { extractEmergentObservables } from '../flower/observables.js';
import { screenDiverseMutationBatch } from '../flower/phenotypeSelection.js';
import { BUILDABLE_BLOCK_LIST, getBlockDef, MAX_ELEVATION } from '../world/blocks.js';
import { EdenicaModularEcosystem, GROVE_LEDGE_RADIUS } from '../world/modularEcosystem.js';
import {
  LOCAL_LINEAGES_KEY,
  LOCAL_SESSION_KEY,
  LOCAL_WORLD_KEY,
  readIdbRecord,
  readLocalJson,
  scopedStorageKey,
  writeLocalLineages,
  writeLocalSession,
  writeLocalWorld,
} from './localPersistence.js';
import { useUiStore } from './uiStore.js';

const WALLET_TOKEN_PREFIX = 'edenica:ton-session:';
const MAX_OFFLINE_SEASONS = 60;
const MAX_OFFLINE_SIM_SEASONS = 6;
const OFFLINE_TIME_BUDGET_MS = 200;

let activeLocalSaveFlush = null;
let activeVisibilityResume = null;
let hiddenSinceMs = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => activeLocalSaveFlush?.());
  window.addEventListener('pagehide', () => activeLocalSaveFlush?.());
  window.addEventListener('visibilitychange', () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      hiddenSinceMs = Date.now();
      activeLocalSaveFlush?.();
    } else if (document.visibilityState === 'visible' && hiddenSinceMs > 0) {
      const elapsed = Date.now() - hiddenSinceMs;
      hiddenSinceMs = 0;
      activeVisibilityResume?.(elapsed);
    }
  });
}

function encodeBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(encoded) {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const mod = padded.length % 4;
  const full = mod ? padded + '='.repeat(4 - mod) : padded;
  const binary = atob(full);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function readTelegramInitDataSafe() {
  try {
    const raw = retrieveRawInitData();
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : '';
  } catch {
    return '';
  }
}

function readTelegramStorageScope(initData) {
  try {
    if (!initData) return '';
    const userRaw = new URLSearchParams(initData).get('user');
    if (!userRaw) return '';
    const parsed = JSON.parse(userRaw);
    const id = Number(parsed?.id);
    return Number.isSafeInteger(id) && id > 0 ? `u:${id}` : '';
  } catch {
    return '';
  }
}

function readReferralStartParam(initData) {
  try {
    if (initData) {
      const fromInit = new URLSearchParams(initData).get('start_param');
      if (parseReferralCode(fromInit)) return formatReferralCode(fromInit);
    }
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get('startapp') || params.get('tgWebAppStartParam') || params.get('start');
      if (parseReferralCode(raw)) return formatReferralCode(raw);
    }
  } catch {
    // ignore malformed launch params
  }
  return null;
}

export const BREED_COSTS = Object.freeze({
  refine: 28,
  explore: 40,
  wild: 55,
});
export const BREED_CHEM_EXTRA_COST = 12;
export const FORAGE_SEED_BASE_COST = 20;
export const CRUCIBLE_REACTION_COST = Object.freeze({ pollen: 18, stone: 0 });
export const PROSPECT_SPRING_COST = Object.freeze({ pollen: 30, stone: 0 });
export const ATLAS_DISCOVERY_STONE = 12;

export function formatResource(value) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  if (n >= 10000) return `${(n / 1000).toFixed(1)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return n.toLocaleString('en-US');
}

export const useStore = defineStore('edenica', () => {
  const uiStore = useUiStore();

  // --- Auth & TON Wallet State ---
  const authStatus = ref('loading');
  const loadingMessage = ref('Opening sanctuary…');
  const authenticated = ref(false);
  const usingDevelopmentSession = ref(true);
  const profile = ref({
    id: 'local-architect',
    telegramId: 1,
    name: 'Royal Architect',
    username: 'edenica',
    photoUrl: null,
    walletAddress: null,
    stateRevision: 1,
    amber: 0,
    purchasedStone: 0,
    mintedLineages: 0,
    invitedBy: null,
    invitedCount: 0,
    updatedAt: Date.now(),
  });
  const botUsername = ref('');
  const inviteLink = computed(() => {
    const code = formatReferralCode(profile.value?.telegramId);
    const bot = botUsername.value || 'edenica_bot';
    if (!code) return '';
    return `https://t.me/${bot}?start=${code}`;
  });

  let rawInitData = '';
  let storageScope = '';
  let walletSessionToken = '';
  let walletSessionEpoch = 0;
  const tonProofStatus = ref('idle');
  const tonProofError = ref('');

  // --- Sanctuary Economy & CJM Progression ---
  const resources = ref({
    pollen: 160,
    stone: 320,
  });
  let purchasedStoneApplied = 0;

  function migrateResources(raw) {
    if (!raw || typeof raw !== 'object') return { ...resources.value };
    return {
      pollen: Math.max(0, Math.floor(Number(raw.pollen ?? raw.flora ?? resources.value.pollen) || 0)),
      stone: Math.max(0, Math.floor(Number(raw.stone ?? resources.value.stone) || 0)),
    };
  }

  function applyPurchasedStoneDelta(userObj) {
    const total = Math.max(0, Math.floor(Number(userObj?.purchasedStone) || 0));
    if (total > purchasedStoneApplied) {
      const delta = total - purchasedStoneApplied;
      resources.value.stone += delta;
      purchasedStoneApplied = total;
      return delta;
    }
    return 0;
  }

  const cjmProgress = ref(normalizeCjmProgress());
  const gardenObservablesRef = shallowRef({
    maxPlantNovelMolecules: 0,
    maxLiveHeight: 0,
    maxLiveSpanOut: 0,
    maxLiveChromophore: 0,
    maxHealthyCells: 0,
    liveSpectralBands: [],
  });

  // --- Modular World & Garden State ---
  const ecosystemRef = shallowRef(markRaw(new EdenicaModularEcosystem({ seed: 2026 })));
  const layoutPreview = shallowRef(null);
  const layoutScale = ref(0.5);
  const simRevision = ref(0);
  const simSpeed = ref(1); // speed preset (see contracts/simSpeed.js)
  let lastActiveSpeed = 1;
  watch(simSpeed, (v) => { if (v > 0) lastActiveSpeed = v; });
  const inspectorOpen = ref(false);
  const gardenView = ref('garden');
  const feedCost = { pollen: 8 };
  const lastCare = shallowRef(null);
  const selectedTileIndex = ref(24); // Center 7x7 tile (3,3)
  const selectedShrineIndex = ref(null);
  const labSourceTileIndex = ref(null);
  const activeBuildTool = ref(null); // null = select/inspect, block type id, 'expand', or direct brush ('raise' | 'lower' | 'rotate' | 'clear' | 'skybridge')
  const DIRECT_EDIT_TOOLS = new Set(['raise', 'lower', 'rotate', 'clear', 'skybridge']);
  const buildPaintMode = ref(false);
  let buildEventSeq = 0;
  const lastBuildEvent = ref(null);
  const MAX_BUILD_UNDO = 10;
  const buildUndoStack = shallowRef([]);
  const canUndoBuild = computed(() => buildUndoStack.value.length > 0 && !layoutPreview.value);
  const pendingPlantNodeId = ref(null); // When set, clicking an empty grove plants this lineage!
  const founderCatalog = buildFounderLineages();

  // --- Phyto-Lab Active Specimen & Artificial Selection State ---
  const labFlowerRef = shallowRef(null);
  const labActiveNodeId = ref(null);
  const labMateNodeId = ref(null);
  const labMode = ref('ontogenesis'); // 'breed' | 'ontogenesis'
  const breeding = ref({
    stride: 'explore', // 'refine' | 'explore' | 'wild'
    allowStructuralDrift: true,
    mutateChemistry: false,
  });
  const breedingCandidates = shallowRef([]);
  watch([labMateNodeId, breeding], () => {
    breedingCandidates.value = [];
  }, { deep: true, flush: 'sync' });

  function followChapter(chapter) {
    if (!chapter) return;
    if (chapter.targetScreen === 'lab') {
      labMode.value = (chapter.id === 'royal-breeding' || chapter.kind === 'spectral-chromophore') ? 'breed' : 'ontogenesis';
      uiStore.setScreen('lab');
      return;
    }
    if (chapter.id === 'apiary-harvest' || chapter.kind === 'bee-nursery') {
      uiStore.setScreen('garden');
      const apiaryTile = tilesView.value.find((t) => t.unlocked && t.blockType === 'apiary');
      if (apiaryTile) {
        selectBuildTool(null);
        selectedTileIndex.value = apiaryTile.index;
        gardenView.value = 'garden';
        inspectorOpen.value = true;
      } else {
        selectBuildTool('apiary');
      }
      return;
    }
    if (chapter.kind === 'shrine-confluence') {
      uiStore.setScreen('garden');
      if (unlockedShrines.value.length < 2) {
        selectBuildTool('shrine');
      } else {
        showShrine();
      }
      return;
    }
    if (chapter.id === 'alchemical-spring' || chapter.targetScreen === 'alchemy') {
      if (!showShrine()) {
        uiStore.setScreen('garden');
        selectBuildTool('shrine');
      }
      return;
    }
    if (chapter.targetScreen === 'garden') {
      uiStore.setScreen('garden');
      if (chapter.step === 1 || chapter.kind) {
        if (worldStats.value.plantedCount > 0) {
          showCare();
        } else {
          const emptyGrove = tilesView.value.find((t) => t.unlocked && t.blockType === 'grove' && !t.hasFlower);
          if (emptyGrove) {
            selectedTileIndex.value = emptyGrove.index;
            gardenView.value = 'garden';
            inspectorOpen.value = true;
          } else {
            selectBuildTool('grove');
          }
        }
        return;
      }
      if (chapter.id === 'hanging-grandeur' && cjmProgress.value.parcelsUnlocked >= 1 && worldStats.value.season < 3) {
        exitGardenSubmode();
        if (simSpeed.value === 0) togglePause();
        else stepSeason(1);
        return;
      }
      selectBuildTool('expand');
      return;
    }
    uiStore.setScreen(chapter.targetScreen);
  }

  // --- Lineage Registry, Market & TON State ---
  const lineages = ref([]); // Array of { nodeId, name, genotypeHex, context, generation, parentNodeIds, guestStock, tonDnaId, createdAt }
  const mintBusyNodeId = ref(null);
  const marketItems = ref([]);
  const marketTotal = ref(0);
  const marketLoading = ref(false);
  const marketError = ref('');
  const marketMineOnly = ref(false);
  const marketStandalone = ref(false);

  function bumpSim() {
    simRevision.value++;
  }

  // --- API Request Wrapper ---
  async function apiRequest(path, { method = 'POST', body = undefined, headers = {}, timeoutMs = 6000 } = {}) {
    if (!rawInitData) throw new Error('Telegram Mini App session is required for cloud/TON sync.');
    const reqHeaders = { Authorization: `Bearer ${rawInitData}`, ...headers };
    if (walletSessionToken) reqHeaders['x-edenica-wallet-session'] = walletSessionToken;

    let payload = body;
    if (body !== undefined && !(body instanceof Blob) && !(body instanceof Uint8Array)) {
      reqHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const controller = typeof AbortController !== 'undefined' && timeoutMs > 0 ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const response = await fetch(path, {
        method,
        headers: reqHeaders,
        body: payload,
        signal: controller?.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const msg = data?.message || data?.error?.message || data?.error || `HTTP ${response.status}`;
        throw new Error(String(msg));
      }
      return data;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // --- TonConnect Provider Callbacks ---
  function beginTonWalletSessionContext(_walletKey = '') {
    walletSessionEpoch += 1;
    return walletSessionEpoch;
  }

  function setTonWalletProofStatus(status, err = '') {
    tonProofStatus.value = status;
    tonProofError.value = err;
  }

  async function requestTonProofChallenge() {
    return apiRequest('/api/tonconnect-proof', { body: { action: 'challenge' } });
  }

  async function verifyTonWalletProof(account, proof, epoch) {
    const res = await apiRequest('/api/tonconnect-proof', {
      body: {
        action: 'verify',
        address: account.address,
        network: account.chain,
        walletStateInit: account.walletStateInit,
        proof,
      },
    });
    if (epoch !== walletSessionEpoch) return false;
    walletSessionToken = String(res.sessionToken || '');
    try {
      localStorage.setItem(`${WALLET_TOKEN_PREFIX}${profile.value.id}`, walletSessionToken);
    } catch {}
    if (res.user) profile.value = normalizeUserSnapshot(res.user);
    setTonWalletProofStatus('ready');
    return true;
  }

  async function restoreTonWalletSession(_account, epoch) {
    const saved = localStorage.getItem(`${WALLET_TOKEN_PREFIX}${profile.value.id}`) || '';
    if (!saved) return false;
    walletSessionToken = saved;
    try {
      await apiRequest('/api/tonconnect-proof', { body: { action: 'session' } });
      if (epoch !== walletSessionEpoch) return false;
      setTonWalletProofStatus('ready');
      return true;
    } catch {
      walletSessionToken = '';
      localStorage.removeItem(`${WALLET_TOKEN_PREFIX}${profile.value.id}`);
      return false;
    }
  }

  async function revokeTonWalletSession(epoch) {
    const token = walletSessionToken;
    walletSessionToken = '';
    localStorage.removeItem(`${WALLET_TOKEN_PREFIX}${profile.value.id}`);
    if (!token || !rawInitData) return;
    const res = await apiRequest('/api/tonconnect-proof', {
      body: { action: 'revoke' },
      headers: { 'x-edenica-wallet-session': token },
    });
    if (epoch === walletSessionEpoch && res?.user) {
      profile.value = normalizeUserSnapshot(res.user);
    }
  }

  // --- Lineage Registration & Persistence ---
  function registerLineage({
    nodeId = null,
    name,
    genotypeHex,
    context,
    generation = 0,
    parentIds = [],
    tonDnaId = null,
    guestStock = null,
    persistRemote = false,
  }) {
    const id = nodeId && /^[0-9a-f-]{36}$/i.test(nodeId) ? nodeId.toLowerCase() : uuidv4();
    const canonicalCtx = toCanonicalContextObject(context || ecosystemRef.value.aqueductContext);
    const idx = lineages.value.findIndex((x) => x.nodeId === id);
    const isGuest = guestStock !== null
      ? Boolean(guestStock)
      : (idx >= 0 ? Boolean(lineages.value[idx].guestStock) : false);
    const record = {
      nodeId: id,
      name: String(name || 'Edenica Specimen').slice(0, 64),
      genotypeHex,
      context: canonicalCtx,
      generation: Number(generation) || 0,
      parentNodeIds: Array.isArray(parentIds) ? parentIds.filter(Boolean).slice(0, 2) : [],
      guestStock: isGuest,
      originLabel: isGuest ? 'guest' : 'sanctuary',
      tonDnaId: tonDnaId ?? (idx >= 0 ? lineages.value[idx].tonDnaId : null),
      createdAt: idx >= 0 ? lineages.value[idx].createdAt : Date.now(),
    };

    if (idx >= 0) lineages.value.splice(idx, 1, record);
    else {
      lineages.value.unshift(record);
      if (lineages.value.length > 80) lineages.value.length = 80;
    }

    persistLocal();

    if (persistRemote && !usingDevelopmentSession.value && rawInitData) {
      void apiRequest('/api/lineages', {
        body: {
          action: 'saveLineage',
          nodeId: record.nodeId,
          name: record.name,
          genotypeHex: record.genotypeHex,
          context: record.context,
          generation: record.generation,
          parentNodeIds: record.parentNodeIds,
        },
      }).catch(() => {});
    }

    return { nodeId: id };
  }

  let localTimer = null;
  let localDirty = false;
  let hydratingSession = false;

  function buildSessionRecord(now = Date.now()) {
    return {
      theme: uiStore.theme === 'dark' ? 'dark' : 'light',
      activeScreen: ['garden', 'lab', 'lineage'].includes(uiStore.activeScreen) ? uiStore.activeScreen : 'garden',
      simSpeed: simSpeed.value,
      selectedTileIndex: selectedTileIndex.value,
      selectedShrineIndex: selectedShrineIndex.value,
      gardenView: gardenView.value,
      labActiveNodeId: labActiveNodeId.value,
      labSourceTileIndex: labSourceTileIndex.value,
      labMateNodeId: labMateNodeId.value,
      labMode: labMode.value,
      breeding: { ...breeding.value },
      savedAt: now,
    };
  }

  function persistSessionOnly(now = Date.now()) {
    if (hydratingSession) return;
    writeLocalSession(buildSessionRecord(now), storageScope);
  }

  let remoteTimer = null;
  let lastDeferredSessionMs = 0;
  let immediateSaveTimer = null;

  function persistLocal(now = Date.now()) {
    if (hydratingSession) return;
    localDirty = false;
    if (localTimer) {
      clearTimeout(localTimer);
      localTimer = null;
    }
    if (immediateSaveTimer) {
      clearTimeout(immediateSaveTimer);
      immediateSaveTimer = null;
    }
    persistSessionOnly(now);
    try {
      const labSnap = labFlowerRef.value ? labFlowerRef.value.toSnapshot({ includeCoordinates: true }) : null;
      const fullPayload = {
        ...ecosystemRef.value.toSnapshot({ includeCoordinates: true }),
        resources: { ...resources.value },
        purchasedStoneApplied,
        cjmProgress: { ...cjmProgress.value, claimedIds: [...(cjmProgress.value.claimedIds || [])] },
        simSpeed: simSpeed.value,
        savedAt: now,
        labSpecimen: labSnap,
      };
      writeLocalWorld(fullPayload, () => ({
        ...ecosystemRef.value.toSnapshot({ includeCoordinates: false }),
        resources: { ...resources.value },
        purchasedStoneApplied,
        cjmProgress: { ...cjmProgress.value, claimedIds: [...(cjmProgress.value.claimedIds || [])] },
        simSpeed: simSpeed.value,
        savedAt: now,
      }), storageScope);
      writeLocalLineages(lineages.value, storageScope);
    } catch {}
  }

  activeLocalSaveFlush = () => {
    persistLocal(Date.now());
  };

  watch(
    [
      () => uiStore.theme,
      () => uiStore.activeScreen,
      simSpeed,
      selectedTileIndex,
      selectedShrineIndex,
      gardenView,
      labActiveNodeId,
      labSourceTileIndex,
      labMateNodeId,
      labMode,
      breeding,
    ],
    () => {
      if (authStatus.value === 'ready' && !hydratingSession) {
        persistSessionOnly(Date.now());
      }
    },
    { deep: true, flush: 'sync' },
  );

  function scheduleSave({ deferLocal = false } = {}) {
    autoClaimReadyCjmChapters();
    const nowMs = Date.now();
    if (deferLocal) {
      localDirty = true;
      if (nowMs - lastDeferredSessionMs >= 2000) {
        lastDeferredSessionMs = nowMs;
        persistSessionOnly(nowMs);
      }
      if (!localTimer && typeof localStorage !== 'undefined') {
        localTimer = setTimeout(() => {
          localTimer = null;
          if (!localDirty) return;
          if (typeof requestIdleCallback === 'function') {
            requestIdleCallback(() => {
              if (localDirty) persistLocal(Date.now());
            }, { timeout: 2000 });
          } else {
            persistLocal(Date.now());
          }
        }, 15000);
      }
    } else {
      localDirty = true;
      lastDeferredSessionMs = nowMs;
      persistSessionOnly(nowMs);
      if (typeof localStorage === 'undefined') {
        persistLocal(nowMs);
      } else if (!immediateSaveTimer) {
        immediateSaveTimer = setTimeout(() => {
          immediateSaveTimer = null;
          if (!localDirty) return;
          if (typeof requestIdleCallback === 'function') {
            requestIdleCallback(() => {
              if (localDirty) persistLocal(Date.now());
            }, { timeout: 1200 });
          } else {
            persistLocal(Date.now());
          }
        }, 450);
      }
    }
    if (usingDevelopmentSession.value || !rawInitData) return;
    if (remoteTimer) clearTimeout(remoteTimer);
    remoteTimer = setTimeout(() => {
      const now = Date.now();
      const payload = {
        ...ecosystemRef.value.toSnapshot({ includeCoordinates: true }),
        amberYield: resources.value.pollen,
        resources: { ...resources.value },
        purchasedStoneApplied,
        cjmProgress: { ...cjmProgress.value, claimedIds: [...(cjmProgress.value.claimedIds || [])] },
        simSpeed: simSpeed.value,
        savedAt: now,
      };
      void apiRequest('/api/lineages', {
        body: { action: 'saveSanctuary', sanctuary: payload },
      })
        .then((res) => {
          if (res?.user) profile.value = normalizeUserSnapshot(res.user);
        })
        .catch(() => {});
    }, deferLocal ? 25000 : 1500);
  }

  let lastOfflineAdvanceAt = 0;

  function advanceOfflineSeasons(elapsedMs, { notify = true, dedupe = false, timeBudgetMs = OFFLINE_TIME_BUDGET_MS } = {}) {
    if (simSpeed.value <= 0 || !(elapsedMs > 0)) return 0;
    const now = Date.now();
    if (dedupe && now - lastOfflineAdvanceAt < 2500) return 0;
    const intervalMs = secondsPerSeason(simSpeed.value) * 1000;
    const count = Math.min(MAX_OFFLINE_SEASONS, Math.floor(elapsedMs / intervalMs));
    if (count <= 0) return 0;
    lastOfflineAdvanceAt = now;

    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const maxSimSteps = Math.min(count, MAX_OFFLINE_SIM_SEASONS);
    let simulated = 0;
    let pollenAdded = 0;
    let stoneAdded = 0;
    let lastHarvest = null;

    for (let i = 0; i < maxSimSteps; i++) {
      if (i > 0) {
        const elapsedSim = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs;
        if (elapsedSim >= timeBudgetMs) break;
      }
      const res = ecosystemRef.value.stepSeason({
        physicsStepsPerGrow: i === maxSimSteps - 1 ? 4 : 2,
        onNaturalBirth: ({ flower, genotypeHex, context, generation, parentIds }) =>
          registerLineage({ name: flower.name, genotypeHex, context, generation, parentIds }),
      });
      simulated++;
      lastHarvest = res.harvest;
      pollenAdded += res.harvest.pollen;
      stoneAdded += res.harvest.stone;
      applySeasonHarvest(res);
      if (res?.vertexCapReached) break;
    }

    // Analytically credit remaining elapsed seasons so startup stays sub-second
    // even after hours offline on large mature gardens.
    const remaining = count - simulated;
    if (remaining > 0) {
      ecosystemRef.value.season += remaining;
      const perPollen = lastHarvest?.pollen ?? Math.max(1, ecosystemRef.value.getStats().plantedCount * 4);
      const perStone = lastHarvest?.stone ?? Math.max(0, ecosystemRef.value.getStats().irrigatedPlants * 2);
      const extraHarvest = {
        pollen: perPollen * remaining,
        stone: perStone * remaining,
      };
      pollenAdded += extraHarvest.pollen;
      stoneAdded += extraHarvest.stone;
      applySeasonHarvest({ harvest: extraHarvest });
    }

    bumpSim();
    scheduleSave({ deferLocal: true });
    if (notify) {
      uiStore.addToast({
        type: 'success',
        title: `+${count} Offline Season${count === 1 ? '' : 's'}`,
        message: `Harvested +${pollenAdded} Pollen · +${stoneAdded} Stone while away.`,
      });
    }
    return count;
  }

  activeVisibilityResume = (elapsedMs) => {
    if (authStatus.value === 'ready' && !layoutPreview.value && simSpeed.value > 0 && elapsedMs >= secondsPerSeason(simSpeed.value) * 1000) {
      advanceOfflineSeasons(elapsedMs, { notify: elapsedMs >= 10000 });
    }
  };

  const yieldFrame = () => (typeof requestAnimationFrame === 'function'
    ? new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      requestAnimationFrame(finish);
      setTimeout(finish, 32);
    })
    : Promise.resolve());

  // --- Bootstrap Session ---
  async function initializeSession() {
    authStatus.value = 'loading';
    loadingMessage.value = 'Reading saved sanctuary…';
    hydratingSession = true;
    rawInitData = readTelegramInitDataSafe();
    storageScope = readTelegramStorageScope(rawInitData);
    await yieldFrame();

    // 1. Read account-scoped local snapshots (never share caches across Telegram accounts)
    const worldKey = scopedStorageKey(LOCAL_WORLD_KEY, storageScope);
    const lineagesKey = scopedStorageKey(LOCAL_LINEAGES_KEY, storageScope);
    const sessionKey = scopedStorageKey(LOCAL_SESSION_KEY, storageScope);
    const [idbWorld, idbLineages] = await Promise.all([
      readIdbRecord(worldKey),
      readIdbRecord(lineagesKey),
    ]);
    const lsWorld = readLocalJson(worldKey, null);
    const lsLineages = readLocalJson(lineagesKey, []);
    const localSession = readLocalJson(sessionKey, null);

    const hasSpecimenCoords = (w) => {
      if (!Array.isArray(w?.specimens) || w.specimens.length === 0) return true;
      return w.specimens.every((s) => Boolean(s?.specimen?.coordinates));
    };

    const pickFresherWorld = (a, b) => {
      const validA = a && a.version === 'edenica-modular-1' && Array.isArray(a.tiles);
      const validB = b && b.version === 'edenica-modular-1' && Array.isArray(b.tiles);
      if (validA && !validB) return a;
      if (validB && !validA) return b;
      if (!validA && !validB) return null;
      const coordsA = hasSpecimenCoords(a);
      const coordsB = hasSpecimenCoords(b);
      // Prefer a coordinate-bearing snapshot (e.g. IndexedDB) over a compact
      // localStorage fallback flushed during beforeunload when async IDB aborts.
      if (coordsA !== coordsB && a.seed === b.seed) {
        const full = coordsA ? a : b;
        const compact = coordsA ? b : a;
        const dt = (Number(compact.savedAt ?? compact.updatedAt) || 0) - (Number(full.savedAt ?? full.updatedAt) || 0);
        const dSeason = (Number(compact.season) || 0) - (Number(full.season) || 0);
        if (dt < 5 * 60 * 1000 && dSeason < 20) return full;
      }
      const tA = Number(a.savedAt ?? a.updatedAt) || 0;
      const tB = Number(b.savedAt ?? b.updatedAt) || 0;
      if (tA !== tB) return tA >= tB ? a : b;
      return (Number(a.season) || 0) >= (Number(b.season) || 0) ? a : b;
    };

    const bestLocalWorld = pickFresherWorld(idbWorld, lsWorld);
    const mergedLineages = new Map();
    for (const src of [Array.isArray(idbLineages) ? idbLineages : [], Array.isArray(lsLineages) ? lsLineages : []]) {
      for (const x of src) {
        if (typeof x?.genotypeHex === 'string' && x.genotypeHex.startsWith('hg01') && x.nodeId && !mergedLineages.has(x.nodeId)) {
          mergedLineages.set(x.nodeId, x);
        }
      }
    }
    lineages.value = [...mergedLineages.values()].slice(0, 80);

    let hydrated = false;
    let hydratedRecord = null;
    let needsRemoteUpload = false;

    const applyRemoteSync = async ({ blocking = false } = {}) => {
      if (!rawInitData) return;
      try {
        if (blocking) loadingMessage.value = 'Syncing with Telegram cloud…';
        const startParam = readReferralStartParam(rawInitData);
        const timeoutMs = blocking ? 4000 : 8000;
        const [syncRes, linRes] = await Promise.all([
          apiRequest('/api/sync', {
            body: startParam ? { startParam } : undefined,
            timeoutMs,
          }),
          apiRequest('/api/lineages', { method: 'GET', timeoutMs }).catch(() => ({ lineages: [] })),
        ]);
        if (syncRes?.botUsername) {
          botUsername.value = String(syncRes.botUsername).replace(/^@/, '').trim();
        }
        if (syncRes?.user) {
          const prevInvitedBy = profile.value?.invitedBy || null;
          profile.value = normalizeUserSnapshot(syncRes.user);
          if (!prevInvitedBy && profile.value.invitedBy && startParam) {
            uiStore.addToast({
              type: 'success',
              title: `+${REFERRAL_REWARD_INVITEE_STONE} Stone Welcome Gift`,
              message: 'Invitation accepted — bonus Stone added to your sanctuary.',
            });
          }
          const delta = applyPurchasedStoneDelta(profile.value);
          if (delta > 0 && !blocking) {
            bumpSim();
            scheduleSave({ deferLocal: true });
          }
        }
        authenticated.value = true;
        usingDevelopmentSession.value = false;

        const remoteWorld = syncRes?.sanctuary && syncRes.sanctuary.version === 'edenica-modular-1'
          ? normalizeSanctuaryRecord(syncRes.sanctuary)
          : null;
        const currentBaseline = blocking ? bestLocalWorld : (hydratedRecord || bestLocalWorld);
        const chosen = pickFresherWorld(currentBaseline, remoteWorld);

        if (chosen && (blocking || chosen === remoteWorld)) {
          const ok = ecosystemRef.value.hydrateFromSnapshot(chosen);
          if (ok) {
            hydrated = true;
            hydratedRecord = chosen;
            if (chosen.resources) resources.value = migrateResources(chosen.resources);
            if (Number.isFinite(Number(chosen.purchasedStoneApplied))) {
              purchasedStoneApplied = Math.max(0, Math.floor(Number(chosen.purchasedStoneApplied)));
            }
            applyPurchasedStoneDelta(profile.value);
            if (chosen.cjmProgress) cjmProgress.value = normalizeCjmProgress({ ...cjmProgress.value, ...chosen.cjmProgress });
            if (!blocking) {
              bumpSim();
              scheduleSave({ deferLocal: true });
            }
          }
        }
        if (chosen === currentBaseline && remoteWorld !== currentBaseline) {
          needsRemoteUpload = true;
          if (!blocking) scheduleSave({ deferLocal: true });
        }

        if (Array.isArray(linRes?.lineages)) {
          for (const n of linRes.lineages) {
            if (n?.genotypeHex?.startsWith('hg01') && n?.contextSource) {
              registerLineage({
                nodeId: n.id,
                name: n.name,
                genotypeHex: n.genotypeHex,
                context: n.contextSource,
                generation: n.generation,
                parentIds: n.parentNodeIds || [],
                tonDnaId: n.tonDnaId ?? null,
              });
            }
          }
        }
      } catch {
        authenticated.value = true;
        usingDevelopmentSession.value = true;
      }
    };

    // Local-first instant boot: if we already have a local sanctuary snapshot,
    // render immediately and reconcile Telegram cloud in the background.
    const shouldBlockForCloud = Boolean(rawInitData && !bestLocalWorld);
    if (shouldBlockForCloud) {
      await applyRemoteSync({ blocking: true });
    } else {
      authenticated.value = true;
      usingDevelopmentSession.value = !rawInitData;
    }

    if (!hydrated && bestLocalWorld) {
      try {
        hydrated = ecosystemRef.value.hydrateFromSnapshot(bestLocalWorld);
        if (hydrated) {
          hydratedRecord = bestLocalWorld;
          if (bestLocalWorld.resources) resources.value = migrateResources(bestLocalWorld.resources);
          if (Number.isFinite(Number(bestLocalWorld.purchasedStoneApplied))) {
            purchasedStoneApplied = Math.max(0, Math.floor(Number(bestLocalWorld.purchasedStoneApplied)));
          }
          if (bestLocalWorld.cjmProgress) cjmProgress.value = normalizeCjmProgress({ ...cjmProgress.value, ...bestLocalWorld.cjmProgress });
        }
      } catch {
        hydrated = false;
      }
    }

    if (!hydrated) {
      ecosystemRef.value.naturalSelectionEnabled = true;
      ecosystemRef.value.populateFounderGroves({
        initialAge: 16,
        onRegisterLineage: ({ name, genotypeHex, context, generation, parentIds }) =>
          registerLineage({ name, genotypeHex, context, generation, parentIds }),
      });
    }

    // Restore persisted UI & Lab session preferences
    const savedSpeed = localSession?.simSpeed ?? hydratedRecord?.simSpeed;
    if (savedSpeed !== undefined && savedSpeed !== null) simSpeed.value = normalizeSimSpeed(savedSpeed);
    if (localSession?.theme === 'dark' || localSession?.theme === 'light') {
      uiStore.theme = localSession.theme;
    }
    if (['garden', 'lab', 'lineage'].includes(localSession?.activeScreen)) {
      uiStore.activeScreen = localSession.activeScreen;
    }
    if (localSession?.labMode === 'breed' || localSession?.labMode === 'ontogenesis') {
      labMode.value = localSession.labMode;
    }
    if (localSession?.breeding && typeof localSession.breeding === 'object') {
      breeding.value = {
        stride: ['refine', 'explore', 'wild'].includes(localSession.breeding.stride) ? localSession.breeding.stride : 'explore',
        allowStructuralDrift: localSession.breeding.allowStructuralDrift !== false,
        mutateChemistry: Boolean(localSession.breeding.mutateChemistry),
      };
    }

    // Restore active tile, shrine & Lab specimen
    const firstGrove = [...ecosystemRef.value.specimensByTile.values()].find((s) => s.flower);
    const savedTileIdx = Number.isInteger(localSession?.selectedTileIndex)
      && localSession.selectedTileIndex >= 0
      && localSession.selectedTileIndex < ecosystemRef.value.tiles.length
      ? localSession.selectedTileIndex
      : null;

    if (savedTileIdx !== null) {
      selectedTileIndex.value = savedTileIdx;
    } else if (firstGrove) {
      selectedTileIndex.value = firstGrove.tileIndex;
    }

    if (
      Number.isInteger(localSession?.selectedShrineIndex)
      && ecosystemRef.value.tiles[localSession.selectedShrineIndex]?.unlocked
      && ecosystemRef.value.tiles[localSession.selectedShrineIndex]?.blockType === 'shrine'
    ) {
      selectedShrineIndex.value = localSession.selectedShrineIndex;
    } else if (firstGrove) {
      const feedingShrine = ecosystemRef.value.tiles[firstGrove.tileIndex]?.shrineSources?.[0]?.tileIndex;
      if (Number.isInteger(feedingShrine)) selectedShrineIndex.value = feedingShrine;
    }

    const selTileObj = ecosystemRef.value.tiles[selectedTileIndex.value];
    if (localSession?.gardenView === 'care' && ecosystemRef.value.getSpecimenSlot(selectedTileIndex.value)?.flower) {
      gardenView.value = 'care';
    } else if (localSession?.gardenView === 'shrine' && selTileObj?.unlocked && selTileObj?.blockType === 'shrine') {
      gardenView.value = 'shrine';
    } else if (localSession?.gardenView === 'build') {
      gardenView.value = 'build';
    } else {
      gardenView.value = 'garden';
    }

    let restoredLab = false;
    const savedLabSnap = bestLocalWorld?.labSpecimen || hydratedRecord?.labSpecimen;
    if (savedLabSnap?.genotypeHex) {
      try {
        labFlowerRef.value = markRaw(Flower.fromSnapshot(savedLabSnap, { ledgeRadius: 0.5 }));
        labActiveNodeId.value = localSession?.labActiveNodeId || savedLabSnap.id;
        labSourceTileIndex.value = Number.isInteger(localSession?.labSourceTileIndex) ? localSession.labSourceTileIndex : null;
        labMateNodeId.value = localSession?.labMateNodeId || null;
        restoredLab = true;
      } catch {
        restoredLab = false;
      }
    }

    if (!restoredLab) {
      if (firstGrove) {
        labSourceTileIndex.value = firstGrove.tileIndex;
        loadFlowerIntoLab(firstGrove.flower, firstGrove.nodeId);
      } else {
        labSourceTileIndex.value = null;
        const f0 = founderCatalog[0];
        const seedFlw = new Flower({ name: f0.name, genotype: f0.genotypeHex, context: ecosystemRef.value.aqueductContext });
        seedFlw.grow(16, { physicsStepsPerGrow: 4 });
        const reg = registerLineage({ name: f0.name, genotypeHex: f0.genotypeHex, context: ecosystemRef.value.aqueductContext });
        loadFlowerIntoLab(seedFlw, reg.nodeId);
      }
    }

    hydratingSession = false;
    scanSanctuaryObservables({ notifyDiscoveries: false });

    // Advance bounded offline seasons (CPU time-budgeted to <= 200ms)
    const lastSavedAt = Number(hydratedRecord?.savedAt ?? hydratedRecord?.updatedAt ?? localSession?.savedAt) || 0;
    const offlineAdvanced = hydrated && lastSavedAt > 0 && simSpeed.value > 0
      ? advanceOfflineSeasons(Date.now() - lastSavedAt, { notify: true })
      : 0;

    if (!offlineAdvanced) {
      scheduleSave({ deferLocal: !needsRemoteUpload });
    }

    authStatus.value = 'ready';
    bumpSim();

    // Background Telegram cloud sync when local snapshot rendered immediately
    if (rawInitData && !shouldBlockForCloud) {
      void applyRemoteSync({ blocking: false });
    }
  }

  // --- Emergent Observables, Atlas Discoveries & Sanctuary Records ---
  function recordSpecimenObservables(flower, sourceContext, { holderName = '', season = 0, notifyDiscoveries = true } = {}) {
    const obs = extractEmergentObservables(flower, sourceContext);
    const known = new Set((cjmProgress.value.discoveredMolecules || []).map((m) => m.key));
    let newlyDiscovered = 0;
    let firstFormula = '';

    const nextDiscovered = Array.isArray(cjmProgress.value.discoveredMolecules)
      ? cjmProgress.value.discoveredMolecules.slice()
      : [];

    for (const mol of obs.biochemistry.novelSynthesizedMolecules) {
      if (known.has(mol.structuralKey)) continue;
      known.add(mol.structuralKey);
      newlyDiscovered += 1;
      if (!firstFormula) firstFormula = mol.formula;
      if (nextDiscovered.length < 128) {
        nextDiscovered.unshift({
          key: mol.structuralKey,
          formula: mol.formula,
          name: mol.name,
          rgb: mol.rgb,
          season,
        });
      }
    }

    if (newlyDiscovered > 0) {
      cjmProgress.value.discoveredMolecules = nextDiscovered;
      if (notifyDiscoveries) {
        const stoneBonus = newlyDiscovered * ATLAS_DISCOVERY_STONE;
        resources.value.stone += stoneBonus;
        uiStore.addToast({
          type: 'success',
          title: newlyDiscovered === 1
            ? `Atlas Discovery · ${firstFormula}`
            : `+${newlyDiscovered} De Novo Molecules Discovered`,
          message: `Enzyme synthesis recorded in Codex (+${stoneBonus} Stone).`,
        });
      }
    }

    const rec = { ...(cjmProgress.value.records || {}) };
    const maybeUpdate = (field, val) => {
      const prev = Number(rec[field]?.value ?? rec[field]) || 0;
      if (val > prev + 1e-4) {
        rec[field] = {
          value: Number(val.toFixed(3)),
          holder: String(holderName || flower?.name || 'Sanctuary Flora').slice(0, 48),
          season,
        };
      }
    };
    const spanOut = Math.max(obs.spatial.overhang, obs.spatial.cascadeDrop);
    maybeUpdate('maxHeight', obs.spatial.height);
    maybeUpdate('maxCascade', spanOut);
    maybeUpdate('maxCells', obs.spatial.cellCount);
    maybeUpdate('maxLuminescence', obs.optics.maxLuminescence);
    maybeUpdate('maxPollenFlux', obs.biochemistry.surfaceExportFlux);
    maybeUpdate('maxGeneration', Number(flower?.generation) || 0);
    cjmProgress.value.records = rec;

    return obs;
  }

  function scanSanctuaryObservables({ notifyDiscoveries = true } = {}) {
    const eco = ecosystemRef.value;
    const lineageById = new Map(lineages.value.map((l) => [l.nodeId, l]));
    let maxPlantNovelMolecules = 0;
    let maxLiveHeight = 0;
    let maxLiveSpanOut = 0;
    let maxLiveChromophore = 0;
    let maxHealthyCells = 0;
    const bandSet = new Set();

    for (const slot of eco.specimensByTile.values()) {
      if (!slot?.flower) continue;
      const tile = eco.tiles[slot.tileIndex];
      if (!tile?.unlocked || tile.blockType !== 'grove') continue;
      const lin = slot.nodeId ? lineageById.get(slot.nodeId) : null;
      // Fair-play rule: Guest Stock specimens can grow and breed, while Atlas first-discoveries,
      // Sanctuary Records, and Royal Commissions strictly measure Sanctuary-origin organisms.
      if (lin?.guestStock) continue;

      const obs = recordSpecimenObservables(
        slot.flower,
        eco.getContextForTile(slot.tileIndex),
        { holderName: slot.flower.name, season: eco.season, notifyDiscoveries },
      );

      if (obs.biochemistry.novelCount > maxPlantNovelMolecules) {
        maxPlantNovelMolecules = obs.biochemistry.novelCount;
      }
      if (obs.spatial.height > maxLiveHeight) maxLiveHeight = obs.spatial.height;
      const spanOut = Math.max(obs.spatial.overhang, obs.spatial.cascadeDrop);
      if (spanOut > maxLiveSpanOut) maxLiveSpanOut = spanOut;
      if (obs.optics.chromophoreMean > maxLiveChromophore) maxLiveChromophore = obs.optics.chromophoreMean;
      if (obs.metabolic.vitality >= 0.5 && obs.spatial.cellCount > maxHealthyCells) {
        maxHealthyCells = obs.spatial.cellCount;
      }
      if (obs.optics.spectralBand && obs.optics.spectralBand !== 'alabaster') {
        bandSet.add(obs.optics.spectralBand);
      }
    }

    gardenObservablesRef.value = {
      maxPlantNovelMolecules,
      maxLiveHeight,
      maxLiveSpanOut,
      maxLiveChromophore,
      maxHealthyCells,
      liveSpectralBands: [...bandSet],
    };
  }

  // --- Computed Projections ---
  const worldStats = computed(() => {
    void simRevision.value;
    return ecosystemRef.value.getStats();
  });

  const cjmState = computed(() => {
    void simRevision.value;
    return projectCjmState(
      cjmProgress.value,
      { ...worldStats.value, seed: ecosystemRef.value.seed },
      gardenObservablesRef.value,
    );
  });

  const sanctuaryLevel = computed(() => cjmState.value.level);

  const currentBreedCost = computed(() => (
    (BREED_COSTS[breeding.value.stride] || 40)
    + (breeding.value.mutateChemistry ? BREED_CHEM_EXTRA_COST : 0)
  ));

  const forageSeedCost = computed(() => {
    void simRevision.value;
    const noLiving = ecosystemRef.value.getStats().plantedCount === 0;
    const lowPollen = resources.value.pollen < FORAGE_SEED_BASE_COST;
    const freeRescue = noLiving && lowPollen;
    return {
      pollen: freeRescue ? 0 : FORAGE_SEED_BASE_COST,
      stone: 0,
      freeRescue,
    };
  });

  const geologicalSprings = computed(() => {
    void simRevision.value;
    return ecosystemRef.value.getGeologicalSprings(6);
  });

  const selectedPlantObservables = computed(() => {
    void simRevision.value;
    const slot = selectedSpecimenSlot.value;
    if (!slot?.flower) return null;
    return extractEmergentObservables(slot.flower, ecosystemRef.value.getContextForTile(slot.tileIndex));
  });

  const labObservables = computed(() => {
    void simRevision.value;
    return labFlowerRef.value ? extractEmergentObservables(labFlowerRef.value) : null;
  });

  const canRerollCommissions = computed(() => (
    (Number(cjmProgress.value.lastRerollSeason) ?? -1) < worldStats.value.season
  ));

  function claimRoyalCommission(commissionId) {
    const target = cjmState.value.commissions.find((c) => c.id === commissionId);
    if (!target || !target.claimable) return false;

    resources.value.stone += target.reward.stone || 0;
    resources.value.pollen += target.reward.pollen || 0;
    cjmProgress.value.completedCommissions = (Number(cjmProgress.value.completedCommissions) || 0) + 1;
    const slots = Array.isArray(cjmProgress.value.commissionSlots)
      ? cjmProgress.value.commissionSlots.slice()
      : [0, 0, 0];
    slots[target.slotIndex] = (Number(slots[target.slotIndex]) || 0) + 1;
    cjmProgress.value.commissionSlots = slots;

    bumpSim();
    scheduleSave();
    uiStore.addToast({
      type: 'success',
      priority: 'milestone',
      duration: 4800,
      title: `Commission Fulfilled · ${target.title}`,
      message: `+${target.reward.stone || 0} Stone · +${target.reward.pollen || 0} Pollen`,
    });
    return true;
  }

  function rerollRoyalCommissions() {
    if (!canRerollCommissions.value) {
      uiStore.addToast({
        type: 'info',
        title: 'Reroll Used This Season',
        message: 'Advance to the next season for another free Commission reroll.',
      });
      return false;
    }
    cjmProgress.value.lastRerollSeason = worldStats.value.season;
    cjmProgress.value.commissionNonce = (Number(cjmProgress.value.commissionNonce) || 0) + 1;
    bumpSim();
    scheduleSave();
    uiStore.addToast({
      type: 'info',
      title: 'Royal Commissions Refreshed',
      message: 'Three new Sanctuary mandates posted in the Codex.',
    });
    return true;
  }

  const tilesView = computed(() => {
    void simRevision.value;
    const eco = ecosystemRef.value;
    return eco.tiles.map((t) => {
      const slot = eco.getSpecimenSlot(t.index);
      let cachedSummary;
      return {
        ...t,
        def: getBlockDef(t.blockType),
        hasFlower: Boolean(slot?.flower),
        pinned: Boolean(slot?.pinned),
        flowerName: slot?.flower?.name || '',
        flowerGen: slot?.flower?.generation || 0,
        get flowerSummary() {
          if (!slot?.flower) return null;
          if (cachedSummary === undefined) cachedSummary = slot.flower.getTelemetrySummary();
          return cachedSummary;
        },
        shrineTitle: t.unlocked && t.blockType === 'shrine' ? eco.getShrineContext(t.index).title : '',
        effectiveSpringTitle: t.unlocked && t.blockType === 'grove' ? eco.getContextForTile(t.index).title : '',
      };
    });
  });

  const selectedTile = computed(() => tilesView.value[selectedTileIndex.value] || tilesView.value[0]);

  const unlockedShrines = computed(() => {
    void simRevision.value;
    const ordered = ecosystemRef.value.getUnlockedShrines();
    return ordered.map((t) => tilesView.value[t.index]).filter(Boolean);
  });

  const activeShrineIndex = computed(() => {
    void simRevision.value;
    if (selectedTile.value?.unlocked && selectedTile.value?.blockType === 'shrine') {
      return selectedTile.value.index;
    }
    if (
      selectedShrineIndex.value !== null
      && tilesView.value[selectedShrineIndex.value]?.unlocked
      && tilesView.value[selectedShrineIndex.value]?.blockType === 'shrine'
    ) {
      return selectedShrineIndex.value;
    }
    return unlockedShrines.value[0]?.index ?? null;
  });

  const activeShrineContext = computed(() => {
    void simRevision.value;
    const idx = activeShrineIndex.value;
    return idx !== null ? ecosystemRef.value.getShrineContext(idx) : ecosystemRef.value.aqueductContext;
  });

  const activeShrineFedGroves = computed(() => {
    void simRevision.value;
    const idx = activeShrineIndex.value;
    return idx !== null ? ecosystemRef.value.getShrineFedGroves(idx) : [];
  });

  const selectedSpecimenSlot = computed(() => {
    void simRevision.value;
    return ecosystemRef.value.getSpecimenSlot(selectedTileIndex.value);
  });

  const aqueductSummary = computed(() => {
    void simRevision.value;
    return summarizeContextSpectrum(activeShrineContext.value);
  });

  const labTelemetry = computed(() => {
    void simRevision.value;
    return labFlowerRef.value ? labFlowerRef.value.getTelemetrySummary() : null;
  });

  // --- CJM Auto-Reward Helper ---
  function getLightweightCjmStats() {
    const eco = ecosystemRef.value;
    let unlockedCount = 0;
    let apiaryCount = 0;
    const limit = eco.size * eco.size;
    for (let i = 0; i < eco.tiles.length; i++) {
      const t = eco.tiles[i];
      if (!t.unlocked) continue;
      if (i < limit) unlockedCount++;
      if (t.blockType === 'apiary') apiaryCount++;
    }
    let highestGeneration = 0;
    for (const s of eco.specimensByTile.values()) {
      if (s?.flower && s.flower.generation > highestGeneration) {
        highestGeneration = s.flower.generation;
      }
    }
    return { season: eco.season, seed: eco.seed, unlockedCount, apiaryCount, highestGeneration };
  }

  function autoClaimReadyCjmChapters() {
    const projected = projectCjmState(cjmProgress.value, getLightweightCjmStats());
    for (const ch of projected.chapters) {
      if (ch.claimable) {
        cjmProgress.value.claimedIds = [...cjmProgress.value.claimedIds, ch.id];
        resources.value.pollen += ch.reward.pollen || 0;
        resources.value.stone += ch.reward.stone || 0;
        uiStore.addToast({
          type: 'success',
          priority: 'milestone',
          duration: 5000,
          title: `Milestone Complete · ${ch.title}`,
          message: `+${ch.reward.pollen || 0} Pollen · +${ch.reward.stone || 0} Stone`,
        });
      }
    }
  }

  function canAfford(cost = {}) {
    return resources.value.stone >= (cost.stone || 0)
      && resources.value.pollen >= (cost.pollen || 0);
  }

  function spendCost(cost = {}) {
    resources.value.stone = Math.max(0, resources.value.stone - (cost.stone || 0));
    resources.value.pollen = Math.max(0, resources.value.pollen - (cost.pollen || 0));
  }

  // --- Garden World & Modular Building Actions ---
  const caring = computed(() => gardenView.value === 'care' && selectedTile.value.hasFlower
    && !layoutPreview.value && !pendingPlantNodeId.value && !activeBuildTool.value);

  const controllingShrine = computed(() => gardenView.value === 'shrine'
    && selectedTile.value?.unlocked && selectedTile.value?.blockType === 'shrine'
    && !layoutPreview.value && !pendingPlantNodeId.value && !activeBuildTool.value);

  function showCare(index = selectedTileIndex.value) {
    const plant = tilesView.value[index]?.hasFlower ? tilesView.value[index]
      : tilesView.value.find(t => t.hasFlower);
    selectBuildTool(null);
    layoutPreview.value = null;
    gardenView.value = plant ? 'care' : 'garden';
    if (plant) {
      selectedTileIndex.value = plant.index;
      const feeding = plant.shrineSources?.[0]?.tileIndex;
      if (Number.isInteger(feeding)) selectedShrineIndex.value = feeding;
    }
  }

  function showShrine(index = activeShrineIndex.value) {
    const shrine = index !== null && tilesView.value[index]?.unlocked && tilesView.value[index]?.blockType === 'shrine'
      ? tilesView.value[index]
      : unlockedShrines.value[0] || null;
    selectBuildTool(null);
    layoutPreview.value = null;
    inspectorOpen.value = false;
    uiStore.setScreen('garden');
    gardenView.value = shrine ? 'shrine' : 'garden';
    if (shrine) {
      selectedTileIndex.value = shrine.index;
      selectedShrineIndex.value = shrine.index;
    }
    return Boolean(shrine);
  }

  function tendPlant(compoundId = null) {
    if (!caring.value || !canAfford(feedCost)) return false;
    const flower = selectedSpecimenSlot.value?.flower;
    if (!flower) return false;
    let chosenId = compoundId;
    let accepted = 0;
    if (chosenId) {
      accepted = flower.offerCompound(chosenId);
    } else {
      const candidates = [...(flower.context?.molecules || [])]
        .map((m) => m.chemical)
        .filter(Boolean)
        .sort((a, b) => (b.traits.photosynthetic + b.traits.mobility) - (a.traits.photosynthetic + a.traits.mobility));
      for (const chem of candidates) {
        const amt = flower.offerCompound(chem.id);
        if (amt > 0) {
          chosenId = chem.id;
          accepted = amt;
          break;
        }
      }
    }
    if (!accepted) return false;
    spendCost(feedCost);
    cjmProgress.value.plantsTended++;
    lastCare.value = { compoundId: chosenId, accepted, index: selectedTileIndex.value, time: performance.now() };
    bumpSim();
    scheduleSave();
    return true;
  }

  function toggleBuildPaintMode() {
    buildPaintMode.value = !buildPaintMode.value;
  }

  function emitBuildEvent(type, tileIndex, blockType = null) {
    const resolvedBlock = blockType ?? ecosystemRef.value.tiles[tileIndex]?.blockType ?? null;
    const def = resolvedBlock ? getBlockDef(resolvedBlock) : null;
    lastBuildEvent.value = {
      seq: ++buildEventSeq,
      type,
      tileIndex,
      blockType: resolvedBlock,
      isWater: Boolean(def?.waterConductive || def?.waterSource),
      timestamp: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    };
  }

  function captureBuildUndoEntry() {
    return {
      ...ecosystemRef.value.captureBuildSnapshot(),
      resources: { ...resources.value },
    };
  }

  function pushBuildUndo(entry) {
    if (!entry) return;
    const next = buildUndoStack.value.concat(entry);
    if (next.length > MAX_BUILD_UNDO) next.splice(0, next.length - MAX_BUILD_UNDO);
    buildUndoStack.value = next;
  }

  function undoLastBuild() {
    if (layoutPreview.value || buildUndoStack.value.length === 0) return false;
    const stack = buildUndoStack.value.slice();
    const entry = stack.pop();
    buildUndoStack.value = stack;
    if (!entry) return false;
    const ok = ecosystemRef.value.restoreBuildSnapshot(entry);
    if (!ok) return false;
    if (entry.resources) {
      resources.value = {
        pollen: Math.max(0, Math.floor(Number(entry.resources.pollen) || 0)),
        stone: Math.max(0, Math.floor(Number(entry.resources.stone) || 0)),
      };
    }
    if (selectedTileIndex.value >= ecosystemRef.value.tiles.length) {
      selectedTileIndex.value = Math.min(24, Math.max(0, ecosystemRef.value.tiles.length - 1));
    }
    bumpSim();
    scheduleSave();
    emitBuildEvent('undo', selectedTileIndex.value);
    uiStore.addToast({
      type: 'info',
      title: 'Undid last build edit',
      message: 'Restored terrace layout and resources.',
    });
    return true;
  }

  function previewBlockPlacement(tileIndex, blockType = activeBuildTool.value) {
    if (!blockType || blockType === 'expand' || DIRECT_EDIT_TOOLS.has(blockType)) return null;
    return ecosystemRef.value.previewBlockPlacement(tileIndex, blockType);
  }

  function handleTileClick(tileIndex) {
    const tile = ecosystemRef.value.tiles[tileIndex];
    if (!tile) return;
    selectedTileIndex.value = tileIndex;

    inspectorOpen.value = !pendingPlantNodeId.value && (!activeBuildTool.value || !tile.unlocked);

    // 1. Locked outer parcel -> 1-tap expand (or auto-expand + build) inside Build mode
    if (!tile.unlocked) {
      if (activeBuildTool.value === 'expand') {
        inspectorOpen.value = false;
        unlockSelectedParcel(tileIndex);
        return;
      }
      if (DIRECT_EDIT_TOOLS.has(activeBuildTool.value)) {
        inspectorOpen.value = false;
        uiStore.addToast({
          type: 'info',
          title: 'Locked Parcel',
          message: 'Switch to Expand or unlock this outer parcel before editing it.',
        });
        return;
      }
      if (gardenView.value === 'build' && activeBuildTool.value) {
        inspectorOpen.value = false;
        const price = ecosystemRef.value.parcelCost(tileIndex);
        const block = getBlockDef(activeBuildTool.value);
        if (block.unlockLevel > sanctuaryLevel.value || !canAfford({
          stone: price.stone + (block.cost.stone || 0), pollen: price.pollen + (block.cost.pollen || 0),
        })) {
          uiStore.addToast({ type: 'info', title: 'Cannot unlock and build',
            message: 'Check the block level and combined parcel and building cost.' });
          return;
        }
        if (unlockSelectedParcel(tileIndex)) {
          buildBlockOnTile(tileIndex, activeBuildTool.value);
        }
        return;
      }
      return;
    }

    // 2. Pending lineage planting mode (from Lab or Lineage screen)
    if (pendingPlantNodeId.value) {
      const nodeId = pendingPlantNodeId.value;
      if (plantLineageOnTile(nodeId, tileIndex)) pendingPlantNodeId.value = null;
      return;
    }

    if (!activeBuildTool.value && gardenView.value !== 'build' && selectedTile.value.hasFlower) {
      showCare(tileIndex);
      return;
    }
    if (!activeBuildTool.value && gardenView.value !== 'build' && tile.blockType === 'shrine') {
      showShrine(tileIndex);
      return;
    }
    if (activeBuildTool.value === 'expand') {
      inspectorOpen.value = true;
      return;
    }
    // 3. Direct 1-tap terrain & structure editing brushes
    if (activeBuildTool.value === 'raise') {
      sculptTileElevation(tileIndex, 1);
      return;
    }
    if (activeBuildTool.value === 'lower') {
      sculptTileElevation(tileIndex, -1);
      return;
    }
    if (activeBuildTool.value === 'rotate') {
      rotateTileAt(tileIndex);
      return;
    }
    if (activeBuildTool.value === 'clear') {
      clearTileBlock(tileIndex);
      return;
    }
    if (activeBuildTool.value === 'skybridge') {
      buildSkyBridgeOnTile(tileIndex);
      return;
    }
    // 4. Active modular build tool selected in bottom Build Dock!
    if (activeBuildTool.value) {
      buildBlockOnTile(tileIndex, activeBuildTool.value);
    }
  }

  function exitGardenSubmode() {
    layoutPreview.value = null;
    activeBuildTool.value = null;
    buildPaintMode.value = false;
    pendingPlantNodeId.value = null;
    inspectorOpen.value = false;
    gardenView.value = 'garden';
  }

  function beginBuildingGroveFromPlanting() {
    pendingPlantNodeId.value = null;
    layoutPreview.value = null;
    inspectorOpen.value = false;
    gardenView.value = 'build';
    activeBuildTool.value = 'grove';
    uiStore.setScreen('garden');
  }

  function pickBuildBlock(index) {
    if (gardenView.value !== 'build' || layoutPreview.value) return false;
    const tile = ecosystemRef.value.tiles[index];
    if (!tile?.unlocked || !BUILDABLE_BLOCK_LIST.some(block => block.id === tile.blockType)) return false;
    // Sampling never spends resources and does not toggle the current brush off.
    if (activeBuildTool.value !== tile.blockType) selectBuildTool(tile.blockType);
    inspectorOpen.value = false;
    return true;
  }

  function selectBuildTool(typeId) {
    if (typeId) gardenView.value = 'build';
    inspectorOpen.value = false;
    activeBuildTool.value = activeBuildTool.value === typeId ? null : typeId;
    pendingPlantNodeId.value = null;
  }

  function buildBlockOnTile(tileIndex, blockType) {
    const tile = ecosystemRef.value.tiles[tileIndex];
    if (!tile || !tile.unlocked) {
      uiStore.addToast({ type: 'error', title: 'Locked Parcel', message: 'Unlock this outer terrace parcel first.' });
      return false;
    }
    const def = getBlockDef(blockType);
    if (def.unlockLevel > sanctuaryLevel.value) {
      uiStore.addToast({
        type: 'error',
        title: `Unlocks at LVL 0${def.unlockLevel}`,
        message: 'Complete milestones and grow your sanctuary to unlock this wonder.',
      });
      return false;
    }
    // Rotating same block type is free!
    if (tile.blockType === def.id) {
      const undoEntry = captureBuildUndoEntry();
      if (ecosystemRef.value.rotateTile(tileIndex)) {
        pushBuildUndo(undoEntry);
        bumpSim();
        scheduleSave();
        emitBuildEvent('rotate', tileIndex, def.id);
      }
      return true;
    }
    if (!canAfford(def.cost)) {
      uiStore.addToast({
        type: 'error',
        title: 'Insufficient Resources',
        message: `Needs ${def.cost.stone} Stone${def.cost.pollen ? `, ${def.cost.pollen} Pollen` : ''}. Advance Seasons or buy Stone with Stars.`,
      });
      return false;
    }

    const undoEntry = captureBuildUndoEntry();
    const result = ecosystemRef.value.setTileBlock(tileIndex, def.id);
    if (!result.ok) {
      uiStore.addToast({ type: 'info', title: 'Choose another terrace', message: result.reason });
      return false;
    }
    pushBuildUndo(undoEntry);
    spendCost(def.cost);
    if (def.id === 'shrine') selectedShrineIndex.value = tileIndex;
    cjmProgress.value.blocksBuilt += 1;
    bumpSim();
    scheduleSave();
    emitBuildEvent('place', tileIndex, def.id);
    uiStore.addToast({
      type: 'success',
      title: `${def.name} Built`,
      message: def.waterConductive ? 'Hydrology updated across connected aqueducts.' : def.description,
    });
    return true;
  }

  function buildSkyBridgeOnTile(tileIndex = selectedTileIndex.value) {
    const tile = ecosystemRef.value.tiles[tileIndex];
    if (!tile || !tile.unlocked) {
      uiStore.addToast({ type: 'error', title: 'Locked Parcel', message: 'Unlock this outer terrace parcel first.' });
      return false;
    }
    const check = ecosystemRef.value.canAddSkyBridge(tileIndex);
    if (!check.ok) {
      uiStore.addToast({ type: 'info', title: 'Cannot Add Sky Deck', message: check.reason });
      return false;
    }
    const skyCost = { stone: 65, pollen: 0 };
    if (!canAfford(skyCost)) {
      uiStore.addToast({
        type: 'error',
        title: 'Needs 65 Stone',
        message: 'Advance seasons or add Stone to span an aerial Sky Deck.',
      });
      return false;
    }
    const undoEntry = captureBuildUndoEntry();
    const result = ecosystemRef.value.addSkyBridgeAt(tileIndex);
    if (!result.ok) {
      uiStore.addToast({ type: 'info', title: 'Cannot Add Sky Deck', message: result.reason });
      return false;
    }
    pushBuildUndo(undoEntry);
    spendCost(skyCost);
    cjmProgress.value.blocksBuilt += 1;
    selectedTileIndex.value = result.tile.index;
    bumpSim();
    scheduleSave();
    emitBuildEvent('skybridge', result.tile.index, result.tile.blockType);
    uiStore.addToast({
      type: 'success',
      title: 'Sky Deck Built',
      message: `Hanging gallery spanned at Tier ${result.tile.elevation + 1} — build groves or aqueducts above!`,
    });
    return true;
  }

  const expansionPlan = computed(() => {
    void simRevision.value;
    return ecosystemRef.value.expansionPlan(resources.value);
  });

  function autoExpand() {
    if (layoutPreview.value) return false;
    const { indices, cost } = expansionPlan.value;
    if (!indices.length || !canAfford(cost)) return false;
    const undoEntry = captureBuildUndoEntry();
    if (!ecosystemRef.value.unlockParcels(indices)) return false;
    pushBuildUndo(undoEntry);
    spendCost(cost);
    cjmProgress.value.parcelsUnlocked += indices.length;
    bumpSim();
    scheduleSave();
    emitBuildEvent('expand', indices[0]);
    uiStore.addToast({ type: 'success', title: 'Garden expanded',
      message: `${indices.length} new ${indices.length === 1 ? 'parcel' : 'parcels'} ready to build on.` });
    return true;
  }

  function unlockSelectedParcel(tileIndex = selectedTileIndex.value) {
    const tile = ecosystemRef.value.tiles[tileIndex];
    if (!tile || tile.unlocked || layoutPreview.value) return false;
    const cost = ecosystemRef.value.parcelCost(tileIndex);
    if (!canAfford(cost)) {
      uiStore.addToast({
        type: 'error',
        title: 'Insufficient Resources',
        message: `Needs ${cost.stone} Stone${cost.pollen ? `, ${cost.pollen} Pollen` : ''}.`,
      });
      return false;
    }
    const undoEntry = captureBuildUndoEntry();
    if (!ecosystemRef.value.unlockTileParcel(tileIndex)) return false;
    pushBuildUndo(undoEntry);
    spendCost(cost);
    cjmProgress.value.parcelsUnlocked += 1;
    bumpSim();
    scheduleSave();
    emitBuildEvent('expand', tileIndex, tile.blockType);
    uiStore.addToast({
      type: 'success',
      title: 'Terrace Parcel Unlocked',
      message: 'Expanded Edenica buildable territory.',
    });
    return true;
  }

  function rotateTileAt(tileIndex = selectedTileIndex.value) {
    const tile = ecosystemRef.value.tiles[tileIndex];
    if (!tile || !tile.unlocked) return false;
    const undoEntry = captureBuildUndoEntry();
    if (ecosystemRef.value.rotateTile(tileIndex)) {
      pushBuildUndo(undoEntry);
      bumpSim();
      scheduleSave();
      emitBuildEvent('rotate', tileIndex, tile.blockType);
      return true;
    }
    return false;
  }

  function rotateSelectedBlock() {
    return rotateTileAt(selectedTileIndex.value);
  }

  function sculptTileElevation(tileIndex, delta) {
    const tile = ecosystemRef.value.tiles[tileIndex];
    if (!tile || !tile.unlocked) {
      uiStore.addToast({ type: 'error', title: 'Locked Parcel', message: 'Unlock this outer terrace parcel first.' });
      return false;
    }
    if (delta > 0 && tile.elevation >= MAX_ELEVATION) {
      uiStore.addToast({ type: 'info', title: 'Maximum Height Reached', message: 'This terrace is already at the highest tier.' });
      return false;
    }
    if (delta < 0 && tile.elevation <= 0) {
      uiStore.addToast({ type: 'info', title: 'Ground Level', message: 'This terrace is already at the lowest tier.' });
      return false;
    }
    const stoneCost = { stone: 20, pollen: 0 };
    if (!canAfford(stoneCost)) {
      uiStore.addToast({ type: 'error', title: 'Needs 20 Stone', message: 'Advance a season to quarry more stone.' });
      return false;
    }
    const undoEntry = captureBuildUndoEntry();
    if (!ecosystemRef.value.raiseOrLowerTileElevation(tileIndex, delta)) {
      uiStore.addToast({
        type: 'info',
        title: 'Cannot Sculpt Here',
        message: 'Another stacked terrace occupies that height in this column.',
      });
      return false;
    }
    pushBuildUndo(undoEntry);
    spendCost(stoneCost);
    bumpSim();
    scheduleSave();
    emitBuildEvent(delta > 0 ? 'raise' : 'lower', tileIndex, tile.blockType);
    return true;
  }

  function sculptSelectedElevation(delta) {
    return sculptTileElevation(selectedTileIndex.value, delta);
  }

  function breakOrLower(tileIndex) {
    if (gardenView.value !== 'build' || layoutPreview.value) return false;
    const tile = ecosystemRef.value.tiles[tileIndex];
    if (!tile?.unlocked) return false;
    if (tile.blockType === 'plaza' && !ecosystemRef.value.getSpecimenSlot(tileIndex)?.flower) {
      return sculptTileElevation(tileIndex, -1);
    }
    return clearTileBlock(tileIndex);
  }

  function clearTileBlock(tileIndex = selectedTileIndex.value) {
    const tile = ecosystemRef.value.tiles[tileIndex];
    if (!tile || !tile.unlocked) {
      uiStore.addToast({ type: 'error', title: 'Locked Parcel', message: 'Unlock this outer terrace parcel first.' });
      return false;
    }
    if (tile.blockType === 'plaza') {
      uiStore.addToast({ type: 'info', title: 'Already Open Terrace', message: 'This terrace is already clear.' });
      return false;
    }
    if (ecosystemRef.value.getSpecimenSlot(tileIndex)?.flower) {
      uiStore.addToast({ type: 'info', title: 'Protected Plant', message: 'Uproot the plant before clearing its grove.' });
      return false;
    }
    if (
      tile.blockType === 'shrine'
      && !ecosystemRef.value.tiles.some((t) => t !== tile && t.unlocked && t.blockType === 'shrine')
    ) {
      uiStore.addToast({ type: 'info', title: 'Sole Spring Shrine', message: 'Build another spring before clearing your last one.' });
      return false;
    }

    const oldDef = getBlockDef(tile.blockType);
    const stoneRefund = Math.floor((oldDef?.cost?.stone || 0) * 0.5);
    const undoEntry = captureBuildUndoEntry();
    const result = ecosystemRef.value.setTileBlock(tileIndex, 'plaza');
    if (!result.ok) {
      uiStore.addToast({ type: 'info', title: 'Cannot Clear Terrace', message: result.reason });
      return false;
    }
    pushBuildUndo(undoEntry);
    if (stoneRefund > 0) resources.value.stone += stoneRefund;
    bumpSim();
    scheduleSave();
    emitBuildEvent('clear', tileIndex, 'plaza');
    uiStore.addToast({
      type: 'info',
      title: `Cleared ${oldDef.name}`,
      message: stoneRefund > 0 ? `Refunded +${stoneRefund} Stone (50%).` : 'Reset to Open Terrace.',
    });
    return true;
  }

  function previewLayout(seed = Math.floor(Math.random() * 1000000), scale = layoutScale.value) {
    const nextScale = Math.max(0, Math.min(1, Number.isFinite(scale) ? scale : 0.5));
    layoutScale.value = nextScale;
    const current = ecosystemRef.value;
    const living = [...current.specimensByTile.values()].filter(s => s.flower);
    const preview = new EdenicaModularEcosystem({
      seed, parcels: current.ownedParcels(), minimumGroves: living.length,
      noiseScale: nextScale,
      aqueductContext: current.aqueductContext,
    });
    const orderedContexts = current.getUnlockedShrines().map((s) => current.getShrineContext(s.index));
    preview.getUnlockedShrines().forEach((s, idx) => {
      if (orderedContexts[idx]) preview.shrineContexts.set(s.index, orderedContexts[idx]);
    });
    const beds = preview.tiles.filter(t => t.unlocked && t.blockType === 'grove')
      .sort((a,b) => b.elevation - a.elevation);
    living.slice(0,beds.length).forEach((slot,i) => {
      preview.specimensByTile.set(beds[i].index, { ...slot, tileIndex: beds[i].index });
    });
    selectBuildTool(null);
    uiStore.setScreen('garden');
    layoutPreview.value = markRaw(preview);
  }

  function generateNewProceduralWorld() {
    const seed = layoutPreview.value?.seed ?? Date.now();
    if (!ecosystemRef.value.regenerateWorld(seed, { keepExistingFlora: true, previewWorld: layoutPreview.value?.world })) {
      uiStore.addToast({ type: 'info', title: 'Garden unchanged', message: 'The new layout had too few groves for your plants.' });
      return;
    }
    layoutPreview.value = null;
    buildUndoStack.value = [];
    const firstGrove = [...ecosystemRef.value.specimensByTile.values()].find((s) => s.flower);
    selectedTileIndex.value = firstGrove?.tileIndex ?? ecosystemRef.value.getUnlockedShrines()[0]?.index ?? 0;
    selectedShrineIndex.value = ecosystemRef.value.getUnlockedShrines()[0]?.index ?? null;
    bumpSim();
    scheduleSave();
    uiStore.addToast({
      type: 'success',
      title: 'New terraces planted',
      message: 'Layout ' + seed + ' is now your garden.',
    });
  }

  function setSimSpeed(value) {
    simSpeed.value = normalizeSimSpeed(value, simSpeed.value);
  }

  // Pause keeps the chosen speed so Resume restores it.
  function togglePause() {
    simSpeed.value = simSpeed.value > 0 ? 0 : lastActiveSpeed || 1;
  }

  function setGardenMode(_mode) {
    // Unified Per-Bed Ecology replaced the global Cultivation/Succession mode pause toggle.
    ecosystemRef.value.naturalSelectionEnabled = true;
    bumpSim();
  }

  function applySeasonHarvest(res) {
    resources.value.pollen += res.harvest?.pollen || 0;
    resources.value.stone += res.harvest?.stone || 0;
    if (res.pollinators) {
      cjmProgress.value.beeVisits = (Number(cjmProgress.value.beeVisits) || 0) + (Number(res.pollinators.visits) || 0);
      cjmProgress.value.nurseryBirths = (Number(cjmProgress.value.nurseryBirths) || 0) + (Number(res.pollinators.nurseryBirths) || 0);
    }
    profile.value.amber = Math.max(profile.value.amber, resources.value.pollen);
    scanSanctuaryObservables({ notifyDiscoveries: !hydratingSession });
  }

  async function buyStonePack(packId) {
    if (!rawInitData) {
      uiStore.addToast({
        type: 'warning',
        title: 'Telegram Required',
        message: 'Open Edenica in Telegram to buy Stone packs with Stars.',
      });
      return { ok: false, reason: 'no_telegram' };
    }
    try {
      const { url, pack } = await apiRequest('/api/lineages', {
        body: { action: 'createStoneInvoice', packId },
      });
      if (!invoice?.open?.isAvailable?.()) {
        uiStore.addToast({ type: 'warning', title: 'Unavailable', message: 'Stars invoices are not supported in this client.' });
        return { ok: false, reason: 'unsupported' };
      }
      const status = await invoice.open(url, 'url');
      if (status === 'paid') {
        const delays = [0, 1000, 2000, 3000];
        let credited = 0;
        for (const delay of delays) {
          if (delay > 0) await new Promise((r) => setTimeout(r, delay));
          const syncRes = await apiRequest('/api/sync');
          if (syncRes?.user) {
            profile.value = normalizeUserSnapshot(syncRes.user);
            const added = applyPurchasedStoneDelta(profile.value);
            if (added > 0) {
              credited += added;
              uiStore.addToast({ type: 'success', title: `+${added} Stone`, message: `${pack?.label || 'Stone pack'} delivered.` });
              persistLocal();
              bumpSim();
              break;
            }
          }
        }
        if (credited === 0) {
          uiStore.addToast({ type: 'info', title: 'Payment Received', message: 'Your Stone will arrive shortly after confirmation.' });
        }
        return { ok: true, status, credited };
      }
      return { ok: false, status };
    } catch (err) {
      uiStore.addToast({ type: 'error', title: 'Purchase Failed', message: String(err?.message || err) });
      return { ok: false, reason: 'error' };
    }
  }

  function hasPendingAutoSeason() {
    return ecosystemRef.value.hasPendingSeason();
  }

  let vertexCapNotified = false;
  function stepAutoSeasonFrame() {
    const step = ecosystemRef.value.stepSeasonIncremental({
      // Live gardens are already relaxed; 4 growth sub-steps (12 iterations)
      // settle new divisions cleanly while idle relaxation refines between ticks.
      physicsStepsPerGrow: 4,
      onNaturalBirth: ({ flower, genotypeHex, context, generation, parentIds }) =>
        registerLineage({ name: flower.name, genotypeHex, context, generation, parentIds }),
      onComplete: (res) => {
        applySeasonHarvest(res);
        if (res?.vertexCapReached && !vertexCapNotified) {
          vertexCapNotified = true;
          uiStore.addToast({
            type: 'info',
            title: 'Garden Vertex Cap Reached (100k)',
            message: 'Growth paused for performance — save a plant to Library or remove one to keep growing.',
          });
        } else if (!res?.vertexCapReached) {
          vertexCapNotified = false;
        }
        bumpSim();
        scheduleSave({ deferLocal: true });
      },
    });
    return step.done;
  }

  function stepSeason(count = 1) {
    for (let i = 0; i < count; i++) {
      const res = ecosystemRef.value.stepSeason({
        onNaturalBirth: ({ flower, genotypeHex, context, generation, parentIds }) =>
          registerLineage({ name: flower.name, genotypeHex, context, generation, parentIds }),
      });
      applySeasonHarvest(res);
    }
    bumpSim();
    scheduleSave({ deferLocal: true });
  }

  function togglePinTile(tileIndex = selectedTileIndex.value) {
    const pinned = ecosystemRef.value.togglePin(tileIndex);
    bumpSim();
    scheduleSave();
    uiStore.addToast({
      type: 'info',
      title: pinned ? 'Protected Royal Flora' : 'Protection Removed',
      message: pinned ? 'Immune to natural turnover and favored in pollination.' : 'Returned to natural terrace competition.',
    });
  }

  function saveTileToLibrary(tileIndex = selectedTileIndex.value) {
    const slot = ecosystemRef.value.getSpecimenSlot(tileIndex);
    if (!slot?.flower) return null;
    const flw = slot.flower;
    const genotypeHex = flw.genotype.toHexString();
    const existing = lineages.value.find((l) => l.genotypeHex === genotypeHex);
    const rec = registerLineage({
      nodeId: existing?.nodeId || slot.nodeId || undefined,
      name: flw.name,
      genotypeHex,
      context: ecosystemRef.value.getContextForTile(tileIndex),
      generation: flw.generation,
      parentIds: flw.parentIds || [],
    });
    if (rec?.nodeId) slot.nodeId = rec.nodeId;
    bumpSim();
    scheduleSave();
    uiStore.addToast({
      type: 'success',
      title: existing ? 'Already in Library' : 'Saved to Library',
      message: `${flw.name} archived in your Lineage Library.`,
    });
    return rec;
  }

  function uprootTileSpecimen(tileIndex = selectedTileIndex.value) {
    const slot = ecosystemRef.value.getSpecimenSlot(tileIndex);
    const name = slot?.flower?.name || 'Specimen';
    if (ecosystemRef.value.uprootSpecimen(tileIndex)) {
      resources.value.pollen += 12;
      if (gardenView.value === 'care' && selectedTileIndex.value === tileIndex) {
        gardenView.value = 'garden';
      }
      vertexCapNotified = false;
      bumpSim();
      scheduleSave();
      uiStore.addToast({
        type: 'info',
        title: `Removed ${name}`,
        message: 'Bed cleared and +12 Pollen composted.',
      });
    }
  }

  function sowFounderOnTile(seedKey, tileIndex = selectedTileIndex.value) {
    const founder = founderCatalog.find((f) => f.seedKey === seedKey) || founderCatalog[0];
    const tile = ecosystemRef.value.tiles[tileIndex];
    if (!founder || !ecosystemRef.value.canPlant(tileIndex)) return;

    const tileContext = ecosystemRef.value.getContextForTile(tileIndex);
    const flw = new Flower({
      name: founder.name,
      genotype: founder.genotypeHex,
      context: tileContext,
      generation: 0,
      ledgeRadius: GROVE_LEDGE_RADIUS,
    });
    ecosystemRef.value.syncFlowerEnvironment(tileIndex, flw);
    flw.grow(16, {
      terraceLight: tile.sunlight,
      terraceMoisture: Math.max(0.55, tile.irrigation),
      physicsStepsPerGrow: 10,
    });
    const reg = registerLineage({
      name: founder.name,
      genotypeHex: founder.genotypeHex,
      context: tileContext,
      generation: 0,
      guestStock: false,
      persistRemote: true,
    });
    ecosystemRef.value.placeSpecimenOnTile(tileIndex, markRaw(flw), { nodeId: reg.nodeId, pinned: true });
    scanSanctuaryObservables({ notifyDiscoveries: true });
    bumpSim();
    scheduleSave();
  }

  // --- Phyto-Lab Actions (Screen 2) ---
  function loadFlowerIntoLab(flower, nodeId = null) {
    const cloned = Flower.fromSnapshot(flower.toSnapshot({ includeCoordinates: true }), { ledgeRadius: 0.5 });
    labFlowerRef.value = markRaw(cloned);
    breedingCandidates.value = [];
    labMateNodeId.value = null;
    labActiveNodeId.value = nodeId || flower.id;
    bumpSim();
  }

  function openTileInLab(tileIndex = selectedTileIndex.value, { mode = null } = {}) {
    const slot = ecosystemRef.value.getSpecimenSlot(tileIndex);
    if (slot?.flower) {
      labSourceTileIndex.value = tileIndex;
      const feeding = ecosystemRef.value.tiles[tileIndex]?.shrineSources?.[0]?.tileIndex;
      if (Number.isInteger(feeding)) selectedShrineIndex.value = feeding;
      loadFlowerIntoLab(slot.flower, slot.nodeId);
    }
    if (mode === 'breed' || mode === 'ontogenesis') labMode.value = mode;
    uiStore.setScreen('lab');
  }

  function forageWildSeed({ plantOnTileIndex = null, free = false } = {}) {
    const costInfo = forageSeedCost.value;
    const cost = free ? { pollen: 0, stone: 0 } : { pollen: costInfo.pollen, stone: 0 };
    if (!canAfford(cost)) {
      uiStore.addToast({
        type: 'error',
        title: `Needs ${cost.pollen} Pollen`,
        message: 'Harvest Pollen from living Groves and Apiary bees to forage wild seeds.',
      });
      return null;
    }

    const targetContext = Number.isInteger(plantOnTileIndex) && ecosystemRef.value.tiles[plantOnTileIndex]
      ? ecosystemRef.value.getContextForTile(plantOnTileIndex)
      : activeShrineContext.value;
    const rngSeed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    const genotypeHex = forageWildGenotype(rngSeed, targetContext).toHexString();
    spendCost(cost);

    const { nodeId } = registerLineage({
      name: `Wild ${genotypeHex.slice(-4).toUpperCase()}`,
      genotypeHex,
      context: targetContext,
      generation: 0,
      guestStock: false,
      persistRemote: true,
    });

    if (Number.isInteger(plantOnTileIndex) && ecosystemRef.value.canPlant(plantOnTileIndex)) {
      plantLineageOnTile(nodeId, plantOnTileIndex);
      return nodeId;
    }

    openLineageInLab(nodeId, 0, { mode: 'ontogenesis' });
    scheduleSave();
    if (costInfo.freeRescue && !free) {
      uiStore.addToast({
        type: 'info',
        title: 'Emergency Wild Seed Foraged (Free)',
        message: 'Sanctuary rescue seed granted — plant it in an irrigated Grove to harvest Pollen.',
      });
    }
    return nodeId;
  }

  function createRandomSeed() {
    return forageWildSeed();
  }

  function openLineageInLab(nodeId, initialAge = 18, { mode = null, switchScreen = true } = {}) {
    const item = lineages.value.find((x) => x.nodeId === nodeId);
    if (!item) return;
    labSourceTileIndex.value = null;
    const flw = new Flower({
      name: item.name,
      genotype: item.genotypeHex,
      context: item.context || activeShrineContext.value,
      generation: item.generation,
      parentIds: item.parentNodeIds,
      ledgeRadius: 0.5,
      maxCascadeDrop: 0.28,
    });
    if (initialAge) flw.grow(initialAge, { terraceLight: 0.9, terraceMoisture: 0.88, physicsStepsPerGrow: 10 });
    labFlowerRef.value = markRaw(flw);
    breedingCandidates.value = [];
    labMateNodeId.value = null;
    labActiveNodeId.value = item.nodeId;
    if (mode === 'breed' || mode === 'ontogenesis') labMode.value = mode;
    if (switchScreen) uiStore.setScreen('lab');
    bumpSim();
  }

  function growLabSpecimen(steps = 4, { silentUi = false } = {}) {
    if (!labFlowerRef.value) return;
    labFlowerRef.value.grow(steps, {
      terraceLight: 0.9,
      terraceMoisture: 0.9,
      physicsStepsPerGrow: 4,
    });
    cjmProgress.value.labGrows += 1;
    if (!silentUi) {
      bumpSim();
    }
    scheduleSave({ deferLocal: true });
  }

  function flushLabUi() {
    bumpSim();
  }

  function regrowLabSpecimen() {
    if (!labFlowerRef.value) return;
    const fresh = new Flower({
      name: labFlowerRef.value.name,
      genotype: labFlowerRef.value.genotype.clone(),
      context: labFlowerRef.value.context,
      generation: labFlowerRef.value.generation,
      parentIds: labFlowerRef.value.parentIds,
      ledgeRadius: 0.5,
      maxCascadeDrop: 0.28,
    });
    labFlowerRef.value = markRaw(fresh);
    bumpSim();
    scheduleSave({ deferLocal: true });
  }

  function generateLabBreedingBatch({ free = false } = {}) {
    if (!labFlowerRef.value) return false;
    const cost = { pollen: free ? 0 : currentBreedCost.value, stone: 0 };
    if (!canAfford(cost)) {
      uiStore.addToast({
        type: 'error',
        title: `Needs ${cost.pollen} Pollen`,
        message: 'Harvest Pollen from living Groves and Apiary bees to breed 4 seedlings.',
      });
      return false;
    }

    const mateRecord = labMateNodeId.value
      ? lineages.value.find((x) => x.nodeId === labMateNodeId.value)
      : null;

    const parentIds = [labActiveNodeId.value, mateRecord?.nodeId].filter(Boolean);
    const parentGen = Math.max(labFlowerRef.value.generation, mateRecord?.generation || 0);

    const batch = screenDiverseMutationBatch({
      primaryParentGenotype: labFlowerRef.value.genotype,
      secondaryParentGenotype: mateRecord ? mateRecord.genotypeHex : null,
      context: labFlowerRef.value.context,
      parentGeneration: parentGen,
      parentNodeIds: parentIds,
      stride: breeding.value.stride,
      allowStructuralDrift: breeding.value.allowStructuralDrift !== false,
      mutateChemistry: breeding.value.mutateChemistry,
      previewAge: 34,
      batchSize: 4,
      seed: Date.now(),
    });

    spendCost(cost);
    breedingCandidates.value = batch.map((c) => ({
      ...c,
      flower: markRaw(c.flower),
      parentIds,
      generation: parentGen + 1,
    }));
    labMode.value = 'breed';
    bumpSim();
    scheduleSave({ deferLocal: true });
    return true;
  }

  function adoptBredCandidate(candidate, plantImmediately = false) {
    // Fair-play rule: breeding in your Lab (even from a Guest Stock parent) produces a true Sanctuary lineage!
    const reg = registerLineage({
      name: candidate.flower.name,
      genotypeHex: candidate.genotypeHex,
      context: candidate.context,
      generation: candidate.generation,
      parentIds: candidate.parentIds,
      guestStock: false,
      persistRemote: true,
    });

    recordSpecimenObservables(candidate.flower, candidate.context, {
      holderName: candidate.flower.name,
      season: ecosystemRef.value.season,
      notifyDiscoveries: true,
    });
    loadFlowerIntoLab(candidate.flower, reg.nodeId);
    cjmProgress.value.bredGenerations += 1;
    labMode.value = 'ontogenesis';
    scheduleSave();

    if (plantImmediately) {
      beginPlantingLineageInGarden(reg.nodeId);
    } else {
      uiStore.addToast({
        type: 'success',
        title: `${candidate.flower.name} (G${candidate.generation}) Kept`,
        message: 'Registered as Sanctuary stock and loaded in Phyto-Lab.',
      });
    }
  }

  function beginPlantingLineageInGarden(nodeId = labActiveNodeId.value) {
    if (!nodeId) return;
    activeBuildTool.value = null;
    inspectorOpen.value = false;
    gardenView.value = 'garden';
    layoutPreview.value = null;
    pendingPlantNodeId.value = nodeId;
    uiStore.setScreen('garden');
  }

  function plantLineageOnTile(nodeId, tileIndex = selectedTileIndex.value) {
    const item = lineages.value.find((x) => x.nodeId === nodeId);
    const tile = ecosystemRef.value.tiles[tileIndex];
    if (!item || !ecosystemRef.value.canPlant(tileIndex)) {
      uiStore.addToast({ type: 'info', title: 'Choose an empty grove', message: 'Cancel planting to build another grove.' });
      return false;
    }

    const tileContext = ecosystemRef.value.getContextForTile(tileIndex);
    const flw = new Flower({
      name: item.name,
      genotype: item.genotypeHex,
      context: tileContext,
      generation: item.generation,
      parentIds: item.parentNodeIds,
      ledgeRadius: GROVE_LEDGE_RADIUS,
    });
    ecosystemRef.value.syncFlowerEnvironment(tileIndex, flw);
    flw.grow(18, {
      terraceLight: tile.sunlight,
      terraceMoisture: Math.max(0.55, tile.irrigation),
      physicsStepsPerGrow: 10,
    });
    ecosystemRef.value.placeSpecimenOnTile(tileIndex, markRaw(flw), {
      nodeId: item.nodeId,
      pinned: true,
    });
    selectedTileIndex.value = tileIndex;
    gardenView.value = 'care';
    scanSanctuaryObservables({ notifyDiscoveries: true });
    bumpSim();
    scheduleSave();
    uiStore.addToast({
      type: 'success',
      title: `${item.name} Planted`,
      message: `Rooted in Grove (${tile.x + 1}, ${tile.z + 1}).`,
    });
    return true;
  }

  // --- Per-Shrine Spring Chemistry Actions ---
  function applySpring(context, credit = true, shrineTileIndex = activeShrineIndex.value) {
    const targetIdx = shrineTileIndex ?? activeShrineIndex.value;
    if (targetIdx !== null) selectedShrineIndex.value = targetIdx;
    const applied = ecosystemRef.value.setShrineContext(targetIdx, context);
    if (labFlowerRef.value) {
      const srcIdx = labSourceTileIndex.value;
      if (srcIdx !== null && ecosystemRef.value.getSpecimenSlot(srcIdx)?.flower) {
        if (targetIdx === null || ecosystemRef.value.tileReceivesFromShrine(srcIdx, targetIdx)) {
          labFlowerRef.value.setContext(ecosystemRef.value.getContextForTile(srcIdx));
        }
      } else {
        labFlowerRef.value.setContext(applied);
      }
    }
    breedingCandidates.value = [];
    if (credit) cjmProgress.value.alchemyInfusions += 1;
    bumpSim();
    scheduleSave();
    return applied;
  }

  function selectSpringPreset(presetKey, shrineTileIndex = activeShrineIndex.value, { enforceUnlock = false } = {}) {
    const preset = geologicalSprings.value.find((p) => p.key === presetKey)
      || BABYLON_AQUEDUCT_PRESETS.find((p) => p.key === presetKey);
    if (!preset) return false;
    if (enforceUnlock && (preset.unlockLevel || 1) > sanctuaryLevel.value) {
      uiStore.addToast({
        type: 'info',
        title: `Unlocks at LV ${preset.unlockLevel}`,
        message: 'Advance your Sanctuary Rank to tap deeper geological strata.',
      });
      return false;
    }
    const targetIdx = shrineTileIndex ?? activeShrineIndex.value;
    applySpring(preset, true, targetIdx);
    const fed = targetIdx !== null ? ecosystemRef.value.getShrineFedGroves(targetIdx).length : 0;
    uiStore.addToast({
      type: 'success',
      title: `${preset.title} Infused`,
      message: fed > 0 ? `Flowing to ${fed} downstream grove${fed === 1 ? '' : 's'}.` : 'Active on selected Shrine.',
    });
    return true;
  }

  function brewNewMolecularSpring(shrineTileIndex = activeShrineIndex.value, { free = false } = {}) {
    const cost = free ? { pollen: 0, stone: 0 } : PROSPECT_SPRING_COST;
    if (!canAfford(cost)) {
      uiStore.addToast({
        type: 'error',
        title: `Needs ${cost.pollen} Pollen`,
        message: 'Harvest Pollen from living Groves to prospect a new geological spring.',
      });
      return null;
    }
    spendCost(cost);
    const brewed = generateAqueductContext(Date.now());
    applySpring(brewed, true, shrineTileIndex);
    uiStore.addToast({
      type: 'success',
      title: brewed.title,
      message: `Prospected ${brewed.molecules.length} new molecular species.`,
    });
    return brewed;
  }

  function previewCrucibleReaction(molIndexA, molIndexB, mode = 'condense', shrineTileIndex = activeShrineIndex.value) {
    const targetIdx = shrineTileIndex ?? activeShrineIndex.value;
    const baseCtx = targetIdx !== null
      ? ecosystemRef.value.getShrineContext(targetIdx)
      : activeShrineContext.value;
    return reactSpring(baseCtx, molIndexA, molIndexB, mode);
  }

  function catalyzeCrucibleReaction(molIndexA, molIndexB, mode = 'condense', shrineTileIndex = activeShrineIndex.value, { free = false } = {}) {
    const cost = free ? { pollen: 0, stone: 0 } : CRUCIBLE_REACTION_COST;
    if (!canAfford(cost)) {
      uiStore.addToast({
        type: 'error',
        title: `Needs ${cost.pollen} Pollen`,
        message: 'Harvest Pollen from living Groves and Apiary bees to run Crucible reactions.',
      });
      return null;
    }
    const targetIdx = shrineTileIndex ?? activeShrineIndex.value;
    const baseCtx = targetIdx !== null
      ? ecosystemRef.value.getShrineContext(targetIdx)
      : activeShrineContext.value;
    const result = reactSpring(baseCtx, molIndexA, molIndexB, mode);
    if (!result) {
      uiStore.addToast({ type: 'info', title: 'No Reaction', message: 'Try another reactant pair or reaction mode. No Pollen spent.' });
      return null;
    }
    spendCost(cost);
    applySpring(result.context, true, targetIdx);
    const mainProd = result.product;
    uiStore.addToast({
      type: 'success',
      title: `Synthesized ${mainProd.formula}`,
      message: 'Stoichiometric product infused into this Shrine spring.',
    });
    return mainProd;
  }

  function driftSpringChemistry(shrineTileIndex = activeShrineIndex.value) {
    const targetIdx = shrineTileIndex ?? activeShrineIndex.value;
    const baseCtx = targetIdx !== null
      ? ecosystemRef.value.getShrineContext(targetIdx)
      : activeShrineContext.value;
    const drifted = mutateContextChemistry(baseCtx, Date.now(), 0.25);
    applySpring(drifted, true, targetIdx);
  }

  function setSpringFlowRate(rate, shrineTileIndex = activeShrineIndex.value) {
    const targetIdx = shrineTileIndex ?? activeShrineIndex.value;
    const baseCtx = targetIdx !== null
      ? ecosystemRef.value.getShrineContext(targetIdx)
      : activeShrineContext.value;
    const next = normalizeContext({
      ...baseCtx,
      infusionRate: rate,
    });
    applySpring(next, false, targetIdx);
  }

  // --- Lineage & Seed Share Codes & TON DNA Store v5 (Screen 4) ---
  function openTelegramShare(url, text) {
    const shareHref = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
    const tg = typeof window !== 'undefined' ? window.Telegram?.WebApp : null;
    if (tg?.openTelegramLink) {
      tg.openTelegramLink(shareHref);
      return true;
    }
    return false;
  }

  async function shareInviteLink() {
    const url = inviteLink.value;
    if (!url) return false;
    const text = `Build sunlit Hanging Gardens and breed living flora in Edenica! Join with my invite for +${REFERRAL_REWARD_INVITEE_STONE} Stone.`;
    if (openTelegramShare(url, text)) return true;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Edenica', text, url });
        return true;
      } catch {
        // user cancelled or unsupported — fall through to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      uiStore.addToast({
        type: 'success',
        title: 'Invite Link Copied',
        message: `Earn +${REFERRAL_REWARD_INVITER_STONE} Stone when a friend joins.`,
      });
      return true;
    } catch {
      return false;
    }
  }

  async function shareSeedCode(nodeId = labActiveNodeId.value) {
    const code = exportSeedCode(nodeId);
    if (!code) return false;
    const text = 'Cultivate my Edenica flora lineage! Paste this EDENICA1 seed code in Lineage.';
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Edenica Seed', text: `${text}\n${code}` });
        return true;
      } catch {
        // fall through to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(code);
      uiStore.addToast({
        type: 'success',
        title: 'EDENICA1 Seed Copied',
        message: 'Share this seed code or paste it into any Edenica sanctuary.',
      });
      return true;
    } catch {
      return false;
    }
  }

  function exportSeedCode(nodeId = labActiveNodeId.value) {
    const item = lineages.value.find((x) => x.nodeId === nodeId) || lineages.value[0];
    if (!item) return '';
    const payload = {
      v: 2,
      n: item.name,
      g: item.genotypeHex,
      gen: item.generation || 0,
      c: item.context || toCanonicalContextObject(activeShrineContext.value),
    };
    return `EDENICA1:${encodeBase64Url(JSON.stringify(payload))}`;
  }

  function importSeedCode(rawCode) {
    const trimmed = String(rawCode || '').trim();
    const prefix = trimmed.startsWith('EDENICA1:')
      ? 'EDENICA1:'
      : trimmed.startsWith('BABYLON1:')
        ? 'BABYLON1:'
        : '';
    if (!prefix) throw new Error('Seed code must start with EDENICA1:');

    const decoded = JSON.parse(decodeBase64Url(trimmed.slice(prefix.length)));
    const genotype = Genotype.fromHexString(decoded.g);
    const context = normalizeContext(decoded.c);
    const name = String(decoded.n || 'Imported Edenica Flora').slice(0, 64);
    const generation = Number(decoded.gen) || 0;

    const reg = registerLineage({
      name,
      genotypeHex: genotype.toHexString(),
      context,
      generation,
      guestStock: true,
      persistRemote: true,
    });
    openLineageInLab(reg.nodeId);
    uiStore.addToast({
      type: 'success',
      title: `${name} Imported (Guest Stock)`,
      message: 'Plant on your terraces or cross-breed in Lab to create Sanctuary offspring.',
    });
    return reg.nodeId;
  }

  async function fetchTonMarket({ mineOnly = marketMineOnly.value } = {}) {
    marketMineOnly.value = Boolean(mineOnly);
    marketError.value = '';
    if (!rawInitData) {
      marketStandalone.value = true;
      const localMinted = lineages.value
        .filter((l) => l.tonDnaId !== null && l.tonDnaId !== undefined)
        .map((l) => ({
          tonDnaId: l.tonDnaId,
          nodeId: l.nodeId,
          genotypeHex: l.genotypeHex,
          ownerAddress: profile.value.walletAddress || 'Local Sanctuary',
          forSale: false,
          priceNano: '0',
          thumbnailUrl: null,
          generation: l.generation || 0,
          name: l.name,
        }));
      marketItems.value = localMinted;
      marketTotal.value = localMinted.length;
      return { items: localMinted, total: localMinted.length, standalone: true };
    }

    marketStandalone.value = false;
    marketLoading.value = true;
    try {
      const qs = marketMineOnly.value ? '?limit=24&mine=1' : '?limit=24';
      const data = await apiRequest(`/api/market${qs}`, { method: 'GET', timeoutMs: 8000 });
      const items = Array.isArray(data?.items) ? data.items : [];
      marketItems.value = items;
      marketTotal.value = Number(data?.total) || items.length;
      return { items, total: marketTotal.value, standalone: false };
    } catch (err) {
      marketError.value = String(err?.message || err);
      return { items: [], total: 0, error: marketError.value };
    } finally {
      marketLoading.value = false;
    }
  }

  function importMarketSpecimen(item) {
    if (!item?.genotypeHex) return null;
    const genotype = Genotype.fromHexString(item.genotypeHex);
    const reg = registerLineage({
      nodeId: item.nodeId || null,
      name: item.name || `TON DNA #${item.tonDnaId}`,
      genotypeHex: genotype.toHexString(),
      context: activeShrineContext.value,
      generation: Number(item.generation) || 0,
      tonDnaId: Number.isFinite(Number(item.tonDnaId)) ? Number(item.tonDnaId) : null,
      guestStock: true,
      persistRemote: true,
    });
    openLineageInLab(reg.nodeId);
    uiStore.addToast({
      type: 'success',
      title: `TON DNA #${item.tonDnaId} Loaded (Guest Stock)`,
      message: 'Opened in Phyto-Lab — cross-breed in Lab to create Sanctuary offspring.',
    });
    return reg.nodeId;
  }

  function deleteLineage(nodeId) {
    lineages.value = lineages.value.filter((x) => x.nodeId !== nodeId);
    if (labMateNodeId.value === nodeId) {
      labMateNodeId.value = null;
    }
    if (labActiveNodeId.value === nodeId && lineages.value.length > 0) {
      openLineageInLab(lineages.value[0].nodeId, 18, { switchScreen: false });
    }
    persistLocal();
    if (!usingDevelopmentSession.value && rawInitData) {
      void apiRequest('/api/lineages', {
        body: { action: 'deleteLineage', nodeId },
      }).catch(() => {});
    }
  }

  async function mintLineageToTon(nodeId, tonConnectUI, captureWebpBlob) {
    const item = lineages.value.find((x) => x.nodeId === nodeId);
    if (!item) throw new Error('Select a saved lineage first.');
    if (usingDevelopmentSession.value || !rawInitData) {
      throw new Error('Open Edenica inside Telegram Mini App with a verified TON wallet to mint on-chain.');
    }
    if (!tonConnectUI?.connected || tonProofStatus.value !== 'ready') {
      throw new Error('Connect and verify your TON wallet first.');
    }
    const contractAddr = String(import.meta.env.VITE_DNA_CONTRACT_ADDRESS || '').trim();
    const network = String(import.meta.env.VITE_TON_NETWORK || 'testnet').toLowerCase();
    if (!contractAddr) throw new Error('TON DNA Store v5 contract address is not configured.');

    mintBusyNodeId.value = nodeId;
    try {
      const saved = await apiRequest('/api/lineages', {
        body: {
          action: 'saveLineage',
          nodeId: item.nodeId,
          name: item.name,
          genotypeHex: item.genotypeHex,
          context: item.context,
          generation: item.generation,
          parentNodeIds: item.parentNodeIds || [],
        },
      });
      const contextId = saved.contextId;

      const webpBlob = await captureWebpBlob(item);
      await apiRequest(
        `/api/previews?nodeId=${encodeURIComponent(item.nodeId)}&contextId=${encodeURIComponent(contextId)}&revision=${Date.now()}`,
        {
          method: 'POST',
          body: webpBlob,
          headers: { 'Content-Type': 'image/webp' },
        },
      );

      const prepared = await apiRequest('/api/lineages', {
        body: { action: 'prepareMint', nodeId: item.nodeId },
      });

      const deployMsg = {
        $$type: 'DeployDna',
        queryId: BigInt(Date.now()),
        nodeId: nodeIdToUint128(item.nodeId),
        dnaData: prepared.genotypeHex,
        parentDnaIds: Dictionary.empty(Dictionary.Keys.BigInt(257), Dictionary.Values.Bool()),
        primaryParentDnaId: null,
        contextOverrideHash: BigInt(`0x${prepared.contextId}`),
        contextData: prepared.contextData,
        thumbnailHash: BigInt(`0x${prepared.thumbnailDigest}`),
      };
      const payloadBase64 = beginCell().store(storeDeployDna(deployMsg)).endCell().toBoc().toString('base64');

      await tonConnectUI.sendTransaction({
        validUntil: prepared.validUntil,
        messages: [
          {
            address: tonMessageAddress(contractAddr, network),
            amount: toNano('0.08').toString(),
            payload: payloadBase64,
          },
        ],
      });

      let attached = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        await new Promise((r) => setTimeout(r, 3000));
        try {
          attached = await apiRequest('/api/lineages', {
            body: { action: 'attachTon', nodeId: item.nodeId, contextId: prepared.contextId },
          });
          if (attached?.attached) break;
        } catch {}
      }

      if (attached?.tonDnaId !== undefined) {
        item.tonDnaId = attached.tonDnaId;
        if (attached.user) profile.value = normalizeUserSnapshot(attached.user);
        persistLocal();
        uiStore.addToast({
          type: 'success',
          title: `Minted TON DNA #${attached.tonDnaId}`,
          message: `${item.name} is permanently inscribed on TON DNA Store v5.`,
        });
      }
    } finally {
      mintBusyNodeId.value = null;
    }
  }

  return {
    authStatus,
    loadingMessage,
    authenticated,
    usingDevelopmentSession,
    profile,
    tonProofStatus,
    tonProofError,

    resources,
    cjmProgress,
    cjmState,
    sanctuaryLevel,
    currentBreedCost,
    forageSeedCost,
    geologicalSprings,
    selectedPlantObservables,
    labObservables,
    canRerollCommissions,
    claimRoyalCommission,
    rerollRoyalCommissions,
    scanSanctuaryObservables,

    ecosystemRef,
    layoutPreview,
    layoutScale,
    previewLayout,
    simRevision,
    simSpeed,
    setSimSpeed,
    togglePause,
    buyStonePack,
    inspectorOpen,
    gardenView, caring, controllingShrine, showCare, showShrine, tendPlant, feedCost, lastCare,
    selectedTileIndex,
    unlockedShrines,
    activeShrineIndex,
    activeShrineContext,
    activeShrineFedGroves,
    activeBuildTool,
    buildPaintMode,
    toggleBuildPaintMode,
    lastBuildEvent,
    pendingPlantNodeId,
    founderCatalog,
    worldStats,
    tilesView,
    selectedTile,
    selectedSpecimenSlot,
    aqueductSummary,

    labFlowerRef,
    labActiveNodeId,
    labMateNodeId,
    labMode,
    labTelemetry,
    breeding,
    breedingCandidates,

    lineages,
    mintBusyNodeId,
    marketItems,
    marketTotal,
    marketLoading,
    marketError,
    marketMineOnly,
    marketStandalone,
    fetchTonMarket,
    importMarketSpecimen,

    initializeSession,
    followChapter,
    beginTonWalletSessionContext,
    setTonWalletProofStatus,
    requestTonProofChallenge,
    verifyTonWalletProof,
    restoreTonWalletSession,
    revokeTonWalletSession,

    canAfford,
    handleTileClick,
    exitGardenSubmode,
    beginBuildingGroveFromPlanting,
    pickBuildBlock,
    selectBuildTool,
    buildBlockOnTile,
    buildSkyBridgeOnTile,
    unlockSelectedParcel,
    expansionPlan,
    autoExpand,
    rotateTileAt,
    rotateSelectedBlock,
    sculptTileElevation,
    sculptSelectedElevation,
    clearTileBlock,
    breakOrLower,
    undoLastBuild,
    canUndoBuild,
    previewBlockPlacement,
    generateNewProceduralWorld,
    setGardenMode,
    hasPendingAutoSeason,
    stepAutoSeasonFrame,
    stepSeason,
    advanceOfflineSeasons,
    persistLocal,
    togglePinTile,
    saveTileToLibrary,
    uprootTileSpecimen,
    sowFounderOnTile,

    openTileInLab,
    forageWildSeed,
    createRandomSeed,
    openLineageInLab,
    growLabSpecimen,
    flushLabUi,
    regrowLabSpecimen,
    generateLabBreedingBatch,
    adoptBredCandidate,
    beginPlantingLineageInGarden,
    plantLineageOnTile,

    selectSpringPreset,
    brewNewMolecularSpring,
    previewCrucibleReaction,
    catalyzeCrucibleReaction,
    driftSpringChemistry,
    setSpringFlowRate,

    exportSeedCode,
    importSeedCode,
    inviteLink,
    shareInviteLink,
    shareSeedCode,
    deleteLineage,
    mintLineageToTon,
  };
});
