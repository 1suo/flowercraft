import crypto from 'node:crypto';
import { ApiError } from './http.js';
import {
  FLOWER_PREVIEW_MAX_BYTES,
  FLOWER_PREVIEW_SIZE,
  LEGACY_FLOWER_PREVIEW_SIZE,
} from '../../src/contracts/preview.js';

const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const RAW_SHA256_CID_PREFIX = Uint8Array.of(0x01, 0x55, 0x12, 0x20);
const SHA256_BYTES = 32;
const THUMBNAIL_SIZES = new Set([LEGACY_FLOWER_PREVIEW_SIZE, FLOWER_PREVIEW_SIZE]);
export const MAX_IPFS_WEBP_BYTES = FLOWER_PREVIEW_MAX_BYTES;

export type PinnedIpfsPreview = {
  cid: string;
  digestHex: string;
  ipfsUri: string;
  gatewayUrl: string;
  byteSize: number;
};

export type VerifiedIpfsPreview = PinnedIpfsPreview & {
  width: number;
  height: number;
  mimeType: 'image/webp';
};

export class InvalidIpfsThumbnailError extends ApiError {
  constructor(status: number, code: string, message: string) {
    super(status, code, message);
    this.name = 'InvalidIpfsThumbnailError';
  }
}

function requireBytes(value: unknown, code: string, message: string) {
  if (!(value instanceof Uint8Array)) throw new ApiError(400, code, message);
  return value;
}

export function validateThumbnailWebp(bytes: Uint8Array) {
  if (bytes.byteLength > MAX_IPFS_WEBP_BYTES) {
    throw new InvalidIpfsThumbnailError(413, 'preview_too_large', `Flower preview exceeds ${MAX_IPFS_WEBP_BYTES} bytes`);
  }
  if (bytes.byteLength < 26
    || Buffer.from(bytes.subarray(0, 4)).toString('ascii') !== 'RIFF'
    || Buffer.from(bytes.subarray(8, 12)).toString('ascii') !== 'WEBP'
    || Buffer.from(bytes).readUInt32LE(4) + 8 !== bytes.byteLength) {
    throw new InvalidIpfsThumbnailError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
  }
  let offset = 12;
  let canvasWidth = 0;
  let canvasHeight = 0;
  let width = 0;
  let height = 0;
  let imageChunks = 0;
  while (offset < bytes.byteLength) {
    if (offset + 8 > bytes.byteLength) {
      throw new InvalidIpfsThumbnailError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
    }
    const chunk = Buffer.from(bytes.subarray(offset, offset + 4)).toString('ascii');
    const chunkSize = Buffer.from(bytes).readUInt32LE(offset + 4);
    const dataOffset = offset + 8;
    const nextOffset = dataOffset + chunkSize + (chunkSize & 1);
    if (nextOffset > bytes.byteLength) {
      throw new InvalidIpfsThumbnailError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
    }
    if (chunk === 'VP8X') {
      const flags = bytes[dataOffset];
      if (chunkSize !== 10 || (flags & 0xc3) !== 0
        || bytes[dataOffset + 1] !== 0 || bytes[dataOffset + 2] !== 0 || bytes[dataOffset + 3] !== 0) {
        throw new InvalidIpfsThumbnailError(400, 'invalid_preview', 'Flower preview must be a valid static WebP image');
      }
      canvasWidth = 1 + bytes[dataOffset + 4] + (bytes[dataOffset + 5] << 8) + (bytes[dataOffset + 6] << 16);
      canvasHeight = 1 + bytes[dataOffset + 7] + (bytes[dataOffset + 8] << 8) + (bytes[dataOffset + 9] << 16);
    } else if (chunk === 'VP8 ') {
      if (chunkSize < 10 || (bytes[dataOffset] & 1) !== 0
        || bytes[dataOffset + 3] !== 0x9d || bytes[dataOffset + 4] !== 0x01 || bytes[dataOffset + 5] !== 0x2a) {
        throw new InvalidIpfsThumbnailError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
      }
      width = (bytes[dataOffset + 6] | (bytes[dataOffset + 7] << 8)) & 0x3fff;
      height = (bytes[dataOffset + 8] | (bytes[dataOffset + 9] << 8)) & 0x3fff;
      imageChunks += 1;
    } else if (chunk === 'VP8L') {
      if (chunkSize < 5 || bytes[dataOffset] !== 0x2f || (bytes[dataOffset + 4] & 0xe0) !== 0) {
        throw new InvalidIpfsThumbnailError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
      }
      width = 1 + bytes[dataOffset + 1] + ((bytes[dataOffset + 2] & 0x3f) << 8);
      height = 1 + (bytes[dataOffset + 2] >> 6) + (bytes[dataOffset + 3] << 2) + ((bytes[dataOffset + 4] & 0x0f) << 10);
      imageChunks += 1;
    } else if (chunk === 'ANIM' || chunk === 'ANMF') {
      throw new InvalidIpfsThumbnailError(400, 'invalid_preview', 'Flower preview must be a valid static WebP image');
    }
    offset = nextOffset;
  }
  if (imageChunks !== 1 || (canvasWidth && (canvasWidth !== width || canvasHeight !== height))) {
    throw new InvalidIpfsThumbnailError(400, 'invalid_preview', 'Flower preview must be a valid WebP image');
  }
  if (width !== height || !THUMBNAIL_SIZES.has(width)) {
    throw new InvalidIpfsThumbnailError(
      400,
      'invalid_preview_size',
      `Flower preview must be ${LEGACY_FLOWER_PREVIEW_SIZE}×${LEGACY_FLOWER_PREVIEW_SIZE} or ${FLOWER_PREVIEW_SIZE}×${FLOWER_PREVIEW_SIZE}`,
    );
  }
  return { width, height };
}

async function boundedGatewayBytes(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_IPFS_WEBP_BYTES) {
      throw new InvalidIpfsThumbnailError(413, 'preview_too_large', `Flower preview exceeds ${MAX_IPFS_WEBP_BYTES} bytes`);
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
      if (byteLength > MAX_IPFS_WEBP_BYTES) {
        await reader.cancel().catch(() => {});
        throw new InvalidIpfsThumbnailError(
          413,
          'preview_too_large',
          `Flower preview exceeds ${MAX_IPFS_WEBP_BYTES} bytes`,
        );
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof InvalidIpfsThumbnailError) throw error;
    throw new ApiError(502, 'ipfs_gateway_unavailable', 'IPFS gateway response could not be read');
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

function base32Encode(bytes: Uint8Array) {
  let output = '';
  let value = 0;
  let bits = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
      value &= (1 << bits) - 1;
    }
  }
  if (bits) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(value: string) {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const character of value) {
    const digit = BASE32_ALPHABET.indexOf(character);
    if (digit < 0) throw new ApiError(400, 'invalid_ipfs_cid', 'IPFS CID must be canonical lowercase base32');
    buffer = (buffer << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
      buffer &= (1 << bits) - 1;
    }
  }
  if (bits && buffer !== 0) throw new ApiError(400, 'invalid_ipfs_cid', 'IPFS CID has non-zero base32 padding bits');
  return Uint8Array.from(bytes);
}

function digestBytes(digest: Uint8Array | string) {
  if (typeof digest === 'string') {
    if (!/^[0-9a-fA-F]{64}$/.test(digest)) {
      throw new ApiError(400, 'invalid_ipfs_digest', 'IPFS SHA-256 digest must contain exactly 64 hexadecimal characters');
    }
    return Uint8Array.from(Buffer.from(digest, 'hex'));
  }
  const bytes = requireBytes(digest, 'invalid_ipfs_digest', 'IPFS SHA-256 digest must be 32 bytes');
  if (bytes.byteLength !== SHA256_BYTES) {
    throw new ApiError(400, 'invalid_ipfs_digest', 'IPFS SHA-256 digest must be 32 bytes');
  }
  return Uint8Array.from(bytes);
}

function configuredUrl(name: 'IPFS_API_URL' | 'IPFS_GATEWAY_URL') {
  const raw = String(process.env[name] || '').trim();
  const prefix = name === 'IPFS_API_URL' ? 'ipfs_api' : 'ipfs_gateway';
  if (!raw) throw new ApiError(503, `${prefix}_unconfigured`, `${name} is not configured`);
  let url: URL;
  try { url = new URL(raw); }
  catch { throw new ApiError(503, `${prefix}_invalid`, `${name} must be a valid HTTP URL`); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new ApiError(503, `${prefix}_invalid`, `${name} must be a valid HTTP URL without credentials, query, or fragment`);
  }
  return url;
}

function ipfsAddUrl() {
  const url = configuredUrl('IPFS_API_URL');
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/api/v0/add`;
  url.searchParams.set('cid-version', '1');
  url.searchParams.set('raw-leaves', 'true');
  url.searchParams.set('pin', 'true');
  url.searchParams.set('quiet', 'true');
  return url.toString();
}

export function sha256Digest(bytes: Uint8Array) {
  const exactBytes = requireBytes(bytes, 'invalid_ipfs_bytes', 'IPFS content must be bytes');
  return Uint8Array.from(crypto.createHash('sha256').update(exactBytes).digest());
}

export function rawCidV1FromDigest(digest: Uint8Array | string) {
  const bytes = digestBytes(digest);
  const cidBytes = new Uint8Array(RAW_SHA256_CID_PREFIX.byteLength + bytes.byteLength);
  cidBytes.set(RAW_SHA256_CID_PREFIX);
  cidBytes.set(bytes, RAW_SHA256_CID_PREFIX.byteLength);
  return `b${base32Encode(cidBytes)}`;
}

export function rawCidV1FromBytes(bytes: Uint8Array) {
  return rawCidV1FromDigest(sha256Digest(bytes));
}

export function rawCidV1DigestHex(cid: string) {
  if (typeof cid !== 'string' || !/^b[a-z2-7]{58}$/.test(cid)) {
    throw new ApiError(400, 'invalid_ipfs_cid', 'IPFS CID must be a canonical CIDv1 raw SHA2-256 identity');
  }
  const decoded = base32Decode(cid.slice(1));
  if (decoded.byteLength !== RAW_SHA256_CID_PREFIX.byteLength + SHA256_BYTES
    || RAW_SHA256_CID_PREFIX.some((byte, index) => decoded[index] !== byte)
    || `b${base32Encode(decoded)}` !== cid) {
    throw new ApiError(400, 'invalid_ipfs_cid', 'IPFS CID must use CIDv1, the raw codec, and SHA2-256');
  }
  return Buffer.from(decoded.subarray(RAW_SHA256_CID_PREFIX.byteLength)).toString('hex');
}

export function ipfsGatewayUrl(cid: string) {
  rawCidV1DigestHex(cid);
  const url = configuredUrl('IPFS_GATEWAY_URL');
  const basePath = url.pathname.replace(/\/+$/, '');
  url.pathname = `${basePath.endsWith('/ipfs') ? basePath : `${basePath}/ipfs`}/${cid}`;
  return url.toString();
}

export async function fetchVerifiedIpfsPreview(digest: Uint8Array | string): Promise<VerifiedIpfsPreview> {
  const expectedDigestHex = Buffer.from(digestBytes(digest)).toString('hex');
  const cid = rawCidV1FromDigest(expectedDigestHex);
  const gatewayUrl = ipfsGatewayUrl(cid);
  let response: Response;
  try {
    response = await fetch(gatewayUrl, {
      headers: { Accept: 'image/webp' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ApiError(502, 'ipfs_gateway_unavailable', 'IPFS gateway is unavailable');
  }
  if (!response.ok) {
    throw new ApiError(502, 'ipfs_gateway_fetch_failed', `IPFS gateway returned ${response.status}`);
  }
  const bytes = await boundedGatewayBytes(response);
  const actualDigestHex = Buffer.from(sha256Digest(bytes)).toString('hex');
  if (actualDigestHex !== expectedDigestHex) {
    throw new ApiError(502, 'ipfs_gateway_digest_mismatch', 'IPFS gateway returned bytes that do not match the chain digest');
  }
  const dimensions = validateThumbnailWebp(bytes);
  return {
    cid,
    digestHex: expectedDigestHex,
    ipfsUri: `ipfs://${cid}`,
    gatewayUrl,
    byteSize: bytes.byteLength,
    ...dimensions,
    mimeType: 'image/webp',
  };
}

export async function pinWebpToIpfs(bytes: Uint8Array): Promise<PinnedIpfsPreview> {
  const exactBytes = Uint8Array.from(requireBytes(bytes, 'invalid_preview', 'Flower preview must be WebP bytes'));
  validateThumbnailWebp(exactBytes);
  const cid = rawCidV1FromBytes(exactBytes);
  const digestHex = rawCidV1DigestHex(cid);
  const endpoint = ipfsAddUrl();
  const gatewayUrl = ipfsGatewayUrl(cid);
  const form = new FormData();
  form.append('file', new Blob([exactBytes], { type: 'image/webp' }), 'thumbnail.webp');
  const token = String(process.env.IPFS_API_TOKEN || '').trim();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(endpoint, { method: 'POST', headers, body: form });
  } catch {
    throw new ApiError(502, 'ipfs_unavailable', 'IPFS pinning service is unavailable');
  }
  const responseBody = await response.text().catch(() => '');
  if (!response.ok) {
    const detail = responseBody.trim().slice(0, 500);
    throw new ApiError(502, 'ipfs_pin_failed', detail || `IPFS pinning service returned ${response.status}`);
  }

  let providerCid = '';
  try {
    const lines = responseBody.trim().split(/\r?\n/).filter(Boolean);
    const payload = JSON.parse(lines.at(-1) || '');
    providerCid = typeof payload?.Hash === 'string' ? payload.Hash : '';
    rawCidV1DigestHex(providerCid);
  } catch {
    throw new ApiError(502, 'ipfs_invalid_response', 'IPFS pinning service returned an invalid CID');
  }
  if (providerCid !== cid) {
    throw new ApiError(502, 'ipfs_cid_mismatch', 'IPFS pinning service returned a CID for different bytes');
  }

  return {
    cid,
    digestHex,
    ipfsUri: `ipfs://${cid}`,
    gatewayUrl,
    byteSize: exactBytes.byteLength,
  };
}
