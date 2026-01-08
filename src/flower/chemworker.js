// chemworker.js - ISOLATED MOLECULAR PHYSICS (STABLE)
import * as d3 from "d3-force-3d";

const CONFIG = {
  linkDistance: 12,
  linkStrength: 1.0,
  chargeStrength: -20,
  velocityDecay: 0.6,
  alphaDecay: 0.028,
  alphaMin: 0.001
};

let simulation = null;

self.onmessage = (event) => {
  const { type, data } = event.data;

  if (type === "init") {
    if (simulation) simulation.stop();

    const { nodes, links } = data;
    
    if (!nodes || nodes.length === 0) {
      simulation = null;
      return;
    }

    simulation = d3.forceSimulation(nodes)
      .numDimensions(3)
      .force("link", d3.forceLink(links).id(d => d.id).distance(CONFIG.linkDistance).strength(CONFIG.linkStrength))
      .force("charge", d3.forceManyBody().strength(CONFIG.chargeStrength))
      .velocityDecay(CONFIG.velocityDecay)
      .alphaDecay(CONFIG.alphaDecay)
      .alphaMin(CONFIG.alphaMin)
      .alpha(1.0);
    
    simulation.on("tick", () => {
      self.postMessage({
        type: "tick",
        nodes: simulation.nodes().map(n => ({ id: n.id, x: n.x, y: n.y, z: n.z }))
      });
    });
    
    simulation.on("end", () => {
      self.postMessage({ type: "end" });
    });
  } else if (type === "stop") {
    if (simulation) {
      simulation.stop();
      simulation = null;
    }
  }
};