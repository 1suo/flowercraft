const sameIdentity = (left, right) => left != null && right != null && String(left) === String(right);

export const LINEAGE_KIND = Object.freeze({
  LOCAL: 'local',
  MINTED: 'minted',
  ACQUIRED: 'acquired',
  FOREIGN: 'foreign',
});

/**
 * Derive user-scoped lineage semantics from canonical node data and copy evidence.
 * Canonical minted nodes never receive a mutable app owner.
 */
export function lineageOwnership(node, userId, evidence = {}) {
  const minted = node?.tonDnaId !== null && node?.tonDnaId !== undefined;
  const creator = sameIdentity(node?.creatorId, userId);
  const minter = minted && sameIdentity(node?.mintedByUserId, userId);
  const assignedOwner = !minted && sameIdentity(node?.ownerUserId, userId);
  const retainedLocal = !minted && Boolean(evidence.localGarden || evidence.ownershipKey);
  const local = !minted && (creator || assignedOwner || retainedLocal);
  const retainedCopy = Boolean(evidence.gardenCopy || evidence.localGarden);
  const entitled = Boolean(evidence.entitlement);
  const hasCopy = local || creator || minter || retainedCopy || entitled;
  const maintainsNode = creator || minter || local;
  const kind = local
    ? LINEAGE_KIND.LOCAL
    : minted && (creator || minter)
      ? LINEAGE_KIND.MINTED
      : minted && hasCopy
        ? LINEAGE_KIND.ACQUIRED
        : LINEAGE_KIND.FOREIGN;

  return Object.freeze({
    kind,
    minted,
    creator,
    minter,
    hasCopy,
    permissions: Object.freeze({
      view: hasCopy,
      extend: hasCopy,
      place: hasCopy,
      mint: local,
      changeContext: local,
      updatePreview: maintainsNode,
      sellAccess: maintainsNode,
      delete: local,
    }),
  });
}

export function lineageNodeForUser(node, userId, evidence = {}) {
  const ownership = lineageOwnership(node, userId, evidence);
  return {
    ...node,
    ownerUserId: ownership.minted ? null : (node?.ownerUserId ?? null),
    ownership,
    canManage: ownership.permissions.changeContext,
    canDelete: ownership.permissions.delete,
    canMint: ownership.permissions.mint,
    canPlace: ownership.permissions.place,
  };
}

/** Attribute mint progress to the authenticated attacher; retain historical creator fallback. */
export function lineageMintRecorderId(node) {
  return String(node?.mintedByUserId || node?.creatorId || '');
}

export function gardenProtectionFor(node, userId, evidence = {}) {
  const ownership = lineageOwnership(node, userId, evidence);
  if (ownership.kind === LINEAGE_KIND.LOCAL) return 'local';
  if (ownership.kind === LINEAGE_KIND.MINTED) return 'minted';
  return 'acquired';
}
