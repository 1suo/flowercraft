import { Address } from '@ton/core';

export const MINT_TRANSACTION_TTL_SECONDS = 360;
export const MINT_FINALITY_MARGIN_MS = 2 * 60_000;

export function normalizedMintPending(value: any) {
  if (!value || typeof value !== 'object') return null;
  try {
    const createdAt = Number(value.createdAt);
    const startDnaId = Number(value.startDnaId);
    const legacyValidUntil = Math.floor(createdAt / 1_000) + MINT_TRANSACTION_TTL_SECONDS;
    const validUntil = value.validUntil == null ? legacyValidUntil : Number(value.validUntil);
    const pendingId = value.pendingId == null ? null : String(value.pendingId);
    const parentTonDnaIds = (value.parentTonDnaIds || []).map(Number);
    const primaryParentTonDnaId = value.primaryParentTonDnaId == null ? null : Number(value.primaryParentTonDnaId);
    const parents = (value.parents || []).map((parent: any) => ({
      nodeId: String(parent?.nodeId || ''),
      contextId: String(parent?.contextId || ''),
      compositionId: String(parent?.compositionId || ''),
      tonDnaId: Number(parent?.tonDnaId),
    }));
    const thumbnailHash = String(value.thumbnailHash || '').toLowerCase();
    const ipfsCid = value.ipfsCid == null || value.ipfsCid === '' ? null : String(value.ipfsCid);
    if (!Number.isSafeInteger(createdAt) || createdAt <= 0
      || !Number.isSafeInteger(startDnaId) || startDnaId < 0
      || !Number.isSafeInteger(validUntil) || validUntil <= 0
      || !/^[0-9a-f]{64}$/.test(thumbnailHash)
      || (pendingId !== null
        && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(pendingId))
      || parentTonDnaIds.length > 2
      || parentTonDnaIds.some((id: number) => !Number.isSafeInteger(id) || id < 0)
      || (primaryParentTonDnaId !== null
        && (!Number.isSafeInteger(primaryParentTonDnaId) || !parentTonDnaIds.includes(primaryParentTonDnaId)))
      || parents.some((parent: any) => !Number.isSafeInteger(parent.tonDnaId) || parent.tonDnaId < 0)) {
      return null;
    }
    return {
      pendingId,
      contextId: String(value.contextId || ''),
      thumbnailHash,
      ipfsCid,
      walletAddress: Address.parse(String(value.walletAddress || '')).toRawString(),
      startDnaId,
      parentTonDnaIds,
      parentCompositionIds: (value.parentCompositionIds || []).map(String),
      parents,
      primaryParentTonDnaId,
      primaryParentCompositionId: value.primaryParentCompositionId == null ? null : String(value.primaryParentCompositionId),
      contextOverrideId: value.contextOverrideId == null ? null : String(value.contextOverrideId),
      createdAt,
      validUntil,
    };
  } catch {
    return null;
  }
}

export function mintPendingExpiresAt(value: any) {
  const pending = normalizedMintPending(value);
  return pending ? pending.validUntil * 1_000 + MINT_FINALITY_MARGIN_MS : null;
}

export function hasExactMintPendingPayload(value: any) {
  const pending = normalizedMintPending(value);
  return pending !== null && pending.pendingId !== null;
}

export function sameMintPending(left: any, right: any) {
  const normalizedLeft = normalizedMintPending(left);
  const normalizedRight = normalizedMintPending(right);
  if (normalizedLeft === null || normalizedRight === null) return false;
  const { ipfsCid: _leftLegacyProvider, ...leftIdentity } = normalizedLeft;
  const { ipfsCid: _rightLegacyProvider, ...rightIdentity } = normalizedRight;
  return JSON.stringify(leftIdentity) === JSON.stringify(rightIdentity);
}
