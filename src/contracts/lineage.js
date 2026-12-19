const sameIdentity = (left, right) => left != null && right != null && String(left) === String(right);
const clone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));

export const LINEAGE_OBJECT_ORIGIN = Object.freeze({
  LOCAL_ORIGINAL: 'local-original',
  ACQUIRED_COPY: 'acquired-copy',
});

export const CONTEXT_OBJECT_ORIGIN = Object.freeze({
  LOCAL_ORIGINAL: 'local-original',
  ACQUIRED_COPY: 'acquired-copy',
});

export const CONTEXT_LINK_KIND = Object.freeze({
  EXPLICIT: 'explicit',
  INHERITED: 'inherited',
});

export const CHAIN_LINK_SOURCE = Object.freeze({
  MINT: 'mint',
  ACQUISITION: 'acquisition',
  AUCTION_COPY: 'auction-copy',
});

/** @param {any} value */
export function isChainLinkSource(value) {
  return Object.values(CHAIN_LINK_SOURCE).includes(value);
}

// Tact's v5 DNA payload accepts at most 128 snake cells. Keeping canonical
// fc01 text below 16 KB leaves headroom for the string cell layout.
export const MAX_CHAIN_GENOTYPE_BYTES = 16_000;

const validOrigin = (value, origins) => Object.values(origins).includes(value);
const normalizedId = (value) => value == null ? '' : String(value);

export function nodeIdToUint128(value) {
  const nodeId = normalizedId(value).trim().toLowerCase();
  const hex = nodeId.replaceAll('-', '');
  if (!/^[0-9a-f]{12}4[0-9a-f]{3}[89ab][0-9a-f]{15}$/.test(hex)) {
    throw new Error('Lineage node identity must be a UUID v4.');
  }
  const numeric = BigInt(`0x${hex}`);
  if (numeric <= 0n) throw new Error('Lineage node identity cannot be zero.');
  return numeric;
}

export function nodeIdFromUint128(value) {
  const numeric = BigInt(value);
  if (numeric <= 0n || numeric >= (1n << 128n)) throw new Error('TON lineage node identity is invalid.');
  const hex = numeric.toString(16).padStart(32, '0');
  if (!/^[0-9a-f]{12}4[0-9a-f]{3}[89ab][0-9a-f]{15}$/.test(hex)) {
    throw new Error('TON lineage node identity is not a UUID v4.');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function compositionId(nodeId, contextId) {
  const node = normalizedId(nodeId);
  const context = normalizedId(contextId);
  if (!node || !context || node.includes('/') || context.includes('/')) throw new Error('Composition identity is invalid.');
  return `${node}~${context}`;
}

export function normalizeContextLinks(value) {
  const links = Array.isArray(value) ? value : [];
  const byContext = new Map();
  for (const candidate of links) {
    const contextId = normalizedId(candidate?.contextId);
    const kind = candidate?.kind === CONTEXT_LINK_KIND.INHERITED
      ? CONTEXT_LINK_KIND.INHERITED
      : CONTEXT_LINK_KIND.EXPLICIT;
    const parentNodeId = kind === CONTEXT_LINK_KIND.INHERITED ? normalizedId(candidate?.parentNodeId) : '';
    if (!contextId || (kind === CONTEXT_LINK_KIND.INHERITED && !parentNodeId)) continue;
    byContext.set(contextId, {
      contextId,
      kind,
      parentNodeId: parentNodeId || null,
      linkedAt: Math.max(0, Number(candidate?.linkedAt) || 0),
    });
  }
  return [...byContext.values()];
}

export function normalizeChainLinks(value) {
  const links = Array.isArray(value) ? value : [];
  const byContext = new Map();
  for (const candidate of links) {
    const contextId = normalizedId(candidate?.contextId);
    const tonDnaId = Number(candidate?.tonDnaId);
    if (!contextId || !Number.isSafeInteger(tonDnaId) || tonDnaId < 0) continue;
    const linkedCompositionId = normalizedId(candidate?.compositionId)
      || (candidate?.nodeId ? compositionId(candidate.nodeId, contextId) : '');
    if (!linkedCompositionId) continue;
    byContext.set(contextId, {
      contextId,
      compositionId: linkedCompositionId,
      tonDnaId,
      source: isChainLinkSource(candidate?.source)
        ? candidate.source
        : CHAIN_LINK_SOURCE.MINT,
      linkedAt: Math.max(0, Number(candidate?.linkedAt) || 0),
      mintedByUserId: candidate?.mintedByUserId == null ? null : String(candidate.mintedByUserId),
    });
  }
  return [...byContext.values()];
}

/**
 * @param {any} value
 * @param {any} [selectedContextId]
 * @param {any} [legacyPreview]
 */
function normalizePreviewsByContext(value, selectedContextId = '', legacyPreview = null) {
  const previews = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const normalized = {};
  for (const [contextId, preview] of Object.entries(previews)) {
    if (normalizedId(contextId) && preview && typeof preview === 'object') normalized[contextId] = clone(preview);
  }
  const selected = normalizedId(selectedContextId);
  if (selected && legacyPreview && typeof legacyPreview === 'object' && !normalized[selected]) {
    normalized[selected] = clone(legacyPreview);
  }
  return normalized;
}

/** @param {Record<string, any>} [options] */
export function createLineageObject({
  nodeId,
  ownerUserId,
  origin = LINEAGE_OBJECT_ORIGIN.LOCAL_ORIGINAL,
  selectedContextId,
  contextLinks = [],
  chainLinks = [],
  createdAt = Date.now(),
  updatedAt = createdAt,
  preview = null,
  previewsByContext = {},
  mintPending = null,
} = {}) {
  const id = normalizedId(nodeId);
  const owner = normalizedId(ownerUserId);
  const selected = normalizedId(selectedContextId);
  const links = normalizeContextLinks(contextLinks);
  if (!id || !owner) throw new Error('Lineage workspace identity is required.');
  if (!validOrigin(origin, LINEAGE_OBJECT_ORIGIN)) throw new Error('Lineage workspace origin is invalid.');
  if (!selected || !links.some((link) => link.contextId === selected)) {
    throw new Error('A lineage workspace object requires a linked selected context.');
  }
  const normalizedPreviews = normalizePreviewsByContext(previewsByContext, selected, preview);
  return {
    nodeId: id,
    ownerUserId: owner,
    origin,
    selectedContextId: selected,
    contextLinks: links,
    chainLinks: normalizeChainLinks(chainLinks),
    previewsByContext: normalizedPreviews,
    preview: clone(normalizedPreviews[selected] || null),
    mintPending: mintPending && typeof mintPending === 'object' ? clone(mintPending) : null,
    createdAt: Math.max(0, Number(createdAt) || 0),
    updatedAt: Math.max(0, Number(updatedAt) || 0),
  };
}

/**
 * @param {any} lineageObject
 * @param {any} [contextId]
 */
export function compositionPreview(lineageObject, contextId = lineageObject?.selectedContextId) {
  const selected = normalizedId(contextId);
  if (!selected) return null;
  const previews = normalizePreviewsByContext(lineageObject?.previewsByContext, lineageObject?.selectedContextId, lineageObject?.preview);
  return clone(previews[selected] || null);
}

/** @param {Record<string, any>} [options] */
export function createContextObject({
  contextId,
  ownerUserId,
  origin = CONTEXT_OBJECT_ORIGIN.LOCAL_ORIGINAL,
  chainOriginContextId = null,
  createdAt = Date.now(),
  updatedAt = createdAt,
} = {}) {
  const id = normalizedId(contextId);
  const owner = normalizedId(ownerUserId);
  if (!id || !owner) throw new Error('Context workspace identity is required.');
  if (!validOrigin(origin, CONTEXT_OBJECT_ORIGIN)) throw new Error('Context workspace origin is invalid.');
  return {
    contextId: id,
    ownerUserId: owner,
    origin,
    chainOriginContextId: chainOriginContextId == null ? null : String(chainOriginContextId),
    createdAt: Math.max(0, Number(createdAt) || 0),
    updatedAt: Math.max(0, Number(updatedAt) || 0),
  };
}

/** @param {Record<string, any>} [options] */
export function createLineageDraft({
  draftId,
  nodeId,
  ownerUserId,
  genotypeHex,
  selectedContextId,
  contextLinks,
  createdAt = Date.now(),
} = {}) {
  const lineageObject = createLineageObject({
    nodeId,
    ownerUserId,
    selectedContextId,
    contextLinks,
    createdAt,
    updatedAt: createdAt,
  });
  const id = normalizedId(draftId);
  const genotype = normalizedId(genotypeHex);
  if (!id || !genotype) throw new Error('Draft identity and genotype are required.');
  return {
    draftId: id,
    ownerUserId: String(ownerUserId),
    genotype: Object.freeze({ id: String(nodeId), genotypeHex: genotype }),
    lineageObject,
    createdAt: Math.max(0, Number(createdAt) || 0),
  };
}

/**
 * @param {any} lineageObject
 * @param {any} userId
 * @param {any} [nodeId]
 */
export function ownsLineageObject(lineageObject, userId, nodeId = null) {
  return Boolean(
    lineageObject
    && sameIdentity(lineageObject.ownerUserId, userId)
    && (!nodeId || sameIdentity(lineageObject.nodeId, nodeId)),
  );
}

/**
 * @param {any} contextObject
 * @param {any} userId
 * @param {any} [contextId]
 */
export function ownsContextObject(contextObject, userId, contextId = null) {
  return Boolean(
    contextObject
    && sameIdentity(contextObject.ownerUserId, userId)
    && (!contextId || sameIdentity(contextObject.contextId, contextId)),
  );
}

export function selectedContextLink(lineageObject) {
  const selected = normalizedId(lineageObject?.selectedContextId);
  return normalizeContextLinks(lineageObject?.contextLinks).find((link) => link.contextId === selected) || null;
}

/**
 * @param {any} lineageObject
 * @param {any} [contextId]
 */
export function compositionChainLink(lineageObject, contextId = lineageObject?.selectedContextId) {
  const selected = normalizedId(contextId);
  return normalizeChainLinks(lineageObject?.chainLinks).find((link) => link.contextId === selected) || null;
}

/**
 * @param {boolean} compositionReady
 * @param {any} [chainLink]
 */
export function deriveLineagePermissions(compositionReady, chainLink = null) {
  return Object.freeze({
    view: compositionReady,
    extend: compositionReady,
    place: compositionReady,
    mint: compositionReady && !chainLink,
    changeContext: compositionReady,
    updatePreview: compositionReady && !chainLink,
    sellAccess: compositionReady && Boolean(chainLink) && chainLink.source !== CHAIN_LINK_SOURCE.AUCTION_COPY,
    delete: false,
  });
}

/**
 * App authorization is derived only from explicit user workspace records.
 * Canonical creator/minter metadata, Garden rows, browser keys, and Market visibility
 * are deliberately ignored.
 * @param {any} node
 * @param {any} userId
 * @param {any} [lineageObject]
 * @param {any} [contextObject]
 */
export function lineageOwnership(node, userId, lineageObject = null, contextObject = null) {
  const owned = ownsLineageObject(lineageObject, userId, node?.id || node?.nodeId);
  const selectedLink = owned ? selectedContextLink(lineageObject) : null;
  const contextOwned = Boolean(selectedLink && ownsContextObject(contextObject, userId, selectedLink.contextId));
  const chainLink = owned ? compositionChainLink(lineageObject) : null;
  const compositionReady = owned && contextOwned;
  const basePermissions = deriveLineagePermissions(compositionReady, chainLink);
  return Object.freeze({
    owned,
    origin: owned ? lineageObject.origin : null,
    localOriginal: owned && lineageObject.origin === LINEAGE_OBJECT_ORIGIN.LOCAL_ORIGINAL,
    acquiredCopy: owned && lineageObject.origin === LINEAGE_OBJECT_ORIGIN.ACQUIRED_COPY,
    selectedContextId: selectedLink?.contextId || null,
    selectedLink,
    contextOwned,
    chainLink,
    minted: Boolean(chainLink),
    permissions: Object.freeze({
      ...basePermissions,
      changeContext: owned,
      delete: owned,
    }),
  });
}

/**
 * @param {any} node
 * @param {any} userId
 * @param {any} [lineageObject]
 * @param {any} [contextObject]
 */
export function lineageNodeForUser(node, userId, lineageObject = null, contextObject = null) {
  const ownership = lineageOwnership(node, userId, lineageObject, contextObject);
  const selected = ownership.selectedContextId;
  const selectedLink = ownership.selectedLink;
  const chainLink = ownership.chainLink;
  const projectedNode = { ...node };
  for (const field of [
    'ownerUserId', 'activeAuctionId',
    'tonOwnerAddress', 'tonPriceNano', 'isForSale', 'purchaseCount', 'accessCount', 'bidCount',
  ]) delete projectedNode[field];
  return {
    ...projectedNode,
    lineageObject: lineageObject ? clone(lineageObject) : null,
    contextObject: contextObject ? clone(contextObject) : null,
    contextLinks: lineageObject ? normalizeContextLinks(lineageObject.contextLinks) : [],
    chainLinks: lineageObject ? normalizeChainLinks(lineageObject.chainLinks) : [],
    selectedContextId: selected,
    effectiveContextId: selected,
    contextOverrideId: selectedLink?.kind === CONTEXT_LINK_KIND.EXPLICIT ? selected : null,
    tonDnaId: chainLink?.tonDnaId ?? null,
    preview: compositionPreview(lineageObject, selected),
    ownership,
    canManage: ownership.permissions.changeContext,
    canDelete: ownership.permissions.delete,
    canMint: ownership.permissions.mint,
    canPlace: ownership.permissions.place,
  };
}

export function immutableGenotypeEqual(left, right) {
  const ids = (value) => [...new Set((Array.isArray(value) ? value : []).map(String))].sort();
  return normalizedId(left?.genotypeHex) === normalizedId(right?.genotypeHex)
    && JSON.stringify(ids(left?.parentNodeIds)) === JSON.stringify(ids(right?.parentNodeIds))
    && normalizedId(left?.primaryParentNodeId) === normalizedId(right?.primaryParentNodeId)
    && normalizedId(left?.rootNodeId) === normalizedId(right?.rootNodeId)
    && Number(left?.generation || 0) === Number(right?.generation || 0);
}

export function immutableContextEqual(left, right) {
  try {
    return normalizedId(left?.hash || left?.id) === normalizedId(right?.hash || right?.id)
      && JSON.stringify(left?.source) === JSON.stringify(right?.source);
  } catch {
    return false;
  }
}
