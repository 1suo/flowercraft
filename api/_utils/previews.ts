import crypto from 'node:crypto';
import { db } from './database.js';
import { ApiError } from './http.js';
import {
  compositionChainLink,
  compositionPreview,
  createLineageObject,
  ownsLineageObject,
} from '../../src/contracts/lineage.js';
import { lineageObjectRef } from './lineageWorkspace.js';

export const PRIVATE_PREVIEW_BUCKET = 'flower-previews';
export const PUBLIC_PREVIEW_BUCKET = 'minted-flower-previews';
export const MAX_PREVIEW_BYTES = 32 * 1024;
export const PREVIEW_SIZE = 128;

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

function storageConfig() {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new ApiError(503, 'preview_storage_unconfigured', 'Flower preview storage is not configured');
  return { url, key };
}

const objectPath = (path: string) => path.split('/').map(encodeURIComponent).join('/');
const storageHeaders = (key: string, extra: Record<string, string> = {}) => ({
  Authorization: `Bearer ${key}`,
  apikey: key,
  ...extra,
});

async function storageRequest(path: string, init: RequestInit = {}) {
  const { url, key } = storageConfig();
  const response = await fetch(`${url}/storage/v1${path}`, {
    ...init,
    headers: storageHeaders(key, init.headers as Record<string, string> || {}),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new ApiError(502, 'preview_storage_failed', detail || `Preview storage returned ${response.status}`);
  }
  return response;
}

export function inspectWebp(bytes: Uint8Array) {
  if (bytes.byteLength > MAX_PREVIEW_BYTES) throw new ApiError(413, 'preview_too_large', `Flower preview exceeds ${MAX_PREVIEW_BYTES} bytes`);
  if (bytes.byteLength < 30
    || Buffer.from(bytes.subarray(0, 4)).toString('ascii') !== 'RIFF'
    || Buffer.from(bytes.subarray(8, 12)).toString('ascii') !== 'WEBP') {
    throw new ApiError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
  }
  const chunk = Buffer.from(bytes.subarray(12, 16)).toString('ascii');
  let width = 0;
  let height = 0;
  if (chunk === 'VP8X') {
    width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16);
    height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16);
  } else if (chunk === 'VP8 ') {
    width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
    height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
  } else if (chunk === 'VP8L' && bytes[20] === 0x2f) {
    width = 1 + bytes[21] + ((bytes[22] & 0x3f) << 8);
    height = 1 + (bytes[22] >> 6) + (bytes[23] << 2) + ((bytes[24] & 0x0f) << 10);
  }
  if (width !== PREVIEW_SIZE || height !== PREVIEW_SIZE) {
    throw new ApiError(400, 'invalid_preview_size', `Flower preview must be ${PREVIEW_SIZE}×${PREVIEW_SIZE}`);
  }
  return { width, height };
}

export async function storePrivatePreview(userId: string, nodeId: string, contextId: string, bytes: Uint8Array, revision: string) {
  const { width, height } = inspectWebp(bytes);
  const contentHash = crypto.createHash('sha256').update(bytes).digest('hex');
  const storagePath = `${userId}/${nodeId}/${contextId}.webp`;
  await storageRequest(`/object/${PRIVATE_PREVIEW_BUCKET}/${objectPath(storagePath)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': '3600', 'x-upsert': 'true' },
    body: Buffer.from(bytes),
  });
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
  if (preview?.ipfsCid) {
    const { ipfsGatewayUrl } = await import('./ipfs.js');
    return ipfsGatewayUrl(preview.ipfsCid);
  }
  if (!preview?.storagePath || !preview.bucket) return null;
  if (preview.visibility === 'public') return publicPreviewUrl(preview);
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

export function publicPreviewUrl(preview: PreviewRecord | null | undefined) {
  if (preview?.ipfsCid) {
    const raw = String(process.env.IPFS_GATEWAY_URL || '').trim();
    if (!raw) throw new ApiError(503, 'ipfs_gateway_unconfigured', 'IPFS_GATEWAY_URL is not configured');
    const url = new URL(raw);
    const basePath = url.pathname.replace(/\/+$/, '');
    url.pathname = `${basePath.endsWith('/ipfs') ? basePath : `${basePath}/ipfs`}/${preview.ipfsCid}`;
    return url.toString();
  }
  if (!preview?.storagePath || !preview.bucket) return null;
  const { url } = storageConfig();
  return `${url}/storage/v1/object/public/${preview.bucket}/${objectPath(preview.storagePath)}`;
}

export async function withPreviewUrl<T extends { preview?: PreviewRecord | null }>(value: T): Promise<T & { thumbnailUrl: string | null }> {
  let thumbnailUrl = null;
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
    let thumbnailUrl = null;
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
  const response = await storageRequest(`/object/${preview.bucket}/${objectPath(preview.storagePath)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  inspectWebp(bytes);
  const contentHash = crypto.createHash('sha256').update(bytes).digest('hex');
  if (bytes.byteLength !== preview.byteSize || contentHash !== preview.contentHash) {
    throw new ApiError(409, 'preview_content_changed', 'Stored flower preview no longer matches its recorded content hash');
  }
  return bytes;
}

export async function pinWorkspacePreview(userId: string, nodeId: string, contextId: string) {
  const objectRef = lineageObjectRef(db, userId, nodeId);
  const objectDoc = await objectRef.get();
  const lineageObject: any = objectDoc.data() || {};
  const chainLink = compositionChainLink(lineageObject, contextId);
  const preview = compositionPreview(lineageObject, contextId) as PreviewRecord | undefined;
  if (!objectDoc.exists || !ownsLineageObject(lineageObject, userId, nodeId)
    || String(lineageObject.selectedContextId || '') !== contextId
    || chainLink || !preview?.storagePath || preview.contextId !== contextId) {
    throw new ApiError(409, 'preview_composition_unavailable', 'This exact unminted flower composition has no mutable preview');
  }
  if (preview.ipfsCid) {
    const { rawCidV1DigestHex } = await import('./ipfs.js');
    if (rawCidV1DigestHex(preview.ipfsCid) !== preview.contentHash) {
      throw new ApiError(409, 'preview_ipfs_mismatch', 'Pinned flower preview does not match its recorded content hash');
    }
    return preview;
  }
  if (lineageObject.mintPending) {
    throw new ApiError(409, 'mint_already_pending', 'The pending mint preview cannot be replaced or repinned');
  }
  const bytes = await storedPreviewBytes(preview);
  const { pinWebpToIpfs } = await import('./ipfs.js');
  const pinned = await pinWebpToIpfs(bytes);
  if (pinned.digestHex !== preview.contentHash) {
    throw new ApiError(409, 'preview_ipfs_mismatch', 'IPFS returned a different flower preview digest');
  }
  const updatedAt = Date.now();
  const published: PreviewRecord = {
    ...preview,
    visibility: 'ipfs',
    ipfsCid: pinned.cid,
    ipfsUri: pinned.ipfsUri,
    ipfsPinnedAt: updatedAt,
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
      || fresh.mintPending || freshPreview?.contentHash !== preview.contentHash) {
      throw new ApiError(409, 'workspace_changed', 'The preview composition changed before IPFS pinning completed');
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
  return published;
}
