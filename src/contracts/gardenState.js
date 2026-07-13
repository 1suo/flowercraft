export function placementRevision(value) {
  const revision = Number(value);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
}

export function reconcileGardenItems(localItems = [], serverItems = []) {
  const merged = new Map();
  for (const item of localItems) {
    if (item?.serverSynced === false || item?.syncState === 'pending' || item?.syncState === 'error') {
      merged.set(item.nodeId, item);
    }
  }
  for (const item of serverItems) {
    const local = localItems.find((candidate) => candidate.nodeId === item.nodeId);
    merged.set(item.nodeId, { ...local, ...item, serverSynced: true });
  }
  return [...merged.values()];
}
