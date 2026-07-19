import crypto from 'node:crypto';
import { db } from './database.js';
import { ApiError } from './http.js';
import {
  compositionChainLink,
  compositionPreview,
  createLineageObject,
  ownsLineageObject,
} from '../../src/contracts/lineage.js';
import {
  FLOWER_PREVIEW_MAX_BYTES,
  FLOWER_PREVIEW_SIZE,
  MINTED_FLOWER_PREVIEW_BUCKET,
  flowerPreviewStoragePath,
} from '../../src/contracts/preview.js';
import { lineageObjectRef } from './lineageWorkspace.js';

export const PRIVATE_PREVIEW_BUCKET = 'flower-previews';
export const PUBLIC_PREVIEW_BUCKET = MINTED_FLOWER_PREVIEW_BUCKET;
export const MAX_PREVIEW_BYTES = FLOWER_PREVIEW_MAX_BYTES;
export const PREVIEW_SIZE = FLOWER_PREVIEW_SIZE;
export const PUBLIC_PREVIEW_CACHE_SECONDS = 31_536_000;

type PreviewByteRequest = {
  body?: unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<unknown>;
};

export type PreviewRecord = {
  contentHash: string;
  revision: string;
  width: number;
  height: number;
  byteSize: number;
  mimeType: 'image/webp';
  contextId: string;
  visibility: 'private' | 'public' | 'ipfs';
  storagePath?: string;
  bucket?: string;
  ipfsCid?: string;
  ipfsUri?: string;
  ipfsPinnedAt?: number;
  updatedAt: number;
};

export type VerifiedPublicPreview = {
  contentHash: string;
  digestHex: string;
  width: number;
  height: number;
  byteSize: number;
  mimeType: 'image/webp';
  visibility: 'public';
  storagePath: string;
  bucket: string;
  publicUrl: string;
};

function previewChunkBytes(chunk: unknown) {
  if (Buffer.isBuffer(chunk)) return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  if (chunk instanceof Uint8Array) return chunk;
  if (chunk && typeof chunk === 'object' && (chunk as any).type === 'Buffer' && Array.isArray((chunk as any).data)) {
    return new Uint8Array((chunk as any).data);
  }
  if (typeof chunk === 'string') return new Uint8Array(Buffer.from(chunk, 'binary'));
  throw new ApiError(400, 'invalid_preview_body', 'Flower preview body is unavailable');
}

function boundedPreviewChunk(chunk: unknown) {
  const bytes = previewChunkBytes(chunk);
  if (bytes.byteLength > MAX_PREVIEW_BYTES) {
    throw new ApiError(413, 'preview_too_large', `Flower preview exceeds ${MAX_PREVIEW_BYTES} bytes`);
  }
  return bytes;
}

export async function readPreviewRequestBytes(req: PreviewByteRequest) {
  if (req.body !== undefined && req.body !== null) return boundedPreviewChunk(req.body);
  if (typeof req[Symbol.asyncIterator] !== 'function') {
    throw new ApiError(400, 'invalid_preview_body', 'Flower preview body is unavailable');
  }
  const chunks: Uint8Array[] = [];
  let byteSize = 0;
  for await (const chunk of req as AsyncIterable<unknown>) {
    const bytes = previewChunkBytes(chunk);
    byteSize += bytes.byteLength;
    if (byteSize > MAX_PREVIEW_BYTES) {
      throw new ApiError(413, 'preview_too_large', `Flower preview exceeds ${MAX_PREVIEW_BYTES} bytes`);
    }
    chunks.push(bytes);
  }
  if (!byteSize) throw new ApiError(400, 'invalid_preview_body', 'Flower preview body is unavailable');
  const result = new Uint8Array(byteSize);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

function storageUrl() {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
  if (!url) throw new ApiError(503, 'preview_storage_unconfigured', 'Flower preview storage is not configured');
  return url;
}

function storageConfig() {
  const url = storageUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new ApiError(503, 'preview_storage_unconfigured', 'Flower preview storage is not configured');
  return { url, key };
}

const objectPath = (path: string) => path.split('/').map(encodeURIComponent).join('/');
const storageHeaders = (key: string, extra: Record<string, string> = {}) => ({
  Authorization: `Bearer ${key}`,
  apikey: key,
  ...extra,
});

async function storageFetch(path: string, init: RequestInit = {}) {
  const { url, key } = storageConfig();
  return fetch(`${url}/storage/v1${path}`, {
    ...init,
    headers: storageHeaders(key, init.headers as Record<string, string> || {}),
  });
}

async function storageRequest(path: string, init: RequestInit = {}) {
  const response = await storageFetch(path, init);
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new ApiError(502, 'preview_storage_failed', detail || `Preview storage returned ${response.status}`);
  }
  return response;
}

export function inspectWebp(bytes: Uint8Array) {
  if (bytes.byteLength > MAX_PREVIEW_BYTES) {
    throw new ApiError(413, 'preview_too_large', `Flower preview exceeds ${MAX_PREVIEW_BYTES} bytes`);
  }
  if (bytes.byteLength < 26
    || Buffer.from(bytes.subarray(0, 4)).toString('ascii') !== 'RIFF'
    || Buffer.from(bytes.subarray(8, 12)).toString('ascii') !== 'WEBP'
    || Buffer.from(bytes).readUInt32LE(4) + 8 !== bytes.byteLength) {
    throw new ApiError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
  }
  let offset = 12;
  let canvasWidth = 0;
  let canvasHeight = 0;
  let width = 0;
  let height = 0;
  let imageChunks = 0;
  while (offset < bytes.byteLength) {
    if (offset + 8 > bytes.byteLength) {
      throw new ApiError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
    }
    const chunk = Buffer.from(bytes.subarray(offset, offset + 4)).toString('ascii');
    const chunkSize = Buffer.from(bytes).readUInt32LE(offset + 4);
    const dataOffset = offset + 8;
    const nextOffset = dataOffset + chunkSize + (chunkSize & 1);
    if (nextOffset > bytes.byteLength) {
      throw new ApiError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
    }
    if (chunk === 'VP8X') {
      const flags = bytes[dataOffset];
      if (chunkSize !== 10 || (flags & 0xc3) !== 0
        || bytes[dataOffset + 1] !== 0 || bytes[dataOffset + 2] !== 0 || bytes[dataOffset + 3] !== 0) {
        throw new ApiError(400, 'invalid_preview', 'Flower preview must be a valid static WebP image');
      }
      canvasWidth = 1 + bytes[dataOffset + 4] + (bytes[dataOffset + 5] << 8) + (bytes[dataOffset + 6] << 16);
      canvasHeight = 1 + bytes[dataOffset + 7] + (bytes[dataOffset + 8] << 8) + (bytes[dataOffset + 9] << 16);
    } else if (chunk === 'VP8 ') {
      if (chunkSize < 10 || (bytes[dataOffset] & 1) !== 0
        || bytes[dataOffset + 3] !== 0x9d || bytes[dataOffset + 4] !== 0x01 || bytes[dataOffset + 5] !== 0x2a) {
        throw new ApiError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
      }
      width = (bytes[dataOffset + 6] | (bytes[dataOffset + 7] << 8)) & 0x3fff;
      height = (bytes[dataOffset + 8] | (bytes[dataOffset + 9] << 8)) & 0x3fff;
      imageChunks += 1;
    } else if (chunk === 'VP8L') {
      if (chunkSize < 5 || bytes[dataOffset] !== 0x2f || (bytes[dataOffset + 4] & 0xe0) !== 0) {
        throw new ApiError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
      }
      width = 1 + bytes[dataOffset + 1] + ((bytes[dataOffset + 2] & 0x3f) << 8);
      height = 1 + (bytes[dataOffset + 2] >> 6) + (bytes[dataOffset + 3] << 2) + ((bytes[dataOffset + 4] & 0x0f) << 10);
      imageChunks += 1;
    } else if (chunk === 'ANIM' || chunk === 'ANMF') {
      throw new ApiError(400, 'invalid_preview', 'Flower preview must be a valid static WebP image');
    }
    offset = nextOffset;
  }
  if (imageChunks !== 1 || (canvasWidth && (canvasWidth !== width || canvasHeight !== height))) {
    throw new ApiError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
  }
  if (width !== PREVIEW_SIZE || height !== PREVIEW_SIZE) {
    throw new ApiError(400, 'invalid_preview_size', `Flower preview must be ${PREVIEW_SIZE}×${PREVIEW_SIZE}`);
  }
  return { width, height };
}

async function boundedPreviewResponseBytes(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_PREVIEW_BYTES) {
      throw new ApiError(413, 'preview_too_large', `Flower preview exceeds ${MAX_PREVIEW_BYTES} bytes`);
    }
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      byteLength += value.byteLength;
      if (byteLength > MAX_PREVIEW_BYTES) {
        await reader.cancel().catch(() => {});
        throw new ApiError(413, 'preview_too_large', `Flower preview exceeds ${MAX_PREVIEW_BYTES} bytes`);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, 'preview_content_unavailable', 'Stored flower preview could not be read');
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function canonicalPreviewHash(value: unknown) {
  const digestHex = String(value || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(digestHex)) {
    throw new ApiError(400, 'invalid_preview_hash', 'Flower preview content hash must be a SHA-256 hexadecimal digest');
  }
  return digestHex;
}

function publicStorageUrl(bucket: string, storagePath: string) {
  return `${storageUrl()}/storage/v1/object/public/${bucket}/${objectPath(storagePath)}`;
}

type VerifiedPublicPreviewBytes = VerifiedPublicPreview & { bytes: Uint8Array };

async function fetchVerifiedPublicPreviewBytes(contentHash: string): Promise<VerifiedPublicPreviewBytes> {
  const digestHex = canonicalPreviewHash(contentHash);
  const storagePath = flowerPreviewStoragePath(digestHex);
  const publicUrl = publicStorageUrl(PUBLIC_PREVIEW_BUCKET, storagePath);
  let response: Response;
  try {
    response = await fetch(publicUrl, {
      headers: { Accept: 'image/webp' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ApiError(502, 'preview_public_unavailable', 'Published flower preview storage is unavailable');
  }
  if (!response.ok) {
    throw new ApiError(502, 'preview_public_fetch_failed', `Published flower preview storage returned ${response.status}`);
  }
  let bytes: Uint8Array;
  try {
    bytes = await boundedPreviewResponseBytes(response);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'preview_too_large') {
      throw new ApiError(502, 'preview_public_invalid', error.message);
    }
    throw error;
  }
  const actualDigestHex = crypto.createHash('sha256').update(bytes).digest('hex');
  if (actualDigestHex !== digestHex) {
    throw new ApiError(502, 'preview_public_digest_mismatch', 'Published flower preview bytes do not match their content hash');
  }
  let dimensions: { width: number; height: number };
  try {
    dimensions = inspectWebp(bytes);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Published flower preview is invalid';
    throw new ApiError(502, 'preview_public_invalid', message);
  }
  return {
    bytes,
    contentHash: digestHex,
    digestHex,
    ...dimensions,
    byteSize: bytes.byteLength,
    mimeType: 'image/webp',
    visibility: 'public',
    storagePath,
    bucket: PUBLIC_PREVIEW_BUCKET,
    publicUrl,
  };
}

export async function fetchVerifiedPublicPreview(contentHash: string): Promise<VerifiedPublicPreview> {
  const { bytes: _bytes, ...verified } = await fetchVerifiedPublicPreviewBytes(contentHash);
  return verified;
}

async function verifiedStoredBytes(bucket: string, storagePath: string, contentHash: string) {
  const response = await storageRequest(`/object/${bucket}/${objectPath(storagePath)}`);
  const bytes = await boundedPreviewResponseBytes(response);
  inspectWebp(bytes);
  const actualHash = crypto.createHash('sha256').update(bytes).digest('hex');
  if (actualHash !== canonicalPreviewHash(contentHash)) {
    throw new ApiError(409, 'preview_content_changed', 'Stored flower preview no longer matches its content hash');
  }
  return bytes;
}

export async function storePrivatePreview(userId: string, nodeId: string, contextId: string, bytes: Uint8Array, revision: string) {
  const { width, height } = inspectWebp(bytes);
  const contentHash = crypto.createHash('sha256').update(bytes).digest('hex');
  const storagePath = `${userId}/${nodeId}/${contextId}/sha256/${contentHash}.webp`;
  let response: Response;
  try {
    response = await storageFetch(`/object/${PRIVATE_PREVIEW_BUCKET}/${objectPath(storagePath)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': String(PUBLIC_PREVIEW_CACHE_SECONDS),
        'x-upsert': 'false',
      },
      body: Buffer.from(bytes),
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, 'preview_storage_failed', 'Private flower preview storage is unavailable');
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    const duplicate = response.status === 409
      || (response.status === 400 && /already exists|duplicate|resource exists/i.test(detail));
    if (!duplicate) {
      throw new ApiError(502, 'preview_storage_failed', detail || `Preview storage returned ${response.status}`);
    }
    let existing: Uint8Array;
    try {
      existing = await verifiedStoredBytes(PRIVATE_PREVIEW_BUCKET, storagePath, contentHash);
    } catch {
      throw new ApiError(409, 'preview_private_conflict', 'Existing private flower preview could not be verified');
    }
    if (existing.byteLength !== bytes.byteLength || !Buffer.from(existing).equals(Buffer.from(bytes))) {
      throw new ApiError(409, 'preview_private_conflict', 'Existing private flower preview contains different bytes');
    }
  }
  return {
    contentHash,
    revision,
    width,
    height,
    byteSize: bytes.byteLength,
    mimeType: 'image/webp',
    contextId,
    visibility: 'private',
    storagePath,
    bucket: PRIVATE_PREVIEW_BUCKET,
    updatedAt: Date.now(),
  } satisfies PreviewRecord;
}

export async function signedPreviewUrl(preview: PreviewRecord | null | undefined) {
  if (preview?.visibility === 'public' && preview.storagePath && preview.bucket) {
    return publicPreviewUrl(preview);
  }
  if (preview?.ipfsCid) {
    const { ipfsGatewayUrl } = await import('./ipfs.js');
    return ipfsGatewayUrl(preview.ipfsCid);
  }
  if (!preview?.storagePath || !preview.bucket) return null;
  const response = await storageRequest(`/object/sign/${preview.bucket}/${objectPath(preview.storagePath)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 3600 }),
  });
  const result: any = await response.json();
  const signed = result.signedURL || result.signedUrl;
  if (!signed) return null;
  const { url } = storageConfig();
  return `${url}/storage/v1${signed.startsWith('/') ? signed : `/${signed}`}`;
}

export async function removePrivatePreview(
  preview: PreviewRecord | null | undefined,
  keepStoragePath?: string,
) {
  if (preview?.visibility !== 'private'
    || preview.bucket !== PRIVATE_PREVIEW_BUCKET
    || !preview.storagePath
    || preview.storagePath === keepStoragePath) return false;
  try {
    const response = await storageFetch(
      `/object/${PRIVATE_PREVIEW_BUCKET}`,
      {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [preview.storagePath] }),
      },
    );
    return response.ok;
  } catch {
    return false;
  }
}

export function publicPreviewUrl(preview: PreviewRecord | null | undefined) {
  if (preview?.visibility === 'public' && preview.storagePath && preview.bucket) {
    return publicStorageUrl(preview.bucket, preview.storagePath);
  }
  if (preview?.ipfsCid) {
    const raw = String(process.env.IPFS_GATEWAY_URL || '').trim();
    if (!raw) throw new ApiError(503, 'ipfs_gateway_unconfigured', 'IPFS_GATEWAY_URL is not configured');
    const url = new URL(raw);
    const basePath = url.pathname.replace(/\/+$/, '');
    url.pathname = `${basePath.endsWith('/ipfs') ? basePath : `${basePath}/ipfs`}/${preview.ipfsCid}`;
    return url.toString();
  }
  return null;
}

export async function withPreviewUrl<T extends { preview?: PreviewRecord | null }>(value: T): Promise<T & { thumbnailUrl: string | null }> {
  let thumbnailUrl: string | null = null;
  try { thumbnailUrl = await signedPreviewUrl(value.preview); } catch { thumbnailUrl = null; }
  return { ...value, thumbnailUrl };
}

export async function withPreviewUrls<T extends { preview?: PreviewRecord | null }>(values: T[]): Promise<Array<T & { thumbnailUrl: string | null }>> {
  const privatePaths = Array.from(new Set(values
    .map((value) => value.preview)
    .filter((preview): preview is PreviewRecord => Boolean(preview?.storagePath && preview.visibility === 'private'))
    .map((preview) => preview.storagePath)));
  const signedByPath = new Map<string, string>();
  if (privatePaths.length) {
    try {
      const response = await storageRequest(`/object/sign/${PRIVATE_PREVIEW_BUCKET}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: 3600, paths: privatePaths }),
      });
      const rows: any[] = await response.json();
      const { url } = storageConfig();
      for (const row of rows) {
        const signed = row.signedURL || row.signedUrl;
        if (row.path && signed) signedByPath.set(row.path, `${url}/storage/v1${signed.startsWith('/') ? signed : `/${signed}`}`);
      }
    } catch {}
  }
  return values.map((value) => {
    let thumbnailUrl: string | null = null;
    try {
      thumbnailUrl = value.preview?.visibility === 'public' || value.preview?.visibility === 'ipfs'
        ? publicPreviewUrl(value.preview)
        : signedByPath.get(value.preview?.storagePath || '') || null;
    } catch {}
    return { ...value, thumbnailUrl };
  });
}

async function storedPreviewBytes(preview: PreviewRecord) {
  if (!preview.storagePath || !preview.bucket) {
    throw new ApiError(409, 'preview_content_unavailable', 'Stored flower preview bytes are unavailable');
  }
  const bytes = await verifiedStoredBytes(preview.bucket, preview.storagePath, preview.contentHash);
  if (bytes.byteLength !== preview.byteSize) {
    throw new ApiError(409, 'preview_content_changed', 'Stored flower preview no longer matches its recorded content hash');
  }
  return bytes;
}

async function publishPreviewBytes(contentHash: string, bytes: Uint8Array) {
  const digestHex = canonicalPreviewHash(contentHash);
  const storagePath = flowerPreviewStoragePath(digestHex);
  let response: Response;
  try {
    response = await storageFetch(`/object/${PUBLIC_PREVIEW_BUCKET}/${objectPath(storagePath)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': String(PUBLIC_PREVIEW_CACHE_SECONDS),
        'x-upsert': 'false',
      },
      body: Buffer.from(bytes),
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, 'preview_storage_failed', 'Published flower preview storage is unavailable');
  }
  if (response.ok) return storagePath;

  const detail = await response.text().catch(() => '');
  const duplicate = response.status === 409
    || (response.status === 400 && /already exists|duplicate|resource exists/i.test(detail));
  if (!duplicate) {
    throw new ApiError(502, 'preview_storage_failed', detail || `Preview storage returned ${response.status}`);
  }

  let existing: VerifiedPublicPreviewBytes;
  try {
    existing = await fetchVerifiedPublicPreviewBytes(digestHex);
  } catch {
    throw new ApiError(409, 'preview_public_conflict', 'Existing published flower preview could not be verified');
  }
  if (existing.byteSize !== bytes.byteLength || !Buffer.from(existing.bytes).equals(Buffer.from(bytes))) {
    throw new ApiError(409, 'preview_public_conflict', 'Existing published flower preview contains different bytes');
  }
  return storagePath;
}

export async function publishWorkspacePreview(userId: string, nodeId: string, contextId: string) {
  const objectRef = lineageObjectRef(db, userId, nodeId);
  const objectDoc = await objectRef.get();
  const lineageObject: any = objectDoc.data() || {};
  const chainLink = compositionChainLink(lineageObject, contextId);
  const preview = compositionPreview(lineageObject, contextId) as PreviewRecord | undefined;
  if (!objectDoc.exists || !ownsLineageObject(lineageObject, userId, nodeId)
    || String(lineageObject.selectedContextId || '') !== contextId
    || chainLink || !preview || preview.contextId !== contextId) {
    throw new ApiError(409, 'preview_composition_unavailable', 'This exact unminted flower composition has no mutable preview');
  }
  const digestHex = canonicalPreviewHash(preview.contentHash);
  const publicPath = flowerPreviewStoragePath(digestHex);
  if (preview.visibility !== 'public' && preview.ipfsCid) {
    const { rawCidV1DigestHex } = await import('./ipfs.js');
    if (rawCidV1DigestHex(preview.ipfsCid) !== digestHex) {
      throw new ApiError(409, 'preview_ipfs_mismatch', 'Pinned flower preview does not match its recorded content hash');
    }
    return preview;
  }
  if (preview.visibility === 'public') {
    if (preview.bucket !== PUBLIC_PREVIEW_BUCKET || preview.storagePath !== publicPath) {
      throw new ApiError(409, 'preview_public_conflict', 'Published flower preview has a non-canonical storage identity');
    }
    const verified = await fetchVerifiedPublicPreview(digestHex);
    if (verified.byteSize !== preview.byteSize) {
      throw new ApiError(409, 'preview_public_conflict', 'Published flower preview no longer matches its recorded byte size');
    }
    return preview;
  }
  if (!preview.storagePath || !preview.bucket) {
    throw new ApiError(409, 'preview_content_unavailable', 'Stored flower preview bytes are unavailable');
  }
  if (lineageObject.mintPending) {
    throw new ApiError(409, 'mint_already_pending', 'The pending mint preview cannot be replaced or published');
  }
  const bytes = await storedPreviewBytes(preview);
  const storagePath = await publishPreviewBytes(digestHex, bytes);
  const updatedAt = Date.now();
  const published: PreviewRecord = {
    ...preview,
    contentHash: digestHex,
    visibility: 'public',
    bucket: PUBLIC_PREVIEW_BUCKET,
    storagePath,
    updatedAt,
  };
  const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
  await db.runTransaction(async (tx) => {
    const [freshObject, garden] = await Promise.all([
      tx.get(objectRef),
      tx.get(gardenRef),
    ]);
    const fresh: any = freshObject.data() || {};
    const freshLink = compositionChainLink(fresh, contextId);
    const freshPreview = compositionPreview(fresh, contextId) as PreviewRecord | null;
    if (!freshObject.exists || !ownsLineageObject(fresh, userId, nodeId) || freshLink
      || String(fresh.selectedContextId || '') !== contextId || fresh.mintPending
      || String(freshPreview?.contentHash || '').toLowerCase() !== digestHex
      || freshPreview?.revision !== preview.revision) {
      throw new ApiError(409, 'workspace_changed', 'The preview composition changed before publication completed');
    }
    tx.set(objectRef, createLineageObject({
      ...fresh,
      previewsByContext: { ...(fresh.previewsByContext || {}), [contextId]: published },
      updatedAt,
    }));
    if (garden.exists && String(garden.data()?.contextId || '') === contextId) {
      tx.update(gardenRef, { preview: published, updatedAt });
    }
  });
  await removePrivatePreview(preview).catch(() => {});
  return published;
}
