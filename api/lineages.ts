import crypto from 'node:crypto';
import { VercelRequest, VercelResponse } from '@vercel/node';
import { Address } from '@ton/core';
import { TonClient } from '@ton/ton';
import { db, DocumentSnapshot } from './_utils/database.js';
import { ApiError, asInteger, asString, bodyObject, requireTelegramUser, sendError } from './_utils/http.js';
import { sha256Json, validateContextSource } from './_utils/lineage.js';
import { DnaStore } from '../src/store/DnaStore_DnaStore.js';
import { toServerSpecimenRecord } from '../src/flower/specimenSnapshot.js';
import { Genotype } from '../src/flower/genotype.js';
import { ECONOMY } from './_utils/economy.js';
import { publishNodePreview, withPreviewUrls } from './_utils/previews.js';
import { gardenProtectionFor, lineageNodeForUser, lineageOwnership } from '../src/contracts/lineage.js';
import { canonicalTonAddress } from '../src/contracts/tonAddress.js';
import { bumpUserRevision, hasVisibleUserChange, rollUserRecord, userSnapshot } from './_utils/users.js';

const GARDEN_STEP_MS = 60_000;
// Bound the lineage and Garden document writes held by one serializable transaction.
const MAX_SUBTREE_NODES = 200;
const MAX_TON_RECOVERY_SCAN = 100;
const MINT_PENDING_MS = 7 * 60_000;

function serializeNode(doc: DocumentSnapshot) {
  return { id: doc.id, ...doc.data() };
}

function serializeGarden(doc: DocumentSnapshot) {
  return { nodeId: doc.id, ...serverGardenRecord(doc.data() || {}) };
}

function userWithWallet(userDoc: DocumentSnapshot, walletAddress: string, now: number, forceRevision = false) {
  const source = userDoc.data() || {};
  const user = rollUserRecord(source, now);
  user.walletAddress = canonicalTonAddress(walletAddress);
  if (forceRevision || hasVisibleUserChange(source, user, now)) bumpUserRevision(user);
  return user;
}

function serverGardenRecord(value: any) {
  const { bakedMesh: _bakedMesh, specimen: rawSpecimen, targetSpecimen: rawTarget, gardenSpecimen: rawGarden, ...record } = value || {};
  const legacySpecimen = rawSpecimen?.biology ? { version: 1, biology: rawSpecimen.biology } : null;
  const clean = (candidate: any) => candidate?.biology ? { version: 1, biology: candidate.biology } : null;
  const targetSpecimen = clean(rawTarget || legacySpecimen);
  const gardenSpecimen = clean(rawGarden || legacySpecimen || rawTarget);
  const targetAge = Math.max(0, Math.floor(Number(record.targetAge ?? record.age ?? targetSpecimen?.biology?.age) || 0));
  const gardenAge = Math.max(0, Math.floor(Number(record.gardenAge ?? record.age ?? gardenSpecimen?.biology?.age) || 0));
  return {
    ...record,
    targetSpecimen,
    gardenSpecimen,
    specimen: gardenSpecimen,
    targetAge,
    gardenAge,
    age: gardenAge,
    growthRevision: Math.max(0, Math.floor(Number(record.growthRevision) || 0)),
    pendingPollen: Math.max(0, Math.floor(Number(record.pendingPollen) || 0)),
    pendingSeeds: Math.max(0, Math.floor(Number(record.pendingSeeds) || 0)),
    growthInitialized: record.growthInitialized === undefined ? Boolean(legacySpecimen) : Boolean(record.growthInitialized),
  };
}

function ownershipKeyHash(value: unknown) {
  const key = asString(value, 'ownership_key', 128);
  if (!/^[0-9a-f]{64}$/i.test(key)) throw new ApiError(400, 'invalid_ownership_key', 'Lineage ownership key is invalid');
  return crypto.createHash('sha256').update(key).digest('hex');
}

function canonicalGenotypeHex(value: unknown) {
  if (typeof value !== 'string') throw new ApiError(400, 'invalid_genotype', 'Genotype encoding is invalid');
  const raw = value.trim().toLowerCase();
  if (!raw || !/^[0-9a-f]+$/.test(raw)) throw new ApiError(400, 'invalid_genotype', 'Genotype encoding is invalid');
  try {
    return Genotype.fromHexString(raw).toHexString();
  } catch {
    throw new ApiError(400, 'invalid_genotype', 'Genotype encoding is invalid');
  }
}

function comparableGenotypeHex(value: unknown) {
  try {
    return canonicalGenotypeHex(value);
  } catch {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }
}

async function graphScope(centerId: string) {
  const nodes = new Map<string, any>();
  let cursor = centerId;
  for (let depth = 0; depth <= 2 && cursor; depth += 1) {
    const doc = await db.collection('lineageNodes').doc(cursor).get();
    if (!doc.exists) break;
    const node: any = serializeNode(doc);
    nodes.set(doc.id, node);
    cursor = node.primaryParentNodeId || null;
  }

  let frontier = [centerId];
  for (let depth = 0; depth < 2 && frontier.length && nodes.size < 60; depth += 1) {
    const next: string[] = [];
    for (const parentId of frontier) {
      if (nodes.size >= 60) break;
      const children = await db.collection('lineageNodes')
        .where('parentNodeIds', 'array-contains', parentId)
        .limit(Math.min(30, 60 - nodes.size))
        .get();
      for (const child of children.docs) {
        nodes.set(child.id, serializeNode(child));
        next.push(child.id);
      }
    }
    frontier = next;
  }
  return Array.from(nodes.values());
}

async function verifyTonOwner(dnaId: bigint, walletAddress: string) {
  const contractAddress = process.env.DNA_CONTRACT_ADDRESS;
  const endpoint = process.env.TON_RPC_URL;
  if (!contractAddress || !endpoint) throw new ApiError(503, 'ton_unconfigured', 'TON ownership verification is not configured');
  let expected: Address;
  try { expected = Address.parse(walletAddress); }
  catch { throw new ApiError(400, 'invalid_wallet_address', 'Connected TON wallet address is invalid'); }
  const client = new TonClient({ endpoint, apiKey: process.env.TON_RPC_API_KEY });
  const contract = client.open(DnaStore.fromAddress(Address.parse(contractAddress)));
  let entry: any;
  try { entry = await contract.getGetDnaById(dnaId); }
  catch (error) {
    console.error('TON ownership verification failed', error);
    throw new ApiError(502, 'ton_rpc_unavailable', 'TON could not be reached while verifying the minted DNA');
  }
  if (!entry.owner.equals(expected)) throw new ApiError(409, 'ton_owner_mismatch', 'Connected wallet does not own this DNA');
  return entry;
}

const tonParentIds = (entry: any) => entry.parentDnaIds.keys().map(Number).sort((a: number, b: number) => a - b);

async function recoverTonEntry(nodeId: string, walletAddress: string, userId: string) {
  const nodeRef = db.collection('lineageNodes').doc(nodeId);
  const nodeDoc = await nodeRef.get();
  if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
  const node: any = nodeDoc.data() || {};
  const gardenDoc = await db.collection('users').doc(userId).collection('garden').doc(nodeId).get();
  const locallyOwned = gardenDoc.exists && gardenDoc.data()?.protection === 'local';
  if (node.tonDnaId !== null && node.tonDnaId !== undefined) {
    if (!lineageOwnership(node, userId, { gardenCopy: gardenDoc.exists }).permissions.view) {
      throw new ApiError(403, 'lineage_access_required', 'This Telegram account does not have a copy of the minted DNA');
    }
    if (gardenDoc.exists && (gardenDoc.data()?.tonDnaId == null || gardenDoc.data()?.protection === 'local')) {
      await gardenDoc.ref.update({ tonDnaId: Number(node.tonDnaId), protection: 'minted', updatedAt: Date.now() });
    }
    return Number(node.tonDnaId);
  }
  if (!lineageOwnership(node, userId, { localGarden: locallyOwned, gardenCopy: gardenDoc.exists }).permissions.mint) {
    throw new ApiError(403, 'node_owner_required', 'Only the genotype creator or current owner can recover minted DNA');
  }
  const expectedOwner = Address.parse(walletAddress);
  const pendingOwner = node.mintPendingWalletAddress
    ? Address.parse(String(node.mintPendingWalletAddress))
    : null;
  if (!pendingOwner?.equals(expectedOwner) || !Number.isSafeInteger(Number(node.mintRecoveryStartId))) return null;
  const parentIds = Array.isArray(node.parentNodeIds) ? node.parentNodeIds : [];
  const parentDocs = parentIds.length
    ? await db.getAll(...parentIds.map((id: string) => db.collection('lineageNodes').doc(String(id))))
    : [];
  const expectedParents = parentDocs.map((doc) => Number(doc.data()?.tonDnaId)).filter(Number.isFinite).sort((a, b) => a - b);
  if (expectedParents.length !== parentIds.length) return null;
  const primaryParent = node.primaryParentNodeId
    ? parentDocs.find((doc) => doc.id === String(node.primaryParentNodeId))
    : null;
  const expectedPrimary = primaryParent ? Number(primaryParent.data()?.tonDnaId) : null;
  const expectedEffective = BigInt(`0x${String(node.effectiveContextId).replace(/^0x/, '')}`);
  const expectedOverride = node.contextOverrideId
    ? BigInt(`0x${String(node.contextOverrideId).replace(/^0x/, '')}`)
    : null;
  const contractAddress = process.env.DNA_CONTRACT_ADDRESS;
  const endpoint = process.env.TON_RPC_URL;
  if (!contractAddress || !endpoint) throw new ApiError(503, 'ton_unconfigured', 'TON ownership verification is not configured');
  const client = new TonClient({ endpoint, apiKey: process.env.TON_RPC_API_KEY });
  const contract = client.open(DnaStore.fromAddress(Address.parse(contractAddress)));
  const nextId = Number(await contract.getGetNextDnaId());
  const firstId = Math.max(0, Number(node.mintRecoveryStartId));
  if (nextId - firstId > MAX_TON_RECOVERY_SCAN) {
    throw new ApiError(409, 'mint_recovery_window_exceeded', 'Too many newer DNA records exist to recover this mint safely');
  }
  for (let upper = nextId - 1; upper >= firstId; upper -= 6) {
    const ids = Array.from({ length: Math.min(6, upper - firstId + 1) }, (_, offset) => upper - offset);
    const entries = await Promise.all(ids.map((dnaId) => contract.getGetDnaById(BigInt(dnaId))));
    for (let offset = 0; offset < entries.length; offset += 1) {
      const dnaId = ids[offset];
      const entry = entries[offset];
      if (!entry.owner.equals(expectedOwner)
        || comparableGenotypeHex(entry.dnaData) !== comparableGenotypeHex(node.genotypeHex)
        || entry.effectiveContextHash !== expectedEffective
        || entry.contextOverrideHash !== expectedOverride
        || (entry.primaryParentDnaId === null ? null : Number(entry.primaryParentDnaId)) !== expectedPrimary
        || JSON.stringify(tonParentIds(entry)) !== JSON.stringify(expectedParents)) continue;
      const claimed = await db.collection('lineageNodes').where('tonDnaId', '==', dnaId).limit(2).get();
      if (claimed.docs.some((doc) => doc.id !== nodeId)) continue;
      const attachedAt = Date.now();
      await db.runTransaction(async (tx) => {
        const [freshNode, userDoc, freshGarden] = await Promise.all([
          tx.get(nodeRef),
          tx.get(db.collection('users').doc(userId)),
          tx.get(db.collection('users').doc(userId).collection('garden').doc(nodeId)),
        ]);
        if (!freshNode.exists || !userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        if (freshNode.data()?.tonDnaId !== null && freshNode.data()?.tonDnaId !== undefined && Number(freshNode.data()?.tonDnaId) !== dnaId) {
          throw new ApiError(409, 'ton_attachment_conflict', 'The lineage node is already attached to another TON DNA');
        }
        tx.update(nodeRef, {
          tonDnaId: dnaId,
          tonOwnerAddress: walletAddress,
          tonAttachedAt: attachedAt,
          mintedByUserId: userId,
          ownerUserId: null,
          mintPendingAt: null,
          mintPendingWalletAddress: null,
          mintRecoveryStartId: null,
          updatedAt: attachedAt,
        });
        if (freshGarden.exists) tx.update(freshGarden.ref, { tonDnaId: dnaId, pollenActiveAt: attachedAt, protection: 'minted', updatedAt: attachedAt });
        tx.set(userDoc.ref, userWithWallet(userDoc, walletAddress, attachedAt));
      });
      await publishNodePreview(nodeId, dnaId).catch(() => null);
      return dnaId;
    }
  }
  if (Date.now() - Number(node.mintPendingAt || 0) < MINT_PENDING_MS) {
    throw new ApiError(409, 'mint_confirmation_pending', 'The submitted TON mint is still awaiting confirmation');
  }
  await nodeRef.update({ mintPendingAt: null, mintPendingWalletAddress: null, mintRecoveryStartId: null, updatedAt: Date.now() });
  return null;
}

async function inheritedDescendants(nodeId: string) {
  const descendants: DocumentSnapshot[] = [];
  let frontier = [nodeId];
  while (frontier.length) {
    const next: string[] = [];
    for (const parentId of frontier) {
      const children = await db.collection('lineageNodes').where('primaryParentNodeId', '==', parentId).get();
      for (const child of children.docs) {
        if (child.data().contextOverrideId) continue;
        // A minted descendant has already committed its effective hash on TON.
        // It becomes an immutable inheritance boundary for its own subtree.
        if (child.data().tonDnaId !== null && child.data().tonDnaId !== undefined) continue;
        descendants.push(child);
        next.push(child.id);
        if (descendants.length > 400) throw new ApiError(409, 'lineage_too_large', 'Context relink exceeds the safe lineage update limit');
      }
    }
    frontier = next;
  }
  return descendants;
}

async function lineageSubtree(nodeId: string) {
  const nodes: DocumentSnapshot[] = [];
  let frontier = [nodeId];
  const seen = new Set<string>();
  while (frontier.length) {
    const current = frontier.splice(0, 40).filter((id) => !seen.has(id));
    current.forEach((id) => seen.add(id));
    const currentDocs = await db.getAll(...current.map((id) => db.collection('lineageNodes').doc(id)));
    for (const doc of currentDocs) if (doc.exists) nodes.push(doc);
    if (nodes.length > MAX_SUBTREE_NODES) throw new ApiError(409, 'lineage_too_large', 'Lineage subtree exceeds the deletion limit');
    for (const id of current) {
      const children = await db.collection('lineageNodes').where('primaryParentNodeId', '==', id).limit(MAX_SUBTREE_NODES + 1).get();
      frontier.push(...children.docs.map((doc) => doc.id));
    }
  }
  return nodes;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    if (req.method === 'GET') {
      const centerId = asString(Array.isArray(req.query.nodeId) ? req.query.nodeId[0] : req.query.nodeId, 'node_id', 80);
      const nodes = await graphScope(centerId);
      if (!nodes.length) throw new ApiError(404, 'lineage_not_found', 'Lineage node not found');
      const contextIds = Array.from(new Set(nodes.map((node) => node.effectiveContextId).filter(Boolean)));
      const contextDocs = contextIds.length
        ? await db.getAll(...contextIds.map((id) => db.collection('chemicalContexts').doc(id)))
        : [];
      const contexts = Object.fromEntries(contextDocs.filter((doc) => doc.exists).map((doc) => [doc.id, {
        id: doc.id,
        name: doc.data()?.name,
        hash: doc.data()?.hash,
        stats: doc.data()?.stats || null,
      }]));
      return res.status(200).json({ centerId, nodes: await withPreviewUrls(nodes), contexts });
    }
    if (req.method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Method not allowed');

    const body = bodyObject(req);
    const action = asString(body.action, 'action', 32);
    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
    const now = Date.now();

    if (action === 'listUserLineages') {
      const userRef = db.collection('users').doc(userId);
      const [created, owned, entitlements, gardenCopies] = await Promise.all([
        db.collection('lineageNodes').where('creatorId', '==', userId).limit(240).get(),
        db.collection('lineageNodes').where('ownerUserId', '==', userId).limit(240).get(),
        userRef.collection('entitlements').limit(240).get(),
        userRef.collection('garden').limit(240).get(),
      ]);
      const acquiredIds = Array.from(new Set([
        ...entitlements.docs.map((doc) => String(doc.data()?.nodeId || doc.id)),
        ...gardenCopies.docs.map((doc) => String(doc.data()?.nodeId || doc.id)),
      ]));
      const acquired = acquiredIds.length ? await db.getAll(...acquiredIds.map((id) => db.collection('lineageNodes').doc(id))) : [];
      const locallyOwned = owned.docs.filter((doc) => doc.data()?.tonDnaId === null || doc.data()?.tonDnaId === undefined);
      const nodeMap = new Map([...created.docs, ...locallyOwned, ...acquired.filter((doc) => doc.exists)].map((doc) => [doc.id, serializeNode(doc)]));
      let ancestry = [...nodeMap.values()].map((node: any) => node.primaryParentNodeId).filter(Boolean);
      while (ancestry.length && nodeMap.size < 400) {
        const ids = Array.from(new Set(ancestry.filter((id) => !nodeMap.has(String(id))))).slice(0, 80);
        if (!ids.length) break;
        const docs = await db.getAll(...ids.map((id) => db.collection('lineageNodes').doc(String(id))));
        ancestry = [];
        for (const doc of docs) {
          if (!doc.exists) continue;
          const node: any = serializeNode(doc);
          nodeMap.set(doc.id, node);
          if (node.primaryParentNodeId) ancestry.push(node.primaryParentNodeId);
        }
      }
      const entitlementIds = new Set(entitlements.docs.map((doc) => String(doc.data()?.nodeId || doc.id)));
      const gardenByNode = new Map(gardenCopies.docs.map((doc) => [String(doc.data()?.nodeId || doc.id), doc.data() || {}]));
      const nodes = [...nodeMap.values()]
        .map((node: any) => lineageNodeForUser(node, userId, {
          entitlement: entitlementIds.has(String(node.id)),
          gardenCopy: gardenByNode.has(String(node.id)),
          localGarden: gardenByNode.get(String(node.id))?.protection === 'local',
        }))
        .sort((a: any, b: any) => Number(a.createdAt) - Number(b.createdAt));
      const contextIds = Array.from(new Set(nodes.map((node: any) => node.effectiveContextId).filter(Boolean)));
      const contextDocs = contextIds.length ? await db.getAll(...contextIds.map((id) => db.collection('chemicalContexts').doc(String(id)))) : [];
      const contexts = Object.fromEntries(contextDocs.filter((doc) => doc.exists).map((doc) => [doc.id, { id: doc.id, ...doc.data() }]));
      return res.status(200).json({ nodes: await withPreviewUrls(nodes), contexts });
    }

    if (action === 'listGarden') {
      const userRef = db.collection('users').doc(userId);
      const stateRef = userRef.collection('gardenState').doc('config');
      const [garden, userDoc, stateDoc] = await Promise.all([userRef.collection('garden')
        .orderBy('updatedAt', 'desc')
        .limit(120)
        .get(), userRef.get(), stateRef.get()]);
      const items = await withPreviewUrls(garden.docs.map(serializeGarden).filter((item) => item.status !== 'superseded'));
      await Promise.all(garden.docs
        .filter((doc) => doc.data()?.bakedMesh || doc.data()?.specimen?.relaxation || doc.data()?.specimen?.bakedMesh)
        .map((doc) => doc.ref.set(serverGardenRecord(doc.data() || {}))));
      const assignedCount = items.reduce((count, item) => Math.max(count, Number(item.slotIndex) + 1 || 0), 0);
      const slots = Object.fromEntries(items
        .filter((item) => item.slotIndex !== null && item.slotIndex !== undefined)
        .map((item) => [String(item.slotIndex), item.nodeId]));
      const legacyCount = userDoc.data()?.gardenSpotCount === undefined ? 2 : Number(userDoc.data()?.gardenSpotCount);
      const spotCount = Math.max(1, assignedCount, Math.floor(Number(stateDoc.data()?.spotCount) || legacyCount || 1));
      if (!stateDoc.exists || !stateDoc.data()?.slots) await stateRef.set({ spotCount, slots, createdAt: stateDoc.data()?.createdAt || now, updatedAt: now }, { merge: true });
      return res.status(200).json({
        items,
        spotCount,
        spotPrice: ECONOMY.gardenSpotCoins,
        placementRevision: Math.max(0, Math.floor(Number(stateDoc.data()?.placementRevision) || 0)),
      });
    }

    if (action === 'buyGardenSpot') {
      const userRef = db.collection('users').doc(userId);
      const stateRef = userRef.collection('gardenState').doc('config');
      let result: any = null;
      await db.runTransaction(async (tx) => {
        const [userDoc, stateDoc] = await Promise.all([tx.get(userRef), tx.get(stateRef)]);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        const user: any = rollUserRecord(userDoc.data() || {}, now);
        const coins = Math.max(0, Math.floor(Number(user.coins) || 0));
        if (coins < ECONOMY.gardenSpotCoins) throw new ApiError(409, 'insufficient_coins', 'Not enough coins for another Garden spot');
        const currentCount = Math.max(1, Math.floor(Number(stateDoc.data()?.spotCount) || Number(user.gardenSpotCount) || 1));
        const spotCount = currentCount + 1;
        user.coins = coins - ECONOMY.gardenSpotCoins;
        user.gardenSpotCount = spotCount;
        bumpUserRevision(user);
        tx.set(userRef, user);
        tx.set(stateRef, { spotCount, createdAt: stateDoc.data()?.createdAt || now, updatedAt: now }, { merge: true });
        result = { spotCount, spotPrice: ECONOMY.gardenSpotCoins, coins: user.coins, user: userSnapshot(user, now) };
      });
      return res.status(200).json(result);
    }

    if (action === 'setGardenSlot') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const rawSlot = payload.slotIndex;
      const slotIndex = rawSlot === null || rawSlot === undefined ? null : asInteger(rawSlot, 0, 999);
      const userRef = db.collection('users').doc(userId);
      const stateRef = userRef.collection('gardenState').doc('config');
      const gardenRef = userRef.collection('garden').doc(nodeId);
      const occupants = slotIndex === null ? null : await userRef.collection('garden').where('slotIndex', '==', slotIndex).limit(2).get();
      let lastGrowthAt: number | null = null;
      let placementRevision = 0;
      await db.runTransaction(async (tx) => {
        const [userDoc, stateDoc, gardenDoc] = await Promise.all([tx.get(userRef), tx.get(stateRef), tx.get(gardenRef)]);
        if (!gardenDoc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Stored flower not found');
        const spotCount = Math.max(1, Math.floor(Number(stateDoc.data()?.spotCount) || Number(userDoc.data()?.gardenSpotCount) || 1));
        if (slotIndex !== null && slotIndex >= spotCount) throw new ApiError(409, 'garden_spot_required', 'Buy this Garden spot first');
        const slots: Record<string, string> = { ...(stateDoc.data()?.slots || {}) };
        for (const [key, occupantId] of Object.entries(slots)) if (occupantId === nodeId) delete slots[key];
        const displacedId = slotIndex === null ? null : slots[String(slotIndex)] || occupants?.docs.find((occupant) => occupant.id !== nodeId)?.id || null;
        if (displacedId && displacedId !== nodeId) {
          const displaced = await tx.get(userRef.collection('garden').doc(displacedId));
          if (displaced.exists) tx.update(displaced.ref, { slotIndex: null, updatedAt: now });
        }
        if (slotIndex !== null) slots[String(slotIndex)] = nodeId;
        lastGrowthAt = slotIndex === null ? null : (Number(gardenDoc.data()?.lastGrowthAt) || now);
        placementRevision = Math.max(0, Math.floor(Number(stateDoc.data()?.placementRevision) || 0)) + 1;
        tx.update(gardenRef, {
          slotIndex,
          lastGrowthAt,
          updatedAt: now,
        });
        tx.set(stateRef, { spotCount, slots, placementRevision, updatedAt: now }, { merge: true });
      });
      return res.status(200).json({ nodeId, slotIndex, lastGrowthAt, placementRevision, updatedAt: now });
    }

    if (action === 'saveGarden') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      let specimen: any = null;
      if (payload.specimen) {
        try {
          specimen = toServerSpecimenRecord(payload.specimen);
        } catch (error) {
          throw new ApiError(400, 'invalid_specimen', error instanceof Error ? error.message : 'Specimen snapshot is invalid');
        }
      }
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const userRef = db.collection('users').doc(userId);
      const entitlementRef = userRef.collection('entitlements').doc(nodeId);
      const gardenRef = userRef.collection('garden').doc(nodeId);
      const stateRef = userRef.collection('gardenState').doc('config');
      const [nodeDoc, entitlementDoc, existingGardenDoc] = await Promise.all([nodeRef.get(), entitlementRef.get(), gardenRef.get()]);
      if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
      const node: any = nodeDoc.data() || {};
      const ownership = lineageOwnership(node, userId, {
        entitlement: entitlementDoc.exists,
        gardenCopy: existingGardenDoc.exists,
        localGarden: existingGardenDoc.data()?.protection === 'local',
      });
      if (!ownership.permissions.place) {
        throw new ApiError(403, 'lineage_access_required', 'Lineage access is required');
      }
      const protection = gardenProtectionFor(node, userId, {
        entitlement: entitlementDoc.exists,
        gardenCopy: existingGardenDoc.exists,
        localGarden: existingGardenDoc.data()?.protection === 'local',
      });
      const existingRecord = serverGardenRecord(existingGardenDoc.data() || {});
      let placementRevision = 0;
      let record: any = {
        nodeId,
        rootNodeId: String(node.rootNodeId || node.id || nodeId),
        primaryParentNodeId: node.primaryParentNodeId || null,
        generation: Math.max(0, Number(node.generation) || 0),
        genotypeHash: String(node.genotypeHash || ''),
        tonDnaId: node.tonDnaId ?? null,
        protection,
        status: 'active',
        age: existingGardenDoc.exists ? existingRecord.gardenAge : Math.max(0, Math.floor(Number(payload.age) || 0)),
        cellCount: Math.max(0, Math.floor(Number(payload.cellCount) || specimen?.biology?.cells?.length || 0)),
        targetAge: Math.max(existingRecord.targetAge || 0, Math.max(0, Math.floor(Number(payload.age) || specimen?.biology?.age || 0))),
        gardenAge: existingGardenDoc.exists ? existingRecord.gardenAge : Math.max(0, Math.floor(Number(payload.age) || specimen?.biology?.age || 0)),
        targetSpecimen: specimen || existingRecord.targetSpecimen,
        gardenSpecimen: existingGardenDoc.exists ? existingRecord.gardenSpecimen : specimen,
        growthInitialized: existingGardenDoc.exists ? existingRecord.growthInitialized : false,
        growthRevision: existingRecord.growthRevision || 0,
        pendingPollen: existingRecord.pendingPollen || 0,
        pendingSeeds: existingRecord.pendingSeeds || 0,
        preview: node.preview || existingRecord.preview || null,
        lastGrowthAt: existingGardenDoc.data()?.lastGrowthAt || null,
        slotIndex: existingGardenDoc.data()?.slotIndex ?? null,
        createdAt: now,
        updatedAt: now,
      };
      await db.runTransaction(async (tx) => {
        const [existing, stateDoc] = await Promise.all([tx.get(gardenRef), tx.get(stateRef)]);
        placementRevision = Math.max(0, Math.floor(Number(stateDoc.data()?.placementRevision) || 0));
        let inheritedSlot = existing.data()?.slotIndex ?? null;
        if (node.primaryParentNodeId) {
          const parentGardenRef = db.collection('users').doc(userId).collection('garden').doc(String(node.primaryParentNodeId));
          const parentGarden = await tx.get(parentGardenRef);
          if (parentGarden.exists) {
            inheritedSlot ??= parentGarden.data()?.slotIndex ?? null;
            tx.update(parentGardenRef, { status: 'superseded', slotIndex: null, updatedAt: now });
          }
        }
        record = { ...record, slotIndex: inheritedSlot, createdAt: existing.data()?.createdAt || now };
        tx.set(gardenRef, record);
        if (inheritedSlot !== null) {
          const slots: Record<string, string> = { ...(stateDoc.data()?.slots || {}) };
          for (const [key, occupantId] of Object.entries(slots)) if (occupantId === nodeId || occupantId === node.primaryParentNodeId) delete slots[key];
          slots[String(inheritedSlot)] = nodeId;
          placementRevision += 1;
          tx.set(stateRef, {
            slots,
            placementRevision,
            updatedAt: now,
          }, { merge: true });
        }
      });
      return res.status(200).json({ item: serverGardenRecord(record), placementRevision });
    }

    if (action === 'initializeGardenGrowth') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      let specimen: any;
      try { specimen = toServerSpecimenRecord(payload.specimen); }
      catch (error) { throw new ApiError(400, 'invalid_specimen', error instanceof Error ? error.message : 'Specimen snapshot is invalid'); }
      if (Number(specimen.biology.age) !== 0) throw new ApiError(400, 'garden_seed_age', 'Garden growth must initialize at age zero');
      const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
      let result: any = null;
      await db.runTransaction(async (tx) => {
        const doc = await tx.get(gardenRef);
        if (!doc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Garden flower not found');
        const current = serverGardenRecord(doc.data() || {});
        if (doc.data()?.growthInitialized) { result = current; return; }
        result = {
          ...doc.data(),
          gardenSpecimen: specimen,
          gardenAge: 0,
          age: 0,
          cellCount: specimen.biology.cells.length,
          growthInitialized: true,
          growthRevision: current.growthRevision + 1,
          lastGrowthAt: doc.data()?.slotIndex == null ? null : now,
          updatedAt: now,
        };
        tx.update(gardenRef, result);
      });
      return res.status(200).json({ item: serverGardenRecord(result) });
    }

    if (action === 'resetGardenPlacement') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      let specimen: any;
      try { specimen = toServerSpecimenRecord(payload.specimen); }
      catch (error) { throw new ApiError(400, 'invalid_specimen', error instanceof Error ? error.message : 'Specimen snapshot is invalid'); }
      if (Number(specimen.biology.age) !== 0) throw new ApiError(400, 'garden_seed_age', 'Removed Garden growth must reset to age zero');
      const userRef = db.collection('users').doc(userId);
      const gardenRef = userRef.collection('garden').doc(nodeId);
      const stateRef = userRef.collection('gardenState').doc('config');
      let result: any = null;
      let placementRevision = 0;
      await db.runTransaction(async (tx) => {
        const [doc, stateDoc] = await Promise.all([tx.get(gardenRef), tx.get(stateRef)]);
        if (!doc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Garden flower not found');
        const current = serverGardenRecord(doc.data() || {});
        result = {
          ...doc.data(),
          slotIndex: null,
          gardenSpecimen: specimen,
          gardenAge: 0,
          age: 0,
          cellCount: specimen.biology.cells.length,
          growthInitialized: true,
          growthRevision: current.growthRevision + 1,
          pendingPollen: 0,
          pendingSeeds: 0,
          lastGrowthAt: null,
          updatedAt: now,
        };
        tx.update(gardenRef, result);
        const slots: Record<string, string> = { ...(stateDoc.data()?.slots || {}) };
        for (const [key, occupantId] of Object.entries(slots)) if (occupantId === nodeId) delete slots[key];
        placementRevision = Math.max(0, Math.floor(Number(stateDoc.data()?.placementRevision) || 0)) + 1;
        tx.set(stateRef, { slots, placementRevision, updatedAt: now }, { merge: true });
      });
      return res.status(200).json({ item: serverGardenRecord(result), placementRevision });
    }

    if (action === 'checkpointGardenGrowth') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const revision = asInteger(payload.revision, 0, Number.MAX_SAFE_INTEGER);
      const steps = asInteger(payload.steps, 1, 10_000);
      const pollen = asInteger(payload.pollen, 0, 1_000_000, 0);
      const seeds = asInteger(payload.seeds, 0, 1_000_000, 0);
      let specimen: any;
      try { specimen = toServerSpecimenRecord(payload.specimen); }
      catch (error) { throw new ApiError(400, 'invalid_specimen', error instanceof Error ? error.message : 'Specimen snapshot is invalid'); }
      const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      let result: any = null;
      await db.runTransaction(async (tx) => {
        const [doc, nodeDoc] = await Promise.all([tx.get(gardenRef), tx.get(nodeRef)]);
        if (!doc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Garden flower not found');
        if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
        const current = serverGardenRecord(doc.data() || {});
        if (current.growthRevision !== revision) throw new ApiError(409, 'garden_revision_conflict', 'Garden flower changed on another device');
        if (doc.data()?.slotIndex == null || doc.data()?.status !== 'active' || !doc.data()?.lastGrowthAt) throw new ApiError(409, 'garden_growth_paused', 'Garden flower is not actively placed');
        const due = Math.floor((now - Number(doc.data()?.lastGrowthAt)) / GARDEN_STEP_MS);
        const allowed = Math.min(due, Math.max(0, current.targetAge - current.gardenAge));
        if (steps > allowed || Number(specimen.biology.age) !== current.gardenAge + steps) throw new ApiError(409, 'garden_growth_ahead', 'Garden growth exceeds elapsed time or target age');
        const previousBiology = current.gardenSpecimen?.biology || {};
        const pollenDelta = Number(specimen.biology.nextParticleId || 0) - Number(previousBiology.nextParticleId || 0);
        const seedDelta = Number(specimen.biology.nextSeedId || 0) - Number(previousBiology.nextSeedId || 0);
        const cellStepBound = Math.max(previousBiology.cells?.length || 0, specimen.biology.cells.length) * steps;
        if (pollenDelta !== pollen || seedDelta !== seeds || pollen > cellStepBound * 3 || seeds > cellStepBound) {
          throw new ApiError(409, 'garden_yield_mismatch', 'Garden yield does not match the biological checkpoint');
        }
        const tonDnaId = nodeDoc.data()?.tonDnaId ?? null;
        const tonAttachedAt = Number(nodeDoc.data()?.tonAttachedAt) || 0;
        const pollenActive = tonDnaId !== null && (!tonAttachedAt || tonAttachedAt <= Number(doc.data()?.lastGrowthAt));
        const creditedPollen = pollenActive ? pollen : 0;
        result = {
          ...doc.data(),
          gardenSpecimen: specimen,
          gardenAge: current.gardenAge + steps,
          age: current.gardenAge + steps,
          cellCount: specimen.biology.cells.length,
          pendingPollen: pollenActive ? current.pendingPollen + creditedPollen : 0,
          pendingSeeds: current.pendingSeeds + seeds,
          tonDnaId,
          growthRevision: revision + 1,
          lastGrowthAt: Number(doc.data()?.lastGrowthAt) + steps * GARDEN_STEP_MS,
          updatedAt: now,
        };
        tx.update(gardenRef, result);
      });
      return res.status(200).json({ item: serverGardenRecord(result) });
    }

    if (action === 'setGardenStatus') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const status = asString(payload.status, 'garden_status', 16);
      if (!['active', 'archived'].includes(status)) throw new ApiError(400, 'invalid_garden_status', 'Garden status is invalid');
      const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
      const gardenDoc = await gardenRef.get();
      if (!gardenDoc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Garden flower not found');
      if (gardenDoc.data()?.protection === 'local') {
        throw new ApiError(409, 'archive_protected_only', 'Only minted or acquired flowers are archived; local flowers can be deleted');
      }
      await gardenRef.update({ status, updatedAt: now });
      return res.status(200).json({ item: { nodeId, ...serverGardenRecord(gardenDoc.data() || {}), status, updatedAt: now } });
    }

    if (action === 'previewDeleteSubtree' || action === 'deleteLocalSubtree') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const subtree = await lineageSubtree(nodeId);
      if (!subtree.length) throw new ApiError(404, 'lineage_not_found', 'Lineage node not found');
      const rows = subtree.map((doc) => ({ id: doc.id, ...doc.data() }));
      const userRef = db.collection('users').doc(userId);
      const gardenRefs = rows.map((node: any) => userRef.collection('garden').doc(node.id));
      const gardenEvidence = await db.getAll(...gardenRefs);
      const blockers = rows.filter((node: any, index: number) => !lineageOwnership(node, userId, {
        gardenCopy: gardenEvidence[index]?.exists,
        localGarden: gardenEvidence[index]?.data()?.protection === 'local',
      }).permissions.delete);
      const token = crypto.createHash('sha256').update(rows
        .map((node: any) => `${node.id}:${node.updatedAt || node.createdAt || 0}:${node.childCount || 0}`)
        .sort().join('|')).digest('hex');
      const preview = {
        nodeId,
        parentNodeId: rows.find((node: any) => node.id === nodeId)?.primaryParentNodeId || null,
        nodes: rows.map((node: any) => ({ id: node.id, generation: Number(node.generation) || 0, tonDnaId: node.tonDnaId ?? null })),
        blockers: blockers.map((node: any) => ({ id: node.id, generation: Number(node.generation) || 0 })),
        token,
      };
      if (action === 'previewDeleteSubtree') return res.status(200).json(preview);
      if (blockers.length) throw new ApiError(409, 'lineage_subtree_protected', 'The subtree contains minted, acquired, or non-owned flowers');
      if (asString(payload.token, 'deletion_token', 64) !== token) throw new ApiError(409, 'lineage_subtree_changed', 'The lineage changed; review deletion again');
      const root: any = rows.find((node: any) => node.id === nodeId);
      const parentRef = root.primaryParentNodeId ? db.collection('lineageNodes').doc(String(root.primaryParentNodeId)) : null;
      const stateRef = userRef.collection('gardenState').doc('config');
      const parentGardenRef = root.primaryParentNodeId ? userRef.collection('garden').doc(String(root.primaryParentNodeId)) : null;
      let placementRevision = 0;
      await db.runTransaction(async (tx) => {
        const [freshNodes, freshGarden, parent, parentGarden, stateDoc] = await Promise.all([
          Promise.all(subtree.map((doc) => tx.get(doc.ref))),
          Promise.all(gardenRefs.map((ref) => tx.get(ref))),
          parentRef ? tx.get(parentRef) : Promise.resolve(null),
          parentGardenRef ? tx.get(parentGardenRef) : Promise.resolve(null),
          tx.get(stateRef),
        ]);
        const freshToken = crypto.createHash('sha256').update(freshNodes.map((doc) => {
          const node: any = doc.data() || {};
          return `${doc.id}:${node.updatedAt || node.createdAt || 0}:${node.childCount || 0}`;
        }).sort().join('|')).digest('hex');
        if (freshNodes.some((doc) => !doc.exists) || freshToken !== token) throw new ApiError(409, 'lineage_subtree_changed', 'The lineage changed; review deletion again');
        freshNodes.forEach((doc) => tx.delete(doc.ref));
        freshGarden.forEach((doc) => { if (doc.exists) tx.delete(doc.ref); });
        if (parentRef && parent?.exists) tx.update(parentRef, { childCount: Math.max(0, Number(parent.data()?.childCount || 0) - 1), updatedAt: now });
        const inheritedSlot = freshGarden.map((doc) => doc.data()?.slotIndex).find((slot) => slot !== null && slot !== undefined) ?? null;
        if (parentGardenRef && parentGarden?.exists) tx.update(parentGardenRef, { status: 'active', slotIndex: inheritedSlot, updatedAt: now });
        const deletedIds = new Set(rows.map((node: any) => String(node.id)));
        const slots: Record<string, string> = { ...(stateDoc.data()?.slots || {}) };
        for (const [key, occupantId] of Object.entries(slots)) if (deletedIds.has(String(occupantId))) delete slots[key];
        if (inheritedSlot !== null && parentGardenRef && parentGarden?.exists) slots[String(inheritedSlot)] = parentGardenRef.id;
        placementRevision = Math.max(0, Math.floor(Number(stateDoc.data()?.placementRevision) || 0)) + 1;
        tx.set(stateRef, {
          slots,
          placementRevision,
          updatedAt: now,
        }, { merge: true });
      });
      return res.status(200).json({ ...preview, deleted: true, placementRevision });
    }

    if (action === 'deleteGarden') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const userRef = db.collection('users').doc(userId);
      const gardenRef = userRef.collection('garden').doc(nodeId);
      const stateRef = userRef.collection('gardenState').doc('config');
      let placementRevision = 0;
      await db.runTransaction(async (tx) => {
        const [nodeDoc, gardenDoc, stateDoc] = await Promise.all([tx.get(nodeRef), tx.get(gardenRef), tx.get(stateRef)]);
        if (!nodeDoc.exists || !gardenDoc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Garden flower not found');
        const node: any = nodeDoc.data() || {};
        if (gardenDoc.data()?.protection !== 'local' || !lineageOwnership(node, userId, { localGarden: true, gardenCopy: true }).permissions.delete) {
          throw new ApiError(409, 'garden_flower_protected', 'Minted or acquired flowers cannot be deleted');
        }
        if (Math.max(0, Number(node.childCount) || 0) > 0) {
          throw new ApiError(409, 'lineage_tip_required', 'Only the last flower in a lineage can be deleted');
        }
        tx.delete(gardenRef);
        tx.delete(nodeRef);
        if (node.primaryParentNodeId) {
          const parentRef = db.collection('lineageNodes').doc(String(node.primaryParentNodeId));
          const parentGardenRef = userRef.collection('garden').doc(String(node.primaryParentNodeId));
          const [parentDoc, parentGarden] = await Promise.all([tx.get(parentRef), tx.get(parentGardenRef)]);
          if (parentDoc.exists) tx.update(parentRef, { childCount: Math.max(0, (Number(parentDoc.data()?.childCount) || 0) - 1), updatedAt: now });
          if (parentGarden.exists) tx.update(parentGardenRef, { status: 'active', slotIndex: gardenDoc.data()?.slotIndex ?? null, updatedAt: now });
        }
        const slots: Record<string, string> = { ...(stateDoc.data()?.slots || {}) };
        for (const [key, occupantId] of Object.entries(slots)) if (occupantId === nodeId) {
          if (node.primaryParentNodeId) slots[key] = String(node.primaryParentNodeId);
          else delete slots[key];
        }
        placementRevision = Math.max(0, Math.floor(Number(stateDoc.data()?.placementRevision) || 0)) + 1;
        tx.set(stateRef, {
          slots,
          placementRevision,
          updatedAt: now,
        }, { merge: true });
      });
      return res.status(200).json({ nodeId, deleted: true, placementRevision });
    }

    if (action === 'saveContext') {
      const source = validateContextSource(payload.source);
      const hash = sha256Json(source);
      const contextRef = db.collection('chemicalContexts').doc(hash);
      await contextRef.set({
        id: hash,
        hash,
        ownerId: userId,
        name: String(payload.name || `Context ${hash.slice(0, 6)}`).slice(0, 64),
        source,
        stats: payload.stats && typeof payload.stats === 'object' ? payload.stats : null,
        createdAt: now,
      }, { merge: true });
      return res.status(200).json({ contextId: hash, hash, hashUint256: BigInt(`0x${hash}`).toString() });
    }

    if (action === 'claimLocalNode') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const retainedGenotype = comparableGenotypeHex(payload.genotypeHex);
      const keyHash = ownershipKeyHash(payload.ownershipKey);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
      let claimed: any = null;
      await db.runTransaction(async (tx) => {
        const [nodeDoc, gardenDoc] = await Promise.all([tx.get(nodeRef), tx.get(gardenRef)]);
        if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Retained Lab flower is not persisted yet');
        const node: any = nodeDoc.data() || {};
        if (node.tonDnaId !== null && node.tonDnaId !== undefined) {
          throw new ApiError(409, 'minted_ownership_immutable', 'Minted DNA ownership must be verified from TON');
        }
        const persistedGenotype = comparableGenotypeHex(node.genotypeHex);
        const ownsLegacyNode = lineageOwnership(node, userId, {
          gardenCopy: gardenDoc.exists,
          localGarden: gardenDoc.exists && gardenDoc.data()?.protection === 'local',
        }).permissions.delete;
        if (node.ownershipKeyHash && node.ownershipKeyHash !== keyHash && !ownsLegacyNode) {
          throw new ApiError(403, 'node_owner_required', 'This retained Lab copy does not hold the node ownership key');
        }
        if (!node.ownershipKeyHash && !ownsLegacyNode && (!retainedGenotype || persistedGenotype !== retainedGenotype)) {
          throw new ApiError(409, 'genotype_mismatch', 'Retained Lab genotype does not match the persisted node');
        }
        const genotypeHex = !node.ownershipKeyHash && ownsLegacyNode && retainedGenotype
          ? retainedGenotype
          : (persistedGenotype || retainedGenotype);
        if (!genotypeHex) throw new ApiError(409, 'genotype_missing', 'Persisted lineage genotype is missing');
        tx.update(nodeRef, {
          creatorId: node.creatorId || userId,
          ownerUserId: userId,
          ownershipKeyHash: ownsLegacyNode ? keyHash : (node.ownershipKeyHash || keyHash),
          genotypeHex,
          genotypeHash: crypto.createHash('sha256').update(genotypeHex).digest('hex'),
          updatedAt: now,
        });
        claimed = {
          id: nodeDoc.id,
          ...node,
          creatorId: node.creatorId || userId,
          ownerUserId: userId,
          genotypeHex,
          genotypeHash: crypto.createHash('sha256').update(genotypeHex).digest('hex'),
          canManage: true,
          updatedAt: now,
        };
      });
      return res.status(200).json({ node: claimed });
    }

    if (action === 'saveNode') {
      const genotypeHex = comparableGenotypeHex(payload.genotypeHex);
      if (!genotypeHex) throw new ApiError(400, 'invalid_genotype', 'Genotype is missing');
      const parentNodeIds: string[] = Array.isArray(payload.parentNodeIds)
        ? Array.from(new Set<string>(payload.parentNodeIds.map((id: unknown) => asString(id, 'parent_id', 80) as string))).slice(0, 2)
        : [];
      const primaryParentNodeId = payload.primaryParentNodeId
        ? asString(payload.primaryParentNodeId, 'primary_parent_id', 80)
        : null;
      const contextOverrideId = payload.contextOverrideId
        ? asString(payload.contextOverrideId, 'context_override_id', 64)
        : null;
      const keyHash = ownershipKeyHash(payload.ownershipKey);
      if (parentNodeIds.length && (!primaryParentNodeId || !parentNodeIds.includes(primaryParentNodeId))) {
        throw new ApiError(400, 'invalid_primary_parent', 'Primary parent must be in the parent set');
      }
      if (!parentNodeIds.length && !contextOverrideId) {
        throw new ApiError(400, 'root_context_required', 'Root lineage node requires a chemical context');
      }

      const requestedNodeId = payload.nodeId ? asString(payload.nodeId, 'node_id', 80) : crypto.randomUUID();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedNodeId)) {
        throw new ApiError(400, 'invalid_node_id', 'Node id must be a UUID v4');
      }
      let nodeId = requestedNodeId;
      let nodeRef = db.collection('lineageNodes').doc(nodeId);
      let replacesNodeId: string | null = null;
      if (payload.reconcileLocal !== false) {
        const existingDoc = await nodeRef.get();
        if (existingDoc.exists) {
          const existing: any = existingDoc.data() || {};
          const holdsKey = Boolean(existing.ownershipKeyHash && existing.ownershipKeyHash === keyHash);
          const ownsExisting = lineageOwnership(existing, userId).permissions.delete;
          const isMinted = existing.tonDnaId !== null && existing.tonDnaId !== undefined;
          if (isMinted && comparableGenotypeHex(existing.genotypeHex) === genotypeHex) {
            const [entitlement, gardenCopy] = await Promise.all([
              db.collection('users').doc(userId).collection('entitlements').doc(requestedNodeId).get(),
              db.collection('users').doc(userId).collection('garden').doc(requestedNodeId).get(),
            ]);
            const ownership = lineageOwnership(existing, userId, {
              entitlement: entitlement.exists,
              gardenCopy: gardenCopy.exists,
            });
            if (ownership.permissions.view) {
              return res.status(200).json({ node: { id: existingDoc.id, ...existing }, canonicalized: true, replacesNodeId: null });
            }
          }
          const existingGenotype = comparableGenotypeHex(existing.genotypeHex);
          const staleKeylessGenotype = !isMinted && !existing.ownershipKeyHash && existingGenotype && existingGenotype !== genotypeHex;
          if (isMinted || (!ownsExisting && !holdsKey) || staleKeylessGenotype) {
            replacesNodeId = requestedNodeId;
            nodeId = crypto.randomUUID();
            nodeRef = db.collection('lineageNodes').doc(nodeId);
          }
        }
      }
      const parentRefs = parentNodeIds.map((id) => db.collection('lineageNodes').doc(id));
      const entitlementRefs = parentNodeIds.map((id) => db.collection('users').doc(userId).collection('entitlements').doc(id));
      const parentGardenRefs = parentNodeIds.map((id) => db.collection('users').doc(userId).collection('garden').doc(id));
      const contextRef = contextOverrideId ? db.collection('chemicalContexts').doc(contextOverrideId) : null;
      const created = await db.runTransaction(async (tx) => {
        const [existingNode, parents, entitlements, gardenCopies, contextDoc] = await Promise.all([
          tx.get(nodeRef),
          Promise.all(parentRefs.map((ref) => tx.get(ref))),
          Promise.all(entitlementRefs.map((ref) => tx.get(ref))),
          Promise.all(parentGardenRefs.map((ref) => tx.get(ref))),
          contextRef ? tx.get(contextRef) : Promise.resolve(null),
        ]);
        let existing: any = null;
        let retainedGenotype = genotypeHex;
        if (existingNode.exists) {
          existing = existingNode.data() || {};
          if (existing.tonDnaId !== null && existing.tonDnaId !== undefined) {
            throw new ApiError(409, 'minted_node_immutable', 'Minted DNA is a shared canonical node and cannot be re-saved as a local genotype');
          }
          const hasOwnershipKey = Boolean(existing.ownershipKeyHash && existing.ownershipKeyHash === keyHash);
          const metadataOwnership = lineageOwnership(existing, userId);
          const ownership = lineageOwnership(existing, userId, { ownershipKey: hasOwnershipKey });
          if (!ownership.permissions.delete) throw new ApiError(409, 'node_id_conflict', 'Lineage node id is already owned by another user');
          if (existing.ownershipKeyHash && existing.ownershipKeyHash !== keyHash && !metadataOwnership.permissions.delete) {
            throw new ApiError(409, 'node_id_conflict', 'Lineage node ownership key does not match');
          }
          const persistedGenotype = comparableGenotypeHex(existingNode.data()?.genotypeHex);
          if (!existingNode.data()?.ownershipKeyHash && persistedGenotype !== genotypeHex) {
            throw new ApiError(409, 'genotype_mismatch', 'Retained Lab genotype does not match the persisted node');
          }
          retainedGenotype = persistedGenotype || genotypeHex;
        }
        if (parents.some((doc) => !doc.exists)) throw new ApiError(404, 'parent_not_found', 'Parent lineage node not found');
        parents.forEach((doc, index) => {
          const parent: any = doc.data() || {};
          const entitled = entitlements[index]?.exists;
          const retainedCopy = gardenCopies[index]?.exists;
          const ownership = lineageOwnership(parent, userId, { entitlement: entitled, gardenCopy: retainedCopy });
          if (!ownership.permissions.extend) {
            throw new ApiError(403, 'lineage_access_required', 'Acquire lineage access before branching from this node');
          }
        });
        if (contextRef && !contextDoc?.exists) throw new ApiError(404, 'context_not_found', 'Chemical context not found');

        const primary: any = primaryParentNodeId
          ? parents[parentNodeIds.indexOf(primaryParentNodeId)]?.data()
          : null;
        if (parents.length > 1 && !contextOverrideId) {
          const contexts = new Set(parents.map((doc) => doc.data()?.effectiveContextId));
          if (contexts.size > 1) throw new ApiError(400, 'mixed_context_override_required', 'Mixed parent contexts require an override');
        }
        const effectiveContextId = contextOverrideId || primary?.effectiveContextId;
        if (!effectiveContextId) throw new ApiError(400, 'effective_context_required', 'Unable to resolve chemical context');
        const rootNodeId = primary?.rootNodeId || nodeId;
        const generation = primary ? Math.max(0, Number(primary.generation) || 0) + 1 : 0;
        const genotypeHash = crypto.createHash('sha256').update(retainedGenotype).digest('hex');
        if (existingNode.exists) {
          const previousParentNodeIds: string[] = Array.isArray(existing.parentNodeIds)
            ? Array.from(new Set<string>(existing.parentNodeIds.map((id: unknown) => String(id))))
            : [];
          const previousParents = new Set(previousParentNodeIds);
          const nextParents = new Set(parentNodeIds);
          const removedParentIds = previousParentNodeIds.filter((id) => !nextParents.has(id));
          const addedParentIds = parentNodeIds.filter((id) => !previousParents.has(id));
          const removedParents = await Promise.all(removedParentIds.map((id) => tx.get(db.collection('lineageNodes').doc(id))));
          tx.update(nodeRef, {
            ownerUserId: userId,
            ownershipKeyHash: keyHash,
            genotypeHex: retainedGenotype,
            genotypeHash,
            parentNodeIds,
            primaryParentNodeId,
            rootNodeId,
            generation,
            contextOverrideId,
            effectiveContextId,
            updatedAt: now,
          });
          removedParents.forEach((parent) => {
            if (parent.exists) tx.update(parent.ref, { childCount: Math.max(0, Number(parent.data()?.childCount) || 0) - 1, updatedAt: now });
          });
          parents.forEach((parent, index) => {
            if (addedParentIds.includes(parentNodeIds[index])) {
              tx.update(parent.ref, { childCount: Math.max(0, Number(parent.data()?.childCount) || 0) + 1, updatedAt: now });
            }
          });
          return {
            id: existingNode.id,
            ...existing,
            ownerUserId: userId,
            ownershipKeyHash: keyHash,
            genotypeHex: retainedGenotype,
            genotypeHash,
            parentNodeIds,
            primaryParentNodeId,
            rootNodeId,
            generation,
            contextOverrideId,
            effectiveContextId,
            updatedAt: now,
          };
        }
        const node = {
          id: nodeId,
          genotypeHex: retainedGenotype,
          genotypeHash,
          parentNodeIds,
          primaryParentNodeId,
          rootNodeId,
          generation,
          contextOverrideId,
          effectiveContextId,
          creatorId: userId,
          ownerUserId: userId,
          ownershipKeyHash: keyHash,
          source: ['generated', 'mutation', 'context', 'acquired', 'crossover'].includes(payload.source) ? payload.source : 'mutation',
          tonDnaId: null,
          tonOwnerAddress: null,
          tonPriceNano: '0',
          isForSale: false,
        purchaseCount: 0,
          accessCount: 0,
          bidCount: 0,
          childCount: 0,
          createdAt: now,
        updatedAt: now,
      };
        tx.create(nodeRef, node);
        for (const parent of parents) {
          tx.update(parent.ref, { childCount: Math.max(0, Number(parent.data()?.childCount) || 0) + 1, updatedAt: now });
        }
        return node;
      });
      if (replacesNodeId) {
        const oldGardenRef = db.collection('users').doc(userId).collection('garden').doc(replacesNodeId);
        const newGardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
        await db.runTransaction(async (tx) => {
          const [oldGarden, newGarden] = await Promise.all([tx.get(oldGardenRef), tx.get(newGardenRef)]);
          if (!oldGarden.exists || newGarden.exists) return;
          const garden = oldGarden.data() || {};
          tx.set(newGardenRef, {
            ...garden,
            nodeId,
            rootNodeId: created.rootNodeId,
            primaryParentNodeId: created.primaryParentNodeId,
            generation: created.generation,
            genotypeHash: created.genotypeHash,
            tonDnaId: null,
            protection: 'local',
            updatedAt: now,
          });
          tx.delete(oldGardenRef);
        });
      }
      return res.status(200).json({ node: created, replacesNodeId });
    }

    if (action === 'setContext') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const contextId = asString(payload.contextId, 'context_id', 64);
      const keyHash = ownershipKeyHash(payload.ownershipKey);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const contextRef = db.collection('chemicalContexts').doc(contextId);
      const descendants = await inheritedDescendants(nodeId);
      const descendantRefs = descendants.map((doc) => doc.ref);
      const updated = await db.runTransaction(async (tx) => {
        const [nodeDoc, contextDoc, ...freshDescendants] = await Promise.all([
          tx.get(nodeRef),
          tx.get(contextRef),
          ...descendantRefs.map((ref) => tx.get(ref)),
        ]);
        if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
        const node = nodeDoc.data() || {};
        const gardenDoc = await tx.get(db.collection('users').doc(userId).collection('garden').doc(nodeId));
        const locallyOwned = gardenDoc.exists && gardenDoc.data()?.protection === 'local';
        if (node.tonDnaId !== null && node.tonDnaId !== undefined) {
          throw new ApiError(409, 'minted_context_immutable', 'Minted genotype chemistry is immutable; create a child to use another context');
        }
        const holdsKey = Boolean(node.ownershipKeyHash && node.ownershipKeyHash === keyHash);
        if (!lineageOwnership(node, userId, { localGarden: locallyOwned, gardenCopy: gardenDoc.exists, ownershipKey: holdsKey }).permissions.changeContext) {
          throw new ApiError(403, 'node_owner_required', 'Only the genotype creator or current owner can change its chemical context');
        }
        if (!contextDoc.exists) throw new ApiError(404, 'context_not_found', 'Chemical context not found');
        const affected = [nodeDoc, ...freshDescendants];
        tx.update(nodeRef, { contextOverrideId: contextId, effectiveContextId: contextId, ownerUserId: userId, updatedAt: now });
        freshDescendants.forEach((doc) => tx.update(doc.ref, { effectiveContextId: contextId, updatedAt: now }));
        return affected.map((doc, index) => ({
          id: doc.id,
          ...doc.data(),
          ...(index === 0 ? { contextOverrideId: contextId } : {}),
          effectiveContextId: contextId,
          updatedAt: now,
        }));
      });
      await Promise.all(updated.map(async (item) => {
        const gardenRef = db.collection('users').doc(userId).collection('garden').doc(item.id);
        const gardenDoc = await gardenRef.get();
        if (gardenDoc.exists) await gardenRef.update({ specimen: null, updatedAt: now });
      }));
      return res.status(200).json({ contextId, nodes: updated });
    }

    if (action === 'clearContext') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const keyHash = ownershipKeyHash(payload.ownershipKey);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const nodeDoc = await nodeRef.get();
      if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
      const node: any = nodeDoc.data() || {};
      if (!node.primaryParentNodeId || !node.contextOverrideId) throw new ApiError(409, 'context_override_required', 'This genotype has no removable context override');
      if (node.tonDnaId !== null && node.tonDnaId !== undefined) throw new ApiError(409, 'minted_context_immutable', 'Minted genotype chemistry is immutable');
      const gardenDoc = await db.collection('users').doc(userId).collection('garden').doc(nodeId).get();
      const locallyOwned = gardenDoc.exists && gardenDoc.data()?.protection === 'local';
      const holdsKey = Boolean(node.ownershipKeyHash && node.ownershipKeyHash === keyHash);
      if (!lineageOwnership(node, userId, { localGarden: locallyOwned, gardenCopy: gardenDoc.exists, ownershipKey: holdsKey }).permissions.changeContext) {
        throw new ApiError(403, 'node_owner_required', 'Only the genotype creator or current owner can remove its context');
      }
      const [parentDoc, descendants] = await Promise.all([
        db.collection('lineageNodes').doc(String(node.primaryParentNodeId)).get(),
        inheritedDescendants(nodeId),
      ]);
      if (!parentDoc.exists || !parentDoc.data()?.effectiveContextId) throw new ApiError(409, 'parent_context_missing', 'The parent context is unavailable');
      const inheritedContextId = String(parentDoc.data()?.effectiveContextId);
      const oldContextId = String(node.contextOverrideId);
      const directChildren = descendants.filter((doc) => doc.data()?.primaryParentNodeId === nodeId)
        .sort((a, b) => Number(a.data()?.createdAt || 0) - Number(b.data()?.createdAt || 0));
      const transfer = directChildren[0] || null;
      const descendantByParent = new Map<string, DocumentSnapshot[]>();
      for (const doc of descendants) {
        const parentId = String(doc.data()?.primaryParentNodeId || '');
        const list = descendantByParent.get(parentId) || [];
        list.push(doc);
        descendantByParent.set(parentId, list);
      }
      const retained = new Set<string>();
      const frontier = transfer ? [transfer.id] : [];
      while (frontier.length) {
        const id = frontier.shift()!;
        retained.add(id);
        for (const child of descendantByParent.get(id) || []) frontier.push(child.id);
      }
      const updated = await db.runTransaction(async (tx) => {
        const fresh = await Promise.all([tx.get(nodeRef), ...descendants.map((doc) => tx.get(doc.ref))]);
        if (!fresh[0].exists || fresh[0].data()?.contextOverrideId !== oldContextId) throw new ApiError(409, 'context_changed', 'The lineage context changed; review it again');
        tx.update(nodeRef, { contextOverrideId: null, effectiveContextId: inheritedContextId, updatedAt: now });
        descendants.forEach((doc) => tx.update(doc.ref, {
          ...(doc.id === transfer?.id ? { contextOverrideId: oldContextId } : {}),
          effectiveContextId: retained.has(doc.id) ? oldContextId : inheritedContextId,
          updatedAt: now,
        }));
        return [
          { id: nodeId, ...node, contextOverrideId: null, effectiveContextId: inheritedContextId, updatedAt: now },
          ...descendants.map((doc) => ({ id: doc.id, ...doc.data(), ...(doc.id === transfer?.id ? { contextOverrideId: oldContextId } : {}), effectiveContextId: retained.has(doc.id) ? oldContextId : inheritedContextId, updatedAt: now })),
        ];
      });
      return res.status(200).json({ transferredToNodeId: transfer?.id || null, nodes: updated });
    }

    if (action === 'prepareMint') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const ownershipKeys = payload.ownershipKeys && typeof payload.ownershipKeys === 'object' && !Array.isArray(payload.ownershipKeys)
        ? payload.ownershipKeys as Record<string, unknown>
        : {};
      const path: any[] = [];
      let cursor: string | null = nodeId;
      const visited = new Set<string>();
      while (cursor && path.length < 128) {
        if (visited.has(cursor)) throw new ApiError(409, 'lineage_cycle', 'Lineage ancestry contains a cycle');
        visited.add(cursor);
        const nodeDoc = await db.collection('lineageNodes').doc(cursor).get();
        if (!nodeDoc.exists) {
          const boundary = path[0];
          if (!boundary || boundary.tonDnaId !== null && boundary.tonDnaId !== undefined) {
            throw new ApiError(404, 'node_not_found', 'Lineage ancestor not found');
          }
          const boundaryRef = db.collection('lineageNodes').doc(boundary.id);
          await boundaryRef.update({
            parentNodeIds: [],
            primaryParentNodeId: null,
            rootNodeId: boundary.id,
            generation: 0,
            contextOverrideId: boundary.effectiveContextId,
            updatedAt: now,
          });
          path[0] = {
            ...boundary,
            parentNodeIds: [],
            primaryParentNodeId: null,
            rootNodeId: boundary.id,
            generation: 0,
            contextOverrideId: boundary.effectiveContextId,
          };
          cursor = null;
          break;
        }
        const node: any = { id: nodeDoc.id, ...nodeDoc.data() };
        if (node.tonDnaId === null || node.tonDnaId === undefined) {
          const gardenDoc = await db.collection('users').doc(userId).collection('garden').doc(cursor).get();
          const locallyOwned = gardenDoc.exists && gardenDoc.data()?.protection === 'local';
          const ownershipKey = ownershipKeys[cursor];
          const holdsKey = typeof ownershipKey === 'string' && /^[0-9a-f]{64}$/i.test(ownershipKey)
            && Boolean(node.ownershipKeyHash && node.ownershipKeyHash === ownershipKeyHash(ownershipKey));
          if (!lineageOwnership(node, userId, { localGarden: locallyOwned, gardenCopy: gardenDoc.exists, ownershipKey: holdsKey }).permissions.mint) {
            throw new ApiError(403, 'node_owner_required', 'An unminted lineage ancestor is not owned by this Telegram account');
          }
          if ((locallyOwned || holdsKey) && node.ownerUserId !== userId) {
            await nodeDoc.ref.update({ ownerUserId: userId, updatedAt: now });
            node.ownerUserId = userId;
          }
        } else {
          const [entitlementDoc, gardenDoc] = await Promise.all([
            db.collection('users').doc(userId).collection('entitlements').doc(cursor).get(),
            db.collection('users').doc(userId).collection('garden').doc(cursor).get(),
          ]);
          const ownership = lineageOwnership(node, userId, { entitlement: entitlementDoc.exists, gardenCopy: gardenDoc.exists });
          if (!ownership.permissions.extend) throw new ApiError(403, 'lineage_access_required', 'Acquire this minted genotype before extending its lineage');
        }
        path.unshift(lineageNodeForUser(node, userId, { gardenCopy: true }));
        cursor = node.primaryParentNodeId || null;
      }
      if (cursor) throw new ApiError(409, 'lineage_too_deep', 'Lineage ancestry exceeds the minting limit');
      const contextIds = Array.from(new Set(path.map((node) => node.effectiveContextId).filter(Boolean)));
      const contextDocs = contextIds.length
        ? await db.getAll(...contextIds.map((id) => db.collection('chemicalContexts').doc(String(id))))
        : [];
      const contexts = Object.fromEntries(contextDocs.filter((doc) => doc.exists).map((doc) => [doc.id, { id: doc.id, ...doc.data() }]));
      if (path.some((node) => !contexts[node.effectiveContextId])) {
        throw new ApiError(409, 'context_not_found', 'A lineage chemical context is unavailable');
      }
      return res.status(200).json({ nodes: path, contexts });
    }

    if (action === 'markMintPending' || action === 'clearMintPending') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const walletAddress = asString(payload.walletAddress, 'wallet_address', 128);
      const wallet = Address.parse(walletAddress).toRawString();
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
      await db.runTransaction(async (tx) => {
        const [nodeDoc, gardenDoc] = await Promise.all([tx.get(nodeRef), tx.get(gardenRef)]);
        if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
        const node: any = nodeDoc.data() || {};
        const locallyOwned = gardenDoc.exists && gardenDoc.data()?.protection === 'local';
        if (node.tonDnaId !== null && node.tonDnaId !== undefined) return;
        if (!lineageOwnership(node, userId, { localGarden: locallyOwned, gardenCopy: gardenDoc.exists }).permissions.mint) {
          throw new ApiError(403, 'node_owner_required', 'This Telegram account does not own the unminted lineage node');
        }
        if (action === 'markMintPending') {
          const startId = asInteger(payload.startDnaId, 0, Number.MAX_SAFE_INTEGER);
          tx.update(nodeRef, { mintPendingAt: now, mintPendingWalletAddress: wallet, mintRecoveryStartId: startId, updatedAt: now });
        } else if (!node.mintPendingWalletAddress || Address.parse(String(node.mintPendingWalletAddress)).equals(Address.parse(walletAddress))) {
          tx.update(nodeRef, { mintPendingAt: null, mintPendingWalletAddress: null, mintRecoveryStartId: null, updatedAt: now });
        }
      });
      return res.status(200).json({ nodeId, pending: action === 'markMintPending' });
    }

    if (action === 'attachTon') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const tonDnaId = asInteger(payload.tonDnaId, 0, Number.MAX_SAFE_INTEGER);
      const walletAddress = asString(payload.walletAddress, 'wallet_address', 128);
      const entry = await verifyTonOwner(BigInt(tonDnaId), walletAddress);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const nodeSnapshot = await nodeRef.get();
      if (!nodeSnapshot.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
      const node: any = nodeSnapshot.data() || {};
      const parentIds = Array.isArray(node.parentNodeIds) ? node.parentNodeIds.map(String) : [];
      const parentDocs = parentIds.length
        ? await db.getAll(...parentIds.map((id: string) => db.collection('lineageNodes').doc(id)))
        : [];
      const expectedParents = parentDocs.map((doc) => Number(doc.data()?.tonDnaId)).filter(Number.isFinite).sort((a, b) => a - b);
      const expectedPrimary = node.primaryParentNodeId
        ? Number(parentDocs.find((doc) => doc.id === String(node.primaryParentNodeId))?.data()?.tonDnaId)
        : null;
      const expectedOverride = node.contextOverrideId ? BigInt(`0x${String(node.contextOverrideId).replace(/^0x/, '')}`) : null;
      if (expectedParents.length !== parentIds.length
        || JSON.stringify(tonParentIds(entry)) !== JSON.stringify(expectedParents)
        || (entry.primaryParentDnaId === null ? null : Number(entry.primaryParentDnaId)) !== expectedPrimary
        || entry.contextOverrideHash !== expectedOverride) {
        throw new ApiError(409, 'ton_lineage_mismatch', 'TON DNA ancestry does not match the lineage node');
      }
      const claimed = await db.collection('lineageNodes').where('tonDnaId', '==', tonDnaId).limit(2).get();
      if (claimed.docs.some((doc) => doc.id !== nodeId)) {
        throw new ApiError(409, 'ton_attachment_conflict', 'This TON DNA is already attached to its canonical lineage node');
      }
      const updatedUser = await db.runTransaction(async (tx) => {
        const [nodeDoc, userDoc] = await Promise.all([tx.get(nodeRef), tx.get(db.collection('users').doc(userId))]);
        const gardenDoc = await tx.get(db.collection('users').doc(userId).collection('garden').doc(nodeId));
        const locallyOwned = gardenDoc.exists && gardenDoc.data()?.protection === 'local';
        if (!nodeDoc.exists || !lineageOwnership(nodeDoc.data(), userId, { localGarden: locallyOwned, gardenCopy: gardenDoc.exists }).permissions.mint) {
          throw new ApiError(403, 'node_owner_required', 'Only the genotype creator or current owner can attach minted DNA');
        }
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        if (comparableGenotypeHex(entry.dnaData) !== comparableGenotypeHex(nodeDoc.data()?.genotypeHex)) throw new ApiError(409, 'ton_genotype_mismatch', 'TON DNA does not match the lineage genotype');
        const expectedContext = BigInt(`0x${String(nodeDoc.data()?.effectiveContextId).replace(/^0x/, '')}`);
        if (entry.effectiveContextHash !== expectedContext) throw new ApiError(409, 'ton_context_mismatch', 'TON chemical context does not match the lineage node');
        tx.update(nodeRef, {
          tonDnaId,
          tonOwnerAddress: walletAddress,
          tonAttachedAt: now,
          mintedByUserId: userId,
          ownerUserId: null,
          mintPendingAt: null,
          mintPendingWalletAddress: null,
          mintRecoveryStartId: null,
          updatedAt: now,
        });
        if (gardenDoc.exists) tx.update(gardenDoc.ref, { tonDnaId, pollenActiveAt: now, protection: 'minted', updatedAt: now });
        const user = userWithWallet(userDoc, walletAddress, now);
        tx.set(userDoc.ref, user);
        return user;
      });
      await publishNodePreview(nodeId, tonDnaId).catch(() => null);
      return res.status(200).json({ nodeId, tonDnaId, user: userSnapshot(updatedUser, now) });
    }

    if (action === 'recoverTon') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const walletAddress = asString(payload.walletAddress, 'wallet_address', 128);
      let tonDnaId: number | null;
      try { tonDnaId = await recoverTonEntry(nodeId, walletAddress, userId); }
      catch (error) {
        if (error instanceof ApiError) throw error;
        console.error('TON mint recovery failed', error);
        throw new ApiError(502, 'ton_rpc_unavailable', 'TON could not be reached while recovering the mint');
      }
      return res.status(200).json({ nodeId, tonDnaId, recovered: tonDnaId !== null });
    }

    if (action === 'acquireTon') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const walletAddress = asString(payload.walletAddress, 'wallet_address', 128);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const nodeDoc = await nodeRef.get();
      if (!nodeDoc.exists || nodeDoc.data()?.tonDnaId === null) throw new ApiError(404, 'ton_dna_not_found', 'Lineage node is not minted');
      const entry = await verifyTonOwner(BigInt(nodeDoc.data()?.tonDnaId), walletAddress);
      const entitlementRef = db.collection('users').doc(userId).collection('entitlements').doc(nodeId);
      const acquisition = await db.runTransaction(async (tx) => {
        const [freshNode, userDoc, existingEntitlement] = await Promise.all([
          tx.get(nodeRef),
          tx.get(db.collection('users').doc(userId)),
          tx.get(entitlementRef),
        ]);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        tx.set(entitlementRef, { nodeId, source: 'ton-ownership', acquiredAt: now, tonDnaId: Number(entry.id) }, { merge: true });
        tx.update(nodeRef, {
          tonOwnerAddress: walletAddress,
          purchaseCount: Number(entry.purchaseCount),
          isForSale: entry.isForSale,
          tonPriceNano: entry.price.toString(),
          accessCount: Math.max(0, Number(freshNode.data()?.accessCount) || 0) + (existingEntitlement.exists ? 0 : 1),
          updatedAt: now,
        });
        const acquired = !existingEntitlement.exists;
        const user = userWithWallet(userDoc, walletAddress, now, acquired);
        tx.set(userDoc.ref, user);
        return { acquired, user };
      });
      return res.status(200).json({
        nodeId,
        acquired: true,
        acquiredNodeId: nodeId,
        entitlementCreated: acquisition.acquired,
        user: userSnapshot(acquisition.user, now),
      });
    }

    if (action === 'loadNode') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const [nodeDoc, entitlementDoc, gardenDoc] = await Promise.all([
        db.collection('lineageNodes').doc(nodeId).get(),
        db.collection('users').doc(userId).collection('entitlements').doc(nodeId).get(),
        db.collection('users').doc(userId).collection('garden').doc(nodeId).get(),
      ]);
      if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
      const node: any = nodeDoc.data() || {};
      const locallyStored = gardenDoc.exists && gardenDoc.data()?.protection === 'local';
      if (!lineageOwnership(node, userId, { entitlement: entitlementDoc.exists, gardenCopy: gardenDoc.exists, localGarden: locallyStored }).permissions.view) {
        throw new ApiError(403, 'lineage_access_required', 'Lineage access is required');
      }
      const contextDoc = await db.collection('chemicalContexts').doc(String(node.effectiveContextId)).get();
      if (!contextDoc.exists) throw new ApiError(409, 'context_not_found', 'Lineage chemical context is unavailable');
      const scopedNode = lineageNodeForUser({ id: nodeDoc.id, ...node }, userId, {
        entitlement: entitlementDoc.exists,
        gardenCopy: gardenDoc.exists,
        localGarden: locallyStored,
      });
      return res.status(200).json({ node: scopedNode, context: { id: contextDoc.id, ...contextDoc.data() } });
    }

    throw new ApiError(400, 'invalid_action', 'Unknown lineage action');
  } catch (error) {
    return sendError(res, error);
  }
}
