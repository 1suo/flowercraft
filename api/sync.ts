import { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyTelegramInitData } from './_utils/auth';
import { db } from './_utils/firebase';

const MAX_LEVEL = 100;
const MAX_DNA_POINTS = 1_000_000;

function sanitizeStats(stats: any) {
  if (!stats || typeof stats !== 'object') return null;
  const level = Number(stats.level);
  const dnaPoints = Number(stats.dnaPoints);
  return {
    level: Number.isFinite(level) ? Math.max(1, Math.min(MAX_LEVEL, Math.floor(level))) : 1,
    dnaPoints: Number.isFinite(dnaPoints) ? Math.max(0, Math.min(MAX_DNA_POINTS, Math.floor(dnaPoints))) : 0,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const initData = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!initData) {
    return res.status(401).json({ error: 'Missing authorization' });
  }

  const user = verifyTelegramInitData(initData);
  if (!user) {
    return res.status(401).json({ error: 'Invalid authorization' });
  }

  const { stats, referralCode } = req.body;
  const safeStats = sanitizeStats(stats);
  const userRef = db.collection('users').doc(user.id.toString());
  
  try {
    const doc = await userRef.get();
    let userData = doc.exists ? doc.data() : null;

    if (!userData) {
      // New user
      userData = {
        id: user.id,
        name: user.username || user.first_name,
        level: safeStats?.level || 1,
        dnaPoints: safeStats?.dnaPoints || 0,
        referralCode: Math.random().toString(36).substring(2, 10).toUpperCase(),
        referredBy: referralCode || null,
        createdAt: new Date(),
        lastSync: new Date()
      };
      await userRef.set(userData);

      // If referred, update referrer stats (simplified)
      if (referralCode) {
        const referrers = await db.collection('users').where('referralCode', '==', referralCode).limit(1).get();
        if (!referrers.empty) {
          const referrerDoc = referrers.docs[0];
          await db.runTransaction(async (tx) => {
            const freshReferrer = await tx.get(referrerDoc.ref);
            tx.update(referrerDoc.ref, {
              referralCount: (freshReferrer.data()?.referralCount || 0) + 1
            });
          });
        }
      }
    } else {
      // Update existing user
      const updates: any = {
        lastSync: new Date()
      };
      if (safeStats) {
        if (safeStats.level > (userData.level || 0)) updates.level = safeStats.level;
        if (safeStats.dnaPoints > (userData.dnaPoints || 0)) updates.dnaPoints = safeStats.dnaPoints;
      }
      await userRef.update(updates);
      userData = { ...userData, ...updates };
    }

    return res.status(200).json(userData);
  } catch (error) {
    console.error('Sync error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
