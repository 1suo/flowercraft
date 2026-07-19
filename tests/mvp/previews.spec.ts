import { describe, expect, it } from 'vitest';
import { inspectWebp, MAX_PREVIEW_BYTES, PREVIEW_SIZE, readPreviewRequestBytes } from '../../api/_utils/previews';
import previewSource from '../../api/_utils/previews.ts?raw';
import previewApiSource from '../../api/previews.ts?raw';
import previewStoreSource from '../../src/store/previewStore.js?raw';
import phytoLabSource from '../../src/components/lab/PhytoLab.vue?raw';

function vp8x(width = PREVIEW_SIZE, height = PREVIEW_SIZE) {
  const bytes = new Uint8Array(30);
  bytes.set(new TextEncoder().encode('RIFF'), 0);
  bytes.set(new TextEncoder().encode('WEBP'), 8);
  bytes.set(new TextEncoder().encode('VP8X'), 12);
  const encodedWidth = width - 1;
  const encodedHeight = height - 1;
  bytes[24] = encodedWidth & 0xff;
  bytes[25] = encodedWidth >> 8 & 0xff;
  bytes[26] = encodedWidth >> 16 & 0xff;
  bytes[27] = encodedHeight & 0xff;
  bytes[28] = encodedHeight >> 8 & 0xff;
  bytes[29] = encodedHeight >> 16 & 0xff;
  return bytes;
}

describe('flower preview contract', () => {
  const streamRequest = (chunks: Uint8Array[]) => ({
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk;
    },
  });

  it('accepts the exact compact WebP dimensions', () => {
    expect(inspectWebp(vp8x())).toEqual({ width: PREVIEW_SIZE, height: PREVIEW_SIZE });
  });

  it('rejects wrong dimensions and oversized payloads', () => {
    expect(() => inspectWebp(vp8x(96, 96))).toThrow(/128×128/);
    expect(() => inspectWebp(new Uint8Array(MAX_PREVIEW_BYTES + 1))).toThrow(/exceeds/);
  });

  it('rejects bytes that only claim the WebP content type', () => {
    expect(() => inspectWebp(new Uint8Array(30))).toThrow(/valid WebP/);
  });

  it('reads exact raw request bytes across stream chunks', async () => {
    const expected = vp8x();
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
    await expect(readPreviewRequestBytes({ body: vp8x() })).resolves.toEqual(vp8x());
  });

  it('disables Vercel body parsing and requires capture persistence before mint preparation', () => {
    expect(previewApiSource).toMatch(/export const config = \{ api: \{ bodyParser: false \} \}/);
    expect(previewApiSource).toMatch(/contentType !== 'image\/webp'/);
    expect(previewApiSource).toMatch(/await readPreviewRequestBytes\(req\)/);
    expect(previewStoreSource).toMatch(/required && !result\?\.preview[\s\S]*if \(required\) throw error/);
    expect(phytoLabSource).toMatch(/capturePreview\(activeNode\.value,[\s\S]*\{ required: true \}[\s\S]*lineageStore\.mintSelected/);
  });

  it('pins only the exact mutable workspace composition before minting', () => {
    expect(previewSource).toMatch(/pinWorkspacePreview\(userId: string, nodeId: string, contextId: string\)/);
    expect(previewSource).toMatch(/compositionPreview\(lineageObject, contextId\)[\s\S]*ownsLineageObject\(lineageObject, userId, nodeId\)/);
    expect(previewSource).toMatch(/chainLink \|\| !preview\?\.storagePath \|\| preview\.contextId !== contextId/);
    expect(previewSource).toMatch(/pinWebpToIpfs\(bytes\)[\s\S]*pinned\.digestHex !== preview\.contentHash/);
    expect(previewSource).toMatch(/previewsByContext:[\s\S]*\[contextId\]: published/);
    expect(previewSource).toMatch(/garden\.exists && String\(garden\.data\(\)\?\.contextId \|\| ''\) === contextId/);
    expect(previewSource).not.toMatch(/creatorId|ownerUserId|gardenOwners/);
  });
});
