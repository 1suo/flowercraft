import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/firebase';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const snapshot = await db.collection('users')
      .orderBy('dnaPoints', 'desc')
      .limit(50)
      .get();

    const leaderboard = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: data.id,
        name: String(data.name || 'Anonymous').slice(0, 64),
        level: Number.isFinite(Number(data.level)) ? Number(data.level) : 1,
        dnaPoints: Number.isFinite(Number(data.dnaPoints)) ? Number(data.dnaPoints) : 0
      };
    });

    return res.status(200).json(leaderboard);
  } catch (error) {
    console.error('Leaderboard error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
