import {
  CHAIN_LINK_SOURCE,
  CONTEXT_LINK_KIND,
  CONTEXT_OBJECT_ORIGIN,
  LINEAGE_OBJECT_ORIGIN,
  compositionChainLink,
  compositionId,
  createContextObject,
  createLineageObject,
  lineageNodeForUser,
  normalizeChainLinks,
  normalizeContextLinks,
  ownsContextObject,
} from '../../src/contracts/lineage.js';

export const LINEAGE_OBJECT_COLLECTION = 'lineageObjects';
export const CONTEXT_OBJECT_COLLECTION = 'contextObjects';
export const CHAIN_COMPOSITION_COLLECTION = 'chainCompositions';

export function lineageObjectRef(db: any, userId: string, nodeId: string) {
  return db.collection('users').doc(String(userId)).collection(LINEAGE_OBJECT_COLLECTION).doc(String(nodeId));
}

export function contextObjectRef(db: any, userId: string, contextId: string) {
  return db.collection('users').doc(String(userId)).collection(CONTEXT_OBJECT_COLLECTION).doc(String(contextId));
}

export function chainCompositionRef(db: any, nodeId: string, contextId: string) {
  return db.collection(CHAIN_COMPOSITION_COLLECTION).doc(compositionId(nodeId, contextId));
}

export function contextLink(contextId: string, kind = CONTEXT_LINK_KIND.EXPLICIT, parentNodeId: string | null = null, linkedAt = Date.now()) {
  return {
    contextId: String(contextId),
    kind,
    parentNodeId: kind === CONTEXT_LINK_KIND.INHERITED ? String(parentNodeId || '') : null,
    linkedAt,
  };
}

export function withSelectedContext(lineageObject: any, link: any, now = Date.now()) {
  const contextLinks = normalizeContextLinks([...(lineageObject?.contextLinks || []), link]);
  return createLineageObject({
    ...lineageObject,
    selectedContextId: link.contextId,
    contextLinks,
    updatedAt: now,
  });
}

export function withChainLink(lineageObject: any, {
  nodeId,
  contextId,
  tonDnaId,
  source = CHAIN_LINK_SOURCE.MINT,
  mintedByUserId = null,
  linkedAt = Date.now(),
}: any) {
  const chainLinks = normalizeChainLinks([
    ...(lineageObject?.chainLinks || []),
    {
      nodeId,
      contextId,
      compositionId: compositionId(nodeId, contextId),
      tonDnaId,
      source,
      mintedByUserId,
      linkedAt,
    },
  ]);
  return createLineageObject({ ...lineageObject, chainLinks, updatedAt: linkedAt });
}

export function localContextObject(contextId: string, userId: string, now = Date.now()) {
  return createContextObject({ contextId, ownerUserId: userId, origin: CONTEXT_OBJECT_ORIGIN.LOCAL_ORIGINAL, createdAt: now, updatedAt: now });
}

export function acquiredContextObject(contextId: string, userId: string, now = Date.now()) {
  return createContextObject({
    contextId,
    ownerUserId: userId,
    origin: CONTEXT_OBJECT_ORIGIN.ACQUIRED_COPY,
    chainOriginContextId: contextId,
    createdAt: now,
    updatedAt: now,
  });
}

export function repairableContextObject(contextObject: any, userId: string, contextId: string) {
  if (ownsContextObject(contextObject, userId, contextId)) return true;
  if (!contextObject || typeof contextObject !== 'object' || Array.isArray(contextObject)) return false;
  const storedOwner = contextObject.ownerUserId == null ? '' : String(contextObject.ownerUserId);
  const storedContext = contextObject.contextId == null ? '' : String(contextObject.contextId);
  return (!storedOwner || storedOwner === String(userId))
    && (!storedContext || storedContext === String(contextId));
}

export function normalizedContextObject(
  contextObject: any,
  contextId: string,
  userId: string,
  fallbackOrigin = CONTEXT_OBJECT_ORIGIN.LOCAL_ORIGINAL,
  now = Date.now(),
) {
  if (!repairableContextObject(contextObject, userId, contextId)) return null;
  const origin = Object.values(CONTEXT_OBJECT_ORIGIN).includes(contextObject?.origin)
    ? contextObject.origin
    : fallbackOrigin;
  return createContextObject({
    contextId,
    ownerUserId: userId,
    origin,
    chainOriginContextId: contextObject?.chainOriginContextId || (origin === CONTEXT_OBJECT_ORIGIN.ACQUIRED_COPY ? contextId : null),
    createdAt: contextObject?.createdAt || now,
    updatedAt: Math.max(now, Number(contextObject?.updatedAt || 0)),
  });
}

export function acquiredLineageObject(nodeId: string, contextId: string, userId: string, tonDnaId: number, now = Date.now()) {
  return createLineageObject({
    nodeId,
    ownerUserId: userId,
    origin: LINEAGE_OBJECT_ORIGIN.ACQUIRED_COPY,
    selectedContextId: contextId,
    contextLinks: [contextLink(contextId, CONTEXT_LINK_KIND.EXPLICIT, null, now)],
    chainLinks: [{
      nodeId,
      contextId,
      compositionId: compositionId(nodeId, contextId),
      tonDnaId,
      source: CHAIN_LINK_SOURCE.ACQUISITION,
      linkedAt: now,
    }],
    createdAt: now,
    updatedAt: now,
  });
}

export function projectWorkspaceNode(node: any, userId: string, lineageObject: any, contextObjects: Map<string, any> | Record<string, any>) {
  const selectedContextId = String(lineageObject?.selectedContextId || '');
  const contextObject = contextObjects instanceof Map
    ? contextObjects.get(selectedContextId)
    : contextObjects?.[selectedContextId];
  return lineageNodeForUser(node, userId, lineageObject, contextObject || null);
}

export function selectedChainLink(lineageObject: any) {
  return compositionChainLink(lineageObject, lineageObject?.selectedContextId);
}
