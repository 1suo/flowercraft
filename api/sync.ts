import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/database.js';
import { ApiError, bodyObject, requireMethod, requireTelegramUser, sendError } from './_utils/http.js';
import { bumpUserRevision, createUserRecord, hasVisibleUserChange, normalizePhotoUrl, normalizeUsername, notificationWrite, rollUserRecord, sameUserSnapshotContent, userEnvelopeExtras, userSnapshot } from './_utils/users.js';
import { ECONOMY, VIP_USERNAMES } from './_utils/economy.js';
import { LINEAGE_OBJECT_ORIGIN, ownsLineageObject } from '../src/contracts/lineage.js';

const REFERRAL_INVITE_LIMIT = 100;

async function releaseExpiredReservations(userId: string, now: number) {
  const userRef = db.collection('users').doc(userId);
  const snapshot = await userRef.collection('growthReservations').where('status', '==', 'reserved').limit(50).get();
  const expired = snapshot.docs.filter((doc) => Number(doc.data().expiresAt) <= now);
  if (!expired.length) return;

  await db.runTransaction(async (tx) => {
    const userDoc = await tx.get(userRef);
    if (!userDoc.exists) return;
    const source = userDoc.data() || {};
    const user = rollUserRecord(source, now);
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
    if (hasVisibleUserChange(source, user, now)) bumpUserRevision(user);
    tx.set(userRef, user);
  });
}

function referralLink(code: string) {
  const bot = String(process.env.BOT_USERNAME || '').replace(/^@/, '');
  return bot ? `https://t.me/${bot}?start=${encodeURIComponent(code)}` : null;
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
    await releaseExpiredReservations(userId, now);
    const referralInviteQuery = await db.collection('users')
      .where('referredBy', '==', userId)
      .limit(REFERRAL_INVITE_LIMIT + 1)
      .get();
    const referralInviteDocs = referralInviteQuery.docs.slice(0, REFERRAL_INVITE_LIMIT);
    const observedReferralCount = referralInviteQuery.docs.length;
    const observedQualifiedReferralCount = referralInviteQuery.docs.filter(
      (doc) => Number(doc.data()?.acceptedGenerations) >= ECONOMY.qualifiedReferralGenerations,
    ).length;
    const qualifiedInviteDocs = referralInviteQuery.docs.filter(
      (doc) => Number(doc.data()?.acceptedGenerations) >= ECONOMY.qualifiedReferralGenerations,
    );
    const qualificationRefs = qualifiedInviteDocs.map((doc) => (
      userRef.collection('notifications').doc(`referral-qualified-${doc.id}`)
    ));

    const requestedReferral = String(body.referralCode || '').trim().toUpperCase().slice(0, 32);
    const referrerQuery = requestedReferral
      ? await db.collection('users').where('referralCode', '==', requestedReferral).limit(1).get()
      : null;
    const referrerRef = referrerQuery && !referrerQuery.empty ? referrerQuery.docs[0].ref : null;

    const stored = await db.runTransaction(async (tx) => {
      const [existingDoc, vipBindingDoc, qualificationDocs] = await Promise.all([
        tx.get(userRef),
        vipBindingRef ? tx.get(vipBindingRef) : Promise.resolve(null),
        Promise.all(qualificationRefs.map((ref) => tx.get(ref))),
      ]);
      const isNew = !existingDoc.exists;
      const existing = existingDoc.data() || {};
      const previousSyncAt = Number.isFinite(Number(existing.lastSync)) ? Number(existing.lastSync) : now;
      const previousSnapshot = isNew ? null : userSnapshot(existing, previousSyncAt);
      let user = isNew ? createUserRecord(telegram, now) : rollUserRecord(existing, now);
      const username = verifiedUsername;
      user.id = userId;
      user.telegramId = telegram.id;
      user.name = String(telegram.username || [telegram.first_name, telegram.last_name].filter(Boolean).join(' ') || user.name || 'Anonymous').slice(0, 64);
      user.username = username;
      user.photoUrl = normalizePhotoUrl(telegram.photo_url) || user.photoUrl || null;
      user.referralCount = Math.max(user.referralCount, observedReferralCount);
      user.qualifiedReferralCount = Math.max(user.qualifiedReferralCount, observedQualifiedReferralCount);
      qualificationDocs.forEach((qualificationDoc, index) => {
        if (qualificationDoc.exists) return;
        const invite = rollUserRecord(qualifiedInviteDocs[index].data() || {}, now);
        user.unreadNotifications += 1;
        notificationWrite(tx, db, userId, qualificationRefs[index].id, {
          type: 'referral',
          title: 'Referral qualified',
          message: `${invite.name} reached ${ECONOMY.qualifiedReferralGenerations} generations.`,
        }, now);
      });
      if (user.qualifiedReferralCount >= ECONOMY.licenseReferralCount && !user.license?.active) {
        user.license = { active: true, source: 'qualified-referrals', grantedAt: now };
        user.unreadNotifications += 1;
        notificationWrite(tx, db, userId, 'license-qualified-referrals', {
          type: 'license',
          title: 'License unlocked',
          message: `${ECONOMY.licenseReferralCount} qualified referrals unlocked the Edenica License.`,
        }, now);
      }

      const vipAuthorized = Boolean(vipBindingRef && (!vipBindingDoc?.exists || vipBindingDoc.data()?.userId === userId));
      if (vipAuthorized) {
        user.vipInviter = true;
        if (!user.license?.active) user.license = { active: true, source: 'vip-creator', grantedAt: now };
      }

      if (!user.referredBy && referrerRef && referrerRef.id !== userId) {
        const referrerDoc = await tx.get(referrerRef);
        if (referrerDoc.exists) {
          const referrer = rollUserRecord(referrerDoc.data() || {}, now);
          user.referredBy = referrerRef.id;
          referrer.referralCount = Math.max(0, Number(referrer.referralCount) || 0) + 1;
          referrer.unreadNotifications += 1;
          bumpUserRevision(referrer);
          notificationWrite(tx, db, referrerRef.id, `referral-joined-${userId}`, {
            type: 'referral',
            title: 'New referral',
            message: `${user.name} joined through your invite link.`,
          }, now);

          if (referrer.vipInviter) {
            user.license = { active: true, source: 'vip-invite', grantedAt: now };
            referrer.license = referrer.license?.active
              ? referrer.license
              : { active: true, source: 'vip-creator', grantedAt: now };
          }
          tx.set(referrerRef, referrer);
        }
      }

      user.lastSync = now;
      if (previousSnapshot && !sameUserSnapshotContent(previousSnapshot, userSnapshot(user, now))) {
        bumpUserRevision(user);
      }
      if (vipAuthorized && vipBindingRef && !vipBindingDoc?.exists) {
        tx.create(vipBindingRef, { username, userId, boundAt: now });
      }
      tx.set(userRef, user);
      return user;
    });

    const [lineageObjects, snapshot] = await Promise.all([
      userRef.collection('lineageObjects').where('origin', '==', LINEAGE_OBJECT_ORIGIN.ACQUIRED_COPY).limit(100).get(),
      Promise.resolve(userSnapshot(stored, now)),
    ]);
    return res.status(200).json({
      ...snapshot,
      ...userEnvelopeExtras(stored, now),
      acquiredNodeIds: lineageObjects.docs
        .filter((doc) => ownsLineageObject(doc.data(), userId, doc.id))
        .map((doc) => doc.id),
      referralInvites: referralInviteDocs.map((doc) => {
        const invite = rollUserRecord(doc.data() || {}, now);
        return {
          id: doc.id,
          name: invite.name,
          username: invite.username || null,
          photoUrl: invite.photoUrl,
          acceptedGenerations: invite.acceptedGenerations,
          qualified: invite.acceptedGenerations >= ECONOMY.qualifiedReferralGenerations,
        };
      }),
      referral: { ...snapshot.referral, link: referralLink(snapshot.referral.code) },
    });
  } catch (error) {
    if (error instanceof ApiError) return sendError(res, error);
    return sendError(res, error);
  }
}
