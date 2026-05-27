import assert from 'node:assert/strict';

import { Hypergraph } from '../src/flower/hypergraph.js';
import { Chemical } from '../src/flower/chemical.js';
import { Cell } from '../src/flower/cell.js';
import { Flower } from '../src/flower/flower.js';
import { Gene, Genotype } from '../src/flower/genotype.js';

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

{
  const graph = new Hypergraph();
  assert.ok(graph.MAX_VERTICES >= 30000, 'hypergraph vertex ceiling should support high-cell GPU runs');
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
