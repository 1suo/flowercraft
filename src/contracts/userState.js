export function snapshotRevision(snapshot) {
  const revision = Number(snapshot?.stateRevision);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
}

const record = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const integer = (value) => Number.isSafeInteger(Number(value)) && Number(value) >= 0;
const nullableString = (value) => value === null || typeof value === 'string';
const numericFields = (value, fields) => record(value) && fields.every((field) => integer(value[field]));

/** Validate the complete, revisioned server-owned user state. */
export function isCompleteUserSnapshot(snapshot) {
  if (!record(snapshot)
    || typeof snapshot.id !== 'string' || !snapshot.id
    || typeof snapshot.name !== 'string'
    || !nullableString(snapshot.username)
    || !nullableString(snapshot.photoUrl)
    || !integer(snapshot.stateRevision)
    || !numericFields(snapshot, ['coins', 'pollen', 'acceptedGenerations', 'mintedLineages', 'unreadNotifications'])
    || !record(snapshot.license) || typeof snapshot.license.active !== 'boolean'
    || !numericFields(snapshot.growth, ['limit', 'used', 'reserved', 'remaining', 'resetsAt', 'refillCost'])
    || !numericFields(snapshot.seeds, ['limit', 'used', 'remaining', 'resetsAt'])
    || !record(snapshot.dailyBonus) || typeof snapshot.dailyBonus.claimable !== 'boolean' || !integer(snapshot.dailyBonus.coins)
    || !record(snapshot.referral) || typeof snapshot.referral.code !== 'string'
    || !numericFields(snapshot.referral, ['count', 'qualifiedCount', 'licenseTarget'])
    || typeof snapshot.referral.vip !== 'boolean'
    || !record(snapshot.league) || typeof snapshot.league.id !== 'string' || typeof snapshot.league.name !== 'string'
    || !numericFields(snapshot.league, ['min', 'max'])
    || !record(snapshot.task) || typeof snapshot.task.complete !== 'boolean' || !integer(snapshot.task.index)
    || !Array.isArray(snapshot.task.upcoming)
    || !(snapshot.task.current === null || record(snapshot.task.current))) return false;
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

/** Return the newest complete server snapshot without field-level stale merges. */
export function acceptUserSnapshot(current, incoming) {
  if (!isCompleteUserSnapshot(incoming)) return current || null;
  if (!current || String(current.id || '') !== String(incoming.id || '')) return incoming;
  return snapshotRevision(incoming) < snapshotRevision(current) ? current : incoming;
}
