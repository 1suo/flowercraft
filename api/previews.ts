import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/database.js';
import { ApiError, asString, requireTelegramUser, sendError } from './_utils/http.js';
import { signedPreviewUrl, storePrivatePreview } from './_utils/previews.js';
import {
  compositionChainLink,
  createLineageObject,
  lineageOwnership,
  ownsContextObject,
  ownsLineageObject,
} from '../src/contracts/lineage.js';
import { contextObjectRef, lineageObjectRef } from './_utils/lineageWorkspace.js';

function requestBytes(body: unknown) {
  if (Buffer.isBuffer(body)) return new Uint8Array(body);
  if (body instanceof Uint8Array) return body;
  if (body && typeof body === 'object' && (body as any).type === 'Buffer' && Array.isArray((body as any).data)) {
    return new Uint8Array((body as any).data);
  }
  if (typeof body === 'string') return new Uint8Array(Buffer.from(body, 'binary'));
  throw new ApiError(400, 'invalid_preview_body', 'Flower preview body is unavailable');
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    if (req.method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Method not allowed');
    const nodeId = asString(Array.isArray(req.query.nodeId) ? req.query.nodeId[0] : req.query.nodeId, 'node_id', 80);
    const contextId = asString(Array.isArray(req.query.contextId) ? req.query.contextId[0] : req.query.contextId, 'context_id', 64).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(contextId)) throw new ApiError(400, 'invalid_context_id', 'Chemical context identity is invalid');
    const revision = asString(Array.isArray(req.query.revision) ? req.query.revision[0] : req.query.revision, 'preview_revision', 128);
    const nodeRef = db.collection('lineageNodes').doc(nodeId);
    const objectRef = lineageObjectRef(db, userId, nodeId);
    const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
    const [nodeDoc, objectDoc] = await Promise.all([nodeRef.get(), objectRef.get()]);
    if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
    const node: any = { id: nodeId, ...nodeDoc.data() };
    const lineageObject: any = objectDoc.data() || {};
    const contextDoc = await contextObjectRef(db, userId, contextId).get();
    const contextObject = contextDoc.data() || null;
    const ownership = lineageOwnership(node, userId, lineageObject, contextObject);
    if (!ownership.permissions.updatePreview) {
      throw new ApiError(403, 'workspace_object_required', 'This flower composition is outside the authenticated workspace');
    }
    if (String(lineageObject.selectedContextId || '') !== contextId) {
      throw new ApiError(409, 'workspace_changed', 'Select this chemical context before capturing its flower preview');
    }
    if (compositionChainLink(lineageObject, contextId) || lineageObject.mintPending) {
      throw new ApiError(409, 'immutable_chain_preview', 'A submitted or minted composition preview cannot be replaced');
    }
    const bytes = requestBytes(req.body);
    const preview = await storePrivatePreview(userId, nodeId, contextId, bytes, revision);
    await db.runTransaction(async (tx) => {
      const [fresh, freshContext, freshGarden] = await Promise.all([
        tx.get(objectRef),
        tx.get(contextObjectRef(db, userId, contextId)),
        tx.get(gardenRef),
      ]);
      const object: any = fresh.data() || {};
      if (!fresh.exists || !ownsLineageObject(object, userId, nodeId)
        || String(object.selectedContextId || '') !== contextId
        || !ownsContextObject(freshContext.data(), userId, contextId)
        || compositionChainLink(object, contextId) || object.mintPending) {
        throw new ApiError(409, 'workspace_changed', 'The flower composition changed during preview capture');
      }
      tx.set(objectRef, createLineageObject({
        ...object,
        previewsByContext: { ...(object.previewsByContext || {}), [contextId]: preview },
        updatedAt: Date.now(),
      }));
      if (freshGarden.exists && String(freshGarden.data()?.contextId || '') === contextId) {
        tx.update(gardenRef, { preview, updatedAt: Date.now() });
      }
    });
    return res.status(200).json({ preview, thumbnailUrl: await signedPreviewUrl(preview) });
  } catch (error) {
    return sendError(res, error);
  }
}
