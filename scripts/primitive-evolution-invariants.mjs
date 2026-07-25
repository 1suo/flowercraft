import assert from 'node:assert/strict';

import {
  analyzeSurfacePatchTopology,
  buildSurfaceMesh,
  segmentSurfaceParts,
  topologySignature,
  validateSurfaceTopology,
} from './evolution/mesh-analysis.mjs';
import {
  PLATONIC_FAMILIES,
  PRIMITIVE_FAMILIES,
  generatePrimitive,
  generateTopologyPartReference,
  generateTopologyTreePrimitive,
  subdividePrimitiveTopology,
} from './evolution/primitive-library.mjs';
import {
  analyzeMorphology,
  cutRingDiameterMetrics,
  fitPrimitivePart,
  fitTopologyPrimitivePart,
  morphologyNicheKey,
  persistentBranchingMetrics,
} from './evolution/primitive-fit.mjs';
import {
  MapElitesArchive,
  evolutionConfigHash,
  mutationLane,
  retainProvisionalCandidates,
  selectProvisionalParent,
} from './evolution/map-elites.mjs';
import {
  TopologyEvolutionObjective,
  createTopologyEvolutionObjective,
} from './evolution/topology-objective.mjs';
import { orientTriangleIndices } from '../src/flower/triangleOrientation.js';

function wholeSurfacePart(mesh) {
  return {
    faceIndices: mesh.faces.map((_, index) => index),
    vertexIndices: mesh.nodes.map((_, index) => index),
  };
}

function referenceParameters(family) {
  return family === 'ellipsoid' ? { radii: [1, 1.6, 0.55] } : {};
}

function topologyReferenceForm(family, openingCount) {
  if (!openingCount) return 'closed-shell';
  if (family === 'tube-segment') return 'open-tube';
  if (openingCount === 1) return 'tapered-cap';
  return 'integrated-junction';
}

function referenceTriangleQuality(reference) {
  const point = (index) => {
    const node = reference.nodes[index];
    return Array.isArray(node) ? node : [node.x, node.y, node.z];
  };
  let minimum = 1;
  let minimumEdge = Infinity;
  let maximumEdge = 0;
  const uniqueEdges = new Map();
  const triangleAreas = [];
  for (let offset = 0; offset + 2 < reference.indices.length; offset += 3) {
    const face = reference.indices.slice(offset, offset + 3);
    const [a, b, c] = face.map(point);
    const edgeLengths = [[a, b], [b, c], [c, a]].map(([left, right]) => (
      Math.hypot(
        left[0] - right[0],
        left[1] - right[1],
        left[2] - right[2],
      )
    ));
    const semiperimeter = edgeLengths.reduce((sum, length) => sum + length, 0) / 2;
    const area = Math.sqrt(Math.max(
      0,
      semiperimeter
        * (semiperimeter - edgeLengths[0])
        * (semiperimeter - edgeLengths[1])
        * (semiperimeter - edgeLengths[2]),
    ));
    triangleAreas.push(area);
    minimum = Math.min(
      minimum,
      4 * Math.sqrt(3) * area
        / Math.max(1e-12, edgeLengths.reduce((sum, length) => sum + length ** 2, 0)),
    );
    minimumEdge = Math.min(minimumEdge, ...edgeLengths);
    maximumEdge = Math.max(maximumEdge, ...edgeLengths);
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      const key = left < right ? `${left}:${right}` : `${right}:${left}`;
      if (!uniqueEdges.has(key)) uniqueEdges.set(key, edgeLengths[edge]);
    }
  }
  const coefficientOfVariation = (values) => {
    const average = values.reduce((sum, value) => sum + value, 0)
      / Math.max(1, values.length);
    const variance = values.reduce((sum, value) => (
      sum + (value - average) ** 2
    ), 0) / Math.max(1, values.length);
    return Math.sqrt(variance) / Math.max(1e-12, average);
  };
  return {
    minimum,
    edgeRatio: maximumEdge / Math.max(1e-12, minimumEdge),
    edgeCv: coefficientOfVariation([...uniqueEdges.values()]),
    areaCv: coefficientOfVariation(triangleAreas),
  };
}

function referenceOpeningThroatRatios(reference) {
  const point = (index) => {
    const node = reference.nodes[index];
    return Array.isArray(node) ? node : [node.x, node.y, node.z];
  };
  const adjacency = Array.from({ length: reference.nodes.length }, () => new Set());
  for (let offset = 0; offset + 2 < reference.indices.length; offset += 3) {
    const face = reference.indices.slice(offset, offset + 3);
    for (let edge = 0; edge < 3; edge++) {
      const left = face[edge];
      const right = face[(edge + 1) % 3];
      adjacency[left].add(right);
      adjacency[right].add(left);
    }
  }
  const average = (vertices) => vertices.reduce((sum, vertex) => {
    const current = point(vertex);
    return sum.map((value, axis) => value + current[axis] / vertices.length);
  }, [0, 0, 0]);
  const dot = (left, right) => left.reduce((sum, value, axis) => sum + value * right[axis], 0);
  return reference.openings.map((opening) => {
    const boundary = new Set(opening.vertexIndices);
    const inwardVertices = [...new Set(opening.vertexIndices.flatMap((vertex) => (
      [...adjacency[vertex]].filter((neighbor) => !boundary.has(neighbor))
    )))];
    const openingCenter = average(opening.vertexIndices);
    const inwardCenter = average(inwardVertices);
    const radius = opening.vertexIndices.reduce((sum, vertex) => {
      const radial = point(vertex).map((value, axis) => value - openingCenter[axis]);
      const axial = dot(radial, opening.direction);
      return sum + Math.sqrt(Math.max(0, dot(radial, radial) - axial ** 2));
    }, 0) / opening.vertexIndices.length;
    const depth = dot(
      openingCenter.map((value, axis) => value - inwardCenter[axis]),
      opening.direction,
    );
    return depth / Math.max(1e-8, radius);
  });
}

function referenceOpeningSeparationDefects(reference) {
  const openingByVertex = new Map();
  reference.openings.forEach((opening, openingIndex) => {
    opening.vertexIndices.forEach((vertex) => {
      if (!openingByVertex.has(vertex)) openingByVertex.set(vertex, new Set());
      openingByVertex.get(vertex).add(openingIndex);
    });
  });
  let sharedVertices = 0;
  for (const openings of openingByVertex.values()) {
    if (openings.size > 1) sharedVertices += 1;
  }
  let bridgingFaces = 0;
  for (let offset = 0; offset + 2 < reference.indices.length; offset += 3) {
    const openingIndices = new Set(reference.indices
      .slice(offset, offset + 3)
      .flatMap((vertex) => [...(openingByVertex.get(vertex) || [])]));
    if (openingIndices.size > 1) bridgingFaces += 1;
  }
  return { sharedVertices, bridgingFaces };
}

function branchedSphereFixture(levels = 12) {
  const rawVertices = [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]];
  const normalize = (point) => {
    const length = Math.hypot(...point) || 1;
    return point.map((value) => value / length);
  };
  const nodes = rawVertices.map((point, id) => {
    const [x, y, z] = normalize(point);
    return { id, x, y, z };
  });
  const baseFaces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
  const faces = [];
  for (const baseFace of baseFaces) {
    const baseCenter = baseFace.map((index) => nodes[index]).reduce((sum, node) => [
      sum[0] + node.x / 3,
      sum[1] + node.y / 3,
      sum[2] + node.z / 3,
    ], [0, 0, 0]);
    const direction = normalize(baseCenter);
    let previous = [...baseFace];
    for (let level = 1; level <= levels; level++) {
      const ring = baseFace.map((vertex) => {
        const source = nodes[vertex];
        const center = direction.map((value) => value * (1 + level * 0.55));
        const id = nodes.length;
        nodes.push({
          id,
          x: center[0] + (source.x - baseCenter[0]) * 0.38,
          y: center[1] + (source.y - baseCenter[1]) * 0.38,
          z: center[2] + (source.z - baseCenter[2]) * 0.38,
        });
        return id;
      });
      for (let index = 0; index < 3; index++) {
        const next = (index + 1) % 3;
        faces.push([previous[index], previous[next], ring[next]]);
        faces.push([previous[index], ring[next], ring[index]]);
      }
      previous = ring;
    }
    const tip = nodes.length;
    nodes.push({
      id: tip,
      x: direction[0] * (1 + (levels + 1) * 0.55),
      y: direction[1] * (1 + (levels + 1) * 0.55),
      z: direction[2] * (1 + (levels + 1) * 0.55),
    });
    for (let index = 0; index < 3; index++) faces.push([previous[index], previous[(index + 1) % 3], tip]);
  }
  return { nodes, links: [], indices: orientTriangleIndices(nodes, faces.flat()) };
}

function neckedRevolutionFixture(radialSegments = 18, profile = [
  { z: 0.25, radius: 0.55 },
  { z: 0.55, radius: 1.10 },
  { z: 0.85, radius: 1.45 },
  { z: 1.15, radius: 1.20 },
  { z: 1.40, radius: 0.42 },
  { z: 1.62, radius: 1.10 },
  { z: 1.92, radius: 1.55 },
  { z: 2.22, radius: 1.30 },
  { z: 2.48, radius: 0.62 },
]) {
  const nodes = [{ id: 0, x: 0, y: 0, z: 0, birthAge: 0, generation: 0 }];
  const rings = profile.map((entry, level) => Array.from({ length: radialSegments }, (_, segment) => {
    const angle = Math.PI * 2 * segment / radialSegments;
    const id = nodes.length;
    nodes.push({
      id,
      x: Math.cos(angle) * entry.radius,
      y: Math.sin(angle) * entry.radius,
      z: entry.z,
      birthAge: level + 1,
      generation: level + 1,
    });
    return id;
  }));
  const tip = nodes.length;
  nodes.push({
    id: tip,
    x: 0,
    y: 0,
    z: 2.70,
    birthAge: profile.length + 1,
    generation: profile.length + 1,
  });
  const faces = [];
  for (let segment = 0; segment < radialSegments; segment++) {
    const next = (segment + 1) % radialSegments;
    faces.push([0, rings[0][segment], rings[0][next]]);
    for (let level = 0; level < rings.length - 1; level++) {
      faces.push([rings[level][segment], rings[level + 1][segment], rings[level + 1][next]]);
      faces.push([rings[level][segment], rings[level + 1][next], rings[level][next]]);
    }
    faces.push([rings.at(-1)[segment], tip, rings.at(-1)[next]]);
  }
  return { nodes, links: [], indices: orientTriangleIndices(nodes, faces.flat()) };
}

function triangularBipyramidFixture() {
  const height = Math.sqrt(2 / 3) * 2;
  const nodes = [
    { id: 0, x: 0, y: 0, z: -height },
    { id: 1, x: 1, y: 0, z: 0 },
    { id: 2, x: -0.5, y: Math.sqrt(3) / 2, z: 0 },
    { id: 3, x: -0.5, y: -Math.sqrt(3) / 2, z: 0 },
    { id: 4, x: 0, y: 0, z: height },
  ];
  const faces = [
    [0, 2, 1],
    [0, 3, 2],
    [0, 1, 3],
    [4, 1, 2],
    [4, 2, 3],
    [4, 3, 1],
  ];
  return { nodes, links: [], indices: orientTriangleIndices(nodes, faces.flat()) };
}

function edgeFlippedFixture(graph, flips = 12) {
  const faces = [];
  for (let offset = 0; offset + 2 < graph.indices.length; offset += 3) {
    faces.push(graph.indices.slice(offset, offset + 3));
  }
  const edgeKey = (left, right) => left < right ? `${left}:${right}` : `${right}:${left}`;
  const blocked = new Set();
  for (let flip = 0; flip < flips; flip++) {
    const incidents = new Map();
    for (let faceIndex = 0; faceIndex < faces.length; faceIndex++) {
      for (let edge = 0; edge < 3; edge++) {
        const key = edgeKey(faces[faceIndex][edge], faces[faceIndex][(edge + 1) % 3]);
        if (!incidents.has(key)) incidents.set(key, []);
        incidents.get(key).push(faceIndex);
      }
    }
    for (const [key, adjacentFaces] of incidents) {
      if (adjacentFaces.length !== 2
        || blocked.has(key)
        || adjacentFaces.some((face) => blocked.has(`face:${face}`))) continue;
      const [left, right] = key.split(':').map(Number);
      const oppositeLeft = faces[adjacentFaces[0]].find((vertex) => vertex !== left && vertex !== right);
      const oppositeRight = faces[adjacentFaces[1]].find((vertex) => vertex !== left && vertex !== right);
      const replacement = edgeKey(oppositeLeft, oppositeRight);
      if (oppositeLeft === oppositeRight || incidents.has(replacement)) continue;
      faces[adjacentFaces[0]] = [oppositeLeft, oppositeRight, left];
      faces[adjacentFaces[1]] = [oppositeRight, oppositeLeft, right];
      blocked.add(replacement);
      blocked.add(`face:${adjacentFaces[0]}`);
      blocked.add(`face:${adjacentFaces[1]}`);
      break;
    }
  }
  return {
    ...graph,
    indices: orientTriangleIndices(graph.nodes, faces.flat()),
  };
}

function topologyTreeOptions() {
  return {
    minimumRegionFaces: 4,
    minimumPartFaceRatio: 0,
    minimumPartAreaRatio: 0,
    minimumRootFaceRatio: 0,
    minimumRootAreaRatio: 0,
    minimumTipFaces: 2,
    minimumTipFaceRatio: 0,
    minimumTipAreaRatio: 0,
    minimumTipPersistenceLevels: 1,
    minimumTipPersistenceRatio: 0,
    maximumParts: 32,
    minimumBandFaces: 1,
  };
}

function topologyFamilyHistogram(decomposition) {
  const counts = new Map();
  for (const region of decomposition.regions) {
    const family = fitTopologyPrimitivePart(decomposition.mesh, region).family;
    counts.set(family, (counts.get(family) || 0) + 1);
  }
  return Object.fromEntries([...counts].sort(([left], [right]) => left.localeCompare(right)));
}

{
  const unbranched = persistentBranchingMetrics({ persistentTipCandidates: 1 });
  const halfScore = persistentBranchingMetrics(
    { persistentTipCandidates: 3, terminalCandidates: 2 },
    { branchingHalfScore: 2 },
  );
  const crowded = persistentBranchingMetrics(
    { persistentTipCandidates: 15, terminalCandidates: 12 },
    { branchingHalfScore: 2 },
  );
  assert.equal(unbranched.excessBranches, 0);
  assert.equal(unbranched.score, 1);
  assert.equal(halfScore.excessBranches, 2);
  assert.equal(halfScore.score, 0.5);
  assert.equal(crowded.excessBranches, 14, 'branch pressure must include qualified tips hidden by the part cap');
  assert.equal(crowded.score, 0.125);
}

{
  const attachment = (edgeId, edgeCount, circularity, equivalentRadius = 5) => ({
    edgeId,
    loopKey: `loop:${edgeId}`,
    loop: { edgeCount, equivalentRadius, circularity },
  });
  const surfaceArea = Math.PI * 150 ** 2;
  const thin = cutRingDiameterMetrics([
    { area: surfaceArea / 2, attachments: [attachment('thin', 3, 0.604)] },
    { area: surfaceArea / 2, attachments: [attachment('thin', 3, 0.604)] },
  ]);
  const thick = cutRingDiameterMetrics([
    { area: surfaceArea, attachments: [attachment('thick', 8, 0.9, 20)] },
  ]);
  const folded = cutRingDiameterMetrics([
    { area: surfaceArea, attachments: [attachment('folded', 8, 0.04, 20)] },
  ]);
  const dense = cutRingDiameterMetrics([
    { area: surfaceArea, attachments: [attachment('dense', 16, 0.9, 20)] },
  ]);
  assert.equal(thin.count, 1, 'a shared parent/child cut ring must be scored once');
  assert.ok(thin.mean < 0.06);
  assert.equal(thin.score, 0);
  assert.ok(thick.mean > 0.18);
  assert.equal(thick.score, 1);
  assert.equal(dense.mean, thick.mean, 'cut diameter must not reward boundary sampling density');
  assert.equal(dense.score, thick.score);
  assert.ok(
    folded.score < thick.score,
    'projected area must prevent a long folded perimeter from masquerading as a thick cut',
  );
  assert.equal(cutRingDiameterMetrics([]).score, 1, 'a surface without cuts has no thin-ring defect');
}

for (const contract of [
  { family: 'closed-shell', inputs: 0, outputs: 0 },
  { family: 'root-junction', inputs: 0, outputs: 2 },
  { family: 'terminal-cap', inputs: 1, outputs: 0 },
  { family: 'tube-segment', inputs: 1, outputs: 1 },
  { family: 'branched-tube', inputs: 1, outputs: 3 },
  { family: 'branched-tube', inputs: 1, outputs: 8 },
]) {
  const attachments = [
    ...Array.from({ length: contract.inputs }, (_, index) => ({
      edgeId: `in:${index}`,
      loopKey: `in-loop:${index}`,
      role: 'inlet',
      loop: { vertexCount: 6 + index },
    })),
    ...Array.from({ length: contract.outputs }, (_, index) => ({
      edgeId: `out:${index}`,
      loopKey: `out-loop:${index}`,
      role: 'outlet',
      loop: { vertexCount: 5 + index % 3 },
    })),
  ];
  const sourceFaceCount = Math.max(64, attachments.length * 18);
  const sourceVertexCount = Math.max(34, Math.round(sourceFaceCount * 0.6));
  const reference = generateTopologyPartReference(null, {
    faceIndices: Array.from({ length: sourceFaceCount }, (_, index) => index),
    vertexIndices: Array.from({ length: sourceVertexCount }, (_, index) => index),
    attachments,
  }, contract.family, {
    inputs: contract.inputs,
    outputs: contract.outputs,
    attachments,
  });
  const topology = analyzeSurfacePatchTopology(reference);
  assert.equal(reference.family, contract.family);
  assert.equal(reference.sourceFaceCount, sourceFaceCount);
  assert.equal(reference.sourceVertexCount, sourceVertexCount);
  assert.equal(reference.samplingTopology, 'triangle-first');
  assert.equal(reference.refinementScheme, 'isotropic-triangle-remesh+intrinsic-edge-flips');
  assert.equal(reference.boundaryScheme, attachments.length
    ? 'exact-connected-triangle-disk-openings'
    : 'none');
  assert.equal(
    reference.connectivitySource,
    attachments.length
      ? 'punctured-geodesic-triangle-shell'
      : 'geodesic-triangle-shell',
  );
  if (contract.family === 'tube-segment') {
    assert.equal(reference.cycleVertexCounts, undefined);
    assert.equal(reference.openings.length, 2);
  }
  assert.equal(reference.embeddingSource, 'canonical-parametric-primitive');
  assert.ok(reference.shapeFamily);
  assert.equal(reference.shapeFit.evidence, 'canonical-default');
  assert.equal(reference.canonicalForm, topologyReferenceForm(contract.family, attachments.length));
  assert.equal(
    reference.embeddingProfile,
    contract.family === 'tube-segment'
      ? 'boundary-fixed-tube'
      : attachments.length > 1
        ? 'integrated-tubular-junction'
        : contract.family === 'terminal-cap'
          ? 'one-ended-petal'
          : attachments.length === 1
            ? 'one-ended-tapered-cap'
            : 'closed-parametric-shell',
  );
  if (contract.family === 'terminal-cap') {
    assert.equal(reference.shapeFamily, 'petal', 'terminal defaults must be one-ended petals');
  }
  if (reference.embeddingProfile === 'integrated-tubular-junction') {
    const throatRatios = referenceOpeningThroatRatios(reference).sort((left, right) => left - right);
    assert.ok(
      throatRatios[Math.floor(throatRatios.length / 2)] >= 1,
      `junction openings must extend through tubular throats: ${throatRatios}`,
    );
    assert.deepEqual(
      referenceOpeningSeparationDefects(reference),
      { sharedVertices: 0, bridgingFaces: 0 },
      'junction openings must retain at least one body edge between boundary cycles',
    );
  }
  assert.equal(reference.openings.length, attachments.length);
  assert.equal(topology.connectedComponents, 1);
  assert.equal(topology.loopCount, attachments.length);
  assert.equal(topology.eulerCharacteristic, 2 - attachments.length);
  assert.equal(topology.genus, 0);
  assert.equal(topology.simpleBoundary, true);
  assert.equal(topology.overboundEdges, 0);
  assert.equal(topology.vertexLinkDefects, 0);
  assert.equal(topology.orientationDefects, 0);
  assert.ok(
    reference.densityRatio >= 0.65
      && reference.densityRatio <= (attachments.length >= 5 ? 1.80 : 1.45),
    `${contract.family} reference density drifted to ${reference.densityRatio}`,
  );
  const quality = referenceTriangleQuality(reference);
  assert.ok(quality.minimum >= 0.24, `canonical reference contains a skinny triangle: ${quality.minimum}`);
  assert.ok(quality.edgeRatio <= 16, `canonical reference edge ratio is excessive: ${quality.edgeRatio}`);
  assert.ok(quality.edgeCv <= 0.40, `canonical reference edge sampling is uneven: ${quality.edgeCv}`);
  assert.ok(quality.areaCv <= 0.40, `canonical reference face areas are uneven: ${quality.areaCv}`);
  for (const attachment of attachments) {
    const opening = reference.openings.find((candidate) => candidate.edgeId === attachment.edgeId);
    assert.ok(opening);
    assert.equal(opening.loopKey, attachment.loopKey);
    assert.equal(opening.role, attachment.role);
    assert.equal(opening.sourceVertexCount, attachment.loop.vertexCount);
    assert.equal(opening.vertexIndices.length, attachment.loop.vertexCount);
  }
}

{
  const loopVertexCounts = [5, 3, 3, 3, 4, 7, 5, 3, 6];
  const attachments = loopVertexCounts.map((vertexCount, index) => ({
    edgeId: `out:${index}`,
    loopKey: `out:${index}`,
    role: 'outlet',
    loop: { vertexCount },
  }));
  const reference = generateTopologyPartReference(null, {
    faceIndices: Array.from({ length: 125 }, (_, index) => index),
    vertexIndices: Array.from({ length: 77 }, (_, index) => index),
    attachments,
  }, 'root-junction', { inputs: 0, outputs: attachments.length, attachments });
  const topology = analyzeSurfacePatchTopology(reference);
  const quality = referenceTriangleQuality(reference);
  const throatRatios = referenceOpeningThroatRatios(reference).sort((left, right) => left - right);
  assert.deepEqual(reference.openings.map((opening) => opening.vertexIndices.length), loopVertexCounts);
  assert.deepEqual(
    referenceOpeningSeparationDefects(reference),
    { sharedVertices: 0, bridgingFaces: 0 },
  );
  assert.equal(topology.loopCount, attachments.length);
  assert.equal(topology.eulerCharacteristic, 2 - attachments.length);
  assert.ok(reference.densityRatio <= 1.80, `crowded root density drifted to ${reference.densityRatio}`);
  assert.ok(reference.junctionArmScale >= 0.48);
  assert.ok(throatRatios[Math.floor(throatRatios.length / 2)] >= 1);
  assert.ok(quality.minimum >= 0.24);
  assert.ok(quality.edgeRatio <= 16);
}

{
  const attachments = [
    { edgeId: 'in', loopKey: 'in', role: 'inlet', loop: { vertexCount: 18 } },
    { edgeId: 'out', loopKey: 'out', role: 'outlet', loop: { vertexCount: 18 } },
  ];
  const reference = generateTopologyPartReference(null, {
    faceIndices: Array.from({ length: 108 }, (_, index) => index),
    vertexIndices: Array.from({ length: 60 }, (_, index) => index),
    attachments,
  }, 'tube-segment', { inputs: 1, outputs: 1, attachments });
  const topology = analyzeSurfacePatchTopology(reference);
  const quality = referenceTriangleQuality(reference);
  assert.equal(reference.connectivitySource, 'punctured-geodesic-triangle-shell');
  assert.equal(reference.cycleVertexCounts, undefined);
  assert.deepEqual(reference.openings.map((opening) => opening.vertexIndices.length), [18, 18]);
  assert.equal(topology.loopCount, 2);
  assert.equal(topology.genus, 0);
  assert.ok(reference.densityRatio <= 1.45);
  assert.ok(quality.minimum >= 0.24);
  assert.ok(quality.edgeRatio <= 16);
}

{
  const attachments = [
    { edgeId: 'in', loopKey: 'in', role: 'inlet', loop: { vertexCount: 4 } },
    { edgeId: 'out:0', loopKey: 'out:0', role: 'outlet', loop: { vertexCount: 4 } },
    { edgeId: 'out:1', loopKey: 'out:1', role: 'outlet', loop: { vertexCount: 4 } },
  ];
  const reference = generateTopologyPartReference(null, {
    faceIndices: Array.from({ length: 27 }, (_, index) => index),
    vertexIndices: Array.from({ length: 19 }, (_, index) => index),
    attachments,
  }, 'branched-tube', { inputs: 1, outputs: 2, attachments });
  const topology = analyzeSurfacePatchTopology(reference);
  const quality = referenceTriangleQuality(reference);
  assert.equal(topology.loopCount, 3);
  assert.equal(topology.genus, 0);
  assert.ok(reference.sourceFaceCount < reference.indices.length / 3);
  assert.ok(quality.minimum >= 0.24);
  assert.ok(quality.edgeRatio <= 16);
}

{
  const attachment = {
    edgeId: 'in',
    loopKey: 'in',
    role: 'inlet',
    loop: { vertexCount: 7 },
  };
  const reference = generateTopologyPartReference(null, {
    faceIndices: Array.from({ length: 33 }, (_, index) => index),
    vertexIndices: Array.from({ length: 21 }, (_, index) => index),
    attachments: [attachment],
  }, 'terminal-cap', {
    inputs: 1,
    outputs: 0,
    attachments: [attachment],
  }, {
    family: 'petal',
    parameters: {
      length: 20.4171,
      width: 7.1104,
      thickness: 6.1084,
      baseRatio: 0.617,
      peak: 0.62,
      taper: 0.72,
      openingSign: -1,
    },
    frame: {
      center: [6.5254, 1.4152, 28.8874],
      axes: [
        [0.6491, 0.5669, -0.5072],
        [0.1985, -0.7699, -0.6065],
        [-0.7344, 0.293, -0.6122],
      ],
      extents: [20.4171, 14.2209, 12.2169],
    },
    evidence: 'tree-role+robust-profile',
  });
  const quality = referenceTriangleQuality(reference);
  assert.equal(reference.embeddingProfile, 'one-ended-petal');
  assert.deepEqual(reference.openings.map((opening) => opening.vertexIndices.length), [7]);
  assert.ok(quality.minimum >= 0.45, `fitted petal remained under-relaxed: ${quality.minimum}`);
  assert.ok(quality.edgeRatio <= 6, `fitted petal sampling remained uneven: ${quality.edgeRatio}`);
  assert.ok(quality.edgeCv <= 0.36, `fitted petal edge CV remained high: ${quality.edgeCv}`);
  assert.ok(quality.areaCv <= 0.30, `fitted petal area CV remained high: ${quality.areaCv}`);
}

{
  const attachment = {
    edgeId: 'in',
    loopKey: 'in',
    role: 'inlet',
    loop: { vertexCount: 3 },
  };
  const reference = generateTopologyPartReference(null, {
    faceIndices: Array.from({ length: 91 }, (_, index) => index),
    vertexIndices: Array.from({ length: 48 }, (_, index) => index),
    attachments: [attachment],
  }, 'terminal-cap', {
    inputs: 1,
    outputs: 0,
    attachments: [attachment],
  }, {
    family: 'petal',
    parameters: {
      length: 30.6329,
      width: 11.3636,
      thickness: 10.6505,
      baseRatio: 0.4229,
      peak: 0.2273,
      taper: 0.72,
      openingSign: -1,
    },
    frame: {
      center: [-9.9609, 18.6702, 10.5536],
      axes: [
        [-0.52, 0.54, -0.6618],
        [0.8542, 0.3287, -0.4029],
        [0, -0.7748, -0.6322],
      ],
      extents: [30.6329, 22.7273, 21.3011],
    },
    evidence: 'tree-role+robust-profile',
  });
  const quality = referenceTriangleQuality(reference);
  assert.deepEqual(reference.openings.map((opening) => opening.vertexIndices.length), [3]);
  assert.ok(quality.minimum >= 0.50, `three-ring petal remained under-relaxed: ${quality.minimum}`);
  assert.ok(quality.edgeCv <= 0.28, `three-ring petal edge CV remained high: ${quality.edgeCv}`);
  assert.ok(quality.areaCv <= 0.26, `three-ring petal area CV remained high: ${quality.areaCv}`);
}

{
  const attachment = {
    edgeId: 'in',
    loopKey: 'in',
    role: 'inlet',
    loop: { vertexCount: 4 },
  };
  const reference = generateTopologyPartReference(null, {
    faceIndices: Array.from({ length: 34 }, (_, index) => index),
    vertexIndices: Array.from({ length: 20 }, (_, index) => index),
    attachments: [attachment],
  }, 'terminal-cap', {
    inputs: 1,
    outputs: 0,
    attachments: [attachment],
  }, {
    family: 'cone',
    parameters: {
      length: 23.1941,
      radiusStart: 9.4979,
      radiusEnd: 0,
      thicknessRatio: 0.8756,
      taper: 0.9,
      openingSign: -1,
    },
    frame: {
      center: [-2.3521, -19.042, 9.1419],
      axes: [
        [-0.6018, -0.7923, -0.1005],
        [-0.5679, 0.5129, -0.6437],
        [0.5616, -0.3303, -0.7586],
      ],
      extents: [23.1941, 18.9957, 16.6334],
    },
    evidence: 'tree-role+robust-profile',
  });
  const quality = referenceTriangleQuality(reference);
  assert.equal(reference.embeddingProfile, 'one-ended-tapered-cap');
  assert.deepEqual(reference.openings.map((opening) => opening.vertexIndices.length), [4]);
  assert.ok(quality.minimum >= 0.45, `fitted cone remained under-relaxed: ${quality.minimum}`);
  assert.ok(quality.edgeRatio <= 6, `fitted cone sampling remained uneven: ${quality.edgeRatio}`);
  assert.ok(quality.edgeCv <= 0.36, `fitted cone edge CV remained high: ${quality.edgeCv}`);
  assert.ok(quality.areaCv <= 0.35, `fitted cone area CV remained high: ${quality.areaCv}`);
}

for (const family of PRIMITIVE_FAMILIES) {
  const graph = generatePrimitive(family, referenceParameters(family));
  const topology = validateSurfaceTopology(graph, { minimumVertices: 0, maximumVertices: 10_000 });
  assert.equal(topology.eligible, true, `${family} reference must be a closed orientable sphere-like surface: ${topology.reasons}`);
  assert.equal(topology.eulerCharacteristic, 2, `${family} reference must have Euler characteristic 2`);

  const mesh = buildSurfaceMesh(graph);
  const fit = fitPrimitivePart(mesh, wholeSurfacePart(mesh));
  assert.equal(fit.accepted, true, `${family} reference should clear fit and margin thresholds`);
  assert.equal(fit.family, family, `${family} reference should classify as itself, got ${fit.family}`);
  assert.ok(fit.fitScore >= 0.55, `${family} reference fit is below the canonical threshold`);
  assert.ok(fit.margin >= 0.03, `${family} reference is not separated from its nearest alternative`);
  if (PLATONIC_FAMILIES.has(family)) {
    assert.equal(fit.familyGroup, 'platonic');
    assert.ok(fit.residuals.facet <= 0.05, `${family} reference should retain coherent facet patches`);
    assert.ok(fit.residuals.convexity >= 0.95, `${family} reference should remain convex`);
  }
  const morphology = analyzeMorphology(graph, {
    minimumVertices: 0,
    maximumVertices: 10_000,
    geometryValidation: false,
    segmentation: {
      maximumParts: 1,
      minimumRegionFaces: 4,
      minimumPartFaceRatio: 0,
      minimumTipFaces: 1,
      minimumTipFaceRatio: 0,
      minimumTipAreaRatio: 0,
      minimumBandFaces: 1,
    },
  });
  assert.equal(
    morphology.parts[0].referenceFit.family,
    family,
    `${family} should select the same thoroughly fitted inspector primitive`,
  );
  assert.equal(morphology.parts[0].topologyReference.shapeFamily, family);
  assert.ok(['surface-confirmed', 'facet-confirmed'].includes(morphology.parts[0].referenceFit.evidence));
}

{
  const graph = triangularBipyramidFixture();
  const mesh = buildSurfaceMesh(graph);
  const fit = fitPrimitivePart(mesh, {
    faceIndices: [3, 4, 5],
    vertexIndices: [1, 2, 3, 4],
  });
  assert.equal(fit.accepted, true, 'an attached open tetrahedral lobe should remain classifiable');
  assert.equal(fit.family, 'tetrahedron');
  assert.ok(fit.residuals.facet <= 0.05);
  assert.ok(fit.residuals.convexity >= 0.95);
}

{
  const graph = branchedSphereFixture();
  const topology = validateSurfaceTopology(graph, { minimumVertices: 0, maximumVertices: 10_000 });
  assert.equal(topology.eligible, true, `branched fixture must remain one closed sphere-like surface: ${topology.reasons}`);
  const decomposition = segmentSurfaceParts(graph);
  assert.ok(decomposition.terminalCandidates >= 4, 'contour-tree plateaus should detect the four graph-separated tips');
  assert.ok(decomposition.retainedTerminals >= 3, 'clear branch necks should survive minimum-part pruning');
  const body = decomposition.regions.find((region) => region.kind === 'body');
  assert.ok(body?.faceIndices.length, 'branch decomposition should retain an explicit connected core region');
  assert.equal(body.geodesicStart, 0, 'the body region should contain the root contour');
  for (const terminal of decomposition.regions.filter((region) => region.kind === 'terminal')) {
    assert.equal(terminal.topology.valid, true, 'terminal cuts must leave a connected genus-zero patch');
    assert.equal(terminal.topology.tipCount, 1, 'one primitive terminal may contain only one structural tip');
    assert.equal(terminal.separation.loopCount, 1, 'every terminal must attach through one simple loop');
  }
  const assignedFaces = decomposition.regions.flatMap((region) => region.faceIndices);
  assert.equal(new Set(assignedFaces).size, graph.indices.length / 3, 'body and terminal regions must partition the connected surface');
}

{
  const graph = branchedSphereFixture();
  const decomposition = segmentSurfaceParts(graph, {
    ...topologyTreeOptions(),
    maximumParts: 4,
  });
  assert.equal(decomposition.persistentTipCandidates, 4);
  assert.equal(decomposition.maximumPersistentTips, 2);
  assert.equal(decomposition.terminalCandidates, 2);
  assert.equal(decomposition.prunedPersistentTips, 2);
  assert.ok(decomposition.regions.length <= 4, 'the retained merge tree must respect its part budget');
  assert.equal(decomposition.tree.valid, true, 'tip budgeting must leave a complete rather than truncated part tree');
  for (const terminal of decomposition.regions.filter((region) => region.kind === 'terminal')) {
    assert.equal(terminal.topology.unresolvedTipCount, 0);
  }
}

{
  const graph = branchedSphereFixture();
  const decomposition = segmentSurfaceParts(graph, {
    ...topologyTreeOptions(),
    minimumRegionFaces: 65,
  });
  assert.ok(decomposition.unsupportedPersistentTips > 0);
  assert.ok(decomposition.terminalCandidates < decomposition.persistentTipCandidates);
  assert.equal(
    decomposition.prunedPersistentTips,
    decomposition.persistentTipCandidates - decomposition.terminalCandidates,
  );
  assert.equal(decomposition.tree.valid, true, 'unsupported leaf cuts must simplify before tree materialization');
  assert.ok(decomposition.regions.every((region) => region.topology.unresolvedTipCount === 0));
}

{
  const specification = {
    children: [
      {
        children: [
          {},
          {
            children: [{}, {}],
          },
        ],
      },
      {},
    ],
  };
  const graph = generateTopologyTreePrimitive(specification, { branchLength: 5 });
  const topology = validateSurfaceTopology(graph, { minimumVertices: 0, maximumVertices: 10_000 });
  assert.equal(topology.eligible, true, `tree primitive must remain one closed sphere-like surface: ${topology.reasons}`);

  const decomposition = segmentSurfaceParts(graph, topologyTreeOptions());
  assert.equal(decomposition.tree.valid, true, 'nested branch regions must form one valid rooted tree');
  assert.ok(decomposition.tree.maximumDepth >= 3, 'recursive branches must survive as multiple tree levels');
  assert.ok(decomposition.tree.branchNodes >= 2, 'recursive fixture must retain more than one junction node');
  assert.equal(decomposition.tree.edgeCount, decomposition.regions.length - 1);
  assert.ok(
    decomposition.regions.some((region) => region.parentId !== null && region.topology.outputEdgeCount >= 2),
    'a nested non-root branched-tube region must be materialized',
  );
  for (const region of decomposition.regions.filter((entry) => entry.separation?.evidence === 'tree-merge')) {
    assert.ok(
      region.separation.rootPeakExpansionRatio >= 1.15,
      'structural merge-tree cuts must sit on a supported root-side width expansion',
    );
  }

  for (const region of decomposition.regions) {
    const expectedLoops = region.topology.inputEdgeCount + region.topology.outputEdgeCount;
    assert.equal(region.topology.boundaryLoopCount, expectedLoops, 'every tree edge must map to one region boundary loop');
    assert.equal(region.topology.eulerCharacteristic, 2 - expectedLoops, 'region Euler characteristic must match its tree degree');
    assert.equal(region.topology.genus, 0, 'canonical tree regions cannot contain handles');
    assert.equal(region.topology.treeMapped, true, 'region attachment loops must map bijectively to tree edges');
    const fit = fitTopologyPrimitivePart(decomposition.mesh, region);
    assert.equal(
      fit.accepted,
      true,
      `${region.kind} should match its topology primitive: ${JSON.stringify(fit.residuals)}`,
    );
    if (region.topology.inputEdgeCount === 1 && region.topology.outputEdgeCount >= 2) {
      assert.equal(fit.family, 'branched-tube');
      assert.equal(fit.parameters.outputs, region.topology.outputEdgeCount);
    }
  }

  for (const edge of decomposition.tree.edges) {
    const parent = decomposition.regions.find((region) => String(region.id) === String(edge.parentId));
    const child = decomposition.regions.find((region) => String(region.id) === String(edge.childId));
    assert.ok(parent.attachments.some((attachment) => attachment.edgeId === edge.id && attachment.loopKey === edge.loopKey));
    assert.ok(child.attachments.some((attachment) => attachment.edgeId === edge.id && attachment.loopKey === edge.loopKey));
  }

  const dense = subdividePrimitiveTopology(graph, 1);
  const denseDecomposition = segmentSurfaceParts(dense, topologyTreeOptions());
  assert.equal(denseDecomposition.tree.valid, true);
  assert.deepEqual(
    topologyFamilyHistogram(denseDecomposition),
    topologyFamilyHistogram(decomposition),
    'triangle subdivision must not change topology primitive classification',
  );
  const morphologyOptions = {
    minimumVertices: 0,
    maximumVertices: 10_000,
    geometryValidation: false,
    segmentation: topologyTreeOptions(),
  };
  const morphology = analyzeMorphology(graph, morphologyOptions);
  const denseMorphology = analyzeMorphology(dense, morphologyOptions);
  assert.equal(
    morphology.overlay.treeEdges.length,
    morphology.decomposition.tree.edgeCount,
    'the renderer overlay must expose every region-tree edge',
  );
  for (const edge of morphology.overlay.treeEdges) {
    assert.ok(edge.loopVertexIds.length >= 3, 'tree overlays must retain the mapped attachment-loop vertices');
  }
  assert.ok(
    Math.abs(
      denseMorphology.scores.topologyCanonicality
        - morphology.scores.topologyCanonicality,
    ) <= 0.0201,
    `uniform subdivision may only introduce bounded path-normalization error: ${
      morphology.scores.topologyCanonicality
    } vs ${denseMorphology.scores.topologyCanonicality}`,
  );
  for (const part of morphology.parts) {
    const reference = part.topologyReference;
    const referenceTopology = analyzeSurfacePatchTopology({
      nodes: reference.nodes.map(([x, y, z], id) => ({ id, x, y, z })),
      links: [],
      indices: reference.indices,
    });
    assert.equal(reference.family, part.nearestFamily);
    assert.equal(reference.sourceFaceCount, part.faceCount);
    assert.equal(reference.sourceVertexCount, part.vertexCount);
    assert.equal(reference.samplingTopology, 'triangle-first');
    assert.equal(reference.refinementScheme, 'isotropic-triangle-remesh+intrinsic-edge-flips');
    assert.equal(reference.boundaryScheme, part.attachments.length
      ? 'exact-connected-triangle-disk-openings'
      : 'none');
    assert.equal(
      reference.connectivitySource,
      part.attachments.length
        ? 'punctured-geodesic-triangle-shell'
        : 'geodesic-triangle-shell',
    );
    if (part.nearestFamily === 'tube-segment') {
      assert.equal(reference.cycleVertexCounts, undefined);
      assert.equal(reference.openings.length, 2);
    }
    assert.equal(reference.embeddingSource, 'fitted-parametric-primitive');
    assert.equal(reference.shapeFamily, part.referenceFit.family);
    assert.equal(reference.shapeFit.evidence, part.referenceFit.evidence);
    if (part.nearestFamily === 'terminal-cap') {
      assert.ok(
        ['cone', 'capsule', 'petal'].includes(reference.shapeFamily),
        `terminal references cannot use punctured closed shells: ${reference.shapeFamily}`,
      );
      assert.ok(
        part.referenceFit.candidates.every((candidate) => (
          ['cone', 'capsule', 'petal'].includes(candidate.family)
        )),
        'terminal shape candidates must remain one-ended',
      );
    }
    if (part.nearestFamily === 'branched-tube') {
      assert.equal(reference.embeddingProfile, 'integrated-tubular-junction');
      const throatRatios = referenceOpeningThroatRatios(reference).sort((left, right) => left - right);
      assert.ok(
        throatRatios[Math.floor(throatRatios.length / 2)] >= 1,
        `fitted branch openings must retain tubular throats: ${throatRatios}`,
      );
    }
    assert.equal(
      reference.canonicalForm,
      topologyReferenceForm(part.nearestFamily, part.attachments.length),
    );
    assert.equal(reference.anchorMethod, 'role-constrained-fit+cut-loop-directions');
    assert.ok(
      reference.densityRatio >= 0.65 && reference.densityRatio <= 1.45,
      `canonical reference density must track its region: ${reference.densityRatio}; ${
        part.nearestFamily
      }; ${part.faceCount} faces; loops ${part.attachments.map((attachment) => (
        attachment.loop.vertexCount
      )).join(',')}`,
    );
    assert.equal(reference.openings.length, part.attachments.length);
    assert.equal(referenceTopology.connectedComponents, 1);
    assert.equal(referenceTopology.loopCount, part.attachments.length);
    assert.equal(referenceTopology.eulerCharacteristic, 2 - part.attachments.length);
    assert.equal(referenceTopology.genus, 0);
    assert.equal(referenceTopology.simpleBoundary, true);
    assert.equal(referenceTopology.overboundEdges, 0);
    assert.equal(referenceTopology.vertexLinkDefects, 0);
    assert.equal(referenceTopology.orientationDefects, 0);
    const quality = referenceTriangleQuality(reference);
    const minimumQuality = part.faceCount < 40 ? 0.15 : 0.24;
    assert.ok(
      quality.minimum >= minimumQuality,
      `part remesh contains a skinny triangle: ${quality.minimum}; ${
        part.nearestFamily
      }; ${part.faceCount} faces; ${JSON.stringify(reference.topologyQuality)}`,
    );
    assert.ok(quality.edgeRatio <= 16, `part remesh edge ratio is excessive: ${quality.edgeRatio}`);
    for (const attachment of part.attachments) {
      const opening = reference.openings.find((candidate) => (
        candidate.edgeId === attachment.edgeId
        && candidate.loopKey === attachment.loopKey
        && candidate.role === attachment.role
      ));
      assert.ok(opening, 'the generated reference must preserve the selected region tree-edge mapping');
      assert.equal(opening.sourceVertexCount, attachment.loop.vertexCount);
      assert.equal(opening.vertexIndices.length, attachment.loop.vertexCount);
    }
  }
}

{
  const graph = neckedRevolutionFixture();
  const topology = validateSurfaceTopology(graph, { minimumVertices: 0, maximumVertices: 10_000 });
  assert.equal(topology.eligible, true, `necked revolution must remain a closed sphere-like surface: ${topology.reasons}`);
  const decomposition = segmentSurfaceParts(graph);
  assert.equal(
    decomposition.developmentSource,
    'birthAge+rootGeodesic',
    'birth age should order equal-distance branches without geometrically perturbing rootward contour loops',
  );
  assert.equal(decomposition.acceptedNecks, 1, 'one strong closed-loop neck should produce one cut');
  assert.ok(decomposition.balancingCuts >= 1, 'oversized neck sides should receive supported serial cuts');
  assert.equal(
    decomposition.regions.length,
    decomposition.acceptedCuts + 1,
    'every exact contour cut must materialize one additional disjoint region',
  );
  assert.equal(decomposition.tree.valid, true);
  assert.ok(
    decomposition.largestPartFaceRatio <= 1 / 3 + 1e-4,
    `supported serial cuts should bound the largest discretized region: ${
      decomposition.largestPartFaceRatio
    }`,
  );
  const terminal = decomposition.regions.find((region) => region.kind === 'terminal');
  assert.ok(terminal, 'the young side of the neck should be a terminal part');
  assert.equal(terminal.separation.loopCount, 1);
  assert.equal(terminal.separation.patchEulerCharacteristic, 1);
  assert.equal(terminal.separation.tipCount, 1);
  assert.equal(terminal.topology.tipCount, 1);
  const neckRegion = decomposition.regions.find(
    (region) => region.separation?.evidence === 'neck',
  );
  assert.ok(neckRegion, 'the structural neck must remain represented after serial balancing');
  assert.ok(
    neckRegion.separation.rootExpansionRatio >= 1.5,
    'the structural neck cut should precede a rapid root-side width expansion',
  );
  const assignedFaces = decomposition.regions.flatMap((region) => region.faceIndices);
  assert.equal(assignedFaces.length, graph.indices.length / 3);
  assert.equal(new Set(assignedFaces).size, graph.indices.length / 3, 'neck parts must be a non-overlapping face partition');
  const morphology = analyzeMorphology(graph, {
    minimumVertices: 0,
    maximumVertices: 10_000,
    geometryValidation: false,
    segmentation: { minimumRegionFaces: 48, minimumBandFaces: 1 },
  });
  assert.ok(morphology.decomposition.partCount >= 3);
  assert.deepEqual(
    new Set(morphology.parts.map((part) => part.nearestFamily)),
    new Set(['root-junction', 'tube-segment', 'terminal-cap']),
    `a serially balanced one-tip tree must map its body, tubes, and terminal: ${JSON.stringify(morphology.parts.map((part) => ({
      kind: part.kind,
      nearest: part.nearestFamily,
      fit: part.fitScore,
      residuals: part.residuals,
      topology: part.topology,
    })))}`,
  );
  assert.equal(
    morphology.integrity.archiveEligible,
    false,
    `a triangulated-quad revolution with concentrated pole defects must not enter the topology archive: ${
      JSON.stringify({
        scores: morphology.scores,
        parts: morphology.parts.map((part) => ({
          family: part.nearestFamily,
          fit: part.fitScore,
          accepted: part.accepted,
          residuals: part.residuals,
        })),
      })
    }`,
  );
  assert.ok(morphology.scores.selectionQuality >= morphology.scores.quality);
}

{
  const graph = neckedRevolutionFixture(18, [
    { z: 0.25, radius: 0.55 },
    { z: 0.50, radius: 1.05 },
    { z: 0.75, radius: 1.45 },
    { z: 1.00, radius: 1.20 },
    { z: 1.25, radius: 0.40 },
    { z: 1.50, radius: 1.10 },
    { z: 1.75, radius: 1.50 },
    { z: 2.00, radius: 1.20 },
    { z: 2.25, radius: 0.38 },
    { z: 2.50, radius: 1.05 },
    { z: 2.75, radius: 1.40 },
    { z: 3.00, radius: 1.10 },
    { z: 3.25, radius: 0.58 },
  ]);
  const decomposition = segmentSurfaceParts(graph, {
    maximumPartFaceRatio: 1,
    maximumPartAreaRatio: 1,
  });
  assert.ok(
    decomposition.serialNeckCandidates >= 1,
    'a second strong constriction on the same terminal path must remain a serial-neck candidate',
  );
  assert.ok(
    decomposition.acceptedSerialNecks >= 1,
    'serial necks must split a valid branch even when no part-size pressure is active',
  );
  assert.ok(
    decomposition.acceptedNecks >= 2,
    'both strong constrictions should remain represented in the region tree',
  );
  assert.equal(decomposition.balancingCuts, 0);
  assert.equal(decomposition.tree.valid, true);
  assert.ok(decomposition.regions.every((region) => region.topology.valid));
}

{
  const graph = generatePrimitive('ellipsoid', { radii: [1, 1.6, 0.55] });
  const open = { ...graph, indices: graph.indices.slice(3) };
  const openTopology = validateSurfaceTopology(open, { minimumVertices: 0, maximumVertices: 10_000 });
  assert.equal(openTopology.eligible, false, 'a missing face must fail the topology gate');
  assert.ok(openTopology.reasons.includes('surface-boundary'));

  const overbound = { ...graph, indices: [...graph.indices, ...graph.indices.slice(0, 3)] };
  const overboundTopology = validateSurfaceTopology(overbound, { minimumVertices: 0, maximumVertices: 10_000 });
  assert.equal(overboundTopology.eligible, false, 'a duplicated face must fail the topology gate');
  assert.ok(overboundTopology.reasons.includes('non-manifold-edges'));

  const debris = {
    ...graph,
    nodes: [...graph.nodes, { id: 10_001, x: 8, y: 8, z: 8 }, { id: 10_002, x: 9, y: 8, z: 8 }],
  };
  const debrisTopology = validateSurfaceTopology(debris, { minimumVertices: 0, maximumVertices: 10_000 });
  assert.equal(debrisTopology.eligible, false, 'unreferenced vertices must fail surface coverage');
  assert.ok(debrisTopology.reasons.includes('surface-debris'));
}

{
  const graph = generatePrimitive('ellipsoid', { radii: [1, 1.2, 0.8] });
  const undistorted = structuredClone(graph);
  for (const node of graph.nodes) {
    const radial = 0.25 + ((node.id * 73) % 101) / 35;
    node.x *= radial;
    node.y *= 0.5 + ((node.id * 31) % 97) / 60;
    node.z *= 0.3 + ((node.id * 47) % 89) / 45;
    node.birthAge = (node.id * 37) % 113;
  }
  const mesh = buildSurfaceMesh(graph);
  const fit = fitPrimitivePart(mesh, wholeSurfacePart(mesh));
  assert.equal(fit.accepted, false, 'a rough, proportionally similar surface must use the unknown fallback');
  assert.equal(fit.family, 'unknown');
  const morphologyOptions = {
    minimumVertices: 0,
    maximumVertices: 10_000,
    geometryValidation: false,
    segmentation: {
      maximumParts: 1,
      minimumBandFaces: 1,
    },
  };
  const morphology = analyzeMorphology(graph, morphologyOptions);
  const undistortedMorphology = analyzeMorphology(undistorted, morphologyOptions);
  assert.equal(morphology.parts.length, 1);
  assert.equal(
    morphology.parts[0].accepted,
    undistortedMorphology.parts[0].accepted,
    'geometry distortion cannot change topology acceptance for identical connectivity',
  );
  assert.equal(morphology.parts[0].nearestFamily, 'closed-shell');
  assert.equal(morphology.parts[0].geometryFit.accepted, false, 'geometric family fit remains diagnostic');
  assert.equal(
    morphology.scores.selectionQuality,
    undistortedMorphology.scores.selectionQuality,
    'symmetry and geometric deformation cannot participate in topology selection',
  );
  assert.equal(
    morphologyNicheKey(morphology),
    morphologyNicheKey(undistortedMorphology),
    'symmetry and geometric deformation cannot change topology niches',
  );
}

{
  const graph = generateTopologyPartReference(null, {
    faceIndices: Array.from({ length: 180 }, (_, index) => index),
    vertexIndices: Array.from({ length: 92 }, (_, index) => index),
    attachments: [],
  }, 'closed-shell', { inputs: 0, outputs: 0 });
  const irregular = edgeFlippedFixture(graph);
  const options = {
    minimumVertices: 0,
    maximumVertices: 10_000,
    geometryValidation: false,
    geometryDiagnostics: false,
    includeTopologyReference: false,
    segmentation: {
      maximumParts: 1,
      minimumRegionFaces: 4,
      minimumPartFaceRatio: 0,
      minimumTipFaces: 1,
      minimumTipFaceRatio: 0,
      minimumTipAreaRatio: 0,
      minimumBandFaces: 1,
    },
  };
  const canonical = analyzeMorphology(graph, options);
  const mildlyDisturbed = analyzeMorphology(edgeFlippedFixture(graph, 4), options);
  const disturbed = analyzeMorphology(irregular, options);
  const severelyDisturbed = analyzeMorphology(edgeFlippedFixture(graph, 20), options);
  const subdivided = analyzeMorphology(subdividePrimitiveTopology(irregular, 1), options);
  assert.equal(canonical.parts[0].fitScore, 1, 'regular sampling singularities belong to the canonical reference');
  assert.equal(disturbed.integrity.hardEligible, true, 'legal edge flips must preserve global surface topology');
  assert.equal(disturbed.parts[0].nearestFamily, 'closed-shell');
  assert.ok(
    disturbed.parts[0].fitScore < canonical.parts[0].fitScore,
    'distributed combinatorial defects must reduce topology primitive closeness',
  );
  assert.ok(
    mildlyDisturbed.parts[0].fitScore > disturbed.parts[0].fitScore
      && disturbed.parts[0].fitScore > severelyDisturbed.parts[0].fitScore,
    `topology score must remain directional across defect counts: ${
      mildlyDisturbed.parts[0].fitScore
    } > ${disturbed.parts[0].fitScore} > ${severelyDisturbed.parts[0].fitScore}`,
  );
  assert.equal(
    subdivided.parts[0].fitScore,
    disturbed.parts[0].fitScore,
    'uniform face subdivision cannot change combinatorial topology cleanliness',
  );
}

{
  const graph = generatePrimitive('ellipsoid', { radii: [1, 1.6, 0.55] });
  const segmentationOptions = {
    minimumRegionFaces: 4,
    minimumPartFaceRatio: 0,
    minimumTipFaces: 1,
    minimumTipFaceRatio: 0,
    minimumBandFaces: 1,
  };
  const baseline = segmentSurfaceParts(graph, segmentationOptions);
  for (const node of graph.nodes) {
    node.birthAge = (node.id * 37) % 113;
    node.generation = (node.id * 19) % 67;
  }
  const decomposition = segmentSurfaceParts(graph, segmentationOptions);
  assert.ok(
    decomposition.rawTerminalCandidates >= decomposition.terminalCandidates,
    'persistent simplification cannot create structural tips absent from the root-geodesic field',
  );
  assert.equal(decomposition.terminalCandidates, 1, 'one smooth primitive should retain one persistent structural tip');
  assert.equal(
    decomposition.acceptedNecks,
    baseline.acceptedNecks,
    'birth-age metadata must not perturb the geometric contour shells',
  );
}

{
  const graph = generateTopologyPartReference(null, {
    faceIndices: Array.from({ length: 180 }, (_, index) => index),
    vertexIndices: Array.from({ length: 92 }, (_, index) => index),
    attachments: [],
  }, 'closed-shell', { inputs: 0, outputs: 0 }, {
    family: 'ellipsoid',
    parameters: { radii: [1, 1.6, 0.55] },
    accepted: true,
    fitScore: 1,
    margin: 1,
    residual: 0,
    evidence: 'canonical-test',
  });
  const morphology = analyzeMorphology(graph, {
    minimumVertices: 0,
    maximumVertices: 10_000,
    geometryValidation: false,
    segmentation: { minimumRegionFaces: 4, minimumBandFaces: 1 },
  });
  assert.equal(morphology.decomposition.acceptedNecks, 0, 'a smooth primitive should not invent an internal part boundary');
  assert.equal(morphology.decomposition.partCount, 1, 'a smooth primitive should remain one part');
  assert.equal(morphology.integrity.hardEligible, true);
  assert.equal(
    morphology.integrity.promotionEligible,
    true,
    `canonical reference must clear promotion: ${JSON.stringify({
      score: morphology.scores,
      fit: morphology.parts[0].fitScore,
      residuals: morphology.parts[0].residuals,
    })}`,
  );
  assert.equal(morphology.integrity.archiveEligible, true);
  assert.equal(morphology.niche.bodyFamily, 'closed-shell');
  assert.equal(morphology.parts[0].topologyReference.sourceFaceCount, graph.indices.length / 3);
  assert.equal(morphology.parts[0].topologyReference.sourceVertexCount, graph.nodes.length);
  assert.ok(morphology.parts[0].topologyReference.densityRatio >= 0.65);
  assert.ok(morphology.parts[0].topologyReference.densityRatio <= 1.45);
  assert.equal(morphology.parts[0].topologyReference.openings.length, 0);
  assert.ok(morphology.scores.quality > 0);
  assert.ok(morphology.scores.selectionQuality >= morphology.scores.quality);
  assert.equal(morphology.scores.branchingSimplicity, 1);
  assert.equal(morphology.scores.cutRingThickness, 1);
  assert.ok(morphology.symmetry.mappingCoverage >= 0.75);
  assert.equal(morphology.overlay.topologySignature, topologySignature(graph));
  assert.equal(morphology.overlay.facePartIds.length, graph.indices.length / 3);

  const configHash = evolutionConfigHash({ evaluatorVersion: 13, test: true });
  assert.equal(configHash, evolutionConfigHash({ test: true, evaluatorVersion: 13 }), 'config hashes must ignore object key order');
  const archive = new MapElitesArchive(configHash);
  const elite = {
    id: 'ellipsoid',
    genotypeHex: '00',
    contextSource: [],
    score: morphology.scores.quality,
    verified: true,
    morphology,
  };
  assert.equal(archive.insert(elite), true);
  assert.equal(archive.size, 1);
  assert.equal(archive.champion(), elite);
  assert.equal(archive.entries()[0].nicheKey, morphologyNicheKey(morphology));
  assert.equal(archive.insert({ ...elite, id: 'weaker', score: elite.score - 1 }), false);
  assert.equal(archive.insert({ ...elite, id: 'provisional', verified: false, score: elite.score + 1 }), false);
  assert.equal(archive.insert({
    ...elite,
    id: 'uncanonical',
    score: elite.score + 1,
    morphology: {
      ...morphology,
      integrity: { ...morphology.integrity, archiveEligible: false },
    },
  }), false);
}

{
  const lanes = Array.from({ length: 100 }, (_, index) => mutationLane(index, 100));
  assert.equal(lanes.filter((lane) => lane === 'local').length, 45);
  assert.equal(lanes.filter((lane) => lane === 'medium').length, 25);
  assert.equal(lanes.filter((lane) => lane === 'broad').length, 15);
  assert.equal(lanes.filter((lane) => lane === 'fresh').length, 15);
}

{
  const candidate = (id, score, cleanliness, coverage) => ({
    id,
    score,
    genotype: { id },
    morphology: {
      integrity: { hardEligible: true },
      niche: {
        bodyFamily: 'branched-tube',
        terminalFamily: 'terminal-cap',
        terminalCount: '4',
        treeDepth: '2',
        branching: 'binary',
      },
      scores: {
        combinatorialCleanliness: cleanliness,
        selectionCoverage: coverage,
        weakPartRobustness: score / 100,
      },
      decomposition: { partCount: 8 },
    },
  });
  const entries = [
    candidate('leader', 100, 0.2, 0.2),
    candidate('same:1', 99, 0.2, 0.2),
    candidate('same:2', 98, 0.2, 0.2),
    candidate('same:3', 97, 0.2, 0.2),
    candidate('frontier', 80, 0.8, 0.8),
  ];
  const retained = retainProvisionalCandidates(entries, 4, entries[0]);
  assert.ok(retained.includes(entries[0]));
  assert.ok(retained.includes(entries[4]), 'the provisional pool must retain topology-diverse stepping stones');
  assert.equal(selectProvisionalParent(entries, 'local', () => 0), entries[0]);
  assert.equal(
    selectProvisionalParent(entries, 'medium', () => 0.999),
    entries[4],
    'medium mutation must be able to leave the single-champion lineage',
  );
  assert.equal(selectProvisionalParent(entries, 'fresh', () => 0), null);
}

{
  const defaults = createTopologyEvolutionObjective();
  assert.equal(defaults.version, 4);
  assert.equal(defaults.segmentation.minimumRegionFaces, 24);
  assert.equal(defaults.segmentation.minimumPartFaceRatio, 0.025);
  assert.equal(defaults.matching.weights.keyVertices, 0.55);
  assert.equal(defaults.matching.weights.rings, 0.05);
  assert.equal(defaults.fitness.branchingHalfScore, 2);
  assert.equal(defaults.fitness.minimumCutRingDiameter, 0.06);
  assert.equal(defaults.fitness.targetCutRingDiameter, 0.18);
  assert.equal(defaults.fitness.weights.branchingSimplicity, 0.2);
  assert.equal(defaults.fitness.weights.cutRingThickness, 0.2);

  const objective = createTopologyEvolutionObjective({
    segmentation: {
      minimumRegionFaces: 56,
      minimumPartFaceRatio: 0.04,
      maximumPartFaceRatio: 0.28,
      minimumFacesPerBoundaryEdge: 3,
      neckContourWindow: 3,
      minimumSerialNeckProminence: 1.4,
      maximumParts: 18,
    },
    matching: {
      pathRatioTolerance: 1.4,
      weights: { rings: 1, keyVertices: 2, paths: 1, branches: 0 },
    },
    fitness: {
      branchingHalfScore: 3,
      minimumCutRingDiameter: 0.08,
      targetCutRingDiameter: 0.24,
      weights: {
        partSimilarity: 4,
        weakPartRobustness: 2,
        classifiedCoverage: 1,
        treeMapping: 1,
        branchingSimplicity: 1,
        cutRingThickness: 1,
      },
    },
  });
  assert.ok(objective instanceof TopologyEvolutionObjective);
  assert.equal(objective.version, 4);
  assert.equal(objective.segmentation.minimumRegionFaces, 56);
  assert.equal(objective.segmentation.minimumPartFaceRatio, 0.04);
  assert.equal(objective.segmentation.maximumPartFaceRatio, 0.28);
  assert.equal(objective.segmentation.minimumFacesPerBoundaryEdge, 3);
  assert.equal(objective.segmentation.neckContourWindow, 3);
  assert.equal(objective.segmentation.minimumSerialNeckProminence, 1.4);
  assert.equal(objective.segmentation.maximumParts, 18);
  assert.equal(objective.matching.pathRatioTolerance, 1.4);
  assert.equal(objective.matching.weights.rings, 0.25);
  assert.equal(objective.matching.weights.keyVertices, 0.5);
  assert.equal(objective.matching.weights.branches, 0);
  assert.equal(objective.fitness.branchingHalfScore, 3);
  assert.equal(objective.fitness.minimumCutRingDiameter, 0.08);
  assert.equal(objective.fitness.targetCutRingDiameter, 0.24);
  assert.equal(objective.fitness.weights.partSimilarity, 0.4);
  assert.equal(objective.fitness.weights.treeMapping, 0.1);
  assert.equal(objective.fitness.weights.branchingSimplicity, 0.1);
  assert.equal(objective.fitness.weights.cutRingThickness, 0.1);
  assert.equal(Object.isFrozen(objective), true);
  assert.equal(Object.isFrozen(objective.segmentation), true);
}

console.log('primitive evolution invariants passed');
