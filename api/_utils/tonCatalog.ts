import crypto from 'node:crypto';
import { Address } from '@ton/core';
import { DnaStore } from '../../src/store/DnaStore_DnaStore.js';
import { db } from './database.js';
import { ApiError } from './http.js';
import { CONTEXT_LINK_KIND, compositionId, immutableGenotypeEqual, nodeIdFromUint128 } from '../../src/contracts/lineage.js';
import { parseCanonicalContextData, parseCanonicalGenotypeData, serializeContextSource } from './lineage.js';
import {
  fetchVerifiedIpfsPreview,
  InvalidIpfsThumbnailError,
  rawCidV1DigestHex,
} from './ipfs.js';
import { fetchVerifiedPublicPreview, publicPreviewUrl } from './previews.js';
import { createServerTonClient } from './tonRpc.js';
import { requireDnaStoreV5, tonRuntimeIdentity, type TonRuntimeIdentity } from './tonProtocol.js';
import {
  FLOWER_PREVIEW_MAX_BYTES,
  FLOWER_PREVIEW_SIZE,
  LEGACY_FLOWER_PREVIEW_SIZE,
  MINTED_FLOWER_PREVIEW_BUCKET,
  flowerPreviewStoragePath,
} from '../../src/contracts/preview.js';

const MAX_CATALOG_REFRESH = 24;
const MAX_MISSING_CATALOG_REFRESH = 8;
const CATALOG_REFRESH_CONCURRENCY = 8;
const ANONYMOUS_CATALOG_REFRESH = 4;
const LATEST_CATALOG_REFRESH = 20;
const REFRESH_MS = 30_000;
const TON_CATALOG_SYNC_TTL_MS = 15_000;
const CATALOG_VALIDATION_VERSION = 3;

type TonCatalogSyncResult = {
  records: any[];
  progress: { complete: boolean; remaining: number; total: number };
};

type TonCatalogSyncState = {
  inflight: Map<string, Promise<TonCatalogSyncResult>>;
  cache: Map<string, { expiresAt: number; value: TonCatalogSyncResult }>;
};

const syncStateByDb = new WeakMap<object, TonCatalogSyncState>();

export class CatalogEntryInvalidError extends Error {
  code: string;
  cause?: unknown;

  constructor(code: string, message: string, cause?: unknown) {
    super(message);
    this.name = 'CatalogEntryInvalidError';
    this.code = code;
    this.cause = cause;
  }
}

function catalogKey(contractAddress: string, dnaId: number) {
  const contractKey = crypto.createHash('sha256').update(contractAddress).digest('hex').slice(0, 16);
  return `${contractKey}:${dnaId}`;
}

const hashHex = (value: bigint) => value.toString(16).padStart(64, '0');
const sameStrings = (left: unknown, right: unknown) => Array.isArray(left)
  && Array.isArray(right)
  && JSON.stringify(left.map(String).sort()) === JSON.stringify(right.map(String).sort());

function thumbnailIdentityMatches(record: any) {
  const preview = record?.preview;
  const thumbnailHash = String(record?.thumbnailHash || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(thumbnailHash)) return false;
  if (preview?.visibility === 'public') {
    return preview.bucket === MINTED_FLOWER_PREVIEW_BUCKET
      && preview.storagePath === flowerPreviewStoragePath(thumbnailHash)
      && preview.width === FLOWER_PREVIEW_SIZE
      && preview.height === FLOWER_PREVIEW_SIZE;
  }
  const ipfsSize = Number(preview?.width);
  if (preview?.visibility !== 'ipfs'
    || preview.height !== ipfsSize
    || ![LEGACY_FLOWER_PREVIEW_SIZE, FLOWER_PREVIEW_SIZE].includes(ipfsSize)) return false;
  try {
    return rawCidV1DigestHex(preview.ipfsCid || record?.ipfsCid) === thumbnailHash;
  } catch {
    return false;
  }
}

export function isVerifiedTonCatalogRecord(record: any) {
  return record?.catalogStatus === 'verified'
    && record?.protocolVersion === 5
    && record?.preview?.thumbnailVerified === true
    && record?.preview?.thumbnailVerificationVersion === CATALOG_VALIDATION_VERSION
    && record?.preview?.contentHash === record?.thumbnailHash
    && record?.preview?.digestHex === record?.thumbnailHash
    && record?.preview?.mimeType === 'image/webp'
    && Number.isSafeInteger(Number(record?.preview?.byteSize))
    && Number(record?.preview?.byteSize) > 0
    && Number(record?.preview?.byteSize) <= FLOWER_PREVIEW_MAX_BYTES
    && thumbnailIdentityMatches(record)
    && Boolean(record.lineageNodeId && record.compositionId && record.effectiveContextId && record.thumbnailHash);
}

function isCurrentQuarantine(record: any) {
  return record?.catalogStatus === 'quarantined'
    && record?.protocolVersion === 5
    && record?.quarantine?.validationVersion === CATALOG_VALIDATION_VERSION;
}

function usableCachedProjection(record: any, nextId: number) {
  const dnaId = Number(record?.tonDnaId);
  return Number.isSafeInteger(dnaId) && dnaId >= 0 && dnaId < nextId
    && (isVerifiedTonCatalogRecord(record) || isCurrentQuarantine(record));
}

export function catalogRecoveryProgress(total: number, records: any[]) {
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('TON catalog boundary is invalid');
  const completedIds = new Set((records || [])
    .filter((record) => usableCachedProjection(record, total))
    .map((record) => Number(record.tonDnaId)));
  const remaining = Math.max(0, total - completedIds.size);
  return { complete: remaining === 0, remaining, total };
}

export function catalogRefreshPlan(nextId: number, cachedRecords: any[], now = Date.now(), incompleteIds: Iterable<number> = []) {
  if (!Number.isSafeInteger(nextId) || nextId < 0) throw new Error('TON catalog boundary is invalid');
  const incomplete = new Set(incompleteIds);
  const cachedById = new Map<number, any>();
  for (const record of cachedRecords || []) {
    if (usableCachedProjection(record, nextId)
      && (isCurrentQuarantine(record) || !incomplete.has(Number(record.tonDnaId)))) {
      cachedById.set(Number(record.tonDnaId), record);
    }
  }
  const allIds = Array.from({ length: nextId }, (_, dnaId) => dnaId);
  const missing = allIds.filter((dnaId) => !cachedById.has(dnaId));
  const stale = allIds
    .filter((dnaId) => isVerifiedTonCatalogRecord(cachedById.get(dnaId))
      && now - Number(cachedById.get(dnaId)?.refreshedAt || 0) >= REFRESH_MS);
  const selectedMissing = missing.slice(0, MAX_MISSING_CATALOG_REFRESH);
  const staleBudget = Math.max(0, MAX_CATALOG_REFRESH - selectedMissing.length);
  const latestBoundary = Math.max(0, nextId - LATEST_CATALOG_REFRESH);
  const latest = stale.filter((dnaId) => dnaId >= latestBoundary).sort((left, right) => right - left);
  const selected = new Set(latest.slice(0, staleBudget));
  const remaining = Math.max(0, staleBudget - selected.size);
  stale
    .filter((dnaId) => !selected.has(dnaId))
    .sort((left, right) => (
      Number(cachedById.get(left)?.refreshedAt || 0) - Number(cachedById.get(right)?.refreshedAt || 0)
      || left - right
    ))
    .slice(0, remaining)
    .forEach((dnaId) => selected.add(dnaId));
  return {
    allIds,
    cachedById,
    refreshIds: [...selectedMissing, ...selected],
  };
}

export async function scanCatalogRefreshIds<T>(
  refreshIds: number[],
  project: (dnaId: number) => Promise<T>,
  quarantine: (dnaId: number, error: CatalogEntryInvalidError) => Promise<T>,
) {
  const records = new Array<T | undefined>(refreshIds.length);
  const retryableErrors = new Array<unknown>(refreshIds.length);
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < refreshIds.length) {
      const index = nextIndex;
      nextIndex += 1;
      const dnaId = refreshIds[index];
      try {
        records[index] = await project(dnaId);
      } catch (error) {
        if (error instanceof CatalogEntryInvalidError) records[index] = await quarantine(dnaId, error);
        else retryableErrors[index] = error;
      }
    }
  };
  await Promise.all(Array.from(
    { length: Math.min(CATALOG_REFRESH_CONCURRENCY, refreshIds.length) },
    worker,
  ));
  const retryableError = retryableErrors.find((error) => error !== undefined);
  if (retryableError !== undefined) throw retryableError;
  return records as T[];
}

async function incompleteProjectionIds(records: any[]) {
  const projected = records.filter(isVerifiedTonCatalogRecord);
  if (!projected.length) return new Set<number>();
  const uniqueNodeIds = [...new Set(projected.map((record) => String(record?.lineageNodeId || '')).filter(Boolean))];
  const uniqueCompositionIds = [...new Set(projected.map((record) => String(record?.compositionId || '')).filter(Boolean))];
  const uniqueContextIds = [...new Set(projected.map((record) => String(record?.effectiveContextId || '')).filter(Boolean))];
  const [nodes, compositions, contexts] = await Promise.all([
    uniqueNodeIds.length
      ? db.getAll(...uniqueNodeIds.map((id) => db.collection('lineageNodes').doc(id)))
      : Promise.resolve([]),
    uniqueCompositionIds.length
      ? db.getAll(...uniqueCompositionIds.map((id) => db.collection('chainCompositions').doc(id)))
      : Promise.resolve([]),
    uniqueContextIds.length
      ? db.getAll(...uniqueContextIds.map((id) => db.collection('chemicalContexts').doc(id)))
      : Promise.resolve([]),
  ]);
  const nodeIds = new Set(nodes.filter((doc) => doc.exists).map((doc) => doc.id));
  const compositionIds = new Set(compositions.filter((doc) => doc.exists).map((doc) => doc.id));
  const contextIds = new Set(contexts.filter((doc) => doc.exists).map((doc) => doc.id));
  return new Set(projected.filter((record) => (
    !nodeIds.has(String(record?.lineageNodeId || ''))
    || !compositionIds.has(String(record?.compositionId || ''))
    || !contextIds.has(String(record?.effectiveContextId || ''))
  )).map((record) => Number(record.tonDnaId)));
}

async function normalizeEntry(
  entry: any,
  expectedTonDnaId: number,
  identity: TonRuntimeIdentity,
  contract: any,
  projections: Map<number, Promise<any>>,
  cachedById: Map<number, any>,
) {
  const tonDnaId = Number(entry.id);
  if (!Number.isSafeInteger(tonDnaId) || tonDnaId !== expectedTonDnaId) {
    throw new CatalogEntryInvalidError('ton_dna_identity_mismatch', 'TON DNA getter returned a mismatched identity');
  }
  let genotypeHex: string;
  try {
    genotypeHex = parseCanonicalGenotypeData(entry.dnaData);
  } catch (error) {
    throw new CatalogEntryInvalidError(
      error instanceof ApiError ? error.code : 'invalid_chain_genotype',
      error instanceof Error ? error.message : 'TON genotype is invalid',
      error,
    );
  }
  let parentTonDnaIds: number[];
  try {
    parentTonDnaIds = entry.parentDnaIds.keys().map(Number).sort((a: number, b: number) => a - b);
  } catch (error) {
    throw new CatalogEntryInvalidError('invalid_ton_parent_set', 'TON DNA parent set is invalid', error);
  }
  if (parentTonDnaIds.some((id) => !Number.isSafeInteger(id) || id < 0 || id >= tonDnaId)) {
    throw new CatalogEntryInvalidError('invalid_ton_parent_set', 'TON DNA parent identities are invalid');
  }
  if (parentTonDnaIds.length > 2) {
    throw new CatalogEntryInvalidError('invalid_ton_parent_set', 'TON DNA has more parents than the application supports');
  }
  const primaryParentTonDnaId = entry.primaryParentDnaId === null ? null : Number(entry.primaryParentDnaId);
  if ((parentTonDnaIds.length === 0) !== (primaryParentTonDnaId === null)
    || (primaryParentTonDnaId !== null && !parentTonDnaIds.includes(primaryParentTonDnaId))) {
    throw new CatalogEntryInvalidError('ton_primary_parent_mismatch', 'TON primary parent is absent from the parent set');
  }
  let parents: any[];
  try {
    parents = await Promise.all(parentTonDnaIds.map((id: number) => projectDna(id, identity, contract, projections, cachedById)));
  } catch (error) {
    if (error instanceof CatalogEntryInvalidError) {
      throw new CatalogEntryInvalidError('invalid_ton_parent', 'TON DNA depends on a quarantined parent', error);
    }
    throw error;
  }
  const primaryParent = primaryParentTonDnaId === null
    ? null
    : parents.find((parent) => Number(parent.tonDnaId) === primaryParentTonDnaId) || null;
  if (primaryParentTonDnaId !== null && !primaryParent) {
    throw new CatalogEntryInvalidError('ton_primary_parent_mismatch', 'TON primary parent could not be projected');
  }
  const effectiveContextId = hashHex(entry.effectiveContextHash);
  const contextEntry = await contract.getGetContextByHash(entry.effectiveContextHash);
  let context: ReturnType<typeof parseCanonicalContextData>;
  try {
    context = parseCanonicalContextData(contextEntry.contextData, effectiveContextId);
  } catch (error) {
    throw new CatalogEntryInvalidError(
      error instanceof ApiError ? error.code : 'invalid_chain_context',
      error instanceof Error ? error.message : 'TON chemical context is invalid',
      error,
    );
  }
  let lineageNodeId: string;
  try {
    lineageNodeId = nodeIdFromUint128(entry.nodeId);
  } catch (error) {
    throw new CatalogEntryInvalidError('invalid_ton_node_id', 'TON lineage node identity is invalid', error);
  }
  const thumbnailHash = hashHex(entry.thumbnailHash);
  if (/^0+$/.test(thumbnailHash)) {
    throw new CatalogEntryInvalidError('invalid_thumbnail_hash', 'TON thumbnail digest is invalid');
  }
  const cached = cachedById.get(tonDnaId);
  const cachedPreview = cached?.preview;
  let verifiedPreview: any;
  let thumbnailVerifiedAt: number;
  if (isVerifiedTonCatalogRecord(cached)
    && cached.thumbnailHash === thumbnailHash
    && cachedPreview?.digestHex === thumbnailHash) {
    verifiedPreview = cachedPreview.visibility === 'public' ? {
      contentHash: thumbnailHash,
      digestHex: thumbnailHash,
      byteSize: Number(cachedPreview.byteSize),
      width: FLOWER_PREVIEW_SIZE,
      height: FLOWER_PREVIEW_SIZE,
      mimeType: 'image/webp',
      visibility: 'public',
      bucket: MINTED_FLOWER_PREVIEW_BUCKET,
      storagePath: flowerPreviewStoragePath(thumbnailHash),
      publicUrl: '',
    } : {
      cid: cachedPreview.ipfsCid || cached.ipfsCid,
      digestHex: thumbnailHash,
      ipfsUri: `ipfs://${cachedPreview.ipfsCid || cached.ipfsCid}`,
      gatewayUrl: '',
      byteSize: Number(cachedPreview.byteSize),
      width: Number(cachedPreview.width),
      height: Number(cachedPreview.height),
      mimeType: 'image/webp',
      visibility: 'ipfs',
    };
    thumbnailVerifiedAt = Number(cachedPreview.thumbnailVerifiedAt
      || cachedPreview.publicVerifiedAt
      || cachedPreview.ipfsVerifiedAt) || Date.now();
  } else {
    try {
      verifiedPreview = await fetchVerifiedPublicPreview(thumbnailHash);
    } catch (publicError) {
      if (publicError instanceof ApiError && publicError.code === 'preview_public_invalid') {
        throw new CatalogEntryInvalidError(publicError.code, publicError.message, publicError);
      }
      if (!String(process.env.IPFS_GATEWAY_URL || '').trim()) throw publicError;
      try {
        verifiedPreview = { ...await fetchVerifiedIpfsPreview(thumbnailHash), visibility: 'ipfs' };
      } catch (error) {
        if (error instanceof InvalidIpfsThumbnailError) {
          throw new CatalogEntryInvalidError(error.code, error.message, error);
        }
        throw error;
      }
    }
    thumbnailVerifiedAt = Date.now();
  }
  const isPublicPreview = verifiedPreview.visibility === 'public';
  const ipfsCid = isPublicPreview ? null : verifiedPreview.cid;
  const canonicalPreview = {
    contentHash: thumbnailHash,
    digestHex: verifiedPreview.digestHex,
    contextId: effectiveContextId,
    width: verifiedPreview.width,
    height: verifiedPreview.height,
    byteSize: verifiedPreview.byteSize,
    mimeType: verifiedPreview.mimeType,
    ...(isPublicPreview ? {
      visibility: 'public',
      bucket: MINTED_FLOWER_PREVIEW_BUCKET,
      storagePath: flowerPreviewStoragePath(thumbnailHash),
      publicVerifiedAt: thumbnailVerifiedAt,
    } : {
      visibility: 'ipfs',
      ipfsCid,
      ipfsUri: verifiedPreview.ipfsUri,
      ipfsPinnedAt: Number(entry.mintedAt) * 1000,
      ipfsVerifiedAt: thumbnailVerifiedAt,
    }),
    thumbnailVerified: true,
    thumbnailVerificationVersion: CATALOG_VALIDATION_VERSION,
    thumbnailVerifiedAt,
    updatedAt: Date.now(),
  };
  const contextRef = db.collection('chemicalContexts').doc(effectiveContextId);
  const existingContext = await contextRef.get();
  if (existingContext.exists) {
    let existing: ReturnType<typeof parseCanonicalContextData>;
    try {
      existing = parseCanonicalContextData(
        existingContext.data()?.contextData || serializeContextSource(existingContext.data()?.source),
        effectiveContextId,
      );
    } catch (error) {
      throw new CatalogEntryInvalidError(
        'immutable_context_conflict',
        'Supabase context projection conflicts with canonical TON chemistry',
        error,
      );
    }
    if (existing.contextData !== context.contextData) {
      throw new CatalogEntryInvalidError('immutable_context_conflict', 'Supabase context projection conflicts with canonical TON chemistry');
    }
  }
  await contextRef.set({
    ...(existingContext.data() || {}),
    id: effectiveContextId,
    hash: effectiveContextId,
    name: existingContext.data()?.name || `TON Context ${effectiveContextId.slice(0, 6)}`,
    source: context.source,
    contextData: context.contextData,
    chainFirstMinter: contextEntry.firstMinter.toString(),
    chainReferenceCount: Number(contextEntry.referenceCount),
    chainFirstMintedAt: Number(contextEntry.firstMintedAt) * 1000,
    updatedAt: Date.now(),
  });
  const genotypeHash = crypto.createHash('sha256').update(genotypeHex).digest('hex');
  const contextOverrideId = entry.contextOverrideHash === null ? null : hashHex(entry.contextOverrideHash);
  const contextLinkKind = contextOverrideId === null ? CONTEXT_LINK_KIND.INHERITED : CONTEXT_LINK_KIND.EXPLICIT;
  const parentNodeIds = parents.map((parent) => String(parent.lineageNodeId));
  const primaryParentNodeId = primaryParent ? String(primaryParent.lineageNodeId) : null;
  const expectedParentCompositionIds = parents.map((parent) => String(parent.compositionId));
  const expectedPrimaryCompositionId = primaryParent ? String(primaryParent.compositionId) : null;
  const linked = await db.collection('chainCompositions').where('tonDnaId', '==', tonDnaId).limit(2).get();
  if (linked.size > 1) throw new CatalogEntryInvalidError('ton_projection_conflict', 'TON DNA is linked to multiple application compositions');
  const linkedComposition = linked.docs[0] || null;
  const linkedData: any = linkedComposition?.data() || {};
  if (linkedComposition && String(linkedData.genotypeNodeId || linkedData.lineageNodeId || '') !== lineageNodeId) {
    throw new CatalogEntryInvalidError('ton_projection_conflict', 'TON composition is linked to the wrong genotype node');
  }
  if (linkedComposition && linkedComposition.id !== compositionId(lineageNodeId, effectiveContextId)) {
    throw new CatalogEntryInvalidError('ton_projection_conflict', 'TON composition is stored under the wrong application identity');
  }
  const nodeRef = db.collection('lineageNodes').doc(lineageNodeId);
  const nodeDoc = await nodeRef.get();
  const canonicalNode = {
    id: lineageNodeId,
    genotypeHex,
    genotypeHash,
    parentNodeIds,
    primaryParentNodeId,
    rootNodeId: primaryParent ? String(primaryParent.rootNodeId || primaryParent.lineageNodeId) : lineageNodeId,
    generation: primaryParent ? Number(primaryParent.generation) + 1 : 0,
    source: 'acquired',
    createdByUserId: nodeDoc.data()?.createdByUserId || null,
    createdAt: nodeDoc.data()?.createdAt || Number(entry.mintedAt) * 1000,
  };
  if (nodeDoc.exists && !immutableGenotypeEqual(nodeDoc.data(), canonicalNode)) {
    throw new CatalogEntryInvalidError('immutable_genotype_conflict', 'Supabase genotype projection conflicts with canonical TON ancestry');
  }
  if (!nodeDoc.exists) await nodeRef.set(canonicalNode);
  if (linkedComposition) {
    if (String(linkedData.contextId || '') !== effectiveContextId
      || linkedData.contextLinkKind !== contextLinkKind
      || !sameStrings(linkedData.parentCompositionIds || [], expectedParentCompositionIds)
      || (linkedData.primaryParentCompositionId == null ? null : String(linkedData.primaryParentCompositionId)) !== expectedPrimaryCompositionId) {
      throw new CatalogEntryInvalidError('ton_projection_conflict', 'Supabase composition projection conflicts with canonical TON data');
    }
  }
  const compositionRef = linkedComposition?.ref || db.collection('chainCompositions').doc(compositionId(lineageNodeId, effectiveContextId));
  let composition: any;
  await db.runTransaction(async (tx) => {
    const currentDoc = await tx.get(compositionRef);
    const current: any = currentDoc.data() || {};
    if (currentDoc.exists && (
      Number(current.tonDnaId) !== tonDnaId
      || String(current.genotypeNodeId || current.lineageNodeId || '') !== lineageNodeId
      || String(current.contextId || '') !== effectiveContextId
      || current.contextLinkKind !== contextLinkKind
      || !sameStrings(current.parentCompositionIds || [], expectedParentCompositionIds)
      || (current.primaryParentCompositionId == null ? null : String(current.primaryParentCompositionId)) !== expectedPrimaryCompositionId
    )) {
      throw new CatalogEntryInvalidError('ton_projection_conflict', 'The exact application composition is linked to different TON data');
    }
    composition = {
      ...current,
      id: compositionRef.id,
      genotypeNodeId: lineageNodeId,
      lineageNodeId,
      contextId: effectiveContextId,
      contextLinkKind,
      parentCompositionIds: expectedParentCompositionIds,
      primaryParentCompositionId: expectedPrimaryCompositionId,
      tonDnaId,
      catalogStatus: 'verified',
      catalogQuarantineCode: null,
      ownerAddress: entry.owner.toString(),
      thumbnailHash,
      ipfsCid,
      preview: { ...(current.preview || {}), ...canonicalPreview },
      tonPriceNano: entry.price.toString(),
      isForSale: Boolean(entry.isForSale),
      purchaseCount: Number(entry.purchaseCount),
      projectionSource: current.projectionSource || (linkedComposition ? 'app-attachment' : 'chain-recovery'),
      createdAt: current.createdAt || Number(entry.mintedAt) * 1000,
      linkedAt: current.linkedAt || Number(entry.mintedAt) * 1000,
      updatedAt: Date.now(),
    };
    if (currentDoc.exists) tx.set(compositionRef, composition);
    else tx.create(compositionRef, composition);
  });
  const preview = composition.preview;
  const record: any = {
    id: `ton:${tonDnaId}`,
    network: identity.network,
    contractAddress: identity.contractAddress,
    tonDnaId,
    ownerAddress: entry.owner.toString(),
    creatorAddress: entry.creator.toString(),
    genotypeHex,
    genotypeHash,
    parentTonDnaIds,
    primaryParentTonDnaId,
    contextOverrideId,
    effectiveContextId,
    contextId: effectiveContextId,
    contextLinkKind,
    thumbnailHash,
    ipfsCid,
    tonPriceNano: entry.price.toString(),
    isForSale: Boolean(entry.isForSale),
    purchaseCount: Number(entry.purchaseCount),
    mintedAt: Number(entry.mintedAt) * 1000,
    createdAt: Number(entry.mintedAt) * 1000,
    generation: canonicalNode.generation,
    rootNodeId: canonicalNode.rootNodeId,
    lineageNodeId,
    compositionId: compositionRef.id,
    mintedByUserId: composition.mintedByUserId || null,
    preview,
    accessCount: Number(composition.accessCount) || 0,
    bidCount: Number(composition.bidCount) || 0,
    catalogStatus: 'verified',
    protocolVersion: 5,
    refreshedAt: Date.now(),
  };
  await db.collection('tonDna').doc(catalogKey(identity.contractAddress, tonDnaId)).set(record);
  return record;
}

async function quarantineTonDna(
  dnaId: number,
  identity: TonRuntimeIdentity,
  error: CatalogEntryInvalidError,
) {
  const quarantinedAt = Date.now();
  const record = {
    id: `ton:${dnaId}`,
    network: identity.network,
    contractAddress: identity.contractAddress,
    tonDnaId: dnaId,
    catalogStatus: 'quarantined',
    quarantine: {
      code: error.code,
      message: error.message,
      validationVersion: CATALOG_VALIDATION_VERSION,
      quarantinedAt,
    },
    protocolVersion: 5,
    refreshedAt: quarantinedAt,
  };
  const linked = await db.collection('chainCompositions').where('tonDnaId', '==', dnaId).get();
  await Promise.all(linked.docs.map((doc) => doc.ref.set({
    catalogStatus: 'quarantined',
    catalogQuarantineCode: error.code,
    updatedAt: quarantinedAt,
  }, { merge: true })));
  await db.collection('tonDna').doc(catalogKey(identity.contractAddress, dnaId)).set(record);
  return record;
}

function quarantineError(record: any) {
  return new CatalogEntryInvalidError(
    String(record?.quarantine?.code || 'ton_dna_quarantined'),
    String(record?.quarantine?.message || 'TON DNA is quarantined because it is invalid for this application'),
  );
}

async function projectDna(
  dnaId: number,
  identity: TonRuntimeIdentity,
  contract: any,
  projections: Map<number, Promise<any>>,
  cachedById: Map<number, any> = new Map(),
  forceRefresh = false,
) {
  if (!forceRefresh && cachedById.has(dnaId)) {
    const cached = cachedById.get(dnaId);
    if (isCurrentQuarantine(cached)) throw quarantineError(cached);
    return cached;
  }
  const existing = projections.get(dnaId);
  if (existing) return existing;
  const projection = (async () => {
    const entry = await contract.getGetDnaById(BigInt(dnaId));
    return normalizeEntry(entry, dnaId, identity, contract, projections, cachedById);
  })();
  projections.set(dnaId, projection);
  try { return await projection; }
  catch (error) {
    projections.delete(dnaId);
    throw error;
  }
}

export async function ensureTonProjection(dnaId: number) {
  if (!Number.isSafeInteger(dnaId) || dnaId < 0) throw new ApiError(400, 'invalid_ton_dna_id', 'TON DNA identity is invalid');
  const identity = tonRuntimeIdentity();
  const cached = await db.collection('tonDna').doc(catalogKey(identity.contractAddress, dnaId)).get();
  if (cached.exists
    && cached.data()?.network === identity.network
    && cached.data()?.contractAddress === identity.contractAddress
    && isCurrentQuarantine(cached.data())) {
    throw new ApiError(422, 'ton_dna_quarantined', 'TON DNA is invalid for this application and cannot be acquired');
  }
  const client = createServerTonClient(identity.endpoint);
  const contract = client.open(DnaStore.fromAddress(Address.parse(identity.contractAddress)));
  await requireDnaStoreV5(contract);
  const nextId = Number(await contract.getGetNextDnaId());
  if (dnaId >= nextId) throw new ApiError(404, 'ton_dna_not_found', 'TON DNA was not found');
  try {
    return await projectDna(dnaId, identity, contract, new Map(), new Map(), true);
  } catch (error) {
    if (!(error instanceof CatalogEntryInvalidError)) throw error;
    await quarantineTonDna(dnaId, identity, error);
    throw new ApiError(422, 'ton_dna_quarantined', 'TON DNA is invalid for this application and cannot be acquired');
  }
}

async function runSyncTonCatalog(identity: TonRuntimeIdentity): Promise<TonCatalogSyncResult> {
  const client = createServerTonClient(identity.endpoint);
  const contract = client.open(DnaStore.fromAddress(Address.parse(identity.contractAddress)));
  await requireDnaStoreV5(contract);
  const nextId = Number(await contract.getGetNextDnaId());
  const cached = await db.collection('tonDna')
    .where('network', '==', identity.network)
    .where('contractAddress', '==', identity.contractAddress)
    .get();
  const cachedRecords = cached.docs.map((doc) => doc.data());
  const incomplete = await incompleteProjectionIds(cachedRecords);
  const plan = catalogRefreshPlan(nextId, cachedRecords, Date.now(), incomplete);
  const projections = new Map<number, Promise<any>>();
  try {
    await scanCatalogRefreshIds(
      String(process.env.TON_RPC_API_KEY || '').trim()
        ? plan.refreshIds
        : plan.refreshIds.slice(0, ANONYMOUS_CATALOG_REFRESH),
      (id) => projectDna(id, identity, contract, projections, plan.cachedById, true),
      async (id, error) => {
        const record = await quarantineTonDna(id, identity, error);
        plan.cachedById.set(id, record);
        return record;
      },
    );
  } catch {
    // Successful workers have already persisted their entries. Missing retryable
    // entries remain visible in progress so a later bounded request can retry them.
  }
  const records = await Promise.all(plan.allIds.map((id) => projections.get(id) || plan.cachedById.get(id)));
  return { records, progress: catalogRecoveryProgress(nextId, records) };
}

export async function syncTonCatalog(options?: { force?: boolean }): Promise<TonCatalogSyncResult> {
  const identity = tonRuntimeIdentity();
  const cacheKey = `${identity.network}:${identity.contractAddress}`;
  let state = syncStateByDb.get(db);
  if (!state) {
    state = { inflight: new Map(), cache: new Map() };
    syncStateByDb.set(db, state);
  }
  const now = Date.now();
  if (!options?.force) {
    const cached = state.cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
    const existing = state.inflight.get(cacheKey);
    if (existing) return existing;
  }
  const promise = runSyncTonCatalog(identity)
    .then((result) => {
      state!.cache.set(cacheKey, { expiresAt: Date.now() + TON_CATALOG_SYNC_TTL_MS, value: result });
      return result;
    })
    .finally(() => {
      if (state!.inflight.get(cacheKey) === promise) {
        state!.inflight.delete(cacheKey);
      }
    });
  if (!options?.force) {
    state.inflight.set(cacheKey, promise);
  }
  return promise;
}

function present(record: any, childCounts: Map<number, number>) {
  let thumbnailUrl: string | null = null;
  try { if (record.preview?.visibility === 'public' || record.preview?.visibility === 'ipfs') thumbnailUrl = publicPreviewUrl(record.preview); } catch {}
  return {
    ...record,
    id: `ton:${record.tonDnaId}`,
    childCount: childCounts.get(Number(record.tonDnaId)) || 0,
    thumbnailUrl,
  };
}

export async function tonCatalog() {
  const identity = tonRuntimeIdentity();
  let synced: Awaited<ReturnType<typeof syncTonCatalog>> | { records: any[]; progress: null };
  try {
    synced = await syncTonCatalog();
  } catch (error) {
    const cached = await db.collection('tonDna')
      .where('network', '==', identity.network)
      .where('contractAddress', '==', identity.contractAddress)
      .orderBy('tonDnaId', 'desc')
      .get();
    const records = cached.docs.map((doc) => doc.data()).filter(isVerifiedTonCatalogRecord);
    if (!records.length) throw error;
    synced = { records, progress: null };
  }
  let records = synced.records;
  records = records.filter(isVerifiedTonCatalogRecord);
  const childCounts = new Map<number, number>();
  for (const record of records) for (const parentId of record.parentTonDnaIds || []) childCounts.set(Number(parentId), (childCounts.get(Number(parentId)) || 0) + 1);
  return { records: records.map((record) => present(record, childCounts)), progress: synced.progress };
}

export async function tonGraphScope(centerDnaId: number) {
  const catalog = await tonCatalog();
  const records = catalog.records;
  const byId = new Map(records.map((record) => [Number(record.tonDnaId), record]));
  const selected = new Map<number, any>();
  let cursor: number | null = centerDnaId;
  for (let depth = 0; depth <= 2 && cursor !== null; depth += 1) {
    const record = byId.get(cursor);
    if (!record) break;
    selected.set(cursor, record);
    cursor = record.primaryParentTonDnaId === null ? null : Number(record.primaryParentTonDnaId);
  }
  let frontier = [centerDnaId];
  for (let depth = 0; depth < 2; depth += 1) {
    const next: number[] = [];
    for (const record of records) {
      if (!(record.parentTonDnaIds || []).some((id: number) => frontier.includes(Number(id)))) continue;
      selected.set(Number(record.tonDnaId), record);
      next.push(Number(record.tonDnaId));
    }
    frontier = next;
  }
  if (!selected.size) throw new ApiError(404, 'ton_dna_not_found', 'TON DNA was not found');
  const contextIds = Array.from(new Set(Array.from(selected.values()).map((node) => node.effectiveContextId).filter(Boolean)));
  const contextDocs = contextIds.length ? await db.getAll(...contextIds.map((id) => db.collection('chemicalContexts').doc(String(id)))) : [];
  const contexts = Object.fromEntries(contextDocs.filter((doc) => doc.exists).map((doc) => [doc.id, { id: doc.id, name: doc.data()?.name, hash: doc.data()?.hash }]));
  return { centerId: `ton:${centerDnaId}`, nodes: Array.from(selected.values()), contexts, catalogProgress: catalog.progress };
}
