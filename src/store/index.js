import { defineStore } from 'pinia';
import { computed, markRaw, ref, shallowRef } from 'vue';
import { v4 as uuidv4 } from 'uuid';
import { retrieveRawInitData } from '@telegram-apps/sdk-vue';
import { beginCell, Dictionary, toNano } from '@ton/core';
import { storeDeployDna } from './DnaStore_DnaStore';
import { tonMessageAddress } from '../contracts/tonAddress.js';
import { nodeIdToUint128 } from '../contracts/lineage.js';
import { normalizeUserSnapshot } from '../contracts/userState.js';
import { normalizeSanctuaryRecord } from '../contracts/sanctuaryState.js';
import { buildFounderLineages } from '../data/babylonSeeds.js';
import {
  BABYLON_AQUEDUCT_PRESETS,
  generateAqueductContext,
  mutateContextChemistry,
  normalizeContext,
  serializeCanonicalContext,
  summarizeContextSpectrum,
} from '../flower/contextChemistry.js';
import { Flower } from '../flower/flower.js';
import { Genotype } from '../flower/genotype.js';
import { screenDiverseMutationBatch } from '../flower/phenotypeSelection.js';
import { HangingGardensEcosystem, TERRACE_PLOTS } from '../flower/terraceEcology.js';
import { useUiStore } from './uiStore.js';

const LOCAL_SANCTUARY_KEY = 'babylon:sanctuary:v1';
const LOCAL_ARCHIVE_KEY = 'babylon:archive:v1';
const WALLET_TOKEN_PREFIX = 'babylon:ton-session:';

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

export const useStore = defineStore('sanctuary', () => {
  const uiStore = useUiStore();

  // --- Session & TON Auth State ---
  const authStatus = ref('loading'); // 'loading' | 'ready'
  const authenticated = ref(false);
  const usingDevelopmentSession = ref(true);
  const profile = ref({
    id: 'local-gardener',
    telegramId: 1,
    name: 'Royal Gardener',
    username: 'babylon',
    photoUrl: null,
    walletAddress: null,
    stateRevision: 1,
    amber: 0,
    mintedLineages: 0,
    updatedAt: Date.now(),
  });

  let rawInitData = '';
  let walletSessionToken = '';
  let walletSessionEpoch = 0;
  const tonProofStatus = ref('idle'); // 'idle' | 'loading' | 'ready' | 'error'
  const tonProofError = ref('');

  // --- Live Hanging Gardens Ecosystem (markRaw prevents Vue proxy overhead on 60 FPS meshes) ---
  const ecosystemRef = shallowRef(markRaw(new HangingGardensEcosystem()));
  const simRevision = ref(0);
  const simSpeed = ref(0); // Default calm/manual mode so plants never auto-twitch without player intent!
  const selectedPlotIndex = ref(0);
  const secondaryParentPlotIndex = ref(null);
  const plantingCandidateSlot = ref(null);
  const founderCatalog = buildFounderLineages();

  // --- Artificial Selection (Royal Breeding Tray) ---
  const breeding = ref({
    stride: 'explore', // 'refine' | 'explore' | 'wild'
    lockShape: false,
    lockColor: false,
    mutateChemistry: false,
  });
  const breedingCandidates = shallowRef([]);

  // --- Royal Lineage Archive & On-Chain TON Registry ---
  const royalArchive = ref([]);
  const chainCatalog = ref([]);
  const chainLoading = ref(false);
  const mintBusyNodeId = ref(null);

  function bumpSim() {
    simRevision.value++;
  }

  // --- API Transport Helper ---
  async function apiRequest(path, { method = 'POST', body = undefined, headers = {} } = {}) {
    if (!rawInitData) throw new Error('Telegram Mini App session is required for cloud/chain sync.');
    const reqHeaders = {
      Authorization: `Bearer ${rawInitData}`,
      ...headers,
    };
    if (walletSessionToken) {
      reqHeaders['x-edenica-wallet-session'] = walletSessionToken;
    }
    let payload = body;
    if (body !== undefined && !(body instanceof Blob) && !(body instanceof Uint8Array)) {
      reqHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const response = await fetch(path, { method, headers: reqHeaders, body: payload });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = data?.message || data?.error?.message || data?.error || `Request failed (${response.status})`;
      throw new Error(String(msg));
    }
    return data;
  }

  // --- TonConnect Wallet Proof Lifecycle (consumed by src/tonconnect/index.ts) ---
  function beginTonWalletSessionContext(_walletKey) {
    walletSessionEpoch += 1;
    return walletSessionEpoch;
  }

  function setTonWalletProofStatus(status, errorMsg = '') {
    tonProofStatus.value = status;
    tonProofError.value = errorMsg;
  }

  async function requestTonProofChallenge() {
    return apiRequest('/api/tonconnect-proof', {
      body: { action: 'challenge' },
    });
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
    } catch {
      // Ignore storage quota warnings
    }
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

  // --- Archive Registration & Persistence ---
  function registerArchiveEntry({
    nodeId = null,
    name,
    genotypeHex,
    context,
    generation = 0,
    parentIds = [],
    tonDnaId = null,
    persistRemote = false,
  }) {
    const id = nodeId && /^[0-9a-f-]{36}$/i.test(nodeId) ? nodeId.toLowerCase() : uuidv4();
    const canonicalCtx = JSON.parse(serializeCanonicalContext(context));
    const existingIdx = royalArchive.value.findIndex((item) => item.nodeId === id);
    const entry = {
      nodeId: id,
      name: String(name || 'Babylon Flora').slice(0, 64),
      genotypeHex,
      context: canonicalCtx,
      generation: Number(generation) || 0,
      parentNodeIds: Array.isArray(parentIds) ? parentIds.filter(Boolean).slice(0, 2) : [],
      tonDnaId: tonDnaId ?? (existingIdx >= 0 ? royalArchive.value[existingIdx].tonDnaId : null),
      createdAt: existingIdx >= 0 ? royalArchive.value[existingIdx].createdAt : Date.now(),
    };

    if (existingIdx >= 0) {
      royalArchive.value.splice(existingIdx, 1, entry);
    } else {
      royalArchive.value.unshift(entry);
      if (royalArchive.value.length > 64) royalArchive.value.length = 64;
    }
    persistLocalState();

    if (persistRemote && !usingDevelopmentSession.value && rawInitData) {
      void apiRequest('/api/lineages', {
        body: {
          action: 'saveLineage',
          nodeId: entry.nodeId,
          name: entry.name,
          genotypeHex: entry.genotypeHex,
          context: entry.context,
          generation: entry.generation,
          parentNodeIds: entry.parentNodeIds,
        },
      }).catch(() => {});
    }

    return { nodeId: id, contextId: null };
  }

  function persistLocalState() {
    try {
      const snap = ecosystemRef.value.toSnapshot();
      localStorage.setItem(LOCAL_SANCTUARY_KEY, JSON.stringify(snap));
      localStorage.setItem(LOCAL_ARCHIVE_KEY, JSON.stringify(royalArchive.value));
    } catch {
      // Ignore quota exceedance
    }
  }

  let remoteSaveTimer = null;
  function scheduleSanctuarySave() {
    persistLocalState();
    if (usingDevelopmentSession.value || !rawInitData) return;
    if (remoteSaveTimer) clearTimeout(remoteSaveTimer);
    remoteSaveTimer = setTimeout(() => {
      const snap = ecosystemRef.value.toSnapshot();
      void apiRequest('/api/lineages', {
        body: { action: 'saveSanctuary', sanctuary: snap },
      })
        .then((res) => {
          if (res?.user) profile.value = normalizeUserSnapshot(res.user);
        })
        .catch(() => {});
    }, 2200);
  }

  // --- Bootstrap Session & Hanging Gardens ---
  async function initializeSession() {
    authStatus.value = 'loading';
    rawInitData = readTelegramInitDataSafe();

    // 1. Restore local archive first
    try {
      const savedArchive = JSON.parse(localStorage.getItem(LOCAL_ARCHIVE_KEY) || '[]');
      if (Array.isArray(savedArchive)) {
        royalArchive.value = savedArchive.filter((x) => typeof x?.genotypeHex === 'string' && x.genotypeHex.startsWith('hg01'));
      }
    } catch {
      royalArchive.value = [];
    }

    let hydrated = false;

    // 2. Authenticate with Telegram + Supabase if inside Telegram Mini App
    if (rawInitData) {
      try {
        const syncRes = await apiRequest('/api/sync');
        if (syncRes?.user) {
          profile.value = normalizeUserSnapshot(syncRes.user);
        }
        authenticated.value = true;
        usingDevelopmentSession.value = false;

        if (syncRes?.sanctuary) {
          hydrated = ecosystemRef.value.hydrateFromSnapshot(normalizeSanctuaryRecord(syncRes.sanctuary));
        }

        const linRes = await apiRequest('/api/lineages', { method: 'GET' }).catch(() => ({ lineages: [] }));
        if (Array.isArray(linRes?.lineages)) {
          for (const node of linRes.lineages) {
            if (node?.genotypeHex?.startsWith('hg01') && node?.contextSource) {
              registerArchiveEntry({
                nodeId: node.id,
                name: node.name,
                genotypeHex: node.genotypeHex,
                context: node.contextSource,
                generation: node.generation,
                parentIds: node.parentNodeIds || [],
                tonDnaId: node.tonDnaId ?? null,
                persistRemote: false,
              });
            }
          }
        }
      } catch {
        // Fallback gracefully to local mode if offline or local dev
        authenticated.value = true;
        usingDevelopmentSession.value = true;
      }
    } else {
      authenticated.value = true;
      usingDevelopmentSession.value = true;
    }

    // 3. Otherwise hydrate from localStorage or seed fresh Hanging Gardens of Babylon!
    if (!hydrated) {
      try {
        const localSnap = JSON.parse(localStorage.getItem(LOCAL_SANCTUARY_KEY) || 'null');
        if (localSnap && localSnap.version === 'hg-sanctuary-1') {
          hydrated = ecosystemRef.value.hydrateFromSnapshot(localSnap);
        }
      } catch {
        hydrated = false;
      }
    }

    if (!hydrated || ecosystemRef.value.getEcosystemStats().occupiedCount === 0) {
      ecosystemRef.value.populateFounderSanctuary({
        initialAge: 16,
        createNodeCallback: ({ name, genotypeHex, context, generation, parentIds }) =>
          registerArchiveEntry({ name, genotypeHex, context, generation, parentIds, persistRemote: false }),
      });
      persistLocalState();
    }

    // Select first occupied plot
    const firstOccupied = ecosystemRef.value.slots.find((s) => s.flower);
    selectedPlotIndex.value = firstOccupied ? firstOccupied.plotIndex : 0;
    authStatus.value = 'ready';
    bumpSim();
  }

  // --- Computed Projections for UI & HUD ---
  const plots = computed(() => TERRACE_PLOTS);

  const terraceSlots = computed(() => {
    void simRevision.value;
    return ecosystemRef.value.slots.map((slot) => {
      const plot = TERRACE_PLOTS[slot.plotIndex];
      const summary = slot.flower ? slot.flower.getTelemetrySummary() : null;
      return {
        plotIndex: slot.plotIndex,
        code: plot.code,
        tierId: plot.tierId,
        tierName: plot.tierName,
        nodeId: slot.nodeId,
        pinned: slot.pinned,
        occupied: Boolean(slot.flower),
        summary,
      };
    });
  });

  const selectedSlot = computed(() => {
    void simRevision.value;
    return ecosystemRef.value.slots[selectedPlotIndex.value] || ecosystemRef.value.slots[0];
  });

  const selectedPlotMeta = computed(() => TERRACE_PLOTS[selectedPlotIndex.value] || TERRACE_PLOTS[0]);

  const selectedTelemetry = computed(() => {
    void simRevision.value;
    const flw = selectedSlot.value?.flower;
    return flw ? flw.getTelemetrySummary() : null;
  });

  const ecosystemStats = computed(() => {
    void simRevision.value;
    return ecosystemRef.value.getEcosystemStats();
  });

  const ecosystemHistory = computed(() => {
    void simRevision.value;
    return [...ecosystemRef.value.history];
  });

  const recentEvents = computed(() => {
    void simRevision.value;
    return [...ecosystemRef.value.recentEvents];
  });

  const aqueductSummary = computed(() => {
    void simRevision.value;
    return summarizeContextSpectrum(ecosystemRef.value.aqueductContext);
  });

  const naturalSelectionEnabled = computed(() => {
    void simRevision.value;
    return ecosystemRef.value.naturalSelectionEnabled;
  });

  // --- Ecosystem & Selection Actions ---
  function stepEcosystemSeason(steps = 1) {
    const eco = ecosystemRef.value;
    for (let i = 0; i < steps; i++) {
      eco.stepSeason({
        onNaturalBirth: ({ flower }) => ({ nodeId: uuidv4(), contextId: null, name: flower.name }),
      });
    }
    profile.value.amber = Math.max(profile.value.amber, Math.floor(eco.amberYield));
    bumpSim();
    if (eco.season % 6 === 0) {
      scheduleSanctuarySave();
    }
  }

  function selectPlot(plotIndex) {
    if (plotIndex < 0 || plotIndex >= TERRACE_PLOTS.length) return;

    // If user is in "click-a-basin-to-plant" mode for a bred candidate, plant it immediately!
    if (plantingCandidateSlot.value !== null) {
      const cand = breedingCandidates.value.find((c) => c.slot === plantingCandidateSlot.value);
      plantingCandidateSlot.value = null;
      if (cand) {
        plantCandidateInPlot(cand, plotIndex);
        selectedPlotIndex.value = plotIndex;
        return;
      }
    }

    selectedPlotIndex.value = plotIndex;
  }

  function toggleNaturalSelection() {
    ecosystemRef.value.naturalSelectionEnabled = !ecosystemRef.value.naturalSelectionEnabled;
    bumpSim();
    scheduleSanctuarySave();
  }

  function togglePinSelectedPlot(plotIndex = selectedPlotIndex.value) {
    const pinned = ecosystemRef.value.togglePin(plotIndex);
    bumpSim();
    scheduleSanctuarySave();
    uiStore.addToast({
      type: 'success',
      title: pinned ? 'Royal Keeper Crowned' : 'Keeper Protection Lifted',
      message: pinned
        ? 'Protected from natural turnover and favored in cross-pollination.'
        : 'Specimen returned to natural terrace competition.',
    });
  }

  function pruneSelectedPlot(plotIndex = selectedPlotIndex.value) {
    if (ecosystemRef.value.prunePlot(plotIndex)) {
      if (secondaryParentPlotIndex.value === plotIndex) secondaryParentPlotIndex.value = null;
      bumpSim();
      scheduleSanctuarySave();
      uiStore.addToast({
        type: 'info',
        title: 'Basin Composted',
        message: `${TERRACE_PLOTS[plotIndex].code} enriched for new seedlings.`,
      });
    }
  }

  function growSelectedSpecimenBurst(steps = 6) {
    const slot = ecosystemRef.value.slots[selectedPlotIndex.value];
    if (!slot?.flower) return;
    const plot = TERRACE_PLOTS[selectedPlotIndex.value];
    slot.flower.grow(steps, {
      terraceLight: plot.baseLight,
      terraceMoisture: plot.baseMoisture,
      physicsStepsPerGrow: 3,
    });
    bumpSim();
    scheduleSanctuarySave();
  }

  function sowFounderInPlot(seedKey, targetPlotIndex = selectedPlotIndex.value) {
    const founder = founderCatalog.find((f) => f.seedKey === seedKey) || founderCatalog[0];
    if (!founder) return;
    const plot = TERRACE_PLOTS[targetPlotIndex];
    const flower = new Flower({
      name: founder.name,
      genotype: founder.genotypeHex,
      context: ecosystemRef.value.aqueductContext,
      generation: 0,
      ledgeRadius: plot.ledgeRadius,
    });
    flower.grow(16, {
      terraceLight: plot.baseLight,
      terraceMoisture: plot.baseMoisture,
      physicsStepsPerGrow: 10,
    });
    const reg = registerArchiveEntry({
      name: founder.name,
      genotypeHex: founder.genotypeHex,
      context: ecosystemRef.value.aqueductContext,
      generation: 0,
      persistRemote: true,
    });
    ecosystemRef.value.placeSpecimen(targetPlotIndex, markRaw(flower), {
      nodeId: reg.nodeId,
      pinned: false,
    });
    selectedPlotIndex.value = targetPlotIndex;
    bumpSim();
    scheduleSanctuarySave();
    uiStore.addToast({
      type: 'success',
      title: `${founder.name} Planted`,
      message: `Established in ${plot.tierName} (${plot.code}).`,
    });
  }

  function resetHangingGardens() {
    const fresh = new HangingGardensEcosystem({
      aqueductContext: ecosystemRef.value.aqueductContext,
      seed: Date.now(),
    });
    fresh.populateFounderSanctuary({
      initialAge: 16,
      createNodeCallback: ({ name, genotypeHex, context, generation, parentIds }) =>
        registerArchiveEntry({ name, genotypeHex, context, generation, parentIds, persistRemote: false }),
    });
    ecosystemRef.value = markRaw(fresh);
    selectedPlotIndex.value = 0;
    secondaryParentPlotIndex.value = null;
    breedingCandidates.value = [];
    bumpSim();
    scheduleSanctuarySave();
    uiStore.addToast({
      type: 'success',
      title: 'Sanctuary Reseeded',
      message: 'Six fresh Babylonian founder lineages planted across the terraces.',
    });
  }

  // --- Artificial Selection: Royal Breeding ---
  function setSecondaryParent(plotIndex) {
    if (plotIndex === null || secondaryParentPlotIndex.value === plotIndex) {
      secondaryParentPlotIndex.value = null;
      return;
    }
    if (!ecosystemRef.value.slots[plotIndex]?.flower) return;
    secondaryParentPlotIndex.value = plotIndex;
    uiStore.addToast({
      type: 'info',
      title: 'Pollen Co-Parent Selected',
      message: `Crossing with ${ecosystemRef.value.slots[plotIndex].flower.name} (${TERRACE_PLOTS[plotIndex].code}).`,
    });
  }

  function generateBreedingBatch() {
    let primarySlot = ecosystemRef.value.slots[selectedPlotIndex.value];
    if (!primarySlot?.flower) {
      primarySlot = ecosystemRef.value.slots.find((s) => s.flower);
      if (primarySlot) selectedPlotIndex.value = primarySlot.plotIndex;
    }
    if (!primarySlot?.flower) {
      uiStore.addToast({ type: 'error', title: 'No Parent Specimen', message: 'Plant or select a living flower first.' });
      return;
    }

    const mateSlot = secondaryParentPlotIndex.value !== null && secondaryParentPlotIndex.value !== primarySlot.plotIndex
      ? ecosystemRef.value.slots[secondaryParentPlotIndex.value]
      : null;

    const plot = TERRACE_PLOTS[primarySlot.plotIndex];
    const parentIds = [primarySlot.nodeId, mateSlot?.nodeId].filter(Boolean);
    const parentGen = Math.max(primarySlot.flower.generation, mateSlot?.flower?.generation || 0);

    const batch = screenDiverseMutationBatch({
      primaryParentGenotype: primarySlot.flower.genotype,
      secondaryParentGenotype: mateSlot?.flower?.genotype || null,
      context: ecosystemRef.value.aqueductContext,
      parentGeneration: parentGen,
      parentNodeIds: parentIds,
      stride: breeding.value.stride,
      lockShape: breeding.value.lockShape,
      lockColor: breeding.value.lockColor,
      mutateChemistry: breeding.value.mutateChemistry,
      terraceLight: plot.baseLight,
      terraceMoisture: plot.baseMoisture,
      seed: Date.now(),
    });

    breedingCandidates.value = batch.map((c) => ({
      ...c,
      flower: markRaw(c.flower),
      parentIds,
      generation: parentGen + 1,
    }));
    plantingCandidateSlot.value = null;
  }

  function plantCandidateInPlot(candidate, targetPlotIndex = null) {
    // Default target: selected plot if empty, else nearest empty plot, else replace selected plot
    let destIdx = targetPlotIndex;
    if (destIdx === null || destIdx === undefined) {
      if (!ecosystemRef.value.slots[selectedPlotIndex.value]?.flower) {
        destIdx = selectedPlotIndex.value;
      } else {
        const empty = ecosystemRef.value.slots.find((s) => !s.flower);
        destIdx = empty ? empty.plotIndex : selectedPlotIndex.value;
      }
    }

    const plot = TERRACE_PLOTS[destIdx];
    const clonedFlower = Flower.fromSnapshot(candidate.flower.toSnapshot({ includeCoordinates: true }), {
      ledgeRadius: plot.ledgeRadius,
    });

    if (breeding.value.mutateChemistry && candidate.context) {
      ecosystemRef.value.setAqueductContext(candidate.context);
    }

    const reg = registerArchiveEntry({
      name: clonedFlower.name,
      genotypeHex: candidate.genotypeHex,
      context: ecosystemRef.value.aqueductContext,
      generation: candidate.generation || clonedFlower.generation,
      parentIds: candidate.parentIds || [],
      persistRemote: true,
    });

    ecosystemRef.value.placeSpecimen(destIdx, markRaw(clonedFlower), {
      nodeId: reg.nodeId,
      pinned: true, // Human-selected royal offspring start protected!
    });
    selectedPlotIndex.value = destIdx;
    bumpSim();
    scheduleSanctuarySave();

    uiStore.addToast({
      type: 'success',
      title: `Planted in ${plot.code}`,
      message: `${clonedFlower.name} (G${clonedFlower.generation}) crowned as Royal Keeper.`,
    });
  }

  // --- Aqueduct Chemistry Controls ---
  function selectAqueductPreset(presetKey) {
    const preset = BABYLON_AQUEDUCT_PRESETS.find((p) => p.key === presetKey);
    if (!preset) return;
    ecosystemRef.value.setAqueductContext(preset);
    bumpSim();
    scheduleSanctuarySave();
    uiStore.addToast({
      type: 'success',
      title: preset.title,
      message: 'Summit aqueduct chemistry updated across all three tiers.',
    });
  }

  function brewProceduralAqueduct(options = {}) {
    const brewed = generateAqueductContext(Date.now(), options);
    ecosystemRef.value.setAqueductContext(brewed);
    bumpSim();
    scheduleSanctuarySave();
    uiStore.addToast({
      type: 'success',
      title: brewed.title,
      message: `Synthesized ${brewed.molecules.length} molecular species into the summit fountain.`,
    });
  }

  function driftAqueductChemistry() {
    const drifted = mutateContextChemistry(ecosystemRef.value.aqueductContext, Date.now(), 0.28);
    ecosystemRef.value.setAqueductContext(drifted);
    bumpSim();
    scheduleSanctuarySave();
    uiStore.addToast({
      type: 'info',
      title: 'Aqueduct Mineral Drift',
      message: 'Infusion concentrations and trace chromophores shifted.',
    });
  }

  function setAqueductInfusionRate(rate) {
    const next = normalizeContext({
      ...ecosystemRef.value.aqueductContext,
      infusionRate: rate,
    });
    ecosystemRef.value.setAqueductContext(next);
    bumpSim();
    scheduleSanctuarySave();
  }

  // --- Archive, Seed Codes & TON DNA Store v5 Minting ---
  function saveSelectedToArchive() {
    const slot = ecosystemRef.value.slots[selectedPlotIndex.value];
    if (!slot?.flower) return null;
    const reg = registerArchiveEntry({
      nodeId: slot.nodeId,
      name: slot.flower.name,
      genotypeHex: slot.flower.genotype.toHexString(),
      context: ecosystemRef.value.aqueductContext,
      generation: slot.flower.generation,
      parentIds: slot.flower.parentIds,
      persistRemote: true,
    });
    slot.nodeId = reg.nodeId;
    uiStore.addToast({
      type: 'success',
      title: 'Lineage Archived',
      message: `${slot.flower.name} preserved in the Royal Archive.`,
    });
    return reg.nodeId;
  }

  function plantArchiveEntry(nodeId, targetPlotIndex = selectedPlotIndex.value) {
    const item = royalArchive.value.find((x) => x.nodeId === nodeId);
    if (!item) return;
    const plot = TERRACE_PLOTS[targetPlotIndex];
    const flower = new Flower({
      name: item.name,
      genotype: item.genotypeHex,
      context: item.context || ecosystemRef.value.aqueductContext,
      generation: item.generation,
      parentIds: item.parentNodeIds,
      ledgeRadius: plot.ledgeRadius,
    });
    flower.grow(16, {
      terraceLight: plot.baseLight,
      terraceMoisture: plot.baseMoisture,
      physicsStepsPerGrow: 3,
    });
    ecosystemRef.value.placeSpecimen(targetPlotIndex, markRaw(flower), {
      nodeId: item.nodeId,
      pinned: true,
    });
    bumpSim();
    scheduleSanctuarySave();
    uiStore.addToast({
      type: 'success',
      title: 'Archive Specimen Planted',
      message: `${item.name} grown in ${plot.code}.`,
    });
  }

  function deleteArchiveEntry(nodeId) {
    royalArchive.value = royalArchive.value.filter((x) => x.nodeId !== nodeId);
    persistLocalState();
    if (!usingDevelopmentSession.value && rawInitData) {
      void apiRequest('/api/lineages', {
        body: { action: 'deleteLineage', nodeId },
      }).catch(() => {});
    }
  }

  function exportSeedCode(source = null) {
    let payload = null;
    if (source && source.genotypeHex) {
      payload = {
        v: 1,
        n: source.name,
        g: source.genotypeHex,
        gen: source.generation || 0,
        c: JSON.parse(serializeCanonicalContext(source.context || ecosystemRef.value.aqueductContext)),
      };
    } else {
      const slot = ecosystemRef.value.slots[selectedPlotIndex.value];
      if (!slot?.flower) return '';
      payload = {
        v: 1,
        n: slot.flower.name,
        g: slot.flower.genotype.toHexString(),
        gen: slot.flower.generation,
        c: JSON.parse(serializeCanonicalContext(ecosystemRef.value.aqueductContext)),
      };
    }
    return `BABYLON1:${encodeBase64Url(JSON.stringify(payload))}`;
  }

  function importSeedCode(rawCode, plantInSelected = true) {
    const trimmed = String(rawCode || '').trim();
    if (!trimmed.startsWith('BABYLON1:')) {
      throw new Error('Seed code must start with BABYLON1:');
    }
    const decoded = JSON.parse(decodeBase64Url(trimmed.slice(9)));
    const genotype = Genotype.fromHexString(decoded.g);
    const context = normalizeContext(decoded.c);
    const name = String(decoded.n || 'Imported Babylon Flora').slice(0, 64);
    const generation = Number(decoded.gen) || 0;

    const reg = registerArchiveEntry({
      name,
      genotypeHex: genotype.toHexString(),
      context,
      generation,
      persistRemote: true,
    });

    if (plantInSelected) {
      plantArchiveEntry(reg.nodeId, selectedPlotIndex.value);
    }
    return reg.nodeId;
  }

  async function mintLineageToTon(nodeId, tonConnectUI, captureWebpBlob) {
    const item = royalArchive.value.find((x) => x.nodeId === nodeId);
    if (!item) throw new Error('Archive the specimen before minting to TON.');
    if (usingDevelopmentSession.value || !rawInitData) {
      throw new Error('Open inside Telegram Mini App with a verified TON wallet to mint on-chain.');
    }
    if (!tonConnectUI?.connected || tonProofStatus.value !== 'ready') {
      throw new Error('Connect and verify your TON wallet first.');
    }
    const contractAddr = String(import.meta.env.VITE_DNA_CONTRACT_ADDRESS || '').trim();
    const network = String(import.meta.env.VITE_TON_NETWORK || 'testnet').toLowerCase();
    if (!contractAddr) throw new Error('TON DNA Store v5 contract address is not configured.');

    mintBusyNodeId.value = nodeId;
    try {
      // 1. Ensure lineage & context are persisted on server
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

      // 2. Upload 256x256 WebP preview blob
      const webpBlob = await captureWebpBlob();
      await apiRequest(
        `/api/previews?nodeId=${encodeURIComponent(item.nodeId)}&contextId=${encodeURIComponent(contextId)}&revision=${Date.now()}`,
        {
          method: 'POST',
          body: webpBlob,
          headers: { 'Content-Type': 'image/webp' },
        },
      );

      // 3. Prepare mint transaction parameters & public digest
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

      // 4. Send TonConnect transaction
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

      // 5. Poll attachment confirmation
      let attached = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        await new Promise((r) => setTimeout(r, 3000));
        try {
          attached = await apiRequest('/api/lineages', {
            body: { action: 'attachTon', nodeId: item.nodeId, contextId: prepared.contextId },
          });
          if (attached?.attached) break;
        } catch {
          // Wait for TON block finality
        }
      }

      if (attached?.tonDnaId !== undefined) {
        item.tonDnaId = attached.tonDnaId;
        if (attached.user) profile.value = normalizeUserSnapshot(attached.user);
        persistLocalState();
        uiStore.addToast({
          type: 'success',
          title: `Minted TON DNA #${attached.tonDnaId}`,
          message: `${item.name} is permanently inscribed on TON DNA Store v5.`,
        });
      } else {
        uiStore.addToast({
          type: 'info',
          title: 'Transaction Broadcast',
          message: 'TON confirmation is finalizing; refresh Archive shortly.',
        });
      }
    } finally {
      mintBusyNodeId.value = null;
    }
  }

  async function refreshChainCatalog(mineOnly = false) {
    if (usingDevelopmentSession.value || !rawInitData) return;
    chainLoading.value = true;
    try {
      const res = await apiRequest(`/api/market?limit=24${mineOnly ? '&mine=1' : ''}`, { method: 'GET' });
      chainCatalog.value = Array.isArray(res?.items) ? res.items : [];
    } catch (err) {
      uiStore.addToast({
        type: 'error',
        title: 'TON Registry Unavailable',
        message: err instanceof Error ? err.message : 'Failed to read TON catalog.',
      });
    } finally {
      chainLoading.value = false;
    }
  }

  return {
    authStatus,
    authenticated,
    usingDevelopmentSession,
    profile,
    tonProofStatus,
    tonProofError,

    ecosystemRef,
    simRevision,
    simSpeed,
    selectedPlotIndex,
    secondaryParentPlotIndex,
    plantingCandidateSlot,
    founderCatalog,
    plots,
    terraceSlots,
    selectedSlot,
    selectedPlotMeta,
    selectedTelemetry,
    ecosystemStats,
    ecosystemHistory,
    recentEvents,
    aqueductSummary,
    naturalSelectionEnabled,

    breeding,
    breedingCandidates,
    royalArchive,
    chainCatalog,
    chainLoading,
    mintBusyNodeId,

    initializeSession,
    beginTonWalletSessionContext,
    setTonWalletProofStatus,
    requestTonProofChallenge,
    verifyTonWalletProof,
    restoreTonWalletSession,
    revokeTonWalletSession,

    stepEcosystemSeason,
    selectPlot,
    toggleNaturalSelection,
    togglePinSelectedPlot,
    pruneSelectedPlot,
    growSelectedSpecimenBurst,
    sowFounderInPlot,
    resetHangingGardens,
    bumpSim,

    setSecondaryParent,
    generateBreedingBatch,
    plantCandidateInPlot,

    selectAqueductPreset,
    brewProceduralAqueduct,
    driftAqueductChemistry,
    setAqueductInfusionRate,

    saveSelectedToArchive,
    plantArchiveEntry,
    deleteArchiveEntry,
    exportSeedCode,
    importSeedCode,
    mintLineageToTon,
    refreshChainCatalog,
  };
});
