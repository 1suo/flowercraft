import { VercelRequest, VercelResponse } from '@vercel/node';
import { db, DocumentSnapshot } from './_utils/database.js';
import { ECONOMY, growthRefillCost, resourceLimits, utcDayKey } from './_utils/economy.js';
import { ApiError, asInteger, asString, bodyObject, requireMethod, requireTelegramUser, sendError } from './_utils/http.js';
import {
  applyAcceptedGeneration,
  bumpUserRevision,
  hasVisibleUserChange,
  notificationWrite,
  PendingNotification,
  rollUserRecord,
  spendCoins,
  taskSnapshot,
  userSnapshot,
} from './_utils/users.js';
import { compositionChainLink, ownsLineageObject } from '../src/contracts/lineage.js';
import { ONBOARDING_TIP_IDS, normalizeOnboardingRecord } from '../src/contracts/onboarding.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    requireMethod(req, 'POST');
    const telegram = requireTelegramUser(req);
    const body = bodyObject(req);
    const action = asString(body.action, 'action', 32);
    const requestId = asString(body.requestId, 'request_id', 80).replace(/[^a-zA-Z0-9_-]/g, '_');
    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
    const now = Date.now();
    const userId = String(telegram.id);
    const userRef = db.collection('users').doc(userId);
    const refillReservationCandidates = action === 'refillGrowth'
      ? (await userRef.collection('growthReservations').where('status', '==', 'reserved').limit(50).get()).docs
      : [];
    const mintedNodeId = action === 'recordMint' ? asString(payload.nodeId, 'node_id', 80) : null;
    const mintedContextId = action === 'recordMint' ? asString(payload.contextId, 'context_id', 80) : null;
    const mintedTonDnaId = action === 'recordMint' ? asInteger(payload.tonDnaId, 0, Number.MAX_SAFE_INTEGER) : null;
    const gardenContextId = action === 'collectGarden' ? asString(payload.contextId, 'context_id', 64).toLowerCase() : null;
    if (gardenContextId && !/^[0-9a-f]{64}$/.test(gardenContextId)) {
      throw new ApiError(400, 'invalid_context_id', 'Chemical context identity is invalid');
    }
    const claimedTaskId = action === 'claimTask' ? asString(payload.taskId, 'task_id', 80) : null;
    const eventKey = mintedNodeId
      ? `mint-${mintedNodeId}-${mintedContextId}`
      : claimedTaskId
        ? `task-${claimedTaskId}`
        : action === 'claimDaily'
          ? `daily-${utcDayKey(now)}`
          : requestId;
    const eventRef = db.collection('gameEvents').doc(`${userId}_${eventKey}`);
    const result = await db.runTransaction(async (tx) => {
      const [eventDoc, userDoc] = await Promise.all([tx.get(eventRef), tx.get(userRef)]);
      if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
      const source = userDoc.data() || {};
      let user = rollUserRecord(source, now);
      if (eventDoc.exists) {
        if (hasVisibleUserChange(source, user, now)) {
          bumpUserRevision(user);
          tx.set(userRef, user);
        }
        return { user, result: eventDoc.data()?.result || { repeated: true } };
      }

      let reservationDoc: DocumentSnapshot | null = null;
      let referrerDoc: DocumentSnapshot | null = null;
      let referralQualificationDoc: DocumentSnapshot | null = null;
      let gardenDoc: DocumentSnapshot | null = null;
      let mintedObjectDoc: DocumentSnapshot | null = null;
      let refillReservationDocs: DocumentSnapshot[] = [];
      if (action === 'commitGrowth') {
        const reservationId = asString(payload.reservationId, 'reservation_id', 80);
        reservationDoc = await tx.get(userRef.collection('growthReservations').doc(reservationId));
      }
      if (action === 'refillGrowth' && refillReservationCandidates.length) {
        refillReservationDocs = await Promise.all(refillReservationCandidates.map((reservation) => tx.get(reservation.ref)));
      }
      if (action === 'acceptMutation' && user.referredBy) {
        const referrerRef = db.collection('users').doc(String(user.referredBy));
        [referrerDoc, referralQualificationDoc] = await Promise.all([
          tx.get(referrerRef),
          tx.get(referrerRef.collection('notifications').doc(`referral-qualified-${userId}`)),
        ]);
      }
      if (action === 'collectGarden') {
        const nodeId = asString(payload.nodeId, 'node_id', 80);
        gardenDoc = await tx.get(userRef.collection('garden').doc(nodeId));
      }
      if (mintedNodeId) mintedObjectDoc = await tx.get(userRef.collection('lineageObjects').doc(mintedNodeId));

      const notifications: PendingNotification[] = [];
      let actionResult: Record<string, any> = {};
      const limits = resourceLimits(Boolean(user.license?.active));

      switch (action) {
        case 'claimDaily': {
          const day = utcDayKey(now);
          if (user.dailyBonusDay === day) throw new ApiError(409, 'daily_already_claimed', 'Daily coins already claimed');
          user.dailyBonusDay = day;
          user.coins += ECONOMY.dailyCoins;
          actionResult = { coins: ECONOMY.dailyCoins };
          break;
        }
        case 'reserveGrowth': {
          const requestedCells = asInteger(payload.requestedCells, 1, limits.growthCells);
          const remaining = Math.max(0, limits.growthCells - user.growth.usedCells - user.growth.reservedCells);
          if (!remaining) throw new ApiError(409, 'growth_empty', 'Growth energy is empty');
          const allowedCells = Math.min(requestedCells, remaining);
          const reservationId = requestId;
          user.growth.reservedCells += allowedCells;
          tx.create(userRef.collection('growthReservations').doc(reservationId), {
            id: reservationId,
            requestedCells,
            allowedCells,
            status: 'reserved',
            createdAt: now,
            expiresAt: now + ECONOMY.growthReservationMs,
          });
          actionResult = { reservationId, allowedCells, expiresAt: now + ECONOMY.growthReservationMs };
          break;
        }
        case 'commitGrowth': {
          if (!reservationDoc?.exists || reservationDoc.data()?.status !== 'reserved') {
            throw new ApiError(409, 'invalid_reservation', 'Growth reservation is unavailable');
          }
          const reservation = reservationDoc.data() || {};
          if (Number(reservation.expiresAt) < now) throw new ApiError(409, 'reservation_expired', 'Growth reservation expired');
          const allowedCells = Math.max(0, Number(reservation.allowedCells) || 0);
          const actualCells = asInteger(payload.actualCells, 0, allowedCells, 0);
          user.growth.reservedCells = Math.max(0, user.growth.reservedCells - allowedCells);
          user.growth.usedCells = Math.min(limits.growthCells, user.growth.usedCells + actualCells);
          user.taskProgress.maxAge = Math.max(user.taskProgress.maxAge || 0, asInteger(payload.age, 0, 1_000_000, 0));
          user.taskProgress.maxCells = Math.max(user.taskProgress.maxCells || 0, asInteger(payload.cellCount, 0, 1_000_000, 0));
          tx.update(reservationDoc.ref, { status: 'committed', actualCells, committedAt: now });
          actionResult = { actualCells, releasedCells: allowedCells - actualCells };
          break;
        }
        case 'refillGrowth': {
          let recoveredReservedCells = 0;
          for (const reservationDoc of refillReservationDocs) {
            const reservation = reservationDoc.data() || {};
            if (reservation.status !== 'reserved') continue;
            if (Number(reservation.createdAt) < Number(user.growth.windowStartedAt)) continue;
            const allowedCells = Math.max(0, Number(reservation.allowedCells) || 0);
            recoveredReservedCells += allowedCells;
            tx.update(reservationDoc.ref, {
              status: 'settled_by_refill',
              actualCells: allowedCells,
              settledAt: now,
            });
          }
          const unsettledReservedCells = Math.max(0, user.growth.reservedCells - recoveredReservedCells);
          if (unsettledReservedCells) {
            throw new ApiError(409, 'growth_reserved', 'Growth reservation changed; retry refill');
          }
          const consumedCells = Math.min(limits.growthCells, Math.max(0, user.growth.usedCells) + recoveredReservedCells);
          if (!consumedCells) throw new ApiError(409, 'growth_full', 'Growth energy is already full');
          const cost = growthRefillCost(consumedCells);
          if (!spendCoins(user, cost)) throw new ApiError(409, 'insufficient_coins', 'Not enough coins to refill growth');
          user.growth = { windowStartedAt: now, usedCells: 0, reservedCells: 0 };
          actionResult = { cost, recoveredReservedCells };
          break;
        }
        case 'acceptMutation': {
          if (user.seeds.used >= limits.seeds) throw new ApiError(409, 'seeds_empty', 'No mutation seeds remain today');
          const referrerSource = referrerDoc?.exists ? referrerDoc.data() || {} : null;
          const accepted = applyAcceptedGeneration(user, userId, referrerSource, now, {
            referralAlreadyQualified: Boolean(referralQualificationDoc?.exists),
          });
          notifications.push(...accepted.notifications);
          if (accepted.referrer && referrerDoc?.exists
            && hasVisibleUserChange(referrerSource || {}, accepted.referrer, now)) {
            bumpUserRevision(accepted.referrer);
            tx.set(referrerDoc.ref, accepted.referrer);
          }
          actionResult = { generation: user.acceptedGenerations, rewardCoins: accepted.rewardCoins };
          break;
        }
        case 'collectGarden': {
          if (!gardenDoc?.exists) throw new ApiError(404, 'garden_flower_not_found', 'Garden flower not found');
          const garden = gardenDoc.data() || {};
          if (String(garden.contextId || '') !== gardenContextId) {
            throw new ApiError(409, 'garden_composition_changed', 'The Garden placement now references another chemical context');
          }
          const pollenActive = garden.tonDnaId !== null && garden.tonDnaId !== undefined;
          const pollen = pollenActive ? Math.max(0, Math.floor(Number(garden.pendingPollen) || 0)) : 0;
          const pendingSeeds = Math.max(0, Math.floor(Number(garden.pendingSeeds) || 0));
          const seedCapacity = Math.max(0, user.seeds.used);
          const seeds = Math.min(pendingSeeds, seedCapacity);
          const discardedPollen = pollenActive ? 0 : Math.max(0, Math.floor(Number(garden.pendingPollen) || 0));
          if (!pollen && !seeds && !discardedPollen) throw new ApiError(409, 'garden_harvest_empty', 'No Garden resources are ready');
          user.pollen += pollen;
          user.seeds.used -= seeds;
          const gardenSpecimen = garden.gardenSpecimen?.biology ? {
            ...garden.gardenSpecimen,
            biology: {
              ...garden.gardenSpecimen.biology,
              particles: [],
              seeds: [],
            },
          } : garden.gardenSpecimen;
          tx.update(gardenDoc.ref, {
            pendingPollen: 0,
            pendingSeeds: pendingSeeds - seeds,
            gardenSpecimen,
            lastCollectedAt: now,
            updatedAt: now,
          });
          actionResult = { nodeId: gardenDoc.id, pollen, seeds, pendingSeeds: pendingSeeds - seeds };
          break;
        }
        case 'recordMint': {
          const lineageObject = mintedObjectDoc?.data() || null;
          const chainLink = compositionChainLink(lineageObject, mintedContextId);
          if (!mintedObjectDoc?.exists || !ownsLineageObject(lineageObject, userId, mintedNodeId)
            || chainLink?.tonDnaId !== mintedTonDnaId) {
            throw new ApiError(409, 'mint_not_confirmed', 'The exact workspace composition is not confirmed on TON');
          }
          if (String(chainLink.mintedByUserId || '') !== userId) {
            throw new ApiError(403, 'mint_creator_required', 'Only the authenticated minter records this mint');
          }
          user.mintedLineages += 1;
          user.taskProgress.mintedLineages = user.mintedLineages;
          actionResult = { mintedLineages: user.mintedLineages };
          break;
        }
        case 'claimTask': {
          const task = taskSnapshot(user).current;
          if (!task) throw new ApiError(409, 'tasks_complete', 'All launch tasks are complete');
          if (task.id !== claimedTaskId) throw new ApiError(409, 'task_changed', 'The active task changed; refresh before claiming');
          const progress = Math.max(0, Number(user.taskProgress?.[task.metric]) || 0);
          if (progress < task.target) throw new ApiError(409, 'task_incomplete', 'Current task is not complete');
          user.coins += task.rewardCoins;
          user.claimedTaskIds = [...new Set([...(user.claimedTaskIds || []), task.id])];
          notifications.push({
            userId,
            id: `task-${task.id}`,
            type: 'task',
            title: 'Task claimed',
            message: `${task.title}: +${task.rewardCoins} coins.`,
          });
          actionResult = { taskId: task.id, rewardCoins: task.rewardCoins };
          break;
        }
        case 'updateOnboarding': {
          const operation = asString(payload.operation, 'operation', 16);
          const current = normalizeOnboardingRecord(user.onboarding, user.taskProgress, now);
          if (operation === 'skip') {
            user.onboarding = current.stage === 'complete' ? current : { ...current, status: 'skipped' };
          } else if (operation === 'dismiss') {
            const tipId = asString(payload.tipId, 'tip_id', 40);
            if (!ONBOARDING_TIP_IDS.includes(tipId)) {
              throw new ApiError(400, 'invalid_onboarding_tip', 'Onboarding tip is invalid');
            }
            user.onboarding = {
              ...current,
              dismissedTipIds: [...new Set([...current.dismissedTipIds, tipId])],
            };
          } else if (operation === 'replay') {
            user.onboarding = {
              ...current,
              status: current.stage === 'complete' ? 'complete' : 'active',
              dismissedTipIds: [],
            };
          } else {
            throw new ApiError(400, 'invalid_onboarding_operation', 'Onboarding operation is invalid');
          }
          actionResult = { operation };
          break;
        }
        default:
          throw new ApiError(400, 'invalid_action', 'Unknown game action');
      }

      const ownNotifications = notifications.filter((item) => item.userId === userId).length;
      user.unreadNotifications += ownNotifications;
      bumpUserRevision(user);
      tx.set(userRef, user);
      for (const notification of notifications) {
        notificationWrite(tx, db, notification.userId, notification.id, notification, now);
      }
      tx.create(eventRef, { userId, action, requestId, result: actionResult, createdAt: now });
      return { user, result: actionResult };
    });

    return res.status(200).json({ user: userSnapshot(result.user, now), result: result.result });
  } catch (error) {
    return sendError(res, error);
  }
}
