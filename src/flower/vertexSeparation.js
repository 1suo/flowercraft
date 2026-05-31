import { PHYSICS_CONFIG } from './physicsConfig.js';

function finiteOr(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function nodeMobility(node) {
  if (!node || node.fx !== undefined || node.fy !== undefined || node.fz !== undefined) return 0;
  return 1 / Math.sqrt(Math.max(1, finiteOr(node.mass, 1)));
}

function cellCoord(value, cellSize) {
  return Math.floor(finiteOr(value) / cellSize);
}

function separationKey(x, y, z) {
  return `${x},${y},${z}`;
}

function deterministicOffset(a, b) {
  const seed = ((a + 1) * 1103515245 + (b + 1) * 12345) >>> 0;
  return {
    x: ((seed & 255) / 255) - 0.5,
    y: (((seed >>> 8) & 255) / 255) - 0.5,
    z: (((seed >>> 16) & 255) / 255) - 0.5,
  };
}

function pairCode(a, b, stride) {
  return a < b ? a * stride + b : b * stride + a;
}

export function separateVertices(
  nodes,
  {
    minDistance = PHYSICS_CONFIG.vertexSeparationDistance,
    iterations = PHYSICS_CONFIG.vertexSeparationIterations,
    tolerance = PHYSICS_CONFIG.vertexSeparationTolerance,
    ignoredPairs = null,
    ignoredPairStride = nodes?.length ?? 0,
    measureStats = true,
    maxPairsPerNode = Infinity,
    phase = 0,
    phaseCount = 1,
  } = {},
) {
  if (!Array.isArray(nodes) || !Number.isFinite(minDistance) || minDistance <= 0) {
    return { adjusted: 0, minBefore: 0, minAfter: 0 };
  }

  const limit = Math.max(1, Math.round(iterations || 1));
  const minDistance2 = minDistance * minDistance;
  const margin = Number.isFinite(tolerance) && tolerance > 0 ? tolerance : 0;
  const normalizedPhaseCount = Math.max(1, Math.round(Number(phaseCount) || 1));
  const normalizedPhase = ((Math.round(Number(phase) || 0) % normalizedPhaseCount) + normalizedPhaseCount)
    % normalizedPhaseCount;
  let adjusted = 0;
  let minBefore = Infinity;

  for (let pass = 0; pass < limit; pass++) {
    const grid = new Map();
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node) continue;
      const cx = cellCoord(node.x, minDistance);
      const cy = cellCoord(node.y, minDistance);
      const cz = cellCoord(node.z, minDistance);
      const key = separationKey(cx, cy, cz);
      const bucket = grid.get(key);
      if (bucket) bucket.push(i);
      else grid.set(key, [i]);
    }

    let passAdjusted = 0;
    for (let i = 0; i < nodes.length; i++) {
      if (normalizedPhaseCount > 1 && i % normalizedPhaseCount !== normalizedPhase) continue;
      const source = nodes[i];
      if (!source) continue;
      const cx = cellCoord(source.x, minDistance);
      const cy = cellCoord(source.y, minDistance);
      const cz = cellCoord(source.z, minDistance);
      let processedPairs = 0;
      const pairLimit = Number.isFinite(maxPairsPerNode) && maxPairsPerNode > 0
        ? Math.floor(maxPairsPerNode)
        : Infinity;

      neighborSearch:
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          for (let oz = -1; oz <= 1; oz++) {
            const bucket = grid.get(separationKey(cx + ox, cy + oy, cz + oz));
            if (!bucket) continue;

            for (const j of bucket) {
              if (j <= i) continue;
              if (ignoredPairs?.has(pairCode(i, j, ignoredPairStride))) continue;
              const target = nodes[j];
              if (!target) continue;

              let dx = finiteOr(target.x) - finiteOr(source.x);
              let dy = finiteOr(target.y) - finiteOr(source.y);
              let dz = finiteOr(target.z) - finiteOr(source.z);
              let distance2 = dx * dx + dy * dy + dz * dz;
              if (measureStats) minBefore = Math.min(minBefore, Math.sqrt(distance2));
              if (distance2 >= minDistance2 || distance2 < 0) continue;
              processedPairs++;

              if (distance2 < 1e-12) {
                const offset = deterministicOffset(i, j);
                dx = offset.x;
                dy = offset.y;
                dz = offset.z;
                distance2 = dx * dx + dy * dy + dz * dz;
              } else if (distance2 < minDistance2 * 0.04) {
                const offset = deterministicOffset(i, j);
                const scale = minDistance * 0.2;
                dx += offset.x * scale;
                dy += offset.y * scale;
                dz += offset.z * scale;
                distance2 = dx * dx + dy * dy + dz * dz;
              }
              const distance = Math.sqrt(distance2);
              if (distance >= minDistance - margin) continue;

              const sourceMobility = nodeMobility(source);
              const targetMobility = nodeMobility(target);
              const totalMobility = sourceMobility + targetMobility;
              if (totalMobility <= 0) continue;

              const correction = (minDistance - distance) / distance;
              const sx = dx * correction * (sourceMobility / totalMobility);
              const sy = dy * correction * (sourceMobility / totalMobility);
              const sz = dz * correction * (sourceMobility / totalMobility);
              const tx = dx * correction * (targetMobility / totalMobility);
              const ty = dy * correction * (targetMobility / totalMobility);
              const tz = dz * correction * (targetMobility / totalMobility);

              if (sourceMobility > 0) {
                source.x = finiteOr(source.x) - sx;
                source.y = finiteOr(source.y) - sy;
                source.z = finiteOr(source.z) - sz;
              }
              if (targetMobility > 0) {
                target.x = finiteOr(target.x) + tx;
                target.y = finiteOr(target.y) + ty;
                target.z = finiteOr(target.z) + tz;
              }
              passAdjusted++;
              if (processedPairs >= pairLimit) break neighborSearch;
            }
          }
        }
      }
    }

    adjusted += passAdjusted;
    if (passAdjusted === 0) break;
  }

  let minAfter = Infinity;
  if (measureStats) {
    const finalGrid = new Map();
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node) continue;
      const cx = cellCoord(node.x, minDistance);
      const cy = cellCoord(node.y, minDistance);
      const cz = cellCoord(node.z, minDistance);
      const key = separationKey(cx, cy, cz);
      const bucket = finalGrid.get(key);
      if (bucket) bucket.push(i);
      else finalGrid.set(key, [i]);
    }

    for (let i = 0; i < nodes.length; i++) {
      const source = nodes[i];
      if (!source) continue;
      const cx = cellCoord(source.x, minDistance);
      const cy = cellCoord(source.y, minDistance);
      const cz = cellCoord(source.z, minDistance);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          for (let oz = -1; oz <= 1; oz++) {
            const bucket = finalGrid.get(separationKey(cx + ox, cy + oy, cz + oz));
            if (!bucket) continue;
            for (const j of bucket) {
              if (j <= i) continue;
              const target = nodes[j];
              if (!target) continue;
              minAfter = Math.min(minAfter, Math.hypot(
                finiteOr(target.x) - finiteOr(source.x),
                finiteOr(target.y) - finiteOr(source.y),
                finiteOr(target.z) - finiteOr(source.z),
              ));
            }
          }
        }
      }
    }
  }

  return {
    adjusted,
    minBefore: Number.isFinite(minBefore) ? minBefore : 0,
    minAfter: Number.isFinite(minAfter) ? minAfter : 0,
  };
}
