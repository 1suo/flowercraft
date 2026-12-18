# Biological Simulation Engine (`src/flower/`)

## Overview
Implements the lean, zero-bloat biological simulation and artificial-selection engine for **Edenica**. Every module uses deterministic math and typed arrays so planted 3D manifold organisms across the `7×7` modular Hanging Gardens simulate and render smoothly at 60 FPS on CPU without worker-serialization stalls or WebGPU device constraints.

## Core Modules
- `determinism.js`: FNV-1a hashing (`stableHashUint`, `stableHashString`), `DeterministicRng`, and numeric clamping.
- `chemical.js`: Procedural molecular-graph chemistry over a 10-element periodic basis (`H, C, N, O, Mg, Si, P, S, Fe, Cu`).
  - Computes a permutation-invariant 3-round Weisfeiler-Lehman canonical signature (`getStructuralKey()`).
  - Derives cached Beer-Lambert graph-orbital chromophore optics (`rgb`, `chromophore`, `luminescence`, `photosynthetic`) from conjugated $\pi$-bonds, ring systems, heteroatom charge transfer, and metal chelation (`Mg` emerald chlorins, `Cu` lapis azurins, `Fe` warm tannins, `O+` flavylium magentas, conjugated polyene saffrons).
  - `ChemicalRegistry.react(chemA, chemB, mode)` executes O(1)-memoized reactions (`condense`, `cyclize`, `chelate`, `cleave`) that strictly conserve every elemental atom and formal charge.
- `contextChemistry.js`: Manages `hg-chem-1` Aqueduct Chemical Contexts (`BABYLON_AQUEDUCT_PRESETS`, `generateAqueductContext`, `mutateContextChemistry`, `serializeCanonicalContext`, `summarizeContextSpectrum`).
- `genevm.js`: Precompiles genes into `Float32Array(8)` cis-regulatory promoters/repressors and `Uint8Array` bytecode (`compileGeneContract`). `GeneVM.execute()` ranks promoters against the cell's 8-channel state vector, executes the top 2 active genes over an 8-register scratch file with zero heap allocations, and emits catalytic, vascular, epigenetic, morphogenetic, and bloom commands.
- `genotype.js`: Self-describing `hg01` hexadecimal genotype encoding (with graceful import migration for legacy `fc01` strings), botanical founder archetypes (`star-lotus`, `hanging-vine`, `arch-palm`, `lapis-fern`, `balanced`), stride-scaled `mutate()` (`refine`, `explore`, `wild`, `lockShape`, `lockColor`), and promoter-aligned homologous 2-parent `Genotype.crossover()`.
- `hypergraph.js`: Closed, outward-oriented genus-0 triangular 2-manifold (`Hypergraph`). Seeds a 4-vertex basal tetrahedron (`rootFrameVertexIds: [0, 1, 2, 3]`) and executes local manifold-preserving rewrites (`tip-extrude` `1->3`, `ridge-split` `2->4`, `petal-fan`, and valence-regularizing diagonal `edge-flip`) preserving $\chi = V - E + F = 2$ and bounded vertex degree `[3..9]`.
- `physicsXPBD.js`: Convergent, zero-jitter Structure-of-Arrays (`Float32Array`) XPBD solver (`PhysicsXPBD`). Runs annealed relaxation (`alpha: 1.0 -> 0.12`) only during biological growth (`grow()`), deriving frustration-free cross-hinge rest spans directly from incident triangle edge rest lengths and locking into exact static equilibrium with `0.0` idle per-frame vertex drift. Retains `prevPx/Py/Pz` alongside settled `px/py/pz` so `Flower.toRenderBuffers(lerp)` smoothly unfolds new stems, leaves, cascading vines, and petals over `420 ms`.
- `cell.js`: Cellular state, selective membrane absorption, chromophore-protected 10-species capacity, solar photosynthesis, catalyzed molecular transitions (exuding trace secondary metabolites into `exudateBuffer`), daughter division, and O(1) cached vertex appearance.
- `flower.js`: Organism lifecycle (`Flower.grow()`, vascular neighbor transport, 1-hop meristematic lateral inhibition, ecological fitness evaluation, seed condensation, `toRenderBuffers()`, and `toSnapshot()` / `Flower.fromSnapshot()`).
- `phenotypeSelection.js`: Fast artificial-selection breeding funnel (`screenDiverseMutationBatch`) growing mutated/crossbred pools and selecting 4 offspring by viability-weighted farthest-point sampling with human-readable `traitBadges` and `noveltyPercent`.

## Growth and reaction boundaries

`reactSpring` applies a graph reaction to a normalized mixture in ten-thousandths of a unit. It debits both inputs for self-coupling, credits every product and rejects balances outside the representable range. The spring supplies each plant’s local basin during growth.

`Flower.expressedGenes` records the union of genes executed by cells in the latest tick. Shape and pigment locks protect matching opcodes during mutation and suppress gene duplication and deletion. They do not constrain parental crossover or guarantee a particular phenotype.

## Verification & Profiling
- `npm run test:core` runs deterministic invariants across WL canonicalization, reaction stoichiometry conservation, `hg01` round-trips, closed 2-manifold Euler $\chi = 2$ preservation, zero idle XPBD jitter, WFC modular hydrology, and 4-offspring screening.
- `npm run profile:chemistry` benchmarks single-plant growth (`~2.7 ms/step`), 4-offspring breeding screening (`~279 ms`), `7×7` WFC world seasonal stepping (`~5.9 ms/season`), and 60 FPS VBO render extraction (`~0.33 ms/frame`).

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../data/README.md`](../data/README.md)
- [`../store/README.md`](../store/README.md)
- [`../components/README.md`](../components/README.md)
