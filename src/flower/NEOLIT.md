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
- **Gene:** Sequence string `"AATCGGTA..."` (2-char opcodes).
  - Generated via templates (accumulate, branch, loop, toggle, evaluate).
  - **Encoding Issue:** STRING format incompatible with ChemVM (expects ARRAY).

### 4. Virtual Machine: GeneVM (`genevm.js`)
**Role:** The Unified Interpreter.
- **Registers:** R (float 0-1), X (int), F (bool), P (counter), L (loop depth).
- **Input:** Gene.sequence STRING.
- **Capabilities:**
  - **Sensing (TODO):** Planned opcode to read Bio-State Descriptor bytes into registers.
  - **Metabolism (TODO):** Planned opcodes for chemistry manipulation (Bond/Break/Synth).
  - **Morphogenesis:** Triggers hypergraph structural changes (`GG`).
  - **Control Flow:** Jumps, conditional execution based on flag `F`.

### 5. Cell (`cell.js`)
**Role:** Integration Layer / Vertex in Hypergraph.

**State (Source of Truth):**
- `id` - Vertex ID in hypergraph.
- `genotype` - Immutable blueprint (BitStream source).
- `activeGeneIndex` - Developmental pointer.
- `chemicalContext` - Analog RAM (Map of `{chemical, amount}`).
- `age` - Tick counter (used for apoptotic/temporal logic).

**Bio-State Descriptor (64-bit Register):**
*Synchronized every tick. Decouples complex chemistry from Physics/Renderer.*
- `Byte 0: Stiffness` -> Physics spring constants.
- `Byte 1: Fluidity` -> Physics damping/viscosity.
- `Byte 2: Reactivity` -> Gating: if 0, skip `react()` to save CPU.
- `Byte 3: Energy` -> Threshold for `requestStructuralChange`.
- `Byte 4: Signal` -> Scaling factor for diffusion radius.
- `Byte 5: Permeability` -> Gating for environmental absorption.
- `Byte 6: Visual` -> Encoded color for 3D rendering.
- `Byte 7: Mass` -> Total chemical weight for physics inertia.

**Core Methods:**
- `tick()` - Orchestrates the Metabolic Loop (full frame execution).
- `absorb(env)` - Environment -> Context (gated by `Permeability`).
- `signal(neighbors)` - Handshake: `this.Signal` * `neighbor.Permeability`.
- `executeGeneVM()` - Executes current Gene logic.
- `react()` - Internal emergent reactions (gated by `Reactivity`). Deterministic hash-based.
- `requestStructuralChange(code)` - Triggers hypergraph rewriting via Flower.
- `divide(newId)` - Partition state 50/50; expensive topological operation.

**Current Flow (Legacy):**
- Chemistry accumulates via absorption/signaling (emergent, no genotype control)
- Aggregates computed from descriptors
- Division triggered when thresholds crossed
- modifyGraph called with action derived from aggregates (not from genes)

### 5. Hypergraph (`hypergraph.js`)
**Role:** Pure Structural Algebra.
- **Data:** Set<edge[]>, Map<vertexId, {neighbors, edgeTypes}>.
- **Encoding:** 10-character parametric rules.
  - Match: "NNOO" (N_low, N_high, O_low, O_high for neighbors/open-edges).
  - Action: "ABCDEF" (6-bit flags: add vertices, connect, remove, subdivide, stitch).
- `applyProceduralRule({id, match, action})` → `{added: [], removed: []}`.
- **Independence:** No knowledge of cells/chemistry/genes.

## System Roles & Integration (Unified Architecture)

The simulation employs a single-VM model (GeneVM) for all cellular logic, integrated with a purely deterministic chemical substrate.

### 1. Genotype: The Unified Controller (GeneVM)
- **Role:** Central logic engine for metabolism and development.
- **Mechanism:** Executes 2-char opcodes from the Genotype string.
- **Sensing (TODO):** Planned opcode to read the 8-byte **Bio-State Descriptor** into registers.
- **Acting:** Requests hypergraph structural changes (`GG`) and performs chemistry manipulation (planned opcodes).

### 2. Chemistry: The Deterministic Substrate
- **Role:** Metabolic and physical state memory.
- **Mechanism:** `chemicalContext` + 64-bit **Bio-State Descriptor**.
- **Determinism:** Reactions are derived purely from topological states. Transition probabilities are calculated by hashing molecular notations (no RNG/seeds).
- **Descriptor:** 8-byte high-speed "Register" for Physics/Renderer and GeneVM sensing.

### 3. Cell: The Gated Integration Layer
- **Role:** Orchestrator of the Metabolic Loop.
- **Handshake Signaling:** Transfer amount = `sender.Signal` (Byte 4) * `receiver.Permeability` (Byte 5).
- **Absorption:** Gated by `Permeability` (Byte 5).
- **Loop:** Absorb -> Signal -> Execute GeneVM -> Deterministic React -> Update Descriptor.

## Data Flow (The Metabolic Loop)
1. **Trigger:** UI (e.g., `FlowerRenderer.vue`) sends a `grow` message to `bioWorker.js`.
2. **Absorption:** External chemicals enter, filtered by `Permeability`.
3. **Signaling:** Handshake-based transfer to neighbors (broadcast strength vs. receptivity).
4. **Execution (GeneVM):** Genotype logic processes the 8-byte descriptor and modifies chemistry or topology.
5. **Deterministic Reaction:** Background reactions occur using deterministic topological hashes.
6. **Descriptor Sync:** 64-bit Descriptor is recomputed to sync physical and metabolic state.
7. **Update:** `bioWorker.js` sends an `update` message back to the UI with fresh graph and cell data.

## Simulation Workers

### 1. Metabolic Worker (`bioWorker.js`)
**Role:** Domain Logic Simulation.
- **Architecture:** Runs `Flower`, `Cell`, `Chemical`, and `GeneVM` in a background thread.
- **Messages:**
  - `init`: Resets the simulation with a new Genotype.
  - `grow`: Executes one or more ticks of the Metabolic Loop.
  - `inject`: Adds chemicals to the environment or root cell.
- **Output:** Serialized state for rendering (GraphData, CellData, Stats).

### 2. Physics Subsystem

#### CPU Simulation (`simworker.js`)
**Role:** Structural Simulation (Reference Implementation).
- **Engine:** `d3-force-3d` (Force-Directed Graph).
- **Architecture:** Runs in a Web Worker to keep the UI thread free.
- **Forces:**
  - **Charge (Many-Body):** Repulsion with max distance (Barnes-Hut approximation).
  - **Link:** Spring forces maintaining edge lengths.
  - **Gravity:** Scaled by `mass * 0.001` (downward pull on Y-axis).
  - **Inertia/Anchorness:** Custom tick logic applies damping based on `stiffness` (high stiffness = lower mobility).

### GPU Simulation (`physicsGPU_octree.js`)
**Role:** High-Performance Structural Simulation.
- **Engine:** Custom WebGPU Compute Shaders.
- **Architecture:**
  - Massively parallel compute shaders.
  - CPU-side Octree generation (`d3-octree`) uploaded to GPU buffers.
- **Logic:**
  - Replicates `d3-force-3d` logic and parameters for parity.
  - **Kernels:** `applyChargeOctree` (Repulsion), `applyLinks` (Springs), `integrate` (Velocity/Position update).
  - **Mass Integration:** Gravity force in the `integrate` kernel is scaled by per-node `mass`.
  - **Stiffness Integration:** Local damping in `integrate` kernel uses `stiffness` to simulate "anchorness" or inertia.
- **Key Implementation Details:**
  - `rebuildOctree` recreates the `octreeBuffer` every tick to match the new particle positions.
  - `createBindGroup` must be called immediately after `rebuildOctree` to bind the new buffer to the compute pipeline.
  - **WGSL Struct Alignment:** The `OctreeNode` struct must be 96 bytes (24 words) with explicit padding to match WGSL alignment rules. WGSL aligns structs to 16-byte boundaries, requiring padding after 3-component vectors (x0,y0,z0 and x1,y1,z1) and at the end of the struct. JavaScript serialization must match this layout exactly to prevent "Invalid CommandBuffer" errors.
  - **Mixed-Type Buffers:** The `params` uniform buffer and `octreeNodes` storage buffer contain mixed types (`u32`, `i32`, `f32`). Javascript `ArrayBuffer` with multiple typed views (`Uint32Array`, `Int32Array`, `Float32Array`) MUST be used to write data, ensuring correct bit patterns are sent to the GPU. Using `Float32Array` for everything will corrupt integer data.
  - **Dummy Leaf Node:** If the Octree is empty (e.g. invalid positions), a single valid "Dummy Leaf" (isLeaf=1, value=0) is uploaded. This prevents the shader from entering an infinite recursion loop (Node 0 -> Node 0), which would cause a GPU Timeout (TDR) and "Invalid CommandBuffer" error.
  - **Uniform Buffers:** The `params` buffer is padded to 48 bytes (12 elements) to satisfy WebGPU alignment requirements.
  - **Barnes-Hut:** Octree nodes sum the values of all contained particles (including linked-list leaves for co-located points) to calculate center-of-mass repulsion correctly.

## Data Flow
1. **Initialization:** `Flower` created with `Genotype`. Root `Cell` initialized with a "Universal Substrate" (minimal primitive chemicals).
2. **Tick:** `Flower.grow()` triggers `Cell.tick()` for a staggered batch of cells.
3. **The Metabolic Loop:**
   - **Phase 1 (Absorption):** Cell absorbs from `externalChemicals`, gated by `Descriptor[Permeability]`.
   - **Phase 2 (Signaling):** Handshake-based transfer gated by `sender.Signal` and `receiver.Permeability`.
   - **Phase 3 (Execution):** GeneVM executes Genotype logic (sensing descriptor + modifying chemistry/topology).
   - **Phase 4 (Reaction):** Deterministic background reactions (skipped if `Reactivity` is 0).
   - **Phase 5 (Update):** 64-bit Descriptor is recomputed from the new state.
4. **Topology Update:** Hypergraph rules applied if triggered by GeneVM.
5. **Rendering:** Three.js and Physics Worker sync with updated topology and Descriptors.

## Architecture Notes
- **Emergence:** Properties emerge from graph topology + byte-encoded atom types.
- **Modularity:** Hypergraph (pure structure), Chemical (self-contained), Cell (integration point).
- **Performance:** Batching in grow() (1/3 cells per frame), cached descriptors, ChemicalRegistry flyweight.
- **Digital-native:** Byte-encoded atoms, 10-char parametric hypergraph rules, DNA-like gene sequences.
- **Current Limitation:** Genotype not executed (VMs disabled), chemistry seeded randomly not from genes.
