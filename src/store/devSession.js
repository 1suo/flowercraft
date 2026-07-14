import { POLLEN_LEAGUES, projectTaskState } from '../contracts/progression.js';
import { ECONOMY, growthRefillCost, nextUtcDay, resourceLimits, utcDayKey } from '../contracts/economy.js';
import { gardenProtectionFor, lineageNodeForUser, lineageOwnership } from '../contracts/lineage.js';
import { canonicalTonAddress } from '../contracts/tonAddress.js';
import { isCompleteUserSnapshot } from '../contracts/userState.js';
import { readMigratedStorage, writeMigratedStorage } from './storageMigration.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const DEVELOPMENT_SESSION_VERSION = 1;
const DEVELOPMENT_SESSION_KEY = 'edenica:development-session:v1';

export function createDevelopmentSession(now = Date.now(), options = {}) {
  let developmentTaskIndex = 0;
  let developmentTaskProgress = { maxAge: 0, maxCells: 0, mintedLineages: 0, acceptedGenerations: 0 };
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
    task: projectTaskState(developmentTaskIndex, developmentTaskProgress),
  };
  const snapshot = clone(defaultSnapshot);
  const metadata = { acquiredNodeIds: [], referralLink: null };
  let dailyBonusDay = null;
  const resetUserState = () => {
    for (const key of Object.keys(snapshot)) delete snapshot[key];
    Object.assign(snapshot, clone(defaultSnapshot));
    metadata.acquiredNodeIds = [];
    metadata.referralLink = null;
    dailyBonusDay = null;
    developmentTaskIndex = 0;
    developmentTaskProgress = { maxAge: 0, maxCells: 0, mintedLineages: 0, acceptedGenerations: 0 };
  };
  const contexts = new Map();
  const nodes = new Map();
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
    if (JSON.stringify({ growth: snapshot.growth, seeds: snapshot.seeds, dailyBonus: snapshot.dailyBonus }) !== before) {
      snapshot.stateRevision = Math.max(0, Number(snapshot.stateRevision) || 0) + 1;
    }
  };

  try {
    const saved = JSON.parse((options.storageKey ? storage?.getItem(storageKey) : readMigratedStorage(storage, storageKey)) || 'null');
    if (saved?.version === DEVELOPMENT_SESSION_VERSION) {
      Object.assign(snapshot, saved.snapshot || {});
      const acquiredNodeIds = Array.isArray(saved.metadata?.acquiredNodeIds)
        ? saved.metadata.acquiredNodeIds
        : (Array.isArray(snapshot.acquiredNodeIds) ? snapshot.acquiredNodeIds : []);
      metadata.acquiredNodeIds = [...new Set(acquiredNodeIds.map(String))];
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
      for (const [key, value] of saved.nodes || []) {
        const node = { ...value };
        delete node.ownership;
        delete node.canManage;
        delete node.canDelete;
        delete node.canMint;
        delete node.canPlace;
        nodes.set(key, node);
      }
      for (const [key, value] of saved.garden || []) garden.set(key, value);
      for (const [key, value] of saved.reservations || []) reservations.set(key, value);
      for (const [key, value] of saved.gameEvents || []) gameEvents.set(key, value);
      dailyBonusDay = typeof saved.dailyBonusDay === 'string'
        ? saved.dailyBonusDay
        : (snapshot.dailyBonus?.claimable === false ? utcDayKey(now) : null);
      sequence = Math.max(0, Number(saved.sequence) || 0);
      gardenSpotCount = Math.max(1, Number(saved.gardenSpotCount) || 1);
      gardenPlacementRevision = Math.max(0, Math.floor(Number(saved.gardenPlacementRevision) || 0));
      developmentTaskIndex = Math.max(0, Math.floor(Number(saved.developmentTaskIndex ?? snapshot.task?.index) || 0));
      developmentTaskProgress = {
        ...developmentTaskProgress,
        ...(saved.developmentTaskProgress || {}),
        mintedLineages: Math.max(0, Number(saved.developmentTaskProgress?.mintedLineages ?? snapshot.mintedLineages) || 0),
        acceptedGenerations: Math.max(0, Number(saved.developmentTaskProgress?.acceptedGenerations ?? snapshot.acceptedGenerations) || 0),
      };
      if (!saved.developmentTaskProgress && snapshot.task?.current?.metric) {
        developmentTaskProgress[snapshot.task.current.metric] = Math.max(0, Number(snapshot.task.current.progress) || 0);
      }
      snapshot.task = projectTaskState(developmentTaskIndex, developmentTaskProgress);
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
        contexts: [...contexts],
        nodes: [...nodes],
        garden: [...garden].map(([key, item]) => {
          const { specimen: _specimen, targetSpecimen: _targetSpecimen, gardenSpecimen: _gardenSpecimen, ...metadata } = item;
          return [key, metadata];
        }),
        reservations: [...reservations],
        gameEvents: [...gameEvents],
        sequence,
        gardenSpotCount,
        gardenPlacementRevision,
        developmentTaskIndex,
        developmentTaskProgress,
      });
      if (options.storageKey) storage?.setItem(storageKey, serialized);
      else writeMigratedStorage(storage, storageKey, serialized);
    } catch {
      // The development fallback remains usable when browser storage is unavailable.
    }
  };

  const id = (prefix) => `${prefix}-dev-${++sequence}`;
  const userSnapshot = () => ({
    ...clone(snapshot),
    acquiredNodeIds: [...metadata.acquiredNodeIds],
    referral: { ...clone(snapshot.referral), link: metadata.referralLink },
  });
  const recalculateGrowth = () => {
    snapshot.growth.remaining = Math.max(0, snapshot.growth.limit - snapshot.growth.used - snapshot.growth.reserved);
    snapshot.growth.refillCost = growthRefillCost(snapshot.growth.used);
  };
  const refreshTask = () => { snapshot.task = projectTaskState(developmentTaskIndex, developmentTaskProgress); };
  const updateTask = ({ age = 0, cellCount = 0 } = {}) => {
    developmentTaskProgress.maxAge = Math.max(developmentTaskProgress.maxAge, Number(age) || 0);
    developmentTaskProgress.maxCells = Math.max(developmentTaskProgress.maxCells, Number(cellCount) || 0);
    refreshTask();
  };
  const lineageEvidence = (node) => {
    const gardenItem = garden.get(node.id);
    return {
      entitlement: metadata.acquiredNodeIds.includes(String(node.id)),
      gardenCopy: Boolean(gardenItem),
      localGarden: gardenItem?.protection === 'local',
    };
  };
  const ownershipFor = (node) => lineageOwnership(node, snapshot.id, lineageEvidence(node));
  const nodeForUser = (node) => lineageNodeForUser(node, snapshot.id, lineageEvidence(node));

  const gameAction = (action, payload = {}, requestId = '') => {
    const eventKey = action === 'recordMint' && payload.nodeId
      ? `mint-${payload.nodeId}`
      : action === 'claimTask' && payload.taskId
        ? `task-${payload.taskId}`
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
    if (action === 'collectGarden') {
      const item = garden.get(payload.nodeId);
      if (!item) throw new Error('Development garden flower was not found.');
      const node = nodes.get(item.nodeId);
      const pollen = node?.tonDnaId == null ? 0 : Math.max(0, Number(item.pendingPollen) || 0);
      const seeds = Math.min(Math.max(0, Number(item.pendingSeeds) || 0), snapshot.seeds.used);
      const discardedPollen = node?.tonDnaId == null ? Math.max(0, Number(item.pendingPollen) || 0) : 0;
      if (!pollen && !seeds && !discardedPollen) throw new Error('No Garden resources are ready.');
      snapshot.pollen += pollen;
      snapshot.seeds.used -= seeds;
      snapshot.seeds.remaining += seeds;
      item.pendingPollen = 0;
      item.pendingSeeds -= seeds;
      if (item.gardenSpecimen?.biology) {
        item.gardenSpecimen.biology.particles = [];
        item.gardenSpecimen.biology.seeds = [];
      }
      return complete({ nodeId: item.nodeId, pollen, seeds, pendingSeeds: item.pendingSeeds });
    }
    if (action === 'recordMint') {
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
      developmentTaskIndex += 1;
      refreshTask();
      return complete({ rewardCoins });
    }
    throw new Error(`Development action ${action} is unavailable.`);
  };

  const lineageAction = (action, payload = {}) => {
    if (action === 'listUserLineages') return { nodes: [...nodes.values()].map((node) => clone(nodeForUser(node))), contexts: Object.fromEntries([...contexts].map(([key, value]) => [key, clone(value)])) };
    if (action === 'saveContext') {
      const contextId = id('context');
      const context = { id: contextId, name: payload.name || 'Development context', source: clone(payload.source || []) };
      contexts.set(contextId, context);
      return { contextId, context };
    }
    if (action === 'saveNode') {
      const nodeId = payload.nodeId || id('node');
      const parentNodeIds = Array.isArray(payload.parentNodeIds) ? [...new Set(payload.parentNodeIds.map(String))].slice(0, 2) : [];
      const primaryParentNodeId = payload.primaryParentNodeId ? String(payload.primaryParentNodeId) : null;
      if (parentNodeIds.length && (!primaryParentNodeId || !parentNodeIds.includes(primaryParentNodeId))) throw new Error('Primary parent must be in the parent set.');
      if (!parentNodeIds.length && !payload.contextOverrideId) throw new Error('A root lineage requires a chemical context.');
      const existing = nodes.get(nodeId);
      if (existing) {
        const holdsKey = Boolean(existing.ownershipKeyHash && existing.ownershipKeyHash === payload.ownershipKey);
        const ownership = ownershipFor(existing);
        if (ownership.minted) throw new Error('Minted DNA cannot be re-saved as a local genotype.');
        if (!ownership.permissions.mint && !holdsKey) throw new Error('Development lineage node id is already owned by another user.');
        existing.ownerUserId = snapshot.id;
        existing.ownershipKeyHash = payload.ownershipKey || existing.ownershipKeyHash;
        return { node: clone(nodeForUser(existing)), context: clone(contexts.get(existing.effectiveContextId)) };
      }
      const parents = parentNodeIds.map((parentId) => nodes.get(parentId));
      if (parents.some((parent) => !parent)) throw new Error('Development parent lineage node was not found.');
      if (parents.some((parent) => !ownershipFor(parent).permissions.extend)) throw new Error('Acquire lineage access before branching from this node.');
      const parent = primaryParentNodeId ? nodes.get(primaryParentNodeId) : null;
      const effectiveContextId = payload.contextOverrideId || parent?.effectiveContextId;
      if (!effectiveContextId || !contexts.has(effectiveContextId)) throw new Error('A development lineage requires a chemical context.');
      const node = {
        id: nodeId,
        creatorId: snapshot.id,
        ownerUserId: snapshot.id,
        ownershipKeyHash: payload.ownershipKey,
        genotypeHex: payload.genotypeHex,
        parentNodeIds,
        primaryParentNodeId,
        contextOverrideId: payload.contextOverrideId || null,
        effectiveContextId,
        generation: parent ? parent.generation + 1 : 0,
        rootNodeId: parent?.rootNodeId || nodeId,
        source: payload.source || 'generated',
        childCount: 0,
        purchaseCount: 0,
        bidCount: 0,
        tonDnaId: null,
        tonOwnerAddress: null,
        createdAt: Date.now(),
      };
      nodes.set(nodeId, node);
      if (parent) parent.childCount += 1;
      return { node: clone(nodeForUser(node)), context: clone(contexts.get(effectiveContextId)) };
    }
    if (action === 'setContext') {
      const node = nodes.get(payload.nodeId);
      if (!node) throw new Error('Development lineage node was not found.');
      if (!ownershipFor(node).permissions.changeContext) throw new Error('Only an owned unminted flower can change context.');
      if (!contexts.has(payload.contextId)) throw new Error('Development chemical context was not found.');
      const affected = [];
      const frontier = [node.id];
      while (frontier.length) {
        const currentId = frontier.shift();
        const current = nodes.get(currentId);
        if (!current) continue;
        if (current.id !== node.id && current.contextOverrideId) continue;
        current.effectiveContextId = payload.contextId;
        if (current.id === node.id) current.contextOverrideId = payload.contextId;
        const gardenItem = garden.get(current.id);
        if (gardenItem) gardenItem.specimen = null;
        affected.push(clone(current));
        for (const child of nodes.values()) if (child.primaryParentNodeId === current.id) frontier.push(child.id);
      }
      return { contextId: payload.contextId, nodes: affected };
    }
    if (action === 'clearContext') {
      const node = nodes.get(payload.nodeId);
      const parent = node?.primaryParentNodeId ? nodes.get(node.primaryParentNodeId) : null;
      if (!node || !parent || !node.contextOverrideId) throw new Error('Development context override was not found.');
      if (!ownershipFor(node).permissions.changeContext) throw new Error('Only an owned unminted flower can change context.');
      const oldContextId = node.contextOverrideId;
      const children = [...nodes.values()].filter((candidate) => candidate.primaryParentNodeId === node.id && !candidate.contextOverrideId).sort((a, b) => a.createdAt - b.createdAt);
      const transfer = children[0] || null;
      node.contextOverrideId = null;
      node.effectiveContextId = parent.effectiveContextId;
      const affected = [clone(node)];
      if (transfer) {
        transfer.contextOverrideId = oldContextId;
        transfer.effectiveContextId = oldContextId;
        affected.push(clone(transfer));
      }
      const frontier = children.filter((child) => child.id !== transfer?.id).map((child) => child.id);
      while (frontier.length) {
        const current = nodes.get(frontier.shift());
        if (!current || current.contextOverrideId) continue;
        current.effectiveContextId = parent.effectiveContextId;
        affected.push(clone(current));
        for (const child of nodes.values()) if (child.primaryParentNodeId === current.id) frontier.push(child.id);
      }
      return { transferredToNodeId: transfer?.id || null, nodes: affected };
    }
    if (action === 'prepareMint') {
      const path = [];
      let node = nodes.get(payload.nodeId);
      const visited = new Set();
      while (node) {
        if (visited.has(node.id)) throw new Error('Development lineage ancestry contains a cycle.');
        visited.add(node.id);
        const ownership = ownershipFor(node);
        if (ownership.minted ? !ownership.permissions.extend : !ownership.permissions.mint) {
          throw new Error(ownership.minted ? 'Acquire this minted genotype before extending its lineage.' : 'An unminted lineage ancestor is not owned by this account.');
        }
        path.unshift(clone(nodeForUser(node)));
        node = node.primaryParentNodeId ? nodes.get(node.primaryParentNodeId) : null;
      }
      if (!path.length) throw new Error('Development lineage node was not found.');
      if (path.some((candidate) => !contexts.has(candidate.effectiveContextId))) throw new Error('A lineage chemical context is unavailable.');
      return {
        nodes: path,
        contexts: Object.fromEntries([...contexts].map(([contextId, context]) => [contextId, clone(context)])),
      };
    }
    if (action === 'listGarden') {
      return { items: [...garden.values()].filter((item) => item.status !== 'superseded').sort((a, b) => b.updatedAt - a.updatedAt).map(clone), spotCount: gardenSpotCount, spotPrice: ECONOMY.gardenSpotCoins, placementRevision: gardenPlacementRevision };
    }
    if (action === 'buyGardenSpot') {
      if (snapshot.coins < ECONOMY.gardenSpotCoins) throw new Error('Not enough coins for another Garden spot.');
      snapshot.coins -= ECONOMY.gardenSpotCoins;
      gardenSpotCount += 1;
      snapshot.stateRevision += 1;
      return { spotCount: gardenSpotCount, spotPrice: ECONOMY.gardenSpotCoins, coins: snapshot.coins };
    }
    if (action === 'setGardenSlot') {
      const item = garden.get(payload.nodeId);
      if (!item) throw new Error('Development stored flower was not found.');
      if (payload.slotIndex !== null && (payload.slotIndex < 0 || payload.slotIndex >= gardenSpotCount)) throw new Error('Buy this Garden spot first.');
      for (const candidate of garden.values()) if (candidate.slotIndex === payload.slotIndex) candidate.slotIndex = null;
      item.slotIndex = payload.slotIndex;
      item.lastGrowthAt = payload.slotIndex === null ? null : (item.lastGrowthAt || Date.now());
      item.updatedAt = Date.now();
      gardenPlacementRevision += 1;
      return { nodeId: item.nodeId, slotIndex: item.slotIndex, lastGrowthAt: item.lastGrowthAt, placementRevision: gardenPlacementRevision, updatedAt: item.updatedAt };
    }
    if (action === 'saveGarden') {
      const node = nodes.get(payload.nodeId);
      if (!node) throw new Error('Development lineage node was not found.');
      if (!ownershipFor(node).permissions.place) throw new Error('Lineage access is required.');
      const now = Date.now();
      const specimen = payload.specimen?.biology
        ? { version: 1, biology: clone(payload.specimen.biology) }
        : null;
      const item = {
        nodeId: node.id,
        rootNodeId: node.rootNodeId || node.id,
        primaryParentNodeId: node.primaryParentNodeId,
        generation: node.generation,
        tonDnaId: node.tonDnaId,
        protection: gardenProtectionFor(node, snapshot.id, lineageEvidence(node)),
        status: 'active',
        age: garden.get(node.id)?.gardenAge ?? Math.max(0, Number(payload.age) || 0),
        cellCount: Math.max(0, Number(payload.cellCount) || specimen?.biology?.cells?.length || 0),
        specimen: garden.get(node.id)?.gardenSpecimen || specimen,
        targetSpecimen: specimen,
        gardenSpecimen: garden.get(node.id)?.gardenSpecimen || specimen,
        targetAge: Math.max(garden.get(node.id)?.targetAge || 0, Math.max(0, Number(payload.age) || specimen?.biology?.age || 0)),
        gardenAge: garden.get(node.id)?.gardenAge ?? Math.max(0, Number(payload.age) || specimen?.biology?.age || 0),
        growthInitialized: garden.has(node.id) ? (garden.get(node.id).growthInitialized ?? (Boolean(garden.get(node.id).specimen) || Number(garden.get(node.id).gardenAge ?? garden.get(node.id).age) >= Number(garden.get(node.id).targetAge ?? garden.get(node.id).age))) : false,
        growthRevision: garden.get(node.id)?.growthRevision || 0,
        pendingPollen: garden.get(node.id)?.pendingPollen || 0,
        pendingSeeds: garden.get(node.id)?.pendingSeeds || 0,
        lastGrowthAt: garden.get(node.id)?.lastGrowthAt || null,
        slotIndex: garden.get(node.id)?.slotIndex ?? null,
        createdAt: garden.get(node.id)?.createdAt || now,
        updatedAt: now,
      };
      garden.set(node.id, item);
      if (node.primaryParentNodeId && garden.has(node.primaryParentNodeId)) {
        const parentGarden = garden.get(node.primaryParentNodeId);
        if (item.slotIndex === null) item.slotIndex = parentGarden.slotIndex ?? null;
        garden.set(node.primaryParentNodeId, { ...parentGarden, status: 'superseded', slotIndex: null, updatedAt: now });
        if (item.slotIndex !== null) gardenPlacementRevision += 1;
      }
      return { item: clone(item), placementRevision: gardenPlacementRevision };
    }
    if (action === 'initializeGardenGrowth') {
      const item = garden.get(payload.nodeId);
      if (!item) throw new Error('Development garden flower was not found.');
      if (!item.growthInitialized) Object.assign(item, {
        gardenSpecimen: clone(payload.specimen), specimen: clone(payload.specimen),
        gardenAge: 0, age: 0, cellCount: payload.specimen?.biology?.cells?.length || 0,
        growthInitialized: true, growthRevision: item.growthRevision + 1,
        lastGrowthAt: item.slotIndex == null ? null : Date.now(), updatedAt: Date.now(),
      });
      return { item: clone(item) };
    }
    if (action === 'resetGardenPlacement') {
      const item = garden.get(payload.nodeId);
      if (!item) throw new Error('Development garden flower was not found.');
      Object.assign(item, {
        slotIndex: null,
        gardenSpecimen: clone(payload.specimen), specimen: clone(payload.specimen),
        gardenAge: 0, age: 0, cellCount: payload.specimen?.biology?.cells?.length || 0,
        growthInitialized: true, growthRevision: item.growthRevision + 1,
        pendingPollen: 0, pendingSeeds: 0, lastGrowthAt: null, updatedAt: Date.now(),
      });
      gardenPlacementRevision += 1;
      return { item: clone(item), placementRevision: gardenPlacementRevision };
    }
    if (action === 'checkpointGardenGrowth') {
      const item = garden.get(payload.nodeId);
      if (!item) throw new Error('Development garden flower was not found.');
      if (item.growthRevision !== payload.revision) throw new Error('Garden flower changed on another device.');
      const previousBiology = item.gardenSpecimen?.biology || {};
      const nextBiology = payload.specimen?.biology || {};
      const pollenDelta = Number(nextBiology.nextParticleId || 0) - Number(previousBiology.nextParticleId || 0);
      const seedDelta = Number(nextBiology.nextSeedId || 0) - Number(previousBiology.nextSeedId || 0);
      const cellStepBound = Math.max(previousBiology.cells?.length || 0, nextBiology.cells?.length || 0) * payload.steps;
      if (pollenDelta !== (payload.pollen || 0) || seedDelta !== (payload.seeds || 0) || pollenDelta > cellStepBound * 3 || seedDelta > cellStepBound) {
        throw new Error('Garden yield does not match the biological checkpoint.');
      }
      Object.assign(item, {
        gardenSpecimen: clone(payload.specimen), specimen: clone(payload.specimen),
        gardenAge: item.gardenAge + payload.steps, age: item.gardenAge + payload.steps,
        cellCount: payload.specimen?.biology?.cells?.length || item.cellCount,
        pendingPollen: nodes.get(item.nodeId)?.tonDnaId == null ? 0 : item.pendingPollen + (payload.pollen || 0),
        pendingSeeds: item.pendingSeeds + (payload.seeds || 0),
        growthRevision: item.growthRevision + 1,
        lastGrowthAt: (item.lastGrowthAt || Date.now()) + payload.steps * 60_000,
        updatedAt: Date.now(),
      });
      return { item: clone(item) };
    }
    if (action === 'setGardenStatus') {
      const item = garden.get(payload.nodeId);
      if (!item) throw new Error('Development garden flower was not found.');
      if (item.protection === 'local') throw new Error('Only minted or acquired flowers are archived; local flowers can be deleted.');
      Object.assign(item, { status: payload.status, updatedAt: Date.now() });
      return { item: clone(item) };
    }
    if (action === 'deleteGarden') {
      const item = garden.get(payload.nodeId);
      const node = nodes.get(payload.nodeId);
      if (!item || !node) throw new Error('Development garden flower was not found.');
      if (item.protection !== 'local' || !ownershipFor(node).permissions.delete) throw new Error('Minted or acquired flowers cannot be deleted.');
      if (node.childCount > 0) throw new Error('Only the last flower in a lineage can be deleted.');
      garden.delete(node.id);
      nodes.delete(node.id);
      if (node.primaryParentNodeId) {
        const parent = nodes.get(node.primaryParentNodeId);
        if (parent) parent.childCount = Math.max(0, parent.childCount - 1);
        const parentGarden = garden.get(node.primaryParentNodeId);
        if (parentGarden) Object.assign(parentGarden, { status: 'active', slotIndex: item.slotIndex ?? null, updatedAt: Date.now() });
      }
      gardenPlacementRevision += 1;
      return { nodeId: node.id, deleted: true, placementRevision: gardenPlacementRevision };
    }
    if (action === 'previewDeleteSubtree' || action === 'deleteLocalSubtree') {
      const root = nodes.get(payload.nodeId);
      if (!root) throw new Error('Development lineage node was not found.');
      const subtree = [];
      const frontier = [root.id];
      while (frontier.length) {
        const currentId = frontier.shift();
        const current = nodes.get(currentId);
        if (!current) continue;
        subtree.push(current);
        for (const child of nodes.values()) if (child.primaryParentNodeId === currentId) frontier.push(child.id);
      }
      const blockers = subtree.filter((node) => !ownershipFor(node).permissions.delete);
      const preview = { nodeId: root.id, parentNodeId: root.primaryParentNodeId, nodes: subtree.map((node) => ({ id: node.id, generation: node.generation })), blockers: blockers.map((node) => ({ id: node.id, generation: node.generation })), token: subtree.map((node) => node.id).sort().join(':') };
      if (action === 'previewDeleteSubtree') return clone(preview);
      if (blockers.length || payload.token !== preview.token) throw new Error('The lineage changed or contains protected flowers.');
      for (const node of subtree) { nodes.delete(node.id); garden.delete(node.id); }
      if (root.primaryParentNodeId) {
        const parent = nodes.get(root.primaryParentNodeId);
        if (parent) parent.childCount = Math.max(0, parent.childCount - 1);
      }
      gardenPlacementRevision += 1;
      return { ...clone(preview), deleted: true, placementRevision: gardenPlacementRevision };
    }
    const node = nodes.get(payload.nodeId);
    if (!node) throw new Error('Development lineage node was not found.');
    if (action === 'loadNode') {
      if (!ownershipFor(node).permissions.view) throw new Error('Lineage access is required.');
      return { node: clone(nodeForUser(node)), context: clone(contexts.get(node.effectiveContextId)) };
    }
    if (action === 'recoverTon') {
      const ownership = ownershipFor(node);
      if (ownership.minted ? !ownership.permissions.view : !ownership.permissions.mint) throw new Error('Lineage access is required.');
      return { nodeId: node.id, tonDnaId: node.tonDnaId, recovered: node.tonDnaId != null };
    }
    if (action === 'markMintPending') {
      if (!ownershipFor(node).permissions.mint) throw new Error('This account does not own the unminted lineage node.');
      node.mintPendingAt = Date.now();
      node.mintPendingWalletAddress = payload.walletAddress;
      node.mintRecoveryStartId = payload.startDnaId;
      return { nodeId: node.id, pending: true };
    }
    if (action === 'clearMintPending') {
      if (!ownershipFor(node).permissions.mint) throw new Error('This account does not own the unminted lineage node.');
      node.mintPendingAt = null;
      node.mintPendingWalletAddress = null;
      node.mintRecoveryStartId = null;
      return { nodeId: node.id, pending: false };
    }
    if (action === 'attachTon') {
      if (!ownershipFor(node).permissions.mint) throw new Error('This account does not own the unminted lineage node.');
      node.tonDnaId = Number(payload.tonDnaId);
      node.tonOwnerAddress = payload.walletAddress;
      const gardenItem = garden.get(node.id);
      if (gardenItem) Object.assign(gardenItem, { tonDnaId: node.tonDnaId, protection: 'minted', updatedAt: Date.now() });
      return { node: clone(nodeForUser(node)) };
    }
    if (action === 'claimLocalNode') {
      const node = nodes.get(payload.nodeId);
      if (!node || node.genotypeHex !== payload.genotypeHex || node.tonDnaId != null) throw new Error('Retained development flower cannot be claimed.');
      const ownsLegacyNode = ownershipFor(node).permissions.delete;
      if (node.ownershipKeyHash && node.ownershipKeyHash !== payload.ownershipKey && !ownsLegacyNode) throw new Error('This retained development copy does not hold the node ownership key.');
      node.creatorId ||= snapshot.id;
      node.ownerUserId = snapshot.id;
      return { node: clone(nodeForUser(node)) };
    }
    if (action === 'acquireTon') {
      if (!ownershipFor(node).minted) throw new Error('Only minted DNA can be acquired.');
      const walletAddress = canonicalTonAddress(payload.walletAddress);
      if (!walletAddress) throw new Error('TON wallet address is invalid.');
      const acquired = !metadata.acquiredNodeIds.includes(node.id);
      const walletChanged = snapshot.walletAddress !== walletAddress;
      if (acquired) metadata.acquiredNodeIds.push(node.id);
      snapshot.walletAddress = walletAddress;
      if (acquired || walletChanged) snapshot.stateRevision += 1;
      return { node: clone(nodeForUser(node)), acquiredNodeId: node.id };
    }
    throw new Error(`Development lineage action ${action} is unavailable.`);
  };

  const apiFetch = (url) => {
    if (url.startsWith('/api/leaderboard')) return { league: snapshot.league, top: [], items: [{ id: snapshot.id, name: snapshot.name, pollen: snapshot.pollen, rank: 1, isCurrentUser: true }], page: 1, hasMore: false };
    if (url.startsWith('/api/notifications')) return { items: [], page: 1, hasMore: false };
    if (url.startsWith('/api/market')) return { items: [], page: 1, hasMore: false };
    if (url.startsWith('/api/lineages?')) {
      const centerId = new URL(url, window.location.origin).searchParams.get('nodeId');
      return { centerId, nodes: [...nodes.values()].map(clone), contexts: Object.fromEntries([...contexts].map(([key, value]) => [key, clone(value)])) };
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

  return { snapshot, userSnapshot, gameAction: persistedGameAction, lineageAction: persistedLineageAction, apiFetch };
}
