# Flower Component (CODE Level)

## Overview
This directory contains the core biological simulation logic for Flowercraft. It handles the procedural growth of flowers, their genetic encoding, and the emergent chemical/physical interactions.

## Core Files
- `flower.js`: Main entry point for flower lifecycle, managing the collection of cells and the hypergraph.
- `cell.js`: Individual cell logic, including chemical context, metabolism, and division.
- `genotype.js`: Genetic encoding using a 2-letter opcode system (GeneVM).
- `genevm.js`: Virtual machine for executing genetic instructions.
- `chemical.js`: Emergent chemistry system based on molecular graph topology.
- `hypergraph.js`: Structural backbone of the flower, enabling procedural geometry.
- `physicsConfig.js` / `physicsGPU_octree.js` / `simworker.js`: Shared physics configuration and GPU/worker force-layout backends.

## Key Data Structures

### Cell
- `descriptor`: 64-bit BigInt encoding 8 biological traits:
  - Byte 0: Stiffness
  - Byte 1: Fluidity
  - Byte 2: Reactivity
  - Byte 3: Energy
  - Byte 4: Signal
  - Byte 5: Permeability
  - Byte 6: Visual / Stability
  - Byte 7: Mass
- `chemicalContext`: Map of chemical IDs to {chemical, amount}.
- `history`: Array of serializable snapshots (descriptor, metrics, chemicals) recorded every 10 ticks.

### Genotype
- `genes`: Array of objects containing a `sequence` (hex-like string of 2-letter opcodes).

## Workflows

### Growth Loop
1. `Flower.grow()` is called (usually in a worker).
2. `Cell.tick()` executes for each cell:
   - Reads descriptor traits.
   - Executes GeneVM instructions for the `activeGeneIndex`.
   - Performs internal chemistry reactions.
   - Updates descriptor based on internal chemical state.
3. `Flower` resolves global interactions (absorption from environment, signaling between neighbors).

### Graph and Physics Invariants
- `Hypergraph.toGraphData()` emits renderer nodes, triangle indices, and physics-safe links. Links are unique unordered vertex pairs and never self-links.
- `GeneVM` computes both match and action encodings for procedural graph changes. `Hypergraph.applyProceduralRule()` applies the action only when the encoded match fits the target vertex.
- The renderer preserves existing node positions/velocities by id between worker updates; new nodes are placed near connected preserved neighbors to create local "pop-in" growth instead of a full mesh reset.
- GPU physics filters invalid links, dispatches link work by node count, avoids same-pass velocity feedback in link solving, and returns the single per-frame readback used by the renderer.

### Chemical Serialization
- `Chemical.serialize()` and `Chemical.fromSerialized()` are the hot state transport format for UI/worker communication and saved contexts.
- Rational notation remains available as a display/storage signature, but should not be used to reconstruct active simulation molecules because it can collapse topology.

### Breeding
- `Genotype.mutate(rate, seed)`: Randomly modifies opcodes.
- `Genotype.crossover(parentB)`: Combines genes from two genotypes.

## UI Integration

- **Genotype Explorer**: Visualizes opcodes and allows step-by-step VM tracing with register tracking.

- **Cell Explorer**: Interactive inspector for 3D cells, showing history snapshots and real-time descriptor/chemistry state.


# Chemical Archetypes

The 8 emergent classes derived from the three orthogonal master axes:
1. **Reactivity**: Chemical Potential (Hunger + Tension)
2. **Stiffness**: Structure/Phase (Cycles + Connectivity + Mass)
3. **Polarity**: Field Strength (EN Variance + Dipoles)

| Archetype | Description | Reactivity | Stiffness | Polarity | Analog |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **VAYU** | Inert Gas | Low | Low | Low | Helium, Methane |
| **AMBU** | Solvent | Low | Low | High | Water |
| **KATIN** | Inert Solid | Low | High | Low | Plastic, Carbon Fiber |
| **KACHA** | Crystal | Low | High | High | Glass, Ceramic |
| **DAHAN** | Volatile Fuel | High | Low | Low | Petrol, Ether |
| **RASA** | Reagent | High | Low | High | Acid, Base, Enzyme |
| **VAJRA** | Explosive | High | High | Low | Gunpowder, Unstable Lattice |
| **LAVANA** | Reactive Salt | High | High | High | Ionic Salt, Catalyst |

## Logic Thresholds
*   **Reactive**: Reactivity > 0.35
*   **Stiff**: Stiffness > 0.4
*   **Polar**: Polarity > 0.3
