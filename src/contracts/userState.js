import { canonicalTonAddress } from './tonAddress.js';
import { ECONOMY, growthRefillCost, resourceLimits } from './economy.js';
import { LAUNCH_TASKS, leagueForPollen, projectTaskState } from './progression.js';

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
  if (!record(task) || typeof task.complete !== 'boolean' || !integer(task.index) || !Array.isArray(task.upcoming)) return false;
  if (task.complete) return task.index === LAUNCH_TASKS.length && task.current === null && task.upcoming.length === 0;
  if (!currentTask(task.current)) return false;
  return sameUserSnapshotContent(task, projectTaskState(task.index, { [task.current.metric]: task.current.progress }));
};

/** Validate the complete, revisioned server-owned user state. */
export function isCompleteUserSnapshot(snapshot) {
  const limits = resourceLimits(Boolean(snapshot?.license?.active));
  if (!exactFields(snapshot, ['id', 'name', 'username', 'photoUrl', 'stateRevision', 'license', 'coins', 'pollen', 'growth', 'seeds', 'dailyBonus', 'referral', 'acceptedGenerations', 'mintedLineages', 'walletAddress', 'unreadNotifications', 'league', 'task'])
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
    || !validTaskState(snapshot.task)) return false;
  return true;
}

/** Split independently loaded session metadata from revisioned user state. */
export function userSnapshotParts(snapshot) {
  const user = { ...snapshot, referral: { ...snapshot?.referral } };
  const metadata = {};
  if (Array.isArray(user.acquiredNodeIds)) {
    metadata.acquiredNodeIds = [...new Set(user.acquiredNodeIds.map(String))];
  }
  if (Object.prototype.hasOwnProperty.call(user.referral, 'link')) {
    metadata.referralLink = typeof user.referral.link === 'string' ? user.referral.link : null;
  }
  delete user.acquiredNodeIds;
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
