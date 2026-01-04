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
**Role:** Integration Layer.

#### Current State
- Lives on Hypergraph vertex (id).
- Contains: genotype, activeGeneIndex, chemicalContext (Map), metrics, epigenetics, environment.
- **Chemical Context:** Map<id, {chemical, amount}> (5 random at init).
- **Current Flow:** Chemistry aggregates → thresholds → modifyGraph.
- **Problem:** Genotype passive, VMs disabled, no reproducibility.

#### Proposed Interface (Complete)

**Properties (Read/Write):**
- `id: number` - Vertex ID in hypergraph
- `genotype: Genotype` - Immutable genetic blueprint
- `activeGeneIndex: number` - Developmental stage (which gene is active)
- `chemicalContext: Map<id, {chemical: Chemical, amount: number}>` - Local chemical pool
- `metrics: {age, size, organ, growthStage}` - Cell state
- `epigenetics: {chromatinState, methylation, pH}` - Modifiable state
- `environment: {light, temperature}` - External context
- `position: {x, y, z}` - Spatial location (for physics)

**Chemical Interface:**
- `getAggregateDescriptor(): BigUint64` - 8 properties packed (size, stiffness, fluidity, energy, signal, reactivity, permeability, stability)
- `getChemicalProperty(propertyName: string): number` - Extract single aggregate property
- `absorbChemicals(external: Map, rate: number): void` - Filtered by permeability
- `secreteChemical(chemical: Chemical, amount: number): void` - Release to neighbors
- `signalNeighbors(neighbors: Cell[]): void` - Transfer diffusible chemicals

**Genetic Interface:**
- `executeGene(): void` - Run VM on activeGene
- `advanceGene(): void` - Increment activeGeneIndex (on division)
- `getGeneExpression(): object` - Current VM register state or effects

**Structural Interface:**
- `requestDivision(pattern: string): void` - Trigger hypergraph modification
- `requestApoptosis(): void` - Mark for removal
- `modifyGraph(action: {type, args}): void` - Callback to Flower

**Physical Interface (for physics simulation):**
- `getMass(): number` - From chemical aggregate (size * density)
- `getStiffness(): number` - From chemical aggregate
- `getCharge(): number` - For repulsion forces
- `getColor(): [r, g, b, a]` - Visual representation from chemistry

**Lifecycle:**
- `update(): void` - Main tick (execute gene, update chemistry, check division)
- `divide(newId: number): Cell` - Create daughter cell (split chemistry, advance gene)
- `apoptosis(): void` - Cell death

**Constraints:**
- Cell doesn't know about Flower or Hypergraph internals
- Chemistry is local (only via absorption/signaling)
- Structural changes via callback only
- Genotype is immutable (mutations happen at Flower level)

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
1. **Initialization:** `Flower` created with `Genotype`. Root `Cell` initialized.
2. **Tick:** `Flower.grow()` is called (typically by UI loop).
3. **Logic:**
   - Cells absorb external chemicals.
   - Cells execute genes (VM) → modify chemistry or structure.
   - Chemistry accumulates → aggregate properties computed.
   - Thresholds trigger `modifyGraph` → hypergraph rewrite.
   - `Flower` updates `Hypergraph` and spawns new `Cells`.
4. **Rendering:** `getGraphData()` exports topology for the renderer.

## Key Findings

### Encoding Mismatch (Critical)
- **GeneVM** expects STRING: `"AATCGGTA..."` (2-char opcodes).
- **ChemVM** expects ARRAY: `[0b000, 5, 1, 128, ...]` (binary + params).
- **Gene.sequence** is STRING → ChemVM cannot parse.
- **Both VMs disabled** → genotype is decorative, no execution.

### Current System State
- **Chemistry:** Autonomous, emergent, but random (not genotype-seeded).
- **Genotype:** Passive decoration, never executed.
- **Division:** Triggered by chemistry aggregates, not genes.
- **Reactions:** Use `Math.random()` → non-deterministic.

### Immediate Fixes Required
1. **Translator:** Gene STRING → ChemVM ARRAY or vice versa.
2. **Activate VMs:** Uncomment vm execution in cell.update().
3. **Deterministic reactions:** Seed RNG from genotype hash + cellId + age.
4. **Chemical substrate:** Define 3-5 universal base molecules.

## Architecture Notes
- **Emergence:** Properties from low-level interactions + graph topology.
- **Modularity:** Systems know minimal about each other (Cell as integration point).
- **Deterministic:** RNG for reproducibility (but not fully implemented yet).
- **Performance:** Batching in grow(), cached descriptors, flyweight registry.
- **Digital-native:** Byte-encoded atoms, parametric hypergraph, DNA opcodes.
