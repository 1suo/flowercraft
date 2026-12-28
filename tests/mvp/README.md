# MVP Contract & Engine Tests (`tests/mvp/`)

[Terrace interactions](terraceInteraction.spec.ts) verify every Reel seed on both court sizes, water attribute counts, form persistence, ownership and live specimen preservation.

The physics suite grows a vine above 200 cells, tests coincident non-neighbor separation, rejects stale worker results and simulates device loss. The [browser comparison](../../scripts/idle-gpu.html) exercises the actual compute shader.

babylonSelectionEcology.spec.ts checks feeding costs, rejected doses and persistence.

[Terrace interactions](terraceInteraction.spec.ts) cover level sluice/plaza joins, brush sampling, seeded wind continuity through layout application, window halo placement, the ten-edit history limit, equal-pressure flow, spillway lip continuity, cloud height, volume density, disposal, depth cache invalidation (including live flower `cloudOccluder` geometry swaps and cloud-before-water/halo `renderOrder`), shared sun direction, terrace shadow flags, theme changes and undo after direct parcel edits. See [garden rendering](../../src/components/diorama/README.md).

## Scope

The physics suite checks sustained relaxation at 10 and 30 seconds, bounded frame displacement, pinned roots, reused Three.js attributes and identical growth after different idle durations. Chemistry tests cover reversible energy accounting and silent promoters. Terrace checks cover parcel bounds, upward water and rose normals, bridge clearances and paired grove entrances.

Deterministic Vitest unit and contract suites covering **Edenica**'s core biological pillars, modular Hanging Gardens world, CJM progression, and serverless/TON persistence boundaries:

- `proceduralChemistryAndVm.spec.ts`: Weisfeiler-Lehman molecular graph canonicalization, atom/charge reaction stoichiometry conservation, graph absorption and valence budgets, `hg-chem-1` context serialization/drift, `hg01` genotype mutation/locks/homologous crossover, and `GeneVM` execution.
- `manifoldAndPhysics.spec.ts`: Closed 2-manifold Euler characteristic ($\chi = 2$) preservation across `tip-extrude`, `ridge-split`, and `petal-fan` rewrites, 0.16 reference edge scaling, gravity/hydraulic-head canopy balance without basal stem hyper-stretch, daughter live-displacement inheritance across division, architectural AABB collider deflection and WebGPU uniform packing, XPBD relaxation and independent idle motion, and deduplicated plus legacy snapshot round-trips.
- `babylonSelectionEcology.spec.ts`: Deterministic `7×7` seeded world generation, continuous downhill shrine-to-canal hydrology, per-shrine chemistry routing & confluence channel blending, in-garden Shrine controller focus, modular block construction & outer parcel unlocking, zero-intersection Three.js `terraceMesh` raycast verification across architectural shrine/terrace/curb growth collisions and legacy penetrating-snapshot re-settling, pinned specimen protection, fallow-season Succession mortality & seedling dispersal, frame-staggered season stepping parity and mid-season snapshot flushing, `edenica-modular-1` + full UI/Lab/IndexedDB/`QuotaExceededError` session persistence and offline season catch-up while closed, 5-chapter `projectCjmState` progression, and 2-parent diversity screening with `screenDiverseMutationBatch`.
- `platformContracts.spec.ts`: Reversible UUID-v4 <-> `uint128` TON node encoding, `hg01` & `hg-chem-1` chain validators, `UserSnapshot` & `49`-tile `edenica-modular-1` `SanctuaryState` (including per-shrine `shrines` records) normalization, TON RPC getter pacing, and WebP header checks.
- `database.spec.ts` & `databaseAdapter.spec.ts`: Supabase Postgres JSONB adapter queries, ordering, and transactions.
- `tonProof.spec.ts`, `mintPending.spec.ts`, `ipfs.spec.ts`, `readiness.spec.ts`: Cryptographic wallet proofs (`x-edenica-wallet-session`), mint markers, legacy CID digest checks, and `/api/readiness` health gates.

Tests also compare growth across mixtures, patch topology, rendered vertices against cell state and layout preview isolation. The ecology suite checks generation over 256 seeds and exercises Pinia planting retries, resource safety and lab isolation. Chemistry tests compare atom and charge inventories across the entire spring.

`terraceAssembly.spec.ts` builds actual Three.js parcel geometry, checks finite vertices and finish coverage, and exercises reciprocal channels and interrupted metabolite routes. Ecology tests compare mode payouts and persistence. Chemistry tests include daughter budgets and exported products.

## Execution
- `npm run test:mvp` runs the suite.

## Related
- [`../e2e/README.md`](../e2e/README.md)
- [`../../src/world/README.md`](../../src/world/README.md)
- [`../../src/flower/README.md`](../../src/flower/README.md)
- [`../../src/contracts/README.md`](../../src/contracts/README.md)

`wfc3d.spec.ts` checks the [world solver](../../src/world/README.md) against all 45×45×6 (12,150) directed prototype pairs, chiral `STAIR_SLOPE_CW ↔ STAIR_SLOPE_CCW` corner-stair connection rules (valid outer wraparound trios, inner corners, grand concave L-staircases, and mismatched opposite-slope rejection), generated masks, landing clearance, snapshot restoration, stacked surface ownership, quantitative silhouette distinction across all six modern castle forms (`imperial_ziggurat`, `cloister`, `twin_peaks`, `solar_amphitheater`, `cloud_spires`, `hanging_oasis`), 3D noise & floating-island control reshaping (`noiseScale`/`noiseStrength`/`floatingAiriness`), and multi-seed inner/outer corner stair generation with zero socket violations and live water routing. It builds [terrace meshes](../../src/components/diorama/README.md) for all 64 face masks across all 11 modules (`704` combinations) and raycasts paving, parapets and stair entries in four directions.

The shared layout cases in `babylonSelectionEcology.spec.ts` exercise seed-selected heights, stacked decks and lower courts, irregular parcel purchases, voxel masks after expansion and reload, affordable adjacent batches, chapter credit and full-board exhaustion.
