import { constrainEdgeLengths } from './edgeConstraints.js';
import { PHYSICS_CONFIG } from './physicsConfig.js';
import { orientTriangleIndices } from './triangleOrientation.js';

function finiteOr(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function hasActiveMorphogenesis(node) {
  const morph = node?.morphogenesis;
  if (!morph || typeof morph !== 'object') return false;
  const restScale = Number.isFinite(morph.restScale) ? morph.restScale : 1;
  const anisotropy = Number.isFinite(morph.anisotropy) ? morph.anisotropy : 0;
  const curvature = Number.isFinite(morph.curvature) ? morph.curvature : 0;
  return Math.abs(restScale - 1) > 1e-3
    || Math.abs(anisotropy) > 1e-3
    || Math.abs(curvature) > 1e-3;
}

export function readNodeMorphogenesis(node) {
  const morph = node?.morphogenesis;
  const pol = node?.polarity;
  const polarity = {
    x: finiteOr(pol?.x, 0),
    y: finiteOr(pol?.y, 0),
    z: finiteOr(pol?.z, 0),
  };
  if (!hasActiveMorphogenesis(node)) {
    return {
      active: false,
      restScale: 1,
      anisotropy: 0,
      curvature: 0,
      divisionAngle: 0,
      polarity,
    };
  }
  const restScale = Number.isFinite(morph.restScale) ? clamp(morph.restScale, 0.48, 1.92) : 1;
  const anisotropy = Number.isFinite(morph.anisotropy) ? clamp(morph.anisotropy, -1, 1) : 0;
  const curvature = Number.isFinite(morph.curvature) ? clamp(morph.curvature, -1.5, 1.5) : 0;
  const divisionAngle = Number.isFinite(morph.divisionAngle) ? morph.divisionAngle : 0;
  return {
    active: true,
    restScale,
    anisotropy,
    curvature,
    divisionAngle,
    polarity,
  };
}

export function computeMorphogeneticVolumeRelief(nodes = []) {
  if (!Array.isArray(nodes) || nodes.length === 0) return 0;
  let activeCount = 0;
  let sumScale = 0;
  let sumCurvature = 0;
  let sumScaleDev2 = 0;
  let sumCurv2 = 0;
  let sumAniso2 = 0;
  const scales = [];
  const curvatures = [];

  for (const node of nodes) {
    const m = readNodeMorphogenesis(node);
    if (m.active) activeCount++;
    scales.push(m.restScale);
    curvatures.push(m.curvature);
    sumScale += m.restScale;
    sumCurvature += m.curvature;
    sumScaleDev2 += (m.restScale - 1) ** 2;
    sumCurv2 += m.curvature ** 2;
    sumAniso2 += m.anisotropy ** 2;
  }

  if (activeCount === 0) return 0;

  const n = nodes.length;
  const meanScale = sumScale / n;
  const meanCurvature = sumCurvature / n;
  let scaleVar = 0;
  let curvVar = 0;
  for (let i = 0; i < n; i++) {
    scaleVar += (scales[i] - meanScale) ** 2;
    curvVar += (curvatures[i] - meanCurvature) ** 2;
  }
  const scaleStd = Math.sqrt(scaleVar / n);
  const curvStd = Math.sqrt(curvVar / n);
  const scaleMag = Math.sqrt(sumScaleDev2 / n);
  const curvMag = Math.sqrt(sumCurv2 / n);
  const anisoMag = Math.sqrt(sumAniso2 / n);

  const signal = scaleMag * 0.45 + scaleStd * 0.55 + curvMag * 0.35 + curvStd * 0.45 + anisoMag * 0.2;
  return clamp(signal * 0.25, 0, 0.25);
}

export function computeMorphogeneticEdgeRestLength(nodeA, nodeB, linkDistance = PHYSICS_CONFIG.linkDistance) {
  if (!hasActiveMorphogenesis(nodeA) && !hasActiveMorphogenesis(nodeB)) return linkDistance;
  const ma = readNodeMorphogenesis(nodeA);
  const mb = readNodeMorphogenesis(nodeB);
  if (!ma.active && !mb.active) return linkDistance;

  const meanRestScale = clamp((ma.restScale + mb.restScale) * 0.5, 0.75, 1.35);
  const meanAnisotropy = (ma.anisotropy + mb.anisotropy) * 0.5;
  let directionalAnisotropyFactor = 1;

  if (Math.abs(meanAnisotropy) > 1e-3) {
    const dx = finiteOr(nodeB?.x) - finiteOr(nodeA?.x);
    const dy = finiteOr(nodeB?.y) - finiteOr(nodeA?.y);
    const dz = finiteOr(nodeB?.z) - finiteOr(nodeA?.z);
    const edgeLength = Math.hypot(dx, dy, dz);
    const px = ma.polarity.x + mb.polarity.x;
    const py = ma.polarity.y + mb.polarity.y;
    const pz = ma.polarity.z + mb.polarity.z;
    const polarityLength = Math.hypot(px, py, pz);
    if (edgeLength > 1e-6 && polarityLength > 1e-6) {
      const pUnit = { x: px / polarityLength, y: py / polarityLength, z: pz / polarityLength };
      const divisionAngle = (ma.divisionAngle + mb.divisionAngle) * 0.5;
      let axis = pUnit;
      if (Math.abs(divisionAngle) > 1e-6) {
        const ref = Math.abs(pUnit.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
        const tangent = vecNormalize(vecCross(ref, pUnit), { x: 1, y: 0, z: 0 });
        axis = vecNormalize(
          vecAdd(vecScale(pUnit, Math.cos(divisionAngle)), vecScale(tangent, Math.sin(divisionAngle))),
          pUnit,
        );
      }
      const cosTheta = Math.min(1, Math.abs((dx * axis.x + dy * axis.y + dz * axis.z) / edgeLength));
      const alignment = 2 * cosTheta * cosTheta - 1;
      directionalAnisotropyFactor = clamp(1 + meanAnisotropy * 0.28 * alignment, 0.80, 1.25);
    }
  }

  return linkDistance * clamp(meanRestScale * directionalAnisotropyFactor, 0.75, 1.35);
}

export function computeMorphogeneticTriangleRestArea(nodeA, nodeB, nodeC, linkDistance = PHYSICS_CONFIG.linkDistance) {
  const baseArea = (Math.sqrt(3) / 4) * linkDistance * linkDistance;
  if (!hasActiveMorphogenesis(nodeA) && !hasActiveMorphogenesis(nodeB) && !hasActiveMorphogenesis(nodeC)) {
    return baseArea;
  }
  const ma = readNodeMorphogenesis(nodeA);
  const mb = readNodeMorphogenesis(nodeB);
  const mc = readNodeMorphogenesis(nodeC);
  if (!ma.active && !mb.active && !mc.active) return baseArea;

  const meanScale = clamp((ma.restScale + mb.restScale + mc.restScale) / 3, 0.75, 1.35);
  const areaScale = clamp(meanScale * meanScale, 0.56, 1.82);
  return baseArea * areaScale;
}

export function computeMorphogeneticHingeRest(
  nodeA,
  nodeB,
  nodeE0,
  nodeE1,
  linkedOpposites,
  linkDistance = PHYSICS_CONFIG.linkDistance,
) {
  if (
    !hasActiveMorphogenesis(nodeA)
    && !hasActiveMorphogenesis(nodeB)
    && !hasActiveMorphogenesis(nodeE0)
    && !hasActiveMorphogenesis(nodeE1)
  ) {
    return {
      restLength: linkedOpposites ? linkDistance : Math.sqrt(3) * linkDistance,
      curvature: 0,
    };
  }
  const ma = readNodeMorphogenesis(nodeA);
  const mb = readNodeMorphogenesis(nodeB);
  const m0 = readNodeMorphogenesis(nodeE0);
  const m1 = readNodeMorphogenesis(nodeE1);
  if (!ma.active && !mb.active && !m0.active && !m1.active) {
    return {
      restLength: linkedOpposites ? linkDistance : Math.sqrt(3) * linkDistance,
      curvature: 0,
    };
  }
  const meanScale = clamp((ma.restScale + mb.restScale + m0.restScale + m1.restScale) * 0.25, 0.75, 1.35);
  const meanCurvature = clamp((ma.curvature + mb.curvature + m0.curvature + m1.curvature) * 0.25, -1.0, 1.0);
  const absCurvature = Math.abs(meanCurvature);
  const flatDistance = linkedOpposites
    ? computeMorphogeneticEdgeRestLength(nodeA, nodeB, linkDistance)
    : Math.sqrt(3) * linkDistance * meanScale;
  const modulation = clamp(1 - 0.18 * absCurvature, 0.84, 1.02);
  return {
    restLength: flatDistance * modulation,
    curvature: meanCurvature,
  };
}

function vecSub(a, b) {
  return {
    x: finiteOr(a?.x) - finiteOr(b?.x),
    y: finiteOr(a?.y) - finiteOr(b?.y),
    z: finiteOr(a?.z) - finiteOr(b?.z),
  };
}

function vecAdd(a, b) {
  return {
    x: finiteOr(a?.x) + finiteOr(b?.x),
    y: finiteOr(a?.y) + finiteOr(b?.y),
    z: finiteOr(a?.z) + finiteOr(b?.z),
  };
}

function vecScale(v, scale) {
  return {
    x: finiteOr(v?.x) * finiteOr(scale),
    y: finiteOr(v?.y) * finiteOr(scale),
    z: finiteOr(v?.z) * finiteOr(scale),
  };
}

function vecDot(a, b) {
  return finiteOr(a?.x) * finiteOr(b?.x) + finiteOr(a?.y) * finiteOr(b?.y) + finiteOr(a?.z) * finiteOr(b?.z);
}

function vecCross(a, b) {
  return {
    x: finiteOr(a?.y) * finiteOr(b?.z) - finiteOr(a?.z) * finiteOr(b?.y),
    y: finiteOr(a?.z) * finiteOr(b?.x) - finiteOr(a?.x) * finiteOr(b?.z),
    z: finiteOr(a?.x) * finiteOr(b?.y) - finiteOr(a?.y) * finiteOr(b?.x),
  };
}

function vecLength(v) {
  return Math.hypot(finiteOr(v?.x), finiteOr(v?.y), finiteOr(v?.z));
}

function vecNormalize(v, fallback = { x: 0, y: 1, z: 0 }) {
  const length = vecLength(v);
  if (length > 1e-8) return { x: v.x / length, y: v.y / length, z: v.z / length };
  return fallback;
}

function positionedCenter(nodes = []) {
  const positioned = nodes.filter((node) => Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.z));
  if (!positioned.length) return { x: 0, y: 0, z: 0 };
  return positioned.reduce((acc, node) => ({
    x: acc.x + finiteOr(node.x) / positioned.length,
    y: acc.y + finiteOr(node.y) / positioned.length,
    z: acc.z + finiteOr(node.z) / positioned.length,
  }), { x: 0, y: 0, z: 0 });
}

function buildIndexToNodeId(nodes = []) {
  return new Map(nodes.map((node, index) => [index, node.id]));
}

function triangleNodeIds(tri, indexToId = null) {
  return indexToId ? tri.map((index) => indexToId.get(index) ?? index) : tri;
}

function orientedIncidentNormal(nodeId, nodesById, indices = [], center = { x: 0, y: 0, z: 0 }, indexToId = null) {
  const normal = { x: 0, y: 0, z: 0 };
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const tri = [indices[i], indices[i + 1], indices[i + 2]];
    const triIds = triangleNodeIds(tri, indexToId);
    if (!triIds.includes(nodeId)) continue;
    const a = nodesById.get(triIds[0]);
    const b = nodesById.get(triIds[1]);
    const c = nodesById.get(triIds[2]);
    const positioned = [a, b, c].filter((node) => (
      node && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.z)
    ));
    let oriented = null;
    if (positioned.length === 3) {
      oriented = vecCross(vecSub(b, a), vecSub(c, a));
    } else if (positioned.length === 2) {
      const edge = vecSub(positioned[1], positioned[0]);
      const edgeLen2 = Math.max(1e-8, vecDot(edge, edge));
      const edgeCenter = {
        x: (finiteOr(positioned[0].x) + finiteOr(positioned[1].x)) * 0.5,
        y: (finiteOr(positioned[0].y) + finiteOr(positioned[1].y)) * 0.5,
        z: (finiteOr(positioned[0].z) + finiteOr(positioned[1].z)) * 0.5,
      };
      const radial = vecSub(edgeCenter, center);
      const edgeProjection = vecDot(radial, edge) / edgeLen2;
      oriented = {
        x: radial.x - edge.x * edgeProjection,
        y: radial.y - edge.y * edgeProjection,
        z: radial.z - edge.z * edgeProjection,
      };
    }
    if (!oriented || vecLength(oriented) <= 1e-8) continue;
    normal.x += oriented.x;
    normal.y += oriented.y;
    normal.z += oriented.z;
  }
  return vecLength(normal) > 1e-8 ? vecNormalize(normal) : null;
}

function averagedIncidentNormal(nodeIds = [], nodesById, indices = [], center = { x: 0, y: 0, z: 0 }, indexToId = null) {
  const normal = { x: 0, y: 0, z: 0 };
  for (const nodeId of nodeIds) {
    const incident = orientedIncidentNormal(nodeId, nodesById, indices, center, indexToId);
    if (!incident) continue;
    normal.x += incident.x;
    normal.y += incident.y;
    normal.z += incident.z;
  }
  return vecLength(normal) > 1e-8 ? vecNormalize(normal) : null;
}

function assignReferenceNormal(node, normal) {
  if (!node || !normal) return;
  node.referenceNormalX = normal.x;
  node.referenceNormalY = normal.y;
  node.referenceNormalZ = normal.z;
}

function deterministicUnitVector(seed) {
  const value = Math.sin((Number(seed) + 1) * 12.9898) * 43758.5453;
  const theta = (value - Math.floor(value)) * Math.PI * 2;
  const z = ((Math.sin((Number(seed) + 7) * 78.233) * 23454.123) % 2) - 1;
  const radius = Math.sqrt(Math.max(0, 1 - z * z));
  return { x: Math.cos(theta) * radius, y: z, z: Math.sin(theta) * radius };
}

function deterministicOffset(nodeId, anchorId) {
  const seed = ((nodeId + 1) * 1103515245 + (anchorId + 1) * 12345) >>> 0;
  const angle1 = (seed % 6283) / 1000;
  const angle2 = (((seed >>> 8) % 3141) / 1000);
  const restLength = PHYSICS_CONFIG.linkDistance;
  const r = restLength * (0.85 + (((seed >>> 16) % 3000) / 10000));
  return {
    x: r * Math.sin(angle2) * Math.cos(angle1),
    y: r * Math.sin(angle2) * Math.sin(angle1),
    z: r * Math.cos(angle2),
  };
}

function applyFixedNodePosition(node) {
  if (node.fx === undefined && node.fy === undefined && node.fz === undefined) return false;
  node.x = finiteOr(node.fx, node.x);
  node.y = finiteOr(node.fy, node.y);
  node.z = finiteOr(node.fz, node.z);
  node.vx = 0;
  node.vy = 0;
  node.vz = 0;
  return true;
}

function normalizeSolverLinks(nodes, links = []) {
  const seen = new Set();
  const solverLinks = [];
  const graphLinks = [];
  for (const link of links) {
    const source = Number(link.source);
    const target = Number(link.target);
    if (!Number.isInteger(source) || !Number.isInteger(target)) continue;
    if (source < 0 || target < 0 || source >= nodes.length || target >= nodes.length || source === target) continue;
    const a = Math.min(source, target);
    const b = Math.max(source, target);
    const key = `${a}-${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    solverLinks.push({ source: a, target: b });
    graphLinks.push({ source: nodes[a].id, target: nodes[b].id });
  }
  return { solverLinks, graphLinks };
}

function graphEdgeKey(a, b) {
  return Number(a) < Number(b) ? `${a}-${b}` : `${b}-${a}`;
}

function graphFaceKeys(graph) {
  const indexToId = buildIndexToNodeId(graph?.nodes || []);
  const faces = new Map();
  for (let i = 0; i + 2 < (graph?.indices || []).length; i += 3) {
    const ids = [
      indexToId.get(graph.indices[i]),
      indexToId.get(graph.indices[i + 1]),
      indexToId.get(graph.indices[i + 2]),
    ];
    if (ids.some((id) => id === undefined)) continue;
    faces.set([...ids].sort((a, b) => Number(a) - Number(b)).join('-'), ids);
  }
  return faces;
}

function markGrowthPatch(graph, previousGraph, neighborDepth = 2) {
  const previousNodeIds = new Set(previousGraph?.nodes?.map((node) => node.id) || []);
  const touched = new Set(graph.nodes.filter((node) => !previousNodeIds.has(node.id)).map((node) => node.id));
  if (!previousGraph?.nodes?.length) {
    graph.nodes.forEach((node) => {
      node.growthPatch = true;
      node.growthAnchor = false;
    });
    return;
  }

  const previousEdges = new Map((previousGraph.links || []).map((link) => [
    graphEdgeKey(link.source, link.target),
    [link.source, link.target],
  ]));
  const nextEdges = new Map((graph.links || []).map((link) => [
    graphEdgeKey(link.source, link.target),
    [link.source, link.target],
  ]));
  for (const [key, endpoints] of [...previousEdges, ...nextEdges]) {
    if (previousEdges.has(key) && nextEdges.has(key)) continue;
    endpoints.forEach((id) => touched.add(id));
  }

  const previousFaces = graphFaceKeys(previousGraph);
  const nextFaces = graphFaceKeys(graph);
  for (const [key, ids] of [...previousFaces, ...nextFaces]) {
    if (previousFaces.has(key) && nextFaces.has(key)) continue;
    ids.forEach((id) => touched.add(id));
  }

  const adjacency = new Map(graph.nodes.map((node) => [node.id, new Set()]));
  for (const link of graph.links || []) {
    adjacency.get(link.source)?.add(link.target);
    adjacency.get(link.target)?.add(link.source);
  }
  let frontier = new Set(touched);
  for (let depth = 0; depth < Math.max(0, neighborDepth); depth++) {
    const next = new Set();
    for (const id of frontier) {
      for (const neighbor of adjacency.get(id) || []) {
        if (!touched.has(neighbor)) next.add(neighbor);
        touched.add(neighbor);
      }
    }
    frontier = next;
  }

  graph.nodes.forEach((node) => {
    node.growthPatch = touched.has(node.id);
    node.growthAnchor = previousNodeIds.has(node.id) && (!node.growthPatch || node.rootFrame);
  });
}

function applyMorphogeneticSeedBias(node, baseDir) {
  if (!hasActiveMorphogenesis(node)) return { dir: baseDir, scale: 1 };
  const morph = readNodeMorphogenesis(node);
  const scale = clamp(finiteOr(node?.morphogenesis?.restScale, morph.restScale), 0.55, 1.65);
  let dir = baseDir;
  const polarityLength = vecLength(morph.polarity);
  if (polarityLength > 1e-6 && Math.abs(morph.anisotropy) > 1e-3) {
    const polarityUnit = vecScale(morph.polarity, 1 / polarityLength);
    dir = vecNormalize(vecAdd(baseDir, vecScale(polarityUnit, morph.anisotropy * 0.28)), baseDir);
  }
  return { dir, scale };
}

function seedMissingGraphPositions(graph) {
  const adjacency = new Map(graph.nodes.map((node) => [node.id, new Set()]));
  for (const link of graph.links || []) {
    adjacency.get(link.source)?.add(link.target);
    adjacency.get(link.target)?.add(link.source);
  }
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const indexToId = buildIndexToNodeId(graph.nodes);
  const hasPosition = (node) => Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.z);

  graph.nodes.forEach(applyFixedNodePosition);
  const maxPasses = Math.max(1, graph.nodes.length);
  for (let pass = 0; pass < maxPasses; pass++) {
    let placed = 0;
    for (const node of graph.nodes) {
      if (hasPosition(node)) continue;
      const neighbors = Array.from(adjacency.get(node.id) || [])
        .map((id) => nodeById.get(id))
        .filter((neighbor) => neighbor && hasPosition(neighbor));
      if (neighbors.length === 0) continue;
      const centroid = neighbors.reduce((acc, neighbor) => ({
        x: acc.x + neighbor.x / neighbors.length,
        y: acc.y + neighbor.y / neighbors.length,
        z: acc.z + neighbor.z / neighbors.length,
      }), { x: 0, y: 0, z: 0 });
      const center = positionedCenter(graph.nodes);
      const faceNormal = orientedIncidentNormal(node.id, nodeById, graph.indices || [], center, indexToId);
      const radial = vecNormalize(vecSub(centroid, center), deterministicUnitVector(node.id));
      const baseDir = faceNormal
        ? vecNormalize(vecAdd(faceNormal, vecScale(radial, 0.35)), faceNormal)
        : deterministicUnitVector(node.id);
      const { dir, scale } = applyMorphogeneticSeedBias(node, baseDir);
      const offset = PHYSICS_CONFIG.linkDistance * scale * (neighbors.length >= 3 ? 0.58 : 0.9);
      node.x = centroid.x + dir.x * offset;
      node.y = centroid.y + dir.y * offset;
      node.z = centroid.z + dir.z * offset;
      node.vx = 0;
      node.vy = 0;
      node.vz = 0;
      placed++;
    }
    if (placed === 0) break;
  }

  const fallbackCenter = graph.nodes.find((node) => node.rootFrame) || graph.nodes.find(hasPosition) || { x: 0, y: 0, z: 0 };
  for (const node of graph.nodes) {
    if (hasPosition(node)) continue;
    const dir = deterministicUnitVector(node.id);
    const radius = PHYSICS_CONFIG.linkDistance * (1 + Math.sqrt(Math.max(1, node.id || 1)) * 0.25);
    node.x = fallbackCenter.x + dir.x * radius;
    node.y = fallbackCenter.y + dir.y * radius;
    node.z = fallbackCenter.z + dir.z * radius;
    node.vx = 0;
    node.vy = 0;
    node.vz = 0;
  }
}

function nearestPreservedNode(target, candidates) {
  if (!candidates.length) return null;
  let nearest = candidates[0];
  let nearestDistance = Infinity;
  for (const candidate of candidates) {
    const distance =
      (finiteOr(candidate.x) - target.x) ** 2 +
      (finiteOr(candidate.y) - target.y) ** 2 +
      (finiteOr(candidate.z) - target.z) ** 2;
    if (distance < nearestDistance) {
      nearest = candidate;
      nearestDistance = distance;
    }
  }
  return nearest;
}

function applyGraphContinuity(graph, previousGraph) {
  const previousNodeMap = new Map(previousGraph.nodes.map((node) => [node.id, node]));
  const oldIndexToId = buildIndexToNodeId(previousGraph.nodes);
  const newIndexToId = buildIndexToNodeId(graph.nodes);
  const oldNodes = Array.from(previousNodeMap.values());
  const center = positionedCenter(oldNodes);
  const previousNormals = new Map(oldNodes.map((node) => [
    node.id,
    orientedIncidentNormal(node.id, previousNodeMap, previousGraph.indices || [], center, oldIndexToId),
  ]));

  graph.nodes.forEach((newNode) => {
    const oldNode = previousNodeMap.get(newNode.id);
    if (applyFixedNodePosition(newNode)) {
      assignReferenceNormal(newNode, previousNormals.get(newNode.id));
      return;
    }
    if (oldNode) {
      newNode.x = finiteOr(oldNode.x);
      newNode.y = finiteOr(oldNode.y);
      newNode.z = finiteOr(oldNode.z);
      newNode.vx = finiteOr(oldNode.vx) * PHYSICS_CONFIG.topologyVelocityRetention;
      newNode.vy = finiteOr(oldNode.vy) * PHYSICS_CONFIG.topologyVelocityRetention;
      newNode.vz = finiteOr(oldNode.vz) * PHYSICS_CONFIG.topologyVelocityRetention;
      if (oldNode.fx !== undefined) newNode.fx = oldNode.fx;
      if (oldNode.fy !== undefined) newNode.fy = oldNode.fy;
      if (oldNode.fz !== undefined) newNode.fz = oldNode.fz;
      assignReferenceNormal(newNode, previousNormals.get(newNode.id));
      return;
    }

    const connectedOldNodes = graph.links
      .filter((link) => link.source === newNode.id || link.target === newNode.id)
      .map((link) => previousNodeMap.get(link.source === newNode.id ? link.target : link.source))
      .filter(Boolean);
    const positionedNodeMap = new Map(graph.nodes.map((node) => [
      node.id,
      previousNodeMap.get(node.id) || node,
    ]));
    const oldNormal = averagedIncidentNormal(
      connectedOldNodes.map((node) => node.id),
      previousNodeMap,
      previousGraph.indices || [],
      center,
      oldIndexToId,
    );
    const faceNormal = oldNormal || orientedIncidentNormal(newNode.id, positionedNodeMap, graph.indices || [], center, newIndexToId);
    assignReferenceNormal(newNode, faceNormal);
    const anchor = connectedOldNodes.length
      ? connectedOldNodes.reduce((acc, node) => ({
        x: acc.x + finiteOr(node.x) / connectedOldNodes.length,
        y: acc.y + finiteOr(node.y) / connectedOldNodes.length,
        z: acc.z + finiteOr(node.z) / connectedOldNodes.length,
        vx: acc.vx + finiteOr(node.vx) / connectedOldNodes.length,
        vy: acc.vy + finiteOr(node.vy) / connectedOldNodes.length,
        vz: acc.vz + finiteOr(node.vz) / connectedOldNodes.length,
      }), { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 })
      : nearestPreservedNode(center, oldNodes);
    const radial = vecNormalize(vecSub(anchor, center), deterministicUnitVector(newNode.id));
    const baseDir = faceNormal
      ? vecNormalize(vecAdd(faceNormal, vecScale(radial, 0.35)), faceNormal)
      : vecNormalize(deterministicOffset(newNode.id, anchor?.id || 0), radial);
    const { dir, scale } = applyMorphogeneticSeedBias(newNode, baseDir);
    const distance = PHYSICS_CONFIG.linkDistance * scale * (connectedOldNodes.length >= 2 ? 0.62 : 0.9);
    newNode.x = finiteOr(anchor?.x) + dir.x * distance;
    newNode.y = finiteOr(anchor?.y) + dir.y * distance;
    newNode.z = finiteOr(anchor?.z) + dir.z * distance;
    newNode.vx = finiteOr(anchor?.vx) * PHYSICS_CONFIG.newNodeVelocityRetention;
    newNode.vy = finiteOr(anchor?.vy) * PHYSICS_CONFIG.newNodeVelocityRetention;
    newNode.vz = finiteOr(anchor?.vz) * PHYSICS_CONFIG.newNodeVelocityRetention;
  });
}

function cloneGraphForState(graph) {
  return {
    nodes: graph.nodes.map((node) => ({ ...node })),
    links: graph.links.map((link) => ({ ...link })),
    indices: [...(graph.indices || [])],
  };
}

export function prepareTopologyHandoff(payload = {}, previousGraph = null) {
  const nodes = (payload.nodes || []).map((node, index) => ({ ...node, index }));
  const { solverLinks, graphLinks } = normalizeSolverLinks(nodes, payload.links || []);
  const graph = {
    nodes,
    links: graphLinks,
    indices: [...(payload.indices || [])],
  };
  const preservedNodeIds = new Set(previousGraph?.nodes?.map((node) => node.id) || []);
  const previousLinkKeys = new Set((previousGraph?.links || []).map((link) => graphEdgeKey(link.source, link.target)));

  markGrowthPatch(graph, previousGraph, PHYSICS_CONFIG.xpbd.growthPatchPreRelaxNeighborDepth ?? 2);

  if (previousGraph?.nodes?.length) applyGraphContinuity(graph, previousGraph);
  else seedMissingGraphPositions(graph);

  let minScale = 1;
  let maxScale = 1;
  let anyMorphogenesis = false;
  for (const node of graph.nodes) {
    const m = readNodeMorphogenesis(node);
    if (!m.active) continue;
    anyMorphogenesis = true;
    minScale = Math.min(minScale, m.restScale);
    maxScale = Math.max(maxScale, m.restScale);
  }
  const edgeMinLength = anyMorphogenesis
    ? PHYSICS_CONFIG.xpbd.gpuCollisionEdgeMinLength * Math.max(0.75, minScale * 0.88)
    : PHYSICS_CONFIG.xpbd.gpuCollisionEdgeMinLength;
  const edgeMaxLength = anyMorphogenesis
    ? PHYSICS_CONFIG.xpbd.gpuCollisionEdgeMaxLength * Math.min(1.35, maxScale * 1.12)
    : PHYSICS_CONFIG.xpbd.gpuCollisionEdgeMaxLength;

  graph.indices = orientTriangleIndices(graph.nodes, graph.indices || []);
  constrainEdgeLengths(graph.nodes, graph.links, {
    iterations: PHYSICS_CONFIG.topologyHandoffEdgeConstraintIterations,
    minLength: edgeMinLength,
    maxLength: edgeMaxLength,
    lockedNodeIds: preservedNodeIds,
    measureStats: false,
  });
  graph.indices = orientTriangleIndices(graph.nodes, graph.indices || []);
  constrainEdgeLengths(graph.nodes, graph.links, {
    iterations: 1,
    minLength: edgeMinLength,
    maxLength: edgeMaxLength,
    lockedNodeIds: preservedNodeIds,
    measureStats: false,
  });

  for (const link of solverLinks) {
    const source = graph.nodes[link.source];
    const target = graph.nodes[link.target];
    const key = graphEdgeKey(source?.id, target?.id);
    const currentLength = Math.hypot(
      finiteOr(source?.x) - finiteOr(target?.x),
      finiteOr(source?.y) - finiteOr(target?.y),
      finiteOr(source?.z) - finiteOr(target?.z),
    );
    const targetRestLength = computeMorphogeneticEdgeRestLength(source, target, PHYSICS_CONFIG.linkDistance);
    link.restLength = targetRestLength;
    link.growthRestLength = previousLinkKeys.has(key)
      ? targetRestLength
      : Math.max(0.001, currentLength);
  }

  return {
    nodes: graph.nodes,
    links: solverLinks,
    indices: graph.indices,
    graph: cloneGraphForState(graph),
  };
}

export function mergeFlatStateIntoGraph(graph, positionsFlat, velocitiesFlat) {
  if (!graph?.nodes?.length || !(positionsFlat instanceof Float32Array)) return graph;
  const next = cloneGraphForState(graph);
  const count = Math.min(next.nodes.length, positionsFlat.length / 4);
  for (let i = 0; i < count; i++) {
    const node = next.nodes[i];
    node.x = positionsFlat[i * 4];
    node.y = positionsFlat[i * 4 + 1];
    node.z = positionsFlat[i * 4 + 2];
    if (velocitiesFlat instanceof Float32Array && velocitiesFlat.length >= (i + 1) * 4) {
      node.vx = velocitiesFlat[i * 4];
      node.vy = velocitiesFlat[i * 4 + 1];
      node.vz = velocitiesFlat[i * 4 + 2];
    }
  }
  return next;
}
