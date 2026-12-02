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

export function newestGardenTarget(...candidates) {
  let targetAge = 0;
  let targetSpecimen = null;
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const specimen = candidate.biology ? candidate : candidate.targetSpecimen;
    const age = Math.max(
      0,
      Math.floor(Number(candidate.targetAge ?? specimen?.biology?.age) || 0),
    );
    if (age > targetAge) {
      targetAge = age;
      targetSpecimen = specimen?.biology ? specimen : null;
    } else if (!targetSpecimen && specimen?.biology) {
      targetSpecimen = specimen;
    }
  }
  return { targetAge, targetSpecimen };
}

export const GARDEN_GEOMETRY_CACHE_VERSION = 2;
export const GARDEN_RELAXATION_VERSION = 'xpbd-morph-v2';
export const GARDEN_RENDERER_VERSION = 'baked-mesh-v2';

const digest = (value) => {
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    left = Math.imul(left ^ code, 0x01000193) >>> 0;
    right = Math.imul(right ^ code, 0x85ebca6b) >>> 0;
  }
  return left.toString(16).padStart(8, '0') + right.toString(16).padStart(8, '0');
};

export function gardenTopologyIdentity(biology) {
  if (!biology || !Array.isArray(biology.cells) || !Array.isArray(biology.graph?.edges)) {
    throw new Error('Garden biological topology is unavailable.');
  }
  const cells = biology.cells.map((cell) => Number(cell?.id)).sort((a, b) => a - b);
  if (cells.some((id, index) => !Number.isSafeInteger(id) || id < 0 || (index > 0 && id === cells[index - 1]))) {
    throw new Error('Garden biological topology has invalid cell identities.');
  }
  const cellIds = new Set(cells);
  const edges = biology.graph.edges.map((edge) => {
    if (!Array.isArray(edge) || !edge.length) throw new Error('Garden biological topology has an invalid edge.');
    const ids = edge.map(Number);
    if (ids.some((id) => !cellIds.has(id))) throw new Error('Garden biological topology references an unknown cell.');
    return ids.sort((a, b) => a - b).join(',');
  }).sort();
  const roots = (Array.isArray(biology.graph.rootFrameVertexIds) ? biology.graph.rootFrameVertexIds : [])
    .map(Number)
    .sort((a, b) => a - b);
  return digest(JSON.stringify({
    version: Number(biology.version) || 1,
    cells,
    edges,
    roots,
    maxVertexId: Number(biology.graph.maxVertexId) || 0,
  }));
}

export function gardenGeometryCacheIdentity({
  userId,
  nodeId,
  contextId,
  age,
  biology,
  relaxationVersion = GARDEN_RELAXATION_VERSION,
  rendererVersion = GARDEN_RENDERER_VERSION,
} = {}) {
  const owner = String(userId || '');
  const genotype = String(nodeId || '');
  const context = String(contextId || '');
  const biologicalAge = Number(age);
  if (!owner || !genotype || !context || !Number.isSafeInteger(biologicalAge) || biologicalAge < 0) {
    throw new Error('Garden geometry cache composition and age are required.');
  }
  return {
    cacheVersion: GARDEN_GEOMETRY_CACHE_VERSION,
    userId: owner,
    nodeId: genotype,
    contextId: context,
    age: biologicalAge,
    topologyId: gardenTopologyIdentity(biology),
    relaxationVersion: String(relaxationVersion),
    rendererVersion: String(rendererVersion),
  };
}

export function gardenGeometryCacheKey(input) {
  const identity = gardenGeometryCacheIdentity(input);
  return `edenica:garden-geometry:v${identity.cacheVersion}:${digest(JSON.stringify(identity))}`;
}
