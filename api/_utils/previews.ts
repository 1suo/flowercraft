import crypto from 'node:crypto';
import { db } from './database.js';
import { ApiError } from './http.js';

export const PRIVATE_PREVIEW_BUCKET = 'flower-previews';
export const PUBLIC_PREVIEW_BUCKET = 'minted-flower-previews';
export const MAX_PREVIEW_BYTES = 32 * 1024;
export const PREVIEW_SIZE = 128;

export type PreviewRecord = {
  contentHash: string;
  revision: string;
  width: number;
  height: number;
  byteSize: number;
  mimeType: 'image/webp';
  visibility: 'private' | 'public';
  storagePath: string;
  bucket: string;
  updatedAt: number;
};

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

export async function storePrivatePreview(userId: string, nodeId: string, bytes: Uint8Array, revision: string) {
  const { width, height } = inspectWebp(bytes);
  const contentHash = crypto.createHash('sha256').update(bytes).digest('hex');
  const storagePath = `${userId}/${nodeId}.webp`;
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
    visibility: 'private',
    storagePath,
    bucket: PRIVATE_PREVIEW_BUCKET,
    updatedAt: Date.now(),
  } satisfies PreviewRecord;
}

export async function signedPreviewUrl(preview: PreviewRecord | null | undefined) {
  if (!preview?.storagePath) return null;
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
  if (!preview?.storagePath) return null;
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
      thumbnailUrl = value.preview?.visibility === 'public'
        ? publicPreviewUrl(value.preview)
        : signedByPath.get(value.preview?.storagePath || '') || null;
    } catch {}
    return { ...value, thumbnailUrl };
  });
}

export async function publishNodePreview(nodeId: string, tonDnaId: number) {
  const nodeRef = db.collection('lineageNodes').doc(nodeId);
  const nodeDoc = await nodeRef.get();
  const node: any = nodeDoc.data() || {};
  const preview = node.preview as PreviewRecord | undefined;
  if (!nodeDoc.exists || !preview?.storagePath) return null;
  if (preview.visibility === 'public') return preview;
  const network = process.env.TON_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';
  const contract = String(process.env.DNA_CONTRACT_ADDRESS || 'unconfigured').replace(/[^a-zA-Z0-9_-]/g, '_');
  const destination = `${network}/${contract}/${tonDnaId}/${preview.contentHash}.webp`;
  await storageRequest('/object/copy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      bucketId: preview.bucket,
      sourceKey: preview.storagePath,
      destinationBucket: PUBLIC_PREVIEW_BUCKET,
      destinationKey: destination,
      copyMetadata: true,
    }),
  });
  const published: PreviewRecord = {
    ...preview,
    visibility: 'public',
    bucket: PUBLIC_PREVIEW_BUCKET,
    storagePath: destination,
    updatedAt: Date.now(),
  };
  await nodeRef.update({ preview: published, updatedAt: Date.now() });
  const gardenOwners = new Set([node.creatorId, node.ownerUserId, node.mintedByUserId].filter(Boolean).map(String));
  await Promise.all(Array.from(gardenOwners).map(async (userId) => {
    const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
    const garden = await gardenRef.get();
    if (garden.exists) await gardenRef.update({ preview: published, protection: 'minted', tonDnaId, updatedAt: Date.now() });
  }));
  return published;
}
