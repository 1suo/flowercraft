export function snapshotRevision(snapshot) {
  const revision = Number(snapshot?.stateRevision);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
}

/** Return the newest complete server snapshot without field-level stale merges. */
export function acceptUserSnapshot(current, incoming) {
  if (!incoming) return current || null;
  if (!current || String(current.id || '') !== String(incoming.id || '')) return incoming;
  return snapshotRevision(incoming) < snapshotRevision(current) ? current : incoming;
}
