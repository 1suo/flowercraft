import assert from 'node:assert/strict';

import { Hypergraph } from '../src/flower/hypergraph.js';
import { Chemical } from '../src/flower/chemical.js';
import { Cell } from '../src/flower/cell.js';
import { Genotype } from '../src/flower/genotype.js';

function assertGraphLinksArePhysicsSafe(graphData) {
  const seen = new Set();
  for (const link of graphData.links) {
    assert.notEqual(link.source, link.target, 'graph data must not contain self-links');
    const key = `${Math.min(link.source, link.target)}-${Math.max(link.source, link.target)}`;
    assert.equal(seen.has(key), false, `duplicate physics link ${key}`);
    seen.add(key);
  }
}

{
  const graph = new Hypergraph();
  assertGraphLinksArePhysicsSafe(graph.toGraphData());

  graph.executeAction(0, '000000');
  const graphData = graph.toGraphData();
  assert.deepEqual(graphData.nodes.map((n) => n.id), [0, 1]);
  assertGraphLinksArePhysicsSafe(graphData);

  graph.removeVertex(1);
  assert.equal(graph.vertexInfo.has(1), false);
  assert.doesNotThrow(() => graph.toGraphData());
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

console.log('core invariants passed');
