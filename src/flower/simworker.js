// simulationWorker.js
import * as d3 from "d3-force-3d";

let simulation;

self.onmessage = (event) => {
  const { type, data } = event.data;

  switch (type) {
    case "init":
      const { nodes, links } = data;

      simulation = d3
        .forceSimulation(data.nodes)
        .numDimensions(3) // 3D for your plant mesh
        .force(
          "charge",
          d3
            .forceManyBody()
            // .strength(d => -50 * d.size)
            .strength(-10)
            .distanceMax(20) // Limit repulsion range for local relaxation
        )
        .force(
          "gravity",
          d3
            .forceY()
            .strength((d) => (d.mass || 1.0) * 0.001)
            .y(1000)
        )
        .force(
          "link",
          d3
            .forceLink(data.links)
            .id((d) => d.id)
            .distance(10) // Short distance for tissue cohesion
            .strength(1.0) // Maximum priority for edge length
        )
        // .force(
        //   "center",
        //   d3.forceCenter(0, 0, 0).strength(-0.0003) // Gentle push from origin
        // )
        .alpha(1) // Start with full energy
        .alphaDecay(0.015) // Gradual cooling for smooth relaxation
        .alphaMin(0.001) // Default threshold for "end"
        .on("tick", () => {
          // Apply stiffness-based damping (Inertia/Anchorness)
          const nodes = simulation.nodes();
          for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i];
            if (n.stiffness > 0) {
              const damping = 1.0 - n.stiffness;
              n.vx *= damping;
              n.vy *= damping;
              n.vz *= damping;
            }
          }

          self.postMessage({
            type: "tick",
            nodes: nodes
              .map((n) => ({ id: n.id, x: n.x, y: n.y, z: n.z })),
          });
        })
        .on("end", () => {
          self.postMessage({ type: "end" });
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
          fx: n.fx,
          fy: n.fy,
          fz: n.fz,
        })),
      });
      break;
  }
};
