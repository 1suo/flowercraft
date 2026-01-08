export const PHYSICS_CONFIG = {
  // Top-level priority: Target edge length (MUST)
  linkDistance: 10,
  linkStrength: 1.0,
  
  // Many-body repulsion (NEED)
  chargeStrength: -30,
  chargeDistanceMax: 100,
  
  // Gravity (secondary)
  gravity: 0.002,
  
  // Simulation (secondary)
  velocityDecay: 0.4,
  alphaDecay: 0.015,
  theta2: 0.81, 
  distanceMin2: 1.0,
};