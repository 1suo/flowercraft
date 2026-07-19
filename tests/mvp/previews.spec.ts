import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchVerifiedPublicPreview,
  inspectWebp,
  MAX_PREVIEW_BYTES,
  PREVIEW_SIZE,
  PUBLIC_PREVIEW_BUCKET,
  PUBLIC_PREVIEW_CACHE_SECONDS,
  publicPreviewUrl,
  readPreviewRequestBytes,
  removePrivatePreview,
  signedPreviewUrl,
  storePrivatePreview,
} from '../../api/_utils/previews';
import previewSource from '../../api/_utils/previews.ts?raw';
import previewApiSource from '../../api/previews.ts?raw';
import previewStoreSource from '../../src/store/previewStore.js?raw';
import phytoLabSource from '../../src/components/lab/PhytoLab.vue?raw';

const ENV_NAMES = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'IPFS_GATEWAY_URL'] as const;
const originalEnv = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]));

function vp8(width = PREVIEW_SIZE, height = PREVIEW_SIZE) {
  const bytes = new Uint8Array(30);
  bytes.set(new TextEncoder().encode('RIFF'), 0);
  new DataView(bytes.buffer).setUint32(4, bytes.byteLength - 8, true);
  bytes.set(new TextEncoder().encode('WEBP'), 8);
  bytes.set(new TextEncoder().encode('VP8 '), 12);
  new DataView(bytes.buffer).setUint32(16, 10, true);
  bytes.set(Uint8Array.of(0x9d, 0x01, 0x2a), 23);
  bytes[26] = width & 0xff;
  bytes[27] = width >> 8;
  bytes[28] = height & 0xff;
  bytes[29] = height >> 8;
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

describe('flower preview contract', () => {
  const streamRequest = (chunks: Uint8Array[]) => ({
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk;
    },
  });

  it('accepts the exact compact WebP dimensions', () => {
    expect(inspectWebp(vp8())).toEqual({ width: PREVIEW_SIZE, height: PREVIEW_SIZE });
  });

  it('rejects wrong dimensions and oversized payloads', () => {
    expect(() => inspectWebp(vp8(128, 128))).toThrow(/256×256/);
    expect(() => inspectWebp(new Uint8Array(MAX_PREVIEW_BYTES + 1))).toThrow(/exceeds/);
  });

  it('rejects bytes that only claim the WebP content type', () => {
    expect(() => inspectWebp(new Uint8Array(30))).toThrow(/valid WebP/);
  });

  it('rejects animated WebP chunks', () => {
    const animated = vp8();
    animated.set(new TextEncoder().encode('ANIM'), 12);
    expect(() => inspectWebp(animated)).toThrow(/static WebP/);
  });

  it('reads exact raw request bytes across stream chunks', async () => {
    const expected = vp8();
    const actual = await readPreviewRequestBytes(streamRequest([
      expected.subarray(0, 7),
      expected.subarray(7, 19),
      expected.subarray(19),
    ]));
    expect(actual).toEqual(expected);
  });

  it('bounds streamed and parsed-body preview bytes before buffering', async () => {
    await expect(readPreviewRequestBytes(streamRequest([
      new Uint8Array(MAX_PREVIEW_BYTES),
      new Uint8Array(1),
    ]))).rejects.toThrow(/exceeds/);
    await expect(readPreviewRequestBytes({ body: new Uint8Array(MAX_PREVIEW_BYTES + 1) })).rejects.toThrow(/exceeds/);
    await expect(readPreviewRequestBytes({ body: vp8() })).resolves.toEqual(vp8());
  });

  it('verifies immutable public Supabase bytes before exposing catalog metadata', async () => {
    const bytes = vp8();
    const digestHex = crypto.createHash('sha256').update(bytes).digest('hex');
    process.env.SUPABASE_URL = 'https://storage.example/';
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe(`https://storage.example/storage/v1/object/public/${PUBLIC_PREVIEW_BUCKET}/sha256/${digestHex}.webp`);
      expect(new Headers(init?.headers).get('accept')).toBe('image/webp');
      return new Response(bytes);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchVerifiedPublicPreview(digestHex)).resolves.toEqual({
      contentHash: digestHex,
      digestHex,
      width: PREVIEW_SIZE,
      height: PREVIEW_SIZE,
      byteSize: bytes.byteLength,
      mimeType: 'image/webp',
      visibility: 'public',
      storagePath: `sha256/${digestHex}.webp`,
      bucket: PUBLIC_PREVIEW_BUCKET,
      publicUrl: `https://storage.example/storage/v1/object/public/${PUBLIC_PREVIEW_BUCKET}/sha256/${digestHex}.webp`,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('rejects public bytes with the wrong digest or current thumbnail dimensions', async () => {
    process.env.SUPABASE_URL = 'https://storage.example';
    const bytes = vp8();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(bytes)));
    await expect(fetchVerifiedPublicPreview('0'.repeat(64))).rejects.toMatchObject({
      status: 502,
      code: 'preview_public_digest_mismatch',
    });

    const legacyBytes = vp8(128, 128);
    const legacyDigest = crypto.createHash('sha256').update(legacyBytes).digest('hex');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(legacyBytes)));
    await expect(fetchVerifiedPublicPreview(legacyDigest)).rejects.toMatchObject({
      status: 502,
      code: 'preview_public_invalid',
    });
  });

  it('prefers an explicit public Supabase object over legacy IPFS metadata', async () => {
    process.env.SUPABASE_URL = 'https://storage.example';
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const preview = {
      contentHash: 'a'.repeat(64),
      revision: 'revision',
      width: PREVIEW_SIZE,
      height: PREVIEW_SIZE,
      byteSize: 30,
      mimeType: 'image/webp' as const,
      contextId: 'context',
      visibility: 'public' as const,
      storagePath: `sha256/${'a'.repeat(64)}.webp`,
      bucket: PUBLIC_PREVIEW_BUCKET,
      ipfsCid: 'legacy-cid',
      updatedAt: 1,
    };
    const expected = `https://storage.example/storage/v1/object/public/${PUBLIC_PREVIEW_BUCKET}/sha256/${'a'.repeat(64)}.webp`;
    expect(publicPreviewUrl(preview)).toBe(expected);
    await expect(signedPreviewUrl(preview)).resolves.toBe(expected);
  });

  it('stores private captures at immutable digest paths and verifies duplicate bytes', async () => {
    const bytes = vp8();
    const digestHex = crypto.createHash('sha256').update(bytes).digest('hex');
    const storagePath = `user/node/${'a'.repeat(64)}/sha256/${digestHex}.webp`;
    process.env.SUPABASE_URL = 'https://storage.example';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role';
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      expect(url).toBe(`https://storage.example/storage/v1/object/flower-previews/${storagePath}`);
      if (init?.method === 'POST') {
        expect(new Headers(init.headers).get('x-upsert')).toBe('false');
        return new Response('already exists', { status: 409 });
      }
      return new Response(bytes);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(storePrivatePreview('user', 'node', 'a'.repeat(64), bytes, 'revision')).resolves.toMatchObject({
      contentHash: digestHex,
      storagePath,
      visibility: 'private',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('removes superseded private objects through the Storage batch-delete API', async () => {
    process.env.SUPABASE_URL = 'https://storage.example';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role';
    const storagePath = `user/node/${'a'.repeat(64)}/sha256/${'b'.repeat(64)}.webp`;
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe('https://storage.example/storage/v1/object/flower-previews');
      expect(init?.method).toBe('DELETE');
      expect(JSON.parse(String(init?.body))).toEqual({ prefixes: [storagePath] });
      return new Response('[]');
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(removePrivatePreview({
      contentHash: 'b'.repeat(64),
      revision: 'revision',
      width: PREVIEW_SIZE,
      height: PREVIEW_SIZE,
      byteSize: 30,
      mimeType: 'image/webp',
      contextId: 'a'.repeat(64),
      visibility: 'private',
      storagePath,
      bucket: 'flower-previews',
      updatedAt: 1,
    })).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('disables Vercel body parsing and requires capture persistence before mint preparation', () => {
    expect(previewApiSource).toMatch(/export const config = \{ api: \{ bodyParser: false \} \}/);
    expect(previewApiSource).toMatch(/contentType !== 'image\/webp'/);
    expect(previewApiSource).toMatch(/await readPreviewRequestBytes\(req\)/);
    expect(previewApiSource).toMatch(/supersededPreview = compositionPreview\(object, contextId\)[\s\S]*removePrivatePreview\(supersededPreview, preview\.storagePath\)/);
    expect(previewStoreSource).toMatch(/required && !result\?\.preview[\s\S]*if \(required\) throw error/);
    expect(phytoLabSource).toMatch(/capturePreview\(activeNode\.value,[\s\S]*\{ required: true \}[\s\S]*lineageStore\.mintSelected/);
  });

  it('publishes only the exact mutable workspace composition before minting', () => {
    expect(previewSource).toMatch(/publishWorkspacePreview\(userId: string, nodeId: string, contextId: string\)/);
    expect(previewSource).toMatch(/compositionPreview\(lineageObject, contextId\)[\s\S]*ownsLineageObject\(lineageObject, userId, nodeId\)/);
    expect(previewSource).toMatch(/storedPreviewBytes\(preview\)[\s\S]*publishPreviewBytes\(digestHex, bytes\)/);
    expect(previewSource).toMatch(/flowerPreviewStoragePath\(digestHex\)/);
    expect(previewSource).toMatch(new RegExp(`'Cache-Control': String\\(PUBLIC_PREVIEW_CACHE_SECONDS\\)[\\s\\S]*'x-upsert': 'false'[\\s\\S]*response\\.status === 409`));
    expect(PUBLIC_PREVIEW_CACHE_SECONDS).toBe(31_536_000);
    expect(previewSource).toMatch(/fetchVerifiedPublicPreviewBytes\(digestHex\)[\s\S]*Buffer\.from\(existing\.bytes\)\.equals/);
    expect(previewSource).toMatch(/contextId}\/sha256\/\$\{contentHash\}\.webp/);
    expect(previewSource).toMatch(/removePrivatePreview[\s\S]*method: 'DELETE'/);
    expect(previewSource).toMatch(/visibility: 'public'[\s\S]*bucket: PUBLIC_PREVIEW_BUCKET[\s\S]*storagePath/);
    expect(previewSource).toMatch(/preview\.visibility !== 'public' && preview\.ipfsCid[\s\S]*rawCidV1DigestHex\(preview\.ipfsCid\)[\s\S]*return preview/);
    expect(previewSource).toMatch(/previewsByContext:[\s\S]*\[contextId\]: published/);
    expect(previewSource).toMatch(/garden\.exists && String\(garden\.data\(\)\?\.contextId \|\| ''\) === contextId/);
    expect(previewSource).not.toMatch(/creatorId|ownerUserId|gardenOwners/);
  });
});
