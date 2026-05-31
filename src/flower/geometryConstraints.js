import { PHYSICS_CONFIG } from './physicsConfig.js';
import { constrainEdgeLengths } from './edgeConstraints.js';
import { separateVertices } from './vertexSeparation.js';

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

  for (let pass = 0; pass < normalizedPasses; pass++) {
    edgeStats = constrainEdgeLengths(nodes, links, {
      iterations: normalizedEdgeIterations,
      numericEndpoints,
      measureStats,
    });
    if (normalizedSeparationIterations > 0) {
      separationStats = separateVertices(nodes, {
        iterations: normalizedSeparationIterations,
        ignoredPairs,
        ignoredPairStride: nodes.length,
        measureStats,
        maxPairsPerNode: maxSeparationPairsPerNode,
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
    });
    adjustedSeparations += separationStats.adjusted;
  }

  return {
    adjusted: adjustedEdges + adjustedSeparations,
    adjustedEdges,
    adjustedSeparations,
    edgeStats,
    separationStats,
  };
}
