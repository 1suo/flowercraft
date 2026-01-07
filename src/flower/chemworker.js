// chemworker.js - PROPER MOLECULAR PHYSICS RESTORED
import * as d3 from "d3-force-3d";

const CONFIG = {
  chargeStrength: -1, // Matching yesterday's "perfect" config
  chargeDistanceMax: 20,
  linkDistance: 12, // Slightly increased for visibility
  linkStrength: 1.0,
  centerStrength: 0.05,
  velocityDecay: 0.6,
  alphaDecay: 0.02
};

let simulation;

self.onmessage = (event) => {
  const { type, data } = event.data;

  switch (type) {
    case "init":
      if (simulation) simulation.stop();
      simulation = d3.forceSimulation(data.nodes)
        .numDimensions(3)
        .force("link", d3.forceLink(data.links).id(d => d.id).distance(CONFIG.linkDistance).strength(CONFIG.linkStrength))
        .force("charge", d3.forceManyBody().strength(CONFIG.chargeStrength).distanceMax(CONFIG.chargeDistanceMax))
        .force("center", d3.forceCenter(0, 0, 0).strength(CONFIG.centerStrength))
        .velocityDecay(CONFIG.velocityDecay)
        .alphaDecay(CONFIG.alphaDecay)
        .on("tick", () => {
          self.postMessage({
            type: "tick",
            nodes: simulation.nodes().map(n => ({ id: n.id, x: n.x, y: n.y, z: n.z }))
          });
        });
      break;

    case "tick":
      if (simulation) {
        simulation.tick(data.times || 1);
        self.postMessage({
          type: "tick",
          nodes: simulation.nodes().map(n => ({ id: n.id, x: n.x, y: n.y, z: n.z }))
        });
      }
      break;

    case "stop":
      if (simulation) simulation.stop();
      break;
  }
};