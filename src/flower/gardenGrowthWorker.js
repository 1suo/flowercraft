import { encodeBakedMesh } from './bakedMesh.js';
import { PHYSICS_CONFIG } from './physicsConfig.js';
import { PhysicsXPBD } from './physicsXPBD.js';
import { createGardenSeedSnapshot, exportFlowerSnapshot, hydrateFlowerSnapshot } from './specimenSnapshot.js';
import { prepareTopologyHandoff } from './topologyHandoff.js';

function topologySignature(graph) {
  const nodeIds = (graph.nodes || []).map((node) => Number(node.id));
  const links = (graph.links || [])
    .map((link) => {
      const source = Number(link.source);
      const target = Number(link.target);
      return source < target ? `${source}-${target}` : `${target}-${source}`;
    })
    .sort();
  return [nodeIds.join(','), links.join(','), (graph.indices || []).join(',')].join('|');
}

function renderChannels(flower, nodes) {
  const colors = [];
  const alphas = [];
  const edgeColors = [];
  const edgeAlphas = [];
  for (const node of nodes) {
    const color = flower.cellsById.get(node.id)?.getColor?.() || {};
    colors.push(...(color.metabolic || [0.5, 0.5, 0.5]));
    edgeColors.push(...(color.structural || color.metabolic || [0.5, 0.5, 0.5]));
    alphas.push(Number.isFinite(color.alpha) ? color.alpha : 0.5);
    edgeAlphas.push(Number.isFinite(color.edgeAlpha) ? color.edgeAlpha : (Number.isFinite(color.alpha) ? color.alpha : 0.5));
  }
  return { colors, alphas, edgeColors, edgeAlphas };
}

function settleSpecimenFromFlower(flower, biology, maxTicks = 72) {
  const graphData = flower.getGraphData();
  if (!graphData?.nodes?.length || !graphData?.indices?.length || graphData.indices.length < 3) {
    return { version: 1, biology };
  }
  const prepared = prepareTopologyHandoff(graphData, null).graph;
  if (!prepared.nodes.length || prepared.indices.length < 3) {
    return { version: 1, biology };
  }
  const physics = new PhysicsXPBD();
  physics.init(prepared.nodes, prepared.links, prepared.indices);
  const settleAlpha = Math.max(0.02, PHYSICS_CONFIG.xpbd.settledAlpha);
  for (let tick = 0; tick < maxTicks && physics.alpha > settleAlpha; tick++) {
    physics.tick(1);
  }
  const nodes = physics.nodes.map((node) => ({ ...node }));
  const channels = renderChannels(flower, nodes);
  const bakedMesh = encodeBakedMesh({
    positions: nodes.flatMap((node) => [node.x, node.y, node.z]),
    indices: prepared.indices,
    ...channels,
  });
  return {
    version: 1,
    biology,
    relaxation: {
      topology: topologySignature({ ...prepared, nodes }),
      nodes: nodes.map((node) => ({
        id: node.id,
        x: node.x, y: node.y, z: node.z,
        vx: node.vx || 0, vy: node.vy || 0, vz: node.vz || 0,
      })),
    },
    bakedMesh,
    savedAt: Date.now(),
  };
}

export async function growGardenSpecimen(biology, steps = 1, initialize = false) {
  const source = initialize ? createGardenSeedSnapshot(biology) : biology;
  const flower = hydrateFlowerSnapshot(source);
  const startPollen = flower.nextParticleId;
  const startSeeds = flower.nextSeedId;
  const count = Math.max(0, Math.floor(Number(steps) || 0));
  for (let index = 0; index < count; index++) await flower.grow();
  const grown = exportFlowerSnapshot(flower);
  let specimen;
  try {
    specimen = settleSpecimenFromFlower(flower, grown);
  } catch {
    // Age-zero and other pre-surface states have valid biology but no triangles
    // to bake yet. They remain coordinate-free until a later step forms a skin.
    specimen = { version: 1, biology: grown };
  }
  return {
    specimen,
    steps: count,
    pollen: Math.max(0, flower.nextParticleId - startPollen),
    seeds: Math.max(0, flower.nextSeedId - startSeeds),
  };
}

if (typeof self !== 'undefined') {
  self.onmessage = async (event) => {
    const { requestId, nodeId, contextId, biology, steps, initialize } = event.data || {};
    try {
      self.postMessage({ requestId, nodeId, contextId, ...await growGardenSpecimen(biology, steps, initialize) });
    } catch (error) {
      self.postMessage({ requestId, nodeId, contextId, error: error instanceof Error ? error.message : 'Garden growth failed.' });
    }
  };
}
