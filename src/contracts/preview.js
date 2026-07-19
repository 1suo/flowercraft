export const FLOWER_PREVIEW_SIZE = 256;
export const LEGACY_FLOWER_PREVIEW_SIZE = 128;
export const FLOWER_PREVIEW_MAX_BYTES = 32 * 1024;
export const FLOWER_PREVIEW_QUALITIES = Object.freeze([0.78, 0.68, 0.58, 0.48, 0.38, 0.3]);

export const MINTED_FLOWER_PREVIEW_BUCKET = 'minted-flower-previews';

export function flowerPreviewStoragePath(contentHash) {
  const digest = String(contentHash || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(digest)) {
    throw new TypeError('Flower preview content hash must be a SHA-256 hexadecimal digest.');
  }
  return `sha256/${digest}.webp`;
}
