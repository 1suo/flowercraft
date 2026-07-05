import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Hypergraph } from '../src/flower/hypergraph.js';
import { Chemical, ChemicalRegistry } from '../src/flower/chemical.js';
import { Cell } from '../src/flower/cell.js';
import { Flower } from '../src/flower/flower.js';
import { Gene, Genotype } from '../src/flower/genotype.js';
import { GeneVM } from '../src/flower/genevm.js';
import { structuralKeyOf } from '../src/flower/determinism.js';
import { constrainEdgeLengths } from '../src/flower/edgeConstraints.js';
import { separateVertices } from '../src/flower/vertexSeparation.js';
import { relaxGeometryConstraints } from '../src/flower/geometryConstraints.js';
import { PHYSICS_CONFIG } from '../src/flower/physicsConfig.js';
import { PhysicsXPBD } from '../src/flower/physicsXPBD.js';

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
    getContextByteCount: () => 16,
    getContextByte: (index) => index === 10 ? 204 : 0,
  };
  const vm = new GeneVM(cell);
  vm.reg.X = 10;
  vm.executeOpcode('GC');
  assertAlmostEqual(vm.reg.R, 204 / 255, 'GC should read the full cell context bus');
  vm.executeOpcode('AT');
  assert.equal(vm.reg.X, Math.floor((204 / 255) * 15), 'AT should map R back into the 16-byte context address range');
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
  flower.graph.executeAction(0, '100000');
  const topology = flower.getTopologyContextBytes(0);
  assert.equal(topology.length, 8, 'topology context should expose 8 bytes');
  assert.ok(topology[0] > 0, 'topology context should encode local neighbor count');
  assert.equal(flower.cells[0].getContextByteCount(), 16, 'cell VM context should expose chemical and topology banks');
  assert.equal(flower.cells[0].getContextByte(8), topology[0], 'context byte 8 should be topology neighbor count');

  flower.cells[0].vm.reg.R = 0.8;
  flower.cells[0].vm.reg.X = 3;
  const match = flower.cells[0].vm.getMatch();
  assert.equal(flower.graph.matchVertex(0, match), true, 'GG match encoding should be situated in the current local topology');
}

{
  let writes = 0;
  const genotype = new Genotype([]);
  const cell = new Cell(0, genotype, { x: 0, y: 0 }, {}, () => {
    writes++;
    return { added: [1], removed: [] };
  }, 0);

  cell.descriptor = descriptorFromBytes([0, 0, 0, 0, 0, 255, 0, 0]);
  const gated = cell.requestGraphChange({ type: 'applyProceduralRule', args: { action: '110001' } });
  assert.equal(gated.gated, true, 'low-material cells should gate growth rewrites');
  assert.equal(writes, 0, 'gated growth rewrites should not reach the hypergraph');

  cell.descriptor = descriptorFromBytes([160, 140, 80, 80, 120, 120, 180, 255]);
  const passed = cell.requestGraphChange({ type: 'applyProceduralRule', args: { action: '110001' } });
  assert.equal(passed.added.length, 1, 'material cells should pass affordable growth rewrites');
  assert.equal(writes, 1);
}

{
  const genotype = new Genotype([]);
  const low = new Cell(0, genotype, { x: 0, y: 0 }, {}, () => ({}), 0);
  const high = new Cell(1, genotype, { x: 0, y: 0 }, {}, () => ({}), 0);
  low.descriptor = descriptorFromBytes([80, 220, 80, 0, 220, 220, 180, 4]);
  high.descriptor = descriptorFromBytes([180, 80, 120, 180, 180, 80, 220, 255]);

  const lowColor = low.getColor();
  const highColor = high.getColor();
  assert.ok(highColor.alpha > lowColor.alpha, 'cell opacity should increase with materiality');
  assert.notDeepEqual(
    lowColor.metabolic.map((value) => value.toFixed(3)),
    highColor.metabolic.map((value) => value.toFixed(3)),
    'cell color should use the full descriptor vector, not a fixed blue channel',
  );
}

{
  const genotype = new Genotype([]);
  const low = new Cell(0, genotype, { x: 0, y: 0 }, {}, () => ({}), 0);
  const high = new Cell(1, genotype, { x: 0, y: 0 }, {}, () => ({}), 0, 0, () => [48, 64, 0, 0, 64, 220, 0, 128]);
  low.descriptor = descriptorFromBytes([40, 60, 30, 0, 40, 60, 40, 6]);
  low.metrics.age = 1;
  low.metrics.mass = 6;
  high.descriptor = descriptorFromBytes([130, 210, 95, 110, 230, 170, 220, 170]);
  high.metrics.age = 80;
  high.metrics.mass = 170;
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
  const genotype = new Genotype([new Gene(8, 'GAGAAGGA')]);
  const flower = new Flower(genotype);
  flower.graph.executeAction(0, '100000');
  const root = flower.cells[0];
  const carrierChemical = {
    id: 'carrier',
    getDescriptor: () => descriptorFromBytes([4, 8, 235, 160, 230, 95, 220, 220]),
    serialize: () => ({
      nodes: [{ type: 1 }, { type: 2 }],
      edges: [[0, 1, 1]],
      notation: 'carrier',
    }),
  };
  root.chemicalContext = new Map([['carrier', { chemical: carrierChemical, amount: 80 }]]);
  root.descriptor = descriptorFromBytes([130, 210, 95, 110, 230, 170, 220, 170]);
  root.metrics.age = 80;
  root.metrics.mass = 170;
  root.lastExecution = { externalActions: 1, contextReads: 2 };
  root.lastExpressionGeneIndex = 0;
  root.pollenAccumulator = 1;
  root.seedAccumulator = 1;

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

  graph.executeAction(0, '000000');
  const graphData = graph.toGraphData();
  assert.deepEqual(graphData.nodes.map((n) => n.id), [0, 1, 2, 3]);
  assert.equal(graphData.indices.length, 12, 'closed-surface mode should seed a tetrahedral surface');
  assertGraphLinksArePhysicsSafe(graphData);

  graph.removeVertex(1);
  assert.equal(graph.vertexInfo.has(1), false);
  assert.doesNotThrow(() => graph.toGraphData());

  graph.removeVertex(0);
  assert.ok(graph.getAllVertices().includes(0), 'root vertex should not be removable by procedural pruning');
}

{
  const graph = new Hypergraph();
  graph.addEdge([0, 1]);
  graph.addEdge([0, 2]);
  graph.addEdge([1, 2, 3]);
  graph.addEdge([1, 2, 4]);

  const before = graph.snapshot().map((edge) => edge.join('-')).sort();
  const result = graph.applyProceduralRule({ id: 0, match: '0!0!', action: '000002' });
  const after = graph.snapshot().map((edge) => edge.join('-')).sort();

  assert.equal(result.constrained, true, 'local topology constraints should reject overbound tissue pairs');
  assert.deepEqual(after, before, 'constrained hypergraph rewrites should roll back without changing the algebra');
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
  const result = generated.applyProceduralRule({ id: 0, match: '0!0!', action: '101000' });
  assert.equal(result.constrained, undefined, 'isolated triangle actions should be completed before validation');
  assert.equal(result.added.length, 3, 'closed-surface completion should report the cap vertex for cell creation');
  assert.equal(generated.validateLocalTopology().valid, true, 'generated surface primitive should validate as closed');
  assert.equal(generated.toGraphData().indices.length, 12, 'completed primitive should render four triangular faces');
}

{
  const graph = new Hypergraph();
  for (const action of ['000000', '010001', '100002', '110000', '001001', '101002']) {
    graph.applyProceduralRule({ id: 0, match: '0!0!', action });
    assert.equal(graph.validateLocalTopology().valid, true, `closed-surface action ${action} should preserve topology`);
  }
  const edges = graph.snapshot();
  assert.equal(edges.some((edge) => edge.length === 2), false, 'closed-surface mode should not emit naked binary edges');
  assert.ok(graph.toGraphData().indices.length > 0, 'closed-surface mode should keep producing renderable faces');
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
    Array.from(flower.externalChemicals.values()).every((item) => item.amount === 800),
    true,
    'default context amount should seed generated outer chemicals',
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
    new Gene(2, 'GA'),
    new Gene(2, 'GA'),
    new Gene(2, 'GG'),
  ]);
  const flower = new Flower(genotype, {
    contextMode: 'manual',
    contextSource: makeContextSource('expression-telemetry-context', 100),
  });

  await flower.grow();
  const firstProgress = flower.getExpressionProgress();
  assert.equal(flower.cells[0].activeGeneIndex, 0, 'metabolic expression should not advance developmental gene index');
  assertAlmostEqual(firstProgress, 100 / 3, 'expression should count unique executed genes, not executed opcodes');

  await flower.grow();
  const secondProgress = flower.getExpressionProgress();
  assertAlmostEqual(secondProgress, 200 / 3, 'expression cursor should advance one gene per cell tick');
  assert.equal(flower.cells[0].activeGeneIndex, 0, 'expression cursor should not advance developmental gene index');
}

{
  const genotype = new Genotype([
    new Gene(2, 'GG'),
    new Gene(2, 'GA'),
    new Gene(2, 'GG'),
  ]);
  const flower = new Flower(genotype, {
    contextMode: 'manual',
    contextSource: makeContextSource('expression-coverage-context', 100),
  });

  await flower.grow();
  assertAlmostEqual(flower.getExpressionProgress(), 100 / 3, 'first grow should mark only the first active gene');
  await flower.grow();
  assertAlmostEqual(flower.getExpressionProgress(), 200 / 3, 'second grow should mark the next scanned gene');
  await flower.grow();
  assert.equal(flower.getExpressionProgress(), 100, 'expression cursors should cover the full small genotype');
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
  flower.externalChemicals.get(id).amount = 0;
  await flower.grow();
  assert.ok(
    flower.externalChemicals.get(id).amount > 0,
    'autoinject context should replenish depleted outer chemicals before absorption',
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
  assert.equal(
    flower.externalChemicals.get(id).amount,
    100,
    'autoinject context should be maintained after each grow step',
  );
}

console.log('core invariants passed');
