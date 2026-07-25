import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DoubleSide } from 'three';

import { Hypergraph } from '../src/flower/hypergraph.js';
import { Chemical, ChemicalRegistry } from '../src/flower/chemical.js';
import { Cell } from '../src/flower/cell.js';
import { Flower } from '../src/flower/flower.js';
import { Gene, Genotype, compileGeneContract } from '../src/flower/genotype.js';
import { GeneVM } from '../src/flower/genevm.js';
import { structuralKeyOf } from '../src/flower/determinism.js';
import { constrainEdgeLengths } from '../src/flower/edgeConstraints.js';
import { separateVertices } from '../src/flower/vertexSeparation.js';
import { relaxGeometryConstraints } from '../src/flower/geometryConstraints.js';
import { PHYSICS_CONFIG } from '../src/flower/physicsConfig.js';
import { PhysicsXPBD } from '../src/flower/physicsXPBD.js';
import { prepareTopologyHandoff } from '../src/flower/topologyHandoff.js';
import { orientTriangleIndices, triangleSignedVolume } from '../src/flower/triangleOrientation.js';
import { createFlowerSurfaceMaterial } from '../src/flower/flowerSurfaceMaterial.js';
import { normalizeFlowerRenderSize } from '../src/flower/flowerRenderProfile.js';
import {
  spectrumToLinearRgb,
  VISIBLE_WAVELENGTHS,
} from '../src/flower/molecularSpectrum.js';
import { exportFlowerSnapshot, hydrateFlowerSnapshot } from '../src/flower/specimenSnapshot.js';

function assertGraphLinksArePhysicsSafe(graphData) {
  const seen = new Set();
  for (const link of graphData.links) {
    assert.notEqual(link.source, link.target, 'graph data must not contain self-links');
    const key = `${Math.min(link.source, link.target)}-${Math.max(link.source, link.target)}`;
    assert.equal(seen.has(key), false, `duplicate physics link ${key}`);
    seen.add(key);
  }
}

function makeContextSource(name, amount = 100) {
  const chemical = new Chemical(name);
  chemical.generateRandom(4);
  return [{ chemical, amount }];
}

function assertAlmostEqual(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: expected ${expected}, got ${actual}`);
}

function descriptorFromBytes(bytes) {
  return bytes.reduce((descriptor, byte, index) => descriptor | (BigInt(byte) << BigInt(index * 8)), 0n);
}

function assertHypergraphIndexesCoherent(graph, message = 'hypergraph indexes should match edge scans') {
  const edgeKeys = [...graph.edges].map((edge) => graph.edgeKey(edge)).sort();
  assert.deepEqual([...graph.edgeByKey.keys()].sort(), edgeKeys, `${message}: edgeByKey`);

  const faceKeys = [...graph.edges]
    .map((edge) => graph.edgeArray(edge))
    .filter((edge) => edge.length === 3)
    .map((edge) => graph.edgeKey(edge))
    .sort();
  assert.deepEqual([...graph.faceByKey.keys()].sort(), faceKeys, `${message}: faceByKey`);
  assert.deepEqual(graph.surfaceFaces().map((face) => graph.edgeKey(face)), faceKeys, `${message}: surfaceFaces`);

  for (const vertex of graph.getAllVertices()) {
    const expectedEdgeKeys = edgeKeys.filter((key) => graph.edgeByKey.get(key)?.includes(vertex));
    const expectedFaceKeys = faceKeys.filter((key) => graph.faceByKey.get(key)?.includes(vertex));
    assert.deepEqual([...(graph.edgesByVertex.get(vertex) || [])].sort(), expectedEdgeKeys, `${message}: edgesByVertex ${vertex}`);
    assert.deepEqual([...(graph.facesByVertex.get(vertex) || [])].sort(), expectedFaceKeys, `${message}: facesByVertex ${vertex}`);
    assert.equal(graph.localRewriteTopology(vertex)?.incidentFaces || 0, expectedFaceKeys.length, `${message}: incidentFaces ${vertex}`);
  }

  const pairToFaces = new Map();
  for (const faceKey of faceKeys) {
    for (const pairKey of graph.edgePairKeys(graph.faceByKey.get(faceKey))) {
      if (!pairToFaces.has(pairKey)) pairToFaces.set(pairKey, []);
      pairToFaces.get(pairKey).push(faceKey);
    }
  }
  for (const [pairKey, expected] of pairToFaces.entries()) {
    assert.deepEqual([...(graph.facesByPair.get(pairKey) || [])].sort(), expected.sort(), `${message}: facesByPair ${pairKey}`);
    assert.equal(graph.localSurfacePairCount(pairKey), expected.length, `${message}: localSurfacePairCount ${pairKey}`);
  }
}

function makeTestChemical(name, nodes = 4) {
  const chemical = new Chemical(name);
  chemical.generateRandom(nodes);
  return ChemicalRegistry.register(chemical);
}

function makeLinearChemical(name, nodeCount, valence = 2) {
  const chemical = new Chemical(name);
  for (let i = 0; i < nodeCount; i++) {
    chemical.nodes.push({
      atomId: i,
      id: i,
      type: Chemical.composeAtomType({ valence, enByte: 128 + i * 7, radiusByte: 128 }),
      charge: 0,
      x: 0,
      y: 0,
      z: 0,
    });
  }
  for (let i = 1; i < nodeCount; i++) {
    chemical.edges.push([i - 1, i, 0]);
  }
  chemical.initTopology();
  return chemical;
}

function makeTraitChemical(id, traits, motifHash = 0.25) {
  return {
    id,
    getStructuralKey: () => `trait:${id}`,
    getDescriptor: () => descriptorFromBytes([128, 128, 128, 128, 128, 128, 128, 128]),
    getTraitVector: () => new Float32Array(traits),
    getMotifSpectrum: () => [{ hash: `m${id}`, hashUnit: motifHash, radius: 1, count: 1, weight: 4 }],
    getSiteDescriptors: () => [{
      atomIndex: 0,
      values: [0, traits[8] || 0, traits[4] || 0, traits[12] || 0, traits[6] || 0, traits[9] || 0, traits[11] || 0, traits[4] || 0],
      score: 1,
      free: traits[8] || 0,
      strain: traits[9] || 0,
      accessibility: traits[6] || 0,
      polarity: traits[4] || 0,
    }],
  };
}

function geometryDistanceSummary(nodes, links) {
  const linkKeys = new Set();
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  let minEdge = Infinity;
  let maxEdge = 0;
  for (const link of links) {
    const source = nodeById.get(link.source);
    const target = nodeById.get(link.target);
    if (!source || !target) continue;
    const key = `${Math.min(link.source, link.target)}-${Math.max(link.source, link.target)}`;
    linkKeys.add(key);
    const length = Math.hypot(
      (Number(source.x) || 0) - (Number(target.x) || 0),
      (Number(source.y) || 0) - (Number(target.y) || 0),
      (Number(source.z) || 0) - (Number(target.z) || 0),
    );
    minEdge = Math.min(minEdge, length);
    maxEdge = Math.max(maxEdge, length);
  }

  let minNonLink = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      const key = `${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`;
      if (linkKeys.has(key)) continue;
      minNonLink = Math.min(minNonLink, Math.hypot(
        (Number(a.x) || 0) - (Number(b.x) || 0),
        (Number(a.y) || 0) - (Number(b.y) || 0),
        (Number(a.z) || 0) - (Number(b.z) || 0),
      ));
    }
  }

  return {
    minEdge: Number.isFinite(minEdge) ? minEdge : 0,
    maxEdge,
    minNonLink: Number.isFinite(minNonLink) ? minNonLink : 0,
  };
}

function signedTriangleVolume(nodes, indices) {
  let total = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = nodes[indices[i]];
    const b = nodes[indices[i + 1]];
    const c = nodes[indices[i + 2]];
    if (!a || !b || !c) continue;
    total += (
      a.x * (b.y * c.z - b.z * c.y)
      + a.y * (b.z * c.x - b.x * c.z)
      + a.z * (b.x * c.y - b.y * c.x)
    ) / 6;
  }
  return total;
}

function directedSurfaceEdgeBalance(indices) {
  const counts = new Map();
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const tri = [indices[i], indices[i + 1], indices[i + 2]];
    for (let j = 0; j < 3; j++) {
      const a = tri[j];
      const b = tri[(j + 1) % 3];
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      const direction = a < b ? 1 : -1;
      counts.set(key, (counts.get(key) || 0) + direction);
    }
  }
  return counts;
}

function vectorSub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function vectorCross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function vectorDot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function segmentIntersectsTriangle(p0, p1, a, b, c) {
  const epsilon = 1e-7;
  const direction = vectorSub(p1, p0);
  const edge1 = vectorSub(b, a);
  const edge2 = vectorSub(c, a);
  const h = vectorCross(direction, edge2);
  const det = vectorDot(edge1, h);
  if (Math.abs(det) < epsilon) return false;
  const invDet = 1 / det;
  const s = vectorSub(p0, a);
  const u = invDet * vectorDot(s, h);
  if (u <= epsilon || u >= 1 - epsilon) return false;
  const q = vectorCross(s, edge1);
  const v = invDet * vectorDot(direction, q);
  if (v <= epsilon || u + v >= 1 - epsilon) return false;
  const t = invDet * vectorDot(edge2, q);
  return t > epsilon && t < 1 - epsilon;
}

function countEdgeTriangleIntersections(nodes, indices) {
  const triangles = [];
  const edgeMap = new Map();
  const adjacency = new Map(nodes.map((_, index) => [index, new Set()]));
  const addEdge = (a, b) => {
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    edgeMap.set(key, [a, b]);
    adjacency.get(a)?.add(b);
    adjacency.get(b)?.add(a);
  };

  for (let i = 0; i + 2 < indices.length; i += 3) {
    const tri = [indices[i], indices[i + 1], indices[i + 2]];
    triangles.push(tri);
    addEdge(tri[0], tri[1]);
    addEdge(tri[1], tri[2]);
    addEdge(tri[2], tri[0]);
  }

  let intersections = 0;
  const graphDistance = (starts, targets) => {
    const targetSet = new Set(targets);
    const visited = new Set(starts);
    const queue = starts.map((index) => ({ index, distance: 0 }));
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const item = queue[cursor];
      if (targetSet.has(item.index)) return item.distance;
      for (const next of adjacency.get(item.index) || []) {
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push({ index: next, distance: item.distance + 1 });
      }
    }
    return Infinity;
  };
  const edges = Array.from(edgeMap.values());
  for (const [edgeA, edgeB] of edges) {
    const p0 = nodes[edgeA];
    const p1 = nodes[edgeB];
    if (!p0 || !p1) continue;
    for (const tri of triangles) {
      if (tri.includes(edgeA) || tri.includes(edgeB)) continue;
      const a = nodes[tri[0]];
      const b = nodes[tri[1]];
      const c = nodes[tri[2]];
      if (!a || !b || !c) continue;
      if (graphDistance([edgeA, edgeB], tri) <= 2) continue;
      if (segmentIntersectsTriangle(p0, p1, a, b, c)) intersections++;
    }
  }
  return intersections;
}

function rounded(value) {
  return Number(value || 0).toFixed(6);
}

function chemicalMapSignature(map) {
  return Array.from(map.entries())
    .map(([id, item]) => ({
      id,
      key: structuralKeyOf(item.chemical),
      amount: rounded(item.amount),
    }))
    .sort((a, b) => `${a.key}:${a.id}`.localeCompare(`${b.key}:${b.id}`));
}

function flowerSignature(flower) {
  return JSON.stringify({
    age: flower.age,
    expressionProgress: rounded(flower.getExpressionProgress()),
    graph: Array.from(flower.graph.edges)
      .map((edge) => flower.graph.edgeArray(edge).slice().sort((a, b) => a - b))
      .sort((a, b) => a.join('-').localeCompare(b.join('-'))),
    externalChemicals: chemicalMapSignature(flower.externalChemicals),
    cells: flower.cells
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((cell) => ({
        id: cell.id,
        generation: cell.generation,
        activeGeneIndex: cell.activeGeneIndex,
        expressionCursor: cell.expressionCursor,
        lastExpressionGeneIndex: cell.lastExpressionGeneIndex,
        descriptor: BigInt.asUintN(64, cell.descriptor).toString(16),
        age: cell.metrics.age,
        mass: rounded(cell.metrics.mass),
        position: {
          x: rounded(cell.position?.x),
          y: rounded(cell.position?.y),
          z: rounded(cell.position?.z),
        },
        chemicals: chemicalMapSignature(cell.chemicalContext),
      })),
    particles: flower.particles.map((particle) => ({
      id: particle.id,
      sourceCellId: particle.sourceCellId,
      moleculeKey: structuralKeyOf(particle.chemical),
      amount: rounded(particle.amount),
      ttl: particle.ttl,
      offset: particle.offset,
      velocity: {
        x: rounded(particle.velocity?.x),
        y: rounded(particle.velocity?.y),
        z: rounded(particle.velocity?.z),
      },
    })),
    seeds: flower.seeds.map((seed) => ({
      id: seed.id,
      sourceCellId: seed.sourceCellId,
      ageCreated: seed.ageCreated,
      genotypeHex: seed.genotypeHex,
      descriptor: seed.descriptor,
      chemicals: (seed.chemicalContext || [])
        .map((item) => ({
          key: structuralKeyOf(Chemical.fromSerialized(item.molecule)),
          amount: rounded(item.amount),
        }))
        .sort((a, b) => a.key.localeCompare(b.key)),
    })),
  });
}

async function growDeterministicSignature(genotypeHex, serializedContext, steps) {
  ChemicalRegistry.clear();
  const flower = new Flower(Genotype.fromHexString(genotypeHex), {
    contextMode: 'autoinject',
    contextFluxRate: 0.08,
    contextSource: serializedContext.map((item) => ({
      chemical: Chemical.fromSerialized(item.molecule),
      amount: item.amount,
    })),
  });
  for (let i = 0; i < steps; i++) {
    await flower.grow();
  }
  return flowerSignature(flower);
}

{
  for (const file of ['src/flower/flower.js', 'src/flower/cell.js']) {
    const source = readFileSync(file, 'utf8');
    assert.equal(source.includes('Math.random'), false, `${file} must not use runtime randomness`);
    assert.equal(source.includes('generateRandom('), false, `${file} must not generate random chemistry during growth`);
  }
}

{
  const cell = {
    evaluateChemicalReceptor: (_contract, lobe) => lobe === 2 ? 0.8 : 0,
    getTopologyByte: (index) => index === 2 ? 204 : 0,
  };
  const vm = new GeneVM(cell);
  vm.currentContract = { geneIndex: 0, receptorLobes: Array.from({ length: 4 }, () => ({ target: [], motifTarget: 0 })) };
  vm.reg.X = 2;
  vm.executeOpcode('GC');
  assertAlmostEqual(vm.reg.R, 0.8, 'GC should read the selected chemical receptor lobe');
  vm.executeOpcode('AT');
  assert.equal(vm.reg.X, Math.floor(0.8 * 15), 'AT should map receptor activation back into the register range');
  vm.reg.X = 2;
  vm.reg.F = true;
  vm.executeOpcode('GC');
  assertAlmostEqual(vm.reg.R, 204 / 255, 'flagged GC should read a direct topology byte');
  assert.equal(vm.reg.F, false, 'topology GC should consume the bank-selection flag');
}

{
  const inverted = orientTriangleIndices([
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 1 },
  ], [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]);
  assert.ok(triangleSignedVolume([
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 1 },
  ], inverted) > 0, 'geometry-aware orientation should flip inverted triangle indices outward by signed volume');
  assert.ok(
    [...directedSurfaceEdgeBalance(inverted).values()].every((count) => count === 0),
    'geometry-aware orientation should preserve opposite winding across shared edges',
  );
}

{
  const evaluatorSource = readFileSync(new URL('./evaluate-topology.mjs', import.meta.url), 'utf8');
  assert.match(evaluatorSource, /import \{ PhysicsXPBD \}/, 'automated evolution should verify embedded geometry with CPU XPBD');
  assert.match(evaluatorSource, /prepareTopologyHandoff/, 'automated evolution should use the renderer topology handoff');
  assert.match(evaluatorSource, /analyzeMorphology/, 'automated evolution should score fitted primitive parts');
  assert.match(evaluatorSource, /MapElitesArchive/, 'automated evolution should preserve morphology niches');
  assert.equal(/FlowerRenderer/.test(evaluatorSource), false, 'automated evolution must not import the UI renderer');
}

{
  const serverlessFunctions = readdirSync(new URL('../api/', import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'));
  assert.ok(
    serverlessFunctions.length <= 12,
    `Vercel Hobby deployments support at most 12 serverless functions, found ${serverlessFunctions.length}`,
  );
}

{
  const genotype = new Genotype([]);
  const cell = new Cell(0, genotype, { x: 0, y: 0 }, {}, () => ({}), 0);
  const descriptor = (180n << 24n) | (128n << 8n) | (128n << 16n) | (128n << 40n) | (128n << 56n);
  cell.chemicalContext = new Map([['energy-source', {
    chemical: { getDescriptor: () => descriptor },
    amount: 5000,
  }]]);
  cell.updateDescriptor();
  assert.ok(cell.getDescriptorByte(3) < 255, 'cell energy should not saturate solely from large chemical amount');
}

{
  const flower = new Flower(new Genotype([]));
  flower.graph.executeAction(0, 'R4R00000000', 'R4M00000000');
  const topology = flower.getTopologyContextBytes(0);
  assert.equal(topology.length, 8, 'topology context should expose 8 bytes');
  assert.ok(topology[0] > 0, 'topology context should encode local neighbor count');
  assert.equal(flower.cells[0].getContextByteCount(), 16, 'cell VM context should expose chemical and topology banks');
  assert.equal(flower.cells[0].getContextByte(8), topology[0], 'context byte 8 should be topology neighbor count');

  flower.cells[0].vm.reg.R = 0.8;
  flower.cells[0].vm.reg.X = 3;
  const match = flower.cells[0].vm.getMatch();
  const action = flower.cells[0].vm.getAction();
  assert.ok(match.startsWith('R4M'), 'GG match encoding should use topology-only graph rewrite predicates');
  assert.ok(action.startsWith('R4R'), 'GG action encoding should emit LHS/RHS rewrite specs');
  assert.equal(flower.graph.matchVertex(0, match), true, 'GG match encoding should be situated in the current local topology');
  const emittedKinds = new Set([0, 1, 2, 3].map((kind) => {
    flower.cells[0].vm.reg.R = 0;
    flower.cells[0].vm.reg.X = kind;
    return parseInt(flower.cells[0].vm.getAction()[4], 36) % 4;
  }));
  assert.deepEqual([...emittedKinds].sort(), [0, 1, 2, 3], 'GG action encoding should reach all R4 LHS rewrite families');

  const baseAction = flower.cells[0].vm.getAction();
  flower.cells[0].descriptor = descriptorFromBytes([0, 0, 220, 220, 220, 220, 220, 220]);
  const shapedAction = flower.cells[0].vm.getAction();
  assert.notEqual(shapedAction, baseAction, 'GG action encoding should be shaped by descriptor chemistry bytes');
  assert.deepEqual(
    flower.cells[0].vm.getRewriteContext().descriptorBytes,
    Array.from({ length: 8 }, (_, index) => flower.cells[0].getDescriptorByte(index)),
    'GG rewrite context should carry descriptor bytes for candidate ranking',
  );
}

{
  let writes = 0;
  const genotype = new Genotype([]);
  const cell = new Cell(0, genotype, { x: 0, y: 0 }, {}, () => {
    writes++;
    return { added: [1], removed: [] };
  }, 0);

  cell.descriptor = descriptorFromBytes([0, 0, 0, 0, 0, 255, 0, 0]);
  const gated = cell.requestGraphChange({ type: 'applyProceduralRule', args: { action: 'R4R00000000' } });
  assert.equal(gated.gated, true, 'low-material cells should gate growth rewrites');
  assert.equal(writes, 0, 'gated growth rewrites should not reach the hypergraph');

  const materialChemical = makeTraitChemical('growth-payment-material', [
    0.9, 0.7, 0.2, 0.8, 0.4, 0.3, 0.3, 0.9,
    0.3, 0.2, 0.4, 0.6, 0.2, 0.6, 0.5, 0.9,
  ]);
  cell.chemicalContext = new Map([[materialChemical.id, { chemical: materialChemical, amount: 100 }]]);
  cell.metrics.age = 10;
  cell.markChemistryChanged();
  cell.updateDescriptor();
  cell.descriptor = descriptorFromBytes([160, 140, 80, 80, 120, 120, 180, 255]);
  const passed = cell.requestGraphChange({ type: 'applyProceduralRule', args: { action: 'R4R00000000' } });
  assert.equal(passed.added.length, 1, 'material cells should pass affordable growth rewrites');
  assert.equal(writes, 1);
}

{
  const previousSelf = globalThis.self;
  const messages = [];
  globalThis.self = { postMessage: (message) => messages.push(message) };
  try {
    await import(`../src/flower/bioWorker.js?core-growth-contract=${Date.now()}`);
    await globalThis.self.onmessage({
      data: {
        type: 'init',
        data: {
          genotypeHex: new Genotype([]).toHexString(),
          contextMode: 'autoinject',
          contextFluxRate: 0.08,
          defaultContextAmount: 500,
          defaultContextCount: 4,
          contextSource: [],
          initialGrowSteps: 2,
        },
      },
    });
  } finally {
    globalThis.self = previousSelf;
  }
  const workerUpdates = messages.filter((message) => message.type === 'update');
  const workerComplete = messages.findLast((message) => message.type === 'growComplete');
  assert.deepEqual(
    workerUpdates.map((message) => message.data.stats.age),
    [0, 1, 2],
    'bio worker should stream every requested initial-growth age when no cell limit is supplied',
  );
  assert.equal(workerComplete?.data.age, 2, 'an omitted worker cell limit must not normalize to zero and block ontogenesis');
  const flowerSource = readFileSync(new URL('../src/flower/flower.js', import.meta.url), 'utf8');
  assert.ok(
    flowerSource.includes("options?.maxNewCells !== null") && flowerSource.includes("options?.maxNewCells !== undefined"),
    'Flower.grow should treat an omitted optional cell limit as unbounded rather than a zero-cell budget',
  );
}

{
  const genotype = new Genotype([]);
  const low = new Cell(0, genotype, { x: 0, y: 0 }, {}, () => ({}), 0);
  const high = new Cell(1, genotype, { x: 0, y: 0 }, {}, () => ({}), 0);
  const lowChem = makeTraitChemical('legacy-low-color', [
    0.02, 0.01, 1.0, 0.0, 0.9, 0.7, 1.0, 0.02,
    0.9, 0.8, 1.0, 0.0, 1.0, 0.0, 0.8, 0.01,
  ], 0.2);
  const highChem = makeTraitChemical('legacy-high-color', [
    0.9, 0.8, 0.2, 0.9, 0.3, 0.7, 0.2, 0.9,
    0.7, 0.4, 0.8, 0.8, 0.3, 0.7, 0.8, 0.9,
  ], 0.8);
  low.chemicalContext = new Map([[lowChem.id, { chemical: lowChem, amount: 0.1 }]]);
  high.chemicalContext = new Map([[highChem.id, { chemical: highChem, amount: 48 }]]);
  low.updateDescriptor();
  high.updateDescriptor();

  const lowColor = low.getColor();
  const highColor = high.getColor();
  assert.ok(highColor.alpha > lowColor.alpha, 'cell opacity should increase with materiality');
  assert.ok(lowColor.alpha < 0.45, `open low-material chemistry should cross the renderer transparency gate (alpha ${lowColor.alpha})`);
  assert.ok(highColor.alpha > 0.8, `dense persistent chemistry should render mostly opaque (alpha ${highColor.alpha})`);
  assert.ok(highColor.edgeAlpha > lowColor.edgeAlpha, 'cohesive molecular networks should produce more opaque edges');
  const originalGetChemistryView = high.getChemistryView.bind(high);
  const intrinsicView = high.getChemistryView();
  const intrinsicMetabolic = highColor.metabolic.map((channel) => channel.toFixed(6));
  high.getChemistryView = () => ({ ...intrinsicView, energyPool: 0, mobilePolarPool: 1, saturationPressure: 0 });
  assert.deepEqual(
    high.getColor().metabolic.map((channel) => channel.toFixed(6)),
    intrinsicMetabolic,
    'energy and saturation pools should not impose saturation/value or root-distance gradients',
  );
  high.getChemistryView = originalGetChemistryView;

  const highProjection = high.getMoleculeRenderProjection();
  high.getMoleculeRenderProjection = () => ({ ...highProjection, rgb: [0.30, 0.264, 0.264], saturation: 0.12, value: 0.30, specificity: 0.15 });
  const mutedColor = high.getColor().metabolic;
  high.getMoleculeRenderProjection = () => ({ ...highProjection, rgb: [0.76, 0.1672, 0.1672], saturation: 0.78, value: 0.76, specificity: 0.75 });
  const vividColor = high.getColor().metabolic;
  const mutedValue = Math.max(...mutedColor);
  const vividValue = Math.max(...vividColor);
  const mutedSaturation = mutedValue > 0 ? (mutedValue - Math.min(...mutedColor)) / mutedValue : 0;
  const vividSaturation = vividValue > 0 ? (vividValue - Math.min(...vividColor)) / vividValue : 0;
  assert.ok(vividValue - mutedValue > 0.2, `intrinsic molecular optics should span display value (range ${vividValue - mutedValue})`);
  assert.ok(vividSaturation - mutedSaturation > 0.2, `intrinsic molecular optics should span display saturation (range ${vividSaturation - mutedSaturation})`);
  assert.deepEqual(
    lowColor.metabolic.map((value) => value.toFixed(3)),
    highColor.metabolic.map((value) => value.toFixed(3)),
    'non-graph fallback chemicals should remain neutral rather than inventing descriptor color',
  );
}

{
  const genotype = new Genotype([]);
  const low = new Cell(0, genotype, { x: 0, y: 0 }, {}, () => ({}), 0);
  const high = new Cell(1, genotype, { x: 0, y: 0 }, {}, () => ({}), 0, 0, () => [48, 64, 0, 0, 64, 220, 0, 128]);
  const lowChem = makeTraitChemical('legacy-low-phase', [
    0.1, 0.2, 0.2, 0.0, 0.1, 0.1, 0.2, 0.2,
    0.1, 0.1, 0.1, 0.1, 0.1, 0.8, 0.1, 0.2,
  ], 0.1);
  const highChem = makeTraitChemical('legacy-high-phase', [
    0.8, 0.75, 0.55, 0.85, 0.95, 0.45, 0.65, 0.9,
    0.55, 0.2, 0.5, 0.85, 0.85, 0.2, 0.65, 0.9,
  ], 0.9);
  low.chemicalContext = new Map([[lowChem.id, { chemical: lowChem, amount: 6 }]]);
  low.metrics.age = 1;
  low.updateDescriptor();
  high.chemicalContext = new Map([[highChem.id, { chemical: highChem, amount: 170 }]]);
  high.metrics.age = 80;
  high.updateDescriptor();
  high.lastExecution = { externalActions: 1, contextReads: 2 };

  assert.ok(
    high.getPhaseProjection().bloomStrength > low.getPhaseProjection().bloomStrength,
    'bloom projection should rise with mature signal-rich material context',
  );
  assert.ok(
    high.getPhaseProjection().reproductivePotential > 0,
    'recent VM action should be able to contribute to reproductive potential',
  );
}

{
  ChemicalRegistry.clear();
  const genotype = new Genotype([new Gene(2, 'GT')]);
  const capacity = Cell.CHEMICAL_CAPACITY;
  const cell = new Cell(0, genotype, { x: 0, y: 0 }, { temperature: 25 }, () => ({}), 0);
  cell.chemicalContext.clear();

  for (let i = 0; i < capacity + 12; i++) {
    cell.absorbChemical(makeTestChemical(`cap_absorb_${i}`, 3 + (i % 4)), 200 + i, 1);
  }
  assert.ok(cell.chemicalContext.size <= capacity, 'absorption should respect cell chemical capacity');

  for (let i = 0; i < capacity + 12; i++) cell.executeChemistryAction('bond');
  assert.ok(cell.chemicalContext.size <= capacity, 'VM catalytic products should respect cell chemical capacity');

  cell.executeChemistryAction('break');
  assert.ok(cell.chemicalContext.size <= capacity, 'VM break products should respect cell chemical capacity');

  cell.reactInternal();
  assert.ok(cell.chemicalContext.size <= capacity, 'reaction products should respect cell chemical capacity');

  const neighbor = new Cell(1, genotype, { x: 0, y: 0 }, { temperature: 25 }, () => ({}), 0);
  neighbor.chemicalContext.clear();
  for (let i = 0; i < capacity; i++) {
    neighbor.storeChemical(makeTestChemical(`cap_neighbor_${i}`, 3 + (i % 4)), 1 + i);
  }
  const transferable = [...cell.chemicalContext.entries()]
    .map(([id, item]) => ({
      id,
      item,
      score: item.amount * cell.getChemicalTransferFactor(item.chemical),
    }))
    .sort((a, b) => b.score - a.score)[0];
  assert.ok(transferable?.score > 0.000001, 'capacity transfer fixture should contain a mobile source chemical');
  neighbor.chemicalContext.delete(neighbor.chemicalContext.keys().next().value);
  neighbor.chemicalContext.set(transferable.id, {
    chemical: transferable.item.chemical,
    amount: 0.001,
  });
  const mass = (candidate) => [...candidate.chemicalContext.values()]
    .reduce((sum, item) => sum + item.amount, 0);
  const chemistryViews = new Map([
    [cell.id, {
      view: cell.getChemistryView(),
      membrane: cell.getEffectiveMembraneProperties(),
      mass: mass(cell),
      transferStrength: 1,
      transferReceptivity: 1,
    }],
    [neighbor.id, {
      view: neighbor.getChemistryView(),
      membrane: neighbor.getEffectiveMembraneProperties(),
      mass: mass(neighbor),
      transferStrength: 1,
      transferReceptivity: 1,
    }],
  ]);
  const transferEvents = cell.transferChemicalsToNeighbors([neighbor], chemistryViews);
  assert.ok(transferEvents.length > 0, 'neighbor transfer should report moved chemical telemetry');
  assert.ok(transferEvents.every((event) => event.sourceCellId === cell.id && event.targetCellId === neighbor.id), 'transfer events should identify source and target cells');
  assert.ok(cell.chemicalContext.size <= capacity, 'transfer source should stay within chemical capacity');
  assert.ok(neighbor.chemicalContext.size <= capacity, 'transfer target should stay within chemical capacity');

  for (let i = 0; i < capacity + 8; i++) {
    const chemical = makeTestChemical(`cap_direct_${i}`, 3 + (i % 4));
    cell.chemicalContext.set(chemical.id, { chemical, amount: 50 + i });
  }
  const daughter = cell.divide(2, 2);
  assert.ok(cell.chemicalContext.size <= capacity, 'division parent should be capacity-pruned');
  assert.ok(daughter.chemicalContext.size <= capacity, 'division daughter should respect cell chemical capacity');
}

{
  const genotype = new Genotype([new Gene(8, 'GAGAAGGA')]);
  const flower = new Flower(genotype);
  flower.graph.executeAction(0, 'R4R00000000', 'R4M00000000');
  const root = flower.cells[0];
  const carrierChemical = {
    ...makeTraitChemical('carrier', [
      0.12, 0.08, 0.92, 0.72, 0.92, 0.38, 0.9, 0.86,
      0.52, 0.18, 0.72, 0.28, 0.9, 0.18, 0.68, 0.86,
    ], 0.76),
    serialize: () => ({
      nodes: [{ type: 1 }, { type: 2 }],
      edges: [[0, 1, 1]],
      notation: 'carrier',
    }),
  };
  root.chemicalContext = new Map([['carrier', { chemical: carrierChemical, amount: 80 }]]);
  root.metrics.age = 80;
  root.updateDescriptor();
  root.lastExecution = { externalActions: 1, contextReads: 2 };
  root.lastExpressionGeneIndex = 0;
  root.pollenAccumulator = 1;
  root.seedAccumulator = 1;
  root.getPhaseProjection = () => ({
    bloomStrength: 1,
    reproductivePotential: 1,
    emissionPotential: 1,
    receptivity: 1,
    color: [1, 1, 1],
  });

  flower.resolveReproductiveFlux(root);

  assert.ok(flower.particles.length > 0, 'reproductive flux should emit pollen particles from carrier chemicals');
  assert.ok(flower.seeds.length > 0, 'reproductive flux should condense seed artifacts');
  assert.ok(root.chemicalContext.get('carrier').amount < 80, 'pollen and seed condensation should consume cell chemical mass');
  assert.equal(flower.particles[0].sourceCellId, root.id, 'pollen particles should retain their source cell');
  assert.equal(typeof flower.seeds[0].genotypeHex, 'string', 'seeds should carry a genotype payload');
  assert.ok(flower.seeds[0].chemicalContext.length > 0, 'seeds should carry a condensed chemical payload');
}

{
  const graph = new Hypergraph();
  assert.ok(graph.MAX_VERTICES >= 30000, 'hypergraph vertex ceiling should support high-cell GPU runs');
  assertGraphLinksArePhysicsSafe(graph.toGraphData());

  graph.executeAction(0, 'R4R00000000', 'R4M00000000');
  const graphData = graph.toGraphData();
  assert.deepEqual(graphData.nodes.map((n) => n.id), [0, 1, 2, 3]);
  assert.equal(graphData.indices.length, 12, 'closed-surface mode should seed a tetrahedral surface');
  assert.ok(
    [...directedSurfaceEdgeBalance(graphData.indices).values()].every((count) => count === 0),
    'exported closed-surface triangle indices should have consistent opposite winding across shared edges',
  );
  assert.equal(graphData.nodes.filter((node) => node.rootFrame).length, 4, 'initial tetrahedron should export as the fixed root frame');
  assert.ok(
    graphData.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.z)),
    'initial root-frame tetrahedron should export deterministic coordinates for every seed vertex',
  );
  assert.deepEqual(
    graphData.nodes.filter((node) => node.fx !== undefined).map((node) => node.id),
    [0],
    'initial root-frame tetrahedron should hard-fix only the configured root vertex',
  );
  const fixedById = new Map(graphData.nodes.map((node) => [node.id, node]));
  const fixedFrameLengths = graphData.links.map((link) => {
    const a = fixedById.get(link.source);
    const b = fixedById.get(link.target);
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  });
  assert.ok(
    fixedFrameLengths.every((length) => Math.abs(length - 10) < 1e-6),
    'initial root-frame tetrahedron should use link-length fixed geometry',
  );
  assertGraphLinksArePhysicsSafe(graphData);

  graph.removeVertex(1);
  assert.equal(graph.vertexInfo.has(1), true, 'vertex removal should be disabled by local topology config');
  assert.doesNotThrow(() => graph.toGraphData());

  graph.removeVertex(0);
  assert.ok(graph.getAllVertices().includes(0), 'root vertex should not be removable by procedural pruning');
}

{
  const graph = new Hypergraph();
  graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R00000000' });

  const before = graph.snapshot().map((edge) => edge.join('-')).sort();
  const result = graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R00003005' });
  const after = graph.snapshot().map((edge) => edge.join('-')).sort();

  assert.equal(result.constrained, undefined, 'invalid first-choice R4 RHS should fall through to another legal candidate');
  assert.notDeepEqual(after, before, 'R4 candidate search should keep a legal materialized fallback instead of rolling back the action');
  assert.equal(graph.validateLocalTopology().valid, true, 'R4 candidate fallback should preserve closed topology');
}

{
  const openPatch = new Hypergraph();
  openPatch.addEdge([0, 1, 2]);
  assert.equal(
    openPatch.validateLocalTopology().valid,
    false,
    'closed-surface constraints should reject open triangular patches',
  );

  const tetrahedron = new Hypergraph();
  tetrahedron.addEdge([0, 1, 2]);
  tetrahedron.addEdge([0, 1, 3]);
  tetrahedron.addEdge([0, 2, 3]);
  tetrahedron.addEdge([1, 2, 3]);
  assert.equal(
    tetrahedron.validateLocalTopology().valid,
    true,
    'closed-surface constraints should allow a triangular closed 2-manifold',
  );

  const generated = new Hypergraph();
  const result = generated.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R00000000' });
  assert.equal(result.constrained, undefined, 'R4 seed primitive should validate without rollback');
  assert.equal(result.added.length, 3, 'closed-surface completion should report the cap vertex for cell creation');
  assert.equal(generated.validateLocalTopology().valid, true, 'generated surface primitive should validate as closed');
  assert.equal(generated.toGraphData().indices.length, 12, 'completed primitive should render four triangular faces');
}

{
  const graph = new Hypergraph();
  graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R00000000' });
  assertHypergraphIndexesCoherent(graph, 'R4 seed should keep local topology indexes coherent');
  for (const action of ['R4R00000000', 'R4R01000000', 'R4R01011000']) {
    graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action });
    assert.equal(graph.validateLocalTopology().valid, true, `R4 closed-surface rewrite ${action} should preserve topology`);
    assertHypergraphIndexesCoherent(graph, `R4 closed-surface rewrite ${action} should keep indexes coherent`);
  }
  const edges = graph.snapshot();
  assert.equal(edges.some((edge) => edge.length === 2), false, 'closed-surface mode should not emit naked binary edges');
  assert.ok(graph.toGraphData().indices.length > 0, 'closed-surface mode should keep producing renderable faces');
}

{
  const graph = new Hypergraph();
  const seed = graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R00000000' });
  assert.equal(seed.added.length, 3, 'R4 rewrite should seed an empty closed surface');

  const beforeFaces = graph.surfaceFaces().length;
  const faceRewrite = graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R00000000' });
  assert.equal(faceRewrite.operation, 'graph-rewrite-r4', 'R4 face rewrite should execute through LHS/RHS materialization');
  assert.equal(faceRewrite.lhs, 'face', 'R4 face rewrite should bind a face LHS');
  assert.equal(faceRewrite.added.length, 1, 'R4 face rewrite should allocate one RHS vertex');
  assert.equal(graph.surfaceFaces().length, beforeFaces + 2, 'R4 face RHS should replace one face with three triangles');
  assert.equal(graph.validateLocalTopology().valid, true, 'R4 face rewrite should preserve closed 2-manifold validity');
  assertHypergraphIndexesCoherent(graph, 'R4 face rewrite should keep indexes coherent');
  assert.equal(graph.snapshot().some((edge) => edge.length === 2), false, 'R4 rewrite should not emit binary edges');

  const pairRewrite = graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R01000000' });
  assert.equal(pairRewrite.operation, 'graph-rewrite-r4', 'R4 pair rewrite should execute through LHS/RHS materialization');
  assert.equal(pairRewrite.lhs, 'pair', 'R4 pair rewrite should bind an adjacent-face pair LHS');
  assert.equal(graph.validateLocalTopology().valid, true, 'R4 pair rewrite should preserve closed 2-manifold validity');
  assertHypergraphIndexesCoherent(graph, 'R4 pair rewrite should keep indexes coherent');
  assert.ok(
    [...directedSurfaceEdgeBalance(graph.toGraphData().indices).values()].every((count) => count === 0),
    'R4 rewrites should export consistently wound triangle indices',
  );

  const unavailableVertexAtRoot = graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R02000000' });
  assert.equal(unavailableVertexAtRoot.operation, 'graph-rewrite-r4', 'R4 should map unavailable requested LHS families to available local rewrites');
  assert.notEqual(unavailableVertexAtRoot.lhs, 'vertex', 'root-protected unavailable vertex fan should resolve to another bindable R4 family');
  assert.equal(graph.validateLocalTopology().valid, true, 'availability-mapped R4 rewrite should preserve closed topology');
  assertHypergraphIndexesCoherent(graph, 'availability-mapped R4 rewrite should keep indexes coherent');

  const faceVariant = graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R00001000' });
  assert.equal(faceVariant.lhs, 'face', 'R4 face variants should still bind a face LHS');
  assert.equal(faceVariant.rhsFaces, 5, 'R4 face grammar should encode multi-vertex RHS triangulations');
  assert.equal(faceVariant.added.length, 2, 'R4 face variant should allocate multiple RHS vertices');
  assert.ok(faceVariant.candidateCount >= faceVariant.legalCandidateCount, 'R4 rewrite telemetry should report bounded candidate pressure');
  assert.ok(faceVariant.legalCandidateCount > 0, 'R4 rewrite telemetry should report legal candidate count');
  assert.equal(graph.validateLocalTopology().valid, true, 'R4 face variant should preserve closed 2-manifold validity');
  assertHypergraphIndexesCoherent(graph, 'R4 face variant should keep indexes coherent');

  const flip = graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R01002000' });
  assert.equal(flip.lhs, 'pair', 'R4 pair variant should bind an adjacent-face pair');
  assert.equal(flip.rhsFaces, 2, 'R4 pair grammar should encode no-allocation edge flips');
  assert.equal(graph.validateLocalTopology().valid, true, 'R4 pair flip should preserve closed 2-manifold validity');
  assertHypergraphIndexesCoherent(graph, 'R4 pair flip should keep indexes coherent');

  const vertexTarget = faceVariant.added[0];
  const bevel = graph.applyProceduralRule({ id: vertexTarget, match: 'R4M00000000', action: 'R4R02000000' });
  assert.equal(bevel.lhs, 'vertex', 'R4 vertex grammar should bind an incident fan LHS');
  assert.ok(bevel.rhsFaces >= 9, 'R4 vertex bevel should materialize a ring/cap patch');
  assert.equal(graph.validateLocalTopology().valid, true, 'R4 vertex bevel should preserve closed 2-manifold validity');
  assertHypergraphIndexesCoherent(graph, 'R4 vertex bevel should keep indexes coherent');

  const disk = graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R03000000' });
  assert.ok(['disk', 'disk:generic', 'face', 'face:generic', 'pair', 'pair:generic', 'vertex', 'vertex:generic'].includes(disk.lhs), 'R4 unavailable requested disk rewrites should resolve to an available legal local family');
  assert.ok(disk.rhsFaces >= 3, 'R4 disk grammar should subdivide a connected patch');
  assert.equal(graph.validateLocalTopology().valid, true, 'R4 disk rewrite should preserve closed 2-manifold validity');
  assertHypergraphIndexesCoherent(graph, 'R4 disk rewrite should keep indexes coherent');

  const beforeLegacy = graph.snapshot().map((edge) => edge.join('-')).sort();
  const legacy = graph.applyProceduralRule({ id: 0, match: 'R3M0z0z000z', action: 'R3A00000000' });
  const afterLegacy = graph.snapshot().map((edge) => edge.join('-')).sort();
  assert.deepEqual(legacy, { added: [], removed: [] }, 'legacy R3 actions should be inactive');
  assert.deepEqual(afterLegacy, beforeLegacy, 'legacy action prefixes should not mutate topology');
  assertHypergraphIndexesCoherent(graph, 'inactive legacy action should not disturb indexes');

  assert.ok(graph.getAllVertices().includes(0), 'R4 rewrites should not remove root-frame vertices');
}

{
  const graph = new Hypergraph();
  graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R00000000' });
  const spec = graph.parseRewriteSpec('R4M00000000', 'R4R03000000');
  const diskBinding = graph.bindAvailableRewriteSpecs(0, spec).find((item) => item.binding.kind === 'disk');
  assert.ok(diskBinding, 'R4 disk intent should bind a local disk candidate when available');
  const diskCandidate = graph.materializeRewriteCandidates(diskBinding.spec, diskBinding.binding)
    .find((candidate) => candidate.kind === 'disk');
  const lowContext = { descriptorBytes: [0, 0, 0, 0, 0, 0, 0, 0] };
  const highTransportContext = { descriptorBytes: [0, 0, 0, 0, 255, 255, 0, 255] };
  const low = graph.evaluateRewriteCandidate(diskCandidate, 0, diskBinding.spec, lowContext, 0);
  const high = graph.evaluateRewriteCandidate(diskCandidate, 0, diskBinding.spec, highTransportContext, 0);
  assert.ok(low && high, 'R4 candidate scoring should evaluate legal disk candidates without committing');
  assert.ok(high.score > low.score, 'descriptor chemistry should influence R4 candidate ranking');
  assert.equal(graph.validateLocalTopology().valid, true, 'R4 candidate scoring should rollback probe transactions');
}

{
  const graph = new Hypergraph();
  graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R00000000' });
  const generic = graph.applyProceduralRule({ id: 0, match: 'R4M00000000', action: 'R4R00103115' });
  assert.equal(generic.lhs, 'face:generic', 'R4 should accept legal generic RHS triangle-table materializations');
  assert.equal(graph.validateLocalTopology().valid, true, 'R4 generic RHS materialization should preserve closed 2-manifold validity');
}

{
  const nodes = [
    { id: 10, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 30, x: 80, y: 0, z: 0, vx: 4, vy: 0, vz: 0, mass: 1 },
  ];
  const stats = constrainEdgeLengths(nodes, [{ source: 10, target: 30 }], { maxLength: 18, iterations: 2 });
  assert.ok(stats.adjusted > 0, 'edge constraint should adjust overstretched links');
  assert.ok(stats.maxAfter <= 18 + 1e-9, 'edge constraint should cap relaxed edge length');

  const compressedNodes = [
    { id: 10, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 30, x: 1, y: 0, z: 0, vx: -4, vy: 0, vz: 0, mass: 1 },
  ];
  const compressedStats = constrainEdgeLengths(compressedNodes, [{ source: 10, target: 30 }], {
    minLength: PHYSICS_CONFIG.minRelaxedEdgeLength,
    maxLength: PHYSICS_CONFIG.maxRelaxedEdgeLength,
    iterations: 2,
  });
  assert.ok(compressedStats.adjusted > 0, 'edge constraint should adjust compressed links');
  assert.ok(
    compressedStats.minAfter >= PHYSICS_CONFIG.minRelaxedEdgeLength - 1e-9,
    'edge constraint should enforce relaxed minimum length',
  );
  assert.ok(
    compressedStats.maxAfter <= PHYSICS_CONFIG.maxRelaxedEdgeLength + 1e-9,
    'edge constraint should enforce relaxed maximum length',
  );

  const indexedNodes = [
    { id: 10, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 30, x: 80, y: 0, z: 0, vx: 4, vy: 0, vz: 0, mass: 1 },
  ];
  const indexedStats = constrainEdgeLengths(indexedNodes, [{ source: 0, target: 1 }], {
    maxLength: 18,
    numericEndpoints: 'index',
  });
  assert.ok(indexedStats.maxAfter <= 18 + 1e-9, 'edge constraint should also support GPU index links');

  const exactOnlyNodes = [
    { id: 0, x: 0, y: 0, z: 0, vx: -1, vy: 0, vz: 0, mass: 1 },
    { id: 1, x: 3, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 2, x: 20, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 3, x: 60, y: 0, z: 0, vx: 1, vy: 0, vz: 0, mass: 1 },
  ];
  const exactStats = constrainEdgeLengths(exactOnlyNodes, [
    { source: 0, target: 1 },
    { source: 2, target: 3 },
  ], { minLength: 12, maxLength: 12, iterations: 2 });
  const shortAfter = Math.hypot(exactOnlyNodes[1].x - exactOnlyNodes[0].x);
  const longAfter = Math.hypot(exactOnlyNodes[3].x - exactOnlyNodes[2].x);
  assert.ok(exactStats.adjusted > 0, 'edge constraint should adjust links outside the requested target length');
  assert.ok(shortAfter >= 12 - 1e-9, 'edge constraint should expand short links when min and max match');
  assert.ok(longAfter <= 12 + 1e-9, 'edge constraint should cap stretched links when min and max match');

  const lockedNodes = [
    { id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 1, x: 40, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
  ];
  constrainEdgeLengths(lockedNodes, [{ source: 0, target: 1 }], {
    minLength: 10,
    maxLength: 10,
    lockedNodeIds: new Set([0]),
  });
  assert.equal(lockedNodes[0].x, 0, 'locked handoff nodes should not move during edge cleanup');
  assert.ok(lockedNodes[1].x <= 10 + 1e-9, 'unlocked endpoint should absorb stretched-edge cleanup');

  const lockedCompressedNodes = [
    { id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 1, x: 3, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
  ];
  constrainEdgeLengths(lockedCompressedNodes, [{ source: 0, target: 1 }], {
    minLength: 10,
    maxLength: 10,
    lockedNodeIds: new Set([0]),
  });
  assert.equal(lockedCompressedNodes[0].x, 0, 'locked handoff nodes should not move during short-edge cleanup');
  assert.ok(lockedCompressedNodes[1].x >= 10 - 1e-9, 'unlocked endpoint should absorb short-edge cleanup');

  const previousGrowthGraph = {
    nodes: Array.from({ length: 6 }, (_, id) => ({ id, x: id * 10, y: 0, z: 0, vx: 0, vy: 0, vz: 0 })),
    links: Array.from({ length: 5 }, (_, source) => ({ source, target: source + 1 })),
    indices: [],
  };
  const growthHandoff = prepareTopologyHandoff({
    nodes: previousGrowthGraph.nodes.map((node) => ({ ...node })),
    links: [
      ...previousGrowthGraph.links.map((link) => ({ ...link })),
      { source: 0, target: 2 },
    ],
    indices: [],
  }, previousGrowthGraph);
  const insertedEdge = growthHandoff.links.find((link) => link.source === 0 && link.target === 2);
  assert.ok(insertedEdge.growthRestLength > PHYSICS_CONFIG.linkDistance * 1.5, 'new preserved-endpoint edges should mature from their handoff length');
  assert.equal(growthHandoff.nodes[0].growthPatch, true, 'topology-diff endpoints should belong to the growth patch');
  assert.equal(growthHandoff.nodes[5].growthAnchor, true, 'untouched distant tissue should receive a temporary growth anchor');

  const crowdedNodes = [
    { id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 1, x: 0.1, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 2, x: 20, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
  ];
  const separationStats = separateVertices(crowdedNodes, { minDistance: 6.5, iterations: 2 });
  assert.ok(separationStats.adjusted > 0, 'vertex separation should adjust crowded vertices');
  assert.ok(separationStats.minAfter >= 6.5 - 1e-9, 'vertex separation should enforce local minimum distance');

  const overlappingStrands = [
    { id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 1, x: 40, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 2, x: 0.5, y: 0.1, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 3, x: 40.5, y: 0.1, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
  ];
  const strandLinks = [{ source: 0, target: 1 }, { source: 2, target: 3 }];
  const projectionStats = relaxGeometryConstraints(overlappingStrands, strandLinks);
  const distances = geometryDistanceSummary(overlappingStrands, strandLinks);
  assert.ok(projectionStats.adjusted > 0, 'local geometry projection should adjust overlapped strands');
  assert.ok(
    distances.minNonLink >= PHYSICS_CONFIG.vertexSeparationDistance - 0.01,
    'local geometry projection should finish with non-linked vertices separated',
  );
  assert.ok(
    distances.minEdge >= PHYSICS_CONFIG.minRelaxedEdgeLength - 0.5
      && distances.maxEdge <= PHYSICS_CONFIG.maxRelaxedEdgeLength + 0.5,
    'local geometry projection should keep linked edges near the relaxed band',
  );

  const tetraNodes = [
    { id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fx: 0, fy: 0, fz: 0, mass: 1 },
    { id: 1, x: 10, y: 0, z: 0, vx: 2, vy: 0, vz: 0, mass: 1 },
    { id: 2, x: 5, y: 8.6602540378, z: 0, vx: 0, vy: -1, vz: 0, mass: 1 },
    { id: 3, x: 5, y: 2.8867513459, z: 8.1649658093, vx: 0, vy: 0, vz: 1, mass: 1 },
  ];
  const tetraLinks = [
    { source: 0, target: 1 },
    { source: 0, target: 2 },
    { source: 0, target: 3 },
    { source: 1, target: 2 },
    { source: 1, target: 3 },
    { source: 2, target: 3 },
  ];
  const tetraIndices = [0, 1, 2, 0, 1, 3, 0, 2, 3, 1, 2, 3];
  const xpbd = new PhysicsXPBD({ iterations: 6, gravityStrength: 0, collisionThickness: 1.5 });
  xpbd.init(tetraNodes, tetraLinks, tetraIndices);
  const beforeVolume = Math.abs(signedTriangleVolume(tetraNodes, tetraIndices));
  const state = xpbd.tick(4);
  const solvedNodes = tetraNodes.map((node, index) => ({ ...node, ...state.positions[index] }));
  const afterVolume = Math.abs(signedTriangleVolume(solvedNodes, tetraIndices));
  const solvedDistances = geometryDistanceSummary(solvedNodes, tetraLinks);
  assert.equal(state.positions.length, 4, 'XPBD should return one position per node');
  assert.ok(state.positions.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)), 'XPBD should not emit NaN positions');
  assert.ok(beforeVolume > 1, 'XPBD tetrahedron fixture should have non-zero rest volume');
  assert.ok(afterVolume > beforeVolume * 0.65, 'XPBD should preserve most closed-surface volume');
  assert.ok(solvedDistances.maxEdge < 16, 'XPBD should keep closed-surface edges bounded after relaxation');

  const gravityFixture = () => [
    { id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fx: 0, fy: 0, fz: 0, mass: 1 },
    { id: 1, x: 10, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 2, x: 5, y: 8.6602540378, z: 0, vx: 0, vy: 0, vz: 0, mass: 1 },
    { id: 3, x: 5, y: 2.8867513459, z: 8.1649658093, vx: 0, vy: 0, vz: 0, mass: 1 },
  ];
  const avgY = (items) => items.reduce((sum, node) => sum + node.y, 0) / items.length;
  const gravityOff = new PhysicsXPBD({ iterations: 4, gravityStrength: 0, gravityPositionBias: 0 });
  gravityOff.init(gravityFixture(), tetraLinks, tetraIndices);
  gravityOff.tick(6);
  const gravityOn = new PhysicsXPBD({ iterations: 4, gravityStrength: PHYSICS_CONFIG.xpbd.gravityStrength, gravityPositionBias: PHYSICS_CONFIG.xpbd.gravityPositionBias });
  gravityOn.init(gravityFixture(), tetraLinks, tetraIndices);
  gravityOn.tick(6);
  assert.ok(
    avgY(gravityOn.nodes) > avgY(gravityOff.nodes) + 0.05,
    'XPBD gravity should measurably bias relaxed surfaces toward the shared gravityY target',
  );

  const collapsedXpbd = new PhysicsXPBD({ iterations: 6, gravityStrength: 0, collisionThickness: 1.5 });
  collapsedXpbd.init([
    { id: 0, x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, mass: 1 },
    { id: 1, x: 0, y: 0, z: 0, mass: 1 },
  ], [{ source: 0, target: 1 }], []);
  const collapsedState = collapsedXpbd.tick(2);
  assert.ok(
    Math.hypot(
      collapsedState.positions[1].x - collapsedState.positions[0].x,
      collapsedState.positions[1].y - collapsedState.positions[0].y,
      collapsedState.positions[1].z - collapsedState.positions[0].z,
    ) > 1,
    'XPBD should move coincident linked endpoints apart instead of skipping the edge constraint',
  );

  const nonContiguousXpbd = new PhysicsXPBD({ iterations: 4, gravityStrength: 0 });
  nonContiguousXpbd.init([
    { id: 0, x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, mass: 1 },
    { id: 4, x: 0, y: 0, z: 0, mass: 1 },
  ], [{ source: 0, target: 4 }], []);
  assert.doesNotThrow(() => nonContiguousXpbd.tick(1), 'XPBD links should resolve numeric hypergraph ids, not assume contiguous array indices');

  const growthGraph = new Hypergraph();
  const xpbdGrowth = new PhysicsXPBD();
  const actionBatches = [
    ['R4R00000000', 'R4R00000000', 'R4R01000000'],
    ['R4R00000000', 'R4R01011000', 'R4R00000000'],
    ['R4R01000000', 'R4R00000000', 'R4R01011000'],
    ['R4R00000000', 'R4R01000000', 'R4R00000000'],
  ];
  for (const batch of actionBatches) {
    for (const action of batch) {
      growthGraph.applyProceduralRule({ id: 0, match: 'R4M00000000', action });
    }
    const graphData = growthGraph.toGraphData();
    xpbdGrowth.init(graphData.nodes, graphData.links, graphData.indices);
    let settled = null;
    for (let i = 0; i < 220; i++) {
      xpbdGrowth.tick(1);
      const byId = new Map(xpbdGrowth.nodes.map((node) => [node.id, node]));
      const distances = graphData.links.map((link) => {
        const source = byId.get(link.source);
        const target = byId.get(link.target);
        return Math.hypot(source.x - target.x, source.y - target.y, source.z - target.z);
      });
      const solvedByIndex = graphData.nodes.map((node) => byId.get(node.id));
      const intersections = countEdgeTriangleIntersections(solvedByIndex, graphData.indices);
      const maxSpeed = Math.max(...xpbdGrowth.nodes.map((node) => Math.hypot(node.vx || 0, node.vy || 0, node.vz || 0)));
      if (
        Math.min(...distances) > 8.4
        && Math.max(...distances) < 11.6
        && intersections === 0
        && maxSpeed < 0.08
      ) {
        settled = { byId, distances, solvedByIndex, intersections, maxSpeed };
        break;
      }
    }

    assert.ok(settled, 'XPBD growth relaxation should reach a stable zero-intersection low-jitter window');
    const { byId, distances, solvedByIndex, intersections, maxSpeed } = settled;
    const rootFrameNodes = xpbdGrowth.nodes.filter((node) => node.rootFrame);
    const rootOrigin = rootFrameNodes.length >= 3
      ? rootFrameNodes.reduce((acc, node) => ({
          x: acc.x + node.x / rootFrameNodes.length,
          y: acc.y + node.y / rootFrameNodes.length,
          z: acc.z + node.z / rootFrameNodes.length,
        }), { x: 0, y: 0, z: 0 })
      : byId.get(0);
    const maxTangentialSpeed = Math.max(...xpbdGrowth.nodes
      .filter((node) => !node.rootFrame)
      .map((node) => {
        const radial = vectorSub(node, rootOrigin);
        const velocity = { x: node.vx || 0, y: node.vy || 0, z: node.vz || 0 };
        const radius2 = Math.max(1e-9, vectorDot(radial, radial));
        const radialVelocity = {
          x: radial.x * vectorDot(velocity, radial) / radius2,
          y: radial.y * vectorDot(velocity, radial) / radius2,
          z: radial.z * vectorDot(velocity, radial) / radius2,
        };
        const tangent = vectorSub(velocity, radialVelocity);
        return Math.hypot(tangent.x, tangent.y, tangent.z);
      }));
    assert.ok(Math.min(...distances) > 8.4, 'XPBD growth relaxation should keep every edge close to target length');
    assert.ok(Math.max(...distances) < 11.6, 'XPBD growth relaxation should not leave stretched bars');
    assert.equal(intersections, 0, 'XPBD growth relaxation should not leave non-adjacent edge-triangle intersections');
    assert.ok(maxSpeed < 0.08, 'XPBD growth relaxation should settle without visible jitter velocity');
    assert.ok(maxTangentialSpeed < 0.015, 'XPBD growth relaxation should damp spin around the root tetra frame');
  }
}

{
  const flowerStoreSource = readFileSync(new URL('../src/store/flowerStore.js', import.meta.url), 'utf8');
  for (const token of [
    'loadCurrentChampionDefault',
    '/evolution/status.json',
    '/evolution/best.json',
    'adoptChampionCandidate(status?.current || status?.champion || status?.best?.[0]',
    'adoptContext && candidate.contextSource?.length',
    'activeGenotypeSource',
  ]) {
    assert.ok(flowerStoreSource.includes(token), `flower store champion default should include ${token}`);
  }
  const phytoLabSource = readFileSync(new URL('../src/components/lab/PhytoLab.vue', import.meta.url), 'utf8');
  assert.ok(
    phytoLabSource.includes('await flowerStore.loadCurrentChampionDefault({ adoptContext: false })'),
    'Lab should load the current champion genotype before generation zero without adopting legacy evaluator chemistry',
  );
}

{
  const evaluatorSource = readFileSync(new URL('./evaluate-topology.mjs', import.meta.url), 'utf8');
  for (const token of [
    'fromCurrentWinner',
    'winnerIn',
    'loadCurrentWinnerCandidate',
    'Genotype.fromHexString',
    'contextSource: winner.contextSource',
    'role: \'winner\'',
  ]) {
    assert.ok(evaluatorSource.includes(token), `topology evaluator current-winner resume should include ${token}`);
  }
  for (const token of [
    'targetVertices',
    'minimumVertices',
    'maxAge',
    'maturityMilestones',
    'relaxGrowthSnapshots',
    'minimumFitScore: 0.55',
    'minimumFitMargin: 0.03',
    'promotionCandidates',
    'writeArchiveCheckpoint',
    'topology-tree-map-elites-v5',
    'persistent-balanced-reeb-tree-v7',
    'isotropic-exact-loop-parametric-v8',
    'persistent-branch-cut-ring-v1',
    'branchingHalfScore',
    'minimumCutRingDiameter',
    'targetCutRingDiameter',
    'screeningVertices',
    'topology-evaluation-worker.mjs',
    'evaluationWorkerCount',
  ]) {
    assert.ok(evaluatorSource.includes(token), `primitive morphology evolution should include ${token}`);
  }
  assert.ok(
    evaluatorSource.includes('[128, 256, 512, targetVertices]'),
    'development convergence should use fixed sparse maturity milestones',
  );
  const viteConfigSource = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  for (const token of [
    'criteriaOptions',
    'sanitizeCriteria',
    'criteriaArgs',
    'target-vertices',
    'screening-vertices',
    'workers',
    'max-age',
    'branching-half-score',
    'minimum-cut-ring-diameter',
    'target-cut-ring-diameter',
  ]) {
    assert.ok(viteConfigSource.includes(token), `evolution control primitive criteria should include ${token}`);
  }
  const evolutionTabSource = readFileSync(new URL('../src/components/evolution/EvolutionTab.vue', import.meta.url), 'utf8');
  assert.ok(evolutionTabSource.includes("viewMode === 'parts'"), 'Evolution tab should expose part coloring');
  assert.ok(evolutionTabSource.includes(':selected-part-index'), 'Evolution tab should pass selected part highlighting to the renderer');
  assert.ok(evolutionTabSource.includes('<TopologyPrimitivePreview'), 'Evolution tab should render the selected topology primitive');
  assert.ok(!evolutionTabSource.includes('symmetryWeight'), 'geometry symmetry cannot be an evolution control');
}

{
  const gpuPhysicsSource = readFileSync(new URL('../src/flower/physicsGPU_octree.js', import.meta.url), 'utf8');
  assert.match(
    gpuPhysicsSource,
    /params\.gravityY\s*-\s*positions\[i\]\.y/,
    'GPU upward force should match d3.forceY target-distance semantics',
  );
  assert.match(
    gpuPhysicsSource,
    /paramsF32\[14\]\s*=\s*PHYSICS_CONFIG\.gravityY/,
    'GPU physics params should pass the shared gravityY target',
  );
  assert.ok(
    PHYSICS_CONFIG.gravityY <= PHYSICS_CONFIG.linkDistance * 20,
    'upward force target should stay within the bounded flower-scale canopy range',
  );
}

{
  const gpuXpbdSource = readFileSync(new URL('../src/flower/physicsXPBD_gpu.js', import.meta.url), 'utf8');
  for (const token of [
    'fixedPositionBuffer',
    'neighborItemsBuffer',
    'topologyMetaBuffer',
    'triangleItemsBuffer',
    'hingeItemsBuffer',
    'solveAreas',
    'solveHinges',
    'solveVolume',
    'solveEdgeEdges',
    'gpuIntersectionRepairEnabled',
    'gpuNearbyTriangleRepairEnabled',
    'gpuEdgeEdgeCollisionEnabled',
    'gpuVolumeEnabled',
    'gpuReadbackRepairIterations',
    'gpuReadbackRepairInterval',
    'gpuReadbackShellInflationEnabled',
    'repairReadbackIntersections',
    'repairReadbackShellInflation',
    'shouldRunReadbackRepair',
    'projectReadbackEdges',
    'dispatchConstraint',
    "mode: 'live'",
  ]) {
    assert.ok(gpuXpbdSource.includes(token), `GPU XPBD live path should include ${token}`);
  }
  for (const token of ['graphDataBuffer', 'solveVertexFace', 'solveIntersectionRepair', 'currentSignedVolume']) {
    assert.ok(!gpuXpbdSource.includes(token), `GPU XPBD live path should not include global ${token}`);
  }
  assert.ok(
    gpuXpbdSource.includes('gravityMassInfluence: f32')
      && gpuXpbdSource.includes('mass * params.gravityMassInfluence')
      && gpuXpbdSource.includes('velocities[i].w'),
    'GPU XPBD should keep gravity mass influence tied to per-node mass',
  );
  assert.ok(
    PHYSICS_CONFIG.xpbd.gpuReadbackRepairMaxNodes >= 2000,
    'GPU XPBD readback piercing repair should cover medium live meshes before giving up',
  );
  assert.ok(
    PHYSICS_CONFIG.xpbd.gpuReadbackRepairCandidatesPerEdge >= 192,
    'GPU XPBD readback piercing repair should keep enough local triangle candidates for branched shells',
  );
  assert.equal(
    PHYSICS_CONFIG.xpbd.gpuNearbyTriangleRepairEnabled,
    true,
    'GPU XPBD full solver should run topology-filtered live vertex-triangle repair by default',
  );
  assert.equal(
    PHYSICS_CONFIG.xpbd.gpuEdgeEdgeCollisionEnabled,
    true,
    'GPU XPBD full solver should run topology-filtered live edge-edge repair by default',
  );
  assert.equal(
    PHYSICS_CONFIG.xpbd.gpuVolumeEnabled,
    true,
    'GPU XPBD full solver should keep a live closed-volume correction pass enabled',
  );
  assert.ok(
    gpuXpbdSource.includes('buildGraphDistances')
      && gpuXpbdSource.includes('this.isGraphLocal(graphDistances')
      && gpuXpbdSource.includes('tri.some((index) => this.isGraphLocal'),
    'GPU XPBD collision candidates should filter graph-local one/two-ring contacts',
  );
  assert.equal(
    PHYSICS_CONFIG.xpbd.gpuReadbackVertexSeparationEnabled,
    true,
    'GPU XPBD should use softened readback vertex separation for cramped live meshes',
  );
  assert.equal(
    PHYSICS_CONFIG.xpbd.gpuReadbackVertexSeparationInterval,
    1,
    'GPU XPBD readback vertex separation should run as small steady corrections instead of chunky pulses',
  );
  assert.ok(
    PHYSICS_CONFIG.xpbd.gpuReadbackVertexSeparationMaxStep <= 0.5,
    'GPU XPBD readback vertex separation max step should stay small enough to avoid visible jitter',
  );
  assert.equal(
    PHYSICS_CONFIG.xpbd.gpuReadbackShellInflationEnabled,
    false,
    'GPU XPBD should not apply sphere-derived shell pressure to branched live meshes',
  );
  assert.equal(PHYSICS_CONFIG.xpbd.gpuReadbackInversionRepairEnabled, true, 'GPU XPBD should repair flipped triangle orientation on readback');
  assert.equal(PHYSICS_CONFIG.xpbd.gpuReadbackSurfaceSeparationEnabled, true, 'GPU XPBD should repair nonlocal vertex-triangle proximity without requiring an edge crossing');
  assert.ok(
    /computeTargetVolume\(\) \{\s*return this\.computeSignedVolume\(\);\s*\}/.test(gpuXpbdSource),
    'GPU XPBD target volume should preserve the handoff volume instead of forcing a sphere upper bound',
  );
  assert.ok(
    gpuXpbdSource.includes('angularDampingAroundRoot: f32')
      && gpuXpbdSource.includes('tangentialVelocity * (1.0 - clamp(params.angularDampingAroundRoot')
      && gpuXpbdSource.includes('f32[19] = Math.max(0, Math.min(1, finite(this.options.angularDampingAroundRoot'),
    'GPU XPBD should actually damp tangential velocity around the fixed root',
  );
  assert.ok(
    gpuXpbdSource.includes('velocities[i].w')
      && gpuXpbdSource.includes('max(0.0, mass - 1.0) * 0.04'),
    'GPU XPBD constraints should include mild mass-weighted mobility',
  );
  assert.ok(
    PHYSICS_CONFIG.xpbd.growthAlpha <= 0.25 && PHYSICS_CONFIG.xpbd.resetAlpha <= 0.6,
    'GPU XPBD live alpha kicks should stay damped to avoid visible pulsing',
  );
  const gpuWorkerSource = readFileSync(new URL('../src/flower/xpbdGpuWorker.js', import.meta.url), 'utf8');
  assert.doesNotMatch(
    gpuWorkerSource,
    /solver\.alpha <= Math\.max\(0,\s*PHYSICS_CONFIG\.xpbd\.settledAlpha[\s\S]*?type:\s*'end'/,
    'GPU XPBD worker should not hide failed relaxation by stopping at settledAlpha',
  );
  assert.doesNotMatch(
    gpuXpbdSource,
    /positions\[i\] = vec4f\(positions\[i\]\.xyz \+ radial \* params\.linkDistance \* params\.gravityPositionBias/,
    'GPU XPBD live loop must not pulse by applying radial growth pressure directly to positions every tick',
  );
  assert.match(
    gpuXpbdSource,
    /this\.alpha = Math\.max\(this\.alpha \|\| 0, this\.options\.growthAlpha\);/,
    'GPU XPBD same-topology sync should not reset to initialAlpha on every growth update',
  );
  for (const token of [
    'array<vec2u>',
    'growthRestLength',
    'growthAnchorStrength',
    'gpuCollisionRefreshInterval',
    'this.refreshCollisionTopology();',
    'repairReadbackTriangleInversions',
    'repairReadbackSurfaceSeparation',
    "setAlpha(data.alpha ?? PHYSICS_CONFIG.xpbd.growthAlpha, 'replace')",
  ]) {
    assert.ok(
      gpuXpbdSource.includes(token) || gpuWorkerSource.includes(token),
      `GPU XPBD local-growth path should include ${token}`,
    );
  }
  assert.equal(PHYSICS_CONFIG.xpbd.gpuGravityStrength, 0, 'GPU XPBD should not use a fixed target-Y attractor by default');
  assert.ok(
    gpuXpbdSource.includes('const activeRelaxation = this.alpha > settleAlpha')
      && gpuXpbdSource.includes('if (activeRelaxation && step === 0 && i === 0)')
      && gpuXpbdSource.includes('if (this.alpha <= Math.max(0, finite(this.options.settledAlpha, 0))) return false;'),
    'GPU XPBD should stop full-strength global/collision repair after alpha cooldown',
  );
  const rendererSource = readFileSync(new URL('../src/components/FlowerRenderer.vue', import.meta.url), 'utf8');
  const flowerSurfaceMaterialSource = readFileSync(new URL('../src/flower/flowerSurfaceMaterial.js', import.meta.url), 'utf8');
  const flowerRenderProfileSource = readFileSync(new URL('../src/flower/flowerRenderProfile.js', import.meta.url), 'utf8');
  const gardenSource = readFileSync(new URL('../src/components/GardenTab.vue', import.meta.url), 'utf8');
  const phytoLabSource = readFileSync(new URL('../src/components/lab/PhytoLab.vue', import.meta.url), 'utf8');
  const gardenStoreSource = readFileSync(new URL('../src/store/gardenStore.js', import.meta.url), 'utf8');
  const specimenRepositorySource = readFileSync(new URL('../src/store/specimenRepository.js', import.meta.url), 'utf8');
  const bioWorkerSource = readFileSync(new URL('../src/flower/bioWorker.js', import.meta.url), 'utf8');
  assert.doesNotMatch(
    rendererSource,
    /Math\.abs\(dir\.y\)/,
    'renderer growth seeding should not force new nodes to one side of the Y axis',
  );
  const surfaceMaterial = createFlowerSurfaceMaterial();
  assert.equal(surfaceMaterial.isMeshPhongMaterial, true, 'flower faces should use the official-example-style Phong polymer response');
  assert.equal(surfaceMaterial.transparent, true, 'flower faces should blend per-vertex chemical opacity');
  assert.equal(surfaceMaterial.depthWrite, true, 'opaque tissue should occlude faces behind it');
  assert.equal(surfaceMaterial.side, DoubleSide, 'locally folded low-poly faces should remain visible from either side');
  assert.equal(surfaceMaterial.forceSinglePass, true, 'double-sided transparent faces should not render as two stacked shell layers');
  assert.equal(surfaceMaterial.polygonOffset, true, 'face depth should use a small stable offset for surface edges');
  assert.equal(surfaceMaterial.flatShading, true, 'low-poly flower tissue should use stable per-face normals');
  assert.ok(surfaceMaterial.shininess <= 20 && surfaceMaterial.specular.r < 0.02, 'flower polymer highlight should remain broad and dark');
  const shaderProbe = {
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\nvec4 diffuseColor = vec4( diffuse, opacity );',
  };
  surfaceMaterial.onBeforeCompile(shaderProbe);
  assert.match(shaderProbe.vertexShader, /attribute float alpha;/, 'physical face shader should receive vertex chemical alpha');
  assert.match(shaderProbe.vertexShader, /chemicalAlpha < 0\.45/, 'middling chemistry alpha should render opaque instead of turning sheets into film');
  assert.match(shaderProbe.fragmentShader, /opacity \* vFlowerAlpha/, 'physical face shader should apply vertex chemical alpha');
  surfaceMaterial.dispose();
  const windMaterial = createFlowerSurfaceMaterial({ windPhase: 1.25, windMinY: -4, windHeight: 120 });
  const windProbe = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\nvec4 diffuseColor = vec4( diffuse, opacity );',
  };
  windMaterial.onBeforeCompile(windProbe);
  assert.equal(windProbe.uniforms.flowerWindHeight.value, 120, 'Garden wind should retain the unnormalized mesh height');
  assert.match(windProbe.vertexShader, /flowerWindHeight \* 0\.038 \* flowerWindWeight/, 'Garden wind amplitude should remain visible at any presentation scale');
  assert.match(windProbe.vertexShader, /position\.y - flowerWindMinY/, 'Garden wind should anchor deformation at the local mesh root');
  windMaterial.dispose();
  assert.doesNotMatch(rendererSource, /new SSAOPass\(/, 'thin double-sided flower tissue should not receive SSAO black bands');
  assert.match(rendererSource, /addFlowerStudioLights\(scene, camera\)/, 'Lab should use the shared flower studio lighting profile');
  assert.match(flowerRenderProfileSource, /ambientIntensity:\s*0\.55[\s\S]*?pointIntensity:\s*0\.8/, 'shared flower profile should retain the neutral Lab light values');
  assert.deepEqual(normalizeFlowerRenderSize(0, 0), { width: 1, height: 1 }, 'hidden flower renderers should retain non-zero framebuffer dimensions');
  assert.deepEqual(normalizeFlowerRenderSize(320.9, 180.7), { width: 320, height: 180 }, 'visible flower renderers should retain their integer viewport dimensions');
  assert.match(rendererSource, /new ResizeObserver\(handleResize\)/, 'flower renderers should resize when a hidden mounted Lab becomes visible');
  assert.doesNotMatch(
    rendererSource,
    /composer\.render\(\);\s*renderer\.setRenderTarget/,
    'post-processed scene should not be drawn a second time and artificially increase opacity',
  );
  assert.doesNotMatch(flowerSurfaceMaterialSource, /clipPosition\.z -=/, 'edge shader should not force the wireframe over unrelated faces');
  assert.match(flowerSurfaceMaterialSource, /vAlpha \* 0\.58/, 'surface edges should remain subordinate to face chemistry');
  assert.match(rendererSource, /createFlowerSurfaceMaterial\(\)/, 'renderer should use the shared flower surface material');
  assert.match(gardenSource, /controls\.enableRotate = true[\s\S]*?controls\.mouseButtons\.LEFT = THREE\.MOUSE\.ROTATE[\s\S]*?controls\.touches\.TWO = THREE\.TOUCH\.DOLLY_PAN/, 'Garden should freely orbit on one pointer and dolly/pan on two');
  assert.doesNotMatch(gardenSource, /angle-controls|rotateGarden|targetCameraYaw/, 'Garden should not retain discrete angle controls');
  assert.match(gardenSource, /class="slot-indicators"[\s\S]*?Clock3[\s\S]*?badge\.pollenActive[\s\S]*?Sparkles[\s\S]*?Sprout[\s\S]*?class="flower-detail fc-surface-strong"[\s\S]*?lineageStore\.mintSelected\(tonConnectUI\)/, 'Garden scene indicators should stay minimal while the selected flower detail panel owns minting');
  assert.match(gardenSource, /badge\.lod = camera\.zoom >= 0\.95 \? 'close' : 'hidden'[\s\S]*?badge\.visible = badge\.lod === 'close' && anchorIsVisible/, 'Garden resource labels should share one explicit close-view LOD and occlusion contract');
  assert.match(gardenSource, /--wind-x[\s\S]*?--wind-y[\s\S]*?translate\(var\(--wind-x\), var\(--wind-y\)\)/, 'Garden harvest particles should drift together in a slight breeze');
  assert.match(gardenSource, /const wind = \{ windPhase, windMinY: 0, windHeight:[\s\S]*?createFlowerSurfaceMaterial\(wind\)[\s\S]*?requestAnimationFrame\(animateGarden\)/, 'Garden wind should animate unnormalized baked positions on the GPU');
  assert.doesNotMatch(gardenSource, /attributes\.position\.needsUpdate/, 'Garden idle wind should not upload rewritten vertex buffers');
  assert.doesNotMatch(gardenSource, /2\.7\s*\/\s*Math\.max/, 'Garden must preserve baked flower scale');
  assert.match(gardenSource, /emit\('openLab', item\.nodeId\);[\s\S]*?await garden\.openInLab\(item\)/, 'Garden should return to Lab before asynchronous restoration');
  assert.match(rendererSource, /applyBakedPreview\(props\.flower\?\.previewBakedMesh\)/, 'Lab should display the cached baked mesh while biology reconstructs');
  assert.match(gardenStoreSource, /targetBakedMesh[\s\S]*?previewBakedMesh = cachedTargetMesh/, 'Garden should cache and restore the retained Lab mesh separately from the current Garden mesh');
  assert.match(specimenRepositorySource, /indexedDB\.open[\s\S]*?objectStore[\s\S]*?put/, 'complete local specimens should use IndexedDB');
  assert.doesNotMatch(specimenRepositorySource, /localStorage/, 'complete specimen payloads must not be written to localStorage');
  assert.match(bioWorkerSource, /case "initSnapshot":[\s\S]*?hydrateFlowerSnapshot\(data\.snapshot\)[\s\S]*?sendUpdate\(\)/, 'worker snapshot restoration should hydrate directly');
  assert.match(bioWorkerSource, /type: 'snapshot'[\s\S]*?graphData: flower\.getGraphData\(\)/, 'worker specimen capture should identify its exact biological topology revision');
  assert.match(rendererSource, /targetTopology = buildGraphTopologySignature\(captured\.graphData\)[\s\S]*?buildGraphTopologySignature\(graphData\.value\) !== targetTopology[\s\S]*?throw new Error/, 'renderer specimen capture must reject mismatched biological and relaxed topology revisions');
  assert.match(phytoLabSource, /if \(hasDraft\.value\)[\s\S]*?replayRemaining[\s\S]*?paidSteps/, 'mutation and owned-lineage replay should bypass paid growth before new growth');
  assert.doesNotMatch(phytoLabSource, /paidSteps\s*\*\s*3/, 'Lab growth reservations must not cap legal multi-cell rewrites to three cells per step');
  assert.match(phytoLabSource, /:draft-auto-grow-to-age="draftFlower\?\.mutationParams\?\.previewAge/, 'mutation drafts must use their own preview age instead of a restored parent age');
  assert.match(gardenSource, /GARDEN_FLOWER_SCALE\s*=\s*0\.0[13][\s\S]*?mesh\.scale\.setScalar\(GARDEN_FLOWER_SCALE\)[\s\S]*?edges\.scale\.copy\(mesh\.scale\)/, 'Garden must apply one presentation-only scale to faces and edges without rewriting stored coordinates');
  assert.match(gardenSource, /class="slot-indicators"[\s\S]*?createFlowerComposer[\s\S]*?addFlowerStudioLights\(scene, camera\)/, 'Garden must use app-styled DOM indicators and the Lab lighting/output profile');
  assert.doesNotMatch(
    rendererSource,
    /const backFaceMaterial = createFaceMaterial/,
    'renderer should not use back/front blended transparent face passes',
  );
  for (const token of [
    'orientedIncidentNormal',
    'averagedIncidentNormal',
    'buildIndexToNodeId',
    'triangleNodeIds',
    'positionedCenter',
    'vecCross',
    'faceNormal',
    'oldNormal',
    'connectedOldNodes.length >= 2 ? 0.62 : 0.9',
  ]) {
    assert.ok(rendererSource.includes(token), `renderer growth seeding should include outside-normal placement token ${token}`);
  }
  assert.doesNotMatch(
    rendererSource,
    /vecDot\(vecSub\(faceCenter, center\), raw\)/,
    'renderer growth placement should trust manifold winding instead of flipping concave normals against the global center',
  );
  for (const token of [
    'buildGraphTopologySignature',
    'const topologyChanged = nextTopologySignature !== xpbdGpuTopologySignature',
    'if (USE_XPBD_GPU && topologyChanged) {',
    'if ((!USE_XPBD_GPU || !topologyChanged) && !xpbdGpuPendingGraph) {',
    'topologyChanged && xpbdGpuWorkerReady',
    'xpbdGpuTopologyDirty',
    'xpbdGpuPendingAlpha',
    'xpbdGpuTopologyVersion',
    'xpbdGpuRenderedTopologyVersion',
    'topologyVersion: xpbdGpuTopologyVersion',
    'debug.handoff === true',
    'debug.topologyVersion !== xpbdGpuRenderedTopologyVersion',
    'queueMicrotask(() => syncXPBDGPUFromGraph',
    'xpbdGpuPendingGraph',
    'xpbdGpuGraphsByVersion',
    'gpuTopologyCoalesceMs',
    'updateMeshAppearance',
  ]) {
    assert.ok(rendererSource.includes(token), `renderer should retain latest GPU XPBD topology sync token ${token}`);
  }
  assert.doesNotMatch(
    rendererSource,
    /xpbdGpuWorkerReady && physicsBackend\.value\?\.includes\('GPU XPBD'\)/,
    'renderer should not gate GPU XPBD topology sync on a status label',
  );
  for (const token of [
    'preflightNewNodePlacements',
    'countNodePlacementIntersections',
    'buildPlacementTopology',
    'constrainEdgeLengths',
  ]) {
    assert.equal(rendererSource.includes(token), false, `renderer should not own GPU topology handoff repair token ${token}`);
  }
  const topologyHandoffSource = readFileSync(new URL('../src/flower/topologyHandoff.js', import.meta.url), 'utf8');
  assert.doesNotMatch(
    topologyHandoffSource,
    /vecDot\(vecSub\(faceCenter, center\), raw\)/,
    'GPU topology handoff should trust manifold winding instead of flipping concave normals against the global center',
  );
  assert.ok(
    topologyHandoffSource.includes('const faceNormal = oldNormal || orientedIncidentNormal'),
    'GPU topology handoff should prefer the preserved surface normal when placing a new concave-patch vertex',
  );
  for (const token of [
    'prepareTopologyHandoff',
    'mergeFlatStateIntoGraph',
    'orientTriangleIndices',
    'constrainEdgeLengths',
  ]) {
    assert.ok(topologyHandoffSource.includes(token), `topology handoff helper should include ${token}`);
  }
  for (const token of [
    'preflightNewNodePlacements',
    'countNodePlacementIntersections',
    'buildPlacementTopology',
  ]) {
    assert.equal(topologyHandoffSource.includes(token), false, `topology handoff helper should not include removed preflight token ${token}`);
  }
  const xpbdGpuWorkerSource = readFileSync(new URL('../src/flower/xpbdGpuWorker.js', import.meta.url), 'utf8');
  for (const token of [
    'prepareTopologyHandoff',
    'currentPreparedGraph',
    'mergeFlatStateIntoGraph',
    'postPreparedState',
    'handoff: true',
    'currentTopologyVersion',
    'topologyVersion: currentTopologyVersion',
    'applyingTopology',
    'if (running || applyingTopology)',
    'if (pendingUpdate || pendingRestart || pendingDispose) break;',
  ]) {
    assert.ok(xpbdGpuWorkerSource.includes(token), `GPU XPBD worker should own topology handoff token ${token}`);
  }
  assert.doesNotMatch(
    xpbdGpuWorkerSource,
    /case 'update': \{\s*generation\+\+;[\s\S]*?stopped = true;/,
    'GPU XPBD worker should queue topology updates without stopping the current readback frame',
  );
}

{
  const chemical = new Chemical('roundtrip');
  chemical.generateRandom(7);
  const restored = Chemical.fromSerialized(chemical.serialize());

  assert.equal(restored.nodes.length, chemical.nodes.length);
  assert.equal(restored.edges.length, chemical.edges.length);
  assert.equal(restored.deriveMolecularProperties().reactivity, chemical.deriveMolecularProperties().reactivity);

  const descriptor = restored.getDescriptor();
  for (let i = 0; i < 8; i++) {
    const byte = Number((descriptor >> BigInt(i * 8)) & 0xffn);
    assert.ok(byte >= 0 && byte <= 255, `descriptor byte ${i} out of range`);
  }
}

{
  const chemical = new Chemical('canonical-source');
  chemical.generateRandom(7, { seed: 424242 });
  const serialized = chemical.serialize();
  const reversedNodes = [...serialized.nodes].reverse();
  const remap = new Map(reversedNodes.map((node, index) => [node.id, index]));
  const permuted = Chemical.fromSerialized({
    ...serialized,
    nodes: reversedNodes.map((node, index) => ({ ...node, id: index })),
    edges: serialized.edges.map((edge) => ({ a: remap.get(edge.a), b: remap.get(edge.b), type: edge.type })),
  });
  assert.equal(permuted.getStructuralKey(), chemical.getStructuralKey(), 'structural identity should not depend on node numbering');
  assert.equal(chemical.isIsomorphicTo(permuted), true, 'canonical-key buckets should resolve exact isomorphism');
  assert.deepEqual(
    permuted.getRenderProjection().rgb.map((value) => value.toFixed(7)),
    chemical.getRenderProjection().rgb.map((value) => value.toFixed(7)),
    'orbital color should be invariant to molecular node numbering',
  );
}

{
  const bondTypes = new Set();
  const charges = new Set();
  for (let seed = 1; seed <= 48; seed++) {
    const chemical = new Chemical(`reachable-${seed}`);
    chemical.generateRandom(8, { seed });
    for (const edge of chemical.edges) bondTypes.add(edge[2] || 0);
    for (const node of chemical.nodes) charges.add(node.charge || 0);
  }
  assert.ok([...bondTypes].some((type) => type > 0), 'generated chemistry should reach higher bond orders');
  assert.ok(charges.has(-1) && charges.has(1), 'generated chemistry should reach conserved formal-charge pairs');
}

{
  const black = spectrumToLinearRgb(VISIBLE_WAVELENGTHS.map(() => 0));
  const white = spectrumToLinearRgb(VISIBLE_WAVELENGTHS.map(() => 1));
  assert.deepEqual(black, [0, 0, 0], 'zero spectral reflectance should reach black');
  assert.ok(white.every((channel) => Math.abs(channel - 1) < 1e-9), 'uniform spectral reflectance should reach D65 white');

  const narrowReflectance = (center) => VISIBLE_WAVELENGTHS.map((wavelength) => Math.exp(-0.5 * ((wavelength - center) / 18) ** 2));
  const red = spectrumToLinearRgb(narrowReflectance(650));
  const green = spectrumToLinearRgb(narrowReflectance(540));
  const blue = spectrumToLinearRgb(narrowReflectance(450));
  assert.equal(red.indexOf(Math.max(...red)), 0, 'long-wave reflectance should produce red dominance');
  assert.equal(green.indexOf(Math.max(...green)), 1, 'middle-wave reflectance should produce green dominance');
  assert.equal(blue.indexOf(Math.max(...blue)), 2, 'short-wave reflectance should produce blue dominance');

  const opticalChemicals = Array.from({ length: 96 }, (_, index) => {
    const chemical = new Chemical(`orbital-fixture-${index}`);
    chemical.generateRandom(4 + (index % 9), { seed: (index + 1) * 97 });
    return chemical;
  });
  const projections = opticalChemicals.map((chemical) => chemical.getRenderProjection());
  let distinctPair = [0, 1];
  let distinctDistance = 0;
  for (let left = 0; left < projections.length; left++) {
    for (let right = left + 1; right < projections.length; right++) {
      const distance = Math.hypot(...projections[left].rgb.map((value, channel) => value - projections[right].rgb[channel]));
      if (distance > distinctDistance) {
        distinctDistance = distance;
        distinctPair = [left, right];
      }
    }
  }
  assert.ok(distinctDistance > 0.5, 'graph-derived orbital transitions should reach visibly distinct molecular colors');
  const edgeOrdered = projections
    .map((projection, index) => ({ projection, index }))
    .sort((left, right) => left.projection.edgeDifferentiation - right.projection.edgeDifferentiation);
  assert.ok(edgeOrdered[0].projection.edgeDifferentiation < 0.02, 'chemically shielded boundaries should allow face-matching edges');
  assert.ok(edgeOrdered.at(-1).projection.edgeDifferentiation > 0.20, 'accessible charged boundaries should allow distinct edge spectra');

  const causalBase = opticalChemicals.find((chemical) => chemical.edges.some((edge) => (edge[2] || 0) > 0));
  const bondVariantData = causalBase.serialize();
  bondVariantData.edges[0].type = (bondVariantData.edges[0].type + 1) % 3;
  const bondVariant = Chemical.fromSerialized(bondVariantData);
  assert.notDeepEqual(
    causalBase.getRenderProjection().spectralAbsorption.map((value) => value.toFixed(7)),
    bondVariant.getRenderProjection().spectralAbsorption.map((value) => value.toFixed(7)),
    'bond order should alter graph-derived orbital absorption',
  );
  const chargeVariantData = causalBase.serialize();
  const activeChargeNode = causalBase.edges.find((edge) => (edge[2] || 0) > 0)?.[0] || 0;
  chargeVariantData.nodes[activeChargeNode].charge = chargeVariantData.nodes[activeChargeNode].charge ? 0 : 1;
  const chargeVariant = Chemical.fromSerialized(chargeVariantData);
  assert.notDeepEqual(
    causalBase.getRenderProjection().spectralAbsorption.map((value) => value.toFixed(7)),
    chargeVariant.getRenderProjection().spectralAbsorption.map((value) => value.toFixed(7)),
    'formal charge should alter graph-derived orbital absorption',
  );

  const mixtureCell = new Cell(204, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  const redChemical = opticalChemicals[distinctPair[0]];
  const blueChemical = opticalChemicals[distinctPair[1]];
  const pigmentChemical = opticalChemicals
    .map((chemical) => ({ chemical, projection: chemical.getRenderProjection() }))
    .sort((left, right) => (
      right.projection.saturation * right.projection.specificity * right.projection.opacity
      - left.projection.saturation * left.projection.specificity * left.projection.opacity
    ))[0].chemical;
  mixtureCell.chemicalContext = new Map([
    [redChemical.id, { chemical: redChemical, amount: 10 }],
    [blueChemical.id, { chemical: blueChemical, amount: 10 }],
  ]);
  mixtureCell.markChemistryChanged();
  const mixtureProjection = mixtureCell.getMoleculeRenderProjection();
  assert.ok(
    mixtureProjection.opticalDepth >= 0 && mixtureProjection.opticalDepth <= 1,
    'cell optics should expose a bounded pigment-load depth',
  );
  assert.equal(mixtureProjection.spectrum.length, VISIBLE_WAVELENGTHS.length, 'cell mixtures should retain the full visible spectrum');

  const denseCell = new Cell(205, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  denseCell.chemicalContext = new Map([[pigmentChemical.id, { chemical: pigmentChemical, amount: 1000 }]]);
  denseCell.markChemistryChanged();
  const diluteCell = new Cell(206, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  diluteCell.chemicalContext = new Map([[pigmentChemical.id, { chemical: pigmentChemical, amount: 10 }]]);
  diluteCell.markChemistryChanged();
  assert.ok(
    denseCell.getMoleculeRenderProjection().opticalDepth > diluteCell.getMoleculeRenderProjection().opticalDepth,
    'higher pigment load should increase optical depth',
  );
  assert.ok(
    Math.hypot(...denseCell.getColor().metabolic.map((value, index) => (
      value - diluteCell.getColor().metabolic[index]
    ))) > 0.01,
    'higher pigment load should remain visibly distinct',
  );

  const scaledMixtureCell = new Cell(209, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  scaledMixtureCell.chemicalContext = new Map([
    [redChemical.id, { chemical: redChemical, amount: 1000 }],
    [blueChemical.id, { chemical: blueChemical, amount: 1000 }],
  ]);
  scaledMixtureCell.markChemistryChanged();
  assert.ok(
    scaledMixtureCell.getMoleculeRenderProjection().opticalDepth > mixtureProjection.opticalDepth,
    'scaling a molecular mixture should increase its optical depth without changing its composition',
  );

  const redDominantCell = new Cell(207, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  redDominantCell.chemicalContext = new Map([
    [redChemical.id, { chemical: redChemical, amount: 100 }],
    [blueChemical.id, { chemical: blueChemical, amount: 1 }],
  ]);
  redDominantCell.markChemistryChanged();
  const blueDominantCell = new Cell(208, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  blueDominantCell.chemicalContext = new Map([
    [redChemical.id, { chemical: redChemical, amount: 1 }],
    [blueChemical.id, { chemical: blueChemical, amount: 100 }],
  ]);
  blueDominantCell.markChemistryChanged();
  assert.notDeepEqual(
    redDominantCell.getColor().metabolic.map((value) => value.toFixed(6)),
    blueDominantCell.getColor().metabolic.map((value) => value.toFixed(6)),
    'changing molecular composition should change cell color',
  );

  const nearRedCell = new Cell(210, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  nearRedCell.chemicalContext = new Map([
    [redChemical.id, { chemical: redChemical, amount: 51 }],
    [blueChemical.id, { chemical: blueChemical, amount: 49 }],
  ]);
  nearRedCell.markChemistryChanged();
  const nearBlueCell = new Cell(211, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  nearBlueCell.chemicalContext = new Map([
    [redChemical.id, { chemical: redChemical, amount: 49 }],
    [blueChemical.id, { chemical: blueChemical, amount: 51 }],
  ]);
  nearBlueCell.markChemistryChanged();
  const nearTieDistance = Math.hypot(...nearRedCell.getColor().metabolic.map((value, index) => (
    value - nearBlueCell.getColor().metabolic[index]
  )));
  const endpointDistance = Math.hypot(...redDominantCell.getColor().metabolic.map((value, index) => (
    value - blueDominantCell.getColor().metabolic[index]
  )));
  assert.ok(endpointDistance > 0.05, 'different molecular compositions should remain visibly distinct');
  assert.ok(nearTieDistance < endpointDistance * 0.35, 'small composition changes must remain continuous without winner switching');
}

{
  const dominantChannels = new Set();
  const dominantEdgeChannels = new Set();
  const hueBins = new Set();
  for (let seed = 1; seed <= 512; seed++) {
    const chemical = new Chemical(`color-spectrum-${seed}`);
    chemical.generateRandom(4 + (seed % 9), { seed: seed * 97 });
    const projection = chemical.getRenderProjection();
    dominantChannels.add(projection.rgb.indexOf(Math.max(...projection.rgb)));
    dominantEdgeChannels.add(projection.edgeRgb.indexOf(Math.max(...projection.edgeRgb)));
    if (projection.saturation > 0.1) hueBins.add(Math.min(11, Math.floor(projection.hue * 12)));
  }
  assert.ok(dominantChannels.size >= 2, 'generated chemistry should not collapse to one face channel');
  assert.ok(dominantEdgeChannels.size >= 2, 'generated chemistry should not collapse to one edge channel');
  assert.equal(hueBins.size, 12, 'generated chemical populations should cover all twelve chromatic hue sectors');

  const base = new Chemical('color-causality');
  base.generateRandom(6, { seed: 8877 });
  const metadataVariant = base.serialize();
  metadataVariant.nodes[0].chirality = metadataVariant.nodes[0].chirality === 1 ? -1 : 1;
  const withIdentityOnlyChange = Chemical.fromSerialized(metadataVariant);
  assert.deepEqual(
    withIdentityOnlyChange.getRenderProjection().rgb.map((value) => value.toFixed(9)),
    base.getRenderProjection().rgb.map((value) => value.toFixed(9)),
    'non-causal structural identity metadata should not tint molecular color',
  );
}

{
  const base = new Gene(16, 'AATTCCGGAATTCCGG');
  const mutated = new Gene(16, 'AATTCCGGAATTCCGA');
  const before = compileGeneContract(base, 3);
  const after = compileGeneContract(mutated, 3);
  const delta = before.promoterTarget.reduce((sum, value, index) => sum + Math.abs(value - after.promoterTarget[index]), 0) / before.promoterTarget.length;
  assert.ok(delta > 0 && delta < 0.2, 'one opcode mutation should move promoter affinity continuously rather than rehash it');
  assert.equal(before.receptorLobes.length, 4, 'each gene should compile four chemical receptor lobes');
}

{
  const charged = makeLinearChemical('charge-transfer', 2, 2);
  charged.nodes[0].type = Chemical.composeAtomType({ valence: 2, enByte: 16, radiusByte: 128 });
  charged.nodes[1].type = Chemical.composeAtomType({ valence: 2, enByte: 240, radiusByte: 128 });
  charged.initTopology();
  const candidate = charged._enumerateInteractionCandidates(null, { temperatureK: 298.15, catalyticDrive: 1 })
    .find((transition) => transition.operator === 'CHARGE_TRANSFER');
  assert.ok(candidate, 'formal algebra should enumerate charge transfer across a polar bond');
  const evaluated = charged.evaluateTransitionCandidate(candidate, null, { temperatureK: 298.15, availableEnergy: 1, catalyticDrive: 1 });
  const result = charged._materializeTransition(evaluated, null);
  assert.equal(result.products[0]._formalChargeTotal(), charged._formalChargeTotal(), 'charge transfer should conserve total formal charge');
  assert.notDeepEqual(result.products[0].nodes.map((node) => node.charge || 0), [0, 0], 'charge transfer should alter local formal charge');
}

{
  const genotype = new Genotype([new Gene(8, 'GCGAGCGG')]);
  const cell = new Cell(77, genotype, { x: 0, y: 0, z: 0 }, {}, () => ({ added: [], removed: [] }), 0);
  const material = makeTraitChemical('structural-payment', [
    0.95, 0.8, 0.1, 0.9, 0.4, 0.3, 0.2, 0.9,
    0.3, 0.2, 0.4, 0.7, 0.2, 0.7, 0.6, 0.95,
  ]);
  cell.chemicalContext = new Map([[material.id, { chemical: material, amount: 40 }]]);
  cell.metrics.age = 10;
  cell.markChemistryChanged();
  cell.updateDescriptor();
  const quote = cell.quoteGrowthPayment('R4R00000000');
  assert.equal(quote.affordable, true, 'material-rich cells should produce an affordable deterministic growth quote');
  const beforeTotal = cell.metrics.chemicalMass + cell.structuralMass;
  const consumed = cell.commitGrowthPayment(quote);
  assert.ok(consumed > 0 && cell.structuralMass > 0, 'committed growth payment should convert chemistry into structural mass');
  assertAlmostEqual(cell.metrics.chemicalMass + cell.structuralMass, beforeTotal, 'growth payment should conserve chemical plus structural amount');
  const daughter = cell.divide(78, 2);
  assertAlmostEqual(cell.structuralMass, daughter.structuralMass, 'structural mass should partition equally during division');
}

{
  const chemical = new Chemical('formal-projection');
  chemical.generateRandom(6, { seed: 12345 });
  const restored = Chemical.fromSerialized(chemical.serialize());

  const traits = chemical.getTraitVector();
  assert.equal(traits.length, 16, 'formal trait vector should expose 16 slots');
  for (const value of traits) {
    assert.ok(value >= 0 && value <= 1, 'formal trait vector values should be normalized');
  }
  assert.equal(chemical.getTraitVector(), traits, 'intrinsic trait vector should be cached by chemical instance');

  const sites = chemical.getSiteDescriptors(8);
  assert.ok(sites.length > 0 && sites.length <= 8, 'site descriptors should be bounded');
  for (let i = 1; i < sites.length; i++) {
    assert.ok(
      sites[i - 1].score >= sites[i].score ||
      sites[i - 1].atomIndex <= sites[i].atomIndex,
      'site descriptors should have deterministic score ordering',
    );
  }

  const motifs = chemical.getMotifSpectrum(2, 16);
  const restoredMotifs = restored.getMotifSpectrum(2, 16);
  assert.equal(motifs.length, restoredMotifs.length, 'motif spectrum should round-trip deterministically');
  assert.deepEqual(
    motifs.map((entry) => [entry.hash, entry.radius, entry.count]),
    restoredMotifs.map((entry) => [entry.hash, entry.radius, entry.count]),
    'motif spectrum should not depend on object identity',
  );

  const other = new Chemical('formal-projection-other');
  other.generateRandom(5, { seed: 67890 });
  const interaction = chemical.interactionWith(other, { temperature: 298, availableEnergy: 1 });
  assert.ok(Array.isArray(interaction.transitions), 'interaction kernel should return ordered candidates');
  for (let i = 1; i < interaction.transitions.length; i++) {
    const prev = interaction.transitions[i - 1];
    const next = interaction.transitions[i];
    assert.ok(
      prev.activation <= next.activation ||
      Math.round(prev.activation * 255) <= Math.round(next.activation * 255),
      'interaction candidates should be sorted by activation before tie-breaks',
    );
  }

  const cell = new Cell(99, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  cell.chemicalContext = new Map([[chemical.id, { chemical, amount: 12 }], [other.id, { chemical: other, amount: 6 }]]);
  const ecology = cell.getChemicalEcologyDescriptor(true);
  assert.equal(ecology.length, 64, 'cell ecology descriptor should expose 64 slots');
  const descriptor = cell.projectChemicalEcology(ecology);
  for (let i = 0; i < 8; i++) {
    const byte = Number((descriptor >> BigInt(i * 8)) & 0xffn);
    assert.ok(byte >= 0 && byte <= 255, `projected descriptor byte ${i} out of range`);
  }
}

{
  const ringCandidate = makeLinearChemical('formal-form', 3, 2);
  const form = ringCandidate.interactionWith(null, { temperature: 298, availableEnergy: 1 })
    .transitions.find((transition) => transition.operator === 'BOND_FORM');
  assert.ok(form, 'formal algebra should expose an intramolecular bond-form operator');
  const formed = ringCandidate._materializeTransition(form, null);
  assert.equal(formed.bondsFormed, 1, 'bond-form materialization should form one bond');
  assert.equal(formed.products.reduce((sum, product) => sum + product.nodes.length, 0), ringCandidate.nodes.length, 'bond-form should conserve atoms');

  const fragmentCandidate = makeLinearChemical('formal-fragment', 3, 2);
  const fragmentation = fragmentCandidate.interactionWith(null, { temperature: 1000, availableEnergy: 1 })
    .transitions.find((transition) => transition.operator === 'FRAGMENTATION');
  assert.ok(fragmentation, 'formal algebra should expose bridge fragmentation');
  const fragmented = fragmentCandidate._materializeTransition(fragmentation, null);
  assert.equal(fragmented.bondsBroken, 1, 'fragmentation should break one bond');
  assert.ok(fragmented.products.length > 1, 'fragmentation should materialize separate products');
  assert.equal(fragmented.products.reduce((sum, product) => sum + product.nodes.length, 0), fragmentCandidate.nodes.length, 'fragmentation should conserve atoms');

  const exchangeCandidate = makeLinearChemical('formal-exchange', 4, 2);
  const exchange = exchangeCandidate.interactionWith(null, { temperature: 1000, availableEnergy: 1 })
    .transitions.find((transition) => transition.operator === 'EXCHANGE');
  assert.ok(exchange, 'formal algebra should expose a distinct exchange operator');
  const exchanged = exchangeCandidate._materializeTransition(exchange, null);
  assert.equal(exchanged.bondsFormed, 1, 'exchange should form one bond');
  assert.equal(exchanged.bondsBroken, 1, 'exchange should break one bond');
  assert.equal(exchanged.products.reduce((sum, product) => sum + product.nodes.length, 0), exchangeCandidate.nodes.length, 'exchange should conserve atoms');

  const left = makeLinearChemical('formal-synth-left', 1, 1);
  const right = makeLinearChemical('formal-synth-right', 1, 1);
  const synthesis = left.interactionWith(right, { temperature: 298, availableEnergy: 1 })
    .transitions.find((transition) => transition.operator === 'SYNTHESIS');
  assert.ok(synthesis, 'formal algebra should expose a synthesis operator');
  const synthesized = left._materializeTransition(synthesis, right);
  assert.equal(synthesized.products.length, 1, 'synthesis should merge molecules into one product');
  assert.equal(synthesized.bondsFormed, 1, 'synthesis should form one cross-molecule bond');
  assert.equal(synthesized.products[0].nodes.length, left.nodes.length + right.nodes.length, 'synthesis should conserve atoms');

  const reacted = makeLinearChemical('formal-react-entry', 3, 2).reactWith(null, { temperature: 1000, availableEnergy: 1 });
  assert.ok(reacted.transition || reacted.changes.length === 0, 'reactWith should return formal transition metadata when a reaction materializes');
}

{
  const highReactive = makeTraitChemical('color-reactive', [
    0.2, 0.15, 0.75, 0.8, 0.7, 0.85, 0.75, 0.35,
    0.8, 0.7, 0.9, 0.15, 0.8, 0.2, 0.9, 0.35,
  ], 0.15);
  const highStructural = makeTraitChemical('color-structural', [
    0.8, 0.9, 0.12, 0.25, 0.18, 0.1, 0.18, 0.9,
    0.1, 0.08, 0.15, 0.9, 0.1, 0.8, 0.12, 0.9,
  ], 0.85);
  const reactivePigment = new Chemical('color-reactive-orbital');
  reactivePigment.generateRandom(5, { seed: 97 });
  const structuralPigment = new Chemical('color-structural-orbital');
  structuralPigment.generateRandom(12, { seed: 776 });
  const reactiveCell = new Cell(200, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  const structuralCell = new Cell(201, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  reactiveCell.chemicalContext = new Map([[reactivePigment.id, { chemical: reactivePigment, amount: 24 }]]);
  structuralCell.chemicalContext = new Map([[structuralPigment.id, { chemical: structuralPigment, amount: 24 }]]);
  reactiveCell.updateDescriptor();
  structuralCell.updateDescriptor();
  const reactiveColor = reactiveCell.getColor();
  const structuralColor = structuralCell.getColor();
  assert.notDeepEqual(reactiveColor.metabolic.map((value) => value.toFixed(3)), structuralColor.metabolic.map((value) => value.toFixed(3)), 'cell color should respond to graph-derived molecular orbitals');
  assert.notDeepEqual(reactiveColor.structural.map((value) => value.toFixed(3)), structuralColor.structural.map((value) => value.toFixed(3)), 'edge color should respond to graph-derived boundary orbitals');

  const source = new Cell(202, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  const receptive = new Cell(203, { genes: [] }, { x: 0, y: 0, z: 0 }, {}, () => ({}), 0);
  source.chemicalContext = new Map([[highReactive.id, { chemical: highReactive, amount: 40 }]]);
  receptive.chemicalContext = new Map([[highStructural.id, { chemical: highStructural, amount: 1 }]]);
  source.updateDescriptor();
  receptive.getChemistryView = () => ({
    permeability: 1,
    transportAffinity: 1,
    saturationPressure: 0,
    mobilePolarPool: 1,
  });
  const events = source.transferChemicalsToNeighbors([receptive]);
  assert.ok(events.length > 0, 'neighbor transfer should use ecology transport/receptivity channels');
}

{
  ChemicalRegistry.clear();
  const chemical = new Chemical('registry-source');
  chemical.generateRandom(5);
  const restored = Chemical.fromSerialized(chemical.serialize());
  const originalNotation = Chemical.prototype.generateRationalNotation;
  let notationCalls = 0;

  try {
    Chemical.prototype.generateRationalNotation = function countedNotation(...args) {
      notationCalls += 1;
      return originalNotation.apply(this, args);
    };

    const registered = ChemicalRegistry.register(chemical);
    const duplicate = ChemicalRegistry.register(restored);

    assert.equal(duplicate, registered, 'registry should deduplicate exact structural copies');
    assert.equal(notationCalls, 0, 'registry registration should not generate canonical notation');
  } finally {
    Chemical.prototype.generateRationalNotation = originalNotation;
    ChemicalRegistry.clear();
  }
}

{
  ChemicalRegistry.clear();
  const first = new Chemical('counter-reset-a');
  first.generateRandom(5);
  const firstKey = first.getStructuralKey();

  ChemicalRegistry.clear();
  const second = new Chemical('counter-reset-b');
  second.generateRandom(5);
  assert.equal(second.getStructuralKey(), firstKey, 'registry clear should reset deterministic chemical generation counters');
}

{
  const originalLog = console.log;
  console.log = () => {};
  const genotype = new Genotype([]);
  console.log = originalLog;
  const parent = new Cell(0, genotype, { x: 0, y: 0 }, {}, () => ({}), 0);
  const chemical = new Chemical('split');
  chemical.generateRandom(4);
  parent.chemicalContext = new Map([['split', { chemical, amount: 90 }]]);
  parent.updateDescriptor();

  const daughterA = parent.divide(1, 3);
  const daughterB = parent.divide(2, 3);

  assert.equal(Math.round(parent.chemicalContext.get('split').amount), 30);
  assert.equal(Math.round(Array.from(daughterA.chemicalContext.values())[0].amount), 30);
  assert.equal(Math.round(Array.from(daughterB.chemicalContext.values())[0].amount), 30);
}

{
  const genotype = new Genotype([]);
  const chemical = new Chemical('absorb-equivalence');
  chemical.generateRandom(3);
  const mapCell = new Cell(0, genotype, { x: 0, y: 0 }, {}, () => ({}), 0);
  const directCell = new Cell(1, genotype, { x: 0, y: 0 }, {}, () => ({}), 0);
  mapCell.chemicalContext.clear();
  directCell.chemicalContext.clear();
  mapCell.updateDescriptor();
  directCell.updateDescriptor();

  const mapSource = { chemical, amount: 10 };
  mapCell.absorbChemicals(new Map([[chemical.id, mapSource]]), 0.5);

  const directSource = { chemical, amount: 10 };
  directCell.absorbChemical(chemical, directSource.amount, 0.5, directSource);

  const mapAmount = Array.from(mapCell.chemicalContext.values())[0]?.amount || 0;
  const directAmount = Array.from(directCell.chemicalContext.values())[0]?.amount || 0;

  assert.equal(directAmount, mapAmount, 'direct absorption should match map-based absorption');
  assert.equal(directSource.amount, mapSource.amount, 'direct absorption should deplete source the same way');
}

{
  const genotype = new Genotype([]);
  const cell = new Cell(0, genotype, { x: 0, y: 0 }, {}, () => ({}), 0);
  const chemical = new Chemical('current-transport');
  chemical.generateRandom(4);
  cell.chemicalContext = new Map([[chemical.id, { chemical, amount: 10 }]]);
  cell.updateDescriptor();
  cell.recordHistorySnapshot();

  assert.equal(cell.history.length, 0, 'cell history should stay disabled during growth');

  const json = cell.toJSON();
  assert.equal(json.history.length, 0, 'selected-cell JSON should not include timeline history');
  const currentChemical = json.chemicalContext[0]?.[1];
  assert.ok(currentChemical.molecule?.nodes?.length > 0, 'selected-cell JSON should include current molecule data');
  assert.equal(typeof currentChemical.notation, 'string', 'selected-cell JSON should include notation for current chemistry');
}

{
  const genotype = new Genotype([
    new Gene(64, 'ATCG'.repeat(16)),
    new Gene(96, 'GCTA'.repeat(24)),
  ]);
  const restored = Genotype.fromHexString(genotype.toHexString());

  assert.equal(restored.genes.length, 2);
  assert.equal(restored.genes[0].sequence.length, 64);
  assert.equal(restored.genes[1].sequence.length, 96);
  assert.equal(restored.toHexString(), genotype.toHexString(), 'dynamic genotype encoding should round-trip variable gene shapes');
}

{
  const originalRandom = Math.random;
  try {
    Math.random = () => 0.99;
    const genotype = new Genotype([new Gene(8, 'AAAAAAAA')]);
    const mutated = genotype.mutate(1, 1, { rangeStart: 2, rangeEnd: 4 });

    assert.equal(genotype.getLinearLength(), 8);
    assert.equal(mutated.genes[0].sequence.slice(0, 2), 'AA');
    assert.notEqual(mutated.genes[0].sequence.slice(2, 4), 'AA');
    assert.equal(mutated.genes[0].sequence.slice(4), 'AAAA');
  } finally {
    Math.random = originalRandom;
  }
}

{
  const flower = new Flower(new Genotype([]), {
    defaultContextAmount: 800,
    defaultContextCount: 8,
  });
  assert.equal(flower.externalChemicals.size, 8);
  assert.equal(
    Array.from(flower.contextSource.values()).every((item) => item.amount === 800),
    true,
    'default context amount should seed the generated source reservoir',
  );
  assert.equal(
    Array.from(flower.externalChemicals.values()).every((item) => item.amount > 0 && item.amount <= 800),
    true,
    'generated outer chemicals should reflect bounded root-surface exposure',
  );
  flower.setContextSettings({ defaultContextAmount: 1200, defaultContextCount: 10 });
  assert.equal(flower.externalChemicals.size, 10);
  assert.equal(
    Array.from(flower.contextSource.values()).every((item) => item.amount === 1200),
    true,
    'generated default source should resize with the default context settings',
  );
}

{
  const flower = new Flower(new Genotype([]), {
    contextMode: 'manual',
    contextSource: makeContextSource('manual-context', 100),
  });
  const id = Array.from(flower.externalChemicals.keys())[0];
  const before = flower.externalChemicals.get(id).amount;
  await flower.grow();
  const after = flower.externalChemicals.get(id).amount;
  assert.ok(after < before, 'manual context should deplete when cells absorb from it');
}

{
  ChemicalRegistry.clear();
  const contextChemical = new Chemical('deterministic-regrow-context');
  contextChemical.generateRandom(5);
  const serializedContext = [{ molecule: contextChemical.serialize(), amount: 1500 }];
  const genotype = new Genotype([
    new Gene(6, 'TGTGGA'),
    new Gene(6, 'TGGAGA'),
    new Gene(2, 'GG'),
  ]);
  const genotypeHex = genotype.toHexString();

  const first = await growDeterministicSignature(genotypeHex, serializedContext, 18);
  const second = await growDeterministicSignature(genotypeHex, serializedContext, 18);
  assert.equal(first, second, 'same genotype and serialized context should replay identical growth');
}

{
  const genotype = new Genotype([
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
  ]);
  const topologyBytes = [0, 0, 0, 0, 0, 0, 0, 0];
  const cell = new Cell(11, genotype, { x: 0, y: 0, z: 0 }, {}, () => {}, 0, 0, () => topologyBytes);
  cell.chemicalContext = new Map();
  cell.descriptor = descriptorFromBytes([1, 0, 0, 0, 0, 0, 0, 0]);

  const selected = cell.selectExpressionGeneIndex();
  assert.ok(Number.isInteger(selected) && selected >= 0 && selected < genotype.genes.length, 'promoter selection should resolve one bounded gene index');
  assert.equal(cell.selectExpressionGeneIndex(), selected, 'promoter selection should replay deterministically for the same field');
  cell.tick();
  assert.ok(
    Number.isInteger(cell.lastExpressionGeneIndex)
      && cell.lastExpressionGeneIndex >= 0
      && cell.lastExpressionGeneIndex < genotype.genes.length,
    'cell tick should execute a promoter-selected gene for its advanced developmental age',
  );
  assert.equal(cell.lastExecution.opcodes, 1, 'expression should run the selected full gene once, not probe gene prefixes');
  assert.equal(cell.expressionCursor, cell.lastExpressionGeneIndex, 'expression cursor should record the selected gene index');
}

{
  const genotype = new Genotype([
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
    new Gene(2, 'GT'),
  ]);
  const topologyBytes = [0, 0, 0, 0, 0, 0, 0, 0];
  const cell = new Cell(12, genotype, { x: 0, y: 0, z: 0 }, {}, () => {}, 0, 0, () => topologyBytes);
  cell.chemicalContext = new Map();
  cell.descriptor = descriptorFromBytes([1, 0, 0, 0, 0, 0, 0, 0]);
  const baselineField = cell.getPromoterField();
  assert.ok(Number.isInteger(cell.selectExpressionGeneIndex()), 'baseline promoter field should select a gene');

  topologyBytes[0] = 1;
  assert.notDeepEqual(cell.getPromoterField(), baselineField, 'topology bytes should directly alter the promoter field');
  assert.equal(cell.selectExpressionGeneIndex(), cell.selectExpressionGeneIndex(), 'topology-shaped promoter selection should remain deterministic');

  const daughter = cell.divide(13);
  daughter.chemicalContext = new Map();
  daughter.descriptor = descriptorFromBytes([1, 0, 0, 0, 0, 0, 0, 0]);
  assert.notEqual(daughter.getPromoterField()[11], cell.getPromoterField()[11], 'division should diverge the parent/daughter developmental promoter field');
}

{
  const flower = new Flower(new Genotype([]), {
    contextMode: 'endless',
    contextSource: makeContextSource('endless-context', 100),
  });
  const id = Array.from(flower.externalChemicals.keys())[0];
  const before = flower.externalChemicals.get(id).amount;
  await flower.grow();
  const after = flower.externalChemicals.get(id).amount;
  assert.equal(after, before, 'endless context should not deplete the visible reservoir');
}

{
  const flower = new Flower(new Genotype([]), {
    contextMode: 'autoinject',
    contextFluxRate: 0.5,
    contextSource: makeContextSource('autoinject-context', 100),
  });
  const id = Array.from(flower.externalChemicals.keys())[0];
  flower.exteriorChemicalsByCellId.get(0).get(id).amount = 0;
  flower._syncExternalChemicalsFromExterior();
  await flower.grow();
  assert.ok(
    flower.exteriorChemicalsByCellId.get(0).get(id).amount > 0,
    'autoinject context should replenish depleted local exterior chemicals before absorption',
  );
}

{
  const flower = new Flower(new Genotype([]), {
    contextMode: 'autoinject',
    contextFluxRate: 1,
    contextSource: makeContextSource('maintained-context', 100),
  });
  const id = Array.from(flower.externalChemicals.keys())[0];
  await flower.grow();
  const maintainedAmount = flower.exteriorChemicalsByCellId.get(0).get(id).amount;
  assert.ok(
    maintainedAmount > 0 && maintainedAmount <= flower.contextSource.get(id).amount,
    'autoinject should maintain a bounded exposure-scaled local exterior reservoir after each grow step',
  );
}

{
  const genotype = new Genotype([new Gene(8, 'GAGAAGGA')]);
  const flower = new Flower(genotype, { contextSource: makeContextSource('snapshot-context', 600) });
  for (let step = 0; step < 4; step++) await flower.grow();
  if (flower.cells.length === 1) {
    const daughter = flower.cells[0].divide(1);
    flower.cells.push(daughter);
    flower.cellsById.set(daughter.id, daughter);
    flower.graph.addEdge([0, 1]);
    flower.topologyContextCache.clear();
  }
  const saved = exportFlowerSnapshot(flower);
  const restored = hydrateFlowerSnapshot(saved);
  assert.equal(restored.age, flower.age, 'specimen hydration should preserve age without replay');
  assert.deepEqual(restored.graph.snapshot(), flower.graph.snapshot(), 'specimen hydration should preserve hypergraph topology');
  assert.deepEqual(exportFlowerSnapshot(restored), saved, 'specimen biological state should round-trip exactly');
  await flower.grow();
  await restored.grow();
  assert.deepEqual(exportFlowerSnapshot(restored), exportFlowerSnapshot(flower), 'a restored specimen should preserve the next ontogenesis result');
}

console.log('core invariants passed');
