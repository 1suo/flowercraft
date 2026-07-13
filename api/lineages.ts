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

function serializeNode(doc: DocumentSnapshot) {
  return { id: doc.id, ...doc.data() };
}

function serializeGarden(doc: DocumentSnapshot) {
  return { nodeId: doc.id, ...serverGardenRecord(doc.data() || {}) };
}

function serverGardenRecord(value: any) {
  const { bakedMesh: _bakedMesh, specimen: rawSpecimen, ...record } = value || {};
  const specimen = rawSpecimen?.biology ? { version: 1, biology: rawSpecimen.biology } : null;
  return { ...record, specimen };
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
  const client = new TonClient({ endpoint, apiKey: process.env.TON_RPC_API_KEY });
  const contract = client.open(DnaStore.fromAddress(Address.parse(contractAddress)));
  const entry = await contract.getGetDnaById(dnaId);
  const expected = Address.parse(walletAddress);
  if (!entry.owner.equals(expected)) throw new ApiError(409, 'ton_owner_mismatch', 'Connected wallet does not own this DNA');
  return entry;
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
      const [created, owned, entitlements] = await Promise.all([
        db.collection('lineageNodes').where('creatorId', '==', userId).limit(240).get(),
        db.collection('lineageNodes').where('ownerUserId', '==', userId).limit(240).get(),
        userRef.collection('entitlements').limit(240).get(),
      ]);
      const acquiredIds = entitlements.docs.map((doc) => String(doc.data()?.nodeId || doc.id));
      const acquired = acquiredIds.length ? await db.getAll(...acquiredIds.map((id) => db.collection('lineageNodes').doc(id))) : [];
      const nodeMap = new Map([...created.docs, ...owned.docs, ...acquired.filter((doc) => doc.exists)].map((doc) => [doc.id, serializeNode(doc)]));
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
      const nodes = [...nodeMap.values()].sort((a: any, b: any) => Number(a.createdAt) - Number(b.createdAt));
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
      const legacyCount = userDoc.data()?.gardenSpotCount === undefined ? 2 : Number(userDoc.data()?.gardenSpotCount);
      const spotCount = Math.max(1, assignedCount, Math.floor(Number(stateDoc.data()?.spotCount) || legacyCount || 1));
      if (!stateDoc.exists) await stateRef.set({ spotCount, createdAt: now, updatedAt: now });
      return res.status(200).json({
        items,
        spotCount,
        spotPrice: ECONOMY.gardenSpotCoins,
      });
    }

    if (action === 'buyGardenSpot') {
      const userRef = db.collection('users').doc(userId);
      const stateRef = userRef.collection('gardenState').doc('config');
      let result: any = null;
      await db.runTransaction(async (tx) => {
        const [userDoc, stateDoc] = await Promise.all([tx.get(userRef), tx.get(stateRef)]);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        const user: any = userDoc.data() || {};
        const coins = Math.max(0, Math.floor(Number(user.coins) || 0));
        if (coins < ECONOMY.gardenSpotCoins) throw new ApiError(409, 'insufficient_coins', 'Not enough coins for another Garden spot');
        const currentCount = Math.max(1, Math.floor(Number(stateDoc.data()?.spotCount) || Number(user.gardenSpotCount) || 1));
        const spotCount = currentCount + 1;
        tx.update(userRef, { coins: coins - ECONOMY.gardenSpotCoins, gardenSpotCount: spotCount, updatedAt: now });
        tx.set(stateRef, { spotCount, createdAt: stateDoc.data()?.createdAt || now, updatedAt: now });
        result = { spotCount, spotPrice: ECONOMY.gardenSpotCoins, coins: coins - ECONOMY.gardenSpotCoins };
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
      await db.runTransaction(async (tx) => {
        const [userDoc, stateDoc, gardenDoc] = await Promise.all([tx.get(userRef), tx.get(stateRef), tx.get(gardenRef)]);
        if (!gardenDoc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Stored flower not found');
        const spotCount = Math.max(1, Math.floor(Number(stateDoc.data()?.spotCount) || Number(userDoc.data()?.gardenSpotCount) || 1));
        if (slotIndex !== null && slotIndex >= spotCount) throw new ApiError(409, 'garden_spot_required', 'Buy this Garden spot first');
        for (const occupant of occupants?.docs || []) {
          if (occupant.id !== nodeId) tx.update(occupant.ref, { slotIndex: null, updatedAt: now });
        }
        tx.update(gardenRef, { slotIndex, updatedAt: now });
      });
      return res.status(200).json({ nodeId, slotIndex, updatedAt: now });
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
      const entitlementRef = db.collection('users').doc(userId).collection('entitlements').doc(nodeId);
      const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
      const [nodeDoc, entitlementDoc, existingGardenDoc] = await Promise.all([nodeRef.get(), entitlementRef.get(), gardenRef.get()]);
      if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
      const node: any = nodeDoc.data() || {};
      if (node.creatorId !== userId && node.ownerUserId !== userId && !entitlementDoc.exists) {
        throw new ApiError(403, 'lineage_access_required', 'Lineage access is required');
      }
      const protection = node.creatorId !== userId
        ? 'acquired'
        : (node.tonDnaId !== null && node.tonDnaId !== undefined ? 'minted' : 'local');
      let record: any = {
        nodeId,
        rootNodeId: String(node.rootNodeId || node.id || nodeId),
        primaryParentNodeId: node.primaryParentNodeId || null,
        generation: Math.max(0, Number(node.generation) || 0),
        genotypeHash: String(node.genotypeHash || ''),
        tonDnaId: node.tonDnaId ?? null,
        protection,
        status: 'active',
        age: Math.max(0, Math.floor(Number(payload.age) || 0)),
        cellCount: Math.max(0, Math.floor(Number(payload.cellCount) || specimen?.biology?.cells?.length || 0)),
        specimen,
        preview: node.preview || existingGardenDoc.data()?.preview || null,
        slotIndex: existingGardenDoc.data()?.slotIndex ?? null,
        createdAt: now,
        updatedAt: now,
      };
      await db.runTransaction(async (tx) => {
        const existing = await tx.get(gardenRef);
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
      });
      return res.status(200).json({ item: serverGardenRecord(record) });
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

    if (action === 'deleteGarden') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
      await db.runTransaction(async (tx) => {
        const [nodeDoc, gardenDoc] = await Promise.all([tx.get(nodeRef), tx.get(gardenRef)]);
        if (!nodeDoc.exists || !gardenDoc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Garden flower not found');
        const node: any = nodeDoc.data() || {};
        if (gardenDoc.data()?.protection !== 'local' || node.creatorId !== userId || node.ownerUserId !== userId || node.tonDnaId !== null) {
          throw new ApiError(409, 'garden_flower_protected', 'Minted or acquired flowers cannot be deleted');
        }
        if (Math.max(0, Number(node.childCount) || 0) > 0) {
          throw new ApiError(409, 'lineage_tip_required', 'Only the last flower in a lineage can be deleted');
        }
        tx.delete(gardenRef);
        tx.delete(nodeRef);
        if (node.primaryParentNodeId) {
          const parentRef = db.collection('lineageNodes').doc(String(node.primaryParentNodeId));
          const parentGardenRef = db.collection('users').doc(userId).collection('garden').doc(String(node.primaryParentNodeId));
          const [parentDoc, parentGarden] = await Promise.all([tx.get(parentRef), tx.get(parentGardenRef)]);
          if (parentDoc.exists) tx.update(parentRef, { childCount: Math.max(0, (Number(parentDoc.data()?.childCount) || 0) - 1), updatedAt: now });
          if (parentGarden.exists) tx.update(parentGardenRef, { status: 'active', slotIndex: gardenDoc.data()?.slotIndex ?? null, updatedAt: now });
        }
      });
      return res.status(200).json({ nodeId, deleted: true });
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
        if (node.ownershipKeyHash && node.ownershipKeyHash !== keyHash) {
          throw new ApiError(403, 'node_owner_required', 'This retained Lab copy does not hold the node ownership key');
        }
        const persistedGenotype = comparableGenotypeHex(node.genotypeHex);
        const ownsLegacyNode = String(node.creatorId) === userId
          || String(node.ownerUserId) === userId
          || (gardenDoc.exists && gardenDoc.data()?.protection === 'local');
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
          ownershipKeyHash: node.ownershipKeyHash || keyHash,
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
      const nodeId = requestedNodeId;
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const parentRefs = parentNodeIds.map((id) => db.collection('lineageNodes').doc(id));
      const entitlementRefs = parentNodeIds.map((id) => db.collection('users').doc(userId).collection('entitlements').doc(id));
      const contextRef = contextOverrideId ? db.collection('chemicalContexts').doc(contextOverrideId) : null;
      const created = await db.runTransaction(async (tx) => {
        const [existingNode, parents, entitlements, contextDoc] = await Promise.all([
          tx.get(nodeRef),
          Promise.all(parentRefs.map((ref) => tx.get(ref))),
          Promise.all(entitlementRefs.map((ref) => tx.get(ref))),
          contextRef ? tx.get(contextRef) : Promise.resolve(null),
        ]);
        if (existingNode.exists) {
          if (existingNode.data()?.creatorId !== userId) throw new ApiError(409, 'node_id_conflict', 'Lineage node id is already owned by another user');
          if (existingNode.data()?.ownershipKeyHash && existingNode.data()?.ownershipKeyHash !== keyHash) {
            throw new ApiError(409, 'node_id_conflict', 'Lineage node ownership key does not match');
          }
          const persistedGenotype = comparableGenotypeHex(existingNode.data()?.genotypeHex);
          if (!existingNode.data()?.ownershipKeyHash && persistedGenotype !== genotypeHex) {
            throw new ApiError(409, 'genotype_mismatch', 'Retained Lab genotype does not match the persisted node');
          }
          const retainedGenotype = persistedGenotype || genotypeHex;
          if (!existingNode.data()?.ownershipKeyHash || existingNode.data()?.genotypeHex !== retainedGenotype) {
            tx.update(nodeRef, {
              ownershipKeyHash: existingNode.data()?.ownershipKeyHash || keyHash,
              genotypeHex: retainedGenotype,
              genotypeHash: crypto.createHash('sha256').update(retainedGenotype).digest('hex'),
              updatedAt: now,
            });
          }
          return { id: existingNode.id, ...existingNode.data(), genotypeHex: retainedGenotype, genotypeHash: crypto.createHash('sha256').update(retainedGenotype).digest('hex') };
        }
        if (parents.some((doc) => !doc.exists)) throw new ApiError(404, 'parent_not_found', 'Parent lineage node not found');
        parents.forEach((doc, index) => {
          const parent: any = doc.data() || {};
          const entitled = entitlements[index]?.exists;
          if (parent.creatorId !== userId && parent.ownerUserId !== userId && !entitled) {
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
        const node = {
          id: nodeId,
          genotypeHex,
          genotypeHash: crypto.createHash('sha256').update(genotypeHex).digest('hex'),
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
      return res.status(200).json({ node: created });
    }

    if (action === 'setContext') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const contextId = asString(payload.contextId, 'context_id', 64);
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
        if (node.creatorId !== userId && node.ownerUserId !== userId && !locallyOwned) {
          throw new ApiError(403, 'node_owner_required', 'Only the genotype creator or current owner can change its chemical context');
        }
        if (node.tonDnaId !== null && node.tonDnaId !== undefined) {
          throw new ApiError(409, 'minted_context_immutable', 'Minted genotype chemistry is immutable; create a child to use another context');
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

    if (action === 'prepareMint') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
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
          if (node.creatorId !== userId && node.ownerUserId !== userId && !locallyOwned) {
            throw new ApiError(403, 'node_owner_required', 'An unminted lineage ancestor is not owned by this Telegram account');
          }
          if (locallyOwned && node.ownerUserId !== userId) {
            await nodeDoc.ref.update({ ownerUserId: userId, updatedAt: now });
            node.ownerUserId = userId;
          }
        }
        path.unshift({ ...node, canManage: node.creatorId === userId || node.ownerUserId === userId });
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

    if (action === 'attachTon') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const tonDnaId = asInteger(payload.tonDnaId, 0, Number.MAX_SAFE_INTEGER);
      const walletAddress = asString(payload.walletAddress, 'wallet_address', 128);
      const entry = await verifyTonOwner(BigInt(tonDnaId), walletAddress);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      await db.runTransaction(async (tx) => {
        const [nodeDoc, userDoc] = await Promise.all([tx.get(nodeRef), tx.get(db.collection('users').doc(userId))]);
        const gardenDoc = await tx.get(db.collection('users').doc(userId).collection('garden').doc(nodeId));
        const locallyOwned = gardenDoc.exists && gardenDoc.data()?.protection === 'local';
        if (!nodeDoc.exists || (nodeDoc.data()?.creatorId !== userId && nodeDoc.data()?.ownerUserId !== userId && !locallyOwned)) {
          throw new ApiError(403, 'node_owner_required', 'Only the genotype creator or current owner can attach minted DNA');
        }
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        if (entry.dnaData !== nodeDoc.data()?.genotypeHex) throw new ApiError(409, 'ton_genotype_mismatch', 'TON DNA does not match the lineage genotype');
        const expectedContext = BigInt(`0x${String(nodeDoc.data()?.effectiveContextId)}`);
        if (entry.effectiveContextHash !== expectedContext) throw new ApiError(409, 'ton_context_mismatch', 'TON chemical context does not match the lineage node');
        tx.update(nodeRef, { tonDnaId, tonOwnerAddress: walletAddress, ownerUserId: userId, updatedAt: now });
        tx.update(userDoc.ref, { walletAddress });
      });
      await publishNodePreview(nodeId, tonDnaId).catch(() => null);
      return res.status(200).json({ nodeId, tonDnaId });
    }

    if (action === 'acquireTon') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const walletAddress = asString(payload.walletAddress, 'wallet_address', 128);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const nodeDoc = await nodeRef.get();
      if (!nodeDoc.exists || nodeDoc.data()?.tonDnaId === null) throw new ApiError(404, 'ton_dna_not_found', 'Lineage node is not minted');
      const entry = await verifyTonOwner(BigInt(nodeDoc.data()?.tonDnaId), walletAddress);
      const entitlementRef = db.collection('users').doc(userId).collection('entitlements').doc(nodeId);
      await db.runTransaction(async (tx) => {
        const [freshNode, userDoc] = await Promise.all([tx.get(nodeRef), tx.get(db.collection('users').doc(userId))]);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        tx.set(entitlementRef, { nodeId, source: 'ton-ownership', acquiredAt: now, tonDnaId: Number(entry.id) }, { merge: true });
        tx.update(nodeRef, {
          tonOwnerAddress: walletAddress,
          ownerUserId: userId,
          purchaseCount: Number(entry.purchaseCount),
          isForSale: entry.isForSale,
          tonPriceNano: entry.price.toString(),
          accessCount: Math.max(0, Number(freshNode.data()?.accessCount) || 0) + (freshNode.data()?.ownerUserId === userId ? 0 : 1),
          updatedAt: now,
        });
        tx.update(userDoc.ref, { walletAddress });
      });
      return res.status(200).json({ nodeId, acquired: true });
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
      if (node.creatorId !== userId && node.ownerUserId !== userId && !entitlementDoc.exists && !locallyStored) {
        throw new ApiError(403, 'lineage_access_required', 'Lineage access is required');
      }
      const contextDoc = await db.collection('chemicalContexts').doc(String(node.effectiveContextId)).get();
      if (!contextDoc.exists) throw new ApiError(409, 'context_not_found', 'Lineage chemical context is unavailable');
      const canManage = node.creatorId === userId
        || node.ownerUserId === userId
        || (gardenDoc.exists && gardenDoc.data()?.protection === 'local');
      return res.status(200).json({ node: { id: nodeDoc.id, ...node, canManage }, context: { id: contextDoc.id, ...contextDoc.data() } });
    }

    throw new ApiError(400, 'invalid_action', 'Unknown lineage action');
  } catch (error) {
    return sendError(res, error);
  }
}
