import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/database.js';
import { ApiError, bodyObject, requireMethod, requireTelegramUser, sendError } from './_utils/http.js';
import { createUserRecord, normalizePhotoUrl, normalizeUsername, notificationWrite, rollUserRecord, userSnapshot } from './_utils/users.js';
import { VIP_USERNAMES } from './_utils/economy.js';

async function releaseExpiredReservations(userId: string, now: number) {
  const userRef = db.collection('users').doc(userId);
  const snapshot = await userRef.collection('growthReservations').where('status', '==', 'reserved').limit(50).get();
  const expired = snapshot.docs.filter((doc) => Number(doc.data().expiresAt) <= now);
  if (!expired.length) return;

  await db.runTransaction(async (tx) => {
    const userDoc = await tx.get(userRef);
    if (!userDoc.exists) return;
    const user = rollUserRecord(userDoc.data() || {}, now);
    const freshReservations = await Promise.all(expired.map((reservation) => tx.get(reservation.ref)));
    let released = 0;
    for (let index = 0; index < expired.length; index += 1) {
      const reservation = expired[index];
      const fresh = freshReservations[index];
      if (fresh.data()?.status !== 'reserved' || Number(fresh.data()?.expiresAt) > now) continue;
      released += Math.max(0, Number(fresh.data()?.allowedCells) || 0);
      tx.update(reservation.ref, { status: 'expired', releasedAt: now });
    }
    user.growth.reservedCells = Math.max(0, user.growth.reservedCells - released);
    tx.set(userRef, user);
  });
}

function referralLink(code: string) {
  const bot = String(process.env.BOT_USERNAME || '').replace(/^@/, '');
  const app = String(process.env.TELEGRAM_APP_SHORT_NAME || 'flowercraft');
  return bot ? `https://t.me/${bot}/${app}?startapp=${encodeURIComponent(code)}` : null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    requireMethod(req, 'POST');
    const telegram = requireTelegramUser(req);
    const body = bodyObject(req);
    const now = Date.now();
    const userId = String(telegram.id);
    const userRef = db.collection('users').doc(userId);
    const verifiedUsername = normalizeUsername(telegram.username);
    const vipBindingRef = VIP_USERNAMES.has(verifiedUsername)
      ? db.collection('system').doc('vipInviters').collection('bindings').doc(verifiedUsername)
      : null;
    console.info('sync_stage', { stage: 'authenticated', userId });
    await releaseExpiredReservations(userId, now);
    console.info('sync_stage', { stage: 'reservations_released', userId });

    const requestedReferral = String(body.referralCode || '').trim().toUpperCase().slice(0, 32);
    const referrerQuery = requestedReferral
      ? await db.collection('users').where('referralCode', '==', requestedReferral).limit(1).get()
      : null;
    console.info('sync_stage', { stage: 'referral_resolved', userId });
    const referrerRef = referrerQuery && !referrerQuery.empty ? referrerQuery.docs[0].ref : null;

    const stored = await db.runTransaction(async (tx) => {
      console.info('sync_stage', { stage: 'transaction_started', userId });
      const existingDoc = await tx.get(userRef);
      console.info('sync_stage', { stage: 'user_loaded', userId, exists: existingDoc.exists });
      const vipBindingDoc = vipBindingRef ? await tx.get(vipBindingRef) : null;
      const isNew = !existingDoc.exists;
      let user = isNew ? createUserRecord(telegram, now) : rollUserRecord(existingDoc.data() || {}, now);
      console.info('sync_stage', { stage: 'user_normalized', userId, isNew });
      const username = verifiedUsername;
      user.name = String(telegram.username || [telegram.first_name, telegram.last_name].filter(Boolean).join(' ') || user.name || 'Anonymous').slice(0, 64);
      user.username = username;
      user.photoUrl = normalizePhotoUrl(telegram.photo_url) || user.photoUrl || null;

      const vipAuthorized = Boolean(vipBindingRef && (!vipBindingDoc?.exists || vipBindingDoc.data()?.userId === userId));
      if (vipAuthorized) {
        user.vipInviter = true;
        if (!user.premium?.active) user.premium = { active: true, source: 'vip-creator', grantedAt: now };
      }

      if (isNew && referrerRef && referrerRef.id !== userId) {
        const referrerDoc = await tx.get(referrerRef);
        if (referrerDoc.exists) {
          const referrer = rollUserRecord(referrerDoc.data() || {}, now);
          user.referredBy = referrerRef.id;
          referrer.referralCount = Math.max(0, Number(referrer.referralCount) || 0) + 1;
          referrer.unreadNotifications += 1;
          notificationWrite(tx, db, referrerRef.id, `referral-joined-${userId}`, {
            type: 'referral',
            title: 'New referral',
            message: `${user.name} joined through your invite link.`,
          }, now);

          if (referrer.vipInviter) {
            user.premium = { active: true, source: 'vip-invite', grantedAt: now };
            referrer.premium = referrer.premium?.active
              ? referrer.premium
              : { active: true, source: 'vip-creator', grantedAt: now };
          }
          tx.set(referrerRef, referrer);
        }
      }

      user.lastSync = now;
      if (vipAuthorized && vipBindingRef && !vipBindingDoc?.exists) {
        tx.create(vipBindingRef, { username, userId, boundAt: now });
      }
      tx.set(userRef, user);
      console.info('sync_stage', { stage: 'user_write_queued', userId });
      return user;
    });
    console.info('sync_stage', { stage: 'user_stored', userId });

    const [entitlements, snapshot] = await Promise.all([
      userRef.collection('entitlements').orderBy('acquiredAt', 'desc').limit(100).get(),
      Promise.resolve(userSnapshot(stored, now)),
    ]);
    console.info('sync_stage', { stage: 'snapshot_ready', userId });
    return res.status(200).json({
      ...snapshot,
      acquiredNodeIds: entitlements.docs.map((doc) => doc.id),
      referral: { ...snapshot.referral, link: referralLink(snapshot.referral.code) },
    });
  } catch (error) {
    if (error instanceof ApiError) return sendError(res, error);
    return sendError(res, error);
  }
}
