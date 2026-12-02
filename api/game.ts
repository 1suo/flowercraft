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
  userEnvelopeExtras,
  userSnapshot,
} from './_utils/users.js';
import { compositionChainLink, ownsLineageObject } from '../src/contracts/lineage.js';
import { ONBOARDING_TIP_IDS, normalizeOnboardingRecord } from '../src/contracts/onboarding.js';
import { normalizeDailyQuestState, projectDailyQuests } from '../src/contracts/progression.js';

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
    const claimedDailyQuestId = action === 'claimDailyQuest' ? asString(payload.questId, 'quest_id', 64) : null;
    const eventKey = mintedNodeId
      ? `mint-${mintedNodeId}-${mintedContextId}`
      : claimedTaskId
        ? `task-${claimedTaskId}`
        : action === 'claimDaily'
          ? `daily-${utcDayKey(now)}`
          : claimedDailyQuestId
            ? `daily-quest-${utcDayKey(now)}-${claimedDailyQuestId}`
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
          const hasFlowerStats = Boolean(
            payload.flowerStats && typeof payload.flowerStats === 'object' && !Array.isArray(payload.flowerStats),
          );
          if (payload.flowerStats !== undefined && !hasFlowerStats) {
            throw new ApiError(400, 'invalid_flower_stats', 'Flower stats must be an object');
          }
          const stats = hasFlowerStats ? payload.flowerStats : payload;
          if (payload.actualCells !== undefined && payload.actualCells !== null) {
            const rawActual = Number(payload.actualCells);
            if (!Number.isFinite(rawActual) || rawActual < 0) {
              throw new ApiError(400, 'invalid_flower_stats', 'actualCells cannot be negative');
            }
          }
          const actualCells = asInteger(payload.actualCells, 0, allowedCells, 0);
          let ageDeltaValue: number | null = null;
          if (stats.ageDelta !== undefined && stats.ageDelta !== null) {
            const rawAgeDelta = Number(stats.ageDelta);
            if (!Number.isFinite(rawAgeDelta) || rawAgeDelta < 0 || rawAgeDelta > 64) {
              throw new ApiError(400, 'invalid_flower_stats', 'Flower ageDelta must be between 0 and 64');
            }
            ageDeltaValue = Math.floor(rawAgeDelta);
          }
          let reportedAge = 0;
          if (stats.age !== undefined && stats.age !== null) {
            const rawAge = Number(stats.age);
            if (!Number.isFinite(rawAge) || rawAge < 0 || rawAge > 1_000_000) {
              throw new ApiError(400, 'invalid_flower_stats', 'Flower age is invalid');
            }
            reportedAge = Math.floor(rawAge);
          }
          let reportedCellCount = 0;
          if (stats.cellCount !== undefined && stats.cellCount !== null) {
            const rawCellCount = Number(stats.cellCount);
            if (!Number.isFinite(rawCellCount) || rawCellCount < 0 || rawCellCount > 2500) {
              throw new ApiError(400, 'invalid_flower_stats', 'Flower cellCount must be between 1 and 2500');
            }
            if (rawCellCount < 1 && (hasFlowerStats || actualCells > 0 || reportedAge > 0 || payload.actualCells === undefined)) {
              throw new ApiError(400, 'invalid_flower_stats', 'Flower cellCount must be between 1 and 2500');
            }
            reportedCellCount = Math.floor(rawCellCount);
          } else if (hasFlowerStats) {
            throw new ApiError(400, 'invalid_flower_stats', 'Flower cellCount must be between 1 and 2500');
          }
          if (stats.generation !== undefined && stats.generation !== null) {
            const rawGeneration = Number(stats.generation);
            if (!Number.isFinite(rawGeneration) || rawGeneration < 0) {
              throw new ApiError(400, 'invalid_flower_stats', 'Flower generation cannot be negative');
            }
          }
          if (stats.chemicalCount !== undefined && stats.chemicalCount !== null) {
            const rawChemicalCount = Number(stats.chemicalCount);
            if (!Number.isFinite(rawChemicalCount) || rawChemicalCount < 0 || rawChemicalCount > 256) {
              throw new ApiError(400, 'invalid_flower_stats', 'Flower chemicalCount must be between 0 and 256');
            }
          }
          const rawPollenDelta = stats.pollenDelta ?? payload.pollenDelta;
          if (rawPollenDelta !== undefined && rawPollenDelta !== null) {
            const numPollen = Number(rawPollenDelta);
            if (!Number.isFinite(numPollen) || numPollen < 0) {
              throw new ApiError(400, 'invalid_flower_stats', 'Flower pollenDelta cannot be negative');
            }
          }
          const boundedCellCount = stats.cellCount !== undefined && stats.cellCount !== null
            ? reportedCellCount
            : Math.min(2500, Math.max(0, actualCells));
          const elapsedMs = Math.max(1_000, now - Math.max(0, Number(reservation.createdAt) || now));
          const elapsedSteps = Math.min(64, Math.max(1, Math.floor(elapsedMs / 1_000)));
          const effectiveAgeDelta = ageDeltaValue !== null
            ? ageDeltaValue
            : Math.min(64, Math.max(0, reportedAge > 0 ? reportedAge : Math.ceil(actualCells / 4)));
          const maxPollenDelta = Math.min(25, Math.max(0, Math.min(
            Math.ceil(boundedCellCount / 100) + Math.floor(Math.min(effectiveAgeDelta, elapsedSteps) / 4),
            25,
          )));
          const pollenDelta = rawPollenDelta !== undefined && rawPollenDelta !== null
            ? Math.min(Math.floor(Number(rawPollenDelta)), maxPollenDelta)
            : 0;

          user.growth.reservedCells = Math.max(0, user.growth.reservedCells - allowedCells);
          user.growth.usedCells = Math.min(limits.growthCells, user.growth.usedCells + actualCells);
          const previousMaxAge = Math.max(0, Number(user.taskProgress.maxAge) || 0);
          const maxAgeStep = ageDeltaValue !== null ? ageDeltaValue : 64;
          const boundedAge = Math.min(reportedAge, previousMaxAge + maxAgeStep);
          user.taskProgress.maxAge = Math.max(previousMaxAge, boundedAge);
          const previousMaxCells = Math.max(0, Number(user.taskProgress.maxCells) || 0);
          const boundedCells = Math.min(boundedCellCount, previousMaxCells + Math.max(actualCells, 16));
          user.taskProgress.maxCells = Math.max(previousMaxCells, boundedCells);
          user.totalGrowthCells = Math.max(0, Number(user.totalGrowthCells) || 0) + actualCells;
          tx.update(reservationDoc.ref, { status: 'committed', actualCells, pollenDelta, committedAt: now });
          actionResult = { actualCells, releasedCells: allowedCells - actualCells, pollenDelta };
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
          user.totalGardenHarvests = Math.max(0, Number(user.totalGardenHarvests) || 0) + 1;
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
        case 'claimDailyQuest': {
          const quests = projectDailyQuests(user, now);
          const quest = quests.find((item) => item.id === claimedDailyQuestId);
          if (!quest) throw new ApiError(400, 'invalid_daily_quest', 'Daily quest is invalid');
          if (quest.claimed) throw new ApiError(409, 'daily_quest_already_claimed', 'Daily quest already claimed today');
          if (!quest.claimable) throw new ApiError(409, 'daily_quest_incomplete', 'Daily quest is not complete yet');
          user.coins += quest.rewardCoins;
          const currentQuestState = normalizeDailyQuestState(user, now);
          user.dailyQuestState = {
            ...currentQuestState,
            claimedIds: [...new Set([...currentQuestState.claimedIds, quest.id])],
          };
          notifications.push({
            userId,
            id: `daily-quest-${utcDayKey(now)}-${quest.id}`,
            type: 'task',
            title: 'Daily quest claimed',
            message: `${quest.title}: +${quest.rewardCoins} coins.`,
          });
          actionResult = { questId: quest.id, rewardCoins: quest.rewardCoins };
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

    return res.status(200).json({
      user: userSnapshot(result.user, now),
      ...userEnvelopeExtras(result.user, now),
      result: result.result,
    });
  } catch (error) {
    return sendError(res, error);
  }
}
