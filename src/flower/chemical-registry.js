// This file defines the "primordial" chemicals that exist at the start of the simulation.
// All other chemicals are emergent products of reactions between these.
// The IDs are arbitrary 32-bit integers, chosen to be distinct.

export const IDS = {
  'WATER': 0x1A2B3C4D,
  'SUBSTRATE': 0x5E6F7A8B,
  'ENERGY': 0x9C8D7E6F, // This will be treated as a special, colorless chemical.
};

// --- Reaction Constants ---
export const REACTION_COST = 0.01;
export const REACTION_YIELD = 0.01;
