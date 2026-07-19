import { describe, expect, it } from 'vitest';
import {
  hasExactMintPendingPayload,
  MINT_FINALITY_MARGIN_MS,
  MINT_TRANSACTION_TTL_SECONDS,
  mintPendingExpiresAt,
  normalizedMintPending,
  sameMintPending,
} from '../../api/_utils/mintPending';

const CREATED_AT = 1_800_000_000_000;
const WALLET = `0:${'1'.repeat(64)}`;

const marker = (patch: Record<string, unknown> = {}) => ({
  pendingId: '12345678-1234-4123-8123-123456789abc',
  contextId: 'a'.repeat(64),
  thumbnailHash: 'b'.repeat(64),
  walletAddress: WALLET,
  startDnaId: 4,
  parentTonDnaIds: [1],
  parentCompositionIds: ['parent-composition'],
  parents: [{
    nodeId: 'parent-node',
    contextId: 'c'.repeat(64),
    compositionId: 'parent-composition',
    tonDnaId: 1,
  }],
  primaryParentTonDnaId: 1,
  primaryParentCompositionId: 'parent-composition',
  contextOverrideId: null,
  createdAt: CREATED_AT,
  validUntil: Math.floor(CREATED_AT / 1_000) + MINT_TRANSACTION_TTL_SECONDS,
  ...patch,
});

describe('TON mint recovery marker', () => {
  it('normalizes the exact transaction deadline and preserves legacy marker safety', () => {
    const current = normalizedMintPending(marker());
    const legacy = normalizedMintPending(marker({ validUntil: undefined }));
    expect(current?.validUntil).toBe(Math.floor(CREATED_AT / 1_000) + MINT_TRANSACTION_TTL_SECONDS);
    expect(current?.ipfsCid).toBeNull();
    expect(legacy?.validUntil).toBe(current?.validUntil);
    expect(mintPendingExpiresAt(current)).toBe((current?.validUntil || 0) * 1_000 + MINT_FINALITY_MARGIN_MS);
  });

  it('recognizes an ancestry-free legacy descendant marker as recover-or-expire state', () => {
    const legacy = marker({
      pendingId: undefined,
      validUntil: undefined,
      parentTonDnaIds: undefined,
      parentCompositionIds: undefined,
      parents: undefined,
      primaryParentTonDnaId: undefined,
      primaryParentCompositionId: undefined,
      contextOverrideId: undefined,
    });
    const normalized = normalizedMintPending(legacy);
    expect(normalized).toMatchObject({
      pendingId: null,
      parentTonDnaIds: [],
      parents: [],
      primaryParentTonDnaId: null,
      contextOverrideId: null,
    });
    expect(hasExactMintPendingPayload(legacy)).toBe(false);
    expect(mintPendingExpiresAt(legacy)).toBe(
      (Math.floor(CREATED_AT / 1_000) + MINT_TRANSACTION_TTL_SECONDS) * 1_000 + MINT_FINALITY_MARGIN_MS,
    );
    expect(sameMintPending(legacy, { ...legacy })).toBe(true);
  });

  it('compares the complete request, including its validity window', () => {
    expect(hasExactMintPendingPayload(marker())).toBe(true);
    expect(sameMintPending(marker(), { ...marker() })).toBe(true);
    expect(sameMintPending(marker(), marker({ validUntil: marker().validUntil + 1 }))).toBe(false);
    expect(sameMintPending(marker(), marker({ pendingId: '22345678-1234-4123-8123-123456789abc' }))).toBe(false);
    expect(sameMintPending(marker(), marker({ thumbnailHash: 'd'.repeat(64) }))).toBe(false);
    expect(sameMintPending(marker(), marker({ ipfsCid: 'bafk-legacy-preview' }))).toBe(true);
  });

  it('retains an optional legacy IPFS identity without requiring it for a new marker', () => {
    expect(normalizedMintPending(marker({ ipfsCid: 'bafk-legacy-preview' }))?.ipfsCid)
      .toBe('bafk-legacy-preview');
    expect(normalizedMintPending(marker())?.thumbnailHash).toBe('b'.repeat(64));
  });

  it('rejects malformed times and ancestry before recovery uses them', () => {
    expect(normalizedMintPending(marker({ createdAt: Number.NaN }))).toBeNull();
    expect(normalizedMintPending(marker({ validUntil: 1.5 }))).toBeNull();
    expect(normalizedMintPending(marker({ startDnaId: -1 }))).toBeNull();
    expect(normalizedMintPending(marker({ thumbnailHash: 'not-a-digest' }))).toBeNull();
    expect(normalizedMintPending(marker({ parentTonDnaIds: [1], primaryParentTonDnaId: 2 }))).toBeNull();
    expect(normalizedMintPending(marker({ walletAddress: 'not-an-address' }))).toBeNull();
  });
});
