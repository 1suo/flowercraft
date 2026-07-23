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

function plateauMaxima(mesh, distances, allowedVertices = null) {
  const allowed = allowedVertices || new Set(mesh.nodes.map((_, index) => index));
  const unvisited = new Set([...allowed].filter((index) => Number.isFinite(distances[index])));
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
        if (!allowed.has(next)) continue;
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

function rankedDevelopmentField(mesh, distances) {
  for (const source of ['birthAge', 'generation']) {
    const raw = mesh.nodes.map((node) => Number(node?.[source]));
    const finiteValues = raw.filter(Number.isFinite);
    if (finiteValues.length < mesh.nodes.length * 0.9) continue;
    const unique = [...new Set(finiteValues)].sort((a, b) => a - b);
    if (unique.length < 3) continue;
    const ranks = new Map(unique.map((value, index) => [value, index]));
    let order = raw.map((value) => ranks.get(value) ?? 0);
    if (order[mesh.rootIndex] > quantile(order, 0.5)) {
      const maximum = unique.length - 1;
      order = order.map((value) => maximum - value);
    }
    const maximumRank = Math.max(1, unique.length - 1);
    return {
      source: `${source}+rootGeodesic`,
      levels: distances,
      order: order.map((value) => value / maximumRank),
    };
  }
  const maximumDistance = Math.max(1, ...distances.filter(Number.isFinite));
  return {
    source: 'rootGeodesic',
    levels: distances,
    order: distances.map((value) => Number.isFinite(value) ? value / maximumDistance : 0),
  };
}

function sampledThresholds(values, maximumLevels) {
  const ordered = [...new Set(values.filter(Number.isFinite).map((value) => round(value, 6)))]
    .sort((left, right) => right - left);
  if (ordered.length <= maximumLevels) return ordered;
  const sampled = new Set();
  for (let index = 0; index < maximumLevels; index++) {
    sampled.add(ordered[Math.round(index * (ordered.length - 1) / Math.max(1, maximumLevels - 1))]);
  }
  return [...sampled].sort((left, right) => right - left);
}

function connectedFaceComponents(mesh, allowedFaces) {
  const remaining = new Set(allowedFaces);
  const components = [];
  while (remaining.size) {
    const seed = remaining.values().next().value;
    const component = [seed];
    remaining.delete(seed);
    for (let cursor = 0; cursor < component.length; cursor++) {
      for (const next of mesh.faceAdjacency[component[cursor]] || []) {
        if (!remaining.has(next)) continue;
        remaining.delete(next);
        component.push(next);
      }
    }
    components.push(component.sort((left, right) => left - right));
  }
  return components.sort((left, right) => right.length - left.length || left[0] - right[0]);
}

function patchTopology(mesh, faceIndices) {
  const faceSet = new Set(faceIndices);
  const vertexSet = new Set();
  const edgeSet = new Set();
  for (const faceIndex of faceIndices) {
    const face = mesh.faces[faceIndex];
    for (const vertex of face) vertexSet.add(vertex);
    for (let edge = 0; edge < 3; edge++) edgeSet.add(pairKey(face[edge], face[(edge + 1) % 3]));
  }
  const boundaryEdges = [...edgeSet].filter((key) => (
    (mesh.edgeFaces.get(key) || []).filter((incident) => faceSet.has(incident.face)).length === 1
  ));
  const boundaryAdjacency = new Map();
  const edgeLengths = [];
  for (const key of boundaryEdges) {
    const [a, b] = key.split(':').map(Number);
    if (!boundaryAdjacency.has(a)) boundaryAdjacency.set(a, new Set());
    if (!boundaryAdjacency.has(b)) boundaryAdjacency.set(b, new Set());
    boundaryAdjacency.get(a).add(b);
    boundaryAdjacency.get(b).add(a);
    edgeLengths.push(distance(mesh.nodes[a], mesh.nodes[b]));
  }
  const remaining = new Set(boundaryAdjacency.keys());
  const loops = [];
  while (remaining.size) {
    const seed = remaining.values().next().value;
    const vertices = [seed];
    remaining.delete(seed);
    for (let cursor = 0; cursor < vertices.length; cursor++) {
      for (const next of boundaryAdjacency.get(vertices[cursor]) || []) {
        if (!remaining.has(next)) continue;
        remaining.delete(next);
        vertices.push(next);
      }
    }
    const vertexSetForLoop = new Set(vertices);
    const loopEdges = boundaryEdges.filter((key) => {
      const [a, b] = key.split(':').map(Number);
      return vertexSetForLoop.has(a) && vertexSetForLoop.has(b);
    });
    loops.push({
      edgeCount: loopEdges.length,
      vertexCount: vertices.length,
      simple: vertices.every((vertex) => boundaryAdjacency.get(vertex)?.size === 2)
        && loopEdges.length === vertices.length,
      perimeter: loopEdges.reduce((sum, key) => {
        const [a, b] = key.split(':').map(Number);
        return sum + distance(mesh.nodes[a], mesh.nodes[b]);
      }, 0),
    });
  }
  const averageEdge = mean(edgeLengths);
  const edgeDeviation = Math.sqrt(mean(edgeLengths.map((value) => (value - averageEdge) ** 2)));
  return {
    connectedComponents: connectedFaceComponents(mesh, faceSet).length,
    boundaryEdges,
    boundaryEdgeCount: boundaryEdges.length,
    loopCount: loops.length,
    loops,
    simpleBoundary: loops.every((loop) => loop.simple),
    perimeter: edgeLengths.reduce((sum, value) => sum + value, 0),
    edgeVariation: averageEdge > EPSILON ? edgeDeviation / averageEdge : 0,
    eulerCharacteristic: vertexSet.size - edgeSet.size + faceIndices.length,
  };
}

function buildContourSweep(mesh, development, options) {
  const { levels, order } = development;
  const faceLevels = mesh.faces.map((face) => mean(face.map((vertex) => levels[vertex])));
  const faceOrder = mesh.faces.map((face) => mean(face.map((vertex) => order[vertex])));
  const thresholds = sampledThresholds(faceLevels, options.maximumContourLevels ?? 48);
  const sweep = thresholds.map((threshold, levelIndex) => {
    const active = new Set(faceLevels
      .map((value, face) => ({ value, face }))
      .filter((entry) => entry.value >= threshold)
      .map((entry) => entry.face));
    const faceRecord = Array(mesh.faces.length).fill(null);
    const records = connectedFaceComponents(mesh, active).map((faceIndices, componentIndex) => {
      const topology = patchTopology(mesh, faceIndices);
      const record = {
        id: `${levelIndex}:${componentIndex}`,
        levelIndex,
        threshold,
        faceIndices,
        faceSet: new Set(faceIndices),
        faceCount: faceIndices.length,
        developmentOrder: mean(faceIndices.map((face) => faceOrder[face])),
        topology,
        parent: null,
        children: [],
      };
      for (const face of faceIndices) faceRecord[face] = record;
      return record;
    });
    return { threshold, records, faceRecord };
  });
  for (let level = 0; level + 1 < sweep.length; level++) {
    for (const record of sweep[level].records) {
      const parent = sweep[level + 1].faceRecord[record.faceIndices[0]];
      if (!parent) continue;
      record.parent = parent;
      parent.children.push(record);
    }
  }
  const records = sweep.flatMap((level) => level.records);
  const persistentTipAnalysis = analyzePersistentTips(records, mesh.faces.length, options);
  return {
    thresholds,
    records,
    levels,
    ...persistentTipAnalysis,
  };
}

function analyzePersistentTips(records, faceCount, options) {
  const thresholds = records.map((record) => record.threshold);
  const levelSpan = Math.max(0, ...thresholds) - Math.min(...thresholds);
  const minimumPersistence = Math.max(
    options.minimumTipPersistenceLevels ?? 2,
    levelSpan * (options.minimumTipPersistenceRatio ?? 0.08),
  );
  const minimumSupportFaces = Math.max(
    options.minimumTipFaces ?? 12,
    Math.ceil(faceCount * (options.minimumTipFaceRatio ?? 0.015)),
  );
  const features = [];
  const ordered = [...records].sort((left, right) => (
    left.levelIndex - right.levelIndex || left.id.localeCompare(right.id)
  ));
  for (const record of ordered) {
    const branches = new Map();
    for (const child of record.children) {
      const feature = child.survivingTip;
      if (!feature) continue;
      branches.set(feature, Math.max(branches.get(feature) || 0, child.faceCount));
    }
    if (!branches.size) {
      const feature = {
        id: `tip:${record.id}`,
        birthRecord: record,
        birthThreshold: record.threshold,
        birthOrder: record.developmentOrder,
        mergeThreshold: null,
        supportFaceCount: 0,
        persistence: 0,
      };
      features.push(feature);
      record.survivingTip = feature;
      continue;
    }
    const ranked = [...branches].sort(([left], [right]) => (
      right.birthThreshold - left.birthThreshold
      || right.birthOrder - left.birthOrder
      || left.id.localeCompare(right.id)
    ));
    record.survivingTip = ranked[0][0];
    for (const [feature, supportFaceCount] of ranked.slice(1)) {
      if (feature.mergeThreshold !== null) continue;
      feature.mergeThreshold = record.threshold;
      feature.supportFaceCount = supportFaceCount;
      feature.persistence = Math.max(0, feature.birthThreshold - record.threshold);
    }
  }
  for (const root of records.filter((record) => !record.parent)) {
    const feature = root.survivingTip;
    if (!feature || feature.mergeThreshold !== null) continue;
    feature.mergeThreshold = root.threshold;
    feature.supportFaceCount = root.faceCount;
    feature.persistence = Math.max(0, feature.birthThreshold - root.threshold);
  }
  const persistentTips = features.filter((feature) => (
    feature.persistence >= minimumPersistence
    && feature.supportFaceCount >= minimumSupportFaces
  ));
  for (const record of records) record.persistentTips = [];
  for (const feature of persistentTips) {
    for (let record = feature.birthRecord; record; record = record.parent) {
      record.persistentTips.push(feature);
    }
  }
  for (const record of records) {
    record.persistentTips.sort((left, right) => (
      right.persistence - left.persistence
      || right.supportFaceCount - left.supportFaceCount
      || left.id.localeCompare(right.id)
    ));
  }
  return {
    persistentTips,
    minimumTipPersistence: round(minimumPersistence),
    minimumTipFaces: minimumSupportFaces,
  };
}

function nearbyContourRecords(record, direction, maximumDepth) {
  const found = [];
  let frontier = direction === 'parent' ? [record.parent].filter(Boolean) : [...record.children];
  for (let depth = 0; depth < maximumDepth && frontier.length; depth++) {
    const next = [];
    for (const candidate of frontier) {
      if (!candidate || found.includes(candidate)) continue;
      found.push(candidate);
      if (direction === 'parent') {
        if (candidate.parent) next.push(candidate.parent);
      } else {
        next.push(...candidate.children);
      }
    }
    frontier = next;
  }
  return found.filter((candidate) => candidate.faceCount !== record.faceCount);
}

function contourCutCandidates(mesh, sweep, options) {
  const minimumPartFaces = Math.max(
    options.minimumRegionFaces ?? 48,
    Math.ceil(mesh.faces.length * (options.minimumPartFaceRatio ?? 0.06)),
  );
  const minimumRootFaces = Math.max(
    minimumPartFaces,
    Math.ceil(mesh.faces.length * (options.minimumRootFaceRatio ?? 0.20)),
  );
  const maximumLoopEdgeVariation = options.maximumLoopEdgeVariation ?? 0.60;
  const minimumRootExpansion = options.minimumRootExpansion ?? 1.35;
  const minimumTipBulge = options.minimumTipBulge ?? 1.25;
  const minimumAbruptExpansion = options.minimumAbruptExpansion ?? 1.70;
  const requiredPartTips = options.requiredPartTips ?? 1;
  const contourWindow = options.contourWindow ?? 5;
  const candidates = [];
  let simpleLoopContours = 0;
  let branchyContoursRejected = 0;
  let tiplessContoursRejected = 0;
  for (const record of sweep.records) {
    const topology = record.topology;
    if (record.faceCount < minimumPartFaces || mesh.faces.length - record.faceCount < minimumRootFaces) continue;
    if (topology.connectedComponents !== 1
      || topology.loopCount !== 1
      || !topology.simpleBoundary
      || topology.eulerCharacteristic !== 1
      || topology.edgeVariation > maximumLoopEdgeVariation
      || topology.perimeter <= EPSILON) continue;
    simpleLoopContours += 1;
    const tipCount = record.persistentTips.length;
    if (tipCount > requiredPartTips) {
      branchyContoursRejected += 1;
      continue;
    }
    if (tipCount < requiredPartTips) {
      tiplessContoursRejected += 1;
      continue;
    }
    const tip = record.persistentTips[0];
    const older = nearbyContourRecords(record, 'parent', contourWindow)
      .filter((entry) => entry.topology.perimeter > EPSILON);
    const younger = nearbyContourRecords(record, 'children', contourWindow)
      .filter((entry) => entry.topology.perimeter > EPSILON);
    if (!older.length) continue;
    const immediateOlder = older[0];
    const olderPerimeter = immediateOlder.topology.perimeter;
    const olderEdges = immediateOlder.topology.boundaryEdgeCount;
    const rootPeakExpansionRatio = Math.max(...older.map((entry) => (
      Math.max(
        entry.topology.perimeter / topology.perimeter,
        entry.topology.boundaryEdgeCount / Math.max(1, topology.boundaryEdgeCount),
      )
    )));
    const youngerPerimeter = younger.length
      ? Math.max(...younger.map((entry) => entry.topology.perimeter))
      : topology.perimeter;
    const rootPerimeterRatio = olderPerimeter / topology.perimeter;
    const rootEdgeRatio = olderEdges / Math.max(1, topology.boundaryEdgeCount);
    const rootExpansionRatio = Math.max(rootPerimeterRatio, rootEdgeRatio);
    const tipBulgeRatio = youngerPerimeter / topology.perimeter;
    const localNeck = rootExpansionRatio >= minimumRootExpansion && tipBulgeRatio >= minimumTipBulge;
    const abruptAttachment = rootExpansionRatio >= minimumAbruptExpansion;
    if (!localNeck && !abruptAttachment) continue;
    const balance = Math.min(record.faceCount, mesh.faces.length - record.faceCount)
      / Math.max(record.faceCount, mesh.faces.length - record.faceCount);
    const score = Math.log2(Math.max(1, rootExpansionRatio)) * 0.60
      + Math.log2(Math.max(1, tipBulgeRatio)) * 0.25
      + balance * 0.15;
    candidates.push({
      ...record,
      score,
      separation: {
        threshold: round(record.threshold),
        loopCount: topology.loopCount,
        boundaryEdgeCount: topology.boundaryEdgeCount,
        perimeter: round(topology.perimeter),
        patchEulerCharacteristic: topology.eulerCharacteristic,
        tipCount,
        tipPersistence: round(tip.persistence),
        tipSupportFaces: tip.supportFaceCount,
        loopEdgeVariation: round(topology.edgeVariation),
        rootExpansionRatio: round(rootExpansionRatio),
        rootPeakExpansionRatio: round(rootPeakExpansionRatio),
        rootPerimeterRatio: round(rootPerimeterRatio),
        rootEdgeRatio: round(rootEdgeRatio),
        tipBulgeRatio: round(tipBulgeRatio),
        neckScore: round(score),
      },
    });
  }
  return {
    candidates,
    minimumPartFaces,
    minimumRootFaces,
    simpleLoopContours,
    branchyContoursRejected,
    tiplessContoursRejected,
  };
}

function setIntersectionSize(left, right) {
  const [small, large] = left.size <= right.size ? [left, right] : [right, left];
  let count = 0;
  for (const value of small) if (large.has(value)) count += 1;
  return count;
}

function setContains(outer, inner) {
  if (outer.size < inner.size) return false;
  for (const value of inner) if (!outer.has(value)) return false;
  return true;
}

function selectContourCuts(candidates, minimumPartFaces, options) {
  const selected = [];
  const maximumCuts = Math.max(0, (options.maximumParts ?? 12) - 1);
  if (maximumCuts === 0) return selected;
  for (const candidate of [...candidates].sort((left, right) => (
    right.score - left.score || left.faceCount - right.faceCount || left.id.localeCompare(right.id)
  ))) {
    let compatible = true;
    for (const existing of selected) {
      const overlap = setIntersectionSize(candidate.faceSet, existing.faceSet);
      if (overlap === 0) continue;
      const smaller = Math.min(candidate.faceCount, existing.faceCount);
      if (overlap !== smaller || Math.abs(candidate.faceCount - existing.faceCount) < minimumPartFaces) {
        compatible = false;
        break;
      }
    }
    if (!compatible) continue;
    selected.push(candidate);
    if (selected.length >= maximumCuts) break;
  }
  return selected;
}

function materializeContourRegions(mesh, levels, sweep, selectedCuts, options) {
  const orderedCuts = [...selectedCuts].sort((left, right) => (
    right.faceCount - left.faceCount || right.score - left.score || left.id.localeCompare(right.id)
  ));
  const parentCut = new Map();
  const children = new Map(orderedCuts.map((cut) => [cut, []]));
  for (const cut of orderedCuts) {
    const parent = orderedCuts
      .filter((candidate) => candidate !== cut && candidate.faceCount > cut.faceCount && setContains(candidate.faceSet, cut.faceSet))
      .sort((left, right) => left.faceCount - right.faceCount || right.score - left.score)[0] || null;
    parentCut.set(cut, parent);
    if (parent) children.get(parent).push(cut);
  }
  const cutIds = new Map(orderedCuts.map((cut, index) => [cut, index + 1]));
  const topLevel = orderedCuts.filter((cut) => !parentCut.get(cut));
  const bodyFaces = new Set(mesh.faces.map((_, index) => index));
  for (const cut of topLevel) for (const face of cut.faceSet) bodyFaces.delete(face);
  const rawRegions = [{
    id: 0,
    kind: 'body',
    parentId: null,
    terminal: null,
    separation: null,
    faceIndices: [...bodyFaces].sort((left, right) => left - right),
  }];
  for (const cut of orderedCuts) {
    const ownFaces = new Set(cut.faceIndices);
    for (const child of children.get(cut)) for (const face of child.faceSet) ownFaces.delete(face);
    rawRegions.push({
      id: cutIds.get(cut),
      kind: children.get(cut).length ? 'branch' : 'terminal',
      parentId: parentCut.get(cut) ? cutIds.get(parentCut.get(cut)) : 0,
      terminal: null,
      separation: cut.separation,
      faceIndices: [...ownFaces].sort((left, right) => left - right),
    });
  }
  return rawRegions.map((region) => {
    const vertexIndices = [...new Set(region.faceIndices.flatMap((index) => mesh.faces[index]))];
    const faceSet = new Set(region.faceIndices);
    const topology = patchTopology(mesh, region.faceIndices);
    const persistentTips = sweep.persistentTips.filter((feature) => (
      feature.birthRecord.faceIndices.some((face) => faceSet.has(face))
    ));
    const rawTipCount = plateauMaxima(mesh, levels, new Set(vertexIndices)).length;
    return {
      ...region,
      vertexIndices,
      geodesicStart: Math.min(...vertexIndices.map((vertex) => levels[vertex])),
      geodesicEnd: Math.max(...vertexIndices.map((vertex) => levels[vertex])),
      topology: {
        connectedComponents: topology.connectedComponents,
        boundaryEdgeCount: topology.boundaryEdgeCount,
        boundaryLoopCount: topology.loopCount,
        simpleBoundary: topology.simpleBoundary,
        tipCount: persistentTips.length,
        rawTipCount,
        eulerCharacteristic: topology.eulerCharacteristic,
        expectedEulerCharacteristic: 2 - topology.loopCount,
        valid: topology.connectedComponents === 1
          && topology.simpleBoundary
          && topology.eulerCharacteristic === 2 - topology.loopCount,
      },
      bands: bandsForRegion(
        mesh,
        region.faceIndices,
        levels,
        options.minimumBands ?? 6,
        options.maximumBands ?? 24,
        options.minimumBandFaces ?? 12,
      ),
    };
  });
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
  const development = rankedDevelopmentField(mesh, distances);
  const developmentSpan = Math.max(0, ...development.levels.filter(Number.isFinite));
  const maxima = plateauMaxima(mesh, development.levels);
  const sweep = buildContourSweep(mesh, development, options);
  const {
    candidates,
    minimumPartFaces,
    minimumRootFaces,
    simpleLoopContours,
    branchyContoursRejected,
    tiplessContoursRejected,
  } = contourCutCandidates(mesh, sweep, options);
  let selectedCuts = selectContourCuts(candidates, minimumPartFaces, options);
  let regions = materializeContourRegions(mesh, development.levels, sweep, selectedCuts, options);
  const maximumPrunePasses = selectedCuts.length;
  for (let pass = 0; pass < maximumPrunePasses; pass++) {
    const invalid = regions.find((region) => (
      region.faceIndices.length < (region.kind === 'body' ? minimumRootFaces : minimumPartFaces)
      || !region.topology.valid
    ));
    if (!invalid) break;
    const cut = invalid.kind === 'body'
      ? selectedCuts.filter((candidate) => !selectedCuts.some((other) => (
        other !== candidate && other.faceCount > candidate.faceCount && setContains(other.faceSet, candidate.faceSet)
      ))).sort((left, right) => left.score - right.score)[0]
      : selectedCuts.find((candidate) => candidate.separation === invalid.separation);
    if (!cut) break;
    selectedCuts = selectedCuts.filter((candidate) => candidate !== cut);
    regions = materializeContourRegions(mesh, development.levels, sweep, selectedCuts, options);
  }

  return {
    mesh,
    distances,
    maximumDistance,
    developmentSource: development.source,
    developmentSpan,
    terminalCandidates: sweep.persistentTips.length,
    rawTerminalCandidates: maxima.length,
    minimumTipPersistence: sweep.minimumTipPersistence,
    minimumTipFaces: sweep.minimumTipFaces,
    contoursTested: sweep.records.length,
    simpleLoopContours,
    branchyContoursRejected,
    tiplessContoursRejected,
    neckCandidates: candidates.length,
    acceptedNecks: selectedCuts.length,
    minimumPartFaces,
    minimumRootFaces,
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
