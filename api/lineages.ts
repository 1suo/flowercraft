import crypto from 'node:crypto';
import { VercelRequest, VercelResponse } from '@vercel/node';
import { Address } from '@ton/core';
import { db, DocumentSnapshot } from './_utils/database.js';
import { ApiError, asInteger, asString, bodyObject, requireTelegramUser, sendError } from './_utils/http.js';
import { rawCidV1DigestHex } from './_utils/ipfs.js';
import { flowerPreviewStoragePath, MINTED_FLOWER_PREVIEW_BUCKET } from '../src/contracts/preview.js';
import {
  contextDataHash,
  parseCanonicalContextData,
  parseCanonicalGenotypeData,
  serializeContextSource,
  validateContextSource,
} from './_utils/lineage.js';
import { DnaStore } from '../src/store/DnaStore_DnaStore.js';
import { createGardenSeedSnapshot, toServerSpecimenRecord } from '../src/flower/specimenSnapshot.js';
import { Genotype } from '../src/flower/genotype.js';
import { ECONOMY, resourceLimits } from './_utils/economy.js';
import { publishWorkspacePreview, withPreviewUrls } from './_utils/previews.js';
import { ensureTonProjection } from './_utils/tonCatalog.js';
import { requireProvedWallet } from './_utils/tonProof.js';
import { createServerTonClient } from './_utils/tonRpc.js';
import { requireDnaStoreV5 } from './_utils/tonProtocol.js';
import {
  hasExactMintPendingPayload,
  MINT_TRANSACTION_TTL_SECONDS,
  mintPendingExpiresAt,
  normalizedMintPending,
  sameMintPending,
} from './_utils/mintPending.js';
import {
  CHAIN_LINK_SOURCE,
  CONTEXT_LINK_KIND,
  MAX_CHAIN_GENOTYPE_BYTES,
  LINEAGE_OBJECT_ORIGIN,
  compositionChainLink,
  compositionId,
  compositionPreview,
  createLineageObject,
  immutableGenotypeEqual,
  lineageOwnership,
  normalizeChainLinks,
  normalizeContextLinks,
  nodeIdFromUint128,
  nodeIdToUint128,
  ownsContextObject,
  ownsLineageObject,
  selectedContextLink,
} from '../src/contracts/lineage.js';
import { canonicalTonAddress } from '../src/contracts/tonAddress.js';
import {
  MAX_BANKED_POLLEN,
  applyAcceptedGeneration,
  bumpUserRevision,
  hasVisibleUserChange,
  notificationWrite,
  PendingNotification,
  rollUserRecord,
  userEnvelopeExtras,
  userSnapshot,
} from './_utils/users.js';
import {
  acquiredContextObject,
  acquiredLineageObject,
  chainCompositionRef,
  contextLink,
  contextObjectRef,
  lineageObjectRef,
  localContextObject,
  normalizedContextObject,
  projectWorkspaceNode,
  selectedChainLink,
  withChainLink,
  withSelectedContext,
} from './_utils/lineageWorkspace.js';

const GARDEN_STEP_MS = 60_000;
const MAX_CHECKPOINT_ELAPSED_MS = 7 * 24 * 60 * 60 * 1000;
const GARDEN_MAX_YIELD_RATE_PER_MS = 1 / 200;
const MAX_GARDEN_CELL_COUNT = 2_500;
// Bound the lineage and Garden document writes held by one serializable transaction.
const MAX_SUBTREE_NODES = 200;
const TON_WALLET_ACTIONS = new Set([
  'prepareMint',
  'markMintPending',
  'clearMintPending',
  'attachTon',
  'recoverTon',
  'acquireTon',
]);

function gardenSpotCapacity(user: any, state: any, assignedCount = 0) {
  const retainedUserCount = user
    ? (user.gardenSpotCount === undefined ? 2 : Number(user.gardenSpotCount))
    : 1;
  return Math.min(1_000, Math.max(
    1,
    Math.floor(Number(assignedCount) || 0),
    Math.floor(Number(state?.spotCount) || 0),
    Math.floor(retainedUserCount || 0),
  ));
}

function serializeNode(doc: DocumentSnapshot) {
  const value: any = doc.data() || {};
  return {
    id: doc.id,
    genotypeHex: value.genotypeHex,
    genotypeHash: value.genotypeHash,
    parentNodeIds: Array.isArray(value.parentNodeIds) ? value.parentNodeIds.map(String) : [],
    primaryParentNodeId: value.primaryParentNodeId == null ? null : String(value.primaryParentNodeId),
    secondaryParentNodeId: value.secondaryParentNodeId == null ? null : String(value.secondaryParentNodeId),
    rootNodeId: String(value.rootNodeId || doc.id),
    generation: Math.max(0, Number(value.generation) || 0),
    source: value.source,
    createdByUserId: value.createdByUserId == null ? null : String(value.createdByUserId),
    createdAt: Math.max(0, Number(value.createdAt) || 0),
  };
}

function serializeGarden(doc: DocumentSnapshot) {
  return { nodeId: doc.id, ...serverGardenRecord(doc.data() || {}) };
}

function gardenRecordWithIdentity(doc: DocumentSnapshot, node: any = null) {
  const item = serializeGarden(doc);
  const contextId = String(item.contextId || node?.effectiveContextId || node?.contextOverrideId || '');
  return contextId ? {
    ...item,
    contextId,
    compositionId: compositionId(doc.id, contextId),
  } : item;
}

function updatedUserRecord(userDoc: DocumentSnapshot, now: number, forceRevision = false) {
  const source = userDoc.data() || {};
  const user = rollUserRecord(source, now);
  if (forceRevision || hasVisibleUserChange(source, user, now)) bumpUserRevision(user);
  return user;
}

function serverGardenRecord(value: any) {
  const { bakedMesh: _bakedMesh, specimen: _specimen, targetSpecimen: rawTarget, gardenSpecimen: rawGarden, ...record } = value || {};
  const clean = (candidate: any) => candidate?.biology ? { version: 1, biology: candidate.biology } : null;
  const targetSpecimen = clean(rawTarget);
  const gardenSpecimen = clean(rawGarden);
  const targetAge = Math.max(0, Math.floor(Number(record.targetAge ?? record.age ?? targetSpecimen?.biology?.age) || 0));
  const gardenAge = Math.max(0, Math.floor(Number(record.gardenAge ?? record.age ?? gardenSpecimen?.biology?.age) || 0));
  return {
    ...record,
    targetSpecimen,
    gardenSpecimen,
    targetAge,
    gardenAge,
    age: gardenAge,
    growthRevision: Math.max(0, Math.floor(Number(record.growthRevision) || 0)),
    pendingPollen: Math.max(0, Math.floor(Number(record.pendingPollen) || 0)),
    pendingSeeds: Math.max(0, Math.floor(Number(record.pendingSeeds) || 0)),
    growthInitialized: Boolean(record.growthInitialized || gardenSpecimen?.biology),
  };
}

function canonicalGenotypeHex(value: unknown) {
  if (typeof value !== 'string') throw new ApiError(400, 'invalid_genotype', 'Genotype encoding is invalid');
  const raw = value.trim().toLowerCase();
  if (!raw || !/^[0-9a-f]+$/.test(raw)) throw new ApiError(400, 'invalid_genotype', 'Genotype encoding is invalid');
  try {
    const canonical = Genotype.fromHexString(raw).toHexString();
    if (Buffer.byteLength(canonical, 'utf8') > MAX_CHAIN_GENOTYPE_BYTES) {
      throw new ApiError(400, 'genotype_too_large', `Genotype exceeds the ${MAX_CHAIN_GENOTYPE_BYTES}-byte TON limit`);
    }
    return canonical;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, 'invalid_genotype', 'Genotype encoding is invalid');
  }
}

function canonicalNodeId(value: unknown) {
  const nodeId = asString(value, 'node_id', 80);
  if (!/^[A-Za-z0-9:_-]+$/.test(nodeId)) throw new ApiError(400, 'invalid_node_id', 'Lineage node identity is invalid');
  return nodeId;
}

function canonicalContextId(value: unknown) {
  const contextId = asString(value, 'context_id', 64).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(contextId)) throw new ApiError(400, 'invalid_context_id', 'Chemical context identity is invalid');
  return contextId;
}

async function workspaceBundle(userId: string, nodeId: string) {
  const nodeRef = db.collection('lineageNodes').doc(nodeId);
  const objectRef = lineageObjectRef(db, userId, nodeId);
  const [nodeDoc, objectDoc] = await Promise.all([nodeRef.get(), objectRef.get()]);
  if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Lineage genotype not found');
  if (!objectDoc.exists || !ownsLineageObject(objectDoc.data(), userId, nodeId)) {
    throw new ApiError(403, 'workspace_object_required', 'This genotype is outside the authenticated workspace');
  }
  const lineageObject: any = objectDoc.data() || {};
  const contextId = String(lineageObject.selectedContextId || '');
  const contextRef = contextObjectRef(db, userId, contextId);
  const contextDoc = await contextRef.get();
  let contextObject = contextDoc.data() || null;
  if (contextDoc.exists && !ownsContextObject(contextObject, userId, contextId)) {
    const repairedContextObject = normalizedContextObject(contextDoc.data(), contextId, userId);
    if (repairedContextObject) {
      await contextRef.set(repairedContextObject);
      contextObject = repairedContextObject;
    }
  }
  const node = serializeNode(nodeDoc);
  const ownership = lineageOwnership(node, userId, lineageObject, contextObject);
  if (!ownership.permissions.view) {
    throw new ApiError(409, 'workspace_context_required', 'The selected chemical context is not owned by this workspace');
  }
  return { nodeRef, nodeDoc, node, objectRef, objectDoc, lineageObject, contextRef, contextDoc, contextObject, ownership };
}

async function workspaceContextMap(userId: string, contextIds: string[]) {
  const ids = [...new Set(contextIds.filter(Boolean).map(String))];
  const docs = ids.length ? await db.getAll(...ids.map((id) => contextObjectRef(db, userId, id))) : [];
  return new Map(docs.filter((doc) => doc.exists && ownsContextObject(doc.data(), userId, doc.id)).map((doc) => [doc.id, doc.data()]));
}

function comparableGenotypeHex(value: unknown) {
  try {
    return canonicalGenotypeHex(value);
  } catch {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }
}

async function verifyTonOwner(dnaId: bigint, walletAddress: string) {
  const contractAddress = process.env.DNA_CONTRACT_ADDRESS;
  const endpoint = process.env.TON_RPC_URL;
  if (!contractAddress || !endpoint) throw new ApiError(503, 'ton_unconfigured', 'TON ownership verification is not configured');
  let expected: Address;
  try { expected = Address.parse(walletAddress); }
  catch { throw new ApiError(400, 'invalid_wallet_address', 'Connected TON wallet address is invalid'); }
  const client = createServerTonClient(endpoint);
  const contract = client.open(DnaStore.fromAddress(Address.parse(contractAddress)));
  let entry: any;
  try { entry = await contract.getGetDnaById(dnaId); }
  catch (error) {
    if (error instanceof ApiError) throw error;
    console.error('TON ownership verification failed', error);
    throw new ApiError(502, 'ton_rpc_unavailable', 'TON could not be reached while verifying the minted DNA');
  }
  if (!entry.owner.equals(expected)) throw new ApiError(409, 'ton_owner_mismatch', 'Connected wallet does not own this DNA');
  await requireDnaStoreV5(contract);
  return { entry, contract };
}

async function verifyTonContext(contract: any, contextId: string, expectedContextData: string | null = null) {
  let entry: any;
  try { entry = await contract.getGetContextByHash(BigInt(`0x${contextId}`)); }
  catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(409, 'ton_context_unavailable', 'TON chemical context could not be resolved');
  }
  const parsed = parseCanonicalContextData(entry.contextData, contextId);
  if (expectedContextData !== null && parsed.contextData !== expectedContextData) {
    throw new ApiError(409, 'ton_context_data_mismatch', 'TON chemical context differs from the selected canonical chemistry');
  }
  return { ...parsed, entry };
}

const tonParentIds = (entry: any) => entry.parentDnaIds.keys().map(Number).sort((a: number, b: number) => a - b);
const sameStringSet = (left: unknown[], right: unknown[]) => JSON.stringify(left.map(String).sort()) === JSON.stringify(right.map(String).sort());

async function tonAncestryFromIds(contract: any, parentTonDnaIds: number[], primaryParentTonDnaId: number | null) {
  const parentEntries = await Promise.all(parentTonDnaIds.map((id) => contract.getGetDnaById(BigInt(id))));
  const parentNodeIds = parentEntries.map((parent) => nodeIdFromUint128(parent.nodeId));
  const parentContextIds = parentEntries.map((parent) => parent.effectiveContextHash.toString(16).padStart(64, '0'));
  const parentCompositionIds = parentEntries.map((parent, index) => compositionId(
    parentNodeIds[index],
    parentContextIds[index],
  ));
  const primaryIndex = primaryParentTonDnaId === null
    ? -1
    : parentTonDnaIds.indexOf(primaryParentTonDnaId);
  if ((parentTonDnaIds.length === 0) !== (primaryIndex < 0)) {
    throw new ApiError(409, 'ton_primary_parent_mismatch', 'TON primary ancestry is inconsistent');
  }
  return {
    parentTonDnaIds,
    parentNodeIds,
    parentContextIds,
    parentCompositionIds,
    primaryParentTonDnaId: primaryIndex < 0 ? null : parentTonDnaIds[primaryIndex],
    primaryParentNodeId: primaryIndex < 0 ? null : parentNodeIds[primaryIndex],
    primaryParentCompositionId: primaryIndex < 0 ? null : parentCompositionIds[primaryIndex],
  };
}

const tonAncestry = (contract: any, entry: any) => tonAncestryFromIds(
  contract,
  tonParentIds(entry),
  entry.primaryParentDnaId === null ? null : Number(entry.primaryParentDnaId),
);

function validPublishedPreview(preview: any, expectedHash?: string) {
  const contentHash = String(preview?.contentHash || '').toLowerCase();
  const expected = expectedHash == null ? null : String(expectedHash).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(contentHash) || (expected && contentHash !== expected)) return false;
  const publicIdentity = preview?.visibility === 'public'
    && preview?.bucket === MINTED_FLOWER_PREVIEW_BUCKET
    && preview?.storagePath === flowerPreviewStoragePath(contentHash);
  if (publicIdentity) return true;
  if (preview?.visibility !== 'ipfs' || !preview?.ipfsCid) return false;
  try { return rawCidV1DigestHex(preview.ipfsCid) === contentHash; }
  catch { return false; }
}

function requirePublishedCompositionPreview(lineageObject: any, contextId: string, expectedHash?: string) {
  const preview: any = compositionPreview(lineageObject, contextId);
  if (!validPublishedPreview(preview, expectedHash)) {
    throw new ApiError(409, 'preview_not_published', 'The exact flower composition preview is not publicly available');
  }
  return preview;
}

function removalSeedSpecimen(payloadSpecimen: any, currentRecord: any) {
  try {
    const specimen = toServerSpecimenRecord(payloadSpecimen);
    if (Number(specimen.biology.age) === 0) return specimen;
  } catch {}
  try {
    const target = currentRecord?.targetSpecimen?.biology || currentRecord?.targetSpecimen;
    if (target) return toServerSpecimenRecord({ version: 1, biology: createGardenSeedSnapshot(target) });
  } catch {}
  return null;
}

async function workspaceLineageSubtree(userId: string, nodeId: string) {
  const objectSnapshot = await db.collection('users').doc(userId).collection('lineageObjects').get();
  const objectMap = new Map(objectSnapshot.docs
    .filter((doc) => ownsLineageObject(doc.data(), userId, doc.id))
    .map((doc) => [doc.id, doc]));
  if (!objectMap.has(nodeId)) return [];
  const nodeDocs = await db.getAll(...[...objectMap.keys()].map((id) => db.collection('lineageNodes').doc(id)));
  const nodeMap = new Map(nodeDocs.filter((doc) => doc.exists).map((doc) => [doc.id, doc]));
  const rows: Array<{ node: DocumentSnapshot; object: DocumentSnapshot }> = [];
  const frontier = [nodeId];
  const seen = new Set<string>();
  while (frontier.length) {
    const currentId = frontier.shift()!;
    if (seen.has(currentId)) continue;
    seen.add(currentId);
    const node = nodeMap.get(currentId);
    const object = objectMap.get(currentId);
    if (!node || !object) continue;
    rows.push({ node, object });
    if (rows.length > MAX_SUBTREE_NODES) throw new ApiError(409, 'lineage_too_large', 'Lineage subtree exceeds the deletion limit');
    for (const candidate of nodeMap.values()) {
      if ((candidate.data()?.parentNodeIds || []).map(String).includes(currentId)) frontier.push(candidate.id);
    }
  }
  return rows;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    if (req.method === 'GET') {
      const centerId = canonicalNodeId(Array.isArray(req.query.nodeId) ? req.query.nodeId[0] : req.query.nodeId);
      const objectSnapshot = await db.collection('users').doc(userId).collection('lineageObjects').get();
      const objectMap = new Map(objectSnapshot.docs
        .filter((doc) => ownsLineageObject(doc.data(), userId, doc.id))
        .map((doc) => [doc.id, doc.data()]));
      if (!objectMap.has(centerId)) throw new ApiError(404, 'workspace_object_not_found', 'Lineage genotype is not in this workspace');
      const nodeDocs = await db.getAll(...[...objectMap.keys()].map((id) => db.collection('lineageNodes').doc(id)));
      const nodeMap = new Map(nodeDocs.filter((doc) => doc.exists).map((doc) => [doc.id, serializeNode(doc)]));
      const selectedIds = new Set<string>([centerId]);
      let cursor = nodeMap.get(centerId)?.primaryParentNodeId || null;
      for (let depth = 0; depth < 2 && cursor && objectMap.has(String(cursor)); depth += 1) {
        selectedIds.add(String(cursor));
        cursor = nodeMap.get(String(cursor))?.primaryParentNodeId || null;
      }
      let frontier = [centerId];
      for (let depth = 0; depth < 2; depth += 1) {
        const next = [...nodeMap.values()]
          .filter((node: any) => (node.parentNodeIds || []).some((parentId: string) => frontier.includes(String(parentId))))
          .map((node: any) => String(node.id));
        next.forEach((id) => selectedIds.add(id));
        frontier = next;
      }
      const selectedObjects = [...selectedIds].map((id) => objectMap.get(id)).filter(Boolean);
      const contextIds = [...new Set(selectedObjects.flatMap((object: any) => [
        ...normalizeContextLinks(object.contextLinks).map((link) => link.contextId),
        ...normalizeChainLinks(object.chainLinks).map((link) => link.contextId),
      ]))];
      const [contextObjects, contextDocs] = await Promise.all([
        workspaceContextMap(userId, contextIds),
        contextIds.length ? db.getAll(...contextIds.map((id) => db.collection('chemicalContexts').doc(id))) : [],
      ]);
      const nodes = [...selectedIds]
        .map((id) => nodeMap.get(id) && projectWorkspaceNode(nodeMap.get(id), userId, objectMap.get(id), contextObjects))
        .filter((node: any) => node?.ownership?.permissions?.view);
      const contexts = Object.fromEntries(contextDocs
        .filter((doc) => doc.exists && contextObjects.has(doc.id))
        .map((doc) => [doc.id, { id: doc.id, ...doc.data() }]));
      return res.status(200).json({ centerId, nodes: await withPreviewUrls(nodes), contexts });
    }
    if (req.method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Method not allowed');

    const body = bodyObject(req);
    const action = asString(body.action, 'action', 32);
    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
    const now = Date.now();
    const provedWallet = TON_WALLET_ACTIONS.has(action)
      ? await requireProvedWallet(req, userId)
      : null;

    if (action === 'listUserLineages') {
      const userRef = db.collection('users').doc(userId);
      const objectSnapshot = await userRef.collection('lineageObjects').get();
      const objectMap = new Map(objectSnapshot.docs
        .filter((doc) => ownsLineageObject(doc.data(), userId, doc.id))
        .map((doc) => [doc.id, doc.data()]));
      const nodeDocs = objectMap.size
        ? await db.getAll(...[...objectMap.keys()].map((id) => db.collection('lineageNodes').doc(id)))
        : [];
      const contextIds = [...new Set([...objectMap.values()]
        .flatMap((object: any) => [
          ...normalizeContextLinks(object.contextLinks).map((link) => link.contextId),
          ...normalizeChainLinks(object.chainLinks).map((link) => link.contextId),
        ]))];
      const [contextObjects, contextDocs] = await Promise.all([
        workspaceContextMap(userId, contextIds),
        contextIds.length ? db.getAll(...contextIds.map((id) => db.collection('chemicalContexts').doc(id))) : [],
      ]);
      const childCounts = new Map<string, number>();
      for (const doc of nodeDocs) {
        if (!doc.exists) continue;
        const parentId = String(doc.data()?.primaryParentNodeId || '');
        if (parentId && objectMap.has(parentId)) childCounts.set(parentId, (childCounts.get(parentId) || 0) + 1);
      }
      const nodes = nodeDocs
        .filter((doc) => doc.exists)
        .map((doc) => projectWorkspaceNode({ ...serializeNode(doc), childCount: childCounts.get(doc.id) || 0 }, userId, objectMap.get(doc.id), contextObjects))
        .filter((node: any) => node.ownership.permissions.view)
        .sort((a: any, b: any) => Number(a.createdAt) - Number(b.createdAt));
      const contexts = Object.fromEntries(contextDocs
        .filter((doc) => doc.exists && contextObjects.has(doc.id))
        .map((doc) => [doc.id, { id: doc.id, ...doc.data() }]));
      return res.status(200).json({ nodes: await withPreviewUrls(nodes), contexts });
    }

    if (action === 'listGarden') {
      const userRef = db.collection('users').doc(userId);
      const stateRef = userRef.collection('gardenState').doc('config');
      const [garden, userDoc, stateDoc] = await Promise.all([userRef.collection('garden')
        .orderBy('updatedAt', 'desc')
        .limit(120)
        .get(), userRef.get(), stateRef.get()]);
      const rawGardenRows = garden.docs.map((doc) => ({ doc, item: serializeGarden(doc) }));
      const nodeDocs = rawGardenRows.length ? await db.getAll(...rawGardenRows.map(({ doc }) => db.collection('lineageNodes').doc(doc.id))) : [];
      const nodeMap = new Map(nodeDocs.filter((doc) => doc.exists).map((doc) => [doc.id, { id: doc.id, ...doc.data() }]));
      const gardenRows = rawGardenRows.map(({ doc }) => ({
        doc,
        item: gardenRecordWithIdentity(doc, nodeMap.get(doc.id)),
      }));
      const contextIds = [...new Set(gardenRows.map(({ item }) => String(item.contextId || '')).filter(Boolean))];
      const [lineageObjects, contextObjects] = await Promise.all([
        gardenRows.length ? db.getAll(...gardenRows.map(({ doc }) => lineageObjectRef(db, userId, doc.id))) : [],
        contextIds.length ? db.getAll(...contextIds.map((contextId) => contextObjectRef(db, userId, contextId))) : [],
      ]);
      const lineageObjectMap = new Map(lineageObjects.filter((doc) => doc.exists).map((doc) => [doc.id, doc.data()]));
      const contextObjectMap = new Map(contextObjects.filter((doc) => doc.exists).map((doc) => [doc.id, doc.data()]));
      const visibleRows = gardenRows.filter(({ doc, item }) => {
        const contextId = String(item.contextId || '');
        const lineageObject: any = lineageObjectMap.get(doc.id);
        return Boolean(contextId)
          && item.status !== 'superseded'
          && item.compositionId === compositionId(doc.id, contextId)
          && ownsLineageObject(lineageObject, userId, doc.id)
          && ownsContextObject(contextObjectMap.get(contextId), userId, contextId)
          && normalizeContextLinks(lineageObject?.contextLinks).some((link) => link.contextId === contextId);
      });
      const items = await withPreviewUrls(visibleRows.map(({ item }) => item));
      await Promise.all(visibleRows
        .filter(({ doc, item }) => String(doc.data()?.contextId || '') !== item.contextId
          || String(doc.data()?.compositionId || '') !== item.compositionId
          || doc.data()?.bakedMesh
          || doc.data()?.specimen?.relaxation
          || doc.data()?.specimen?.bakedMesh)
        .map(({ doc, item }) => doc.ref.set(serverGardenRecord({
          ...(doc.data() || {}),
          contextId: item.contextId,
          compositionId: item.compositionId,
        }))));
      const assignedCount = items.reduce((count, item) => Math.max(count, Number(item.slotIndex) + 1 || 0), 0);
      const slots = Object.fromEntries(items
        .filter((item) => item.slotIndex !== null && item.slotIndex !== undefined)
        .map((item) => [String(item.slotIndex), item.nodeId]));
      const spotCount = gardenSpotCapacity(userDoc.data(), stateDoc.data(), assignedCount);
      if (!stateDoc.exists || Number(stateDoc.data()?.spotCount) !== spotCount || !stateDoc.data()?.slots) {
        await stateRef.set({
          spotCount,
          ...(!stateDoc.data()?.slots ? { slots } : {}),
          createdAt: stateDoc.data()?.createdAt || now,
          updatedAt: now,
        }, { merge: true });
      }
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
        const currentCount = gardenSpotCapacity(user, stateDoc.data());
        if (currentCount >= 1_000) throw new ApiError(409, 'garden_spot_limit', 'Garden spot limit reached');
        const spotCount = currentCount + 1;
        user.coins = coins - ECONOMY.gardenSpotCoins;
        user.gardenSpotCount = spotCount;
        bumpUserRevision(user);
        tx.set(userRef, user);
        tx.set(stateRef, { spotCount, createdAt: stateDoc.data()?.createdAt || now, updatedAt: now }, { merge: true });
        result = {
          spotCount,
          spotPrice: ECONOMY.gardenSpotCoins,
          coins: user.coins,
          user: userSnapshot(user, now),
          ...userEnvelopeExtras(user, now),
        };
      });
      return res.status(200).json(result);
    }

    if (action === 'setGardenSlot') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const contextId = canonicalContextId(payload.contextId);
      const rawSlot = payload.slotIndex;
      const slotIndex = rawSlot === null || rawSlot === undefined ? null : asInteger(rawSlot, 0, 999);
      const userRef = db.collection('users').doc(userId);
      const stateRef = userRef.collection('gardenState').doc('config');
      const gardenRef = userRef.collection('garden').doc(nodeId);
      const occupants = slotIndex === null ? null : await userRef.collection('garden').where('slotIndex', '==', slotIndex).limit(2).get();
      let lastGrowthAt: number | null = null;
      let placementRevision = 0;
      let placementUser: any = null;
      await db.runTransaction(async (tx) => {
        const [userDoc, stateDoc, gardenDoc] = await Promise.all([tx.get(userRef), tx.get(stateRef), tx.get(gardenRef)]);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        if (!gardenDoc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Stored flower not found');
        if (String(gardenDoc.data()?.contextId || '') !== contextId) {
          throw new ApiError(409, 'garden_composition_changed', 'The Garden placement now references another chemical context');
        }
        const spotCount = gardenSpotCapacity(userDoc.data(), stateDoc.data());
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
        if (slotIndex !== null) {
          const source = userDoc.data() || {};
          const user = rollUserRecord(source, now);
          user.taskProgress.gardenPlacements = Math.max(1, Number(user.taskProgress.gardenPlacements) || 0);
          if (hasVisibleUserChange(source, user, now)) {
            bumpUserRevision(user);
            tx.set(userRef, user);
          }
          placementUser = user;
        }
      });
      return res.status(200).json({
        nodeId,
        contextId,
        slotIndex,
        lastGrowthAt,
        placementRevision,
        updatedAt: now,
        ...(placementUser ? { user: userSnapshot(placementUser, now), ...userEnvelopeExtras(placementUser, now) } : {}),
      });
    }

    if (action === 'saveGarden') {
      const nodeId = canonicalNodeId(payload.nodeId);
      let specimen: any = null;
      if (payload.specimen) {
        try {
          specimen = toServerSpecimenRecord(payload.specimen);
        } catch (error) {
          throw new ApiError(400, 'invalid_specimen', error instanceof Error ? error.message : 'Specimen snapshot is invalid');
        }
      }
      const userRef = db.collection('users').doc(userId);
      const gardenRef = userRef.collection('garden').doc(nodeId);
      const stateRef = userRef.collection('gardenState').doc('config');
      const bundle = await workspaceBundle(userId, nodeId);
      const node: any = bundle.node;
      const contextId = payload.contextId
        ? canonicalContextId(payload.contextId)
        : canonicalContextId(bundle.lineageObject.selectedContextId);
      const linkedContext = normalizeContextLinks(bundle.lineageObject.contextLinks).find((link) => link.contextId === contextId);
      const contextDoc = await contextObjectRef(db, userId, contextId).get();
      if (!linkedContext || !contextDoc.exists || !ownsContextObject(contextDoc.data(), userId, contextId)) {
        throw new ApiError(409, 'workspace_context_required', 'Garden placement requires a linked workspace context');
      }
      const placementObject = { ...bundle.lineageObject, selectedContextId: contextId };
      const ownership = lineageOwnership(node, userId, placementObject, contextDoc.data());
      if (!ownership.permissions.place) throw new ApiError(403, 'workspace_object_required', 'This composition is outside the authenticated workspace');
      if (payload.age !== undefined && payload.age !== null && (!Number.isFinite(Number(payload.age)) || Number(payload.age) < 0)) {
        throw new ApiError(400, 'invalid_age', 'Garden age cannot be negative');
      }
      if (payload.cellCount !== undefined && payload.cellCount !== null && (!Number.isFinite(Number(payload.cellCount)) || Number(payload.cellCount) < 0 || Number(payload.cellCount) > MAX_GARDEN_CELL_COUNT)) {
        throw new ApiError(400, 'invalid_cell_count', `Garden cellCount must be at most ${MAX_GARDEN_CELL_COUNT}`);
      }
      if (specimen?.biology?.cells && specimen.biology.cells.length > MAX_GARDEN_CELL_COUNT) {
        throw new ApiError(400, 'invalid_cell_count', `Garden specimen cellCount must be at most ${MAX_GARDEN_CELL_COUNT}`);
      }
      if (specimen?.biology?.genotypeHex && node?.genotypeHex) {
        if (comparableGenotypeHex(specimen.biology.genotypeHex) !== comparableGenotypeHex(node.genotypeHex)) {
          throw new ApiError(409, 'specimen_genotype_mismatch', 'Garden specimen genotype does not match the canonical lineage node');
        }
      }
      const requestedTargetAge = Math.max(0, Math.floor(Number(payload.age) || specimen?.biology?.age || 0));
      const requestedCellCount = Math.min(MAX_GARDEN_CELL_COUNT, Math.max(0, Math.floor(Number(payload.cellCount) || specimen?.biology?.cells?.length || 0)));
      let placementRevision = 0;
      let record: any = null;
      await db.runTransaction(async (tx) => {
        const [existing, stateDoc, freshObject, freshContext] = await Promise.all([
          tx.get(gardenRef),
          tx.get(stateRef),
          tx.get(bundle.objectRef),
          tx.get(contextObjectRef(db, userId, contextId)),
        ]);
        if (!freshObject.exists || !ownsLineageObject(freshObject.data(), userId, nodeId)
          || !freshContext.exists || !ownsContextObject(freshContext.data(), userId, contextId)
          || !normalizeContextLinks(freshObject.data()?.contextLinks).some((link) => link.contextId === contextId)) {
          throw new ApiError(409, 'workspace_changed', 'The Garden composition left this workspace before it was saved');
        }
        const existingData = existing.data() || {};
        const existingRecord = serverGardenRecord(existingData);
        const sameComposition = existing.exists && String(existingData.contextId || '') === contextId;
        const targetAge = sameComposition
          ? Math.max(existingRecord.targetAge, requestedTargetAge)
          : requestedTargetAge;
        const keepExistingTarget = sameComposition
          && existingRecord.targetAge > requestedTargetAge
          && Boolean(existingRecord.targetSpecimen?.biology);
        const freshLineageObject = freshObject.data() || {};
        const chainLink = compositionChainLink(freshLineageObject, contextId);
        placementRevision = Math.max(0, Math.floor(Number(stateDoc.data()?.placementRevision) || 0));
        let inheritedSlot = existingData.slotIndex ?? null;
        if (node.primaryParentNodeId) {
          const parentGardenRef = db.collection('users').doc(userId).collection('garden').doc(String(node.primaryParentNodeId));
          const parentGarden = await tx.get(parentGardenRef);
          if (parentGarden.exists) {
            inheritedSlot ??= parentGarden.data()?.slotIndex ?? null;
            tx.update(parentGardenRef, { status: 'superseded', slotIndex: null, updatedAt: now });
          }
        }
        record = {
          nodeId,
          contextId,
          compositionId: compositionId(nodeId, contextId),
          rootNodeId: String(node.rootNodeId || node.id || nodeId),
          primaryParentNodeId: node.primaryParentNodeId || null,
          generation: Math.max(0, Number(node.generation) || 0),
          genotypeHash: String(node.genotypeHash || ''),
          tonDnaId: chainLink?.tonDnaId ?? null,
          origin: freshLineageObject.origin,
          status: 'active',
          age: sameComposition ? existingRecord.gardenAge : 0,
          cellCount: sameComposition && existingRecord.growthInitialized
            ? existingRecord.cellCount
            : requestedCellCount,
          targetAge,
          gardenAge: sameComposition ? existingRecord.gardenAge : 0,
          targetSpecimen: keepExistingTarget
            ? existingRecord.targetSpecimen
            : specimen || existingRecord.targetSpecimen,
          gardenSpecimen: sameComposition ? existingRecord.gardenSpecimen : null,
          growthInitialized: sameComposition ? existingRecord.growthInitialized : false,
          growthRevision: sameComposition ? existingRecord.growthRevision : existingRecord.growthRevision + 1,
          pendingPollen: sameComposition ? existingRecord.pendingPollen : 0,
          pendingSeeds: sameComposition ? existingRecord.pendingSeeds : 0,
          preview: compositionPreview(freshLineageObject, contextId) || existingRecord.preview || null,
          lastGrowthAt: sameComposition ? existingData.lastGrowthAt || null : null,
          slotIndex: inheritedSlot,
          createdAt: existingData.createdAt || now,
          updatedAt: now,
        };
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
      const contextId = canonicalContextId(payload.contextId);
      const revision = asInteger(payload.revision, 0, Number.MAX_SAFE_INTEGER);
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
        if (String(doc.data()?.contextId || '') !== contextId || current.growthRevision !== revision) {
          throw new ApiError(409, 'garden_composition_changed', 'The Garden composition changed before growth initialization');
        }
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
      const contextId = canonicalContextId(payload.contextId);
      const revision = asInteger(payload.revision, 0, Number.MAX_SAFE_INTEGER);
      const userRef = db.collection('users').doc(userId);
      const gardenRef = userRef.collection('garden').doc(nodeId);
      const stateRef = userRef.collection('gardenState').doc('config');
      let result: any = null;
      let placementRevision = 0;
      await db.runTransaction(async (tx) => {
        const [doc, stateDoc, nodeDoc] = await Promise.all([
          tx.get(gardenRef),
          tx.get(stateRef),
          tx.get(db.collection('lineageNodes').doc(nodeId)),
        ]);
        if (!doc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Garden flower not found');
        const current = gardenRecordWithIdentity(doc, nodeDoc.data());
        if (String(current.contextId || '') !== contextId || current.compositionId !== compositionId(nodeId, contextId)) {
          throw new ApiError(409, 'garden_composition_changed', 'The Garden composition changed before removal');
        }
        if (current.growthRevision !== revision) throw new ApiError(409, 'garden_revision_conflict', 'Garden flower changed before removal');
        const specimen = removalSeedSpecimen(payload.specimen, current);
        result = {
          ...doc.data(),
          contextId: current.contextId,
          compositionId: current.compositionId,
          slotIndex: null,
          gardenSpecimen: specimen,
          gardenAge: 0,
          age: 0,
          cellCount: specimen?.biology?.cells?.length || 0,
          growthInitialized: Boolean(specimen),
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
      const nodeId = canonicalNodeId(payload.nodeId);
      const contextId = canonicalContextId(payload.contextId);
      const revision = asInteger(payload.revision, 0, Number.MAX_SAFE_INTEGER);
      const steps = asInteger(payload.steps, 1, 10_000);
      const requestedPollen = asInteger(payload.pollen, 0, 1_000_000, 0);
      const requestedSeeds = asInteger(payload.seeds, 0, 1_000_000, 0);
      let specimen: any;
      try { specimen = toServerSpecimenRecord(payload.specimen); }
      catch (error) { throw new ApiError(400, 'invalid_specimen', error instanceof Error ? error.message : 'Specimen snapshot is invalid'); }
      if (specimen.biology.cells.length > MAX_GARDEN_CELL_COUNT) {
        throw new ApiError(400, 'invalid_cell_count', `Garden specimen cellCount must be at most ${MAX_GARDEN_CELL_COUNT}`);
      }
      const userRef = db.collection('users').doc(userId);
      const stateRef = userRef.collection('gardenState').doc('config');
      const gardenRef = userRef.collection('garden').doc(nodeId);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const objectRef = lineageObjectRef(db, userId, nodeId);
      const contextObjRef = contextObjectRef(db, userId, contextId);
      let result: any = null;
      let checkpointUser: any = null;
      await db.runTransaction(async (tx) => {
        const [doc, stateDoc, userDoc, nodeDoc, objectDoc, contextDoc] = await Promise.all([
          tx.get(gardenRef),
          tx.get(stateRef),
          tx.get(userRef),
          tx.get(nodeRef),
          tx.get(objectRef),
          tx.get(contextObjRef),
        ]);
        if (!doc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Garden flower not found');
        if (!nodeDoc.exists || !objectDoc.exists || !ownsLineageObject(objectDoc.data(), userId, nodeId)
          || !contextDoc.exists || !ownsContextObject(contextDoc.data(), userId, contextId)
          || !normalizeContextLinks(objectDoc.data()?.contextLinks).some((link) => link.contextId === contextId)) {
          throw new ApiError(403, 'workspace_object_required', 'This Garden composition is outside the authenticated workspace');
        }
        if (specimen.biology.genotypeHex && nodeDoc.data()?.genotypeHex) {
          if (comparableGenotypeHex(specimen.biology.genotypeHex) !== comparableGenotypeHex(nodeDoc.data()?.genotypeHex)) {
            throw new ApiError(409, 'specimen_genotype_mismatch', 'Garden specimen genotype does not match the canonical lineage node');
          }
        }
        const slots = stateDoc.data()?.slots && typeof stateDoc.data()?.slots === 'object' ? stateDoc.data()?.slots : {};
        const extraSlotNodeIds = [...new Set(Object.values(slots).filter(Boolean).map(String))]
          .filter((slotNodeId) => slotNodeId !== nodeId);
        const extraSlotChecks = extraSlotNodeIds.length
          ? await Promise.all(extraSlotNodeIds.map(async (slotNodeId) => {
              const [slotNodeDoc, slotObjectDoc] = await Promise.all([
                tx.get(db.collection('lineageNodes').doc(slotNodeId)),
                tx.get(lineageObjectRef(db, userId, slotNodeId)),
              ]);
              return { slotNodeId, valid: slotNodeDoc.exists && slotObjectDoc.exists && ownsLineageObject(slotObjectDoc.data(), userId, slotNodeId) };
            }))
          : [];
        if (extraSlotChecks.some((entry) => !entry.valid)) {
          throw new ApiError(403, 'workspace_object_required', 'An occupied Garden slot references an inaccessible lineage node');
        }
        const occupiedSlots = Math.max(1, 1 + extraSlotChecks.length);
        const current = serverGardenRecord(doc.data() || {});
        if (String(doc.data()?.contextId || '') !== contextId) {
          throw new ApiError(409, 'garden_composition_changed', 'The Garden placement now references another chemical context');
        }
        if (current.growthRevision !== revision) throw new ApiError(409, 'garden_revision_conflict', 'Garden flower changed on another device');
        if (doc.data()?.slotIndex == null || doc.data()?.status !== 'active' || !doc.data()?.lastGrowthAt) throw new ApiError(409, 'garden_growth_paused', 'Garden flower is not actively placed');
        const rawElapsedMs = now - Number(doc.data()?.lastGrowthAt);
        if (!Number.isFinite(rawElapsedMs) || rawElapsedMs < GARDEN_STEP_MS) {
          throw new ApiError(409, 'garden_growth_ahead', 'Garden growth exceeds elapsed time or target age');
        }
        const elapsedMs = Math.min(rawElapsedMs, MAX_CHECKPOINT_ELAPSED_MS);
        const due = Math.floor(elapsedMs / GARDEN_STEP_MS);
        const allowed = Math.min(due, Math.max(0, current.targetAge - current.gardenAge));
        if (steps > allowed || Number(specimen.biology.age) !== current.gardenAge + steps) throw new ApiError(409, 'garden_growth_ahead', 'Garden growth exceeds elapsed time or target age');
        const previousBiology = current.gardenSpecimen?.biology || {};
        const pollenDelta = Number(specimen.biology.nextParticleId || 0) - Number(previousBiology.nextParticleId || 0);
        const seedDelta = Number(specimen.biology.nextSeedId || 0) - Number(previousBiology.nextSeedId || 0);
        const cellStepBound = Math.max(previousBiology.cells?.length || 0, specimen.biology.cells.length) * steps;
        if (pollenDelta !== requestedPollen || seedDelta !== requestedSeeds || requestedPollen > cellStepBound * 3 || requestedSeeds > cellStepBound) {
          throw new ApiError(409, 'garden_yield_mismatch', 'Garden yield does not match the biological checkpoint');
        }
        const maxCheckpointYield = Math.max(0, Math.floor(elapsedMs * occupiedSlots * GARDEN_MAX_YIELD_RATE_PER_MS));
        const pollen = Math.min(requestedPollen, maxCheckpointYield);
        const seeds = Math.min(requestedSeeds, maxCheckpointYield);
        const tonDnaId = doc.data()?.tonDnaId ?? null;
        const chainLinkedAt = Number(doc.data()?.chainLinkedAt) || 0;
        const pollenActive = tonDnaId !== null && (!chainLinkedAt || chainLinkedAt <= Number(doc.data()?.lastGrowthAt));
        const creditedPollen = pollenActive ? pollen : 0;
        if (userDoc.exists) {
          const sourceUser = userDoc.data() || {};
          const user = rollUserRecord(sourceUser, now);
          if (!pollenActive && pollen > 0) {
            const bankedGain = Math.floor(pollen * 0.5);
            const nextBanked = Math.min(MAX_BANKED_POLLEN, (user.bankedPollen || 0) + bankedGain);
            if (nextBanked !== user.bankedPollen) {
              user.bankedPollen = nextBanked;
              bumpUserRevision(user);
              tx.set(userRef, user);
            }
          } else if (hasVisibleUserChange(sourceUser, user, now)) {
            bumpUserRevision(user);
            tx.set(userRef, user);
          }
          checkpointUser = user;
        }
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
      return res.status(200).json({
        item: serverGardenRecord(result),
        ...(checkpointUser ? { user: userSnapshot(checkpointUser, now), ...userEnvelopeExtras(checkpointUser, now) } : {}),
      });
    }

    if (action === 'setGardenStatus') {
      const nodeId = canonicalNodeId(payload.nodeId);
      const contextId = canonicalContextId(payload.contextId);
      const status = asString(payload.status, 'garden_status', 16);
      if (!['active', 'archived'].includes(status)) throw new ApiError(400, 'invalid_garden_status', 'Garden status is invalid');
      const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
      const gardenDoc = await gardenRef.get();
      if (!gardenDoc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Garden flower not found');
      if (String(gardenDoc.data()?.contextId || '') !== contextId) {
        throw new ApiError(409, 'garden_composition_changed', 'The Garden placement now references another chemical context');
      }
      await gardenRef.update({ status, updatedAt: now });
      return res.status(200).json({ item: { nodeId, ...serverGardenRecord(gardenDoc.data() || {}), status, updatedAt: now } });
    }

    if (action === 'previewDeleteSubtree' || action === 'deleteLocalSubtree') {
      const nodeId = canonicalNodeId(payload.nodeId);
      const subtree = await workspaceLineageSubtree(userId, nodeId);
      if (!subtree.length) throw new ApiError(404, 'lineage_not_found', 'Lineage node not found');
      const rows = subtree.map(({ node, object }) => ({ id: node.id, ...node.data(), lineageObject: object.data() }));
      const userRef = db.collection('users').doc(userId);
      const gardenRefs = rows.map((node: any) => userRef.collection('garden').doc(node.id));
      const token = crypto.createHash('sha256').update(rows
        .map((node: any) => `${node.id}:${node.lineageObject.updatedAt || node.lineageObject.createdAt || 0}`)
        .sort().join('|')).digest('hex');
      const blockers = rows
        .filter((node: any) => Boolean(node.lineageObject.mintPending))
        .map((node: any) => ({ nodeId: node.id, reason: 'mint-pending' }));
      const preview = {
        nodeId,
        parentNodeId: rows.find((node: any) => node.id === nodeId)?.primaryParentNodeId || null,
        nodes: rows.map((node: any) => ({
          id: node.id,
          generation: Number(node.generation) || 0,
          tonDnaId: selectedChainLink(node.lineageObject)?.tonDnaId ?? null,
        })),
        blockers,
        token,
      };
      if (action === 'previewDeleteSubtree') return res.status(200).json(preview);
      if (blockers.length) throw new ApiError(409, 'mint_already_pending', 'Resolve pending mints before deleting this workspace subtree');
      if (asString(payload.token, 'deletion_token', 64) !== token) throw new ApiError(409, 'lineage_subtree_changed', 'The lineage changed; review deletion again');
      const root: any = rows.find((node: any) => node.id === nodeId);
      const stateRef = userRef.collection('gardenState').doc('config');
      const parentGardenRef = root.primaryParentNodeId ? userRef.collection('garden').doc(String(root.primaryParentNodeId)) : null;
      let placementRevision = 0;
      await db.runTransaction(async (tx) => {
        const [freshObjects, freshGarden, parentGarden, stateDoc] = await Promise.all([
          Promise.all(subtree.map(({ object }) => tx.get(object.ref))),
          Promise.all(gardenRefs.map((ref) => tx.get(ref))),
          parentGardenRef ? tx.get(parentGardenRef) : Promise.resolve(null),
          tx.get(stateRef),
        ]);
        const freshToken = crypto.createHash('sha256').update(freshObjects.map((doc) => {
          const object: any = doc.data() || {};
          return `${doc.id}:${object.updatedAt || object.createdAt || 0}`;
        }).sort().join('|')).digest('hex');
        if (freshObjects.some((doc) => !doc.exists || !ownsLineageObject(doc.data(), userId, doc.id)) || freshToken !== token) {
          throw new ApiError(409, 'lineage_subtree_changed', 'The lineage changed; review deletion again');
        }
        freshObjects.forEach((doc) => tx.delete(doc.ref));
        freshGarden.forEach((doc) => { if (doc.exists) tx.delete(doc.ref); });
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
      const nodeId = canonicalNodeId(payload.nodeId);
      const contextId = canonicalContextId(payload.contextId);
      const userRef = db.collection('users').doc(userId);
      const gardenRef = userRef.collection('garden').doc(nodeId);
      const stateRef = userRef.collection('gardenState').doc('config');
      let placementRevision = 0;
      await db.runTransaction(async (tx) => {
        const [gardenDoc, stateDoc] = await Promise.all([tx.get(gardenRef), tx.get(stateRef)]);
        if (!gardenDoc.exists) throw new ApiError(404, 'garden_flower_not_found', 'Garden flower not found');
        if (String(gardenDoc.data()?.contextId || '') !== contextId) {
          throw new ApiError(409, 'garden_composition_changed', 'The Garden placement now references another chemical context');
        }
        tx.delete(gardenRef);
        const slots: Record<string, string> = { ...(stateDoc.data()?.slots || {}) };
        for (const [key, occupantId] of Object.entries(slots)) if (occupantId === nodeId) delete slots[key];
        placementRevision = Math.max(0, Math.floor(Number(stateDoc.data()?.placementRevision) || 0)) + 1;
        tx.set(stateRef, {
          slots,
          placementRevision,
          updatedAt: now,
        }, { merge: true });
      });
      return res.status(200).json({ nodeId, contextId, placementDeleted: true, placementRevision });
    }

    if (action === 'commitMutationCandidate') {
      const requestId = asString(payload.requestId, 'request_id', 80).replace(/[^a-zA-Z0-9_-]/g, '_');
      const batchId = asString(payload.batchId, 'batch_id', 120);
      const candidateId = asString(payload.candidateId, 'candidate_id', 160);
      const parentNodeId = canonicalNodeId(payload.parentNodeId);
      const nodeId = canonicalNodeId(payload.nodeId);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nodeId)) {
        throw new ApiError(400, 'invalid_node_id', 'Mutation node id must be a UUID v4');
      }
      const rawSecondaryParentNodeId = payload.secondaryParentNodeId !== undefined
        && payload.secondaryParentNodeId !== null
        && String(payload.secondaryParentNodeId).trim() !== ''
        ? canonicalNodeId(payload.secondaryParentNodeId)
        : null;
      if (rawSecondaryParentNodeId === nodeId) {
        throw new ApiError(400, 'invalid_parent_node_id', 'Secondary parent cannot match child node');
      }
      const secondaryParentNodeId = rawSecondaryParentNodeId === parentNodeId ? null : rawSecondaryParentNodeId;
      const genotypeHex = canonicalGenotypeHex(payload.genotypeHex);
      const explicitContext = Array.isArray(payload.contextSource) && payload.contextSource.length
        ? validateContextSource(payload.contextSource)
        : null;
      const contextData = explicitContext ? serializeContextSource(explicitContext) : null;
      const selectedContextId = explicitContext
        ? contextDataHash(contextData!)
        : canonicalContextId(payload.selectedContextId);
      const linkKind = explicitContext ? CONTEXT_LINK_KIND.EXPLICIT : CONTEXT_LINK_KIND.INHERITED;
      const fingerprint = crypto.createHash('sha256').update(JSON.stringify({
        batchId,
        candidateId,
        parentNodeId,
        ...(secondaryParentNodeId ? { secondaryParentNodeId } : {}),
        nodeId,
        genotypeHex,
        selectedContextId,
      })).digest('hex');
      const userRef = db.collection('users').doc(userId);
      const eventRef = db.collection('gameEvents').doc(`${userId}_mutation-${requestId}`);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const objectRef = lineageObjectRef(db, userId, nodeId);
      const parentRef = db.collection('lineageNodes').doc(parentNodeId);
      const parentObjectRef = lineageObjectRef(db, userId, parentNodeId);
      const secondaryParentRef = secondaryParentNodeId ? db.collection('lineageNodes').doc(secondaryParentNodeId) : null;
      const secondaryParentObjectRef = secondaryParentNodeId ? lineageObjectRef(db, userId, secondaryParentNodeId) : null;
      const contextRef = db.collection('chemicalContexts').doc(selectedContextId);
      const selectedContextObjectRef = contextObjectRef(db, userId, selectedContextId);

      const committed = await db.runTransaction(async (tx) => {
        const [
          eventDoc,
          userDoc,
          existingNode,
          existingObject,
          parentDoc,
          parentObjectDoc,
          secondaryParentDoc,
          secondaryParentObjectDoc,
          contextDoc,
          contextObjectDoc,
        ] = await Promise.all([
          tx.get(eventRef),
          tx.get(userRef),
          tx.get(nodeRef),
          tx.get(objectRef),
          tx.get(parentRef),
          tx.get(parentObjectRef),
          secondaryParentRef ? tx.get(secondaryParentRef) : Promise.resolve(null),
          secondaryParentObjectRef ? tx.get(secondaryParentObjectRef) : Promise.resolve(null),
          tx.get(contextRef),
          tx.get(selectedContextObjectRef),
        ]);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        const source = userDoc.data() || {};
        const user = rollUserRecord(source, now);
        if (eventDoc.exists) {
          if (eventDoc.data()?.fingerprint !== fingerprint) {
            throw new ApiError(409, 'mutation_request_conflict', 'This mutation request id belongs to another candidate');
          }
          if (hasVisibleUserChange(source, user, now)) {
            bumpUserRevision(user);
            tx.set(userRef, user);
          }
          return { user, result: eventDoc.data()?.result };
        }
        if (!parentDoc.exists) throw new ApiError(404, 'parent_not_found', 'Parent lineage genotype not found');
        if (!parentObjectDoc.exists || !ownsLineageObject(parentObjectDoc.data(), userId, parentNodeId)) {
          throw new ApiError(403, 'workspace_parent_required', 'The parent genotype must be in the authenticated workspace');
        }
        if (secondaryParentNodeId) {
          if (!secondaryParentDoc?.exists) {
            throw new ApiError(404, 'secondary_parent_not_found', 'Secondary parent lineage genotype not found');
          }
          if (!secondaryParentObjectDoc?.exists || !ownsLineageObject(secondaryParentObjectDoc.data(), userId, secondaryParentNodeId)) {
            throw new ApiError(403, 'workspace_parent_required', 'The secondary parent genotype must be in the authenticated workspace');
          }
        }
        if (String(parentObjectDoc.data()?.selectedContextId || '') !== selectedContextId && !explicitContext) {
          throw new ApiError(409, 'inherited_context_changed', 'The parent selected another context; regenerate this mutation batch');
        }
        if (existingNode.exists || existingObject.exists) {
          throw new ApiError(409, 'mutation_node_conflict', 'The mutation node identity is already in use');
        }

        let selectedContextObject: any = contextObjectDoc.exists
          ? normalizedContextObject(contextObjectDoc.data(), selectedContextId, userId, undefined, now)
          : null;
        let contextToCreate: Record<string, any> | null = null;
        if (explicitContext) {
          if (contextDoc.exists) {
            let existingHash = '';
            try {
              existingHash = contextDataHash(serializeContextSource(contextDoc.data()?.source));
            } catch {}
            if (String(contextDoc.data()?.hash || '') !== selectedContextId || existingHash !== selectedContextId) {
              throw new ApiError(409, 'immutable_context_conflict', 'The canonical context identity is already bound to different chemistry');
            }
          } else {
            contextToCreate = {
              id: selectedContextId,
              hash: selectedContextId,
              name: `Generation ${Math.max(0, Number(parentDoc.data()?.generation) || 0) + 1} context`,
              source: explicitContext,
              contextData,
              stats: null,
              createdByUserId: userId,
              createdAt: now,
            };
          }
          if (!selectedContextObject) {
            selectedContextObject = localContextObject(selectedContextId, userId, now);
          }
        } else if (!contextDoc.exists || !selectedContextObject) {
          throw new ApiError(409, 'workspace_context_required', 'The inherited parent context is unavailable');
        }

        const parent: any = parentDoc.data() || {};
        const generation = Math.max(0, Number(parent.generation) || 0) + 1;
        const node = {
          id: nodeId,
          genotypeHex,
          genotypeHash: crypto.createHash('sha256').update(genotypeHex).digest('hex'),
          parentNodeIds: secondaryParentNodeId ? [parentNodeId, secondaryParentNodeId] : [parentNodeId],
          primaryParentNodeId: parentNodeId,
          secondaryParentNodeId,
          rootNodeId: String(parent.rootNodeId || parentNodeId),
          generation,
          createdByUserId: userId,
          source: 'mutation',
          createdAt: now,
        };
        const lineageObject = createLineageObject({
          nodeId,
          ownerUserId: userId,
          origin: LINEAGE_OBJECT_ORIGIN.LOCAL_ORIGINAL,
          selectedContextId,
          contextLinks: [contextLink(
            selectedContextId,
            linkKind,
            explicitContext ? null : parentNodeId,
            now,
          )],
          createdAt: now,
          updatedAt: now,
        });

        const limits = resourceLimits(Boolean(user.license?.active));
        if (user.seeds.used >= limits.seeds) {
          throw new ApiError(409, 'seeds_empty', 'No mutation seeds remain today');
        }
        const referrerRef = user.referredBy
          ? db.collection('users').doc(String(user.referredBy))
          : null;
        const [referrerDoc, referralQualificationDoc] = referrerRef
          ? await Promise.all([
            tx.get(referrerRef),
            tx.get(referrerRef.collection('notifications').doc(`referral-qualified-${userId}`)),
          ])
          : [null, null];
        const referrerSource = referrerDoc?.exists ? referrerDoc.data() || {} : null;
        const accepted = applyAcceptedGeneration(user, userId, referrerSource, now, {
          referralAlreadyQualified: Boolean(referralQualificationDoc?.exists),
        });
        const notifications: PendingNotification[] = accepted.notifications;

        const projectedNode = projectWorkspaceNode(
          node,
          userId,
          lineageObject,
          new Map([[selectedContextId, selectedContextObject]]),
        );
        const result = {
          node: projectedNode,
          batchId,
          candidateId,
          generation: user.acceptedGenerations,
          rewardCoins: accepted.rewardCoins,
        };
        if (contextToCreate) tx.create(contextRef, contextToCreate);
        tx.create(nodeRef, node);
        tx.create(objectRef, lineageObject);
        tx.set(selectedContextObjectRef, {
          ...selectedContextObject,
          updatedAt: Math.max(now, Number(selectedContextObject.updatedAt || 0)),
        });
        tx.update(parentObjectRef, {
          updatedAt: Math.max(now, Number(parentObjectDoc.data()?.updatedAt || 0) + 1),
        });
        if (accepted.referrer && referrerDoc?.exists
          && hasVisibleUserChange(referrerSource || {}, accepted.referrer, now)) {
          bumpUserRevision(accepted.referrer);
          tx.set(referrerDoc.ref, accepted.referrer);
        }
        user.unreadNotifications += notifications.filter((item) => item.userId === userId).length;
        bumpUserRevision(user);
        tx.set(userRef, user);
        notifications.forEach((notification) => {
          notificationWrite(tx, db, notification.userId, notification.id, notification, now);
        });
        tx.create(eventRef, {
          userId,
          action,
          requestId,
          fingerprint,
          result,
          createdAt: now,
        });
        return { user, result };
      });
      if (!committed.result?.node) {
        throw new ApiError(409, 'mutation_result_missing', 'The committed mutation could not be restored');
      }
      return res.status(200).json({
        ...committed.result,
        user: userSnapshot(committed.user, now),
        ...userEnvelopeExtras(committed.user, now),
      });
    }

    if (action === 'saveContext') {
      const source = validateContextSource(payload.source);
      const contextData = serializeContextSource(source);
      const hash = contextDataHash(contextData);
      const contextRef = db.collection('chemicalContexts').doc(hash);
      const objectRef = contextObjectRef(db, userId, hash);
      const name = String(payload.name || `Context ${hash.slice(0, 6)}`).slice(0, 64);
      await db.runTransaction(async (tx) => {
        const [contextDoc, objectDoc] = await Promise.all([tx.get(contextRef), tx.get(objectRef)]);
        if (contextDoc.exists) {
          let existingHash = '';
          let existingData = '';
          try {
            existingData = serializeContextSource(contextDoc.data()?.source);
            existingHash = contextDataHash(existingData);
          } catch {}
          if (String(contextDoc.data()?.hash || '') !== hash || existingHash !== hash) {
            throw new ApiError(409, 'immutable_context_conflict', 'The canonical context identity is already bound to different chemistry');
          }
          if (contextDoc.data()?.contextData && contextDoc.data()?.contextData !== existingData) {
            throw new ApiError(409, 'immutable_context_conflict', 'The canonical context serialization is inconsistent');
          }
        }
        if (!contextDoc.exists) tx.create(contextRef, {
          id: hash,
          hash,
          name,
          source,
          contextData,
          stats: payload.stats && typeof payload.stats === 'object' ? payload.stats : null,
          createdByUserId: userId,
          createdAt: now,
        });
        const nextObject = objectDoc.exists
          ? normalizedContextObject(objectDoc.data(), hash, userId, undefined, now)
          : { ...localContextObject(hash, userId, now), name };
        if (!nextObject) {
          throw new ApiError(409, 'context_object_conflict', 'The workspace context identity is invalid');
        }
        if (!objectDoc.exists) tx.create(objectRef, nextObject);
        else if (!ownsContextObject(objectDoc.data(), userId, hash)) {
          tx.set(objectRef, { ...nextObject, name: objectDoc.data()?.name || name });
        }
      });
      return res.status(200).json({ contextId: hash, hash, contextData, hashUint256: BigInt(`0x${hash}`).toString() });
    }

    if (action === 'saveNode') {
      const genotypeHex = canonicalGenotypeHex(payload.genotypeHex);
      const parentNodeIds: string[] = Array.isArray(payload.parentNodeIds)
        ? Array.from(new Set<string>(payload.parentNodeIds.map((id: unknown) => canonicalNodeId(id)))).slice(0, 2)
        : [];
      const primaryParentNodeId = payload.primaryParentNodeId ? canonicalNodeId(payload.primaryParentNodeId) : null;
      const selectedContextId = canonicalContextId(payload.selectedContextId);
      const requestedLinkKind = payload.contextLinkKind === CONTEXT_LINK_KIND.INHERITED
        ? CONTEXT_LINK_KIND.INHERITED
        : CONTEXT_LINK_KIND.EXPLICIT;
      if (parentNodeIds.length && (!primaryParentNodeId || !parentNodeIds.includes(primaryParentNodeId))) {
        throw new ApiError(400, 'invalid_primary_parent', 'Primary parent must be in the parent set');
      }
      if (!parentNodeIds.length && requestedLinkKind !== CONTEXT_LINK_KIND.EXPLICIT) {
        throw new ApiError(400, 'root_context_required', 'Root genotype requires an explicit context link');
      }

      const nodeId = payload.nodeId ? canonicalNodeId(payload.nodeId) : crypto.randomUUID();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nodeId)) {
        throw new ApiError(400, 'invalid_node_id', 'Node id must be a UUID v4');
      }
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const objectRef = lineageObjectRef(db, userId, nodeId);
      const parentRefs = parentNodeIds.map((id) => db.collection('lineageNodes').doc(id));
      const parentObjectRefs = parentNodeIds.map((id) => lineageObjectRef(db, userId, id));
      const contextRef = db.collection('chemicalContexts').doc(selectedContextId);
      const selectedContextObjectRef = contextObjectRef(db, userId, selectedContextId);
      const created = await db.runTransaction(async (tx) => {
        const [existingNode, existingObject, parents, parentObjects, contextDoc, selectedContextObject] = await Promise.all([
          tx.get(nodeRef),
          tx.get(objectRef),
          Promise.all(parentRefs.map((ref) => tx.get(ref))),
          Promise.all(parentObjectRefs.map((ref) => tx.get(ref))),
          tx.get(contextRef),
          tx.get(selectedContextObjectRef),
        ]);
        if (parents.some((doc) => !doc.exists)) throw new ApiError(404, 'parent_not_found', 'Parent lineage genotype not found');
        if (parentObjects.some((doc, index) => !doc.exists || !ownsLineageObject(doc.data(), userId, parentNodeIds[index]))) {
          throw new ApiError(403, 'workspace_parent_required', 'Every parent genotype must be in the authenticated workspace');
        }
        const selectedContext = selectedContextObject.exists
          ? normalizedContextObject(selectedContextObject.data(), selectedContextId, userId, undefined, now)
          : null;
        if (!contextDoc.exists || !selectedContext) {
          throw new ApiError(403, 'workspace_context_required', 'The selected context must be in the authenticated workspace');
        }

        const primary: any = primaryParentNodeId
          ? parents[parentNodeIds.indexOf(primaryParentNodeId)]?.data()
          : null;
        const primaryObject: any = primaryParentNodeId
          ? parentObjects[parentNodeIds.indexOf(primaryParentNodeId)]?.data()
          : null;
        if (requestedLinkKind === CONTEXT_LINK_KIND.INHERITED && String(primaryObject?.selectedContextId || '') !== selectedContextId) {
          throw new ApiError(409, 'inherited_context_changed', 'The primary parent selected another context; review the draft');
        }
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
          createdByUserId: userId,
          source: ['generated', 'mutation', 'context', 'acquired', 'crossover'].includes(payload.source) ? payload.source : 'mutation',
          createdAt: now,
        };
        const link = contextLink(selectedContextId, requestedLinkKind, primaryParentNodeId, now);
        const lineageObject = createLineageObject({
          nodeId,
          ownerUserId: userId,
          origin: LINEAGE_OBJECT_ORIGIN.LOCAL_ORIGINAL,
          selectedContextId,
          contextLinks: [link],
          createdAt: now,
          updatedAt: now,
        });
        if (existingNode.exists) {
          if (!immutableGenotypeEqual(existingNode.data(), node)) {
            throw new ApiError(409, 'immutable_genotype_conflict', 'The genotype identity is already bound to different bytes or ancestry');
          }
          if (!existingObject.exists || !ownsLineageObject(existingObject.data(), userId, nodeId)) {
            throw new ApiError(409, 'workspace_object_conflict', 'The genotype identity already exists outside this workspace');
          }
          if (String(existingObject.data()?.selectedContextId || '') !== selectedContextId) {
            throw new ApiError(409, 'workspace_changed', 'The persisted genotype selected another context; reload the workspace');
          }
          return projectWorkspaceNode(
            { id: existingNode.id, ...existingNode.data() },
            userId,
            existingObject.data(),
            new Map([[selectedContextId, selectedContext]]),
          );
        }
        if (existingObject.exists) throw new ApiError(409, 'workspace_object_conflict', 'The workspace identity already exists without its genotype');
        tx.create(nodeRef, node);
        tx.create(objectRef, lineageObject);
        tx.set(selectedContextObjectRef, {
          ...selectedContext,
          updatedAt: Math.max(now, Number(selectedContextObject.data()?.updatedAt || 0) + 1),
        });
        parentObjectRefs.forEach((ref, index) => tx.update(ref, {
          updatedAt: Math.max(now, Number(parentObjects[index].data()?.updatedAt || 0) + 1),
        }));
        return projectWorkspaceNode(node, userId, lineageObject, new Map([[selectedContextId, selectedContext]]));
      });
      return res.status(200).json({ node: created });
    }

    if (action === 'setContext') {
      const nodeId = canonicalNodeId(payload.nodeId);
      const contextId = canonicalContextId(payload.contextId);
      const objectSnapshot = await db.collection('users').doc(userId).collection('lineageObjects').get();
      const objectMap = new Map(objectSnapshot.docs
        .filter((doc) => ownsLineageObject(doc.data(), userId, doc.id))
        .map((doc) => [doc.id, doc]));
      const targetObject = objectMap.get(nodeId);
      if (!targetObject) throw new ApiError(403, 'workspace_object_required', 'This genotype is outside the authenticated workspace');
      if (targetObject.data()?.mintPending) throw new ApiError(409, 'mint_already_pending', 'Resolve the pending mint before changing its chemical context');
      const [canonicalContext, contextObject, ...nodeDocs] = await Promise.all([
        db.collection('chemicalContexts').doc(contextId).get(),
        contextObjectRef(db, userId, contextId).get(),
        ...[...objectMap.keys()].map((id) => db.collection('lineageNodes').doc(id).get()),
      ]);
      const selectedContext = contextObject.exists
        ? normalizedContextObject(contextObject.data(), contextId, userId, undefined, now)
        : null;
      if (!canonicalContext.exists || !selectedContext) {
        throw new ApiError(403, 'workspace_context_required', 'The selected context is outside the authenticated workspace');
      }
      const nodeMap = new Map(nodeDocs.filter((doc) => doc.exists).map((doc) => [doc.id, doc]));
      if (!nodeMap.has(nodeId)) throw new ApiError(404, 'node_not_found', 'Lineage genotype not found');
      const updates = new Map<string, any>();
      updates.set(nodeId, withSelectedContext(targetObject.data(), contextLink(contextId, CONTEXT_LINK_KIND.EXPLICIT, null, now), now));
      const frontier = [nodeId];
      while (frontier.length) {
        const parentId = frontier.shift()!;
        for (const [childId, childNode] of nodeMap) {
          if (String(childNode.data()?.primaryParentNodeId || '') !== parentId || updates.has(childId)) continue;
          const childObjectDoc = objectMap.get(childId);
          if (!childObjectDoc) continue;
          const selected = selectedContextLink(childObjectDoc.data());
          if (selected?.kind !== CONTEXT_LINK_KIND.INHERITED || selected.parentNodeId !== parentId) continue;
          const next = withSelectedContext(
            {
              ...childObjectDoc.data(),
              contextLinks: normalizeContextLinks(childObjectDoc.data()?.contextLinks)
                .filter((link) => link.contextId !== selected.contextId),
            },
            contextLink(contextId, CONTEXT_LINK_KIND.INHERITED, parentId, now),
            now,
          );
          updates.set(childId, next);
          frontier.push(childId);
        }
      }
      await db.runTransaction(async (tx) => {
        const [freshWorkspace, freshContext] = await Promise.all([
          Promise.all([...objectMap.keys()].map((id) => tx.get(lineageObjectRef(db, userId, id)))),
          tx.get(contextObject.ref),
        ]);
        const freshById = new Map(freshWorkspace.map((doc) => [doc.id, doc]));
        const pendingParentIds = new Set<string>();
        for (const doc of freshWorkspace) {
          if (!doc.data()?.mintPending) continue;
          for (const parentId of nodeMap.get(doc.id)?.data()?.parentNodeIds || []) pendingParentIds.add(String(parentId));
        }
        const fresh = [...updates.keys()].map((id) => freshById.get(id)!);
        const freshSelectedContext = freshContext.exists
          ? normalizedContextObject(freshContext.data(), contextId, userId, undefined, now)
          : null;
        if (!freshSelectedContext
          || [...updates.keys()].some((id) => pendingParentIds.has(id)) || fresh.some((doc) => {
          const original = objectMap.get(doc.id)?.data() || {};
          const current = doc.data() || {};
          return !doc.exists || !ownsLineageObject(current, userId, doc.id)
            || current.mintPending
            || Number(current.updatedAt || 0) !== Number(original.updatedAt || 0);
        })) {
          throw new ApiError(409, 'workspace_changed', 'The lineage workspace changed; review it again');
        }
        [...updates].forEach(([id, object]) => tx.set(lineageObjectRef(db, userId, id), object));
        tx.set(contextObject.ref, {
          ...freshSelectedContext,
          updatedAt: Math.max(now, Number(freshContext.data()?.updatedAt || 0) + 1),
        });
      });
      const updated = [...updates].map(([id, object]) => projectWorkspaceNode(
        { id, ...nodeMap.get(id)?.data() },
        userId,
        object,
        new Map([[contextId, selectedContext]]),
      ));
      return res.status(200).json({ contextId, nodes: updated });
    }

    if (action === 'clearContext') {
      const nodeId = canonicalNodeId(payload.nodeId);
      const bundle = await workspaceBundle(userId, nodeId);
      if (bundle.lineageObject.mintPending) {
        throw new ApiError(409, 'mint_already_pending', 'Resolve the pending mint before changing its chemical context');
      }
      const parentNodeId = String(bundle.node.primaryParentNodeId || '');
      const selected = selectedContextLink(bundle.lineageObject);
      if (!parentNodeId || selected?.kind !== CONTEXT_LINK_KIND.EXPLICIT) {
        throw new ApiError(409, 'context_override_required', 'This genotype has no removable explicit context link');
      }
      const [parentObjectDoc, parentNodeDoc, objectSnapshot, childNodeSnapshot] = await Promise.all([
        lineageObjectRef(db, userId, parentNodeId).get(),
        db.collection('lineageNodes').doc(parentNodeId).get(),
        db.collection('users').doc(userId).collection('lineageObjects').get(),
        db.collection('lineageNodes').where('parentNodeIds', 'array-contains', nodeId).limit(MAX_SUBTREE_NODES).get(),
      ]);
      if (!parentObjectDoc.exists || !parentNodeDoc.exists || !ownsLineageObject(parentObjectDoc.data(), userId, parentNodeId)) {
        throw new ApiError(409, 'workspace_parent_required', 'The primary parent is outside the authenticated workspace');
      }
      const dependent = objectSnapshot.docs.find((doc) => {
        const link = selectedContextLink(doc.data());
        return doc.id !== nodeId && link?.kind === CONTEXT_LINK_KIND.INHERITED
          && link.parentNodeId === nodeId && link.contextId === selected.contextId;
      });
      if (dependent) throw new ApiError(409, 'context_link_in_use', 'A child still inherits through this context link');
      const parentContextId = canonicalContextId(parentObjectDoc.data()?.selectedContextId);
      const parentContextObject = await contextObjectRef(db, userId, parentContextId).get();
      if (!parentContextObject.exists || !ownsContextObject(parentContextObject.data(), userId, parentContextId)) {
        throw new ApiError(409, 'workspace_context_required', 'The parent selected context is unavailable');
      }
      const inheritedLink = contextLink(parentContextId, CONTEXT_LINK_KIND.INHERITED, parentNodeId, now);
      const nextObject = await db.runTransaction(async (tx) => {
        const [freshTarget, freshParent, freshContext, freshChildren] = await Promise.all([
          tx.get(bundle.objectRef),
          tx.get(parentObjectDoc.ref),
          tx.get(parentContextObject.ref),
          Promise.all(childNodeSnapshot.docs.map((child) => tx.get(lineageObjectRef(db, userId, child.id)))),
        ]);
        const target: any = freshTarget.data() || {};
        if (!freshTarget.exists || !ownsLineageObject(target, userId, nodeId)
          || target.mintPending
          || Number(target.updatedAt || 0) !== Number(bundle.lineageObject.updatedAt || 0)
          || !freshParent.exists || !ownsLineageObject(freshParent.data(), userId, parentNodeId)
          || String(freshParent.data()?.selectedContextId || '') !== parentContextId
          || !freshContext.exists || !ownsContextObject(freshContext.data(), userId, parentContextId)
          || freshChildren.some((child) => child.data()?.mintPending)) {
          throw new ApiError(409, 'workspace_changed', 'The lineage workspace changed; review it again');
        }
        const updated = withSelectedContext(target, inheritedLink, now);
        tx.set(bundle.objectRef, updated);
        return updated;
      });
      const updated = projectWorkspaceNode(bundle.node, userId, nextObject, new Map([[parentContextId, parentContextObject.data()]]));
      return res.status(200).json({ nodes: [updated] });
    }

    if (action === 'removeContextLink') {
      const nodeId = canonicalNodeId(payload.nodeId);
      const contextId = canonicalContextId(payload.contextId);
      const bundle = await workspaceBundle(userId, nodeId);
      if (bundle.lineageObject.selectedContextId === contextId) {
        throw new ApiError(409, 'selected_context_link', 'Select another context before removing this link');
      }
      const [objectSnapshot, gardenDoc] = await Promise.all([
        db.collection('users').doc(userId).collection('lineageObjects').get(),
        db.collection('users').doc(userId).collection('garden').doc(nodeId).get(),
      ]);
      const dependent = objectSnapshot.docs.find((doc) => normalizeContextLinks(doc.data()?.contextLinks).some((link) => (
        link.kind === CONTEXT_LINK_KIND.INHERITED && link.parentNodeId === nodeId && link.contextId === contextId
      )));
      if (dependent) throw new ApiError(409, 'context_link_in_use', 'A child still inherits through this context link');
      if (gardenDoc.exists && String(gardenDoc.data()?.contextId || '') === contextId) {
        throw new ApiError(409, 'context_link_in_garden', 'Remove or replace the Garden placement before unlinking this context');
      }
      const nextObject = createLineageObject({
        ...bundle.lineageObject,
        contextLinks: normalizeContextLinks(bundle.lineageObject.contextLinks).filter((link) => link.contextId !== contextId),
        updatedAt: now,
      });
      await bundle.objectRef.set(nextObject);
      return res.status(200).json({ nodeId, contextId, removed: true });
    }

    if (action === 'deleteContextObject') {
      const contextId = canonicalContextId(payload.contextId);
      const objectRef = contextObjectRef(db, userId, contextId);
      const [objectDoc, lineageObjects, gardenLinks] = await Promise.all([
        objectRef.get(),
        db.collection('users').doc(userId).collection('lineageObjects').get(),
        db.collection('users').doc(userId).collection('garden').where('contextId', '==', contextId).limit(1).get(),
      ]);
      if (!objectDoc.exists || !ownsContextObject(objectDoc.data(), userId, contextId)) {
        throw new ApiError(404, 'workspace_context_not_found', 'Chemical context is not in this workspace');
      }
      if (!gardenLinks.empty || lineageObjects.docs.some((doc) => (
        normalizeContextLinks(doc.data()?.contextLinks).some((link) => link.contextId === contextId)
        || normalizeChainLinks(doc.data()?.chainLinks).some((link) => link.contextId === contextId)
      ))) {
        throw new ApiError(409, 'context_object_in_use', 'Remove every genotype and Garden link before deleting this context');
      }
      await db.runTransaction(async (tx) => {
        const [fresh, freshLineages] = await Promise.all([
          tx.get(objectRef),
          Promise.all(lineageObjects.docs.map((doc) => tx.get(doc.ref))),
        ]);
        if (!fresh.exists || !ownsContextObject(fresh.data(), userId, contextId)
          || Number(fresh.data()?.updatedAt || 0) !== Number(objectDoc.data()?.updatedAt || 0)
          || freshLineages.some((doc) => (
            normalizeContextLinks(doc.data()?.contextLinks).some((link) => link.contextId === contextId)
            || normalizeChainLinks(doc.data()?.chainLinks).some((link) => link.contextId === contextId)
          ))) {
          throw new ApiError(409, 'workspace_changed', 'The context workspace changed; review it again');
        }
        tx.delete(objectRef);
      });
      return res.status(200).json({ contextId, deleted: true });
    }

    if (action === 'prepareMint') {
      const nodeId = canonicalNodeId(payload.nodeId);
      const contractAddress = process.env.DNA_CONTRACT_ADDRESS;
      const endpoint = process.env.TON_RPC_URL;
      if (!contractAddress || !endpoint) throw new ApiError(503, 'ton_unconfigured', 'TON mint verification is not configured');
      const tonClient = createServerTonClient(endpoint);
      const contract = tonClient.open(DnaStore.fromAddress(Address.parse(contractAddress)));
      await requireDnaStoreV5(contract);
      const ordered: any[] = [];
      const contexts = new Map<string, any>();
      const visited = new Set<string>();
      const visiting = new Set<string>();
      const visit = async (currentId: string) => {
        if (visited.has(currentId)) return;
        if (visiting.has(currentId)) throw new ApiError(409, 'lineage_cycle', 'Lineage ancestry contains a cycle');
        visiting.add(currentId);
        let bundle = await workspaceBundle(userId, currentId);
        canonicalGenotypeHex(bundle.node.genotypeHex);
        let existingChainLink = selectedChainLink(bundle.lineageObject);
        const contextId = canonicalContextId(bundle.lineageObject.selectedContextId);
        if (!existingChainLink) {
          const chainDnaId = await contract.getGetDnaIdByComposition(nodeIdToUint128(currentId), BigInt(`0x${contextId}`));
          if (chainDnaId !== null) {
            const projection = await ensureTonProjection(Number(chainDnaId));
            if (projection.lineageNodeId !== currentId || projection.effectiveContextId !== contextId) {
              throw new ApiError(409, 'ton_projection_conflict', 'TON returned a different exact application composition');
            }
            const linkedObject = await db.runTransaction(async (tx) => {
              const freshDoc = await tx.get(bundle.objectRef);
              const fresh: any = freshDoc.data() || {};
              if (!freshDoc.exists || !ownsLineageObject(fresh, userId, currentId)
                || String(fresh.selectedContextId || '') !== contextId) {
                throw new ApiError(409, 'workspace_changed', 'The selected composition changed during TON recovery');
              }
              const preview = projection.preview || compositionPreview(fresh, contextId);
              const withPreview = createLineageObject({
                ...fresh,
                previewsByContext: { ...(fresh.previewsByContext || {}), ...(preview ? { [contextId]: preview } : {}) },
                preview: preview || fresh.preview,
                mintPending: null,
                updatedAt: now,
              });
              const linked = withChainLink(withPreview, {
                nodeId: currentId,
                contextId,
                tonDnaId: Number(chainDnaId),
                source: CHAIN_LINK_SOURCE.ACQUISITION,
                linkedAt: now,
              });
              tx.set(bundle.objectRef, linked);
              return linked;
            });
            bundle = { ...bundle, lineageObject: linkedObject };
            existingChainLink = selectedChainLink(linkedObject);
          }
        }
        const nodeRegistered = existingChainLink || await contract.getHasNode(nodeIdToUint128(currentId));
        if (!nodeRegistered) {
          for (const parentId of bundle.node.parentNodeIds || []) await visit(String(parentId));
        }
        const contextDoc = await db.collection('chemicalContexts').doc(contextId).get();
        if (!contextDoc.exists) throw new ApiError(409, 'context_not_found', 'A lineage chemical context is unavailable');
        const contextData = serializeContextSource(contextDoc.data()?.source);
        if (contextDataHash(contextData) !== contextId) {
          throw new ApiError(409, 'context_hash_mismatch', 'The selected chemical context does not match its immutable identity');
        }
        if (contextDoc.data()?.contextData && contextDoc.data()?.contextData !== contextData) {
          throw new ApiError(409, 'context_data_mismatch', 'The selected chemical context serialization is inconsistent');
        }
        if (!contextDoc.data()?.contextData) await contextDoc.ref.set({ contextData }, { merge: true });
        const projected = projectWorkspaceNode(
          bundle.node,
          userId,
          bundle.lineageObject,
          new Map([[contextDoc.id, bundle.contextObject]]),
        );
        if (!projected.ownership.permissions.view) {
          throw new ApiError(403, 'workspace_object_required', 'A lineage ancestor is outside the authenticated workspace');
        }
        const preview = existingChainLink
          ? compositionPreview(bundle.lineageObject, contextId)
          : await publishWorkspacePreview(userId, currentId, contextId);
        ordered.push({ ...projected, preview, tonNodeRegistered: Boolean(nodeRegistered) });
        contexts.set(contextDoc.id, { id: contextDoc.id, ...contextDoc.data(), contextData });
        visiting.delete(currentId);
        visited.add(currentId);
      };
      await visit(nodeId);
      return res.status(200).json({
        nodes: ordered,
        contexts: Object.fromEntries(contexts),
      });
    }

    if (action === 'markMintPending' || action === 'clearMintPending') {
      const nodeId = canonicalNodeId(payload.nodeId);
      const walletAddress = provedWallet!.walletAddress;
      const wallet = Address.parse(walletAddress).toRawString();
      const bundle = await workspaceBundle(userId, nodeId);
      const requestedContextId = action === 'markMintPending' ? canonicalContextId(payload.contextId) : null;
      const requestedStartDnaId = action === 'markMintPending'
        ? asInteger(payload.startDnaId, 0, Number.MAX_SAFE_INTEGER)
        : null;
      const requestedParentTonDnaIds: number[] = action === 'markMintPending'
        ? [...new Set<number>((Array.isArray(payload.parentTonDnaIds) ? payload.parentTonDnaIds : [])
            .map((id: unknown) => asInteger(id, 0, Number.MAX_SAFE_INTEGER)))].sort((left, right) => left - right)
        : [];
      if (requestedParentTonDnaIds.length > 2) throw new ApiError(400, 'invalid_parent_count', 'DNA supports at most two parents');
      const requestedPrimaryParentTonDnaId = action === 'markMintPending' && payload.primaryParentTonDnaId != null
        ? asInteger(payload.primaryParentTonDnaId, 0, Number.MAX_SAFE_INTEGER)
        : null;
      const requestedContextOverrideId = action === 'markMintPending' && payload.contextOverrideHash != null
        ? canonicalContextId(payload.contextOverrideHash)
        : null;
      const requestedPendingCreatedAt = action === 'clearMintPending'
        ? asInteger(payload.createdAt, 1, Number.MAX_SAFE_INTEGER)
        : null;
      const requestedPendingValidUntil = action === 'clearMintPending'
        ? asInteger(payload.validUntil, 1, Number.MAX_SAFE_INTEGER)
        : null;
      const requestedPendingId = action === 'clearMintPending'
        ? asString(payload.pendingId, 'pending_id', 64)
        : null;
      const newPendingId = action === 'markMintPending' ? crypto.randomUUID() : null;
      let requestedAncestry: Awaited<ReturnType<typeof tonAncestryFromIds>> | null = null;
      if (action === 'markMintPending') {
        const contractAddress = process.env.DNA_CONTRACT_ADDRESS;
        const endpoint = process.env.TON_RPC_URL;
        if (!contractAddress || !endpoint) throw new ApiError(503, 'ton_unconfigured', 'TON mint verification is not configured');
        const client = createServerTonClient(endpoint);
        const contract = client.open(DnaStore.fromAddress(Address.parse(contractAddress)));
        requestedAncestry = await tonAncestryFromIds(contract, requestedParentTonDnaIds, requestedPrimaryParentTonDnaId);
        const expectedParentNodeIds = (bundle.node.parentNodeIds || []).map(String);
        if (!sameStringSet(requestedAncestry.parentNodeIds, expectedParentNodeIds)
          || requestedAncestry.primaryParentNodeId !== (bundle.node.primaryParentNodeId == null ? null : String(bundle.node.primaryParentNodeId))) {
          throw new ApiError(409, 'ton_lineage_mismatch', 'The wallet payload ancestry does not match the immutable genotype');
        }
      }
      const mutation = await db.runTransaction(async (tx) => {
        const freshDoc = await tx.get(bundle.objectRef);
        const fresh: any = freshDoc.data() || {};
        if (!freshDoc.exists || !ownsLineageObject(fresh, userId, nodeId)) {
          throw new ApiError(409, 'workspace_changed', 'The lineage workspace changed before the wallet request');
        }
        if (action === 'clearMintPending') {
          const current = normalizedMintPending(fresh.mintPending);
          if (!current
            || !Address.parse(current.walletAddress).equals(Address.parse(walletAddress))
            || current.pendingId !== requestedPendingId
            || current.createdAt !== requestedPendingCreatedAt
            || current.validUntil !== requestedPendingValidUntil) {
            return { lineageObject: fresh, repeated: false };
          }
          const cleared = createLineageObject({ ...fresh, mintPending: null, updatedAt: now });
          tx.set(bundle.objectRef, cleared);
          return { lineageObject: cleared, repeated: false };
        }
        const contextId = canonicalContextId(fresh.selectedContextId);
        if (requestedContextOverrideId !== null && requestedContextOverrideId !== contextId) {
          throw new ApiError(409, 'ton_context_mismatch', 'The wallet payload override differs from the selected composition');
        }
        const contextDoc = await tx.get(contextObjectRef(db, userId, contextId));
        const selectedContext = contextDoc.exists
          ? normalizedContextObject(contextDoc.data(), contextId, userId, undefined, now)
          : null;
        if (!selectedContext) {
          throw new ApiError(409, 'workspace_context_required', 'The selected context left this workspace before the wallet request');
        }
        tx.set(contextDoc.ref, selectedContext);
        if (compositionChainLink(fresh, contextId)) {
          throw new ApiError(409, 'composition_already_linked', 'The selected composition already has a chain link');
        }
        const ancestry = requestedAncestry!;
        const parentTonDnaIds = ancestry.parentTonDnaIds;
        const primaryParentTonDnaId = ancestry.primaryParentTonDnaId;
        const selectedPreview: any = requirePublishedCompositionPreview(fresh, contextId);
        if (requestedContextId !== contextId
          || String(payload.thumbnailHash || '').toLowerCase() !== selectedPreview.contentHash) {
          throw new ApiError(409, 'workspace_changed', 'The flower composition changed before the wallet request');
        }
        const existingPending = normalizedMintPending(fresh.mintPending);
        const pending = {
          pendingId: existingPending ? existingPending.pendingId : newPendingId,
          contextId,
          thumbnailHash: selectedPreview.contentHash,
          ipfsCid: selectedPreview.ipfsCid || existingPending?.ipfsCid || null,
          walletAddress: wallet,
          startDnaId: requestedStartDnaId,
          parentTonDnaIds,
          parentCompositionIds: ancestry.parentCompositionIds,
          parents: ancestry.parentTonDnaIds.map((tonDnaId, index) => ({
            nodeId: ancestry.parentNodeIds[index],
            contextId: ancestry.parentContextIds[index],
            compositionId: ancestry.parentCompositionIds[index],
            tonDnaId,
          })),
          primaryParentTonDnaId,
          primaryParentCompositionId: ancestry.primaryParentCompositionId,
          contextOverrideId: requestedContextOverrideId,
          createdAt: existingPending?.createdAt ?? now,
          validUntil: existingPending?.validUntil
            ?? Math.floor(now / 1_000) + MINT_TRANSACTION_TTL_SECONDS,
        };
        if (fresh.mintPending) {
          if (!sameMintPending(fresh.mintPending, pending)) {
            throw new ApiError(409, 'mint_already_pending', 'Another mint is already pending for this genotype');
          }
          return { lineageObject: fresh, repeated: true };
        }
        const marked = createLineageObject({ ...fresh, mintPending: pending, updatedAt: now });
        tx.set(bundle.objectRef, marked);
        return { lineageObject: marked, repeated: false };
      });
      const nextObject = mutation.lineageObject;
      const markedPending = normalizedMintPending(nextObject.mintPending);
      return res.status(200).json({
        nodeId,
        contextId: nextObject.selectedContextId,
        pending: Boolean(markedPending),
        repeated: mutation.repeated,
        pendingId: markedPending?.pendingId ?? null,
        createdAt: markedPending?.createdAt ?? null,
        validUntil: markedPending?.validUntil ?? null,
      });
    }

    if (action === 'attachTon') {
      const nodeId = canonicalNodeId(payload.nodeId);
      const tonDnaId = asInteger(payload.tonDnaId, 0, Number.MAX_SAFE_INTEGER);
      const walletAddress = provedWallet!.walletAddress;
      const verifiedTon = await verifyTonOwner(BigInt(tonDnaId), walletAddress);
      const entry = verifiedTon.entry;
      const bundle = await workspaceBundle(userId, nodeId);
      if (nodeIdFromUint128(entry.nodeId) !== nodeId) {
        throw new ApiError(409, 'ton_node_mismatch', 'TON DNA is linked to another immutable genotype node');
      }
      const existing = selectedChainLink(bundle.lineageObject);
      if (!bundle.ownership.permissions.mint) {
        if (existing?.tonDnaId !== tonDnaId) throw new ApiError(409, 'composition_already_linked', 'The selected composition already has a different chain link');
      }
      if (parseCanonicalGenotypeData(entry.dnaData) !== comparableGenotypeHex(bundle.node.genotypeHex)) {
        throw new ApiError(409, 'ton_genotype_mismatch', 'TON DNA does not match the immutable genotype');
      }
      const contextId = canonicalContextId(bundle.lineageObject.selectedContextId);
      if (entry.effectiveContextHash !== BigInt(`0x${contextId}`)) {
        throw new ApiError(409, 'ton_context_mismatch', 'TON chemical context does not match the selected composition');
      }
      const contextDoc = await db.collection('chemicalContexts').doc(contextId).get();
      if (!contextDoc.exists) throw new ApiError(409, 'context_not_found', 'The selected canonical chemical context is unavailable');
      const contextData = serializeContextSource(contextDoc.data()?.source);
      if (contextDataHash(contextData) !== contextId) throw new ApiError(409, 'context_hash_mismatch', 'The selected chemical context identity is inconsistent');
      await verifyTonContext(verifiedTon.contract, contextId, contextData);
      const expectedPreview = requirePublishedCompositionPreview(bundle.lineageObject, contextId);
      if (entry.thumbnailHash !== BigInt(`0x${expectedPreview.contentHash}`)) {
        throw new ApiError(409, 'ton_thumbnail_mismatch', 'TON thumbnail does not match the selected flower composition');
      }
      const selectedLink = selectedContextLink(bundle.lineageObject);
      const chainContextLinkKind = entry.contextOverrideHash === null ? CONTEXT_LINK_KIND.INHERITED : CONTEXT_LINK_KIND.EXPLICIT;
      if ((entry.contextOverrideHash !== null && entry.contextOverrideHash !== BigInt(`0x${contextId}`))
        || (selectedLink?.kind === CONTEXT_LINK_KIND.EXPLICIT && entry.contextOverrideHash !== BigInt(`0x${contextId}`))) {
        throw new ApiError(409, 'ton_context_link_mismatch', 'TON context inheritance does not match the selected composition');
      }
      const ancestry = await tonAncestry(verifiedTon.contract, entry);
      if (!sameStringSet(ancestry.parentNodeIds, bundle.node.parentNodeIds || [])
        || ancestry.primaryParentNodeId !== (bundle.node.primaryParentNodeId == null ? null : String(bundle.node.primaryParentNodeId))) {
        throw new ApiError(409, 'ton_lineage_mismatch', 'TON DNA ancestry does not match the immutable genotype ancestry');
      }
      const compositionRef = chainCompositionRef(db, nodeId, contextId);
      const claimed = await db.collection('chainCompositions').where('tonDnaId', '==', tonDnaId).limit(2).get();
      if (claimed.docs.some((doc) => doc.id !== compositionRef.id)) {
        throw new ApiError(409, 'ton_attachment_conflict', 'This TON DNA is already linked to another app composition');
      }
      const updatedUser = await db.runTransaction(async (tx) => {
        const [freshObject, freshComposition, userDoc, gardenDoc] = await Promise.all([
          tx.get(bundle.objectRef),
          tx.get(compositionRef),
          tx.get(db.collection('users').doc(userId)),
          tx.get(db.collection('users').doc(userId).collection('garden').doc(nodeId)),
        ]);
        if (!freshObject.exists || !ownsLineageObject(freshObject.data(), userId, nodeId)) {
          throw new ApiError(409, 'workspace_changed', 'The lineage workspace changed; review it again');
        }
        if (String(freshObject.data()?.selectedContextId || '') !== contextId) {
          throw new ApiError(409, 'workspace_changed', 'The selected context changed before attachment');
        }
        requirePublishedCompositionPreview(freshObject.data(), contextId, expectedPreview.contentHash);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        if (freshComposition.exists && Number(freshComposition.data()?.tonDnaId) !== tonDnaId) {
          throw new ApiError(409, 'composition_chain_conflict', 'This composition already has another chain link');
        }
        const linkedAt = now;
        const nextObject = withChainLink(
          { ...freshObject.data(), mintPending: null },
          { nodeId, contextId, tonDnaId, source: CHAIN_LINK_SOURCE.MINT, mintedByUserId: userId, linkedAt },
        );
        tx.set(bundle.objectRef, nextObject);
        const composition = {
          ...(freshComposition.data() || {}),
          id: compositionRef.id,
          genotypeNodeId: nodeId,
          lineageNodeId: nodeId,
          contextId,
          contextLinkKind: chainContextLinkKind,
          parentCompositionIds: ancestry.parentCompositionIds,
          primaryParentCompositionId: ancestry.primaryParentCompositionId,
          tonDnaId,
          catalogStatus: 'verified',
          catalogQuarantineCode: null,
          ownerAddress: canonicalTonAddress(walletAddress),
          mintedByUserId: userId,
          projectionSource: 'app-attachment',
          thumbnailHash: expectedPreview.contentHash,
          ...(expectedPreview.ipfsCid ? { ipfsCid: expectedPreview.ipfsCid } : {}),
          preview: compositionPreview(freshObject.data(), contextId),
          createdAt: freshComposition.data()?.createdAt || now,
          linkedAt,
          updatedAt: now,
        };
        if (freshComposition.exists) tx.set(compositionRef, composition);
        else tx.create(compositionRef, composition);
        const user = updatedUserRecord(userDoc, now);
        const banked = Math.max(0, Math.min(MAX_BANKED_POLLEN, Math.floor(Number(user.bankedPollen) || 0)));
        if (gardenDoc.exists && String(gardenDoc.data()?.contextId || '') === contextId) {
          const currentPendingPollen = Math.max(0, Math.floor(Number(gardenDoc.data()?.pendingPollen) || 0));
          tx.update(gardenDoc.ref, {
            tonDnaId,
            chainLinkedAt: linkedAt,
            ...(banked > 0 ? { pendingPollen: currentPendingPollen + banked } : {}),
            updatedAt: now,
          });
          if (banked > 0) {
            user.bankedPollen = 0;
            bumpUserRevision(user);
          }
        }
        tx.set(userDoc.ref, user);
        return user;
      });
      return res.status(200).json({
        nodeId,
        contextId,
        compositionId: compositionRef.id,
        tonDnaId,
        repeated: existing?.tonDnaId === tonDnaId,
        user: userSnapshot(updatedUser, now),
        ...userEnvelopeExtras(updatedUser, now),
      });
    }

    if (action === 'recoverTon') {
      const nodeId = canonicalNodeId(payload.nodeId);
      const walletAddress = provedWallet!.walletAddress;
      const bundle = await workspaceBundle(userId, nodeId);
      const existingLink = selectedChainLink(bundle.lineageObject);
      if (existingLink) {
        return res.status(200).json({ nodeId, contextId: existingLink.contextId, tonDnaId: existingLink.tonDnaId, recovered: true });
      }
      const pending = normalizedMintPending(bundle.lineageObject.mintPending);
      const contextId = canonicalContextId(bundle.lineageObject.selectedContextId);
      const expectedOwner = Address.parse(walletAddress);
      const pendingOwner = pending?.walletAddress ? Address.parse(String(pending.walletAddress)) : null;
      if (pending?.contextId !== contextId || !pendingOwner?.equals(expectedOwner)
        || !Number.isSafeInteger(Number(pending.startDnaId))
        || !/^[0-9a-f]{64}$/.test(String(pending.thumbnailHash || ''))) {
        return res.status(200).json({ nodeId, contextId, tonDnaId: null, recovered: false });
      }
      const expectedPreview = requirePublishedCompositionPreview(
        bundle.lineageObject,
        contextId,
        pending.thumbnailHash,
      );
      const expectedThumbnailHash = BigInt(`0x${pending.thumbnailHash}`);
      const expectedParents = (pending.parentTonDnaIds || []).map(Number).sort((a: number, b: number) => a - b);
      const expectedPrimary = pending.primaryParentTonDnaId == null ? null : Number(pending.primaryParentTonDnaId);
      const expectedOverride = pending.contextOverrideId == null ? null : BigInt(`0x${pending.contextOverrideId}`);
      const exactPending = hasExactMintPendingPayload(pending);
      const contractAddress = process.env.DNA_CONTRACT_ADDRESS;
      const endpoint = process.env.TON_RPC_URL;
      if (!contractAddress || !endpoint) throw new ApiError(503, 'ton_unconfigured', 'TON ownership verification is not configured');
      const client = createServerTonClient(endpoint);
      const contract = client.open(DnaStore.fromAddress(Address.parse(contractAddress)));
      const contextDoc = await db.collection('chemicalContexts').doc(contextId).get();
      if (!contextDoc.exists) throw new ApiError(409, 'context_not_found', 'The selected canonical chemical context is unavailable');
      const contextData = serializeContextSource(contextDoc.data()?.source);
      if (contextDataHash(contextData) !== contextId) throw new ApiError(409, 'context_hash_mismatch', 'The selected chemical context identity is inconsistent');
      await requireDnaStoreV5(contract);
      if (exactPending) {
        const pendingAncestry = await tonAncestryFromIds(contract, expectedParents, expectedPrimary);
        if (!sameStringSet(pendingAncestry.parentNodeIds, bundle.node.parentNodeIds || [])
          || pendingAncestry.primaryParentNodeId !== (bundle.node.primaryParentNodeId == null ? null : String(bundle.node.primaryParentNodeId))) {
          throw new ApiError(409, 'ton_lineage_mismatch', 'The pending TON ancestry no longer matches the immutable genotype');
        }
      }
      const firstId = Math.max(0, Number(pending.startDnaId));
      const recoveredId = await contract.getGetDnaIdByComposition(
        nodeIdToUint128(nodeId),
        BigInt(`0x${contextId}`),
      );
      if (recoveredId === null) {
        const expiresAt = mintPendingExpiresAt(pending);
        if (expiresAt !== null && Date.now() > expiresAt) {
          await db.runTransaction(async (tx) => {
            const freshObject = await tx.get(bundle.objectRef);
            const freshData: any = freshObject.data() || {};
            if (!freshObject.exists
              || !ownsLineageObject(freshData, userId, nodeId)
              || String(freshData.selectedContextId || '') !== contextId
              || !sameMintPending(freshData.mintPending, pending)) {
              throw new ApiError(409, 'workspace_changed', 'The lineage workspace changed before mint recovery expired');
            }
            requirePublishedCompositionPreview(freshData, contextId, pending.thumbnailHash);
            const freshExpiry = mintPendingExpiresAt(freshData.mintPending);
            if (freshExpiry === null || Date.now() <= freshExpiry) {
              throw new ApiError(409, 'mint_confirmation_pending', 'The submitted TON mint is still inside its confirmation window');
            }
            tx.set(bundle.objectRef, createLineageObject({
              ...freshData,
              mintPending: null,
              updatedAt: Date.now(),
            }));
          });
          return res.status(200).json({
            nodeId,
            contextId,
            tonDnaId: null,
            recovered: false,
            expired: true,
            markerCleared: true,
          });
        }
        throw new ApiError(409, 'mint_confirmation_pending', 'The submitted TON mint has not appeared on-chain; its recovery marker is retained to prevent a duplicate');
      }
      const recoveredEntry = await contract.getGetDnaById(recoveredId);
      const recoveredAncestry = await tonAncestry(contract, recoveredEntry);
      if (!sameStringSet(recoveredAncestry.parentNodeIds, bundle.node.parentNodeIds || [])
        || recoveredAncestry.primaryParentNodeId !== (bundle.node.primaryParentNodeId == null ? null : String(bundle.node.primaryParentNodeId))) {
        throw new ApiError(409, 'ton_lineage_mismatch', 'Recovered TON DNA ancestry does not match the immutable genotype');
      }
      const selectedLink = selectedContextLink(bundle.lineageObject);
      const recoveredContextId = BigInt(`0x${contextId}`);
      const exactPayloadMismatch = exactPending && (
        recoveredEntry.contextOverrideHash !== expectedOverride
        || (recoveredEntry.primaryParentDnaId === null ? null : Number(recoveredEntry.primaryParentDnaId)) !== expectedPrimary
        || JSON.stringify(tonParentIds(recoveredEntry)) !== JSON.stringify(expectedParents)
      );
      const legacyContextMismatch = !exactPending && (
        (recoveredEntry.contextOverrideHash !== null && recoveredEntry.contextOverrideHash !== recoveredContextId)
        || (selectedLink?.kind === CONTEXT_LINK_KIND.EXPLICIT && recoveredEntry.contextOverrideHash !== recoveredContextId)
      );
      if (Number(recoveredEntry.id) < firstId
        || !recoveredEntry.owner.equals(expectedOwner)
        || nodeIdFromUint128(recoveredEntry.nodeId) !== nodeId
        || parseCanonicalGenotypeData(recoveredEntry.dnaData) !== comparableGenotypeHex(bundle.node.genotypeHex)
        || recoveredEntry.effectiveContextHash !== recoveredContextId
        || recoveredEntry.thumbnailHash !== expectedThumbnailHash
        || exactPayloadMismatch
        || legacyContextMismatch) {
        throw new ApiError(409, 'ton_recovery_mismatch', 'The chain composition does not match the pending mint request');
      }
      await verifyTonContext(contract, contextId, contextData);
      const tonDnaId = Number(recoveredEntry.id);
      const compositionRef = chainCompositionRef(db, nodeId, contextId);
      const claimed = await db.collection('chainCompositions').where('tonDnaId', '==', tonDnaId).limit(2).get();
      if (claimed.docs.some((doc) => doc.id !== compositionRef.id)) {
        throw new ApiError(409, 'ton_attachment_conflict', 'Recovered TON DNA is linked to another app composition');
      }
      const recoveredUser = await db.runTransaction(async (tx) => {
        const [freshObject, freshComposition, userDoc, gardenDoc] = await Promise.all([
          tx.get(bundle.objectRef),
          tx.get(compositionRef),
          tx.get(db.collection('users').doc(userId)),
          tx.get(db.collection('users').doc(userId).collection('garden').doc(nodeId)),
        ]);
        const freshData: any = freshObject.data() || {};
        if (!freshObject.exists
          || !ownsLineageObject(freshData, userId, nodeId)
          || String(freshData.selectedContextId || '') !== contextId
          || !sameMintPending(freshData.mintPending, pending)
          || !userDoc.exists) {
          throw new ApiError(409, 'workspace_changed', 'The lineage workspace changed before recovery');
        }
        requirePublishedCompositionPreview(freshData, contextId, pending.thumbnailHash);
        const nextObject = withChainLink(
          { ...freshData, mintPending: null },
          { nodeId, contextId, tonDnaId, source: CHAIN_LINK_SOURCE.MINT, mintedByUserId: userId, linkedAt: now },
        );
        tx.set(bundle.objectRef, nextObject);
        const composition = {
          ...(freshComposition.data() || {}),
          id: compositionRef.id,
          genotypeNodeId: nodeId,
          lineageNodeId: nodeId,
          contextId,
          contextLinkKind: recoveredEntry.contextOverrideHash === null ? CONTEXT_LINK_KIND.INHERITED : CONTEXT_LINK_KIND.EXPLICIT,
          parentCompositionIds: recoveredAncestry.parentCompositionIds,
          primaryParentCompositionId: recoveredAncestry.primaryParentCompositionId,
          tonDnaId,
          catalogStatus: 'verified',
          catalogQuarantineCode: null,
          ownerAddress: canonicalTonAddress(walletAddress),
          mintedByUserId: userId,
          projectionSource: 'app-attachment',
          thumbnailHash: pending.thumbnailHash,
          ...(expectedPreview.ipfsCid ? { ipfsCid: expectedPreview.ipfsCid } : {}),
          preview: compositionPreview(freshData, contextId),
          createdAt: freshComposition.data()?.createdAt || now,
          linkedAt: now,
          updatedAt: now,
        };
        if (freshComposition.exists) tx.set(compositionRef, composition);
        else tx.create(compositionRef, composition);
        const user = updatedUserRecord(userDoc, now);
        const banked = Math.max(0, Math.min(MAX_BANKED_POLLEN, Math.floor(Number(user.bankedPollen) || 0)));
        if (gardenDoc.exists && String(gardenDoc.data()?.contextId || '') === contextId) {
          const currentPendingPollen = Math.max(0, Math.floor(Number(gardenDoc.data()?.pendingPollen) || 0));
          tx.update(gardenDoc.ref, {
            tonDnaId,
            chainLinkedAt: now,
            ...(banked > 0 ? { pendingPollen: currentPendingPollen + banked } : {}),
            updatedAt: now,
          });
          if (banked > 0) {
            user.bankedPollen = 0;
            bumpUserRevision(user);
          }
        }
        tx.set(userDoc.ref, user);
        return user;
      });
      return res.status(200).json({
        nodeId,
        contextId,
        tonDnaId,
        recovered: true,
        user: userSnapshot(recoveredUser, now),
        ...userEnvelopeExtras(recoveredUser, now),
      });
    }

    if (action === 'acquireTon') {
      const nodeId = canonicalNodeId(payload.nodeId);
      const tonDnaId = asInteger(payload.tonDnaId, 0, Number.MAX_SAFE_INTEGER);
      const walletAddress = provedWallet!.walletAddress;
      const projection = await ensureTonProjection(tonDnaId);
      if (String(projection.lineageNodeId || '') !== nodeId) {
        throw new ApiError(409, 'ton_genotype_mismatch', 'TON DNA does not match the requested immutable genotype');
      }
      const [nodeDoc, compositionSnapshot] = await Promise.all([
        db.collection('lineageNodes').doc(nodeId).get(),
        db.collection('chainCompositions').where('tonDnaId', '==', tonDnaId).limit(2).get(),
      ]);
      const compositionDoc = compositionSnapshot.docs.find((doc) => String(doc.data()?.genotypeNodeId || '') === nodeId);
      if (!nodeDoc.exists || !compositionDoc) throw new ApiError(404, 'ton_dna_not_found', 'The chain composition is not linked to this genotype');
      const verifiedTon = await verifyTonOwner(BigInt(tonDnaId), walletAddress);
      const entry = verifiedTon.entry;
      const contextId = canonicalContextId(compositionDoc.data()?.contextId);
      if (entry.effectiveContextHash !== BigInt(`0x${contextId}`)) {
        throw new ApiError(409, 'ton_context_mismatch', 'TON chemical context does not match the linked composition');
      }
      const canonicalContext = await db.collection('chemicalContexts').doc(contextId).get();
      if (!canonicalContext.exists) throw new ApiError(409, 'context_not_found', 'The chain chemical context graph is unavailable');
      const contextData = serializeContextSource(canonicalContext.data()?.source);
      const acquiredContextSource = JSON.parse(contextData);
      await verifyTonContext(verifiedTon.contract, contextId, contextData);
      const compositionPreviewRecord: any = compositionDoc.data()?.preview || null;
      if (entry.thumbnailHash !== BigInt(`0x${String(compositionDoc.data()?.thumbnailHash || '').padStart(64, '0')}`)
        || !validPublishedPreview(compositionPreviewRecord, String(compositionDoc.data()?.thumbnailHash || ''))) {
        throw new ApiError(409, 'ton_thumbnail_mismatch', 'TON thumbnail projection does not match this chain composition');
      }
      const objectRef = lineageObjectRef(db, userId, nodeId);
      const ownedContextRef = contextObjectRef(db, userId, contextId);
      const acquisition = await db.runTransaction(async (tx) => {
        const [userDoc, existingObject, existingContext, freshComposition] = await Promise.all([
          tx.get(db.collection('users').doc(userId)),
          tx.get(objectRef),
          tx.get(ownedContextRef),
          tx.get(compositionDoc.ref),
        ]);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        if (existingObject.exists && !ownsLineageObject(existingObject.data(), userId, nodeId)) {
          throw new ApiError(409, 'workspace_object_conflict', 'The workspace genotype identity is invalid');
        }
        const nextContext = existingContext.exists
          ? normalizedContextObject(existingContext.data(), contextId, userId, undefined, now)
          : acquiredContextObject(contextId, userId, now);
        if (!nextContext) {
          throw new ApiError(409, 'context_object_conflict', 'The workspace context identity is invalid');
        }
        const existingPending = existingObject.data()?.mintPending;
        const existingChainLink = existingObject.exists
          ? compositionChainLink(existingObject.data(), contextId)
          : null;
        let nextObject = existingObject.exists
          ? createLineageObject({
              ...existingObject.data(),
              contextLinks: normalizeContextLinks([
                ...(existingObject.data()?.contextLinks || []),
                contextLink(contextId, CONTEXT_LINK_KIND.EXPLICIT, null, now),
              ]),
              updatedAt: now,
            })
          : acquiredLineageObject(nodeId, contextId, userId, tonDnaId, now);
        nextObject = createLineageObject({
          ...nextObject,
          mintPending: existingPending?.contextId === contextId ? null : nextObject.mintPending,
          previewsByContext: {
            ...(nextObject.previewsByContext || {}),
            ...(compositionDoc.data()?.preview ? { [contextId]: compositionDoc.data()?.preview } : {}),
          },
          updatedAt: now,
        });
        nextObject = withChainLink(nextObject, {
          nodeId,
          contextId,
          tonDnaId,
          source: CHAIN_LINK_SOURCE.ACQUISITION,
          linkedAt: now,
        });
        tx.set(objectRef, nextObject);
        if (!existingContext.exists) tx.create(ownedContextRef, nextContext);
        else tx.set(ownedContextRef, {
          ...nextContext,
          updatedAt: Math.max(now, Number(existingContext.data()?.updatedAt || 0) + 1),
        });
        tx.update(freshComposition.ref, {
          ownerAddress: canonicalTonAddress(walletAddress),
          purchaseCount: Number(entry.purchaseCount),
          isForSale: entry.isForSale,
          tonPriceNano: entry.price.toString(),
          accessCount: Math.max(0, Number(freshComposition.data()?.accessCount) || 0) + (existingChainLink ? 0 : 1),
          updatedAt: now,
        });
        const acquired = !existingChainLink;
        const user = updatedUserRecord(userDoc, now, acquired);
        tx.set(userDoc.ref, user);
        return { acquired, user, lineageObject: nextObject };
      });
      return res.status(200).json({
        nodeId,
        contextId,
        tonDnaId,
        acquired: true,
        acquiredNodeId: nodeId,
        appCopyCreated: acquisition.acquired,
        context: { id: contextId, source: acquiredContextSource },
        user: userSnapshot(acquisition.user, now),
        ...userEnvelopeExtras(acquisition.user, now),
      });
    }

    if (action === 'loadNode') {
      const nodeId = canonicalNodeId(payload.nodeId);
      const bundle = await workspaceBundle(userId, nodeId);
      const contextId = canonicalContextId(bundle.lineageObject.selectedContextId);
      const contextDoc = await db.collection('chemicalContexts').doc(contextId).get();
      if (!contextDoc.exists) throw new ApiError(409, 'context_not_found', 'Lineage chemical context is unavailable');
      const scopedNode = projectWorkspaceNode(
        bundle.node,
        userId,
        bundle.lineageObject,
        new Map([[contextId, bundle.contextObject]]),
      );
      return res.status(200).json({ node: scopedNode, context: { id: contextDoc.id, ...contextDoc.data() } });
    }

    throw new ApiError(400, 'invalid_action', 'Unknown lineage action');
  } catch (error) {
    return sendError(res, error);
  }
}
