import { VercelRequest, VercelResponse } from '@vercel/node';
import { db, DocumentSnapshot } from './_utils/database.js';
import { leagueForPollen } from './_utils/economy.js';
import { ApiError, asInteger, requireMethod, requireTelegramUser, sendError } from './_utils/http.js';

function publicPlayer(doc: DocumentSnapshot, rank: number, currentUserId: string) {
  const data = doc.data() || {};
  return {
    id: doc.id,
    name: String(data.name || 'Anonymous').slice(0, 64),
    pollen: Math.max(0, Math.floor(Number(data.pollen) || 0)),
    rank,
    isCurrentUser: doc.id === currentUserId,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    requireMethod(req, 'GET');
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    const userDoc = await db.collection('users').doc(userId).get();
    if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
    const pollen = Math.max(0, Number(userDoc.data()?.pollen) || 0);
    const league = leagueForPollen(pollen);
    const page = asInteger(Array.isArray(req.query.page) ? req.query.page[0] : req.query.page, 1, 10_000, 1);
    const leaderCount = 5;
    const pageSize = 20;
    const pageOffset = leaderCount + (page - 1) * pageSize;
    const baseQuery = db.collection('users')
      .where('pollen', '>=', league.min)
      .where('pollen', '<=', league.max)
      .orderBy('pollen', 'desc');
    const [leaders, pageDocs] = await Promise.all([
      baseQuery.limit(leaderCount).get(),
      baseQuery.offset(pageOffset).limit(pageSize + 1).get(),
    ]);
    const pageItems = pageDocs.docs.slice(0, pageSize).map((doc, index) => publicPlayer(doc, pageOffset + index + 1, userId));
    return res.status(200).json({
      league,
      page,
      pageSize,
      top: leaders.docs.map((doc, index) => publicPlayer(doc, index + 1, userId)),
      items: pageItems,
      hasMore: pageDocs.size > pageSize,
    });
  } catch (error) {
    return sendError(res, error);
  }
}
