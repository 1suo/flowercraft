import { orientTriangleIndices } from '../../src/flower/triangleOrientation.js';

const TAU = Math.PI * 2;

export const PRIMITIVE_FAMILIES = Object.freeze([
  'ellipsoid',
  'cone',
  'cylinder',
  'capsule',
  'petal',
  'tetrahedron',
  'cube',
  'octahedron',
  'dodecahedron',
  'icosahedron',
]);

export const PLATONIC_FAMILIES = new Set([
  'tetrahedron',
  'cube',
  'octahedron',
  'dodecahedron',
  'icosahedron',
]);

export const TOPOLOGY_PRIMITIVE_FAMILIES = Object.freeze([
  'closed-shell',
  'root-junction',
  'terminal-cap',
  'tube-segment',
  'branched-tube',
]);

function normalize(point) {
  const magnitude = Math.hypot(point[0], point[1], point[2]) || 1;
  return point.map((value) => value / magnitude);
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale(point, amount) {
  return point.map((value) => value * amount);
}

function center(points) {
  const sum = points.reduce((acc, point) => [
    acc[0] + point[0],
    acc[1] + point[1],
    acc[2] + point[2],
  ], [0, 0, 0]);
  return sum.map((value) => value / Math.max(1, points.length));
}

function orientFaces(vertices, faces) {
  return faces.map((face) => {
    const [a, b, c] = face.map((index) => vertices[index]);
    const normal = cross(sub(b, a), sub(c, a));
    const centroid = scale([a, b, c].reduce((acc, point) => [
      acc[0] + point[0], acc[1] + point[1], acc[2] + point[2],
    ], [0, 0, 0]), 1 / 3);
    return dot(normal, centroid) >= 0 ? face : [face[0], face[2], face[1]];
  });
}

function graphFromVertices(vertices, faces, transform = {}) {
  const scaleValues = transform.scale || [1, 1, 1];
  const offset = transform.offset || [0, 0, 0];
  const nodes = vertices.map((point, id) => ({
    id,
    x: point[0] * scaleValues[0] + offset[0],
    y: point[1] * scaleValues[1] + offset[1],
    z: point[2] * scaleValues[2] + offset[2],
  }));
  const oriented = orientFaces(nodes.map((node) => [node.x, node.y, node.z]), faces);
  const edges = new Map();
  for (const face of oriented) {
    for (let index = 0; index < 3; index++) {
      const a = face[index];
      const b = face[(index + 1) % 3];
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      if (!edges.has(key)) edges.set(key, { source: Math.min(a, b), target: Math.max(a, b) });
    }
  }
  return {
    nodes,
    links: [...edges.values()],
    indices: oriented.flat(),
  };
}

function ringSurface({ rings = 10, segments = 16, profile, transform }) {
  const vertices = [];
  const faces = [];
  const bottom = profile(0);
  const top = profile(1);
  vertices.push([0, bottom.y, 0]);
  for (let ring = 1; ring < rings; ring++) {
    const t = ring / rings;
    const sample = profile(t);
    for (let segment = 0; segment < segments; segment++) {
      const angle = TAU * segment / segments;
      vertices.push([
        sample.radiusX * Math.cos(angle),
        sample.y,
        sample.radiusZ * Math.sin(angle),
      ]);
    }
  }
  const topIndex = vertices.length;
  vertices.push([0, top.y, 0]);
  const firstRing = 1;
  for (let segment = 0; segment < segments; segment++) {
    faces.push([0, firstRing + (segment + 1) % segments, firstRing + segment]);
  }
  for (let ring = 0; ring < rings - 2; ring++) {
    const current = 1 + ring * segments;
    const next = current + segments;
    for (let segment = 0; segment < segments; segment++) {
      const after = (segment + 1) % segments;
      faces.push([current + segment, current + after, next + after]);
      faces.push([current + segment, next + after, next + segment]);
    }
  }
  const lastRing = 1 + (rings - 2) * segments;
  for (let segment = 0; segment < segments; segment++) {
    faces.push([lastRing + segment, lastRing + (segment + 1) % segments, topIndex]);
  }
  return graphFromVertices(vertices, faces, transform);
}

function cappedFrustum(params, transform) {
  const segments = params.segments ?? 20;
  const rings = Math.max(2, params.rings ?? 8);
  const length = params.length ?? 2;
  const radiusStart = Math.max(0.001, params.radiusStart ?? 1);
  const radiusEnd = Math.max(0.001, params.radiusEnd ?? 0.25);
  const vertices = [];
  const faces = [];
  for (let ring = 0; ring <= rings; ring++) {
    const t = ring / rings;
    const radius = radiusStart * (1 - t) + radiusEnd * t;
    const y = (t - 0.5) * length;
    for (let segment = 0; segment < segments; segment++) {
      const angle = TAU * segment / segments;
      vertices.push([radius * Math.cos(angle), y, radius * Math.sin(angle)]);
    }
  }
  for (let ring = 0; ring < rings; ring++) {
    const current = ring * segments;
    const next = current + segments;
    for (let segment = 0; segment < segments; segment++) {
      const after = (segment + 1) % segments;
      faces.push([current + segment, current + after, next + after]);
      faces.push([current + segment, next + after, next + segment]);
    }
  }
  const bottom = vertices.length;
  const top = bottom + 1;
  vertices.push([0, -length / 2, 0], [0, length / 2, 0]);
  for (let segment = 0; segment < segments; segment++) {
    const after = (segment + 1) % segments;
    faces.push([bottom, after, segment]);
    const last = rings * segments;
    faces.push([top, last + segment, last + after]);
  }
  return graphFromVertices(vertices, faces, transform);
}

function icosahedronData() {
  const phi = (1 + Math.sqrt(5)) / 2;
  const vertices = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ].map(normalize);
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  return { vertices, faces: orientFaces(vertices, faces) };
}

function dodecahedronData() {
  const ico = icosahedronData();
  const vertices = ico.faces.map((face) => normalize(center(face.map((index) => ico.vertices[index]))));
  const faces = [];
  for (let vertex = 0; vertex < ico.vertices.length; vertex++) {
    const adjacent = ico.faces.map((face, index) => face.includes(vertex) ? index : -1).filter((index) => index >= 0);
    const axis = ico.vertices[vertex];
    const reference = normalize(Math.abs(axis[1]) < 0.9 ? cross(axis, [0, 1, 0]) : cross(axis, [1, 0, 0]));
    const tangent = cross(axis, reference);
    adjacent.sort((left, right) => {
      const l = sub(vertices[left], axis);
      const r = sub(vertices[right], axis);
      return Math.atan2(dot(l, tangent), dot(l, reference)) - Math.atan2(dot(r, tangent), dot(r, reference));
    });
    for (let index = 1; index + 1 < adjacent.length; index++) {
      faces.push([adjacent[0], adjacent[index], adjacent[index + 1]]);
    }
  }
  return { vertices, faces: orientFaces(vertices, faces) };
}

function platonicData(family) {
  if (family === 'tetrahedron') {
    const vertices = [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]].map(normalize);
    return { vertices, faces: [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]] };
  }
  if (family === 'cube') {
    const vertices = [
      [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
      [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
    ].map(normalize);
    const faces = [
      [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
      [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
      [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
    ];
    return { vertices, faces };
  }
  if (family === 'octahedron') {
    const vertices = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const faces = [[2, 0, 4], [2, 4, 1], [2, 1, 5], [2, 5, 0], [3, 4, 0], [3, 1, 4], [3, 5, 1], [3, 0, 5]];
    return { vertices, faces };
  }
  if (family === 'dodecahedron') return dodecahedronData();
  return icosahedronData();
}

export function generatePrimitive(family, params = {}, options = {}) {
  const transform = {
    scale: params.scale || [1, 1, 1],
    offset: params.offset || [0, 0, 0],
  };
  let graph;
  if (family === 'ellipsoid' || family === 'sphere') {
    const radii = params.radii || [1, 1.35, 0.8];
    graph = ringSurface({
      rings: options.rings ?? 12,
      segments: options.segments ?? 20,
      transform,
      profile: (t) => ({
        y: Math.cos(Math.PI * (1 - t)) * radii[1],
        radiusX: Math.sin(Math.PI * t) * radii[0],
        radiusZ: Math.sin(Math.PI * t) * radii[2],
      }),
    });
  } else if (family === 'cone') {
    graph = cappedFrustum({
      length: params.length ?? 2.5,
      radiusStart: params.radiusStart ?? 1,
      radiusEnd: params.radiusEnd ?? 0.18,
      segments: options.segments,
      rings: options.rings,
    }, transform);
  } else if (family === 'cylinder') {
    graph = cappedFrustum({
      length: params.length ?? 2.5,
      radiusStart: params.radius ?? 0.8,
      radiusEnd: params.radius ?? 0.8,
      segments: options.segments,
      rings: options.rings,
    }, transform);
  } else if (family === 'capsule') {
    const radius = params.radius ?? 0.75;
    const bodyLength = params.bodyLength ?? 1.6;
    graph = ringSurface({
      rings: options.rings ?? 16,
      segments: options.segments ?? 20,
      transform,
      profile: (t) => {
        const angle = Math.PI * (t - 0.5);
        const capOffset = t < 0.5 ? -bodyLength / 2 : bodyLength / 2;
        return {
          y: capOffset + radius * Math.sin(angle),
          radiusX: radius * Math.cos(angle),
          radiusZ: radius * Math.cos(angle),
        };
      },
    });
  } else if (family === 'petal') {
    const length = params.length ?? 3;
    const width = params.width ?? 1.2;
    const thickness = params.thickness ?? 0.22;
    const taper = params.taper ?? 0.8;
    graph = ringSurface({
      rings: options.rings ?? 16,
      segments: options.segments ?? 18,
      transform,
      profile: (t) => {
        const envelope = Math.sin(Math.PI * t) ** taper;
        const asymmetry = 0.72 + 0.28 * t;
        return {
          y: (t - 0.5) * length,
          radiusX: width * envelope * asymmetry,
          radiusZ: thickness * envelope * (0.7 + 0.3 * Math.sin(Math.PI * t)),
        };
      },
    });
  } else if (PLATONIC_FAMILIES.has(family)) {
    const data = platonicData(family);
    graph = graphFromVertices(data.vertices, data.faces, transform);
  } else {
    throw new Error(`Unknown primitive family: ${family}`);
  }
  return { ...graph, family: family === 'sphere' ? 'ellipsoid' : family, params: { ...params } };
}

function topologyGraph(nodes, faces) {
  const normalizedNodes = nodes.map((node, id) => Array.isArray(node)
    ? { id, x: node[0], y: node[1], z: node[2] }
    : { ...node, id });
  const indices = orientTriangleIndices(normalizedNodes, faces.flat());
  const edges = new Map();
  for (let offset = 0; offset + 2 < indices.length; offset += 3) {
    const face = indices.slice(offset, offset + 3);
    for (let index = 0; index < 3; index++) {
      const a = face[index];
      const b = face[(index + 1) % 3];
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      if (!edges.has(key)) edges.set(key, { source: Math.min(a, b), target: Math.max(a, b) });
    }
  }
  return {
    nodes: normalizedNodes,
    links: [...edges.values()],
    indices,
  };
}

function outwardFaceNormal(vertices, face) {
  const points = face.map((index) => vertices[index]);
  let normal = normalize(cross(sub(points[1], points[0]), sub(points[2], points[0])));
  const faceCenter = center(points);
  if (dot(normal, faceCenter) < 0) normal = scale(normal, -1);
  return normal;
}

/**
 * Builds a closed tree-shaped reference by replacing triangular faces with
 * recursively extruded tubes. The tree controls only attachment topology;
 * branch length and ring count are sampling parameters, not fitness targets.
 */
export function generateTopologyTreePrimitive(specification = {}, options = {}) {
  const base = platonicData('tetrahedron');
  const vertices = base.vertices.map((point) => [...point]);
  const vertexDepth = vertices.map(() => 0);
  const faces = base.faces.map((face) => [...face]);
  const branchLength = Math.max(2, Math.round(options.branchLength ?? 4));
  const branchStep = Math.max(0.25, Number(options.branchStep) || 0.7);
  const radiusScale = Math.max(0.35, Math.min(0.95, Number(options.radiusScale) || 0.72));
  const hubLength = Math.max(0.2, Number(options.hubLength) || 0.55);

  const addVertex = (point, depth) => {
    const id = vertices.length;
    vertices.push(point);
    vertexDepth.push(depth);
    return id;
  };

  const addTube = (baseFace, nodeSpec, depth) => {
    const basePoints = baseFace.map((index) => vertices[index]);
    const baseCenter = center(basePoints);
    const direction = outwardFaceNormal(vertices, baseFace);
    let previous = [...baseFace];
    let previousCenter = baseCenter;
    for (let ringIndex = 1; ringIndex <= branchLength; ringIndex++) {
      const ringCenter = [
        baseCenter[0] + direction[0] * branchStep * ringIndex,
        baseCenter[1] + direction[1] * branchStep * ringIndex,
        baseCenter[2] + direction[2] * branchStep * ringIndex,
      ];
      const taper = radiusScale ** (ringIndex / branchLength);
      const ring = basePoints.map((point) => addVertex([
        ringCenter[0] + (point[0] - baseCenter[0]) * taper,
        ringCenter[1] + (point[1] - baseCenter[1]) * taper,
        ringCenter[2] + (point[2] - baseCenter[2]) * taper,
      ], depth * (branchLength + 1) + ringIndex));
      for (let index = 0; index < 3; index++) {
        const next = (index + 1) % 3;
        faces.push([previous[index], previous[next], ring[next]]);
        faces.push([previous[index], ring[next], ring[index]]);
      }
      previous = ring;
      previousCenter = ringCenter;
    }

    const children = Array.isArray(nodeSpec?.children) ? nodeSpec.children.slice(0, 3) : [];
    if (!children.length) {
      const tip = addVertex([
        previousCenter[0] + direction[0] * hubLength,
        previousCenter[1] + direction[1] * hubLength,
        previousCenter[2] + direction[2] * hubLength,
      ], (depth + 1) * (branchLength + 1));
      for (let index = 0; index < 3; index++) {
        faces.push([previous[index], previous[(index + 1) % 3], tip]);
      }
      return;
    }

    const apex = addVertex([
      previousCenter[0] + direction[0] * hubLength,
      previousCenter[1] + direction[1] * hubLength,
      previousCenter[2] + direction[2] * hubLength,
    ], (depth + 1) * (branchLength + 1));
    const hubFaces = [
      [previous[0], previous[1], apex],
      [previous[1], previous[2], apex],
      [previous[2], previous[0], apex],
    ];
    for (let index = children.length; index < hubFaces.length; index++) faces.push(hubFaces[index]);
    children.forEach((child, index) => addTube(hubFaces[index], child, depth + 1));
  };

  const rootFaceIndex = faces.findIndex((face) => !face.includes(0));
  const [rootFace] = faces.splice(rootFaceIndex, 1);
  addTube(rootFace, specification, 0);
  const graph = topologyGraph(vertices, faces);
  graph.nodes = graph.nodes.map((node, index) => ({
    ...node,
    birthAge: vertexDepth[index],
    generation: Math.floor(vertexDepth[index] / (branchLength + 1)),
  }));
  return {
    ...graph,
    family: 'topology-tree',
    params: { branchLength, specification },
  };
}

function defaultAttachmentDirections(inputs, outputs) {
  const result = [];
  if (inputs > 0) result.push({ role: 'inlet', direction: [-1, 0, 0] });
  if (outputs === 1) result.push({ role: 'outlet', direction: [1, 0, 0] });
  if (outputs > 1) {
    for (let index = 0; index < outputs; index++) {
      const angle = TAU * index / outputs;
      result.push({
        role: 'outlet',
        direction: normalize([0.58, Math.cos(angle) * 0.82, Math.sin(angle) * 0.82]),
      });
    }
  }
  return result;
}

function topologyAttachmentDirections(params, options = {}) {
  const inputs = Math.max(0, Math.round(params.inputs || 0));
  const outputs = Math.max(0, Math.round(params.outputs || 0));
  const fallback = defaultAttachmentDirections(inputs, outputs);
  const orientation = options.canonical ? {} : (params.orientation || {});
  const mappedAttachments = Array.isArray(params.attachments) ? params.attachments : [];
  const mappedInlet = mappedAttachments.find((attachment) => attachment.role === 'inlet');
  const mappedOutlets = mappedAttachments.filter((attachment) => attachment.role === 'outlet');
  const result = [];
  if (inputs > 0) {
    const inlet = Array.isArray(orientation.inletDirection)
      ? scale(orientation.inletDirection, -1)
      : fallback.find((entry) => entry.role === 'inlet')?.direction;
    result.push({
      role: 'inlet',
      edgeId: mappedInlet?.edgeId ?? null,
      loopKey: mappedInlet?.loopKey ?? null,
      direction: normalize(inlet || [-1, 0, 0]),
    });
  }
  const fallbackOutlets = fallback.filter((entry) => entry.role === 'outlet');
  for (let index = 0; index < outputs; index++) {
    const direction = orientation.outletDirections?.[index] || fallbackOutlets[index]?.direction || [1, 0, 0];
    result.push({
      role: 'outlet',
      edgeId: mappedOutlets[index]?.edgeId ?? null,
      loopKey: mappedOutlets[index]?.loopKey ?? null,
      direction: normalize(direction),
    });
  }
  return result;
}

function referenceAttachments(part, params) {
  const directionRecords = topologyAttachmentDirections(params, { canonical: true });
  const directionsByEdge = new Map(directionRecords
    .filter((entry) => entry.edgeId !== null)
    .map((entry) => [String(entry.edgeId), entry]));
  const directionQueues = {
    inlet: directionRecords.filter((entry) => entry.role === 'inlet'),
    outlet: directionRecords.filter((entry) => entry.role === 'outlet'),
  };
  const roleOffsets = { inlet: 0, outlet: 0 };
  return (part.attachments || []).map((attachment) => {
    const mapped = directionsByEdge.get(String(attachment.edgeId))
      || directionQueues[attachment.role]?.[roleOffsets[attachment.role]++];
    return {
      role: attachment.role,
      edgeId: attachment.edgeId,
      loopKey: attachment.loopKey,
      sourceVertexCount: Math.max(3, Math.round(attachment.loop?.vertexCount || 3)),
      direction: normalize(mapped?.direction || [1, 0, 0]),
      sourceCenter: Array.isArray(attachment.loop?.center)
        ? attachment.loop.center.slice(0, 3).map(Number)
        : null,
      sourceNormal: Array.isArray(attachment.loop?.normal)
        ? attachment.loop.normal.slice(0, 3).map(Number)
        : null,
      sourceRadius: Math.max(0, Number(attachment.loop?.equivalentRadius) || 0),
      sourceVertexIds: Array.isArray(attachment.loop?.vertexIds)
        ? attachment.loop.vertexIds.map(String)
        : [],
    };
  });
}

function finitePoint(point) {
  return Array.isArray(point)
    && point.length >= 3
    && point.slice(0, 3).every(Number.isFinite);
}

function nodePoint(node) {
  return [Number(node?.x) || 0, Number(node?.y) || 0, Number(node?.z) || 0];
}

function distance(left, right) {
  return Math.hypot(...sub(left, right));
}

function median(values) {
  if (!values.length) return 0;
  const ordered = [...values].sort((left, right) => left - right);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2
    ? ordered[middle]
    : (ordered[middle - 1] + ordered[middle]) / 2;
}

function partGeodesicDistances(mesh, part, sourceVertexIds) {
  const allowed = new Set(part.vertexIndices || []);
  const sourceIds = new Set(sourceVertexIds.map(String));
  const distances = new Map([...allowed].map((vertex) => [vertex, Infinity]));
  const remaining = new Set(allowed);
  for (const vertex of allowed) {
    if (sourceIds.has(String(mesh.nodes[vertex]?.id ?? vertex))) distances.set(vertex, 0);
  }
  while (remaining.size) {
    let current = null;
    let currentDistance = Infinity;
    for (const vertex of remaining) {
      const candidate = distances.get(vertex);
      if (candidate < currentDistance) {
        current = vertex;
        currentDistance = candidate;
      }
    }
    if (current === null || !Number.isFinite(currentDistance)) break;
    remaining.delete(current);
    for (const neighbor of mesh.adjacency[current] || []) {
      if (!remaining.has(neighbor)) continue;
      const nextDistance = currentDistance
        + distance(nodePoint(mesh.nodes[current]), nodePoint(mesh.nodes[neighbor]));
      if (nextDistance < distances.get(neighbor)) distances.set(neighbor, nextDistance);
    }
  }
  return distances;
}

function farthestPartPoint(mesh, part, openings) {
  const sourceVertexIds = openings.flatMap((opening) => opening.sourceVertexIds);
  if (!sourceVertexIds.length) return null;
  const distances = partGeodesicDistances(mesh, part, sourceVertexIds);
  const farthest = [...distances].filter(([, value]) => Number.isFinite(value))
    .sort((left, right) => right[1] - left[1] || left[0] - right[0])[0];
  return farthest ? nodePoint(mesh.nodes[farthest[0]]) : null;
}

function referenceAxes(part) {
  const axes = part.orientation?.axes;
  return Array.isArray(axes)
    && axes.length === 3
    && axes.every(finitePoint)
    ? axes.map(normalize)
    : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
}

function mapDirection(point, axes) {
  return normalize([
    axes[0][0] * point[0] + axes[1][0] * point[1] + axes[2][0] * point[2],
    axes[0][1] * point[0] + axes[1][1] * point[1] + axes[2][1] * point[2],
    axes[0][2] * point[0] + axes[1][2] * point[1] + axes[2][2] * point[2],
  ]);
}

function ringBasis(direction, preferredNormal) {
  let normal = finitePoint(preferredNormal) ? normalize(preferredNormal) : direction;
  if (Math.abs(dot(normal, direction)) < 0.35) normal = direction;
  if (dot(normal, direction) < 0) normal = scale(normal, -1);
  const tangentSeed = Math.abs(normal[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
  const tangent = normalize(cross(normal, tangentSeed));
  return { tangent, bitangent: normalize(cross(normal, tangent)) };
}

function fallbackReferenceEmbedding(reference, family, openings) {
  if (!openings.length) return {
    ...reference,
    canonicalForm: 'closed-shell',
    embeddingSource: 'canonical-fallback',
  };
  const axis = openings.length === 2
    ? normalize(sub(openings[1].direction, openings[0].direction))
    : normalize(scale(openings[0].direction, -1));
  const nodes = reference.nodes.map((node) => {
    const point = [node.x, node.y, node.z];
    const axial = dot(point, axis);
    const radial = sub(point, scale(axis, axial));
    const radialLength = Math.hypot(...radial);
    if (family === 'tube-segment' && radialLength > 1e-8) {
      const radius = 0.62 + 0.08 * (1 - axial * axial);
      const mapped = [
        axis[0] * axial * 1.45 + radial[0] * radius / radialLength,
        axis[1] * axial * 1.45 + radial[1] * radius / radialLength,
        axis[2] * axial * 1.45 + radial[2] * radius / radialLength,
      ];
      return { ...node, x: mapped[0], y: mapped[1], z: mapped[2] };
    }
    if (openings.length === 1) {
      const radialScale = 0.78 - 0.20 * ((axial + 1) / 2);
      const mapped = [
        axis[0] * axial * 1.4 + radial[0] * radialScale,
        axis[1] * axial * 1.4 + radial[1] * radialScale,
        axis[2] * axial * 1.4 + radial[2] * radialScale,
      ];
      return { ...node, x: mapped[0], y: mapped[1], z: mapped[2] };
    }
    const nearestOpening = Math.max(...openings.map((opening) => dot(point, opening.direction)));
    const influence = Math.max(0, Math.min(1, (nearestOpening - 0.25) / 0.65)) ** 2;
    const mapped = scale(point, 0.68 + influence * 0.82);
    return { ...node, x: mapped[0], y: mapped[1], z: mapped[2] };
  });
  return {
    ...reference,
    nodes,
    canonicalForm: family === 'tube-segment'
      ? 'open-tube'
      : openings.length === 1
        ? 'tapered-cap'
        : 'integrated-junction',
    embeddingSource: 'canonical-fallback',
  };
}

function cleanPartRemesh(mesh, part, family, reference, openings) {
  const partVertices = (part.vertexIndices || [])
    .filter((vertex) => mesh?.nodes?.[vertex])
    .map((vertex) => nodePoint(mesh.nodes[vertex]));
  if (partVertices.length < 4) return fallbackReferenceEmbedding(reference, family, openings);

  const sourceCenter = center(partVertices);
  const axes = referenceAxes(part);
  if (!openings.length) {
    const extents = axes.map((axis) => Math.max(
      1e-4,
      ...partVertices.map((point) => Math.abs(dot(sub(point, sourceCenter), axis))),
    ));
    return {
      ...reference,
      nodes: reference.nodes.map((node) => {
        const point = [node.x, node.y, node.z];
        const mapped = [
          sourceCenter[0] + axes[0][0] * point[0] * extents[0]
            + axes[1][0] * point[1] * extents[1] + axes[2][0] * point[2] * extents[2],
          sourceCenter[1] + axes[0][1] * point[0] * extents[0]
            + axes[1][1] * point[1] * extents[1] + axes[2][1] * point[2] * extents[2],
          sourceCenter[2] + axes[0][2] * point[0] * extents[0]
            + axes[1][2] * point[1] * extents[1] + axes[2][2] * point[2] * extents[2],
        ];
        return { ...node, x: mapped[0], y: mapped[1], z: mapped[2] };
      }),
      canonicalForm: 'source-extent-shell',
      embeddingSource: 'part-clean-remesh',
      anchorMethod: 'part-extents',
    };
  }

  const sourceScale = Math.max(1e-4, median(partVertices.map((point) => distance(point, sourceCenter))));
  const openingCenters = openings.map((opening) => (
    finitePoint(opening.sourceCenter)
      ? opening.sourceCenter
      : [
          sourceCenter[0] + opening.direction[0] * sourceScale,
          sourceCenter[1] + opening.direction[1] * sourceScale,
          sourceCenter[2] + opening.direction[2] * sourceScale,
        ]
  ));
  let closedAnchor = null;
  if (family === 'terminal-cap') {
    closedAnchor = farthestPartPoint(mesh, part, openings);
  } else if (family === 'root-junction') {
    const rootVertex = (part.vertexIndices || []).includes(0) ? nodePoint(mesh.nodes[0]) : null;
    closedAnchor = rootVertex || farthestPartPoint(mesh, part, openings);
  }
  const hubPoints = [...openingCenters, sourceCenter];
  if (closedAnchor && openingCenters.length === 1) hubPoints.push(closedAnchor);
  const hub = center(hubPoints);
  const openingRadii = openings.map((opening) => opening.sourceRadius).filter((value) => value > 0);
  const anchorLengths = openingCenters.map((point) => distance(point, hub));
  if (closedAnchor) anchorLengths.push(distance(closedAnchor, hub));
  const typicalLength = Math.max(sourceScale * 0.25, median(anchorLengths.filter((value) => value > 1e-6)));
  const baseRadius = Math.max(
    sourceScale * 0.08,
    Math.min(
      sourceScale * 0.55,
      openingRadii.length ? median(openingRadii) * 0.9 : typicalLength * 0.28,
    ),
  );
  const anchors = openings.map((opening, index) => ({
    canonicalDirection: opening.direction,
    targetPoint: openingCenters[index],
  }));
  if (closedAnchor) {
    const openingMean = normalize(openings.reduce((sum, opening) => [
      sum[0] + opening.direction[0],
      sum[1] + opening.direction[1],
      sum[2] + opening.direction[2],
    ], [0, 0, 0]));
    anchors.push({
      canonicalDirection: normalize(scale(openingMean, -1)),
      targetPoint: closedAnchor,
    });
  }
  const preparedAnchors = anchors.map((anchor) => {
    const targetVector = sub(anchor.targetPoint, hub);
    return {
      ...anchor,
      baseDirection: mapDirection(anchor.canonicalDirection, axes),
      targetDirection: normalize(targetVector),
      targetLength: Math.max(baseRadius, Math.hypot(...targetVector)),
    };
  });
  const influenceThreshold = preparedAnchors.length > 6 ? 0.62 : 0.20;
  const nodes = reference.nodes.map((node) => {
    const point = normalize([node.x, node.y, node.z]);
    const baseDirection = mapDirection(point, axes);
    let directionOffset = [0, 0, 0];
    let weightedLength = 0;
    let totalWeight = 0;
    let maximumWeight = 0;
    for (const anchor of preparedAnchors) {
      const alignment = dot(point, anchor.canonicalDirection);
      const weight = Math.max(0, Math.min(
        1,
        (alignment - influenceThreshold) / Math.max(1e-6, 1 - influenceThreshold),
      )) ** 2;
      if (!weight) continue;
      directionOffset = [
        directionOffset[0] + (anchor.targetDirection[0] - anchor.baseDirection[0]) * weight,
        directionOffset[1] + (anchor.targetDirection[1] - anchor.baseDirection[1]) * weight,
        directionOffset[2] + (anchor.targetDirection[2] - anchor.baseDirection[2]) * weight,
      ];
      weightedLength += anchor.targetLength * weight;
      totalWeight += weight;
      maximumWeight = Math.max(maximumWeight, weight);
    }
    const mappedDirection = normalize([
      baseDirection[0] + directionOffset[0],
      baseDirection[1] + directionOffset[1],
      baseDirection[2] + directionOffset[2],
    ]);
    const anchorLength = totalWeight > 0 ? weightedLength / totalWeight : baseRadius;
    const radius = baseRadius * (1 - maximumWeight) + anchorLength * maximumWeight;
    const mapped = [
      hub[0] + mappedDirection[0] * radius,
      hub[1] + mappedDirection[1] * radius,
      hub[2] + mappedDirection[2] * radius,
    ];
    return { ...node, x: mapped[0], y: mapped[1], z: mapped[2] };
  });
  const embeddedOpenings = reference.openings.map((opening, openingIndex) => {
    const source = openings[openingIndex];
    const loopCenter = openingCenters[openingIndex];
    const outward = normalize(sub(loopCenter, hub));
    const { tangent, bitangent } = ringBasis(outward, source.sourceNormal);
    const loopRadius = Math.max(
      baseRadius * 0.25,
      Math.min(source.sourceRadius || baseRadius * 0.7, Math.max(baseRadius * 1.8, anchorLengths[openingIndex] * 0.65)),
    );
    opening.vertexIndices.forEach((vertex, index) => {
      const angle = TAU * index / opening.vertexIndices.length;
      const mapped = [
        loopCenter[0] + tangent[0] * Math.cos(angle) * loopRadius
          + bitangent[0] * Math.sin(angle) * loopRadius,
        loopCenter[1] + tangent[1] * Math.cos(angle) * loopRadius
          + bitangent[1] * Math.sin(angle) * loopRadius,
        loopCenter[2] + tangent[2] * Math.cos(angle) * loopRadius
          + bitangent[2] * Math.sin(angle) * loopRadius,
      ];
      nodes[vertex] = { ...nodes[vertex], x: mapped[0], y: mapped[1], z: mapped[2] };
    });
    return { ...opening, direction: outward };
  });
  return {
    ...reference,
    nodes,
    openings: embeddedOpenings,
    canonicalForm: 'source-guided-clean-remesh',
    embeddingSource: 'part-clean-remesh',
    anchorMethod: 'cut-loops+graph-farthest',
  };
}

function triangleFirstSphere(targetFaces) {
  const requestedFaces = Math.max(4, Math.round(targetFaces));
  const seed = requestedFaces < 8
    ? platonicData('tetrahedron')
    : requestedFaces < 20
      ? platonicData('octahedron')
      : platonicData('icosahedron');
  const vertices = seed.vertices.map((point) => normalize(point));
  let faces = seed.faces.map((face) => [...face]);
  const desiredFaces = Math.max(faces.length, Math.round(requestedFaces / 2) * 2);
  while (faces.length + 2 <= desiredFaces) {
    const edgeFaces = new Map();
    for (let faceIndex = 0; faceIndex < faces.length; faceIndex++) {
      const face = faces[faceIndex];
      for (let edge = 0; edge < 3; edge++) {
        const left = face[edge];
        const right = face[(edge + 1) % 3];
        const key = left < right ? `${left}:${right}` : `${right}:${left}`;
        if (!edgeFaces.has(key)) edgeFaces.set(key, []);
        edgeFaces.get(key).push(faceIndex);
      }
    }
    let selected = null;
    for (const [key, incidents] of edgeFaces) {
      if (incidents.length !== 2) continue;
      const [left, right] = key.split(':').map(Number);
      const length = Math.hypot(...sub(vertices[left], vertices[right]));
      if (!selected || length > selected.length || (length === selected.length && key < selected.key)) {
        selected = { key, left, right, incidents, length };
      }
    }
    if (!selected) break;
    const midpoint = vertices.length;
    vertices.push(normalize(center([vertices[selected.left], vertices[selected.right]])));
    const replaced = new Set(selected.incidents);
    const splitFaces = selected.incidents.flatMap((faceIndex) => {
      const face = faces[faceIndex];
      for (let edge = 0; edge < 3; edge++) {
        const left = face[edge];
        const right = face[(edge + 1) % 3];
        if (!((left === selected.left && right === selected.right)
          || (left === selected.right && right === selected.left))) continue;
        const opposite = face[(edge + 2) % 3];
        return [
          [left, midpoint, opposite],
          [midpoint, right, opposite],
        ];
      }
      return [];
    });
    faces = faces.filter((_, faceIndex) => !replaced.has(faceIndex));
    faces.push(...splitFaces);
  }
  return topologyGraph(vertices, faces);
}

function orderedEdgeCycle(edges) {
  const adjacency = new Map();
  for (const [left, right] of edges) {
    if (!adjacency.has(left)) adjacency.set(left, new Set());
    if (!adjacency.has(right)) adjacency.set(right, new Set());
    adjacency.get(left).add(right);
    adjacency.get(right).add(left);
  }
  if ([...adjacency.values()].some((neighbors) => neighbors.size !== 2)) return [];
  const start = Math.min(...adjacency.keys());
  const result = [start];
  let previous = null;
  let current = start;
  while (result.length < adjacency.size) {
    const next = [...adjacency.get(current)]
      .sort((left, right) => left - right)
      .find((candidate) => candidate !== previous);
    if (!Number.isInteger(next) || next === start || result.includes(next)) return [];
    result.push(next);
    previous = current;
    current = next;
  }
  return adjacency.get(current).has(start) ? result : [];
}

function punctureSphere(graph, sourceOpenings) {
  const vertices = graph.nodes.map((node) => [node.x, node.y, node.z]);
  const faces = [];
  for (let offset = 0; offset + 2 < graph.indices.length; offset += 3) {
    faces.push(graph.indices.slice(offset, offset + 3));
  }
  const incidentFaces = Array.from({ length: vertices.length }, () => []);
  const neighbors = Array.from({ length: vertices.length }, () => new Set());
  faces.forEach((face, faceIndex) => {
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      incidentFaces[left].push(faceIndex);
      neighbors[left].add(right);
      neighbors[right].add(left);
    }
  });
  const vertexCandidates = vertices.map((vertex, index) => ({
    index,
    vertex,
    closure: new Set([index, ...neighbors[index]]),
  })).filter((candidate) => (
    incidentFaces[candidate.index].length >= 3
    && incidentFaces[candidate.index].length <= 10
  ));
  const candidateLimit = Math.max(24, sourceOpenings.length * 5);
  const rankedByOpening = sourceOpenings.map((opening) => vertexCandidates
    .map((candidate) => ({
      ...candidate,
      alignment: dot(candidate.vertex, opening.direction),
    }))
    .sort((left, right) => right.alignment - left.alignment || left.index - right.index)
    .slice(0, candidateLimit));
  const blockedClosure = new Set();
  const selectedCenters = Array(sourceOpenings.length).fill(null);
  let searchSteps = 0;
  const assignCenters = (openingIndex) => {
    if (openingIndex >= sourceOpenings.length) return true;
    for (const candidate of rankedByOpening[openingIndex]) {
      searchSteps += 1;
      if (searchSteps > 200_000
        || [...candidate.closure].some((vertex) => blockedClosure.has(vertex))) continue;
      selectedCenters[openingIndex] = candidate;
      for (const vertex of candidate.closure) blockedClosure.add(vertex);
      if (assignCenters(openingIndex + 1)) return true;
      for (const vertex of candidate.closure) blockedClosure.delete(vertex);
      selectedCenters[openingIndex] = null;
    }
    return false;
  };
  if (!assignCenters(0)) return null;
  const selected = [];
  for (let openingIndex = 0; openingIndex < sourceOpenings.length; openingIndex++) {
    const opening = sourceOpenings[openingIndex];
    const choice = selectedCenters[openingIndex];
    const boundaryEdges = incidentFaces[choice.index].map((faceIndex) => (
      faces[faceIndex].filter((vertex) => vertex !== choice.index)
    ));
    const cycle = orderedEdgeCycle(boundaryEdges);
    if (cycle.length < 3) return null;
    selected.push({ opening, center: choice.index, cycle });
  }
  const removedFaces = new Set(selected.flatMap(({ center: holeCenter }) => incidentFaces[holeCenter]));
  const remainingFaces = faces.filter((_, faceIndex) => !removedFaces.has(faceIndex));
  const usedVertices = [...new Set(remainingFaces.flat())].sort((left, right) => left - right);
  const compactIndex = new Map(usedVertices.map((vertex, index) => [vertex, index]));
  const compactVertices = usedVertices.map((vertex) => vertices[vertex]);
  const compactFaces = remainingFaces.map((face) => face.map((vertex) => compactIndex.get(vertex)));
  const openings = selected.map(({ opening, cycle }) => ({
    ...opening,
    vertexIndices: cycle.map((vertex) => compactIndex.get(vertex)),
  }));
  if (openings.some((opening) => opening.vertexIndices.some((vertex) => !Number.isInteger(vertex)))) return null;
  return {
    ...topologyGraph(compactVertices, compactFaces),
    openings,
  };
}

function triangleFirstReference(targetFaces, openings) {
  if (!openings.length) return { ...triangleFirstSphere(targetFaces), openings: [] };
  const estimatedBaseFaces = targetFaces + openings.length * 6;
  const maximumGrowth = Math.max(80, openings.length * 24);
  let best = null;
  let validCandidates = 0;
  for (let growth = 0; growth <= maximumGrowth; growth += 2) {
    const punctured = punctureSphere(
      triangleFirstSphere(estimatedBaseFaces + growth),
      openings,
    );
    if (!punctured) continue;
    validCandidates += 1;
    const faceCount = punctured.indices.length / 3;
    const error = Math.abs(faceCount - targetFaces);
    if (!best || error < best.error) best = { reference: punctured, error };
    if (error === 0 || (validCandidates >= 6 && faceCount >= targetFaces)) break;
  }
  if (!best) throw new Error(`Unable to generate ${openings.length}-opening topology reference`);
  return best.reference;
}

/**
 * Builds an independently connected clean remesh for a detected region.
 * Sampling follows source density; cut loops and graph-farthest endpoints
 * place the canonical topology without copying the source connectivity.
 */
export function generateTopologyPartReference(mesh, part, family, params = {}) {
  const sourceFaceCount = Math.max(1, part.faceIndices?.length || 0);
  const sourceVertexCount = Math.max(1, part.vertexIndices?.length || 0);
  const sourceOpenings = referenceAttachments(part, params);
  const topologyReference = triangleFirstReference(sourceFaceCount, sourceOpenings);
  const reference = mesh
    ? cleanPartRemesh(mesh, part, family, topologyReference, sourceOpenings)
    : fallbackReferenceEmbedding(topologyReference, family, sourceOpenings);
  return {
    ...reference,
    family,
    params: { ...params },
    samplingTopology: 'triangle-first',
    refinementScheme: 'longest-edge-bisection',
    sourceFaceCount,
    sourceVertexCount,
    densityRatio: reference.indices.length / (sourceFaceCount * 3),
    openings: reference.openings.map((opening) => ({
      ...opening,
      direction: opening.direction.map((value) => +value.toFixed(6)),
      sourceCenter: undefined,
      sourceNormal: undefined,
      sourceRadius: undefined,
      sourceVertexIds: undefined,
    })),
  };
}

export function subdividePrimitiveTopology(graph, levels = 1) {
  let nodes = (graph.nodes || []).map((node, id) => ({ ...node, id }));
  let faces = [];
  for (let offset = 0; offset + 2 < (graph.indices || []).length; offset += 3) {
    faces.push(graph.indices.slice(offset, offset + 3));
  }
  for (let level = 0; level < Math.max(0, Math.round(levels)); level++) {
    const midpointByEdge = new Map();
    const midpoint = (left, right) => {
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      if (midpointByEdge.has(key)) return midpointByEdge.get(key);
      const a = nodes[left];
      const b = nodes[right];
      const id = nodes.length;
      nodes.push({
        id,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        z: (a.z + b.z) / 2,
        birthAge: ((Number(a.birthAge) || 0) + (Number(b.birthAge) || 0)) / 2,
        generation: ((Number(a.generation) || 0) + (Number(b.generation) || 0)) / 2,
      });
      midpointByEdge.set(key, id);
      return id;
    };
    faces = faces.flatMap(([a, b, c]) => {
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      return [
        [a, ab, ca],
        [ab, b, bc],
        [ca, bc, c],
        [ab, bc, ca],
      ];
    });
  }
  return {
    ...topologyGraph(nodes, faces),
    family: graph.family,
    params: graph.params,
  };
}

function triangleArea(a, b, c) {
  return Math.hypot(...cross(sub(b, a), sub(c, a))) * 0.5;
}

function barycentricPoint(a, b, c, u, v) {
  if (u + v > 1) return barycentricPoint(a, b, c, 1 - u, 1 - v);
  return [
    a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v,
    a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v,
    a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * v,
  ];
}

export function samplePrimitiveSurface(graph, targetCount = 256) {
  const points = graph.nodes.map((node) => [node.x, node.y, node.z]);
  const faces = [];
  for (let offset = 0; offset + 2 < graph.indices.length; offset += 3) {
    const indices = graph.indices.slice(offset, offset + 3);
    const triangle = indices.map((index) => points[index]);
    faces.push({ indices, area: triangleArea(...triangle) });
  }
  const totalArea = faces.reduce((sum, face) => sum + face.area, 0) || 1;
  const result = [];
  for (let index = 0; index < faces.length; index++) {
    const face = faces[index];
    const count = Math.max(1, Math.round(targetCount * face.area / totalArea));
    const [a, b, c] = face.indices.map((vertex) => points[vertex]);
    for (let sample = 0; sample < count; sample++) {
      const u = ((sample * 0.61803398875 + index * 0.41421356237) % 1);
      const v = ((sample * 0.75487766625 + index * 0.27182818284) % 1);
      result.push(barycentricPoint(a, b, c, u, v));
    }
  }
  if (result.length <= targetCount) return result;
  const sampled = [];
  for (let index = 0; index < targetCount; index++) {
    sampled.push(result[Math.floor(index * result.length / targetCount)]);
  }
  return sampled;
}
