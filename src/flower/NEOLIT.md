# Flower Component (CODE Level)

## Overview
This directory contains the core biological simulation logic for Flowercraft. It handles the procedural growth of flowers, their genetic encoding, and the emergent chemical/physical interactions.

## Core Files
- `flower.js`: Main entry point for flower lifecycle, managing the collection of cells and the hypergraph.
- `cell.js`: Individual cell logic, including chemical context, metabolism, and division.
- `genotype.js`: Genetic encoding using a 2-letter opcode system (GeneVM).
- `genevm.js`: Virtual machine for executing genetic instructions.
- `chemical.js`: Emergent chemistry system based on molecular graph topology.
- `determinism.js`: Stable hashing, canonical ordering, deterministic local RNG for explicit seeded mutation, and topology-derived placement helpers used to keep runtime growth replayable.
- `hypergraph.js`: Structural backbone of the flower, enabling procedural geometry.
- `geometryConstraints.js`: Shared local mesh projection that alternates edge-length band constraints and close-range non-link vertex separation, then reconciles velocities from the actual projected displacement so force integration does not fight hard position correction. Renderer topology handoff uses the stronger default budget; GPU/worker physics ticks use the cheaper per-frame budget from `physicsConfig.js`.
- `edgeConstraints.js`: Low-level edge-length band projection for keeping linked vertices near the configured min/max relaxed length.
- `vertexSeparation.js`: Low-level close-range vertex separation projection used to prevent non-linked vertices from occupying the same local space when charge approximation misses a near pair.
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
- Chemical absorption and neighbor signaling use continuous deterministic flow ordered by molecular structural keys and cell ids; stochastic rounding is not used during growth.
- `expressionCursor`: Per-cell execution cursor. The effective gene for a tick is `(activeGeneIndex + expressionCursor) % geneCount`; division still advances `activeGeneIndex` as a developmental offset.
- `history`: Bounded array of serializable snapshots (descriptor, metrics, chemicals) recorded from cell ticks.
- VM context reads expose 16 bytes: descriptor bytes 0-7, then topology-context bytes 8-15 (`neighbors`, open/closed/overbound pair counts, local pair count, open/closed ratios, boundary imbalance).
- `getColor()`: Renderer projection only. Face hue is a direct, range-normalized chemistry map: red = reactivity/activity, green = signal field, blue = permeability/fluidity transport. Edge hue uses a separate structural map from stiffness, stability, optical density, signal, and porosity. Alpha is Beer-Lambert-style optical density (`1 - exp(-depth)`): zero material can be fully transparent, while chemical saturation, material mass, maturity, stiffness, and stability drive cells toward full opacity; porosity raises the optical path length instead of imposing a fixed alpha floor.
- `getPhaseProjection()`: Cell reproductive projection derived from descriptor bytes, topology bytes, maturity, and recent VM execution. It exposes bloom strength, reproductive potential, pollen emission potential, and receptivity without adding named organs or topology roles.
- `getPollenCandidate()`: Chooses an internal chemical packet for pollen emission by graph-derived chemical descriptor affinity: fluid/mobile, signal-bearing, penetrable, small-enough molecules in a moderate reactivity band score highest.
- `getGrowthPotential()`: Cell-side topology gate derived from materiality/mass, energy, permeability, reactivity, stability, and open-boundary topology. `GG` rewrite requests whose encoded action cost exceeds this potential are rejected before reaching the hypergraph writer.

### Flower Context
- `externalChemicals`: Outer chemical pool that cells absorb from.
- `contextSource`: Serialized/source chemical field used to maintain the outer pool.
- `contextMode`: `autoinject` refills toward the source each grow step, `endless` lets cells absorb from a non-depleting reservoir, and `manual` leaves the pool to deplete naturally.
- `contextFluxRate`: Fraction of each source amount that can refill the outer pool per grow step in `autoinject` mode.
- `defaultContextAmount`: Amount assigned to each generated default environment molecule when no saved context source is loaded.
- `defaultContextCount`: Number of generated default environment molecules when no saved context source is loaded.
- `identityKey` / `identitySeed`: Stable genotype+context-source identity refreshed when the maintained source context changes; used for deterministic particle vectors and seed mutation drivers without depending on construction order.
- `particles`: Bounded pollen particle list. Each particle is a simulation-owned chemical packet with source cell, molecule id, amount, affinity, relative drift offset, velocity, ttl, and render color. Emission subtracts mass from the source cell; expired particles can deposit into receptive neighbor cells.
- `seeds`: Bounded flower-level reproductive artifacts, not hypergraph vertices. A seed stores parent/source ids, creation age, mutated genotype hex, producer descriptor, bloom/reproductive scores, render offset/color, and a serialized chemical condensate for future planting/trading flows.

### Genotype
- `genes`: Array of objects containing a `sequence` (hex-like string of 2-letter opcodes).
- Default generated genotype shape comes from `config.genotype.defaults` and is currently `96` genes x `64` nucleotides.
- `getLinearLength()`: Returns the flattened nucleotide/opcode sequence length used by mutation range controls.
- `toHexString()` uses the self-describing `fc01` format: magic, gene count, then each gene length plus encoded nucleotide sequence. `fromHexString()` also accepts legacy fixed `32 x 34` hex strings so older minted/saved DNA remains readable.
- `mutate(geneRate, opcodeRate, { rangeStart, rangeEnd })`: Mutates only genes/opcodes intersecting the flattened genotype range.
- `mutate()` and `crossover()` accept optional RNG injection so evaluator/seed reproduction can be deterministic while UI mutation remains an explicit entropy boundary.
- Random gene templates are not required to end in an action opcode. This lets the expression cursor scan evaluator/regulator genes without forcing every gene execution to emit a chemistry or topology command.

## Workflows

### Chemistry Profiling
- `npm run profile:chemistry` runs a Node-side timing harness for `Flower.grow()` chemistry. It instruments the existing methods without changing simulation behavior and reports organic growth plus controlled 1K/5K synthetic cell populations.
- Interpret profiler rows as method-level timings: `self ms` is exclusive time inside that method, while `incl ms` includes timed child calls.
- Current optimized baseline: organic age 40-60 is about 38ms per grow step, and the 5K synthetic / 16-chemical scenario is about 369ms per grow step on the local Node profiler.

### Projection Auditing
- `npm run audit:projections` runs a seeded observation harness without changing simulation mechanics. It samples generated chemicals, generated genes, organic flower growth, and a synthetic renderer/relaxation edge-band case.
- The report connects interfaces that need to stay generative and interoperable: chemical properties -> cell descriptors/colors -> VM descriptor reads, VM opcodes -> hypergraph match/action rewrites, hypergraph tissue signatures -> renderer projection counts, and genotype templates -> execution/effect distributions.
- The top-level `findings` array flags projection collapse or skew such as descriptor saturation, one-byte GC sensing dominance, high rewrite no-op rates, low expression coverage, growth-envelope caps, or renderer/physics edge-band failure.

### Topology Evaluation
- `npm run evaluate:topology` grows genotypes headlessly with a champion-plus-children hill climb: evaluate `32` random initial genotypes, keep the best champion, mutate it into `32` children per round, and choose the next champion from champion + children for `64` rounds.
- The score is topology-first and dual-graph based: triangle hyperedges are surface faces, dual edges connect faces sharing a vertex pair, connected dual components estimate coherent surface area, and same-type connected dual regions estimate meaningful chunks. Rooted primal shells still measure early branching from the start.
- Cell descriptors are evaluated only as attachments to topology: descriptor drift by rooted shell, boundary/interior contrast, and same-signature coherence. This keeps chemistry coupled through interfaces without mixing it into hypergraph rewrite rules.
- Each champion child samples its own flattened genotype span plus independent gene/opcode mutation rates, then applies category-preserving point mutations inside that span.
- Winners are de-duplicated by genotype hex and lightly diversity-filtered by topology class before writing `src/data/exampleGenotypes.json`.

### Growth Loop
1. `Flower.grow()` is called (usually in a worker).
2. The outer chemical context is maintained according to `contextMode`.
3. Cells absorb from the outer context, then `Cell.tick()` executes for each cell:
   - Reads descriptor and topology context through the VM context bus.
   - Executes GeneVM instructions for `(activeGeneIndex + expressionCursor) % geneCount`.
   - Advances `expressionCursor` once per cell tick so genotype expression progresses even when division stalls.
   - Reports the executed gene index to flower-level expression coverage without changing developmental gene index semantics.
   - Lets `GG` opcodes request procedural topology changes only after the current cell context passes `getGrowthPotential()` versus `getTopologyActionCost(action)`.
   - Performs internal chemistry reactions and deterministic VM-driven synthesis. Runtime synthesis extends or derives molecules from current reactants, descriptors, topology bytes, and VM action context; it does not call random molecule generation.
   - Updates descriptor based on internal chemical state.
   - Resolves reproductive flux: bloom phase is projected from current descriptor/topology/VM state, pollen emission consumes carrier-like chemicals into bounded particles, and seed condensation stores genotype+chemistry artifacts when repeated phase potential accumulates.
4. In `autoinject`, the outer context is maintained again after absorption so the visible reservoir is updated at the end of every grow step.
5. `Flower` resolves global interactions, including signaling between neighbors.
- `bioWorker` streams one `update` message after each requested grow step, including initial auto-grow, so auto-grow follows the same renderer/context/physics update path as repeated one-step grow actions.

### Graph and Physics Invariants
- `Hypergraph.toGraphData()` emits renderer nodes, triangle indices, and physics-safe links. Links are unique unordered vertex pairs and never self-links.
- `Hypergraph.MAX_VERTICES` is sourced from `config.hypergraph.maxVertices`; the old 5K ceiling has been lifted to a 30K safety ceiling while chemistry capacity remains the real scaling bottleneck.
- `GeneVM` computes both match and action encodings for procedural graph changes. Live cells encode `GG` matches as a small window around their current local topology while action bits remain register/program-derived; non-cell VM probes fall back to register-only match encoding.
- `Hypergraph.applyProceduralRule()` remains pure topology: it applies the action only when the encoded match fits the target vertex.
- Cell growth gating sits between VM and hypergraph: a gene can execute and count toward expression coverage while its `GG` action is blocked by low materiality/context. Accepted growth still requires a valid hypergraph match/action delta.
- `activeGeneIndex` remains a developmental cursor advanced by division; `expressionCursor` is the per-cell scan cursor. The lab Expression bar reads unique executed gene coverage (`executed genes / total genes`).
- `Hypergraph.removeVertex(0)` is a no-op: procedural pruning can remove branches but cannot delete the root substrate.
- Biological daughter cell positions are seeded deterministically from the parent local topology basis, neighbor centroid, open-boundary signal, sibling index, and action tie key. The renderer then preserves existing node positions/velocities by id between worker updates and places purely new render nodes near connected preserved neighbors.
- GPU physics filters invalid links, dispatches link work by node count, avoids same-pass velocity feedback in link solving, and returns the single per-frame readback used by the renderer. The Vue renderer invalidates stale WebGPU loops before disposing buffers so remounts can fall back cleanly instead of reading destroyed buffers.
- GPU upward bias matches the worker `d3.forceY()` semantics: Y velocity receives `(gravityY - currentY) * (gravityBase + mass * gravityMassInfluence) * alpha`, so the shared `gravityY` target acts as an upward tropism instead of a tiny constant drift.
- Worker physics reports tick/alpha telemetry and treats restart as a fresh relaxation kick, matching the status-line restart control.
- `geometryConstraints.js` is the shared projection boundary for mesh quality. It repeatedly runs edge band projection followed by vertex separation, then finishes with a separation pass so cramped non-link vertices do not remain embedded after edge tightening. After projection it rewrites velocities from the total projected displacement, applies projection damping, and clamps to `PHYSICS_CONFIG.maxVelocity`.
- Renderer topology handoff uses the stronger default geometry projection before mesh rebuild and physics restart; GPU and worker physics project edge lengths every tick, phase non-link separation across ticks with a per-node pair cap, and skip diagnostic min-distance scans in tick mode so the same rule stays realtime without a visible periodic separation pulse.
- `edgeConstraints.js` projects links into the tight `[PHYSICS_CONFIG.minRelaxedEdgeLength, PHYSICS_CONFIG.maxRelaxedEdgeLength]` band around `linkDistance`, damps velocities that push links farther outside the band, exits early once links satisfy tolerance, keeps fixed-position nodes immobile, and moves heavier nodes less.
- `vertexSeparation.js` uses a spatial hash over the configured local separation distance, moves close non-fixed vertices apart with the same heavier-node mobility bias, and adds a deterministic near-coincident direction nudge for almost overlapping pairs. It leaves long-range shape dynamics to the existing charge force.

### Chemical Serialization
- `Chemical.serialize()` and `Chemical.fromSerialized()` are the hot state transport format for UI/worker communication and saved contexts.
- `ChemicalRegistry.register()` deduplicates molecules by an exact structural key instead of canonical notation, so simulation hot paths do not generate display notation. `ChemicalRegistry.clear()` also resets deterministic molecule-generation counters for seeded diagnostics.
- `Cell` stores lightweight history snapshots during growth and serializes full molecule payloads only from `toJSON()` for selected-cell inspection.
- Cell signaling uses deterministic concentration flow into receptive neighbors, with canonical ordering and deterministic capacity replacement when a cell is full.
- Runtime growth paths in `flower.js` and `cell.js` must not call `Math.random()` or random molecule generation. Explicit random genotype/context creation remains outside this boundary.
- Rational notation remains available as a display/storage signature, but should not be used to reconstruct active simulation molecules because it can collapse topology.

### Breeding
- `Genotype.mutate(geneRate, opcodeRate, rangeOptions)`: Randomly modifies opcodes, optionally restricted to a flattened genotype range; callers can pass an RNG for deterministic seeded mutation.
- `Genotype.crossover(parentB, options)`: Combines genes from two genotypes and accepts optional RNG.
- Seed genotype derivation reuses `Genotype.mutate()` with a deterministic RNG seeded from the producing flower identity, cell, phase projection, and condensed chemical descriptors. The focus is the last expressed gene/developmental gene window, so seed variation is tied to the local execution context rather than a global UI mutation slider.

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
