import { PHYSICS_CONFIG } from './physicsConfig.js';
import { constrainEdgeLengths } from './edgeConstraints.js';
import { separateVertices } from './vertexSeparation.js';

function finiteOr(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function isFixed(node) {
  return !node || node.fx !== undefined || node.fy !== undefined || node.fz !== undefined;
}

function endpointIndex(endpoint, indexById, numericEndpoints) {
  if (Number.isInteger(endpoint)) {
    return numericEndpoints === 'index' ? endpoint : indexById.get(endpoint) ?? endpoint;
  }
  if (typeof endpoint === 'string') return indexById.get(endpoint) ?? -1;
  if (!endpoint || typeof endpoint !== 'object') return -1;
  if (Number.isInteger(endpoint.index)) return endpoint.index;
  return indexById.get(endpoint.id) ?? -1;
}

function pairCode(a, b, stride) {
  return a < b ? a * stride + b : b * stride + a;
}

function linkedIndexPairs(nodes, links, numericEndpoints) {
  const indexById = new Map(nodes.map((node, index) => [node.id ?? index, index]));
  const stride = nodes.length;
  const pairs = new Set();
  for (const link of links || []) {
    const sourceIndex = endpointIndex(link.source, indexById, numericEndpoints);
    const targetIndex = endpointIndex(link.target, indexById, numericEndpoints);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) continue;
    pairs.add(pairCode(sourceIndex, targetIndex, stride));
  }
  return pairs;
}

function captureKinematics(nodes) {
  return nodes.map((node) => ({
    x: finiteOr(node?.x),
    y: finiteOr(node?.y),
    z: finiteOr(node?.z),
    vx: finiteOr(node?.vx),
    vy: finiteOr(node?.vy),
    vz: finiteOr(node?.vz),
  }));
}

function clampVelocity(node, maxVelocity) {
  if (!Number.isFinite(maxVelocity) || maxVelocity <= 0) return;
  const speed = Math.hypot(finiteOr(node.vx), finiteOr(node.vy), finiteOr(node.vz));
  if (speed <= maxVelocity || speed <= 1e-9) return;
  const scale = maxVelocity / speed;
  node.vx *= scale;
  node.vy *= scale;
  node.vz *= scale;
}

function reconcileProjectionVelocities(nodes, before, velocityProjection, velocityDamping, maxVelocity) {
  const projection = Number.isFinite(velocityProjection) ? velocityProjection : 1;
  const damping = Number.isFinite(velocityDamping) ? velocityDamping : 1;

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const previous = before[i];
    if (!node || !previous) continue;

    if (isFixed(node)) {
      node.vx = 0;
      node.vy = 0;
      node.vz = 0;
      continue;
    }

    const dx = finiteOr(node.x) - previous.x;
    const dy = finiteOr(node.y) - previous.y;
    const dz = finiteOr(node.z) - previous.z;
    if (Math.hypot(dx, dy, dz) <= PHYSICS_CONFIG.edgeConstraintTolerance) continue;

    node.vx = (previous.vx + dx * projection) * damping;
    node.vy = (previous.vy + dy * projection) * damping;
    node.vz = (previous.vz + dz * projection) * damping;
    clampVelocity(node, maxVelocity);
  }
}

export function relaxGeometryConstraints(
  nodes,
  links,
  {
    passes = PHYSICS_CONFIG.geometryConstraintPasses,
    edgeIterations = Math.max(1, Math.ceil(PHYSICS_CONFIG.edgeConstraintIterations / Math.max(1, passes))),
    separationIterations = PHYSICS_CONFIG.vertexSeparationIterations,
    finalSeparationIterations = PHYSICS_CONFIG.geometryConstraintFinalSeparationIterations,
    numericEndpoints = 'id',
    measureStats = true,
    maxSeparationPairsPerNode = Infinity,
    separationPhase = 0,
    separationPhaseCount = 1,
    reconcileVelocities = true,
    velocityProjection = PHYSICS_CONFIG.geometryConstraintVelocityProjection,
    velocityDamping = PHYSICS_CONFIG.geometryConstraintVelocityDamping,
    maxVelocity = PHYSICS_CONFIG.maxVelocity,
  } = {},
) {
  if (!Array.isArray(nodes) || !Array.isArray(links)) {
    return {
      adjusted: 0,
      adjustedEdges: 0,
      adjustedSeparations: 0,
      edgeStats: { adjusted: 0, minBefore: 0, maxBefore: 0, minAfter: 0, maxAfter: 0 },
      separationStats: { adjusted: 0, minBefore: 0, minAfter: 0 },
    };
  }

  const normalizedPasses = Math.max(1, Math.round(Number(passes) || 1));
  const normalizedEdgeIterations = Math.max(1, Math.round(Number(edgeIterations) || 1));
  const normalizedSeparationIterations = Math.max(0, Math.round(Number(separationIterations) || 0));
  const normalizedFinalSeparationIterations = Math.max(0, Math.round(Number(finalSeparationIterations) || 0));
  const needsSeparation = normalizedSeparationIterations > 0 || normalizedFinalSeparationIterations > 0;
  const ignoredPairs = needsSeparation ? linkedIndexPairs(nodes, links, numericEndpoints) : null;
  let edgeStats = { adjusted: 0, minBefore: 0, maxBefore: 0, minAfter: 0, maxAfter: 0 };
  let separationStats = { adjusted: 0, minBefore: 0, minAfter: 0 };
  let adjustedEdges = 0;
  let adjustedSeparations = 0;
  const previousKinematics = reconcileVelocities ? captureKinematics(nodes) : null;

  for (let pass = 0; pass < normalizedPasses; pass++) {
    const edgeOptions = {
      iterations: normalizedEdgeIterations,
      numericEndpoints,
      measureStats,
    };
    if (reconcileVelocities) edgeOptions.velocityDamping = 0;
    edgeStats = constrainEdgeLengths(nodes, links, edgeOptions);
    if (normalizedSeparationIterations > 0) {
      separationStats = separateVertices(nodes, {
        iterations: normalizedSeparationIterations,
        ignoredPairs,
        ignoredPairStride: nodes.length,
        measureStats,
        maxPairsPerNode: maxSeparationPairsPerNode,
        phase: separationPhase,
        phaseCount: separationPhaseCount,
      });
    }
    adjustedEdges += edgeStats.adjusted;
    adjustedSeparations += separationStats.adjusted;
  }

  if (normalizedFinalSeparationIterations > 0) {
    separationStats = separateVertices(nodes, {
      iterations: normalizedFinalSeparationIterations,
      ignoredPairs,
      ignoredPairStride: nodes.length,
      measureStats,
      maxPairsPerNode: maxSeparationPairsPerNode,
      phase: separationPhase,
      phaseCount: separationPhaseCount,
    });
    adjustedSeparations += separationStats.adjusted;
  }

  if (reconcileVelocities && adjustedEdges + adjustedSeparations > 0) {
    reconcileProjectionVelocities(nodes, previousKinematics, velocityProjection, velocityDamping, maxVelocity);
  }

  return {
    adjusted: adjustedEdges + adjustedSeparations,
    adjustedEdges,
    adjustedSeparations,
    edgeStats,
    separationStats,
  };
}
