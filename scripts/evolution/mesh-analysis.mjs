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

function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale(a, amount) {
  return { x: a.x * amount, y: a.y * amount, z: a.z * amount };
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

function normalize(a) {
  const magnitude = length(a) || 1;
  return scale(a, 1 / magnitude);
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

  const faceAreas = faces.map((face) => triangleArea(...face.map((vertex) => nodes[vertex])));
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
    faceAreas,
    totalArea: faceAreas.reduce((sum, area) => sum + area, 0),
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

function patchVertexLinkValid(mesh, faceSet, vertex, boundaryVertices) {
  const incidentFaces = (mesh.vertexFaces[vertex] || []).filter((face) => faceSet.has(face));
  if (!incidentFaces.length) return false;
  const link = new Map();
  for (const faceIndex of incidentFaces) {
    const others = mesh.faces[faceIndex].filter((candidate) => candidate !== vertex);
    if (others.length !== 2) return false;
    for (const other of others) if (!link.has(other)) link.set(other, new Set());
    link.get(others[0]).add(others[1]);
    link.get(others[1]).add(others[0]);
  }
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
  if (seen.size !== link.size) return false;
  const degrees = [...link.values()].map((neighbors) => neighbors.size);
  if (boundaryVertices.has(vertex)) {
    return degrees.filter((degree) => degree === 1).length === 2
      && degrees.every((degree) => degree === 1 || degree === 2);
  }
  return degrees.length >= 3 && degrees.every((degree) => degree === 2);
}

function orderedLoopVertices(componentVertices, boundaryAdjacency) {
  const start = Math.min(...componentVertices);
  const ordered = [];
  let previous = null;
  let current = start;
  for (let step = 0; step <= componentVertices.length; step++) {
    ordered.push(current);
    const neighbors = [...(boundaryAdjacency.get(current) || [])].sort((left, right) => left - right);
    const next = neighbors.find((candidate) => candidate !== previous
      && (candidate !== start || ordered.length === componentVertices.length))
      ?? neighbors.find((candidate) => candidate !== previous);
    if (next === start) break;
    if (next === undefined || ordered.includes(next)) return [];
    previous = current;
    current = next;
  }
  return ordered.length === componentVertices.length ? ordered : [];
}

function loopDescriptor(mesh, vertices, edgeKeys, levels) {
  const points = vertices.map((vertex) => mesh.nodes[vertex]);
  const center = points.reduce((sum, point) => add(sum, point), { x: 0, y: 0, z: 0 });
  const centroid = scale(center, 1 / Math.max(1, points.length));
  let areaVector = { x: 0, y: 0, z: 0 };
  for (let index = 0; index < points.length; index++) {
    areaVector = add(areaVector, cross(
      sub(points[index], centroid),
      sub(points[(index + 1) % points.length], centroid),
    ));
  }
  const normal = normalize(areaVector);
  const projectedArea = length(areaVector) * 0.5;
  const edgeLengths = edgeKeys.map((key) => {
    const [a, b] = key.split(':').map(Number);
    return distance(mesh.nodes[a], mesh.nodes[b]);
  });
  const perimeter = edgeLengths.reduce((sum, value) => sum + value, 0);
  const averageEdge = mean(edgeLengths);
  const edgeDeviation = Math.sqrt(mean(edgeLengths.map((value) => (value - averageEdge) ** 2)));
  const equivalentRadius = perimeter / (Math.PI * 2);
  const planarity = equivalentRadius > EPSILON
    ? Math.sqrt(mean(points.map((point) => dot(sub(point, centroid), normal) ** 2))) / equivalentRadius
    : 0;
  return {
    loopKey: `loop:${edgeKeys.length}:${fnv1a([...edgeKeys].sort().join('|'))}`,
    vertices,
    edgeKeys: [...edgeKeys].sort(),
    edgeCount: edgeKeys.length,
    vertexCount: vertices.length,
    simple: vertices.length === edgeKeys.length && vertices.length >= 3,
    perimeter,
    center: centroid,
    normal,
    equivalentRadius,
    circularity: perimeter > EPSILON ? clamp01(4 * Math.PI * projectedArea / (perimeter ** 2)) : 0,
    planarity,
    edgeVariation: averageEdge > EPSILON ? edgeDeviation / averageEdge : 0,
    meanLevel: levels ? mean(vertices.map((vertex) => levels[vertex]).filter(Number.isFinite)) : 0,
  };
}

function patchTopology(mesh, faceIndices, levels = null) {
  const faceSet = new Set(faceIndices);
  const vertexSet = new Set();
  const edgeSet = new Set();
  for (const faceIndex of faceIndices) {
    const face = mesh.faces[faceIndex];
    for (const vertex of face) vertexSet.add(vertex);
    for (let edge = 0; edge < 3; edge++) edgeSet.add(pairKey(face[edge], face[(edge + 1) % 3]));
  }
  const boundaryEdges = [];
  let overboundEdges = 0;
  let orientationDefects = 0;
  for (const key of edgeSet) {
    const incidents = (mesh.edgeFaces.get(key) || []).filter((incident) => faceSet.has(incident.face));
    if (incidents.length === 1) boundaryEdges.push(key);
    if (incidents.length > 2) overboundEdges += 1;
    if (incidents.length === 2
      && directedKey(incidents[0].a, incidents[0].b) === directedKey(incidents[1].a, incidents[1].b)) {
      orientationDefects += 1;
    }
  }
  const boundaryAdjacency = new Map();
  for (const key of boundaryEdges) {
    const [a, b] = key.split(':').map(Number);
    if (!boundaryAdjacency.has(a)) boundaryAdjacency.set(a, new Set());
    if (!boundaryAdjacency.has(b)) boundaryAdjacency.set(b, new Set());
    boundaryAdjacency.get(a).add(b);
    boundaryAdjacency.get(b).add(a);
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
    const simple = vertices.every((vertex) => boundaryAdjacency.get(vertex)?.size === 2)
      && loopEdges.length === vertices.length;
    const ordered = simple ? orderedLoopVertices(vertices, boundaryAdjacency) : [];
    loops.push(loopDescriptor(mesh, ordered.length ? ordered : vertices, loopEdges, levels));
  }
  loops.sort((left, right) => left.meanLevel - right.meanLevel || left.loopKey.localeCompare(right.loopKey));
  const boundaryVertices = new Set(boundaryAdjacency.keys());
  const vertexLinkDefects = [...vertexSet]
    .filter((vertex) => !patchVertexLinkValid(mesh, faceSet, vertex, boundaryVertices))
    .length;
  const vertexDegrees = new Map([...vertexSet].map((vertex) => [vertex, 0]));
  for (const key of edgeSet) {
    const [a, b] = key.split(':').map(Number);
    vertexDegrees.set(a, (vertexDegrees.get(a) || 0) + 1);
    vertexDegrees.set(b, (vertexDegrees.get(b) || 0) + 1);
  }
  const charges = [...vertexSet].map((vertex) => (
    (boundaryVertices.has(vertex) ? 4 : 6) - (vertexDegrees.get(vertex) || 0)
  ));
  const eulerCharacteristic = vertexSet.size - edgeSet.size + faceIndices.length;
  const curvatureCharge = charges.reduce((sum, value) => sum + value, 0);
  const absoluteCurvatureCharge = charges.reduce((sum, value) => sum + Math.abs(value), 0);
  const requiredCurvatureCharge = 6 * eulerCharacteristic;
  const interiorCharges = [...vertexSet]
    .filter((vertex) => !boundaryVertices.has(vertex))
    .map((vertex) => 6 - mesh.adjacency[vertex].size);
  const positiveInteriorCharge = interiorCharges
    .filter((value) => value > 0)
    .reduce((sum, value) => sum + value, 0);
  const negativeInteriorCharge = interiorCharges
    .filter((value) => value < 0)
    .reduce((sum, value) => sum + Math.abs(value), 0);
  const positiveInteriorDefectCount = interiorCharges.filter((value) => value > 0).length;
  const negativeInteriorDefectCount = interiorCharges.filter((value) => value < 0).length;
  const excessCurvatureCharge = 2 * Math.min(positiveInteriorCharge, negativeInteriorCharge);
  const area = faceIndices.reduce((sum, face) => sum + (mesh.faceAreas?.[face] || 0), 0);
  const regionCenter = faceIndices.reduce((sum, face) => {
    const faceCenter = scale(mesh.faces[face]
      .map((vertex) => mesh.nodes[vertex])
      .reduce((total, point) => add(total, point), { x: 0, y: 0, z: 0 }), 1 / 3);
    return add(sum, scale(faceCenter, mesh.faceAreas?.[face] || 0));
  }, { x: 0, y: 0, z: 0 });
  return {
    connectedComponents: connectedFaceComponents(mesh, faceSet).length,
    boundaryEdges,
    boundaryEdgeCount: boundaryEdges.length,
    loopCount: loops.length,
    loops,
    simpleBoundary: loops.every((loop) => loop.simple),
    perimeter: loops.reduce((sum, loop) => sum + loop.perimeter, 0),
    edgeVariation: mean(loops.map((loop) => loop.edgeVariation)),
    eulerCharacteristic,
    genus: Math.max(0, (2 - loops.length - eulerCharacteristic) / 2),
    area,
    center: area > EPSILON ? scale(regionCenter, 1 / area) : { x: 0, y: 0, z: 0 },
    overboundEdges,
    vertexLinkDefects,
    orientationDefects,
    curvatureCharge,
    requiredCurvatureCharge,
    curvatureChargeError: Math.abs(curvatureCharge - requiredCurvatureCharge),
    absoluteCurvatureCharge,
    positiveInteriorCharge,
    negativeInteriorCharge,
    positiveInteriorDefectCount,
    negativeInteriorDefectCount,
    excessCurvatureCharge,
    curvatureCleanliness: round(Math.exp(-excessCurvatureCharge / 12)),
  };
}

export function analyzeSurfacePatchTopology(graphOrMesh, faceIndices = null) {
  const mesh = graphOrMesh?.edgeFaces && Array.isArray(graphOrMesh.faces)
    ? graphOrMesh
    : buildSurfaceMesh(graphOrMesh);
  const selectedFaces = faceIndices || mesh.faces.map((_, index) => index);
  return patchTopology(mesh, selectedFaces);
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
      const topology = patchTopology(mesh, faceIndices, levels);
      const record = {
        id: `${levelIndex}:${componentIndex}`,
        levelIndex,
        threshold,
        faceIndices,
        faceSet: new Set(faceIndices),
        faceCount: faceIndices.length,
        area: topology.area,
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
  const persistentTipAnalysis = analyzePersistentTips(records, mesh, options);
  return {
    thresholds,
    records,
    levels,
    ...persistentTipAnalysis,
  };
}

function analyzePersistentTips(records, mesh, options) {
  const thresholds = records.map((record) => record.threshold);
  const levelSpan = Math.max(0, ...thresholds) - Math.min(...thresholds);
  const minimumPersistence = Math.max(
    options.minimumTipPersistenceLevels ?? 2,
    levelSpan * (options.minimumTipPersistenceRatio ?? 0.10),
  );
  const minimumSupportFaces = Math.max(
    options.minimumTipFaces ?? 12,
    Math.ceil(mesh.faces.length * (options.minimumTipFaceRatio ?? 0.01)),
  );
  const minimumSupportArea = mesh.totalArea * (options.minimumTipAreaRatio ?? 0.01);
  const features = [];
  const ordered = [...records].sort((left, right) => (
    left.levelIndex - right.levelIndex || left.id.localeCompare(right.id)
  ));
  for (const record of ordered) {
    const branches = new Map();
    for (const child of record.children) {
      const feature = child.survivingTip;
      if (!feature) continue;
      const support = branches.get(feature) || { faces: 0, area: 0 };
      branches.set(feature, {
        faces: Math.max(support.faces, child.faceCount),
        area: Math.max(support.area, child.area),
      });
    }
    if (!branches.size) {
      const feature = {
        id: `tip:${record.id}`,
        birthRecord: record,
        birthThreshold: record.threshold,
        birthOrder: record.developmentOrder,
        mergeThreshold: null,
        supportFaceCount: 0,
        supportArea: 0,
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
    for (const [feature, support] of ranked.slice(1)) {
      if (feature.mergeThreshold !== null) continue;
      feature.mergeThreshold = record.threshold;
      feature.supportFaceCount = support.faces;
      feature.supportArea = support.area;
      feature.persistence = Math.max(0, feature.birthThreshold - record.threshold);
    }
  }
  for (const root of records.filter((record) => !record.parent)) {
    const feature = root.survivingTip;
    if (!feature || feature.mergeThreshold !== null) continue;
    feature.mergeThreshold = root.threshold;
    feature.supportFaceCount = root.faceCount;
    feature.supportArea = root.area;
    feature.persistence = Math.max(0, feature.birthThreshold - root.threshold);
  }
  const qualifiedTips = features.filter((feature) => (
    feature.persistence >= minimumPersistence
    && feature.supportFaceCount >= minimumSupportFaces
    && feature.supportArea >= minimumSupportArea
  ));
  const maximumParts = Math.max(1, Math.round(options.maximumParts ?? 24));
  const completeTreeTipBudget = maximumParts <= 1 ? 1 : Math.floor(maximumParts / 2);
  const maximumPersistentTips = Math.max(
    1,
    Math.min(
      completeTreeTipBudget,
      Math.round(options.maximumPersistentTips ?? completeTreeTipBudget),
    ),
  );
  const persistentTips = [...qualifiedTips].sort((left, right) => (
    right.persistence - left.persistence
    || right.supportArea - left.supportArea
    || right.supportFaceCount - left.supportFaceCount
    || left.id.localeCompare(right.id)
  )).slice(0, maximumPersistentTips);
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
    persistentTipCandidates: qualifiedTips.length,
    prunedPersistentTips: Math.max(0, qualifiedTips.length - persistentTips.length),
    maximumPersistentTips,
    minimumTipPersistence: round(minimumPersistence),
    minimumTipFaces: minimumSupportFaces,
    minimumTipArea: round(minimumSupportArea),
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

function persistentTipSignature(record) {
  return record.persistentTips.map((tip) => tip.id).sort().join('|');
}

function structuralAttachment(record) {
  const signature = persistentTipSignature(record);
  if (!signature) return null;
  let parent = record.parent;
  let steps = 1;
  while (parent) {
    const parentSignature = persistentTipSignature(parent);
    if (parentSignature && parentSignature !== signature
      && parent.persistentTips.length > record.persistentTips.length) {
      return { record: parent, steps };
    }
    parent = parent.parent;
    steps += 1;
  }
  return null;
}

function contourCutCandidates(mesh, sweep, options) {
  const minimumPartFaces = Math.max(
    options.minimumRegionFaces ?? 24,
    Math.ceil(mesh.faces.length * (options.minimumPartFaceRatio ?? 0.02)),
  );
  const minimumRootFaces = Math.max(
    minimumPartFaces,
    Math.ceil(mesh.faces.length * (options.minimumRootFaceRatio ?? 0.02)),
  );
  const minimumPartArea = mesh.totalArea * (options.minimumPartAreaRatio ?? 0.01);
  const minimumRootArea = mesh.totalArea * (options.minimumRootAreaRatio ?? 0.03);
  const maximumLoopEdgeVariation = options.maximumLoopEdgeVariation ?? 0.60;
  const minimumRootExpansion = options.minimumRootExpansion ?? 1.35;
  const minimumTipBulge = options.minimumTipBulge ?? 1.25;
  const minimumStructuralExpansion = options.minimumStructuralExpansion ?? 1.15;
  const minimumFacesPerBoundaryEdge = options.minimumFacesPerBoundaryEdge ?? 2.25;
  const contourWindow = options.contourWindow ?? 5;
  const neckContourWindow = options.neckContourWindow ?? 2;
  const minimumAttachmentSteps = options.minimumAttachmentSteps ?? 3;
  const minimumCutConfidence = options.minimumCutConfidence ?? 0.30;
  const candidates = [];
  const supportedCandidates = [];
  let simpleLoopContours = 0;
  let unsupportedLoopContours = 0;
  let branchyContoursAccepted = 0;
  let branchyContoursRejected = 0;
  let tiplessContoursRejected = 0;
  for (const record of sweep.records) {
    const topology = record.topology;
    if (record.faceCount < minimumPartFaces
      || mesh.faces.length - record.faceCount < minimumRootFaces
      || record.area < minimumPartArea
      || mesh.totalArea - record.area < minimumRootArea) continue;
    if (topology.connectedComponents !== 1
      || topology.loopCount !== 1
      || !topology.simpleBoundary
      || topology.eulerCharacteristic !== 1
      || topology.vertexLinkDefects
      || topology.overboundEdges
      || topology.perimeter <= EPSILON) continue;
    simpleLoopContours += 1;
    const tipCount = record.persistentTips.length;
    if (tipCount < 1) {
      tiplessContoursRejected += 1;
      continue;
    }
    const minimumReferenceFaces = Math.ceil(
      topology.boundaryEdgeCount * minimumFacesPerBoundaryEdge,
    );
    if (record.faceCount < minimumReferenceFaces
      || mesh.faces.length - record.faceCount < minimumReferenceFaces) {
      unsupportedLoopContours += 1;
      continue;
    }
    const attachment = structuralAttachment(record);
    const structuralEvent = attachment
      && attachment.steps >= minimumAttachmentSteps
      && attachment.steps <= contourWindow;
    const older = nearbyContourRecords(record, 'parent', contourWindow)
      .filter((entry) => entry.topology.perimeter > EPSILON);
    const younger = nearbyContourRecords(record, 'children', contourWindow)
      .filter((entry) => entry.topology.perimeter > EPSILON);
    const localOlder = nearbyContourRecords(record, 'parent', neckContourWindow)
      .filter((entry) => entry.topology.perimeter > EPSILON);
    const localYounger = nearbyContourRecords(record, 'children', neckContourWindow)
      .filter((entry) => entry.topology.perimeter > EPSILON);
    const immediateOlder = older[0];
    const olderPerimeter = immediateOlder?.topology.perimeter || topology.perimeter;
    const olderEdges = immediateOlder?.topology.boundaryEdgeCount || topology.boundaryEdgeCount;
    const rootPeakExpansionRatio = older.length
      ? Math.max(...older.map((entry) => (
          Math.max(
            entry.topology.perimeter / topology.perimeter,
            entry.topology.boundaryEdgeCount / Math.max(1, topology.boundaryEdgeCount),
          )
        )))
      : 1;
    const youngerPerimeter = younger.length
      ? Math.max(...younger.map((entry) => entry.topology.perimeter))
      : topology.perimeter;
    const youngerEdges = younger.length
      ? Math.max(...younger.map((entry) => entry.topology.boundaryEdgeCount))
      : topology.boundaryEdgeCount;
    const rootPerimeterRatio = olderPerimeter / topology.perimeter;
    const rootEdgeRatio = olderEdges / Math.max(1, topology.boundaryEdgeCount);
    const rootExpansionRatio = Math.max(rootPerimeterRatio, rootEdgeRatio);
    const tipPerimeterRatio = youngerPerimeter / topology.perimeter;
    const tipEdgeRatio = youngerEdges / Math.max(1, topology.boundaryEdgeCount);
    const tipBulgeRatio = Math.max(tipPerimeterRatio, tipEdgeRatio);
    const localExpansionRatio = (entries) => entries.length
      ? Math.max(...entries.flatMap((entry) => [
          entry.topology.perimeter / topology.perimeter,
          entry.topology.boundaryEdgeCount / Math.max(1, topology.boundaryEdgeCount),
        ]))
      : 1;
    const rootLocalExpansionRatio = localExpansionRatio(localOlder);
    const tipLocalExpansionRatio = localExpansionRatio(localYounger);
    const neckProminence = Math.min(rootLocalExpansionRatio, tipLocalExpansionRatio);
    const structural = structuralEvent
      && rootPeakExpansionRatio >= minimumStructuralExpansion;
    const loopRegularEnough = topology.edgeVariation <= maximumLoopEdgeVariation;
    const localNeck = loopRegularEnough
      && rootLocalExpansionRatio >= minimumRootExpansion
      && tipLocalExpansionRatio >= minimumTipBulge;
    const balance = Math.min(record.area, mesh.totalArea - record.area)
      / Math.max(record.area, mesh.totalArea - record.area);
    const persistence = record.persistentTips.map((tip) => tip.persistence);
    const supportFaces = record.persistentTips.map((tip) => tip.supportFaceCount);
    const supportAreas = record.persistentTips.map((tip) => tip.supportArea);
    const rootEvidence = clamp01(
      (rootPeakExpansionRatio - 1) / Math.max(0.15, minimumStructuralExpansion - 1),
    );
    const tipEvidence = clamp01(
      (tipBulgeRatio - 1) / Math.max(0.15, minimumTipBulge - 1),
    );
    const loopEvidence = clamp01(1 - topology.edgeVariation / Math.max(EPSILON, maximumLoopEdgeVariation));
    const persistenceEvidence = clamp01(
      Math.min(...persistence) / Math.max(EPSILON, sweep.minimumTipPersistence * 2),
    );
    const supportEvidence = clamp01(Math.min(
      Math.min(...supportFaces) / Math.max(1, sweep.minimumTipFaces * 2),
      Math.min(...supportAreas) / Math.max(EPSILON, sweep.minimumTipArea * 2),
    ));
    const score = clamp01(
      (structural ? 0.32 : 0)
      + rootEvidence * 0.18
      + tipEvidence * 0.14
      + loopEvidence * 0.12
      + persistenceEvidence * 0.12
      + supportEvidence * 0.07
      + Math.sqrt(balance) * 0.05,
    );
    const balanceScore = clamp01(
      loopEvidence * 0.30
      + persistenceEvidence * 0.20
      + supportEvidence * 0.20
      + Math.sqrt(balance) * 0.30,
    );
    const candidate = {
      ...record,
      score,
      balanceScore,
      branchKey: persistentTipSignature(record),
      structuralAttachment: Boolean(structural),
      attachmentSteps: attachment?.steps ?? null,
      separation: {
        threshold: round(record.threshold),
        evidence: structural ? 'tree-merge' : localNeck ? 'neck' : 'supported-contour',
        localNeck,
        attachmentSteps: attachment?.steps ?? null,
        loopKey: topology.loops[0]?.loopKey || null,
        loopCount: topology.loopCount,
        boundaryEdgeCount: topology.boundaryEdgeCount,
        perimeter: round(topology.perimeter),
        patchEulerCharacteristic: topology.eulerCharacteristic,
        tipCount,
        tipPersistence: round(Math.min(...persistence)),
        tipSupportFaces: Math.min(...supportFaces),
        loopEdgeVariation: round(topology.edgeVariation),
        rootExpansionRatio: round(rootExpansionRatio),
        rootPeakExpansionRatio: round(rootPeakExpansionRatio),
        rootPerimeterRatio: round(rootPerimeterRatio),
        rootEdgeRatio: round(rootEdgeRatio),
        rootLocalExpansionRatio: round(rootLocalExpansionRatio),
        tipPerimeterRatio: round(tipPerimeterRatio),
        tipEdgeRatio: round(tipEdgeRatio),
        tipBulgeRatio: round(tipBulgeRatio),
        tipLocalExpansionRatio: round(tipLocalExpansionRatio),
        neckProminence: round(neckProminence),
        neckScore: round(score),
      },
    };
    supportedCandidates.push(candidate);
    if (!structural && !localNeck) continue;
    if (score < minimumCutConfidence) {
      if (tipCount > 1) branchyContoursRejected += 1;
      continue;
    }
    if (tipCount > 1) branchyContoursAccepted += 1;
    candidates.push(candidate);
  }
  return {
    candidates,
    supportedCandidates,
    minimumPartFaces,
    minimumRootFaces,
    minimumPartArea,
    minimumRootArea,
    minimumCutConfidence,
    simpleLoopContours,
    unsupportedLoopContours,
    branchyContoursAccepted,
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

function cutCompatibleWithSelection(
  candidate,
  selected,
  minimumPartFaces,
  minimumPartArea,
) {
  for (const existing of selected) {
    const overlap = setIntersectionSize(candidate.faceSet, existing.faceSet);
    if (overlap === 0) continue;
    const smallerFaces = Math.min(candidate.faceCount, existing.faceCount);
    if (overlap !== smallerFaces
      || Math.abs(candidate.faceCount - existing.faceCount) < minimumPartFaces
      || Math.abs(candidate.area - existing.area) < minimumPartArea) {
      return false;
    }
  }
  return true;
}

function selectContourCuts(
  candidates,
  supportedCandidates,
  minimumPartFaces,
  minimumPartArea,
  options,
) {
  const selected = [];
  const maximumCuts = Math.max(0, (options.maximumParts ?? 24) - 1);
  if (maximumCuts === 0) return selected;
  const primary = new Set(candidates);
  const singletonGroups = new Map();
  for (const candidate of supportedCandidates.filter((entry) => entry.persistentTips.length === 1)) {
    const tipId = candidate.persistentTips[0].id;
    if (!singletonGroups.has(tipId)) singletonGroups.set(tipId, []);
    singletonGroups.get(tipId).push(candidate);
  }
  const singletonOrder = [...singletonGroups.entries()].sort(([, left], [, right]) => {
    const leftTip = left[0].persistentTips[0];
    const rightTip = right[0].persistentTips[0];
    return rightTip.persistence - leftTip.persistence
      || rightTip.supportArea - leftTip.supportArea
      || rightTip.supportFaceCount - leftTip.supportFaceCount
      || leftTip.id.localeCompare(rightTip.id);
  });
  for (const [, tipCandidates] of singletonOrder) {
    const eligibleCandidates = tipCandidates.some((candidate) => primary.has(candidate))
      ? tipCandidates.filter((candidate) => primary.has(candidate))
      : singletonGroups.size > 1
        ? tipCandidates
        : [];
    const candidate = [...eligibleCandidates].sort((left, right) => (
      Number(primary.has(right)) - Number(primary.has(left))
      || Number(right.structuralAttachment) - Number(left.structuralAttachment)
      || right.score - left.score
      || right.balanceScore - left.balanceScore
      || right.area - left.area
      || left.id.localeCompare(right.id)
    )).find((entry) => cutCompatibleWithSelection(
      entry,
      selected,
      minimumPartFaces,
      minimumPartArea,
    ));
    if (!candidate) continue;
    selected.push(candidate);
    if (selected.length >= maximumCuts) return selected;
  }
  const grouped = new Map();
  for (const candidate of candidates.filter((entry) => entry.persistentTips.length > 1)) {
    const current = grouped.get(candidate.branchKey);
    const better = !current
      || candidate.score > current.score
      || (candidate.score === current.score
        && Number(candidate.structuralAttachment) > Number(current.structuralAttachment))
      || (candidate.score === current.score
        && candidate.structuralAttachment === current.structuralAttachment
        && (candidate.attachmentSteps ?? Infinity) < (current.attachmentSteps ?? Infinity));
    if (better) grouped.set(candidate.branchKey, candidate);
  }
  for (const candidate of [...grouped.values()].sort((left, right) => (
    left.persistentTips.length - right.persistentTips.length
    || right.score - left.score
    || left.area - right.area
    || left.id.localeCompare(right.id)
  ))) {
    if (!cutCompatibleWithSelection(
      candidate,
      selected,
      minimumPartFaces,
      minimumPartArea,
    )) continue;
    selected.push(candidate);
    if (selected.length >= maximumCuts) break;
  }
  return selected;
}

function vectorArray(value) {
  return [round(value.x), round(value.y), round(value.z)];
}

function publicLoopDescriptor(mesh, loop) {
  return {
    loopKey: loop.loopKey,
    vertexIndices: [...loop.vertices],
    vertexIds: loop.vertices.map((vertex) => String(mesh.nodes[vertex]?.id ?? vertex)),
    edgeCount: loop.edgeCount,
    vertexCount: loop.vertexCount,
    center: vectorArray(loop.center),
    normal: vectorArray(loop.normal),
    equivalentRadius: round(loop.equivalentRadius),
    circularity: round(loop.circularity),
    planarity: round(loop.planarity),
    edgeVariation: round(loop.edgeVariation),
    meanLevel: round(loop.meanLevel),
  };
}

function orientationForRegion(topology, attachments) {
  const inlet = attachments.find((attachment) => attachment.role === 'inlet') || null;
  const outlets = attachments.filter((attachment) => attachment.role === 'outlet');
  const center = topology.center;
  const flowDirection = (attachment) => {
    const loopCenter = {
      x: attachment.loop.center[0],
      y: attachment.loop.center[1],
      z: attachment.loop.center[2],
    };
    return attachment.role === 'inlet'
      ? normalize(sub(center, loopCenter))
      : normalize(sub(loopCenter, center));
  };
  const inletDirection = inlet ? flowDirection(inlet) : null;
  const outletDirections = outlets.map(flowDirection);
  let primary = inletDirection;
  if (!primary && outletDirections.length) {
    primary = normalize(outletDirections.reduce((sum, direction) => add(sum, direction), { x: 0, y: 0, z: 0 }));
  }
  if (!primary || length(primary) < EPSILON) primary = { x: 1, y: 0, z: 0 };
  const candidate = outletDirections.find((direction) => Math.abs(dot(direction, primary)) < 0.95)
    || (Math.abs(primary.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 });
  const secondary = normalize(sub(candidate, scale(primary, dot(candidate, primary))));
  const tertiary = normalize(cross(primary, secondary));
  return {
    center: vectorArray(center),
    axes: [vectorArray(primary), vectorArray(secondary), vectorArray(tertiary)],
    inletDirection: inletDirection ? vectorArray(inletDirection) : null,
    outletDirections: outletDirections.map(vectorArray),
  };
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
  const childIds = new Map([[0, []], ...orderedCuts.map((cut) => [cutIds.get(cut), []])]);
  const treeEdges = [];
  for (const cut of orderedCuts) {
    const childId = cutIds.get(cut);
    const parentId = parentCut.get(cut) ? cutIds.get(parentCut.get(cut)) : 0;
    childIds.get(parentId).push(childId);
    treeEdges.push({
      id: `edge:${parentId}:${childId}`,
      parentId,
      childId,
      loopKey: cut.separation.loopKey,
    });
  }
  const topLevel = orderedCuts.filter((cut) => !parentCut.get(cut));
  const bodyFaces = new Set(mesh.faces.map((_, index) => index));
  for (const cut of topLevel) for (const face of cut.faceSet) bodyFaces.delete(face);
  const rawRegions = [{
    id: 0,
    kind: 'body',
    parentId: null,
    childIds: childIds.get(0),
    separation: null,
    faceIndices: [...bodyFaces].sort((left, right) => left - right),
  }];
  for (const cut of orderedCuts) {
    const ownFaces = new Set(cut.faceIndices);
    for (const child of children.get(cut)) for (const face of child.faceSet) ownFaces.delete(face);
    rawRegions.push({
      id: cutIds.get(cut),
      parentId: parentCut.get(cut) ? cutIds.get(parentCut.get(cut)) : 0,
      childIds: childIds.get(cutIds.get(cut)),
      separation: cut.separation,
      faceIndices: [...ownFaces].sort((left, right) => left - right),
    });
  }
  const preliminary = rawRegions.map((region) => {
    const vertexIndices = [...new Set(region.faceIndices.flatMap((index) => mesh.faces[index]))];
    const faceSet = new Set(region.faceIndices);
    const patch = patchTopology(mesh, region.faceIndices, levels);
    const persistentTips = sweep.persistentTips.filter((feature) => (
      feature.birthRecord.faceIndices.some((face) => faceSet.has(face))
    ));
    const rawTipCount = plateauMaxima(mesh, levels, new Set(vertexIndices)).length;
    const inputEdgeCount = region.parentId === null ? 0 : 1;
    const outputEdgeCount = region.childIds.length;
    const kind = region.parentId === null
      ? 'body'
      : outputEdgeCount === 0
        ? 'terminal'
        : outputEdgeCount === 1
          ? 'segment'
          : 'branch';
    const expectedTipCount = outputEdgeCount === 0 ? 1 : 0;
    return {
      ...region,
      kind,
      vertexIndices,
      geodesicStart: Math.min(...vertexIndices.map((vertex) => levels[vertex])),
      geodesicEnd: Math.max(...vertexIndices.map((vertex) => levels[vertex])),
      _patch: patch,
      _expectedTipCount: expectedTipCount,
      _persistentTipCount: persistentTips.length,
      _rawTipCount: rawTipCount,
      _inputEdgeCount: inputEdgeCount,
      _outputEdgeCount: outputEdgeCount,
    };
  });
  const regionById = new Map(preliminary.map((region) => [region.id, region]));
  const loopOccurrences = new Map();
  const regions = preliminary.map((region) => {
    const patch = region._patch;
    const attachments = [];
    for (const edge of treeEdges) {
      let role = null;
      let neighborId = null;
      if (edge.parentId === region.id) {
        role = 'outlet';
        neighborId = edge.childId;
      } else if (edge.childId === region.id) {
        role = 'inlet';
        neighborId = edge.parentId;
      }
      if (!role) continue;
      const loop = patch.loops.find((candidate) => candidate.loopKey === edge.loopKey);
      if (!loop) continue;
      const occurrence = loopOccurrences.get(edge.id) || 0;
      loopOccurrences.set(edge.id, occurrence + 1);
      attachments.push({
        edgeId: edge.id,
        neighborId: String(neighborId),
        role,
        loopKey: edge.loopKey,
        loop: publicLoopDescriptor(mesh, loop),
      });
    }
    attachments.sort((left, right) => (
      (left.role === 'inlet' ? -1 : 1) - (right.role === 'inlet' ? -1 : 1)
      || left.edgeId.localeCompare(right.edgeId)
    ));
    const expectedBoundaryLoopCount = region._inputEdgeCount + region._outputEdgeCount;
    const minimumReferenceFaces = Math.ceil(
      patch.boundaryEdgeCount * (options.minimumFacesPerBoundaryEdge ?? 2.25),
    );
    const referenceSupported = patch.boundaryEdgeCount === 0
      || region.faceIndices.length >= minimumReferenceFaces;
    const mappedLoopKeys = new Set(attachments.map((attachment) => attachment.loopKey));
    const treeMapped = attachments.length === expectedBoundaryLoopCount
      && patch.loops.length === expectedBoundaryLoopCount
      && mappedLoopKeys.size === expectedBoundaryLoopCount
      && patch.loops.every((loop) => mappedLoopKeys.has(loop.loopKey));
    const unresolvedTipCount = Math.abs(region._persistentTipCount - region._expectedTipCount);
    const partitionValid = patch.connectedComponents === 1
      && patch.simpleBoundary
      && patch.overboundEdges === 0
      && patch.vertexLinkDefects === 0
      && patch.orientationDefects === 0
      && patch.curvatureChargeError === 0
      && patch.genus === 0
      && patch.loopCount === expectedBoundaryLoopCount
      && patch.eulerCharacteristic === 2 - expectedBoundaryLoopCount
      && treeMapped
      && referenceSupported;
    const topologyValid = partitionValid && unresolvedTipCount === 0;
    const orientation = orientationForRegion(patch, attachments);
    return {
      id: region.id,
      kind: region.kind,
      parentId: region.parentId,
      childIds: region.childIds.map(String),
      separation: region.separation,
      faceIndices: region.faceIndices,
      vertexIndices: region.vertexIndices,
      geodesicStart: region.geodesicStart,
      geodesicEnd: region.geodesicEnd,
      attachments,
      orientation,
      topology: {
        connectedComponents: patch.connectedComponents,
        boundaryEdgeCount: patch.boundaryEdgeCount,
        boundaryLoopCount: patch.loopCount,
        expectedBoundaryLoopCount,
        inputEdgeCount: region._inputEdgeCount,
        outputEdgeCount: region._outputEdgeCount,
        simpleBoundary: patch.simpleBoundary,
        treeMapped,
        tipCount: region._persistentTipCount,
        expectedTipCount: region._expectedTipCount,
        unresolvedTipCount,
        rawTipCount: region._rawTipCount,
        ignoredMicroTipCount: Math.max(0, region._rawTipCount - region._persistentTipCount),
        eulerCharacteristic: patch.eulerCharacteristic,
        expectedEulerCharacteristic: 2 - expectedBoundaryLoopCount,
        genus: round(patch.genus),
        overboundEdges: patch.overboundEdges,
        vertexLinkDefects: patch.vertexLinkDefects,
        orientationDefects: patch.orientationDefects,
        curvatureCharge: patch.curvatureCharge,
        requiredCurvatureCharge: patch.requiredCurvatureCharge,
        curvatureChargeError: patch.curvatureChargeError,
        absoluteCurvatureCharge: patch.absoluteCurvatureCharge,
        positiveInteriorCharge: patch.positiveInteriorCharge,
        negativeInteriorCharge: patch.negativeInteriorCharge,
        positiveInteriorDefectCount: patch.positiveInteriorDefectCount,
        negativeInteriorDefectCount: patch.negativeInteriorDefectCount,
        excessCurvatureCharge: patch.excessCurvatureCharge,
        curvatureCleanliness: patch.curvatureCleanliness,
        minimumReferenceFaces,
        referenceSupported,
        partitionValid,
        valid: topologyValid,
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
  const depths = new Map([[0, 0]]);
  const queue = [0];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const id = queue[cursor];
    const region = regionById.get(id);
    for (const childId of region?.childIds || []) {
      depths.set(childId, (depths.get(id) || 0) + 1);
      queue.push(childId);
    }
  }
  const faceAssignments = regions.flatMap((region) => region.faceIndices);
  const edgeMappingsValid = treeEdges.every((edge) => loopOccurrences.get(edge.id) === 2);
  const tree = {
    rootId: '0',
    nodeCount: regions.length,
    edgeCount: treeEdges.length,
    maximumDepth: Math.max(0, ...depths.values()),
    branchNodes: regions.filter((region) => region.topology.outputEdgeCount >= 2).length,
    leaves: regions.filter((region) => region.topology.outputEdgeCount === 0).length,
    facePartitionValid: faceAssignments.length === mesh.faces.length
      && new Set(faceAssignments).size === mesh.faces.length,
    edgeMappingsValid,
    topologyValid: regions.every((region) => region.topology.valid),
    edges: treeEdges.map((edge) => ({
      ...edge,
      parentId: String(edge.parentId),
      childId: String(edge.childId),
    })),
  };
  tree.valid = tree.edgeCount === Math.max(0, tree.nodeCount - 1)
    && depths.size === regions.length
    && tree.facePartitionValid
    && tree.edgeMappingsValid
    && tree.topologyValid;
  return { regions, tree };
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

function regionArea(mesh, region) {
  return region.faceIndices.reduce((sum, face) => sum + (mesh.faceAreas[face] || 0), 0);
}

function partitionPressure(mesh, regions, options) {
  const maximumFaceRatio = Math.max(
    options.minimumPartFaceRatio ?? 0,
    options.maximumPartFaceRatio ?? 0.30,
  );
  const maximumAreaRatio = Math.max(
    options.minimumPartAreaRatio ?? 0,
    options.maximumPartAreaRatio ?? 0.35,
  );
  const entries = regions.map((region) => {
    const faceRatio = region.faceIndices.length / Math.max(1, mesh.faces.length);
    const areaRatio = regionArea(mesh, region) / Math.max(EPSILON, mesh.totalArea);
    const pressure = Math.max(
      faceRatio / Math.max(EPSILON, maximumFaceRatio),
      areaRatio / Math.max(EPSILON, maximumAreaRatio),
    );
    return { region, faceRatio, areaRatio, pressure };
  });
  return {
    entries,
    unresolvedTips: regions.reduce(
      (sum, region) => sum + region.topology.unresolvedTipCount,
      0,
    ),
    oversizedParts: entries.filter((entry) => entry.pressure > 1 + 1e-9).length,
    excess: entries.reduce((sum, entry) => sum + Math.max(0, entry.pressure - 1), 0),
    maximum: Math.max(0, ...entries.map((entry) => entry.pressure)),
    largestFaceRatio: Math.max(0, ...entries.map((entry) => entry.faceRatio)),
    largestAreaRatio: Math.max(0, ...entries.map((entry) => entry.areaRatio)),
  };
}

function pressureComparison(left, right) {
  return left.unresolvedTips - right.unresolvedTips
    || left.oversizedParts - right.oversizedParts
    || left.excess - right.excess
    || left.maximum - right.maximum;
}

function candidateExclusiveFaces(candidate, selectedCuts) {
  const faces = new Set(candidate.faceIndices);
  for (const selected of selectedCuts) {
    if (!setContains(candidate.faceSet, selected.faceSet)) continue;
    for (const face of selected.faceSet) faces.delete(face);
  }
  return faces;
}

function candidateSplitEstimate(
  mesh,
  materialized,
  candidate,
  selectedCuts,
  minimumPartFaces,
  minimumPartArea,
) {
  const exclusiveFaces = candidateExclusiveFaces(candidate, selectedCuts);
  if (exclusiveFaces.size < minimumPartFaces) return null;
  const firstFace = exclusiveFaces.values().next().value;
  const target = materialized.regions.find((region) => region.faceIndices.includes(firstFace));
  if (!target) return null;
  const targetFaces = new Set(target.faceIndices);
  if ([...exclusiveFaces].some((face) => !targetFaces.has(face))) return null;
  const remainderFaces = target.faceIndices.length - exclusiveFaces.size;
  if (remainderFaces < minimumPartFaces) return null;
  let exclusiveArea = 0;
  for (const face of exclusiveFaces) exclusiveArea += mesh.faceAreas[face] || 0;
  const targetArea = regionArea(mesh, target);
  if (exclusiveArea < minimumPartArea || targetArea - exclusiveArea < minimumPartArea) return null;
  const faceBalance = Math.min(exclusiveFaces.size, remainderFaces)
    / Math.max(exclusiveFaces.size, remainderFaces);
  const areaBalance = Math.min(exclusiveArea, targetArea - exclusiveArea)
    / Math.max(exclusiveArea, targetArea - exclusiveArea);
  return {
    target,
    balance: Math.min(faceBalance, areaBalance),
  };
}

function refineSupportedRegions(
  mesh,
  levels,
  sweep,
  selectedCuts,
  supportedCandidates,
  minimumPartFaces,
  minimumPartArea,
  options,
) {
  let cuts = [...selectedCuts];
  let materialized = materializeContourRegions(mesh, levels, sweep, cuts, options);
  const maximumCuts = Math.max(0, (options.maximumParts ?? 24) - 1);
  const activeTree = cuts.length > 0 || sweep.persistentTips.length > 1;
  if (!activeTree || cuts.length >= maximumCuts) {
    return { cuts, materialized };
  }
  while (cuts.length < maximumCuts) {
    const currentPressure = partitionPressure(mesh, materialized.regions, options);
    if (currentPressure.unresolvedTips === 0 && currentPressure.oversizedParts === 0) break;
    const ranked = [];
    for (const candidate of supportedCandidates) {
      if (cuts.includes(candidate)
        || !cutCompatibleWithSelection(
          candidate,
          cuts,
          minimumPartFaces,
          minimumPartArea,
        )) continue;
      const estimate = candidateSplitEstimate(
        mesh,
        materialized,
        candidate,
        cuts,
        minimumPartFaces,
        minimumPartArea,
      );
      if (!estimate) continue;
      const pressureEntry = currentPressure.entries.find(
        (entry) => entry.region === estimate.target,
      );
      if (!pressureEntry) continue;
      const singletonUnresolved = candidate.persistentTips.length === 1
        && estimate.target.topology.unresolvedTipCount > 0;
      if (!singletonUnresolved && pressureEntry.pressure <= 1 + 1e-9) continue;
      ranked.push({
        candidate,
        singletonUnresolved,
        targetPressure: pressureEntry.pressure,
        balance: estimate.balance,
      });
    }
    ranked.sort((left, right) => (
      Number(right.singletonUnresolved) - Number(left.singletonUnresolved)
      || right.targetPressure - left.targetPressure
      || right.balance - left.balance
      || Number(right.candidate.structuralAttachment)
        - Number(left.candidate.structuralAttachment)
      || right.candidate.balanceScore - left.candidate.balanceScore
      || right.candidate.score - left.candidate.score
      || left.candidate.id.localeCompare(right.candidate.id)
    ));
    let best = null;
    for (const entry of ranked.slice(0, 16)) {
      const trialCuts = [...cuts, entry.candidate];
      const trial = materializeContourRegions(mesh, levels, sweep, trialCuts, options);
      const supported = trial.regions.every((region) => (
        region.faceIndices.length >= minimumPartFaces
        && regionArea(mesh, region) >= minimumPartArea
        && region.topology.partitionValid
      ));
      if (!supported) continue;
      const pressure = partitionPressure(mesh, trial.regions, options);
      if (pressureComparison(pressure, currentPressure) >= -1e-9) continue;
      if (!best
        || pressureComparison(pressure, best.pressure) < -1e-9
        || (Math.abs(pressureComparison(pressure, best.pressure)) <= 1e-9
          && entry.balance > best.entry.balance)) {
        best = { entry, trialCuts, trial, pressure };
      }
    }
    if (!best) break;
    cuts = best.trialCuts;
    materialized = best.trial;
  }
  return { cuts, materialized };
}

function refineSerialNeckRegions(
  mesh,
  levels,
  sweep,
  selectedCuts,
  materialized,
  candidates,
  minimumPartFaces,
  minimumRootFaces,
  minimumPartArea,
  minimumRootArea,
  options,
) {
  const maximumCuts = Math.max(0, (options.maximumParts ?? 24) - 1);
  const minimumProminence = options.minimumSerialNeckProminence
    ?? Math.min(
      options.minimumRootExpansion ?? 1.35,
      options.minimumTipBulge ?? 1.25,
    );
  const activeTipIds = new Set(sweep.persistentTips.map((tip) => tip.id));
  const eligible = candidates.filter((candidate) => (
    candidate.separation.localNeck
    && candidate.separation.neckProminence >= minimumProminence
    && candidate.persistentTips.length > 0
    && candidate.persistentTips.every((tip) => activeTipIds.has(tip.id))
  ));
  const unselected = eligible.filter((candidate) => !selectedCuts.includes(candidate));
  if (!materialized.tree.valid || selectedCuts.length >= maximumCuts) {
    return {
      cuts: selectedCuts,
      materialized,
      candidates: unselected.length,
      supportedCandidates: 0,
      compatibleCandidates: 0,
      accepted: new Set(),
    };
  }

  const accepted = new Set();
  let compatibleCandidates = 0;
  let cuts = [...selectedCuts];
  let current = materialized;
  const validPartition = (trial) => (
    trial.tree.valid
    && trial.regions.every((region) => (
      region.faceIndices.length >= (
        region.kind === 'body' ? minimumRootFaces : minimumPartFaces
      )
      && regionArea(mesh, region) >= (
        region.kind === 'body' ? minimumRootArea : minimumPartArea
      )
      && region.topology.valid
    ))
  );
  const ranked = unselected
    .map((candidate) => ({
      candidate,
      estimate: candidateSplitEstimate(
        mesh,
        materialized,
        candidate,
        selectedCuts,
        minimumPartFaces,
        minimumPartArea,
      ),
    }))
    .filter((entry) => entry.estimate)
    .sort((left, right) => (
      right.candidate.separation.neckProminence
        - left.candidate.separation.neckProminence
      || right.estimate.balance - left.estimate.balance
      || right.candidate.score - left.candidate.score
      || right.candidate.balanceScore - left.candidate.balanceScore
      || right.candidate.area - left.candidate.area
      || left.candidate.id.localeCompare(right.candidate.id)
    ));
  for (const entry of ranked) {
    if (cuts.length >= maximumCuts) break;
    if (!cutCompatibleWithSelection(
      entry.candidate,
      cuts,
      minimumPartFaces,
      minimumPartArea,
    )) continue;
    const estimate = candidateSplitEstimate(
      mesh,
      current,
      entry.candidate,
      cuts,
      minimumPartFaces,
      minimumPartArea,
    );
    if (!estimate) continue;
    compatibleCandidates += 1;
    const trialCuts = [...cuts, entry.candidate];
    const trial = materializeContourRegions(mesh, levels, sweep, trialCuts, options);
    if (!validPartition(trial)) continue;
    cuts = trialCuts;
    current = trial;
    accepted.add(entry.candidate);
  }
  return {
    cuts,
    materialized: current,
    candidates: unselected.length,
    supportedCandidates: ranked.length,
    compatibleCandidates,
    accepted,
  };
}

export function segmentSurfaceParts(graph, options = {}) {
  const mesh = graph?.faces ? graph : buildSurfaceMesh(graph);
  const distances = geodesicDistances(mesh);
  const maximumDistance = Math.max(0, ...distances.filter(Number.isFinite));
  const development = rankedDevelopmentField(mesh, distances);
  const developmentSpan = Math.max(0, ...development.levels.filter(Number.isFinite));
  const maxima = plateauMaxima(mesh, development.levels);
  const sweep = buildContourSweep(mesh, development, options);
  let cutAnalysis = contourCutCandidates(mesh, sweep, options);
  let unsupportedPersistentTips = 0;
  for (let pass = 0; pass < sweep.persistentTips.length; pass++) {
    const supportedTipIds = new Set(cutAnalysis.supportedCandidates
      .filter((candidate) => candidate.persistentTips.length === 1)
      .map((candidate) => candidate.persistentTips[0].id));
    const unsupported = sweep.persistentTips.filter((tip) => !supportedTipIds.has(tip.id));
    if (!unsupported.length || sweep.persistentTips.length <= 1) break;
    const retainedFallback = supportedTipIds.size ? null : sweep.persistentTips[0];
    const removedIds = new Set(unsupported
      .filter((tip) => tip !== retainedFallback)
      .map((tip) => tip.id));
    if (!removedIds.size) break;
    sweep.persistentTips = sweep.persistentTips.filter((tip) => !removedIds.has(tip.id));
    for (const record of sweep.records) {
      record.persistentTips = record.persistentTips.filter((tip) => !removedIds.has(tip.id));
    }
    unsupportedPersistentTips += removedIds.size;
    sweep.prunedPersistentTips += removedIds.size;
    cutAnalysis = contourCutCandidates(mesh, sweep, options);
  }
  const {
    candidates,
    supportedCandidates,
    minimumPartFaces,
    minimumRootFaces,
    minimumPartArea,
    minimumRootArea,
    minimumCutConfidence,
    simpleLoopContours,
    unsupportedLoopContours,
    branchyContoursAccepted,
    branchyContoursRejected,
    tiplessContoursRejected,
  } = cutAnalysis;
  let selectedCuts = selectContourCuts(
    candidates,
    supportedCandidates,
    minimumPartFaces,
    minimumPartArea,
    options,
  );
  const initiallySelectedNecks = selectedCuts.length;
  let materialized = materializeContourRegions(mesh, development.levels, sweep, selectedCuts, options);
  let { regions, tree } = materialized;
  const maximumPrunePasses = options.pruneInvalidRegions === false ? 0 : selectedCuts.length;
  for (let pass = 0; pass < maximumPrunePasses; pass++) {
    const invalid = regions.find((region) => (
      region.faceIndices.length < (region.kind === 'body' ? minimumRootFaces : minimumPartFaces)
      || region.faceIndices.reduce((sum, face) => sum + (mesh.faceAreas[face] || 0), 0)
        < (region.kind === 'body' ? minimumRootArea : minimumPartArea)
      || !region.topology.partitionValid
    ));
    if (!invalid) break;
    const cut = invalid.kind === 'body'
      ? selectedCuts.filter((candidate) => !selectedCuts.some((other) => (
        other !== candidate && other.faceCount > candidate.faceCount && setContains(other.faceSet, candidate.faceSet)
      ))).sort((left, right) => left.score - right.score)[0]
      : selectedCuts.find((candidate) => candidate.separation === invalid.separation);
    if (!cut) break;
    selectedCuts = selectedCuts.filter((candidate) => candidate !== cut);
    materialized = materializeContourRegions(mesh, development.levels, sweep, selectedCuts, options);
    ({ regions, tree } = materialized);
  }
  const refinement = refineSupportedRegions(
    mesh,
    development.levels,
    sweep,
    selectedCuts,
    supportedCandidates,
    minimumPartFaces,
    minimumPartArea,
    options,
  );
  selectedCuts = refinement.cuts;
  materialized = refinement.materialized;
  ({ regions, tree } = materialized);

  const representedTipIds = new Set(selectedCuts
    .filter((candidate) => candidate.persistentTips.length === 1)
    .map((candidate) => candidate.persistentTips[0].id));
  if (!representedTipIds.size && sweep.persistentTips.length) {
    selectedCuts = [];
    representedTipIds.add(sweep.persistentTips[0].id);
  }
  const postSelectionUnsupported = sweep.persistentTips.filter(
    (tip) => !representedTipIds.has(tip.id),
  );
  if (postSelectionUnsupported.length) {
    const removedIds = new Set(postSelectionUnsupported.map((tip) => tip.id));
    sweep.persistentTips = sweep.persistentTips.filter((tip) => !removedIds.has(tip.id));
    for (const record of sweep.records) {
      record.persistentTips = record.persistentTips.filter((tip) => !removedIds.has(tip.id));
    }
    selectedCuts = selectedCuts.filter((candidate) => (
      candidate.persistentTips.some((tip) => representedTipIds.has(tip.id))
    ));
    unsupportedPersistentTips += removedIds.size;
    sweep.prunedPersistentTips += removedIds.size;
    materialized = materializeContourRegions(
      mesh,
      development.levels,
      sweep,
      selectedCuts,
      options,
    );
    ({ regions, tree } = materialized);
  }
  const serialNeckRefinement = refineSerialNeckRegions(
    mesh,
    development.levels,
    sweep,
    selectedCuts,
    materialized,
    candidates,
    minimumPartFaces,
    minimumRootFaces,
    minimumPartArea,
    minimumRootArea,
    options,
  );
  selectedCuts = serialNeckRefinement.cuts;
  materialized = serialNeckRefinement.materialized;
  ({ regions, tree } = materialized);
  const finalPressure = partitionPressure(mesh, regions, options);
  const acceptedStructuralCuts = selectedCuts.filter(
    (candidate) => candidate.separation.evidence !== 'supported-contour',
  ).length;
  const acceptedBalancingCuts = selectedCuts.length - acceptedStructuralCuts;

  return {
    mesh,
    distances,
    maximumDistance,
    developmentSource: development.source,
    developmentSpan,
    terminalCandidates: sweep.persistentTips.length,
    persistentTipCandidates: sweep.persistentTipCandidates,
    prunedPersistentTips: sweep.prunedPersistentTips,
    unsupportedPersistentTips,
    maximumPersistentTips: sweep.maximumPersistentTips,
    rawTerminalCandidates: maxima.length,
    minimumTipPersistence: sweep.minimumTipPersistence,
    minimumTipFaces: sweep.minimumTipFaces,
    minimumTipArea: sweep.minimumTipArea,
    contoursTested: sweep.records.length,
    simpleLoopContours,
    unsupportedLoopContours,
    branchyContoursAccepted,
    branchyContoursRejected,
    tiplessContoursRejected,
    neckCandidates: candidates.length,
    balancingCandidates: supportedCandidates.length,
    contourBranches: new Set(candidates.map((candidate) => candidate.branchKey)).size,
    initiallySelectedNecks,
    acceptedNecks: acceptedStructuralCuts,
    serialNeckCandidates: serialNeckRefinement.candidates,
    supportedSerialNecks: serialNeckRefinement.supportedCandidates,
    compatibleSerialNecks: serialNeckRefinement.compatibleCandidates,
    acceptedSerialNecks: serialNeckRefinement.accepted.size,
    rejectedSerialNecks: Math.max(
      0,
      serialNeckRefinement.candidates - serialNeckRefinement.accepted.size,
    ),
    balancingCuts: acceptedBalancingCuts,
    acceptedCuts: selectedCuts.length,
    minimumPartFaces,
    minimumRootFaces,
    minimumPartArea: round(minimumPartArea),
    minimumRootArea: round(minimumRootArea),
    minimumCutConfidence: round(minimumCutConfidence),
    maximumPartFaceRatio: round(options.maximumPartFaceRatio ?? 0.30),
    maximumPartAreaRatio: round(options.maximumPartAreaRatio ?? 0.35),
    largestPartFaceRatio: round(finalPressure.largestFaceRatio),
    largestPartAreaRatio: round(finalPressure.largestAreaRatio),
    oversizedParts: finalPressure.oversizedParts,
    retainedTerminals: regions.filter((region) => region.kind === 'terminal').length,
    tree,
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
