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
  samplePrimitiveSurface,
} from './primitive-library.mjs';

const EPSILON = 1e-9;
const PROFILE_FAMILIES = ['ellipsoid', 'cone', 'cylinder', 'capsule', 'petal', 'platonic'];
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

function profileModelResidual(family, profile, flatness) {
  const values = normalizedProfile(profile);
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
    return values[Math.max(0, Math.min(values.length - 1, Math.round(t * (values.length - 1))))].radius;
  });
  let residual = mean(values.map((value, index) => Math.abs(value.radius - target[index])));
  if (family === 'petal') residual = residual * 0.75 + Math.min(1, flatness / 0.35) * 0.25;
  if (PLATONIC_FAMILIES.has(family)) residual *= 0.6;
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
  const normalResidual = PLATONIC_FAMILIES.has(family)
    ? clamp01(Math.abs(normalClusters.count - expectedClusters) / Math.max(3, expectedClusters) + (1 - normalClusters.coverage) * 0.35)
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
  const candidates = PRIMITIVE_FAMILIES.map((family) => fitFamily(mesh, faceIndices, points, family, options))
    .sort((left, right) => right.fitScore - left.fitScore || left.family.localeCompare(right.family));
  const best = candidates[0];
  const margin = best.fitScore - (candidates[1]?.fitScore || 0);
  const accepted = best.fitScore >= (options.minimumFitScore ?? 0.55)
    && margin >= (options.minimumFitMargin ?? 0.03);
  return {
    ...(accepted ? best : {
      family: 'unknown',
      familyGroup: 'unknown',
      parameters: {},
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

function bandWidth(mesh, band, axisFrame) {
  const points = band.vertexIndices.map((index) => mesh.nodes[index]).map((node) => [node.x, node.y, node.z]);
  if (!points.length) return { radius: 0, flatness: 1 };
  const local = points.map((point) => axisFrame.axes.map((axis) => dot(sub(point, axisFrame.center), axis)));
  const radius = Math.sqrt(mean(local.map((point) => point[1] ** 2 + point[2] ** 2)));
  const width = Math.sqrt(mean(local.map((point) => point[1] ** 2)));
  const thickness = Math.sqrt(mean(local.map((point) => point[2] ** 2)));
  return { radius, flatness: thickness / Math.max(EPSILON, width) };
}

function cheapIntervalFit(descriptors, start, end) {
  const interval = descriptors.slice(start, end);
  const maximum = Math.max(EPSILON, ...interval.map((item) => item.radius));
  const profile = interval.map((item, index) => ({
    t: (index + 0.5) / interval.length,
    radius: item.radius / maximum,
  }));
  const flatness = mean(interval.map((item) => item.flatness));
  return PROFILE_FAMILIES.map((family) => {
    const residual = family === 'platonic'
      ? clamp01(mean(profile.slice(1).map((item, index) => Math.abs(item.radius - profile[index].radius))) * 0.55 + 0.18)
      : profileModelResidual(family, profile, flatness);
    return { family, residual };
  }).sort((left, right) => left.residual - right.residual)[0];
}

function splitRegionWithDynamicProgramming(mesh, region, options = {}) {
  const bands = region.bands || [];
  if (bands.length < (options.minimumSegmentBands ?? 3)) return [{ ...region }];
  const points = region.vertexIndices.map((index) => mesh.nodes[index]).map((node) => [node.x, node.y, node.z]);
  const frame = principalFrame(points);
  const descriptors = bands.map((band) => bandWidth(mesh, band, frame));
  const minimumBands = options.minimumSegmentBands ?? 3;
  const maximumParts = Math.min(options.maximumSegmentsPerArc ?? 4, Math.floor(bands.length / minimumBands));
  const penalty = options.segmentPenalty ?? 0.08;
  const unknownResidual = options.unknownResidual ?? 0.60;
  const intervalCache = new Map();
  const interval = (start, end) => {
    const key = `${start}:${end}`;
    if (!intervalCache.has(key)) {
      const fit = cheapIntervalFit(descriptors, start, end);
      intervalCache.set(key, fit.residual <= unknownResidual ? fit : { family: 'unknown', residual: unknownResidual });
    }
    return intervalCache.get(key);
  };
  const dp = Array.from({ length: maximumParts + 1 }, () => Array(bands.length + 1).fill(null));
  dp[0][0] = { cost: 0, cuts: [] };
  for (let parts = 1; parts <= maximumParts; parts++) {
    for (let end = parts * minimumBands; end <= bands.length; end++) {
      for (let start = (parts - 1) * minimumBands; start <= end - minimumBands; start++) {
        const previous = dp[parts - 1][start];
        if (!previous) continue;
        const fit = interval(start, end);
        const cost = previous.cost + fit.residual + (parts > 1 ? penalty : 0);
        if (!dp[parts][end] || cost < dp[parts][end].cost) {
          dp[parts][end] = { cost, cuts: [...previous.cuts, { start, end, family: fit.family }] };
        }
      }
    }
  }
  const best = Array.from({ length: maximumParts }, (_, index) => dp[index + 1][bands.length])
    .filter(Boolean)
    .sort((left, right) => left.cost - right.cost)[0];
  if (!best) return [{ ...region }];
  return best.cuts.map((segment, index) => {
    const segmentBands = bands.slice(segment.start, segment.end);
    const faceIndices = [...new Set(segmentBands.flatMap((band) => band.faceIndices))];
    return {
      ...region,
      id: `${region.id}.${index}`,
      regionId: region.id,
      segmentIndex: index,
      profileFamily: segment.family,
      bands: segmentBands,
      faceIndices,
      vertexIndices: [...new Set(faceIndices.flatMap((face) => mesh.faces[face]))],
    };
  });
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
    kind: part.kind,
    segmentIndex: part.segmentIndex ?? 0,
    family: part.family,
    familyGroup: part.familyGroup,
    nearestFamily: part.nearestFamily,
    accepted: part.accepted,
    fitScore: part.fitScore,
    margin: part.margin,
    residual: part.residual,
    residuals: part.residuals,
    parameters: part.parameters,
    area: round(part.area),
    faceCount: part.faceIndices.length,
    vertexCount: part.vertexIndices.length,
    frame: part.frame,
    candidates: part.candidates,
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
  const segmented = decomposition.regions.flatMap((region) => splitRegionWithDynamicProgramming(mesh, region, options.segmentation));
  const parts = segmented.map((part) => {
    const fit = fitPrimitivePart(mesh, part, options.fit);
    return {
      ...part,
      ...fit,
      area: part.faceIndices.reduce((sum, face) => sum + triangleArea(mesh, face), 0),
    };
  });
  const bodyPart = parts.find((part) => part.kind === 'body');
  if (bodyPart) {
    for (const part of parts) if (part.kind === 'terminal') part.parentId = bodyPart.id;
  }
  const totalArea = parts.reduce((sum, part) => sum + part.area, 0);
  const classified = parts.filter((part) => part.accepted);
  const classifiedArea = classified.reduce((sum, part) => sum + part.area, 0);
  const classifiedAreaRatio = classifiedArea / Math.max(EPSILON, totalArea);
  const weightedFit = classifiedArea
    ? classified.reduce((sum, part) => sum + part.fitScore * part.area, 0) / classifiedArea
    : 0;
  const lowerQuartile = quantile(classified.map((part) => part.fitScore), 0.25);
  const canonicality = clamp01(classifiedAreaRatio * (0.7 * weightedFit + 0.3 * lowerQuartile));
  const wholeFrame = principalFrame(mesh.nodes.map((node) => [node.x, node.y, node.z]));
  const symmetry = detectSymmetry(mesh, parts, wholeFrame);
  const repetition = repetitionScore(parts);
  const interfaces = interfaceScore(mesh, parts);
  const convergence = clamp01(options.convergence ?? 1);
  const convergenceWeight = clamp01(options.convergenceWeight ?? 0.25);
  const symmetryWeight = clamp01(options.symmetryWeight ?? 0.30);
  const repetitionWeight = clamp01(options.repetitionWeight ?? 0.20);
  const quality = 100 * canonicality
    * (0.75 + 0.25 * interfaces)
    * (1 - convergenceWeight + convergenceWeight * convergence)
    * (1 - symmetryWeight + symmetryWeight * symmetry.score)
    * (repetition.evidence ? 1 - repetitionWeight + repetitionWeight * repetition.score : 1);
  const terminalCount = decomposition.retainedTerminals;
  const terminalBucket = terminalCount >= 9 ? '9+' : String(terminalCount);
  const bodyFamily = modalFamily(parts, 'body');
  const terminalFamily = modalFamily(parts, 'terminal');
  const niche = {
    bodyFamily,
    terminalFamily,
    terminalCount: terminalBucket,
    symmetry: symmetry.class,
    aspect: aspectClass(wholeFrame),
  };
  const facePart = Array(mesh.faces.length).fill(-1);
  parts.forEach((part, partIndex) => part.faceIndices.forEach((face) => { facePart[face] = partIndex; }));
  const orderedFacePartIds = canonicalFaceOrder(mesh).map(({ index }) => facePart[index]);
  const hardEligible = integrity.eligible && (geometry?.eligible ?? true);
  return {
    version: 1,
    integrity: {
      ...integrity,
      mesh: undefined,
      geometry,
      hardEligible,
      reasons: [...integrity.reasons, ...(geometry?.reasons || [])],
    },
    scores: {
      quality: round(hardEligible ? quality : 0),
      canonicality: round(canonicality),
      classifiedAreaRatio: round(classifiedAreaRatio),
      areaWeightedFit: round(weightedFit),
      lowerQuartileFit: round(lowerQuartile),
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
      persistenceThreshold: decomposition.persistenceThreshold,
      terminalCandidates: decomposition.terminalCandidates,
      retainedTerminals: decomposition.retainedTerminals,
      partCount: parts.length,
    },
    parts: parts.map(publicPart),
    overlay: {
      topologySignature: topologySignature(mesh),
      facePartIds: orderedFacePartIds,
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
  return [niche.bodyFamily, niche.terminalFamily, niche.terminalCount, niche.symmetry, niche.aspect].join('/');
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
