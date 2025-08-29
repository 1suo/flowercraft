# Architecture Overview for Generative Flower Application

This document outlines the modular architecture for the generative flower application, a digital-native simulation of emergent ontogenesis. The system models flower growth through genotype-driven cell division, procedural chemistry, and hypergraph-based structure, rendered in real-time with Three.js. The architecture emphasizes:

- **Modularity**: Low-level entities (Chemical, Hypergraph, Cell) expose clear APIs for querying and modification, decoupled from orchestration.
- **Digital-Native Design**: All data (genotypes, chemicals, topology) stored as binary Uint8Arrays for efficiency and evolvability.
- **Emergence**: Feedback loops between chemistry, structure, and environment enable diverse, self-organizing behaviors (e.g., no color/state locks).
- **Extensibility**: Registries for opcodes/rules and hooks (e.g., `onReaction`) allow new behaviors without core changes.
- **Scalability**: Hypergraph directly manages GPU buffers (BufferAttributes) for rendering 10k+ vertices; optimized physics for real-time.

## System Components

### Low-Level Entities
These are the primitive building blocks, managing their own state and exposing APIs for interaction. They are stateless where possible (e.g., Chemical properties derived procedurally) and use binary encodings for compactness.

#### Chemical
Represents a chemical as a binary-encoded graph (nodes = atoms, edges = bonds), procedurally generated from a seed. Handles reactions via graph rewrites, supports visualization as a sub-mesh (for debugging).

- **Internal Data**:
  - `seed`: Number (32-bit seed for procedural generation).
  - `binaryGraph`: Uint8Array encoding graph:
    - Header: [nodeCount (1 byte), edgeCount (1 byte)].
    - Nodes: Array of bytes (type 0-255, e.g., valence = type % 8, charge = (type >> 3) - 4).
    - Edges: Array of bytes ([src (4 bits), dst (4 bits), bondType (2 bits)] packed).
  - Memoized: `_properties` (valence, charge, spectrum).

- **API**:
  ```javascript
  class Chemical {
    constructor(seed) // Generate binaryGraph from seed
    getBinaryGraph() → Uint8Array // Returns encoded graph
    getProperties() → { valence: number, charge: number, spectrum: [r,g,b] } // Procedural
    reactWith(partner: Chemical, env: { light: number, temp: number }) → { productBinary: Uint8Array | null, energy: number } // Graph rewrite
    getEmissionSpectrum() → [r,g,b] // Derived from node types (e.g., avg(type % 4))
    onReaction(callback: (productBinary, energy) => void) // Hook for feedback
    static fromBinary(binary: Uint8Array) → Chemical // Deserialize
  }
  ```

- **Notes**:
  - Reactions: Compute compatibility via bitwise ops (e.g., XOR node types, scaled by env.temp). Merge graphs by connecting open valences; add decay (drop edges).
  - Visualization: Nodes as vertices, edges as LineSegments (optional debug overlay).
  - Emergence: Diffusion (share fragments with neighbors) via Cell.

- **Example**:
  ```javascript
  const chem1 = new Chemical(0x1A2B3C4D);
  const chem2 = new Chemical(0x5E6F7A8B);
  const { productBinary, energy } = chem1.reactWith(chem2, { light: 1.0, temp: 25.0 });
  if (productBinary) {
    chem1.onReaction((bin, e) => console.log(`New chemical: ${bin.length} bytes, energy: ${e}`));
  }
  ```

#### Hypergraph
Manages topology as a graph grammar, storing vertices/edges in GPU-friendly buffers. Rules rewrite subgraphs (lhsPattern → rhsReplacement), enabling complex morphologies. Directly provides BufferAttributes for rendering.

- **Internal Data**:
  - `positionBuffer`: Float32Array(maxVerts * 3) for vertex positions.
  - `colorBuffer`: Float32Array(maxVerts * 3) for vertex colors (from Cell chemicals).
  - `indexBuffer`: Uint32Array(maxEdges * 6) for triangulated hyperedges (polygons).
  - `activeVerts`, `activeEdges`: Track used portions.
  - `rules`: Map<name, { lhsPattern, rhsReplacement }> (grammar rules).

- **API**:
  ```javascript
  class Hypergraph {
    constructor()
    registerRule(name: string, rule: { lhsPattern: (vertex, graph) → boolean, rhsReplacement: (graph, vertex, params) → { added: number[], removed: number[] } })
    applyRule(vertex: number, ruleName: string, params: any) → { added: number[], removed: number[] } // Apply grammar rule
    getBufferAttribute(type: 'position' | 'color' | 'index') → THREE.BufferAttribute // GPU-ready
    getNeighbors(vertex: number) → number[] // Adjacent vertices
    toBinary() → Uint8Array // Serialize state
    static fromBinary(binary: Uint8Array) → Hypergraph
  }
  ```

- **Notes**:
  - Rules: E.g., `split`: { lhs: "vertex with 2 open edges", rhs: "add 2 children, connect per params" }.
  - Buffers: Updated in-place (set `needsUpdate = true`); triangulate hyperedges for polygons.
  - Emergence: Chemical complexity (e.g., graph size) can trigger rules.

- **Example**:
  ```javascript
  const hypergraph = new Hypergraph();
  hypergraph.registerRule('split', {
    lhsPattern: (v, g) => g.getNeighbors(v).length === 2,
    rhsReplacement: (g, v, params) => {
      const newVerts = [g.activeVerts++, g.activeVerts++];
      g.positionBuffer.set([randX, randY, randZ], (newVerts[0] - 1) * 3);
      return { added: newVerts, removed: [] };
    }
  });
  hypergraph.applyRule(0, 'split', { connect: true });
  ```

#### Cell
Bridges chemistry and structure, holding chemical concentrations and state (epigenetics, position). Lives on a Hypergraph vertex, updates via VM instructions.

- **Internal Data**:
  - `id`: Number (maps to Hypergraph vertex).
  - `chemicals`: Map<Uint8Array, number> (binary graph key, concentration).
  - `epigenetics`: { methylation: number, pH: number } (affects VM).
  - `position`: { x, y, z } (synced with Hypergraph buffer).
  - `genotype`, `activeGeneIndex`, `hypergraph`, `environment`.

- **API**:
  ```javascript
  class Cell {
    constructor(id: number, genotype: Genotype, position: {x,y,z}, environment: object, hypergraph: Hypergraph, activeGeneIndex: number)
    update() // Run VM, react chemicals, diffuse
    divide(newId: number) → Cell // Split chemicals, inherit genotype
    modifyChemical(binary: Uint8Array, amount: number) // Adjust concentration
    readState(index: number) → number // E.g., chemical valence sum
    getColorAndAlpha() → [r,g,b,a] // From chemical graphs
  }
  ```

- **Notes**:
  - Reactions: Call Chemical.reactWith; diffuse fragments to neighbors via Hypergraph.
  - Emergence: Epigenetics modulate VM (e.g., methylation scales register ops).
  - Death: Remove if energy chemical < threshold.

- **Example**:
  ```javascript
  const cell = new Cell(0, genotype, { x: 0, y: 0, z: 0 }, env, hypergraph, 0);
  cell.update(); // Executes gene, triggers reactions
  const daughter = cell.divide(hypergraph.activeVerts);
  ```

### High-Level Orchestration
These components coordinate the simulation, integrating low-level entities for emergent growth.

#### Genotype
Stores binary gene sequences (variable-length, no fixed padding). Supports evolution via mutation/crossover.

- **Internal Data**:
  - `genes`: Uint8Array[] (each gene a binary sequence of 2-bit opcodes, delimited by 0xFF).

- **API**:
  ```javascript
  class Genotype {
    constructor(genes: Uint8Array[])
    mutate(rate: number) → Genotype // Bit flips
    crossover(other: Genotype) → Genotype // Splice binaries
    toBinary() → Uint8Array // Concat with delimiters
    static fromBinary(binary: Uint8Array) → Genotype
  }
  ```

- **Notes**:
  - Binary: 2 bits per opcode (e.g., 00=AA, 01=AT). Delimiters for variable length.
  - Evolution: Bit flips for point mutations; splice for crossover.

- **Example**:
  ```javascript
  const genotype = new Genotype([new Uint8Array([0x12, 0x34])]);
  const mutated = genotype.mutate(0.1);
  const binary = genotype.toBinary();
  ```

#### GeneVM
Interprets genes as binary opcodes, manipulating Cell/Hypergraph. Modular registry for extensibility.

- **Internal Data**:
  - `reg`: { R: number, X: number, F: boolean, P: number, L: number } (registers).
  - `opcodes`: Map<number, (reg, context) => void> (2-bit codes).
  - `cell`, `hypergraph` (context).

- **API**:
  ```javascript
  class GeneVM {
    constructor(cell: Cell, hypergraph: Hypergraph)
    registerOpcode(code: number, fn: (reg, {cell, hypergraph}) => void)
    run(geneBinary: Uint8Array) // Execute opcodes
    getAction() → { rule: string, params: any } // For Hypergraph
    getCellAction() → { signal: string, value: number } // For Cell
  }
  ```

- **Notes**:
  - Opcodes: E.g., `SYNTH` (append to chemical binary), `DIFFUSE` (send to neighbor).
  - Emergence: Opcodes read chemical state, trigger Hypergraph rules.

- **Example**:
  ```javascript
  const vm = new GeneVM(cell, hypergraph);
  vm.registerOpcode(0x0, (reg, ctx) => { reg.R += ctx.cell.readState(0); });
  vm.run(genotype.genes[0]);
  ```

#### Flower
Orchestrates growth, managing cells and environment. Top-level simulator.

- **Internal Data**:
  - `hypergraph`: Hypergraph instance.
  - `cells`: Map<number, Cell> (vertex ID → Cell).
  - `genotype`, `environment`.

- **API**:
  ```javascript
  class Flower {
    constructor(genotype: Genotype, environment: { light, temp, gravity })
    grow(steps: number) // Update cells, apply rules
    serializeState() → Uint8Array // Genotype + Hypergraph + Cells
    static fromState(binary: Uint8Array) → Flower
    getGraphData() → { nodes, links, indices } // For export
  }
  ```

- **Notes**:
  - Growth: Loop cells → VM → reactions → Hypergraph rules.
  - Emergence: Environment modulates reactions (e.g., light boosts energy yield).

- **Example**:
  ```javascript
  const flower = new Flower(genotype, { light: 1.0, temp: 25.0 });
  flower.grow(10);
  const state = flower.serializeState();
  ```

### Rendering and Simulation
- **FlowerRenderer.vue**:
  - Pulls BufferAttributes directly from Hypergraph (`position`, `color`, `index`).
  - Updates in-place with `updateRange` for dirty vertices/indices.
  - Optional debug: Render chemical graphs as Lines/Points on click.
  - Uses `THREE.Mesh` or `THREE.Points` (vertices only if no indices).

- **simworker.js**:
  - Uses d3-force-3d for vertex positions, with collide force for spacing.
  - Sends delta updates (changed nodes) to renderer.
  - Integrates Hypergraph positions; scales to 10k+ vertices via approximations.

### Emergence and Feedback Loops
To prevent state locking and ensure versatility:
- **Chemistry ↔ Structure**: Chemical graph complexity (e.g., node count) triggers Hypergraph rules (e.g., split vertex if valence sum > threshold). Hypergraph topology biases reactions (e.g., crowded vertices decay faster).
- **Environment**: Modulates reactions (temp increases compatibility), VM (light scales registers).
- **Epigenetics**: Methylation/pH alter VM opcode effects (e.g., scale R register).
- **Diffusion**: Cells share chemical fragments via Hypergraph edges, creating gradients.

### Implementation Notes
- **Binary Standards**: All serialized data (chemicals, genotypes, state) as Uint8Arrays. Use delimiters (0xFF) for variable length.
- **Extensibility**: Hooks (e.g., `onReaction`) and registries (opcodes, rules) for new behaviors.
- **Testing**: Unit tests per entity (Jest); end-to-end for growth cycles.
- **Performance**: Pre-allocate large buffers; update in-place. Use BVH for raycasting on large meshes.
- **Next Steps**: Start with `Chemical.js` (binary graph, reactions); then `Hypergraph.js` (grammar, buffers).