import crypto from 'node:crypto';
import { Address } from '@ton/core';
import { TonClient } from '@ton/ton';
import { DnaStore } from '../../src/store/DnaStore_DnaStore.js';
import { db } from './database.js';
import { ApiError } from './http.js';
import { publicPreviewUrl, publishNodePreview } from './previews.js';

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

async function matchingLineageNode(record: any) {
  const attached = await db.collection('lineageNodes').where('tonDnaId', '==', record.tonDnaId).limit(2).get();
  if (attached.size === 1) return attached.docs[0];
  const candidates = await db.collection('lineageNodes').where('genotypeHash', '==', record.genotypeHash).limit(12).get();
  const matches = [];
  for (const candidate of candidates.docs) {
    const node: any = candidate.data() || {};
    if (node.tonDnaId !== null && node.tonDnaId !== undefined) continue;
    if (String(node.effectiveContextId || '') !== record.effectiveContextId) continue;
    const parentIds = Array.isArray(node.parentNodeIds) ? node.parentNodeIds : [];
    const parents = parentIds.length
      ? await db.getAll(...parentIds.map((id: string) => db.collection('lineageNodes').doc(String(id))))
      : [];
    const parentTonIds = parents.filter((doc) => doc.exists).map((doc) => Number(doc.data()?.tonDnaId)).filter(Number.isFinite).sort((a, b) => a - b);
    if (JSON.stringify(parentTonIds) !== JSON.stringify([...record.parentTonDnaIds].sort((a, b) => a - b))) continue;
    matches.push(candidate);
  }
  return matches.length === 1 ? matches[0] : null;
}

async function normalizeEntry(entry: any, identity: ReturnType<typeof config>) {
  const parentTonDnaIds = entry.parentDnaIds.keys().map(Number).sort((a: number, b: number) => a - b);
  const tonDnaId = Number(entry.id);
  const primaryParentTonDnaId = entry.primaryParentDnaId === null ? null : Number(entry.primaryParentDnaId);
  const parentProjection = primaryParentTonDnaId === null
    ? null
    : await db.collection('tonDna').where('contractAddress', '==', identity.contractAddress).where('tonDnaId', '==', primaryParentTonDnaId).limit(1).get();
  const record: any = {
    id: `ton:${tonDnaId}`,
    network: identity.network,
    contractAddress: identity.contractAddress,
    tonDnaId,
    ownerAddress: entry.owner.toString(),
    creatorAddress: entry.creator.toString(),
    genotypeHex: entry.dnaData,
    genotypeHash: crypto.createHash('sha256').update(entry.dnaData).digest('hex'),
    parentTonDnaIds,
    primaryParentTonDnaId,
    contextOverrideId: entry.contextOverrideHash === null ? null : hashHex(entry.contextOverrideHash),
    effectiveContextId: hashHex(entry.effectiveContextHash),
    tonPriceNano: entry.price.toString(),
    isForSale: Boolean(entry.isForSale),
    purchaseCount: Number(entry.purchaseCount),
    mintedAt: Number(entry.mintedAt) * 1000,
    createdAt: Number(entry.mintedAt) * 1000,
    generation: primaryParentTonDnaId === null ? 0 : Number(parentProjection?.docs[0]?.data()?.generation || 0) + 1,
    refreshedAt: Date.now(),
  };
  const lineage = await matchingLineageNode(record);
  if (lineage) {
    const node: any = lineage.data() || {};
    record.lineageNodeId = lineage.id;
    record.creatorId = node.creatorId;
    record.mintedByUserId = node.mintedByUserId;
    record.ownerUserId = node.ownerUserId;
    record.rootNodeId = node.rootNodeId;
    record.preview = node.preview || null;
    record.accessCount = Number(node.accessCount) || 0;
    record.bidCount = Number(node.bidCount) || 0;
    await lineage.ref.update({
      tonDnaId,
      tonOwnerAddress: record.ownerAddress,
      tonAttachedAt: Number(node.tonAttachedAt) || record.mintedAt,
      ownerUserId: null,
      tonPriceNano: record.tonPriceNano,
      isForSale: record.isForSale,
      purchaseCount: record.purchaseCount,
      updatedAt: Date.now(),
    });
    if (node.preview?.visibility === 'private') {
      record.preview = await publishNodePreview(lineage.id, tonDnaId).catch(() => node.preview);
    }
  }
  await db.collection('tonDna').doc(catalogKey(identity.contractAddress, tonDnaId)).set(record);
  return record;
}

export async function syncTonCatalog() {
  const identity = config();
  const client = new TonClient({ endpoint: identity.endpoint, apiKey: process.env.TON_RPC_API_KEY });
  const contract = client.open(DnaStore.fromAddress(Address.parse(identity.contractAddress)));
  const nextId = Number(await contract.getGetNextDnaId());
  const firstId = Math.max(0, nextId - MAX_CATALOG_SCAN);
  const ids = Array.from({ length: nextId - firstId }, (_, index) => firstId + index);
  const cached = ids.length
    ? await Promise.all(ids.map((id) => db.collection('tonDna').doc(catalogKey(identity.contractAddress, id)).get()))
    : [];
  const records = [];
  for (let offset = 0; offset < ids.length; offset += 4) {
    const batch = ids.slice(offset, offset + 4);
    const batchRecords = await Promise.all(batch.map(async (id, batchIndex) => {
      const cache = cached[offset + batchIndex];
      const value: any = cache?.data() || {};
      if (cache?.exists && Date.now() - Number(value.refreshedAt || 0) < REFRESH_MS) return value;
      return normalizeEntry(await contract.getGetDnaById(BigInt(id)), identity);
    }));
    records.push(...batchRecords);
  }
  return records;
}

function present(record: any, childCounts: Map<number, number>) {
  let thumbnailUrl = null;
  try { if (record.preview?.visibility === 'public') thumbnailUrl = publicPreviewUrl(record.preview); } catch {}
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
