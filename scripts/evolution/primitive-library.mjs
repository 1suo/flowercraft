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

const attachmentDirectionCache = new Map();

function relaxedAttachmentDirections(count, fixedInlet) {
  const cacheKey = `${count}:${Number(fixedInlet)}`;
  if (attachmentDirectionCache.has(cacheKey)) {
    return attachmentDirectionCache.get(cacheKey).map((direction) => [...direction]);
  }
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  let directions = Array.from({ length: count }, (_, index) => {
    const axial = 1 - 2 * (index + 0.5) / count;
    const radial = Math.sqrt(Math.max(0, 1 - axial ** 2));
    const angle = index * goldenAngle;
    return [axial, Math.cos(angle) * radial, Math.sin(angle) * radial];
  });
  if (fixedInlet) directions[0] = [-1, 0, 0];
  for (let iteration = 0; iteration < 128; iteration++) {
    const step = 0.045 / (1 + iteration * 0.015);
    directions = directions.map((direction, index) => {
      if (fixedInlet && index === 0) return direction;
      const force = [0, 0, 0];
      for (let otherIndex = 0; otherIndex < directions.length; otherIndex++) {
        if (otherIndex === index) continue;
        const delta = sub(direction, directions[otherIndex]);
        const separation = Math.max(0.05, Math.hypot(...delta));
        const weight = 1 / separation ** 3;
        force[0] += delta[0] * weight;
        force[1] += delta[1] * weight;
        force[2] += delta[2] * weight;
      }
      const radialForce = dot(force, direction);
      return normalize(direction.map((value, axis) => (
        value + step * (force[axis] - radialForce * value)
      )));
    });
  }
  attachmentDirectionCache.set(cacheKey, directions);
  return directions.map((direction) => [...direction]);
}

function defaultAttachmentDirections(inputs, outputs) {
  if (outputs === 0) {
    return inputs > 0 ? [{ role: 'inlet', direction: [-1, 0, 0] }] : [];
  }
  if (outputs === 1) {
    return [
      ...(inputs > 0 ? [{ role: 'inlet', direction: [-1, 0, 0] }] : []),
      { role: 'outlet', direction: [1, 0, 0] },
    ];
  }
  if (outputs <= 3) {
    return [
      ...(inputs > 0 ? [{ role: 'inlet', direction: [-1, 0, 0] }] : []),
      ...Array.from({ length: outputs }, (_, index) => {
        const angle = inputs === 0
          ? index * Math.PI * (3 - Math.sqrt(5))
          : TAU * index / outputs;
        const axial = inputs === 0
          ? 0.12 + 0.78 * (index + 0.5) / outputs
          : 0.58;
        const radial = Math.sqrt(Math.max(0, 1 - axial ** 2));
        return {
          role: 'outlet',
          direction: normalize([axial, Math.cos(angle) * radial, Math.sin(angle) * radial]),
        };
      }),
    ];
  }
  const directions = relaxedAttachmentDirections(outputs + Number(inputs > 0), inputs > 0);
  return [
    ...(inputs > 0 ? [{ role: 'inlet', direction: directions[0] }] : []),
    ...directions.slice(Number(inputs > 0)).map((direction) => ({
      role: 'outlet',
      direction,
    })),
  ];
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

function referenceAttachments(part, params, shapeFit = null, topologyFamily = null) {
  const directionRecords = topologyAttachmentDirections(params, { canonical: true });
  const directionsByEdge = new Map(directionRecords
    .filter((entry) => entry.edgeId !== null)
    .map((entry) => [String(entry.edgeId), entry]));
  const directionQueues = {
    inlet: directionRecords.filter((entry) => entry.role === 'inlet'),
    outlet: directionRecords.filter((entry) => entry.role === 'outlet'),
  };
  const roleOffsets = { inlet: 0, outlet: 0 };
  const attachments = part.attachments || [];
  const outputCount = attachments.filter((attachment) => attachment.role === 'outlet').length;
  const fitAxes = shapeFit?.frame?.axes;
  const toLocalDirection = (direction) => (
    Array.isArray(fitAxes) && fitAxes.length === 3
      ? normalize(fitAxes.map((axis) => dot(direction, axis)))
      : normalize(direction)
  );
  let outletIndex = 0;
  return attachments.map((attachment) => {
    const mapped = directionsByEdge.get(String(attachment.edgeId))
      || directionQueues[attachment.role]?.[roleOffsets[attachment.role]++];
    let direction = mapped?.direction || [1, 0, 0];
    if (topologyFamily === 'terminal-cap') {
      direction = [-1, 0, 0];
    } else if (topologyFamily === 'tube-segment') {
      direction = attachment.role === 'inlet' ? [-1, 0, 0] : [1, 0, 0];
    } else if (topologyFamily === 'root-junction' && outputCount === 1) {
      direction = [1, 0, 0];
    } else if (attachment.role === 'inlet' && finitePoint(part.orientation?.inletDirection)) {
      direction = toLocalDirection(scale(part.orientation.inletDirection, -1));
    } else if (attachment.role === 'outlet'
      && finitePoint(part.orientation?.outletDirections?.[outletIndex])) {
      direction = toLocalDirection(part.orientation.outletDirections[outletIndex]);
    }
    if (attachment.role === 'outlet') outletIndex += 1;
    return {
      role: attachment.role,
      edgeId: attachment.edgeId,
      loopKey: attachment.loopKey,
      sourceVertexCount: Math.max(3, Math.round(attachment.loop?.vertexCount || 3)),
      direction: normalize(direction),
      sourceCenter: Array.isArray(attachment.loop?.center)
        ? attachment.loop.center.slice(0, 3).map(Number)
        : null,
      sourceRadius: attachment.loop?.equivalentRadius !== null
        && attachment.loop?.equivalentRadius !== undefined
        && Number.isFinite(Number(attachment.loop.equivalentRadius))
        ? Math.max(1e-6, Number(attachment.loop.equivalentRadius))
        : null,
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

function mapVector(point, axes) {
  return [
    axes[0][0] * point[0] + axes[1][0] * point[1] + axes[2][0] * point[2],
    axes[0][1] * point[0] + axes[1][1] * point[1] + axes[2][1] * point[2],
    axes[0][2] * point[0] + axes[1][2] * point[1] + axes[2][2] * point[2],
  ];
}

function orthonormalReferenceFrame(part, primaryDirection = null) {
  const hints = referenceAxes(part);
  const primary = finitePoint(primaryDirection) && Math.hypot(...primaryDirection) > 1e-8
    ? normalize(primaryDirection)
    : hints[0];
  let secondary = sub(hints[1], scale(primary, dot(hints[1], primary)));
  if (Math.hypot(...secondary) <= 1e-8) {
    const seed = Math.abs(primary[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
    secondary = cross(primary, seed);
  }
  secondary = normalize(secondary);
  let tertiary = normalize(cross(primary, secondary));
  if (dot(tertiary, hints[2]) < 0) {
    secondary = scale(secondary, -1);
    tertiary = scale(tertiary, -1);
  }
  return [primary, secondary, tertiary];
}

function clamp(value, minimum = 0, maximum = 1) {
  return Math.max(minimum, Math.min(maximum, value));
}

function smoothStep(value) {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
}

function perpendicularDirection(point, axis) {
  const radial = sub(point, scale(axis, dot(point, axis)));
  if (Math.hypot(...radial) > 1e-8) return normalize(radial);
  const seed = Math.abs(axis[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
  return normalize(cross(axis, seed));
}

function openingTemplateDirection(reference, opening) {
  if (finitePoint(opening.templateDirection)) return normalize(opening.templateDirection);
  const loopCenter = center(opening.vertexIndices.map((vertex) => {
    const node = reference.nodes[vertex];
    return [node.x, node.y, node.z];
  }));
  return normalize(loopCenter);
}

function placeCircularOpening(
  nodes,
  sourceNodes,
  opening,
  direction,
  openingCenter,
  radius,
  frameVertexIndices = opening.vertexIndices,
) {
  const firstPoint = sourceNodes[frameVertexIndices[0]];
  const tangent = perpendicularDirection([firstPoint.x, firstPoint.y, firstPoint.z], direction);
  const bitangent = normalize(cross(direction, tangent));
  const secondPoint = sourceNodes[frameVertexIndices[1]];
  const secondRadial = perpendicularDirection(
    [secondPoint.x, secondPoint.y, secondPoint.z],
    direction,
  );
  const winding = dot(secondRadial, bitangent) >= 0 ? 1 : -1;
  opening.vertexIndices.forEach((vertex, index) => {
    const angle = winding * TAU * index / opening.vertexIndices.length;
    const mapped = [
      openingCenter[0] + tangent[0] * Math.cos(angle) * radius
        + bitangent[0] * Math.sin(angle) * radius,
      openingCenter[1] + tangent[1] * Math.cos(angle) * radius
        + bitangent[1] * Math.sin(angle) * radius,
      openingCenter[2] + tangent[2] * Math.cos(angle) * radius
        + bitangent[2] * Math.sin(angle) * radius,
    ];
    nodes[vertex] = { ...nodes[vertex], x: mapped[0], y: mapped[1], z: mapped[2] };
  });
}

function relaxReferenceEmbedding(reference, embeddedNodes, iterations = 24, additionalFixed = []) {
  const fixed = new Set([
    ...reference.openings.flatMap((opening) => opening.vertexIndices),
    ...additionalFixed,
  ]);
  const anchorTargets = embeddedNodes.map((node) => [node.x, node.y, node.z]);
  const nodes = anchorTargets.map((point) => [...point]);
  const topology = buildRelaxationTopology(reference, nodes.length);
  const orientationNormals = meshRelaxationOrientationNormals(nodes, topology);
  const relaxationOptions = {
    anchorTargets,
    anchorWeight: 0.18,
    areaWeight: 0.65,
    qualityTarget: 0.58,
    qualityWeight: 14,
    repairTarget: 0.36,
    minimumQuality: 0.30,
  };
  for (let iteration = 0; iteration < iterations; iteration++) {
    const targets = meshRelaxationTargets(nodes, topology);
    let improved = false;
    for (let index = 0; index < nodes.length; index++) {
      if (fixed.has(index) || topology.neighbors[index].size < 3) continue;
      const node = nodes[index];
      const average = center(
        [...topology.neighbors[index]].map((neighbor) => nodes[neighbor]),
      );
      const anchor = anchorTargets[index];
      const before = localMeshRelaxationState(
        nodes,
        index,
        topology,
        targets,
        relaxationOptions,
      );
      let best = null;
      const considerCandidate = (candidate) => {
        const previous = nodes[index];
        nodes[index] = candidate;
        if (!meshRelaxationPreservesOrientation(
          nodes,
          index,
          topology,
          orientationNormals,
        )) {
          nodes[index] = previous;
          return;
        }
        const after = localMeshRelaxationState(
          nodes,
          index,
          topology,
          targets,
          relaxationOptions,
        );
        nodes[index] = previous;
        if (meshRelaxationCandidateImproves(
          before,
          after,
          best?.state,
          relaxationOptions,
        )) {
          best = { candidate, state: after };
        }
      };
      for (const blend of [0.05, 0.11, 0.22, 0.38, 0.56]) {
        considerCandidate(node.map((value, axis) => (
          (value * (1 - blend) + average[axis] * blend) * 0.92
            + anchor[axis] * 0.08
        )));
      }
      const neighborDistances = [...topology.neighbors[index]].map((neighbor) => ({
        neighbor,
        length: distance(node, nodes[neighbor]),
      })).sort((left, right) => left.length - right.length);
      const localScale = median(neighborDistances.map((entry) => entry.length));
      if (neighborDistances[0]?.length < localScale * 0.72) {
        const away = normalize(sub(node, nodes[neighborDistances[0].neighbor]));
        for (const fraction of [0.04, 0.08, 0.14]) {
          considerCandidate(node.map((value, axis) => (
            value + away[axis] * localScale * fraction
          )));
        }
      }
      if (!best) continue;
      nodes[index] = best.candidate;
      improved = true;
    }
    if (!improved) break;
  }
  return nodes.map((point, index) => ({
    ...embeddedNodes[index],
    x: point[0],
    y: point[1],
    z: point[2],
  }));
}

function capReferenceEmbedding(reference, opening) {
  const direction = openingTemplateDirection(reference, opening);
  const sourceNodes = reference.nodes;
  const boundaryProjection = median(opening.vertexIndices.map((vertex) => {
    const node = sourceNodes[vertex];
    return dot([node.x, node.y, node.z], direction);
  }));
  const minimumProjection = Math.min(...sourceNodes.map((node) => (
    dot([node.x, node.y, node.z], direction)
  )));
  const closedPosition = -1.35;
  const openingPosition = 1.05;
  const openingRadius = 0.68;
  const nodes = sourceNodes.map((node) => {
    const point = [node.x, node.y, node.z];
    const projection = dot(point, direction);
    const t = clamp(
      (projection - minimumProjection)
        / Math.max(1e-6, boundaryProjection - minimumProjection),
    );
    const profile = 0.10 + 0.90 * Math.sin(Math.PI * 0.5 * smoothStep(t)) ** 0.82;
    const radial = perpendicularDirection(point, direction);
    const axial = closedPosition * (1 - t) + openingPosition * t;
    const mapped = [
      direction[0] * axial + radial[0] * openingRadius * profile,
      direction[1] * axial + radial[1] * openingRadius * profile,
      direction[2] * axial + radial[2] * openingRadius * profile,
    ];
    return { ...node, x: mapped[0], y: mapped[1], z: mapped[2] };
  });
  if (opening.collarInnerVertexIndices?.length) {
    placeCircularOpening(
      nodes,
      sourceNodes,
      { ...opening, vertexIndices: opening.collarInnerVertexIndices },
      direction,
      scale(direction, openingPosition - 0.38),
      openingRadius * 0.96,
      opening.vertexIndices,
    );
  }
  placeCircularOpening(
    nodes,
    sourceNodes,
    opening,
    direction,
    scale(direction, openingPosition),
    openingRadius,
  );
  return relaxReferenceEmbedding(
    reference,
    nodes,
    24,
    opening.collarInnerVertexIndices || [],
  );
}

function tubeReferenceEmbedding(reference, openings) {
  const sourceNodes = reference.nodes;
  const directions = openings.map((opening) => openingTemplateDirection(reference, opening));
  const axis = normalize(sub(directions[1], directions[0]));
  const boundaryProjections = openings.map((opening) => median(opening.vertexIndices.map((vertex) => {
    const node = sourceNodes[vertex];
    return dot([node.x, node.y, node.z], axis);
  })));
  const low = Math.min(...boundaryProjections);
  const high = Math.max(...boundaryProjections);
  const halfLength = 1.0;
  const baseRadius = 0.62;
  const nodes = sourceNodes.map((node) => {
    const point = [node.x, node.y, node.z];
    const t = clamp((dot(point, axis) - low) / Math.max(1e-6, high - low));
    const axial = -halfLength + t * halfLength * 2;
    const radius = baseRadius * (1 + Math.sin(Math.PI * t) * 0.10);
    const radial = perpendicularDirection(point, axis);
    const mapped = [
      axis[0] * axial + radial[0] * radius,
      axis[1] * axial + radial[1] * radius,
      axis[2] * axial + radial[2] * radius,
    ];
    return { ...node, x: mapped[0], y: mapped[1], z: mapped[2] };
  });
  openings.forEach((opening, index) => {
    const side = boundaryProjections[index] === low ? -1 : 1;
    if (opening.collarInnerVertexIndices?.length) {
      placeCircularOpening(
        nodes,
        sourceNodes,
        { ...opening, vertexIndices: opening.collarInnerVertexIndices },
        scale(axis, side),
        scale(axis, side * (halfLength - 0.32)),
        baseRadius * 1.03,
        opening.vertexIndices,
      );
    }
    placeCircularOpening(
      nodes,
      sourceNodes,
      opening,
      scale(axis, side),
      scale(axis, side * halfLength),
      baseRadius,
    );
  });
  return relaxReferenceEmbedding(
    reference,
    nodes,
    24,
    openings.flatMap((opening) => opening.collarInnerVertexIndices || []),
  );
}

function junctionReferenceEmbedding(
  reference,
  openings,
  shapeFit = null,
  armScale = 1,
  relaxationIterations = 24,
) {
  const sourceNodes = reference.nodes;
  const dimensions = shapeFit
    ? primitiveDimensions(shapeFit)
    : { halfLength: 1.30, halfWidth: 1.15, halfThickness: 1 };
  const fitFrame = referenceFrame(shapeFit);
  const extents = [
    dimensions.halfLength,
    dimensions.halfWidth,
    dimensions.halfThickness,
  ];
  const largestExtent = Math.max(...extents);
  const middleExtent = median(extents);
  const bodyRadius = Math.max(
    largestExtent * 0.18,
    Math.min(largestExtent * 0.46, middleExtent * 0.64),
  );
  const directionalExtent = (direction) => 1 / Math.sqrt(
    direction.reduce((sum, component, axis) => (
      sum + (component / Math.max(1e-6, extents[axis])) ** 2
    ), 0),
  );
  const branches = openings.map((opening, openingIndex) => {
    const direction = finitePoint(opening.direction)
      ? normalize(opening.direction)
      : openingTemplateDirection(reference, opening);
    const boundaryAngles = opening.vertexIndices.map((vertex) => {
      const node = sourceNodes[vertex];
      return Math.acos(clamp(dot(normalize([node.x, node.y, node.z]), direction), -1, 1));
    });
    const holeAngle = Math.max(...boundaryAngles);
    const nearestSeparation = Math.min(...openings
      .map((other, otherIndex) => (otherIndex === openingIndex
        ? Infinity
        : Math.acos(clamp(dot(
            direction,
            openingTemplateDirection(reference, other),
          ), -1, 1))))
      .filter(Number.isFinite));
    const separationLimit = Number.isFinite(nearestSeparation)
      ? nearestSeparation * 0.46
      : 1.05;
    const outerAngle = Math.min(
      1.05,
      Math.max(holeAngle + 0.10, Math.min(holeAngle * 2.4, separationLimit)),
    );
    const hasSourceRadius = opening.sourceRadius !== null
      && opening.sourceRadius !== undefined
      && Number.isFinite(Number(opening.sourceRadius));
    return {
      opening,
      direction,
      holeAngle,
      outerAngle,
      measuredCut: hasSourceRadius && finitePoint(opening.sourceCenter),
      radius: clamp(
        hasSourceRadius
          ? Number(opening.sourceRadius)
          : bodyRadius * Math.sin(holeAngle) * 0.96,
        bodyRadius * 0.28,
        bodyRadius * (hasSourceRadius ? 0.70 : 0.52),
      ),
    };
  }).map((branch) => {
    const sourceLocalCenter = finitePoint(branch.opening.sourceCenter)
      ? fitFrame.axes.map((axis) => dot(
          sub(branch.opening.sourceCenter, fitFrame.center),
          axis,
        ))
      : null;
    const sourceAxialLength = sourceLocalCenter
      ? dot(sourceLocalCenter, branch.direction)
      : null;
    const preferredLength = Number.isFinite(sourceAxialLength)
      && sourceAxialLength > bodyRadius
      ? sourceAxialLength
      : directionalExtent(branch.direction);
    const sampledLength = clamp(
      preferredLength,
      bodyRadius + branch.radius * (branch.measuredCut ? 1.6 : 2.0),
      bodyRadius + branch.radius * clamp(
        branch.opening.vertexIndices.length * 0.65,
        2.2,
        4.6,
      ),
    );
    return {
      ...branch,
      length: bodyRadius + Math.max(
        branch.radius * (branch.measuredCut ? 1.6 : 1.1),
        (sampledLength - bodyRadius) * armScale,
      ),
    };
  });
  const nodes = sourceNodes.map((node) => {
    const point = normalize([node.x, node.y, node.z]);
    const branch = branches
      .map((candidate) => ({
        ...candidate,
        angle: Math.acos(clamp(dot(point, candidate.direction), -1, 1)),
      }))
      .sort((left, right) => left.angle - right.angle)[0];
    if (!branch || branch.angle >= branch.outerAngle) {
      const mapped = scale(point, bodyRadius);
      return { ...node, x: mapped[0], y: mapped[1], z: mapped[2] };
    }
    const blend = smoothStep(
      (branch.outerAngle - branch.angle)
        / Math.max(1e-6, branch.outerAngle - branch.holeAngle),
    );
    const outerAxial = bodyRadius * Math.cos(branch.outerAngle);
    const outerRadial = bodyRadius * Math.sin(branch.outerAngle);
    const axial = outerAxial * (1 - blend) + branch.length * blend;
    const radialLength = outerRadial * (1 - blend) + branch.radius * blend;
    const radial = perpendicularDirection(point, branch.direction);
    const mapped = [
      branch.direction[0] * axial + radial[0] * radialLength,
      branch.direction[1] * axial + radial[1] * radialLength,
      branch.direction[2] * axial + radial[2] * radialLength,
    ];
    return { ...node, x: mapped[0], y: mapped[1], z: mapped[2] };
  });
  for (const branch of branches) {
    if (branch.opening.collarInnerVertexIndices?.length) {
      branch.opening.collarInnerVertexIndices.forEach((vertex) => {
        const source = sourceNodes[vertex];
        const radial = perpendicularDirection(
          [source.x, source.y, source.z],
          branch.direction,
        );
        const mapped = [
          branch.direction[0] * (branch.length - branch.radius * 1.18)
            + radial[0] * branch.radius * 1.03,
          branch.direction[1] * (branch.length - branch.radius * 1.18)
            + radial[1] * branch.radius * 1.03,
          branch.direction[2] * (branch.length - branch.radius * 1.18)
            + radial[2] * branch.radius * 1.03,
        ];
        nodes[vertex] = {
          ...nodes[vertex],
          x: mapped[0],
          y: mapped[1],
          z: mapped[2],
        };
      });
    }
    placeCircularOpening(
      nodes,
      sourceNodes,
      branch.opening,
      branch.direction,
      scale(branch.direction, branch.length),
      branch.radius,
    );
  }
  return relaxReferenceEmbedding(
    reference,
    nodes,
    relaxationIterations,
  );
}

function fallbackReferenceEmbedding(reference, family, openings) {
  if (!openings.length) return {
    ...reference,
    canonicalForm: 'closed-shell',
    embeddingSource: 'canonical-fallback',
  };
  const nodes = family === 'tube-segment' && openings.length === 2
    ? tubeReferenceEmbedding(reference, openings)
    : openings.length === 1
      ? capReferenceEmbedding(reference, openings[0])
      : junctionReferenceEmbedding(reference, openings);
  return {
    ...reference,
    nodes,
    openings: openings.map((opening) => ({
      ...opening,
      direction: openingTemplateDirection(reference, opening),
    })),
    canonicalForm: family === 'tube-segment'
      ? 'open-tube'
      : openings.length === 1
        ? 'tapered-cap'
        : 'integrated-junction',
    embeddingSource: 'canonical-fallback',
  };
}

function cleanPartRemesh(mesh, part, family, reference, openings) {
  const referenceOpenings = reference.openings?.length === openings.length
    ? reference.openings
    : openings;
  const partVertices = (part.vertexIndices || [])
    .filter((vertex) => mesh?.nodes?.[vertex])
    .map((vertex) => nodePoint(mesh.nodes[vertex]));
  if (partVertices.length < 4) {
    return fallbackReferenceEmbedding(reference, family, referenceOpenings);
  }

  const sourceCenter = finitePoint(part.orientation?.center)
    ? part.orientation.center.slice(0, 3).map(Number)
    : center(partVertices);
  const openingCenters = referenceOpenings
    .filter((opening) => finitePoint(opening.sourceCenter))
    .map((opening) => ({ role: opening.role, point: opening.sourceCenter }));
  const inlet = openingCenters.find((opening) => opening.role === 'inlet');
  const outlets = openingCenters.filter((opening) => opening.role === 'outlet');
  let primaryDirection = null;

  if (referenceOpenings.length === 1 && openingCenters.length === 1) {
    let closedAnchor = null;
    if (family === 'terminal-cap') {
      closedAnchor = farthestPartPoint(mesh, part, referenceOpenings);
    } else if (family === 'root-junction') {
      closedAnchor = (part.vertexIndices || []).includes(0) ? nodePoint(mesh.nodes[0]) : null;
      closedAnchor ||= farthestPartPoint(mesh, part, referenceOpenings);
    }
    if (finitePoint(closedAnchor)) {
      const closedDirection = sub(closedAnchor, openingCenters[0].point);
      const canonicalClosedDirection = scale(referenceOpenings[0].direction, -1);
      const canonicalSign = Math.sign(canonicalClosedDirection[0]) || 1;
      primaryDirection = scale(normalize(closedDirection), canonicalSign);
    }
  } else if (inlet && outlets.length) {
    primaryDirection = sub(center(outlets.map((opening) => opening.point)), inlet.point);
  } else if (outlets.length) {
    const rootAnchor = (part.vertexIndices || []).includes(0)
      ? nodePoint(mesh.nodes[0])
      : sourceCenter;
    primaryDirection = sub(center(outlets.map((opening) => opening.point)), rootAnchor);
  }

  const canonical = fallbackReferenceEmbedding(reference, family, referenceOpenings);
  const frame = orthonormalReferenceFrame(part, primaryDirection);
  const sourceScale = Math.max(
    1e-4,
    median(partVertices.map((point) => distance(point, sourceCenter))),
  );
  const canonicalScale = Math.max(
    1e-4,
    median(canonical.nodes.map((node) => Math.hypot(node.x, node.y, node.z))),
  );
  const remeshScale = sourceScale / canonicalScale;
  const nodes = canonical.nodes.map((node) => {
    const mapped = mapVector(scale([node.x, node.y, node.z], remeshScale), frame);
    return { ...node, x: mapped[0], y: mapped[1], z: mapped[2] };
  }).map((node) => ({
    ...node,
    x: node.x + sourceCenter[0],
    y: node.y + sourceCenter[1],
    z: node.z + sourceCenter[2],
  }));
  const embeddedOpenings = canonical.openings.map((opening) => ({
    ...opening,
    direction: normalize(mapVector(opening.direction, frame)),
  }));
  return {
    ...canonical,
    nodes,
    openings: embeddedOpenings,
    embeddingSource: 'part-clean-remesh',
    anchorMethod: 'cut-loop-frame+graph-endpoints',
  };
}

function geodesicIcosahedronData(frequency) {
  const divisions = Math.max(1, Math.round(frequency));
  if (divisions === 1) return icosahedronData();
  const source = icosahedronData();
  const vertices = [];
  const vertexByPosition = new Map();
  const vertexAt = (point) => {
    const normalized = normalize(point);
    const key = normalized.map((value) => value.toFixed(10)).join(':');
    if (vertexByPosition.has(key)) return vertexByPosition.get(key);
    const index = vertices.length;
    vertices.push(normalized);
    vertexByPosition.set(key, index);
    return index;
  };
  const faces = [];
  for (const sourceFace of source.faces) {
    const [a, b, c] = sourceFace.map((vertex) => source.vertices[vertex]);
    const grid = new Map();
    for (let j = 0; j <= divisions; j++) {
      for (let i = 0; i <= divisions - j; i++) {
        const aWeight = divisions - i - j;
        const point = [
          (a[0] * aWeight + b[0] * i + c[0] * j) / divisions,
          (a[1] * aWeight + b[1] * i + c[1] * j) / divisions,
          (a[2] * aWeight + b[2] * i + c[2] * j) / divisions,
        ];
        grid.set(`${i}:${j}`, vertexAt(point));
      }
    }
    for (let j = 0; j < divisions; j++) {
      for (let i = 0; i < divisions - j; i++) {
        faces.push([
          grid.get(`${i}:${j}`),
          grid.get(`${i + 1}:${j}`),
          grid.get(`${i}:${j + 1}`),
        ]);
        if (i + j >= divisions - 1) continue;
        faces.push([
          grid.get(`${i + 1}:${j}`),
          grid.get(`${i + 1}:${j + 1}`),
          grid.get(`${i}:${j + 1}`),
        ]);
      }
    }
  }
  return { vertices, faces };
}

function triangleFirstPrimitiveMesh(
  targetFaces,
  family = 'ellipsoid',
  metricMapper = (point) => point,
  preferLowerFrequency = false,
) {
  const requestedFaces = Math.max(4, Math.round(targetFaces));
  const preserveFacets = PLATONIC_FAMILIES.has(family);
  const geodesicFrequency = (() => {
    const lower = Math.max(1, Math.floor(Math.sqrt(requestedFaces / 20)));
    if (preferLowerFrequency) return lower;
    const upper = lower + 1;
    return Math.abs(20 * upper ** 2 - requestedFaces) < Math.abs(20 * lower ** 2 - requestedFaces)
      ? upper
      : lower;
  })();
  const seed = preserveFacets
    ? platonicData(family)
    : requestedFaces < 8
      ? platonicData('tetrahedron')
      : requestedFaces < 20
        ? platonicData('octahedron')
        : geodesicIcosahedronData(geodesicFrequency);
  const pole = normalize(seed.vertices[0]);
  const secondarySeed = Math.abs(pole[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
  const tertiary = normalize(cross(pole, secondarySeed));
  const secondary = normalize(cross(tertiary, pole));
  const vertices = seed.vertices.map((source) => {
    const point = preserveFacets ? source : normalize(source);
    return [
      dot(point, pole),
      dot(point, secondary),
      dot(point, tertiary),
    ];
  });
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
      const length = Math.hypot(...sub(metricMapper(vertices[left]), metricMapper(vertices[right])));
      if (!selected || length > selected.length || (length === selected.length && key < selected.key)) {
        selected = { key, left, right, incidents, length };
      }
    }
    if (!selected) break;
    const midpoint = vertices.length;
    const edgeMidpoint = center([vertices[selected.left], vertices[selected.right]]);
    vertices.push(preserveFacets ? edgeMidpoint : normalize(edgeMidpoint));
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

function edgeFaceIncidence(faces) {
  const incidence = new Map();
  for (let faceIndex = 0; faceIndex < faces.length; faceIndex++) {
    const face = faces[faceIndex];
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      if (!incidence.has(key)) incidence.set(key, []);
      incidence.get(key).push(faceIndex);
    }
  }
  return incidence;
}

function openingChargeContext(faces, edgeFaces) {
  const vertexFaceCounts = [];
  for (const face of faces) {
    for (const vertex of face) {
      vertexFaceCounts[vertex] = (vertexFaceCounts[vertex] || 0) + 1;
    }
  }
  const degrees = Array(vertexFaceCounts.length).fill(0);
  for (const key of edgeFaces.keys()) {
    const [left, right] = key.split(':').map(Number);
    degrees[left] += 1;
    degrees[right] += 1;
  }
  const vertexCount = vertexFaceCounts.reduce(
    (count, faceCount) => count + Number(faceCount > 0),
    0,
  );
  return {
    edgeFaces,
    vertexFaceCounts,
    degrees,
    baseAbsoluteCharge: degrees.reduce((sum, degree, vertex) => (
      vertexFaceCounts[vertex] ? sum + Math.abs(6 - degree) : sum
    ), 0),
    baseEulerCharacteristic: vertexCount - edgeFaces.size + faces.length,
  };
}

function openingSetChargePenalty(faces, removedFaces, boundaryCycles, context) {
  const selectedFaceCounts = new Map();
  const removedEdgeCounts = new Map();
  const removedEdges = new Set();
  const affectedVertices = new Set();
  for (const faceIndex of removedFaces) {
    const face = faces[faceIndex];
    for (const vertex of face) {
      affectedVertices.add(vertex);
      selectedFaceCounts.set(vertex, (selectedFaceCounts.get(vertex) || 0) + 1);
    }
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      if (removedEdges.has(key)) continue;
      const incidents = context.edgeFaces.get(key) || [];
      if (!incidents.length || incidents.some((candidate) => !removedFaces.has(candidate))) continue;
      removedEdges.add(key);
      removedEdgeCounts.set(left, (removedEdgeCounts.get(left) || 0) + 1);
      removedEdgeCounts.set(right, (removedEdgeCounts.get(right) || 0) + 1);
    }
  }
  const boundary = new Set(boundaryCycles.flat());
  let absoluteCharge = context.baseAbsoluteCharge;
  let removedVertices = 0;
  for (const vertex of affectedVertices) {
    const degree = context.degrees[vertex] || 0;
    absoluteCharge -= Math.abs(6 - degree);
    const fullyRemoved = selectedFaceCounts.get(vertex)
      === context.vertexFaceCounts[vertex];
    if (fullyRemoved) {
      removedVertices += 1;
      continue;
    }
    const remainingDegree = degree - (removedEdgeCounts.get(vertex) || 0);
    absoluteCharge += Math.abs((boundary.has(vertex) ? 4 : 6) - remainingDegree);
  }
  const eulerCharacteristic = context.baseEulerCharacteristic
    - removedVertices
    + removedEdges.size
    - removedFaces.size;
  return Math.max(0, absoluteCharge - Math.abs(6 * eulerCharacteristic));
}

function openingDiskChargePenalty(faces, removedFaces, boundaryCycle, context) {
  return openingSetChargePenalty(faces, removedFaces, [boundaryCycle], context);
}

function selectedFaceDisk(faces, edgeFaces, selectedFaces) {
  const boundaryEdges = [];
  const vertices = new Set();
  const edges = new Set();
  for (const faceIndex of selectedFaces) {
    const face = faces[faceIndex];
    for (const vertex of face) vertices.add(vertex);
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      edges.add(key);
      const selectedIncidents = (edgeFaces.get(key) || [])
        .filter((candidate) => selectedFaces.has(candidate));
      if (selectedIncidents.length === 1) boundaryEdges.push([left, right]);
    }
  }
  const cycle = orderedEdgeCycle(boundaryEdges);
  const eulerCharacteristic = vertices.size - edges.size + selectedFaces.size;
  if (!cycle.length
    || cycle.length !== boundaryEdges.length
    || eulerCharacteristic !== 1) return null;
  return { cycle, vertices };
}

function openingDiskCandidate(vertices, faces, edgeFaces, chargeContext, seedFace, opening) {
  const targetVertices = Math.max(3, Math.round(opening.sourceVertexCount || 3));
  const selectedFaces = new Set([seedFace]);
  const matches = [];
  let disk = selectedFaceDisk(faces, edgeFaces, selectedFaces);
  if (!disk) return null;
  const boundaryEdges = new Map(disk.cycle.map((left, index) => {
    const right = disk.cycle[(index + 1) % disk.cycle.length];
    const key = left < right ? `${left}:${right}` : `${right}:${left}`;
    return [key, [left, right]];
  }));
  const maximumFaces = Math.min(
    faces.length - 4,
    Math.max(targetVertices + 24, targetVertices * 4),
  );

  while (selectedFaces.size <= maximumFaces) {
    if (disk.cycle.length === targetVertices) {
      const meanAlignment = [...selectedFaces].reduce((sum, faceIndex) => {
        const direction = normalize(center(faces[faceIndex].map((vertex) => vertices[vertex])));
        return sum + dot(direction, opening.direction);
      }, 0) / selectedFaces.size;
      matches.push({
        opening,
        removedFaces: new Set(selectedFaces),
        closure: new Set(disk.vertices),
        cycle: [...disk.cycle],
        templateDirection: normalize(center(disk.cycle.map((vertex) => vertices[vertex]))),
        score: meanAlignment,
        topologyPenalty: openingDiskChargePenalty(
          faces,
          selectedFaces,
          disk.cycle,
          chargeContext,
        ),
        interiorVertexCount: disk.vertices.size - disk.cycle.length,
      });
    }
    if (selectedFaces.size === maximumFaces) break;
    const expansions = [];
    const seenFaces = new Set();
    const boundaryEdgeKeys = new Set(boundaryEdges.keys());
    for (let index = 0; index < disk.cycle.length; index++) {
      const left = disk.cycle[index];
      const right = disk.cycle[(index + 1) % disk.cycle.length];
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      for (const faceIndex of edgeFaces.get(key) || []) {
        if (selectedFaces.has(faceIndex)) continue;
        if (seenFaces.has(faceIndex)) continue;
        seenFaces.add(faceIndex);
        const face = faces[faceIndex];
        const sharedBoundaryEdges = face.reduce((count, vertex, edge) => {
          const next = face[(edge + 1) % 3];
          const edgeKey = vertex < next ? `${vertex}:${next}` : `${next}:${vertex}`;
          return count + Number(boundaryEdgeKeys.has(edgeKey));
        }, 0);
        const introducedVertices = face.filter((vertex) => !disk.vertices.has(vertex)).length;
        const topologyPreserving = (sharedBoundaryEdges === 1 && introducedVertices === 1)
          || (sharedBoundaryEdges === 2 && introducedVertices === 0);
        if (!topologyPreserving) continue;
        const faceDirection = normalize(center(face.map((vertex) => vertices[vertex])));
        const alignment = dot(faceDirection, opening.direction);
        const nextBoundarySize = disk.cycle.length + (sharedBoundaryEdges === 1 ? 1 : -1);
        const boundaryDistance = Math.abs(nextBoundarySize - targetVertices);
        expansions.push({
          faceIndex,
          alignment,
          sharedBoundaryEdges,
          boundaryDistance,
          key,
        });
      }
    }
    expansions.sort((left, right) => (
      right.sharedBoundaryEdges - left.sharedBoundaryEdges
      || right.alignment - left.alignment
      || left.boundaryDistance - right.boundaryDistance
      || left.key.localeCompare(right.key)
      || left.faceIndex - right.faceIndex
    ));
    const expansion = expansions[0];
    if (!expansion) break;
    selectedFaces.add(expansion.faceIndex);
    const addedFace = faces[expansion.faceIndex];
    for (const vertex of addedFace) disk.vertices.add(vertex);
    for (let edge = 0; edge < 3; edge++) {
      const left = addedFace[edge];
      const right = addedFace[(edge + 1) % 3];
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      if (boundaryEdges.has(key)) boundaryEdges.delete(key);
      else boundaryEdges.set(key, [left, right]);
    }
    const cycle = orderedEdgeCycle([...boundaryEdges.values()]);
    if (!cycle.length || cycle.length !== boundaryEdges.size) break;
    disk = { cycle, vertices: disk.vertices };
  }
  return matches.sort((left, right) => (
    left.interiorVertexCount - right.interiorVertexCount
    || left.topologyPenalty - right.topologyPenalty
    || right.score - left.score
  ))[0] || null;
}

function openingInnerCycle(faces, openingCycle, allOpeningVertices) {
  const openingVertices = new Set(openingCycle);
  const ringFaces = faces.filter((face) => (
    face.some((vertex) => openingVertices.has(vertex))
  ));
  const edgeCounts = new Map();
  for (const face of ringFaces) {
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      const record = edgeCounts.get(key) || { edge: [left, right], count: 0 };
      record.count += 1;
      edgeCounts.set(key, record);
    }
  }
  const outerEdges = [...edgeCounts.values()]
    .filter(({ edge, count }) => (
      count === 1
        && edge.every((vertex) => !openingVertices.has(vertex))
        && edge.every((vertex) => !allOpeningVertices.has(vertex))
    ))
    .map(({ edge }) => edge);
  const cycle = orderedEdgeCycle(outerEdges);
  return cycle.length === outerEdges.length && cycle.length >= 3 ? cycle : [];
}

function punctureSphere(graph, sourceOpenings) {
  const vertices = graph.nodes.map((node) => [node.x, node.y, node.z]);
  const faces = [];
  for (let offset = 0; offset + 2 < graph.indices.length; offset += 3) {
    faces.push(graph.indices.slice(offset, offset + 3));
  }
  const edgeFaces = edgeFaceIncidence(faces);
  const vertexNeighbors = Array.from({ length: vertices.length }, () => new Set());
  for (const face of faces) {
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      vertexNeighbors[left].add(right);
      vertexNeighbors[right].add(left);
    }
  }
  const chargeContext = openingChargeContext(faces, edgeFaces);
  const faceDirections = faces.map((face) => (
    normalize(center(face.map((vertex) => vertices[vertex])))
  ));
  const rankedByOpening = sourceOpenings.map((opening) => {
    const sourceVertexCount = Math.round(opening.sourceVertexCount || 3);
    const baseCandidateLimit = sourceOpenings.length === 1
      ? 4
      : sourceOpenings.length >= 5
        ? 12
        : sourceOpenings.length >= 3
          ? 8
          : 6;
    const candidateLimit = Math.min(
      sourceOpenings.length >= 5 ? 12 : 8,
      baseCandidateLimit + Number(sourceVertexCount >= 12) * 2,
    );
    const candidates = [];
    const signatures = new Set();
    const rankedSeeds = faceDirections.map((direction, faceIndex) => ({
      faceIndex,
      alignment: dot(direction, opening.direction),
    })).sort((left, right) => (
      right.alignment - left.alignment || left.faceIndex - right.faceIndex
    ));
    for (const seed of rankedSeeds) {
      const candidate = openingDiskCandidate(
        vertices,
        faces,
        edgeFaces,
        chargeContext,
        seed.faceIndex,
        opening,
      );
      if (!candidate) continue;
      const signature = [...candidate.removedFaces].sort((left, right) => left - right).join(':');
      if (signatures.has(signature)) continue;
      signatures.add(signature);
      candidate.cycleBuffer = new Set([
        ...candidate.cycle,
        ...candidate.cycle.flatMap((vertex) => [...vertexNeighbors[vertex]]),
      ]);
      candidates.push(candidate);
      if (candidates.length >= candidateLimit) break;
    }
    return candidates.sort((left, right) => (
      left.topologyPenalty - right.topologyPenalty
      || right.score - left.score
      || Math.min(...left.removedFaces) - Math.min(...right.removedFaces)
    ));
  });
  if (rankedByOpening.some((candidates) => candidates.length === 0)) return null;
  const blockedClosures = new Set();
  const blockedCycleBuffer = new Map();
  const updateBlockedCycleBuffer = (verticesToUpdate, increment) => {
    for (const vertex of verticesToUpdate) {
      const count = (blockedCycleBuffer.get(vertex) || 0) + increment;
      if (count > 0) blockedCycleBuffer.set(vertex, count);
      else blockedCycleBuffer.delete(vertex);
    }
  };
  const selectedDisks = Array(sourceOpenings.length).fill(null);
  const assignmentOrder = sourceOpenings.map((_, index) => index).sort((left, right) => (
    (sourceOpenings[right].sourceVertexCount || 0)
      - (sourceOpenings[left].sourceVertexCount || 0)
    || rankedByOpening[left].length - rankedByOpening[right].length
    || left - right
  ));
  let searchSteps = 0;
  const maximumSearchSteps = 20_000;
  let bestAssignment = null;
  let stopSearch = false;
  const assignDisks = (orderIndex) => {
    if (stopSearch || searchSteps > maximumSearchSteps) return;
    if (orderIndex >= assignmentOrder.length) {
      const chosen = selectedDisks.filter(Boolean);
      const removedFaces = new Set(chosen.flatMap((candidate) => [...candidate.removedFaces]));
      const topologyPenalty = openingSetChargePenalty(
        faces,
        removedFaces,
        chosen.map((candidate) => candidate.cycle),
        chargeContext,
      );
      const alignment = chosen.reduce((sum, candidate) => sum + candidate.score, 0);
      if (!bestAssignment
        || topologyPenalty < bestAssignment.topologyPenalty
        || (topologyPenalty === bestAssignment.topologyPenalty
          && alignment > bestAssignment.alignment)) {
        bestAssignment = {
          disks: selectedDisks.map((candidate) => candidate),
          topologyPenalty,
          alignment,
        };
      }
      if (sourceOpenings.length >= 5) stopSearch = true;
      return;
    }
    const openingIndex = assignmentOrder[orderIndex];
    for (const candidate of rankedByOpening[openingIndex]) {
      searchSteps += 1;
      if (searchSteps > maximumSearchSteps) return;
      if ([...candidate.closure].some((vertex) => blockedClosures.has(vertex))) continue;
      if (candidate.cycle.some((vertex) => blockedCycleBuffer.has(vertex))) continue;
      selectedDisks[openingIndex] = candidate;
      for (const vertex of candidate.closure) blockedClosures.add(vertex);
      updateBlockedCycleBuffer(candidate.cycleBuffer, 1);
      assignDisks(orderIndex + 1);
      updateBlockedCycleBuffer(candidate.cycleBuffer, -1);
      for (const vertex of candidate.closure) blockedClosures.delete(vertex);
      selectedDisks[openingIndex] = null;
      if (stopSearch) return;
    }
  };
  assignDisks(0);
  if (!bestAssignment) return null;
  for (let index = 0; index < selectedDisks.length; index++) {
    selectedDisks[index] = bestAssignment.disks[index];
  }
  const removedFaces = new Set(selectedDisks.flatMap((candidate) => [...candidate.removedFaces]));
  const remainingFaces = faces.filter((_, faceIndex) => !removedFaces.has(faceIndex));
  const usedVertices = [...new Set(remainingFaces.flat())].sort((left, right) => left - right);
  const compactIndex = new Map(usedVertices.map((vertex, index) => [vertex, index]));
  const compactVertices = usedVertices.map((vertex) => vertices[vertex]);
  const compactFaces = remainingFaces.map((face) => face.map((vertex) => compactIndex.get(vertex)));
  const openingCycles = selectedDisks.map(({ cycle }) => (
    cycle.map((vertex) => compactIndex.get(vertex))
  ));
  const allOpeningVertices = new Set(openingCycles.flat());
  const openings = selectedDisks.map(({ opening, templateDirection }, openingIndex) => {
    const vertexIndices = openingCycles[openingIndex];
    const collarInnerVertexIndices = sourceOpenings.length <= 5
      && vertexIndices.length <= 4
      ? openingInnerCycle(compactFaces, vertexIndices, allOpeningVertices)
      : [];
    return {
      ...opening,
      templateDirection,
      vertexIndices,
      collarInnerVertexIndices: collarInnerVertexIndices.length
        ? collarInnerVertexIndices
        : undefined,
    };
  });
  if (openings.some((opening) => opening.vertexIndices.some((vertex) => !Number.isInteger(vertex)))) return null;
  return {
    ...topologyGraph(compactVertices, compactFaces),
    openings,
  };
}

function addTriangleOpeningCollars(graph) {
  const vertices = graph.nodes.map((node) => [node.x, node.y, node.z]);
  const faces = [];
  for (let offset = 0; offset + 2 < graph.indices.length; offset += 3) {
    faces.push(graph.indices.slice(offset, offset + 3));
  }
  const openings = graph.openings.map((opening) => {
    const direction = normalize(opening.templateDirection);
    const outer = opening.vertexIndices.map((vertex) => {
      const radial = perpendicularDirection(vertices[vertex], direction);
      const point = normalize([
        direction[0] * 0.97 + radial[0] * 0.24,
        direction[1] * 0.97 + radial[1] * 0.24,
        direction[2] * 0.97 + radial[2] * 0.24,
      ]);
      const index = vertices.length;
      vertices.push(scale(point, 1.08));
      return index;
    });
    for (let index = 0; index < opening.vertexIndices.length; index++) {
      const next = (index + 1) % opening.vertexIndices.length;
      const innerLeft = opening.vertexIndices[index];
      const innerRight = opening.vertexIndices[next];
      const outerLeft = outer[index];
      const outerRight = outer[next];
      if (index % 2 === 0) {
        faces.push([innerLeft, outerLeft, outerRight], [innerLeft, outerRight, innerRight]);
      } else {
        faces.push([innerLeft, outerLeft, innerRight], [innerRight, outerLeft, outerRight]);
      }
    }
    return {
      ...opening,
      collarInnerVertexIndices: opening.vertexIndices,
      vertexIndices: outer,
    };
  });
  return {
    ...topologyGraph(vertices, faces),
    openings,
  };
}

function defaultReferenceShapeFit(topologyFamily, params) {
  const outputs = Math.max(0, Math.round(params.outputs || 0));
  if (topologyFamily === 'tube-segment') {
    return {
      family: 'cylinder',
      parameters: { length: 2.4, radiusStart: 0.7, radiusEnd: 0.7, thicknessRatio: 0.9 },
    };
  }
  if (topologyFamily === 'terminal-cap') {
    return {
      family: 'petal',
      parameters: {
        length: 2.6,
        width: 0.82,
        thickness: 0.40,
        baseRatio: 0.34,
        peak: 0.44,
        taper: 0.72,
        openingSign: -1,
      },
    };
  }
  if (topologyFamily === 'root-junction' && outputs === 1) {
    return {
      family: 'capsule',
      parameters: {
        length: 2.4,
        radius: 0.72,
        thicknessRatio: 0.86,
        capStart: 0.48,
        openingSign: topologyFamily === 'root-junction' ? 1 : -1,
      },
    };
  }
  if (topologyFamily === 'branched-tube' || (topologyFamily === 'root-junction' && outputs > 1)) {
    return {
      family: 'branch-junction',
      parameters: { radii: [1, 0.88, 0.76] },
    };
  }
  return {
    family: 'ellipsoid',
    parameters: { radii: [1, 0.84, 0.72] },
  };
}

function referenceFrame(shapeFit) {
  const frame = shapeFit?.frame;
  if (!finitePoint(frame?.center)
    || !Array.isArray(frame?.axes)
    || frame.axes.length !== 3
    || !frame.axes.every(finitePoint)) {
    return {
      center: [0, 0, 0],
      axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    };
  }
  const primary = normalize(frame.axes[0]);
  let secondary = sub(frame.axes[1], scale(primary, dot(frame.axes[1], primary)));
  if (Math.hypot(...secondary) <= 1e-8) secondary = perpendicularDirection(frame.axes[1], primary);
  secondary = normalize(secondary);
  const tertiary = normalize(cross(primary, secondary));
  return {
    center: frame.center.slice(0, 3).map(Number),
    axes: [primary, secondary, tertiary],
  };
}

function primitiveDimensions(shapeFit) {
  const parameters = shapeFit.parameters || {};
  if (PLATONIC_FAMILIES.has(shapeFit.family)) {
    const values = parameters.scale || [1, 1, 1];
    return {
      halfLength: Math.max(1e-4, values[0] || 1),
      halfWidth: Math.max(1e-4, values[1] || 1),
      halfThickness: Math.max(1e-4, values[2] || 1),
    };
  }
  if (Array.isArray(parameters.radii)) {
    return {
      halfLength: Math.max(1e-4, parameters.radii[0] || 1),
      halfWidth: Math.max(1e-4, parameters.radii[1] || 1),
      halfThickness: Math.max(1e-4, parameters.radii[2] || 1),
    };
  }
  const halfWidth = Math.max(1e-4, parameters.width || parameters.radius || parameters.radiusStart || 0.7);
  return {
    halfLength: Math.max(1e-4, (parameters.length || 2) / 2),
    halfWidth,
    halfThickness: Math.max(
      halfWidth * 0.18,
      parameters.thickness || halfWidth * (parameters.thicknessRatio || 1),
    ),
  };
}

function oneEndedPrimitiveEnvelope(family, parameters, t) {
  if (family === 'cone') return Math.max(0, (1 - t) ** (parameters.taper || 1));
  if (family === 'capsule') {
    const capStart = parameters.capStart ?? 0.5;
    if (t <= capStart) return 1;
    const capT = (t - capStart) / Math.max(1e-6, 1 - capStart);
    return Math.sqrt(Math.max(0, 1 - capT ** 2));
  }
  if (family === 'petal') {
    const peak = parameters.peak ?? 0.45;
    const baseRatio = parameters.baseRatio ?? 0.3;
    const rise = baseRatio * (1 - t)
      + (1 - baseRatio) * smoothStep(t / Math.max(1e-6, peak));
    const fall = t <= peak
      ? 1
      : ((1 - t) / Math.max(1e-6, 1 - peak)) ** (parameters.taper || 0.8);
    return Math.max(0, rise * fall);
  }
  const peak = parameters.peak ?? 0.35;
  const baseRatio = parameters.baseRatio ?? 0.72;
  if (t <= peak) {
    return baseRatio + (1 - baseRatio) * smoothStep(t / Math.max(1e-6, peak));
  }
  const capT = (t - peak) / Math.max(1e-6, 1 - peak);
  return Math.sqrt(Math.max(0, 1 - capT ** 2));
}

function closedPrimitiveEnvelope(family, parameters, t) {
  if (family === 'capsule') {
    const capFraction = parameters.capFraction ?? 0.3;
    const edge = Math.min(t, 1 - t);
    if (edge >= capFraction) return 1;
    const capT = 1 - edge / Math.max(1e-6, capFraction);
    return Math.sqrt(Math.max(0, 1 - capT ** 2));
  }
  if (family === 'petal') {
    return Math.max(0, Math.sin(Math.PI * t) ** (parameters.taper || 0.8)
      * ((parameters.asymmetry ?? 0.72) + (1 - (parameters.asymmetry ?? 0.72)) * t));
  }
  return Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
}

function primitiveDomain(reference, topologyFamily, shapeFit) {
  const parameters = shapeFit.parameters || {};
  if (topologyFamily === 'tube-segment' && reference.openings.length === 2) {
    const projections = reference.nodes.map((node) => node.x);
    return {
      low: Math.min(...projections),
      high: Math.max(...projections),
    };
  }
  if (reference.openings.length === 1) {
    const openingSign = parameters.openingSign
      ?? (reference.openings[0].role === 'inlet' ? -1 : 1);
    const projections = reference.nodes.map((node) => node.x * openingSign);
    return {
      openingSign,
      openingProjection: Math.max(...projections),
      closedProjection: Math.min(...projections),
    };
  }
  return {};
}

function canonicalPrimitivePoint(point, topologyFamily, shapeFit, domain = {}) {
  const family = shapeFit.family;
  const parameters = shapeFit.parameters || {};
  const dimensions = primitiveDimensions(shapeFit);
  if (PLATONIC_FAMILIES.has(family)) {
    return [
      point[0] * dimensions.halfLength,
      point[1] * dimensions.halfWidth,
      point[2] * dimensions.halfThickness,
    ];
  }

  const radialMagnitude = Math.hypot(point[1], point[2]);
  const radial = radialMagnitude > 1e-8
    ? [point[1] / radialMagnitude, point[2] / radialMagnitude]
    : [1, 0];
  const oneEnded = topologyFamily === 'terminal-cap'
    || (topologyFamily === 'root-junction' && (parameters.openingSign === 1));
  if (topologyFamily === 'tube-segment') {
    const low = domain.low ?? -1;
    const high = domain.high ?? 1;
    const t = clamp((point[0] - low) / Math.max(1e-6, high - low));
    const radiusStart = parameters.radiusStart ?? parameters.radius ?? dimensions.halfWidth;
    const radiusEnd = parameters.radiusEnd ?? parameters.radius ?? dimensions.halfWidth;
    const radius = radiusStart * (1 - t) + radiusEnd * t;
    const thickness = radius * (parameters.thicknessRatio || 1);
    return [
      (t - 0.5) * dimensions.halfLength * 2,
      radial[0] * radius,
      radial[1] * thickness,
    ];
  }
  if (oneEnded) {
    const openingSign = domain.openingSign ?? parameters.openingSign ?? -1;
    const openingProjection = domain.openingProjection ?? 1;
    const closedProjection = domain.closedProjection ?? -1;
    const signedProjection = point[0] * openingSign;
    const t = clamp(
      (openingProjection - signedProjection)
        / Math.max(1e-6, openingProjection - closedProjection),
    );
    const analyticEnvelope = oneEndedPrimitiveEnvelope(family, parameters, t);
    const envelope = t >= 1 - 1e-8
      ? 0
      : Math.max(parameters.minimumSampledEnvelope ?? 0.28, analyticEnvelope);
    return [
      openingSign * dimensions.halfLength * (1 - 2 * t),
      radial[0] * dimensions.halfWidth * envelope,
      radial[1] * dimensions.halfThickness * envelope,
    ];
  }
  if (family === 'ellipsoid' || family === 'branch-junction') {
    return [
      point[0] * dimensions.halfLength,
      point[1] * dimensions.halfWidth,
      point[2] * dimensions.halfThickness,
    ];
  }
  if (family === 'cone' || family === 'cylinder') {
    const shoulder = clamp(parameters.capShoulder ?? 0.78, 0.55, 0.92);
    const absoluteProjection = Math.abs(point[0]);
    const sideT = clamp((point[0] / shoulder + 1) / 2);
    const radiusStart = parameters.radiusStart ?? parameters.radius ?? dimensions.halfWidth;
    const radiusEnd = parameters.radiusEnd ?? parameters.radius ?? dimensions.halfWidth;
    const sideRadius = radiusStart * (1 - sideT) + radiusEnd * sideT;
    const capScale = absoluteProjection <= shoulder
      ? 1
      : (1 - absoluteProjection) / Math.max(1e-6, 1 - shoulder);
    const axial = absoluteProjection <= shoulder
      ? (sideT - 0.5) * dimensions.halfLength * 2
      : Math.sign(point[0]) * dimensions.halfLength;
    return [
      axial,
      radial[0] * sideRadius * capScale,
      radial[1] * sideRadius * (parameters.thicknessRatio || 1) * capScale,
    ];
  }
  const t = clamp((point[0] + 1) / 2);
  const envelope = closedPrimitiveEnvelope(family, parameters, t);
  return [
    (t - 0.5) * dimensions.halfLength * 2,
    radial[0] * dimensions.halfWidth * envelope,
    radial[1] * dimensions.halfThickness * envelope,
  ];
}

function localTriangleQuality(nodes, face) {
  const points = face.map((vertex) => nodes[vertex]);
  const edgeLengths = [[0, 1], [1, 2], [2, 0]].map(([left, right]) => (
    distance(points[left], points[right])
  ));
  const semiperimeter = edgeLengths.reduce((sum, length) => sum + length, 0) / 2;
  const area = Math.sqrt(Math.max(
    0,
    semiperimeter
      * (semiperimeter - edgeLengths[0])
      * (semiperimeter - edgeLengths[1])
      * (semiperimeter - edgeLengths[2]),
  ));
  return 4 * Math.sqrt(3) * area
    / Math.max(1e-12, edgeLengths.reduce((sum, length) => sum + length ** 2, 0));
}

function localTriangleArea(nodes, face) {
  const [a, b, c] = face.map((vertex) => nodes[vertex]);
  return Math.hypot(...cross(sub(b, a), sub(c, a))) * 0.5;
}

function buildRelaxationTopology(reference, vertexCount) {
  const neighbors = Array.from({ length: vertexCount }, () => new Set());
  const incidents = Array.from({ length: vertexCount }, () => []);
  const faces = [];
  const edges = [];
  const edgeKeys = new Set();
  for (let offset = 0; offset + 2 < reference.indices.length; offset += 3) {
    const face = reference.indices.slice(offset, offset + 3);
    const faceIndex = faces.length;
    faces.push(face);
    face.forEach((vertex) => incidents[vertex].push(faceIndex));
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      neighbors[left].add(right);
      neighbors[right].add(left);
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      edges.push([left, right]);
    }
  }
  return { neighbors, incidents, faces, edges };
}

function meshRelaxationTargets(nodes, topology) {
  return {
    edge: Math.max(1e-8, median(topology.edges.map(([left, right]) => (
      distance(nodes[left], nodes[right])
    )))),
    area: Math.max(1e-8, median(topology.faces.map((face) => (
      localTriangleArea(nodes, face)
    )))),
  };
}

function meshRelaxationOrientationNormals(nodes, topology) {
  return topology.faces.map((face) => {
    const [a, b, c] = face.map((vertex) => nodes[vertex]);
    const normal = cross(sub(b, a), sub(c, a));
    const magnitude = Math.hypot(...normal);
    return magnitude > 1e-10 ? scale(normal, 1 / magnitude) : null;
  });
}

function meshRelaxationPreservesOrientation(
  nodes,
  vertex,
  topology,
  orientationNormals,
) {
  return topology.incidents[vertex].every((faceIndex) => {
    const [a, b, c] = topology.faces[faceIndex].map((faceVertex) => nodes[faceVertex]);
    const normal = cross(sub(b, a), sub(c, a));
    const magnitude = Math.hypot(...normal);
    if (magnitude <= 1e-10) return false;
    const referenceNormal = orientationNormals[faceIndex];
    return referenceNormal === null
      || dot(scale(normal, 1 / magnitude), referenceNormal) > 0.08;
  });
}

function localMeshRelaxationState(
  nodes,
  vertex,
  topology,
  targets,
  options = {},
) {
  const qualities = topology.incidents[vertex].map((face) => (
    localTriangleQuality(nodes, topology.faces[face])
  ));
  const edgeLengths = [...topology.neighbors[vertex]].map((neighbor) => (
    distance(nodes[vertex], nodes[neighbor])
  ));
  const areas = topology.incidents[vertex].map((face) => (
    localTriangleArea(nodes, topology.faces[face])
  ));
  const minimumQuality = Math.min(...qualities);
  const edgeRatio = Math.max(...edgeLengths)
    / Math.max(1e-8, Math.min(...edgeLengths));
  const edgeEnergy = edgeLengths.reduce((sum, length) => (
    sum + Math.log(Math.max(1e-8, length) / targets.edge) ** 2
  ), 0);
  const areaEnergy = areas.reduce((sum, area) => (
    sum + Math.log(Math.max(1e-8, area) / targets.area) ** 2
  ), 0);
  const qualityTarget = options.qualityTarget ?? 0.62;
  const qualityEnergy = qualities.reduce((sum, quality) => (
    sum + Math.max(0, qualityTarget - quality) ** 2
  ), 0);
  const anchor = options.anchorTargets?.[vertex];
  const anchorEnergy = anchor
    ? (distance(nodes[vertex], anchor) / targets.edge) ** 2
      * (options.anchorWeight ?? 0.16)
    : 0;
  return {
    minimumQuality,
    energy: edgeEnergy
      + areaEnergy * (options.areaWeight ?? 0.70)
      + qualityEnergy * (options.qualityWeight ?? 14)
      + anchorEnergy,
    edgeLengths,
    edgeRatio,
  };
}

function meshRelaxationCandidateImproves(before, after, best, options = {}) {
  const repairTarget = options.repairTarget ?? 0.48;
  const minimumQuality = options.minimumQuality ?? 0.45;
  if (before.minimumQuality < repairTarget) {
    if (after.minimumQuality <= before.minimumQuality + 1e-5) return false;
    return !best
      || after.minimumQuality > best.minimumQuality + 1e-5
      || (Math.abs(after.minimumQuality - best.minimumQuality) <= 1e-5
        && after.energy < best.energy);
  }
  if (after.minimumQuality < minimumQuality
    || after.energy >= before.energy - 1e-5) return false;
  return !best || after.energy < best.energy;
}

function ellipseRingPoints(x, radiusY, radiusZ, count, phaseFraction, winding = 1) {
  const samples = 512;
  const points = Array.from({ length: samples + 1 }, (_, index) => {
    const angle = TAU * index / samples;
    return [Math.cos(angle) * radiusY, Math.sin(angle) * radiusZ];
  });
  const cumulative = [0];
  for (let index = 1; index < points.length; index++) {
    cumulative.push(cumulative.at(-1) + Math.hypot(
      points[index][0] - points[index - 1][0],
      points[index][1] - points[index - 1][1],
    ));
  }
  const perimeter = cumulative.at(-1);
  return Array.from({ length: count }, (_, index) => {
    const fraction = ((winding * index / count + phaseFraction) % 1 + 1) % 1;
    const target = fraction * perimeter;
    let right = 1;
    while (right < cumulative.length && cumulative[right] < target) right += 1;
    const left = Math.max(0, right - 1);
    const span = Math.max(1e-9, cumulative[right] - cumulative[left]);
    const t = (target - cumulative[left]) / span;
    return [
      x,
      points[left][0] * (1 - t) + points[right][0] * t,
      points[left][1] * (1 - t) + points[right][1] * t,
    ];
  });
}

function angularRingPoints(x, radiusY, radiusZ, count, phaseFraction, winding = 1) {
  return Array.from({ length: count }, (_, index) => {
    const angle = TAU * (winding * index / count + phaseFraction);
    return [
      x,
      Math.cos(angle) * radiusY,
      Math.sin(angle) * radiusZ,
    ];
  });
}

function regularizeOpeningPhase(reference, nodes, opening, pointsAtPhase) {
  const openingVertices = new Set(opening.vertexIndices);
  const incidentFaces = [];
  for (let offset = 0; offset + 2 < reference.indices.length; offset += 3) {
    const face = reference.indices.slice(offset, offset + 3);
    if (face.some((vertex) => openingVertices.has(vertex))) incidentFaces.push(face);
  }
  let best = null;
  for (let sample = 0; sample < 32; sample++) {
    const phase = sample / 32;
    for (const candidatePoints of pointsAtPhase(phase)) {
      const previous = opening.vertexIndices.map((vertex) => nodes[vertex]);
      opening.vertexIndices.forEach((vertex, index) => { nodes[vertex] = candidatePoints[index]; });
      const qualities = incidentFaces.map((face) => localTriangleQuality(nodes, face));
      const score = Math.min(...qualities) + median(qualities) * 0.08;
      opening.vertexIndices.forEach((vertex, index) => { nodes[vertex] = previous[index]; });
      if (!best || score > best.score) best = { score, candidatePoints };
    }
  }
  if (!best) return;
  opening.vertexIndices.forEach((vertex, index) => { nodes[vertex] = best.candidatePoints[index]; });
}

function optimizeReferenceConnectivity(reference, nodes, options = {}) {
  const faces = [];
  for (let offset = 0; offset + 2 < reference.indices.length; offset += 3) {
    faces.push(reference.indices.slice(offset, offset + 3));
  }
  const boundaryVertices = new Set(
    reference.openings.flatMap((opening) => opening.vertexIndices),
  );
  const degrees = Array(nodes.length).fill(0);
  const initialEdges = new Set();
  for (const face of faces) {
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      if (initialEdges.has(key)) continue;
      initialEdges.add(key);
      degrees[left] += 1;
      degrees[right] += 1;
    }
  }

  let flipCount = 0;
  for (let pass = 0; pass < 32; pass++) {
    const incidence = new Map();
    for (let faceIndex = 0; faceIndex < faces.length; faceIndex++) {
      const face = faces[faceIndex];
      for (let edge = 0; edge < 3; edge++) {
        const left = face[edge];
        const right = face[(edge + 1) % 3];
        const key = left < right ? `${left}:${right}` : `${right}:${left}`;
        if (!incidence.has(key)) incidence.set(key, []);
        incidence.get(key).push({ faceIndex, edge, left, right });
      }
    }
    const edgeKeys = new Set(incidence.keys());
    const blockedFaces = new Set();
    let changed = false;
    for (const [key, records] of [...incidence].sort(([left], [right]) => left.localeCompare(right))) {
      if (records.length !== 2
        || blockedFaces.has(records[0].faceIndex)
        || blockedFaces.has(records[1].faceIndex)) continue;
      const first = records[0];
      const second = records.find((record) => (
        record.left === first.right && record.right === first.left
      ));
      if (!second) continue;
      const a = first.left;
      const b = first.right;
      const c = faces[first.faceIndex][(first.edge + 2) % 3];
      const d = faces[second.faceIndex][(second.edge + 2) % 3];
      if (new Set([a, b, c, d]).size !== 4) continue;
      const replacementKey = c < d ? `${c}:${d}` : `${d}:${c}`;
      if (edgeKeys.has(replacementKey)
        || (boundaryVertices.has(c) && boundaryVertices.has(d))) continue;

      const beforeFaces = [faces[first.faceIndex], faces[second.faceIndex]];
      const afterFaces = [[c, d, b], [d, c, a]];
      const beforeQuality = Math.min(...beforeFaces.map((face) => localTriangleQuality(nodes, face)));
      const afterQuality = Math.min(...afterFaces.map((face) => localTriangleQuality(nodes, face)));
      const firstNormal = cross(sub(nodes[b], nodes[a]), sub(nodes[c], nodes[a]));
      const secondNormal = cross(sub(nodes[a], nodes[b]), sub(nodes[d], nodes[b]));
      const averageNormal = normalize([
        firstNormal[0] + secondNormal[0],
        firstNormal[1] + secondNormal[1],
        firstNormal[2] + secondNormal[2],
      ]);
      const orientationValid = afterFaces.every(([left, right, opposite]) => (
        dot(
          normalize(cross(
            sub(nodes[right], nodes[left]),
            sub(nodes[opposite], nodes[left]),
          )),
          averageNormal,
        ) > 0.05
      ));
      if (!orientationValid) continue;

      const targetDegree = (vertex) => boundaryVertices.has(vertex) ? 4 : 6;
      const beforeValenceEnergy = [a, b, c, d]
        .reduce((sum, vertex) => sum + (degrees[vertex] - targetDegree(vertex)) ** 2, 0);
      const afterDegrees = new Map([
        [a, degrees[a] - 1],
        [b, degrees[b] - 1],
        [c, degrees[c] + 1],
        [d, degrees[d] + 1],
      ]);
      const afterValenceEnergy = [...afterDegrees]
        .reduce((sum, [vertex, degree]) => (
          sum + (degree - targetDegree(vertex)) ** 2
        ), 0);
      const beforeAbsoluteCharge = [a, b, c, d]
        .reduce((sum, vertex) => sum + Math.abs(targetDegree(vertex) - degrees[vertex]), 0);
      const afterAbsoluteCharge = [...afterDegrees]
        .reduce((sum, [vertex, degree]) => (
          sum + Math.abs(targetDegree(vertex) - degree)
        ), 0);
      const topologyImproved = afterAbsoluteCharge < beforeAbsoluteCharge
        || (afterAbsoluteCharge === beforeAbsoluteCharge
          && afterValenceEnergy < beforeValenceEnergy);
      const qualityImproved = afterAbsoluteCharge === beforeAbsoluteCharge
        && afterValenceEnergy === beforeValenceEnergy
        && afterQuality > beforeQuality + 0.01;
      const displayQualityImproved = options.geometryPriority === true
        && afterAbsoluteCharge <= beforeAbsoluteCharge
        && afterValenceEnergy <= beforeValenceEnergy + 2
        && afterQuality > beforeQuality + 0.04;
      if (afterQuality < 0.08
        || (!topologyImproved && !qualityImproved && !displayQualityImproved)) continue;

      faces[first.faceIndex] = afterFaces[0];
      faces[second.faceIndex] = afterFaces[1];
      edgeKeys.delete(key);
      edgeKeys.add(replacementKey);
      for (const [vertex, degree] of afterDegrees) degrees[vertex] = degree;
      blockedFaces.add(first.faceIndex);
      blockedFaces.add(second.faceIndex);
      flipCount += 1;
      changed = true;
    }
    if (!changed) break;
  }
  return {
    indices: faces.flat(),
    flipCount,
  };
}

function optimizeParametricSampling(
  reference,
  topologyFamily,
  shapeFit,
  domain,
  initialNodes,
  initialParameters = null,
  maximumIterations = 24,
) {
  const parameters = initialParameters
    ? initialParameters.map((point) => [...point])
    : reference.nodes.map((node) => normalize([node.x, node.y, node.z]));
  if (PLATONIC_FAMILIES.has(shapeFit.family)) {
    return {
      nodes: initialNodes,
      parameters,
    };
  }
  const nodes = initialNodes.map((point) => [...point]);
  const fixed = new Set(reference.openings.flatMap((opening) => opening.vertexIndices));
  parameters.forEach((point, index) => {
    if (Math.abs(point[0]) >= 0.999999) fixed.add(index);
  });
  const topology = buildRelaxationTopology(reference, nodes.length);
  const orientationNormals = meshRelaxationOrientationNormals(nodes, topology);
  const relaxationOptions = {
    repairTarget: 0.50,
    minimumQuality: 0.46,
    qualityTarget: 0.64,
    qualityWeight: 16,
  };
  for (let iteration = 0; iteration < maximumIterations; iteration++) {
    const targets = meshRelaxationTargets(nodes, topology);
    let improved = false;
    for (let index = 0; index < nodes.length; index++) {
      if (fixed.has(index) || topology.neighbors[index].size < 3) continue;
      const average = center(
        [...topology.neighbors[index]].map((neighbor) => parameters[neighbor]),
      );
      const before = localMeshRelaxationState(
        nodes,
        index,
        topology,
        targets,
        relaxationOptions,
      );
      let best = null;
      const considerParameter = (candidateParameter) => {
        const candidate = canonicalPrimitivePoint(
          candidateParameter,
          topologyFamily,
          shapeFit,
          domain,
        );
        const previous = nodes[index];
        nodes[index] = candidate;
        if (!meshRelaxationPreservesOrientation(
          nodes,
          index,
          topology,
          orientationNormals,
        )) {
          nodes[index] = previous;
          return;
        }
        const after = localMeshRelaxationState(
          nodes,
          index,
          topology,
          targets,
          relaxationOptions,
        );
        nodes[index] = previous;
        if (meshRelaxationCandidateImproves(
          before,
          after,
          best?.state,
          relaxationOptions,
        )) {
          best = { candidate, candidateParameter, state: after };
        }
      };
      for (const blend of [0.05, 0.11, 0.23, 0.42, 0.64]) {
        considerParameter(normalize([
          parameters[index][0] * (1 - blend) + average[0] * blend,
          parameters[index][1] * (1 - blend) + average[1] * blend,
          parameters[index][2] * (1 - blend) + average[2] * blend,
        ]));
      }
      const neighborMeasurements = [...topology.neighbors[index]].map((neighbor) => ({
        neighbor,
        length: distance(nodes[index], nodes[neighbor]),
      })).sort((left, right) => left.length - right.length);
      const localEdgeScale = median(neighborMeasurements.map((entry) => entry.length));
      if (neighborMeasurements[0]?.length < localEdgeScale * 0.78) {
        const away = normalize(sub(
          parameters[index],
          parameters[neighborMeasurements[0].neighbor],
        ));
        for (const fraction of [0.04, 0.08, 0.14]) {
          considerParameter(normalize([
            parameters[index][0] + away[0] * fraction,
            parameters[index][1] + away[1] * fraction,
            parameters[index][2] + away[2] * fraction,
          ]));
        }
      }
      if (before.minimumQuality < 0.52
        || before.edgeRatio > 2
        || before.energy > 0.60) {
        const tangent = perpendicularDirection([1, 0, 0], parameters[index]);
        const bitangent = normalize(cross(parameters[index], tangent));
        for (const angularStep of [0.035, 0.075, 0.14]) {
          for (let directionIndex = 0; directionIndex < 4; directionIndex++) {
            const angle = TAU * directionIndex / 4;
            const direction = [
              tangent[0] * Math.cos(angle) + bitangent[0] * Math.sin(angle),
              tangent[1] * Math.cos(angle) + bitangent[1] * Math.sin(angle),
              tangent[2] * Math.cos(angle) + bitangent[2] * Math.sin(angle),
            ];
            considerParameter(normalize([
              parameters[index][0] * Math.cos(angularStep) + direction[0] * Math.sin(angularStep),
              parameters[index][1] * Math.cos(angularStep) + direction[1] * Math.sin(angularStep),
              parameters[index][2] * Math.cos(angularStep) + direction[2] * Math.sin(angularStep),
            ]));
          }
        }
      }
      if (!best) continue;
      nodes[index] = best.candidate;
      parameters[index] = best.candidateParameter;
      improved = true;
    }
    if (!improved) break;
  }
  return {
    nodes,
    parameters,
  };
}

function optimizeTubeSampling(reference, shapeFit, initialNodes, maximumIterations = 24) {
  const nodes = initialNodes.map((point) => [...point]);
  const fixed = new Set(reference.openings.flatMap((opening) => opening.vertexIndices));
  const topology = buildRelaxationTopology(reference, nodes.length);
  const orientationNormals = meshRelaxationOrientationNormals(nodes, topology);
  const relaxationOptions = {
    repairTarget: 0.48,
    minimumQuality: 0.43,
    qualityTarget: 0.62,
    qualityWeight: 16,
  };
  const dimensions = primitiveDimensions(shapeFit);
  const radiusStart = shapeFit.parameters?.radiusStart
    ?? shapeFit.parameters?.radius
    ?? dimensions.halfWidth;
  const radiusEnd = shapeFit.parameters?.radiusEnd
    ?? shapeFit.parameters?.radius
    ?? dimensions.halfWidth;
  const thicknessRatio = shapeFit.parameters?.thicknessRatio || 1;
  const project = (point) => {
    const x = clamp(
      point[0],
      -dimensions.halfLength,
      dimensions.halfLength,
    );
    const t = (x + dimensions.halfLength)
      / Math.max(1e-8, dimensions.halfLength * 2);
    const radius = radiusStart * (1 - t) + radiusEnd * t;
    const angle = Math.atan2(point[2] / thicknessRatio, point[1]);
    return [
      x,
      Math.cos(angle) * radius,
      Math.sin(angle) * radius * thicknessRatio,
    ];
  };
  for (let iteration = 0; iteration < maximumIterations; iteration++) {
    const targets = meshRelaxationTargets(nodes, topology);
    let improved = false;
    for (let vertex = 0; vertex < nodes.length; vertex++) {
      if (fixed.has(vertex) || topology.neighbors[vertex].size < 3) continue;
      const before = localMeshRelaxationState(
        nodes,
        vertex,
        topology,
        targets,
        relaxationOptions,
      );
      const average = center(
        [...topology.neighbors[vertex]].map((neighbor) => nodes[neighbor]),
      );
      let best = null;
      const considerCandidate = (candidate) => {
        const current = nodes[vertex];
        nodes[vertex] = candidate;
        if (!meshRelaxationPreservesOrientation(
          nodes,
          vertex,
          topology,
          orientationNormals,
        )) {
          nodes[vertex] = current;
          return;
        }
        const after = localMeshRelaxationState(
          nodes,
          vertex,
          topology,
          targets,
          relaxationOptions,
        );
        nodes[vertex] = current;
        if (meshRelaxationCandidateImproves(
          before,
          after,
          best?.state,
          relaxationOptions,
        )) {
          best = { candidate, state: after };
        }
      };
      for (const blend of [0.05, 0.11, 0.23, 0.42, 0.64]) {
        const current = nodes[vertex];
        const candidate = project([
          current[0] * (1 - blend) + average[0] * blend,
          current[1] * (1 - blend) + average[1] * blend,
          current[2] * (1 - blend) + average[2] * blend,
        ]);
        considerCandidate(candidate);
      }
      const neighborDistances = [...topology.neighbors[vertex]].map((neighbor) => ({
        neighbor,
        length: distance(nodes[vertex], nodes[neighbor]),
      })).sort((left, right) => left.length - right.length);
      const localScale = median(neighborDistances.map((entry) => entry.length));
      if (neighborDistances[0]?.length < localScale * 0.76) {
        const away = normalize(sub(nodes[vertex], nodes[neighborDistances[0].neighbor]));
        for (const fraction of [0.04, 0.08, 0.14]) {
          considerCandidate(project(nodes[vertex].map((value, axis) => (
            value + away[axis] * localScale * fraction
          ))));
        }
      }
      if (before.minimumQuality < 0.54
        || before.edgeRatio > 1.9
        || before.energy > 0.60) {
        const current = nodes[vertex];
        const radius = Math.max(
          1e-8,
          Math.hypot(current[1], current[2] / thicknessRatio),
        );
        const angle = Math.atan2(current[2] / thicknessRatio, current[1]);
        for (const fraction of [0.07, 0.14]) {
          const axialStep = targets.edge * fraction;
          considerCandidate(project([current[0] - axialStep, current[1], current[2]]));
          considerCandidate(project([current[0] + axialStep, current[1], current[2]]));
          const angleStep = targets.edge * fraction / radius;
          for (const sign of [-1, 1]) {
            considerCandidate(project([
              current[0],
              Math.cos(angle + angleStep * sign) * radius,
              Math.sin(angle + angleStep * sign) * radius * thicknessRatio,
            ]));
          }
        }
      }
      if (!best) continue;
      nodes[vertex] = best.candidate;
      improved = true;
    }
    if (!improved) break;
  }
  return nodes;
}

function parameterReference(reference, topologyFamily) {
  if (topologyFamily !== 'tube-segment' || reference.openings.length !== 2) return reference;
  const inlet = reference.openings.find((opening) => opening.role === 'inlet')
    || reference.openings[0];
  const outlet = reference.openings.find((opening) => opening.role === 'outlet')
    || reference.openings.find((opening) => opening !== inlet);
  const primary = normalize(sub(
    openingTemplateDirection(reference, outlet),
    openingTemplateDirection(reference, inlet),
  ));
  const seedNode = reference.nodes[inlet.vertexIndices[0]];
  const secondary = perpendicularDirection(
    [seedNode.x, seedNode.y, seedNode.z],
    primary,
  );
  const tertiary = normalize(cross(primary, secondary));
  return {
    ...reference,
    nodes: reference.nodes.map((node) => {
      const point = [node.x, node.y, node.z];
      return {
        ...node,
        x: dot(point, primary),
        y: dot(point, secondary),
        z: dot(point, tertiary),
      };
    }),
  };
}

function fitParametricReference(reference, topologyFamily, shapeFit) {
  const frame = referenceFrame(shapeFit);
  if (topologyFamily === 'tube-segment') {
    const dimensions = primitiveDimensions(shapeFit);
    const thicknessRatio = shapeFit.parameters?.thicknessRatio || 1;
    const equivalentToMajorRadius = (opening, fallback) => (
      opening?.sourceRadius !== null
        && opening?.sourceRadius !== undefined
        && Number.isFinite(Number(opening.sourceRadius))
        ? Number(opening.sourceRadius) / Math.sqrt(thicknessRatio)
        : fallback
    );
    const inlet = reference.openings.find((opening) => opening.role === 'inlet')
      || reference.openings[0];
    const outlet = reference.openings.find((opening) => opening.role === 'outlet')
      || reference.openings.at(-1);
    shapeFit = {
      ...shapeFit,
      parameters: {
        ...shapeFit.parameters,
        width: dimensions.halfWidth,
        thickness: dimensions.halfThickness,
        radiusStart: equivalentToMajorRadius(
          inlet,
          shapeFit.parameters?.radiusStart
            ?? shapeFit.parameters?.radius
            ?? dimensions.halfWidth,
        ),
        radiusEnd: equivalentToMajorRadius(
          outlet,
          shapeFit.parameters?.radiusEnd
            ?? shapeFit.parameters?.radius
            ?? dimensions.halfWidth,
        ),
      },
    };
  }
  const parameterized = parameterReference(reference, topologyFamily);
  const domain = primitiveDomain(parameterized, topologyFamily, shapeFit);
  const integratedJunction = reference.openings.length > 1
    && topologyFamily !== 'tube-segment';
  let junctionArmScale = null;
  let localNodes;
  if (integratedJunction) {
    let best = null;
    const hasMeasuredCuts = parameterized.openings.every((opening) => (
      finitePoint(opening.sourceCenter)
        && opening.sourceRadius !== null
        && opening.sourceRadius !== undefined
        && Number.isFinite(Number(opening.sourceRadius))
    ));
    const armScales = hasMeasuredCuts ? [1] : [1, 0.90, 0.80, 0.70];
    for (const armScale of armScales) {
      const nodes = junctionReferenceEmbedding(
        parameterized,
        parameterized.openings,
        shapeFit,
        armScale,
        2,
      );
      const quality = referenceMeshQuality({ ...parameterized, nodes })
        .minimumTriangleQuality;
      if (!best || quality > best.quality) best = { nodes, quality, armScale };
      if (quality >= 0.24) {
        best = { nodes, quality, armScale };
        break;
      }
    }
    localNodes = relaxReferenceEmbedding(parameterized, best.nodes, 4)
      .map((node) => [node.x, node.y, node.z]);
    junctionArmScale = best.armScale;
  } else {
    localNodes = parameterized.nodes.map((node) => (
      canonicalPrimitivePoint([node.x, node.y, node.z], topologyFamily, shapeFit, domain)
    ));
  }
  const dimensions = primitiveDimensions(shapeFit);
  if (topologyFamily === 'tube-segment') {
    const phaseShifts = [];
    for (const opening of reference.openings) {
      const x = opening.role === 'inlet' ? -dimensions.halfLength : dimensions.halfLength;
      const radius = opening.role === 'inlet'
        ? shapeFit.parameters?.radiusStart ?? shapeFit.parameters?.radius ?? dimensions.halfWidth
        : shapeFit.parameters?.radiusEnd ?? shapeFit.parameters?.radius ?? dimensions.halfWidth;
      const thickness = radius * (shapeFit.parameters?.thicknessRatio || 1);
      const thicknessRatio = thickness / Math.max(1e-8, radius);
      const phaseVertex = opening.vertexIndices[0];
      const phaseBefore = Math.atan2(
        localNodes[phaseVertex][2] / thicknessRatio,
        localNodes[phaseVertex][1],
      );
      const winding = Math.sign(opening.vertexIndices.reduce((sum, vertex, index) => {
        const next = opening.vertexIndices[(index + 1) % opening.vertexIndices.length];
        return sum + localNodes[vertex][1] * localNodes[next][2]
          - localNodes[vertex][2] * localNodes[next][1];
      }, 0)) || 1;
      regularizeOpeningPhase(
        reference,
        localNodes,
        opening,
        (phase) => [
          angularRingPoints(x, radius, thickness, opening.vertexIndices.length, phase, winding),
          ellipseRingPoints(x, radius, thickness, opening.vertexIndices.length, phase, winding),
        ],
      );
      const phaseAfter = Math.atan2(
        localNodes[phaseVertex][2] / thicknessRatio,
        localNodes[phaseVertex][1],
      );
      phaseShifts.push({
        opening,
        shift: Math.atan2(
          Math.sin(phaseAfter - phaseBefore),
          Math.cos(phaseAfter - phaseBefore),
        ),
      });
    }
    const inletShift = phaseShifts.find(({ opening }) => opening.role === 'inlet')?.shift
      ?? phaseShifts[0]?.shift
      ?? 0;
    const outletShift = phaseShifts.find(({ opening }) => opening.role === 'outlet')?.shift
      ?? phaseShifts.at(-1)?.shift
      ?? inletShift;
    const shiftSpan = Math.atan2(
      Math.sin(outletShift - inletShift),
      Math.cos(outletShift - inletShift),
    );
    const boundaryVertices = new Set(
      reference.openings.flatMap((opening) => opening.vertexIndices),
    );
    const thicknessRatio = shapeFit.parameters?.thicknessRatio || 1;
    localNodes.forEach((point, vertex) => {
      if (boundaryVertices.has(vertex)) return;
      const t = clamp(
        (point[0] + dimensions.halfLength)
          / Math.max(1e-8, dimensions.halfLength * 2),
      );
      const shift = inletShift + shiftSpan * t;
      const radius = Math.hypot(point[1], point[2] / thicknessRatio);
      const angle = Math.atan2(point[2] / thicknessRatio, point[1]) + shift;
      point[1] = Math.cos(angle) * radius;
      point[2] = Math.sin(angle) * radius * thicknessRatio;
    });
    for (const opening of reference.openings) {
      const collar = opening.collarInnerVertexIndices;
      if (!collar?.length) continue;
      const side = opening.role === 'inlet' ? -1 : 1;
      const openingRadius = opening.role === 'inlet'
        ? shapeFit.parameters?.radiusStart
          ?? shapeFit.parameters?.radius
          ?? dimensions.halfWidth
        : shapeFit.parameters?.radiusEnd
          ?? shapeFit.parameters?.radius
          ?? dimensions.halfWidth;
      const depth = Math.min(
        dimensions.halfLength * 0.45,
        Math.max(dimensions.halfLength * 0.10, openingRadius * 0.90),
      );
      const x = side * (dimensions.halfLength - depth);
      const t = (x + dimensions.halfLength)
        / Math.max(1e-8, dimensions.halfLength * 2);
      const radiusStart = shapeFit.parameters?.radiusStart
        ?? shapeFit.parameters?.radius
        ?? dimensions.halfWidth;
      const radiusEnd = shapeFit.parameters?.radiusEnd
        ?? shapeFit.parameters?.radius
        ?? dimensions.halfWidth;
      const radius = radiusStart * (1 - t) + radiusEnd * t;
      const thickness = radius * thicknessRatio;
      const winding = Math.sign(collar.reduce((sum, vertex, index) => {
        const next = collar[(index + 1) % collar.length];
        return sum + localNodes[vertex][1] * localNodes[next][2]
          - localNodes[vertex][2] * localNodes[next][1];
      }, 0)) || 1;
      regularizeOpeningPhase(
        reference,
        localNodes,
        { ...opening, vertexIndices: collar },
        (phase) => [
          angularRingPoints(x, radius, thickness, collar.length, phase, winding),
          ellipseRingPoints(x, radius, thickness, collar.length, phase, winding),
        ],
      );
    }
  } else if (reference.openings.length === 1
    && (topologyFamily === 'terminal-cap' || topologyFamily === 'root-junction')) {
    const openingSign = shapeFit.parameters?.openingSign
      ?? (reference.openings[0].role === 'inlet' ? -1 : 1);
    const openingEnvelope = oneEndedPrimitiveEnvelope(
      shapeFit.family,
      shapeFit.parameters || {},
      0,
    );
    const opening = reference.openings[0];
    const winding = Math.sign(opening.vertexIndices.reduce((sum, vertex, index) => {
      const next = opening.vertexIndices[(index + 1) % opening.vertexIndices.length];
      return sum + localNodes[vertex][1] * localNodes[next][2]
        - localNodes[vertex][2] * localNodes[next][1];
    }, 0)) || 1;
    regularizeOpeningPhase(
      reference,
      localNodes,
      opening,
      (phase) => [
        angularRingPoints(
          openingSign * dimensions.halfLength,
          dimensions.halfWidth * openingEnvelope,
          dimensions.halfThickness * openingEnvelope,
          opening.vertexIndices.length,
          phase,
          winding,
        ),
        ellipseRingPoints(
          openingSign * dimensions.halfLength,
          dimensions.halfWidth * openingEnvelope,
          dimensions.halfThickness * openingEnvelope,
          opening.vertexIndices.length,
          phase,
          winding,
        ),
      ],
    );
  }
  let parametricParameters = null;
  if (topologyFamily === 'tube-segment') {
    localNodes = optimizeTubeSampling(reference, shapeFit, localNodes);
  } else if (!integratedJunction) {
    const optimized = optimizeParametricSampling(
      parameterized,
      topologyFamily,
      shapeFit,
      domain,
      localNodes,
    );
    localNodes = optimized.nodes;
    parametricParameters = optimized.parameters;
  }
  const connectivity = PLATONIC_FAMILIES.has(shapeFit.family)
    ? {
        indices: [...reference.indices],
        flipCount: 0,
        scheme: 'facet-preserving',
      }
    : {
        ...optimizeReferenceConnectivity(reference, localNodes, { geometryPriority: true }),
        scheme: 'intrinsic-valence-edge-flips',
      };
  if (parametricParameters) {
    const optimized = optimizeParametricSampling(
      {
        ...parameterized,
        indices: connectivity.indices,
      },
      topologyFamily,
      shapeFit,
      domain,
      localNodes,
      parametricParameters,
      12,
    );
    localNodes = optimized.nodes;
  } else if (topologyFamily === 'tube-segment') {
    localNodes = optimizeTubeSampling(
      {
        ...reference,
        indices: connectivity.indices,
      },
      shapeFit,
      localNodes,
      12,
    );
  } else if (integratedJunction) {
    localNodes = relaxReferenceEmbedding(
      {
        ...parameterized,
        indices: connectivity.indices,
      },
      localNodes.map((point, id) => ({
        id,
        x: point[0],
        y: point[1],
        z: point[2],
      })),
      3,
    ).map((node) => [node.x, node.y, node.z]);
  }
  const nodes = localNodes.map((point, id) => {
    const mapped = mapVector(point, frame.axes);
    return {
      id,
      x: mapped[0] + frame.center[0],
      y: mapped[1] + frame.center[1],
      z: mapped[2] + frame.center[2],
    };
  });
  const openings = reference.openings.map((opening) => ({
    ...opening,
    direction: normalize(mapVector(opening.direction, frame.axes)),
  }));
  const canonicalForm = topologyFamily === 'tube-segment'
    ? 'open-tube'
    : openings.length === 0
      ? 'closed-shell'
      : openings.length === 1
        ? 'tapered-cap'
        : 'integrated-junction';
  return {
    ...reference,
    nodes,
    indices: connectivity.indices,
    evaluationIndices: [...reference.indices],
    openings,
    canonicalForm,
    junctionArmScale,
    embeddingProfile: integratedJunction
      ? 'integrated-tubular-junction'
      : openings.length === 1
        ? shapeFit.family === 'petal'
          ? 'one-ended-petal'
          : 'one-ended-tapered-cap'
        : topologyFamily === 'tube-segment'
          ? 'boundary-fixed-tube'
          : 'closed-parametric-shell',
    embeddingSource: shapeFit.frame ? 'fitted-parametric-primitive' : 'canonical-parametric-primitive',
    anchorMethod: shapeFit.frame ? 'role-constrained-fit+cut-loop-directions' : 'canonical-axes',
    connectivityOptimization: {
      scheme: connectivity.scheme,
      canonicalFlips: reference.connectivityOptimization?.flips || 0,
      fittedFlips: connectivity.flipCount,
      flips: (reference.connectivityOptimization?.flips || 0) + connectivity.flipCount,
    },
  };
}

function canonicalizeReferenceConnectivity(reference, shapeFamily) {
  if (PLATONIC_FAMILIES.has(shapeFamily)) {
    return {
      ...reference,
      connectivityOptimization: {
        scheme: 'facet-preserving',
        flips: 0,
      },
    };
  }
  const nodes = reference.nodes.map((node) => [node.x, node.y, node.z]);
  const connectivity = optimizeReferenceConnectivity(reference, nodes);
  return {
    ...reference,
    indices: connectivity.indices,
    connectivityOptimization: {
      scheme: 'canonical-valence-edge-flips',
      flips: connectivity.flipCount,
    },
  };
}

function triangleFirstReference(targetFaces, openings, topologyFamily, shapeFit) {
  const shapeFamily = shapeFit.family;
  const mapMetric = (point) => point;
  if (!openings.length) {
    return canonicalizeReferenceConnectivity({
      ...triangleFirstPrimitiveMesh(targetFaces, shapeFamily, mapMetric),
      openings: [],
      connectivitySource: 'geodesic-triangle-shell',
    }, shapeFamily);
  }
  const removedDiskFaces = openings.reduce((sum, opening) => (
    sum + Math.max(
      1,
      Math.round(opening.sourceVertexCount || 3) - 2,
      Math.round((opening.sourceVertexCount || 3) ** 2 / 6),
    )
  ), 0);
  const boundaryVertexCount = openings.reduce((sum, opening) => (
    sum + Math.max(3, Math.round(opening.sourceVertexCount || 3))
  ), 0);
  const referenceTargetFaces = topologyFamily === 'tube-segment'
    ? Math.max(targetFaces, boundaryVertexCount * 4)
    : targetFaces;
  const boundaryPackingFactor = openings.length >= 5
    && referenceTargetFaces / Math.max(1, boundaryVertexCount) < 2.25 ? 5 : 3;
  const estimatedBaseFaces = Math.max(
    openings.length * 12 + removedDiskFaces,
    referenceTargetFaces + removedDiskFaces,
    boundaryVertexCount * boundaryPackingFactor,
  );
  const maximumGrowth = Math.max(160, openings.length * 32);
  const growthStep = openings.length >= 5 ? Math.max(8, openings.length * 2) : 2;
  let best = null;
  for (let growth = 0; growth <= maximumGrowth; growth += growthStep) {
    const punctured = punctureSphere(
      triangleFirstPrimitiveMesh(
        estimatedBaseFaces + growth,
        shapeFamily,
        mapMetric,
        topologyFamily === 'tube-segment',
      ),
      openings,
    );
    if (!punctured) continue;
    const faceCount = punctured.indices.length / 3;
    const error = Math.abs(faceCount - referenceTargetFaces);
    if (!best || error < best.error) best = { reference: punctured, error };
    if (faceCount >= referenceTargetFaces) break;
  }
  if (!best) throw new Error(`Unable to generate ${openings.length}-opening topology reference`);
  return canonicalizeReferenceConnectivity({
    ...best.reference,
    connectivitySource: 'punctured-geodesic-triangle-shell',
  }, shapeFamily);
}

function referenceMeshQuality(reference) {
  const nodes = reference.nodes.map((node) => [node.x, node.y, node.z]);
  const faces = [];
  const edges = new Set();
  const degrees = Array(nodes.length).fill(0);
  const edgeLengths = [];
  for (let offset = 0; offset + 2 < reference.indices.length; offset += 3) {
    const face = reference.indices.slice(offset, offset + 3);
    faces.push(face);
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      if (edges.has(key)) continue;
      edges.add(key);
      degrees[left] += 1;
      degrees[right] += 1;
      edgeLengths.push(distance(nodes[left], nodes[right]));
    }
  }
  const boundaryVertices = new Set(
    reference.openings.flatMap((opening) => opening.vertexIndices),
  );
  const charges = degrees.map((degree, vertex) => (
    (boundaryVertices.has(vertex) ? 4 : 6) - degree
  ));
  const interiorCharges = charges.filter((_, vertex) => !boundaryVertices.has(vertex));
  const requiredCharge = 6 * (nodes.length - edges.size + faces.length);
  const absoluteCharge = charges.reduce((sum, charge) => sum + Math.abs(charge), 0);
  const qualities = faces.map((face) => localTriangleQuality(nodes, face));
  const triangleAreas = faces.map((face) => localTriangleArea(nodes, face));
  const minimumEdge = Math.min(...edgeLengths);
  const maximumEdge = Math.max(...edgeLengths);
  const coefficientOfVariation = (values) => {
    const average = values.reduce((sum, value) => sum + value, 0)
      / Math.max(1, values.length);
    const variance = values.reduce((sum, value) => (
      sum + (value - average) ** 2
    ), 0) / Math.max(1, values.length);
    return Math.sqrt(variance) / Math.max(1e-12, average);
  };
  return {
    minimumTriangleQuality: +(Math.min(...qualities) || 0).toFixed(6),
    medianTriangleQuality: +(median(qualities) || 0).toFixed(6),
    edgeLengthRatio: +(maximumEdge / Math.max(1e-12, minimumEdge)).toFixed(6),
    edgeLengthCv: +coefficientOfVariation(edgeLengths).toFixed(6),
    triangleAreaCv: +coefficientOfVariation(triangleAreas).toFixed(6),
    positiveInteriorDefects: interiorCharges.filter((charge) => charge > 0).length,
    negativeInteriorDefects: interiorCharges.filter((charge) => charge < 0).length,
    absoluteInteriorCharge: interiorCharges.reduce((sum, charge) => sum + Math.abs(charge), 0),
    requiredCharge,
    absoluteCharge,
    excessAbsoluteCharge: Math.max(0, absoluteCharge - Math.abs(requiredCharge)),
  };
}

function referenceWithFeasibleOpeningDirections(
  targetFaces,
  sourceOpenings,
  canonicalOpenings,
  family,
  shapeFit,
) {
  let lastError = null;
  let best = null;
  const blends = sourceOpenings.length >= 5 ? [1] : [0, 0.50, 1];
  for (const canonicalBlend of blends) {
    const openings = sourceOpenings.map((opening, index) => ({
      ...opening,
      direction: normalize([
        opening.direction[0] * (1 - canonicalBlend)
          + (canonicalOpenings[index]?.direction?.[0] ?? opening.direction[0]) * canonicalBlend,
        opening.direction[1] * (1 - canonicalBlend)
          + (canonicalOpenings[index]?.direction?.[1] ?? opening.direction[1]) * canonicalBlend,
        opening.direction[2] * (1 - canonicalBlend)
          + (canonicalOpenings[index]?.direction?.[2] ?? opening.direction[2]) * canonicalBlend,
      ]),
    }));
    try {
      const reference = triangleFirstReference(targetFaces, openings, family, shapeFit);
      const faceCount = reference.indices.length / 3;
      const densityError = Math.abs(faceCount - targetFaces);
      const candidate = {
        reference,
        canonicalBlend,
      };
      if (!best || densityError < best.densityError) best = { ...candidate, densityError };
      if (faceCount >= targetFaces * 0.65 && faceCount <= targetFaces * 1.45) {
        return candidate;
      }
    } catch (error) {
      lastError = error;
    }
  }
  if (best) return { reference: best.reference, canonicalBlend: best.canonicalBlend };
  throw lastError || new Error(`Unable to generate ${sourceOpenings.length}-opening topology reference`);
}

/**
 * Builds an independently connected fitted primitive for a detected region.
 * Sampling follows source density and mapped cut loops define its openings
 * without copying source connectivity or irregular boundary geometry.
 */
export function generateTopologyPartReference(mesh, part, family, params = {}, fittedShape = null) {
  const sourceFaceCount = Math.max(1, part.faceIndices?.length || 0);
  const sourceVertexCount = Math.max(1, part.vertexIndices?.length || 0);
  const shapeFit = fittedShape || defaultReferenceShapeFit(family, params);
  const sourceOpenings = referenceAttachments(part, params, shapeFit, family);
  const canonicalOpenings = referenceAttachments(
    { ...part, orientation: null },
    { ...params, orientation: null },
    null,
    family,
  );
  const topologyGeneration = referenceWithFeasibleOpeningDirections(
    sourceFaceCount,
    sourceOpenings,
    canonicalOpenings,
    family,
    shapeFit,
  );
  const topologyReference = topologyGeneration.reference;
  const reference = fitParametricReference(topologyReference, family, shapeFit);
  const displayTopologyIsCanonical = topologyGeneration.canonicalBlend === 1
    || (!PLATONIC_FAMILIES.has(shapeFit.family)
    && sourceOpenings.every((opening, index) => (
      dot(opening.direction, canonicalOpenings[index]?.direction || opening.direction) > 0.999999
    )));
  const evaluationTopology = displayTopologyIsCanonical
    ? topologyReference
    : triangleFirstReference(
        sourceFaceCount,
        canonicalOpenings,
        family,
        { family: 'ellipsoid', parameters: { radii: [1, 1, 1] } },
      );
  const topologyQuality = referenceMeshQuality(reference);
  const evaluationTopologyQuality = referenceMeshQuality(evaluationTopology || topologyReference);
  return {
    ...reference,
    evaluationTopology,
    family,
    shapeFamily: shapeFit.family,
    shapeParameters: { ...shapeFit.parameters },
    shapeFit: {
      accepted: shapeFit.accepted ?? false,
      fitScore: shapeFit.fitScore ?? 0,
      margin: shapeFit.margin ?? 0,
      residual: shapeFit.residual ?? 1,
      residuals: shapeFit.residuals || {},
      candidates: shapeFit.candidates || [],
      evidence: shapeFit.evidence || 'canonical-default',
    },
    params: { ...params },
    samplingTopology: 'triangle-first',
    refinementScheme: 'isotropic-triangle-remesh+intrinsic-edge-flips',
    boundaryScheme: sourceOpenings.length
      ? 'exact-connected-triangle-disk-openings'
      : 'none',
    openingDirectionCanonicalBlend: topologyGeneration.canonicalBlend,
    topologyQuality,
    evaluationTopologyQuality,
    sourceFaceCount,
    sourceVertexCount,
    densityRatio: reference.indices.length / (sourceFaceCount * 3),
    openings: reference.openings.map((opening) => ({
      ...opening,
      direction: opening.direction.map((value) => +value.toFixed(6)),
      templateDirection: undefined,
      collarInnerVertexIndices: undefined,
      sourceCenter: undefined,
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
