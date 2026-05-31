import { PHYSICS_CONFIG } from './physicsConfig.js';

function finiteOr(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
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

function nodeMobility(node, lockedNodeIds = null) {
  if (!node || node.fx !== undefined || node.fy !== undefined || node.fz !== undefined) return 0;
  if (lockedNodeIds?.has(node.id)) return 0;
  return 1 / Math.sqrt(Math.max(1, finiteOr(node.mass, 1)));
}

function edgeLengthRange(nodes, links, indexById, numericEndpoints) {
  let min = Infinity;
  let max = 0;
  for (const link of links) {
    const sourceIndex = endpointIndex(link.source, indexById, numericEndpoints);
    const targetIndex = endpointIndex(link.target, indexById, numericEndpoints);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) continue;
    const source = nodes[sourceIndex];
    const target = nodes[targetIndex];
    if (!source || !target) continue;
    const length = Math.hypot(
      finiteOr(target.x) - finiteOr(source.x),
      finiteOr(target.y) - finiteOr(source.y),
      finiteOr(target.z) - finiteOr(source.z),
    );
    min = Math.min(min, length);
    max = Math.max(max, length);
  }
  return {
    min: Number.isFinite(min) ? min : 0,
    max,
  };
}

export function constrainEdgeLengths(
  nodes,
  links,
  {
    maxLength = PHYSICS_CONFIG.maxRelaxedEdgeLength,
    minLength = PHYSICS_CONFIG.minRelaxedEdgeLength,
    iterations = PHYSICS_CONFIG.edgeConstraintIterations,
    tolerance = PHYSICS_CONFIG.edgeConstraintTolerance,
    velocityDamping = PHYSICS_CONFIG.edgeConstraintVelocityDamping,
    numericEndpoints = 'id',
    correctionStrength = 1,
    lockedNodeIds = null,
    measureStats = true,
  } = {},
) {
  if (!Array.isArray(nodes) || !Array.isArray(links) || !Number.isFinite(maxLength) || maxLength <= 0) {
    return { adjusted: 0, minBefore: 0, maxBefore: 0, minAfter: 0, maxAfter: 0 };
  }
  const minCandidate = Number.isFinite(minLength) && minLength > 0 ? minLength : 0;
  const lower = Math.min(minCandidate, maxLength);
  const upper = Math.max(minCandidate, maxLength);
  const margin = Number.isFinite(tolerance) && tolerance > 0 ? tolerance : 0;
  const strength = Math.max(0, Math.min(1, Number.isFinite(correctionStrength) ? correctionStrength : 1));

  const indexById = new Map(nodes.map((node, index) => [node.id ?? index, index]));
  const before = measureStats
    ? edgeLengthRange(nodes, links, indexById, numericEndpoints)
    : { min: 0, max: 0 };
  let adjusted = 0;

  for (let pass = 0; pass < Math.max(1, iterations); pass++) {
    let passAdjusted = 0;
    for (const link of links) {
      const sourceIndex = endpointIndex(link.source, indexById, numericEndpoints);
      const targetIndex = endpointIndex(link.target, indexById, numericEndpoints);
      if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) continue;

      const source = nodes[sourceIndex];
      const target = nodes[targetIndex];
      if (!source || !target) continue;

      const dx = finiteOr(target.x) - finiteOr(source.x);
      const dy = finiteOr(target.y) - finiteOr(source.y);
      const dz = finiteOr(target.z) - finiteOr(source.z);
      const length = Math.hypot(dx, dy, dz);
      if (length < 1e-6 || (length >= lower - margin && length <= upper + margin)) continue;

      const sourceMobility = nodeMobility(source, lockedNodeIds);
      const targetMobility = nodeMobility(target, lockedNodeIds);
      const totalMobility = sourceMobility + targetMobility;
      if (totalMobility <= 0) continue;

      const targetLength = length > upper ? upper : lower;
      const correctionRatio = ((length - targetLength) / length) * strength;
      const sx = dx * correctionRatio * (sourceMobility / totalMobility);
      const sy = dy * correctionRatio * (sourceMobility / totalMobility);
      const sz = dz * correctionRatio * (sourceMobility / totalMobility);
      const tx = dx * correctionRatio * (targetMobility / totalMobility);
      const ty = dy * correctionRatio * (targetMobility / totalMobility);
      const tz = dz * correctionRatio * (targetMobility / totalMobility);

      if (sourceMobility > 0) {
        source.x = finiteOr(source.x) + sx;
        source.y = finiteOr(source.y) + sy;
        source.z = finiteOr(source.z) + sz;
      }
      if (targetMobility > 0) {
        target.x = finiteOr(target.x) - tx;
        target.y = finiteOr(target.y) - ty;
        target.z = finiteOr(target.z) - tz;
      }

      const nx = dx / length;
      const ny = dy / length;
      const nz = dz / length;
      const relativeVelocity =
        (finiteOr(target.vx) - finiteOr(source.vx)) * nx +
        (finiteOr(target.vy) - finiteOr(source.vy)) * ny +
        (finiteOr(target.vz) - finiteOr(source.vz)) * nz;
      if (
        velocityDamping > 0 &&
        ((correctionRatio > 0 && relativeVelocity > 0) || (correctionRatio < 0 && relativeVelocity < 0))
      ) {
        const damp = relativeVelocity * velocityDamping;
        if (sourceMobility > 0) {
          const share = sourceMobility / totalMobility;
          source.vx = finiteOr(source.vx) + nx * damp * share;
          source.vy = finiteOr(source.vy) + ny * damp * share;
          source.vz = finiteOr(source.vz) + nz * damp * share;
        }
        if (targetMobility > 0) {
          const share = targetMobility / totalMobility;
          target.vx = finiteOr(target.vx) - nx * damp * share;
          target.vy = finiteOr(target.vy) - ny * damp * share;
          target.vz = finiteOr(target.vz) - nz * damp * share;
        }
      }

      passAdjusted++;
    }
    adjusted += passAdjusted;
    if (passAdjusted === 0) break;
  }

  const after = measureStats
    ? edgeLengthRange(nodes, links, indexById, numericEndpoints)
    : { min: 0, max: 0 };

  return {
    adjusted,
    minBefore: before.min,
    maxBefore: before.max,
    minAfter: after.min,
    maxAfter: after.max,
  };
}
