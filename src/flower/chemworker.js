// chemworker.js - ISOLATED MOLECULAR PHYSICS (STABLE)
import * as d3 from "d3-force-3d";

const CONFIG = {
  linkDistance: 12,
  linkStrength: 1.0,
  chargeStrength: -20,
  velocityDecay: 0.5,
  alphaDecay: 0.02
};

let simulation = null;

self.onmessage = (event) => {
  const { type, data } = event.data;

  if (type === "init") {
    if (simulation) simulation.stop();

    if (!data.molecules || data.molecules.length === 0) {
      simulation = null;
      return;
    }

    const allNodes = [];
    const allLinks = [];

    data.molecules.forEach(mol => {
      if (mol.nodes && mol.nodes.length > 0) {
        allNodes.push(...mol.nodes);
        if (mol.links) allLinks.push(...mol.links);
      }
    });

    if (allNodes.length === 0) {
      simulation = null;
      return;
    }

    simulation = d3.forceSimulation(allNodes)
      .numDimensions(3)
      .force("link", d3.forceLink(allLinks).id(d => d.id).distance(CONFIG.linkDistance).strength(CONFIG.linkStrength))
      .force("charge", d3.forceManyBody().strength(CONFIG.chargeStrength))
      .force("center", d3.forceCenter(0, 0, 0).strength(0.1))
      .velocityDecay(CONFIG.velocityDecay)
      .alphaDecay(CONFIG.alphaDecay)
      .alpha(0.5);
    
    simulation.on("tick", () => {
      self.postMessage({
        type: "tick",
        nodes: simulation.nodes().map(n => ({ id: n.id, x: n.x, y: n.y, z: n.z }))
      });
    });
  }
};