import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Chemical } from '../src/flower/chemical.js';
import { Flower } from '../src/flower/flower.js';
import { Genotype } from '../src/flower/genotype.js';
import { PhysicsXPBD } from '../src/flower/physicsXPBD.js';

const MIN_NODES = 80;
const MIN_FACES = 120;
const MAX_GROWTH_STEPS = 60;
const SETTLE_TICKS = 36;

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function segmentIntersectsTriangle(p0, p1, a, b, c) {
  const epsilon = 1e-7;
  const direction = sub(p1, p0);
  const edge1 = sub(b, a);
  const edge2 = sub(c, a);
  const h = cross(direction, edge2);
  const det = dot(edge1, h);
  if (Math.abs(det) < epsilon) return false;
  const invDet = 1 / det;
  const s = sub(p0, a);
  const u = invDet * dot(s, h);
  if (u <= epsilon || u >= 1 - epsilon) return false;
  const q = cross(s, edge1);
  const v = invDet * dot(direction, q);
  if (v <= epsilon || u + v >= 1 - epsilon) return false;
  const t = invDet * dot(edge2, q);
  return t > epsilon && t < 1 - epsilon;
}

function countIntersections(nodes, indices, marked = new Set()) {
  const triangles = [];
  const edges = new Map();
  const adjacency = new Map(nodes.map((_, index) => [index, new Set()]));
  const addEdge = (a, b) => {
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    edges.set(key, [a, b]);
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

  let count = 0;
  let nonlocalCount = 0;
  let markedCount = 0;
  let nonlocalMarkedCount = 0;
  const examples = [];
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
  for (const [aIndex, bIndex] of edges.values()) {
    const p0 = nodes[aIndex];
    const p1 = nodes[bIndex];
    if (!p0 || !p1) continue;
    for (const tri of triangles) {
      if (tri.includes(aIndex) || tri.includes(bIndex)) continue;
      if (!segmentIntersectsTriangle(p0, p1, nodes[tri[0]], nodes[tri[1]], nodes[tri[2]])) continue;
      count++;
      const distance = graphDistance([aIndex, bIndex], tri);
      const isNonlocal = distance > 2;
      if (isNonlocal) nonlocalCount++;
      if (
        marked.has(aIndex)
        || marked.has(bIndex)
        || marked.has(tri[0])
        || marked.has(tri[1])
        || marked.has(tri[2])
      ) {
        markedCount++;
        if (isNonlocal) nonlocalMarkedCount++;
      }
      if (examples.length < 12) {
        examples.push({ edge: [aIndex, bIndex], triangle: tri, graphDistance: distance });
      }
    }
  }
  return { total: count, nonlocal: nonlocalCount, marked: markedCount, nonlocalMarked: nonlocalMarkedCount, examples };
}

function appChampionFlower() {
  const examples = JSON.parse(readFileSync('src/data/exampleGenotypes.json', 'utf8')).examples || [];
  const example = examples[0];
  assert.ok(example?.genotypeHex, 'real app mesh regression requires a saved example genotype');
  const contextSource = (example.contextSource || []).map((item) => ({
    chemical: Chemical.fromSerialized(item.molecule),
    amount: item.amount,
  }));
  return new Flower(Genotype.fromHexString(example.genotypeHex), {
    contextMode: 'autoinject',
    contextFluxRate: 0.08,
    contextSource,
  });
}

function edgeLengths(graphData, xpbd, marked = new Set()) {
  const byId = new Map(xpbd.nodes.map((node) => [node.id, node]));
  return graphData.links.map((link, index) => {
    const source = byId.get(link.source);
    const target = byId.get(link.target);
    return {
      length: Math.hypot(source.x - target.x, source.y - target.y, source.z - target.z),
      marked: marked.has(source.index) || marked.has(target.index),
      index,
    };
  });
}

function summarizeLengths(lengths) {
  const ordered = [...lengths].sort((a, b) => a - b);
  const percentile = (fraction) => ordered[Math.floor((ordered.length - 1) * fraction)];
  return {
    min: ordered[0],
    p05: percentile(0.05),
    p95: percentile(0.95),
    max: ordered.at(-1),
    avg: lengths.reduce((sum, length) => sum + length, 0) / lengths.length,
  };
}

function tangentialSpeed(xpbd) {
  const rootFrameNodes = xpbd.nodes.filter((node) => node.rootFrame);
  const root = rootFrameNodes.length >= 3
    ? rootFrameNodes.reduce((acc, node) => ({
        x: acc.x + node.x / rootFrameNodes.length,
        y: acc.y + node.y / rootFrameNodes.length,
        z: acc.z + node.z / rootFrameNodes.length,
      }), { x: 0, y: 0, z: 0 })
    : xpbd.nodes.find((node) => node.id === 0);
  if (!root) return 0;
  let max = 0;
  for (const node of xpbd.nodes) {
    if (node.rootFrame) continue;
    const radial = sub(node, root);
    const velocity = { x: node.vx || 0, y: node.vy || 0, z: node.vz || 0 };
    const radius2 = Math.max(1e-9, dot(radial, radial));
    const radialVelocity = {
      x: radial.x * dot(velocity, radial) / radius2,
      y: radial.y * dot(velocity, radial) / radius2,
      z: radial.z * dot(velocity, radial) / radius2,
    };
    const tangent = sub(velocity, radialVelocity);
    max = Math.max(max, Math.hypot(tangent.x, tangent.y, tangent.z));
  }
  return max;
}

async function runScenario(options = {}) {
  const flower = appChampionFlower();
  const xpbd = new PhysicsXPBD(options);
  let graphData = null;
  let previousIds = new Set();
  let recentIds = new Set();
  let growthSteps = 0;

  for (let step = 0; step < MAX_GROWTH_STEPS; step++) {
    await flower.grow();
    growthSteps = step + 1;
    graphData = flower.graph.toGraphData();
    recentIds = new Set(graphData.nodes.map((node) => node.id).filter((id) => !previousIds.has(id)));
    xpbd.init(graphData.nodes, graphData.links, graphData.indices);
    for (let tick = 0; tick < SETTLE_TICKS; tick++) xpbd.tick(1);
    previousIds = new Set(graphData.nodes.map((node) => node.id));
    if (graphData.nodes.length >= MIN_NODES && graphData.indices.length / 3 >= MIN_FACES) break;
  }

  const solvedByIndex = graphData.nodes.map((node) => xpbd.nodes.find((candidate) => candidate.id === node.id));
  const recentIndices = new Set(graphData.nodes
    .map((node, index) => recentIds.has(node.id) ? index : -1)
    .filter((index) => index >= 0));
  const lengths = edgeLengths(graphData, xpbd, recentIndices);
  const allLengths = summarizeLengths(lengths.map((item) => item.length));
  const recentLengths = lengths.filter((item) => item.marked).map((item) => item.length);
  const recentSummary = recentLengths.length > 0 ? summarizeLengths(recentLengths) : null;
  const speed = Math.max(...xpbd.nodes.map((node) => Math.hypot(node.vx || 0, node.vy || 0, node.vz || 0)));
  const averageY = xpbd.nodes.reduce((sum, node) => sum + node.y, 0) / xpbd.nodes.length;
  const intersections = countIntersections(solvedByIndex, graphData.indices, recentIndices);

  return {
    growthSteps,
    nodes: graphData.nodes.length,
    faces: graphData.indices.length / 3,
    recentNodes: recentIndices.size,
    minEdge: allLengths.min,
    p05Edge: allLengths.p05,
    p95Edge: allLengths.p95,
    maxEdge: allLengths.max,
    avgEdge: allLengths.avg,
    recentMinEdge: recentSummary?.min ?? null,
    recentP05Edge: recentSummary?.p05 ?? null,
    recentP95Edge: recentSummary?.p95 ?? null,
    recentMaxEdge: recentSummary?.max ?? null,
    recentAvgEdge: recentSummary?.avg ?? null,
    intersections: intersections.total,
    nonlocalIntersections: intersections.nonlocal,
    recentIntersections: intersections.marked,
    recentNonlocalIntersections: intersections.nonlocalMarked,
    intersectionExamples: intersections.examples,
    maxSpeed: speed,
    tangentialSpeed: tangentialSpeed(xpbd),
    averageY,
  };
}

const withGravity = await runScenario();

console.log(JSON.stringify({ withGravity }, null, 2));

assert.ok(withGravity.nodes >= MIN_NODES, `real app XPBD regression did not reach ${MIN_NODES} nodes in ${MAX_GROWTH_STEPS} growth steps`);
assert.ok(withGravity.faces >= MIN_FACES, `real app XPBD regression did not reach ${MIN_FACES} faces in ${MAX_GROWTH_STEPS} growth steps`);
assert.ok(withGravity.p05Edge > 8.2, `real app XPBD lower edge tail too short: ${withGravity.p05Edge}`);
assert.ok(withGravity.maxEdge < 12.0, `real app XPBD max edge too long: ${withGravity.maxEdge}`);
if (withGravity.recentMinEdge !== null) {
  assert.ok(withGravity.recentMinEdge > 8.2, `real app XPBD recent-growth min edge too short: ${withGravity.recentMinEdge}`);
  assert.ok(withGravity.recentMaxEdge < 12.0, `real app XPBD recent-growth max edge too long: ${withGravity.recentMaxEdge}`);
}
assert.equal(withGravity.nonlocalIntersections, 0, 'real app XPBD should settle without nonlocal edge-triangle intersections');
assert.equal(withGravity.recentNonlocalIntersections, 0, 'real app XPBD recent growth should settle without nonlocal edge-triangle intersections');
assert.ok(withGravity.maxSpeed < 0.08, `real app XPBD should settle without visible jiggle: ${withGravity.maxSpeed}`);
assert.ok(withGravity.tangentialSpeed < 0.015, `real app XPBD should settle without root-centered spin: ${withGravity.tangentialSpeed}`);

console.log('xpbd real mesh regression passed');
