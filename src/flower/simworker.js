// simulationWorker.js
import * as d3 from "d3-force-3d";
import { PHYSICS_CONFIG } from "./physicsConfig.js";
import { relaxGeometryConstraints } from "./geometryConstraints.js";

function tickGeometryConstraints(tickCount) {
  const interval = Math.max(1, PHYSICS_CONFIG.geometryConstraintTickSeparationInterval || 1);
  const runSeparation = tickCount % interval === 0;
  return {
    passes: PHYSICS_CONFIG.geometryConstraintTickPasses,
    edgeIterations: PHYSICS_CONFIG.geometryConstraintTickEdgeIterations,
    separationIterations: runSeparation ? PHYSICS_CONFIG.geometryConstraintTickSeparationIterations : 0,
    finalSeparationIterations: runSeparation ? PHYSICS_CONFIG.geometryConstraintTickFinalSeparationIterations : 0,
    measureStats: false,
    maxSeparationPairsPerNode: PHYSICS_CONFIG.geometryConstraintTickMaxSeparationPairs,
  };
}

let simulation;
let tickCount = 0;

function sanitizeLinks(links) {
  const seen = new Set();
  return (links || []).filter((link) => {
    if (link.source === link.target) return false;
    const source = typeof link.source === "object" ? link.source.id : link.source;
    const target = typeof link.target === "object" ? link.target.id : link.target;
    const a = source < target ? source : target;
    const b = source < target ? target : source;
    const key = `${a}-${b}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

self.onmessage = (event) => {
  const { type, data } = event.data;

  switch (type) {
    case "init":
      const links = sanitizeLinks(data.links);
      tickCount = 0;

      simulation = d3
        .forceSimulation(data.nodes)
        .numDimensions(3) // 3D for your plant mesh
        .force(
          "link",
          d3
            .forceLink(links)
            .id((d) => d.id)
            .distance(PHYSICS_CONFIG.linkDistance)
            .strength(PHYSICS_CONFIG.linkStrength)
        )
        .force(
          "charge",
          d3
            .forceManyBody()
            .strength((d) => PHYSICS_CONFIG.chargeStrength / (1.0 + (d.mass ?? 1.0) * PHYSICS_CONFIG.chargeInertiaFactor))
            .distanceMax(PHYSICS_CONFIG.chargeDistanceMax)
        )
        .force(
          "gravity",
          d3
            .forceY()
            .strength((d) => PHYSICS_CONFIG.gravityBase + (d.mass ?? 1.0) * PHYSICS_CONFIG.gravityMassInfluence)
            .y(PHYSICS_CONFIG.gravityY)
        )
        // .force(
        //   "center",
        //   d3.forceCenter(0, 0, 0).strength(-0.0003) // Gentle push from origin
        // )
        .alpha(PHYSICS_CONFIG.initialAlpha)
        .alphaDecay(PHYSICS_CONFIG.alphaDecay)
        .velocityDecay(0) // Disable internal decay: we apply it manually for stiffness support
        .alphaMin(0.001) // Default threshold for "end"
        .on("tick", () => {
          tickCount += 1;
          // Apply stiffness-based damping (Inertia/Anchorness)
          const nodes = simulation.nodes();
          const globalDecay = PHYSICS_CONFIG.velocityDecay;
          for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i];
            const damping = globalDecay * (1.0 - (n.stiffness ?? 0));
            n.vx *= damping;
            n.vy *= damping;
            n.vz *= damping;
          }
          relaxGeometryConstraints(nodes, simulation.force("link").links(), tickGeometryConstraints(tickCount));

          self.postMessage({
            type: "tick",
            tickCount,
            alpha: simulation.alpha(),
            nodes: nodes
              .map((n) => ({ id: n.id, x: n.x, y: n.y, z: n.z, vx: n.vx, vy: n.vy, vz: n.vz })),
          });
        })
        .on("end", () => {
          self.postMessage({ type: "end" });
        });
      break;

    case "update":
      if (!simulation) return;
      simulation.nodes(data.nodes);
      simulation.force("link").links(sanitizeLinks(data.links));
      simulation.alpha(Math.max(simulation.alpha(), PHYSICS_CONFIG.growthAlpha)).restart();
      break;

    case "stop":
      if (!simulation) return;
      simulation.stop();
      break;

    case "restart":
      if (!simulation) return;
      simulation.alpha(Math.max(simulation.alpha(), PHYSICS_CONFIG.resetAlpha)).restart();
      break;

    case "tick":
      if (!simulation) return;
      simulation.tick(data.times || 1); // Manual tick with optional count
      tickCount += data.times || 1;
      relaxGeometryConstraints(simulation.nodes(), simulation.force("link").links(), tickGeometryConstraints(tickCount));
      self.postMessage({
        type: "tick",
        tickCount,
        alpha: simulation.alpha(),
        nodes: simulation.nodes().map((n) => ({
          id: n.id,
          x: n.x,
          y: n.y,
          z: n.z,
          vx: n.vx,
          vy: n.vy,
          vz: n.vz,
          fx: n.fx,
          fy: n.fy,
          fz: n.fz,
        })),
      });
      break;
  }
};
