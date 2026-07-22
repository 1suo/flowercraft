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
