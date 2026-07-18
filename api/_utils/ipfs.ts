import crypto from 'node:crypto';
import { ApiError } from './http.js';

const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const RAW_SHA256_CID_PREFIX = Uint8Array.of(0x01, 0x55, 0x12, 0x20);
const SHA256_BYTES = 32;
const THUMBNAIL_SIZE = 128;
export const MAX_IPFS_WEBP_BYTES = 32 * 1024;

export type PinnedIpfsPreview = {
  cid: string;
  digestHex: string;
  ipfsUri: string;
  gatewayUrl: string;
  byteSize: number;
};

function requireBytes(value: unknown, code: string, message: string) {
  if (!(value instanceof Uint8Array)) throw new ApiError(400, code, message);
  return value;
}

function validateThumbnailWebp(bytes: Uint8Array) {
  if (bytes.byteLength > MAX_IPFS_WEBP_BYTES) {
    throw new ApiError(413, 'preview_too_large', `Flower preview exceeds ${MAX_IPFS_WEBP_BYTES} bytes`);
  }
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
  if (width !== THUMBNAIL_SIZE || height !== THUMBNAIL_SIZE) {
    throw new ApiError(400, 'invalid_preview_size', `Flower preview must be ${THUMBNAIL_SIZE}×${THUMBNAIL_SIZE}`);
  }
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
