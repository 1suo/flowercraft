import { canonicalTonAddress } from './tonAddress.js';
import { ECONOMY, growthRefillCost, resourceLimits } from './economy.js';
import {
  LAUNCH_TASKS,
  LAUNCH_TASK_VERSION,
  leagueForPollen,
  projectTaskState,
} from './progression.js';
import { ONBOARDING_TIP_IDS, ONBOARDING_VERSION } from './onboarding.js';

export function snapshotRevision(snapshot) {
  const revision = Number(snapshot?.stateRevision);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
}

const record = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const integer = (value) => Number.isSafeInteger(value) && value >= 0;
const nullableString = (value) => value === null || typeof value === 'string';
const exactFields = (value, fields) => record(value)
  && Object.keys(value).length === fields.length
  && fields.every((field) => Object.prototype.hasOwnProperty.call(value, field));
const numericFields = (value, fields) => record(value) && fields.every((field) => integer(value[field]));
const taskEntry = (value) => record(value)
  && typeof value.id === 'string' && Boolean(value.id)
  && typeof value.title === 'string' && Boolean(value.title);
const currentTask = (value) => taskEntry(value)
  && typeof value.metric === 'string' && Boolean(value.metric)
  && numericFields(value, ['target', 'rewardCoins', 'progress'])
  && typeof value.claimable === 'boolean';
const validTaskState = (task) => {
  if (!exactFields(task, ['version', 'complete', 'index', 'claimedTaskIds', 'current', 'upcoming'])
    || task.version !== LAUNCH_TASK_VERSION
    || typeof task.complete !== 'boolean'
    || !integer(task.index)
    || !Array.isArray(task.claimedTaskIds)
    || !Array.isArray(task.upcoming)) return false;
  const projected = projectTaskState(
    task.claimedTaskIds,
    task.current ? { [task.current.metric]: task.current.progress } : {},
  );
  if (task.complete) return sameUserSnapshotContent(task, projected);
  if (!currentTask(task.current)) return false;
  return sameUserSnapshotContent(task, projected);
};

const validOnboardingState = (onboarding, acceptedGenerations) => {
  const allowedStages = ['grow', 'mutate', 'generation-2', 'generation-3', 'complete'];
  const allowedStatuses = ['active', 'skipped', 'complete'];
  if (!exactFields(onboarding, ['version', 'status', 'stage', 'dismissedTipIds', 'completedAt'])
    || onboarding.version !== ONBOARDING_VERSION
    || !allowedStatuses.includes(onboarding.status)
    || !allowedStages.includes(onboarding.stage)
    || !Array.isArray(onboarding.dismissedTipIds)
    || new Set(onboarding.dismissedTipIds).size !== onboarding.dismissedTipIds.length
    || onboarding.dismissedTipIds.some((id) => !ONBOARDING_TIP_IDS.includes(id))
    || !(onboarding.completedAt === null || integer(onboarding.completedAt))) return false;
  const accepted = Math.max(0, Number(acceptedGenerations) || 0);
  const expectedStage = accepted >= 3
    ? 'complete'
    : accepted === 2 ? 'generation-3' : accepted === 1 ? 'generation-2' : null;
  if ((expectedStage && onboarding.stage !== expectedStage)
    || (!expectedStage && !['grow', 'mutate'].includes(onboarding.stage))) return false;
  return onboarding.stage === 'complete'
    ? onboarding.status === 'complete' && onboarding.completedAt > 0
    : onboarding.status !== 'complete' && onboarding.completedAt === null;
};

/** Validate the complete, revisioned server-owned user state. */
export function isCompleteUserSnapshot(snapshot) {
  const limits = resourceLimits(Boolean(snapshot?.license?.active));
  if (!exactFields(snapshot, ['id', 'name', 'username', 'photoUrl', 'stateRevision', 'license', 'coins', 'pollen', 'growth', 'seeds', 'dailyBonus', 'referral', 'acceptedGenerations', 'mintedLineages', 'walletAddress', 'unreadNotifications', 'league', 'task', 'onboarding'])
    || typeof snapshot.id !== 'string' || !snapshot.id
    || typeof snapshot.name !== 'string' || !snapshot.name
    || !nullableString(snapshot.username)
    || !nullableString(snapshot.photoUrl)
    || !integer(snapshot.stateRevision)
    || !numericFields(snapshot, ['coins', 'pollen', 'acceptedGenerations', 'mintedLineages', 'unreadNotifications'])
    || !exactFields(snapshot.license, ['active', 'source', 'grantedAt']) || typeof snapshot.license.active !== 'boolean'
    || !nullableString(snapshot.license.source)
    || !(snapshot.license.grantedAt === null || integer(snapshot.license.grantedAt))
    || !exactFields(snapshot.growth, ['limit', 'used', 'reserved', 'remaining', 'resetsAt', 'refillCost'])
    || !numericFields(snapshot.growth, ['limit', 'used', 'reserved', 'remaining', 'resetsAt', 'refillCost'])
    || snapshot.growth.limit !== limits.growthCells
    || snapshot.growth.used + snapshot.growth.reserved + snapshot.growth.remaining !== snapshot.growth.limit
    || snapshot.growth.refillCost !== growthRefillCost(snapshot.growth.used)
    || !exactFields(snapshot.seeds, ['limit', 'used', 'remaining', 'resetsAt'])
    || !numericFields(snapshot.seeds, ['limit', 'used', 'remaining', 'resetsAt'])
    || snapshot.seeds.limit !== limits.seeds
    || snapshot.seeds.used + snapshot.seeds.remaining !== snapshot.seeds.limit
    || !exactFields(snapshot.dailyBonus, ['claimable', 'coins']) || typeof snapshot.dailyBonus.claimable !== 'boolean' || snapshot.dailyBonus.coins !== ECONOMY.dailyCoins
    || !exactFields(snapshot.referral, ['code', 'count', 'qualifiedCount', 'licenseTarget', 'referredBy', 'vip'])
    || typeof snapshot.referral.code !== 'string' || !snapshot.referral.code
    || !numericFields(snapshot.referral, ['count', 'qualifiedCount', 'licenseTarget'])
    || snapshot.referral.licenseTarget !== ECONOMY.licenseReferralCount
    || snapshot.referral.qualifiedCount > snapshot.referral.count
    || !nullableString(snapshot.referral.referredBy)
    || typeof snapshot.referral.vip !== 'boolean'
    || !nullableString(snapshot.walletAddress)
    || (snapshot.walletAddress !== null && canonicalTonAddress(snapshot.walletAddress) !== snapshot.walletAddress)
    || !record(snapshot.league) || !sameUserSnapshotContent(snapshot.league, leagueForPollen(snapshot.pollen))
    || !validTaskState(snapshot.task)
    || !validOnboardingState(snapshot.onboarding, snapshot.acceptedGenerations)) return false;
  return true;
}

const USER_SNAPSHOT_FIELDS = [
  'id',
  'name',
  'username',
  'photoUrl',
  'stateRevision',
  'license',
  'coins',
  'pollen',
  'growth',
  'seeds',
  'dailyBonus',
  'referral',
  'acceptedGenerations',
  'mintedLineages',
  'walletAddress',
  'unreadNotifications',
  'league',
  'task',
  'onboarding',
];

/** Strip raw extra fields cleanly while keeping the 19-field UserSnapshot intact.
 * @param {any} snapshot
 */
export function normalizeUserSnapshot(snapshot) {
  if (!record(snapshot)) return snapshot;
  /** @type {Record<string, any>} */
  const normalized = {};
  for (const field of USER_SNAPSHOT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(snapshot, field)) {
      if (field === 'referral' && record(snapshot.referral)) {
        const { link: _link, ...rest } = snapshot.referral;
        normalized[field] = rest;
      } else {
        normalized[field] = snapshot[field];
      }
    }
  }
  return normalized;
}

/** Split independently loaded session metadata from revisioned user state.
 * @param {any} snapshot
 * @param {Record<string, any>} [extra]
 */
export function userSnapshotParts(snapshot, extra = {}) {
  const merged = {
    ...(record(snapshot) ? snapshot : {}),
    ...(record(extra) ? extra : {}),
    referral: { ...(record(snapshot?.referral) ? snapshot.referral : {}), ...(record(extra?.referral) ? extra.referral : {}) },
  };
  const user = { ...merged };
  /** @type {Record<string, any>} */
  const metadata = {};
  if (Array.isArray(user.acquiredNodeIds)) {
    metadata.acquiredNodeIds = [...new Set(user.acquiredNodeIds.map(String))];
  }
  if (Object.prototype.hasOwnProperty.call(user.referral, 'link')) {
    metadata.referralLink = typeof user.referral.link === 'string' ? user.referral.link : null;
  }
  if (Array.isArray(user.referralInvites)) {
    metadata.referralInvites = user.referralInvites
      .slice(0, 100)
      .filter((invite) => record(invite)
        && typeof invite.id === 'string' && Boolean(invite.id)
        && typeof invite.name === 'string' && Boolean(invite.name)
        && nullableString(invite.username)
        && nullableString(invite.photoUrl)
        && integer(invite.acceptedGenerations)
        && typeof invite.qualified === 'boolean')
      .map((invite) => ({
        id: invite.id,
        name: invite.name,
        username: invite.username,
        photoUrl: invite.photoUrl,
        acceptedGenerations: invite.acceptedGenerations,
        qualified: invite.qualified,
      }));
  }
  if (Array.isArray(user.dailyQuests)) {
    metadata.dailyQuests = user.dailyQuests
      .filter((quest) => record(quest)
        && typeof quest.id === 'string' && Boolean(quest.id)
        && typeof quest.title === 'string' && Boolean(quest.title)
        && integer(quest.target)
        && integer(quest.rewardCoins)
        && integer(quest.progress)
        && typeof quest.claimable === 'boolean'
        && typeof quest.claimed === 'boolean')
      .map((quest) => ({
        id: quest.id,
        title: quest.title,
        target: quest.target,
        rewardCoins: quest.rewardCoins,
        progress: quest.progress,
        claimable: quest.claimable,
        claimed: quest.claimed,
        ...(typeof quest.day === 'string' ? { day: quest.day } : {}),
      }));
  }
  if (Object.prototype.hasOwnProperty.call(user, 'bankedPollen') && Number.isFinite(Number(user.bankedPollen))) {
    metadata.bankedPollen = Math.max(0, Math.min(250, Math.floor(Number(user.bankedPollen))));
  }
  delete user.acquiredNodeIds;
  delete user.referralInvites;
  delete user.dailyQuests;
  delete user.bankedPollen;
  delete user.referral.link;
  return { user, metadata };
}

const orderedValue = (value) => Array.isArray(value)
  ? value.map(orderedValue)
  : record(value)
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, orderedValue(value[key])]))
    : value;

export function sameUserSnapshotContent(left, right) {
  return JSON.stringify(orderedValue(left)) === JSON.stringify(orderedValue(right));
}

/** Return the newest complete server snapshot without field-level stale merges. */
export function acceptUserSnapshot(current, incoming) {
  if (!isCompleteUserSnapshot(incoming)) return current || null;
  if (!current || String(current.id || '') !== String(incoming.id || '')) return incoming;
  const currentRevision = snapshotRevision(current);
  const incomingRevision = snapshotRevision(incoming);
  if (incomingRevision < currentRevision) return current;
  if (incomingRevision === currentRevision && !sameUserSnapshotContent(current, incoming)) return current;
  return incoming;
}
