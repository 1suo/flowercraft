import { describe, expect, it } from 'vitest';
import { inspectWebp, MAX_PREVIEW_BYTES, PREVIEW_SIZE } from '../../api/_utils/previews';
import previewSource from '../../api/_utils/previews.ts?raw';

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
