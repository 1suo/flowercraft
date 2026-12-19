import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchVerifiedIpfsPreview,
  ipfsGatewayUrl,
  MAX_IPFS_WEBP_BYTES,
  pinWebpToIpfs,
  rawCidV1DigestHex,
  rawCidV1FromBytes,
  rawCidV1FromDigest,
  sha256Digest,
  validateThumbnailWebp,
} from '../../api/_utils/ipfs';
import { rawCidV1FromSha256Hex } from '../../src/contracts/ipfs.js';
import { FLOWER_PREVIEW_SIZE, LEGACY_FLOWER_PREVIEW_SIZE } from '../../src/contracts/preview.js';

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const EMPTY_RAW_CID = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';
const PREVIEW_SIZE = LEGACY_FLOWER_PREVIEW_SIZE;
const ENV_NAMES = ['IPFS_API_URL', 'IPFS_API_TOKEN', 'IPFS_GATEWAY_URL'] as const;
const originalEnv = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]));

function vp8x(size = PREVIEW_SIZE) {
  const bytes = new Uint8Array(30);
  bytes.set(new TextEncoder().encode('RIFF'), 0);
  new DataView(bytes.buffer).setUint32(4, bytes.byteLength - 8, true);
  bytes.set(new TextEncoder().encode('WEBP'), 8);
  bytes.set(new TextEncoder().encode('VP8 '), 12);
  new DataView(bytes.buffer).setUint32(16, 10, true);
  bytes.set(Uint8Array.of(0x9d, 0x01, 0x2a), 23);
  bytes[26] = size & 0xff;
  bytes[27] = size >> 8;
  bytes[28] = size & 0xff;
  bytes[29] = size >> 8;
  return bytes;
}

afterEach(() => {
  for (const name of ENV_NAMES) {
    const original = originalEnv[name];
    if (original === undefined) delete process.env[name];
    else process.env[name] = original;
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('IPFS thumbnail identity', () => {
  it('matches the fixed CIDv1 raw SHA2-256 vector for empty bytes', () => {
    expect(Buffer.from(sha256Digest(new Uint8Array())).toString('hex')).toBe(EMPTY_SHA256);
    expect(rawCidV1FromDigest(EMPTY_SHA256)).toBe(EMPTY_RAW_CID);
    expect(rawCidV1FromSha256Hex(EMPTY_SHA256)).toBe(EMPTY_RAW_CID);
    expect(rawCidV1FromBytes(new Uint8Array())).toBe(EMPTY_RAW_CID);
    expect(rawCidV1DigestHex(EMPTY_RAW_CID)).toBe(EMPTY_SHA256);
  });

  it('strictly rejects malformed digests and non-canonical CIDs', () => {
    expect(() => rawCidV1FromDigest('00')).toThrow(/64 hexadecimal/);
    expect(() => rawCidV1FromDigest(new Uint8Array(31))).toThrow(/32 bytes/);
    expect(() => rawCidV1DigestHex(EMPTY_RAW_CID.toUpperCase())).toThrow(/canonical CIDv1/);
    expect(() => rawCidV1DigestHex('bafybeigdyrzt5sfp7udm7hu76uh7y26nf3e6g3vch7szgzwmc6cr6oyn4u'))
      .toThrow(/CIDv1/);
  });

  it('builds a public path URL without duplicating the ipfs segment', () => {
    process.env.IPFS_GATEWAY_URL = 'https://gateway.example/public/';
    expect(ipfsGatewayUrl(EMPTY_RAW_CID)).toBe(`https://gateway.example/public/ipfs/${EMPTY_RAW_CID}`);
    process.env.IPFS_GATEWAY_URL = 'https://gateway.example/ipfs/';
    expect(ipfsGatewayUrl(EMPTY_RAW_CID)).toBe(`https://gateway.example/ipfs/${EMPTY_RAW_CID}`);
  });

  it('reports missing and invalid gateway configuration explicitly', () => {
    delete process.env.IPFS_GATEWAY_URL;
    expect(() => ipfsGatewayUrl(EMPTY_RAW_CID)).toThrowError(expect.objectContaining({
      status: 503,
      code: 'ipfs_gateway_unconfigured',
    }));
    process.env.IPFS_GATEWAY_URL = 'file:///tmp/ipfs';
    expect(() => ipfsGatewayUrl(EMPTY_RAW_CID)).toThrowError(expect.objectContaining({
      status: 503,
      code: 'ipfs_gateway_invalid',
    }));
  });
});

describe('IPFS thumbnail pinning', () => {
  it('pins the exact bounded WebP through the Kubo add API', async () => {
    const bytes = vp8x();
    const cid = rawCidV1FromBytes(bytes);
    process.env.IPFS_API_URL = 'https://pin.example/custom/';
    process.env.IPFS_API_TOKEN = 'secret-token';
    process.env.IPFS_GATEWAY_URL = 'https://gateway.example';
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe('/custom/api/v0/add');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        'cid-version': '1',
        'raw-leaves': 'true',
        pin: 'true',
        quiet: 'true',
      });
      expect(init?.method).toBe('POST');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer secret-token');
      const file = (init?.body as FormData).get('file');
      expect(file).toBeInstanceOf(Blob);
      expect((file as Blob).type).toBe('image/webp');
      expect(new Uint8Array(await (file as Blob).arrayBuffer())).toEqual(bytes);
      return new Response(`${JSON.stringify({ Name: 'thumbnail.webp', Hash: cid, Size: String(bytes.byteLength) })}\n`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(pinWebpToIpfs(bytes)).resolves.toEqual({
      cid,
      digestHex: rawCidV1DigestHex(cid),
      ipfsUri: `ipfs://${cid}`,
      gatewayUrl: `https://gateway.example/ipfs/${cid}`,
      byteSize: bytes.byteLength,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('fails before contacting a provider when bytes or configuration are invalid', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    process.env.IPFS_GATEWAY_URL = 'https://gateway.example';

    await expect(pinWebpToIpfs(new Uint8Array(MAX_IPFS_WEBP_BYTES + 1))).rejects.toMatchObject({
      status: 413,
      code: 'preview_too_large',
    });
    await expect(pinWebpToIpfs(vp8x())).rejects.toMatchObject({
      status: 503,
      code: 'ipfs_api_unconfigured',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a valid provider CID when it belongs to different bytes', async () => {
    process.env.IPFS_API_URL = 'https://pin.example';
    process.env.IPFS_GATEWAY_URL = 'https://gateway.example';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ Hash: EMPTY_RAW_CID }))));

    await expect(pinWebpToIpfs(vp8x())).rejects.toMatchObject({
      status: 502,
      code: 'ipfs_cid_mismatch',
    });
  });

  it('reports provider HTTP and malformed-CID failures explicitly', async () => {
    process.env.IPFS_API_URL = 'https://pin.example';
    process.env.IPFS_GATEWAY_URL = 'https://gateway.example';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('provider denied request', { status: 401 })));
    await expect(pinWebpToIpfs(vp8x())).rejects.toMatchObject({
      status: 502,
      code: 'ipfs_pin_failed',
    });

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ Hash: 'not-a-cid' }))));
    await expect(pinWebpToIpfs(vp8x())).rejects.toMatchObject({
      status: 502,
      code: 'ipfs_invalid_response',
    });
  });
});

describe('IPFS thumbnail retrieval verification', () => {
  it('keeps legacy 128px IPFS thumbnails readable while accepting current 256px bytes', () => {
    expect(validateThumbnailWebp(vp8x(LEGACY_FLOWER_PREVIEW_SIZE))).toEqual({
      width: LEGACY_FLOWER_PREVIEW_SIZE,
      height: LEGACY_FLOWER_PREVIEW_SIZE,
    });
    expect(validateThumbnailWebp(vp8x(FLOWER_PREVIEW_SIZE))).toEqual({
      width: FLOWER_PREVIEW_SIZE,
      height: FLOWER_PREVIEW_SIZE,
    });
  });

  it('accepts gateway bytes only when their exact digest and WebP dimensions match', async () => {
    const bytes = vp8x();
    const digestHex = Buffer.from(sha256Digest(bytes)).toString('hex');
    const cid = rawCidV1FromDigest(digestHex);
    process.env.IPFS_GATEWAY_URL = 'https://gateway.example';
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe(`https://gateway.example/ipfs/${cid}`);
      expect(new Headers(init?.headers).get('accept')).toBe('image/webp');
      return new Response(bytes);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchVerifiedIpfsPreview(digestHex)).resolves.toEqual({
      cid,
      digestHex,
      ipfsUri: `ipfs://${cid}`,
      gatewayUrl: `https://gateway.example/ipfs/${cid}`,
      byteSize: bytes.byteLength,
      width: PREVIEW_SIZE,
      height: PREVIEW_SIZE,
      mimeType: 'image/webp',
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('distinguishes exact but app-invalid content from retryable gateway integrity failures', async () => {
    const invalidDimensions = vp8x();
    invalidDimensions[26] = 64;
    const invalidDigest = Buffer.from(sha256Digest(invalidDimensions)).toString('hex');
    process.env.IPFS_GATEWAY_URL = 'https://gateway.example';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(invalidDimensions)));

    await expect(fetchVerifiedIpfsPreview(invalidDigest)).rejects.toMatchObject({
      status: 400,
      code: 'invalid_preview_size',
      name: 'InvalidIpfsThumbnailError',
    });

    const malformedWebp = vp8x();
    malformedWebp[23] = 0;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(malformedWebp)));
    await expect(fetchVerifiedIpfsPreview(Buffer.from(sha256Digest(malformedWebp)).toString('hex'))).rejects.toMatchObject({
      status: 400,
      code: 'invalid_preview',
      name: 'InvalidIpfsThumbnailError',
    });

    vi.stubGlobal('fetch', vi.fn(async () => new Response(vp8x())));
    await expect(fetchVerifiedIpfsPreview('0'.repeat(64))).rejects.toMatchObject({
      status: 502,
      code: 'ipfs_gateway_digest_mismatch',
    });
  });
});
