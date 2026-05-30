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

function nodeMobility(node) {
  if (!node || node.fx !== undefined || node.fy !== undefined || node.fz !== undefined) return 0;
  return 1 / Math.sqrt(Math.max(1, finiteOr(node.mass, 1)));
}

export function constrainEdgeLengths(
  nodes,
  links,
  {
    maxLength = PHYSICS_CONFIG.maxRelaxedEdgeLength,
    iterations = PHYSICS_CONFIG.edgeConstraintIterations,
    velocityDamping = PHYSICS_CONFIG.edgeConstraintVelocityDamping,
    numericEndpoints = 'id',
  } = {},
) {
  if (!Array.isArray(nodes) || !Array.isArray(links) || !Number.isFinite(maxLength) || maxLength <= 0) {
    return { adjusted: 0, maxBefore: 0, maxAfter: 0 };
  }

  const indexById = new Map(nodes.map((node, index) => [node.id ?? index, index]));
  let adjusted = 0;
  let maxBefore = 0;

  for (let pass = 0; pass < Math.max(1, iterations); pass++) {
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
      maxBefore = Math.max(maxBefore, length);
      if (length <= maxLength || length < 1e-6) continue;

      const sourceMobility = nodeMobility(source);
      const targetMobility = nodeMobility(target);
      const totalMobility = sourceMobility + targetMobility;
      if (totalMobility <= 0) continue;

      const excessRatio = (length - maxLength) / length;
      const sx = dx * excessRatio * (sourceMobility / totalMobility);
      const sy = dy * excessRatio * (sourceMobility / totalMobility);
      const sz = dz * excessRatio * (sourceMobility / totalMobility);
      const tx = dx * excessRatio * (targetMobility / totalMobility);
      const ty = dy * excessRatio * (targetMobility / totalMobility);
      const tz = dz * excessRatio * (targetMobility / totalMobility);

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
      if (relativeVelocity > 0 && velocityDamping > 0) {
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

      adjusted++;
    }
  }

  let maxAfter = 0;
  for (const link of links) {
    const sourceIndex = endpointIndex(link.source, indexById, numericEndpoints);
    const targetIndex = endpointIndex(link.target, indexById, numericEndpoints);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) continue;
    const source = nodes[sourceIndex];
    const target = nodes[targetIndex];
    if (!source || !target) continue;
    maxAfter = Math.max(maxAfter, Math.hypot(
      finiteOr(target.x) - finiteOr(source.x),
      finiteOr(target.y) - finiteOr(source.y),
      finiteOr(target.z) - finiteOr(source.z),
    ));
  }

  return { adjusted, maxBefore, maxAfter };
}
