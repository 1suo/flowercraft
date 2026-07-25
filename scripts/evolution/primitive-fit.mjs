import {
  buildSurfaceMesh,
  canonicalFaceOrder,
  clamp01,
  mean,
  quantile,
  round,
  segmentSurfaceParts,
  topologySignature,
  validateSurfaceGeometry,
  validateSurfaceTopology,
} from './mesh-analysis.mjs';
import {
  PLATONIC_FAMILIES,
  PRIMITIVE_FAMILIES,
  generatePrimitive,
  generateTopologyPartReference,
  samplePrimitiveSurface,
} from './primitive-library.mjs';

const EPSILON = 1e-9;
const PARAMETER_COUNTS = {
  ellipsoid: 3,
  cone: 3,
  cylinder: 2,
  capsule: 2,
  petal: 4,
  tetrahedron: 1,
  cube: 1,
  octahedron: 1,
  dodecahedron: 1,
  icosahedron: 1,
};

function vector(x = 0, y = 0, z = 0) {
  return [x, y, z];
}

function add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale(a, amount) {
  return [a[0] * amount, a[1] * amount, a[2] * amount];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function magnitude(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

function normalize(a) {
  return scale(a, 1 / Math.max(EPSILON, magnitude(a)));
}

function centroid(points) {
  return points.length
    ? scale(points.reduce((sum, point) => add(sum, point), vector()), 1 / points.length)
    : vector();
}

function weightedQuantile(entries, ratio) {
  const usable = entries
    .filter((entry) => Number.isFinite(entry.value) && Number(entry.weight) > 0)
    .sort((left, right) => left.value - right.value);
  if (!usable.length) return 0;
  const total = usable.reduce((sum, entry) => sum + Number(entry.weight), 0);
  const target = clamp01(ratio) * total;
  let accumulated = 0;
  for (const entry of usable) {
    accumulated += Number(entry.weight);
    if (accumulated >= target) return entry.value;
  }
  return usable.at(-1).value;
}

function smoothstep01(value) {
  const clamped = clamp01(value);
  return clamped * clamped * (3 - 2 * clamped);
}

export function persistentBranchingMetrics(decomposition, options = {}) {
  const qualifiedTips = Math.max(
    0,
    Math.round(
      decomposition?.persistentTipCandidates
        ?? decomposition?.terminalCandidates
        ?? decomposition?.tree?.leaves
        ?? 0,
    ),
  );
  const excessBranches = Math.max(0, qualifiedTips - 1);
  const halfScore = Math.max(0.25, Number(options.branchingHalfScore) || 2);
  return {
    qualifiedTips,
    excessBranches,
    halfScore,
    score: halfScore / (halfScore + excessBranches),
  };
}

export function cutRingDiameterMetrics(parts, options = {}) {
  const requestedMinimum = Number(options.minimumCutRingDiameter);
  const requestedTarget = Number(options.targetCutRingDiameter);
  const minimumDiameter = Math.max(
    0,
    Number.isFinite(requestedMinimum) ? requestedMinimum : 0.06,
  );
  const targetDiameter = Math.max(
    minimumDiameter + 0.01,
    Number.isFinite(requestedTarget) ? requestedTarget : 0.18,
  );
  const totalArea = (parts || []).reduce(
    (sum, part) => sum + Math.max(0, Number(part?.area) || 0),
    0,
  );
  const surfaceDiameter = Math.sqrt(totalArea / Math.PI);
  const uniqueRings = new Map();
  for (const part of parts || []) {
    for (const attachment of part?.attachments || []) {
      const loop = attachment?.loop;
      const edgeCount = Math.max(0, Math.round(loop?.edgeCount || loop?.vertexCount || 0));
      const equivalentRadius = Math.max(0, Number(loop?.equivalentRadius) || 0);
      const circularity = clamp01(Number(loop?.circularity) || 0);
      if (edgeCount < 3 || equivalentRadius <= EPSILON) continue;
      const areaEquivalentDiameter = 2 * equivalentRadius * Math.sqrt(circularity);
      const diameter = surfaceDiameter > EPSILON ? areaEquivalentDiameter / surfaceDiameter : 0;
      const key = String(attachment.edgeId || attachment.loopKey || loop.loopKey || '');
      if (!key || uniqueRings.has(key)) continue;
      uniqueRings.set(key, {
        edgeId: attachment.edgeId || null,
        loopKey: attachment.loopKey || loop.loopKey || null,
        edgeCount,
        diameter,
        score: smoothstep01(
          (diameter - minimumDiameter) / Math.max(EPSILON, targetDiameter - minimumDiameter),
        ),
      });
    }
  }
  const rings = [...uniqueRings.values()];
  if (!rings.length) {
    return {
      count: 0,
      minimumDiameter,
      targetDiameter,
      surfaceDiameter,
      minimum: 0,
      lowerQuartile: 0,
      mean: 0,
      score: 1,
      rings,
    };
  }
  const diameters = rings.map((ring) => ring.diameter);
  const ringScores = rings.map((ring) => ring.score);
  const lowerQuartileScore = quantile(ringScores, 0.25);
  return {
    count: rings.length,
    minimumDiameter,
    targetDiameter,
    surfaceDiameter,
    minimum: Math.min(...diameters),
    lowerQuartile: quantile(diameters, 0.25),
    mean: mean(diameters),
    score: clamp01(lowerQuartileScore * 0.70 + mean(ringScores) * 0.30),
    rings,
  };
}

function covariance(points, center) {
  const matrix = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const point of points) {
    const delta = sub(point, center);
    for (let row = 0; row < 3; row++) {
      for (let column = row; column < 3; column++) {
        matrix[row][column] += delta[row] * delta[column];
      }
    }
  }
  for (let row = 0; row < 3; row++) {
    for (let column = row; column < 3; column++) {
      matrix[row][column] /= Math.max(1, points.length);
      matrix[column][row] = matrix[row][column];
    }
  }
  return matrix;
}

function jacobiEigen(matrix) {
  const a = matrix.map((row) => [...row]);
  const vectors = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let iteration = 0; iteration < 18; iteration++) {
    let p = 0;
    let q = 1;
    for (let row = 0; row < 3; row++) {
      for (let column = row + 1; column < 3; column++) {
        if (Math.abs(a[row][column]) > Math.abs(a[p][q])) {
          p = row;
          q = column;
        }
      }
    }
    if (Math.abs(a[p][q]) < 1e-12) break;
    const angle = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    for (let index = 0; index < 3; index++) {
      const aip = a[index][p];
      const aiq = a[index][q];
      a[index][p] = cosine * aip - sine * aiq;
      a[index][q] = sine * aip + cosine * aiq;
    }
    for (let index = 0; index < 3; index++) {
      const api = a[p][index];
      const aqi = a[q][index];
      a[p][index] = cosine * api - sine * aqi;
      a[q][index] = sine * api + cosine * aqi;
      const vip = vectors[index][p];
      const viq = vectors[index][q];
      vectors[index][p] = cosine * vip - sine * viq;
      vectors[index][q] = sine * vip + cosine * viq;
    }
  }
  const pairs = [0, 1, 2].map((index) => ({
    value: Math.max(0, a[index][index]),
    axis: normalize([vectors[0][index], vectors[1][index], vectors[2][index]]),
  })).sort((left, right) => right.value - left.value);
  if (dot(cross(pairs[0].axis, pairs[1].axis), pairs[2].axis) < 0) {
    pairs[2].axis = scale(pairs[2].axis, -1);
  }
  return pairs;
}

export function principalFrame(points) {
  const center = centroid(points);
  const eigen = jacobiEigen(covariance(points, center));
  const local = points.map((point) => {
    const delta = sub(point, center);
    return eigen.map(({ axis }) => dot(delta, axis));
  });
  const extents = [0, 1, 2].map((axis) => {
    const values = local.map((point) => point[axis]);
    return Math.max(EPSILON, Math.max(...values) - Math.min(...values));
  });
  return {
    center,
    axes: eigen.map((item) => item.axis),
    eigenvalues: eigen.map((item) => item.value),
    local,
    extents,
  };
}

function sampleEvenly(items, target) {
  if (items.length <= target) return [...items];
  return Array.from({ length: target }, (_, index) => items[Math.floor(index * items.length / target)]);
}

function pointDistanceSquared(a, b) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

function directedCloudDistance(source, target, trimRatio = 0.92) {
  const distances = source.map((point) => {
    let nearest = Infinity;
    for (const candidate of target) nearest = Math.min(nearest, pointDistanceSquared(point, candidate));
    return Math.sqrt(nearest);
  }).sort((a, b) => a - b);
  return mean(distances.slice(0, Math.max(1, Math.floor(distances.length * trimRatio))));
}

function symmetricCloudDistance(left, right, scaleValue) {
  return clamp01((directedCloudDistance(left, right) + directedCloudDistance(right, left))
    / (2 * Math.max(EPSILON, scaleValue)));
}

function samplePartSurface(mesh, faceIndices, targetCount) {
  const weighted = faceIndices.map((faceIndex) => ({
    faceIndex,
    area: triangleArea(mesh, faceIndex),
  }));
  const totalArea = weighted.reduce((sum, item) => sum + item.area, 0) || 1;
  const points = [];
  for (let index = 0; index < weighted.length; index++) {
    const item = weighted[index];
    const count = Math.max(1, Math.round(targetCount * item.area / totalArea));
    const [a, b, c] = mesh.faces[item.faceIndex]
      .map((vertex) => mesh.nodes[vertex])
      .map((node) => [node.x, node.y, node.z]);
    for (let sample = 0; sample < count; sample++) {
      let u = (sample * 0.61803398875 + index * 0.41421356237) % 1;
      let v = (sample * 0.75487766625 + index * 0.27182818284) % 1;
      if (u + v > 1) {
        u = 1 - u;
        v = 1 - v;
      }
      points.push([
        a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v,
        a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v,
        a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * v,
      ]);
    }
  }
  return sampleEvenly(points, targetCount);
}

function radialProfile(points, bins = 10) {
  const axisValues = points.map((point) => point[0]);
  const minimum = Math.min(...axisValues);
  const maximum = Math.max(...axisValues);
  const result = Array.from({ length: bins }, () => ({ radii: [], lateral: [], points: 0 }));
  for (const point of points) {
    const normalized = (point[0] - minimum) / Math.max(EPSILON, maximum - minimum);
    const index = Math.min(bins - 1, Math.floor(normalized * bins));
    result[index].radii.push(Math.hypot(point[1], point[2]));
    result[index].lateral.push([point[1], point[2]]);
    result[index].points += 1;
  }
  return result.map((bin, index) => ({
    t: (index + 0.5) / bins,
    radius: quantile(bin.radii, 0.72),
    center: bin.lateral.length
      ? bin.lateral.reduce((sum, point) => [sum[0] + point[0], sum[1] + point[1]], [0, 0]).map((value) => value / bin.lateral.length)
      : [0, 0],
    points: bin.points,
  }));
}

function normalizedProfile(profile) {
  const maximum = Math.max(EPSILON, ...profile.map((bin) => bin.radius));
  return profile.map((bin) => ({ ...bin, radius: bin.radius / maximum }));
}

function profileDifference(left, right) {
  const count = Math.min(left.length, right.length);
  if (!count) return 1;
  return clamp01(mean(Array.from({ length: count }, (_, index) => Math.abs(left[index].radius - right[index].radius))));
}

function nodePoints(graph) {
  return graph.nodes.map((node) => [node.x, node.y, node.z]);
}

function candidateParameters(family, frame, profile) {
  const [length, width, thickness] = frame.extents;
  const start = mean(profile.slice(0, Math.max(1, Math.floor(profile.length / 3))).map((bin) => bin.radius));
  const end = mean(profile.slice(-Math.max(1, Math.floor(profile.length / 3))).map((bin) => bin.radius));
  if (family === 'ellipsoid') return { radii: [width / 2, length / 2, thickness / 2] };
  if (family === 'cone') return { length, radiusStart: Math.max(start, EPSILON), radiusEnd: Math.max(end, EPSILON) };
  if (family === 'cylinder') return { length, radius: Math.max(EPSILON, mean(profile.map((bin) => bin.radius))) };
  if (family === 'capsule') {
    const radius = Math.max(EPSILON, Math.min(width, thickness) / 2);
    return { radius, bodyLength: Math.max(0, length - radius * 2) };
  }
  if (family === 'petal') return {
    length,
    width: width / 2,
    thickness: thickness / 2,
    taper: 0.8,
  };
  return { scale: [width / 2, length / 2, thickness / 2] };
}

function remapReference(referencePoints) {
  return referencePoints.map((point) => [point[1], point[0], point[2]]);
}

function centerCloud(points) {
  const center = centroid(points);
  return points.map((point) => sub(point, center));
}

function faceNormalClusters(mesh, faceIndices, frame) {
  const normals = [];
  const normalByFace = new Map();
  for (const faceIndex of faceIndices) {
    const [a, b, c] = mesh.faces[faceIndex].map((vertex) => mesh.nodes[vertex]).map((node) => [node.x, node.y, node.z]);
    const normal = normalize(cross(sub(b, a), sub(c, a)));
    const local = frame.axes.map((axis) => dot(normal, axis));
    normals.push(local);
    normalByFace.set(faceIndex, local);
  }
  const clusters = [];
  for (const normal of sampleEvenly(normals, 256)) {
    let match = clusters.find((cluster) => dot(cluster.axis, normal) > 0.975);
    if (!match) {
      match = { axis: normal, count: 0 };
      clusters.push(match);
    }
    match.axis = normalize(add(scale(match.axis, match.count), normal));
    match.count += 1;
  }
  const significant = clusters.filter((cluster) => cluster.count >= Math.max(1, normals.length * 0.025));
  const coverage = significant.reduce((sum, cluster) => sum + cluster.count, 0) / Math.max(1, normals.length);
  const creases = [];
  for (const incidents of mesh.edgeFaces.values()) {
    if (incidents.length !== 2) continue;
    const left = normalByFace.get(incidents[0].face);
    const right = normalByFace.get(incidents[1].face);
    if (left && right) creases.push(1 - clamp01((dot(left, right) + 1) / 2));
  }
  return {
    count: significant.length,
    coverage: clamp01(coverage),
    roughness: clamp01(quantile(creases, 0.75) / 0.18),
  };
}

function expectedNormalClusters(family) {
  return ({ tetrahedron: 4, cube: 6, octahedron: 8, dodecahedron: 12, icosahedron: 20 })[family] || 0;
}

function facetPatchSignature(mesh, faceIndices, maximumSmoothAngle = Math.PI / 10) {
  const faceSet = new Set(faceIndices);
  const normals = new Map();
  const areas = new Map();
  for (const faceIndex of faceIndices) {
    const [a, b, c] = mesh.faces[faceIndex].map((vertex) => mesh.nodes[vertex]).map((node) => [node.x, node.y, node.z]);
    normals.set(faceIndex, normalize(cross(sub(b, a), sub(c, a))));
    areas.set(faceIndex, magnitude(cross(sub(b, a), sub(c, a))) * 0.5);
  }
  const minimumSmoothDot = Math.cos(maximumSmoothAngle);
  const remaining = new Set(faceIndices);
  const patches = [];
  const patchByFace = new Map();
  while (remaining.size) {
    const seed = remaining.values().next().value;
    const faces = [seed];
    remaining.delete(seed);
    for (let cursor = 0; cursor < faces.length; cursor++) {
      const face = faces[cursor];
      for (const next of mesh.faceAdjacency[face] || []) {
        if (!remaining.has(next) || !faceSet.has(next)) continue;
        if (dot(normals.get(face), normals.get(next)) < minimumSmoothDot) continue;
        remaining.delete(next);
        faces.push(next);
      }
    }
    const patch = {
      id: patches.length,
      area: faces.reduce((sum, face) => sum + (areas.get(face) || 0), 0),
      faceCount: faces.length,
    };
    patches.push(patch);
    for (const face of faces) patchByFace.set(face, patch.id);
  }
  const creaseAngles = [];
  for (const incidents of mesh.edgeFaces.values()) {
    if (incidents.length !== 2) continue;
    const left = incidents[0].face;
    const right = incidents[1].face;
    if (!faceSet.has(left) || !faceSet.has(right) || patchByFace.get(left) === patchByFace.get(right)) continue;
    creaseAngles.push(Math.acos(Math.max(-1, Math.min(1, dot(normals.get(left), normals.get(right))))));
  }
  const totalArea = patches.reduce((sum, patch) => sum + patch.area, 0);
  const averageArea = mean(patches.map((patch) => patch.area));
  const areaDeviation = Math.sqrt(mean(patches.map((patch) => (patch.area - averageArea) ** 2)));
  const averageCrease = mean(creaseAngles);
  const creaseDeviation = Math.sqrt(mean(creaseAngles.map((angle) => (angle - averageCrease) ** 2)));
  return {
    count: patches.length,
    areaVariation: averageArea > EPSILON ? areaDeviation / averageArea : 0,
    largestAreaRatio: totalArea > EPSILON ? Math.max(0, ...patches.map((patch) => patch.area)) / totalArea : 0,
    creaseVariation: averageCrease > EPSILON ? creaseDeviation / averageCrease : 0,
  };
}

function facetSignatureResidual(actual, reference) {
  const countTargets = [reference.count, Math.max(1, reference.count - 1)];
  const countResidual = Math.min(...countTargets.map((target) => (
    Math.abs(actual.count - target) / Math.max(3, reference.count)
  )));
  const areaResidual = Math.abs(actual.areaVariation - reference.areaVariation) / 0.75;
  const largestResidual = Math.abs(actual.largestAreaRatio - reference.largestAreaRatio)
    * Math.max(1, reference.count * 0.5);
  const creaseResidual = Math.abs(actual.creaseVariation - reference.creaseVariation) / 0.75;
  return clamp01(
    clamp01(countResidual) * 0.50
    + clamp01(areaResidual) * 0.20
    + clamp01(largestResidual) * 0.15
    + clamp01(creaseResidual) * 0.15
  );
}

function convexityCoverage(mesh, faceIndices, points, scaleValue) {
  const center = centroid(points);
  const tolerance = Math.max(EPSILON, scaleValue * 0.025);
  const scores = sampleEvenly(faceIndices, 96).map((faceIndex) => {
    const [a, b, c] = mesh.faces[faceIndex].map((vertex) => mesh.nodes[vertex]).map((node) => [node.x, node.y, node.z]);
    const faceCenter = scale(add(add(a, b), c), 1 / 3);
    let normal = normalize(cross(sub(b, a), sub(c, a)));
    if (dot(sub(center, faceCenter), normal) > 0) normal = scale(normal, -1);
    const outside = points.filter((point) => dot(sub(point, faceCenter), normal) > tolerance).length
      / Math.max(1, points.length);
    return clamp01(1 - outside / 0.15);
  });
  return clamp01(mean(scores));
}

function profileModelResidual(family, profile, flatness) {
  const values = normalizedProfile(profile);
  if (PLATONIC_FAMILIES.has(family)) return 0.18;
  const target = values.map(({ t }) => {
    if (family === 'ellipsoid') return Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
    if (family === 'cone') return 1 - t * 0.82;
    if (family === 'cylinder') return 1;
    if (family === 'capsule') return t < 0.2
      ? Math.sqrt(Math.max(0, 1 - ((0.2 - t) / 0.2) ** 2))
      : t > 0.8
        ? Math.sqrt(Math.max(0, 1 - ((t - 0.8) / 0.2) ** 2))
        : 1;
    if (family === 'petal') return Math.sin(Math.PI * t) ** 0.8;
    return 0;
  });
  let residual = mean(values.map((value, index) => Math.abs(value.radius - target[index])));
  if (family === 'petal') residual = residual * 0.75 + Math.min(1, flatness / 0.35) * 0.25;
  return clamp01(residual);
}

function centerlineResidual(profile, scaleValue) {
  return clamp01(mean(profile.map((bin) => Math.hypot(...bin.center))) / Math.max(EPSILON, scaleValue));
}

function fitFamily(mesh, faceIndices, points, family, options = {}) {
  const frame = principalFrame(points);
  const localPoints = centerCloud(frame.local);
  const estimationProfile = radialProfile(localPoints, options.profileBins ?? 10);
  const params = candidateParameters(family, frame, estimationProfile);
  const reference = generatePrimitive(family, params, {
    rings: options.referenceRings ?? 10,
    segments: options.referenceSegments ?? 14,
  });
  const samples = Math.max(64, Math.min(options.referenceSamples ?? 128, points.length));
  const surfacePoints = samplePartSurface(mesh, faceIndices, samples);
  const actual = centerCloud(surfacePoints.map((point) => frame.axes.map((axis) => dot(sub(point, frame.center), axis))));
  const expected = centerCloud(remapReference(samplePrimitiveSurface(reference, samples)));
  const profile = radialProfile(actual, options.profileBins ?? 10);
  const diagonal = Math.hypot(...frame.extents);
  const surfaceResidual = symmetricCloudDistance(actual, expected, diagonal);
  const referenceProfile = radialProfile(expected, options.profileBins ?? 10);
  const profileResidual = profileDifference(normalizedProfile(profile), normalizedProfile(referenceProfile));
  const flatness = frame.extents[2] / Math.max(EPSILON, frame.extents[1]);
  const modelResidual = profileModelResidual(family, profile, flatness);
  const normalClusters = faceNormalClusters(mesh, faceIndices, frame);
  const expectedClusters = expectedNormalClusters(family);
  const referenceMesh = buildSurfaceMesh(reference);
  const facetResidual = PLATONIC_FAMILIES.has(family)
    ? facetSignatureResidual(
        facetPatchSignature(mesh, faceIndices),
        facetPatchSignature(referenceMesh, referenceMesh.faces.map((_, index) => index)),
      )
    : 0;
  const convexity = PLATONIC_FAMILIES.has(family)
    ? convexityCoverage(mesh, faceIndices, points, diagonal)
    : 1;
  const normalResidual = PLATONIC_FAMILIES.has(family)
    ? clamp01(
        Math.abs(normalClusters.count - expectedClusters) / Math.max(3, expectedClusters) * 0.20
        + (1 - normalClusters.coverage) * 0.10
        + (1 - normalClusters.roughness) * 0.15
        + facetResidual * 0.45
        + (1 - convexity) * 0.10
      )
    : normalClusters.roughness;
  const centerResidual = centerlineResidual(profile, Math.max(frame.extents[1], frame.extents[2]));
  const freeParameterPenalty = (PARAMETER_COUNTS[family] || 1) * 0.01;
  let profileComponent = family === 'capsule'
    ? profileResidual * 0.82 + modelResidual * 0.18
    : profileResidual * 0.55 + modelResidual * 0.45;
  const edgeRadius = Math.max(EPSILON, profile[0]?.radius || 0, profile.at(-1)?.radius || 0);
  const profileAsymmetry = Math.abs((profile[0]?.radius || 0) - (profile.at(-1)?.radius || 0)) / edgeRadius;
  const petalCue = clamp01((profileAsymmetry - 0.04) / 0.16) * 0.035
    + (flatness < 0.35 ? 0.018 : 0);
  if (family === 'ellipsoid') profileComponent = clamp01(profileComponent + petalCue * 0.75 / 0.35);
  if (family === 'petal') profileComponent = clamp01(profileComponent - petalCue / 0.35);
  const residual = clamp01(0.35 * profileComponent
    + 0.35 * surfaceResidual
    + 0.15 * normalResidual
    + 0.15 * centerResidual
    + freeParameterPenalty);
  return {
    family,
    familyGroup: PLATONIC_FAMILIES.has(family) ? 'platonic' : family,
    parameters: Object.fromEntries(Object.entries(params).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.map((item) => round(item)) : round(value),
    ])),
    residual: round(residual),
    fitScore: round(Math.exp(-4 * residual)),
    residuals: {
      profile: round(profileResidual * 0.55 + modelResidual * 0.45),
      surface: round(surfaceResidual),
      normal: round(normalResidual),
      facet: round(facetResidual),
      convexity: round(convexity),
      centerline: round(centerResidual),
      parameterPenalty: round(freeParameterPenalty),
    },
    frame: {
      center: frame.center.map((value) => round(value)),
      axes: frame.axes.map((axis) => axis.map((value) => round(value))),
      extents: frame.extents.map((value) => round(value)),
    },
  };
}

export function fitPrimitivePart(meshOrGraph, part, options = {}) {
  const mesh = meshOrGraph?.faces ? meshOrGraph : buildSurfaceMesh(meshOrGraph);
  const faceIndices = part.faceIndices || [];
  const vertexIndices = part.vertexIndices || [...new Set(faceIndices.flatMap((index) => mesh.faces[index]))];
  const points = vertexIndices.map((index) => mesh.nodes[index]).map((node) => [node.x, node.y, node.z]);
  if (points.length < 4 || faceIndices.length < 2) {
    return { family: 'unknown', familyGroup: 'unknown', accepted: false, fitScore: 0, margin: 0, candidates: [] };
  }
  const families = Array.isArray(options.families) && options.families.length
    ? options.families.filter((family) => PRIMITIVE_FAMILIES.includes(family))
    : PRIMITIVE_FAMILIES;
  const candidates = families.map((family) => fitFamily(mesh, faceIndices, points, family, options))
    .sort((left, right) => right.fitScore - left.fitScore || left.family.localeCompare(right.family));
  const best = candidates[0];
  if (!best) {
    return { family: 'unknown', familyGroup: 'unknown', accepted: false, fitScore: 0, margin: 0, candidates: [] };
  }
  const margin = best.fitScore - (candidates[1]?.fitScore || 0);
  const accepted = best.fitScore >= (options.minimumFitScore ?? 0.55)
    && margin >= (options.minimumFitMargin ?? 0.03);
  return {
    ...(accepted ? best : {
      family: 'unknown',
      familyGroup: 'unknown',
      parameters: best.parameters,
      residual: best.residual,
      fitScore: best.fitScore,
      residuals: best.residuals,
      frame: best.frame,
    }),
    accepted,
    margin: round(margin),
    nearestFamily: best.family,
    candidates: candidates.slice(0, 3).map((candidate) => ({
      family: candidate.family,
      fitScore: candidate.fitScore,
      residual: candidate.residual,
    })),
  };
}

function finiteVector(value) {
  return Array.isArray(value)
    && value.length >= 3
    && value.slice(0, 3).every(Number.isFinite);
}

function attachmentCenter(attachment) {
  return finiteVector(attachment?.loop?.center)
    ? attachment.loop.center.slice(0, 3).map(Number)
    : null;
}

function projectedAxis(axis, normal) {
  const projected = sub(axis, scale(normal, dot(axis, normal)));
  return magnitude(projected) > 1e-6 ? normalize(projected) : null;
}

function referenceFitFrame(mesh, part, topologyFamily) {
  const vertexIndices = part.vertexIndices?.length
    ? part.vertexIndices
    : [...new Set((part.faceIndices || []).flatMap((face) => mesh.faces[face] || []))];
  const points = vertexIndices
    .filter((vertex) => mesh.nodes[vertex])
    .map((vertex) => {
      const node = mesh.nodes[vertex];
      return [node.x, node.y, node.z];
    });
  const pca = principalFrame(points);
  const inlet = (part.attachments || []).find((attachment) => attachment.role === 'inlet');
  const outlets = (part.attachments || []).filter((attachment) => attachment.role === 'outlet');
  const inletCenter = attachmentCenter(inlet);
  const outletCenters = outlets.map(attachmentCenter).filter(Boolean);
  let primary = null;

  if (topologyFamily === 'terminal-cap' && inletCenter) {
    const tip = points.reduce((best, point) => (
      pointDistanceSquared(point, inletCenter) > pointDistanceSquared(best, inletCenter) ? point : best
    ), points[0]);
    primary = sub(tip, inletCenter);
  } else if (topologyFamily === 'tube-segment' && inletCenter && outletCenters[0]) {
    primary = sub(outletCenters[0], inletCenter);
  } else if (topologyFamily === 'root-junction' && outletCenters.length === 1) {
    const opening = outletCenters[0];
    const closedEnd = points.reduce((best, point) => (
      pointDistanceSquared(point, opening) > pointDistanceSquared(best, opening) ? point : best
    ), points[0]);
    primary = sub(opening, closedEnd);
  } else if (finiteVector(part.orientation?.axes?.[0])) {
    primary = part.orientation.axes[0];
  }
  if (!primary || magnitude(primary) <= 1e-6) primary = pca.axes[0];
  primary = normalize(primary);

  const secondaryCandidates = [
    ...(part.orientation?.axes || []),
    ...pca.axes,
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ].filter(finiteVector).map((axis) => projectedAxis(axis, primary)).filter(Boolean);
  const preliminaryCenter = centroid(points);
  const variance = (axis) => mean(points.map((point) => dot(sub(point, preliminaryCenter), axis) ** 2));
  let secondary = secondaryCandidates.sort((left, right) => variance(right) - variance(left))[0];
  if (!secondary) secondary = normalize(cross(primary, Math.abs(primary[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]));
  let tertiary = normalize(cross(primary, secondary));
  secondary = normalize(cross(tertiary, primary));

  const axes = [primary, secondary, tertiary];
  const preliminaryLocal = points.map((point) => axes.map((axis) => dot(sub(point, preliminaryCenter), axis)));
  const bounds = axes.map((_, index) => {
    const values = preliminaryLocal.map((point) => point[index]);
    return [quantile(values, 0.025), quantile(values, 0.975)];
  });
  const localOffset = bounds.map(([minimum, maximum]) => (minimum + maximum) / 2);
  const center = add(
    preliminaryCenter,
    axes.reduce((sum, axis, index) => add(sum, scale(axis, localOffset[index])), vector()),
  );
  const local = points.map((point) => axes.map((axis) => dot(sub(point, center), axis)));
  const extents = bounds.map(([minimum, maximum]) => Math.max(EPSILON, maximum - minimum));
  return { center, axes, extents, local };
}

function fillProfileGaps(profile) {
  return profile.map((bin, index) => {
    if (bin.points) return bin;
    let nearest = null;
    for (let distance = 1; distance < profile.length && !nearest; distance++) {
      nearest = profile[index - distance]?.points
        ? profile[index - distance]
        : profile[index + distance]?.points
          ? profile[index + distance]
          : null;
    }
    return nearest ? { ...nearest, t: bin.t, points: 0 } : bin;
  });
}

function referenceFitProfile(points, bins = 11) {
  const axisValues = points.map((point) => point[0]);
  const minimum = quantile(axisValues, 0.025);
  const maximum = quantile(axisValues, 0.975);
  const profile = Array.from({ length: bins }, (_, index) => ({
    t: (index + 0.5) / bins,
    widths: [],
    thicknesses: [],
    centers: [],
    points: 0,
  }));
  for (const point of points) {
    const t = clamp01((point[0] - minimum) / Math.max(EPSILON, maximum - minimum));
    const bin = profile[Math.min(bins - 1, Math.floor(t * bins))];
    bin.widths.push(point[1]);
    bin.thicknesses.push(point[2]);
    bin.points += 1;
  }
  for (const bin of profile) {
    const widthCenter = quantile(bin.widths, 0.5);
    const thicknessCenter = quantile(bin.thicknesses, 0.5);
    bin.width = quantile(bin.widths.map((value) => Math.abs(value - widthCenter)), 0.88);
    bin.thickness = quantile(bin.thicknesses.map((value) => Math.abs(value - thicknessCenter)), 0.88);
    bin.centerOffset = Math.hypot(widthCenter, thicknessCenter);
    delete bin.widths;
    delete bin.thicknesses;
    delete bin.centers;
  }
  return fillProfileGaps(profile);
}

function normalizedReferenceProfile(profile, reverse = false) {
  const ordered = reverse ? [...profile].reverse() : [...profile];
  const maximumWidth = Math.max(EPSILON, ...ordered.map((bin) => bin.width || 0));
  const maximumThickness = Math.max(EPSILON, ...ordered.map((bin) => bin.thickness || 0));
  const maximumRadius = Math.max(maximumWidth, maximumThickness);
  return ordered.map((bin, index) => ({
    ...bin,
    t: (index + 0.5) / ordered.length,
    width: (bin.width || 0) / maximumWidth,
    thickness: (bin.thickness || 0) / maximumThickness,
    centerOffset: (bin.centerOffset || 0) / maximumRadius,
  }));
}

function smoothRise(value) {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

function oneEndedProfile(family, parameters) {
  return (t) => {
    if (family === 'cone') return Math.max(0.02, (1 - t) ** parameters.taper);
    if (family === 'capsule') {
      if (t <= parameters.capStart) return 1;
      const capT = (t - parameters.capStart) / Math.max(EPSILON, 1 - parameters.capStart);
      return Math.sqrt(Math.max(0.001, 1 - capT ** 2));
    }
    if (family === 'petal') {
      const rise = parameters.baseRatio * (1 - t)
        + (1 - parameters.baseRatio) * smoothRise(t / Math.max(EPSILON, parameters.peak));
      const fall = t <= parameters.peak
        ? 1
        : ((1 - t) / Math.max(EPSILON, 1 - parameters.peak)) ** parameters.taper;
      return Math.max(0.015, rise * fall);
    }
    const rise = parameters.baseRatio
      + (1 - parameters.baseRatio) * smoothRise(t / Math.max(EPSILON, parameters.peak));
    if (t <= parameters.peak) return rise;
    const capT = (t - parameters.peak) / Math.max(EPSILON, 1 - parameters.peak);
    return Math.sqrt(Math.max(0.001, 1 - capT ** 2));
  };
}

function closedProfile(family, parameters) {
  return (t) => {
    if (family === 'capsule') {
      const edge = Math.min(t, 1 - t);
      if (edge >= parameters.capFraction) return 1;
      const capT = 1 - edge / Math.max(EPSILON, parameters.capFraction);
      return Math.sqrt(Math.max(0.001, 1 - capT ** 2));
    }
    if (family === 'petal') {
      return Math.max(0.015, Math.sin(Math.PI * t) ** parameters.taper
        * (parameters.asymmetry + (1 - parameters.asymmetry) * t));
    }
    return Math.sqrt(Math.max(0.001, 1 - (2 * t - 1) ** 2));
  };
}

function fitProfileCandidate(profile, predictor, penalty = 0) {
  const deviations = profile.flatMap((bin) => {
    const expected = predictor(bin.t);
    return [
      Math.abs(bin.width - expected),
      Math.abs(bin.thickness - expected),
    ];
  });
  const profileResidual = mean(deviations);
  const centerlineScale = Math.max(
    EPSILON,
    ...profile.map((bin) => Math.max(bin.width || 0, bin.thickness || 0)),
  );
  const centerlineResidual = clamp01(mean(profile.map((bin) => bin.centerOffset || 0)) / centerlineScale);
  const residual = clamp01(profileResidual * 0.82 + centerlineResidual * 0.08 + penalty);
  return {
    residual,
    fitScore: Math.exp(-4 * residual),
    residuals: {
      profile: profileResidual,
      centerline: centerlineResidual,
      prior: penalty,
    },
  };
}

function roundedReferenceParameters(parameters) {
  return Object.fromEntries(Object.entries(parameters).map(([key, value]) => [
    key,
    Array.isArray(value) ? value.map((item) => round(item)) : round(value),
  ]));
}

function referenceShapeCandidates(frame, profile, topologyFamily, geometryFit) {
  const [lengthExtent, widthExtent, thicknessExtent] = frame.extents;
  const halfLength = Math.max(EPSILON, lengthExtent / 2);
  const halfWidth = Math.max(halfLength / 3.2, Math.min(halfLength * 1.2, widthExtent / 2));
  const halfThickness = Math.min(
    halfWidth,
    Math.max(halfWidth * 0.34, halfLength / 4.4, thicknessExtent / 2),
  );
  const flatness = halfThickness / Math.max(EPSILON, halfWidth);
  const openingAtPositiveEnd = topologyFamily === 'root-junction'
    && (geometryFit?.topology?.outputEdgeCount || 0) === 1;
  const oneEnded = topologyFamily === 'terminal-cap'
    || (topologyFamily === 'root-junction' && (geometryFit?.topology?.outputEdgeCount || 0) === 1);
  const measured = normalizedReferenceProfile(profile, openingAtPositiveEnd);
  const peakIndex = measured.reduce((best, bin, index) => (
    bin.width + bin.thickness > measured[best].width + measured[best].thickness ? index : best
  ), 0);
  const peak = Math.max(0.18, Math.min(0.62, measured[peakIndex].t));
  const baseRatio = Math.max(0.18, Math.min(0.92, mean(measured.slice(0, 2).map((bin) => (
    (bin.width + bin.thickness) / 2
  )))));
  const candidates = [];
  const addCandidate = (family, parameters, predictor, penalty = 0) => {
    const fitted = fitProfileCandidate(measured, predictor, penalty);
    candidates.push({
      family,
      parameters: roundedReferenceParameters(parameters),
      residual: round(fitted.residual),
      fitScore: round(fitted.fitScore),
      residuals: Object.fromEntries(Object.entries(fitted.residuals).map(([key, value]) => [key, round(value)])),
    });
  };

  if (topologyFamily === 'branched-tube'
    || (topologyFamily === 'root-junction' && (geometryFit?.topology?.outputEdgeCount || 0) > 1)) {
    const parameters = { radii: [halfLength, halfWidth, halfThickness] };
    addCandidate('branch-junction', parameters, closedProfile('ellipsoid', parameters), 0.015);
  } else if (topologyFamily === 'tube-segment') {
    const start = Math.max(0.2, mean(measured.slice(0, 3).map((bin) => (bin.width + bin.thickness) / 2)));
    const end = Math.max(0.2, mean(measured.slice(-3).map((bin) => (bin.width + bin.thickness) / 2)));
    const cylinderParameters = {
      length: halfLength * 2,
      radiusStart: halfWidth,
      radiusEnd: halfWidth,
      thicknessRatio: halfThickness / halfWidth,
    };
    addCandidate('cylinder', cylinderParameters, () => 1);
    const coneParameters = {
      length: halfLength * 2,
      radiusStart: halfWidth * start,
      radiusEnd: halfWidth * end,
      thicknessRatio: halfThickness / halfWidth,
    };
    addCandidate(
      'cone',
      coneParameters,
      (t) => start * (1 - t) + end * t,
      Math.abs(start - end) < 0.16 ? 0.035 : 0.012,
    );
  } else if (oneEnded) {
    const terminal = topologyFamily === 'terminal-cap';
    const fittedHalfLength = Math.min(halfLength, halfWidth * 1.8);
    const coneParameters = {
      length: fittedHalfLength * 2,
      radiusStart: halfWidth,
      radiusEnd: 0,
      thicknessRatio: halfThickness / halfWidth,
      taper: 0.9,
      openingSign: openingAtPositiveEnd ? 1 : -1,
    };
    addCandidate(
      'cone',
      coneParameters,
      oneEndedProfile('cone', coneParameters),
      terminal ? 0.025 : 0.018,
    );

    const capsuleParameters = {
      length: fittedHalfLength * 2,
      radius: halfWidth,
      thicknessRatio: halfThickness / halfWidth,
      capStart: Math.max(0.38, Math.min(0.72, peak)),
      openingSign: openingAtPositiveEnd ? 1 : -1,
    };
    addCandidate(
      'capsule',
      capsuleParameters,
      oneEndedProfile('capsule', capsuleParameters),
      terminal
        ? (halfLength / halfWidth < 1.15 ? 0.055 : 0.040)
        : (halfLength / halfWidth < 1.15 ? 0.025 : 0.012),
    );

    const petalParameters = {
      length: fittedHalfLength * 2,
      width: halfWidth,
      thickness: halfThickness,
      baseRatio,
      peak,
      taper: 0.72,
      openingSign: openingAtPositiveEnd ? 1 : -1,
    };
    addCandidate(
      'petal',
      petalParameters,
      oneEndedProfile('petal', petalParameters),
      terminal
        ? (flatness > 0.74 ? 0.025 : 0)
        : (flatness > 0.58 ? 0.09 : 0.02),
    );
  } else {
    const ellipsoidParameters = { radii: [halfLength, halfWidth, halfThickness] };
    addCandidate('ellipsoid', ellipsoidParameters, closedProfile('ellipsoid', ellipsoidParameters), 0.005);
    const capsuleParameters = {
      length: halfLength * 2,
      radius: halfWidth,
      thicknessRatio: halfThickness / halfWidth,
      capFraction: Math.max(0.18, Math.min(0.42, halfWidth / Math.max(EPSILON, halfLength * 2))),
    };
    addCandidate(
      'capsule',
      capsuleParameters,
      closedProfile('capsule', capsuleParameters),
      halfLength / halfWidth < 1.3 ? 0.05 : 0.012,
    );
    const petalParameters = {
      length: halfLength * 2,
      width: halfWidth,
      thickness: halfThickness,
      taper: 0.8,
      asymmetry: 0.72,
    };
    addCandidate(
      'petal',
      petalParameters,
      closedProfile('petal', petalParameters),
      flatness > 0.58 ? 0.10 : 0.01,
    );
  }

  const confirmedFamily = geometryFit?.nearestFamily;
  const eligibleConfirmedFamilies = topologyFamily === 'tube-segment'
    ? new Set(['cone', 'cylinder', 'capsule'])
    : topologyFamily === 'terminal-cap'
      || (topologyFamily === 'root-junction' && (geometryFit?.topology?.outputEdgeCount || 0) === 1)
      ? new Set(['cone', 'capsule', 'petal'])
      : topologyFamily === 'closed-shell'
        ? new Set(PRIMITIVE_FAMILIES)
        : new Set();
  const strongPlatonicEvidence = PLATONIC_FAMILIES.has(confirmedFamily)
    && geometryFit.accepted
    && geometryFit.fitScore >= 0.56
    && geometryFit.margin >= 0.05
    && (geometryFit.residuals?.facet ?? 1) <= 0.08
    && (geometryFit.residuals?.convexity ?? 0) >= 0.95;
  const strongSmoothEvidence = !PLATONIC_FAMILIES.has(confirmedFamily)
    && geometryFit?.accepted
    && geometryFit.fitScore >= 0.55
    && geometryFit.margin >= 0.03;
  if (eligibleConfirmedFamilies.has(confirmedFamily)
    && (strongPlatonicEvidence || strongSmoothEvidence)) {
    const existing = candidates.find((candidate) => candidate.family === confirmedFamily);
    const confirmedParameters = existing?.parameters || roundedReferenceParameters(
      PLATONIC_FAMILIES.has(confirmedFamily)
        ? { scale: [halfLength, halfWidth, halfThickness] }
        : confirmedFamily === 'cone'
          ? {
              length: halfLength * 2,
              radiusStart: halfWidth,
              radiusEnd: Math.max(halfWidth * 0.08, geometryFit.parameters?.radiusEnd || 0),
              thicknessRatio: halfThickness / halfWidth,
              capShoulder: 0.78,
            }
          : confirmedFamily === 'cylinder'
            ? {
                length: halfLength * 2,
                radiusStart: halfWidth,
                radiusEnd: halfWidth,
                thicknessRatio: halfThickness / halfWidth,
                capShoulder: 0.78,
              }
            : confirmedFamily === 'capsule'
              ? {
                  length: halfLength * 2,
                  radius: halfWidth,
                  thicknessRatio: halfThickness / halfWidth,
                  capFraction: 0.28,
                }
              : confirmedFamily === 'petal'
                ? {
                    length: halfLength * 2,
                    width: halfWidth,
                    thickness: halfThickness,
                    taper: 0.8,
                    asymmetry: 0.72,
                  }
                : { radii: [halfLength, halfWidth, halfThickness] },
    );
    const confirmed = {
      family: confirmedFamily,
      parameters: confirmedParameters,
      residual: geometryFit.residual,
      fitScore: geometryFit.fitScore,
      residuals: {
        profile: geometryFit.residuals?.profile ?? 1,
        facet: geometryFit.residuals?.facet ?? 0,
        convexity: geometryFit.residuals?.convexity ?? 1,
        prior: 0,
      },
      evidence: PLATONIC_FAMILIES.has(confirmedFamily)
        ? 'facet-confirmed'
        : 'surface-confirmed',
    };
    if (existing) Object.assign(existing, confirmed);
    else candidates.push(confirmed);
  }
  return candidates.sort((left, right) => right.fitScore - left.fitScore || left.family.localeCompare(right.family));
}

/**
 * Fits only the visual reference primitive. Tree role constrains the candidate
 * set; this result is deliberately excluded from evolution fitness.
 */
export function fitReferencePrimitivePart(meshOrGraph, part, topologyFit, geometryFit = null, options = {}) {
  const mesh = meshOrGraph?.faces ? meshOrGraph : buildSurfaceMesh(meshOrGraph);
  const topologyFamily = topologyFit?.nearestFamily || topologyFit?.family || 'unknown';
  const points = samplePartSurface(
    mesh,
    part.faceIndices || [],
    Math.max(96, Math.min(options.samples ?? 256, (part.faceIndices || []).length * 2)),
  );
  if (points.length < 4 || topologyFamily === 'unknown') {
    return {
      family: 'ellipsoid',
      accepted: false,
      fitScore: 0,
      margin: 0,
      residual: 1,
      parameters: { radii: [1, 1, 1] },
      candidates: [],
      evidence: 'insufficient-part',
    };
  }
  const frame = referenceFitFrame(mesh, part, topologyFamily);
  const localSamples = points.map((point) => frame.axes.map((axis) => dot(sub(point, frame.center), axis)));
  const profile = referenceFitProfile(localSamples, options.profileBins ?? 11);
  const fitContext = {
    ...geometryFit,
    topology: part.topology,
  };
  const candidates = referenceShapeCandidates(frame, profile, topologyFamily, fitContext);
  const best = candidates[0];
  const margin = best.fitScore - (candidates[1]?.fitScore || 0);
  return {
    ...best,
    accepted: best.fitScore >= (options.minimumFitScore ?? 0.50),
    margin: round(margin),
    frame: {
      center: frame.center.map((value) => round(value)),
      axes: frame.axes.map((axis) => axis.map((value) => round(value))),
      extents: frame.extents.map((value) => round(value)),
    },
    candidates: candidates.slice(0, 4).map((candidate) => ({
      family: candidate.family,
      fitScore: candidate.fitScore,
      residual: candidate.residual,
    })),
    evidence: best.evidence || (
      topologyFamily.includes('junction') || topologyFamily === 'branched-tube'
        ? 'tree-role+opening-layout'
        : 'tree-role+robust-profile'
    ),
  };
}

function topologyPrimitiveFamily(inputEdges, outputEdges) {
  if (inputEdges === 0 && outputEdges === 0) return 'closed-shell';
  if (inputEdges === 0) return 'root-junction';
  if (inputEdges === 1 && outputEdges === 0) return 'terminal-cap';
  if (inputEdges === 1 && outputEdges === 1) return 'tube-segment';
  if (inputEdges === 1 && outputEdges >= 2) return 'branched-tube';
  return 'unknown';
}

function descriptorOpeningId(opening, index) {
  return String(opening.edgeId ?? opening.loopKey ?? `${opening.role || 'opening'}:${index}`);
}

function restrictedTopologyDescriptor(meshOrGraph, faceIndices, openings = []) {
  const mesh = meshOrGraph?.faces ? meshOrGraph : buildSurfaceMesh(meshOrGraph);
  const selectedFaces = faceIndices || mesh.faces.map((_, index) => index);
  const vertexSet = new Set();
  const adjacency = new Map();
  for (const faceIndex of selectedFaces) {
    const face = mesh.faces[faceIndex] || [];
    for (const vertex of face) {
      vertexSet.add(vertex);
      if (!adjacency.has(vertex)) adjacency.set(vertex, new Set());
    }
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      adjacency.get(left)?.add(right);
      adjacency.get(right)?.add(left);
    }
  }
  const openingRecords = openings.map((opening, index) => ({
    id: descriptorOpeningId(opening, index),
    role: opening.role || 'opening',
    loopKey: opening.loopKey ?? null,
    vertices: [...new Set(opening.vertices || opening.vertexIndices || [])]
      .filter((vertex) => vertexSet.has(vertex)),
  })).sort((left, right) => left.id.localeCompare(right.id));
  const boundaryVertices = new Set(openingRecords.flatMap((opening) => opening.vertices));
  const charges = [...vertexSet].map((vertex) => {
    const target = boundaryVertices.has(vertex) ? 4 : 6;
    return {
      vertex,
      boundary: boundaryVertices.has(vertex),
      charge: target - (adjacency.get(vertex)?.size || 0),
    };
  });
  const interiorCharges = charges.filter((entry) => !entry.boundary);
  const boundaryCharges = charges.filter((entry) => entry.boundary);
  const distancesFrom = (sources) => {
    const distances = new Map();
    const queue = [];
    for (const source of sources) {
      if (!vertexSet.has(source) || distances.has(source)) continue;
      distances.set(source, 0);
      queue.push(source);
    }
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = queue[cursor];
      const distance = distances.get(current) + 1;
      for (const neighbor of adjacency.get(current) || []) {
        if (distances.has(neighbor)) continue;
        distances.set(neighbor, distance);
        queue.push(neighbor);
      }
    }
    return distances;
  };
  const farthest = (distances) => [...distances].sort((left, right) => (
    right[1] - left[1] || left[0] - right[0]
  ))[0] || [null, 0];
  const normalization = Math.sqrt(Math.max(1, selectedFaces.length));
  const openingDistances = openingRecords.map((opening) => distancesFrom(opening.vertices));
  const paths = [];
  for (let left = 0; left < openingRecords.length; left++) {
    const maximum = Math.max(0, ...openingDistances[left].values());
    paths.push({
      id: `depth:${openingRecords[left].id}`,
      value: maximum / normalization,
    });
    for (let right = left + 1; right < openingRecords.length; right++) {
      const distance = Math.min(
        ...openingRecords[right].vertices
          .map((vertex) => openingDistances[left].get(vertex))
          .filter(Number.isFinite),
      );
      paths.push({
        id: `pair:${openingRecords[left].id}|${openingRecords[right].id}`,
        value: (Number.isFinite(distance) ? distance : normalization) / normalization,
      });
    }
  }
  if (openingRecords.length >= 2) {
    let coreRadius = Infinity;
    for (const vertex of vertexSet) {
      const maximum = Math.max(...openingDistances.map((distances) => (
        distances.get(vertex) ?? Infinity
      )));
      coreRadius = Math.min(coreRadius, maximum);
    }
    paths.push({
      id: 'junction-core-radius',
      value: (Number.isFinite(coreRadius) ? coreRadius : normalization) / normalization,
    });
  } else if (openingRecords.length === 0 && vertexSet.size) {
    const seed = Math.min(...vertexSet);
    const first = farthest(distancesFrom([seed]))[0];
    const diameter = farthest(distancesFrom([first]))[1];
    paths.push({ id: 'closed-diameter', value: diameter / normalization });
  }
  paths.sort((left, right) => left.id.localeCompare(right.id));

  const chargeSummary = (entries) => ({
    positiveCount: entries.filter((entry) => entry.charge > 0).length,
    negativeCount: entries.filter((entry) => entry.charge < 0).length,
    positiveCharge: entries
      .filter((entry) => entry.charge > 0)
      .reduce((sum, entry) => sum + entry.charge, 0),
    negativeCharge: entries
      .filter((entry) => entry.charge < 0)
      .reduce((sum, entry) => sum + Math.abs(entry.charge), 0),
    largeDefectCount: entries.filter((entry) => Math.abs(entry.charge) >= 2).length,
  });
  const interiorSummary = chargeSummary(interiorCharges);
  const boundarySummary = chargeSummary(boundaryCharges);
  const edgeCount = [...adjacency.values()]
    .reduce((sum, neighbors) => sum + neighbors.size, 0) / 2;
  const eulerCharacteristic = vertexSet.size - edgeCount + selectedFaces.length;
  const positiveCharge = interiorSummary.positiveCharge + boundarySummary.positiveCharge;
  const negativeCharge = interiorSummary.negativeCharge + boundarySummary.negativeCharge;
  const requiredCharge = 6 * eulerCharacteristic;
  return {
    faceCount: selectedFaces.length,
    vertexCount: vertexSet.size,
    rings: openingRecords.map((opening) => ({
      id: opening.id,
      role: opening.role,
      loopKey: opening.loopKey,
      vertexCount: opening.vertices.length,
    })),
    keyVertices: {
      interior: interiorSummary,
      boundary: boundarySummary,
      requiredCharge,
      absoluteCharge: positiveCharge + negativeCharge,
      excessAbsoluteCharge: Math.max(
        0,
        positiveCharge + negativeCharge - Math.abs(requiredCharge),
      ),
    },
    paths: paths.map((path) => ({ ...path, value: round(path.value, 6) })),
  };
}

export function topologyPartDescriptor(meshOrGraph, part) {
  const openings = (part?.attachments || []).map((attachment) => ({
    edgeId: attachment.edgeId,
    loopKey: attachment.loopKey,
    role: attachment.role,
    vertices: attachment.loop?.vertexIndices || [],
  }));
  return restrictedTopologyDescriptor(meshOrGraph, part?.faceIndices, openings);
}

function topologyReferenceDescriptor(reference) {
  const evaluationReference = reference?.evaluationTopology
    || (Array.isArray(reference?.evaluationIndices)
      ? { ...reference, indices: reference.evaluationIndices }
      : reference);
  return restrictedTopologyDescriptor(
    evaluationReference,
    null,
    (evaluationReference?.openings || reference?.openings || []).map((opening) => ({
      edgeId: opening.edgeId,
      loopKey: opening.loopKey,
      role: opening.role,
      vertexIndices: opening.vertexIndices,
    })),
  );
}

function topologyDescriptorResiduals(
  source,
  reference,
  tolerance = 4,
  pathRatioTolerance = 1.25,
) {
  const defectResiduals = (target = null) => {
    const sourceKeyVertices = source.keyVertices;
    const requiredCharge = sourceKeyVertices.requiredCharge || 0;
    const targetKeyVertices = target?.keyVertices || {
      excessAbsoluteCharge: 0,
      interior: {
        positiveCount: requiredCharge > 0 ? Math.abs(requiredCharge) : 0,
        negativeCount: requiredCharge < 0 ? Math.abs(requiredCharge) : 0,
      },
      boundary: {},
    };
    const summaryValue = (descriptor, key) => (
      (descriptor.interior?.[key] || 0) + (descriptor.boundary?.[key] || 0)
    );
    const excessChargeDelta = Math.max(
      0,
      sourceKeyVertices.excessAbsoluteCharge || 0,
    );
    const defectVertexDelta = Math.max(
      0,
      summaryValue(sourceKeyVertices, 'positiveCount')
        + summaryValue(sourceKeyVertices, 'negativeCount')
        - summaryValue(targetKeyVertices, 'positiveCount')
        - summaryValue(targetKeyVertices, 'negativeCount'),
    );
    const largeDefectDelta = Math.max(
      0,
      summaryValue(sourceKeyVertices, 'largeDefectCount')
        - summaryValue(targetKeyVertices, 'largeDefectCount'),
    );
    const bounded = (value, scaleValue) => (
      value / Math.max(1e-8, value + scaleValue)
    );
    return {
      keyVertices: clamp01(
        bounded(excessChargeDelta, Math.max(3, tolerance * 3)) * 0.70
          + bounded(defectVertexDelta, Math.max(4, tolerance * 4)) * 0.20
          + bounded(largeDefectDelta, Math.max(2, tolerance * 2)) * 0.10,
      ),
      excessChargeDelta,
      defectVertexDelta,
      largeDefectDelta,
    };
  };
  if (!source) {
    return {
      rings: 0,
      keyVertices: null,
      paths: 0,
      excessChargeDelta: 0,
      defectVertexDelta: 0,
      largeDefectDelta: 0,
    };
  }
  const keyVertexComparison = defectResiduals(reference);
  if (!reference) {
    return {
      rings: 0,
      ...keyVertexComparison,
      paths: 0,
    };
  }
  const referenceRings = new Map(reference.rings.map((ring) => [ring.id, ring]));
  const ringDifferences = source.rings.map((ring) => {
    const target = referenceRings.get(ring.id);
    if (!target || target.role !== ring.role || target.loopKey !== ring.loopKey) return 1;
    return clamp01(
      Math.abs(ring.vertexCount - target.vertexCount)
        / Math.max(3, ring.vertexCount, target.vertexCount),
    );
  });
  if (source.rings.length !== reference.rings.length) ringDifferences.push(1);
  const referencePaths = new Map(reference.paths.map((path) => [path.id, path.value]));
  const pathResiduals = source.paths.map((path) => {
    const target = referencePaths.get(path.id);
    if (!Number.isFinite(target)) return 1;
    const logDifference = Math.abs(Math.log((path.value + 0.125) / (target + 0.125)));
    return clamp01(
      Math.max(0, logDifference - Math.log(Math.max(1, pathRatioTolerance)))
        / Math.log(4),
    );
  });
  if (source.paths.length !== reference.paths.length) pathResiduals.push(1);
  return {
    rings: mean(ringDifferences),
    ...keyVertexComparison,
    paths: mean(pathResiduals),
  };
}

function expectedInteriorCharges(inputEdges, outputEdges) {
  if (inputEdges === 0 && outputEdges === 0) return { positive: 12, negative: 0 };
  return {
    positive: inputEdges === 0 || outputEdges === 0 ? 6 : 0,
    negative: Math.max(0, outputEdges - 1) * 6,
  };
}

function allowedNegativeDefectVertices(inputEdges, outputEdges) {
  if (inputEdges === 0 && outputEdges === 0) return 2;
  if (inputEdges === 0) return Math.max(2, outputEdges * 2);
  if (inputEdges === 1 && outputEdges >= 1) return Math.max(2, outputEdges * 2);
  return 1;
}

export function fitTopologyPrimitivePart(meshOrGraph, part, options = {}) {
  const topology = part?.topology;
  if (!topology) {
    return {
      family: 'unknown',
      familyGroup: 'unknown',
      nearestFamily: 'unknown',
      accepted: false,
      topologyRejected: true,
      fitScore: 0,
      margin: 0,
      residual: 1,
      residuals: { contract: 1, tree: 1, manifold: 1, genus: 1, tips: 1, valence: 1 },
      parameters: {},
      candidates: [],
    };
  }
  const inputEdges = Math.max(0, Math.round(topology.inputEdgeCount || 0));
  const outputEdges = Math.max(0, Math.round(topology.outputEdgeCount || 0));
  const family = topologyPrimitiveFamily(inputEdges, outputEdges);
  const expectedLoops = inputEdges + outputEdges;
  const expectedEuler = 2 - expectedLoops;
  const manifoldDefects = (topology.overboundEdges || 0)
    + (topology.vertexLinkDefects || 0)
    + (topology.orientationDefects || 0)
    + (topology.curvatureChargeError || 0);
  const manifoldResidual = clamp01(manifoldDefects / 3
    + (topology.connectedComponents === 1 ? 0 : 1)
    + (topology.simpleBoundary ? 0 : 1)
    + (topology.referenceSupported === false ? 1 : 0));
  const treeResidual = topology.treeMapped
    && topology.boundaryLoopCount === expectedLoops
    && topology.expectedBoundaryLoopCount === expectedLoops ? 0 : 1;
  const genusResidual = clamp01(Math.abs(topology.genus || 0));
  const eulerResidual = clamp01(Math.abs((topology.eulerCharacteristic || 0) - expectedEuler) / 2);
  const tipResidual = clamp01((topology.unresolvedTipCount || 0) / 2);
  const familyResidual = family === 'unknown' ? 1 : 0;
  const contractResidual = clamp01(
    manifoldResidual * 0.30
    + treeResidual * 0.25
    + genusResidual * 0.15
    + eulerResidual * 0.15
    + tipResidual * 0.10
    + familyResidual * 0.05
  );
  const expectedCharges = expectedInteriorCharges(inputEdges, outputEdges);
  const positiveCharge = Math.max(0, topology.positiveInteriorCharge || 0);
  const negativeCharge = Math.max(0, topology.negativeInteriorCharge || 0);
  const positiveExcess = Math.max(0, positiveCharge - expectedCharges.positive);
  const negativeExcess = Math.max(0, negativeCharge - expectedCharges.negative);
  const topologyExcessCharge = 2 * Math.min(positiveExcess, negativeExcess);
  const allowedNegativeDefects = allowedNegativeDefectVertices(inputEdges, outputEdges);
  const negativeDefectExcess = Math.max(
    0,
    (topology.negativeInteriorDefectCount || 0) - allowedNegativeDefects,
  );
  const defectTolerance = Math.max(1, options.defectVertexTolerance ?? 4);
  const fallbackKeyVertexResidual = clamp01(
    (1 - Math.exp(-negativeDefectExcess / defectTolerance)) * 0.60
    + (1 - Math.exp(-topologyExcessCharge / (defectTolerance * 6))) * 0.40,
  );
  const sourceDescriptor = topologyPartDescriptor(meshOrGraph, part);
  const referenceDescriptor = options.reference
    ? topologyReferenceDescriptor(options.reference)
    : null;
  const descriptorResiduals = topologyDescriptorResiduals(
    sourceDescriptor,
    referenceDescriptor,
    defectTolerance,
    options.pathRatioTolerance ?? 1.25,
  );
  const keyVertexResidual = Number.isFinite(descriptorResiduals.keyVertices)
    ? descriptorResiduals.keyVertices
    : fallbackKeyVertexResidual;
  const matchedExcessCharge = Number.isFinite(descriptorResiduals.excessChargeDelta)
    ? descriptorResiduals.excessChargeDelta
    : topologyExcessCharge;
  const matchedDefectVertexExcess = Number.isFinite(descriptorResiduals.defectVertexDelta)
    ? descriptorResiduals.defectVertexDelta
    : negativeDefectExcess;
  const ringResidual = referenceDescriptor ? descriptorResiduals.rings : treeResidual;
  const pathResidual = referenceDescriptor ? descriptorResiduals.paths : 0;
  const branchResidual = clamp01(
    Math.abs((topology.tipCount || 0) - (topology.expectedTipCount || 0))
      / Math.max(1, (topology.expectedTipCount || 0) + 1),
  );
  const matchWeight = (value, fallback) => (
    Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : fallback
  );
  const requestedWeights = {
    rings: matchWeight(options.weights?.rings, 0.05),
    keyVertices: matchWeight(options.weights?.keyVertices, 0.55),
    paths: matchWeight(options.weights?.paths, 0.25),
    branches: matchWeight(options.weights?.branches, 0.15),
  };
  const weightTotal = Object.values(requestedWeights).reduce((sum, value) => sum + value, 0) || 1;
  const matchResidual = clamp01(
    ringResidual * requestedWeights.rings / weightTotal
    + keyVertexResidual * requestedWeights.keyVertices / weightTotal
    + pathResidual * requestedWeights.paths / weightTotal
    + branchResidual * requestedWeights.branches / weightTotal,
  );
  const combinatorialCleanliness = Math.exp(-2 * keyVertexResidual);
  const valenceResidual = keyVertexResidual;
  const residual = contractResidual > 0
    ? clamp01(contractResidual * 0.65 + matchResidual * 0.35)
    : matchResidual;
  const fitScore = round(Math.exp(-2.4 * residual));
  const accepted = family !== 'unknown'
    && contractResidual === 0
    && fitScore >= (options.minimumTopologyFitScore ?? 0.58);
  const parameters = {
    inputs: inputEdges,
    outputs: outputEdges,
    boundaryLoops: expectedLoops,
    genus: 0,
    eulerCharacteristic: expectedEuler,
    expectedPositiveCharge: expectedCharges.positive,
    expectedNegativeCharge: expectedCharges.negative,
    orientation: part.orientation || null,
    attachments: (part.attachments || []).map((attachment) => ({
      edgeId: attachment.edgeId,
      role: attachment.role,
      loopKey: attachment.loopKey,
    })),
  };
  return {
    family: accepted ? family : 'unknown',
    familyGroup: accepted ? family : 'unknown',
    nearestFamily: family,
    accepted,
    topologyRejected: contractResidual > 0,
    fitScore,
    margin: family === 'unknown' ? 0 : 1,
    residual: round(residual),
    residuals: {
      contract: round(contractResidual),
      tree: round(treeResidual),
      manifold: round(manifoldResidual),
      genus: round(genusResidual),
      euler: round(eulerResidual),
      tips: round(tipResidual),
      valence: round(valenceResidual),
      rings: round(ringResidual),
      keyVertices: round(keyVertexResidual),
      paths: round(pathResidual),
      branches: round(branchResidual),
      topologyExcessCharge: round(matchedExcessCharge),
      sourceExcessCharge: round(sourceDescriptor?.keyVertices?.excessAbsoluteCharge || 0),
      referenceExcessCharge: round(referenceDescriptor?.keyVertices?.excessAbsoluteCharge || 0),
      allowedNegativeDefects,
      negativeDefectExcess: matchedDefectVertexExcess,
      largeDefectExcess: descriptorResiduals.largeDefectDelta || 0,
      combinatorialCleanliness: round(combinatorialCleanliness),
    },
    descriptor: sourceDescriptor,
    referenceDescriptor,
    parameters,
    frame: part.orientation || null,
    candidates: family === 'unknown' ? [] : [{ family, fitScore, residual: round(residual) }],
  };
}

function triangleArea(mesh, faceIndex) {
  const [a, b, c] = mesh.faces[faceIndex].map((index) => mesh.nodes[index]).map((node) => [node.x, node.y, node.z]);
  return magnitude(cross(sub(b, a), sub(c, a))) * 0.5;
}

function descriptorDistance(left, right) {
  if (left.familyGroup !== right.familyGroup || left.familyGroup === 'unknown') return 1;
  const l = left.frame?.extents || [1, 1, 1];
  const r = right.frame?.extents || [1, 1, 1];
  const ln = l.map((value) => value / Math.max(EPSILON, l[0]));
  const rn = r.map((value) => value / Math.max(EPSILON, r[0]));
  return clamp01(mean(ln.map((value, index) => Math.abs(Math.log((value + EPSILON) / (rn[index] + EPSILON))))) / 1.5
    + Math.abs(left.fitScore - right.fitScore) * 0.25);
}

function nearestCloudScore(points, transformed, scaleValue) {
  return clamp01(1 - directedCloudDistance(transformed, points, 0.8) / Math.max(EPSILON, scaleValue));
}

function detectSymmetry(mesh, parts, wholeFrame) {
  const points = sampleEvenly(mesh.nodes.map((node) => wholeFrame.axes.map((axis) => dot(sub([node.x, node.y, node.z], wholeFrame.center), axis))), 128);
  const scaleValue = Math.max(...wholeFrame.extents);
  const reflectionX = nearestCloudScore(points, points.map((point) => [point[0], -point[1], point[2]]), scaleValue);
  const reflectionZ = nearestCloudScore(points, points.map((point) => [point[0], point[1], -point[2]]), scaleValue);
  const bilateral = Math.max(reflectionX, reflectionZ);
  let rotationalOrder = 1;
  let rotationalScore = 0;
  for (let order = 2; order <= 12; order++) {
    const angle = Math.PI * 2 / order;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const rotated = points.map((point) => [
      point[0],
      point[1] * cosine - point[2] * sine,
      point[1] * sine + point[2] * cosine,
    ]);
    const score = nearestCloudScore(points, rotated, scaleValue);
    if (score > rotationalScore + 0.005) {
      rotationalScore = score;
      rotationalOrder = order;
    }
  }
  const terminals = parts.filter((part) => part.kind === 'terminal');
  const siblingPairs = [];
  for (let left = 0; left < terminals.length; left++) {
    for (let right = left + 1; right < terminals.length; right++) {
      siblingPairs.push(1 - descriptorDistance(terminals[left], terminals[right]));
    }
  }
  const siblingSimilarity = siblingPairs.length ? mean(siblingPairs) : 0;
  let symmetryClass = 'none';
  if (rotationalScore >= 0.75 && rotationalOrder >= 2) {
    symmetryClass = bilateral >= 0.75 ? `D${rotationalOrder}` : `C${rotationalOrder}`;
  } else if (bilateral >= 0.75) {
    symmetryClass = 'bilateral';
  }
  const mappingCoverage = clamp01(Math.max(bilateral, rotationalScore));
  return {
    class: symmetryClass,
    score: round(clamp01(mappingCoverage * 0.75 + siblingSimilarity * 0.25)),
    bilateralScore: round(bilateral),
    rotationalOrder,
    rotationalScore: round(rotationalScore),
    mappingCoverage: round(mappingCoverage),
    siblingSimilarity: round(siblingSimilarity),
  };
}

function repetitionScore(parts) {
  const terminals = parts.filter((part) => part.kind === 'terminal');
  if (terminals.length < 2) return { evidence: false, score: 0, pairs: 0 };
  const similarities = [];
  for (let left = 0; left < terminals.length; left++) {
    for (let right = left + 1; right < terminals.length; right++) {
      similarities.push(1 - descriptorDistance(terminals[left], terminals[right]));
    }
  }
  return {
    evidence: true,
    score: round(mean(similarities)),
    pairs: similarities.length,
  };
}

function interfaceScore(mesh, parts) {
  const facePart = Array(mesh.faces.length).fill(-1);
  for (let partIndex = 0; partIndex < parts.length; partIndex++) {
    for (const face of parts[partIndex].faceIndices) facePart[face] = partIndex;
  }
  const seamLengths = [];
  for (const [key, incidents] of mesh.edgeFaces) {
    if (incidents.length !== 2 || facePart[incidents[0].face] === facePart[incidents[1].face]) continue;
    const [a, b] = key.split(':').map(Number);
    const left = mesh.nodes[a];
    const right = mesh.nodes[b];
    seamLengths.push(Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z));
  }
  if (!seamLengths.length) return 1;
  const average = mean(seamLengths);
  const deviation = Math.sqrt(mean(seamLengths.map((value) => (value - average) ** 2)));
  return round(Math.exp(-deviation / Math.max(EPSILON, average)));
}

function modalFamily(parts, kind) {
  const counts = new Map();
  for (const part of parts.filter((candidate) => candidate.kind === kind && candidate.accepted)) {
    counts.set(part.familyGroup, (counts.get(part.familyGroup) || 0) + part.area);
  }
  return [...counts].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0]?.[0] || 'unknown';
}

function aspectClass(frame) {
  const ratio = frame.extents[0] / Math.max(EPSILON, frame.extents[1]);
  if (ratio < 1.25) return 'compact';
  if (ratio <= 2.5) return 'medium';
  return 'elongated';
}

function publicPart(part) {
  return {
    id: String(part.id),
    regionId: part.regionId ?? part.id,
    parentId: part.parentId === null ? null : String(part.parentId),
    childIds: (part.childIds || []).map(String),
    kind: part.kind,
    segmentIndex: part.segmentIndex ?? 0,
    family: part.family,
    familyGroup: part.familyGroup,
    nearestFamily: part.nearestFamily,
    accepted: part.accepted,
    topologyRejected: part.topologyRejected === true,
    fitScore: part.fitScore,
    margin: part.margin,
    residual: part.residual,
    residuals: part.residuals,
    descriptor: part.descriptor,
    referenceDescriptor: part.referenceDescriptor,
    referenceGenerationError: part.referenceGenerationError,
    parameters: part.parameters,
    area: round(part.area),
    faceCount: part.faceIndices.length,
    vertexCount: part.vertexIndices.length,
    topology: part.topology,
    attachments: part.attachments,
    orientation: part.orientation,
    separation: part.separation,
    frame: part.frame,
    candidates: part.candidates,
    geometryFit: part.geometryFit,
    referenceFit: part.referenceFit,
    topologyReference: part.topologyReference,
  };
}

function compactTopologyReference(reference) {
  return {
    family: reference.family,
    sourceFaceCount: reference.sourceFaceCount,
    sourceVertexCount: reference.sourceVertexCount,
    densityRatio: round(reference.densityRatio),
    samplingTopology: reference.samplingTopology,
    refinementScheme: reference.refinementScheme,
    boundaryScheme: reference.boundaryScheme,
    connectivitySource: reference.connectivitySource,
    openingDirectionCanonicalBlend: reference.openingDirectionCanonicalBlend,
    connectivityOptimization: reference.connectivityOptimization,
    topologyQuality: reference.topologyQuality,
    evaluationTopologyQuality: reference.evaluationTopologyQuality,
    canonicalForm: reference.canonicalForm,
    embeddingProfile: reference.embeddingProfile,
    junctionArmScale: reference.junctionArmScale,
    embeddingSource: reference.embeddingSource,
    anchorMethod: reference.anchorMethod,
    shapeFamily: reference.shapeFamily,
    shapeParameters: reference.shapeParameters,
    shapeFit: reference.shapeFit,
    nodes: reference.nodes.map((node) => [
      round(node.x),
      round(node.y),
      round(node.z),
    ]),
    indices: reference.indices,
    openings: reference.openings.map((opening, index) => ({
      id: `${opening.role}-${index}`,
      role: opening.role,
      edgeId: opening.edgeId,
      loopKey: opening.loopKey,
      sourceVertexCount: opening.sourceVertexCount,
      vertexIndices: opening.vertexIndices,
      direction: opening.direction,
    })),
  };
}

export function analyzeMorphology(graph, options = {}) {
  const mesh = buildSurfaceMesh(graph);
  const integrity = validateSurfaceTopology(mesh, {
    minimumVertices: options.minimumVertices ?? 500,
    maximumVertices: options.maximumVertices ?? 850,
    minimumSurfaceCoverage: options.minimumSurfaceCoverage ?? 0.995,
  });
  const geometry = options.geometryValidation === false
    ? null
    : validateSurfaceGeometry(mesh, {
      checkIntersections: options.checkIntersections === true,
      minimumEdgeRatio: options.minimumEdgeRatio,
      maximumEdgeRatio: options.maximumEdgeRatio,
    });
  const decomposition = segmentSurfaceParts(mesh, options.segmentation);
  const parts = decomposition.regions.map((part) => {
    const geometryFit = options.geometryDiagnostics === false
      ? null
      : fitPrimitivePart(mesh, part, options.fit);
    const preliminaryTopologyFit = fitTopologyPrimitivePart(mesh, part, options.topologyFit);
    const referenceFit = fitReferencePrimitivePart(
      mesh,
      part,
      preliminaryTopologyFit,
      geometryFit,
      options.referenceFit,
    );
    let generatedReference = null;
    let referenceGenerationError = null;
    if (options.includeTopologyReference !== false) {
      try {
        generatedReference = generateTopologyPartReference(
          mesh,
          part,
          preliminaryTopologyFit.nearestFamily,
          preliminaryTopologyFit.parameters,
          referenceFit,
        );
      } catch (error) {
        referenceGenerationError = error instanceof Error ? error.message : String(error);
      }
    }
    let topologyFit = generatedReference
      ? fitTopologyPrimitivePart(mesh, part, {
          ...options.topologyFit,
          reference: generatedReference,
        })
      : preliminaryTopologyFit;
    if (referenceGenerationError) {
      topologyFit = {
        ...topologyFit,
        family: 'unknown',
        familyGroup: 'unknown',
        accepted: false,
        fitScore: 0,
        residual: 1,
        residuals: { ...topologyFit.residuals, reference: 1 },
        referenceGenerationError,
      };
    }
    const topologyReference = generatedReference
      ? compactTopologyReference(generatedReference)
      : null;
    return {
      ...part,
      ...topologyFit,
      topologyReference,
      referenceFit,
      geometryFit: geometryFit ? {
        family: geometryFit.family,
        familyGroup: geometryFit.familyGroup,
        nearestFamily: geometryFit.nearestFamily,
        accepted: geometryFit.accepted,
        fitScore: geometryFit.fitScore,
        margin: geometryFit.margin,
        residual: geometryFit.residual,
        residuals: geometryFit.residuals,
        parameters: geometryFit.parameters,
      } : null,
      area: part.faceIndices.reduce((sum, face) => sum + triangleArea(mesh, face), 0),
    };
  });
  const totalArea = parts.reduce((sum, part) => sum + part.area, 0);
  const classified = parts.filter((part) => part.accepted);
  const classifiedArea = classified.reduce((sum, part) => sum + part.area, 0);
  const classifiedAreaRatio = classifiedArea / Math.max(EPSILON, totalArea);
  const weightedFit = classifiedArea
    ? classified.reduce((sum, part) => sum + part.fitScore * part.area, 0) / classifiedArea
    : 0;
  const lowerQuartile = weightedQuantile(
    classified.map((part) => ({ value: part.fitScore, weight: part.area })),
    0.25,
  );
  const canonicality = clamp01(classifiedAreaRatio * (0.7 * weightedFit + 0.3 * lowerQuartile));
  const potentialCanonicality = parts.reduce((sum, part) => (
    sum + part.fitScore * part.area
  ), 0) / Math.max(EPSILON, totalArea);
  const treeMapping = parts.reduce((sum, part) => (
    sum + (part.topology?.treeMapped ? 1 : 0) * part.area
  ), 0) / Math.max(EPSILON, totalArea);
  const branching = persistentBranchingMetrics(decomposition, options.fitness);
  const cutRings = cutRingDiameterMetrics(parts, options.fitness);
  const valenceCleanliness = parts.reduce((sum, part) => (
    sum + (part.residuals?.combinatorialCleanliness || 0) * part.area
  ), 0) / Math.max(EPSILON, totalArea);
  const wholeFrame = principalFrame(mesh.nodes.map((node) => [node.x, node.y, node.z]));
  const symmetry = detectSymmetry(mesh, parts, wholeFrame);
  const repetition = repetitionScore(parts);
  const interfaces = interfaceScore(mesh, parts);
  const convergence = clamp01(options.convergence ?? 1);
  const weakPartRobustness = weightedQuantile(
    parts.map((part) => ({ value: part.fitScore, weight: part.area })),
    0.25,
  );
  const minimumPartFit = options.topologyFit?.minimumTopologyFitScore ?? 0.58;
  const softCoverageStart = Math.max(0, minimumPartFit - 0.25);
  const selectionCoverage = parts.reduce((sum, part) => {
    const linear = clamp01(
      (part.fitScore - softCoverageStart)
        / Math.max(EPSILON, minimumPartFit - softCoverageStart),
    );
    return sum + smoothstep01(linear) * part.area;
  }, 0) / Math.max(EPSILON, totalArea);
  const fitnessWeight = (value, fallback) => (
    Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : fallback
  );
  const requestedFitnessWeights = {
    partSimilarity: fitnessWeight(options.fitness?.weights?.partSimilarity, 0.30),
    weakPartRobustness: fitnessWeight(options.fitness?.weights?.weakPartRobustness, 0.10),
    classifiedCoverage: fitnessWeight(options.fitness?.weights?.classifiedCoverage, 0.10),
    treeMapping: fitnessWeight(options.fitness?.weights?.treeMapping, 0.10),
    branchingSimplicity: fitnessWeight(options.fitness?.weights?.branchingSimplicity, 0.20),
    cutRingThickness: fitnessWeight(options.fitness?.weights?.cutRingThickness, 0.20),
  };
  const fitnessWeightTotal = Object.values(requestedFitnessWeights)
    .reduce((sum, value) => sum + value, 0) || 1;
  const topologyFitness = clamp01(
    potentialCanonicality * requestedFitnessWeights.partSimilarity / fitnessWeightTotal
    + weakPartRobustness * requestedFitnessWeights.weakPartRobustness / fitnessWeightTotal
    + selectionCoverage * requestedFitnessWeights.classifiedCoverage / fitnessWeightTotal
    + treeMapping * requestedFitnessWeights.treeMapping / fitnessWeightTotal
    + branching.score * requestedFitnessWeights.branchingSimplicity / fitnessWeightTotal
    + cutRings.score * requestedFitnessWeights.cutRingThickness / fitnessWeightTotal,
  );
  const quality = 100 * topologyFitness;
  const selectionQuality = quality;
  const terminalCount = decomposition.retainedTerminals;
  const terminalBucket = terminalCount >= 9 ? '9+' : String(terminalCount);
  const bodyFamily = modalFamily(parts, 'body');
  const terminalFamily = modalFamily(parts, 'terminal');
  const maximumOutputDegree = Math.max(0, ...parts.map((part) => part.topology?.outputEdgeCount || 0));
  const niche = {
    bodyFamily,
    terminalFamily,
    terminalCount: terminalBucket,
    treeDepth: decomposition.tree.maximumDepth >= 5 ? '5+' : String(decomposition.tree.maximumDepth),
    branching: maximumOutputDegree >= 4 ? '4+'
      : maximumOutputDegree === 3 ? 'ternary'
        : maximumOutputDegree === 2 ? 'binary'
          : 'linear',
  };
  const facePart = Array(mesh.faces.length).fill(-1);
  parts.forEach((part, partIndex) => part.faceIndices.forEach((face) => { facePart[face] = partIndex; }));
  const orderedFacePartIds = canonicalFaceOrder(mesh).map(({ index }) => facePart[index]);
  const partIndexById = new Map(parts.map((part, index) => [String(part.id), index]));
  const overlayTreeEdges = decomposition.tree.edges.map((edge) => {
    const parentPartIndex = partIndexById.get(String(edge.parentId));
    const childPartIndex = partIndexById.get(String(edge.childId));
    const parent = parts[parentPartIndex];
    const attachment = parent?.attachments.find((candidate) => candidate.edgeId === edge.id);
    return {
      id: edge.id,
      parentPartIndex,
      childPartIndex,
      loopKey: edge.loopKey,
      loopVertexIds: attachment?.loop?.vertexIds || [],
    };
  }).filter((edge) => Number.isInteger(edge.parentPartIndex) && Number.isInteger(edge.childPartIndex));
  const hardEligible = integrity.eligible;
  const minimumPromotionArea = options.fitness?.minimumPromotionClassifiedAreaRatio
    ?? options.minimumPromotionClassifiedAreaRatio
    ?? 0.10;
  const minimumArchiveArea = options.fitness?.minimumArchiveClassifiedAreaRatio
    ?? options.minimumArchiveClassifiedAreaRatio
    ?? 0.75;
  const minimumArchiveCanonicality = options.fitness?.minimumArchiveCanonicality
    ?? options.minimumArchiveCanonicality
    ?? 0.18;
  const promotionEligible = hardEligible
    && classified.length > 0
    && classifiedAreaRatio >= minimumPromotionArea;
  const archiveEligible = promotionEligible
    && classifiedAreaRatio >= minimumArchiveArea
    && canonicality >= minimumArchiveCanonicality;
  const morphologyReasons = [];
  if (!classified.length) morphologyReasons.push('no-canonical-topology-parts');
  else if (classifiedAreaRatio < minimumArchiveArea) morphologyReasons.push('insufficient-canonical-topology-area');
  if (classified.length && canonicality < minimumArchiveCanonicality) morphologyReasons.push('weak-topology-fit');
  return {
    version: 11,
    integrity: {
      ...integrity,
      mesh: undefined,
      geometry,
      hardEligible,
      promotionEligible,
      archiveEligible,
      reasons: [...integrity.reasons, ...morphologyReasons],
    },
    scores: {
      quality: round(hardEligible ? quality : 0),
      selectionQuality: round(hardEligible ? selectionQuality : 0),
      fitness: round(topologyFitness),
      canonicality: round(canonicality),
      topologyCanonicality: round(canonicality),
      potentialCanonicality: round(potentialCanonicality),
      classifiedAreaRatio: round(classifiedAreaRatio),
      selectionCoverage: round(selectionCoverage),
      areaWeightedFit: round(weightedFit),
      lowerQuartileFit: round(lowerQuartile),
      weakPartRobustness: round(weakPartRobustness),
      treeMapping: round(treeMapping),
      branchingSimplicity: round(branching.score),
      qualifiedTipCount: branching.qualifiedTips,
      excessBranchCount: branching.excessBranches,
      cutRingThickness: round(cutRings.score),
      cutRingCount: cutRings.count,
      minimumCutRingDiameter: round(cutRings.minimum),
      lowerQuartileCutRingDiameter: round(cutRings.lowerQuartile),
      meanCutRingDiameter: round(cutRings.mean),
      valenceCleanliness: round(valenceCleanliness),
      combinatorialCleanliness: round(valenceCleanliness),
      interface: interfaces,
      convergence: round(convergence),
      symmetry: symmetry.score,
      repetition: repetition.score,
    },
    niche,
    symmetry,
    repetition,
    decomposition: {
      maximumDistance: decomposition.maximumDistance,
      developmentSource: decomposition.developmentSource,
      developmentSpan: decomposition.developmentSpan,
      terminalCandidates: decomposition.terminalCandidates,
      persistentTipCandidates: decomposition.persistentTipCandidates,
      prunedPersistentTips: decomposition.prunedPersistentTips,
      unsupportedPersistentTips: decomposition.unsupportedPersistentTips,
      maximumPersistentTips: decomposition.maximumPersistentTips,
      rawTerminalCandidates: decomposition.rawTerminalCandidates,
      minimumTipPersistence: decomposition.minimumTipPersistence,
      minimumTipFaces: decomposition.minimumTipFaces,
      minimumTipArea: decomposition.minimumTipArea,
      contoursTested: decomposition.contoursTested,
      simpleLoopContours: decomposition.simpleLoopContours,
      unsupportedLoopContours: decomposition.unsupportedLoopContours,
      branchyContoursAccepted: decomposition.branchyContoursAccepted,
      branchyContoursRejected: decomposition.branchyContoursRejected,
      tiplessContoursRejected: decomposition.tiplessContoursRejected,
      neckCandidates: decomposition.neckCandidates,
      balancingCandidates: decomposition.balancingCandidates,
      contourBranches: decomposition.contourBranches,
      initiallySelectedNecks: decomposition.initiallySelectedNecks,
      acceptedNecks: decomposition.acceptedNecks,
      serialNeckCandidates: decomposition.serialNeckCandidates,
      supportedSerialNecks: decomposition.supportedSerialNecks,
      compatibleSerialNecks: decomposition.compatibleSerialNecks,
      acceptedSerialNecks: decomposition.acceptedSerialNecks,
      rejectedSerialNecks: decomposition.rejectedSerialNecks,
      balancingCuts: decomposition.balancingCuts,
      acceptedCuts: decomposition.acceptedCuts,
      minimumPartFaces: decomposition.minimumPartFaces,
      minimumRootFaces: decomposition.minimumRootFaces,
      minimumPartArea: decomposition.minimumPartArea,
      minimumRootArea: decomposition.minimumRootArea,
      minimumCutConfidence: decomposition.minimumCutConfidence,
      maximumPartFaceRatio: decomposition.maximumPartFaceRatio,
      maximumPartAreaRatio: decomposition.maximumPartAreaRatio,
      largestPartFaceRatio: decomposition.largestPartFaceRatio,
      largestPartAreaRatio: decomposition.largestPartAreaRatio,
      oversizedParts: decomposition.oversizedParts,
      retainedTerminals: decomposition.retainedTerminals,
      partCount: parts.length,
      tree: decomposition.tree,
    },
    parts: parts.map(publicPart),
    overlay: {
      topologySignature: topologySignature(mesh),
      facePartIds: orderedFacePartIds,
      treeEdges: overlayTreeEdges,
    },
    _parts: parts,
    _frame: wholeFrame,
  };
}

export function developmentalConvergence(analyses) {
  const usable = analyses.filter(Boolean);
  if (usable.length < 2) return 1;
  const values = usable.map((analysis) => analysis.scores.canonicality);
  const improvements = values.slice(1).map((value, index) => value - values[index]);
  const monotonic = improvements.filter((value) => value >= -0.04).length / Math.max(1, improvements.length);
  const final = usable[usable.length - 1];
  const stable = usable.slice(-3).filter((analysis) => (
    analysis.niche.bodyFamily === final.niche.bodyFamily
    && analysis.niche.terminalFamily === final.niche.terminalFamily
  )).length / Math.min(3, usable.length);
  const gain = clamp01(0.5 + (values.at(-1) - values[0]) * 1.5);
  return round(monotonic * 0.45 + stable * 0.35 + gain * 0.20);
}

export function morphologyNicheKey(morphology) {
  const niche = morphology?.niche || {};
  return [niche.bodyFamily, niche.terminalFamily, niche.terminalCount, niche.treeDepth, niche.branching].join('/');
}

export function compactMorphology(morphology, includeOverlay = false) {
  if (!morphology) return null;
  return {
    version: morphology.version,
    integrity: morphology.integrity,
    scores: morphology.scores,
    niche: morphology.niche,
    symmetry: morphology.symmetry,
    repetition: morphology.repetition,
    decomposition: morphology.decomposition,
    parts: morphology.parts,
    ...(includeOverlay ? { overlay: morphology.overlay } : {}),
  };
}
