import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/database.js';
import { ApiError, asInteger, bodyObject, requireTelegramUser, sendError } from './_utils/http.js';
import { bumpUserRevision, rollUserRecord, sameUserSnapshotContent, userSnapshot } from './_utils/users.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    const userRef = db.collection('users').doc(userId);
    if (req.method === 'GET') {
      const page = asInteger(Array.isArray(req.query.page) ? req.query.page[0] : req.query.page, 1, 1000, 1);
      const pageSize = 20;
      const snapshot = await userRef.collection('notifications')
        .orderBy('createdAt', 'desc')
        .offset((page - 1) * pageSize)
        .limit(pageSize + 1)
        .get();
      return res.status(200).json({
        items: snapshot.docs.slice(0, pageSize).map((doc) => ({ id: doc.id, ...doc.data() })),
        page,
        pageSize,
        hasMore: snapshot.size > pageSize,
      });
    }
    if (req.method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Method not allowed');
    const body = bodyObject(req);
    const ids = Array.isArray(body.ids)
      ? Array.from(new Set(body.ids.map((id: unknown) => String(id).slice(0, 100)))).filter(Boolean).slice(0, 50)
      : [];
    if (!ids.length) throw new ApiError(400, 'notification_ids_required', 'Notification ids are required');
    const updated = await db.runTransaction(async (tx) => {
      const refs = ids.map((id) => userRef.collection('notifications').doc(id));
      const [userDoc, ...notificationDocs] = await Promise.all([tx.get(userRef), ...refs.map((ref) => tx.get(ref))]);
      if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
      let marked = 0;
      notificationDocs.forEach((doc) => {
        if (doc.exists && !doc.data()?.read) {
          marked += 1;
          tx.update(doc.ref, { read: true, readAt: Date.now() });
        }
      });
      const now = Date.now();
      const previousSyncAt = Number(userDoc.data()?.lastSync) || now;
      const previousSnapshot = userSnapshot(userDoc.data() || {}, previousSyncAt);
      const user = rollUserRecord(userDoc.data() || {}, now);
      user.unreadNotifications = Math.max(0, user.unreadNotifications - marked);
      if (marked || !sameUserSnapshotContent(previousSnapshot, userSnapshot(user, now))) bumpUserRevision(user);
      tx.set(userRef, user);
      return { marked, user };
    });
    return res.status(200).json({ marked: updated.marked, user: userSnapshot(updated.user) });
  } catch (error) {
    return sendError(res, error);
  }
}
