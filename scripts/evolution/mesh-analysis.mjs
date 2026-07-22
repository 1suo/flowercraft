const EPSILON = 1e-9;

export function clamp01(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

export function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

export function quantile(values, ratio) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const at = clamp01(ratio) * (sorted.length - 1);
  const lower = Math.floor(at);
  const upper = Math.ceil(at);
  const mix = at - lower;
  return sorted[lower] * (1 - mix) + sorted[upper] * mix;
}

export function round(value, digits = 4) {
  return Number.isFinite(value) ? +value.toFixed(digits) : 0;
}

function finite(value) {
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

function pairKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function directedKey(a, b) {
  return `${a}:${b}`;
}

function faceKey(face) {
  return [...face].sort((a, b) => a - b).join(':');
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function length(a) {
  return Math.hypot(a.x, a.y, a.z);
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function buildSurfaceMesh(graph = {}) {
  const nodes = (graph.nodes || []).map((node, index) => ({
    ...node,
    id: node?.id ?? index,
    index,
    x: finite(node?.x),
    y: finite(node?.y),
    z: finite(node?.z),
  }));
  const indices = Array.from(graph.indices || [], Number);
  const faces = [];
  const edgeFaces = new Map();
  const adjacency = nodes.map(() => new Set());
  const faceAdjacency = [];
  const vertexFaces = nodes.map(() => []);
  let malformedFaces = 0;

  for (let offset = 0; offset + 2 < indices.length; offset += 3) {
    const face = [indices[offset], indices[offset + 1], indices[offset + 2]];
    if (face.some((index) => !Number.isInteger(index) || index < 0 || index >= nodes.length)
      || new Set(face).size !== 3) {
      malformedFaces += 1;
      continue;
    }
    const faceIndex = faces.length;
    faces.push(face);
    faceAdjacency.push(new Set());
    for (const vertex of face) vertexFaces[vertex].push(faceIndex);
    for (let edge = 0; edge < 3; edge++) {
      const a = face[edge];
      const b = face[(edge + 1) % 3];
      adjacency[a].add(b);
      adjacency[b].add(a);
      const key = pairKey(a, b);
      if (!edgeFaces.has(key)) edgeFaces.set(key, []);
      edgeFaces.get(key).push({ face: faceIndex, a, b });
    }
  }

  for (const incidents of edgeFaces.values()) {
    for (let i = 0; i < incidents.length; i++) {
      for (let j = i + 1; j < incidents.length; j++) {
        faceAdjacency[incidents[i].face].add(incidents[j].face);
        faceAdjacency[incidents[j].face].add(incidents[i].face);
      }
    }
  }

  const rootIndex = Math.max(0, nodes.findIndex((node) => node.id === 0 || node.rootFrame));
  return {
    graph,
    nodes,
    faces,
    indices,
    edgeFaces,
    adjacency,
    faceAdjacency,
    vertexFaces,
    malformedFaces,
    rootIndex,
  };
}

function connectedCount(adjacency, seed, allowed = null) {
  if (seed < 0 || !adjacency[seed] || (allowed && !allowed.has(seed))) return 0;
  const seen = new Set([seed]);
  const queue = [seed];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    for (const next of adjacency[queue[cursor]] || []) {
      if (seen.has(next) || (allowed && !allowed.has(next))) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen.size;
}

function componentCount(adjacency, allowed) {
  const remaining = new Set(allowed);
  let count = 0;
  while (remaining.size) {
    const seed = remaining.values().next().value;
    const seen = new Set([seed]);
    const queue = [seed];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      for (const next of adjacency[queue[cursor]] || []) {
        if (!remaining.has(next) || seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    for (const value of seen) remaining.delete(value);
    count += 1;
  }
  return count;
}

function vertexLinkIsCycle(mesh, vertex) {
  const incidentFaces = mesh.vertexFaces[vertex] || [];
  if (incidentFaces.length < 3) return false;
  const link = new Map();
  for (const faceIndex of incidentFaces) {
    const others = mesh.faces[faceIndex].filter((candidate) => candidate !== vertex);
    if (others.length !== 2) return false;
    if (!link.has(others[0])) link.set(others[0], new Set());
    if (!link.has(others[1])) link.set(others[1], new Set());
    link.get(others[0]).add(others[1]);
    link.get(others[1]).add(others[0]);
  }
  if ([...link.values()].some((neighbors) => neighbors.size !== 2)) return false;
  return connectedCount([...link.keys()].map((key) => link.get(key)), 0) === link.size;
}

function linkCycleCheck(mesh, vertex) {
  const incidentFaces = mesh.vertexFaces[vertex] || [];
  if (incidentFaces.length < 3) return false;
  const link = new Map();
  for (const faceIndex of incidentFaces) {
    const others = mesh.faces[faceIndex].filter((candidate) => candidate !== vertex);
    if (others.length !== 2) return false;
    for (const other of others) if (!link.has(other)) link.set(other, new Set());
    link.get(others[0]).add(others[1]);
    link.get(others[1]).add(others[0]);
  }
  if ([...link.values()].some((neighbors) => neighbors.size !== 2)) return false;
  const first = link.keys().next().value;
  const seen = new Set([first]);
  const queue = [first];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    for (const next of link.get(queue[cursor]) || []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen.size === link.size;
}

export function validateSurfaceTopology(graph, options = {}) {
  const mesh = graph?.faces ? graph : buildSurfaceMesh(graph);
  const minimumVertices = Math.max(0, Math.round(options.minimumVertices ?? 500));
  const maximumVertices = Math.max(minimumVertices, Math.round(options.maximumVertices ?? Infinity));
  const surfaceVertices = new Set(mesh.faces.flat());
  const surfaceCoverage = surfaceVertices.size / Math.max(1, mesh.nodes.length);
  const rootReachable = connectedCount(mesh.adjacency, mesh.rootIndex, surfaceVertices);
  const rootReachRatio = rootReachable / Math.max(1, surfaceVertices.size);
  const surfaceComponents = componentCount(mesh.adjacency, surfaceVertices);
  const boundaryEdges = [];
  const overboundEdges = [];
  let orientationDefects = 0;
  for (const [key, incidents] of mesh.edgeFaces) {
    if (incidents.length < 2) boundaryEdges.push(key);
    if (incidents.length > 2) overboundEdges.push(key);
    if (incidents.length === 2) {
      const [left, right] = incidents;
      if (directedKey(left.a, left.b) === directedKey(right.a, right.b)) orientationDefects += 1;
    }
  }
  let vertexLinkDefects = 0;
  for (const vertex of surfaceVertices) if (!linkCycleCheck(mesh, vertex)) vertexLinkDefects += 1;
  const eulerCharacteristic = surfaceVertices.size - mesh.edgeFaces.size + mesh.faces.length;
  const reasons = [];
  if (mesh.nodes.length < minimumVertices) reasons.push('immature');
  if (mesh.nodes.length > maximumVertices) reasons.push('over-cap');
  if (mesh.malformedFaces) reasons.push('malformed-faces');
  if (surfaceCoverage < (options.minimumSurfaceCoverage ?? 0.995)) reasons.push('surface-debris');
  if (rootReachRatio < 0.999 || surfaceComponents !== 1) reasons.push('disconnected-surface');
  if (boundaryEdges.length) reasons.push('surface-boundary');
  if (overboundEdges.length) reasons.push('non-manifold-edges');
  if (vertexLinkDefects) reasons.push('non-manifold-vertices');
  if (orientationDefects) reasons.push('non-orientable-winding');
  if (eulerCharacteristic !== 2) reasons.push('non-spherical-topology');

  return {
    eligible: reasons.length === 0,
    reasons,
    mesh,
    vertices: mesh.nodes.length,
    surfaceVertices: surfaceVertices.size,
    faces: mesh.faces.length,
    edges: mesh.edgeFaces.size,
    surfaceCoverage: round(surfaceCoverage),
    rootReachRatio: round(rootReachRatio),
    surfaceComponents,
    boundaryEdges: boundaryEdges.length,
    overboundEdges: overboundEdges.length,
    vertexLinkDefects,
    orientationDefects,
    eulerCharacteristic,
  };
}

export function geodesicDistances(mesh, start = mesh.rootIndex) {
  const distances = Array(mesh.nodes.length).fill(Infinity);
  if (!mesh.nodes[start]) return distances;
  distances[start] = 0;
  const queue = [start];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const vertex = queue[cursor];
    for (const next of mesh.adjacency[vertex]) {
      if (distances[next] <= distances[vertex] + 1) continue;
      distances[next] = distances[vertex] + 1;
      queue.push(next);
    }
  }
  return distances;
}

function plateauMaxima(mesh, distances) {
  const unvisited = new Set(mesh.nodes.map((_, index) => index).filter((index) => Number.isFinite(distances[index])));
  const maxima = [];
  while (unvisited.size) {
    const seed = unvisited.values().next().value;
    const level = distances[seed];
    const plateau = new Set([seed]);
    const queue = [seed];
    unvisited.delete(seed);
    let hasHigherNeighbor = false;
    for (let cursor = 0; cursor < queue.length; cursor++) {
      for (const next of mesh.adjacency[queue[cursor]]) {
        if (distances[next] > level) hasHigherNeighbor = true;
        if (distances[next] !== level || !unvisited.has(next)) continue;
        unvisited.delete(next);
        plateau.add(next);
        queue.push(next);
      }
    }
    if (!hasHigherNeighbor) maxima.push({
      id: Math.min(...plateau),
      level,
      vertices: [...plateau],
    });
  }
  return maxima.sort((a, b) => b.level - a.level || a.id - b.id);
}

function assignTerminalBasins(mesh, distances, maxima) {
  const owner = Array(mesh.nodes.length).fill(-1);
  for (let index = 0; index < maxima.length; index++) {
    for (const vertex of maxima[index].vertices) owner[vertex] = index;
  }
  const ordered = mesh.nodes.map((_, index) => index)
    .filter((index) => Number.isFinite(distances[index]))
    .sort((a, b) => distances[b] - distances[a] || a - b);
  for (const vertex of ordered) {
    if (owner[vertex] >= 0) continue;
    const choices = [...mesh.adjacency[vertex]]
      .filter((next) => distances[next] > distances[vertex] && owner[next] >= 0)
      .sort((a, b) => maxima[owner[b]].level - maxima[owner[a]].level || owner[a] - owner[b]);
    if (choices.length) owner[vertex] = owner[choices[0]];
  }
  for (const vertex of ordered) {
    if (owner[vertex] >= 0) continue;
    const choices = [...mesh.adjacency[vertex]].filter((next) => owner[next] >= 0);
    if (choices.length) owner[vertex] = owner[choices[0]];
  }
  return owner;
}

function basinSaddles(mesh, distances, owner, count) {
  const saddle = Array(count).fill(0);
  const rivals = Array.from({ length: count }, () => new Map());
  for (const [key] of mesh.edgeFaces) {
    const [a, b] = key.split(':').map(Number);
    if (owner[a] < 0 || owner[b] < 0 || owner[a] === owner[b]) continue;
    const level = Math.min(distances[a], distances[b]);
    rivals[owner[a]].set(owner[b], Math.max(rivals[owner[a]].get(owner[b]) || 0, level));
    rivals[owner[b]].set(owner[a], Math.max(rivals[owner[b]].get(owner[a]) || 0, level));
  }
  for (let index = 0; index < count; index++) {
    saddle[index] = Math.max(0, ...rivals[index].values());
  }
  return saddle;
}

function faceOwner(face, owner, distances, saddle, retained) {
  const counts = new Map();
  for (const vertex of face) {
    const candidate = owner[vertex];
    if (!retained.has(candidate) || distances[vertex] <= saddle[candidate]) continue;
    counts.set(candidate, (counts.get(candidate) || 0) + 1);
  }
  const winner = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  return winner?.[1] >= 2 ? winner[0] : -1;
}

function mergeSmallBands(bands, minimumFaces) {
  const next = bands.filter((band) => band.faceIndices.length > 0);
  for (let index = 0; index < next.length && next.length > 1;) {
    if (next[index].faceIndices.length >= minimumFaces) {
      index += 1;
      continue;
    }
    const target = index === 0 ? 1 : index - 1;
    next[target].faceIndices.push(...next[index].faceIndices);
    next[target].vertexIndices = [...new Set([...next[target].vertexIndices, ...next[index].vertexIndices])];
    next.splice(index, 1);
    if (target < index) index = Math.max(0, index - 1);
  }
  return next.map((band, index) => ({ ...band, index }));
}

function bandsForRegion(mesh, faceIndices, distances, minimumBands, maximumBands, minimumBandFaces) {
  const vertices = [...new Set(faceIndices.flatMap((face) => mesh.faces[face]))];
  const levels = vertices.map((vertex) => distances[vertex]).filter(Number.isFinite);
  const minLevel = Math.min(...levels);
  const maxLevel = Math.max(...levels);
  const shellSpan = Math.max(1, maxLevel - minLevel + 1);
  const count = Math.max(minimumBands, Math.min(maximumBands, Math.round(shellSpan / 2)));
  const bands = Array.from({ length: count }, (_, index) => ({ index, faceIndices: [], vertexIndices: [] }));
  for (const faceIndex of faceIndices) {
    const level = mean(mesh.faces[faceIndex].map((vertex) => distances[vertex]));
    const normalized = (level - minLevel) / Math.max(1, maxLevel - minLevel);
    const band = Math.min(count - 1, Math.floor(normalized * count));
    bands[band].faceIndices.push(faceIndex);
    bands[band].vertexIndices.push(...mesh.faces[faceIndex]);
  }
  for (const band of bands) band.vertexIndices = [...new Set(band.vertexIndices)];
  return mergeSmallBands(bands, minimumBandFaces);
}

export function segmentSurfaceParts(graph, options = {}) {
  const mesh = graph?.faces ? graph : buildSurfaceMesh(graph);
  const distances = geodesicDistances(mesh);
  const maximumDistance = Math.max(0, ...distances.filter(Number.isFinite));
  const persistenceThreshold = Math.max(
    options.minimumPersistenceShells ?? 4,
    maximumDistance * (options.minimumPersistenceRatio ?? 0.08),
  );
  const maxima = plateauMaxima(mesh, distances);
  const owner = assignTerminalBasins(mesh, distances, maxima);
  const saddle = basinSaddles(mesh, distances, owner, maxima.length);
  const retained = new Set(maxima
    .map((tip, index) => ({ index, persistence: tip.level - saddle[index] }))
    .filter((tip) => tip.persistence >= persistenceThreshold)
    .map((tip) => tip.index));
  if (!retained.size && maxima.length) retained.add(0);

  const ownerFaces = Array.from({ length: maxima.length }, () => []);
  const bodyFaces = [];
  for (let faceIndex = 0; faceIndex < mesh.faces.length; faceIndex++) {
    const candidate = faceOwner(mesh.faces[faceIndex], owner, distances, saddle, retained);
    if (candidate < 0) bodyFaces.push(faceIndex);
    else ownerFaces[candidate].push(faceIndex);
  }
  const minimumRegionFaces = options.minimumRegionFaces ?? 48;
  for (const terminal of [...retained]) {
    if (ownerFaces[terminal].length >= minimumRegionFaces) continue;
    bodyFaces.push(...ownerFaces[terminal]);
    ownerFaces[terminal] = [];
    retained.delete(terminal);
  }
  if (!bodyFaces.length && retained.size === 1) {
    const only = retained.values().next().value;
    bodyFaces.push(...ownerFaces[only]);
    ownerFaces[only] = [];
    retained.delete(only);
  }

  const regions = [];
  const addRegion = (kind, terminal, faceIndices) => {
    if (!faceIndices.length) return;
    const vertexIndices = [...new Set(faceIndices.flatMap((index) => mesh.faces[index]))];
    regions.push({
      id: regions.length,
      kind,
      terminal,
      parentId: kind === 'terminal' ? 0 : null,
      faceIndices: [...new Set(faceIndices)].sort((a, b) => a - b),
      vertexIndices,
      geodesicStart: Math.min(...vertexIndices.map((vertex) => distances[vertex])),
      geodesicEnd: Math.max(...vertexIndices.map((vertex) => distances[vertex])),
      bands: bandsForRegion(
        mesh,
        faceIndices,
        distances,
        options.minimumBands ?? 6,
        options.maximumBands ?? 24,
        options.minimumBandFaces ?? 12,
      ),
    });
  };
  addRegion('body', null, bodyFaces);
  for (const terminal of [...retained].sort((a, b) => maxima[a].id - maxima[b].id)) {
    addRegion('terminal', maxima[terminal].id, ownerFaces[terminal]);
  }
  if (!regions.length) addRegion('body', null, mesh.faces.map((_, index) => index));
  if (regions[0]?.kind !== 'body') regions[0].kind = 'body';
  for (let index = 1; index < regions.length; index++) regions[index].parentId = regions[0].id;

  return {
    mesh,
    distances,
    maximumDistance,
    persistenceThreshold: round(persistenceThreshold),
    terminalCandidates: maxima.length,
    retainedTerminals: regions.filter((region) => region.kind === 'terminal').length,
    regions,
  };
}

function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function canonicalFaceOrder(graph) {
  const mesh = graph?.faces ? graph : buildSurfaceMesh(graph);
  return mesh.faces.map((face, index) => ({ index, key: faceKey(face) }))
    .sort((a, b) => a.key.localeCompare(b.key) || a.index - b.index);
}

export function topologySignature(graph) {
  const mesh = graph?.faces ? graph : buildSurfaceMesh(graph);
  const ids = mesh.nodes.map((node) => String(node.id)).sort().join(',');
  const faces = canonicalFaceOrder(mesh).map(({ key }) => key).join(',');
  return `mesh-v1:${mesh.nodes.length}:${mesh.faces.length}:${fnv1a(`${ids}|${faces}`)}`;
}

function triangleArea(a, b, c) {
  return length(cross(sub(b, a), sub(c, a))) * 0.5;
}

function segmentTriangle(start, end, a, b, c) {
  const direction = sub(end, start);
  const edge1 = sub(b, a);
  const edge2 = sub(c, a);
  const p = cross(direction, edge2);
  const determinant = dot(edge1, p);
  if (Math.abs(determinant) < EPSILON) return false;
  const inverse = 1 / determinant;
  const t = sub(start, a);
  const u = dot(t, p) * inverse;
  if (u <= EPSILON || u >= 1 - EPSILON) return false;
  const q = cross(t, edge1);
  const v = dot(direction, q) * inverse;
  if (v <= EPSILON || u + v >= 1 - EPSILON) return false;
  const along = dot(edge2, q) * inverse;
  return along > EPSILON && along < 1 - EPSILON;
}

function trianglesIntersect(nodes, left, right) {
  const a = left.map((index) => nodes[index]);
  const b = right.map((index) => nodes[index]);
  for (let edge = 0; edge < 3; edge++) {
    if (segmentTriangle(a[edge], a[(edge + 1) % 3], b[0], b[1], b[2])) return true;
    if (segmentTriangle(b[edge], b[(edge + 1) % 3], a[0], a[1], a[2])) return true;
  }
  return false;
}

function withinGraphDistance(adjacency, starts, targets, maximumDistance) {
  const targetSet = new Set(targets);
  const visited = new Set(starts);
  let frontier = [...starts];
  for (let distance = 0; distance <= maximumDistance; distance++) {
    if (frontier.some((vertex) => targetSet.has(vertex))) return true;
    const next = [];
    for (const vertex of frontier) {
      for (const neighbor of adjacency[vertex] || []) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        next.push(neighbor);
      }
    }
    frontier = next;
  }
  return false;
}

export function validateSurfaceGeometry(graph, options = {}) {
  const mesh = graph?.faces ? graph : buildSurfaceMesh(graph);
  const finitePositions = mesh.nodes.every((node) => [node.x, node.y, node.z].every(Number.isFinite));
  const areas = mesh.faces.map((face) => triangleArea(...face.map((index) => mesh.nodes[index])));
  const totalArea = areas.reduce((sum, area) => sum + area, 0);
  const degenerateFaces = areas.filter((area) => area <= (options.minimumFaceArea ?? 1e-7)).length;
  const edgeLengths = [...mesh.edgeFaces.keys()].map((key) => {
    const [a, b] = key.split(':').map(Number);
    return distance(mesh.nodes[a], mesh.nodes[b]);
  });
  const q05 = quantile(edgeLengths, 0.05);
  const q95 = quantile(edgeLengths, 0.95);
  const median = Math.max(EPSILON, quantile(edgeLengths, 0.5));
  const minimumRatio = options.minimumEdgeRatio ?? 0.45;
  const maximumRatio = options.maximumEdgeRatio ?? 1.8;
  let nonlocalIntersections = 0;
  if (options.checkIntersections !== false) {
    const boxes = mesh.faces.map((face, index) => {
      const points = face.map((vertex) => mesh.nodes[vertex]);
      return {
        index,
        minX: Math.min(...points.map((point) => point.x)),
        maxX: Math.max(...points.map((point) => point.x)),
        minY: Math.min(...points.map((point) => point.y)),
        maxY: Math.max(...points.map((point) => point.y)),
        minZ: Math.min(...points.map((point) => point.z)),
        maxZ: Math.max(...points.map((point) => point.z)),
      };
    }).sort((a, b) => a.minX - b.minX);
    const maximumIntersections = options.maximumIntersections ?? 0;
    outer: for (let i = 0; i < boxes.length; i++) {
      const left = boxes[i];
      const leftFace = mesh.faces[left.index];
      for (let j = i + 1; j < boxes.length && boxes[j].minX <= left.maxX; j++) {
        const right = boxes[j];
        if (right.maxY < left.minY || right.minY > left.maxY
          || right.maxZ < left.minZ || right.minZ > left.maxZ) continue;
        const rightFace = mesh.faces[right.index];
        if (leftFace.some((vertex) => rightFace.includes(vertex))) continue;
        if (withinGraphDistance(mesh.adjacency, leftFace, rightFace, options.localIntersectionDepth ?? 2)) continue;
        if (!trianglesIntersect(mesh.nodes, leftFace, rightFace)) continue;
        nonlocalIntersections += 1;
        if (nonlocalIntersections > maximumIntersections) break outer;
      }
    }
  }
  const reasons = [];
  if (!finitePositions) reasons.push('non-finite-position');
  if (totalArea <= EPSILON || degenerateFaces) reasons.push('degenerate-surface');
  if (q05 / median < minimumRatio || q95 / median > maximumRatio) reasons.push('edge-length-outliers');
  if (nonlocalIntersections > (options.maximumIntersections ?? 0)) reasons.push('self-intersections');
  return {
    eligible: reasons.length === 0,
    reasons,
    finitePositions,
    totalArea: round(totalArea),
    degenerateFaces,
    edgeLength: {
      q05: round(q05),
      median: round(median),
      q95: round(q95),
      lowRatio: round(q05 / median),
      highRatio: round(q95 / median),
    },
    nonlocalIntersections,
  };
}
