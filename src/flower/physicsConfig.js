export const PHYSICS_CONFIG = {
  // Top-level priority: Target edge length
  linkDistance: 10,
  linkStrength: 3.0,
  
  // Repulsion
  chargeStrength: -10,
  chargeDistanceMax: 20,
  chargeInertiaFactor: 0.02, // Strength = base / (1 + mass * factor)
  
  // Gravity
  gravityBase: 0.0008,
  gravityMassInfluence: 0.00002, // strength = base + mass * influence
  gravityY: 1000,
  
  // Simulation
  velocityDecay: 0.8, // Multiplier: 0.8 (less damping than default 0.6)
  alphaDecay: 0.015,
  theta2: 0.81, 
  distanceMin2: 1.0,
};
