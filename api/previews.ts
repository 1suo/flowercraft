import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/database.js';
import { ApiError, asString, requireTelegramUser, sendError } from './_utils/http.js';
import { publishNodePreview, signedPreviewUrl, storePrivatePreview } from './_utils/previews.js';
import { lineageOwnership } from '../src/contracts/lineage.js';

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
    const revision = asString(Array.isArray(req.query.revision) ? req.query.revision[0] : req.query.revision, 'preview_revision', 128);
    const nodeRef = db.collection('lineageNodes').doc(nodeId);
    const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
    const [nodeDoc, gardenDoc] = await Promise.all([nodeRef.get(), gardenRef.get()]);
    if (!nodeDoc.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
    const node: any = nodeDoc.data() || {};
    const locallyStored = gardenDoc.exists && gardenDoc.data()?.protection === 'local';
    const ownership = lineageOwnership(node, userId, { gardenCopy: gardenDoc.exists, localGarden: locallyStored });
    if (!ownership.creator && !ownership.localOwner) {
      throw new ApiError(403, 'node_owner_required', 'Only the flower owner can update its preview');
    }
    const bytes = requestBytes(req.body);
    const preview = await storePrivatePreview(userId, nodeId, bytes, revision);
    await nodeRef.update({ preview, updatedAt: Date.now() });
    if (gardenDoc.exists) await gardenRef.update({ preview, updatedAt: Date.now() });
    const finalPreview = node.tonDnaId !== null && node.tonDnaId !== undefined
      ? await publishNodePreview(nodeId, Number(node.tonDnaId)) || preview
      : preview;
    return res.status(200).json({ preview: finalPreview, thumbnailUrl: await signedPreviewUrl(finalPreview) });
  } catch (error) {
    return sendError(res, error);
  }
}
