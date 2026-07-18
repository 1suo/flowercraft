import crypto from 'node:crypto';
import { Address } from '@ton/core';
import { TonClient } from '@ton/ton';
import { DnaStore } from '../../src/store/DnaStore_DnaStore.js';
import { db } from './database.js';
import { ApiError } from './http.js';
import { CONTEXT_LINK_KIND, compositionId, immutableGenotypeEqual } from '../../src/contracts/lineage.js';
import { parseCanonicalContextData, serializeContextSource } from './lineage.js';
import { rawCidV1FromDigest } from './ipfs.js';
import { publicPreviewUrl } from './previews.js';

const MAX_CATALOG_SCAN = 100;
const REFRESH_MS = 30_000;

function config() {
  const contractAddress = process.env.DNA_CONTRACT_ADDRESS;
  const endpoint = process.env.TON_RPC_URL;
  if (!contractAddress || !endpoint) throw new ApiError(503, 'ton_unconfigured', 'TON catalog is not configured');
  return {
    contractAddress: Address.parse(contractAddress).toString(),
    endpoint,
    network: process.env.TON_NETWORK === 'mainnet' ? 'mainnet' : 'testnet',
  };
}

function catalogKey(contractAddress: string, dnaId: number) {
  const contractKey = crypto.createHash('sha256').update(contractAddress).digest('hex').slice(0, 16);
  return `${contractKey}:${dnaId}`;
}

const hashHex = (value: bigint) => value.toString(16).padStart(64, '0');
const sameStrings = (left: unknown[], right: unknown[]) => JSON.stringify(left.map(String).sort()) === JSON.stringify(right.map(String).sort());
const projectionNodeId = (identity: ReturnType<typeof config>, dnaId: number) => `chain:${catalogKey(identity.contractAddress, dnaId)}`;

async function requireV4(contract: any) {
  const protocol = await contract.getGetProtocolConfig();
  if (protocol.version !== 4n || protocol.thumbnailCodec !== 0x55n || protocol.thumbnailHashFunction !== 0x12n) {
    throw new ApiError(409, 'ton_protocol_mismatch', 'The configured DNA contract is not Edenica DNA Store v4');
  }
}

async function projectionComplete(record: any) {
  if (record?.protocolVersion !== 4 || !record.lineageNodeId || !record.compositionId || !record.effectiveContextId || !record.thumbnailHash) return false;
  const [node, composition, context] = await Promise.all([
    db.collection('lineageNodes').doc(String(record.lineageNodeId)).get(),
    db.collection('chainCompositions').doc(String(record.compositionId)).get(),
    db.collection('chemicalContexts').doc(String(record.effectiveContextId)).get(),
  ]);
  return node.exists && composition.exists && context.exists;
}

async function normalizeEntry(
  entry: any,
  identity: ReturnType<typeof config>,
  contract: any,
  projections: Map<number, Promise<any>>,
  depth: number,
) {
  if (depth > 128) throw new ApiError(409, 'ton_lineage_too_deep', 'TON lineage exceeds the supported recovery depth');
  const parentTonDnaIds = entry.parentDnaIds.keys().map(Number).sort((a: number, b: number) => a - b);
  const tonDnaId = Number(entry.id);
  const primaryParentTonDnaId = entry.primaryParentDnaId === null ? null : Number(entry.primaryParentDnaId);
  const parents = await Promise.all(parentTonDnaIds.map((id: number) => projectDna(id, identity, contract, projections, depth + 1, true)));
  const primaryParent = primaryParentTonDnaId === null
    ? null
    : parents.find((parent) => Number(parent.tonDnaId) === primaryParentTonDnaId) || null;
  if (primaryParentTonDnaId !== null && !primaryParent) {
    throw new ApiError(409, 'ton_primary_parent_mismatch', 'TON primary parent is absent from the parent set');
  }
  const effectiveContextId = hashHex(entry.effectiveContextHash);
  const contextEntry = await contract.getGetContextByHash(entry.effectiveContextHash);
  const context = parseCanonicalContextData(contextEntry.contextData, effectiveContextId);
  const contextRef = db.collection('chemicalContexts').doc(effectiveContextId);
  const existingContext = await contextRef.get();
  if (existingContext.exists) {
    const existing = parseCanonicalContextData(
      existingContext.data()?.contextData || serializeContextSource(existingContext.data()?.source),
      effectiveContextId,
    );
    if (existing.contextData !== context.contextData) {
      throw new ApiError(409, 'immutable_context_conflict', 'Supabase context projection conflicts with canonical TON chemistry');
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
  const genotypeHash = crypto.createHash('sha256').update(entry.dnaData).digest('hex');
  const contextOverrideId = entry.contextOverrideHash === null ? null : hashHex(entry.contextOverrideHash);
  const contextLinkKind = contextOverrideId === null ? CONTEXT_LINK_KIND.INHERITED : CONTEXT_LINK_KIND.EXPLICIT;
  const parentNodeIds = parents.map((parent) => String(parent.lineageNodeId));
  const primaryParentNodeId = primaryParent ? String(primaryParent.lineageNodeId) : null;
  const expectedParentCompositionIds = parents.map((parent) => String(parent.compositionId));
  const expectedPrimaryCompositionId = primaryParent ? String(primaryParent.compositionId) : null;
  const linked = await db.collection('chainCompositions').where('tonDnaId', '==', tonDnaId).limit(2).get();
  if (linked.size > 1) throw new ApiError(409, 'ton_projection_conflict', 'TON DNA is linked to multiple application compositions');
  const linkedComposition = linked.docs[0] || null;
  const linkedData: any = linkedComposition?.data() || {};
  const candidateSnapshot = linkedComposition
    ? null
    : await db.collection('lineageNodes').where('genotypeHash', '==', genotypeHash).limit(3).get();
  const genotypeCandidates = candidateSnapshot?.docs.filter((candidate) => immutableGenotypeEqual(candidate.data(), {
    genotypeHex: entry.dnaData,
    parentNodeIds,
    primaryParentNodeId,
    rootNodeId: primaryParent ? String(primaryParent.rootNodeId || primaryParent.lineageNodeId) : candidate.id,
    generation: primaryParent ? Number(primaryParent.generation) + 1 : 0,
  })) || [];
  const candidateCompositions = await Promise.all(genotypeCandidates.map(async (candidate) => ({
    candidate,
    composition: await db.collection('chainCompositions').doc(compositionId(candidate.id, effectiveContextId)).get(),
  })));
  const matchingCandidates = candidateCompositions
    .filter(({ composition }) => !composition.exists || Number(composition.data()?.tonDnaId) === tonDnaId)
    .map(({ candidate }) => candidate);
  const lineageNodeId = linkedComposition
    ? String(linkedData.genotypeNodeId || linkedData.lineageNodeId || '')
    : matchingCandidates.length === 1
      ? matchingCandidates[0].id
    : projectionNodeId(identity, tonDnaId);
  if (!lineageNodeId) throw new ApiError(409, 'ton_projection_conflict', 'TON composition has no genotype identity');
  const nodeRef = db.collection('lineageNodes').doc(lineageNodeId);
  const nodeDoc = await nodeRef.get();
  const canonicalNode = {
    id: lineageNodeId,
    genotypeHex: entry.dnaData,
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
    throw new ApiError(409, 'immutable_genotype_conflict', 'Supabase genotype projection conflicts with canonical TON ancestry');
  }
  if (!nodeDoc.exists) await nodeRef.set(canonicalNode);
  if (linkedComposition) {
    if (String(linkedData.contextId || '') !== effectiveContextId
      || linkedData.contextLinkKind !== contextLinkKind
      || !sameStrings(linkedData.parentCompositionIds || [], expectedParentCompositionIds)
      || (linkedData.primaryParentCompositionId == null ? null : String(linkedData.primaryParentCompositionId)) !== expectedPrimaryCompositionId) {
      throw new ApiError(409, 'ton_projection_conflict', 'Supabase composition projection conflicts with canonical TON data');
    }
  }
  const thumbnailHash = hashHex(entry.thumbnailHash);
  const ipfsCid = rawCidV1FromDigest(thumbnailHash);
  const preview = {
    ...(linkedData.preview || {}),
    contentHash: thumbnailHash,
    contextId: effectiveContextId,
    width: 128,
    height: 128,
    mimeType: 'image/webp',
    visibility: 'ipfs',
    ipfsCid,
    ipfsUri: `ipfs://${ipfsCid}`,
    ipfsPinnedAt: Number(entry.mintedAt) * 1000,
    updatedAt: Date.now(),
  };
  const compositionRef = linkedComposition?.ref || db.collection('chainCompositions').doc(compositionId(lineageNodeId, effectiveContextId));
  const composition = {
    ...linkedData,
    id: compositionRef.id,
    genotypeNodeId: lineageNodeId,
    lineageNodeId,
    contextId: effectiveContextId,
    contextLinkKind,
    parentCompositionIds: expectedParentCompositionIds,
    primaryParentCompositionId: expectedPrimaryCompositionId,
    tonDnaId,
    ownerAddress: entry.owner.toString(),
    thumbnailHash,
    ipfsCid,
    preview,
    tonPriceNano: entry.price.toString(),
    isForSale: Boolean(entry.isForSale),
    purchaseCount: Number(entry.purchaseCount),
    projectionSource: linkedData.projectionSource || (linkedComposition ? 'app-attachment' : 'chain-recovery'),
    createdAt: linkedData.createdAt || Number(entry.mintedAt) * 1000,
    linkedAt: linkedData.linkedAt || Number(entry.mintedAt) * 1000,
    updatedAt: Date.now(),
  };
  await compositionRef.set(composition);
  const record: any = {
    id: `ton:${tonDnaId}`,
    network: identity.network,
    contractAddress: identity.contractAddress,
    tonDnaId,
    ownerAddress: entry.owner.toString(),
    creatorAddress: entry.creator.toString(),
    genotypeHex: entry.dnaData,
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
    protocolVersion: 4,
    refreshedAt: Date.now(),
  };
  await db.collection('tonDna').doc(catalogKey(identity.contractAddress, tonDnaId)).set(record);
  return record;
}

async function projectDna(
  dnaId: number,
  identity: ReturnType<typeof config>,
  contract: any,
  projections: Map<number, Promise<any>>,
  depth = 0,
  forceRefresh = false,
) {
  const existing = projections.get(dnaId);
  if (existing) return existing;
  const projection = (async () => {
    const cached = await db.collection('tonDna').doc(catalogKey(identity.contractAddress, dnaId)).get();
    const value: any = cached.data() || {};
    if (!forceRefresh && cached.exists && await projectionComplete(value)) return value;
    const entry = await contract.getGetDnaById(BigInt(dnaId));
    return normalizeEntry(entry, identity, contract, projections, depth);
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
  const identity = config();
  const client = new TonClient({ endpoint: identity.endpoint, apiKey: process.env.TON_RPC_API_KEY });
  const contract = client.open(DnaStore.fromAddress(Address.parse(identity.contractAddress)));
  await requireV4(contract);
  const nextId = Number(await contract.getGetNextDnaId());
  if (dnaId >= nextId) throw new ApiError(404, 'ton_dna_not_found', 'TON DNA was not found');
  return projectDna(dnaId, identity, contract, new Map(), 0, true);
}

export async function syncTonCatalog() {
  const identity = config();
  const client = new TonClient({ endpoint: identity.endpoint, apiKey: process.env.TON_RPC_API_KEY });
  const contract = client.open(DnaStore.fromAddress(Address.parse(identity.contractAddress)));
  await requireV4(contract);
  const nextId = Number(await contract.getGetNextDnaId());
  const firstId = Math.max(0, nextId - MAX_CATALOG_SCAN);
  const ids = Array.from({ length: nextId - firstId }, (_, index) => firstId + index);
  const cached = ids.length
    ? await Promise.all(ids.map((id) => db.collection('tonDna').doc(catalogKey(identity.contractAddress, id)).get()))
    : [];
  const records = [];
  const projections = new Map<number, Promise<any>>();
  for (let offset = 0; offset < ids.length; offset += 4) {
    const batch = ids.slice(offset, offset + 4);
    const batchRecords = await Promise.all(batch.map(async (id, batchIndex) => {
      const cache = cached[offset + batchIndex];
      const value: any = cache?.data() || {};
      if (cache?.exists && Date.now() - Number(value.refreshedAt || 0) < REFRESH_MS && await projectionComplete(value)) return value;
      return projectDna(id, identity, contract, projections, 0, true);
    }));
    records.push(...batchRecords);
  }
  return records;
}

function present(record: any, childCounts: Map<number, number>) {
  let thumbnailUrl = null;
  try { if (record.preview?.visibility === 'public' || record.preview?.visibility === 'ipfs') thumbnailUrl = publicPreviewUrl(record.preview); } catch {}
  return {
    ...record,
    id: `ton:${record.tonDnaId}`,
    childCount: childCounts.get(Number(record.tonDnaId)) || 0,
    thumbnailUrl,
  };
}

export async function tonCatalog() {
  const identity = config();
  let records: any[];
  try {
    records = await syncTonCatalog();
  } catch (error) {
    const cached = await db.collection('tonDna')
      .where('network', '==', identity.network)
      .where('contractAddress', '==', identity.contractAddress)
      .orderBy('tonDnaId', 'desc')
      .limit(MAX_CATALOG_SCAN)
      .get();
    if (cached.empty) throw error;
    records = cached.docs.map((doc) => doc.data());
  }
  const childCounts = new Map<number, number>();
  for (const record of records) for (const parentId of record.parentTonDnaIds || []) childCounts.set(Number(parentId), (childCounts.get(Number(parentId)) || 0) + 1);
  return records.map((record) => present(record, childCounts));
}

export async function tonGraphScope(centerDnaId: number) {
  const records = await tonCatalog();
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
    const next = [];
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
  return { centerId: `ton:${centerDnaId}`, nodes: Array.from(selected.values()), contexts };
}
