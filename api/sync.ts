import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/database.js';
import { bodyObject, requireMethod, requireTelegramUser, sendError } from './_utils/http.js';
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
import {
  parseReferralCode,
  REFERRAL_REWARD_INVITEE_STONE,
  REFERRAL_REWARD_INVITER_STONE,
} from '../src/contracts/userState.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    requireMethod(req, 'POST');
    const telegram = requireTelegramUser(req);
    const body = bodyObject(req);
    const requestedInviterId = parseReferralCode(body.startParam ?? body.inviterCode);
    const userId = String(telegram.id);
    const now = Date.now();

    const userRef = db.collection('users').doc(userId);
    const sanctuaryRef = userRef.collection('sanctuary').doc('state');

    const [storedUser, sanctuaryDoc] = await Promise.all([
      db.runTransaction(async (tx) => {
        const doc = await tx.get(userRef);
        const source = doc.exists ? (doc.data() || {}) : null;
        const isFresh = !doc.exists;
        const next = isFresh ? createUserRecord(telegram, now) : rollUserRecord(source || {}, now);

        next.id = userId;
        next.telegramId = telegram.id;
        const username = normalizeUsername(telegram.username);
        const fullName = [telegram.first_name, telegram.last_name].filter(Boolean).join(' ');
        next.name = String(username || fullName || next.name || 'Royal Gardener').slice(0, 64);
        next.username = username;
        next.photoUrl = normalizePhotoUrl(telegram.photo_url);

        let boundReferral = false;
        if (!next.invitedBy && requestedInviterId && requestedInviterId !== userId) {
          const inviterRef = db.collection('users').doc(requestedInviterId);
          const referralRef = inviterRef.collection('referrals').doc(userId);
          const [inviterDoc, referralDoc] = await Promise.all([
            tx.get(inviterRef),
            tx.get(referralRef),
          ]);
          if (inviterDoc.exists && !referralDoc.exists) {
            const inviter = rollUserRecord(inviterDoc.data() || {}, now);
            inviter.invitedCount += 1;
            inviter.purchasedStone += REFERRAL_REWARD_INVITER_STONE;
            bumpUserRevision(inviter, now);
            tx.set(inviterRef, inviter);
            tx.create(referralRef, {
              inviteeId: userId,
              inviterId: requestedInviterId,
              inviterRewardStone: REFERRAL_REWARD_INVITER_STONE,
              inviteeRewardStone: REFERRAL_REWARD_INVITEE_STONE,
              createdAt: now,
            });
            next.invitedBy = requestedInviterId;
            next.purchasedStone += REFERRAL_REWARD_INVITEE_STONE;
            boundReferral = true;
          }
        }

        if (isFresh || boundReferral || hasVisibleUserChange(source || {}, next, now)) {
          if (!isFresh) bumpUserRevision(next, now);
          tx.set(userRef, next);
        }
        return next;
      }),
      sanctuaryRef.get(),
    ]);

    return res.status(200).json({
      user: userSnapshot(storedUser, now),
      sanctuary: sanctuaryDoc.exists ? normalizeSanctuaryRecord(sanctuaryDoc.data()) : null,
      botUsername: String(process.env.BOT_USERNAME || '').replace(/^@/, '').trim(),
    });
  } catch (error) {
    return sendError(res, error);
  }
}
