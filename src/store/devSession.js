import {
  DAILY_QUESTS,
  POLLEN_LEAGUES,
  claimedTaskIds,
  leagueForPollen,
  normalizeDailyQuestState,
  projectDailyQuests,
  projectTaskState,
} from '../contracts/progression.js';
import {
  ONBOARDING_TIP_IDS,
  normalizeOnboardingRecord,
} from '../contracts/onboarding.js';
import { sha256_sync } from '@ton/crypto';
import { ECONOMY, growthRefillCost, nextUtcDay, resourceLimits, utcDayKey } from '../contracts/economy.js';
import {
  CHAIN_LINK_SOURCE,
  CONTEXT_LINK_KIND,
  CONTEXT_OBJECT_ORIGIN,
  LINEAGE_OBJECT_ORIGIN,
  compositionChainLink,
  compositionId,
  compositionPreview,
  createContextObject,
  createLineageObject,
  immutableGenotypeEqual,
  lineageNodeForUser,
  normalizeChainLinks,
  normalizeContextLinks,
  ownsContextObject,
  ownsLineageObject,
  selectedContextLink,
} from '../contracts/lineage.js';
import { canonicalTonAddress } from '../contracts/tonAddress.js';
import { isCompleteUserSnapshot } from '../contracts/userState.js';
import { flowerPreviewStoragePath, MINTED_FLOWER_PREVIEW_BUCKET } from '../contracts/preview.js';
import { rawCidV1FromSha256Hex } from '../contracts/ipfs.js';
import { readMigratedStorage, writeMigratedStorage } from './storageMigration.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const canonicalize = (value) => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
};
const sha256Hex = (value) => sha256_sync(value).toString('hex');
const validPublishedPreview = (preview) => {
  const contentHash = String(preview?.contentHash || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(contentHash)) return false;
  if (preview?.visibility === 'public') {
    return preview.bucket === MINTED_FLOWER_PREVIEW_BUCKET
      && preview.storagePath === flowerPreviewStoragePath(contentHash);
  }
  return preview?.visibility === 'ipfs'
    && preview.ipfsCid === rawCidV1FromSha256Hex(contentHash);
};
const DEVELOPMENT_SESSION_VERSION = 2;
const DEVELOPMENT_SESSION_KEY = 'edenica:development-session:v2';
const BANKED_POLLEN_CAP = 250;

export function createDevelopmentSession(now = Date.now(), options = {}) {
  let developmentClaimedTaskIds = [];
  let developmentTaskProgress = {
    maxAge: 0,
    maxCells: 0,
    mintedLineages: 0,
    acceptedGenerations: 0,
    gardenPlacements: 0,
  };
  const defaultSnapshot = {
    id: 'dev-gardener',
    name: 'Development Garden',
    username: 'dev_gardener',
    photoUrl: null,
    stateRevision: 0,
    license: { active: true, source: 'development', grantedAt: now },
    coins: 2_500,
    pollen: 250,
    growth: { limit: ECONOMY.licenseGrowthCells, used: 0, reserved: 0, remaining: ECONOMY.licenseGrowthCells, resetsAt: now + ECONOMY.growthWindowMs, refillCost: 0 },
    seeds: { limit: ECONOMY.licenseSeeds, used: 0, remaining: ECONOMY.licenseSeeds, resetsAt: nextUtcDay(now) },
    dailyBonus: { claimable: true, coins: ECONOMY.dailyCoins },
    referral: { code: 'DEV-GARDEN', count: 0, qualifiedCount: 0, licenseTarget: ECONOMY.licenseReferralCount, referredBy: null, vip: false },
    acceptedGenerations: 0,
    mintedLineages: 0,
    walletAddress: null,
    unreadNotifications: 0,
    league: { ...POLLEN_LEAGUES[0] },
    task: projectTaskState(developmentClaimedTaskIds, developmentTaskProgress),
    onboarding: normalizeOnboardingRecord({}, developmentTaskProgress, now),
  };
  const snapshot = clone(defaultSnapshot);
  const metadata = { referralLink: null };
  let dailyBonusDay = null;
  let bankedPollen = 0;
  let totalGrowthCells = 0;
  let totalGardenHarvests = 0;
  let dailyQuestState = normalizeDailyQuestState({ acceptedGenerations: 0, totalGrowthCells: 0, totalGardenHarvests: 0 }, now);
  const resetUserState = () => {
    for (const key of Object.keys(snapshot)) delete snapshot[key];
    Object.assign(snapshot, clone(defaultSnapshot));
    metadata.referralLink = null;
    dailyBonusDay = null;
    bankedPollen = 0;
    totalGrowthCells = 0;
    totalGardenHarvests = 0;
    dailyQuestState = normalizeDailyQuestState({ acceptedGenerations: 0, totalGrowthCells: 0, totalGardenHarvests: 0 }, now);
    developmentClaimedTaskIds = [];
    developmentTaskProgress = {
      maxAge: 0,
      maxCells: 0,
      mintedLineages: 0,
      acceptedGenerations: 0,
      gardenPlacements: 0,
    };
  };
  const contexts = new Map();
  const nodes = new Map();
  const lineageObjects = new Map();
  const contextObjects = new Map();
  const chainCompositions = new Map();
  const garden = new Map();
  const reservations = new Map();
  const gameEvents = new Map();
  let sequence = 0;
  let gardenSpotCount = 1;
  let gardenPlacementRevision = 0;
  const storage = options.storage === undefined ? globalThis.localStorage : options.storage;
  const storageKey = options.storageKey || DEVELOPMENT_SESSION_KEY;
  const rollResourceWindows = () => {
    const before = JSON.stringify({ growth: snapshot.growth, seeds: snapshot.seeds, dailyBonus: snapshot.dailyBonus });
    const limits = resourceLimits(Boolean(snapshot.license?.active));
    if (snapshot.growth && Number.isSafeInteger(snapshot.growth.used) && Number.isSafeInteger(snapshot.growth.reserved)) {
      if (now >= Number(snapshot.growth.resetsAt)) {
        snapshot.growth.used = 0;
        snapshot.growth.reserved = 0;
        snapshot.growth.resetsAt = now + ECONOMY.growthWindowMs;
        reservations.clear();
      }
      snapshot.growth.limit = limits.growthCells;
      snapshot.growth.used = Math.min(snapshot.growth.used, limits.growthCells);
      snapshot.growth.reserved = Math.min(snapshot.growth.reserved, Math.max(0, limits.growthCells - snapshot.growth.used));
      snapshot.growth.remaining = limits.growthCells - snapshot.growth.used - snapshot.growth.reserved;
      snapshot.growth.refillCost = growthRefillCost(snapshot.growth.used);
    }
    if (snapshot.seeds && Number.isSafeInteger(snapshot.seeds.used)) {
      if (now >= Number(snapshot.seeds.resetsAt)) {
        snapshot.seeds.used = 0;
        snapshot.seeds.resetsAt = nextUtcDay(now);
      }
      snapshot.seeds.limit = limits.seeds;
      snapshot.seeds.used = Math.min(snapshot.seeds.used, limits.seeds);
      snapshot.seeds.remaining = limits.seeds - snapshot.seeds.used;
    }
    if (snapshot.dailyBonus) {
      snapshot.dailyBonus.coins = ECONOMY.dailyCoins;
      snapshot.dailyBonus.claimable = dailyBonusDay !== utcDayKey(now);
    }
    dailyQuestState = normalizeDailyQuestState({
      acceptedGenerations: snapshot.acceptedGenerations,
      totalGrowthCells,
      totalGardenHarvests,
      dailyQuestState,
    }, now);
    if (JSON.stringify({ growth: snapshot.growth, seeds: snapshot.seeds, dailyBonus: snapshot.dailyBonus }) !== before) {
      snapshot.stateRevision = Math.max(0, Number(snapshot.stateRevision) || 0) + 1;
    }
  };

  try {
    const saved = JSON.parse((options.storageKey ? storage?.getItem(storageKey) : readMigratedStorage(storage, storageKey)) || 'null');
    if (saved?.version === DEVELOPMENT_SESSION_VERSION) {
      Object.assign(snapshot, saved.snapshot || {});
      metadata.referralLink = typeof saved.metadata?.referralLink === 'string'
        ? saved.metadata.referralLink
        : (typeof snapshot.referral?.link === 'string' ? snapshot.referral.link : null);
      delete snapshot.acquiredNodeIds;
      if (snapshot.referral) delete snapshot.referral.link;
      const currentLicense = snapshot.license || {};
      const legacyLicense = snapshot.premium || {};
      snapshot.license = currentLicense.active ? currentLicense : legacyLicense.active ? legacyLicense : currentLicense;
      snapshot.pollen = Math.min(Number.MAX_SAFE_INTEGER,
        Math.max(0, Math.floor(Number(snapshot.pollen) || 0)) + Math.max(0, Math.floor(Number(snapshot.points) || 0)));
      snapshot.referral = {
        ...snapshot.referral,
        licenseTarget: snapshot.referral?.licenseTarget ?? snapshot.referral?.premiumTarget ?? ECONOMY.licenseReferralCount,
      };
      delete snapshot.premium;
      delete snapshot.points;
      delete snapshot.pointCoinRemainder;
      delete snapshot.referral.premiumTarget;
      for (const [key, value] of saved.contexts || []) contexts.set(key, value);
      for (const [key, value] of saved.nodes || []) nodes.set(key, value);
      for (const [key, value] of saved.lineageObjects || []) lineageObjects.set(key, value);
      for (const [key, value] of saved.contextObjects || []) contextObjects.set(key, value);
      for (const [key, value] of saved.chainCompositions || []) chainCompositions.set(key, value);
      for (const [key, value] of saved.garden || []) garden.set(key, value);
      for (const [key, value] of saved.reservations || []) reservations.set(key, value);
      for (const [key, value] of saved.gameEvents || []) gameEvents.set(key, value);
      dailyBonusDay = typeof saved.dailyBonusDay === 'string'
        ? saved.dailyBonusDay
        : (snapshot.dailyBonus?.claimable === false ? utcDayKey(now) : null);
      bankedPollen = Math.min(BANKED_POLLEN_CAP, Math.max(0, Math.floor(Number(saved.bankedPollen) || 0)));
      totalGrowthCells = Math.max(0, Math.floor(Number(saved.totalGrowthCells ?? snapshot.growth?.used) || 0));
      totalGardenHarvests = Math.max(0, Math.floor(Number(saved.totalGardenHarvests) || 0));
      dailyQuestState = normalizeDailyQuestState({
        acceptedGenerations: snapshot.acceptedGenerations,
        totalGrowthCells,
        totalGardenHarvests,
        dailyQuestState: saved.dailyQuestState,
      }, now);
      sequence = Math.max(0, Number(saved.sequence) || 0);
      gardenSpotCount = Math.max(1, Number(saved.gardenSpotCount) || 1);
      gardenPlacementRevision = Math.max(0, Math.floor(Number(saved.gardenPlacementRevision) || 0));
      developmentClaimedTaskIds = claimedTaskIds(
        saved.developmentClaimedTaskIds
          || snapshot.task?.claimedTaskIds
          || saved.developmentTaskIndex
          || snapshot.task?.index,
      );
      developmentTaskProgress = {
        ...developmentTaskProgress,
        ...(saved.developmentTaskProgress || {}),
        mintedLineages: Math.max(
          0,
          Number(saved.developmentTaskProgress?.mintedLineages) || 0,
          Number(snapshot.mintedLineages) || 0,
        ),
        acceptedGenerations: Math.max(
          0,
          Number(saved.developmentTaskProgress?.acceptedGenerations) || 0,
          Number(snapshot.acceptedGenerations) || 0,
        ),
      };
      if (!saved.developmentTaskProgress && snapshot.task?.current?.metric) {
        developmentTaskProgress[snapshot.task.current.metric] = Math.max(0, Number(snapshot.task.current.progress) || 0);
      }
      snapshot.task = projectTaskState(developmentClaimedTaskIds, developmentTaskProgress);
      snapshot.onboarding = normalizeOnboardingRecord(
        snapshot.onboarding,
        developmentTaskProgress,
        now,
      );
      rollResourceWindows();
      if (!isCompleteUserSnapshot(snapshot)) resetUserState();
    }
  } catch {
    resetUserState();
  }

  const persist = () => {
    try {
      const serialized = JSON.stringify({
        version: DEVELOPMENT_SESSION_VERSION,
        snapshot,
        metadata,
        dailyBonusDay,
        bankedPollen,
        totalGrowthCells,
        totalGardenHarvests,
        dailyQuestState,
        contexts: [...contexts],
        nodes: [...nodes],
        lineageObjects: [...lineageObjects],
        contextObjects: [...contextObjects],
        chainCompositions: [...chainCompositions],
        garden: [...garden].map(([key, item]) => {
          const { specimen: _specimen, targetSpecimen: _targetSpecimen, gardenSpecimen: _gardenSpecimen, ...metadata } = item;
          return [key, metadata];
        }),
        reservations: [...reservations],
        gameEvents: [...gameEvents],
        sequence,
        gardenSpotCount,
        gardenPlacementRevision,
        developmentClaimedTaskIds,
        developmentTaskProgress,
      });
      if (options.storageKey) storage?.setItem(storageKey, serialized);
      else writeMigratedStorage(storage, storageKey, serialized);
    } catch {
      // The development fallback remains usable when browser storage is unavailable.
    }
  };

  const id = (prefix) => `${prefix}-dev-${++sequence}`;
  const acquiredNodeIds = () => [...lineageObjects.values()]
    .filter((object) => object?.origin === LINEAGE_OBJECT_ORIGIN.ACQUIRED_COPY)
    .map((object) => String(object.nodeId));
  const projectedDailyQuests = () => projectDailyQuests({
    acceptedGenerations: snapshot.acceptedGenerations,
    totalGrowthCells,
    totalGardenHarvests,
    dailyQuestState,
  }, now);
  const auxState = () => ({
    bankedPollen,
    dailyQuests: projectedDailyQuests(),
  });
  const userSnapshot = () => ({
    ...clone(snapshot),
    acquiredNodeIds: acquiredNodeIds(),
    referral: { ...clone(snapshot.referral), link: metadata.referralLink },
  });
  const recalculateGrowth = () => {
    snapshot.growth.remaining = Math.max(0, snapshot.growth.limit - snapshot.growth.used - snapshot.growth.reserved);
    snapshot.growth.refillCost = growthRefillCost(snapshot.growth.used);
  };
  const refreshOnboarding = () => {
    snapshot.onboarding = normalizeOnboardingRecord(
      snapshot.onboarding,
      {
        ...developmentTaskProgress,
        acceptedGenerations: snapshot.acceptedGenerations,
      },
      now,
    );
  };
  const refreshTask = () => {
    snapshot.task = projectTaskState(developmentClaimedTaskIds, developmentTaskProgress);
    refreshOnboarding();
  };
  const updateTask = ({ age = 0, cellCount = 0 } = {}) => {
    developmentTaskProgress.maxAge = Math.max(developmentTaskProgress.maxAge, Number(age) || 0);
    developmentTaskProgress.maxCells = Math.max(developmentTaskProgress.maxCells, Number(cellCount) || 0);
    refreshTask();
  };
  const childCount = (nodeId) => [...lineageObjects.keys()]
    .map((id) => nodes.get(id))
    .filter((node) => node?.parentNodeIds?.includes(nodeId)).length;
  const nodeForUser = (node) => {
    const lineageObject = lineageObjects.get(node?.id) || null;
    const contextObject = lineageObject
      ? contextObjects.get(String(lineageObject.selectedContextId)) || null
      : null;
    return lineageNodeForUser(
      { ...node, childCount: childCount(node?.id) },
      snapshot.id,
      lineageObject,
      contextObject,
    );
  };
  const ownedNode = (nodeId) => {
    const node = nodes.get(String(nodeId));
    const object = lineageObjects.get(String(nodeId));
    if (!node || !ownsLineageObject(object, snapshot.id, nodeId)) throw new Error('Development lineage genotype is outside this workspace.');
    return { node, object };
  };
  const ownedContext = (contextId) => {
    const context = contexts.get(String(contextId));
    const object = contextObjects.get(String(contextId));
    if (!context || !ownsContextObject(object, snapshot.id, contextId)) throw new Error('Development chemical context is outside this workspace.');
    return { context, object };
  };
  const exactGardenItem = (payload) => {
    const nodeId = String(payload?.nodeId || '');
    const contextId = String(payload?.contextId || '');
    const item = garden.get(nodeId);
    if (!item) throw new Error('Development garden flower was not found.');
    if (!contextId || item.contextId !== contextId) throw new Error('Development Garden composition changed.');
    const { object } = ownedNode(nodeId);
    ownedContext(contextId);
    if (!normalizeContextLinks(object.contextLinks).some((link) => link.contextId === contextId)) {
      throw new Error('Development Garden context is no longer linked.');
    }
    return item;
  };

  const gameAction = (action, payload = {}, requestId = '') => {
    const eventKey = action === 'recordMint' && payload.nodeId
      ? `mint-${payload.nodeId}-${payload.contextId || ''}`
      : action === 'claimTask' && payload.taskId
        ? `task-${payload.taskId}`
        : action === 'claimDailyQuest' && payload.questId
          ? `daily-quest-${utcDayKey(now)}-${payload.questId}`
          : action === 'claimDaily'
            ? `daily-${utcDayKey(now)}`
            : (requestId ? String(requestId) : null);
    if (eventKey && gameEvents.has(eventKey)) return clone(gameEvents.get(eventKey));
    const complete = (result) => {
      snapshot.stateRevision = Math.max(0, Number(snapshot.stateRevision) || 0) + 1;
      if (eventKey) gameEvents.set(eventKey, clone(result));
      return result;
    };
    if (action === 'claimDaily') {
      if (!snapshot.dailyBonus.claimable) throw new Error('Daily bonus already claimed.');
      snapshot.dailyBonus.claimable = false;
      dailyBonusDay = utcDayKey(now);
      snapshot.coins += snapshot.dailyBonus.coins;
      return complete({ coins: snapshot.dailyBonus.coins });
    }
    if (action === 'reserveGrowth') {
      const allowedCells = Math.min(snapshot.growth.remaining, Math.max(1, Math.floor(Number(payload.requestedCells) || 1)));
      if (!allowedCells) throw new Error('Growth energy is empty.');
      const reservationId = id('growth');
      reservations.set(reservationId, allowedCells);
      snapshot.growth.reserved += allowedCells;
      recalculateGrowth();
      return complete({ reservationId, allowedCells });
    }
    if (action === 'commitGrowth') {
      const allowed = reservations.get(payload.reservationId);
      if (allowed === undefined) throw new Error('Growth reservation is unavailable.');
      const actualCells = Math.min(allowed, Math.max(0, Math.floor(Number(payload.actualCells) || 0)));
      reservations.delete(payload.reservationId);
      snapshot.growth.reserved = Math.max(0, snapshot.growth.reserved - allowed);
      snapshot.growth.used += actualCells;
      totalGrowthCells += actualCells;
      recalculateGrowth();
      updateTask(payload);
      return complete({ actualCells });
    }
    if (action === 'refillGrowth') {
      const recoveredReservedCells = snapshot.growth.reserved;
      const consumedCells = Math.min(snapshot.growth.limit, snapshot.growth.used + recoveredReservedCells);
      if (!consumedCells) throw new Error('Growth energy is already full.');
      const cost = growthRefillCost(consumedCells);
      if (snapshot.coins < cost) throw new Error(`Refilling requires ${cost} coins.`);
      snapshot.coins -= cost;
      snapshot.growth.used = 0;
      snapshot.growth.reserved = 0;
      reservations.clear();
      recalculateGrowth();
      return complete({ cost, recoveredReservedCells });
    }
    if (action === 'acceptMutation') {
      if (!snapshot.seeds.remaining) throw new Error('No mutation seeds remain.');
      snapshot.seeds.used += 1;
      snapshot.seeds.remaining -= 1;
      snapshot.acceptedGenerations += 1;
      developmentTaskProgress.acceptedGenerations = snapshot.acceptedGenerations;
      refreshTask();
      return complete({ acceptedGenerations: snapshot.acceptedGenerations });
    }
    if (action === 'updateOnboarding') {
      const current = normalizeOnboardingRecord(snapshot.onboarding, developmentTaskProgress, now);
      if (payload.operation === 'skip') {
        snapshot.onboarding = current.stage === 'complete' ? current : { ...current, status: 'skipped' };
      } else if (payload.operation === 'dismiss') {
        if (!ONBOARDING_TIP_IDS.includes(payload.tipId)) throw new Error('Onboarding tip is invalid.');
        snapshot.onboarding = {
          ...current,
          dismissedTipIds: [...new Set([...current.dismissedTipIds, payload.tipId])],
        };
      } else if (payload.operation === 'replay') {
        snapshot.onboarding = {
          ...current,
          status: current.stage === 'complete' ? 'complete' : 'active',
          dismissedTipIds: [],
        };
      } else {
        throw new Error('Onboarding operation is invalid.');
      }
      return complete({ operation: payload.operation });
    }
    if (action === 'collectGarden') {
      const item = exactGardenItem(payload);
      const pollen = item.tonDnaId == null ? 0 : Math.max(0, Number(item.pendingPollen) || 0);
      const seeds = Math.min(Math.max(0, Number(item.pendingSeeds) || 0), snapshot.seeds.used);
      const discardedPollen = item.tonDnaId == null ? Math.max(0, Number(item.pendingPollen) || 0) : 0;
      if (!pollen && !seeds && !discardedPollen) throw new Error('No Garden resources are ready.');
      snapshot.pollen += pollen;
      snapshot.league = leagueForPollen(snapshot.pollen);
      snapshot.seeds.used -= seeds;
      snapshot.seeds.remaining += seeds;
      item.pendingPollen = 0;
      item.pendingSeeds -= seeds;
      if (item.gardenSpecimen?.biology) {
        item.gardenSpecimen.biology.particles = [];
        item.gardenSpecimen.biology.seeds = [];
      }
      totalGardenHarvests += 1;
      return complete({ nodeId: item.nodeId, pollen, seeds, pendingSeeds: item.pendingSeeds });
    }
    if (action === 'recordMint') {
      const { object } = ownedNode(payload.nodeId);
      const chainLink = compositionChainLink(object, payload.contextId);
      if (chainLink?.tonDnaId !== Number(payload.tonDnaId)) throw new Error('The exact development composition is not confirmed on TON.');
      if (String(chainLink.mintedByUserId || '') !== snapshot.id) throw new Error('Only the development minter records this mint.');
      snapshot.mintedLineages += 1;
      developmentTaskProgress.mintedLineages = snapshot.mintedLineages;
      refreshTask();
      return complete({ mintedLineages: snapshot.mintedLineages });
    }
    if (action === 'claimTask') {
      if (!snapshot.task.current?.claimable) throw new Error('The current task is not complete.');
      if (payload.taskId !== snapshot.task.current.id) throw new Error('The active task changed; refresh before claiming.');
      const rewardCoins = snapshot.task.current.rewardCoins;
      snapshot.coins += rewardCoins;
      developmentClaimedTaskIds = [...new Set([
        ...developmentClaimedTaskIds,
        snapshot.task.current.id,
      ])];
      refreshTask();
      return complete({ rewardCoins });
    }
    if (action === 'claimDailyQuest') {
      const questId = String(payload.questId || '');
      const questDef = DAILY_QUESTS.find((candidate) => candidate.id === questId);
      if (!questDef) throw new Error('Daily quest not found.');
      const projected = projectedDailyQuests().find((candidate) => candidate.id === questId);
      if (!projected) throw new Error('Daily quest not found.');
      if (projected.claimed) throw new Error('Daily quest already claimed today.');
      if (!projected.claimable) throw new Error('Daily quest is not yet complete.');
      snapshot.coins += questDef.rewardCoins;
      dailyQuestState = {
        ...dailyQuestState,
        claimedIds: [...new Set([...(dailyQuestState.claimedIds || []), questId])],
      };
      return complete({
        questId,
        rewardCoins: questDef.rewardCoins,
        rewardPollen: 0,
        dailyQuests: projectedDailyQuests(),
      });
    }
    throw new Error(`Development action ${action} is unavailable.`);
  };

  const relationWithSelection = (object, contextId, kind, parentNodeId = null, replaceInherited = false) => {
    const selected = selectedContextLink(object);
    const links = normalizeContextLinks(object.contextLinks)
      .filter((link) => !(replaceInherited && selected?.kind === CONTEXT_LINK_KIND.INHERITED && link.contextId === selected.contextId));
    return createLineageObject({
      ...object,
      selectedContextId: contextId,
      contextLinks: normalizeContextLinks([
        ...links,
        {
          contextId,
          kind,
          parentNodeId: kind === CONTEXT_LINK_KIND.INHERITED ? parentNodeId : null,
          linkedAt: Date.now(),
        },
      ]),
      updatedAt: Date.now(),
    });
  };

  const relationWithChainLink = (object, nodeId, contextId, tonDnaId, source) => createLineageObject({
    ...object,
    chainLinks: normalizeChainLinks([
      ...(object.chainLinks || []),
      {
        nodeId,
        contextId,
        compositionId: compositionId(nodeId, contextId),
        tonDnaId,
        source,
        mintedByUserId: source === CHAIN_LINK_SOURCE.MINT ? snapshot.id : null,
        linkedAt: Date.now(),
      },
    ]),
    mintPending: null,
    updatedAt: Date.now(),
  });

  const lineageAction = (action, payload = {}) => {
    if (action === 'listUserLineages') {
      const visibleContexts = [...contextObjects.entries()]
        .filter(([contextId, object]) => ownsContextObject(object, snapshot.id, contextId) && contexts.has(contextId))
        .map(([contextId]) => [contextId, clone(contexts.get(contextId))]);
      return {
        nodes: [...lineageObjects.keys()].map((nodeId) => nodes.get(nodeId)).filter(Boolean).map((node) => clone(nodeForUser(node))),
        contexts: Object.fromEntries(visibleContexts),
      };
    }

    if (action === 'saveContext') {
      const source = canonicalize(clone(payload.source || []));
      if (!source.length) throw new Error('A development chemical context requires a non-empty molecular graph.');
      const contextData = JSON.stringify(source);
      const contextId = sha256Hex(contextData);
      const createdAt = Date.now();
      const context = {
        id: contextId,
        hash: contextId,
        name: payload.name || 'Development context',
        source,
        contextData,
        stats: payload.stats && typeof payload.stats === 'object' ? clone(payload.stats) : null,
        createdAt,
      };
      contexts.set(contextId, context);
      contextObjects.set(contextId, {
        ...createContextObject({
          contextId,
          ownerUserId: snapshot.id,
          origin: CONTEXT_OBJECT_ORIGIN.LOCAL_ORIGINAL,
          createdAt,
          updatedAt: createdAt,
        }),
        name: context.name,
      });
      return { contextId, hash: contextId, contextData, context: clone(context) };
    }

    if (action === 'savePreview') {
      const target = ownedNode(String(payload.nodeId || ''));
      const contextId = String(payload.contextId || '');
      if (target.object.selectedContextId !== contextId || compositionChainLink(target.object, contextId) || target.object.mintPending) {
        throw new Error('The development flower composition preview is immutable or no longer selected.');
      }
      ownedContext(contextId);
      const preview = clone(payload.preview || null);
      if (preview?.contextId !== contextId || !validPublishedPreview(preview)) {
        throw new Error('The development flower preview is invalid.');
      }
      lineageObjects.set(target.node.id, createLineageObject({
        ...target.object,
        previewsByContext: { ...(target.object.previewsByContext || {}), [contextId]: preview },
        updatedAt: Date.now(),
      }));
      return { preview: clone(preview) };
    }

    if (action === 'commitMutationCandidate') {
      const requestId = String(payload.requestId || '');
      const batchId = String(payload.batchId || '');
      const candidateId = String(payload.candidateId || '');
      const nodeId = String(payload.nodeId || '');
      const parentNodeId = String(payload.parentNodeId || '');
      const secondaryParentNodeId = payload.secondaryParentNodeId && String(payload.secondaryParentNodeId) !== parentNodeId
        ? String(payload.secondaryParentNodeId)
        : '';
      const genotypeHex = String(payload.genotypeHex || '');
      if (!requestId || !batchId || !candidateId || !nodeId || !parentNodeId || !genotypeHex) {
        throw new Error('The development mutation request is incomplete.');
      }
      const explicitSource = Array.isArray(payload.contextSource) && payload.contextSource.length
        ? canonicalize(clone(payload.contextSource))
        : null;
      const contextData = explicitSource ? JSON.stringify(explicitSource) : null;
      const selectedContextId = explicitSource
        ? sha256Hex(contextData)
        : String(payload.selectedContextId || '');
      const fingerprint = sha256Hex(JSON.stringify({
        batchId,
        candidateId,
        nodeId,
        parentNodeId,
        ...(secondaryParentNodeId ? { secondaryParentNodeId } : {}),
        genotypeHex,
        selectedContextId,
      }));
      const eventKey = `mutation:${requestId}`;
      if (gameEvents.has(eventKey)) {
        const repeated = gameEvents.get(eventKey);
        if (repeated.fingerprint !== fingerprint) {
          throw new Error('This mutation request id belongs to another candidate.');
        }
        return clone(repeated.result);
      }
      if (!snapshot.seeds.remaining) throw new Error('No mutation seeds remain.');
      if (nodes.has(nodeId) || lineageObjects.has(nodeId)) {
        throw new Error('The mutation node identity is already in use.');
      }
      const parent = ownedNode(parentNodeId);
      const secondaryParent = secondaryParentNodeId ? ownedNode(secondaryParentNodeId) : null;
      if (!explicitSource && parent.object.selectedContextId !== selectedContextId) {
        throw new Error('The parent selected another context; regenerate this mutation batch.');
      }
      if (explicitSource) {
        const createdAt = Date.now();
        contexts.set(selectedContextId, {
          id: selectedContextId,
          hash: selectedContextId,
          name: `Generation ${Math.max(0, Number(parent.node.generation) || 0) + 1} context`,
          source: explicitSource,
          contextData,
          stats: null,
          createdAt,
        });
        contextObjects.set(selectedContextId, createContextObject({
          contextId: selectedContextId,
          ownerUserId: snapshot.id,
          origin: CONTEXT_OBJECT_ORIGIN.LOCAL_ORIGINAL,
          createdAt,
          updatedAt: createdAt,
        }));
      } else {
        ownedContext(selectedContextId);
      }
      const createdAt = Date.now();
      const candidate = {
        id: nodeId,
        genotypeHex,
        parentNodeIds: secondaryParent ? [parentNodeId, secondaryParent.node.id] : [parentNodeId],
        primaryParentNodeId: parentNodeId,
        rootNodeId: parent.node.rootNodeId || parentNodeId,
        generation: Math.max(0, Number(parent.node.generation) || 0) + 1,
        source: secondaryParent ? 'crossover' : 'mutation',
        createdAt,
      };
      const object = createLineageObject({
        nodeId,
        ownerUserId: snapshot.id,
        origin: LINEAGE_OBJECT_ORIGIN.LOCAL_ORIGINAL,
        selectedContextId,
        contextLinks: [{
          contextId: selectedContextId,
          kind: explicitSource ? CONTEXT_LINK_KIND.EXPLICIT : CONTEXT_LINK_KIND.INHERITED,
          parentNodeId: explicitSource ? null : parentNodeId,
          linkedAt: createdAt,
        }],
        createdAt,
        updatedAt: createdAt,
      });
      nodes.set(nodeId, candidate);
      lineageObjects.set(nodeId, object);
      lineageObjects.set(parentNodeId, createLineageObject({
        ...parent.object,
        updatedAt: createdAt,
      }));
      snapshot.seeds.used += 1;
      snapshot.seeds.remaining -= 1;
      snapshot.acceptedGenerations += 1;
      developmentTaskProgress.acceptedGenerations = snapshot.acceptedGenerations;
      let rewardCoins = 0;
      if (snapshot.acceptedGenerations % ECONOMY.generationMilestoneEvery === 0) {
        rewardCoins = ECONOMY.generationMilestoneCoins;
        snapshot.coins += rewardCoins;
      }
      snapshot.stateRevision += 1;
      refreshTask();
      const result = {
        node: clone(nodeForUser(candidate)),
        batchId,
        candidateId,
        generation: snapshot.acceptedGenerations,
        rewardCoins,
      };
      gameEvents.set(eventKey, { fingerprint, result: clone(result) });
      return result;
    }

    if (action === 'saveNode') {
      const nodeId = String(payload.nodeId || id('node'));
      const genotypeHex = String(payload.genotypeHex || '');
      if (!genotypeHex) throw new Error('A development genotype is required.');
      const parentNodeIds = Array.isArray(payload.parentNodeIds)
        ? [...new Set(payload.parentNodeIds.map(String))].slice(0, 2)
        : [];
      const primaryParentNodeId = payload.primaryParentNodeId ? String(payload.primaryParentNodeId) : null;
      const selectedContextId = String(payload.selectedContextId || '');
      const contextLinkKind = payload.contextLinkKind === CONTEXT_LINK_KIND.INHERITED
        ? CONTEXT_LINK_KIND.INHERITED
        : CONTEXT_LINK_KIND.EXPLICIT;
      if (parentNodeIds.length && (!primaryParentNodeId || !parentNodeIds.includes(primaryParentNodeId))) {
        throw new Error('Primary parent must be in the parent set.');
      }
      if (!parentNodeIds.length && contextLinkKind !== CONTEXT_LINK_KIND.EXPLICIT) {
        throw new Error('A root genotype requires an explicit chemical context link.');
      }
      ownedContext(selectedContextId);
      const parents = parentNodeIds.map((parentId) => ownedNode(parentId));
      const primary = primaryParentNodeId
        ? parents[parentNodeIds.indexOf(primaryParentNodeId)]
        : null;
      if (contextLinkKind === CONTEXT_LINK_KIND.INHERITED && String(primary?.object.selectedContextId || '') !== selectedContextId) {
        throw new Error('The primary parent selected another context; review the draft.');
      }
      const createdAt = Date.now();
      const candidate = {
        id: nodeId,
        genotypeHex,
        parentNodeIds,
        primaryParentNodeId,
        rootNodeId: primary?.node.rootNodeId || nodeId,
        generation: primary ? Math.max(0, Number(primary.node.generation) || 0) + 1 : 0,
        source: payload.source || (primary ? 'mutation' : 'generated'),
        createdAt,
      };
      const existing = nodes.get(nodeId);
      if (existing) {
        const existingObject = lineageObjects.get(nodeId);
        if (!immutableGenotypeEqual(existing, candidate)) {
          throw new Error('The genotype identity is already bound to different bytes or ancestry.');
        }
        if (!ownsLineageObject(existingObject, snapshot.id, nodeId)) {
          throw new Error('The genotype identity already exists outside this workspace.');
        }
        if (String(existingObject.selectedContextId || '') !== selectedContextId) {
          throw new Error('The persisted genotype selected another context; reload the workspace.');
        }
        return { node: clone(nodeForUser(existing)) };
      }
      const link = {
        contextId: selectedContextId,
        kind: contextLinkKind,
        parentNodeId: contextLinkKind === CONTEXT_LINK_KIND.INHERITED ? primaryParentNodeId : null,
        linkedAt: createdAt,
      };
      const object = createLineageObject({
        nodeId,
        ownerUserId: snapshot.id,
        origin: LINEAGE_OBJECT_ORIGIN.LOCAL_ORIGINAL,
        selectedContextId,
        contextLinks: [link],
        createdAt,
        updatedAt: createdAt,
      });
      nodes.set(nodeId, candidate);
      lineageObjects.set(nodeId, object);
      return { node: clone(nodeForUser(candidate)) };
    }

    if (action === 'setContext') {
      const nodeId = String(payload.nodeId || '');
      const contextId = String(payload.contextId || '');
      ownedContext(contextId);
      const target = ownedNode(nodeId);
      if (target.object.mintPending) throw new Error('Resolve the pending mint before changing its chemical context.');
      const updates = new Map();
      updates.set(nodeId, relationWithSelection(target.object, contextId, CONTEXT_LINK_KIND.EXPLICIT));
      const frontier = [nodeId];
      while (frontier.length) {
        const parentId = frontier.shift();
        for (const [childId, childObject] of lineageObjects) {
          if (updates.has(childId)) continue;
          const childNode = nodes.get(childId);
          if (String(childNode?.primaryParentNodeId || '') !== parentId) continue;
          const selected = selectedContextLink(childObject);
          if (selected?.kind !== CONTEXT_LINK_KIND.INHERITED || selected.parentNodeId !== parentId) continue;
          updates.set(
            childId,
            relationWithSelection(childObject, contextId, CONTEXT_LINK_KIND.INHERITED, parentId, true),
          );
          frontier.push(childId);
        }
      }
      if ([...updates.values()].some((object) => object.mintPending)) {
        throw new Error('Resolve pending descendant mints before changing this chemical context.');
      }
      for (const [updatedId, object] of updates) lineageObjects.set(updatedId, object);
      return {
        contextId,
        nodes: [...updates.keys()].map((updatedId) => clone(nodeForUser(nodes.get(updatedId)))),
      };
    }

    if (action === 'clearContext') {
      const nodeId = String(payload.nodeId || '');
      const target = ownedNode(nodeId);
      if (target.object.mintPending) throw new Error('Resolve the pending mint before changing its chemical context.');
      const selected = selectedContextLink(target.object);
      const parentNodeId = String(target.node.primaryParentNodeId || '');
      if (!parentNodeId || selected?.kind !== CONTEXT_LINK_KIND.EXPLICIT) {
        throw new Error('This genotype has no removable explicit context link.');
      }
      const dependent = [...lineageObjects.entries()].find(([candidateId, object]) => {
        const link = selectedContextLink(object);
        return candidateId !== nodeId
          && link?.kind === CONTEXT_LINK_KIND.INHERITED
          && link.parentNodeId === nodeId
          && link.contextId === selected.contextId;
      });
      if (dependent) throw new Error('A child still inherits through this context link.');
      const parent = ownedNode(parentNodeId);
      const parentContextId = String(parent.object.selectedContextId || '');
      ownedContext(parentContextId);
      const next = createLineageObject({
        ...target.object,
        selectedContextId: parentContextId,
        contextLinks: normalizeContextLinks([
          ...target.object.contextLinks,
          {
            contextId: parentContextId,
            kind: CONTEXT_LINK_KIND.INHERITED,
            parentNodeId,
            linkedAt: Date.now(),
          },
        ]),
        updatedAt: Date.now(),
      });
      lineageObjects.set(nodeId, next);
      return { nodes: [clone(nodeForUser(target.node))] };
    }

    if (action === 'removeContextLink') {
      const nodeId = String(payload.nodeId || '');
      const contextId = String(payload.contextId || '');
      const target = ownedNode(nodeId);
      if (String(target.object.selectedContextId) === contextId) {
        throw new Error('Select another context before removing this link.');
      }
      const dependent = [...lineageObjects.values()].find((object) => normalizeContextLinks(object.contextLinks).some((link) => (
        link.kind === CONTEXT_LINK_KIND.INHERITED
        && link.parentNodeId === nodeId
        && link.contextId === contextId
      )));
      if (dependent) throw new Error('A child still inherits through this context link.');
      const gardenItem = garden.get(nodeId);
      if (gardenItem?.contextId === contextId) {
        throw new Error('Remove or replace the Garden placement before unlinking this context.');
      }
      const next = createLineageObject({
        ...target.object,
        contextLinks: normalizeContextLinks(target.object.contextLinks).filter((link) => link.contextId !== contextId),
        updatedAt: Date.now(),
      });
      lineageObjects.set(nodeId, next);
      return { nodeId, contextId, removed: true };
    }

    if (action === 'deleteContextObject') {
      const contextId = String(payload.contextId || '');
      ownedContext(contextId);
      const linked = [...lineageObjects.values()].some((object) => (
        normalizeContextLinks(object.contextLinks).some((link) => link.contextId === contextId)
        || normalizeChainLinks(object.chainLinks).some((link) => link.contextId === contextId)
      ));
      const placed = [...garden.values()].some((item) => item.contextId === contextId);
      if (linked || placed) throw new Error('Remove every genotype and Garden link before deleting this context.');
      contextObjects.delete(contextId);
      return { contextId, deleted: true };
    }

    if (action === 'prepareMint') {
      const ordered = [];
      const preparedContexts = new Map();
      const visited = new Set();
      const visiting = new Set();
      const visit = (nodeId) => {
        if (visited.has(nodeId)) return;
        if (visiting.has(nodeId)) throw new Error('Development lineage ancestry contains a cycle.');
        if (visited.size >= 128) throw new Error('Development lineage ancestry exceeds the minting limit.');
        visiting.add(nodeId);
        const current = ownedNode(nodeId);
        const chainLink = compositionChainLink(current.object, current.object.selectedContextId);
        if (!chainLink) for (const parentId of current.node.parentNodeIds || []) visit(String(parentId));
        const selectedContextId = String(current.object.selectedContextId || '');
        const currentContext = ownedContext(selectedContextId);
        const preview = compositionPreview(current.object, selectedContextId);
        if (!chainLink && !validPublishedPreview(preview)) {
          throw new Error('Publish the exact development flower preview before minting.');
        }
        ordered.push({ ...clone(nodeForUser(current.node)), preview: clone(preview) });
        preparedContexts.set(selectedContextId, {
          ...clone(currentContext.context),
          contextData: currentContext.context.contextData || JSON.stringify(canonicalize(currentContext.context.source)),
        });
        visiting.delete(nodeId);
        visited.add(nodeId);
      };
      visit(String(payload.nodeId || ''));
      return { nodes: ordered, contexts: Object.fromEntries(preparedContexts) };
    }

    if (action === 'markMintPending' || action === 'clearMintPending') {
      const nodeId = String(payload.nodeId || '');
      const target = ownedNode(nodeId);
      const selectedChain = compositionChainLink(target.object, target.object.selectedContextId);
      if (action === 'markMintPending' && selectedChain) {
        throw new Error('The selected composition already has a chain link.');
      }
      if (action === 'clearMintPending') {
        const pendingWallet = String(target.object.mintPending?.walletAddress || '');
        if (pendingWallet && pendingWallet !== String(payload.walletAddress || '')) {
          return { nodeId, pending: true };
        }
      }
      const selectedPreview = compositionPreview(target.object);
      if (action === 'markMintPending' && (
        String(payload.contextId || '') !== target.object.selectedContextId
        || String(payload.thumbnailHash || '').toLowerCase() !== selectedPreview?.contentHash
      )) {
        throw new Error('The development flower composition changed before the wallet request.');
      }
      const mintPending = action === 'markMintPending'
        ? {
            contextId: target.object.selectedContextId,
            thumbnailHash: selectedPreview.contentHash,
            ...(selectedPreview.ipfsCid ? { ipfsCid: selectedPreview.ipfsCid } : {}),
            walletAddress: String(payload.walletAddress || ''),
            startDnaId: Math.max(0, Number(payload.startDnaId) || 0),
            createdAt: Date.now(),
          }
        : null;
      lineageObjects.set(nodeId, createLineageObject({
        ...target.object,
        mintPending,
        updatedAt: Date.now(),
      }));
      return { nodeId, contextId: target.object.selectedContextId, pending: Boolean(mintPending) };
    }

    if (action === 'attachTon') {
      const nodeId = String(payload.nodeId || '');
      const tonDnaId = Number(payload.tonDnaId);
      if (!Number.isSafeInteger(tonDnaId) || tonDnaId < 0) throw new Error('Development TON DNA id is invalid.');
      const target = ownedNode(nodeId);
      const contextId = String(target.object.selectedContextId || '');
      ownedContext(contextId);
      const existingLink = compositionChainLink(target.object, contextId);
      if (existingLink) {
        if (existingLink.tonDnaId === tonDnaId) {
          return { nodeId, contextId, compositionId: existingLink.compositionId, tonDnaId, repeated: true };
        }
        throw new Error('The selected composition already has a different chain link.');
      }
      const claimed = [...chainCompositions.values()].find((composition) => (
        Number(composition.tonDnaId) === tonDnaId
        && composition.id !== compositionId(nodeId, contextId)
      ));
      if (claimed) throw new Error('This TON DNA is already linked to another app composition.');
      const parentIds = (target.node.parentNodeIds || []).map(String);
      const parentObjects = parentIds.map((parentId) => ownedNode(parentId).object);
      const parentLinks = parentObjects.map((object) => compositionChainLink(object, object.selectedContextId));
      if (parentLinks.some((link) => !link)) {
        throw new Error('Every parent composition must be chain-linked first.');
      }
      const preview = compositionPreview(target.object, contextId);
      if (!validPublishedPreview(preview)) {
        throw new Error('The exact development flower preview is not published.');
      }
      const next = relationWithChainLink(target.object, nodeId, contextId, tonDnaId, CHAIN_LINK_SOURCE.MINT);
      lineageObjects.set(nodeId, next);
      const primaryIndex = target.node.primaryParentNodeId
        ? parentIds.indexOf(String(target.node.primaryParentNodeId))
        : -1;
      const chainId = compositionId(nodeId, contextId);
      chainCompositions.set(chainId, {
        id: chainId,
        genotypeNodeId: nodeId,
        lineageNodeId: nodeId,
        contextId,
        contextLinkKind: selectedContextLink(target.object)?.kind || CONTEXT_LINK_KIND.EXPLICIT,
        parentCompositionIds: parentLinks.map((link) => link.compositionId),
        primaryParentCompositionId: primaryIndex >= 0 ? parentLinks[primaryIndex].compositionId : null,
        tonDnaId,
        ownerAddress: canonicalTonAddress(payload.walletAddress) || String(payload.walletAddress || ''),
        mintedByUserId: snapshot.id,
        thumbnailHash: preview.contentHash,
        ...(preview.ipfsCid ? { ipfsCid: preview.ipfsCid } : {}),
        preview: clone(preview),
        createdAt: Date.now(),
        linkedAt: Date.now(),
        updatedAt: Date.now(),
      });
      snapshot.walletAddress = canonicalTonAddress(payload.walletAddress) || String(payload.walletAddress || '');
      if (bankedPollen > 0) {
        snapshot.pollen += bankedPollen;
        bankedPollen = 0;
        snapshot.league = leagueForPollen(snapshot.pollen);
      }
      const gardenItem = garden.get(nodeId);
      if (gardenItem && gardenItem.contextId === contextId) {
        Object.assign(gardenItem, { tonDnaId, chainLinkedAt: Date.now(), updatedAt: Date.now() });
      }
      return { nodeId, contextId, compositionId: chainId, tonDnaId, bankedPollen };
    }

    if (action === 'recoverTon') {
      const target = ownedNode(String(payload.nodeId || ''));
      const contextId = String(target.object.selectedContextId || '');
      const link = compositionChainLink(target.object, contextId);
      return {
        nodeId: target.node.id,
        contextId,
        tonDnaId: link?.tonDnaId ?? null,
        recovered: Boolean(link),
      };
    }

    if (action === 'acquireTon') {
      const nodeId = String(payload.nodeId || '');
      const tonDnaId = Number(payload.tonDnaId);
      if (!Number.isSafeInteger(tonDnaId) || tonDnaId < 0) throw new Error('Development TON DNA id is invalid.');
      const chain = [...chainCompositions.values()].find((composition) => (
        composition.genotypeNodeId === nodeId && Number(composition.tonDnaId) === tonDnaId
      ));
      if (!chain || !nodes.has(nodeId) || !contexts.has(chain.contextId)) {
        throw new Error('The development chain composition was not found.');
      }
      const walletAddress = canonicalTonAddress(payload.walletAddress);
      if (!walletAddress) throw new Error('TON wallet address is invalid.');
      const existingObject = lineageObjects.get(nodeId);
      const existingLink = existingObject ? compositionChainLink(existingObject, chain.contextId) : null;
      if (!contextObjects.has(chain.contextId)) {
        contextObjects.set(chain.contextId, createContextObject({
          contextId: chain.contextId,
          ownerUserId: snapshot.id,
          origin: CONTEXT_OBJECT_ORIGIN.ACQUIRED_COPY,
          chainOriginContextId: chain.contextId,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        }));
      }
      let next = existingObject
        ? createLineageObject({
            ...existingObject,
            contextLinks: normalizeContextLinks([
              ...(existingObject.contextLinks || []),
              {
                contextId: chain.contextId,
                kind: CONTEXT_LINK_KIND.EXPLICIT,
                parentNodeId: null,
                linkedAt: Date.now(),
              },
            ]),
            mintPending: existingObject.mintPending?.contextId === chain.contextId ? null : existingObject.mintPending,
            updatedAt: Date.now(),
            previewsByContext: { ...(existingObject.previewsByContext || {}), [chain.contextId]: clone(chain.preview) },
          })
        : createLineageObject({
            nodeId,
            ownerUserId: snapshot.id,
            origin: LINEAGE_OBJECT_ORIGIN.ACQUIRED_COPY,
            selectedContextId: chain.contextId,
            contextLinks: [{
              contextId: chain.contextId,
              kind: CONTEXT_LINK_KIND.EXPLICIT,
              parentNodeId: null,
              linkedAt: Date.now(),
            }],
            previewsByContext: chain.preview ? { [chain.contextId]: clone(chain.preview) } : {},
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
      next = relationWithChainLink(next, nodeId, chain.contextId, tonDnaId, CHAIN_LINK_SOURCE.ACQUISITION);
      lineageObjects.set(nodeId, next);
      chainCompositions.set(chain.id, { ...chain, ownerAddress: walletAddress, updatedAt: Date.now() });
      snapshot.walletAddress = walletAddress;
      snapshot.stateRevision += existingLink ? 0 : 1;
      return {
        node: clone(nodeForUser(nodes.get(nodeId))),
        nodeId,
        contextId: chain.contextId,
        tonDnaId,
        acquired: true,
        acquiredNodeId: nodeId,
        appCopyCreated: !existingLink,
        context: { id: chain.contextId, source: clone(contexts.get(chain.contextId).source) },
      };
    }

    if (action === 'listGarden') {
      return {
        items: [...garden.values()]
          .filter((item) => {
            const lineageObject = lineageObjects.get(item.nodeId);
            return Boolean(item.nodeId && item.contextId)
              && item.status !== 'superseded'
              && item.compositionId === compositionId(item.nodeId, item.contextId)
              && ownsLineageObject(lineageObject, snapshot.id, item.nodeId)
              && ownsContextObject(contextObjects.get(item.contextId), snapshot.id, item.contextId)
              && normalizeContextLinks(lineageObject?.contextLinks).some((link) => link.contextId === item.contextId);
          })
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map(clone),
        spotCount: gardenSpotCount,
        spotPrice: ECONOMY.gardenSpotCoins,
        placementRevision: gardenPlacementRevision,
      };
    }

    if (action === 'buyGardenSpot') {
      if (snapshot.coins < ECONOMY.gardenSpotCoins) throw new Error('Not enough coins for another Garden spot.');
      snapshot.coins -= ECONOMY.gardenSpotCoins;
      gardenSpotCount += 1;
      snapshot.stateRevision += 1;
      return { spotCount: gardenSpotCount, spotPrice: ECONOMY.gardenSpotCoins, coins: snapshot.coins };
    }

    if (action === 'setGardenSlot') {
      const item = exactGardenItem(payload);
      if (payload.slotIndex !== null && (payload.slotIndex < 0 || payload.slotIndex >= gardenSpotCount)) {
        throw new Error('Buy this Garden spot first.');
      }
      for (const candidate of garden.values()) {
        if (candidate.nodeId !== item.nodeId && candidate.slotIndex === payload.slotIndex) candidate.slotIndex = null;
      }
      item.slotIndex = payload.slotIndex;
      item.lastGrowthAt = payload.slotIndex === null ? null : (item.lastGrowthAt || Date.now());
      item.updatedAt = Date.now();
      gardenPlacementRevision += 1;
      if (payload.slotIndex !== null) {
        developmentTaskProgress.gardenPlacements = Math.max(1, developmentTaskProgress.gardenPlacements);
        snapshot.stateRevision += 1;
        refreshTask();
      }
      return {
        nodeId: item.nodeId,
        contextId: item.contextId,
        slotIndex: item.slotIndex,
        lastGrowthAt: item.lastGrowthAt,
        placementRevision: gardenPlacementRevision,
        updatedAt: item.updatedAt,
      };
    }

    if (action === 'saveGarden') {
      const nodeId = String(payload.nodeId || '');
      const target = ownedNode(nodeId);
      const contextId = String(payload.contextId || target.object.selectedContextId || '');
      const contextLink = normalizeContextLinks(target.object.contextLinks)
        .find((link) => link.contextId === contextId);
      ownedContext(contextId);
      if (!contextLink) throw new Error('Garden placement requires a linked workspace context.');
      const specimen = payload.specimen?.biology
        ? { version: 1, biology: clone(payload.specimen.biology) }
        : null;
      const existing = garden.get(nodeId);
      const sameComposition = Boolean(existing && existing.contextId === contextId);
      const chainLink = compositionChainLink(target.object, contextId);
      const targetAge = Math.max(0, Number(payload.age) || specimen?.biology?.age || 0);
      const createdAt = existing?.createdAt || Date.now();
      const item = {
        nodeId,
        contextId,
        compositionId: compositionId(nodeId, contextId),
        rootNodeId: target.node.rootNodeId || nodeId,
        primaryParentNodeId: target.node.primaryParentNodeId || null,
        generation: Math.max(0, Number(target.node.generation) || 0),
        tonDnaId: chainLink?.tonDnaId ?? null,
        origin: target.object.origin,
        status: 'active',
        age: sameComposition ? Math.max(0, Number(existing.gardenAge) || 0) : 0,
        cellCount: Math.max(0, Number(payload.cellCount) || specimen?.biology?.cells?.length || 0),
        targetSpecimen: specimen || existing?.targetSpecimen || null,
        gardenSpecimen: sameComposition ? existing?.gardenSpecimen || null : null,
        specimen: sameComposition ? existing?.gardenSpecimen || null : null,
        targetAge,
        gardenAge: sameComposition ? Math.max(0, Number(existing.gardenAge) || 0) : 0,
        growthInitialized: sameComposition ? Boolean(existing.growthInitialized) : false,
        growthRevision: sameComposition ? Math.max(0, Number(existing.growthRevision) || 0) : Math.max(0, Number(existing?.growthRevision) || 0) + 1,
        pendingPollen: sameComposition ? Math.max(0, Number(existing.pendingPollen) || 0) : 0,
        pendingSeeds: sameComposition ? Math.max(0, Number(existing.pendingSeeds) || 0) : 0,
        lastGrowthAt: sameComposition ? existing?.lastGrowthAt || null : null,
        slotIndex: existing?.slotIndex ?? null,
        createdAt,
        updatedAt: Date.now(),
      };
      garden.set(nodeId, item);
      if (target.node.primaryParentNodeId && garden.has(target.node.primaryParentNodeId)) {
        const parentGarden = garden.get(target.node.primaryParentNodeId);
        if (item.slotIndex === null) item.slotIndex = parentGarden.slotIndex ?? null;
        garden.set(target.node.primaryParentNodeId, {
          ...parentGarden,
          status: 'superseded',
          slotIndex: null,
          updatedAt: Date.now(),
        });
        if (item.slotIndex !== null) gardenPlacementRevision += 1;
      }
      return { item: clone(item), placementRevision: gardenPlacementRevision };
    }

    if (action === 'initializeGardenGrowth') {
      const item = exactGardenItem(payload);
      if (item.growthRevision !== payload.revision) throw new Error('Development Garden composition changed.');
      if (!item.growthInitialized) {
        Object.assign(item, {
          gardenSpecimen: clone(payload.specimen),
          specimen: clone(payload.specimen),
          gardenAge: 0,
          age: 0,
          cellCount: payload.specimen?.biology?.cells?.length || 0,
          growthInitialized: true,
          growthRevision: item.growthRevision + 1,
          lastGrowthAt: item.slotIndex == null ? null : Date.now(),
          updatedAt: Date.now(),
        });
      }
      return { item: clone(item) };
    }

    if (action === 'resetGardenPlacement') {
      const item = exactGardenItem(payload);
      if (item.growthRevision !== payload.revision) throw new Error('Development Garden composition changed.');
      Object.assign(item, {
        slotIndex: null,
        gardenSpecimen: clone(payload.specimen),
        specimen: clone(payload.specimen),
        gardenAge: 0,
        age: 0,
        cellCount: payload.specimen?.biology?.cells?.length || 0,
        growthInitialized: true,
        growthRevision: item.growthRevision + 1,
        pendingPollen: 0,
        pendingSeeds: 0,
        lastGrowthAt: null,
        updatedAt: Date.now(),
      });
      gardenPlacementRevision += 1;
      return { item: clone(item), placementRevision: gardenPlacementRevision };
    }

    if (action === 'checkpointGardenGrowth') {
      const item = exactGardenItem(payload);
      if (item.growthRevision !== payload.revision) throw new Error('Garden flower changed on another device.');
      const previousBiology = item.gardenSpecimen?.biology || {};
      const nextBiology = payload.specimen?.biology || {};
      const pollenDelta = Number(nextBiology.nextParticleId || 0) - Number(previousBiology.nextParticleId || 0);
      const seedDelta = Number(nextBiology.nextSeedId || 0) - Number(previousBiology.nextSeedId || 0);
      const cellStepBound = Math.max(previousBiology.cells?.length || 0, nextBiology.cells?.length || 0) * payload.steps;
      if (pollenDelta !== (payload.pollen || 0) || seedDelta !== (payload.seeds || 0) || pollenDelta > cellStepBound * 3 || seedDelta > cellStepBound) {
        throw new Error('Garden yield does not match the biological checkpoint.');
      }
      if (item.tonDnaId == null && (payload.pollen || 0) > 0) {
        const bankedGain = Math.floor((payload.pollen || 0) * 0.5);
        if (bankedGain > 0) bankedPollen = Math.min(BANKED_POLLEN_CAP, bankedPollen + bankedGain);
      }
      Object.assign(item, {
        gardenSpecimen: clone(payload.specimen),
        specimen: clone(payload.specimen),
        gardenAge: item.gardenAge + payload.steps,
        age: item.gardenAge + payload.steps,
        cellCount: payload.specimen?.biology?.cells?.length || item.cellCount,
        pendingPollen: item.tonDnaId == null ? 0 : item.pendingPollen + (payload.pollen || 0),
        pendingSeeds: item.pendingSeeds + (payload.seeds || 0),
        growthRevision: item.growthRevision + 1,
        lastGrowthAt: (item.lastGrowthAt || Date.now()) + payload.steps * 60_000,
        updatedAt: Date.now(),
      });
      return { item: clone(item), bankedPollen };
    }

    if (action === 'setGardenStatus') {
      const item = exactGardenItem(payload);
      if (!['active', 'archived'].includes(payload.status)) throw new Error('Development Garden status is invalid.');
      Object.assign(item, { status: payload.status, updatedAt: Date.now() });
      return { item: clone(item) };
    }

    if (action === 'deleteGarden') {
      const item = exactGardenItem(payload);
      const nodeId = item.nodeId;
      garden.delete(nodeId);
      gardenPlacementRevision += 1;
      return { nodeId, contextId: item.contextId, placementDeleted: true, placementRevision: gardenPlacementRevision };
    }

    if (action === 'previewDeleteSubtree' || action === 'deleteLocalSubtree') {
      const root = ownedNode(String(payload.nodeId || ''));
      const subtree = [];
      const frontier = [root.node.id];
      while (frontier.length) {
        const currentId = frontier.shift();
        const currentObject = lineageObjects.get(currentId);
        const current = nodes.get(currentId);
        if (!current || !ownsLineageObject(currentObject, snapshot.id, currentId)) continue;
        subtree.push({ node: current, object: currentObject });
        for (const childId of lineageObjects.keys()) {
          const child = nodes.get(childId);
          if (child?.primaryParentNodeId === currentId) frontier.push(childId);
        }
      }
      const token = subtree
        .map(({ node, object }) => node.id + ':' + (object.updatedAt || object.createdAt || 0))
        .sort()
        .join('|');
      const preview = {
        nodeId: root.node.id,
        parentNodeId: root.node.primaryParentNodeId || null,
        nodes: subtree.map(({ node, object }) => ({
          id: node.id,
          generation: Number(node.generation) || 0,
          tonDnaId: compositionChainLink(object, object.selectedContextId)?.tonDnaId ?? null,
        })),
        blockers: subtree
          .filter(({ object }) => Boolean(object.mintPending))
          .map(({ node }) => ({ nodeId: node.id, reason: 'mint-pending' })),
        token,
      };
      if (action === 'previewDeleteSubtree') return clone(preview);
      if (preview.blockers.length) throw new Error('Resolve pending mints before deleting this workspace subtree.');
      if (payload.token !== token) throw new Error('The lineage changed; review deletion again.');
      for (const { node } of subtree) {
        lineageObjects.delete(node.id);
        garden.delete(node.id);
      }
      gardenPlacementRevision += 1;
      return { ...clone(preview), deleted: true, placementRevision: gardenPlacementRevision };
    }

    if (action === 'loadNode') {
      const target = ownedNode(String(payload.nodeId || ''));
      const contextId = String(target.object.selectedContextId || '');
      const context = ownedContext(contextId).context;
      return { node: clone(nodeForUser(target.node)), context: clone(context) };
    }

    throw new Error('Development lineage action ' + action + ' is unavailable.');
  };

  const apiFetch = (url) => {
    if (url.startsWith('/api/leaderboard')) return { league: snapshot.league, top: [], items: [{ id: snapshot.id, name: snapshot.name, pollen: snapshot.pollen, rank: 1, isCurrentUser: true }], page: 1, hasMore: false };
    if (url.startsWith('/api/notifications')) return { items: [], page: 1, hasMore: false };
    if (url.startsWith('/api/market')) return { items: [], page: 1, hasMore: false };
    if (url.startsWith('/api/lineages?')) {
      const centerId = new URL(url, window.location.origin).searchParams.get('nodeId');
      const visibleNodeIds = [...lineageObjects.keys()];
      const visibleContexts = [...contextObjects.keys()]
        .filter((contextId) => contexts.has(contextId));
      return {
        centerId,
        nodes: visibleNodeIds.map((nodeId) => nodes.get(nodeId)).filter(Boolean).map((node) => clone(nodeForUser(node))),
        contexts: Object.fromEntries(visibleContexts.map((contextId) => [contextId, clone(contexts.get(contextId))])),
      };
    }
    throw new Error('This operation requires the Telegram-backed API.');
  };

  const persistedGameAction = (...args) => {
    const result = gameAction(...args);
    persist();
    return result;
  };
  const persistedLineageAction = (...args) => {
    const result = lineageAction(...args);
    persist();
    return result;
  };

  return { snapshot, userSnapshot, auxState, gameAction: persistedGameAction, lineageAction: persistedLineageAction, apiFetch };
}
