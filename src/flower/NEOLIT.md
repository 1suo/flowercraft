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

### 4. Virtual Machines
**Role:** Gene Interpreters.

#### GeneVM (`genevm.js`)
- **Registers:** R (float 0-1), X (int), F (bool), P (counter), L (loop depth).
- **Input:** Gene.sequence STRING.
- **Opcodes:** AA/AT/AG/AC (registers), TT (compare), CC/CA/CT/CG (control flow).
- **Actions:** 
  - GC: Read epigenetics
  - GG: Trigger hypergraph modification (structural control)
  - GA: Modify epigenetics
- **Status:** Currently UNUSED (cell.executeGene() commented out).

#### ChemVM (`ChemVM.js`)
- **Registers:** C/T (chemical IDs), P (counter), F (flag), S/A (stats).
- **Input:** Opcode ARRAY (binary enum + parameters).
- **Opcodes:** SELECT, BOND, BREAK, SYNTHESIZE, CLONE, CONSUME, TRANSFER.
- **Actions:** Direct manipulation of chemicalContext Map.
- **Status:** Currently UNUSED (vm.run() commented out).
- **Encoding Issue:** Cannot parse Gene.sequence STRING.

### 5. Cell (`cell.js`)
**Role:** Integration Layer / Vertex in Hypergraph.

**State:**
- `id` - Vertex ID in hypergraph
- `genotype` - Reference to Genotype (immutable)
- `activeGeneIndex` - Current developmental stage
- `chemicalContext: Map<id, {chemical, amount}>` - Local chemical pool (initialized with 5 random chemicals)
- `metrics: {age, size, organ, growthStage}` - Cell state tracking
- `epigenetics: {chromatinState, methylation, pH}` - Modifiable markers
- `environment: {light, temperature}` - External conditions
- `position: {x, y, z}` - Spatial location
- `modifyGraph` - Callback to Flower for structural changes

**Key Methods:**
- `_computeAggregateChemicalProperties()` - Extracts 8 properties from chemical descriptors, averages them (cached)
- `getColor()` - RGB from chemical aggregates
- `absorbChemicals(external, rate)` - Filtered by permeability from descriptor
- `signalNeighbors(neighbors)` - Transfers chemicals based on diffusibility
- `update()` - Main tick: ages, creates ChemVM (but doesn't run it), checks division threshold
- `divide(newId)` - Splits chemistry 50/50, increments activeGeneIndex, returns daughter
- `shouldDivide()` - Threshold check on totalAmount > 1.5 && avgReactivity 0.4-0.7

**Current Flow:**
- Chemistry accumulates via absorption/signaling (emergent, no genotype control)
- Aggregates computed from descriptors
- Division triggered when thresholds crossed
- modifyGraph called with action derived from aggregates (not from genes)

**VMs (Currently Unused):**
- ChemVM created at line 220, gene loaded at line 224, but vm.run() commented out at line 225
- executeGene() exists but never called

### 5. Hypergraph (`hypergraph.js`)
**Role:** Pure Structural Algebra.
- **Data:** Set<edge[]>, Map<vertexId, {neighbors, edgeTypes}>.
- **Encoding:** 10-character parametric rules.
  - Match: "NNOO" (N_low, N_high, O_low, O_high for neighbors/open-edges).
  - Action: "ABCDEF" (6-bit flags: add vertices, connect, remove, subdivide, stitch).
- `applyProceduralRule({id, match, action})` → `{added: [], removed: []}`.
- **Independence:** No knowledge of cells/chemistry/genes.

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
1. **Initialization:** `Flower` created with `Genotype`. Root `Cell` initialized with random chemicals.
2. **Tick:** `Flower.grow()` is called (typically by UI loop).
3. **Logic:**
   - Phase 1: All cells absorb from externalChemicals (filtered by permeability)
   - Phase 2: Staggered 1/3 batch update:
     * signalNeighbors() - transfer diffusible chemicals
     * update() - age++, compute aggregates, check shouldDivide()
     * If shouldDivide(): modifyGraph() → hypergraph.applyProceduralRule()
     * Flower creates daughter cells via divide(), adds to cells array
4. **Rendering:** `getGraphData()` exports topology for the renderer.

## Architecture Notes
- **Emergence:** Properties emerge from graph topology + byte-encoded atom types.
- **Modularity:** Hypergraph (pure structure), Chemical (self-contained), Cell (integration point).
- **Performance:** Batching in grow() (1/3 cells per frame), cached descriptors, ChemicalRegistry flyweight.
- **Digital-native:** Byte-encoded atoms, 10-char parametric hypergraph rules, DNA-like gene sequences.
- **Current Limitation:** Genotype not executed (VMs disabled), chemistry seeded randomly not from genes.
