export function placementRevision(value) {
  const revision = Number(value);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
}

export function acceptsGardenListing(currentRevision, incomingRevision) {
  return placementRevision(incomingRevision) >= placementRevision(currentRevision);
}

export function reconcileGardenItems(localItems = [], serverItems = []) {
  const merged = new Map();
  const localByNodeId = new Map();
  for (const item of localItems) {
    if (!item?.nodeId) continue;
    localByNodeId.set(item.nodeId, item);
    if (item?.serverSynced === false || item?.syncState === 'pending' || item?.syncState === 'error') {
      merged.set(item.nodeId, item);
    }
  }
  for (const item of serverItems) {
    if (!item?.nodeId) continue;
    const local = localByNodeId.get(item.nodeId);
    merged.set(item.nodeId, { ...local, ...item, serverSynced: true });
  }
  return [...merged.values()];
}
