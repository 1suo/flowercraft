import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/database.js';
import { requireMethod, requireTelegramUser, sendError } from './_utils/http.js';
import {
  bumpUserRevision,
  createUserRecord,
  hasVisibleUserChange,
  normalizePhotoUrl,
  normalizeUsername,
  rollUserRecord,
  userSnapshot,
} from './_utils/users.js';
import { normalizeSanctuaryRecord } from '../src/contracts/sanctuaryState.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    requireMethod(req, 'POST');
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    const now = Date.now();

    const userRef = db.collection('users').doc(userId);
    const sanctuaryRef = userRef.collection('sanctuary').doc('state');

    const [storedUser, sanctuaryDoc] = await Promise.all([
      db.runTransaction(async (tx) => {
        const doc = await tx.get(userRef);
        if (!doc.exists) {
          const fresh = createUserRecord(telegram, now);
          tx.set(userRef, fresh);
          return fresh;
        }
        const source = doc.data() || {};
        const next = rollUserRecord(source, now);
        next.id = userId;
        next.telegramId = telegram.id;
        const username = normalizeUsername(telegram.username);
        const fullName = [telegram.first_name, telegram.last_name].filter(Boolean).join(' ');
        next.name = String(username || fullName || next.name || 'Royal Gardener').slice(0, 64);
        next.username = username;
        next.photoUrl = normalizePhotoUrl(telegram.photo_url);
        if (hasVisibleUserChange(source, next, now)) {
          bumpUserRevision(next, now);
          tx.set(userRef, next);
        }
        return next;
      }),
      sanctuaryRef.get(),
    ]);

    return res.status(200).json({
      user: userSnapshot(storedUser, now),
      sanctuary: sanctuaryDoc.exists ? normalizeSanctuaryRecord(sanctuaryDoc.data()) : null,
    });
  } catch (error) {
    return sendError(res, error);
  }
}
