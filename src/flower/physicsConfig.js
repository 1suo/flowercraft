export const PHYSICS_CONFIG = {
  // Top-level priority: Target edge length
  linkDistance: 10,
  linkStrength: 1.35,
  minRelaxedEdgeLength: 10,
  maxRelaxedEdgeLength: 10,
  edgeConstraintIterations: 16,
  edgeConstraintTolerance: 1e-6,
  edgeConstraintVelocityDamping: 0.65,
  runtimeEdgeConstraintIterations: 1,
  runtimeEdgeConstraintCorrection: 1,
  runtimeVertexSeparationEnabled: true,
  runtimeVertexSeparationInterval: 2,
  runtimeVertexSeparationMaxNodes: 2500,
  runtimeVertexSeparationIterations: 1,
  topologyHandoffEdgeConstraintIterations: 4,
  vertexSeparationDistance: 6.5,
  vertexSeparationIterations: 2,
  vertexSeparationTolerance: 1e-6,
  geometryConstraintPasses: 5,
  geometryConstraintFinalSeparationIterations: 1,
  
  // Repulsion
  chargeStrength: -6.5,
  chargeDistanceMax: 24,
  chargeInertiaFactor: 0.02, // Strength = base / (1 + mass * factor)
  
  // Gravity
  gravityBase: 0.0008,
  gravityMassInfluence: 0.00002, // strength = base + mass * influence
  gravityY: 160,
  
  // Simulation
  velocityDecay: 0.72, // Multiplier applied after forces; keeps spring motion without runaway jitter
  alphaDecay: 0.03,
  initialAlpha: 0.9,
  growthAlpha: 0.45,
  resetAlpha: 0.8,
  maxVelocity: 12.0,
  topologyVelocityRetention: 0.6,
  newNodeVelocityRetention: 0.25,
  theta2: 0.81, 
  distanceMin2: 1.0,
};
