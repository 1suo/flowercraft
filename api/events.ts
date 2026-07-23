import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/database.js';
import {
  ApiError,
  asString,
  bodyObject,
  requireMethod,
  requireTelegramUser,
  sendError,
} from './_utils/http.js';

const PRODUCT_EVENTS = new Set([
  'onboarding_tip_seen',
  'onboarding_skipped',
  'mutation_opened',
  'mutation_batch_ready',
  'mutation_candidate_committed',
  'mutation_context_lost',
  'mutation_context_recovered',
  'garden_opened_after_onboarding',
]);

function eventProperties(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key, item]) => (
        /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key)
        && (
          typeof item === 'boolean'
          || (typeof item === 'number' && Number.isFinite(item))
          || (typeof item === 'string' && item.length <= 120)
        )
      ))
      .slice(0, 12),
  );
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    requireMethod(req, 'POST');
    const telegram = requireTelegramUser(req);
    const body = bodyObject(req);
    const name = asString(body.name, 'event_name', 64);
    if (!PRODUCT_EVENTS.has(name)) {
      throw new ApiError(400, 'invalid_product_event', 'Product event is invalid');
    }
    const eventId = asString(body.eventId, 'event_id', 120).replace(/[^a-zA-Z0-9_-]/g, '_');
    const userId = String(telegram.id);
    const userRef = db.collection('users').doc(userId);
    const eventRef = db.collection('productEvents').doc(`${userId}_${eventId}`);
    const result = await db.runTransaction(async (tx) => {
      const [userDoc, eventDoc] = await Promise.all([tx.get(userRef), tx.get(eventRef)]);
      if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
      if (eventDoc.exists) return { repeated: true };
      tx.create(eventRef, {
        id: eventId,
        userId,
        name,
        properties: eventProperties(body.properties),
        createdAt: Date.now(),
      });
      return { repeated: false };
    });
    return res.status(200).json({ accepted: true, repeated: result.repeated });
  } catch (error) {
    return sendError(res, error);
  }
}
