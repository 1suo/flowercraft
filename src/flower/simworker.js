// simulationWorker.js
import * as d3 from "d3-force-3d";

let simulation;

self.onmessage = (event) => {
  const { type, data } = event.data;

  switch (type) {
    case "init":
      const { nodes, links } = data;

      simulation = d3
        .forceSimulation(nodes)
        .numDimensions(3)
        .force("charge", d3.forceManyBody().strength(-100))
        .force(
          "link",
          d3
            .forceLink(links)
            .id((d) => d.id)
            .distance(100)
        )
        .force("center", d3.forceCenter(0, 0, 0))
        .alphaDecay(0.01) // Slower decay (default 0.0228)
        .alphaMin(0.0001) // Stricter threshold (default 0.001)
        .on("tick", () => {
          self.postMessage({
            type: "tick",
            nodes: simulation.nodes().map((n) => ({
              id: n.id,
              x: n.x,
              y: n.y,
              z: n.z,
            })),
          });
        })
        .on("end", () => {
          self.postMessage({ type: "end" });
          console.log("Simulation ended naturally", simulation.alpha);
        });
      break;

    case "update":
      simulation.nodes(data.nodes);
      simulation.force("link").links(data.links);
      simulation.alpha(1).restart();
      break;

    case "stop":
      simulation.stop();
      break;

    case "restart":
      simulation.restart();
      break;

    case "tick":
      simulation.tick(data.times || 1); // Manual tick with optional count
      self.postMessage({
        type: "tick",
        nodes: simulation.nodes().map((n) => ({
          id: n.id,
          x: n.x,
          y: n.y,
          z: n.z,
        })),
      });
      break;
  }
};
