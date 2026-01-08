export const PHYSICS_CONFIG = {
  // Top-level priority: Target edge length
  linkDistance: 10,
  linkStrength: 1.0,
  
  // Repulsion
  chargeStrength: -50,
  chargeDistanceMax: 40,
  chargeInertiaFactor: 0.005, // Strength = base / (1 + mass * factor) - less mass influence
  
  // Gravity
  gravityBase: 0.002,
  gravityMassInfluence: 0.000005, // strength = base + mass * influence - less mass influence
  gravityY: 1000,
  
  // Simulation
  velocityDecay: 0.6, // Multiplier: 0.6 for more damping
  alphaDecay: 0.015,
  theta2: 0.81, 
  distanceMin2: 1.0,
};