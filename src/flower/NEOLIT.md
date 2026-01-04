# Simulation Engine Component

## Scope
This directory contains the core domain logic for the Flowercraft simulation. It implements a biological simulation engine based on emergent chemistry, genetics, and graph topology. It is framework-agnostic (pure JS).

## Core Entities

### 1. Flower (`flower.js`)
**Role:** Orchestrator / Aggregate Root.
- **Responsibilities:**
  - Manages the simulation loop (`grow()`).
  - Holds the `Hypergraph` (structure) and `Cell` collection.
  - Manages external environmental chemicals.
  - Handles cell division via `modifyGraph`.
- **Key Mechanics:**
  - **Staggered Updates:** Updates 1/3 of cells per frame to maintain performance.
  - **Phases:** 1. Absorption (all cells), 2. Signaling & Update (partial batch).

### 2. Chemical (`chemical.js`)
**Role:** Emergent Matter.
- **Model:** Graph-based molecules (Nodes=Atoms, Edges=Bonds).
- **Properties:**
  - Valence, Electronegativity, Radius derived from 8-bit `type` via schemes (A, B, C).
  - Properties derived procedurally (stability, pH, reactivity).
  - **Topological Invariants:** Calculates Wiener Index, Compactness, and Complexity.
- **Reactions:**
  - `reactWith(other)`: Graph rewriting based on energetic transitions.
  - Supports breaking, forming, and crossing (merging) bonds.
  - Uses `RNG` for deterministic procedural generation from seeds.
  - **Topology & Notation:** 
    - **Emergent Detection:** Uses Biconnected Components (BCC) to detect structural units (Blocks) without hardcoded templates.
    - **Spectral Fingerprinting:** Calculates the characteristic polynomial of the Laplacian matrix for each block to generate a unique, emergent topological signature (Spectral Signature).
    - **Canonical Notation:** Employs a deterministic DFS traversal based on Morgan ranks to generate a SMILES-like string representation. Supports stereochemistry flags (`@`/`@@`).
    - **Unification:** Provides `static fromNotation(str)` for lossless reconstruction of the molecular graph from its notation, unifying the two representations.
    - **Level of Detail (LoD):** Notation supports multiple levels (0: Empirical, 1: Motif-based, 2: Full Topology).
    - **Topological Invariants:** Calculates Wiener Index, Cyclomatic Number, Compactness, Complexity, and Chirality (parity).
### 3. Genotype & Gene (`genotype.js`)
**Role:** Genetic Code.
- **Genotype:** Collection of `Gene` objects.
  - Supports `mutate()` (bit/opcode flips) and `crossover()` (splicing).
  - Serializes to/from Hex strings for storage (blockchain).
- **Gene:** Sequence of nucleotides/opcodes.
  - Interpreted by `GeneVM` (not fully analyzed in this doc, check `genevm.js`).

### 4. Cell (`cell.js`)
**Role:** Functional Unit.
- Lives on a `Hypergraph` vertex.
- Contains a local chemical pool.
- Executes genetic instructions to metabolize and divide.
- Signals neighbors via Hypergraph edges.

### 5. Hypergraph (`hypergraph.js`)
**Role:** Spatial Structure.
- Manages the topology of the plant.
- Nodes represent physical locations (occupied by Cells).
- Edges represent physical connections (neighboring cells).

## Physics Subsystem

### CPU Simulation (`simworker.js`)
**Role:** Structural Simulation (Reference Implementation).
- **Engine:** `d3-force-3d` (Force-Directed Graph).
- **Architecture:** Runs in a Web Worker to keep the UI thread free.
- **Forces:**
  - **Charge (Many-Body):** Repulsion with max distance (Barnes-Hut approximation).
  - **Link:** Spring forces maintaining edge lengths.
  - **Gravity:** Optional vertical force (currently 0).

### GPU Simulation (`physicsGPU_octree.js`)
**Role:** High-Performance Structural Simulation.
- **Engine:** Custom WebGPU Compute Shaders.
- **Architecture:**
  - Massively parallel compute shaders.
  - CPU-side Octree generation (`d3-octree`) uploaded to GPU buffers.
- **Logic:**
  - Replicates `d3-force-3d` logic and parameters for parity.
  - **Kernels:** `applyChargeOctree` (Repulsion), `applyLinks` (Springs), `integrate` (Velocity/Position update).
- **Key Implementation Details:**
  - `rebuildOctree` recreates the `octreeBuffer` every tick to match the new particle positions.
  - `createBindGroup` must be called immediately after `rebuildOctree` to bind the new buffer to the compute pipeline.
  - **WGSL Struct Alignment:** The `OctreeNode` struct must be 96 bytes (24 words) with explicit padding to match WGSL alignment rules. WGSL aligns structs to 16-byte boundaries, requiring padding after 3-component vectors (x0,y0,z0 and x1,y1,z1) and at the end of the struct. JavaScript serialization must match this layout exactly to prevent "Invalid CommandBuffer" errors.
  - **Mixed-Type Buffers:** The `params` uniform buffer and `octreeNodes` storage buffer contain mixed types (`u32`, `i32`, `f32`). Javascript `ArrayBuffer` with multiple typed views (`Uint32Array`, `Int32Array`, `Float32Array`) MUST be used to write data, ensuring correct bit patterns are sent to the GPU. Using `Float32Array` for everything will corrupt integer data.
  - **Dummy Leaf Node:** If the Octree is empty (e.g. invalid positions), a single valid "Dummy Leaf" (isLeaf=1, value=0) is uploaded. This prevents the shader from entering an infinite recursion loop (Node 0 -> Node 0), which would cause a GPU Timeout (TDR) and "Invalid CommandBuffer" error.
  - **Uniform Buffers:** The `params` buffer is padded to 48 bytes (12 elements) to satisfy WebGPU alignment requirements.
  - **Barnes-Hut:** Octree nodes sum the values of all contained particles (including linked-list leaves for co-located points) to calculate center-of-mass repulsion correctly.

## Data Flow
1. **Initialization:** `Flower` created with `Genotype`. Root `Cell` initialized.
2. **Tick:** `Flower.grow()` is called (typically by UI loop).
3. **Logic:**
   - Cells absorb external chemicals.
   - Cells run internal update (GeneVM/Metabolism).
   - Cells request structural changes (`applyProceduralRule` -> `modifyGraph`).
   - `Flower` updates `Hypergraph` and spawns new `Cells`.
4. **Rendering:** `getGraphData()` exports topology for the renderer.

## Architecture Notes
- **Emergence:** Properties are not hardcoded but emerge from low-level atomic interactions and graph topology.
- **Deterministic:** `RNG` class ensures reproducible chemistry from seeds.
- **Performance:** Batching used in `grow()` loop.
