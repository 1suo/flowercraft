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

function circleFrame(direction) {
  const reference = Math.abs(direction[2]) < 0.85 ? [0, 0, 1] : [0, 1, 0];
  const first = normalize(cross(direction, reference));
  return [first, normalize(cross(direction, first))];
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
    };
  });
}

function bestSphereSampling(targetFaces, removedFaces = 0) {
  const targetBaseFaces = Math.max(12, targetFaces + removedFaces);
  let best = { rings: 4, segments: 8, score: Infinity };
  const maximumRings = Math.min(32, Math.max(8, Math.ceil(Math.sqrt(targetBaseFaces)) + 6));
  const maximumSegments = Math.min(64, Math.max(12, Math.ceil(Math.sqrt(targetBaseFaces * 2)) + 10));
  for (let rings = 3; rings <= maximumRings; rings++) {
    for (let segments = 6; segments <= maximumSegments; segments++) {
      const faces = 2 * segments * (rings - 1);
      const densityError = Math.abs(faces - targetBaseFaces) / targetBaseFaces;
      const aspectError = Math.abs(Math.log(segments / (2 * rings)));
      const score = densityError + aspectError * 0.08;
      if (score < best.score) best = { rings, segments, score };
    }
  }
  return best;
}

function closedShellReference(targetFaces) {
  const { rings, segments } = bestSphereSampling(targetFaces);
  return generatePrimitive('sphere', { radii: [1, 1, 1] }, { rings, segments });
}

function capReference(targetFaces, opening) {
  const segments = Math.max(3, opening.sourceVertexCount);
  const rings = Math.max(1, Math.round((targetFaces / segments + 1) / 2));
  const [first, second] = circleFrame(opening.direction);
  const vertices = [];
  const faces = [];
  for (let ring = 0; ring < rings; ring++) {
    const t = ring / rings;
    const radius = 0.72 * Math.cos(Math.PI * t * 0.5);
    const axial = 0.85 - 1.7 * t;
    for (let segment = 0; segment < segments; segment++) {
      const angle = TAU * segment / segments;
      vertices.push([
        opening.direction[0] * axial
          + first[0] * radius * Math.cos(angle) + second[0] * radius * Math.sin(angle),
        opening.direction[1] * axial
          + first[1] * radius * Math.cos(angle) + second[1] * radius * Math.sin(angle),
        opening.direction[2] * axial
          + first[2] * radius * Math.cos(angle) + second[2] * radius * Math.sin(angle),
      ]);
    }
  }
  for (let ring = 0; ring < rings - 1; ring++) {
    const current = ring * segments;
    const next = current + segments;
    for (let segment = 0; segment < segments; segment++) {
      const after = (segment + 1) % segments;
      faces.push([current + segment, current + after, next + after]);
      faces.push([current + segment, next + after, next + segment]);
    }
  }
  const tip = vertices.length;
  vertices.push(scale(opening.direction, -0.85));
  const lastRing = (rings - 1) * segments;
  for (let segment = 0; segment < segments; segment++) {
    faces.push([lastRing + segment, lastRing + (segment + 1) % segments, tip]);
  }
  return {
    ...topologyGraph(vertices, faces),
    openings: [{ ...opening, vertexIndices: Array.from({ length: segments }, (_, index) => index) }],
  };
}

function tubeReference(targetFaces, sourceOpenings) {
  const openings = [...sourceOpenings].sort((left, right) => (
    (left.role === 'inlet' ? 0 : 1) - (right.role === 'inlet' ? 0 : 1)
  ));
  const segments = Math.max(3, Math.round(
    openings.reduce((sum, opening) => sum + opening.sourceVertexCount, 0) / openings.length,
  ));
  const intervals = Math.max(1, Math.round(targetFaces / (2 * segments)));
  const vertices = [];
  const faces = [];
  for (let ring = 0; ring <= intervals; ring++) {
    const axial = -1 + 2 * ring / intervals;
    for (let segment = 0; segment < segments; segment++) {
      const angle = TAU * segment / segments;
      vertices.push([axial, Math.cos(angle) * 0.68, Math.sin(angle) * 0.68]);
    }
  }
  for (let ring = 0; ring < intervals; ring++) {
    const current = ring * segments;
    const next = current + segments;
    for (let segment = 0; segment < segments; segment++) {
      const after = (segment + 1) % segments;
      faces.push([current + segment, current + after, next + after]);
      faces.push([current + segment, next + after, next + segment]);
    }
  }
  return {
    ...topologyGraph(vertices, faces),
    openings: [
      { ...openings[0], vertexIndices: Array.from({ length: segments }, (_, index) => index) },
      {
        ...openings[1],
        vertexIndices: Array.from(
          { length: segments },
          (_, index) => intervals * segments + segments - 1 - index,
        ),
      },
    ],
  };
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
  const blockedClosure = new Set();
  const selected = [];
  for (const opening of sourceOpenings) {
    const ranked = vertices.map((vertex, index) => ({
      index,
      alignment: dot(vertex, opening.direction),
      closure: new Set([index, ...neighbors[index]]),
    })).filter((candidate) => (
      incidentFaces[candidate.index].length >= 4
      && incidentFaces[candidate.index].length <= 8
      && [...candidate.closure].every((vertex) => !blockedClosure.has(vertex))
    )).sort((left, right) => right.alignment - left.alignment || left.index - right.index);
    const choice = ranked[0];
    if (!choice) return null;
    const boundaryEdges = incidentFaces[choice.index].map((faceIndex) => (
      faces[faceIndex].filter((vertex) => vertex !== choice.index)
    ));
    const cycle = orderedEdgeCycle(boundaryEdges);
    if (cycle.length < 3) return null;
    selected.push({ opening, center: choice.index, cycle });
    for (const vertex of choice.closure) blockedClosure.add(vertex);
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

function junctionReference(targetFaces, openings) {
  const candidates = [];
  const desiredBaseFaces = targetFaces + openings.length * 6;
  const maximumRings = Math.min(32, Math.max(8, Math.ceil(Math.sqrt(desiredBaseFaces)) + 8));
  const maximumSegments = Math.min(64, Math.max(12, Math.ceil(Math.sqrt(desiredBaseFaces * 2)) + 12));
  for (let rings = 3; rings <= maximumRings; rings++) {
    for (let segments = 6; segments <= maximumSegments; segments++) {
      const baseFaces = 2 * segments * (rings - 1);
      const estimatedFaces = baseFaces - openings.length * 6;
      const densityError = Math.abs(estimatedFaces - targetFaces) / Math.max(1, targetFaces);
      const aspectError = Math.abs(Math.log(segments / (2 * rings)));
      candidates.push({ rings, segments, score: densityError + aspectError * 0.06 });
    }
  }
  candidates.sort((left, right) => left.score - right.score
    || left.rings - right.rings || left.segments - right.segments);
  for (const candidate of candidates.slice(0, 80)) {
    const sphere = generatePrimitive(
      'sphere',
      { radii: [1, 1, 1] },
      { rings: candidate.rings, segments: candidate.segments },
    );
    const punctured = punctureSphere(sphere, openings);
    if (punctured) return punctured;
  }
  for (let scaleFactor = 3; scaleFactor <= 8; scaleFactor++) {
    const segments = Math.min(128, Math.max(12, openings.length * scaleFactor));
    const rings = Math.min(64, Math.max(6, Math.ceil(segments / 2)));
    const sphere = generatePrimitive('sphere', { radii: [1, 1, 1] }, { rings, segments });
    const punctured = punctureSphere(sphere, openings);
    if (punctured) return punctured;
  }
  throw new Error(`Unable to generate ${openings.length}-opening topology reference`);
}

/**
 * Builds a clean canonical mesh for a detected region's topology family.
 * Sampling follows the selected part's face and boundary-loop density, while
 * connectivity comes from the canonical cap, tube, or punctured-shell mesh.
 */
export function generateTopologyPartReference(_mesh, part, family, params = {}) {
  const sourceFaceCount = Math.max(1, part.faceIndices?.length || 0);
  const sourceVertexCount = Math.max(1, part.vertexIndices?.length || 0);
  const sourceOpenings = referenceAttachments(part, params);
  let reference;
  if (!sourceOpenings.length) {
    reference = { ...closedShellReference(sourceFaceCount), openings: [] };
  } else if (sourceOpenings.length === 1) {
    reference = capReference(sourceFaceCount, sourceOpenings[0]);
  } else if (sourceOpenings.length === 2) {
    reference = tubeReference(sourceFaceCount, sourceOpenings);
  } else {
    reference = junctionReference(sourceFaceCount, sourceOpenings);
  }
  return {
    ...reference,
    family,
    params: { ...params },
    sourceFaceCount,
    sourceVertexCount,
    densityRatio: reference.indices.length / (sourceFaceCount * 3),
    openings: reference.openings.map((opening) => ({
      ...opening,
      direction: opening.direction.map((value) => +value.toFixed(6)),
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
