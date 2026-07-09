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
- `geometryConstraints.js`: One-shot local mesh projection for diagnostics and topology sanitation.
- `edgeConstraints.js`: Low-level linked-edge projection. Runtime GPU/worker physics uses it as an exact bar constraint because `minRelaxedEdgeLength` and `maxRelaxedEdgeLength` both equal `linkDistance`; topology handoff locks preserved vertices to prevent whole-flower contraction.
- `vertexSeparation.js`: Low-level close-range vertex separation projection used to prevent non-linked vertices from occupying the same local space when charge approximation misses a near pair.
- `topologyHandoff.js`: Pure GPU-XPBD topology handoff preparation. It merges new biological topology with the worker's latest relaxed positions by cell id, seeds only new vertices, orients triangles from prepared positions, and applies locked edge projection before solver buffer rebuild.
- `physicsConfig.js` / `physicsXPBD.js` / `physicsXPBD_gpu.js` / `xpbdGpuWorker.js` / `physicsGPU_octree.js` / `simworker.js`: Shared physics configuration, CPU XPBD closed-surface solver, WebGPU XPBD closed-surface solver, dedicated GPU XPBD worker host, WebGPU graph solver, and d3 worker force-layout backend.

## Key Data Structures

### Cell
- `descriptor`: 64-bit BigInt encoding 8 biological traits:
  - Byte 0: Stiffness
  - Byte 1: Fluidity
  - Byte 2: Reactivity
  - Byte 3: Energy
  - Byte 4: Transfer
  - Byte 5: Permeability
  - Byte 6: Visual / Stability
  - Byte 7: Mass
- `chemicalContext`: Map of chemical IDs to {chemical, amount}.
- Chemical absorption and neighbor transfer use continuous deterministic flow ordered by molecular structural keys and cell ids; stochastic rounding is not used during growth. All live chemical insertion paths route through `Cell.storeChemical()`, which enforces the 16-chemical per-cell capacity by keeping higher-amount chemicals with structural-key tie breaks. Neighbor transfer sends only the top four transferable chemicals per cell per tick and reports bounded source/target/molecule telemetry for renderer edge blinks.
- Cell descriptor aggregation is driven by a cached 64-slot chemical ecology projection. `Chemical` instances expose cached intrinsic formal projections (`getTraitVector()`, `getSiteDescriptors()`, `getMotifSpectrum()`, `getFormalSummary()`, `getRenderProjection()`) derived from molecule graph topology, atom/bond fields, bounded motif hashing, and site accessibility. `getRenderProjection()` gives each molecule its own render identity from formal semantic reflectance plus an optical absorption model using conjugation, charge transfer, band narrowing, defect tails, motif signature, and scattering; it also exposes separate edge RGB/absorption/opacity. `Cell.getChemicalEcologyDescriptor()` aggregates weighted trait means/variance, motif clusters, reactive site pools, transport/render/reproduction/mutation affinity channels, and mass/saturation signals; `Cell.projectChemicalEcology()` preserves the existing 8-byte descriptor contract for VM, renderer, growth gates, and physics. `Cell.getChemistryView()` exposes named cached ecology fields for UI, transfer, phase, pollen, and seed consumers without serializing the full 64-slot vector. The ecology hot path uses cached molecule projections and caps detailed motif/site aggregation to the dominant local chemicals.
- `expressionCursor`: Stores the most recently selected expression gene index for telemetry. Gene execution is not a cyclic scan: `Cell.getExpressionAddress()` folds descriptor bytes, local topology bytes, `activeGeneIndex`, and generation into a deterministic address, and `Cell.selectExpressionGeneIndex()` maps that address to one gene. The selected gene runs normally; genes that are never addressed by local state remain unexpressed.
- `history`: Disabled; cells do not retain timeline snapshots during growth. `toJSON()` returns an empty history array and exposes only current descriptor/chemistry state.
- VM context reads expose 16 bytes: descriptor bytes 0-7, then topology-context bytes 8-15 (`neighbors`, open/closed/overbound pair counts, local pair count, open/closed ratios, boundary imbalance).
- `getColor()`: Renderer projection only. Face RGB comes from absorbed molecules' own `Chemical.getRenderProjection()` values: `Cell.getMoleculeRenderProjection()` aggregates reflectance/absorbance with amount-weighted dominant-molecule retention so trace molecules do not wash every cell into the same color. The cell layer does not add ecology/environment hue, saturation, or value modulation. External/source chemistry affects color only after molecules are absorbed into a cell and participate in its local chemical context; there is no flower-level environment palette applied directly to cells. Visible value is a display mapping of molecule optical value/reflectance, not a root-distance, age, or mass gradient. Structural edge RGB uses the molecule edge projection cross-coupled with face absorption so edges follow a different chemical optical signal from faces. Face and edge alpha remain Beer-Lambert-style optical density cues (`1 - exp(-depth)` for faces, molecule edge opacity for edges); the active mesh renderer keeps faces opaque/depth-writing to avoid transparency sorting artifacts.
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
- `particles`: Bounded pollen particle list. Each particle is a simulation-owned chemical packet with source cell, molecule id, amount, affinity, relative drift offset, velocity, ttl, and render color. Emission subtracts mass from the source cell; expired particles can deposit into receptive neighbor cells. `bioWorker` serializes particle velocity so the renderer can keep pollen motion/fade alive between biological updates.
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
- Current optimized baseline after universal capacity enforcement and bounded neighbor transfer: organic age 40-60 is about 154ms per grow step with `maxChem=16`, while the 5K synthetic / 16-chemical scenario is about 1362ms per grow step on the local Node profiler. In organic growth, topology rewrite validation is now the dominant hot path; chemical transfer is no longer the main wall-clock cost.

### Projection Auditing
- `npm run audit:projections` runs a seeded observation harness without changing simulation mechanics. It samples generated chemicals, generated genes, organic flower growth, and a synthetic renderer/relaxation edge-band case.
- The report connects interfaces that need to stay generative and interoperable: chemical properties -> cell descriptors/colors -> VM descriptor reads, VM opcodes -> hypergraph match/action rewrites, hypergraph tissue signatures -> renderer projection counts, and genotype templates -> execution/effect distributions.
- The top-level `findings` array flags projection collapse or skew such as descriptor saturation, color channel dominance, root-distance value correlation, default semi-transparency, one-byte GC sensing dominance, high rewrite no-op rates, low expression coverage, growth-envelope caps, or renderer/physics edge-band failure.

### Topology Evaluation
- `npm run evaluate:topology` grows genotypes headlessly with a champion-plus-children hill climb: evaluate `32` random initial genotype/context pairs, keep the best champion, evaluate `64` children per round, and choose the next champion from champion + children indefinitely unless a finite `--rounds=N` is passed. Most children mutate the champion locally, medium lanes make stronger edits, an archive lane mutates top prior candidates, and a broad lane injects fresh random genotype/context pairs.
- Selection uses staged fitness instead of one flat-mesh scalar. Viability gates connected closed growth and size/cap health. Body-plan scoring estimates broad lobe count, thin geodesic branch pressure, neck width, surface-to-skeleton ratio, curvature cleanliness, radial balance, growth-front coherence, and an explicit amoeba penalty for compact low-lobe blobs. Pattern scoring favors organized curvature/growth fronts and descriptor/color variation. Chemistry scoring favors accepted growth rewrites, role-separated descriptors, useful context uptake, controlled reaction/transport behavior, metabolic efficiency, internal chemical ecology, and robustness proxy.
- The old whole-flat-mesh inner/boundary ratio remains serialized as `stagedFitness.legacyInnerBoundaryRatio`; it no longer selects winners by itself. Existing topology, connectedness, vertex count, tissue coherence, color richness, context, and `beautyCriteria` diagnostics remain in exports for interpretation.
- Color richness is renderer-facing telemetry from cell metabolic color hue entropy, saturation, value spread, and opacity spread.
- Chemical context fitness evaluates the evolved source context plus final internal chemical diversity. Child candidates inherit and mutate the champion context by amount jitter, molecule replacement, addition, and pruning.
- Winners are de-duplicated by genotype hex before checkpointing `src/data/exampleGenotypes.json` after every round; lightweight live status is streamed during candidate evaluation and heavier best-candidate payloads are written at round checkpoints for the Evolution tab. The in-memory candidate archive is bounded so infinite runs do not retain every evaluated candidate forever.

### Growth Loop
1. `Flower.grow()` is called (usually in a worker).
2. The outer chemical context is maintained according to `contextMode`.
3. Cells absorb from the outer context, then `Cell.tick()` executes for each cell:
   - Reads descriptor and topology context through the VM context bus.
   - Computes an expression address from local descriptor/topology context plus division phase and generation.
   - Executes only the addressed gene for that tick; there is no fallback full-genotype scan or read-only promoter probe.
   - Reports the executed gene index to flower-level expression coverage without changing developmental gene index semantics.
   - Lets `GG` opcodes request procedural topology changes only after the current cell context passes `getGrowthPotential()` versus `getTopologyActionCost(action)`.
   - Performs internal chemistry reactions and deterministic VM-driven synthesis. Runtime synthesis extends or derives molecules from current reactants, descriptors, topology bytes, and VM action context; it does not call random molecule generation.
   - Updates descriptor based on internal chemical state.
   - Resolves reproductive flux: bloom phase is projected from current descriptor/topology/VM state, pollen emission consumes carrier-like chemicals into bounded particles, and seed condensation stores genotype+chemistry artifacts when repeated phase potential accumulates.
4. In `autoinject`, the outer context is maintained again after absorption so the visible reservoir is updated at the end of every grow step.
5. `Flower` resolves global interactions, including deterministic chemical transfer between neighbors and bounded transfer-event telemetry for renderer edge blinks.
- `bioWorker` streams one `update` message after each requested grow step, including initial auto-grow, so auto-grow follows the same renderer/context/physics update path as repeated one-step grow actions.

### Graph and Physics Invariants
- `Hypergraph.toGraphData()` emits renderer nodes, consistently wound triangle indices, and physics-safe links. Links are unique unordered vertex pairs and never self-links. Triangle export orients each closed surface component so shared edges appear in opposite directions; renderer and XPBD payloads additionally run geometry-aware signed-volume orientation from current node positions before normals/physics are derived.
- `Hypergraph.MAX_VERTICES` is sourced from `config.hypergraph.maxVertices`; the old 5K ceiling has been lifted to a 30K safety ceiling while chemistry capacity remains the real scaling bottleneck.
- `Hypergraph` maintains local topology indexes alongside the public edge set: edge/face lookup by key, faces/edges by vertex, faces by surface pair, and a dirty cached sorted face-key list. R4 matching uses cheap topology predicates; execution performs availability binding once. Candidate probing, rollback, touched-edge lookup, local context expansion, and closed-pair validation use these indexes instead of scanning/sorting all faces per candidate.
- `GeneVM` computes topology-only `R4M` match predicates and descriptor/topology-shaped `R4R` bounded LHS/RHS rewrite specs for procedural graph changes. Live cells encode `GG` matches from local topology counts only, while descriptor bytes bias the action byte stream and are passed as local rewrite context for candidate ranking. The R4 action byte stream can select face, adjacent-pair, vertex-fan, and connected-disk rewrite families. Legacy `R2`/`R3` graph bytecode and raw bit actions are not active growth paths.
- `Hypergraph.applyProceduralRule()` remains closed-surface topology mutation: it applies the action only when the encoded `R4M` match fits the target vertex, treats the encoded R4 LHS family as ordered intent, resolves it to currently bindable local face/adjacent-pair/vertex-fan/connected-disk rewrites, materializes explicit RHS triangular patch candidates from retained bound slots plus allocated slots, validates bounded candidates in rollback transactions, and commits the highest-ranked legal candidate. Ranking preserves the requested family when it is legal, otherwise uses availability fallback; score inputs include local valence regularity, broad patch gain, expected allocation, root-frame stress, and descriptor-derived stability/reactivity/transport/materiality bias. R4 first tries a generic encoded RHS triangle table over bound and allocated slots, then falls back to named families including one/two-vertex face triangulation, pair split, pair flip, vertex bevel/truncation ring, and multi-face disk subdivision.
- Cell growth gating sits between VM and hypergraph: a gene can execute and count toward expression coverage while its `GG` action is blocked by low materiality/context. Accepted growth still requires a valid hypergraph match/action delta.
- `config.hypergraph.localTopology` is a post-rewrite constraint layer, not the action vocabulary. With `mode: "closedSurface"`, `R4` specs propose vertex-local closed triangular patches and validation accepts only closed triangular 2-manifold results. Empty surfaces still seed a root tetrahedron. The first tetrahedron is tracked as `rootFrameVertexIds`: all four bootstrap vertices export deterministic regular-tetra coordinates and `rootFrame: true`, while `rootFrameFixedVertexCount` controls how many of them export fixed `fx/fy/fz` coordinates. The current default is `1`, so only root vertex `0` is hard-fixed for physics while the other bootstrap vertices can relax with the surface. `allowVertexRemoval: false` keeps direct vertex removal disabled, and graph rewrite protects root-frame vertices from merge/removal. `Hypergraph.applyProceduralRule()` records changed edges, validates affected local neighborhoods and touched edge sizes, and rolls back changed edges with `{ constrained: true, constraintReason }` if the result violates tissue-like limits. Current defaults allow the unary root edge, reject naked binary edges in closed-surface mode, allow only triangle surface hyperedges, cap local pair incidence at `2`, cap local neighbors/open/closed pairs, require a single root-containing surface component, and require every validated triangular face pair to have exactly two incident triangular faces (`requireClosedSurface`).
- `activeGeneIndex` remains a developmental cursor advanced by division. It participates in expression addressing but does not force coverage. The lab Expression bar reads unique actually executed gene coverage (`executed genes / total genes`), so unreachable genes remain uncounted.
- `Hypergraph.removeVertex()` is a no-op while `config.hypergraph.localTopology.allowVertexRemoval === false`; when removal is enabled, vertex `0` still cannot be deleted.
- Biological daughter cell positions are seeded deterministically from the parent local topology basis, neighbor centroid, open-boundary signal, sibling index, and action tie key. The renderer then preserves existing node positions/velocities by id between worker updates and places purely new render nodes near connected preserved neighbors.
- XPBD is the active closed-surface renderer algorithm when `config.physics.algorithm === "xpbd"`. Algorithm and execution environment are separate axes: the active config uses GPU XPBD (`execution: "gpu"`), hosted by `xpbdGpuWorker.js`, while graph relaxation can still run on WebGPU or the d3 worker. CPU XPBD remains as a diagnostic/reference path when explicitly configured, but the active GPU path does not fall back to main-thread CPU XPBD on worker/device failure. CPU XPBD solves surface geometry directly from renderer nodes, links, and triangle indices: target-length edge constraints, equilateral triangle-area constraints, closed-volume preservation with a surface-area-derived minimum volume, hinge bending through opposite-vertex distance constraints, topology-aware vertex separation, bounded vertex-face collision, non-adjacent edge-edge collision, and explicit nonlocal segment-triangle repair. GPU XPBD (`physicsXPBD_gpu.js`) is a live-mode WebGPU solver: per frame/readback it runs integration, repeated linked-edge projection, triangle-area projection, hinge/opposite-vertex bending, signed closed-volume correction, topology-filtered vertex-triangle/segment-triangle collision, topology-filtered edge-edge collision, final edge passes, and commit with node-owned Jacobi writes. Collision candidates are built with graph-distance filtering so one/two-ring local folds are not treated as separated sheet intersections. Live collision candidates are generated only on topology rebuild, use bounded per-vertex budgets, and are disabled above the configured live-collision node cap; readback repair remains the fallback for larger meshes. GPU buffers remain under the portable eight-storage-buffer limit by packing triangle incidence, triangle collision candidates, and edge-edge candidates into the shared `triangleItems` vec4 buffer. Same-topology updates only refresh dynamic state/fixed anchors and do not rebuild collision grids on every readback.
- GPU physics filters invalid links, dispatches link work by node count, uses exact leaf-level particle repulsion for nearby vertices, avoids same-pass velocity feedback in link solving, applies bounded CPU-side runtime projection after GPU readback, and returns the single per-frame readback used by the renderer. The Vue renderer invalidates stale WebGPU loops before disposing buffers so remounts can fall back cleanly instead of reading destroyed buffers.
- GPU graph physics still matches worker `d3.forceY()` semantics for its separate relaxation mode. GPU XPBD intentionally does not use that target-Y attractor by default; its optional gravity is a bounded downward velocity term scaled by node mass, and growth no longer applies a direct positional kick along any fixed or radial axis.
- After GPU XPBD alpha cools below `settledAlpha`, live volume/collision correction, edge-edge collision, and CPU readback repair are disabled and residual velocities are zeroed. Edge/area/hinge/final-edge projection can still keep bars coherent, but post-cooldown repair passes cannot keep injecting rigid branch rotation.
- Worker physics reports tick/alpha telemetry and treats restart as a fresh relaxation kick, matching the status-line restart control.
- `geometryConstraints.js` is not a runtime surface collision solver. It remains available for diagnostics that need combined edge and non-link vertex projection.
- `scripts/core-invariants.mjs` includes XPBD growth-regression coverage: repeated closed-surface topology syncs must settle with all linked edges close to `PHYSICS_CONFIG.linkDistance`, zero non-adjacent edge-triangle intersections, low residual speed, and low tangential spin around the root tetra frame. It also statically guards GPU XPBD volume, topology-filtered vertex-triangle repair, edge-edge repair, and damped alpha/mass behavior so the active WebGPU path cannot regress to edge-only relaxation without failing core tests.
- `scripts/xpbd-realmesh-regression.mjs` is the slower real app mesh gate. It distinguishes raw local one/two-ring fold contacts from nonlocal self-intersections: graph-local contacts remain diagnostic, while nonlocal crossings are the hard self-intersection failure. Current verified status on the first saved champion mesh is passing: edge band, recent growth, nonlocal intersections, residual speed, and root-frame tangential spin all pass on a 98-node / 192-face run.
- CPU XPBD runs a conservative final intersection cleanup during settle, then immediately re-tightens linked edges and zeros cleanup-induced velocity feedback. This is required for real grown meshes where soft vertex/edge collision passes can leave separated sheet crossings even when edge lengths are already in range. Current tuned settle defaults use moderate final edge passes plus very low velocity feedback so the real app mesh gate converges without leaving visible jiggle.
- GPU XPBD worker uses its own lower iteration budget, batched solver ticks per readback (`gpuWorkerStepsPerReadback`), and frame delay (`gpuWorkerFrameDelayMs`) so WebGPU relaxation does not run a tight compute/readback loop that starves rendering. It keeps ticking after alpha cooldown; explicit stop/dispose/topology replacement owns lifecycle. The worker owns the canonical relaxed geometry mirror (`currentPreparedGraph`): each readback refreshes that mirror, and each topology update runs `topologyHandoff.js` before `PhysicsXPBDGPU.init()`. Init/update posts an immediate `handoff` tick containing prepared positions so newly placed vertices appear before the first compute readback, then normal solver ticks continue. Renderer graph updates mark GPU XPBD topology dirty until a worker upload succeeds, so burst growth updates that arrive while the worker initializes still upload the latest graph once ready. Topology init/update in the worker is serialized with an `applyingTopology` gate, so rapid growth bursts coalesce to the latest queued graph instead of racing concurrent `PhysicsXPBDGPU.init()` calls while GPU setup or buffer rebuild is awaiting. Renderer uploads include a monotonically increasing topology version, and worker handoff/tick messages echo it so stale pre-growth readbacks are ignored instead of being applied by array index to the new mesh. In the GPU-worker path, the Three mesh topology is rebuilt on the versioned handoff frame, not directly from the raw biological graph update, so the visible mesh changes shape only after worker-side prepared positions are available. If `navigator.gpu` is unavailable inside workers but exists on the window, the renderer falls back to the same `PhysicsXPBDGPU` solver on the main thread with the same throttled live cadence. If both worker and window WebGPU are unavailable, the active GPU XPBD path reports unavailable instead of silently switching to CPU XPBD. Worker updates received during a tick/readback are coalesced and applied between frames; they do not set `stopped` or bump the loop generation before the current readback posts a display frame.
- GPU XPBD uniform layout keeps gravity mass influence tied to per-node mass stored in the velocity buffer's `w` lane, avoiding aliasing with topology or constraint coefficients.
- `scripts/run-gpu-xpbd-browser-smoke.mjs` is the runtime GPU worker gate for WGSL compilation and worker WebGPU availability. It asserts that `xpbdGpuWorker.js` uses the worker WebGPU path, returns flat transferable typed-array payloads, improves edge error without excessive world-Y drift on a cramped patch, separates nonlocal edge-edge contacts, reports readback repair for a linked edge piercing a fixed triangle, survives an update while ticking, and advances an 80-node / 126-face live mesh without map/destroy errors.
- Runtime GPU/worker physics applies exact edge projection after force integration, separates close non-linked vertices every frame for meshes within `runtimeVertexSeparationMaxNodes`, then re-applies exact edge projection. Shared physics constants are intentionally damped for closed-surface growth: weaker charge/gravity, lower velocity retention, smaller alpha kicks, and multiple runtime edge/separation passes reduce oscillation around exact-length bars. This is still graph relaxation, not face collision or dihedral bending, so it cannot guarantee non-self-intersecting triangle shells by itself.
- GPU XPBD topology handoff applies exact edge projection with preserved node ids locked inside `topologyHandoff.js`. This lets newly created vertices absorb length correction and avoids the old behavior where a growth update could pull the whole existing flower inward. The Vue renderer forwards topology snapshots and renders returned buffers; it is not the canonical relaxed-position owner for the worker GPU path.
- `edgeConstraints.js` projects links into the `[PHYSICS_CONFIG.minRelaxedEdgeLength, PHYSICS_CONFIG.maxRelaxedEdgeLength]` band, damps velocities that push links farther outside the band, exits early once links satisfy tolerance, keeps fixed-position/locked nodes immobile, and moves heavier nodes less.
- `vertexSeparation.js` uses a spatial hash over the configured local separation distance, moves close non-fixed vertices apart with the same heavier-node mobility bias, and adds a deterministic near-coincident direction nudge for almost overlapping pairs. It leaves long-range shape dynamics to the existing charge force.

### Chemical Serialization
- `Chemical.serialize()` and `Chemical.fromSerialized()` are the hot state transport format for UI/worker communication and saved contexts.
- `ChemicalRegistry.register()` deduplicates molecules by an exact structural key instead of canonical notation, so simulation hot paths do not generate display notation. `ChemicalRegistry.clear()` also resets deterministic molecule-generation counters for seeded diagnostics.
- `Cell` does not store growth history snapshots. Selected-cell JSON returns current molecule payloads for inspection without retaining per-tick timeline history.
- Cell neighbor transfer uses deterministic concentration flow into receptive neighbors, with canonical ordering and deterministic capacity replacement when a cell is full.
- Runtime growth paths in `flower.js` and `cell.js` must not call `Math.random()` or random molecule generation. Explicit random genotype/context creation remains outside this boundary.
- `Chemical.interactionWith(other, env)` is the bounded molecule-to-molecule reaction kernel. `reactWith()` routes through it and materializes the best legal formal transition (`BOND_FORM`, `SYNTHESIS`, `BOND_BREAK`, `FRAGMENTATION`, `EXCHANGE`, or `NO_OP`) as a conserved molecule graph rewrite. Candidate ranking sorts legal transitions by activation, energy, compatibility, and deterministic structural keys. There are no direct molecule-to-cell/process reaction APIs; cells and systems consume ecology/descriptor projections.
- Rational notation remains available as a display/storage signature, but should not be used to reconstruct active simulation molecules because it can collapse topology.

### Breeding
- `Genotype.mutate(geneRate, opcodeRate, rangeOptions)`: Randomly modifies opcodes, optionally restricted to a flattened genotype range; callers can pass an RNG for deterministic seeded mutation.
- `Genotype.crossover(parentB, options)`: Combines genes from two genotypes and accepts optional RNG.
- Seed genotype derivation reuses `Genotype.mutate()` with a deterministic RNG seeded from the producing flower identity, cell, phase projection, and condensed chemical descriptors. The focus is the last expressed gene/developmental gene window, so seed variation is tied to the local execution context rather than a global UI mutation slider.

## UI Integration

- **Genotype Explorer**: Visualizes opcodes and allows step-by-step VM tracing with register tracking.

- **Cell Explorer**: Interactive inspector for 3D cells, showing real-time descriptor/chemistry state. Historical timelines remain empty because cell history is disabled.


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
