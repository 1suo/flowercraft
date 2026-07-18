import { encodeBakedMesh } from './bakedMesh.js';
import { hydrateFlowerSnapshot } from './specimenSnapshot.js';
import { PhysicsXPBD } from './physicsXPBD.js';
import { PHYSICS_CONFIG } from './physicsConfig.js';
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

export function relaxSpecimenRecord(biology, maxTicks = 72) {
  const flower = hydrateFlowerSnapshot(biology);
  const prepared = prepareTopologyHandoff(flower.getGraphData(), null).graph;
  const physics = new PhysicsXPBD();
  physics.init(prepared.nodes, prepared.links, prepared.indices);
  for (let tick = 0; tick < maxTicks && physics.alpha > Math.max(0.02, PHYSICS_CONFIG.xpbd.settledAlpha); tick++) {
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

if (typeof self !== 'undefined') {
  self.onmessage = (event) => {
    const { requestId, nodeId, contextId, biology } = event.data || {};
    try {
      self.postMessage({ requestId, nodeId, contextId, specimen: relaxSpecimenRecord(biology) });
    } catch (error) {
      self.postMessage({ requestId, nodeId, contextId, error: error instanceof Error ? error.message : 'Specimen relaxation failed.' });
    }
  };
}
